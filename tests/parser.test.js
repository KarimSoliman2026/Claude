// تشغيل: node tests/parser.test.js
const assert = require('assert');
const P = require('../parser.js');
const now = new Date(2026, 10, 26, 18, 0);

const cases = [
  {
    sms: 'شراء عبر نقاط البيع\nبطاقة: 4321;مدى-ابل باي\nمبلغ: SAR 20.00\nلدى: ZAID MARKET 0023\nفي: 2026-11-25 14:33',
    exp: { type: 'expense', kind: 'purchase', amount: 20, currency: 'SAR', merchant: 'ZAID MARKET 0023', merchantKey: 'ZAID MARKET', card: '4321', date: '2026-11-25T14:33' },
  },
  {
    sms: 'إيداع راتب\nمبلغ: SAR 12,500.00\nالى: 1234\nالرصيد: SAR 15,320.50\n27/10/26 09:10',
    exp: { type: 'income', kind: 'salary', amount: 12500, balance: 15320.5, merchant: 'راتب', date: '2026-10-27T09:10' },
  },
  {
    sms: 'PoS Purchase\nAmount: 145.75 SAR\nCard: **9876\nAt: ALDREES PETROL STATION\nDate: 24/11/2026 21:05\nBalance: 3,200.00 SAR',
    exp: { type: 'expense', kind: 'purchase', amount: 145.75, merchant: 'ALDREES PETROL STATION', card: '9876', balance: 3200 },
  },
  {
    sms: 'سحب صراف\nبطاقة: 4321\nمبلغ: ٥٠٠ ريال\nمكان: ATM ALRAJHI OLAYA\nالمتاح: ٢٬٣٠٠٫٥٠ ريال',
    exp: { type: 'expense', kind: 'withdrawal', amount: 500, balance: 2300.5, merchant: 'ATM ALRAJHI OLAYA' },
  },
  {
    sms: 'حوالة محلية واردة\nمبلغ: SAR 1,000\nمن: AHMED ALI\nالى: 5566',
    exp: { type: 'income', kind: 'deposit', amount: 1000, merchant: 'AHMED ALI' },
  },
  {
    sms: 'حوالة صادرة\nمبلغ: 300 SAR\nالى: MOHAMED SAMIR\nرسوم: 0.5 SAR',
    exp: { type: 'expense', kind: 'transfer', amount: 300, merchant: 'MOHAMED SAMIR' },
  },
  {
    sms: 'Purchase of SAR 89.00 at FITNESS TIME on 20/11/26. Avl Bal SAR 4,100.00',
    exp: { type: 'expense', kind: 'purchase', amount: 89, merchant: 'FITNESS TIME', balance: 4100 },
  },
  {
    sms: 'تم خصم مبلغ 250 جنيه من بطاقتكم المنتهية ب 1122 لدى كارفور المعادي بتاريخ 22/11/2026',
    exp: { type: 'expense', kind: 'purchase', amount: 250, currency: 'EGP', merchant: 'كارفور المعادي', card: '1122' },
  },
  {
    sms: 'سداد فاتورة\nمبلغ: SAR 230.40\nالمفوتر: STC\nفي: 2026-11-10',
    exp: { type: 'expense', kind: 'bill', amount: 230.4 },
  },
  {
    sms: 'استرداد مبلغ SAR 59.00 من: AMAZON.SA',
    exp: { type: 'income', kind: 'refund', amount: 59, merchant: 'AMAZON.SA' },
  },
];

let pass = 0;
for (const c of cases) {
  const r = P.parse(c.sms, { now });
  assert.ok(r.ok, 'not parsed: ' + c.sms + ' -> ' + r.reason);
  for (const [k, v] of Object.entries(c.exp)) {
    assert.deepStrictEqual(r[k], v, `${k} mismatch for:\n${c.sms}\n got ${JSON.stringify(r[k])}`);
  }
  pass++;
}

// رسائل يجب تجاهلها
for (const s of [
  'رمز التحقق 4821 لعملية شراء بمبلغ 20 SAR لدى ZAID. لا تشاركه',
  'عملية مرفوضة: رصيد غير كاف لشراء SAR 900 لدى NOON',
  'مرحبا بك في تطبيق البنك',
]) {
  assert.strictEqual(P.parse(s, { now }).ok, false, 'should skip: ' + s);
  pass++;
}

