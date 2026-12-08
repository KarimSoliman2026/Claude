/*
 * محلل رسائل البنك (SMS).
 * بيقرا الرسالة سطر سطر: أول سطر = نوع العملية، وكل سطر بعده بيبدأ بكلمة بتقول هو إيه
 * (عبر / من / لـ / بـ / مبلغ / لدى / القسط / رسوم ...). مبني على رسايل حقيقية من الراجحي،
 * ومعاه قراءة عامة احتياطي لأشكال تانية.
 * يعمل في المتصفح (window.SmsParser) وفي Node (module.exports) للاختبارات.
 */
(function (root) {
  'use strict';

  /** تنضيف: أرقام عربية، أشكال حروف، وحروف خفية (زي علامة الاتجاه اللي قبل التاريخ في الراجحي) */
  function normDigits(s) {
    return String(s || '')
      .normalize('NFKC')
      .replace(/ی/g, 'ي').replace(/ک/g, 'ك')
      .replace(/[؜​-‏‪-‮⁠⁦-⁩﻿]/g, '')
      .replace(/ـ(?=[ء-ي])/g, '') // التطويل جوه الكلمة بس ("لـدى" = "لدى")، مش "لـZAID"
      .replace(/[   ]/g, ' ')
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/٫/g, '.')
      .replace(/٬/g, ',')
      .replace(/\r/g, '');
  }

  // رسائل مش عمليات منفذة
  const SKIP_RULES = [
    { re: /رمز\s*(التحقق|التفعيل|الدخول)|كلمة\s*المرور|\bOTP\b|verification\s*code|passcode|one[-\s]?time/i, reason: 'رمز تحقق' },
    { re: /مرفوض|رفض|لم\s*تتم|غير\s*ناجح|declined|rejected|insufficient|failed|unsuccessful/i, reason: 'عملية مرفوضة' },
  ];

  // نوع العملية: بنشوف أول سطر الأول، ولو ما عرفناش بنشوف الرسالة كلها
  const TYPE_RULES = [
    { re: /استرداد|مسترد|إرجاع|ارجاع|عكس\s*عملية|refund|reversal|reversed|cashback/i, type: 'income', kind: 'refund' },
    { re: /راتب|رواتب|salary|payroll/i, type: 'income', kind: 'salary' },
    { re: /وارد[ةه]|تحويل\s*وارد|إيداع|ايداع|deposit|incoming|received|credited/i, type: 'income', kind: 'deposit' },
    { re: /قسط|اقساط|أقساط|installment/i, type: 'expense', kind: 'installment' },
    { re: /سحب|withdraw|\bATM\b|صراف/i, type: 'expense', kind: 'withdrawal' },
    { re: /صادر[ةه]|تحويل\s*صادر|حوال[ةه]|تحويل|transfer|outgoing/i, type: 'expense', kind: 'transfer' },
    { re: /مدفوعات|سداد|فاتور[ةه]|\bbill\b|sadad|payment/i, type: 'expense', kind: 'bill' },
    { re: /شراء|مشتريات|purchase|\bPOS\b|نقاط\s*البيع|خصم|debited|\bdebit\b|spent|charged/i, type: 'expense', kind: 'purchase' },
  ];
  function detectType(s) {
    for (const r of TYPE_RULES) if (r.re.test(s)) return { type: r.type, kind: r.kind };
    return null;
  }

  const CUR = '(SAR|SR|ر\\.?\\s?س\\.?|ريال|EGP|L\\.?E|جنيه|ج\\.?\\s?م\\.?|USD|US\\$|\\$|دولار|AED|درهم|KWD|دينار|EUR|€|يورو)';
  const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  const RE_CUR_NUM = new RegExp(CUR + '\\s*[:：]?\\s*' + NUM, 'i');
  const RE_NUM_CUR = new RegExp(NUM + '\\s*' + CUR, 'i');

  function normCurrency(c) {
    if (!c) return null;
    const s = c.toUpperCase().replace(/\s|\./g, '');
    if (/^(SAR|SR|رس|ريال)$/.test(s)) return 'SAR';
    if (/^(EGP|LE|جنيه|جم)$/.test(s)) return 'EGP';
    if (/^(USD|US\$|\$|دولار)$/.test(s)) return 'USD';
    if (/^(AED|درهم)$/.test(s)) return 'AED';
    if (/^(KWD|دينار)$/.test(s)) return 'KWD';
    if (/^(EUR|€|يورو)$/.test(s)) return 'EUR';
    return s;
  }

  /** مبلغ من نص: "SAR 285.09" أو "1200.50 SAR" أو "SR 95" */
  function moneyIn(s, needCurrency) {
    let m = RE_CUR_NUM.exec(s);
    if (m) return { value: +m[2].replace(/,/g, ''), currency: normCurrency(m[1]) };
    m = RE_NUM_CUR.exec(s);
    if (m) return { value: +m[1].replace(/,/g, ''), currency: normCurrency(m[2]) };
    if (needCurrency) return null;
    m = new RegExp('^\\s*' + NUM).exec(s);
    return m ? { value: +m[1].replace(/,/g, ''), currency: null } : null;
  }

  /**
   * عناوين السطور. الترتيب مهم: الأطول/الأدق الأول.
   * "لـ" و"بـ" و"من" و"عبر" ممكن تيجي لازقة في الكلام من غير نقطتين (زي "لـZAID MARKET" و"من7777").
   */
  const FIELD_RULES = [
    [/^(?:المبلغ\s*المتبقي|المتبقي|remaining)\s*[:：]?\s*(.*)$/i, 'remaining'],
    [/^(?:الرصيد\s*المتاح|الرصيد|رصيد|المتاح|available\s*balance|balance|avl\.?\s*bal\.?)\s*[:：]?\s*(.*)$/i, 'balance'],
    [/^(?:الرسوم|رسوم|fees?)\s*[:：]?\s*(.*)$/i, 'fee'],
    [/^(?:القسط|قيمة\s*القسط)\s*[:：]\s*(.*)$/, 'amount'],
    [/^(?:المبلغ|مبلغ|بمبلغ|amount|amt)\s*[:：]?\s*(.*)$/i, 'amount'],
    // "بـSAR 285.09" / "بSR 100" — لازم بعدها عملة أو رقم على طول، عشان "بطاقة" ما تتقريش مبلغ
    [/^بـ?\s*[:：]?\s*((?:SAR|SR|USD|EGP|AED|KWD|EUR|\$|ريال|ر\.?\s?س|\d).*)$/i, 'amount'],
    [/^(?:رقم\s*الفاتور[ةه]|رقم\s*العملي[ةه]|المرجع|الخدم[ةه]|ref)\b/i, 'ignore'],
    [/^(?:لدى|لدي|عند|اسم\s*التاجر|التاجر|merchant|at)\s*[:：]?\s*(.+)$/i, 'merchant'],
    [/^(?:اسم\s*المفوتر|المفوتر|الجه[ةه]|biller|payee)\s*[:：]?\s*(.+)$/i, 'merchant'],
    [/^(?:عبر|بطاق[ةه]|البطاق[ةه]|card|via)\s*[:：]?\s*(.+)$/i, 'via'],
    [/^(?:من|from)\s*[:：]?\s*(.+)$/i, 'from'],
    [/^(?:لـ|ل(?=[:：;\d\sA-Za-z])|إلى|الى|الي|لصالح|المستفيد|beneficiary|to)\s*[:：]?\s*(.+)$/i, 'to'],
    [/^(?:في|بتاريخ|التاريخ|تاريخ|date|on)\s*[:：]?\s*(.+)$/i, 'date'],
  ];
  const DATE_RE = /\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/;

  /** "1234;محمد علي" / ";MODERN COMPANY" / "7777" / "KING ROAD BR. DRIVE-UP" */
  function party(v) {
    const out = { account: '', name: '' };
    if (!v) return out;
    String(v).split(/[;؛]/).map((p) => p.trim()).filter(Boolean).forEach((p) => {
      if (/^[*xX#\s-]*\d{3,}$/.test(p) && !out.account) out.account = p.replace(/\D/g, '').slice(-4);
      else if (/\p{L}/u.test(p) && !out.name) out.name = p;
    });
    return out;
  }

  function readFields(lines) {
    const f = { title: lines[0] || '', amount: null, fee: null, balance: null, remaining: null, merchant: '', via: '', from: '', to: '', date: '' };
    lines.slice(1).forEach((line) => {
      for (const [re, key] of FIELD_RULES) {
        const m = re.exec(line);
        if (!m) continue;
        const v = (m[1] || '').trim();
        if (key === 'ignore') return;
        if (key === 'amount' || key === 'fee' || key === 'balance' || key === 'remaining') {
          const money = moneyIn(v, false);
          if (money && f[key] == null) f[key] = money;
          return;
        }
        if (!f[key]) f[key] = v;
        return;
      }
      if (!f.date && DATE_RE.test(line)) f.date = line;
    });
    return f;
  }

  function cleanName(s) {
    return String(s || '').replace(/\s+/g, ' ').replace(/^[\s:：\-–.,،;]+|[\s:：\-–,،;]+$/g, '').slice(0, 60).trim();
  }

  // ---------- قراءة احتياطي لأشكال رسايل تانية (سطر واحد، بنوك تانية) ----------
  const BALANCE_RE = /رصيد|الرصيد|المتاح|متاح|متبقي|المتبقي|رسوم|balance|\bbal\b|available|\bavl\b|limit|الحد|fee/i;
  function genericAmount(text) {
    const re = new RegExp(CUR + '\\s*[:：]?\\s*' + NUM + '|' + NUM + '\\s*' + CUR, 'gi');
    let m, lastEnd = 0;
    while ((m = re.exec(text))) {
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      const ctx = text.slice(Math.max(lastEnd, lineStart), m.index);
      lastEnd = m.index + m[0].length;
      if (BALANCE_RE.test(ctx)) continue;
      const v = m[2] || m[3];
      return { value: +v.replace(/,/g, ''), currency: normCurrency(m[1] || m[4]) };
    }
    m = new RegExp('(?:بمبلغ|مبلغ|المبلغ|amount)\\s*[:：]?\\s*' + NUM, 'i').exec(text);
    return m ? { value: +m[1].replace(/,/g, ''), currency: null } : null;
  }
  const STOP_RE = /(\s+|^)(في|بتاريخ|تاريخ|بمبلغ|مبلغ|المبلغ|بطاقة|البطاقة|رصيد|الرصيد|on|date|amount|card|balance|avl|via|using|with|عبر)(\s*[:：]|\s+|$).*$/i;
  function genericMerchant(text, kind) {
    const tries = kind === 'deposit' || kind === 'refund' || kind === 'salary'
      ? [/(?:^|\s)(?:من|from)\s*[:：]?\s*([^\n]+)/i]
      : [/(?:^|\s)(?:لدى|لدي|عند|at)\s*[:：]?\s*([^\n]+)/i, /(?:^|\s)(?:من|from)\s+(?!بطاق|حساب|card|account|your)([^\n]+)/i];
    for (const re of tries) {
      const m = re.exec(text);
      if (!m) continue;
      let v = m[1].replace(STOP_RE, '').replace(new RegExp(CUR + '\\s*' + NUM + '.*$', 'i'), '').replace(/\.\s.*$/, '');
      v = cleanName(v);
      if (v && /\p{L}/u.test(v)) return v;
    }
    return '';
  }

  // ---------- التاريخ ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function toLocalISO(dt) {
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes());
  }
  function validDate(y, mo, d) {
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    const dt = new Date(y, mo - 1, d);
    return dt.getMonth() === mo - 1 ? dt : null;
  }

  /**
   * تاريخ زي "6/12/26" (يوم/شهر/سنة) أو "26/12/4" (سنة/شهر/يوم) — الراجحي بيستخدم الاتنين.
   * بنجرب الاحتمالات ونختار الأقرب لوقت وصول الرسالة (أو النهارده).
   */
  function readDate(s, ref) {
    ref = ref || new Date();
    let hh = 12, mi = 0;
    const t = /(?:^|[^\d])(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i.exec(s);
    if (t) {
      hh = +t[1]; mi = +t[2];
      const ap = (t[3] || '').toUpperCase();
      if ((ap === 'PM' || ap === 'م') && hh < 12) hh += 12;
      if ((ap === 'AM' || ap === 'ص') && hh === 12) hh = 0;
    }
    const m = /(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})/.exec(s);
    if (!m) return null;
    const [a, b, c] = [m[1], m[2], m[3]];
    const cands = [];
    if (a.length === 4) cands.push(validDate(+a, +b, +c));
    else if (c.length === 4) { cands.push(validDate(+c, +b, +a)); cands.push(validDate(+c, +a, +b)); }
    else {
      cands.push(validDate(2000 + +c, +b, +a)); // يوم/شهر/سنة
      cands.push(validDate(2000 + +a, +b, +c)); // سنة/شهر/يوم
    }
    let best = null;
    cands.filter(Boolean).forEach((dt) => {
      const diff = (dt - ref) / 864e5;
      if (diff > 3 || diff < -800) return;
      if (!best || Math.abs(diff) < Math.abs((best - ref) / 864e5)) best = dt;
    });
    if (!best) return null;
    best.setHours(hh, mi);
    return best;
  }

  const MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'إبريل': 4, 'مايو': 5, 'يونيو': 6, 'يونيه': 6,
    'يوليو': 7, 'يوليه': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12,
    'كانون الثاني': 1, 'شباط': 2, 'آذار': 3, 'نيسان': 4, 'أيار': 5, 'حزيران': 6, 'تموز': 7, 'آب': 8, 'أيلول': 9,
    'تشرين الأول': 10, 'تشرين الثاني': 11, 'كانون الأول': 12,
  };
  function monthNum(w) {
    w = w.toLowerCase();
    if (MONTHS[w]) return MONTHS[w];
    if (/^[a-z]{3}/.test(w)) return MONTHS[w.slice(0, 3)] || 0;
    return 0;
  }

  /** "التاريخ الحالي" من اختصار الأيفون بأي تنسيق شائع (عربي أو إنجليزي) */
  function parseLooseDate(str) {
    const s = normDigits(str).trim();
    if (!s) return null;
    let y, mo, d, m;
    const mNames = Object.keys(MONTHS).concat(['[A-Za-z]{3,9}']).sort((a, b) => b.length - a.length).join('|');
    if ((m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = new RegExp('(' + mNames + ')\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})', 'i').exec(s)) && monthNum(m[1])) { mo = monthNum(m[1]); d = +m[2]; y = +m[3]; }
    else if ((m = new RegExp('(\\d{1,2})\\s+(' + mNames + ')\\.?,?\\s+(\\d{4})', 'i').exec(s)) && monthNum(m[2])) { d = +m[1]; mo = monthNum(m[2]); y = +m[3]; }
    else if ((m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) {
      const a = +m[1], b = +m[2];
      y = +m[3] < 100 ? +m[3] + 2000 : +m[3];
      if (b > 12 && a <= 12) { mo = a; d = b; } else { d = a; mo = b; }
    } else return null;
    let hh = 12, mi = 0;
    const t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i.exec(s.slice(m.index + m[0].length));
    if (t) {
      hh = +t[1]; mi = +t[2];
      const ap = (t[3] || '').toUpperCase();
      if ((ap === 'PM' || ap === 'م') && hh < 12) hh += 12;
      if ((ap === 'AM' || ap === 'ص') && hh === 12) hh = 0;
    }
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 2000)) return null;
    return new Date(y, mo - 1, d, hh, mi);
  }

  /** مفتاح ثابت لاسم المكان: حروف كبيرة، من غير أرقام ورموز. "ALDREES 7" = "ALDREES 12" */
  function merchantKey(name) {
    const acct = /^\s*تحويل\s+(إلى|الى|الي|من)\s+(\d{4})\s*$/.exec(String(name || ''));
    if (acct) return 'تحويل ' + (acct[1] === 'من' ? 'من' : 'الي') + ' ' + acct[2];
    const k = String(name || '')
      .toUpperCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^\p{L}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return k || String(name || '').trim().toUpperCase();
  }

  const DEFAULT_NAMES = { salary: 'راتب', withdrawal: 'سحب نقدي', deposit: 'إيداع', refund: 'استرداد', transfer: 'تحويل', installment: 'قسط' };

  function parse(raw, opts) {
    opts = opts || {};
    const out = { ok: false, raw: String(raw || '').trim() };
    let lines = normDigits(raw).split('\n').map((l) => l.trim()).filter((l) => l && !/^-{3,}$/.test(l));

    // سطور الاختصار: "وصلت: <التاريخ الحالي>" و "المرسل: <اسم البنك>"
    let sender = '', received = null;
    lines = lines.filter((l) => {
      let m = /^(?:المرسل|sender)\s*[:：]\s*(.*)$/i.exec(l);
      if (m) { sender = m[1].trim(); return false; }
      m = /^(?:وصلت|received)\s*[:：]?\s*(.*)$/i.exec(l);
      if (m) { received = parseLooseDate(m[1]) || received; return false; }
      return true;
    });
    const text = lines.join('\n');
    if (!text) { out.reason = 'رسالة فارغة'; return out; }
    for (const s of SKIP_RULES) if (s.re.test(text)) { out.reason = s.reason; return out; }

    const f = readFields(lines);
    const t = detectType(f.title) || detectType(text);
    if (!t) { out.reason = 'لم يتم التعرف على نوع العملية'; return out; }

    // المبلغ: من سطر المبلغ، وإلا من أول سطر ("شراء انترنت بـSR 95")، وإلا بحث عام
    const amount = f.amount || moneyIn(f.title, true) || genericAmount(text);
    if (!amount || !(amount.value > 0)) { out.reason = 'لم يتم العثور على مبلغ'; return out; }

    // الطرف التاني: اسم المحل أو الشخص أو الجهة
    const from = party(f.from), to = party(f.to);
    const titleRest = (re) => cleanName(f.title.replace(re, '').replace(new RegExp('بـ?\\s*' + CUR + '.*$', 'i'), ''));
    let name = '';
    if (t.type === 'income') name = from.name || cleanName(f.merchant) || (from.account ? 'تحويل من ' + from.account : '');
    else if (t.kind === 'transfer') name = to.name || cleanName(f.merchant) || (to.account ? 'تحويل إلى ' + to.account : '');
    else if (t.kind === 'installment') name = cleanName(f.merchant) || titleRest(/^خصم\s*[:：]?\s*/);
    else if (t.kind === 'bill') name = cleanName(f.merchant) || to.name || titleRest(/^(?:مدفوعات|سداد\s*فاتور[ةه]|سداد|دفع)\s*[:：]?\s*/);
    else name = cleanName(f.merchant) || to.name || from.name;
    if (!name || !/\p{L}/u.test(name)) name = genericMerchant(text, t.kind) || DEFAULT_NAMES[t.kind] || 'غير معروف';

    const via = party(f.via);
    const ref = received || opts.now || new Date();
    const date = (f.date && readDate(f.date, ref)) || readDate(text, ref) || received || opts.now || new Date();

    Object.assign(out, {
      ok: true,
      type: t.type,
      kind: t.kind,
      amount: Math.round(amount.value * 100) / 100,
      currency: amount.currency || opts.defaultCurrency || 'SAR',
      merchant: name,
      merchantKey: merchantKey(name),
      date: toLocalISO(date),
      sender,
      card: via.account || (t.type === 'income' ? to.account : from.account) || '',
      balance: f.balance ? f.balance.value : null,
      fee: f.fee ? f.fee.value : null,
    });
    return out;
  }

  // تقسيم نص ملصوق إلى رسائل: لو فيه فواصل --- (ملف الاختصارات) نقسم عليها بس، غير كده على السطر الفاضي
  function split(text) {
    const t = '\n' + String(text || '').replace(/\r/g, '') + '\n';
    const re = /^\s*(?:-{3,}|={3,})\s*$/m.test(t) ? /\n\s*(?:-{3,}|={3,})\s*(?=\n)/ : /\n\s*\n/;
    return t.split(re).map((s) => s.trim()).filter(Boolean);
  }

  /** نص الرسالة من غير سطور الاختصار (وصلت/المرسل/---)، مقسّم سطور */
  function bodyLines(raw) {
    return normDigits(raw).split('\n').map((l) => l.trim())
      .filter((l) => l && !/^-{3,}$/.test(l) && !/^(?:وصلت|received|المرسل|sender)\s*[:：]/i.test(l));
  }

  const api = { parse, split, merchantKey, normDigits, parseLooseDate, bodyLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SmsParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
