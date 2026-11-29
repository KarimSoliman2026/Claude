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

  const dayMs = 864e5;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  /**
   * الشهر المالي من قائمة تواريخ بداية (boundaries).
   * كل شهر من بداية لحد البداية اللي بعدها. قبل أول بداية وبعد آخر بداية بنكمّل شهر بشهر.
   * openEnded: آخر شهر يفضل مفتوح لحد ما الراتب الجاي ينزل (لحد 45 يوم)، عشان لو الراتب اتأخر.
   */
  function periodFromBoundaries(d, boundaries, opts) {
    opts = opts || {};
    d = startOfDay(parseDate(d));
    const B = [...new Set(boundaries.map((b) => ymd(startOfDay(parseDate(b)))))].sort().map(parseDate);
    if (d < B[0]) {
      let end = B[0], start = addMonths(end, -1);
      while (d < start) { end = start; start = addMonths(end, -1); }
      return { start, end };
    }
    let i = 0;
    while (i + 1 < B.length && B[i + 1] <= d) i++;
    let start = B[i];
    if (i + 1 < B.length) return { start, end: B[i + 1] };
    let end = addMonths(start, 1);
    const today = startOfDay(opts.today ? parseDate(opts.today) : new Date());
    if (opts.openEnded && end <= today && today < addDays(start, 45) && d <= today) {
      return { start, end: addDays(today, 1), open: true };
    }
    while (d >= end) { start = end; end = addMonths(start, 1); }
    return { start, end };
  }

  /**
   * تواريخ بداية الشهور: auto (أيام الراتب أو يوم ثابت) + manual (اللي المستخدم حددها بنفسه).
   * أي تاريخ يدوي بيلغي أي بداية تلقائية قريبة منه (20 يوم). والتواريخ التلقائية القريبة من بعض
   * (زي راتب + مكافأة بعده بأسبوع) بنعتبرها بداية واحدة.
   */
  function mergeBoundaries(auto, manual, skip) {
    const near = (a, b) => Math.abs(parseDate(a) - parseDate(b)) < 20 * dayMs;
    const sk = new Set(skip || []);
    const man = [...new Set(manual || [])].sort();
    const out = [];
    [...new Set(auto || [])].sort().forEach((a) => {
      if (sk.has(a) || man.some((m) => near(m, a))) return;
      if (out.length && near(out[out.length - 1], a)) return;
      out.push(a);
    });
    return [...out, ...man].sort();
  }

  /** بدايات يوم ثابت كل شهر من تاريخ لتاريخ */
  function fixedStarts(from, to, startDay) {
    let p = periodFor(from, startDay);
    const out = [];
    const end = parseDate(to);
    while (p.start <= end) { out.push(ymd(p.start)); p = { start: p.end, end: addMonths(p.end, 1, startDay) }; }
    return out;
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

  const api = { ymd, parseDate, addMonths, addDays, periodFor, shiftPeriod, periodFromBoundaries, mergeBoundaries, fixedStarts, obligationStatus, payObligation, startOfDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
