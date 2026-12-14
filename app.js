'use strict';
{
/* ================= basics ================= */
const PEG = 0.376;
const CN = {IRR: 'ريال', USD: 'دولار', BHD: 'دينار'};
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const pd = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const normDigits = v => String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const num = v => { v = normDigits(v).replace(/[٬,\s]/g, '').replace(/[٫]/g, '.').replace(/[−–]/g, '-'); const n = parseFloat(v); return isFinite(n) ? n : NaN; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = s => String(s || '').trim().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ');

/* ================= storage ================= */
const IDB = {
  db: null,
  open() { return new Promise((res, rej) => { const r = indexedDB.open('mizan', 1); r.onupgradeneeded = () => { const d = r.result; ['docs', 'photos', 'meta'].forEach(n => d.objectStoreNames.contains(n) || d.createObjectStore(n)); }; r.onsuccess = () => { this.db = r.result; res(); }; r.onerror = () => rej(r.error); }); },
  run(store, mode, fn) { return new Promise((res, rej) => { const t = this.db.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q && 'result' in q ? q.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); },
  all(store) { return new Promise((res, rej) => { const out = {}; const c = this.db.transaction(store).objectStore(store).openCursor(); c.onsuccess = () => { const k = c.result; if (k) { out[k.key] = k.value; k.continue(); } else res(out); }; c.onerror = () => rej(c.error); }); },
  get(store, key) { return this.run(store, 'readonly', s => s.get(key)); },
  put(store, key, v) { return this.run(store, 'readwrite', s => s.put(v, key)); },
  del(store, key) { return this.run(store, 'readwrite', s => s.delete(key)); },
  clear(store) { return this.run(store, 'readwrite', s => s.clear()); },
};
const COLS = ['cfg', 'cats', 'items', 'places', 'rates', 'tx', 'ov', 'chk', 'prices', 'plans', 'dsched', 'dadj'];
const S = {}; COLS.forEach(c => S[c] = {});
const CFG = () => ({hoff: {}, remind: 7, sav: {BHD: 0, USD: 0, date: ''}, ...(S.cfg.main || {})});
let META = {lastChange: 0, lastBackup: 0};
async function loadAll() {
  COLS.forEach(c => S[c] = {});
  const all = await IDB.all('docs');
  for (const [k, v] of Object.entries(all)) { const i = k.indexOf('/'); const c = k.slice(0, i); if (S[c]) S[c][k.slice(i + 1)] = v; }
  META = {lastChange: 0, lastBackup: 0, ...((await IDB.get('meta', 'm')) || {})};
}
async function touch() { META.lastChange = Date.now(); try { await IDB.put('meta', 'm', META); } catch (e) {} }
async function put(c, id, data) {
  S[c][id] = data; schedule();
  try { await IDB.put('docs', c + '/' + id, data); touch(); askPersist(); return true; } catch (e) { toast('تعذّر الحفظ على الجهاز'); return false; }
}
async function rm(c, id, label) {
  const old = S[c][id]; delete S[c][id]; schedule();
  try { await IDB.del('docs', c + '/' + id); touch(); if (label) toast(label, old ? () => put(c, id, old) : null); } catch (e) { toast('تعذّر الحذف'); }
}
const setCfg = p => put('cfg', 'main', {...CFG(), ...p});
let persistAsked = false; function askPersist() { if (persistAsked) return; persistAsked = true; try { navigator.storage?.persist?.(); } catch (e) {} }

/* ================= Hijri ================= */
const HF = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {year: 'numeric', month: 'numeric', day: 'numeric'});
const HM = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const UQ = new Map();
function uq(d) { let v = UQ.get(d); if (!v) { const p = HF.formatToParts(pd(d)); const g = t => parseInt(p.find(x => x.type === t)?.value, 10); v = {y: g('year'), m: g('month'), d: g('day')}; v.k = v.y + '-' + pad(v.m); UQ.set(d, v); } return v; }
const rawStart = d => addDays(d, 1 - uq(d).d);
function rawNext(d) { const k = uq(d).k; let x = addDays(rawStart(d), 28); while (uq(x).k === k) x = addDays(x, 1); return x; }
const hoff = k => Math.max(-2, Math.min(2, +(CFG().hoff[k] || 0)));
const MO = new Map();
function mo(d) {
  const c = MO.get(d); if (c) return c;
  const k = uq(d).k, rs = rawStart(d), s = addDays(rs, hoff(k)), nr = rawNext(d), ns = addDays(nr, hoff(uq(nr).k));
  const r = d < s ? mo(addDays(rs, -1)) : d >= ns ? mo(nr) : {k, s, e: addDays(ns, -1)};
  MO.set(d, r); return r;
}
const curMo = () => mo(today()), prevMo = m => mo(addDays(m.s, -1)), nextMo = m => mo(addDays(m.e, 1));
const hName = k => { const [y, m] = k.split('-').map(Number); return HM[m - 1] + ' ' + y; };
const hDay = d => daysBetween(mo(d).s, d) + 1;
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const GM = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const gShort = d => { const x = pd(d); return x.getDate() + ' ' + GM[x.getMonth()]; };
const hShort = d => hDay(d) + ' ' + HM[+mo(d).k.slice(5) - 1];
const dLong = d => WD[pd(d).getDay()] + ' ' + hShort(d) + ' · ' + gShort(d);
function ago(d) { const n = daysBetween(d, today()); return n === 0 ? 'اليوم' : n === 1 ? 'أمس' : n === -1 ? 'غدًا' : hShort(d); }

/* ================= money ================= */
let RL = {USD: [], BHD: []};
function rateLists() {
  const L = {USD: [], BHD: []};
  for (const [id, r] of Object.entries(S.rates)) { if (r.usd > 0) L.USD.push({id, date: r.date, r: +r.usd, ts: r.ts || 0}); if (r.bhd > 0) L.BHD.push({id, date: r.date, r: +r.bhd, ts: r.ts || 0}); }
  for (const c of ['USD', 'BHD']) L[c].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.ts - b.ts);
  return L;
}
function rawRate(cur, d) { const l = RL[cur]; if (!l.length) return 0; let r = null; for (const x of l) { if (x.date <= d) r = x; else break; } return (r || l[0]).r; }
function rate(cur, d) { if (cur === 'IRR') return 1; const r = rawRate(cur, d); if (r) return r; return cur === 'USD' ? rawRate('BHD', d) * PEG : rawRate('USD', d) / PEG; }
const HASRATE = () => RL.USD.length + RL.BHD.length > 0;
const toR = (a, cur, d) => (+a || 0) * (rate(cur, d) || 0);
const fromR = (v, cur, d) => { const r = rate(cur, d); return r ? v / r : 0; };
const nf = (n, dp) => isFinite(n) ? n.toLocaleString('en-US', {maximumFractionDigits: dp, minimumFractionDigits: 0}) : '—';
function fR(v, long) {
  if (!isFinite(v)) return '—'; const a = Math.abs(v), r = long ? ' ريال' : '';
  if (a >= 1e9) return nf(v / 1e9, 2) + ' مليار' + r;
  if (a >= 1e6) return nf(v / 1e6, a >= 1e8 ? 1 : 2) + ' مليون' + r;
  if (a >= 1e3) return nf(v / 1e3, a >= 1e5 ? 0 : 1) + ' ألف' + r;
  return nf(v, 0) + ' ريال';
}
const fB = v => nf(v, 3) + ' د.ب', fU = v => nf(v, 2) + ' $';
const bhd = (r, d) => fromR(r, 'BHD', d || today()), usd = (r, d) => fromR(r, 'USD', d || today());
// rial value, plus BHD (and USD) when a rate exists
const two = (r, d) => HASRATE() ? fR(r) + ' · ' + fB(bhd(r, d)) : fR(r);
const three = (r, d) => HASRATE() ? fR(r) + ' · ' + fB(bhd(r, d)) + ' · ' + fU(usd(r, d)) : fR(r);
const fCur = (a, cur) => cur === 'IRR' ? fR(a) : cur === 'USD' ? fU(a) : fB(a);

/* ================= items, entries, learning ================= */
const itemName = id => S.items[id]?.name || '';
const catName = id => S.cats[id]?.name || '';
const findItem = name => { const n = norm(name); return Object.entries(S.items).find(([, i]) => norm(i.name) === n)?.[0]; };
const repDays = rp => rp && rp.t === 'every' ? (+rp.n || 1) * ({d: 1, w: 7, m: 30}[rp.u] || 1) : 0;
const isAuto = it => it?.rep?.t === 'every' && it.rep.u === 'd' && !it.rep.ap;
const isBill = it => it?.rep?.t === 'every' && !isAuto(it) && !it.rep.ap;
const REP_TXT = rp => !rp || !rp.t ? '' : rp.t === 'once' ? 'مرة واحدة' : rp.t === 'prov' ? 'حين ينفد' : (+rp.n > 1 ? 'كل ' + rp.n + ' ' + {d: 'أيام', w: 'أسابيع', m: 'أشهر'}[rp.u] : {d: 'كل يوم', w: 'كل أسبوع', m: 'كل شهر'}[rp.u]) + (rp.ap ? ' تقريبًا' : '');

let D = null; // derived data, rebuilt each render
function derive() {
  const t = today(), items = S.items;
  // real expense entries per item
  const real = {}; for (const [id, x] of Object.entries(S.tx)) if (x.kind === 'e') { const r = toR(x.amt, x.cur, x.date); (real[x.item || '_'] ||= []).push({id, ...x, r}); }
  for (const k in real) real[k].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0));
  // auto (daily) virtual entries
  const auto = [];
  for (const [id, it] of Object.entries(items)) if (isAuto(it) && it.since) {
    const step = Math.max(1, +it.rep.n || 1), realDays = new Set((real[id] || []).map(e => e.date));
    const base = it.ak === 'f' ? +it.amt || 0 : estVal(id, real);
    for (let d = it.since; d <= t; d = addDays(d, step)) {
      if (realDays.has(d)) continue; const o = S.ov[id + '~' + d];
      if (o?.skip) continue; const r = o?.amt > 0 ? +o.amt : base; if (r > 0) auto.push({id: id + '~' + d, item: id, date: d, r, ts: 0, v: true, ov: !!o});
    }
  }
  // all spending entries
  const spend = [...Object.values(real).flat(), ...auto];
  // income entries (rial)
  const inc = []; for (const [id, x] of Object.entries(S.tx)) if (x.kind === 'i' || x.kind === 's') inc.push({id, ...x, r: toR(x.amt, x.cur, x.date)});
  // balance checks, sorted
  const chks = Object.entries(S.chk).map(([id, c]) => ({id, ...c})).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0));
  D = {real, auto, spend, inc, chks};
  // unitemised gaps between consecutive checks
  const after = (e, c) => e.date > c.date || (e.date === c.date && !e.v && (e.ts || 0) > (c.ts || 0));
  D.after = after;
  D.gaps = [];
  for (let i = 1; i < chks.length; i++) {
    const a = chks[i - 1], b = chks[i];
    const sp = spend.filter(e => after(e, a) && !after(e, b)).reduce((s, e) => s + e.r, 0);
    const ic = inc.filter(e => after(e, a) && !after(e, b)).reduce((s, e) => s + e.r, 0);
    D.gaps.push({from: a.date, to: b.date, r: a.r + ic - sp - b.r});
  }
  D.start = chks[0]?.date || [...spend, ...inc].map(e => e.date).sort()[0] || t;
  return D;
}
// learned value per occurrence (rial today) for an item
function estVal(id, real) {
  const it = S.items[id]; if (!it) return 0; if (it.ak === 'f') return +it.amt || 0;
  const es = (real || D.real)[id] || [];
  const last = es.slice(-6); if (last.length) { const b = last.reduce((s, e) => s + bhd(e.r, e.date), 0) / last.length; return HASRATE() ? b * rate('BHD', today()) : last.reduce((s, e) => s + e.r, 0) / last.length; }
  if (+it.amt > 0) return HASRATE() && it.amtDate ? bhd(+it.amt, it.amtDate) * rate('BHD', today()) : +it.amt;
  return 0;
}
// learned interval in days (null if unknown)
function interval(id) {
  const it = S.items[id]; if (!it?.rep) return null;
  const es = (D.real[id] || []).map(e => e.date); const uniq = [...new Set(es)];
  const stated = repDays(it.rep);
  if (it.rep.t === 'every' && !it.rep.ap) return stated;
  if ((it.rep.t === 'every' || it.rep.t === 'prov') && uniq.length >= 2) { const g = []; for (let i = 1; i < uniq.length; i++) g.push(daysBetween(uniq[i - 1], uniq[i])); const last = g.slice(-6); return Math.max(1, last.reduce((s, x) => s + x, 0) / last.length); }
  return stated || null;
}
function nextDue(id) {
  const it = S.items[id], iv = interval(id); if (!iv) return null;
  const es = D.real[id] || []; const last = es.length ? es[es.length - 1].date : null;
  if (!last) return it.rep.t === 'prov' ? null : (it.since || today());
  return addDays(last, Math.round(iv));
}
const projectable = id => { const it = S.items[id]; if (!it?.rep) return false; if (isAuto(it)) return true; if (it.rep.t === 'every') return !!interval(id); if (it.rep.t === 'prov') return (D.real[id] || []).length >= 2; return false; };

