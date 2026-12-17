const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const cfg = require('./config');
const { db, getSetting, setSetting, DEFAULT_TARIFF, pruneOld } = require('./db');
const alarms = require('./alarms');
const billing = require('./billing');
const sim = require('./sim');
const source = cfg.source === 'modbus' ? require('./modbus') : sim;

if (cfg.source === 'sim') sim.seed();

const live = new Map(); // meter_id -> latest state
const fails = new Map();
let lastStore = 0;

const insReading = db.prepare('INSERT OR REPLACE INTO readings VALUES (?,?,?,?,?,?,?,?)');

async function pollAll() {
  const meters = db.prepare('SELECT * FROM meters WHERE enabled=1').all();
  const store = Date.now() - lastStore >= cfg.storeIntervalMs;
  if (store) lastStore = Date.now();
  let alarmChanged = false;
  await Promise.all(meters.map(async (m) => {
    try {
      const r = await source.poll(m);
      fails.set(m.id, 0);
      live.set(m.id, { ...r, ts: Date.now(), online: true });
      if (store) insReading.run(Date.now(), m.id, r.kw, r.v, r.i, r.pf, r.hz, r.kwh);
      alarmChanged = alarms.evaluate(m, r, false) || alarmChanged;
    } catch (e) {
      const n = (fails.get(m.id) || 0) + 1;
      fails.set(m.id, n);
      const prev = live.get(m.id);
      if (n >= cfg.commFailPolls) live.set(m.id, { ...(prev || {}), online: false, ts: Date.now() });
      alarmChanged = alarms.evaluate(m, null, n >= cfg.commFailPolls) || alarmChanged;
    }
  }));
  broadcast({ type: 'live', live: Object.fromEntries(live), alarms: alarmChanged ? alarms.list(['active', 'acked']) : undefined });
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const broadcast = (o) => { const s = JSON.stringify(o); wss.clients.forEach((c) => c.readyState === 1 && c.send(s)); };
wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'live', live: Object.fromEntries(live), alarms: alarms.list(['active', 'acked']) })));

const cust = (req) => (req.query.customer ? Number(req.query.customer) : null);

app.get('/api/customers', (_, res) => res.json(db.prepare('SELECT * FROM customers').all()));
app.get('/api/meters', (req, res) => {
  const c = cust(req);
  res.json(db.prepare('SELECT m.*, c.name customer FROM meters m LEFT JOIN customers c ON c.id=m.customer_id WHERE (? IS NULL OR m.customer_id=?)').all(c, c));
});
app.get('/api/alarms', (req, res) => res.json(alarms.list(req.query.history ? ['active', 'acked', 'cleared'] : ['active', 'acked'])));
app.post('/api/alarms/:id/ack', (req, res) => { alarms.ack(Number(req.params.id)); broadcast({ type: 'alarms', alarms: alarms.list(['active', 'acked']) }); res.json({ ok: true }); });
app.post('/api/alarms/ack-all', (_, res) => { alarms.ackAll(); broadcast({ type: 'alarms', alarms: alarms.list(['active', 'acked']) }); res.json({ ok: true }); });

app.get('/api/consumption', (req, res) => {
  const to = Date.now();
  const days = { today: 0, '7d': 7, '30d': 30, '90d': 90 }[req.query.range || 'today'];
  const from = days === 0 ? new Date().setHours(0, 0, 0, 0) : to - days * 86400000;
  res.json({ from, to, ...billing.consumption(from, to, cust(req)) });
});
app.get('/api/billing', (req, res) => res.json(billing.bill(req.query.month, cust(req))));
app.get('/api/billing.csv', (req, res) => {
  res.type('text/csv').attachment(`billing-${req.query.month}.csv`).send(billing.billCsv(billing.bill(req.query.month, cust(req))));
});
app.get('/api/tariff', (_, res) => res.json(getSetting('tariff', DEFAULT_TARIFF)));
app.put('/api/tariff', (req, res) => { setSetting('tariff', req.body); res.json({ ok: true }); });
app.get('/api/storage', (_, res) => {
  const r = db.prepare('SELECT COUNT(*) rows, MIN(ts) oldest, MAX(ts) newest FROM readings').get();
  res.json({ ...r, retentionDays: cfg.retentionDays, source: cfg.source });
});

// Demo helper: inject a fault in the simulator to see the annunciator react
app.post('/api/sim/fault', (req, res) => {
  if (cfg.source !== 'sim') return res.status(400).json({ error: 'simulator only' });
  sim.faults.set(Number(req.body.meter_id), { type: req.body.type, until: Date.now() + (req.body.seconds || 60) * 1000 });
  res.json({ ok: true });
});

if (require.main === module) {
  server.listen(cfg.port, () => console.log(`Energy monitor on http://localhost:${cfg.port} (source=${cfg.source})`));
  pollAll();
  setInterval(() => pollAll().catch((e) => console.error('poll error', e)), cfg.pollIntervalMs);
  setInterval(() => console.log('pruned', pruneOld(), 'old rows'), 6 * 3600000);
  pruneOld();
}
module.exports = { app };
