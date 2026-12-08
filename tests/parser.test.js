// تشغيل: node tests/parser.test.js
// الرسايل هنا بنفس شكل رسايل الراجحي الحقيقية بالظبط (السطور، العناوين اللازقة، علامة الاتجاه الخفية قبل التاريخ)
// بس الأسامي وأرقام البطاقات والحسابات والمبالغ متغيرة.
const assert = require('assert');
const P = require('../parser.js');
const now = new Date(2026, 11, 7, 12, 0);
const LRM = '؜'; // علامة خفية بتيجي قبل التاريخ في رسايل الراجحي

const cases = [
  {
    name: 'شراء PoS',
    sms: `شراء PoS\nعبر:4321;مدى-ابل باي\nبـSAR 210.45\nلـZAID MARKET A\n${LRM}6/12/26 19:26`,
    exp: { type: 'expense', kind: 'purchase', amount: 210.45, currency: 'SAR', merchant: 'ZAID MARKET A', card: '4321', date: '2026-12-06T19:26' },
  },
  {
    name: 'شراء انترنت (المبلغ في أول سطر)',
    sms: `شراء انترنت بـSR 80 \nعبر4321;مدى-ابل باي\nمن7777\nلـFASHION STORE\n${LRM}5/12/26 18:51`,
    exp: { type: 'expense', kind: 'purchase', amount: 80, merchant: 'FASHION STORE', card: '4321', date: '2026-12-05T18:51' },
  },
  {
    name: 'شراء PoS - محطة برقم فرع',
    sms: `شراء PoS\nعبر:4321;مدى-ابل باي\nبـSAR 60.10\nلـPETROL STATION 7\n${LRM}5/12/26 11:37`,
    exp: { kind: 'purchase', amount: 60.1, merchant: 'PETROL STATION 7', merchantKey: 'PETROL STATION' },
  },
  {
    name: 'شراء انترنت (الشكل القديم: بطاقة/مبلغ/لدى/في) وتاريخ سنة/شهر/يوم',
    sms: 'شراء انترنت\nبطاقة:4321;مدى\nمن:7777\nمبلغ:SAR 9.99\nلدى:STORE.COM/BILL\nفي:26/12/4 13:26',
    exp: { kind: 'purchase', amount: 9.99, merchant: 'STORE.COM/BILL', card: '4321', date: '2026-12-04T13:26' },
  },
  {
    name: 'حوالة داخلية صادرة لشخص',
    sms: 'حوالة داخلية صادرة بـSR 350\nمن7777\nلـ1234;محمد علي حسن\n26/12/3 08:30',
    exp: { type: 'expense', kind: 'transfer', amount: 350, merchant: 'محمد علي حسن', date: '2026-12-03T08:30' },
  },
  {
    name: 'قسط تمويل (المبلغ المتبقي مش هو المبلغ)',
    sms: `خصم: قسط تمويل 012\nمن: 7777\nالقسط: 1200.50 SAR\nالمبلغ المتبقي: 50000.00 SAR\n${LRM}1/12/26 20:29`,
    exp: { type: 'expense', kind: 'installment', amount: 1200.5, merchant: 'قسط تمويل 012', date: '2026-12-01T20:29' },
  },
  {
    name: 'حوالة محلية صادرة برسوم',
    sms: 'حوالة محلية صادرة بـSR 800\nمن7777\nلـ2222;SAMI HASSAN\nرسوم:SR 0.58\n26/12/1 19:10',
    exp: { kind: 'transfer', amount: 800, fee: 0.58, merchant: 'SAMI HASSAN' },
  },
  {
    name: 'سحب صراف',
    sms: `سحب:صراف آلي بSR 200\nعبر4321;مدى\nمنKING ROAD BR. DRIVE-UP\n${LRM}21/11/26 20:06`,
    exp: { type: 'expense', kind: 'withdrawal', amount: 200, merchant: 'KING ROAD BR. DRIVE-UP', date: '2026-11-21T20:06' },
  },
  {
    name: 'مدفوعات حكومية (رقم الفاتورة مش مبلغ)',
    sms: 'مدفوعات وزارة الداخلية-المخالفات المرورية\nمن:7777\nمبلغ:SR 150\nرقم الفاتورة:1234567890\n26/11/13 09:18',
    exp: { type: 'expense', kind: 'bill', amount: 150, merchant: 'وزارة الداخلية-المخالفات المرورية', date: '2026-11-13T09:18' },
  },
  {
    name: 'خصم نهائي من التفويض',
    sms: 'خصم نهائي من التفويض عبر الانترنت\nبطاقة:4321;مدى\nمن7777\nمبلغ:SR 15.20\nلدى:RIDE APP\n26/11/4 16:00',
    exp: { type: 'expense', kind: 'purchase', amount: 15.2, merchant: 'RIDE APP', card: '4321' },
  },
  {
    name: 'حوالة محلية واردة (الراتب من الشركة)',
    sms: 'حوالة محلية واردة بـSR 10000\nلـ7777\nمن;MODERN TRADING COMPANY\n26/10/28 09:47',
    exp: { type: 'income', kind: 'deposit', amount: 10000, merchant: 'MODERN TRADING COMPANY', date: '2026-10-28T09:47' },
  },
  {
    name: 'مع سطور الاختصار (وصلت/المرسل)',
    sms: `---\nوصلت: Dec 6, 2026 at 7:27 PM\nالمرسل: AlRajhiBank\nشراء PoS\nعبر:4321;مدى-ابل باي\nبـSAR 33\nلـCOFFEE PLACE\n${LRM}6/12/26 19:26`,
    exp: { amount: 33, merchant: 'COFFEE PLACE', sender: 'AlRajhiBank', date: '2026-12-06T19:26' },
  },
  // أشكال عامة (بنوك تانية / سطر واحد)
  {
    name: 'سطر واحد إنجليزي',
    sms: 'Purchase of SAR 89.00 at FITNESS TIME on 20/11/26. Avl Bal SAR 4,100.00',
    exp: { kind: 'purchase', amount: 89, merchant: 'FITNESS TIME', balance: null },
  },
  {
    name: 'لدي: (SAB)',
    sms: 'شراء عبر نقاط البيع\nالمبلغ: 25.00 ريال سعودي\nالبطاقة: ***1234\nلدي: ZAID MARKET\nالتاريخ: 01/12/2026 13:45',
    exp: { kind: 'purchase', amount: 25, merchant: 'ZAID MARKET', card: '1234', date: '2026-12-01T13:45' },
  },
  {
    name: 'رصيد بعد المبلغ',
    sms: 'سحب صراف\nبطاقة: 4321\nمبلغ: ٥٠٠ ريال\nمكان: ATM ALRAJHI\nالمتاح: ٢٬٣٠٠٫٥٠ ريال',
    exp: { kind: 'withdrawal', amount: 500, balance: 2300.5 },
  },
];

