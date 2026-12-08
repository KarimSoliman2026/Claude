// تشغيل: node tests/statement.test.js
// صفوف بنفس شكل كشف الراجحي (Date | Transaction Details | Debit | Credit | Balance)، بس البيانات متغيرة.
const assert = require('assert');
const S = require('../statement.js');

const row = (date, details, debit, credit) => ({ date, details, debit, credit, balance: 1000 });
const cases = [
  {
    name: 'راتب (Sariee Inward Payments / PAYROLL)',
    row: row('2026/11/29', ['Sariee Inward Payments', 'Time:09:48:24, Notes:PAYROLL-PRJHI11111111111-', 'SABBPAY2222222SI-MODERN TRADING COMPANY-SAMI', 'HASSAN'], 0, 10000),
    exp: { type: 'income', kind: 'salary', amount: 10000, merchant: 'MODERN TRADING COMPANY', date: '2026-11-29T09:48' },
  },
  {
    name: 'شراء POS',
    row: row('2026/11/29', ['POS purchase Apple pay (Domestic)', 'Time:17:27:10, Notes:(1111222233334444-555566667777) COFFEE SHOP ABC12', 'Bra, JEDDAH, SA'], 42, 0),
    exp: { type: 'expense', kind: 'purchase', amount: 42, merchant: 'COFFEE SHOP ABC12 Bra', date: '2026-11-29T17:27' },
  },
  {
    name: 'شراء أونلاين (Online Purchase from)',
    row: row('2026/11/29', ['Online purchase Apple pay (Domestic)', 'Time:19:13:11, Notes:Online Purchase from City Hospital, Jeddah'], 41.4, 0),
    exp: { kind: 'purchase', amount: 41.4, merchant: 'City Hospital', merchantKey: 'CITY HOSPITAL' },
  },
  {
    name: 'نفس المكان من POS = نفس المفتاح',
    row: row('2026/11/29', ['POS purchase Apple pay (Domestic)', 'Time:20:03:34, Notes:(1111-2222) CITY', 'HOSPITAL, JEDDAH, SA'], 11.37, 0),
    exp: { merchantKey: 'CITY HOSPITAL' },
  },
  {
    name: 'تقسيط (Agmt ..., Tamara)',
    row: row('2026/11/29', ['Online purchase Apple pay (Domestic)', 'Time:15:57:45, Notes:(SABBCK01 -111111111111) Agmt', 'ag_0000aaaa1111bbbb2222cccc3333dddd, Tamara, Riyadh, SA'], 650, 0),
    exp: { merchant: 'Tamara', amount: 650 },
  },
  {
    name: 'تحويل صادر',
    row: row('2026/12/01', ['Outward IPS Credit Transfer', 'Time:19:10:36, Notes:1111222233334444/SAMI HASSAN'], 940, 0),
    exp: { type: 'expense', kind: 'transfer', amount: 940, merchant: 'SAMI HASSAN', date: '2026-12-01T19:10' },
  },
  {
    name: 'رسوم التحويل (سطر لوحده)',
    row: row('2026/12/01', ['Outward IPS Credit Transaction Charges', 'Time:19:10:36, Notes:1111222233334444/SAMI HASSAN'], 0.58, 0),
    exp: { kind: 'fee', amount: 0.58, merchant: 'رسوم بنكية' },
  },
  {
    name: 'قسط تمويل',
    row: row('2026/12/02', ['Debit T & F installments', 'Time:20:29:12, Notes:T24 INST. 35 LOAN 11111111 T24Batch'], 1200.50, 0),
    exp: { kind: 'installment', amount: 1200.50, merchant: 'قسط تمويل', merchantKey: 'قسط تمويل' },
  },
];
let pass = 0;
for (const c of cases) {
  const r = S.rowToTxn(c.row);
  assert.ok(r.ok, `[${c.name}] ${r.reason}`);
  for (const [k, v] of Object.entries(c.exp)) assert.deepStrictEqual(r[k], v, `[${c.name}] ${k}: ${JSON.stringify(r[k])}`);
  pass++;
}

// الجدول من أماكن الكلام: عنوان الأعمدة فوق، وكل صف حوالين التاريخ (والتفاصيل على أكتر من سطر)
const it = (x, y, text, w) => ({ x, y, w: w || text.length * 5, text });
const page = [
  it(300, 800, '12345678'),
  it(150, 760, 'Date', 20), it(330, 760, 'Transaction Details', 90), it(560, 760, 'Debit', 25), it(700, 760, 'Credit', 30), it(840, 760, 'Balance', 35),
  // صف 1
  it(250, 735, 'POS purchase Apple pay (Domestic)', 170), it(130, 725, '2026/11/29', 60), it(545, 725, '42.00 SAR', 55), it(690, 725, '0.00 SAR', 45), it(825, 725, '12,983.26 SAR', 70),
  it(250, 722, 'Time:17:27:10, Notes:(1111-2222) COFFEE SHOP ABC12', 180), it(250, 713, 'Bra, JEDDAH, SA', 150),
  // صف 2
  it(250, 695, 'Sariee Inward Payments', 120), it(130, 685, '2026/11/29', 60), it(545, 685, '0.00 SAR', 45), it(680, 685, '10,000.00 SAR', 70), it(825, 685, '10,000.26 SAR', 70),
  it(250, 682, 'Time:09:48:24, Notes:PAYROLL-PRJ1-', 170), it(250, 673, 'MODERN TRADING COMPANY-SAMI HASSAN', 180),
  it(330, 640, '2'), // رقم الصفحة
];
const rows = S.extractRows([page]);
assert.strictEqual(rows.length, 2);
assert.strictEqual(rows[0].debit, 42); assert.strictEqual(rows[0].credit, 0);
assert.strictEqual(S.rowToTxn(rows[0]).merchant, 'COFFEE SHOP ABC12 Bra');
assert.strictEqual(rows[1].credit, 10000);
assert.strictEqual(S.rowToTxn(rows[1]).merchant, 'MODERN TRADING COMPANY');
assert.ok(!rows[1].details.join(' ').includes(' 2'), 'رقم الصفحة مش جزء من التفاصيل');
pass += 6;

console.log(`✓ ${pass} tests passed`);