/* ================= cycle, remain, deficit ================= */
function salaryDate(m) { const sd = Math.max(1, Math.min(30, +CFG().sday || 1)); const d = addDays(m.s, sd - 1); return d > m.e ? m.e : d; }
function cycle() {
  const t = today(), m = curMo(); let s = salaryDate(m), n;
  if (s > t) { n = s; s = salaryDate(prevMo(m)); } else n = salaryDate(nextMo(m));
  return {s, n};
}
function salaryPending() {
  const c = CFG(); if (!(c.salary > 0) || !c.sday) return null; const cy = cycle();
  const got = Object.values(S.tx).some(x => x.kind === 'i' && x.fixed && x.date >= addDays(cy.s, -7));
  return got ? null : cy.s;
}
function money() {
  const t = today(), cy = cycle(), d = D;
  const anchor = d.chks[d.chks.length - 1];
  let remain;
  if (anchor) remain = anchor.r + d.inc.filter(e => d.after(e, anchor)).reduce((s, e) => s + e.r, 0) - d.spend.filter(e => d.after(e, anchor) && e.date <= t).reduce((s, e) => s + e.r, 0);
  else remain = d.inc.filter(e => e.date >= cy.s).reduce((s, e) => s + e.r, 0) - d.spend.filter(e => e.date >= cy.s && e.date <= t).reduce((s, e) => s + e.r, 0);
  const income = d.inc.filter(e => e.date >= cy.s && e.date <= t).reduce((s, e) => s + e.r, 0);
  // projection until the day before next salary
  const end = addDays(cy.n, -1), left = Math.max(0, daysBetween(t, end));
  let proj = 0;
  const projItems = Object.keys(S.items).filter(projectable);
  for (const id of projItems) {
    const it = S.items[id], v = estVal(id);
    if (isAuto(it)) { const step = Math.max(1, +it.rep.n || 1); for (let x = addDays(t, 1); x <= end; x = addDays(x, step)) { const o = S.ov[id + '~' + x]; if (!o?.skip) proj += o?.amt > 0 ? +o.amt : v; } continue; }
    const iv = interval(id); let due = nextDue(id); if (!due || !iv) continue;
    if (due <= t) { proj += v; due = addDays(t, Math.round(iv)); } // overdue/unpaid counts once
    for (let x = due; x <= end; x = addDays(x, Math.max(1, Math.round(iv)))) proj += v;
  }
  // everything else: rate of non-projectable spending (incl. unitemised gaps) since start
  const span = Math.max(1, daysBetween(d.start, t) + 1);
  const projSet = new Set(projItems);
  const other = d.spend.filter(e => e.date >= d.start && e.date <= t && !projSet.has(e.item) && S.items[e.item]?.rep?.t !== 'once').reduce((s, e) => s + e.r, 0) + d.gaps.filter(g => g.to >= d.start).reduce((s, g) => s + Math.max(0, g.r), 0);
  const otherRate = other / span;
  proj += otherRate * left;
  const pend = salaryPending();
  const deficit = proj - remain;
  const c = CFG(), savR = savNow();
  const faded = daysBetween(d.start, t) < 14 || !d.chks.length;
  return {cy, remain, income, proj, deficit, left, faded, otherRate, savR, pend, anchor};
}
function savNow() {
  const c = CFG(), s = c.sav || {}; const bal = {BHD: +s.BHD || 0, USD: +s.USD || 0};
  for (const x of Object.values(S.tx)) if (x.kind === 's' && (s.ts ? (x.ts || 0) > s.ts : !s.date || x.date >= s.date) && bal[x.cur] != null) bal[x.cur] -= +x.amt || 0;
  bal.r = toR(bal.BHD, 'BHD', today()) + toR(bal.USD, 'USD', today());
  return bal;
}

/* ================= UI plumbing ================= */
let view = 'home', RP = {mode: 'm', d: today(), from: addDays(today(), -29), to: today()}, NEWCAP = null, PLAN = {mode: 'r', inc: null, incs: [], lines: [], name: ''};
const dlg = $('#dlg'); let onSave = null, onDel = null, saving = false;
function toast(msg, undo) {
  if (dlg.open && !undo) { const m = $('#dmsg'); m.textContent = msg; m.hidden = false; return; }
  const t = $('#toast'); t.firstElementChild.textContent = msg; const b = t.lastElementChild;
  b.textContent = undo ? 'تراجع' : ''; b.style.display = undo ? '' : 'none'; b.onclick = () => { t.style.display = 'none'; undo && undo(); };
  t.style.display = 'flex'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', undo ? 6000 : 2500);
}
let rq = 0; function schedule() { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; render(); }); }
function render() {
  MO.clear(); RL = rateLists(); derive();
  $$('.view').forEach(v => v.hidden = v.id !== 'v-' + view);
  $$('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
  const ent = ['home', 'prices', 'plan'].includes(view) && CFG().onb;
  $('#entry').hidden = !ent; $('#ecam').hidden = $('#emic').hidden = view !== 'prices';
  ({home: rHome, prices: rPrices, plan: rPlan, reports: rReports, settings: rSettings}[view] || rHome)();
  fillMedia(); sugg();
}
const PH = new Map();
async function fillMedia() {
  for (const el of $$('[data-ph]')) {
    if (el.src) continue; const id = el.dataset.ph; let u = PH.get(id);
    if (!u) { try { const b = await IDB.get('photos', id); if (!b) continue; u = URL.createObjectURL(b); PH.set(id, u); } catch (e) { continue; } }
    el.src = u;
  }
}
const ICAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const IMIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const ICLOUD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1 0 8z"/><path d="M12 11v6M9.5 13.5L12 11l2.5 2.5"/></svg>';

/* ================= home ================= */
function onbH() {
  return `<div class="onb"><h2>ميزان</h2>
   <label class="f" for="o-day">يوم المرتب من الشهر الهجري</label><input type="text" inputmode="numeric" id="o-day" value="${esc(CFG().sday || '')}">
   ${amtH('o-sal', CFG().salary || '', 'المرتب', 'm')}
   ${amtH('o-bal', '', 'معي الآن', 'm')}
   <div class="acts"><button class="btn" data-act="onbdone">ابدأ</button></div></div>`;
}
function rHome() {
  const c = CFG();
  if (!c.onb) { $('#topline').hidden = true; $('#home').innerHTML = onbH(); return; }
  $('#topline').hidden = false;
  const M = money(), sur = M.deficit < 0;
  $('#topline').innerHTML = `<span><small>الدخل</small><b>${esc(fR(M.income))}</b>${HASRATE() ? `<i>${esc(fB(bhd(M.income)))}</i>` : ''}</span>
    <span><small>المتبقي</small><b>${esc(fR(M.remain))}</b>${HASRATE() ? `<i>${esc(fB(bhd(M.remain)))}</i>` : ''}</span>
    <span class="${sur ? 'sur' : 'def'} ${M.faded ? 'faded' : ''}"><small>${sur ? 'الفائض' : 'العجز'}</small><b>${esc(fR(Math.abs(M.deficit)))}</b>${HASRATE() ? `<i>${esc(fB(bhd(Math.abs(M.deficit))))}</i>` : ''}</span>
    <span data-act="backup" role="button" aria-label="نسخة احتياطية" style="padding:4px;opacity:${backupDue() ? 1 : .6}">${ICLOUD}</span>`;
  // capsules for this cycle
  const cy = M.cy, t = today(), caps = {};
  const add = (cat, html) => (caps[cat] ||= []).push(html);
  if (M.pend) add('', `<button class="cap fade" data-act="salary"><b>المرتب</b><small>${esc(fR(c.salary))}</small></button>`);
  const totals = {};
  for (const e of D.spend) if (e.date >= cy.s && e.date <= t) { const k = e.item || '_'; const o = totals[k] ||= {r: 0, n: 0}; o.r += e.r; o.n++; }
  for (const [k, o] of Object.entries(totals)) {
    const it = S.items[k]; const cat = it && S.cats[it.cat] ? it.cat : '';
    add(cat, `<button class="cap ${NEWCAP === k ? 'new' : ''}" data-cap="${esc(k)}"><b>${esc(it ? it.name : 'مصروفات')}${o.n > 1 ? `<span class="n">×${o.n}</span>` : ''}</b><small>${esc(two(o.r))}</small></button>`);
  }
  // expected bills not yet paid
  for (const [id, it] of Object.entries(S.items)) if (isBill(it) || (it.rep?.t === 'prov' && projectable(id))) {
    const due = nextDue(id); if (!due || due > addDays(t, 3)) continue; if (totals[id] && due <= t && (D.real[id] || []).some(e => e.date >= addDays(due, -3))) continue;
    const cat = S.cats[it.cat] ? it.cat : '';
    add(cat, `<button class="cap fade" data-due="${esc(id)}"><b>${esc(it.name)}</b><small>${esc(fR(estVal(id)))} · ${esc(ago(due))}</small></button>`);
  }
  const gaps = D.gaps.filter(g => g.to >= cy.s && g.r > 0).reduce((s, g) => s + g.r, 0);
  if (gaps > 0) add('', `<button class="cap" data-act="gaps"><b>غير مفصّل</b><small>${esc(two(gaps))}</small></button>`);
  const order = ['', ...Object.entries(S.cats).sort((a, b) => (a[1].ord || 0) - (b[1].ord || 0)).map(([id]) => id)];
  let h = '';
  for (const cid of order) if (caps[cid]) h += (cid ? `<div class="gt">${esc(catName(cid))}</div>` : '') + `<div class="caps">${caps[cid].join('')}</div>`;
  $('#home').innerHTML = h || '<div style="height:40vh"></div>';
  NEWCAP = null;
}
function backupDue() { const hasData = Object.keys(S.tx).length || Object.keys(S.prices).length; return hasData && META.lastChange > (META.lastBackup || 0) && (Date.now() - (META.lastBackup || 0)) / 864e5 >= (CFG().remind || 7); }

/* ================= entry bar ================= */
const ein = $('#ein');
function parseEntry(s) {
  s = normDigits(s).trim(); let m = s.match(/^(.*?)\s*([\d.,٫٬]+)\s*$/);
  if (m && m[1]) return {name: m[1].trim(), n: num(m[2])};
  m = s.match(/^([\d.,٫٬]+)\s+(.+)$/); if (m) return {name: m[2].trim(), n: num(m[1])};
  if (/^[\d.,٫٬]+$/.test(s)) return {name: '', n: num(s)};
  return {name: s, n: NaN};
}
const ALL_NAMES = () => { const n = new Set(Object.values(S.items).map(i => i.name)); for (const p of Object.values(S.prices)) if (p.name) n.add(p.name); return [...n]; };
function unitChips(n, pref) {
  if (!(n > 0)) return [];
  if (n >= 1000) return [{v: n, l: fR(n)}];
  const k = {v: n * 1e3, l: nf(n, 3) + ' ألف'}, m = {v: n * 1e6, l: nf(n, 3) + ' مليون'};
  return pref === 'm' ? [m, k] : [k, m];
}
function matchNames(q, list) { q = norm(q); if (!q) return []; const a = list.filter(x => norm(x).startsWith(q)), b = list.filter(x => !norm(x).startsWith(q) && norm(x).includes(q)); return [...a, ...b].slice(0, 8); }
function sugg() {
  const box = $('#sugg'); if ($('#entry').hidden) { box.innerHTML = ''; return; }
  const p = parseEntry(ein.value); let h = '';
  if (isFinite(p.n)) {
    const id = findItem(p.name); const pref = id ? S.items[id].up : (view === 'prices' ? LSget('up:price') : null);
    h = unitChips(p.n, pref || 'k').map((c, i) => `<button type="button" class="${i ? '' : 'def'}" data-ev="${c.v}">${esc(c.l)}</button>`).join('');
  } else if (p.name && view === 'plan' && lastPrice(p.name) > 0) {
    h = `<button type="button" class="def" data-ev="${lastPrice(p.name)}">${esc(fR(lastPrice(p.name)))}</button>` + matchNames(p.name, ALL_NAMES()).filter(x => x !== p.name).map(x => `<button type="button" data-en="${esc(x)}">${esc(x)}</button>`).join('');
  } else if (p.name) h = matchNames(p.name, ALL_NAMES()).filter(x => x !== p.name).map(x => `<button type="button" data-en="${esc(x)}">${esc(x)}</button>`).join('');
  box.innerHTML = h;
}
const LSget = k => { try { return JSON.parse(localStorage.getItem('mizan:' + k)); } catch (e) { return null; } };
const LSset = (k, v) => { try { localStorage.setItem('mizan:' + k, JSON.stringify(v)); } catch (e) {} };
ein.addEventListener('input', sugg);
ein.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const b = $('#sugg button.def'); if (b) submitEntry(+b.dataset.ev); else if (!isFinite(parseEntry(ein.value).n) && view === 'plan') toast('—'); } });
$('#esend').onclick = () => { const b = $('#sugg button.def'); if (b) submitEntry(+b.dataset.ev); else ein.focus(); };
$('#sugg').addEventListener('mousedown', e => e.preventDefault());
$('#sugg').addEventListener('click', e => {
  const n = e.target.closest('[data-en]'); if (n) { ein.value = n.dataset.en + ' '; ein.focus(); sugg(); return; }
  const v = e.target.closest('[data-ev]'); if (v) submitEntry(+v.dataset.ev);
});
async function ensureItem(name, unitPref) {
  let id = findItem(name);
  if (!id) { id = uid(); await put('items', id, {name, cat: '', since: today(), up: unitPref}); }
  else if (unitPref && S.items[id].up !== unitPref) await put('items', id, {...S.items[id], up: unitPref});
  return id;
}
async function submitEntry(r) {
  const p = parseEntry(ein.value); if (!(r > 0)) return;
  const up = isFinite(p.n) && p.n < 1000 ? (r >= 1e6 && r / p.n === 1e6 ? 'm' : 'k') : null;
  if (view === 'home') {
    const id = p.name ? await ensureItem(p.name, up) : '';
    await put('tx', uid(), {kind: 'e', item: id, date: today(), amt: r, cur: 'IRR', ts: Date.now()});
    NEWCAP = id || '_';
  } else if (view === 'prices') {
    if (!p.name) { toast('—'); return; }
    if (up) LSset('up:price', up);
    const it = findItem(p.name), o = {date: today(), price: r, ts: Date.now()}; if (it) o.item = it; else o.name = p.name;
    const id = uid(); await put('prices', id, o); NEWCAP = it || 'n:' + p.name; withPos(id);
  } else if (view === 'plan') {
    PLAN.lines.push({n: p.name || '—', r}); schedule();
  }
  ein.value = ''; sugg();
}

