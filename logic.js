/*
 * منطق الحسابات (بدون واجهة): الفترات المالية وحالة الأقساط والتحويش.
 */
(function (root) {
  'use strict';

  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) {
    if (s instanceof Date) return new Date(s);
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(s));
    if (!m) return new Date(s);
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function addMonths(d, n, anchorDay) {
    const day = anchorDay || d.getDate();
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    t.setDate(Math.min(day, daysInMonth(t.getFullYear(), t.getMonth())));
    return t;
  }

  /** الفترة المالية (شهر يبدأ يوم startDay) اللي فيها التاريخ d. النهاية غير شاملة. */
  function periodFor(d, startDay) {
    d = startOfDay(parseDate(d));
    startDay = startDay || 1;
    let start = new Date(d.getFullYear(), d.getMonth(), 1);
    start = addMonths(start, 0, startDay);
    if (d < start) start = addMonths(start, -1, startDay);
    return { start, end: addMonths(start, 1, startDay) };
  }
  function shiftPeriod(p, n, startDay) {
    const start = addMonths(p.start, n, startDay || 1);
    return { start, end: addMonths(start, 1, startDay || 1) };
  }

  /**
   * حالة القسط في الدورة الحالية.
   * obl: {amount, everyMonths, nextDue:'YYYY-MM-DD', contributions:[{amount, cycleDue}]}
   */
  function obligationStatus(obl, today) {
    today = startOfDay(today ? parseDate(today) : new Date());
    const every = Math.max(1, +obl.everyMonths || 1);
    const due = parseDate(obl.nextDue);
    const dueDay = +obl.dueDay || due.getDate();
    const cycleStart = addMonths(due, -every, dueDay);
    const amount = +obl.amount || 0;
    const share = amount / every;

    // عدد الشهور اللي بدأت من الدورة (شامل الشهر الحالي)
    let monthsStarted = 0;
    const slots = [];
    for (let k = 0; k < every; k++) {
      const s = addMonths(cycleStart, k, dueDay);
      if (s <= today) monthsStarted++;
      slots.push({ start: s });
    }
    const saved = (obl.contributions || [])
      .filter((c) => c.cycleDue === obl.nextDue)
      .reduce((a, c) => a + (+c.amount || 0), 0);
    const expected = Math.min(amount, share * monthsStarted);
    const shortfall = Math.max(0, expected - saved);
    const remaining = Math.max(0, amount - saved);
    const overdue = today > due;
    const daysLeft = Math.round((due - today) / 864e5);
    const monthsAhead = Math.max(0, every - monthsStarted); // شهور جاية لسه مبدأتش
    const perMonthAfter = monthsAhead > 0 ? Math.max(0, remaining - shortfall) / monthsAhead : 0;

    slots.forEach((s, k) => {
      const needed = share * (k + 1) - 0.005;
      s.state = saved >= needed ? 'done' : s.start <= today ? 'miss' : 'future';
    });

    const r2 = (x) => Math.round(x * 100) / 100;
    return {
      cycleStart: ymd(cycleStart), due: ymd(due), every, share: r2(share), monthsStarted,
      expected: r2(expected), saved: r2(saved), shortfall: r2(shortfall), remaining: r2(remaining),
      overdue, daysLeft, perMonthAfter: r2(perMonthAfter), slots,
      state: overdue && remaining > 0 ? 'late' : shortfall > 0.009 ? 'warn' : 'ok',
    };
  }

  /** تسجيل دفع القسط: نقل الدورة للموعد اللي بعده. */
  function payObligation(obl, payment) {
    obl.payments = obl.payments || [];
    obl.payments.push(Object.assign({ cycleDue: obl.nextDue }, payment));
    const due = parseDate(obl.nextDue);
    obl.nextDue = ymd(addMonths(due, +obl.everyMonths || 1, +obl.dueDay || due.getDate()));
    return obl;
  }

  const api = { ymd, parseDate, addMonths, periodFor, shiftPeriod, obligationStatus, payObligation, startOfDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
