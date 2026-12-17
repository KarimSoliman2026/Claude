const cfg = require('./config');
const { db } = require('./db');

// Debounce: a condition must hold for N consecutive polls before an alarm is raised.
const streak = new Map(); // `${meter}:${type}` -> count
const DEBOUNCE = 3;

function conditions(m, r, offline) {
  if (offline) return [{ type: 'COMM', severity: 'critical', msg: 'Communication lost with meter' }];
  const out = [];
  const lo = cfg.nominalVoltageLL * (1 - cfg.voltageTolerancePct / 100);
  const hi = cfg.nominalVoltageLL * (1 + cfg.voltageTolerancePct / 100);
  if (r.kw > m.kw_limit) out.push({ type: 'OVERLOAD', severity: 'critical', msg: `Overload: ${r.kw.toFixed(1)} kW > limit ${m.kw_limit} kW` });
  if (r.v > hi) out.push({ type: 'OVERVOLT', severity: 'warning', msg: `Over-voltage: ${r.v.toFixed(0)} V` });
  if (r.v < lo) out.push({ type: 'UNDERVOLT', severity: 'warning', msg: `Under-voltage: ${r.v.toFixed(0)} V` });
  if (r.kw > 5 && r.pf < cfg.minPf) out.push({ type: 'LOWPF', severity: 'minor', msg: `Low power factor: ${r.pf.toFixed(2)}` });
  return out;
}

const ALL_TYPES = ['COMM', 'OVERLOAD', 'OVERVOLT', 'UNDERVOLT', 'LOWPF'];
const qOpen = db.prepare("SELECT id FROM alarm_events WHERE meter_id=? AND type=? AND state IN ('active','acked')");
const qIns = db.prepare('INSERT INTO alarm_events(meter_id,type,severity,message,ts_raised) VALUES(?,?,?,?,?)');
const qClear = db.prepare("UPDATE alarm_events SET state='cleared', ts_clear=? WHERE id=?");

// Returns true if anything changed (raised or cleared)
function evaluate(m, reading, offline) {
  let changed = false;
  const now = Date.now();
  const active = new Map(conditions(m, reading || {}, offline).map((c) => [c.type, c]));
  for (const type of ALL_TYPES) {
    const key = `${m.id}:${type}`;
    const open = qOpen.get(m.id, type);
    const c = active.get(type);
    if (c) {
      const n = (streak.get(key) || 0) + 1;
      streak.set(key, n);
      if (n >= DEBOUNCE && !open) { qIns.run(m.id, type, c.severity, c.msg, now); changed = true; }
    } else {
      streak.set(key, 0);
      if (open) { qClear.run(now, open.id); changed = true; }
    }
  }
  return changed;
}

const list = (states) => db.prepare(
  `SELECT a.*, m.name meter_name, m.category, c.name customer FROM alarm_events a
   JOIN meters m ON m.id=a.meter_id LEFT JOIN customers c ON c.id=m.customer_id
   WHERE a.state IN (${states.map(() => '?').join(',')}) ORDER BY a.ts_raised DESC LIMIT 500`).all(...states);

function ack(id) {
  return db.prepare("UPDATE alarm_events SET state='acked', ts_ack=? WHERE id=? AND state='active'").run(Date.now(), id).changes;
}
function ackAll() {
  return db.prepare("UPDATE alarm_events SET state='acked', ts_ack=? WHERE state='active'").run(Date.now()).changes;
}

module.exports = { evaluate, list, ack, ackAll };