/* ================= sheets ================= */
function sheet(title, body, save, delFn, saveLabel) {
  $('#dtitle').textContent = title; $('#dmsg').hidden = true; $('#dbody').innerHTML = body; onSave = save; onDel = delFn;
  $('#dfoot').innerHTML = (delFn ? '<button type="button" class="btn pink" id="ddel" style="flex:0 0 auto">حذف</button>' : '') + (save ? `<button class="btn" type="button" id="dsave">${saveLabel || 'حفظ'}</button>` : '');
  $('#dfoot').hidden = !save && !delFn;
  if (!dlg.open) dlg.showModal(); $('#dbody').scrollTop = 0;
  $$('#dbody [data-amt]').forEach(amtRefresh); $$('#dbody [data-acf]').forEach(acRefresh); fillMedia();
}
function closeSheet() { if (dlg.open) dlg.close(); onSave = onDel = null; }
async function doSave() { if (!onSave || saving) return; saving = true; const b = $('#dsave'); if (b) b.disabled = true; try { const ok = await onSave(new FormData($('#dform'))); if (ok !== false) closeSheet(); } catch (e) { console.error(e); toast('تعذّر الحفظ'); } finally { saving = false; if (b) b.disabled = false; } }
$('#dclose').onclick = closeSheet;
dlg.addEventListener('close', () => { onSave = onDel = null; });
dlg.addEventListener('click', e => {
  const id = e.target.id;
  if (e.target === dlg) return closeSheet();
  if (id === 'dsave') return doSave();
  if (id === 'ddel' && onDel) { const f = onDel; closeSheet(); return f(); }
  const u = e.target.closest('[data-u]'); if (u) { const w = u.closest('[data-amt]'); w.querySelector('input[type=hidden]').value = u.dataset.u; amtRefresh(w); return; }
  const a = e.target.closest('[data-acv]'); if (a) { const w = a.closest('[data-acw]'); const inp = w.querySelector('input[data-acf]'); inp.value = a.dataset.acv; acRefresh(inp); inp.dispatchEvent(new Event('change', {bubbles: true})); return; }
  const tg = e.target.closest('[data-tog]'); if (tg) { const w = tg.closest('.tog'); const inp = w.querySelector('input'); if (w.dataset.multi) { tg.classList.toggle('on'); inp.value = tg.classList.contains('on') ? '1' : ''; } else { $$('button', w).forEach(b => b.classList.toggle('on', b === tg)); inp.value = tg.dataset.tog; } w.dispatchEvent(new Event('change', {bubbles: true})); return; }
});
$('#dform').addEventListener('submit', e => { e.preventDefault(); doSave(); });
$('#dform').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); doSave(); } });
$('#dform').addEventListener('input', e => { const w = e.target.closest('[data-amt]'); if (w) amtRefresh(w); if (e.target.dataset.acf != null) acRefresh(e.target); });

// amount field: number, then tap ألف/مليون chip (hidden input keeps the multiplier)
function amtH(name, r, label, pref) {
  const u = r > 0 ? (r >= 1e6 ? 'm' : 'k') : (pref || 'k'); const shown = r > 0 ? String(+(r / (u === 'm' ? 1e6 : 1e3)).toFixed(4)) : '';
  return `<div data-amt="${name}"><label class="f" for="f-${name}">${label}</label><input class="amt" id="f-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" value="${esc(shown)}"><input type="hidden" name="${name}_u" value="${u}"><div class="ac"></div></div>`;
}
function amtRefresh(w) {
  const inp = w.querySelector('input.amt'), u = w.querySelector('input[type=hidden]'), n = num(inp.value), box = w.querySelector('.ac');
  if (!(n > 0)) { box.innerHTML = ''; return; }
  if (n >= 1000) { u.value = 'r'; box.innerHTML = `<button type="button" class="on">${esc(fR(n))}</button>`; return; }
  if (u.value === 'r') u.value = 'k';
  box.innerHTML = [['k', nf(n, 3) + ' ألف'], ['m', nf(n, 3) + ' مليون']].map(([k, l]) => `<button type="button" data-u="${k}" class="${u.value === k ? 'on' : ''}">${esc(l)}</button>`).join('') + (HASRATE() ? `<small style="align-self:center">${esc(fB(bhd(n * (u.value === 'm' ? 1e6 : 1e3))))}</small>` : '');
}
function readAmt(fd, name) { const n = num(fd.get(name)); if (!(n > 0)) return 0; const u = fd.get(name + '_u'); return n >= 1000 || u === 'r' ? n : n * (u === 'm' ? 1e6 : 1e3); }
const unitOf = (fd, name) => { const n = num(fd.get(name)); return n > 0 && n < 1000 ? fd.get(name + '_u') : null; };
// autocomplete text field
function acH(name, value, label, src) { return `<div data-acw><label class="f" for="f-${name}">${label}</label><input type="text" id="f-${name}" name="${name}" value="${esc(value || '')}" autocomplete="off" data-acf="${src}"><div class="ac"></div></div>`; }
const AC = {
  cats: () => Object.values(S.cats).map(c => c.name),
  units: () => [...new Set(['كغ', 'غرام', 'لتر', 'حبة', 'ربطة', 'علبة', 'كيس', ...Object.values(S.items).map(i => i.unit).filter(Boolean)])],
  places: () => Object.values(S.places).map(p => p.name),
  names: ALL_NAMES,
  rep: v => {
    const n = parseInt(normDigits(v), 10), base = ['كل يوم', 'كل أسبوع', 'كل شهر', 'مرة واحدة', 'حين ينفد'];
    if (n > 1) return ['كل ' + n + ' أيام', 'كل ' + n + ' أسابيع', 'كل ' + n + ' أشهر'];
    return base;
  },
};
function acRefresh(inp) {
  const src = inp.dataset.acf, v = inp.value.trim(), box = inp.parentElement.querySelector('.ac');
  let list = AC[src](v);
  if (src === 'rep') { if (/^\d/.test(normDigits(v))) list = list; else list = v ? list.filter(x => norm(x).includes(norm(v))) : list; }
  else list = v ? matchNames(v, list) : (inp === document.activeElement ? list.slice(0, 8) : []);
  box.innerHTML = list.filter(x => x !== v).map(x => `<button type="button" data-acv="${esc(x)}">${esc(x)}</button>`).join('');
}
document.addEventListener('focusin', e => { if (e.target.dataset?.acf != null) acRefresh(e.target); });
function parseRep(s) {
  s = norm(normDigits(s)); if (!s) return null;
  const ap = s.includes('تقريب');
  if (s.includes('مره') || s.includes('واحد')) return {t: 'once'};
  if (s.includes('ينفد') || s.includes('مؤون') || s.includes('مؤونه')) return {t: 'prov'};
  const n = parseInt(s.replace(/\D+/g, ' ').trim(), 10) || 1;
  const u = s.includes('يوم') || s.includes('ايام') ? 'd' : s.includes('اسبوع') || s.includes('اسابيع') ? 'w' : s.includes('شهر') || s.includes('اشهر') ? 'm' : null;
  return u ? {t: 'every', n, u, ap} : null;
}
const togH = (name, opts, v) => `<div class="tog"><input type="hidden" name="${name}" value="${esc(v)}">${opts.map(([k, l]) => `<button type="button" data-tog="${k}" class="${v === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const chkTogH = (name, label, on) => `<div class="tog" data-multi="1"><input type="hidden" name="${name}" value="${on ? '1' : ''}"><button type="button" data-tog="1" class="${on ? 'on' : ''}">${label}</button></div>`;

