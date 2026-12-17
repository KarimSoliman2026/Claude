// Central configuration. Override with environment variables.
module.exports = {
  port: Number(process.env.PORT || 3000),
  dbFile: process.env.DB_FILE || 'data/energy.db',
  // "sim" = built-in simulator, "modbus" = real Schneider meters over Modbus TCP
  source: process.env.SOURCE || 'sim',
  pollIntervalMs: Number(process.env.POLL_MS || 5000),   // live refresh
  storeIntervalMs: Number(process.env.STORE_MS || 60000), // one stored row per meter per minute
  retentionDays: Number(process.env.RETENTION_DAYS || 400), // keep >= 3 months (default ~13 months)
  simBackfillDays: Number(process.env.SIM_BACKFILL_DAYS || 35),
  nominalVoltageLL: 400,
  voltageTolerancePct: 10,
  minPf: 0.85,
  commFailPolls: 3,
};
