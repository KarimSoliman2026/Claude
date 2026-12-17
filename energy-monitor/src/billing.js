const { db, getSetting, DEFAULT_TARIFF } = require('./db');

// Per-reading energy delta (kWh) using LAG; negative deltas (counter reset/replacement) count as 0.
// Delta is attributed to the timestamp of the later reading.
const DELTAS = `
  SELECT meter_id, ts, kw,
         MAX(0, kwh - LAG(kwh) OVER (PARTITION BY meter_id ORDER BY ts)) AS d
  FROM readings WHERE ts >= @from - 3600000 AND ts < @to`;

function monthRange(month) { // 'YYYY-MM' (local server time)
  const [y, m] = month.split('-').map(Number);
  return { from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime() };
}

function tieredEnergy(kwh, tiers) {
  let left = kwh, prev = 0, cost = 0; const lines = [];
  for (const t of tiers) {
    const cap = t.upTo == null ? Infinity : t.upTo - prev;
    const used = Math.min(left, cap);
    if (used > 0) { cost += used * t.rate; lines.push({ kwh: used, rate: t.rate, amount: used * t.rate }); }
    left -= used; prev = t.upTo ?? prev;
    if (left <= 0) break;
  }
  return { cost, lines };
}

function bill(month, customerId) {
  const tariff = getSetting('tariff', DEFAULT_TARIFF);
  const { from, to } = monthRange(month);
  const rows = db.prepare(
    `SELECT m.id meter_id, m.name meter_name, m.category, m.customer_id, c.name customer,
            COALESCE(SUM(CASE WHEN x.ts >= @from THEN x.d END),0) kwh,
            COALESCE(MAX(CASE WHEN x.ts >= @from THEN x.kw END),0) peak_kw,
            COUNT(CASE WHEN x.ts >= @from THEN 1 END) samples
     FROM meters m LEFT JOIN customers c ON c.id=m.customer_id
     LEFT JOIN (${DELTAS}) x ON x.meter_id=m.id
     WHERE (@cust IS NULL OR m.customer_id=@cust) GROUP BY m.id ORDER BY c.name, m.id`
  ).all({ from, to, cust: customerId ?? null });

  const byCustomer = new Map();
  for (const r of rows) {
    const e = tieredEnergy(r.kwh, tariff.tiers);
    const demand = r.peak_kw * tariff.demandChargePerKw;
    const subtotal = e.cost + demand + tariff.fixedChargePerMeter;
    const line = { ...r, energy_charge: e.cost, demand_charge: demand, fixed_charge: tariff.fixedChargePerMeter, subtotal };
    if (!byCustomer.has(r.customer_id)) byCustomer.set(r.customer_id, { customer_id: r.customer_id, customer: r.customer, meters: [] });
    byCustomer.get(r.customer_id).meters.push(line);
  }
  const customers = [...byCustomer.values()].map((c) => {
    const subtotal = c.meters.reduce((s, m) => s + m.subtotal, 0);
    const vat = subtotal * tariff.vatPct / 100;
    return { ...c, kwh: c.meters.reduce((s, m) => s + m.kwh, 0), subtotal, vat, total: subtotal + vat };
  });
  return { month, from, to, tariff, customers };
}

function billCsv(b) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const lines = [['Month', 'Customer', 'Meter', 'Category', 'kWh', 'Peak kW', 'Energy', 'Demand', 'Fixed', 'Subtotal'].join(',')];
  for (const c of b.customers) for (const m of c.meters)
    lines.push([b.month, q(c.customer), q(m.meter_name), q(m.category), m.kwh.toFixed(2), m.peak_kw.toFixed(2),
      m.energy_charge.toFixed(2), m.demand_charge.toFixed(2), m.fixed_charge.toFixed(2), m.subtotal.toFixed(2)].join(','));
  for (const c of b.customers)
    lines.push([b.month, q(c.customer), '"TOTAL incl. VAT"', '', c.kwh.toFixed(2), '', '', '', '', c.total.toFixed(2)].join(','));
  return '\ufeff' + lines.join('\n'); // BOM so Excel opens UTF-8 correctly
}

// Where does the energy go? kWh grouped by category / meter / hour-of-day between two instants.
function consumption(from, to, customerId) {
  const base = `SELECT x.*, m.name meter_name, m.category FROM (${DELTAS}) x JOIN meters m ON m.id=x.meter_id
                WHERE x.ts >= @from AND (@cust IS NULL OR m.customer_id=@cust)`;
  const p = { from, to, cust: customerId ?? null };
  return {
    byCategory: db.prepare(`SELECT category label, SUM(d) kwh FROM (${base}) GROUP BY category ORDER BY kwh DESC`).all(p),
    byMeter: db.prepare(`SELECT meter_name label, category, SUM(d) kwh FROM (${base}) GROUP BY meter_id ORDER BY kwh DESC LIMIT 10`).all(p),
    byBucket: db.prepare(`SELECT (ts/CAST(@bucket AS INTEGER))*CAST(@bucket AS INTEGER) t, SUM(d) kwh
                          FROM (${base}) GROUP BY t ORDER BY t`).all({ ...p, bucket: to - from > 3 * 86400000 ? 86400000 : 3600000 }),
  };
}

module.exports = { bill, billCsv, consumption, tieredEnergy, monthRange };