/* ---- item page ---- */
async function ensureCat(name) { name = (name || '').trim(); if (!name) return ''; const f = Object.entries(S.cats).find(([, c]) => norm(c.name) === norm(name)); if (f) return f[0]; const id = uid(); await put('cats', id, {name, ord: Date.now()}); return id; }
function itemSheet(id) {
  const it = id && id !== '_' ? S.items[id] : null;
  if (!it) return gapsOrLooseSheet(id);
  const cy = cycle(), t = today();
  const es = D.spend.filter(e => e.item === id && e.date >= addDays(t, -40)).sort((a, b) => a.date < b.date ? 1 : -1);
  const est = estVal(id), iv = interval(id), due = nextDue(id);
  const info = [est ? 'المعدل ' + fR(est) : '', iv && it.rep?.t !== 'once' ? 'كل ' + nf(iv, 1) + ' يوم' : '', due ? 'التالي ' + ago(due) : ''].filter(Boolean).join(' · ');
  sheet(it.name, `
    <label class="f" for="f-name">الاسم</label><input type="text" id="f-name" name="name" value="${esc(it.name)}">
    ${acH('cat', catName(it.cat), 'التصنيف', 'cats')}
    <label class="f">المبلغ</label>${togH('ak', [['f', 'ثابت'], ['v', 'متغير']], it.ak || 'v')}
    ${amtH('amt', +it.amt || '', it.ak === 'f' ? 'المبلغ' : 'التقدير', it.up)}
    ${acH('rep', REP_TXT(it.rep).replace(' تقريبًا', ''), 'التكرار', 'rep')}
    ${chkTogH('ap', 'تقريبي', !!it.rep?.ap)}
    ${acH('unit', it.unit, 'الوحدة', 'units')}
    ${info ? `<p class="mut">${esc(info)}</p>` : ''}
    ${es.length ? `<h3 style="margin-top:16px">السجل</h3><div class="list">${es.slice(0, 40).map(e => `<button type="button" class="row" data-ent="${esc(e.id)}"><span class="l">${esc(dLong(e.date))}${e.v ? `<small>${e.ov ? 'معدّل' : 'تلقائي'}</small>` : e.qty ? `<small>${esc(nf(e.qty, 2) + ' ' + (it.unit || ''))}</small>` : ''}</span><span class="r">${esc(fR(e.r))}${HASRATE() ? `<small>${esc(fB(bhd(e.r, e.date)))}</small>` : ''}</span></button>`).join('')}</div>` : ''}`,
  async fd => {
    const name = (fd.get('name') || '').trim() || it.name;
    const cat = await ensureCat(fd.get('cat'));
    const rep = parseRep(fd.get('rep')); if (rep && rep.t === 'every') rep.ap = !!fd.get('ap');
    const amt = readAmt(fd, 'amt');
    const o = {...it, name, cat, ak: fd.get('ak'), unit: (fd.get('unit') || '').trim()};
    if (amt > 0) { if (amt !== +it.amt) o.amtDate = today(); o.amt = amt; } else { delete o.amt; delete o.amtDate; }
    const wasAuto = isAuto(it);
    if (rep) o.rep = rep; else delete o.rep;
    if (isAuto(o) && !wasAuto) o.since = today();
    const u = unitOf(fd, 'amt'); if (u) o.up = u;
    return put('items', id, o);
  }, (D.real[id] || []).length ? null : () => rm('items', id, 'حُذف البند'));
}
function entrySheet(eid) {
  if (eid.includes('~')) { // automatic daily entry
    const [item, d] = eid.split('~'), it = S.items[item], o = S.ov[eid] || {};
    const base = it.ak === 'f' ? +it.amt || 0 : estVal(item);
    return sheet(it.name + ' · ' + ago(d), `${amtH('amt', o.amt || base, 'المبلغ', it.up)}${chkTogH('skip', 'لم يُصرف', !!o.skip)}`,
      async fd => { const a = readAmt(fd, 'amt'); const n = {}; if (fd.get('skip')) n.skip = true; else if (a > 0 && a !== base) n.amt = a; if (!Object.keys(n).length) { if (S.ov[eid]) await rm('ov', eid); return true; } return put('ov', eid, n); });
  }
  const x = S.tx[eid]; if (!x) return;
  if (x.kind === 'i' || x.kind === 's') return incSheet(eid);
  const it = S.items[x.item];
  sheet(it ? it.name : 'مصروف', `${amtCurH('amt', x.amt, x.cur, 'المبلغ', it?.up)}
    ${acH('name', it?.name || '', 'البند', 'names')}
    <label class="f" for="f-qty">الكمية${it?.unit ? ' (' + esc(it.unit) + ')' : ''}</label><input type="text" inputmode="decimal" id="f-qty" name="qty" value="${esc(x.qty || '')}">
    <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(x.date)}">
    ${acH('place', x.place, 'المكان', 'places')}`,
  async fd => {
    const {a, cur} = readAmtCur(fd, 'amt'); if (!(a > 0)) { toast('المبلغ'); return false; }
    const nm = (fd.get('name') || '').trim(); const item = nm ? await ensureItem(nm) : '';
    const o = {...x, amt: a, cur, item, date: fd.get('date') || x.date}; const q = num(fd.get('qty')); if (q > 0) o.qty = q; else delete o.qty;
    const pl = (fd.get('place') || '').trim(); if (pl) { o.place = pl; ensurePlace(pl); } else delete o.place;
    return put('tx', eid, o);
  }, () => rm('tx', eid, 'حُذف'));
}
// amount with currency (rial default; dinar/dollar for savings-type money)
function amtCurH(name, a, cur, label, pref) {
  cur = cur || 'IRR';
  return `${amtH(name, cur === 'IRR' ? a : '', label, pref)}<div data-curw style="${cur === 'IRR' ? '' : ''}">${togH(name + '_c', [['IRR', 'ريال'], ['BHD', 'دينار'], ['USD', 'دولار']], cur)}<input type="text" inputmode="decimal" name="${name}_f" value="${esc(cur === 'IRR' ? '' : a)}" ${cur === 'IRR' ? 'hidden' : ''} aria-label="المبلغ" style="margin-top:6px"></div>`;
}
function readAmtCur(fd, name) { const cur = fd.get(name + '_c') || 'IRR'; return cur === 'IRR' ? {a: readAmt(fd, name), cur} : {a: num(fd.get(name + '_f')), cur}; }
dlg.addEventListener('change', e => {
  const ak = e.target.closest?.('.tog')?.querySelector('input[name=ak]'); if (ak) { const l = $('label[for=f-amt]', dlg); if (l) l.textContent = ak.value === 'f' ? 'المبلغ' : 'التقدير'; }
  const w = e.target.closest?.('[data-curw]'); if (!w) return;
  const cur = w.querySelector('input[type=hidden]').value, amtW = w.previousElementSibling;
  w.querySelector('input[type=text]').hidden = cur === 'IRR'; if (amtW?.dataset.amt) amtW.hidden = cur !== 'IRR';
});
function gapsOrLooseSheet(id) {
  const cy = cycle(), t = today();
  const rows = id === '_' ? D.spend.filter(e => !e.item && e.date >= cy.s) : [];
  sheet('مصروفات', `<div class="list">${rows.map(e => `<button type="button" class="row" data-ent="${esc(e.id)}"><span>${esc(dLong(e.date))}</span><span class="r">${esc(fR(e.r))}</span></button>`).join('')}</div>`);
}
function gapsSheet() {
  const cy = cycle(); const g = D.gaps.filter(x => x.to >= cy.s && x.r > 0);
  sheet('غير مفصّل', `<div class="list">${g.map(x => `<div class="row"><span>${esc(ago(x.from))} ← ${esc(ago(x.to))}</span><span class="r">${esc(fR(x.r))}${HASRATE() ? `<small>${esc(fB(bhd(x.r, x.to)))}</small>` : ''}</span></div>`).join('')}</div>`);
}
function dueSheet(id) {
  const it = S.items[id];
  sheet(it.name, `${amtH('amt', estVal(id), 'المبلغ', it.up)}<label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${today()}">`,
    async fd => { const a = readAmt(fd, 'amt'); if (!(a > 0)) return false; await put('tx', uid(), {kind: 'e', item: id, date: fd.get('date') || today(), amt: a, cur: 'IRR', ts: Date.now()}); NEWCAP = id; return true; }, null, 'دُفع');
}