assert.strictEqual(P.split('a\nb\n\nc').length, 2);
// ملف الاختصارات: فواصل --- وسطر "وصلت"
const file = '---\nوصلت: ٢٠٢٦-١١-٢٠ ١٩:٤٥\nشراء\nمبلغ: SAR 12\n\nلدى: ZAID\n---\nوصلت: 2026-11-21 08:05\nPurchase SAR 30 at CAFE X\n';
const parts = P.split(file);
assert.strictEqual(parts.length, 2);
const r1 = P.parse(parts[0], { now });
assert.strictEqual(r1.date, '2026-11-20T19:45');
assert.strictEqual(r1.merchant, 'ZAID');
assert.strictEqual(P.parse(parts[1], { now }).date, '2026-11-21T08:05');
pass += 3;
// سطر المرسل من الاختصار
let rs = P.parse('---\nوصلت: Nov 25, 2026 at 2:30 PM\nالمرسل: SNB-AlAhli\nPurchase SAR 50 at NOON', { now });
assert.strictEqual(rs.sender, 'SNB-AlAhli');
assert.strictEqual(rs.merchant, 'NOON');
// تحويل لرقم حساب: يتميّز بآخر 4 أرقام
rs = P.parse('حوالة صادرة\nمبلغ: 1,500 SAR\nمن: 4321\nالى: SA0380000000608010167519', { now });
assert.strictEqual(rs.merchant, 'تحويل إلى 7519');
assert.strictEqual(rs.merchantKey, 'تحويل الي 7519');
rs = P.parse('حوالة واردة\nمبلغ: 2,000 SAR\nمن: 8899\nالى: 4321', { now });
assert.strictEqual(rs.merchant, 'تحويل من 8899');
// تحويل باسم شخص يفضل بالاسم
rs = P.parse('حوالة واردة\nمبلغ: 700 SAR\nمن: SARA AHMED\nالى: 4321', { now });
assert.strictEqual(rs.merchant, 'SARA AHMED');
pass += 6;
// صيغ الراجحي: لدى / ل: / لـ: / المفوتر / الجهة
const mk = (sms) => P.parse(sms, { now });
assert.strictEqual(mk('شراء\nبطاقة:4455;مدى\nمبلغ:SAR 20\nل:بقالة زيد\nفي:25-11-26 21:30').merchant, 'بقالة زيد');
assert.strictEqual(mk('شراء\nعبر:4455;مدى-أبل باي\nبـ:SAR 64.50\nلـ:HUNGERSTATION\nفي:25-11-26').merchant, 'HUNGERSTATION');
assert.strictEqual(mk('شراء\nبطاقة:4455;مدى\nمبلغ:SAR 20\nلدي: CAFE BATEEL\nفي:25-11-26').merchant, 'CAFE BATEEL');
const rb = mk('سداد فاتورة\nمن: 1234\nمبلغ: SAR 230\nالمفوتر: 001 - STC\nالخدمة: فاتورة جوال');
assert.strictEqual(rb.kind, 'bill'); assert.strictEqual(rb.merchant, 'STC');
assert.strictEqual(mk('مدفوعات وزارة الداخلية\nمن:1234\nمبلغ:SAR 300\nالجهة: الجوازات').merchant, 'الجوازات');
assert.strictEqual(mk('تم شراء من ZAID MARKET بمبلغ 20 ريال').merchant, 'ZAID MARKET');
assert.strictEqual(mk('حوالة صادرة\nمبلغ: SAR 300\nل: MOHAMED SAMIR').merchant, 'MOHAMED SAMIR');
// "ل" من غير نقطتين مش اسم مكان
assert.notStrictEqual(mk('تم إيداع مبلغ SAR 100 ل حسابك').merchant, 'حسابك');
// فروع نفس المكان = نفس المفتاح
assert.strictEqual(P.merchantKey('ZAID MARKET RIYADH SA'), 'ZAID MARKET');
assert.strictEqual(P.merchantKey('ZAID MARKET - JEDDAH'), 'ZAID MARKET');
assert.strictEqual(P.merchantKey('بقالة زيد الرياض'), 'بقاله زيد');
assert.strictEqual(P.merchantKey('RIYADH BANK'), 'RIYADH BANK');
assert.strictEqual(P.merchantKey('تحويل الي 7519'), 'تحويل الي 7519');
pass += 14;
// SAB (الأول): "لدي:"
assert.strictEqual(mk('شراء عبر نقاط البيع\nالمبلغ: 25.00 ريال سعودي\nالبطاقة: ***1234\nلدي: ZAID MARKET\nالتاريخ: 01/12/2026 13:45').merchant, 'ZAID MARKET');
assert.strictEqual(mk('شراء عبر الإنترنت\nمبلغ: SAR 99.00\nبطاقة: 1234\nلدي:\nAMAZON SA\nفي: 01-12-26 10:00').merchantKey, 'AMAZON');
assert.strictEqual(mk('شراء SAR 40.00 لدي: HUNGERSTATION بطاقة 1234 في 01/12/26 21:10').merchant, 'HUNGERSTATION');
pass += 3;
// حروف خفية وأشكال حروف مختلفة (ی فارسي، تطويل، مسافات خفية، ﷼)
assert.strictEqual(mk('شراء\nمبلغ: 20 \ufdfc\nلد\u0640ی:\u200b ZAID MARKET').merchant, 'ZAID MARKET');
assert.strictEqual(mk('شراء\nمبلغ: 20 \ufdfc\nلدى: ZAID').currency, 'SAR');
// التعليم: كلمة قبل الاسم
const odd = 'عملية شراء\nبطاقة:4455\nالمبلغ:SAR 30\nالتاجر الشريك: BURGER PLACE\nالوقت:13:00';
let h = P.hintFromLine(odd, 3);
assert.strictEqual(h.label, 'التاجر الشريك'); assert.strictEqual(h.name, 'BURGER PLACE');
assert.strictEqual(P.parse(odd.replace('BURGER PLACE', 'PIZZA X'), { now, hints: { labels: [h.label] } }).merchant, 'PIZZA X');
// التعليم: سطر من غير عنوان
const bare = 'شراء مدى\nSAR 45\nCOFFEE DAY\n01/12/26';
h = P.hintFromLine(bare, 2);
assert.deepStrictEqual(h.template, { first: 'شراء مدى', idx: 2 });
assert.strictEqual(P.parse('شراء مدى\nSAR 12\nTEA HOUSE\n02/12/26', { now, hints: { templates: [h.template] } }).merchant, 'TEA HOUSE');
// سطور الاختصار ما بتتحسبش
assert.deepStrictEqual(P.bodyLines('---\nوصلت: Dec 1, 2026 at 9:00 AM\nالمرسل: AlRajhiBank\nشراء\nلدى: X'), ['شراء', 'لدى: X']);
assert.strictEqual(mk('عملية شراء\nالمبلغ:SAR 30\nالتاجر الشريك: BURGER PLACE').merchant, 'BURGER PLACE');
pass += 8;
// تنسيقات "التاريخ الحالي" الافتراضية في الأيفون
const iso = (d) => d && P.parse('وصلت: ' + d + '\nPurchase SAR 5 at X', { now }).date;
assert.strictEqual(iso('Nov 25, 2026 at 2:30 PM'), '2026-11-25T14:30');
assert.strictEqual(iso('25 Nov 2026 at 14:30'), '2026-11-25T14:30');
assert.strictEqual(iso('November 25, 2026 at 9:05\u202fAM'), '2026-11-25T09:05');
assert.strictEqual(iso('٢٥ نوفمبر ٢٠٢٦ في ٢:٣٠ م'), '2026-11-25T14:30');
assert.strictEqual(iso('25 تشرين الثاني 2026 الساعة 14:30'), '2026-11-25T14:30');
assert.strictEqual(iso('25/11/2026, 14:30'), '2026-11-25T14:30');
assert.strictEqual(iso('11/25/26, 2:30 PM'), '2026-11-25T14:30');
pass += 7;
assert.strictEqual(P.merchantKey('Zaid  Market #12'), 'ZAID MARKET');
pass += 2;
console.log(`✓ ${pass} tests passed`);
