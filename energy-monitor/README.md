# Energy Monitor

Web app for monitoring Schneider power meters over Modbus TCP: live dashboards, annunciator-style alarms,
monthly billing reports, and 3+ months of stored history. Runs on Windows (Node.js 20+).

## Run
```
npm install
npm start                       # simulator mode, 20 demo meters + 35 days of history
set SOURCE=modbus && npm start  # real meters (Windows cmd; use $env:SOURCE="modbus" in PowerShell)
```
Open http://localhost:3000. In simulator mode, inject a fault to watch the annunciator:
`curl -X POST localhost:3000/api/sim/fault -H "content-type: application/json" -d "{\"meter_id\":3,\"type\":\"overload\"}"`
(types: overload, overvoltage, undervoltage, lowpf, comm).

## Going live with real meters
1. Edit rows in the `meters` table (host = gateway IP, unit_id = Modbus slave ID, model, kw_limit).
2. **Verify the register map** in `src/modbus.js` against your meter's manual (the bundled `pm5000` map is
   from Schneider's PM5000 series; iEM3xxx etc. need their own entry). Test first with Modbus Poll.
3. Run as a Windows service with NSSM (`nssm install EnergyMonitor node src\server.js`).

## Config (env vars)
`PORT`, `SOURCE` (sim|modbus), `POLL_MS` (5000), `STORE_MS` (60000), `RETENTION_DAYS` (400), `DB_FILE`.
Storage: one row per meter per minute ≈ 20 meters × 525k rows/year ≈ 10.5M rows (~0.5 GB/year in SQLite).

## Not done yet (before handing to customers)
- Login + per-customer access control (currently anyone can see all customers; no auth on the API)
- Real tariff rules from the utility contract (tiers/demand/VAT are placeholders in `/api/tariff`)
- Notifications outside the browser (email/Telegram/SMS) and alarm rule editor UI
- Meter/customer management UI (currently edit the DB), Arabic UI, HTTPS