/* ---- money sheets ---- */
function moneySheet() {
  const M = money(), c = CFG(), sv = M.savR, monthly = M.deficit > 0 ? M.deficit : 0;
  const row = (l, r, cls) => `<div class="row ${cls || ''}"><span>${l}</span><span class="r"><b>${esc(fR(r))}</b>${HASRATE() ? `<small>${esc(fB(bhd(r)) + ' · ' + fU(usd(r)))}</small>` : ''}</span></div>`;
  sheet('المال', `<div class="money">
    ${row('الدخل', M.income)}${row('المتبقي', M.remain)}${row('المتوقع حتى المرتب', M.proj)}${row(M.deficit < 0 ? 'الفائض' : 'العجز', Math.abs(M.deficit))}
    <div class="row"><span>المرتب القادم</span><span class="r">${esc(dLong(M.cy.n))}<small>${M.left + 1} يوم</small></span></div>
    <div class="row"><span>المدخرات</span><span class="r"><b>${esc((sv.BHD ? fB(sv.BHD) : '') + (sv.BHD && sv.USD ? ' · ' : '') + (sv.USD ? fU(sv.USD) : '') || '0')}</b><small>${esc(fR(sv.r))}${monthly > 0 && sv.r > 0 ? ' · تكفي ' + nf(sv.r / monthly, 1) + ' شهر' : ''}</small></span></div></div>
    <div class="acts">
      <button type="button" class="btn" data-act="cash">كم معي الآن</button>
      <button type="button" class="btn sec" data-act="draw">من المدخرات</button>
      <button type="button" class="btn sec" data-act="inc">دخل</button>
      ${M.pend ? '<button type="button" class="btn sec" data-act="salary">وصل المرتب</button>' : ''}
    </div>`);
}
function cashSheet() {
  const M = money();
  sheet('كم معي الآن', amtH('amt', '', 'الريال', 'm') + `<p class="mut">${esc(fR(M.remain, true))}</p>`,
    async fd => { const a = readAmt(fd, 'amt'); if (!(a >= 0) || !fd.get('amt')) return false; return put('chk', uid(), {date: today(), ts: Date.now(), r: a}); });
}
function incSheet(id, pre) {
  const x = id ? S.tx[id] : {kind: 'i', date: today(), amt: '', cur: 'IRR', ...(pre || {})};
  const draw = x.kind === 's';
  sheet(draw ? 'من المدخرات' : x.fixed ? 'المرتب' : 'دخل', `${draw ? `${togH('cur', [['BHD', 'دينار'], ['USD', 'دولار']], x.cur || 'BHD')}<label class="f" for="f-sv">المبلغ</label><input class="amt" type="text" inputmode="decimal" id="f-sv" name="sv" value="${esc(x.amt || '')}">` : amtCurH('amt', x.amt, x.cur, 'المبلغ', 'm')}
    <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(x.date)}">
    ${!draw ? acH('note', x.note, 'المصدر', 'names') : ''}`,
  async fd => {
    let o;
    if (draw) { const a = num(fd.get('sv')); if (!(a > 0)) return false; o = {kind: 's', amt: a, cur: fd.get('cur') || 'BHD'}; }
    else { const {a, cur} = readAmtCur(fd, 'amt'); if (!(a > 0)) return false; o = {kind: 'i', amt: a, cur}; if (x.fixed) o.fixed = true; const n = (fd.get('note') || '').trim(); if (n) o.note = n; }
    o.date = fd.get('date') || today(); o.ts = x.ts || Date.now();
    return put('tx', id || uid(), o);
  }, id ? () => rm('tx', id, 'حُذف') : null);
}

