/*
 * محلل رسائل البنك (SMS) — يتعرف على نوع العملية والمبلغ والتاجر والتاريخ.
 * يعمل في المتصفح (window.SmsParser) وفي Node (module.exports) للاختبارات.
 */
(function (root) {
  'use strict';

  function normDigits(s) {
    return String(s || '')
      // أشكال الحروف العربية "المعروضة" والرموز (زي ﷼) بترجع لحروف عادية
      .normalize('NFKC')
      .replace(/ی/g, 'ي').replace(/ک/g, 'ك')
      // التطويل والحروف الخفية اللي بتيجي في الرسايل
      .replace(/[\u0640\u200b-\u200d\u2060\ufeff]/g, '')
      .replace(/[\u00a0\u2007\u202f]/g, ' ')
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/٫/g, '.')
      .replace(/٬/g, ',')
      .replace(/\r/g, '')
      .replace(/[‎‏‪-‮]/g, '');
  }

  // رسائل لا تمثل عملية مالية منفذة
  const SKIP_RULES = [
    { re: /رمز\s*(التحقق|التفعيل|الدخول)|كلمة\s*المرور|\bOTP\b|verification\s*code|passcode|one[-\s]?time/i, reason: 'رمز تحقق' },
    { re: /مرفوض|رفض|لم\s*تتم|غير\s*ناجح|declined|rejected|insufficient|failed|unsuccessful/i, reason: 'عملية مرفوضة' },
  ];

  const SALARY_RE = /راتب|رواتب|salary|payroll/i;

  // كل قاعدة: نمط، نوع (دخل/مصروف)، وصف
  const TYPE_RULES = [
    { re: /استرداد|مسترد|إرجاع|ارجاع|عكس\s*عملية|refund|reversal|reversed|cashback|كاش\s*باك/i, type: 'income', kind: 'refund' },
    { re: /حوال[ةه]\s*(محلي[ةه]\s*|داخلي[ةه]\s*|فوري[ةه]\s*|دولي[ةه]\s*)?وارد[ةه]|تحويل\s*وارد|وارد[ةه]|incoming|received|credited|إيداع|ايداع|deposit|إضافة|اضافة|تم\s*إضافة|credit(?!\s*card)/i, type: 'income', kind: 'deposit' },
    { re: /سحب|withdraw|\bATM\b|صراف/i, type: 'expense', kind: 'withdrawal' },
    { re: /حوال[ةه]\s*(محلي[ةه]\s*|داخلي[ةه]\s*|فوري[ةه]\s*|دولي[ةه]\s*)?صادر[ةه]|تحويل\s*صادر|صادر[ةه]|transfer\s*(out|to)|outgoing|\bsent\b/i, type: 'expense', kind: 'transfer' },
    { re: /سداد|فاتور[ةه]|مدفوعات|\bbill\b|sadad|payment/i, type: 'expense', kind: 'bill' },
    { re: /شراء|مشتريات|purchase|\bPOS\b|نقاط\s*البيع|apple\s*pay|ابل\s*باي|آبل\s*باي|\bmada\b|خصم|debited|\bdebit\b|spent|charged/i, type: 'expense', kind: 'purchase' },
    { re: /حوال[ةه]|تحويل|transfer/i, type: 'expense', kind: 'transfer' },
  ];

  const CUR = '(SAR|SR|ر\\.?\\s?س\\.?|ريال|EGP|L\\.?E|جنيه|ج\\.?\\s?م\\.?|USD|US\\$|\\$|دولار|AED|درهم|KWD|دينار|EUR|€|يورو)';
  const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  const AMOUNT_PATTERNS = [
    { re: new RegExp(CUR + '\\s*[:：]?\\s*' + NUM, 'gi'), cur: 1, num: 2 },
    { re: new RegExp(NUM + '\\s*' + CUR, 'gi'), cur: 2, num: 1 },
    { re: new RegExp('(?:بمبلغ|مبلغ|المبلغ|قيمة|amount|amt)\\s*[:：]?\\s*' + NUM, 'gi'), cur: 0, num: 1 },
  ];
  const BALANCE_RE = /رصيد|الرصيد|المتاح|متاح|balance|\bbal\b|available|\bavl\b|limit|الحد/i;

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

  function findAmounts(text) {
    const found = new Map(); // numIndex -> {value, currency, index}
    for (const p of AMOUNT_PATTERNS) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(text))) {
        const numStr = m[p.num];
        const numIndex = m.index + m[0].lastIndexOf(numStr);
        const value = parseFloat(numStr.replace(/,/g, ''));
        if (!isFinite(value) || value <= 0) continue;
        const prev = found.get(numIndex);
        const currency = p.cur ? normCurrency(m[p.cur]) : null;
        if (!prev) found.set(numIndex, { value, currency, index: Math.min(m.index, numIndex), numIndex });
        else if (!prev.currency && currency) prev.currency = currency;
      }
    }
    const list = [...found.values()].sort((a, b) => a.numIndex - b.numIndex);
    // سياق كل مبلغ = النص من نهاية المبلغ السابق (أو بداية السطر) حتى المبلغ
    let lastEnd = 0;
    for (const a of list) {
      const lineStart = text.lastIndexOf('\n', a.index) + 1;
      const from = Math.max(lastEnd, lineStart);
      a.context = text.slice(from, a.numIndex);
      a.isBalance = BALANCE_RE.test(a.context);
      lastEnd = a.numIndex + 1;
    }
    return list;
  }

  function detectType(text) {
    if (SALARY_RE.test(text)) return { type: 'income', kind: 'salary' };
    let best = null;
    TYPE_RULES.forEach((r, order) => {
      const m = r.re.exec(text);
      if (m && (!best || m.index < best.index)) best = { index: m.index, order, type: r.type, kind: r.kind };
    });
    return best ? { type: best.type, kind: best.kind } : null;
  }

  const STOP_RE = /(\s+|^)(في|بتاريخ|تاريخ|يوم|بمبلغ|مبلغ|المبلغ|بطاقة|البطاقة|رصيد|الرصيد|المتاح|on|date|amount|card|balance|bal|avl|via|using|with|من\s+بطاقة|عبر)(\s*[:：]|\s+|$).*$/i;

  function cleanMerchant(s) {
    if (!s) return '';
    let m = s.split('\n')[0];
    m = m.replace(STOP_RE, '');
    m = m.replace(new RegExp(CUR + '\\s*' + NUM + '.*$', 'i'), '');
    m = m.replace(/[;,،|]\s.*$/, '').replace(/\.\s.*$/, '');
    m = m.replace(/^[\s:：\-–]+|[\s:：\-–.,،;]+$/g, '');
    m = m.replace(/^\d+\s*[-–]\s*/, '');
    // "التاجر الشريك: X" اتلقطت من "التاجر": نشيل بقية العنوان لحد النقطتين
    m = m.replace(/^[^:：\d]{1,20}[:：]\s*(?=\S)/, ''); // "001 - STC" = "STC" 
    return m.trim().slice(0, 60);
  }

  const MERCHANT_LABELS = /(?:^|[\s\n])(?:لدى|لدي|عند|في\s+متجر|المتجر|التاجر|اسم\s+التاجر|merchant|at|@|مكان|المكان|location|place)\s*[:：]?\s*([^\n]+)/i;
  const FROM_LABEL = /(?:^|[\s\n])(?:من|from|المرسل|sender)\s*[:：]\s*([^\n]+)/i;
  const FROM_LOOSE = /(?:^|[\s\n])(?:من|from)\s+(?!بطاق|حساب|card|account|your)([^\n]+)/i;
  const TO_LABEL = /(?:^|[\s\n])(?:إلى|الى|الي|to|المستفيد|beneficiary|لصالح)\s*[:：]?\s*([^\n]+)/i;
  // الراجحي وغيره: "ل: اسم الجهة" أو "لـ: ..." (لازم نقطتين عشان ما نلقطش أي كلمة بتبدأ بـ ل)
  const PAY_TO = /(?:^|[\s\n])(?:لـ|ل)\s*[:：]\s*([^\n]+)/;
  const BILLER = /(?:^|[\s\n])(?:المفوتر|اسم\s+المفوتر|الجهة|الجهه|جهة\s+الدفع|biller|payee)\s*[:：]\s*([^\n]+)/i;

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const firstLine = (text) => (text.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '');

  /** اللي المستخدم علّمه للتطبيق: كلمة قبل اسم المكان، أو رقم السطر في نوع رسالة معيّن */
  function fromHints(text, hints) {
    if (!hints) return '';
    for (const label of hints.labels || []) {
      const m = new RegExp('(?:^|[\\s\\n])' + escRe(label) + '\\s*[:：]\\s*([^\\n]+)').exec(text);
      const c = m && cleanMerchant(m[1]);
      if (c && /[\p{L}]/u.test(c)) return c;
    }
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const t of hints.templates || []) {
      if (lines[0] === t.first && lines[t.idx]) {
        const c = cleanMerchant(lines[t.idx]);
        if (c && /[\p{L}]/u.test(c)) return c;
      }
    }
    return '';
  }

  function extractMerchant(text, kind, hints) {
    const taught = fromHints(text, hints);
    if (taught) return taught;
    const tries =
      kind === 'deposit' || kind === 'refund' || kind === 'salary'
        ? [FROM_LABEL, MERCHANT_LABELS, FROM_LOOSE]
        : kind === 'transfer'
        ? [TO_LABEL, PAY_TO, BILLER, MERCHANT_LABELS]
        : [MERCHANT_LABELS, PAY_TO, BILLER, FROM_LABEL, TO_LABEL, FROM_LOOSE];
    // تحويل لرقم حساب من غير اسم: نميّزه بآخر 4 أرقام (عشان تقدر تعلّم "ده حسابي الشخصي")
    const digitsAfter = (re) => {
      const m = re.exec(text);
      const d = m && (m[1].match(/\d{3,}/g) || []).pop();
      return m && !/[\p{L}]{2,}/u.test(m[1].replace(/SA|IBAN|حساب|رقم|account|no/gi, '')) && d ? d.slice(-4) : '';
    };
    if (kind === 'transfer') { const d = digitsAfter(TO_LABEL); if (d) return 'تحويل إلى ' + d; }
    if (kind === 'deposit') { const d = digitsAfter(FROM_LABEL); if (d) return 'تحويل من ' + d; }
    for (const re of tries) {
      const m = re.exec(text);
      if (m) {
        const c = cleanMerchant(m[1]);
        // تجاهل لو الناتج رقم بطاقة/حساب فقط
        if (c && /[\p{L}]/u.test(c) && !/^(بطاقة|حساب|card|account)/i.test(c)) return c;
      }
    }
    return '';
  }

  const PLACE_WORDS = new Set(('SA SAU KSA SAUDI ARABIA RIYADH RIYAD JEDDAH JEDDA JEDAH DAMMAM MAKKAH MECCA MAKKA MAKAH ' +
    'MADINAH MEDINA MADINA KHOBAR ALKHOBAR DHAHRAN TAIF ABHA TABUK BURAIDAH BURAYDAH HAIL JAZAN JIZAN NAJRAN QASSIM YANBU JUBAIL ' +
    'AHSA ALAHSA HOFUF KHAMIS MUSHAIT EG EGY EGYPT CAIRO GIZA ALEXANDRIA AE UAE DUBAI ' +
    'الرياض جده الدمام مكه المكرمه المدينه المنوره الخبر الظهران الطائف الطايف ابها تبوك بريده حائل جازان نجران القصيم ينبع الجبيل الاحساء ' +
    'السعوديه القاهره الجيزه الاسكندريه مصر').split(/\s+/));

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
    // فروع نفس المكان: نشيل المدينة/الدولة من الآخر ("ZAID MARKET RIYADH SA" = "ZAID MARKET")
    const words = k.split(' ');
    while (words.length > 1 && PLACE_WORDS.has(words[words.length - 1])) words.pop();
    return words.join(' ') || String(name || '').trim().toUpperCase();
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function extractDate(text, now) {
    now = now || new Date();
    let y, mo, d, hh = 12, mi = 0, found = false;
    let m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; found = true; }
    else if ((m = /(?:^|[^\d])(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/.exec(text))) {
      d = +m[1]; mo = +m[2]; y = +m[3];
      if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) { const t = d; d = mo; mo = t; }
      found = true;
    } else if ((m = /(?:^|[^\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/.exec(text))) {
      d = +m[1]; mo = +m[2]; y = now.getFullYear(); found = true;
    }
    const t = /(?:^|[^\d])(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i.exec(text);
    if (t) {
      hh = +t[1]; mi = +t[2];
      const ap = (t[3] || '').toUpperCase();
      if ((ap === 'PM' || ap === 'م') && hh < 12) hh += 12;
      if ((ap === 'AM' || ap === 'ص') && hh === 12) hh = 0;
    }
    if (found && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const dt = new Date(y, mo - 1, d, hh, mi);
      const diffDays = (dt - now) / 864e5;
      if (diffDays < 3 && diffDays > -800) return dt;
    }
    return now;
  }

  function extractCard(text) {
    const m = /(?:بطاق\S*|card|مدى|mada|visa|فيزا|ماستر|master|حساب|account|a\/c)[^\d\n]{0,22}[*xX#]*\s*(\d{4})(?!\d)/i.exec(text);
    return m ? m[1] : '';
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

  /** يفهم تاريخ "التاريخ الحالي" من اختصارات الأيفون بأي تنسيق شائع (عربي أو إنجليزي). */
  function parseLooseDate(str) {
    const s = normDigits(str).replace(/[\u00a0\u202f]/g, ' ').trim();
    if (!s) return null;
    let y, mo, d, m;
    const mNames = Object.keys(MONTHS).concat(['[A-Za-z]{3,9}']).sort((a, b) => b.length - a.length).join('|');
    if ((m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = new RegExp('(' + mNames + ')\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})', 'i').exec(s)) && monthNum(m[1])) { mo = monthNum(m[1]); d = +m[2]; y = +m[3]; }
    else if ((m = new RegExp('(\\d{1,2})\\s+(' + mNames + ')\\.?,?\\s+(\\d{4})', 'i').exec(s)) && monthNum(m[2])) { d = +m[1]; mo = monthNum(m[2]); y = +m[3]; }
    else if ((m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) {
      let a = +m[1], b = +m[2];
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

  function toLocalISO(dt) {
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes());
  }

  function parse(raw, opts) {
    opts = opts || {};
    let text = normDigits(raw).trim();
    const out = { ok: false, raw: String(raw || '').trim() };
    // سطر "وصلت: yyyy-mm-dd hh:mm" بيضيفه اختصار الأيفون = وقت استلام الرسالة
    // سطر "المرسل: ..." بيضيفه اختصار الأيفون = اسم البنك/الجهة اللي بعتت الرسالة
    let sender = '';
    text = text.replace(/^\s*(?:المرسل|sender)\s*[:：]\s*([^\n]*)(?:\n|$)/im, (_, v) => { sender = v.trim(); return ''; }).trim();
    let received = null;
    text = text.replace(/^\s*(?:وصلت|وصل|received|date)\s*[:：]?([^\n]*)(?:\n|$)/im, (all, rest) => {
      received = parseLooseDate(rest);
      return received ? '' : all;
    }).trim();
    if (!text) { out.reason = 'رسالة فارغة'; return out; }
    for (const s of SKIP_RULES) if (s.re.test(text)) { out.reason = s.reason; return out; }

    const amounts = findAmounts(text);
    const main = amounts.find((a) => !a.isBalance);
    const bal = amounts.find((a) => a.isBalance);
    if (!main) { out.reason = 'لم يتم العثور على مبلغ'; return out; }

    const t = detectType(text);
    if (!t) { out.reason = 'لم يتم التعرف على نوع العملية'; return out; }

    let merchant = extractMerchant(text, t.kind, opts.hints);
    if (!merchant) {
      merchant = { salary: 'راتب', withdrawal: 'سحب نقدي', deposit: 'إيداع', refund: 'استرداد', transfer: 'تحويل' }[t.kind] || 'غير معروف';
    }

    Object.assign(out, {
      ok: true,
      type: t.type,
      kind: t.kind,
      amount: Math.round(main.value * 100) / 100,
      currency: main.currency || (bal && bal.currency) || opts.defaultCurrency || 'SAR',
      merchant,
      merchantKey: merchantKey(merchant),
      date: toLocalISO(extractDate(text, received || opts.now)),
      sender,
      card: extractCard(text),
      balance: bal ? bal.value : null,
    });
    return out;
  }

  // تقسيم نص ملصوق إلى رسائل (سطر فارغ أو --- بين الرسائل)
  // لو فيه فواصل --- (زي ملف الاختصارات) نقسم عليها بس، غير كده نقسم على السطر الفاضي
  function split(text) {
    const t = '\n' + String(text || '').replace(/\r/g, '') + '\n';
    const re = /^\s*(?:-{3,}|={3,})\s*$/m.test(t) ? /\n\s*(?:-{3,}|={3,})\s*(?=\n)/ : /\n\s*\n/;
    return t.split(re).map((s) => s.trim()).filter(Boolean);
  }

  /** نص الرسالة من غير سطور الاختصار (وصلت/المرسل/---)، مقسّم سطور */
  function bodyLines(raw) {
    return normDigits(raw).split('\n').map((l) => l.trim())
      .filter((l) => l && !/^-{3,}$/.test(l) && !/^(?:وصلت|وصل|received|المرسل|sender)\s*[:：]/i.test(l));
  }

  /** المستخدم اختار السطر اللي فيه اسم المكان: نطلع منه "قاعدة" نستخدمها في الرسايل الجاية */
  function hintFromLine(raw, lineIdx) {
    const lines = bodyLines(raw);
    const line = lines[lineIdx];
    if (!line) return null;
    const m = /^([^:：]{1,25})[:：]\s*(.*)$/.exec(line);
    if (m && m[2] && /[\p{L}]/u.test(m[2]) && !/\d{4}/.test(m[1])) return { label: m[1].trim(), name: cleanMerchant(m[2]) || m[2].trim() };
    if (m && !m[2] && lines[lineIdx + 1]) return { label: m[1].trim(), name: cleanMerchant(lines[lineIdx + 1]) };
    return { template: { first: lines[0], idx: lineIdx }, name: cleanMerchant(line) || line };
  }

  /** اسم المكان من القواعد اللي المستخدم علّمها بس */
  const taughtMerchant = (raw, hints) => fromHints(bodyLines(raw).join('\n'), hints);

  const api = { parse, split, merchantKey, normDigits, parseLooseDate, bodyLines, hintFromLine, taughtMerchant };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SmsParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
