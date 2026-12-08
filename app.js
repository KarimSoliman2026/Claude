/* مصروفي — الواجهة والبيانات */
(function () {
  'use strict';
  const P = window.SmsParser;
  const L = window.Logic;
  const STORE_KEY = 'masroufi.v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const DEFAULT_CATS = [
    ['groceries', 'بقالة', '🛒', 'expense'], ['fuel', 'بنزين', '⛽', 'expense'], ['food', 'مطاعم وكافيهات', '🍔', 'expense'],
    ['gym', 'جيم', '🏋️', 'expense'], ['installments', 'أقساط', '🏦', 'expense'], ['bills', 'فواتير', '💡', 'expense'],
    ['shopping', 'تسوق', '🛍️', 'expense'], ['health', 'صحة', '💊', 'expense'], ['transport', 'مواصلات', '🚗', 'expense'],
    ['cash', 'سحب نقدي', '💵', 'expense'], ['transfer_out', 'تحويلات', '↗️', 'expense'], ['other', 'أخرى', '📦', 'expense'],
    ['salary', 'راتب', '💰', 'income'], ['transfer_in', 'تحويل وارد', '↙️', 'income'], ['refund', 'استرداد', '↩️', 'income'],
    ['other_income', 'دخل آخر', '➕', 'income'], ['personal', 'مصروفي الشخصي', '👛', 'expense'], ['fees', 'رسوم بنكية', '🏧', 'expense'],
    ['wife', 'سلفة: مراتي', '👩', 'transfer'],
    ['own_transfer', 'تحويل بين حساباتي', '🔁', 'transfer'], ['card_payment', 'سداد البطاقة الائتمانية', '💳', 'transfer'],
  ].map(([id, name, icon, kind]) => (id === 'wife' ? { id, name, icon, kind, debtId: 'd_wife' } : { id, name, icon, kind }));
  const DEFAULT_DEBTS = [{ id: 'd_wife', name: 'مراتي', icon: '👩', direction: 'owe', categoryId: 'wife' }];
  const KIND_DEFAULT_CAT = { salary: 'salary', refund: 'refund', withdrawal: 'cash', installment: 'installments', fee: 'fees' };
  const CUR_LABEL = { SAR: 'ر.س', EGP: 'ج.م', AED: 'د.إ', KWD: 'د.ك', USD: '$', EUR: '€' };
  const KIND_LABEL = { purchase: 'شراء', withdrawal: 'سحب', deposit: 'إيداع', salary: 'راتب', transfer: 'تحويل', bill: 'سداد', refund: 'استرداد', installment: 'قسط', fee: 'رسوم', manual: 'يدوي' };

  // ---------- التخزين ----------
  let state = load();
  function blank() {
    return { version: 6, txns: [], categories: DEFAULT_CATS.map((c) => Object.assign({}, c)), rules: {}, aliases: {}, obligations: [], accounts: [],
      debts: DEFAULT_DEBTS.map((d) => Object.assign({}, d)), settings: { startDay: 1, currency: 'SAR', periodMode: 'salary', periodStarts: [], periodSkips: [] } };
  }
  /** يكمّل أي بيانات قديمة بالحاجات الجديدة (أقسام افتراضية جديدة، الحسابات) */
  function migrate(s) {
    const st = Object.assign(blank(), s, { settings: Object.assign(blank().settings, s.settings) });
    st.accounts = st.accounts || [];
    st.aliases = st.aliases || {};
    if (!(st.version >= 2)) {
      DEFAULT_CATS.forEach((c) => { if (!st.categories.some((x) => x.id === c.id)) st.categories.push(c); });
      st.version = 2;
    }
    if (st.version < 3) {
      // "من فلوس مراتي" بقت سلفة: مش دخل، بتتسجل عليك لحد ما ترجّعها
      st.debts = s.debts || [];
      const w = st.categories.find((c) => c.id === 'wife');
      if (w && !st.debts.some((d) => d.categoryId === 'wife')) {
        Object.assign(w, { name: 'سلفة: مراتي', kind: 'transfer', debtId: 'd_wife' });
        st.debts.push(Object.assign({}, DEFAULT_DEBTS[0]));
      }
      st.version = 3;
    }
    st.debts = st.debts || [];
    if (st.version < 6) {
      // أقسام افتراضية جديدة (رسوم بنكية)
      DEFAULT_CATS.forEach((c) => { if (!st.categories.some((x) => x.id === c.id) && !c.debtId) st.categories.push(Object.assign({}, c)); });
    }
    if (st.version < 5) {
      // دفتر التجار: مفتاح المكان = اسمه زي ما البنك كاتبه (ثابت)، والاسم اللي انت اخترته في aliases
      st.txns.forEach((t) => { if (!t.bankName) t.bankName = t.merchant; t.pending = false; });
      delete st.parseHints;
      delete st.settings.salaryAmount;
    }
    if (st.version < 4) {
      // مفاتيح الأماكن اتحسّنت (فروع المدن بقت مكان واحد): نحدّث العمليات والقواعد المتعلَّمة
      st.txns.forEach((t) => { if (t.merchant && !String(t.merchantKey || '').startsWith('__')) t.merchantKey = P.merchantKey(t.merchant); });
      const rules = {};
      Object.entries(st.rules || {}).forEach(([k, v]) => { const nk = P.merchantKey(k); if (!(nk in rules)) rules[nk] = v; });
      st.rules = rules;
      (st.obligations || []).forEach((o) => { if (o.merchantName) o.merchantKey = P.merchantKey(o.merchantName); });
      st.version = 4;
    }
    st.version = 6;
    return st;
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.txns) return migrate(s);
    } catch (e) { /* ignore */ }
    return blank();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { toast('⚠️ تعذّر الحفظ على الجهاز — خد نسخة احتياطية'); }
  }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ }

  // ---------- أدوات ----------
  const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const money = (v, cur) => '<span class="num">' + nf.format(Math.round((v || 0) * 100) / 100) + '</span> ' + (CUR_LABEL[cur || state.settings.currency] || cur || '');
  const dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
  const dayFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const monthFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
  const shortMonth = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'short' });
  const cat = (id) => state.categories.find((c) => c.id === id);
  const acc = (id) => state.accounts.find((a) => a.id === id);
  const isNeutral = (t) => { const c = cat(t.categoryId); return !!c && c.kind === 'transfer'; };
  const KIND_NAME = { expense: 'مصروف', income: 'دخل', transfer: 'محايد' };
  const debtOf = (t) => state.debts.find((d) => d.categoryId && d.categoryId === t.categoryId);
  /** رصيد السلفة: owe = أنا عليا (اللي جالي − اللي رجّعته)، owed = ليا عند حد */
  function debtStatus(d) {
    let inSum = 0, outSum = 0;
    const list = state.txns.filter((t) => t.categoryId === d.categoryId);
    list.forEach((t) => { if (t.type === 'income') inSum += t.amount; else outSum += t.amount; });
    const taken = d.direction === 'owed' ? outSum : inSum;
    const back = d.direction === 'owed' ? inSum : outSum;
    return { list, taken, back, balance: Math.round((taken - back) * 100) / 100 };
  }
  const hashRaw = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  // ---------- الفترة ----------
  const SALARY_CAT = 'salary';
  /** بدايات الشهور: أيام نزول الراتب (أو يوم ثابت)، واللي المستخدم عدّله بإيده بيغلب */
  function boundaries() {
    const s = state.settings;
    const today = new Date();
    const first = state.txns.length ? state.txns[state.txns.length - 1].date.slice(0, 10) : L.ymd(today);
    let auto = s.periodMode === 'day' ? [] : state.txns.filter((t) => t.categoryId === SALARY_CAT).map((t) => t.date.slice(0, 10));
    if (!auto.length) auto = L.fixedStarts(L.addMonths(L.parseDate(first), -1), L.addMonths(today, 2), s.startDay || 1);
    return L.mergeBoundaries(auto, s.periodStarts, s.periodSkips);
  }
  const salaryMode = () => state.settings.periodMode !== 'day' && state.txns.some((t) => t.categoryId === SALARY_CAT);
  const periodAt = (d) => L.periodFromBoundaries(d, boundaries(), { openEnded: salaryMode() });
  let periodAnchor = new Date();
  let period = periodAt(periodAnchor);
  function periodLabel(p) {
    const last = L.addDays(p.end, -1);
    if (p.open) return dateFmt.format(p.start) + ' – لحد النهارده';
    if (p.start.getDate() === 1 && L.addDays(p.end, 0).getDate() === 1) return monthFmt.format(p.start);
    return dateFmt.format(p.start) + ' – ' + dateFmt.format(last);
  }
  const inPeriod = (t, p) => { const d = L.parseDate(t.date); return d >= p.start && d < p.end; };

  // ---------- التصنيف والتعلّم ----------
  const senderKey = (s) => String(s || '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  const listOf = (v) => String(v || '').split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);

  /** الحساب/البطاقة: آخر 4 أرقام البطاقة الأول (أدق)، وبعدين اسم المرسل */
  function matchAccount(t) {
    if (t.card) {
      const a = state.accounts.find((a) => (a.cards || []).includes(t.card));
      if (a) return a;
    }
    const k = senderKey(t.sender);
    if (k) return state.accounts.find((a) => (a.senders || []).some((x) => senderKey(x) === k)) || null;
    return null;
  }
  function reassignAccounts() {
    state.txns.forEach((t) => { if (!t.accountLocked) { const a = matchAccount(t); t.accountId = a ? a.id : null; } });
  }
  const catFits = (c, t) => c && (c.kind === t.type || c.kind === 'transfer');

  // أسماء عامة من غير جهة واضحة: ما بتتحفظش في الدفتر
  const GENERIC_KEYS = new Set(['ايداع', 'تحويل', 'غير معروف', 'استرداد', 'سحب نقدي', 'قسط', 'راتب']);
  const inBook = (key) => !GENERIC_KEYS.has(key) && Object.prototype.hasOwnProperty.call(state.rules, key);

  function guessCategory(t) {
    if (state.rules[t.merchantKey]) return state.rules[t.merchantKey];
    const a = acc(t.accountId);
    if (a && a.defaultCategoryId && catFits(cat(a.defaultCategoryId), t)) return a.defaultCategoryId;
    return KIND_DEFAULT_CAT[t.kind] || null;
  }
  /** دفتر التجار: القسم والاسم اللي انت اخترتهم لمكان، بيتطبقوا على كل رسايله اللي فاتت واللي جاية */
  function learn(merchantKey, categoryId) {
    if (GENERIC_KEYS.has(merchantKey)) return 0;
    state.rules[merchantKey] = categoryId;
    let n = 0;
    state.txns.forEach((t) => { if (t.merchantKey === merchantKey) { if (t.categoryId !== categoryId) n++; t.categoryId = categoryId; t.pending = false; } });
    return n;
  }
  function renamePlace(merchantKey, name) {
    if (GENERIC_KEYS.has(merchantKey)) return;
    const bank = (state.txns.find((t) => t.merchantKey === merchantKey) || {}).bankName;
    if (!name || name === bank) delete state.aliases[merchantKey];
    else state.aliases[merchantKey] = name;
    state.txns.forEach((t) => { if (t.merchantKey === merchantKey) t.merchant = name || t.bankName || t.merchant; });
  }

  function linkToObligation(t) {
    if (t.type !== 'expense') return null;
    const o = state.obligations.find((o) => o.merchantKey && o.merchantKey === t.merchantKey);
    if (!o) return null;
    const st = L.obligationStatus(o, t.date);
    const d = L.parseDate(t.date);
    const windowStart = L.addMonths(L.parseDate(st.cycleStart), 0); windowStart.setDate(windowStart.getDate() - 20);
    if (d < windowStart) return null;
    L.payObligation(o, { date: t.date.slice(0, 10), amount: t.amount, txnId: t.id });
    if (!t.categoryId) t.categoryId = o.categoryId || 'installments';
    return o;
  }

  /** إضافة رسائل: ترجع {added:[], dups, skipped:[]} */
  function importMessages(texts) {
    const known = new Set(state.txns.map((t) => hashRaw(t.raw)).filter(Boolean));
    const res = { added: [], dups: 0, skipped: [], paid: [], newAccounts: [] };
    for (const raw of texts) {
      const r = P.parse(raw, { defaultCurrency: state.settings.currency });
      if (!r.ok) { res.skipped.push(r); continue; }
      const h = hashRaw(r.raw);
      if (known.has(h)) { res.dups++; continue; }
      known.add(h);
      const t = {
        id: uid(), date: r.date, type: r.type, kind: r.kind, amount: r.amount, currency: r.currency,
        merchant: state.aliases[r.merchantKey] || r.merchant, bankName: r.merchant,
        merchantKey: r.merchantKey, card: r.card, fee: r.fee, balance: r.balance, raw: r.raw, source: 'sms',
        sender: r.sender || '',
      };
      let a = matchAccount(t);
      if (!a && t.sender) {
        // مرسل جديد: نعمله حساب باسمه، والمستخدم يسمّيه بعدين
        a = { id: uid(), name: t.sender, icon: '🏦', senders: [t.sender], cards: [], defaultCategoryId: '', auto: true };
        state.accounts.push(a);
        res.newAccounts.push(a.name);
      }
      t.accountId = a ? a.id : null;
      t.categoryId = guessCategory(t);
      // مكان مش في الدفتر = رسالة جديدة لازم تتأكد الأول (السحب من الصراف بيتسجل على طول)
      t.pending = !inBook(t.merchantKey) && t.kind !== 'withdrawal';
      if (!t.pending) { const o = linkToObligation(t); if (o) res.paid.push(o.name); }
      state.txns.push(t);
      res.added.push(t);
    }
    state.txns.sort((a, b) => (a.date < b.date ? 1 : -1));
    save();
    return res;
  }

  // ---------- الرسم ----------
  function render() {
    period = periodAt(periodAnchor);
    $('#periodLabel').textContent = periodLabel(period) + ' ▾';
    $('#nextPeriod').disabled = period.end > L.startOfDay(new Date());
    renderHome(); renderLimits(); checkLimitAlerts(); renderInbox(); renderTxns(); renderDetail(); renderAnalysis(); renderObl(); renderDebts(); renderSettings(); renderBadges(); renderMerchantList();
  }

  function totals(p) {
    const list = state.txns.filter((t) => !t.pending && inPeriod(t, p));
    const counted = list.filter((t) => !isNeutral(t));
    const inc = counted.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0);
    const exp = counted.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0);
    const moved = list.filter((t) => isNeutral(t) && !debtOf(t)).reduce((a, t) => a + (t.type === 'expense' ? t.amount : 0), 0);
    return { list, counted, inc, exp, net: inc - exp, moved };
  }

  function oblTotals() {
    const today = new Date();
    return state.obligations.reduce((a, o) => {
      const s = L.obligationStatus(o, today);
      a.expected += s.expected; a.saved += s.saved; a.shortfall += s.shortfall;
      if (s.state === 'late') a.late++;
      return a;
    }, { expected: 0, saved: 0, shortfall: 0, late: 0 });
  }

  function breakdown(list, type, keyFn, labelFn) {
    const by = new Map();
    list.filter((t) => t.type === type && !isNeutral(t)).forEach((t) => {
      const k = keyFn ? keyFn(t) : t.categoryId || '__none';
      by.set(k, (by.get(k) || 0) + t.amount);
    });
    const total = [...by.values()].reduce((a, b) => a + b, 0);
    const rows = [...by.entries()].sort((a, b) => b[1] - a[1]);
    if (!rows.length) return '<div class="empty">مفيش عمليات في الفترة دي</div>';
    return rows.map(([id, v]) => {
      const c = labelFn ? labelFn(id) : cat(id);
      const pct = total ? Math.round((v / total) * 100) : 0;
      return `<div class="bar-row" ${labelFn ? `data-acc="${esc(id)}"` : `data-cat="${esc(id)}"`}>
        <div class="label"><span>${c ? esc(c.icon) : '❓'}</span><span>${c ? esc(c.name) : labelFn ? 'حساب مش محدد' : 'غير مصنّف'}</span></div>
        <div class="val">${money(v)}<small>${pct}%</small></div>
        <div class="bar"><i style="width:${pct}%;${c ? '' : 'background:var(--warn)'}"></i></div></div>`;
    }).join('');
  }

  function renderHome() {
    const { list, inc, exp, net, moved } = totals(period);
    renderPeriodHint(inc);
    $('#sumIncome').innerHTML = money(inc);
    $('#sumExpense').innerHTML = money(exp);
    $('#sumNet').innerHTML = money(net);
    $('#sumNet').classList.toggle('neg', net < 0);
    $('#catBreakdown').innerHTML = breakdown(list, 'expense');
    $('#incBreakdown').innerHTML = breakdown(list, 'income');
    const ac = $('#accCard');
    if (state.accounts.length) {
      ac.hidden = false;
      $('#accBreakdown').innerHTML = breakdown(list, 'expense', (t) => t.accountId || '__none', acc) +
        (moved ? `<div class="hint" style="margin:6px 0 0">🔁 حوّلت بين حساباتك ${money(moved)}، ودي مش محسوبة دخل ولا مصروف</div>` : '');
    } else ac.hidden = true;

    const ot = oblTotals();
    const rc = $('#reserveCard');
    if (state.obligations.length) {
      rc.hidden = false;
      rc.classList.toggle('alert', ot.shortfall > 0);
      rc.classList.toggle('danger', ot.late > 0);
      rc.innerHTML = `<h2>🏦 الأقساط</h2>
        <div class="line"><span>المفروض تكون حوّشت لحد النهارده</span><b>${money(ot.expected)}</b></div>
        <div class="line"><span>حوّشت فعلاً</span><b>${money(ot.saved)}</b></div>
        <div class="line"><span>ناقصك عشان تعوّض</span><b>${money(ot.shortfall)}</b></div>
        <div class="line big"><span>المتبقي بعد التعويض</span><b>${money(net - ot.shortfall)}</b></div>
        ${ot.late ? `<div>⛔ عندك ${ot.late} قسط متأخر</div>` : ''}`;
    } else {
      rc.hidden = false; rc.classList.remove('alert', 'danger');
      rc.innerHTML = `<h2>🏦 الأقساط</h2><p class="hint">ضيف أقساطك الشهرية أو الربع سنوية عشان التطبيق يتابع معاك التحويش.</p>
        <button class="btn small" data-go="obl">إضافة قسط</button>`;
    }
    renderInboxCard();
    $('#startCard').hidden = state.txns.length > 0;
    const owe = state.debts.map((d) => [d, debtStatus(d)]).filter(([, s]) => Math.abs(s.balance) > 0.009);
    const dc = $('#debtCard');
    dc.hidden = !owe.length;
    dc.innerHTML = '<h2>💸 السلف</h2>' + owe.map(([d, s]) =>
      `<div class="line" data-go="obl"><span>${esc(d.icon)} ${d.direction === 'owed' ? 'ليك عند ' : 'عليك لـ'}${esc(d.name)}</span><b>${money(Math.abs(s.balance))}</b></div>`).join('');
  }

  function renderDebts() {
    $('#debtList').innerHTML = state.debts.length ? state.debts.map((d) => {
      const s = debtStatus(d);
      const owe = d.direction !== 'owed';
      const pct = s.taken ? Math.min(100, (s.back / s.taken) * 100) : 0;
      const hist = s.list.slice(0, 6).map((t) => {
        const isTake = owe ? t.type === 'income' : t.type === 'expense';
        return `<div class="hist" data-txn="${esc(t.id)}"><span>${isTake ? (owe ? '⬇️ أخدت' : '⬆️ سلّفت') : (owe ? '⬆️ رجّعت' : '⬇️ رجعلك')}
          <small>${dateFmt.format(L.parseDate(t.date))}${t.source === 'manual' ? ' · يدوي' : ''}</small></span><b>${money(t.amount)}</b></div>`;
      }).join('');
      const status = s.balance > 0.009
        ? `<div class="status warn">${owe ? 'لسه عليك' : 'لسه ليك'} <b>${money(s.balance)}</b></div>`
        : s.taken ? `<div class="status ok">✅ ${owe ? 'رجّعت كل اللي عليك' : 'رجعلك كل اللي ليك'}</div>` : '<div class="hint">لسه مفيش حاجة متسجلة</div>';
      return `<div class="debt">
        <div class="head"><b>${esc(d.icon)} ${owe ? 'سلفة من' : 'سلفة لـ'} ${esc(d.name)}</b>
          <button class="btn small ghost" data-edit-debt="${esc(d.id)}">تعديل</button></div>
        <div class="meta">${owe ? 'أخدت' : 'سلّفت'} ${money(s.taken)} · ${owe ? 'رجّعت' : 'رجعلك'} ${money(s.back)}</div>
        ${s.taken ? `<div class="progress"><i style="width:${pct}%"></i></div>` : ''}
        ${status}
        ${hist ? `<div class="hist-list">${hist}</div>` : ''}
        <div class="row">
          <button class="btn small" data-debt-take="${esc(d.id)}">${owe ? '⬇️ أخدت' : '⬆️ سلّفت'}</button>
          <button class="btn small primary" data-debt-back="${esc(d.id)}">${owe ? '⬆️ رجّعت' : '⬇️ رجعلي'}</button>
        </div></div>`;
    }).join('') : '<div class="empty">مفيش سلف</div>';
  }

  /** شرح لما الدخل يبقى صفر في أول الشهر، واقتراح تحديد الراتب عشان الشهر يمشي معاه */
  function renderPeriodHint(inc) {
    let h = '';
    const today = L.startOfDay(new Date());
    const isCurrent = today >= period.start && today < period.end;
    const noSalary = state.settings.periodMode !== 'day' && !state.txns.some((t) => t.categoryId === SALARY_CAT && !t.pending);
    if (noSalary && state.txns.some((t) => t.type === 'income')) {
      h += `<p class="hint period-note">💰 لسه ما حددتش الراتب، فالشهر بيبدأ يوم ${state.settings.startDay || 1}. لما تأكد إيداع الراتب في الرسايل الجديدة، اختار له قسم <b>راتب</b>، والشهر هيمشي مع نزوله.</p>`;
    }
    if (inc === 0 && isCurrent) {
      const prevP = periodAt(L.addDays(period.start, -1));
      const prevInc = totals(prevP).inc;
      if (prevInc > 0) h += `<p class="hint period-note">📅 الشهر ده بدأ ${dateFmt.format(period.start)}، فالدخل لسه صفر. دخل الشهر اللي فات (${periodLabel(prevP)}) كان ${money(prevInc)}، اضغط على السهم اللي <b>يمين التاريخ</b> فوق عشان تشوفه.</p>`;
    }
    $('#periodHint').innerHTML = h;
  }

  /** كارت الرئيسية: رسايل جديدة مستنية تأكيد */
  function renderInboxCard() {
    const n = state.txns.filter((t) => t.pending).length;
    const newAccs = state.accounts.filter((a) => a.auto).length;
    const card = $('#needsCard');
    card.hidden = !n && !newAccs;
    card.classList.add('alert');
    card.innerHTML = `<h2>📥 ${n ? (n === 1 ? 'رسالة جديدة محتاجة تأكيد' : n + ' رسائل جديدة محتاجة تأكيد') : 'مرسل جديد محتاج اسم'}</h2>
      <p class="hint">الرسايل دي لسه مش محسوبة في الأرقام. أكّد اسم المكان وقسمه مرة واحدة، والتطبيق هيفتكره للرسايل الجاية.</p>
      <button class="btn primary" data-go="inbox">راجع الرسايل</button>`;
  }

  function renderTxns() {
    const q = $('#txnSearch').value.trim().toUpperCase();
    const f = $('#txnFilter').value;
    let list = state.txns.filter((t) => inPeriod(t, period) || (f === 'uncat' && !t.categoryId));
    if (f === 'income' || f === 'expense') list = list.filter((t) => t.type === f && !isNeutral(t));
    if (f === 'neutral') list = list.filter(isNeutral);
    if (f.startsWith('acc:')) list = list.filter((t) => (t.accountId || '') === f.slice(4));
    if (f === 'uncat') list = list.filter((t) => !t.categoryId);
    if (q) list = list.filter((t) => (t.merchant || '').toUpperCase().includes(q) || (cat(t.categoryId) || {}).name === $('#txnSearch').value.trim());
    if (!list.length) { $('#txnList').innerHTML = '<div class="empty">مفيش عمليات</div>'; return; }
    let html = '', lastDay = '';
    for (const t of list) {
      const day = t.date.slice(0, 10);
      if (day !== lastDay) { html += `<div class="day">${dayFmt.format(L.parseDate(day))}</div>`; lastDay = day; }
      html += txnRow(t);
    }
    $('#txnList').innerHTML = html;
  }

  function txnRow(t, opts) {
    opts = opts || {};
    const c = cat(t.categoryId);
    const a = acc(t.accountId);
    const neutral = isNeutral(t);
    const when = opts.withDate ? dateFmt.format(L.parseDate(t.date)) : t.date.slice(11, 16);
    return `<button class="txn ${opts.flag ? 'flagged' : ''}" data-txn="${esc(t.id)}">
        <span class="ic">${c ? esc(c.icon) : '❓'}</span>
        <span class="mid"><b>${esc(t.merchant)}</b><small>${t.pending ? '<span class="tag-uncat">📥 جديدة، محتاجة تأكيد</span> · ' : ''}${c ? esc(c.name) : '<span class="tag-uncat">اضغط للتصنيف</span>'} · ${KIND_LABEL[t.kind] || ''}${a ? ' · ' + esc(a.icon + ' ' + a.name) : ''} · ${when}</small>
          ${opts.flag ? `<small class="flag">⚠️ ${opts.flag}</small>` : ''}</span>
        <span class="amt ${neutral ? 'neutral' : t.type === 'income' ? 'in' : 'out'}">${neutral ? '⇄ ' : t.type === 'income' ? '+' : '−'}${money(t.amount, t.currency)}</span></button>`;
  }

  // ---------- صفحة تفاصيل الدخل / المصروف ----------
  const detail = { type: 'expense', sort: 'date', onlyFlags: false };
  /** حاجات ممكن تكون غلط: تكرار، تحويل محسوب مصروف/دخل، من غير قسم */
  function flagFor(t, list) {
    const d = L.parseDate(t.date);
    const dup = list.some((x) => x !== t && x.type === t.type && x.amount === t.amount && x.merchantKey === t.merchantKey &&
      Math.abs(L.parseDate(x.date) - d) <= 864e5);
    if (dup) return 'ممكن تكون مكررة: فيه عملية بنفس المبلغ ونفس المكان في نفس اليوم';
    if (!t.categoryId) return 'من غير قسم';
    if (t.kind === 'transfer' && t.type === 'expense') return 'تحويل محسوب مصروف. لو لحسابك أو لسداد سلفة، غيّر قسمه';
    if ((t.kind === 'deposit' || t.categoryId === 'transfer_in') && t.type === 'income') return 'إيداع محسوب دخل. لو من حسابك أو سلفة، غيّر قسمه';
    return '';
  }

  const countAr = (n) => (n === 1 ? 'عملية واحدة' : n === 2 ? 'عمليتين' : n <= 10 ? n + ' عمليات' : n + ' عملية');
  function renderDetail() {
    const isExp = detail.type === 'expense';
    const all = state.txns.filter((t) => inPeriod(t, period));
    const list = all.filter((t) => t.type === detail.type && !isNeutral(t));
    const excluded = all.filter((t) => t.type === detail.type && isNeutral(t));
    const flags = new Map(list.map((t) => [t.id, flagFor(t, list)]));
    const nFlags = [...flags.values()].filter(Boolean).length;
    $('#detailTitle').textContent = isExp ? 'تفاصيل المصروف' : 'تفاصيل الدخل';
    $('#detailTotal').innerHTML = money(sum(list));
    $('#detailSub').textContent = `${countAr(list.length)} · ${periodLabel(period)}`;
    $$('#view-detail [data-sort]').forEach((b) => b.classList.toggle('on', b.dataset.sort === detail.sort));
    $('#detailFlags').innerHTML = nFlags
      ? `<label class="check flag-toggle"><input type="checkbox" id="onlyFlags" ${detail.onlyFlags ? 'checked' : ''}> ⚠️ فيه ${countAr(nFlags)} ${nFlags === 1 ? 'محتاجة' : 'محتاجين'} مراجعة. اعرضهم بس</label>`
      : '<p class="hint" style="margin:0">✅ مفيش حاجة باينة إنها غلط. ولو لقيت عملية مش مظبوطة، اضغط عليها وعدّلها أو احذفها.</p>';
    let shown = detail.onlyFlags && nFlags ? list.filter((t) => flags.get(t.id)) : list;
    let html = '';
    if (!shown.length) html = '<div class="empty">مفيش عمليات</div>';
    else if (detail.sort === 'amount') {
      html = shown.slice().sort((a, b) => b.amount - a.amount).map((t) => txnRow(t, { withDate: true, flag: flags.get(t.id) })).join('');
    } else if (detail.sort === 'cat') {
      const groups = new Map();
      shown.forEach((t) => { const k = t.categoryId || '__none'; (groups.get(k) || groups.set(k, []).get(k)).push(t); });
      html = [...groups.entries()].map(([k, g]) => ({ k, g, s: sum(g) })).sort((a, b) => b.s - a.s).map(({ k, g, s }) => {
        const c = cat(k);
        return `<div class="day group-head"><span>${c ? esc(c.icon + ' ' + c.name) : '❓ غير مصنّف'}</span><b>${money(s)}</b></div>` +
          g.map((t) => txnRow(t, { withDate: true, flag: flags.get(t.id) })).join('');
      }).join('');
    } else {
      let lastDay = '';
      shown.forEach((t) => {
        const day = t.date.slice(0, 10);
        if (day !== lastDay) { html += `<div class="day">${dayFmt.format(L.parseDate(day))}</div>`; lastDay = day; }
        html += txnRow(t, { flag: flags.get(t.id) });
      });
    }
    if (excluded.length) {
      html += `<details class="card excluded"><summary>مش محسوب هنا: ${money(sum(excluded))} (${countAr(excluded.length)})</summary>
        <p class="hint">دي تحويلات بين حساباتك أو سلف، فمش بتتحسب ${isExp ? 'مصروف' : 'دخل'}. لو فيه واحدة منهم المفروض تتحسب، اضغط عليها وغيّر قسمها.</p>
        ${excluded.map((t) => txnRow(t, { withDate: true })).join('')}</details>`;
    }
    $('#detailList').innerHTML = html;
  }
  function openDetail(type) {
    detail.type = type; detail.onlyFlags = false;
    renderDetail(); show('detail');
  }

  function renderObl() {
    const today = new Date();
    const ot = oblTotals();
    $('#oblTotal').innerHTML = state.obligations.length
      ? `<div class="reserve"><div class="line"><span>المفروض محوّش</span><b>${money(ot.expected)}</b></div>
         <div class="line"><span>حوّشت</span><b>${money(ot.saved)}</b></div>
         <div class="line big"><span>مطلوب منك دلوقتي عشان تعوّض</span><b>${money(ot.shortfall)}</b></div></div>`
      : '<div class="empty">لسه مضفتش أقساط</div>';
    $('#oblList').innerHTML = state.obligations.map((o) => {
      const s = L.obligationStatus(o, today);
      const pct = o.amount ? Math.min(100, (s.saved / o.amount) * 100) : 0;
      const exp = o.amount ? Math.min(100, (s.expected / o.amount) * 100) : 0;
      const freq = { 1: 'شهري', 3: 'ربع سنوي', 6: 'نص سنوي', 12: 'سنوي' }[s.every] || `كل ${s.every} شهور`;
      let status;
      if (s.state === 'late') status = `<div class="status late">⛔ القسط متأخر ${-s.daysLeft} يوم! باقي عليك ${money(s.remaining)}</div>`;
      else if (s.state === 'warn') status = `<div class="status warn">⚠️ ناقصك <b>${money(s.shortfall)}</b> عشان تعوّض الشهور اللي فاتت${
        s.perMonthAfter > 0 ? `، وبعدها حوّش ${money(s.perMonthAfter)} كل شهر` : ''}</div>`;
      else status = `<div class="status ok">✅ ماشي تمام — حوّشت ${money(s.saved)} من ${money(o.amount)}${
        s.remaining > 0 && s.perMonthAfter > 0 ? `، الشهر الجاي حوّش ${money(s.perMonthAfter)}` : ''}</div>`;
      const days = s.daysLeft >= 0 ? (s.daysLeft === 0 ? 'النهارده' : `بعد ${s.daysLeft} يوم`) : 'فات ميعاده';
      return `<div class="card obl">
        <div class="head"><div><b>${esc(o.name)}</b><div class="meta">${money(o.amount)} · ${freq} · نصيب الشهر ${money(s.share)}</div></div>
          <button class="btn small ghost" data-edit-obl="${esc(o.id)}">تعديل</button></div>
        <div class="meta">الاستحقاق: ${dateFmt.format(L.parseDate(s.due))} (${days})${o.merchantKey ? ' · بيتدفع تلقائي لما توصل رسالة من ' + esc(o.merchantName || o.merchantKey) : ''}</div>
        <div class="progress"><i style="width:${pct}%"></i><em style="inset-inline-start:${exp}%"></em></div>
        ${s.every > 1 ? `<div class="months">${s.slots.map((x) => `<span class="${x.state}">${shortMonth.format(x.start)}</span>`).join('')}</div>` : ''}
        ${status}
        <div class="row">
          <button class="btn primary small" data-save-obl="${esc(o.id)}">💰 شِلت على جنب</button>
          <button class="btn small" data-pay-obl="${esc(o.id)}">✔ تم الدفع</button>
        </div></div>`;
    }).join('');
  }

  function renderSettings() {
    $('#periodModeLabel').textContent = state.settings.periodMode === 'day'
      ? `يبدأ يوم ${state.settings.startDay} كل شهر` : 'يبدأ مع نزول الراتب (تلقائي)';
    $('#defCurrency').value = state.settings.currency;
    $('#catList').innerHTML = state.categories.map((c) =>
      `<span class="chip">${esc(c.icon)} ${esc(c.name)} <small class="hint" style="margin:0">${c.kind === 'expense' ? '' : KIND_NAME[c.kind]}</small>
       ${c.debtId ? '' : `<button type="button" class="x btn ghost small" style="border:0;padding:0 4px" data-delcat="${esc(c.id)}" aria-label="حذف">×</button>`}</span>`).join('');
    $('#accList').innerHTML = state.accounts.length
      ? state.accounts.map((a) => {
        const n = state.txns.filter((t) => t.accountId === a.id).length;
        const dc = cat(a.defaultCategoryId);
        return `<div class="learn"><div class="who"><span><b>${esc(a.icon + ' ' + a.name)}</b>
          <div class="hint" style="margin:0">${[(a.senders || []).length ? 'المرسل: ' + esc(a.senders.join('، ')) : '',
            (a.cards || []).length ? 'بطاقة: ' + esc(a.cards.join('، ')) : '', dc ? 'القسم: ' + esc(dc.name) : '', n + ' عملية']
            .filter(Boolean).join(' · ')}</div></span>
          <button class="btn small ghost" data-edit-acc="${esc(a.id)}">تعديل</button></div></div>`;
      }).join('')
      : '<div class="empty">أول ما توصل رسالة فيها اسم المرسل، الحساب هيتضاف هنا لوحده</div>';
    const fsel = $('#txnFilter');
    const cur = fsel.value;
    fsel.innerHTML = `<option value="all">الكل</option><option value="expense">مصروف</option><option value="income">دخل</option>
      <option value="neutral">تحويلات بين حساباتي</option><option value="uncat">غير مصنّف</option>` +
      (state.accounts.length ? '<optgroup label="الحساب / البطاقة">' + state.accounts.map((a) =>
        `<option value="acc:${esc(a.id)}">${esc(a.icon + ' ' + a.name)}</option>`).join('') + '</optgroup>' : '');
    fsel.value = [...fsel.options].some((o) => o.value === cur) ? cur : 'all';
    renderBook();
    const k = (ar, en) => `<b>${ar}</b> <span class="en">${en}</span>`;
    $('#autoHelp').innerHTML = `
      <p class="hint">الأيفون مش بيسمح لأي تطبيق يقرا الرسائل. فهنعمل أتمتة في تطبيق <b>الاختصارات</b> بتحفظ كل رسالة بنك في ملف على iCloud لوحدها، وبعدها التطبيق بيقرا الملف ده.</p>
      <details open><summary>① اعمل الأتمتة (مرة واحدة · دقيقتين)</summary><ol class="steps">
        <li>افتح تطبيق ${k('الاختصارات', 'Shortcuts')}، واضغط تحت على ${k('الأتمتة', 'Automation')}.</li>
        <li>اضغط ${k('＋', '')} فوق، أو ${k('أتمتة جديدة', 'New Automation')}.</li>
        <li>انزل لتحت واختار ${k('رسالة', 'Message')}.</li>
        <li>عند ${k('الرسالة تحتوي على', 'Message Contains')} اضغط ${k('اختيار', 'Choose')}، واكتب <b class="num">SAR</b> (أو كلمة موجودة في كل رسائل بنكك)، وبعدها ${k('تم', 'Done')}.
          <div class="tip">سيب ${k('المرسل', 'Sender')} زي ما هو.</div></li>
        <li>اختار ${k('تشغيل فوراً', 'Run Immediately')}، واقفل ${k('الإشعار عند التشغيل', 'Notify When Run')}، وبعدها اضغط ${k('التالي', 'Next')}.</li>
        <li>اختار ${k('أتمتة فارغة جديدة', 'New Blank Automation')}.</li>
        <li>في خانة البحث عن إجراء اكتب <b>Append</b>، واختار ${k('إلحاق بملف نصي', 'Append to Text File')}.</li>
        <li>اضغط على كلمة ${k('النص', 'Text')} اللي جوه الإجراء، وامسح أي حاجة مكتوبة فيها، واكتب فيها السطور دي بالظبط:
          <div class="shortcut-box">
            <div><span class="num">---</span> <span class="tip">← اكتبها، وبعدها اضغط سطر جديد (return)</span></div>
            <div>وصلت: <span class="var">التاريخ الحالي</span> <span class="tip">← اكتب "وصلت:" وبعدها اختار ${k('التاريخ الحالي', 'Current Date')} من الشريط اللي فوق الكيبورد، وبعدها سطر جديد</span></div>
            <div>المرسل: <span class="var">المرسل</span> <span class="tip">← اكتب "المرسل:" وبعدها اختار ${k('مدخل الاختصار', 'Shortcut Input')}، واضغط على الزرار اللي ظهر واختار منه ${k('المرسل', 'Sender')}، وبعدها سطر جديد</span></div>
            <div><span class="var">مدخل الاختصار</span> <span class="tip">← اختار ${k('مدخل الاختصار', 'Shortcut Input')} مرة تانية، وسيبه زي ما هو (أو اختار ${k('المحتوى', 'Content')})</span></div>
          </div>
          <div class="tip">لو التاريخ الحالي مش ظاهر في الشريط، اضغط ${k('اختيار متغير', 'Select Variable')}. وما تغيّرش تنسيق التاريخ، التطبيق بيفهم أي تنسيق.</div></li>
        <li>اضغط على ${k('مسار الملف', 'File Path')} واكتب <b class="num">masroufi.txt</b>.</li>
        <li>اضغط على السهم <b>›</b> أو ${k('عرض المزيد', 'Show More')} في الإجراء، وفعّل ${k('إنشاء سطر جديد', 'Make New Line')}.</li>
        <li>اضغط ${k('تم', 'Done')}. كده خلصت ✅</li>
      </ol></details>
      <details><summary>② اتأكد إنها شغالة</summary><ol class="steps">
        <li>استنى أول رسالة من البنك (اعمل أي عملية شراء صغيرة).</li>
        <li>افتح تطبيق ${k('الملفات', 'Files')} ← ${k('iCloud Drive', '')} ← ${k('الاختصارات', 'Shortcuts')}، ولازم تلاقي ملف <b class="num">masroufi.txt</b>.</li>
        <li class="tip">لو مش لاقيه: افتح الأتمتة واتأكد إن ${k('تشغيل فوراً', 'Run Immediately')} مفعّل، وإن الكلمة اللي كتبتها موجودة فعلاً في رسالة البنك (حروف كبيرة وصغيرة زي ما هي).</li>
      </ol></details>
      <details><summary>③ الاستخدام كل يوم</summary><ol class="steps">
        <li>افتح التطبيق ← الرئيسية ← <b>📥 جلب الرسائل</b>.</li>
        <li>اختار ${k('iCloud Drive', '')} ← ${k('الاختصارات', 'Shortcuts')} ← <b class="num">masroufi.txt</b>. الأيفون هيفتكر المكان ده المرة الجاية.</li>
        <li>هتتضاف الرسائل الجديدة بس، ولو فيه مكان جديد التطبيق هيسألك هو تبع أي قسم.</li>
      </ol></details>
      <details><summary>جرّب من غير أتمتة</summary><p class="hint">في تطبيق الرسائل، دوس مطولاً على رسالة البنك ← ${k('نسخ', 'Copy')}، والصقها في صفحة "إضافة".</p></details>`;
    const ls = state.settings.lastSync;
    $('#lastSync').textContent = ls ? 'آخر جلب: ' + dayFmt.format(new Date(ls)) + ' ' + new Date(ls).toTimeString().slice(0, 5) : 'لسه ما جبتش رسائل من ملف الاختصارات';
  }

  function renderBadges() {
    const n = state.txns.filter((t) => t.pending || !t.categoryId).length;
    const btn = $('.tabs [data-view="home"]');
    let b = $('.badge', btn);
    if (n) { if (!b) { b = document.createElement('i'); b.className = 'badge'; btn.appendChild(b); } b.textContent = n; }
    else if (b) b.remove();
    const today = new Date();
    const late = state.obligations.some((o) => L.obligationStatus(o, today).state !== 'ok');
    const ob = $('.tabs [data-view="obl"]');
    let b2 = $('.badge', ob);
    if (late) { if (!b2) { b2 = document.createElement('i'); b2.className = 'badge'; ob.appendChild(b2); } b2.textContent = '!'; }
    else if (b2) b2.remove();
  }

  function renderMerchantList() {
    const seen = new Map();
    state.txns.forEach((t) => { if (!seen.has(t.merchantKey)) seen.set(t.merchantKey, t.merchant); });
    $('#merchantList').innerHTML = [...seen.values()].map((m) => `<option value="${esc(m)}">`).join('');
    const mc = $('#manualCat');
    const type = $('#manualForm [name=type]').value;
    mc.innerHTML = '<option value="">— بدون —</option>' + state.categories.filter((c) => c.kind === type).map((c) => `<option value="${esc(c.id)}">${esc(c.icon)} ${esc(c.name)}</option>`).join('');
  }

  // ---------- النوافذ ----------
  const sheet = $('#sheet');
  function openSheet(html, onSubmit) {
    const body = $('#sheetBody');
    body.innerHTML = html;
    body.onsubmit = (e) => {
      const btn = e.submitter;
      if (btn && btn.value === 'cancel') return;
      if (onSubmit && onSubmit(new FormData(body), btn ? btn.value : '') === false) e.preventDefault();
    };
    sheet.showModal();
    const first = $('input:not([type=checkbox]), select', body);
    if (first && first.dataset.autofocus !== undefined) first.focus();
  }
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

  function catOptions(type, selected, noNeutral) {
    const opt = (c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`;
    const neutral = state.categories.filter((c) => c.kind === 'transfer');
    return state.categories.filter((c) => c.kind === type).map(opt).join('') +
      (!noNeutral && neutral.length ? '<optgroup label="محايد (مش بيتحسب دخل ولا مصروف)">' + neutral.map(opt).join('') + '</optgroup>' : '');
  }
  function accOptions(selected) {
    return '<option value="">— مش محدد —</option>' + state.accounts.map((a) =>
      `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.icon + ' ' + a.name)}</option>`).join('');
  }

  function editTxn(id) {
    const t = state.txns.find((x) => x.id === id);
    if (!t) return;
    const generic = GENERIC_KEYS.has(t.merchantKey);
    openSheet(`<h2>${esc(t.merchant)}</h2>
      ${t.bankName && t.bankName !== t.merchant ? `<div class="hint" style="margin:0">البنك بيكتبه: <bdi>${esc(t.bankName)}</bdi></div>` : ''}
      <div class="grid">
        <label>النوع<select name="type"><option value="expense" ${t.type === 'expense' ? 'selected' : ''}>مصروف</option><option value="income" ${t.type === 'income' ? 'selected' : ''}>دخل</option></select></label>
        <label>المبلغ<input name="amount" type="number" step="0.01" value="${t.amount}" inputmode="decimal"></label>
        <label>اسم التاجر<input name="merchant" value="${esc(t.merchant)}"></label>
        <label>التاريخ<input name="date" type="date" value="${t.date.slice(0, 10)}"></label>
      </div>
      <label>القسم<select name="category"><option value="">— غير مصنّف —</option>${catOptions(t.type, t.categoryId)}</select></label>
      ${state.accounts.length ? `<label>الحساب / البطاقة<select name="account">${accOptions(t.accountId)}</select></label>` : ''}
      ${generic ? '' : `<label class="check"><input type="checkbox" name="learn" checked> احفظ الاسم والقسم في دفتر التجار (لكل رسايل <bdi>${esc(t.bankName || t.merchant)}</bdi>)</label>`}
      ${t.raw ? `<div class="raw">${esc(P.bodyLines(t.raw).join('\n'))}</div>${t.sender ? `<div class="hint" style="margin:0">المرسل: ${esc(t.sender)}</div>` : ''}` : ''}
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel">إلغاء</button>
        <button class="btn danger" value="delete" style="margin-inline-start:auto">حذف</button></div>`,
    (fd, action) => {
      if (action === 'delete') {
        if (!confirm('حذف العملية؟')) return false;
        state.txns = state.txns.filter((x) => x.id !== id);
      } else {
        t.type = fd.get('type');
        t.amount = Math.abs(parseFloat(fd.get('amount'))) || t.amount;
        const newName = String(fd.get('merchant')).trim();
        if (newName && newName !== t.merchant) {
          if (fd.get('learn') && !generic) renamePlace(t.merchantKey, newName);
          else t.merchant = newName; // العملية دي بس
        }
        const d = fd.get('date'); if (d) t.date = d + t.date.slice(10);
        const c = fd.get('category') || null;
        t.categoryId = c;
        if (fd.has('account')) {
          const na = fd.get('account') || null;
          if (na !== (t.accountId || null)) { t.accountId = na; t.accountLocked = true; }
        }
        if (c && fd.get('learn') && !generic) {
          const n = learn(t.merchantKey, c);
          if (n > 1) toast(`اتحفظ في الدفتر 👍 واتصنّفت ${n - 1} عمليات تانية`);
        }
        t.pending = false;
      }
      state.txns.sort((a, b) => (a.date < b.date ? 1 : -1));
      save(); render();
    });
    const typeSel = $('#sheetBody [name=type]');
    typeSel.onchange = () => { $('#sheetBody [name=category]').innerHTML = '<option value="">— غير مصنّف —</option>' + catOptions(typeSel.value); };
  }

  function newCategory(kind, then) {
    openSheet(`<h2>قسم جديد</h2>
      <div class="row"><input name="icon" maxlength="2" placeholder="🙂" class="icon-input"><input name="name" placeholder="اسم القسم" required data-autofocus></div>
      <div class="row"><button class="btn primary" value="save">إضافة</button><button class="btn" value="cancel" formnovalidate>إلغاء</button></div>`,
    (fd) => {
      const c = addCategory(fd.get('name'), fd.get('icon'), kind);
      if (c && then) then(c);
      save(); render();
    });
  }
  function addCategory(name, icon, kind) {
    name = String(name || '').trim();
    if (!name) return null;
    const c = { id: 'c_' + uid(), name, icon: String(icon || '').trim() || '🏷️', kind: ['income', 'transfer'].includes(kind) ? kind : 'expense' };
    state.categories.push(c);
    return c;
  }

  function editAccount(id) {
    const a = id ? acc(id) : null;
    const allCats = (sel) => '<option value="">— بدون —</option>' + ['expense', 'income', 'transfer'].map((k) =>
      `<optgroup label="${KIND_NAME[k]}">` + state.categories.filter((c) => c.kind === k).map((c) =>
        `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('') + '</optgroup>').join('');
    openSheet(`<h2>${a ? (a.auto ? 'مرسل جديد: ' + esc(a.name) : 'تعديل الحساب') : 'حساب / بطاقة جديدة'}</h2>
      <label>اسم الحساب أو البطاقة
        <span class="row" style="margin:0"><input name="icon" maxlength="2" value="${esc(a ? a.icon : '💳')}" class="icon-input">
        <input name="name" required value="${esc(a && !a.auto ? a.name : '')}" placeholder="مثلاً: فيزا المشتريات، الحساب الأساسي" data-autofocus></span></label>
      <label>اسم المرسل في رسائل البنك (لو أكتر من واحد افصل بينهم بفاصلة)
        <input name="senders" value="${esc(a ? (a.senders || []).join('، ') : '')}" placeholder="AlRajhiBank" dir="auto"></label>
      <label>آخر 4 أرقام من البطاقة (اختياري، لو نفس البنك بيبعت رسائل لكذا بطاقة)
        <input name="cards" value="${esc(a ? (a.cards || []).join('، ') : '')}" placeholder="1234" inputmode="numeric" dir="ltr"></label>
      <label>قسم تلقائي لأي عملية على الحساب ده مكانها مش معروف (اختياري)
        <select name="defcat">${allCats(a ? a.defaultCategoryId : '')}</select></label>
      <p class="hint" style="margin:0">مثلاً: لو كل اللي على "فيزا المشتريات" مشتريات، اختار "تسوق". والأماكن اللي التطبيق اتعلمها قبل كده هتفضل على قسمها.</p>
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel" formnovalidate>إلغاء</button>
        ${a ? '<button class="btn danger" value="delete" formnovalidate style="margin-inline-start:auto">حذف</button>' : ''}</div>`,
    (fd, action) => {
      if (action === 'delete') {
        if (!confirm('حذف الحساب؟ العمليات هتفضل موجودة.')) return false;
        state.accounts = state.accounts.filter((x) => x.id !== id);
        state.txns.forEach((t) => { if (t.accountId === id) { t.accountId = null; t.accountLocked = false; } });
      } else {
        const x = a || { id: uid() };
        x.name = String(fd.get('name')).trim() || x.name;
        x.icon = String(fd.get('icon') || '').trim() || '💳';
        x.senders = listOf(fd.get('senders'));
        x.cards = listOf(fd.get('cards')).map((c) => c.replace(/\D/g, '').slice(-4)).filter((c) => c.length === 4);
        x.defaultCategoryId = fd.get('defcat') || '';
        x.auto = false;
        if (!a) state.accounts.push(x);
        reassignAccounts();
        let n = 0;
        state.txns.forEach((t) => { if (t.accountId === x.id && !t.categoryId) { t.categoryId = guessCategory(t); if (t.categoryId) n++; } });
        if (n) toast(`اتصنّفت ${n} عمليات من ${x.name}`);
      }
      save(); render();
    });
  }

  /** تسجيل يدوي: أخدت/رجّعت (كاش أو تحويل من غير رسالة) */
  function debtEntry(id, take) {
    const d = state.debts.find((x) => x.id === id);
    const owe = d.direction !== 'owed';
    const type = take === owe ? 'income' : 'expense';
    const title = owe ? (take ? `أخدت من ${d.name}` : `رجّعت لـ${d.name}`) : (take ? `سلّفت ${d.name}` : `${d.name} رجّعلي`);
    const s = debtStatus(d);
    openSheet(`<h2>${esc(title)}</h2>
      <div class="grid">
        <label>المبلغ<input name="amount" type="number" step="0.01" min="0.01" required inputmode="decimal" data-autofocus
          value="${!take && s.balance > 0 ? s.balance : ''}"></label>
        <label>التاريخ<input name="date" type="date" required value="${L.ymd(new Date())}"></label>
      </div>
      <label>ملاحظة (اختياري)<input name="note" placeholder="مثلاً: كاش، لمصاريف البيت"></label>
      <p class="hint" style="margin:0">لو الفلوس جت أو راحت بتحويل بنكي وفيه رسالة، مش محتاج تسجلها هنا. صنّف الرسالة بس على "${esc(cat(d.categoryId) ? cat(d.categoryId).name : '')}".</p>
      <div class="row"><button class="btn primary" value="save">تسجيل</button><button class="btn" value="cancel" formnovalidate>إلغاء</button></div>`,
    (fd) => {
      const amount = Math.abs(parseFloat(fd.get('amount')));
      if (!amount) return false;
      const note = String(fd.get('note') || '').trim();
      state.txns.push({
        id: uid(), date: fd.get('date') + 'T12:00', type, kind: 'manual', amount, currency: state.settings.currency,
        merchant: note || title, merchantKey: '__debt_' + d.id, raw: '', source: 'manual', categoryId: d.categoryId,
      });
      state.txns.sort((a, b) => (a.date < b.date ? 1 : -1));
      save(); render(); toast('اتسجّل ✔');
    });
  }

  function editDebt(id) {
    const d = id ? state.debts.find((x) => x.id === id) : null;
    openSheet(`<h2>${d ? 'تعديل السلفة' : 'سلفة جديدة'}</h2>
      <label>مين؟<span class="row" style="margin:0"><input name="icon" maxlength="2" class="icon-input" value="${esc(d ? d.icon : '🤝')}">
        <input name="name" required value="${esc(d ? d.name : '')}" placeholder="مثلاً: مراتي، أخويا، أحمد" data-autofocus></span></label>
      <label>نوعها<select name="direction">
        <option value="owe" ${!d || d.direction !== 'owed' ? 'selected' : ''}>أنا اللي أخدت منه/منها (عليا)</option>
        <option value="owed" ${d && d.direction === 'owed' ? 'selected' : ''}>أنا اللي سلّفته (ليا)</option></select></label>
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel" formnovalidate>إلغاء</button>
        ${d ? '<button class="btn danger" value="delete" formnovalidate style="margin-inline-start:auto">حذف</button>' : ''}</div>`,
    (fd, action) => {
      if (action === 'delete') {
        if (!confirm('حذف السلفة؟ العمليات المرتبطة بيها هترجع غير مصنّفة، والتسجيلات اليدوية هتتمسح.')) return false;
        state.txns = state.txns.filter((t) => !(t.categoryId === d.categoryId && t.source === 'manual'));
        state.txns.forEach((t) => { if (t.categoryId === d.categoryId) t.categoryId = null; });
        Object.keys(state.rules).forEach((k) => { if (state.rules[k] === d.categoryId) delete state.rules[k]; });
        state.categories = state.categories.filter((c) => c.id !== d.categoryId);
        state.debts = state.debts.filter((x) => x.id !== id);
      } else {
        const x = d || { id: uid() };
        x.name = String(fd.get('name')).trim();
        x.icon = String(fd.get('icon') || '').trim() || '🤝';
        x.direction = fd.get('direction') === 'owed' ? 'owed' : 'owe';
        let c = cat(x.categoryId);
        if (!c) { c = { id: 'c_' + uid(), kind: 'transfer', debtId: x.id }; state.categories.push(c); x.categoryId = c.id; }
        c.name = 'سلفة: ' + x.name; c.icon = x.icon;
        if (!d) state.debts.push(x);
      }
      save(); render();
    });
  }

  /** تظبيط الشهر المالي: الطريقة العامة + تعديل بداية/نهاية الشهر ده بالذات */
  function editPeriod() {
    const s = state.settings;
    const p = period;
    const last = L.ymd(L.addDays(p.end, -1));
    const near = (a, b) => Math.abs(L.parseDate(a) - L.parseDate(b)) < 4 * 864e5;
    const isManual = (s.periodStarts || []).some((m) => near(m, L.ymd(p.start)) || near(m, L.ymd(p.end)));
    let days = '';
    for (let i = 1; i <= 28; i++) days += `<option value="${i}" ${i === s.startDay ? 'selected' : ''}>${i}</option>`;
    openSheet(`<h2>الشهر المالي</h2>
      <label>الشهر بيبدأ إمتى؟<select name="mode">
        <option value="salary" ${s.periodMode !== 'day' ? 'selected' : ''}>مع نزول الراتب (تلقائي)</option>
        <option value="day" ${s.periodMode === 'day' ? 'selected' : ''}>يوم ثابت كل شهر</option></select></label>
      <label id="dayRow" ${s.periodMode === 'day' ? '' : 'hidden'}>اليوم<select name="day">${days}</select></label>
      <p class="hint" style="margin:0">مع نزول الراتب: كل شهر بيبدأ يوم ما الراتب ينزل فعلاً، سواء نزل بدري أو متأخر. ولو لسه ما نزلش، الشهر اللي فات بيفضل مفتوح لحد ما ينزل.</p>
      <h2 style="margin-top:6px">الشهر ده بالظبط</h2>
      <div class="grid">
        <label>من<input type="date" name="start" value="${L.ymd(p.start)}" required></label>
        <label>لحد<input type="date" name="end" value="${p.open ? '' : last}"></label>
      </div>
      <p class="hint" style="margin:0">غيّر التاريخين لو الشهر ده مختلف. التعديل ده للشهر ده بس، وباقي الشهور مش هتتأثر.${p.open ? ' سيب "لحد" فاضي لو الراتب لسه ما نزلش.' : ''}</p>
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel" formnovalidate>إلغاء</button>
        ${isManual ? '<button class="btn ghost" value="reset" formnovalidate style="margin-inline-start:auto">رجّع الشهر ده تلقائي</button>' : ''}</div>`,
    (fd, action) => {
      s.periodStarts = s.periodStarts || [];
      if (action === 'reset') {
        s.periodStarts = s.periodStarts.filter((m) => !near(m, L.ymd(p.start)) && !near(m, L.ymd(p.end)));
      } else {
        s.periodMode = fd.get('mode') === 'day' ? 'day' : 'salary';
        s.startDay = +fd.get('day') || s.startDay || 1;
        const start = fd.get('start');
        const end = fd.get('end');
        if (end && end < start) { toast('تاريخ النهاية لازم يبقى بعد البداية'); return false; }
        if (start && start !== L.ymd(p.start)) {
          s.periodStarts = s.periodStarts.filter((m) => m !== L.ymd(p.start));
          s.periodStarts.push(start);
        }
        if (end && end !== last) {
          const next = L.ymd(L.addDays(L.parseDate(end), 1));
          s.periodStarts = s.periodStarts.filter((m) => m !== L.ymd(p.end));
          s.periodStarts.push(next);
        }
        periodAnchor = L.parseDate(start || L.ymd(p.start));
      }
      save(); render(); toast('اتظبط الشهر ✔');
    });
    const mode = $('#sheetBody [name=mode]');
    mode.onchange = () => { $('#dayRow').hidden = mode.value !== 'day'; };
  }

  // ---------- التحليل ----------
  const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const sum = (list) => list.reduce((a, t) => a + t.amount, 0);
  const pctText = (now, before) => {
    if (!before) return now ? '<span class="delta">جديد</span>' : '';
    const d = Math.round(((now - before) / before) * 100);
    if (Math.abs(d) < 5) return '<span class="delta">زي الشهر اللي فات</span>';
    return `<span class="delta">${d > 0 ? '▲ أكتر' : '▼ أقل'} بـ <span class="num">${Math.abs(d)}%</span></span>`;
  };

  function dailyChart(exps, start, nDays, avg) {
    const W = 340, H = 150, top = 14, bottom = 22, left = 4, right = 4;
    const byDay = Array.from({ length: nDays }, () => ({ sum: 0, n: 0 }));
    exps.forEach((t) => {
      const i = Math.floor((L.startOfDay(L.parseDate(t.date)) - start) / 864e5);
      if (i >= 0 && i < nDays) { byDay[i].sum += t.amount; byDay[i].n++; }
    });
    const max = Math.max(...byDay.map((d) => d.sum), avg, 1);
    const plotH = H - top - bottom;
    const step = (W - left - right) / nDays;
    const bw = Math.max(2, Math.min(18, step - 2));
    const y = (v) => top + plotH - (v / max) * plotH;
    let bars = '', hits = '', labels = '';
    byDay.forEach((d, i) => {
      const x = left + i * step + (step - bw) / 2;
      const date = L.addDays(start, i);
      if (d.sum > 0) {
        const h = Math.max(2, (d.sum / max) * plotH), yy = top + plotH - h, r = Math.min(4, bw / 2, h);
        bars += `<path d="M${x},${top + plotH} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${top + plotH} Z"/>`;
      }
      hits += `<rect class="hit" x="${left + i * step}" y="${top}" width="${step}" height="${plotH}" data-day="${i}"
        data-tip="${esc(dayFmt.format(date))}: ${esc(nf.format(Math.round(d.sum)))} ${esc(CUR_LABEL[state.settings.currency] || '')}${d.n ? ' · ' + (d.n === 1 ? 'عملية واحدة' : d.n + ' عمليات') : ''}"/>`;
      if (i === 0 || (i + 1) % 5 === 0) labels += `<text x="${left + i * step + step / 2}" y="${H - 6}">${date.getDate()}</text>`;
    });
    const ay = y(avg);
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="المصروف اليومي">
      <line class="base" x1="${left}" x2="${W - right}" y1="${top + plotH}" y2="${top + plotH}"/>
      <g class="bars">${bars}</g>
      <line class="avg" x1="${left}" x2="${W - right}" y1="${ay}" y2="${ay}"/>
      <g class="xlabels">${labels}</g>${hits}</svg>
      <div class="chart-legend"><span class="dash"></span> متوسطك في اليوم: ${money(avg)}</div>
      <div class="chart-tip" id="chartTip">اضغط على أي يوم عشان تشوف مصروفه</div>`;
  }

  function renderAnalysis() {
    const el = $('#analysis');
    const cur = totals(period);
    const prevP = periodAt(L.addDays(period.start, -1));
    const prev = totals(prevP);
    const today = L.startOfDay(new Date());
    const nDays = Math.round((period.end - period.start) / 864e5);
    const isCurrent = today >= period.start && today < period.end;
    const elapsed = isCurrent ? Math.round((today - period.start) / 864e5) + 1 : nDays;
    const exps = cur.counted.filter((t) => t.type === 'expense');
    if (!exps.length) { el.innerHTML = '<div class="card empty">مفيش مصاريف في الفترة دي</div>'; return; }

    // المقارنة: لو الشهر لسه شغال، بنقارن بنفس عدد الأيام من الشهر اللي فات
    const cut = isCurrent ? L.addDays(prevP.start, elapsed) : prevP.end;
    const prevExps = prev.counted.filter((t) => t.type === 'expense' && L.parseDate(t.date) < cut);
    const prevSum = sum(prevExps);
    const avg = cur.exp / elapsed;
    const projection = isCurrent && !period.open ? avg * nDays : null;
    const saveRate = cur.inc > 0 ? Math.round(((cur.inc - cur.exp) / cur.inc) * 100) : null;

    let cmp = '';
    if (prevSum > 0) {
      const diff = cur.exp - prevSum;
      const pct = Math.round(Math.abs(diff / prevSum) * 100);
      cmp = `<p class="cmp">${diff > 0 ? '▲ صرفت <b>أكتر</b>' : '▼ صرفت <b>أقل</b>'} من الشهر اللي فات${isCurrent ? ' (في نفس عدد الأيام)' : ''}
        بـ ${money(Math.abs(diff))} (${pct}%).</p>`;
    }

    // الأقسام
    const byCat = new Map();
    exps.forEach((t) => { const k = t.categoryId || '__none'; (byCat.get(k) || byCat.set(k, []).get(k)).push(t); });
    const prevByCat = new Map();
    prevExps.forEach((t) => { const k = t.categoryId || '__none'; prevByCat.set(k, (prevByCat.get(k) || 0) + t.amount); });
    const cats = [...byCat.entries()].map(([k, list]) => ({ k, list, s: sum(list) })).sort((a, b) => b.s - a.s);
    const catRows = cats.map(({ k, list, s }) => {
      const c = cat(k);
      const pct = Math.round((s / cur.exp) * 100);
      const merch = new Map();
      list.forEach((t) => { const m = merch.get(t.merchantKey) || { name: t.merchant, s: 0, n: 0 }; m.s += t.amount; m.n++; merch.set(t.merchantKey, m); });
      const top = [...merch.values()].sort((a, b) => b.s - a.s).slice(0, 5);
      return `<details class="cat-row"><summary>
          <span class="label">${c ? esc(c.icon) : '❓'} ${c ? esc(c.name) : 'غير مصنّف'}</span>
          <span class="val">${money(s)}</span>
          <span class="bar"><i style="width:${pct}%"></i></span>
          <span class="sub"><span class="num">${pct}%</span> · ${list.length === 1 ? 'عملية واحدة' : list.length + ' عمليات'} · ${pctText(s, prevByCat.get(k) || 0)}</span></summary>
        <div class="merchants">${top.map((m) => `<div><span>${esc(m.name)} <small>${m.n > 1 ? '×' + m.n : ''}</small></span><b>${money(m.s)}</b></div>`).join('')}</div>
      </details>`;
    }).join('');

    // أكتر الأماكن والعمليات الكبيرة
    const merchants = new Map();
    exps.forEach((t) => { const m = merchants.get(t.merchantKey) || { name: t.merchant, s: 0, n: 0, c: t.categoryId }; m.s += t.amount; m.n++; merchants.set(t.merchantKey, m); });
    const topM = [...merchants.values()].sort((a, b) => b.s - a.s).slice(0, 8);
    const big = exps.slice().sort((a, b) => b.amount - a.amount).slice(0, 5);

    // أيام الأسبوع
    const wd = Array(7).fill(0);
    exps.forEach((t) => { wd[L.parseDate(t.date).getDay()] += t.amount; });
    const wdMax = Math.max(...wd, 1);
    const wdOrder = [6, 0, 1, 2, 3, 4, 5];

    // ملاحظات
    const notes = [];
    const topCat = cats[0];
    if (topCat) notes.push(`أكبر حاجة بتصرف عليها <b>${esc(cat(topCat.k) ? cat(topCat.k).name : 'غير مصنّف')}</b>، ${Math.round((topCat.s / cur.exp) * 100)}% من مصروفك.`);
    const rises = cats.map((c) => ({ c, d: c.s - (prevByCat.get(c.k) || 0), before: prevByCat.get(c.k) || 0 }))
      .filter((x) => x.before > 0 && x.d > 0 && x.d / x.before > 0.2).sort((a, b) => b.d - a.d);
    if (rises[0]) notes.push(`<b>${esc(cat(rises[0].c.k) ? cat(rises[0].c.k).name : 'غير مصنّف')}</b> زاد ${money(rises[0].d)} عن الشهر اللي فات.`);
    if (topM[0] && topM[0].n > 1) notes.push(`أكتر مكان بتروحه <b><bdi>${esc(topM[0].name)}</bdi></b>، ${topM[0].n} مرات بـ ${money(topM[0].s)}.`);
    const uncat = byCat.get('__none');
    if (uncat) notes.push(`فيه ${money(sum(uncat))} مش متصنّفة. صنّفها عشان التحليل يبقى أدق.`);
    if (projection) notes.push(`لو كمّلت بنفس المعدل، هتصرف حوالي <b>${money(projection)}</b> لحد آخر الشهر.`);

    el.innerHTML = `
      <div class="summary">
        <div class="stat expense"><span>صرفت</span><b>${money(cur.exp)}</b></div>
        <div class="stat"><span>في اليوم</span><b>${money(avg)}</b></div>
        <div class="stat"><span>${saveRate == null ? 'الأيام' : 'وفّرت من الدخل'}</span><b>${saveRate == null ? elapsed + ' / ' + nDays : saveRate + '%'}</b></div>
      </div>
      <div class="card">${cmp}<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul></div>
      <div class="card"><h2>المصروف يوم بيوم</h2>${dailyChart(exps, period.start, period.open ? elapsed : nDays, avg)}</div>
      <div class="card"><h2>رايحة فين؟</h2><p class="hint">اضغط على أي قسم عشان تشوف أكتر الأماكن اللي صرفت فيها جواه. النسبة جنب كل قسم مقارنة بالشهر اللي فات.</p>${catRows}</div>
      <div class="card"><h2>أكتر الأماكن</h2>${topM.map((m, i) => `<div class="rank"><span><small>${i + 1}</small> ${cat(m.c) ? esc(cat(m.c).icon) : '❓'} ${esc(m.name)}${m.n > 1 ? ` <small>×${m.n}</small>` : ''}</span><b>${money(m.s)}</b></div>`).join('')}</div>
      <div class="card"><h2>أكبر عمليات</h2>${big.map((t) => `<div class="rank" data-txn="${esc(t.id)}"><span>${cat(t.categoryId) ? esc(cat(t.categoryId).icon) : '❓'} ${esc(t.merchant)} <small>${dateFmt.format(L.parseDate(t.date))}</small></span><b>${money(t.amount)}</b></div>`).join('')}</div>
      <div class="card"><h2>بتصرف أكتر في أنهي يوم؟</h2>${wdOrder.map((i) => `<div class="bar-row static"><div class="label">${WEEKDAYS[i]}</div><div class="val">${money(wd[i])}</div>
        <div class="bar"><i style="width:${Math.round((wd[i] / wdMax) * 100)}%"></i></div></div>`).join('')}</div>`;
  }

  // ---------- صندوق الرسائل الجديدة ----------
  const TYPE_WORD = (t) => (isNeutral(t) ? 'تحويل' : t.type === 'income' ? 'دخل' : 'مصروف');
  function pendingGroups() {
    const groups = new Map();
    state.txns.filter((t) => t.pending).forEach((t) => {
      const k = GENERIC_KEYS.has(t.merchantKey) ? '__one_' + t.id : t.merchantKey; // الأسماء العامة كل رسالة لوحدها
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    });
    return [...groups.entries()];
  }
  function dupOf(t) {
    const d = L.parseDate(t.date);
    return state.txns.find((x) => x !== t && x.amount === t.amount && x.type === t.type && x.merchantKey === t.merchantKey &&
      Math.abs(L.parseDate(x.date) - d) <= 864e5);
  }

  function renderInbox() {
    const groups = pendingGroups();
    const newAccs = state.accounts.filter((a) => a.auto);
    let html = '';
    if (newAccs.length) {
      html += `<div class="card alert"><h2>📨 مرسل جديد</h2><p class="hint">سمّي الحساب أو البطاقة اللي بتبعت الرسايل دي (مثلاً "الراجحي").</p>` +
        newAccs.map((a) => `<div class="learn"><div class="who"><b>${esc(a.name)}</b><button class="btn small primary" data-edit-acc="${esc(a.id)}">سمّيه</button></div></div>`).join('') + '</div>';
    }
    if (!groups.length) {
      $('#inboxList').innerHTML = html + '<div class="card empty">✅ مفيش رسايل جديدة. كل حاجة متأكدة.</div>';
      return;
    }
    const guessed = groups.filter(([, list]) => list[0].categoryId).length;
    html += `<div class="card"><p class="hint" style="margin:0">لكل مكان: اتأكد من <b>الاسم</b> و<b>القسم</b> واضغط <b>تأكيد</b>. التطبيق هيحفظهم في دفتر التجار، وأي رسالة جاية من نفس المكان هتتسجل لوحدها.</p>
      ${guessed ? `<button class="btn small" data-confirm-all style="margin-top:8px">✔ أكّد كل اللي ليها قسم (${guessed})</button>` : ''}</div>`;
    html += groups.map(([k, list]) => {
      const t = list[0];
      const generic = GENERIC_KEYS.has(t.merchantKey);
      const total = list.reduce((a, x) => a + x.amount, 0);
      return `<div class="card inbox-group" data-key="${esc(k)}">
        <div class="head"><div><span class="kind-tag ${t.type}">${TYPE_WORD(t)} · ${KIND_LABEL[t.kind] || ''}</span>
          <div class="bank-name">البنك كاتب: <bdi>${esc(t.bankName || t.merchant)}</bdi></div></div>
          <b class="${t.type === 'income' ? 'in' : 'out'}">${money(total, t.currency)}</b></div>
        ${list.map((x) => {
          const dup = dupOf(x);
          return `<div class="msg"><span>${dateFmt.format(L.parseDate(x.date))} ${x.date.slice(11, 16)} · <b>${money(x.amount, x.currency)}</b>
            ${dup ? '<small class="flag">⚠️ ممكن تكون مكررة</small>' : ''}</span>
            <span><button class="btn ghost small" data-txn="${esc(x.id)}">الرسالة</button><button class="btn ghost small" data-del-txn="${esc(x.id)}" aria-label="حذف">🗑</button></span></div>`;
        }).join('')}
        <div class="grid">
          <label>الاسم<input name="name" value="${esc(state.aliases[t.merchantKey] || t.merchant)}"></label>
          <label>القسم<select name="cat"><option value="">— اختار —</option>${catOptions(t.type, t.categoryId)}</select></label>
        </div>
        ${generic ? '<p class="hint" style="margin:6px 0 0">الرسالة دي من غير اسم مكان واضح، فهتتأكد لوحدها من غير ما تتحفظ في الدفتر.</p>' : ''}
        <button class="btn primary block" data-confirm="${esc(k)}" style="margin-top:8px">✔ تأكيد${list.length > 1 ? ' (' + list.length + ' رسايل)' : ''}</button>
      </div>`;
    }).join('');
    $('#inboxList').innerHTML = html;
  }

  function confirmGroup(k, box) {
    const list = state.txns.filter((t) => t.pending && (k.startsWith('__one_') ? '__one_' + t.id === k : t.merchantKey === k));
    if (!list.length) return;
    const name = $('[name=name]', box).value.trim();
    const c = $('[name=cat]', box).value;
    if (!c) { toast('اختار القسم الأول'); return; }
    const key = list[0].merchantKey;
    if (!GENERIC_KEYS.has(key)) {
      renamePlace(key, name);
      learn(key, c);
    } else list.forEach((t) => { t.categoryId = c; if (name) t.merchant = name; });
    list.forEach((t) => { t.pending = false; linkToObligation(t); });
    save(); render();
    toast('اتأكد 👍');
  }

  function confirmAllGuessed() {
    let n = 0;
    pendingGroups().forEach(([, list]) => {
      const t = list[0];
      if (!t.categoryId) return;
      if (!GENERIC_KEYS.has(t.merchantKey)) learn(t.merchantKey, t.categoryId);
      list.forEach((x) => { x.pending = false; linkToObligation(x); n++; });
    });
    save(); render();
    toast(`اتأكد ${n} 👍`);
  }

  // ---------- دفتر التجار ----------
  function bookEntries() {
    return Object.keys(state.rules).filter((k) => !GENERIC_KEYS.has(k)).map((k) => {
      const tx = state.txns.filter((t) => t.merchantKey === k);
      return { key: k, name: state.aliases[k] || (tx[0] && tx[0].bankName) || k, bank: (tx[0] && tx[0].bankName) || k, cat: cat(state.rules[k]), n: tx.length };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }
  function renderBook() {
    const q = ($('#bookSearch') && $('#bookSearch').value.trim().toUpperCase()) || '';
    const list = bookEntries().filter((e) => !q || e.name.toUpperCase().includes(q) || e.bank.toUpperCase().includes(q));
    $('#ruleList').innerHTML = list.length ? list.map((e) => `<button class="book-row" data-book="${esc(e.key)}">
        <span class="ic">${e.cat ? esc(e.cat.icon) : '❓'}</span>
        <span class="mid"><b>${esc(e.name)}</b><small>${e.cat ? esc(e.cat.name) : 'من غير قسم'}${e.bank !== e.name ? ' · البنك: <bdi>' + esc(e.bank) + '</bdi>' : ''} · ${e.n} عملية</small></span></button>`).join('')
      : `<div class="empty">${q ? 'مفيش نتايج' : 'الدفتر فاضي. أول ما تأكد رسالة، المكان هيتحفظ هنا.'}</div>`;
  }
  function editBook(key) {
    const e = bookEntries().find((x) => x.key === key);
    if (!e) return;
    const type = (state.txns.find((t) => t.merchantKey === key) || {}).type || (e.cat ? e.cat.kind : 'expense');
    openSheet(`<h2>📒 ${esc(e.name)}</h2>
      <div class="hint" style="margin:0">البنك بيكتبه: <bdi>${esc(e.bank)}</bdi> · ${e.n} عملية</div>
      <label>الاسم اللي يظهر<input name="name" value="${esc(e.name)}"></label>
      <label>القسم<select name="cat">${catOptions(type === 'income' || type === 'expense' ? type : 'expense', state.rules[key])}</select></label>
      <p class="hint" style="margin:0">أي تعديل هنا بيتطبق على كل عمليات المكان ده، اللي فاتت واللي جاية.</p>
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel" formnovalidate>إلغاء</button>
        <button class="btn danger" value="forget" formnovalidate style="margin-inline-start:auto">انسى المكان</button></div>`,
    (fd, action) => {
      if (action === 'forget') {
        if (!confirm('التطبيق هينسى المكان ده، والرسايل الجاية منه هتظهر في الرسايل الجديدة تاني. متأكد؟')) return false;
        delete state.rules[key]; delete state.aliases[key];
        state.txns.forEach((t) => { if (t.merchantKey === key) t.merchant = t.bankName || t.merchant; });
      } else {
        renamePlace(key, String(fd.get('name')).trim());
        learn(key, fd.get('cat'));
      }
      save(); render();
    });
  }

  // ---------- حدود الصرف ----------
  const WARN_AT = 0.8;
  const limitCats = () => state.categories.filter((c) => c.kind === 'expense' && +c.limit > 0);
  /** صرفت كام من كل قسم ليه حد، في فترة معيّنة */
  function limitStatus(p) {
    const list = totals(p).counted.filter((t) => t.type === 'expense');
    const today = L.startOfDay(new Date());
    const isCurrent = today >= p.start && today < p.end;
    const daysLeft = isCurrent && !p.open ? Math.max(1, Math.round((p.end - today) / 864e5)) : 0;
    return limitCats().map((c) => {
      const spent = list.filter((t) => t.categoryId === c.id).reduce((a, t) => a + t.amount, 0);
      const ratio = spent / +c.limit;
      return { c, spent, limit: +c.limit, ratio, left: +c.limit - spent, perDay: daysLeft ? (+c.limit - spent) / daysLeft : 0,
        level: ratio >= 1 ? 'over' : ratio >= WARN_AT ? 'warn' : 'ok' };
    }).sort((a, b) => b.ratio - a.ratio);
  }

  function renderLimits() {
    const card = $('#limitCard');
    const rows = limitStatus(period);
    if (!rows.length) { card.hidden = true; } else {
      card.hidden = false;
      const bad = rows.filter((r) => r.level !== 'ok').length;
      card.classList.toggle('alert', bad > 0);
      card.innerHTML = `<h2>🎯 حدود الصرف${bad ? ` · <span class="limit-bad">${bad === 1 ? 'قسم محتاج انتباه' : bad + ' أقسام محتاجة انتباه'}</span>` : ''}</h2>` +
        rows.map((r) => `<div class="limit-row ${r.level}" data-cat="${esc(r.c.id)}">
          <div class="label"><span>${esc(r.c.icon)} ${esc(r.c.name)}</span><span class="val">${money(r.spent)} <small>من ${money(r.limit)}</small></span></div>
          <div class="bar"><i style="width:${Math.min(100, Math.round(r.ratio * 100))}%"></i></div>
          <div class="sub">${r.level === 'over' ? `⛔ عدّيت الحد بـ ${money(-r.left)}`
            : r.level === 'warn' ? `⚠️ قرّبت: فاضل ${money(r.left)}${r.perDay ? `، يعني ${money(r.perDay)} في اليوم لآخر الشهر` : ''}`
            : `فاضل ${money(r.left)}${r.perDay ? ` · ${money(r.perDay)} في اليوم` : ''}`}</div></div>`).join('');
    }
    // الإعدادات
    const box = $('#limitList');
    if (box && !box.contains(document.activeElement)) {
      box.innerHTML = state.categories.filter((c) => c.kind === 'expense').map((c) => `<label class="limit-input">
        <span>${esc(c.icon)} ${esc(c.name)}</span>
        <input type="number" inputmode="decimal" min="0" step="50" placeholder="من غير حد" value="${+c.limit > 0 ? +c.limit : ''}" data-limit="${esc(c.id)}">
      </label>`).join('');
    }
    const nb = $('#notifyBox');
    if (nb) {
      const can = 'Notification' in window;
      const perm = can ? Notification.permission : 'unsupported';
      nb.innerHTML = perm === 'granted' ? '<p class="hint" style="margin:8px 0 0">🔔 التنبيهات شغالة.</p>'
        : `<p class="hint" style="margin:8px 0 6px">التنبيه بيظهر جوه التطبيق دايماً. ولو عايزه يظهر كمان كإشعار على الموبايل، فعّل الإشعارات${can ? '' : ' (محتاج تفتح التطبيق من أيقونة الشاشة الرئيسية)'}.</p>
           ${can && perm !== 'denied' ? '<button class="btn small" id="notifyBtn">🔔 فعّل الإشعارات</button>' : ''}
           ${perm === 'denied' ? '<p class="hint" style="margin:0">الإشعارات مقفولة. فعّلها من إعدادات الأيفون ← الإشعارات ← مصروفي.</p>' : ''}`;
    }
  }

  function notify(title, body) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const opts = { body, icon: 'icon-180.png', tag: title };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts));
      else new Notification(title, opts);
    } catch (e) { /* ignore */ }
  }

  /** ننبّه مرة واحدة لكل مستوى (80% ثم 100%) لكل قسم في كل شهر */
  function checkLimitAlerts() {
    const p = periodAt(new Date());
    const pk = L.ymd(p.start);
    const sent = state.settings.limitAlerts = state.settings.limitAlerts || {};
    const msgs = [];
    limitStatus(p).forEach((r) => {
      const key = pk + '|' + r.c.id;
      const lvl = r.level === 'over' ? 2 : r.level === 'warn' ? 1 : 0;
      if (lvl > (sent[key] || 0)) {
        sent[key] = lvl;
        msgs.push(lvl === 2
          ? { t: `⛔ عدّيت حد ${r.c.name}`, b: `صرفت ${nf.format(Math.round(r.spent))} من ${nf.format(r.limit)}، يعني زيادة ${nf.format(Math.round(-r.left))}.` }
          : { t: `⚠️ قرّبت من حد ${r.c.name}`, b: `صرفت ${nf.format(Math.round(r.spent))} من ${nf.format(r.limit)} (${Math.round(r.ratio * 100)}%). فاضل ${nf.format(Math.round(r.left))}.` });
      }
    });
    Object.keys(sent).forEach((k) => { if (!k.startsWith(pk + '|')) delete sent[k]; }); // الشهور اللي فاتت
    if (!msgs.length) return;
    save();
    msgs.forEach((m) => notify(m.t, m.b));
    setTimeout(() => toast(msgs.map((m) => m.t).join(' · ')), 400);
  }

  function editObligation(id) {
    const o = id ? state.obligations.find((x) => x.id === id) : null;
    const due = o ? o.nextDue : L.ymd(L.addMonths(new Date(), 1));
    const every = o ? o.everyMonths : 1;
    openSheet(`<h2>${o ? 'تعديل القسط' : 'قسط / التزام جديد'}</h2>
      <label>الاسم<input name="name" required value="${esc(o ? o.name : '')}" placeholder="قسط العربية، إيجار، تأمين…"></label>
      <div class="grid">
        <label>المبلغ كل مرة<input name="amount" type="number" step="0.01" min="1" required value="${o ? o.amount : ''}" inputmode="decimal"></label>
        <label>بيتدفع كل<select name="every">${[[1, 'شهر'], [2, 'شهرين'], [3, '3 شهور (ربع سنوي)'], [4, '4 شهور'], [6, '6 شهور'], [12, 'سنة']]
          .map(([v, l]) => `<option value="${v}" ${v === every ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>ميعاد الدفعة الجاية<input name="due" type="date" required value="${due}"></label>
        <label>القسم<select name="category">${catOptions('expense', o ? o.categoryId : 'installments')}</select></label>
      </div>
      <label>بيتدفع لـ (اختياري — لما توصل رسالة دفع للجهة دي هيتسجّل إنه اتدفع)
        <input name="merchant" list="merchantList" value="${esc(o ? o.merchantName || '' : '')}" placeholder="مثلاً: TOYOTA FINANCE"></label>
      <div class="row"><button class="btn primary" value="save">حفظ</button><button class="btn" value="cancel" formnovalidate>إلغاء</button>
        ${o ? '<button class="btn danger" value="delete" formnovalidate style="margin-inline-start:auto">حذف</button>' : ''}</div>`,
    (fd, action) => {
      if (action === 'delete') {
        if (!confirm('حذف القسط؟')) return false;
        state.obligations = state.obligations.filter((x) => x.id !== id);
      } else {
        const x = o || { id: uid(), contributions: [], payments: [] };
        const oldDue = x.nextDue;
        x.name = String(fd.get('name')).trim();
        x.amount = Math.abs(parseFloat(fd.get('amount'))) || 0;
        x.everyMonths = +fd.get('every') || 1;
        x.nextDue = fd.get('due');
        x.dueDay = L.parseDate(x.nextDue).getDate();
        x.categoryId = fd.get('category') || 'installments';
        const mn = String(fd.get('merchant') || '').trim();
        x.merchantName = mn; x.merchantKey = mn ? P.merchantKey(mn) : '';
        // لو اتغير الميعاد، انقل تحويش الدورة الحالية معاه
        if (oldDue && oldDue !== x.nextDue) x.contributions.forEach((c) => { if (c.cycleDue === oldDue) c.cycleDue = x.nextDue; });
        if (!o) state.obligations.push(x);
        if (x.merchantKey) state.rules[x.merchantKey] = x.categoryId;
      }
      save(); render();
    });
  }

  function saveForObligation(id) {
    const o = state.obligations.find((x) => x.id === id);
    const s = L.obligationStatus(o, new Date());
    const suggest = s.shortfall > 0 ? s.shortfall : Math.min(s.share, s.remaining) || s.share;
    openSheet(`<h2>💰 شِلت على جنب لـ ${esc(o.name)}</h2>
      <p class="hint">حوّشت لحد دلوقتي ${money(s.saved)} من ${money(o.amount)}.${s.shortfall > 0 ? ` المطلوب عشان تعوّض: ${money(s.shortfall)}` : ''}</p>
      <label>المبلغ<input name="amount" type="number" step="0.01" min="0.01" required value="${Math.round(suggest * 100) / 100}" inputmode="decimal" data-autofocus></label>
      <div class="row"><button class="btn primary" value="save">تسجيل</button><button class="btn" value="cancel" formnovalidate>إلغاء</button></div>
      ${(o.contributions || []).filter((c) => c.cycleDue === o.nextDue).length ? `<div class="hint">سجل التحويش في الدورة دي:<br>${o.contributions.filter((c) => c.cycleDue === o.nextDue)
        .map((c) => `${dateFmt.format(L.parseDate(c.date))}: ${money(c.amount)} <button class="btn ghost small" value="del:${esc(c.id)}" formnovalidate>حذف</button>`).join('<br>')}</div>` : ''}`,
    (fd, action) => {
      if (action.startsWith('del:')) {
        o.contributions = o.contributions.filter((c) => c.id !== action.slice(4));
      } else {
        const a = Math.abs(parseFloat(fd.get('amount')));
        if (!a) return false;
        o.contributions.push({ id: uid(), date: L.ymd(new Date()), amount: a, cycleDue: o.nextDue });
        toast('تمام ✅ اتسجّل');
      }
      save(); render();
    });
  }

  function payObligation(id) {
    const o = state.obligations.find((x) => x.id === id);
    if (!confirm(`تسجيل دفع "${o.name}"؟ الميعاد الجاي هيتنقل للدورة اللي بعدها.`)) return;
    L.payObligation(o, { date: L.ymd(new Date()), amount: o.amount });
    save(); render();
    toast('اتسجّل الدفع ✔');
  }

  // ---------- الاستيراد ----------
  const SAMPLES = [
    'إيداع راتب\nمبلغ: SAR 12,500.00\nالى: 4321\nالرصيد: SAR 13,950.00\n{d27} 09:10',
    'شراء عبر نقاط البيع\nبطاقة: 4321;مدى-ابل باي\nمبلغ: SAR 20.00\nلدى: ZAID MARKET\nفي: {d1} 18:20',
    'PoS Purchase\nAmount: 145.75 SAR\nCard: **4321\nAt: ALDREES PETROL\nDate: {d2} 21:05',
    'Purchase of SAR 89.00 at FITNESS TIME on {d3}. Avl Bal SAR 4,100.00',
    'شراء انترنت\nبطاقة: 4321\nمبلغ: SAR 64.50\nلدى: HUNGERSTATION\nفي: {d4} 13:40',
    'سحب صراف\nبطاقة: 4321\nمبلغ: ٥٠٠ ريال\nمكان: ATM ALRAJHI\nالمتاح: ٣٬٢٠٠ ريال',
  ];
  function sampleText() {
    const fmt = (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    const now = new Date();
    const back = (n) => fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
    const salary = periodAt(now).start;
    return SAMPLES.map((s) => s.replace('{d27}', fmt(salary)).replace(/\{d(\d)\}/g, (_, n) => back(+n))).join('\n\n');
  }

  function previewParse() {
    const texts = P.split($('#smsInput').value);
    if (!texts.length) { toast('الصق رسالة الأول'); return; }
    const known = new Set(state.txns.map((t) => hashRaw(t.raw)));
    const items = texts.map((s) => ({ s, r: P.parse(s, { defaultCurrency: state.settings.currency }) }));
    const okCount = items.filter((i) => i.r.ok && !known.has(hashRaw(i.r.raw))).length;
    $('#parsePreview').innerHTML = items.map(({ r }) => {
      if (!r.ok) return `<div class="preview-item bad">✗ ${esc(r.reason)}<div class="meta">${esc(r.raw.slice(0, 80))}</div></div>`;
      const dup = known.has(hashRaw(r.raw));
      const c = cat(guessCategory(r));
      return `<div class="preview-item ${dup ? 'dup' : ''}"><b>${r.type === 'income' ? '＋' : '−'} ${money(r.amount, r.currency)}</b> · ${esc(r.merchant)}
        <div class="meta">${KIND_LABEL[r.kind]} · ${r.date.replace('T', ' ')} · ${c ? esc(c.icon + ' ' + c.name) : '❓ جديد — هتعلّمه'}${dup ? ' · موجودة قبل كده' : ''}</div></div>`;
    }).join('') + (okCount ? `<button class="btn primary block" id="confirmImport" style="margin-top:10px">حفظ ${okCount} عملية</button>` : '');
    const btn = $('#confirmImport');
    if (btn) btn.onclick = () => {
      const res = importMessages(texts);
      $('#smsInput').value = ''; $('#parsePreview').innerHTML = '';
      afterImport(res);
    };
  }

  function afterImport(res) {
    render();
    let msg = `اتضاف ${res.added.length} عملية`;
    if (res.paid.length) msg += ` · اتسجّل دفع: ${res.paid.join('، ')}`;
    if (res.newAccounts.length) msg += ` · مرسل جديد: ${res.newAccounts.join('، ')}`;
    toast(msg);
    show(res.added.some((t) => t.pending) ? 'inbox' : 'home');
  }

  /** تقرير لما الجلب ما يضيفش حاجة: عشان نعرف المشكلة فين */
  function importReport(f, text, parts, res) {
    const reasons = new Map();
    res.skipped.forEach((r) => reasons.set(r.reason, (reasons.get(r.reason) || 0) + 1));
    const samples = res.skipped.slice(-3).reverse();
    let tip;
    if (!text.trim()) tip = 'الملف فاضي. يعني الأتمتة لسه ما حفظتش أي رسالة. اتأكد إن "تشغيل فوراً" متفعّل، وإن الكلمة اللي في "الرسالة تحتوي على" موجودة فعلاً في رسائل البنك.';
    else if (!parts.length) tip = 'مالقيتش رسائل جوه الملف.';
    else tip = 'لقيت رسائل بس مقدرتش أقرا منها عمليات. صوّر الشاشة دي وابعتها عشان أظبّط التطبيق على شكل رسائل بنكك.';
    openSheet(`<h2>نتيجة جلب الرسائل</h2>
      <div class="report">
        <div><span>الملف</span><b dir="ltr">${esc(f.name)} · ${Math.round(f.size / 102.4) / 10} KB</b></div>
        <div><span>رسائل في الملف</span><b>${parts.length}</b></div>
        <div><span>اتضافت</span><b>${res.added.length}</b></div>
        <div><span>موجودة قبل كده</span><b>${res.dups}</b></div>
        <div><span>اتجاهلت</span><b>${res.skipped.length}</b></div>
        ${[...reasons].map(([r, n]) => `<div class="sub"><span>· ${esc(r)}</span><b>${n}</b></div>`).join('')}
      </div>
      <p class="hint" style="margin:0">${tip}</p>
      ${samples.length ? '<div class="hint" style="margin:0">آخر رسائل ما اتقرتش:</div>' + samples.map((r) =>
        `<div class="raw">${esc(r.reason)}\n—\n${esc(String(r.raw).slice(0, 400))}</div>`).join('') : ''}
      ${!samples.length && text.trim() ? `<div class="raw">${esc(text.slice(-400))}</div>` : ''}
      <div class="row"><button class="btn primary" value="ok">تمام</button></div>`, () => {});
  }

  function handleIncomingUrl() {
    const params = new URLSearchParams(location.search || location.hash.slice(1));
    const text = params.get('sms') || params.get('text');
    if (!text) return;
    history.replaceState(null, '', location.pathname);
    const res = importMessages(P.split(text));
    if (!res.added.length) {
      const sk = res.skipped[0];
      toast(res.dups ? 'الرسالة دي متسجلة قبل كده' : 'مقدرتش أفهم الرسالة' + (sk ? ': ' + sk.reason : ''));
      if (!res.dups) { $('#smsInput').value = text; show('add'); }
      return;
    }
    afterImport(res);
  }

  // ---------- التنقل والأحداث ----------
  function show(view) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    window.scrollTo(0, 0);
  }
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
  $('#prevPeriod').onclick = () => { periodAnchor = L.addDays(period.start, -1); render(); };
  $('#nextPeriod').onclick = () => { periodAnchor = period.end; render(); };
  $('#periodLabel').onclick = () => editPeriod();
  $('#periodSettingsBtn').onclick = () => editPeriod();
  $('#txnSearch').oninput = renderTxns;
  $('#bookSearch').oninput = renderBook;
  $('#txnFilter').onchange = renderTxns;
  $('#parseBtn').onclick = previewParse;
  $('#sampleBtn').onclick = () => { $('#smsInput').value = sampleText(); previewParse(); };
  $('#pasteBtn').onclick = async () => {
    try { $('#smsInput').value = await navigator.clipboard.readText(); previewParse(); }
    catch (e) { toast('اضغط مطولاً في المربع واختار لصق'); }
  };
  $('#addOblBtn').onclick = () => editObligation(null);
  $('#smsFile').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let text;
    try { text = await f.text(); } catch (err) { toast('مقدرتش أفتح الملف'); return; }
    const parts = P.split(text);
    const res = importMessages(parts);
    state.settings.lastSync = new Date().toISOString();
    save();
    if (!res.added.length) {
      render();
      if (res.dups && !res.skipped.length) { toast('مفيش رسائل جديدة ✔'); return; }
      importReport(f, text, parts, res);
      return;
    }
    afterImport(res);
    if (res.skipped.length > res.added.length) setTimeout(() => importReport(f, text, parts, res), 600);
  };
  // ---------- كشف الحساب ----------
  /** العملية دي جت قبل كده من رسالة؟ نفس النوع والمبلغ، في خلال يومين (الكشف ساعات بيسجل بعد الرسالة بيوم) */
  function findExisting(r, used) {
    const d = L.parseDate(r.date);
    let best = null, bestDiff = Infinity;
    state.txns.forEach((t) => {
      if (used.has(t.id) || t.type !== r.type || Math.abs(t.amount - r.amount) > 0.009) return;
      const diff = Math.abs(L.parseDate(t.date) - d);
      if (diff <= 2.5 * 864e5 && diff < bestDiff) { best = t; bestDiff = diff; }
    });
    return best;
  }
  function planStatement(parsed) {
    const used = new Set();
    const known = new Set(state.txns.map((t) => hashRaw(t.raw)));
    return parsed.map((r) => {
      if (known.has(hashRaw(r.raw))) return { r, dup: 'نفس الكشف اتضاف قبل كده' };
      const ex = findExisting(r, used);
      if (ex) { used.add(ex.id); return { r, dup: 'جت قبل كده من رسالة: ' + ex.merchant }; }
      return { r };
    });
  }
  function importStatement(plan) {
    const res = { added: [], dups: 0, skipped: [], paid: [], newAccounts: [] };
    plan.forEach(({ r, dup }) => {
      if (dup) { res.dups++; return; }
      const t = {
        id: uid(), date: r.date, type: r.type, kind: r.kind, amount: r.amount, currency: r.currency,
        merchant: state.aliases[r.merchantKey] || r.merchant, bankName: r.merchant, merchantKey: r.merchantKey,
        balance: r.balance, raw: r.raw, source: 'statement', sender: '', accountId: null,
      };
      t.categoryId = guessCategory(t);
      t.pending = !inBook(t.merchantKey) && !['withdrawal', 'fee'].includes(t.kind);
      if (!t.pending) { const o = linkToObligation(t); if (o) res.paid.push(o.name); }
      state.txns.push(t);
      res.added.push(t);
    });
    state.txns.sort((x, y) => (x.date < y.date ? 1 : -1));
    save();
    return res;
  }

  $('#pdfFile').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const box = $('#pdfPreview');
    box.innerHTML = '<p class="hint">⏳ بقرا الكشف…</p>';
    try {
      const S = window.Statement;
      const r = await S.readPdf(f);
      const parsed = S.extractRows(r.pages).map(S.rowToTxn).filter((x) => x.ok);
      if (parsed.length) {
        const plan = planStatement(parsed);
        const fresh = plan.filter((p) => !p.dup);
        const from = parsed[parsed.length - 1].date, to = parsed[0].date;
        const range = [from, to].sort();
        box.innerHTML = `<div class="report" style="margin-top:8px">
            <div><span>الفترة</span><b>${dateFmt.format(L.parseDate(range[0]))} – ${dateFmt.format(L.parseDate(range[1]))}</b></div>
            <div><span>عمليات في الكشف</span><b>${parsed.length}</b></div>
            <div><span>جديدة</span><b>${fresh.length}</b></div>
            <div class="sub"><span>· موجودة قبل كده (من الرسايل أو كشف قبل كده)</span><b>${plan.length - fresh.length}</b></div>
          </div>
          <div class="stmt-list">${plan.slice(0, 60).map(({ r: x, dup }) => `<div class="stmt-row ${dup ? 'dup' : ''}">
            <span><b>${esc(x.merchant)}</b><small>${dateFmt.format(L.parseDate(x.date))} · ${KIND_LABEL[x.kind] || ''}${dup ? ' · ' + esc(dup) : ''}</small></span>
            <b class="${x.type === 'income' ? 'in' : 'out'}">${x.type === 'income' ? '+' : '−'}${money(x.amount)}</b></div>`).join('')}
            ${plan.length > 60 ? `<div class="hint">و ${plan.length - 60} عملية كمان</div>` : ''}</div>
          ${fresh.length ? `<button class="btn primary block" id="stmtImport">إضافة ${fresh.length} عملية جديدة</button>
            <p class="hint" style="margin:6px 0 0">الأماكن اللي في دفتر التجار هتتصنّف لوحدها، والجديدة هتروح للرسائل الجديدة عشان تأكدها.</p>`
            : '<p class="hint">✅ كل عمليات الكشف موجودة عندك قبل كده.</p>'}`;
        const btn = $('#stmtImport');
        if (btn) btn.onclick = () => { box.innerHTML = ''; afterImport(importStatement(plan)); };
        return;
      }
      // مالقيناش جدول: نعرض اللي اتقرا عشان نعرف الشكل
      const text = S.mask(r.lines.slice(0, 120).map(S.lineText).join('\n'));
      box.innerHTML = r.lines.length
        ? `<p class="hint" style="margin:8px 0 4px">ما عرفتش أقرا جدول العمليات من الكشف ده. ده اللي اتقرا منه (أرقام الحسابات الطويلة اتخبّت لوحدها):</p>
           <textarea id="pdfText" rows="12" dir="auto">${esc(text)}</textarea>
           <p class="hint" style="margin:6px 0">امسح اسمك وأي رقم حساب لسه باين، واضغط نسخ وابعتهولي عشان أظبّط القراءة.</p>
           <button class="btn" id="pdfCopy">📋 نسخ</button>`
        : '<p class="hint">مالقيتش كلام جوه الملف. ممكن يكون الكشف صورة متصورة مش ملف PDF عادي. لو كده، ابعتلي صورة شاشة منه وأنا أشوف.</p>';
      const cp = $('#pdfCopy');
      if (cp) cp.onclick = async () => {
        const t = $('#pdfText');
        try { await navigator.clipboard.writeText(t.value); toast('اتنسخ ✔'); }
        catch (err) { t.select(); toast('اضغط مطولاً واختار نسخ'); }
      };
    } catch (err) {
      box.innerHTML = `<p class="hint">⚠️ مقدرتش أقرا الملف: ${esc(err.message || err)}</p>`;
    }
  };
  const standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  $('#installCard').hidden = standalone;

  document.addEventListener('click', (e) => {
    const hit = e.target.closest && e.target.closest('rect.hit');
    if (hit) {
      $$('rect.hit.on').forEach((r) => r.classList.remove('on'));
      hit.classList.add('on');
      $('#chartTip').textContent = hit.dataset.tip;
      return;
    }
    if (e.target.id === 'notifyBtn') {
      Notification.requestPermission().then(() => { render(); if (Notification.permission === 'granted') notify('🔔 التنبيهات اشتغلت', 'هنبّهك لما تقرّب من حد أي قسم.'); });
      return;
    }
    const det = e.target.closest('[data-detail],[data-sort],#detailBack');
    if (det) {
      if (det.id === 'detailBack') show('home');
      else if (det.dataset.detail) openDetail(det.dataset.detail);
      else { detail.sort = det.dataset.sort; renderDetail(); }
      return;
    }
    const el = e.target.closest('[data-confirm],[data-confirm-all],[data-del-txn],[data-book],[data-debt-take],[data-debt-back],[data-edit-debt],[data-add-debt],[data-txn],[data-learn],[data-newcat],[data-edit-acc],[data-add-acc],[data-acc],[data-edit-obl],[data-save-obl],[data-pay-obl],[data-delcat],[data-delrule],[data-go],.bar-row,.limit-row');
    if (!el) return;
    const d = el.dataset;
    if (d.confirm) { confirmGroup(d.confirm, el.closest('.inbox-group')); return; }
    if (d.confirmAll !== undefined) { confirmAllGuessed(); return; }
    if (d.delTxn) {
      if (!confirm('حذف الرسالة دي؟ (مكررة أو مش عملية)')) return;
      state.txns = state.txns.filter((t) => t.id !== d.delTxn);
      save(); render(); return;
    }
    if (d.book) { editBook(d.book); return; }
    if (d.debtTake) debtEntry(d.debtTake, true);
    else if (d.debtBack) debtEntry(d.debtBack, false);
    else if (d.editDebt) editDebt(d.editDebt);
    else if (d.addDebt !== undefined) editDebt(null);
    else if (d.txn) editTxn(d.txn);
    else if (d.learn) {
      const key = el.closest('[data-key]').dataset.key;
      const n = learn(key, d.learn);
      save(); render();
      toast(`اتعلمت 👍 (${n} عملية)`);
    } else if (d.newcat) {
      const key = el.closest('[data-key]').dataset.key;
      newCategory(d.newcat, (c) => learn(key, c.id));
    } else if (d.editAcc) editAccount(d.editAcc);
    else if (d.addAcc !== undefined) editAccount(null);
    else if (d.acc !== undefined) {
      $('#txnSearch').value = '';
      $('#txnFilter').value = d.acc === '__none' ? 'all' : 'acc:' + d.acc;
      renderTxns(); show('txns');
    } else if (d.editObl) editObligation(d.editObl);
    else if (d.saveObl) saveForObligation(d.saveObl);
    else if (d.payObl) payObligation(d.payObl);
    else if (d.delcat) {
      const used = state.txns.some((t) => t.categoryId === d.delcat);
      if (!confirm(used ? 'القسم ده عليه عمليات، هترجع غير مصنّفة. متأكد؟' : 'حذف القسم؟')) return;
      state.categories = state.categories.filter((c) => c.id !== d.delcat);
      state.txns.forEach((t) => { if (t.categoryId === d.delcat) t.categoryId = null; });
      Object.keys(state.rules).forEach((k) => { if (state.rules[k] === d.delcat) delete state.rules[k]; });
      save(); render();
    }
    else if (d.go) show(d.go);
    else if (el.classList.contains('bar-row') || el.classList.contains('limit-row')) {
      const c = cat(d.cat);
      $('#txnFilter').value = c ? 'all' : 'uncat';
      $('#txnSearch').value = c ? c.name : '';
      renderTxns(); show('txns');
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.limit) {
      const c = cat(e.target.dataset.limit);
      const v = Math.abs(parseFloat(e.target.value));
      if (v > 0) c.limit = v; else delete c.limit;
      // تغيير الحد: نسمح بالتنبيه تاني لو القسم لسه فوق الحد الجديد
      const pk = L.ymd(periodAt(new Date()).start) + '|' + c.id;
      if (state.settings.limitAlerts) delete state.settings.limitAlerts[pk];
      e.target.blur();
      save(); render();
      toast(v > 0 ? `حد ${c.name}: ${nf.format(v)} 👍` : `اتشال حد ${c.name}`);
      return;
    }
    if (e.target.id === 'onlyFlags') { detail.onlyFlags = e.target.checked; renderDetail(); }
  });
  $('#manualForm [name=type]').onchange = renderMerchantList;
  $('#manualForm [name=date]').value = L.ymd(new Date());
  $('#manualForm').onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const merchant = String(fd.get('merchant')).trim();
    const t = {
      id: uid(), date: fd.get('date') + 'T12:00', type: fd.get('type'), kind: 'manual',
      amount: Math.abs(parseFloat(fd.get('amount'))), currency: state.settings.currency,
      merchant, merchantKey: P.merchantKey(merchant), raw: '', source: 'manual',
    };
    t.categoryId = fd.get('category') || guessCategory(t);
    if (fd.get('category')) state.rules[t.merchantKey] = t.categoryId;
    linkToObligation(t);
    state.txns.push(t);
    state.txns.sort((a, b) => (a.date < b.date ? 1 : -1));
    save(); e.target.reset(); $('#manualForm [name=date]').value = L.ymd(new Date());
    render(); toast('اتضافت ✔');
  };

  $('#defCurrency').onchange = (e) => { state.settings.currency = e.target.value; save(); render(); };
  $('#catForm').onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (addCategory(fd.get('name'), fd.get('icon'), fd.get('kind'))) { e.target.reset(); save(); render(); }
  };

  $('#exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'masroufi-backup-' + L.ymd(new Date()) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s || !Array.isArray(s.txns)) throw new Error('bad');
      if (!confirm(`استيراد ${s.txns.length} عملية؟ البيانات الحالية هتتستبدل.`)) return;
      state = migrate(s);
      save(); periodAnchor = new Date(); render(); toast('اتستوردت النسخة ✔');
    } catch (err) { toast('الملف ده مش نسخة صحيحة'); }
    e.target.value = '';
  };
  $('#restartBtn').onclick = () => {
    if (!confirm('هيتمسح كل العمليات، ودفتر التجار والأقسام والأقساط والسلف هيفضلوا زي ما هم. بعدها اضغط "جلب الرسائل" عشان الرسايل تتقري من جديد. متأكد؟')) return;
    state.txns = [];
    state.accounts.forEach((a) => { a.auto = false; });
    save(); periodAnchor = new Date(); render(); show('home');
    toast('اتمسحت العمليات. اضغط 📥 جلب الرسائل');
  };
  $('#resetBtn').onclick = () => {
    if (!confirm('هيتمسح كل حاجة نهائياً. متأكد؟')) return;
    state = blank(); save(); render(); toast('اتمسحت البيانات');
  };

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  render();
  handleIncomingUrl();
})();
