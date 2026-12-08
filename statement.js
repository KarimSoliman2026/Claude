/*
 * قراءة كشف الحساب PDF على الموبايل (من غير ما يترفع لأي مكان).
 * الخطوة دي بتطلّع السطور زي ما المكتبة شايفاها، عشان نبني قراءة الكشف على شكله الحقيقي.
 * window.Statement.readPdf(file) -> { pages, lines: [ { page, y, cells: [{x, w, text}] } ] }
 */
(function (root) {
  'use strict';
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

  /** نجمع الكلام اللي على نفس الارتفاع في سطر واحد، ونرتب الخانات من اليمين للشمال */
  function toLines(items, page) {
    const rows = [];
    items.forEach((it) => {
      const text = (it.str || '').trim();
      if (!text) return;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) <= 3);
      if (!row) { row = { page, y, cells: [] }; rows.push(row); }
      row.cells.push({ x: Math.round(x), w: Math.round(it.width || 0), text });
    });
    rows.sort((a, b) => b.y - a.y);
    rows.forEach((r) => {
      r.cells.sort((a, b) => b.x + b.w - (a.x + a.w)); // من اليمين للشمال
      // الحروف العربية بتطلع من الـPDF حرف حرف: نلزق اللي جنب بعض في كلمة، والقريب بمسافة، والبعيد خانة جديدة
      const merged = [];
      r.cells.forEach((c) => {
        const prev = merged[merged.length - 1];
        const gap = prev ? prev.x - (c.x + c.w) : Infinity;
        if (prev && gap <= 1.5) { prev.text += c.text; prev.x = c.x; prev.w += c.w + gap; }
        else if (prev && gap <= 7) { prev.text += ' ' + c.text; prev.x = c.x; prev.w += c.w + gap; }
        else merged.push(Object.assign({}, c));
      });
      merged.forEach((c) => { c.text = c.text.normalize('NFKC').replace(/\s+/g, ' ').trim(); });
      r.cells = merged;
    });
    return rows;
  }

  async function readPdf(file) {
    const pdfjs = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const lines = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      lines.push(...toLines(tc.items, i));
    }
    return { pages: doc.numPages, lines };
  }

  /** نخبّي أرقام الحسابات والآيبان قبل ما المستخدم يبعت العينة */
  function mask(text) {
    return String(text)
      .replace(/SA ?\d{2}[\d ]{10,}\d/gi, 'SA•• •••• (مخفي)')
      .replace(/\d{8,}/g, (m) => '•'.repeat(Math.max(0, m.length - 2)) + m.slice(-2));
  }

  function lineText(l) { return l.cells.map((c) => c.text).join('  |  '); }

  root.Statement = { readPdf, mask, lineText };
})(typeof window !== 'undefined' ? window : globalThis);