/* ================= prices ================= */
const mapLink = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
function getPos() { return new Promise(res => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p => res({lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy)}), () => res(null), {enableHighAccuracy: true, timeout: 12000, maximumAge: 60000}); }); }
function distM(a, b) { const R = 6371e3, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function nearPlace(pos) { let best = null; for (const p of Object.values(S.prices)) if (p.place && p.lat != null) { const d = distM(pos, p); if (d < 150 && (!best || d < best.d)) best = {d, name: p.place}; } return best?.name; }
async function withPos(id) { const pos = await getPos(); if (!pos || !S.prices[id]) return; const o = {...S.prices[id], ...pos}; if (!o.place) { const n = nearPlace(pos); if (n) o.place = n; } put('prices', id, o); }
async function ensurePlace(n) { n = (n || '').trim(); if (!n || Object.values(S.places).some(p => p.name === n)) return; await put('places', uid(), {name: n}); }
function priceRows(key) {
  const rows = [];
  for (const [id, p] of Object.entries(S.prices)) { if (p.pending || !(p.price > 0)) continue; const k = p.item || ('n:' + p.name); if (k !== key) continue; const q = +p.qty || 1; rows.push({id, src: 'p', date: p.date, place: p.place || '', lat: p.lat, lng: p.lng, r: p.price / q, q, unit: p.unit || S.items[p.item]?.unit || ''}); }
  for (const e of D.real[key] || []) if (e.qty > 0) rows.push({id: e.id, src: 't', date: e.date, place: e.place || '', r: e.r / e.qty, q: e.qty, unit: S.items[key]?.unit || ''});
  return rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}
function priceKeys() { const k = new Set(); for (const p of Object.values(S.prices)) if (!p.pending && p.price > 0) k.add(p.item || ('n:' + p.name)); for (const [id, es] of Object.entries(D.real)) if (es.some(e => e.qty > 0)) k.add(id); return [...k]; }
const keyName = k => k.startsWith('n:') ? k.slice(2) : itemName(k) || '—';
function rPrices() {
  const caps = {}, add = (cat, h) => (caps[cat] ||= []).push(h);
  for (const [id, p] of Object.entries(S.prices).filter(([, p]) => p.pending).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0)))
    add('', `<button class="cap media" data-price="${esc(id)}">${p.audio ? IMIC : ICAM}<small>${esc(ago(p.date))}${p.place ? ' · ' + esc(p.place) : ''}</small></button>`);
  for (const k of priceKeys()) {
    const r = priceRows(k), last = r[r.length - 1], it = S.items[k], cat = it && S.cats[it.cat] ? it.cat : '';
    add(cat, `<button class="cap ${NEWCAP === k ? 'new' : ''}" data-pkey="${esc(k)}"><b>${esc(keyName(k))}${r.length > 1 ? `<span class="n">×${r.length}</span>` : ''}</b><small>${esc(two(last.r))}${last.unit ? ' / ' + esc(last.unit) : ''}</small></button>`);
  }
  const order = ['', ...Object.entries(S.cats).sort((a, b) => (a[1].ord || 0) - (b[1].ord || 0)).map(([id]) => id)];
  let h = '<div class="ph"></div>';
  for (const cid of order) if (caps[cid]) h += (cid ? `<div class="gt">${esc(catName(cid))}</div>` : '') + `<div class="caps">${caps[cid].join('')}</div>`;
  $('#prices').innerHTML = h; NEWCAP = null;
}
function histSheet(k) {
  const r = priceRows(k).slice().reverse(), vals = r.map(x => HASRATE() ? bhd(x.r, x.date) : x.r), mx = Math.max(...vals, 1e-9);
  sheet(keyName(k), `<div class="pbars">${r.slice(0, 24).map((x, i) => `<div><small>${esc(ago(x.date))}</small><span class="b" style="width:${Math.max(2, vals[i] / mx * 100)}%"></span><small>${esc(HASRATE() ? fB(vals[i]) : fR(x.r))}</small></div>`).join('')}</div>
   <div class="list">${r.map(x => `<button type="button" class="row" ${x.src === 'p' ? `data-price="${esc(x.id)}"` : `data-ent="${esc(x.id)}"`}><span class="l">${esc(dLong(x.date))}<small>${esc(x.place)}${x.q !== 1 ? ' · ' + nf(x.q, 2) + ' ' + esc(x.unit) : ''}</small></span><span class="r">${esc(fR(x.r))}${HASRATE() ? `<small>${esc(fB(bhd(x.r, x.date)) + ' · ' + fU(usd(x.r, x.date)))}</small>` : ''}</span></button>`).join('')}</div>`);
}
function priceSheet(id) {
  const p = S.prices[id]; if (!p) return; const nm = p.item ? itemName(p.item) : p.name || '';
  sheet(nm || ago(p.date), `
   ${p.photo ? `<img class="photo" alt="" data-ph="${esc(p.photo)}">` : ''}${p.audio ? `<audio controls data-ph="${esc(p.audio)}"></audio>` : ''}
   ${acH('pname', nm, 'السلعة', 'names')}
   ${amtH('price', p.price || '', 'السعر', LSget('up:price') || 'k')}
   <div class="grid2"><div><label class="f" for="f-qty">الكمية</label><input type="text" inputmode="decimal" id="f-qty" name="qty" value="${esc(p.qty || '')}"></div><div>${acH('unit', p.unit || S.items[p.item]?.unit || '', 'الوحدة', 'units')}</div></div>
   ${acH('place', p.place, 'المكان', 'places')}
   ${p.lat != null ? `<p><a href="${esc(mapLink(p))}" target="_blank" rel="noopener">الخريطة</a></p>` : ''}
   <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(p.date)}">
   ${p.photo || p.audio ? chkTogH('keep', p.photo ? 'احتفظ بالصورة' : 'احتفظ بالتسجيل', !!p.keep) : ''}`,
  async fd => {
    const v = readAmt(fd, 'price'), name = (fd.get('pname') || '').trim(), place = (fd.get('place') || '').trim();
    const o = {...p, date: fd.get('date') || p.date}; delete o.item; delete o.name;
    if (name) { const it = findItem(name); if (it) o.item = it; else o.name = name; }
    if (v > 0 && name) { o.price = v; delete o.pending; } else if (!(v > 0) && !p.photo && !p.audio) return false;
    const q = num(fd.get('qty')); if (q > 0) o.qty = q; else delete o.qty; const un = (fd.get('unit') || '').trim(); if (un) o.unit = un; else delete o.unit;
    if (place) { o.place = place; ensurePlace(place); } else delete o.place;
    o.keep = !!fd.get('keep'); const u = unitOf(fd, 'price'); if (u) LSset('up:price', u);
    if (!o.pending && !o.keep) { for (const f of ['photo', 'audio']) if (o[f]) { IDB.del('photos', o[f]).catch(() => {}); PH.delete(o[f]); delete o[f]; } }
    return put('prices', id, o);
  }, () => { for (const f of ['photo', 'audio']) if (p[f]) setTimeout(() => { if (!S.prices[id]) IDB.del('photos', p[f]).catch(() => {}); }, 7000); rm('prices', id, 'حُذف'); });
}
async function shrink(file) { try { const bm = await createImageBitmap(file); const sc = Math.min(1, 1600 / Math.max(bm.width, bm.height)); const c = document.createElement('canvas'); c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', .82)); } catch (e) { return file; } }
async function saveMedia(blob, field) {
  const mid = 'ph' + uid(); try { await IDB.put('photos', mid, blob); } catch (e) { toast('تعذّر الحفظ'); return; }
  const id = uid(); await put('prices', id, {date: today(), pending: true, [field]: mid, ts: Date.now()}); withPos(id);
}
$('#camIn').onchange = async e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; await saveMedia(await shrink(f), 'photo'); };
let REC = null;
$('#emic').onclick = async () => {
  const b = $('#emic');
  if (REC) { REC.stop(); return; }
  try {
    const st = await navigator.mediaDevices.getUserMedia({audio: true}); const ch = []; const r = new MediaRecorder(st);
    r.ondataavailable = e => e.data.size && ch.push(e.data);
    r.onstop = async () => { st.getTracks().forEach(t => t.stop()); b.classList.remove('rec'); REC = null; if (ch.length) await saveMedia(new Blob(ch, {type: r.mimeType || 'audio/webm'}), 'audio'); };
    r.start(); REC = r; b.classList.add('rec');
  } catch (e) { toast('الميكروفون غير متاح'); }
};

/* ================= planning ================= */
function monthlyItems() {
  const out = [];
  for (const id of Object.keys(S.items).filter(projectable)) { const iv = interval(id) || 1, v = estVal(id); if (v > 0) out.push({n: S.items[id].name, r: v * 30 / iv}); }
  const M = money(); if (M.otherRate > 0) out.push({n: 'غير مفصّل', r: M.otherRate * 30});
  return out;
}
function incRows(P) {
  return (P.incs || []).map((l, i) => `<div class="pl"><span>${esc(l.n)}</span><button type="button" class="btn sec" data-pxi="${i}" style="min-height:40px">＋ ${esc(l.cur && l.cur !== 'IRR' ? (l.cur === 'BHD' ? fB(l.a) : fU(l.a)) + (l.r > 0 ? ' · ' + fR(l.r) : '') : fR(l.r))}</button><button type="button" class="icon" data-pxr="${i}" aria-label="حذف">✕</button></div>`).join('')
    + `<div class="acts"><button type="button" class="btn ghost" data-act="pxinc">＋ دخل إضافي</button></div>`;
}
function pIncSheet(i) {
  const l = i != null ? PLAN.incs[i] : {n: '', a: '', cur: 'IRR'};
  sheet('دخل إضافي', `${acH('n', l.n, 'المصدر', 'names')}${amtCurH('amt', l.a, l.cur, 'المبلغ', 'm')}`, fd => {
    const {a, cur} = readAmtCur(fd, 'amt'); if (!(a > 0)) return false;
    const o = {n: (fd.get('n') || '').trim() || 'دخل', a, cur, r: toR(a, cur, today())};
    PLAN.incs ||= []; if (i != null) PLAN.incs[i] = o; else PLAN.incs.push(o); schedule(); return true;
  });
}
// latest known price of a name: recorded prices or the last real expense
function lastPrice(name) {
  const id = findItem(name); let best = null;
  for (const p of Object.values(S.prices)) if (!p.pending && p.price > 0 && (id ? p.item === id : norm(p.name) === norm(name))) if (!best || p.date > best.date || (p.date === best.date && (p.ts || 0) > best.ts)) best = {date: p.date, ts: p.ts || 0, r: p.price};
  if (id) for (const e of D.real[id] || []) if (!best || e.date > best.date) best = {date: e.date, ts: e.ts || 0, r: e.r};
  return best?.r || 0;
}
function rPlan() {
  const M = money(), P = PLAN, sum = P.lines.reduce((s, l) => s + l.r, 0);
  let h = `<div class="ph"></div>${togH('pmode', [['r', 'من الواقع'], ['v', 'افتراضي']], P.mode).replace('class="tog"', 'class="tog" id="pmodew"')}`;
  if (P.mode === 'r') {
    const xi = (P.incs || []).reduce((s, l) => s + l.r, 0), avail = M.remain - M.proj + xi, after = avail - sum;
    h += `<div class="list" style="margin-top:10px"><div class="row"><span>معي</span><span class="r">${esc(fR(M.remain))}</span></div><div class="row"><span>المتوقع حتى المرتب</span><span class="r">${esc(fR(M.proj))}</span></div>` + incRows(P);
    h += P.lines.map((l, i) => `<div class="pl"><span>${esc(l.n)}</span><button type="button" class="btn sec" data-ple="${i}" style="min-height:40px">${esc(fR(l.r))}</button><button type="button" class="icon" data-pl="${i}" aria-label="حذف">✕</button></div>`).join('') + '</div>';
    h += `<div class="res ${after < 0 ? 'bad' : ''}"><small>${after < 0 ? 'العجز' : 'يتبقى'}</small><div class="big" style="font-size:30px">${esc(fR(Math.abs(after)))}</div><small>${HASRATE() ? esc(fB(bhd(Math.abs(after))) + ' · ' + fU(usd(Math.abs(after)))) : ''}${after < 0 && M.savR.r > 0 ? ' · المدخرات ' + esc(fR(M.savR.r)) + (M.savR.r >= -after ? ' تكفي' : ' لا تكفي') : ''}</small></div>`;
  } else {
    if (P.inc == null) P.inc = CFG().salary || 0;
    const after = (P.inc || 0) + (P.incs || []).reduce((s, l) => s + l.r, 0) - sum;
    h += `<div class="pl" style="margin-top:10px"><span>المرتب</span><button type="button" class="btn sec" data-act="pinc" style="min-height:40px">${P.inc ? esc(fR(P.inc)) : '＋'}</button><span></span></div>` + incRows(P);
    h += P.lines.map((l, i) => `<div class="pl"><span>${esc(l.n)}</span><button type="button" class="btn sec" data-ple="${i}" style="min-height:40px">${esc(fR(l.r))}</button><button type="button" class="icon" data-pl="${i}" aria-label="حذف">✕</button></div>`).join('');
    h += `<div class="acts"><button type="button" class="btn sec" data-act="pmonthly">مصروفاتي الشهرية</button></div>`;
    h += `<div class="res ${after < 0 ? 'bad' : ''}"><small>المجموع ${esc(fR(sum))} · ${after < 0 ? 'العجز' : 'يتبقى'}</small><div class="big" style="font-size:30px">${esc(fR(Math.abs(after)))}</div><small>${HASRATE() ? esc(fB(bhd(Math.abs(after))) + ' · ' + fU(usd(Math.abs(after)))) : ''}</small></div>`;
  }
  const saved = Object.entries(S.plans).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  h += `<div class="acts"><button type="button" class="btn sec" data-act="psave">حفظ الخطة</button>${P.lines.length ? '<button type="button" class="btn sec" data-act="pclear">جديدة</button>' : ''}</div>`;
  if (saved.length) h += `<div class="chips">${saved.map(([id, p]) => `<button class="chip sm" data-plan="${esc(id)}">${esc(p.name)}</button>`).join('')}</div>`;
  $('#plan').innerHTML = h;
}

/* ================= reports ================= */
function spendIn(from, to) {
  const out = D.spend.filter(e => e.date >= from && e.date <= to).map(e => ({...e}));
  for (const g of D.gaps) { if (g.r <= 0) continue; const s = addDays(g.from, 1) > g.to ? g.to : addDays(g.from, 1), n = daysBetween(s, g.to) + 1; for (let d = s; d <= g.to; d = addDays(d, 1)) if (d >= from && d <= to) out.push({item: '__gap', date: d, r: g.r / n}); }
  return out;
}
function aggR(from, to) {
  const sp = spendIn(from, to), r = {total: 0, b: 0, cats: {}, items: {}, inc: 0};
  for (const e of sp) { const b = bhd(e.r, e.date); r.total += e.r; r.b += b; const it = S.items[e.item], c = e.item === '__gap' ? '__gap' : it && S.cats[it.cat] ? it.cat : ''; const x = r.cats[c] ||= {r: 0, b: 0}; x.r += e.r; x.b += b; const y = r.items[e.item || '_'] ||= {r: 0, b: 0, n: 0, q: 0}; y.r += e.r; y.b += b; y.n++; y.q += +e.qty || 0; }
  for (const e of D.inc) if (e.date >= from && e.date <= to) r.inc += e.r;
  return r;
}
function period() {
  const t = today();
  if (RP.mode === 'm') { const m = mo(RP.d), p = prevMo(m); return {from: m.s, to: m.e, label: hName(m.k), month: m, prev: {from: p.s, to: p.e}}; }
  let from, to = t, label;
  if (RP.mode === 'd30') { from = addDays(t, -29); label = 'آخر 30 يومًا'; }
  else if (RP.mode === 'm3') { const c = curMo(); from = prevMo(prevMo(c)).s; to = c.e; label = 'آخر 3 أشهر'; }
  else if (RP.mode === 'y') { let m = curMo(); while (!m.k.endsWith('-01')) m = prevMo(m); from = m.s; label = m.k.slice(0, 4); }
  else { from = RP.from <= RP.to ? RP.from : RP.to; to = RP.from <= RP.to ? RP.to : RP.from; label = ''; }
  const len = daysBetween(from, to) + 1; return {from, to, label, prev: {from: addDays(from, -len), to: addDays(from, -1)}};
}
function monthAvgs() { // full previous Hijri months after the first (partial) one
  const first = D.start, out = []; let m = prevMo(curMo());
  for (let i = 0; i < 12 && out.length < 6; i++) { if (m.s <= first) break; out.push(aggR(m.s, m.e)); m = prevMo(m); }
  if (!out.length) return null; const items = {}, cats = {};
  for (const a of out) { for (const [k, v] of Object.entries(a.items)) items[k] = (items[k] || 0) + v.r; for (const [k, v] of Object.entries(a.cats)) cats[k] = (cats[k] || 0) + v.r; }
  for (const k in items) items[k] /= out.length; for (const k in cats) cats[k] /= out.length; return {n: out.length, items, cats};
}
const catLabel = c => c === '__gap' ? 'غير مفصّل' : c ? catName(c) : 'غير مصنّف';
const itemLabel = k => k === '__gap' ? 'غير مفصّل' : k === '_' ? 'مصروفات' : itemName(k) || '—';
function rReports() {
  const P = period(), a = aggR(P.from, P.to), pv = aggR(P.prev.from, P.prev.to), av = monthAvgs();
  const modes = [['m', 'شهر هجري'], ['d30', '30 يومًا'], ['m3', '3 أشهر'], ['y', 'السنة'], ['c', 'من – إلى']];
  let h = `<div class="ph"></div><div class="chips">${modes.map(([k, l]) => `<button class="chip sm ${RP.mode === k ? 'on' : ''}" data-rmode="${k}">${l}</button>`).join('')}</div>`;
  if (RP.mode === 'm') h += `<div class="mnav"><button class="btn sec" data-rm="-1" aria-label="السابق">›</button><b>${esc(P.label)}<br><small>${esc(gShort(P.from) + ' – ' + gShort(P.to))}</small></b><button class="btn sec" data-rm="1" aria-label="التالي">‹</button></div>`;
  else if (RP.mode === 'c') h += `<div class="grid2" style="margin:10px 0"><div><label class="f" for="rf">من</label><input type="date" id="rf" value="${esc(RP.from)}"></div><div><label class="f" for="rt">إلى</label><input type="date" id="rt" value="${esc(RP.to)}"></div></div>`;
  else h += `<p class="mut">${esc(dLong(P.from))} – ${esc(dLong(P.to))}</p>`;
  const ch = pv.total > 0 ? Math.round((a.total / pv.total - 1) * 100) : null, chb = pv.b > 0 ? Math.round((a.b / pv.b - 1) * 100) : null;
  const sg = p => p == null ? '' : (p > 0 ? '+' : '') + p + '٪';
  h += `<div class="grid2" style="margin-top:10px"><div class="stat main"><small>المصروف</small><b style="font-size:28px">${esc(fR(a.total))}</b><small>${HASRATE() ? esc(fB(a.b) + ' · ' + fU(a.b / PEG * 1)) : ''}</small></div>
    <div class="stat"><small>الدخل</small><b>${esc(fR(a.inc))}</b></div><div class="stat"><small>${a.inc - a.total < 0 ? 'العجز' : 'الفائض'}</small><b>${esc(fR(Math.abs(a.inc - a.total)))}</b></div></div>`;
  if (pv.total > 0) h += `<p class="mut">الفترة السابقة ${esc(fR(pv.total))} · بالريال ${esc(sg(ch))}${HASRATE() ? ' · بالدينار ' + esc(sg(chb)) : ''}</p>`;
  const cs = Object.entries(a.cats).sort((x, y) => y[1].r - x[1].r);
  if (cs.length) { const mx = cs[0][1].r || 1;
    h += `<h2>التصنيفات</h2><div class="list">${cs.map(([c, v]) => { const R = pv.cats[c]?.b || 0, hot = R > 0 && v.b > R * 1.25; return `<div class="row blk ${hot ? 'hot' : ''}"><div class="hd"><span>${esc(catLabel(c))}${hot ? `<span class="tag">${esc(sg(Math.round((v.b / R - 1) * 100)))}</span>` : ''}</span><span class="r">${esc(fR(v.r))}${HASRATE() ? `<small>${esc(fB(v.b))}</small>` : ''}</span></div><div class="bar"><i style="width:${v.r / mx * 100}%"></i></div></div>`; }).join('')}</div>`; }
  const its = Object.entries(a.items).sort((x, y) => y[1].r - x[1].r);
  if (its.length) h += `<h2>البنود</h2><div class="scroll"><table><thead><tr><th>البند</th><th>المجموع</th><th>المرات</th><th>الكمية</th><th>المتوسط الشهري</th></tr></thead><tbody>${its.map(([k, v]) => `<tr><td>${esc(itemLabel(k))}</td><td>${esc(fR(v.r))}${HASRATE() ? `<br><small>${esc(fB(v.b))}</small>` : ''}</td><td>${k === '__gap' ? '' : v.n}</td><td>${v.q ? esc(nf(v.q, 2) + ' ' + (S.items[k]?.unit || '')) : ''}</td><td>${av?.items[k] ? esc(fR(av.items[k])) : ''}</td></tr>`).join('')}</tbody></table></div>`;
  $('#reports').innerHTML = h;
}

/* ================= settings ================= */
function rSettings() {
  const c = CFG(), sv = savNow(), m = curMo(), nx = nextMo(m);
  const rateRows = [...RL.USD.map(r => ({...r, c: 'USD'})), ...RL.BHD.map(r => ({...r, c: 'BHD'}))].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts);
  const hm = x => `<div class="row"><span class="l">${esc(hName(x.k))}<small>${esc(WD[pd(x.s).getDay()] + ' ' + gShort(x.s))}</small></span><span class="r"><button class="btn sec" data-hoff="${esc(x.k)}" data-v="-1" aria-label="قبل" style="display:inline-flex;min-width:44px">−</button> <button class="btn sec" data-hoff="${esc(x.k)}" data-v="1" aria-label="بعد" style="display:inline-flex;min-width:44px">+</button></span></div>`;
  const cats = Object.entries(S.cats).sort((a, b) => (a[1].ord || 0) - (b[1].ord || 0)), items = Object.entries(S.items).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar'));
  $('#settings').innerHTML = `<div class="ph"></div>
   <h2>سعر الصرف</h2><div class="list">${rateRows.slice(0, 12).map(r => `<button class="row" data-rate="${esc(r.id)}"><span class="l">${r.c === 'USD' ? 'الدولار' : 'الدينار'}<small>${esc(ago(r.date))}</small></span><span class="r">${esc(fR(r.r))}</span></button>`).join('')}</div><button class="btn ghost" data-act="rate">＋ سعر</button>
   <h2>المرتب</h2><button class="row" data-act="salset"><span class="l">${c.salary ? esc(fR(c.salary, true)) : '—'}<small>${c.sday ? 'يوم ' + esc(c.sday) + ' من الشهر الهجري' : ''}</small></span><span class="r">›</span></button>
   <h2>المدخرات</h2><button class="row" data-act="savset"><span class="l">${esc(fB(sv.BHD))} · ${esc(fU(sv.USD))}<small>${esc(fR(sv.r))}</small></span><span class="r">›</span></button>
   <h2>بداية الشهر الهجري</h2><div class="list">${hm(m)}${hm(nx)}</div>
   <h2>التصنيفات</h2><div class="list">${cats.map(([id, x]) => `<button class="row" data-cat="${esc(id)}"><span>${esc(x.name)}</span><span class="r">${Object.values(S.items).filter(i => i.cat === id).length}</span></button>`).join('')}</div>
   <h2>البنود</h2><div class="list">${items.map(([id, i]) => `<button class="row" data-cap="${esc(id)}"><span class="l">${esc(i.name)}<small>${esc([catName(i.cat), REP_TXT(i.rep)].filter(Boolean).join(' · '))}</small></span><span class="r">${i.amt ? esc(fR(i.amt)) : ''}</span></button>`).join('')}</div>
   <h2>النسخ الاحتياطي</h2><p class="mut">${META.lastBackup ? esc(ago(ymd(new Date(META.lastBackup)))) : '—'}${FOLDER ? ' · ' + esc(FOLDER.name) : ''}</p>
   <div class="acts"><button class="btn" data-act="backup">نسخة احتياطية</button><button class="btn sec" data-act="restore">استعادة</button>${'showDirectoryPicker' in window ? '<button class="btn sec" data-act="pickdir">مجلد النسخ</button>' : ''}<button class="btn sec" data-act="xlsx">Excel</button></div>
   <label class="f" for="srem">التذكير كل (يوم)</label><input type="text" inputmode="numeric" id="srem" value="${esc(c.remind || 7)}">
   <h2>البداية من جديد</h2><div class="acts"><button class="btn sec" data-act="restart">أسئلة البداية</button><button class="btn pink" data-act="reset">حذف كل البيانات</button></div>
   ${INSTALL ? '<div class="acts"><button class="btn" data-act="install">تثبيت</button></div>' : ''}`;
}
function rateSheet(id) {
  const r = id ? S.rates[id] : {date: today()};
  sheet('سعر الصرف', `${amtH('ru', r.usd || '', 'الدولار', 'k')}${amtH('rb', r.bhd || '', 'الدينار', 'k')}<label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(r.date)}">`,
    async fd => { const u = readAmt(fd, 'ru'), b = readAmt(fd, 'rb'); if (!(u > 0) && !(b > 0)) return false; const o = {date: fd.get('date') || today(), ts: r.ts || Date.now()}; if (u > 0) o.usd = u; if (b > 0) o.bhd = b; return put('rates', id || uid(), o); },
    id ? () => rm('rates', id, 'حُذف') : null);
}
function salSheet() {
  const c = CFG();
  sheet('المرتب', `${amtH('amt', c.salary || '', 'المبلغ', 'm')}<label class="f" for="f-day">اليوم من الشهر الهجري</label><input type="text" inputmode="numeric" id="f-day" name="day" value="${esc(c.sday || '')}">`,
    async fd => { const a = readAmt(fd, 'amt'), d = parseInt(normDigits(fd.get('day')), 10); await setCfg({salary: a > 0 ? a : 0, sday: d >= 1 && d <= 30 ? d : c.sday}); if (a > 0) await fixSalaryTx(a); return true; });
}
// the salary already recorded for the current month follows the salary setting
async function fixSalaryTx(a) {
  const cy = cycle();
  for (const [id, x] of Object.entries(S.tx)) if (x.kind === 'i' && x.fixed && x.date >= addDays(cy.s, -7) && (x.amt !== a || x.cur !== 'IRR')) await put('tx', id, {...x, amt: a, cur: 'IRR'});
}
function savSheet() {
  const sv = savNow();
  sheet('المدخرات', `<label class="f" for="f-b">دينار</label><input class="amt" type="text" inputmode="decimal" id="f-b" name="b" value="${esc(sv.BHD ? +sv.BHD.toFixed(3) : '')}"><label class="f" for="f-u">دولار</label><input class="amt" type="text" inputmode="decimal" id="f-u" name="u" value="${esc(sv.USD ? +sv.USD.toFixed(2) : '')}">`,
    fd => setCfg({sav: {BHD: num(fd.get('b')) || 0, USD: num(fd.get('u')) || 0, date: today(), ts: Date.now()}}));
}
function catSheet(id) {
  const c = S.cats[id];
  sheet(c.name, `<label class="f" for="f-n">الاسم</label><input type="text" id="f-n" name="name" value="${esc(c.name)}">`,
    fd => { const n = (fd.get('name') || '').trim(); if (!n) return false; return put('cats', id, {...c, name: n}); },
    () => { for (const [iid, it] of Object.entries(S.items)) if (it.cat === id) put('items', iid, {...it, cat: ''}); rm('cats', id, 'حُذف'); });
}

