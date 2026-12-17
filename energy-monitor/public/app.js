const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const fmt = (n, d = 0) => (n ?? 0).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
const j = (u, o) => fetch(u, o).then((r) => r.json());
let range = 'today', customer = '', meters = [], live = {}, alarmList = [], charts = {}, tariff = null;
const q = (u) => u + (u.includes('?') ? '&' : '?') + (customer ? `customer=${customer}` : '');

// ---- tabs
$$('nav button').forEach((b) => b.onclick = () => {
  $$('nav button').forEach((x) => x.classList.toggle('on', x === b));
  $$('main > section').forEach((s) => s.hidden = s.id !== 'tab-' + b.dataset.tab);
  if (b.dataset.tab === 'billing') loadBill();
  if (b.dataset.tab === 'alarms') renderAlarms();
});
$$('.range button').forEach((b) => b.onclick = () => {
  range = b.dataset.range; $$('.range button').forEach((x) => x.classList.toggle('on', x === b)); loadDash();
});
$('#customer').onchange = async (e) => { customer = e.target.value; await loadMeters(); loadDash(); renderAll(); if (!$('#tab-billing').hidden) loadBill(); };

// ---- data
async function loadMeters() { meters = await j(q('/api/meters')); }
const visible = () => new Set(meters.map((m) => m.id));

const PAL = ['#37b6ff', '#2ecc71', '#f5b301', '#ff7a45', '#b37feb', '#36cfc9', '#ff85c0'];
function chart(id, cfg) { charts[id]?.destroy(); charts[id] = new Chart($('#' + id), cfg); }
const opts = { maintainAspectRatio: false, plugins: { legend: { labels: { color: '#cfd9e4' } } },
  scales: { x: { ticks: { color: '#8aa0b6' }, grid: { color: '#243242' } }, y: { ticks: { color: '#8aa0b6' }, grid: { color: '#243242' } } } };

async function loadDash() {
  const d = await j(q('/api/consumption?range=' + range));
  const total = d.byCategory.reduce((s, x) => s + x.kwh, 0);
  $('#kEnergy').textContent = fmt(total);
  $('#kRangeLbl').textContent = { today: 'Energy today', '7d': 'Energy, 7 days', '30d': 'Energy, 30 days', '90d': 'Energy, 90 days' }[range];
  chart('cCat', { type: 'doughnut', data: { labels: d.byCategory.map((x) => `${x.label} (${fmt(100 * x.kwh / total)}%)`),
    datasets: [{ data: d.byCategory.map((x) => Math.round(x.kwh)), backgroundColor: PAL, borderColor: '#17212d' }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: '#cfd9e4' } } } } });
  chart('cMeter', { type: 'bar', data: { labels: d.byMeter.map((x) => x.label),
    datasets: [{ label: 'kWh', data: d.byMeter.map((x) => Math.round(x.kwh)), backgroundColor: '#37b6ff' }] },
    options: { ...opts, indexAxis: 'y', plugins: { legend: { display: false } } } });
  const daily = d.byBucket.length && (d.byBucket[1]?.t - d.byBucket[0].t) >= 86400000;
  chart('cTime', { type: 'bar', data: { labels: d.byBucket.map((x) => { const t = new Date(x.t);
      return daily ? t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : t.getHours() + ':00'; }),
    datasets: [{ label: 'kWh', data: d.byBucket.map((x) => Math.round(x.kwh)), backgroundColor: '#2ecc71' }] },
    options: { ...opts, plugins: { legend: { display: false } } } });
}

