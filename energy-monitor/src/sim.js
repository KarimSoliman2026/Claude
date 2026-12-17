// Built-in simulator: realistic daily load curves so the system can be demoed without hardware.
const cfg = require('./config');
const { db } = require('./db');

const CATS = ['HVAC', 'Lighting', 'Production', 'Sockets & IT', 'Elevators', 'Pumps'];

function shape(cat, hour, weekday) {
  const work = weekday && hour >= 7 && hour < 19;
  switch (cat) {
    case 'HVAC': return work ? 0.55 + 0.45 * Math.sin(((hour - 7) / 12) * Math.PI) : 0.12;
    case 'Lighting': return work ? 0.9 : (hour >= 19 && hour < 23 ? 0.5 : 0.12);
    case 'Production': return work ? 0.95 : 0.08;
    case 'Sockets & IT': return work ? 0.8 : 0.3;
    case 'Elevators': return work ? 0.3 + 0.5 * Math.abs(Math.sin(hour * 1.7)) : 0.05;
    default: return 0.4 + 0.2 * Math.sin(hour / 24 * 2 * Math.PI);
  }
}

const PF = { HVAC: 0.88, Lighting: 0.95, Production: 0.9, 'Sockets & IT': 0.96, Elevators: 0.86, Pumps: 0.87 };
const faults = new Map(); // meter_id -> {type, until}

function sample(m, tsMs, kwh) {
  const d = new Date(tsMs);
  const weekday = ![5, 6].includes(d.getDay()); // Fri/Sat weekend
  const base = (m.kw_limit || 100) * 0.55;
  const noise = 1 + (Math.sin(tsMs / 90000 + m.id) * 0.03 + (Math.random() - 0.5) * 0.04);
  let kw = Math.max(0.2, base * shape(m.category, d.getHours() + d.getMinutes() / 60, weekday) * noise);
  let v = cfg.nominalVoltageLL * (1 + (Math.random() - 0.5) * 0.01);
  let pf = (PF[m.category] || 0.9) + (Math.random() - 0.5) * 0.02;
  const f = faults.get(m.id);
  if (f && f.until > tsMs) {
    if (f.type === 'overload') kw = m.kw_limit * 1.2;
    if (f.type === 'overvoltage') v = cfg.nominalVoltageLL * 1.14;
    if (f.type === 'undervoltage') v = cfg.nominalVoltageLL * 0.84;
    if (f.type === 'lowpf') pf = 0.62;
    if (f.type === 'comm') return null;
  }
  const i = (kw * 1000) / (Math.sqrt(3) * v * pf);
  return { kw, v, i, pf, hz: 50 + (Math.random() - 0.5) * 0.1, kwh };
}

// Simulated source keeps a running kWh counter per meter, continuing from the DB.
const counters = new Map();
function initCounter(m) {
  const r = db.prepare('SELECT kwh FROM readings WHERE meter_id=? ORDER BY ts DESC LIMIT 1').get(m.id);
  counters.set(m.id, { kwh: r ? r.kwh : 1000 + m.id * 137, last: Date.now() });
}

async function poll(m) {
  if (!counters.has(m.id)) initCounter(m);
  const c = counters.get(m.id);
  const now = Date.now();
  const s = sample(m, now, c.kwh);
  if (!s) throw new Error('simulated comm loss');
  c.kwh += (s.kw * (now - c.last)) / 3600000;
  c.last = now;
  s.kwh = c.kwh;
  return s;
}

function seed() {
  if (db.prepare('SELECT COUNT(*) n FROM meters').get().n > 0) return;
  const cust = db.prepare('INSERT INTO customers(name) VALUES(?)');
  const ids = ['Nile Plaza Mall', 'Delta Foods Factory', 'Cairo Tower Offices', 'Alex Logistics Hub']
    .map((n) => cust.run(n).lastInsertRowid);
  const ins = db.prepare('INSERT INTO meters(name,customer_id,category,host,unit_id,kw_limit) VALUES(?,?,?,?,?,?)');
  for (let i = 0; i < 20; i++) {
    const cat = CATS[i % CATS.length];
    ins.run(`${cat} ${Math.floor(i / CATS.length) + 1}`, ids[i % 4], cat, '192.168.1.50', i + 1, 40 + ((i * 17) % 90));
  }
  // Backfill history at 15-minute resolution
  const meters = db.prepare('SELECT * FROM meters').all();
  const step = 15 * 60000, end = Date.now(), start = end - cfg.simBackfillDays * 86400000;
  const ir = db.prepare('INSERT OR IGNORE INTO readings VALUES (?,?,?,?,?,?,?,?)');
  db.transaction(() => {
    for (const m of meters) {
      let kwh = 1000 + m.id * 137;
      for (let t = start; t < end; t += step) {
        const s = sample(m, t, kwh);
        kwh += (s.kw * step) / 3600000;
        ir.run(t, m.id, s.kw, s.v, s.i, s.pf, s.hz, kwh);
      }
    }
  })();
}

module.exports = { poll, seed, faults };
