/*
 * كشف الحساب PDF: بيتقرا على الموبايل بس (pdf.js جوه التطبيق، مفيش رفع لأي مكان).
 *
 * كشف الراجحي جدول: Date | Transaction Details | Debit | Credit | Balance
 * كل صف: التاريخ في النص، والتفاصيل سطر عنوان (POS purchase Apple pay ...) وتحته
 * "Time:hh:mm:ss, Notes:..." على سطر أو اتنين. بنقرا الجدول من أماكن الكلام في الصفحة:
 * كل عمود حسب مكان عنوانه، وكل صف حوالين تاريخه.
 *
 * window.Statement / module.exports:
 *   readPdf(file)            -> { pageCount, pages: [[{x,y,w,text}]], lines }
 *   extractRows(pages)       -> [{ date, details, debit, credit, balance }]
 *   rowToTxn(row)            -> { ok, type, kind, amount, merchant, merchantKey, date, raw, ... }
 */
(function (root) {
  'use strict';
  const P = root.SmsParser || (typeof require !== 'undefined' ? require('./parser.js') : null);

  let loading = null;
  function loadPdfJs() {
    if (root.pdfjsLib) return Promise.resolve(root.pdfjsLib);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'vendor/pdfjs/pdf.min.js';
        s.onload = () => {
          root.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
          resolve(root.pdfjsLib);
        };
        s.onerror = () => { loading = null; reject(new Error('مقدرتش أحمّل قارئ الـPDF')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  const norm = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();

  /** نلزق الكلام اللي على نفس السطر بالترتيب (rtl للعربي) */
  function joinLine(cells, rtl) {
    const cs = cells.slice().sort((a, b) => (rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x));
    let out = '', prev = null;
    cs.forEach((c) => {
      if (prev) {
        const gap = rtl ? prev.x - (c.x + c.w) : c.x - (prev.x + prev.w);
        out += gap <= 1.5 ? '' : gap <= 7 || !rtl ? ' ' : '  |  ';
      }
      out += c.text;
      prev = c;
    });
    return norm(out);
  }

  /** سطور للعرض (ونسخة للمطوّر لو الكشف شكله مختلف) */
  function toLines(items, page) {
    const rows = [];
    items.forEach((c) => {
      let row = rows.find((r) => Math.abs(r.y - c.y) <= 3);
      if (!row) { row = { page, y: c.y, cells: [] }; rows.push(row); }
      row.cells.push(c);
    });
    rows.sort((a, b) => b.y - a.y);
    return rows.map((r) => {
      const rtl = r.cells.some((c) => /[؀-ۿﭐ-﻿]/.test(c.text));
      const cs = r.cells.slice().sort((a, b) => (rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x));
      const merged = [];
      cs.forEach((c) => {
        const prev = merged[merged.length - 1];
        const gap = !prev ? Infinity : rtl ? prev.x - (c.x + c.w) : c.x - (prev.x + prev.w);
        if (prev && gap <= 7) { prev.parts.push(c); prev.x = Math.min(prev.x, c.x); }
        else merged.push({ x: c.x, parts: [c] });
      });
      return { page, y: r.y, cells: merged.map((m) => ({ x: Math.round(m.x), text: joinLine(m.parts, rtl) })) };
    });
  }

  async function readPdf(file) {
    const pdfjs = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const pages = [], lines = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const items = tc.items.filter((it) => (it.str || '').trim()).map((it) => ({
        x: it.transform[4], y: it.transform[5], w: it.width || 0, text: it.str.trim(),
      }));
      pages.push(items);
      lines.push(...toLines(items, i));
    }
    return { pageCount: doc.numPages, pages, lines };
  }

  // ---------- الجدول ----------
  const HEADERS = { date: /^(date|التاريخ)$/i, details: /^(transaction|details|transaction details|الوصف|التفاصيل|تفاصيل العملية)$/i,
    debit: /^(debit|مدين|المدين)$/i, credit: /^(credit|دائن|الدائن)$/i, balance: /^(balance|الرصيد)$/i };
  const DATE_ITEM = /^\d{4}\/\d{1,2}\/\d{1,2}$|^\d{1,2}\/\d{1,2}\/\d{4}$/;

  function columnsFrom(items) {
    const cx = (it) => it.x + it.w / 2;
    const found = {};
    for (const [k, re] of Object.entries(HEADERS)) {
      const it = items.find((i) => re.test(norm(i.text)));
      if (it) found[k] = it;
    }
    if (!found.date || !found.debit || !found.credit) return null;
    const cols = Object.entries(found).map(([k, it]) => ({ k, c: cx(it) })).sort((a, b) => a.c - b.c);
    return { headerY: Math.min(...Object.values(found).map((i) => i.y)), cols };
  }
  const colOf = (cols, it) => {
    const c = it.x + it.w / 2;
    let best = null;
    cols.cols.forEach((col) => { if (!best || Math.abs(col.c - c) < Math.abs(best.c - c)) best = col; });
    return best.k;
  };
  const money = (s) => {
    const m = /(-?[\d,]+(?:\.\d+)?)/.exec(String(s).replace(/\s/g, ''));
    return m ? Math.abs(parseFloat(m[1].replace(/,/g, ''))) : 0;
  };

  /** كل صف في الجدول حوالين التاريخ بتاعه */
  function extractRows(pages) {
    const rows = [];
    let cols = null;
    pages.forEach((items) => {
      cols = columnsFrom(items) || cols;
      if (!cols) return;
      const body = items.filter((it) => it.y < cols.headerY - 2);
      const anchors = body.filter((it) => colOf(cols, it) === 'date' && DATE_ITEM.test(norm(it.text))).sort((a, b) => b.y - a.y);
      const spacing = anchors.length > 1 ? (anchors[0].y - anchors[anchors.length - 1].y) / (anchors.length - 1) : 40;
      anchors.forEach((a, i) => {
        const top = i === 0 ? cols.headerY - 2 : (anchors[i - 1].y + a.y) / 2;
        const bottom = i === anchors.length - 1 ? a.y - spacing / 2 : (a.y + anchors[i + 1].y) / 2;
        const inRow = body.filter((it) => it.y <= top && it.y > bottom && it !== a);
        const byCol = (k) => inRow.filter((it) => colOf(cols, it) === k);
        // التفاصيل: سطور من فوق لتحت
        const det = byCol('details');
        const lines = [];
        det.forEach((it) => {
          let l = lines.find((x) => Math.abs(x.y - it.y) <= 2);
          if (!l) { l = { y: it.y, cells: [] }; lines.push(l); }
          l.cells.push(it);
        });
        lines.sort((p, q) => q.y - p.y);
        const rtl = det.some((c) => /[؀-ۿ]/.test(c.text));
        const cellText = (k) => joinLine(byCol(k), false);
        rows.push({
          date: norm(a.text),
          details: lines.map((l) => joinLine(l.cells, rtl)),
          debit: money(cellText('debit')),
          credit: money(cellText('credit')),
          balance: cellText('balance') ? money(cellText('balance')) : null,
        });
      });
    });
    return rows;
  }

  // ---------- من صف لعملية ----------
  const KIND_RULES = [
    [/refund|reversal|استرداد/i, 'refund'],
    [/install?ments?|loan|قسط/i, 'installment'],
    [/charges?|fees?|رسوم/i, 'fee'],
    [/atm|withdrawal|cash|سحب/i, 'withdrawal'],
    [/inward|incoming|deposit|payroll|salary|وارد|ايداع|إيداع|راتب/i, 'deposit'],
    [/outward|transfer|حوال|تحويل/i, 'transfer'],
    [/sadad|bill|payment|سداد|مدفوعات|فاتور/i, 'bill'],
    [/purchase|pos|شراء/i, 'purchase'],
  ];
  const clean = (s) => norm(s).replace(/^[\s,.;:/-]+|[\s,.;:/-]+$/g, '').slice(0, 60);
  const NAME_SEG = /^[A-Za-z؀-ۿ][A-Za-z؀-ۿ .&'()]{2,}$/;

  function rowToTxn(row) {
    const out = { ok: false };
    const amount = row.debit > 0 ? row.debit : row.credit;
    if (!(amount > 0)) { out.reason = 'مفيش مبلغ'; return out; }
    const type = row.debit > 0 ? 'expense' : 'income';
    const text = row.details.join(' ');
    const title = norm((row.details[0] || '').split(/Time\s*:/i)[0]);
    const notesM = /Notes\s*:\s*(.*)$/i.exec(text);
    let notes = notesM ? norm(notesM[1]) : '';
    // الكلام اللي اتقسم على سطرين ممكن يبقى فيه "- " بدل "-"
    notes = notes.replace(/\s*-\s*/g, '-').replace(/\s*\/\s*/g, '/');

    let kind = 'purchase';
    for (const [re, k] of KIND_RULES) if (re.test(title)) { kind = k; break; }
    if (/payroll|salary|راتب/i.test(notes) || /salary|payroll/i.test(title)) kind = 'salary';
    if (type === 'income' && !['refund', 'salary'].includes(kind)) kind = 'deposit';
    if (type === 'expense' && kind === 'deposit') kind = 'transfer';

    let name = '';
    if (kind === 'installment') name = 'قسط تمويل';
    else if (kind === 'fee') name = 'رسوم بنكية';
    else if (type === 'income') {
      // "PAYROLL-PRJHI123-SABBPAY456SI-COMPANY NAME-YOUR NAME": أول اسم = اللي بعت
      const segs = notes.split(/[-/]/).map(clean).filter((s) => NAME_SEG.test(s) && !/^(payroll|salary)$/i.test(s));
      name = segs[0] || '';
    } else if (kind === 'transfer') {
      const m = /\/([^/]+)$/.exec(notes);
      name = m ? clean(m[1]) : (notes.split(/[-/]/).map(clean).filter((s) => NAME_SEG.test(s))[0] || '');
    } else {
      // "(1234-5678) STORE NAME, JEDDAH, SA" أو "Online Purchase from STORE, Jeddah"
      let s = notes.replace(/^\([^)]*\)\s*/, '').replace(/^online purchase from\s+/i, '');
      const parts = s.split(',').map(clean).filter(Boolean);
      name = parts[0] || '';
      if (/^agmt\b/i.test(name) && parts[1]) name = parts[1]; // تمارا وأخواتها
    }
    if (!name) name = title || 'غير معروف';

    const time = /Time\s*:\s*(\d{1,2}):(\d{2})/i.exec(text);
    const dm = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(row.date) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(row.date);
    if (!dm) { out.reason = 'تاريخ مش مفهوم'; return out; }
    const [y, mo, d] = dm[1].length === 4 ? [dm[1], dm[2], dm[3]] : [dm[3], dm[2], dm[1]];
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${y}-${pad(mo)}-${pad(d)}T${time ? pad(time[1]) + ':' + time[2] : '12:00'}`;

    return Object.assign(out, {
      ok: true, type, kind, amount: Math.round(amount * 100) / 100, currency: 'SAR',
      merchant: name, merchantKey: P ? P.merchantKey(name) : name.toUpperCase(), date, balance: row.balance,
      raw: `كشف حساب | ${row.date} | ${title} | ${notes} | ${row.debit ? '-' + row.debit : '+' + row.credit}`,
    });
  }

  /** نخبّي أرقام الحسابات والآيبان قبل ما المستخدم يبعت العينة */
  function mask(text) {
    return String(text)
      .replace(/SA ?\d{2}[\d ]{10,}\d/gi, 'SA•• •••• (مخفي)')
      .replace(/\d{8,}/g, (m) => '•'.repeat(Math.max(0, m.length - 2)) + m.slice(-2));
  }
  const lineText = (l) => l.cells.map((c) => c.text).join('  |  ');

  const api = { readPdf, extractRows, rowToTxn, mask, lineText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Statement = api;
})(typeof window !== 'undefined' ? window : globalThis);