/* ================= backup / restore / excel ================= */
let FOLDER = null;
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
async function makeBackup(withMedia) {
  const docs = await IDB.all('docs'), o = {app: 'mizan', v: 2, at: new Date().toISOString(), docs};
  if (withMedia) { const ph = await IDB.all('photos'); o.photos = {}; for (const [k, b] of Object.entries(ph)) o.photos[k] = await blobToDataURL(b); }
  return new File([JSON.stringify(o)], 'mizan-' + today() + '.json', {type: 'application/json'});
}
function backupSheet() {
  const canShare = !!(navigator.canShare && navigator.share);
  sheet('نسخة احتياطية', `${chkTogH('media', 'مع الصور والتسجيلات', true)}
   <div class="acts" style="grid-template-columns:1fr">
    ${FOLDER ? `<button type="button" class="btn" data-bk="folder">${esc(FOLDER.name)}</button>` : ''}
    ${canShare ? `<button type="button" class="btn ${FOLDER ? 'sec' : ''}" data-bk="share">مشاركة (Drive…)</button>` : ''}
    <button type="button" class="btn sec" data-bk="dl">تنزيل</button>
    <button type="button" class="btn sec" data-bk="xlsx">Excel</button>
   </div><p class="mut">${META.lastBackup ? 'آخر نسخة ' + esc(ago(ymd(new Date(META.lastBackup)))) : ''}</p>`);
}
async function doBackup(how) {
  try {
    if (how === 'xlsx') return exportX();
    const media = $('#dform input[name=media]')?.value === '1';
    const file = await makeBackup(media);
    if (how === 'folder' && FOLDER) {
      if ((await FOLDER.queryPermission?.({mode: 'readwrite'})) !== 'granted' && (await FOLDER.requestPermission?.({mode: 'readwrite'})) !== 'granted') return;
      const fh = await FOLDER.getFileHandle(file.name, {create: true}); const w = await fh.createWritable(); await w.write(file); await w.close();
    } else if (how === 'share') { if (!navigator.canShare({files: [file]})) { toast('غير مدعوم، استخدم التنزيل'); return; } await navigator.share({files: [file], title: 'ميزان'}); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }
    META.lastBackup = Date.now(); await IDB.put('meta', 'm', META); closeSheet(); toast('✓'); schedule();
  } catch (e) { if (e?.name !== 'AbortError') toast('لم تكتمل'); }
}
async function pickDir() { try { FOLDER = await window.showDirectoryPicker({id: 'mizan', mode: 'readwrite'}); await IDB.put('meta', 'dir', FOLDER); schedule(); } catch (e) {} }
$('#restoreIn').onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
  let o; try { o = JSON.parse(await f.text()); } catch (er) { toast('ملف غير صالح'); return; }
  if (o?.app !== 'mizan' || typeof o.docs !== 'object') { toast('ملف غير صالح'); return; }
  sheet('استعادة', `<p>${esc(String(o.at || '').slice(0, 10))}</p><div class="note">ستحل محل البيانات الحالية.</div>`, async () => {
    await IDB.clear('docs'); for (const [k, v] of Object.entries(o.docs)) await IDB.put('docs', k, v);
    if (o.photos) { await IDB.clear('photos'); for (const [k, u] of Object.entries(o.photos)) { try { await IDB.put('photos', k, await (await fetch(u)).blob()); } catch (er) {} } }
    await loadAll(); await migrate(); META.lastBackup = Date.now(); await IDB.put('meta', 'm', META); PH.clear(); render(); return true;
  }, null, 'استعادة');
};
function loadX() { return new Promise((res, rej) => { if (window.XLSX) return res(); const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); }); }
async function exportX() {
  try { await loadX(); } catch (e) { toast('يحتاج اتصالًا بالإنترنت'); return; }
  const x3 = v => +v.toFixed(3), first = D.start;
  const sp = spendIn(first, today()).sort((a, b) => a.date < b.date ? -1 : 1).map(e => [e.date, hShort(e.date), itemLabel(e.item || '_'), catLabel(S.items[e.item] && S.cats[S.items[e.item].cat] ? S.items[e.item].cat : e.item === '__gap' ? '__gap' : ''), Math.round(e.r), x3(bhd(e.r, e.date)), x3(usd(e.r, e.date)), e.qty || '', e.v ? 'تلقائي' : '']);
  const inc = D.inc.sort((a, b) => a.date < b.date ? -1 : 1).map(e => [e.date, hShort(e.date), e.kind === 's' ? 'من المدخرات' : e.fixed ? 'المرتب' : 'دخل', e.amt, CN[e.cur], Math.round(e.r), x3(bhd(e.r, e.date))]);
  const pr = priceKeys().flatMap(k => priceRows(k).map(x => [keyName(k), x.date, x.place, Math.round(x.r), x3(bhd(x.r, x.date)), x.unit, x.lat != null ? mapLink(x) : '']));
  const rates = [...RL.USD.map(r => [r.date, 'دولار', r.r]), ...RL.BHD.map(r => [r.date, 'دينار', r.r])].sort((a, b) => a[0] < b[0] ? -1 : 1);
  const wb = XLSX.utils.book_new(), add = (n, h, r) => { const ws = XLSX.utils.aoa_to_sheet([h, ...r]); ws['!views'] = [{RTL: true}]; XLSX.utils.book_append_sheet(wb, ws, n); };
  add('المصروفات', ['التاريخ', 'الهجري', 'البند', 'التصنيف', 'ريال', 'دينار', 'دولار', 'الكمية', ''], sp);
  add('الدخل', ['التاريخ', 'الهجري', 'النوع', 'المبلغ', 'العملة', 'ريال', 'دينار'], inc);
  add('الأسعار', ['السلعة', 'التاريخ', 'المكان', 'ريال للوحدة', 'دينار', 'الوحدة', 'الخريطة'], pr);
  add('سعر الصرف', ['التاريخ', 'العملة', 'ريال'], rates);
  XLSX.writeFile(wb, 'mizan-' + today() + '.xlsx');
}