// ---- live
function renderLive() {
  const ids = visible(); let kw = 0, on = 0;
  const rows = meters.map((m) => { const l = live[m.id]; if (l?.online) { kw += l.kw; on++; }
    return `<tr><td>${m.name}</td><td>${m.customer ?? ''}</td><td class="n">${l?.online ? fmt(l.kw, 1) : '–'}</td><td class="n">${l?.online ? fmt(l.v) : '–'}</td>
      <td class="n">${l?.online ? fmt(l.i, 1) : '–'}</td><td class="n">${l?.online ? fmt(l.pf, 2) : '–'}</td><td class="n">${l?.online ? fmt(l.kwh) : '–'}</td>
      <td class="${l?.online ? 'online' : 'offline-t'}">${l?.online ? '● online' : '○ offline'}</td></tr>`; }).join('');
  $('#kLive').textContent = fmt(kw, 1); $('#kOnline').textContent = `${on} / ${meters.length}`;
  $('#meterTable').innerHTML = `<table><thead><tr><th>Meter</th><th>Customer</th><th class="n">kW</th><th class="n">V</th><th class="n">A</th><th class="n">PF</th><th class="n">kWh total</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// ---- alarms / annunciator
let history = false, lastActiveIds = new Set();
const sevRank = { critical: 3, warning: 2, minor: 1 };
function renderAlarms() {
  const ids = visible(); const act = alarmList.filter((a) => ids.has(a.meter_id));
  $('#kAlarms').textContent = act.filter((a) => a.state === 'active').length + (act.some((a) => a.state === 'acked') ? ` (+${act.filter((a) => a.state === 'acked').length} ack)` : '');
  const un = act.filter((a) => a.state === 'active').length;
  $('#alarmBadge').hidden = !un; $('#alarmBadge').textContent = un;
  $('#annun').innerHTML = meters.map((m) => {
    const as = act.filter((a) => a.meter_id === m.id).sort((a, b) => sevRank[b.severity] - sevRank[a.severity]);
    if (!as.length) return `<div class="tile">${m.name}<small>normal</small></div>`;
    const flash = as.some((a) => a.state === 'active');
    return `<div class="tile ${as[0].severity} ${flash ? 'flash' : ''}">${m.name}<small>${as.map((a) => a.type).join(' · ')}</small></div>`;
  }).join('');
  if (!$('#tab-alarms').hidden) renderAlarmTable(act);
  const cur = new Set(act.filter((a) => a.state === 'active').map((a) => a.id));
  if ($('#sound').checked && [...cur].some((id) => !lastActiveIds.has(id))) beep();
  lastActiveIds = cur;
}
async function renderAlarmTable(act) {
  const rows = history ? (await j('/api/alarms?history=1')).filter((a) => visible().has(a.meter_id)) : act;
  $('#alarmTable tbody').innerHTML = rows.map((a) => `<tr><td>${new Date(a.ts_raised).toLocaleString()}</td><td>${a.customer ?? ''}</td><td>${a.meter_name}</td>
    <td>${a.message}</td><td class="sev-${a.severity}">${a.severity}</td><td>${a.state}</td>
    <td>${a.state === 'active' ? `<button onclick="ack(${a.id})">Acknowledge</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7">No alarms 🎉</td></tr>';
}
window.ack = (id) => fetch(`/api/alarms/${id}/ack`, { method: 'POST' });
$('#ackAll').onclick = () => fetch('/api/alarms/ack-all', { method: 'POST' });
$('#showHist').onchange = (e) => { history = e.target.checked; renderAlarms(); };
function beep() { try { const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = 880; o.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25); } catch {} }

// ---- billing
const money = (n) => fmt(n, 2);
async function loadBill() {
  const m = $('#month').value; if (!m) return;
  $('#csvBill').href = q('/api/billing.csv?month=' + m);
  const b = await j(q('/api/billing?month=' + m)); const cur = b.tariff.currency;
  $('#billOut').innerHTML = b.customers.map((c) => `<div class="bill">
    <h2>Energy statement — ${c.customer}</h2><div class="meta">Period: ${new Date(b.from).toLocaleDateString()} – ${new Date(b.to - 1).toLocaleDateString()}</div>
    <table><thead><tr><th>Meter</th><th>Load type</th><th class="n">kWh</th><th class="n">Peak kW</th><th class="n">Energy (${cur})</th><th class="n">Demand (${cur})</th><th class="n">Fixed (${cur})</th><th class="n">Subtotal</th></tr></thead><tbody>
    ${c.meters.map((x) => `<tr><td>${x.meter_name}</td><td>${x.category}</td><td class="n">${fmt(x.kwh, 1)}</td><td class="n">${fmt(x.peak_kw, 1)}</td><td class="n">${money(x.energy_charge)}</td><td class="n">${money(x.demand_charge)}</td><td class="n">${money(x.fixed_charge)}</td><td class="n">${money(x.subtotal)}</td></tr>`).join('')}
    <tr class="tot"><td colspan="2">Total consumption</td><td class="n">${fmt(c.kwh, 1)}</td><td colspan="4" class="n">Subtotal</td><td class="n">${money(c.subtotal)}</td></tr>
    <tr><td colspan="7" class="n">VAT ${b.tariff.vatPct}%</td><td class="n">${money(c.vat)}</td></tr>
    <tr class="tot"><td colspan="7" class="n">TOTAL DUE (${cur})</td><td class="n">${money(c.total)}</td></tr></tbody></table>
    <p class="meta">Energy tiers: ${b.tariff.tiers.map((t) => `${t.upTo ? '≤' + fmt(t.upTo) : 'above'} kWh @ ${t.rate}`).join(' · ')}; demand ${b.tariff.demandChargePerKw}/kW; fixed ${b.tariff.fixedChargePerMeter}/meter.</p></div>`).join('');
  const s = await j('/api/storage');
  $('#storage').textContent = `Stored: ${fmt(s.rows)} readings from ${new Date(s.oldest).toLocaleDateString()} to ${new Date(s.newest).toLocaleDateString()} · retention ${s.retentionDays} days · source: ${s.source}`;
}
$('#loadBill').onclick = loadBill; $('#month').onchange = loadBill; $('#printBill').onclick = () => print();

// ---- live socket
function connect() {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => $('#conn').className = 'dot on';
  ws.onclose = () => { $('#conn').className = 'dot off'; setTimeout(connect, 2000); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data);
    if (m.live) { live = m.live; renderLive(); }
    if (m.alarms) { alarmList = m.alarms; renderAlarms(); } };
}
const renderAll = () => { renderLive(); renderAlarms(); };

(async function init() {
  const cs = await j('/api/customers');
  $('#customer').innerHTML += cs.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  const d = new Date(); $('#month').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  await loadMeters(); connect(); loadDash(); setInterval(loadDash, 60000);
})();
