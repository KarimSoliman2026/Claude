const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const cfg = require('./config');

fs.mkdirSync(path.dirname(cfg.dbFile), { recursive: true });
const db = new Database(cfg.dbFile);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meters (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id),
  category TEXT NOT NULL DEFAULT 'Other',
  host TEXT, port INTEGER DEFAULT 502, unit_id INTEGER DEFAULT 1,
  model TEXT DEFAULT 'pm5000', kw_limit REAL DEFAULT 100, enabled INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS readings (
  ts INTEGER NOT NULL, meter_id INTEGER NOT NULL,
  kw REAL, v REAL, i REAL, pf REAL, hz REAL, kwh REAL,
  PRIMARY KEY (meter_id, ts)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS alarm_events (
  id INTEGER PRIMARY KEY, meter_id INTEGER NOT NULL, type TEXT NOT NULL, severity TEXT NOT NULL,
  message TEXT NOT NULL, ts_raised INTEGER NOT NULL, ts_ack INTEGER, ts_clear INTEGER,
  state TEXT NOT NULL DEFAULT 'active');  -- active | acked | cleared
CREATE INDEX IF NOT EXISTS idx_alarm_state ON alarm_events(state);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const getSetting = (k, def) => {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k);
  return r ? JSON.parse(r.value) : def;
};
const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(k, JSON.stringify(v));

const DEFAULT_TARIFF = {
  currency: 'EGP',
  tiers: [ // energy charge per kWh, applied progressively per meter per month
    { upTo: 1000, rate: 1.0 },
    { upTo: 5000, rate: 1.4 },
    { upTo: null, rate: 1.8 },
  ],
  demandChargePerKw: 25,   // on the month's peak kW
  fixedChargePerMeter: 50,
  vatPct: 14,
};

function pruneOld() {
  const cutoff = Date.now() - cfg.retentionDays * 86400000;
  const r = db.prepare('DELETE FROM readings WHERE ts < ?').run(cutoff);
  db.prepare("DELETE FROM alarm_events WHERE state='cleared' AND ts_clear < ?").run(cutoff);
  return r.changes;
}

module.exports = { db, getSetting, setSetting, DEFAULT_TARIFF, pruneOld };