/* ================= migration from v1 ================= */
async function migrate() {
  const c = S.cfg.main || {}; if (c.v === 2) return;
  const sch = Object.values(S.dsched).sort((a, b) => a.from < b.from ? 1 : -1)[0];
  const made = {};
  if (sch) for (const p of sch.parts || []) { const id = uid(); made[p.n] = id; await put('items', id, {name: p.n, cat: '', ak: 'f', amt: +p.a, amtDate: sch.from, rep: {t: 'every', n: 1, u: 'd'}, since: sch.from, up: +p.a >= 1e6 ? 'm' : 'k'}); }
  for (const [d, a] of Object.entries(S.dadj)) for (const [n, id] of Object.entries(made)) if (a.skip || (a.off || []).includes(n)) await put('ov', id + '~' + d, {skip: true});
  for (const id of Object.keys(S.dsched)) await rm('dsched', id); for (const id of Object.keys(S.dadj)) await rm('dadj', id);
  for (const [id, x] of Object.entries(S.tx)) if (x.kind === 'x') await put('tx', id, {kind: 's', date: x.date, amt: x.amt, cur: x.cur, ts: x.ts});
  for (const [id, it] of Object.entries(S.items)) if (it.budget != null && !it.rep && it.ak == null) { const o = {...it}; delete o.budget; await put('items', id, o); }
  const n = {...c, v: 2}; if (c.fixed > 0 && !c.salary) n.salary = c.fixed; delete n.fixed; delete n.base; if (!c.sday) n.onb = false; // v1 users answer the three start questions once
  await put('cfg', 'main', n);
}

/* ================= install & events ================= */
let INSTALL = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; schedule(); });
function act(a) {
  ({onbdone: async () => {
      const fd = new FormData(); for (const el of $$('#home input')) fd.append(el.name || el.id, el.value);
      const day = parseInt(normDigits($('#o-day').value), 10), sal = readAmt(fd, 'o-sal'), bal = readAmt(fd, 'o-bal');
      const hasBal = !!$('#f-o-bal')?.value, ts = Date.now();
      await setCfg({onb: true, v: 2, sday: day >= 1 && day <= 30 ? day : 1, salary: sal > 0 ? sal : 0});
      // this month's salary is already inside the balance: record it as received, before the balance check
      if (sal > 0 && !salaryPending()) await fixSalaryTx(sal);
      if (sal > 0 && salaryPending()) await put('tx', uid(), {kind: 'i', fixed: true, amt: sal, cur: 'IRR', date: cycle().s, ts: ts - 1});
      if (hasBal) await put('chk', uid(), {date: today(), ts, r: bal || 0});
    },
    restart: () => { setCfg({onb: false}); location.hash = '#home'; },
    reset: () => sheet('حذف كل البيانات', `<p>تُحذف كل المصروفات والأسعار والإعدادات من هذا الجهاز، ولا يمكن التراجع.</p><div class="acts"><button type="button" class="btn sec" data-act="backup">نسخة احتياطية أولًا</button></div>`, async () => { for (const st of ['docs', 'photos', 'meta']) await IDB.clear(st); location.hash = ''; location.reload(); return true; }, null, 'حذف نهائي'),
    salary: () => incSheet(null, {fixed: true, amt: CFG().salary, cur: 'IRR'}), cash: cashSheet, draw: () => incSheet(null, {kind: 's', cur: 'BHD'}), inc: () => incSheet(), gaps: gapsSheet,
    rate: () => rateSheet(), salset: salSheet, savset: savSheet, backup: backupSheet, restore: () => $('#restoreIn').click(), pickdir: pickDir, xlsx: exportX,
    install: async () => { if (!INSTALL) return; INSTALL.prompt(); await INSTALL.userChoice.catch(() => {}); INSTALL = null; schedule(); },
    pinc: () => sheet('المرتب', amtH('amt', PLAN.inc || '', 'المبلغ', 'm'), fd => { PLAN.inc = readAmt(fd, 'amt') || 0; schedule(); return true; }),
    pxinc: () => pIncSheet(),
    pmonthly: () => { PLAN.lines.push(...monthlyItems()); schedule(); },
    pclear: () => { PLAN = {mode: PLAN.mode, inc: null, incs: [], lines: [], name: ''}; schedule(); },
    psave: () => sheet('حفظ الخطة', `<label class="f" for="f-n">الاسم</label><input type="text" id="f-n" name="name" value="${esc(PLAN.name)}">`, fd => { const n = (fd.get('name') || '').trim(); if (!n) return false; PLAN.name = n; const ex = Object.entries(S.plans).find(([, p]) => p.name === n); return put('plans', ex?.[0] || uid(), {name: n, mode: PLAN.mode, inc: PLAN.inc, incs: PLAN.incs || [], lines: PLAN.lines, ts: Date.now()}); }),
  })[a]?.();
}
// the onboarding amount fields live outside the dialog: wire their chips too
document.addEventListener('input', e => { if (!dlg.contains(e.target)) { const w = e.target.closest('[data-amt]'); if (w) amtRefresh(w); } });
document.addEventListener('click', e => {
  if (!e.target.isConnected) return;
  if (dlg.contains(e.target) && !e.target.closest('[data-act],[data-ent],[data-price],[data-bk]')) return;
  const u = e.target.closest('[data-u]'); if (u && !dlg.contains(u)) { const w = u.closest('[data-amt]'); w.querySelector('input[type=hidden]').value = u.dataset.u; amtRefresh(w); return; }
  const bk = e.target.closest('[data-bk]'); if (bk) return doBackup(bk.dataset.bk);
  const tg = e.target.closest('#pmodew [data-tog]'); if (tg) { PLAN.mode = tg.dataset.tog; return schedule(); }
  const t = e.target.closest('[data-act],[data-cap],[data-due],[data-ent],[data-pkey],[data-price],[data-plan],[data-pl],[data-ple],[data-pxi],[data-pxr],[data-cat],[data-rate],[data-rm],[data-rmode],[data-hoff]'); if (!t) return;
  const d = t.dataset;
  if (d.act != null) return act(d.act);
  if (d.cap) return itemSheet(d.cap);
  if (d.due) return dueSheet(d.due);
  if (d.ent) return entrySheet(d.ent);
  if (d.pkey) return histSheet(d.pkey);
  if (d.price) return priceSheet(d.price);
  if (d.plan) { const p = S.plans[d.plan]; PLAN = {mode: p.mode || 'v', inc: p.inc ?? null, incs: [...(p.incs || [])], lines: [...p.lines], name: p.name}; return schedule(); }
  if (d.ple != null) { const l = PLAN.lines[+d.ple]; return sheet(l.n, amtH('amt', l.r, 'المبلغ', l.r >= 1e6 ? 'm' : 'k'), fd => { const a = readAmt(fd, 'amt'); if (!(a > 0)) return false; l.r = a; schedule(); return true; }); }
  if (d.pxi != null) return pIncSheet(+d.pxi);
  if (d.pxr != null) { PLAN.incs.splice(+d.pxr, 1); return schedule(); }
  if (d.pl != null) { PLAN.lines.splice(+d.pl, 1); return schedule(); }
  if (d.cat) return catSheet(d.cat);
  if (d.rate) return rateSheet(d.rate);
  if (d.rm) { const m = mo(RP.d); RP.d = (+d.rm < 0 ? prevMo(m) : nextMo(m)).s; return render(); }
  if (d.rmode) { RP.mode = d.rmode; return render(); }
  if (d.hoff) { const h = {...CFG().hoff}; h[d.hoff] = Math.max(-2, Math.min(2, (+h[d.hoff] || 0) + +d.v)); if (!h[d.hoff]) delete h[d.hoff]; return setCfg({hoff: h}); }
});
$('#topline').addEventListener('click', e => { if (e.target.closest('[data-act=backup]')) return; moneySheet(); });
document.addEventListener('change', e => {
  if (e.target.id === 'srem') { const n = Math.round(num(e.target.value)); if (n > 0) setCfg({remind: n}); }
  if (e.target.id === 'rf') { RP.from = e.target.value || RP.from; render(); }
  if (e.target.id === 'rt') { RP.to = e.target.value || RP.to; render(); }
});
function route() { const h = location.hash.slice(1); view = ['home', 'prices', 'plan', 'reports', 'settings'].includes(h) ? h : 'home'; if (dlg.open) closeSheet(); render(); scrollTo(0, 0); }
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

(async () => {
  try { await IDB.open(); await loadAll(); await migrate(); try { FOLDER = (await IDB.get('meta', 'dir')) || null; } catch (e) {} }
  catch (e) { document.body.insertAdjacentHTML('afterbegin', '<div class="note">لا يمكن الحفظ في هذا المتصفح.</div>'); }
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