let pass = 0;
for (const c of cases) {
  const r = P.parse(c.sms, { now });
  assert.ok(r.ok, `[${c.name}] مااتقريتش: ${r.reason}`);
  for (const [k, v] of Object.entries(c.exp)) {
    assert.deepStrictEqual(r[k], v, `[${c.name}] ${k}: المتوقع ${JSON.stringify(v)} والناتج ${JSON.stringify(r[k])}`);
  }
  pass++;
}

// رسايل لازم تتجاهل
for (const s of ['رمز التحقق 4821 لعملية شراء بمبلغ 20 SAR لدى ZAID. لا تشاركه', 'عملية مرفوضة: رصيد غير كاف لشراء SAR 900 لدى NOON', 'مرحبا بك في تطبيق البنك']) {
  assert.strictEqual(P.parse(s, { now }).ok, false, 'لازم تتجاهل: ' + s);
  pass++;
}

// التاريخ: يوم/شهر/سنة و سنة/شهر/يوم، والأقرب لوقت وصول الرسالة
const d = (s, when) => P.parse(`شراء PoS\nبـSAR 1\nلـX\n${s}`, { now: when || now }).date;
assert.strictEqual(d('6/12/26 19:26'), '2026-12-06T19:26');
assert.strictEqual(d('26/12/4 13:26'), '2026-12-04T13:26');
assert.strictEqual(d('26/11/26 10:00'), '2026-11-26T10:00');
assert.strictEqual(d('26/12/5 10:00', new Date(2026, 11, 6)), '2026-12-05T10:00'); // مش 26 ديسمبر 2005
pass += 4;

// سطر "وصلت" بأي تنسيق من الأيفون
const rec = (v) => P.parse(`وصلت: ${v}\nشراء\nمبلغ: SAR 5\nلدى: X`, { now }).date;
assert.strictEqual(rec('Nov 25, 2026 at 2:30 PM'), '2026-11-25T14:30');
assert.strictEqual(rec('٢٥ نوفمبر ٢٠٢٦ في ٢:٣٠ م'), '2026-11-25T14:30');
pass += 2;

// تقسيم الرسايل
assert.strictEqual(P.split('a\nb\n\nc').length, 2);
assert.strictEqual(P.split('---\nوصلت: x\nشراء\n\nسطر\n---\nوصلت: y\nشراء').length, 2);
assert.strictEqual(P.merchantKey('Zaid  Market #12'), 'ZAID MARKET');
assert.strictEqual(P.merchantKey('ZAID MARKET RIYADH'), 'ZAID MARKET RIYADH'); // ما بنشيلش أسامي مدن
assert.deepStrictEqual(P.bodyLines('---\nوصلت: Dec 1\nالمرسل: Bank\nشراء\nلدى: X'), ['شراء', 'لدى: X']);
pass += 5;

console.log(`✓ ${pass} tests passed`);
