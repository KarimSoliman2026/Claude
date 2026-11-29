// تشغيل: node tests/logic.test.js
const assert = require('assert');
const L = require('../logic.js');

// فترة تبدأ يوم 27
let p = L.periodFor('2026-11-26', 27);
assert.strictEqual(L.ymd(p.start), '2026-10-27');
assert.strictEqual(L.ymd(p.end), '2026-11-27');
p = L.periodFor('2026-11-27', 27);
assert.strictEqual(L.ymd(p.start), '2026-11-27');
p = L.periodFor('2026-03-05', 31);
assert.strictEqual(L.ymd(p.start), '2026-02-28');
assert.strictEqual(L.ymd(L.shiftPeriod(L.periodFor('2026-11-10', 1), -1).start), '2026-10-01');

// قسط ربع سنوي 3000 مستحق 1 ديسمبر -> بدأت الدورة 1 سبتمبر
const q = { amount: 3000, everyMonths: 3, nextDue: '2026-12-01', contributions: [{ amount: 1000, cycleDue: '2026-12-01' }] };
let s = L.obligationStatus(q, '2026-11-26');
assert.strictEqual(s.cycleStart, '2026-09-01');
assert.strictEqual(s.monthsStarted, 3);
assert.strictEqual(s.expected, 3000);
assert.strictEqual(s.saved, 1000);
assert.strictEqual(s.shortfall, 2000);
assert.strictEqual(s.state, 'warn');
assert.deepStrictEqual(s.slots.map((x) => x.state), ['done', 'miss', 'miss']);

s = L.obligationStatus(q, '2026-09-15');
assert.strictEqual(s.expected, 1000);
assert.strictEqual(s.shortfall, 0);
assert.strictEqual(s.perMonthAfter, 1000);
assert.strictEqual(s.state, 'ok');

s = L.obligationStatus(q, '2026-12-03');
assert.strictEqual(s.state, 'late');

L.payObligation(q, { date: '2026-12-01', amount: 3000 });
assert.strictEqual(q.nextDue, '2027-03-01');
s = L.obligationStatus(q, '2026-12-05');
assert.strictEqual(s.saved, 0); // التحويش القديم خاص بالدورة اللي اتدفعت

// شهري يوم 31
const m = { amount: 900, everyMonths: 1, nextDue: '2026-01-31', dueDay: 31, contributions: [] };
L.payObligation(m, {});
assert.strictEqual(m.nextDue, '2026-02-28');
L.payObligation(m, {});
assert.strictEqual(m.nextDue, '2026-03-31');

// شهور حسب نزول الراتب (بدري/متأخر)
const B = ['2026-08-27', '2026-09-24', '2026-10-29'];
const pf = (d, o) => { const r = L.periodFromBoundaries(d, B, o); return L.ymd(r.start) + '..' + L.ymd(r.end) + (r.open ? ' open' : ''); };
assert.strictEqual(pf('2026-09-30'), '2026-09-24..2026-10-29');
assert.strictEqual(pf('2026-09-25'), '2026-09-24..2026-10-29');
assert.strictEqual(pf('2026-09-23'), '2026-08-27..2026-09-24');
assert.strictEqual(pf('2026-08-01'), '2026-07-27..2026-08-27');
// الراتب لسه ما نزلش (النهارده 30 نوفمبر): الشهر يفضل مفتوح
assert.strictEqual(pf('2026-11-30', { openEnded: true, today: '2026-11-30' }), '2026-10-29..2026-12-01 open');
assert.strictEqual(pf('2026-11-30', { today: '2026-11-30' }), '2026-11-29..2026-12-29');
// دمج: مكافأة بعد الراتب بأسبوع مش بداية شهر، والتاريخ اليدوي بيغلب التلقائي
assert.deepStrictEqual(L.mergeBoundaries(['2026-09-24', '2026-10-01', '2026-10-29'], ['2026-10-26'], []), ['2026-09-24', '2026-10-26']);
assert.deepStrictEqual(L.mergeBoundaries(['2026-09-24', '2026-10-29'], [], ['2026-10-29']), ['2026-09-24']);
assert.deepStrictEqual(L.fixedStarts('2026-09-10', '2026-11-30', 27), ['2026-08-27', '2026-09-27', '2026-10-27', '2026-11-27']);

console.log('✓ logic tests passed');
