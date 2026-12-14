'use strict';
{
/* ================= basics ================= */
const PEG = 0.376; // BHD per USD (official peg), used only to derive a missing rate
const CN = {IRR:'ريال', USD:'دولار', BHD:'دينار'};
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const pd = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const num = v => { v = String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٬,\s]/g, '').replace(/[٫]/g, '.').replace(/[−–]/g, '-'); const n = parseFloat(v); return isFinite(n) ? n : NaN; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LS = {get(k, d) { try { const v = localStorage.getItem('mizan:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('mizan:' + k, JSON.stringify(v)); } catch (e) {} }};

/* ================= storage (IndexedDB) ================= */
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

const COLS = ['cfg', 'cats', 'items', 'places', 'rates', 'tx', 'prices', 'dsched', 'dadj', 'plans'];
const S = {}; COLS.forEach(c => S[c] = {});
const CFG = () => ({base: 'BHD', hoff: {}, remind: 7, ...(S.cfg.main || {})});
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
  try { await IDB.put('docs', c + '/' + id, data); touch(); askPersist(); return true; }
  catch (e) { toast('تعذّر الحفظ على الجهاز'); return false; }
}
async function del(c, id, label) {
  const old = S[c][id]; delete S[c][id]; schedule();
  try { await IDB.del('docs', c + '/' + id); touch(); toast(label || 'حُذف', old ? () => put(c, id, old) : null); }
  catch (e) { toast('تعذّر الحذف'); }
}
function setCfg(p) { return put('cfg', 'main', {...CFG(), ...p}); }
let persistAsked = false;
function askPersist() { if (persistAsked) return; persistAsked = true; try { navigator.storage?.persist?.(); } catch (e) {} }

/* ================= Hijri months (Umm al-Qura + manual offsets) ================= */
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
  let r;
  if (d < s) r = mo(addDays(rs, -1)); else if (d >= ns) r = mo(nr); else r = {k, s, e: addDays(ns, -1)};
  MO.set(d, r); return r;
}
const curMo = () => mo(today());
const prevMo = m => mo(addDays(m.s, -1));
const nextMo = m => mo(addDays(m.e, 1));
const hName = k => { const [y, m] = k.split('-').map(Number); return HM[m - 1] + ' ' + y; };
const hDay = d => daysBetween(mo(d).s, d) + 1;
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const GM = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const gShort = d => { const x = pd(d); return x.getDate() + ' ' + GM[x.getMonth()]; };
const dLong = d => { const m = mo(d); return WD[pd(d).getDay()] + ' ' + hDay(d) + ' ' + HM[+m.k.slice(5) - 1] + ' · ' + gShort(d); };
function ago(d) { const n = daysBetween(d, today()); return n <= 0 ? (n < 0 ? gShort(d) : 'اليوم') : n === 1 ? 'أمس' : n <= 10 ? 'منذ ' + n + ' أيام' : hDay(d) + ' ' + HM[+mo(d).k.slice(5) - 1]; }

/* ================= money ================= */
let RL = {USD: [], BHD: []}, NORATE = false;
function rateLists() {
  const L = {USD: [], BHD: []};
  for (const [id, r] of Object.entries(S.rates)) { if (r.usd > 0) L.USD.push({id, date: r.date, r: +r.usd, src: 'm', ts: r.ts || 0}); if (r.bhd > 0) L.BHD.push({id, date: r.date, r: +r.bhd, src: 'm', ts: r.ts || 0}); }
  for (const [id, t] of Object.entries(S.tx)) if (t.kind === 'x' && t.got > 0 && t.amt > 0 && L[t.cur]) L[t.cur].push({id, date: t.date, r: t.got / t.amt, src: 'x', ts: t.ts || 0});
  for (const c of ['USD', 'BHD']) L[c].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.ts - b.ts);
  return L;
}
function rawRate(cur, d) { const l = RL[cur]; if (!l.length) return 0; let r = null; for (const x of l) { if (x.date <= d) r = x; else break; } return (r || l[0]).r; }
function rate(cur, d) {
  if (cur === 'IRR') return 1;
  const r = rawRate(cur, d); if (r) return r;
  const o = cur === 'USD' ? rawRate('BHD', d) * PEG : rawRate('USD', d) / PEG;
  if (o) return o; NORATE = true; return 0;
}
const toR = (a, cur, d) => (+a || 0) * rate(cur, d);
const fromR = (v, cur, d) => { const r = rate(cur, d); return r ? v / r : 0; };
const BASE = () => CFG().base, OTH = () => BASE() === 'USD' ? 'BHD' : 'USD';
function val(a, cur, d) { const r = toR(a, cur, d); return {r, b: fromR(r, BASE(), d), o: fromR(r, OTH(), d)}; }
const addV = (x, y) => { x.r += y.r; x.b += y.b; x.o += y.o; return x; };
const V0 = () => ({r: 0, b: 0, o: 0});
const nf = (n, dp) => isFinite(n) ? n.toLocaleString('en-US', {maximumFractionDigits: dp, minimumFractionDigits: 0}) : '—';
function fR(v, short) {
  if (!isFinite(v)) return '—'; const a = Math.abs(v);
  if (a >= 1e9) return nf(v / 1e9, 2) + (short ? ' مليار' : ' مليار ريال');
  if (a >= 1e6) return nf(v / 1e6, a >= 1e8 ? 1 : 2) + (short ? ' مليون' : ' مليون ريال');
  if (a >= 1e3) return nf(v / 1e3, a >= 1e5 ? 0 : 1) + (short ? ' ألف' : ' ألف ريال');
  return nf(v, 0) + ' ريال';
}
const fCell = v => !isFinite(v) || !v ? '' : Math.abs(v) >= 1e6 ? nf(v / 1e6, 1) + 'م' : nf(v / 1e3, 0) + 'أ';
const monthsTxt = n => n === 1 ? 'شهر سابق' : n === 2 ? 'شهرين سابقين' : n + ' أشهر سابقة';
const fC = (v, cur) => cur === 'IRR' ? fR(v) : cur === 'USD' ? nf(v, 2) + ' $' : nf(v, 3) + ' د.ب';
const fB = v => fC(v, BASE()), fO = v => fC(v, OTH());
const subV = x => esc(fO(x.o) + ' · ' + fR(x.r));
const pct = (a, b) => b > 0 ? Math.round((a / b - 1) * 100) : null;
const sgn = p => p == null ? '' : (p > 0 ? '+' : '') + p + '٪';
const BN = () => BASE() === 'USD' ? 'الدولار' : 'الدينار';

/* ================= daily ================= */
function schedFor(d) { let b = null; for (const s of Object.values(S.dsched)) if (s.from <= d && (!b || s.from > b.from)) b = s; return b; }
function dayInfo(d) {
  const s = schedFor(d), a = S.dadj[d] || {}, off = a.off || [];
  const parts = (s?.parts || []).map(p => ({n: p.n, a: +p.a || 0, on: !a.skip && !off.includes(p.n)}));
  const t = a.skip ? 0 : parts.reduce((x, p) => x + (p.on ? p.a : 0), 0) + (+a.delta || 0);
  return {parts, adj: a, rial: Math.max(0, t), has: !!s};
}
const dayTot = () => { const s = schedFor(today()); return s ? s.parts.reduce((x, p) => x + (+p.a || 0), 0) : 0; };

/* ================= aggregation ================= */
const itemName = id => S.items[id]?.name || '';
const catOf = t => S.items[t.item]?.cat || t.cat || '_';
const catName = id => id === '_daily' ? 'المصروف اليومي' : S.cats[id]?.name || 'غير مصنّف';
const AG = new Map();
function agg(from, to) {
  const key = from + '|' + to; if (AG.has(key)) return AG.get(key);
  const r = {incF: V0(), incT: V0(), exp: V0(), daily: V0(), cats: {}, items: {}, rows: [], n: 0};
  for (const [id, t] of Object.entries(S.tx)) {
    if (t.date < from || t.date > to) continue;
    const v = val(t.amt, t.cur, t.date);
    if (t.kind === 'i') addV(t.fixed ? r.incF : r.incT, v);
    else if (t.kind === 'e') {
      addV(r.exp, v); r.n++;
      const c = catOf(t); addV(r.cats[c] || (r.cats[c] = V0()), v);
      const k = t.item || '_none'; const o = r.items[k] || (r.items[k] = {...V0(), q: 0, n: 0}); addV(o, v); o.q += +t.qty || 0; o.n++;
    }
    r.rows.push({id, ...t, v});
  }
  const end = to < today() ? to : today();
  for (let d = from; d <= end; d = addDays(d, 1)) { const i = dayInfo(d); if (i.rial) addV(r.daily, val(i.rial, 'IRR', d)); }
  if (r.daily.r > 0) r.cats._daily = {...r.daily};
  r.inc = addV(addV(V0(), r.incF), r.incT);
  r.total = addV(addV(V0(), r.exp), r.daily);
  r.has = r.n > 0 || r.daily.r > 0;
  AG.set(key, r); return r;
}
// previous Hijri months (before the given one) that have any spending, up to 6
function histMonths(m) { const out = []; let x = m; for (let i = 0; i < 12 && out.length < 6; i++) { x = prevMo(x); const a = agg(x.s, x.e); if (a.has) out.push(a); } return out; }
function avgs(m) {
  const ms = histMonths(m); if (!ms.length) return null;
  const cats = {}, items = {}, n = ms.length; let total = 0, inc = 0;
  for (const a of ms) {
    total += a.total.b; inc += a.inc.b;
    for (const [c, v] of Object.entries(a.cats)) cats[c] = (cats[c] || 0) + v.b;
    for (const [k, v] of Object.entries(a.items)) { const o = items[k] || (items[k] = {b: 0, q: 0}); o.b += v.b; o.q += v.q; }
  }
  for (const c in cats) cats[c] /= n;
  for (const k in items) { items[k].b /= n; items[k].q /= n; }
  return {n, cats, items, total: total / n, inc: inc / n};
}
function priceRows(key) {
  const rows = [];
  for (const [id, p] of Object.entries(S.prices)) {
    if (p.pending || !(p.price > 0)) continue; const k = p.item || ('n:' + p.name); if (k !== key) continue;
    const q = +p.qty || 1, v = val(p.price, 'IRR', p.date);
    rows.push({id, src: 'p', date: p.date, place: p.place || '', lat: p.lat, lng: p.lng, r: p.price / q, b: v.b / q, o: v.o / q, q, unit: p.unit || S.items[p.item]?.unit || '', photo: p.photo});
  }
  for (const [id, t] of Object.entries(S.tx)) if (t.kind === 'e' && t.item && t.item === key && t.qty > 0) {
    const v = val(t.amt, t.cur, t.date);
    rows.push({id, src: 't', date: t.date, place: t.place || '', r: v.r / t.qty, b: v.b / t.qty, o: v.o / t.qty, q: t.qty, unit: S.items[t.item]?.unit || ''});
  }
  return rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}
function priceKeys() {
  const k = new Set();
  for (const p of Object.values(S.prices)) if (!p.pending && p.price > 0) k.add(p.item || ('n:' + p.name));
  for (const t of Object.values(S.tx)) if (t.kind === 'e' && t.item && t.qty > 0) k.add(t.item);
  return [...k];
}
const keyName = k => k.startsWith('n:') ? k.slice(2) : itemName(k) || 'سلعة محذوفة';
// last unit price, converted at TODAY's rate from its stable-currency value
function lastUnitBase(item) { const r = priceRows(item); return r.length ? r[r.length - 1].b : 0; }
const budgetSum = () => Object.values(S.cats).reduce((s, c) => s + (+c.budget || 0), 0) + Object.values(S.items).filter(i => !S.cats[i.cat]?.budget).reduce((s, i) => s + (+i.budget || 0), 0);

/* ================= UI plumbing ================= */
let view = 'home', DMd = today(), RP = {mode: 'm', d: today(), from: addDays(today(), -29), to: today()};
const dlg = $('#dlg'); let onSave = null, onDel = null, saving = false;
function toast(msg, undo) {
  if (dlg.open && !undo) { const m = $('#dmsg'); m.textContent = msg; m.hidden = false; return; }
  const t = $('#toast'); t.firstElementChild.textContent = msg; const b = t.lastElementChild;
  b.textContent = undo ? 'تراجع' : ''; b.style.display = undo ? '' : 'none'; b.onclick = () => { t.style.display = 'none'; undo && undo(); };
  t.style.display = 'flex'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', undo ? 6000 : 3000);
}
let rq = 0; function schedule() { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; render(); }); }
function render() {
  AG.clear(); MO.clear(); NORATE = false; RL = rateLists();
  $$('.view').forEach(v => v.hidden = v.id !== 'v-' + view);
  $$('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
  ({home: rHome, daily: rDaily, prices: rPrices, plans: rPlans, reports: rReports, settings: rSettings}[view] || rHome)();
  fillPhotos();
}
const PH = new Map();
async function fillPhotos() {
  for (const img of $$('img[data-ph]')) {
    if (img.src) continue; const id = img.dataset.ph; let u = PH.get(id);
    if (!u) { try { const b = await IDB.get('photos', id); if (!b) continue; u = URL.createObjectURL(b); PH.set(id, u); } catch (e) { continue; } }
    img.src = u;
  }
}

/* ================= views ================= */
function rateAge() { const l = [...RL.USD, ...RL.BHD].sort((a, b) => a.date < b.date ? -1 : 1); return l.length ? l[l.length - 1].date : null; }
function rHome() {
  const m = curMo(), a = agg(m.s, m.e), cfg = CFG();
  const rem = addV(addV(V0(), a.inc), {r: -a.total.r, b: -a.total.b, o: -a.total.o});
  const last = rateAge();
  const rU = rate('USD', today()), rB = rate('BHD', today());
  $('#hero').innerHTML = `<small>${esc(hName(m.k))} · اليوم ${hDay(today())} من ${daysBetween(m.s, m.e) + 1} · المصروف الفعلي</small>
   <div class="big">${esc(fB(a.total.b))}</div><small>${subV(a.total)}</small>
   <div class="kpis"><div class="kpi"><small>الدخل</small><b>${esc(fB(a.inc.b))}</b></div><div class="kpi"><small>منه اليومي</small><b>${esc(fB(a.daily.b))}</b></div><div class="kpi"><small>${rem.b < 0 ? 'العجز' : 'المتبقي'}</small><b>${esc(fB(Math.abs(rem.b)))}</b></div></div>
   ${last ? `<button class="pill" data-act="rate"><span><small>سعر الصرف · ${esc(ago(last))}</small><br><b>دولار ${esc(fR(rU, 1))} · دينار ${esc(fR(rB, 1))}</b></span><span>تحديث</span></button>`
          : `<button class="pill warn" data-act="rate"><span><b>سجّل سعر الصرف أولًا</b><br><small>ليُحسب الريال بالدينار والدولار</small></span><span>إضافة</span></button>`}`;
  // notes: fixed income, backup reminder
  let n = '';
  if (cfg.fixed > 0 && !Object.values(S.tx).some(t => t.kind === 'i' && t.fixed && t.date >= m.s && t.date <= m.e))
    n += `<div class="ok"><b>لم يُسجَّل الدخل الثابت لهذا الشهر</b><br><small>${esc(fR(cfg.fixed))}</small><div class="acts" style="margin:8px 0 0"><button class="btn" data-act="fixedinc">استلمته اليوم</button></div></div>`;
  const hasData = Object.keys(S.tx).length || Object.keys(S.prices).length;
  const days = (Date.now() - (META.lastBackup || 0)) / 864e5;
  if (hasData && META.lastChange > (META.lastBackup || 0) && days >= (cfg.remind || 7))
    n += `<div class="note"><b>${META.lastBackup ? 'آخر نسخة احتياطية قبل ' + Math.floor(days) + ' يومًا' : 'لم تحفظ نسخة احتياطية بعد'}</b><br>بياناتك على هذا الجهاز فقط. احفظ نسخة في مجلد سحابي.<div><button class="btn" data-act="backup">نسخة احتياطية الآن</button></div></div>`;
  $('#notes').innerHTML = n;
  const items = Object.entries(S.items), cats = Object.entries(S.cats).sort((x, y) => (x[1].ord || 0) - (y[1].ord || 0));
  let h = '';
  if (!items.length) h = `<div class="empty">أضف بنودك، مثل اللحم أو الخضروات أو المواصلات، لتسجّلها بلمسة.<br><button class="btn" data-act="item">إضافة بند</button></div>`;
  else {
    const groups = [...cats.map(([id, c]) => [id, c.name]), ['_', 'بدون تصنيف']];
    for (const [cid, cn] of groups) {
      const its = items.filter(([, i]) => (S.cats[i.cat] ? i.cat : '_') === cid); if (!its.length) continue;
      h += `<div class="cat-t">${esc(cn)}</div><div class="chips">${its.sort((x, y) => x[1].name.localeCompare(y[1].name, 'ar')).map(([id, i]) => `<button class="chip" data-exp="${esc(id)}">${esc(i.name)}</button>`).join('')}</div>`;
    }
    h += `<div class="chips" style="margin-top:10px"><button class="chip" data-exp="">مصروف آخر</button><button class="chip add" data-act="item">+ بند</button></div>`;
  }
  $('#itemchips').innerHTML = h;
  const rows = Object.entries(S.tx).map(([id, t]) => ({id, ...t})).sort((x, y) => x.date < y.date ? 1 : x.date > y.date ? -1 : (y.ts || 0) - (x.ts || 0)).slice(0, 15);
  const td = dayInfo(today());
  let rh = td.has ? `<button class="row" data-day="${today()}"><span class="l">المصروف اليومي<small>اليوم${td.adj.skip ? ' · مستثنى' : ''}</small></span><span class="r">${esc(fR(td.rial))}<small>${esc(fB(val(td.rial, 'IRR', today()).b))}</small></span></button>` : '';
  rh += rows.map(txRow).join('');
  $('#recent').innerHTML = rh ? `<div class="list">${rh}</div>` : '<div class="empty">لا عمليات بعد.</div>';
}
function txLabel(t) { return t.kind === 'i' ? (t.fixed ? 'الدخل الثابت' : 'دخل إضافي') + (t.note ? ' · ' + t.note : '') : t.kind === 'x' ? 'تصريف ' + fC(t.amt, t.cur) : (itemName(t.item) || t.note || 'مصروف'); }
function txRow(t) {
  const v = t.v || val(t.amt, t.cur, t.date);
  const right = t.kind === 'x' ? `${esc(fR(t.got))}<small>${t.cur === 'USD' ? 'الدولار' : 'الدينار'} = ${esc(fR(t.got / t.amt))}</small>`
    : `${t.kind === 'i' ? '+' : ''}${esc(fC(t.amt, t.cur))}<small>${esc(t.cur === BASE() ? fO(v.o) : fB(v.b))}</small>`;
  const q = t.qty > 0 ? ` · ${nf(t.qty, 2)} ${S.items[t.item]?.unit || ''}` : '';
  return `<button class="row" data-tx="${esc(t.id)}"><span class="l">${esc(txLabel(t))}<small>${esc(ago(t.date) + q + (t.place ? ' · ' + t.place : ''))}</small></span><span class="r">${right}</span></button>`;
}

function rDaily() {
  const s = schedFor(today()), scheds = Object.entries(S.dsched).sort((a, b) => a[1].from < b[1].from ? 1 : -1);
  let h = '';
  if (!scheds.length) { $('#daily').innerHTML = `<div class="empty">أدخل تقديرك للمصروف اليومي المتكرر، كالظهر والليل، ويُحتسب تلقائيًا كل يوم.<br><button class="btn" data-act="sched">إدخال المصروف اليومي</button></div>`; return; }
  const tot = s ? s.parts.reduce((x, p) => x + (+p.a || 0), 0) : 0;
  const now = val(tot, 'IRR', today()), then = s ? val(tot, 'IRR', s.from) : now;
  const drop = s && then.b > 0 ? pct(now.b, then.b) : null;
  h += `<div class="card"><small>التقدير الحالي${s ? ' منذ ' + esc(dLong(s.from)) : ''}</small>
    ${s ? s.parts.map(p => `<div class="row" style="min-height:40px"><span>${esc(p.n)}</span><span class="r">${esc(fR(+p.a))}</span></div>`).join('') : '<p class="mut">يبدأ التقدير في ' + esc(scheds[scheds.length - 1][1].from) + '</p>'}
    <div class="row" style="border:0"><b>في اليوم</b><span class="r"><b>${esc(fR(tot))}</b><small>${esc(fB(now.b))}</small></span></div>
    ${drop != null && drop <= -10 ? `<div class="note">انخفضت قيمة تقديرك ${-drop}٪ بـ${BN()} منذ أن حددته، بسبب انخفاض الريال.<br><button type="button" class="btn ghost" data-act="schedadj">حدّثه بنسبة الانخفاض</button></div>` : ''}
    <div class="acts" style="margin-bottom:0"><button class="btn sec" data-act="sched">تغيير التقدير من تاريخ</button><button class="btn sec" data-act="skiprange">استثناء فترة</button></div></div>`;
  const m = mo(DMd), a = agg(m.s, m.e);
  h += `<div class="mnav"><button class="btn sec" data-dm="-1" aria-label="الشهر السابق">›</button><b>${esc(hName(m.k))}</b><button class="btn sec" data-dm="1" aria-label="الشهر التالي">‹</button></div>
    <p style="margin:4px 0 10px">مجموع اليومي في الشهر: <b>${esc(fR(a.daily.r))}</b> · <b>${esc(fB(a.daily.b))}</b><br><small>يُحتسب حتى اليوم. المس يومًا لاستثنائه أو تعديله.</small></p>`;
  let c = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'].map(x => `<div class="h">${x}</div>`).join('');
  const off = (pd(m.s).getDay() + 1) % 7; for (let i = 0; i < off; i++) c += '<div></div>';
  const t = today();
  for (let d = m.s; d <= m.e; d = addDays(d, 1)) {
    const i = dayInfo(d);
    const cls = [i.adj.skip ? 'skip' : '', (!i.adj.skip && (i.adj.off?.length || i.adj.delta)) ? 'adj' : '', d > t ? 'fut' : '', d === t ? 'tod' : ''].join(' ');
    c += `<button class="${cls}" data-day="${d}" aria-label="${esc(dLong(d))}"><span>${hDay(d)}</span><small>${esc(gShort(d).replace(/ .*/, '') + '/' + (pd(d).getMonth() + 1))}</small><small>${i.has ? (i.adj.skip ? '—' : esc(fCell(i.rial))) : ''}</small></button>`;
  }
  h += `<div class="cal">${c}</div><p class="mut">الرقم الكبير يوم الشهر الهجري، وتحته التاريخ الميلادي.</p>`;
  if (scheds.length > 1) h += `<h2>سجل التقديرات</h2><div class="list">${scheds.map(([id, x]) => `<button class="row" data-sched="${esc(id)}"><span>من ${esc(dLong(x.from))}</span><span class="r">${esc(fR(x.parts.reduce((s, p) => s + (+p.a || 0), 0)))}</span></button>`).join('')}</div>`;
  $('#daily').innerHTML = h;
}

function rPrices() {
  const pend = Object.entries(S.prices).filter(([, p]) => p.pending).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  $('#pending').innerHTML = pend.length ? `<h2>بانتظار الكتابة (${pend.length})</h2><div class="thumbs">${pend.map(([id, p]) => `<button data-price="${esc(id)}">${p.photo ? `<img alt="" data-ph="${esc(p.photo)}">` : ''}<span>${esc(p.place || ago(p.date))}</span></button>`).join('')}</div>` : '';
  const q = $('#psearch').value.trim();
  const keys = priceKeys().filter(k => !q || keyName(k).includes(q));
  if (!keys.length) { $('#plist').innerHTML = `<div class="empty">${q ? 'لا نتائج.' : 'سجّل سعر سلعة بالكتابة أو بالتصوير. وأي مصروف تكتب معه الكمية يُضاف سعره هنا تلقائيًا.'}</div>`; return; }
  const rows = keys.map(k => { const r = priceRows(k); return {k, r, last: r[r.length - 1], first: r[0]}; }).sort((a, b) => a.last.date < b.last.date ? 1 : -1);
  $('#plist').innerHTML = `<div class="list">${rows.map(({k, r, last, first}) => {
    const pr = pct(last.r, first.r), pb = pct(last.b, first.b);
    return `<button class="row" data-pkey="${esc(k)}"><span class="l">${esc(keyName(k))}<small>${r.length} سعر · آخره ${esc(ago(last.date))}${last.place ? ' · ' + esc(last.place) : ''}${r.length > 1 ? ` · بالريال ${esc(sgn(pr))} · بـ${BN()} ${esc(sgn(pb))}` : ''}</small></span><span class="r">${esc(fR(last.r))}${last.unit ? ' / ' + esc(last.unit) : ''}<small>${esc(fB(last.b))}</small></span></button>`;
  }).join('')}</div>`;
}

function planCost(p) {
  const t = today(); let b = 0, miss = 0;
  const lines = (p.lines || []).map(l => {
    let c = 0;
    if (l.t === 'd') c = val((+l.per || 0) * (+l.days || 0), 'IRR', t).b;
    else if (l.t === 'i') { const u = lastUnitBase(l.item); if (!u && l.item) miss++; c = u * (+l.q || 0); }
    else if (l.t === 'm') { const av = AVG()?.items[l.item]; if (!av && l.item) miss++; c = av ? av.b : 0; }
    else c = val(+l.amt || 0, l.cur || 'IRR', t).b;
    b += c; return {...l, c};
  });
  return {b, lines, inc: val(+p.inc || 0, p.icur || 'IRR', t).b, miss};
}
let AVGc = null; const AVG = () => AVGc === null ? (AVGc = avgs(curMo()) || false) || null : AVGc || null;
function rPlans() {
  AVGc = null;
  const ps = Object.entries(S.plans).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  if (!ps.length) { $('#plans').innerHTML = '<div class="empty">لا خطط بعد.</div>'; return; }
  const bs = budgetSum(); const cs = ps.map(([id, p]) => ({id, p, ...planCost(p)})); const mx = Math.max(...cs.map(c => Math.max(c.b, c.inc)), 1e-9);
  const t = today(), sub = b => esc(fO(fromR(toR(b, BASE(), t), OTH(), t)) + ' · ' + fR(toR(b, BASE(), t)));
  $('#plans').innerHTML = cs.map(c => { const rem = c.inc - c.b; return `<button class="card row blk" data-plan="${esc(c.id)}">
    <div class="hd"><b style="font-size:18px">${esc(c.p.name || 'خطة')}</b><span class="r"><b>${esc(fB(c.b))}</b><small>${sub(c.b)}</small></span></div>
    <div class="bar ${c.inc && c.b > c.inc ? 'over' : ''}"><i style="width:${Math.min(100, c.b / mx * 100)}%"></i></div>
    ${c.inc ? `<div class="bar" style="height:4px"><i style="width:${Math.min(100, c.inc / mx * 100)}%;background:var(--ink)"></i></div>` : ''}
    <small class="blk" style="margin-top:6px">${c.inc ? `الدخل ${esc(fB(c.inc))} · ${rem < 0 ? 'عجز' : 'يتبقى'} ${esc(fB(Math.abs(rem)))}` : 'بلا دخل محدد'}${bs ? ` · ميزانياتك ${esc(fB(bs))}${c.b > bs ? ' (تتجاوزها)' : ''}` : ''}${c.miss ? ` · ${c.miss} بند بلا سعر` : ''}</small></button>`; }).join('')
   + (cs.length > 1 ? '<p class="mut">الشريط الأخضر مجموع الخطة، والأسود الدخل، بمقياس واحد لكل الخطط.</p>' : '');
}

function period() {
  const t = today();
  if (RP.mode === 'm') { const m = mo(RP.d); return {from: m.s, to: m.e, label: hName(m.k), month: m, prev: (() => { const p = prevMo(m); return {from: p.s, to: p.e}; })()}; }
  let from, to = t, label;
  if (RP.mode === 'd30') { from = addDays(t, -29); label = 'آخر 30 يومًا'; }
  else if (RP.mode === 'm3') { const c = curMo(); from = prevMo(prevMo(c)).s; to = c.e; label = 'آخر 3 أشهر'; }
  else if (RP.mode === 'y') { let m = curMo(); while (!m.k.endsWith('-01')) m = prevMo(m); from = m.s; label = 'سنة ' + m.k.slice(0, 4); }
  else { from = RP.from <= RP.to ? RP.from : RP.to; to = RP.from <= RP.to ? RP.to : RP.from; label = 'فترة مخصصة'; }
  const len = daysBetween(from, to) + 1;
  return {from, to, label, prev: {from: addDays(from, -len), to: addDays(from, -1)}};
}
function rReports() {
  AVGc = null;
  const P = period(), a = agg(P.from, P.to), pv = agg(P.prev.from, P.prev.to), av = P.month ? avgs(P.month) : null;
  const modes = [['m', 'شهر هجري'], ['d30', 'آخر 30 يومًا'], ['m3', 'آخر 3 أشهر'], ['y', 'هذه السنة'], ['c', 'فترة مخصصة']];
  let h = `<div class="chips">${modes.map(([k, l]) => `<button class="chip sm ${RP.mode === k ? 'on' : ''}" data-rmode="${k}">${l}</button>`).join('')}</div>`;
  if (RP.mode === 'm') h += `<div class="mnav"><button class="btn sec" data-rm="-1" aria-label="الشهر السابق">›</button><b>${esc(P.label)}<br><small>${esc(gShort(P.from) + ' – ' + gShort(P.to))}</small></b><button class="btn sec" data-rm="1" aria-label="الشهر التالي">‹</button></div>`;
  else if (RP.mode === 'c') h += `<div class="grid2" style="margin:10px 0"><div><label class="f" for="rf">من</label><input type="date" id="rf" value="${esc(RP.from)}"></div><div><label class="f" for="rt">إلى</label><input type="date" id="rt" value="${esc(RP.to)}"></div></div>`;
  else h += `<p class="mut">${esc(P.label)}: من ${esc(dLong(P.from))} إلى ${esc(dLong(P.to))}</p>`;
  const rem = a.inc.b - a.total.b, ch = pct(a.total.b, pv.total.b);
  const ongoing = P.to >= today();
  h += `<div class="grid2" style="margin-top:10px"><div class="stat main"><small>المصروف الفعلي${ongoing ? ' حتى اليوم' : ''}</small><b style="font-size:28px">${esc(fB(a.total.b))}</b><small>${subV(a.total)}</small></div>
    <div class="stat"><small>المسجّل</small><b>${esc(fB(a.exp.b))}</b></div><div class="stat"><small>اليومي</small><b>${esc(fB(a.daily.b))}</b></div>
    <div class="stat"><small>الدخل الثابت</small><b>${esc(fB(a.incF.b))}</b></div><div class="stat"><small>الإضافات</small><b>${esc(fB(a.incT.b))}</b></div>
    <div class="stat"><small>مجموع الدخل</small><b>${esc(fB(a.inc.b))}</b></div><div class="stat"><small>${rem < 0 ? 'العجز' : 'الفائض'}</small><b>${esc(fB(Math.abs(rem)))}</b></div></div>`;
  if (pv.has) h += `<p class="mut">الفترة السابقة المماثلة: ${esc(fB(pv.total.b))}${ch != null ? ' · التغيّر ' + esc(sgn(ch)) : ''}${ongoing ? ' (هذه الفترة لم تنتهِ بعد)' : ''}</p>`;
  if (av) h += `<p class="mut">متوسط ${monthsTxt(av.n)}: ${esc(fB(av.total))}</p>`;
  // categories
  const ref = c => av ? av.cats[c] || 0 : pv.cats[c]?.b || 0, refL = av ? 'المتوسط' : 'السابقة';
  const cs = Object.entries(a.cats).sort((x, y) => y[1].b - x[1].b);
  if (cs.length) {
    const mx = cs[0][1].b || 1;
    h += `<h2>حسب التصنيف</h2><div class="list">${cs.map(([c, v]) => { const R = ref(c), p = pct(v.b, R), hot = R > 0 && v.b > R * 1.25;
      return `<div class="row blk ${hot ? 'hot' : ''}"><div class="hd"><span>${esc(catName(c))}${hot ? `<span class="tag">${esc(sgn(p))} عن ${refL === 'المتوسط' ? 'المعتاد' : 'السابقة'}</span>` : ''}</span><span class="r">${esc(fB(v.b))}</span></div><div class="bar"><i style="width:${v.b / mx * 100}%"></i></div><small>${R ? refL + ' ' + esc(fB(R)) : 'لا مقارنة سابقة'}</small></div>`; }).join('')}</div>`;
  }
  // items
  const its = Object.entries(a.items).filter(([k]) => k !== '_none').sort((x, y) => y[1].b - x[1].b);
  if (its.length) {
    const A = avgs(curMo());
    h += `<h2>حسب البند</h2><div class="scroll"><table><thead><tr><th>البند</th><th>المجموع</th><th>الكمية</th><th>المرات</th><th>المتوسط الشهري</th></tr></thead><tbody>${its.map(([k, v]) => `<tr><td>${esc(itemName(k))}</td><td>${esc(fB(v.b))}<br><small>${esc(fR(v.r))}</small></td><td>${v.q ? esc(nf(v.q, 2) + ' ' + (S.items[k]?.unit || '')) : ''}</td><td>${v.n}</td><td>${A?.items[k] ? esc(fB(A.items[k].b)) : '—'}</td></tr>`).join('')}</tbody></table></div><p class="mut">المتوسط الشهري من الأشهر الهجرية السابقة، وتستخدمه الخطط.</p>`;
  }
  // budgets (monthly)
  if (P.month) {
    const cb = Object.entries(S.cats).filter(([, c]) => +c.budget > 0), ib = Object.entries(S.items).filter(([, i]) => +i.budget > 0);
    if (cb.length || ib.length) {
      h += '<h2>الميزانيات</h2><div class="list">';
      h += cb.map(([id, c]) => { const B = +c.budget, u = a.cats[id]?.b || 0; return `<div class="row blk"><div class="hd"><span>${esc(c.name)}</span><span class="r">${esc(fB(u))} من ${esc(fB(B))}</span></div><div class="bar ${u > B ? 'over' : ''}"><i style="width:${Math.min(100, u / B * 100)}%"></i></div><small>${u > B ? 'تجاوزت بـ ' + esc(fB(u - B)) : 'بقي ' + esc(fB(B - u))}</small></div>`; }).join('');
      h += ib.map(([id, i]) => { const B = +i.budget, o = a.items[id] || {b: 0, q: 0}, up = lastUnitBase(id), un = i.unit || 'وحدة';
        const line = up ? `الميزانية تكفي <b>${nf(B / up, 1)} ${esc(un)}</b> بآخر سعر (${esc(fB(up))} لكل ${esc(un)}). اشتريت ${nf(o.q, 1)}، و${o.b >= B ? 'انتهت الميزانية' : 'بقي منها <b>' + nf((B - o.b) / up, 1) + ' ' + esc(un) + '</b>'}.` : 'سجّل شراءً واحدًا مع الكمية ليُحسب كم تكفي الميزانية.';
        return `<div class="row blk"><div class="hd"><span>${esc(i.name)}</span><span class="r">${esc(fB(o.b))} من ${esc(fB(B))}</span></div><div class="bar ${o.b > B ? 'over' : ''}"><i style="width:${Math.min(100, o.b / B * 100)}%"></i></div><small class="blk">${line}</small></div>`; }).join('');
      h += '</div>';
    }
  }
  const rows = a.rows.sort((x, y) => x.date < y.date ? 1 : x.date > y.date ? -1 : (y.ts || 0) - (x.ts || 0));
  h += `<h2>السجل</h2>`;
  if (!rows.length) h += '<div class="empty">لا عمليات مسجّلة في هذه الفترة.</div>';
  else { let ld = ''; h += '<div class="list">' + rows.map(r => { let x = ''; if (r.date !== ld) { ld = r.date; x = `<div class="dhead">${esc(dLong(r.date))}</div>`; } return x + txRow(r); }).join('') + '</div>'; }
  if (NORATE) h = `<div class="note">لا يوجد سعر صرف مسجّل، فلا يمكن تحويل الريال.</div>` + h;
  $('#reports').innerHTML = h;
}

function rSettings() {
  const cfg = CFG();
  const cats = Object.entries(S.cats).sort((a, b) => (a[1].ord || 0) - (b[1].ord || 0)), items = Object.entries(S.items).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar')), places = Object.entries(S.places).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar'));
  const m = curMo(), nx = nextMo(m);
  const seg = (n, opts, v) => `<div class="seg">${opts.map(([k, l]) => `<label><input type="radio" name="${n}" value="${k}" ${v === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  const rateRows = [...RL.USD.map(r => ({...r, c: 'USD'})), ...RL.BHD.map(r => ({...r, c: 'BHD'}))].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.ts - a.ts);
  const hm = x => `<div class="row"><span class="l">${esc(hName(x.k))}<small>يبدأ ${esc(WD[pd(x.s).getDay()] + ' ' + gShort(x.s))}${hoff(x.k) ? ' (معدّل ' + (hoff(x.k) > 0 ? '+' : '') + hoff(x.k) + ')' : ''}</small></span><span class="r"><button class="btn sec" data-hoff="${esc(x.k)}" data-v="-1" aria-label="قدّم يومًا" style="display:inline-flex;min-width:44px">−</button> <button class="btn sec" data-hoff="${esc(x.k)}" data-v="1" aria-label="أخّر يومًا" style="display:inline-flex;min-width:44px">+</button></span></div>`;
  let h = `<label class="f">العملة المرجعية للمجاميع والميزانيات</label>${seg('sbase', [['BHD', 'الدينار البحريني'], ['USD', 'الدولار']], cfg.base)}
   <h2>الدخل الثابت</h2><button class="row" data-act="fixedset"><span class="l">المبلغ الشهري<small>يظهر في الرئيسية زر لتسجيله حين يصل</small></span><span class="r">${cfg.fixed > 0 ? esc(fR(cfg.fixed)) : 'غير محدد'}</span></button>
   <h2>بداية الشهر الهجري</h2><p class="mut" style="margin:0">حسب تقويم أم القرى. عدّل بداية الشهر يومًا إن اختلفت رؤية الهلال.</p><div class="list">${hm(m)}${hm(nx)}</div>
   <h2>التصنيفات</h2><div class="list">${cats.map(([id, c]) => `<button class="row" data-cat="${esc(id)}"><span>${esc(c.name)}</span><span class="r">${+c.budget ? 'ميزانية ' + esc(fB(+c.budget)) : '<small>بلا ميزانية</small>'}</span></button>`).join('')}</div><button class="btn ghost" data-act="cat">+ تصنيف</button>
   <h2>البنود</h2><div class="list">${items.map(([id, i]) => `<button class="row" data-item="${esc(id)}"><span class="l">${esc(i.name)}<small>${esc(catName(S.cats[i.cat] ? i.cat : '_'))}${i.unit ? ' · بالـ' + esc(i.unit) : ''}</small></span><span class="r">${+i.budget ? 'ميزانية ' + esc(fB(+i.budget)) : ''}</span></button>`).join('')}</div><button class="btn ghost" data-act="item">+ بند</button>
   <h2>الأماكن</h2><div class="list">${places.map(([id, p]) => `<button class="row" data-place="${esc(id)}"><span>${esc(p.name)}</span></button>`).join('')}</div><button class="btn ghost" data-act="place">+ مكان</button>
   <h2>أسعار الصرف</h2><p class="mut" style="margin:0">سعر الدولار وسعر الدينار كلٌّ على حدة، كما في السوق. والتصريف يسجّل السعر تلقائيًا.</p>
   <div class="list">${rateRows.slice(0, 40).map(r => `<button class="row" ${r.src === 'm' ? `data-rate="${esc(r.id)}"` : `data-tx="${esc(r.id)}"`}><span class="l">${r.c === 'USD' ? 'الدولار' : 'الدينار'}<small>${esc(ago(r.date))} · ${r.src === 'x' ? 'من تصريف' : 'يدوي'}</small></span><span class="r">${esc(fR(r.r))}</span></button>`).join('')}</div><button class="btn ghost" data-act="rate">+ سعر صرف</button>
   <h2>النسخ الاحتياطي</h2>
   <div class="ok">${META.lastBackup ? 'آخر نسخة: ' + esc(ago(ymd(new Date(META.lastBackup)))) : 'لم تُحفظ نسخة بعد.'}${FOLDER ? '<br><small>مجلد النسخ: ' + esc(FOLDER.name) + '</small>' : ''}</div>
   <div class="acts"><button class="btn" data-act="backup">نسخة احتياطية وتصدير</button><button class="btn sec" data-act="restore">استعادة من ملف</button>${'showDirectoryPicker' in window ? '<button class="btn sec" data-act="pickdir">اختيار مجلد النسخ</button>' : ''}</div>
   <label class="f" for="srem">التذكير بالنسخ كل (أيام)</label><input type="text" inputmode="numeric" id="srem" value="${esc(cfg.remind || 7)}">
   ${INSTALL ? '<h2>التثبيت</h2><div class="acts"><button class="btn" data-act="install">تثبيت ميزان على الشاشة الرئيسية</button></div>' : ''}
   <p class="mut">ميزان يعمل دون إنترنت، وكل بياناتك وصورك محفوظة في هذا المتصفح على هذا الجهاز فقط. إن حذفت بيانات المتصفح ضاعت، فاحفظ نسخة احتياطية بانتظام.</p>`;
  $('#settings').innerHTML = h;
}

/* ================= sheets ================= */
function sheet(title, body, save, delFn, saveLabel) {
  $('#dtitle').textContent = title; $('#dmsg').hidden = true; $('#dbody').innerHTML = body; onSave = save; onDel = delFn;
  $('#dfoot').innerHTML = (delFn ? '<button type="button" class="btn pink" id="ddel" style="flex:0 0 auto">حذف</button>' : '') + (save ? `<button class="btn" type="button" id="dsave">${saveLabel || 'حفظ'}</button>` : '<button type="button" class="btn sec" id="dok">إغلاق</button>');
  if (!dlg.open) dlg.showModal();
  $('#dbody').scrollTop = 0;
  livePrev(); fillPhotos();
}
function closeSheet() { if (dlg.open) dlg.close(); onSave = onDel = null; }
async function doSave() { if (!onSave || saving) return; saving = true; const b = $('#dsave'); if (b) b.disabled = true; try { const ok = await onSave(new FormData($('#dform'))); if (ok !== false) closeSheet(); } catch (e) { console.error(e); toast('تعذّر الحفظ'); } finally { saving = false; if (b) b.disabled = false; } }
$('#dclose').onclick = closeSheet;
dlg.addEventListener('close', () => { onSave = onDel = null; });
dlg.addEventListener('click', e => {
  const id = e.target.id;
  if (e.target === dlg || id === 'dok') return closeSheet();
  if (id === 'dsave') return doSave();
  if (id === 'ddel' && onDel) { const f = onDel; closeSheet(); return f(); }
  const sp = e.target.closest('[data-setplace]'); if (sp) { $('#f-place').value = sp.dataset.setplace; return; }
  const rl = e.target.closest('[data-rmline]'); if (rl) { rl.closest('.line').remove(); livePrev(); return; }
  const al = e.target.closest('[data-addline]'); if (al) { $('#lines').insertAdjacentHTML('beforeend', lineH({t: al.dataset.addline})); livePrev(); }
});
$('#dform').addEventListener('submit', e => { e.preventDefault(); doSave(); });
$('#dform').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); doSave(); } });
$('#dform').addEventListener('input', livePrev); $('#dform').addEventListener('change', livePrev);

const segH = (n, opts, v) => `<div class="seg">${opts.map(([k, l]) => `<label><input type="radio" name="${n}" value="${k}" ${v === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
const curOpts = list => list.map(k => [k, CN[k]]);
const pickUnit = (a, def) => a > 0 ? (a >= 1e6 ? 'm' : 'k') : (def || 'k');
const shownAmt = (a, cur, u) => a === '' || a == null || !(+a) ? '' : cur === 'IRR' ? String(+(a / (u === 'm' ? 1e6 : 1e3)).toFixed(4)) : String(+a);
// amount field: number + (ألف/مليون for rial) + optional currency choice
function amtH(name, a, cur, opts, label, unitDef) {
  const u = pickUnit(+a, unitDef);
  return `<label class="f" for="f-${name}">${label || 'المبلغ'}</label><input class="amt" id="f-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" value="${esc(shownAmt(a, cur, u))}" placeholder="0">
   <div class="useg" data-for="${name}" ${cur !== 'IRR' ? 'hidden' : ''}>${segH(name + '_u', [['k', 'ألف ريال'], ['m', 'مليون ريال']], u)}</div>
   ${opts.length > 1 ? segH(name + '_c', curOpts(opts), cur) : `<input type="hidden" name="${name}_c" value="${cur}">`}`;
}
function readAmt(fd, name) { const cur = fd.get(name + '_c') || 'IRR'; let a = num(fd.get(name)); if (cur === 'IRR') a *= fd.get(name + '_u') === 'm' ? 1e6 : 1e3; return {a, cur, u: fd.get(name + '_u') || 'k'}; }
function livePrev() {
  const f = $('#dform'); if (!dlg.open) return; const fd = new FormData(f);
  $$('.useg', f).forEach(x => { x.hidden = (fd.get(x.dataset.for + '_c') || 'IRR') !== 'IRR'; });
  const p = $('[data-prev]', f); if (!p) return; const kind = p.dataset.prev, d = fd.get('date') || today();
  if (kind === 'amt') {
    const {a, cur} = readAmt(fd, 'amt'); if (!(a > 0)) { p.innerHTML = '<small>اكتب المبلغ لترى ما يعادله</small>'; return; }
    const v = val(a, cur, d), q = num(fd.get('qty'));
    p.innerHTML = `<b>${esc(fB(v.b))}</b> · ${subV(v)}${q > 0 ? `<br><small>للوحدة: ${esc(fB(v.b / q))} · ${esc(fR(v.r / q))}</small>` : ''}${NORATE ? '<br><small>لا يوجد سعر صرف مسجّل</small>' : ''}`;
  }
  if (kind === 'x') { const {a, cur} = readAmt(fd, 'amt'); const g = readAmt(fd, 'got').a; p.innerHTML = a > 0 && g > 0 ? `السعر: <b>${cur === 'USD' ? 'الدولار' : 'الدينار'} = ${esc(fR(g / a))}</b>` : '<small>اكتب المبلغين ليُحسب السعر</small>'; }
  if (kind === 'rate') { const u = readAmt(fd, 'ru').a, b = readAmt(fd, 'rb').a; p.innerHTML = (u > 0 && b > 0) ? `نسبة الدينار إلى الدولار: <b>${nf(b / u, 3)}</b>` : '<small>سجّل السعر الذي تغيّر فقط، أو كليهما.</small>'; }
  if (kind === 'price') { const v = readAmt(fd, 'price').a, q = num(fd.get('qty')) || 1; if (v > 0) { const x = val(v, 'IRR', d); p.innerHTML = `<b>${esc(fB(x.b))}</b> · ${esc(fO(x.o))}${q !== 1 ? `<br><small>للوحدة: ${esc(fR(v / q))} · ${esc(fB(x.b / q))}</small>` : ''}`; } else p.innerHTML = '<small>اترك السعر فارغًا لحفظ الصورة وكتابته لاحقًا.</small>'; }
  if (kind === 'plan') planPrev(f, p);
}
const optsH = (o, v, empty) => (empty != null ? `<option value="">${esc(empty)}</option>` : '') + o.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
const itemOpts = () => Object.entries(S.items).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar')).map(([id, i]) => [id, i.name]);
const catOpts = () => Object.entries(S.cats).sort((a, b) => (a[1].ord || 0) - (b[1].ord || 0)).map(([id, c]) => [id, c.name]);
const placeList = () => Object.values(S.places).map(p => p.name).sort((a, b) => a.localeCompare(b, 'ar'));
const placeH = v => `<label class="f" for="f-place">المكان (اختياري)</label><input type="text" id="f-place" name="place" list="placesdl" value="${esc(v || '')}" autocomplete="off"><datalist id="placesdl">${placeList().map(p => `<option value="${esc(p)}">`).join('')}</datalist>${placeList().length ? `<div class="chips" style="margin-top:6px">${placeList().slice(0, 8).map(p => `<button type="button" class="chip sm" data-setplace="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}`;
async function ensurePlace(n) { n = (n || '').trim(); if (!n || placeList().includes(n)) return; await put('places', uid(), {name: n}); }

function expSheet(id, itemId) {
  const t = id ? S.tx[id] : {kind: 'e', date: today(), item: itemId || '', amt: '', cur: 'IRR'};
  const it = S.items[t.item];
  sheet(id ? 'تعديل مصروف' : (it ? it.name : 'مصروف'), `
    ${amtH('amt', t.amt, t.cur, ['IRR', 'USD', 'BHD'], 'المبلغ', LS.get('u:' + (t.item || '_'), 'k'))}
    <div data-prev="amt" class="prev"></div>
    <label class="f" for="f-item">البند</label><select id="f-item" name="item">${optsH(itemOpts(), t.item, '— بدون بند —')}</select>
    <div id="catwrap" ${t.item ? 'hidden' : ''}><label class="f" for="f-cat">التصنيف</label><select id="f-cat" name="cat">${optsH(catOpts(), t.cat, 'غير مصنّف')}</select></div>
    <label class="f" for="f-qty">الكمية (اختياري)${it?.unit ? ' بالـ' + esc(it.unit) : ''}</label><input type="text" inputmode="decimal" id="f-qty" name="qty" value="${esc(t.qty || '')}" placeholder="مثل 2">
    <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(t.date)}">
    ${placeH(t.place)}
    <label class="f" for="f-note">ملاحظة</label><input type="text" id="f-note" name="note" value="${esc(t.note || '')}">`,
  async fd => {
    const {a, cur, u} = readAmt(fd, 'amt'); if (!(a > 0)) { toast('اكتب المبلغ'); return false; }
    const item = fd.get('item') || '', q = num(fd.get('qty')), place = (fd.get('place') || '').trim();
    const o = {kind: 'e', date: fd.get('date') || today(), amt: a, cur, item, ts: t.ts || Date.now()};
    if (!item && fd.get('cat')) o.cat = fd.get('cat'); if (q > 0) o.qty = q; if (place) o.place = place;
    const n = (fd.get('note') || '').trim(); if (n) o.note = n;
    if (cur === 'IRR') LS.set('u:' + (item || '_'), u);
    ensurePlace(place); return put('tx', id || uid(), o);
  }, id ? () => del('tx', id, 'حُذف المصروف') : null);
  $('#f-item').onchange = e => { $('#catwrap').hidden = !!e.target.value; };
}
function incSheet(id, pre) {
  const t = id ? S.tx[id] : {date: today(), amt: '', cur: 'IRR', fixed: false, ...(pre || {})};
  sheet(id ? 'تعديل دخل' : 'دخل', `${segH('fixed', [['1', 'الدخل الثابت'], ['0', 'إضافة']], t.fixed ? '1' : '0')}
   ${amtH('amt', t.amt, t.cur, ['IRR', 'USD', 'BHD'], 'المبلغ', 'm')}<div data-prev="amt" class="prev"></div>
   <label class="f" for="f-note">ملاحظة (اختياري)</label><input type="text" id="f-note" name="note" value="${esc(t.note || '')}">
   <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(t.date)}">
   <p class="mut">الدخل يُحسب لشهره الهجري حسب تاريخه.</p>`,
  async fd => {
    const {a, cur} = readAmt(fd, 'amt'); if (!(a > 0)) { toast('اكتب المبلغ'); return false; }
    const o = {kind: 'i', date: fd.get('date') || today(), amt: a, cur, fixed: fd.get('fixed') === '1', ts: t.ts || Date.now()};
    const n = (fd.get('note') || '').trim(); if (n) o.note = n; return put('tx', id || uid(), o);
  }, id ? () => del('tx', id, 'حُذف الدخل') : null);
}
function fixedSheet() {
  const c = CFG();
  sheet('الدخل الثابت الشهري', `${amtH('amt', c.fixed || '', 'IRR', ['IRR'], 'المبلغ المعتاد', 'm')}<p class="mut">يظهر في الرئيسية كل شهر هجري زر لتسجيله حين يصل، وتستطيع تعديل المبلغ وقتها.</p>`,
    async fd => { const {a} = readAmt(fd, 'amt'); return setCfg({fixed: a > 0 ? a : 0}); });
}
function xSheet(id) {
  const t = id ? S.tx[id] : {date: today(), amt: '', cur: 'USD', got: ''};
  sheet(id ? 'تعديل تصريف' : 'تصريف إلى ريال', `${amtH('amt', t.amt, t.cur, ['USD', 'BHD'], 'أعطيت')}
   ${amtH('got', t.got, 'IRR', ['IRR'], 'وأخذت', 'm')}
   <div data-prev="x" class="prev"></div>
   <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(t.date)}">
   <p class="mut">يُحفظ سعر الصرف من هذه العملية تلقائيًا.</p>`,
  async fd => { const {a, cur} = readAmt(fd, 'amt'), g = readAmt(fd, 'got').a; if (!(a > 0 && g > 0)) { toast('اكتب المبلغين'); return false; }
    return put('tx', id || uid(), {kind: 'x', date: fd.get('date') || today(), amt: a, cur, got: g, ts: t.ts || Date.now()}); },
  id ? () => del('tx', id, 'حُذف التصريف') : null);
}
function rateSheet(id) {
  const r = id ? S.rates[id] : {date: today()};
  sheet('سعر الصرف بالريال', `${amtH('ru', r.usd || '', 'IRR', ['IRR'], 'الدولار', 'k')}${amtH('rb', r.bhd || '', 'IRR', ['IRR'], 'الدينار', 'k')}
   <div data-prev="rate" class="prev"></div>
   <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(r.date)}">
   <p class="mut">سجّله حين يتغير فقط. كل مبلغ يُحسب بآخر سعر قبل تاريخه أو فيه.</p>`,
  async fd => { const u = readAmt(fd, 'ru').a, b = readAmt(fd, 'rb').a; if (!(u > 0) && !(b > 0)) { toast('اكتب سعرًا واحدًا على الأقل'); return false; }
    const o = {date: fd.get('date') || today(), ts: r.ts || Date.now()}; if (u > 0) o.usd = u; if (b > 0) o.bhd = b; return put('rates', id || uid(), o); },
  id ? () => del('rates', id, 'حُذف السعر') : null);
}
function itemSheet(id) {
  const i = id ? S.items[id] : {name: '', cat: '', unit: '', budget: ''};
  sheet(id ? 'تعديل بند' : 'بند جديد', `<label class="f" for="f-n">الاسم</label><input type="text" id="f-n" name="name" value="${esc(i.name)}" placeholder="مثل خضروات">
   <label class="f" for="f-c">التصنيف</label><select id="f-c" name="cat">${optsH(catOpts(), i.cat, 'بدون تصنيف')}<option value="__new">+ تصنيف جديد…</option></select>
   <div id="newcat" hidden><input type="text" name="newcat" placeholder="اسم التصنيف الجديد" aria-label="اسم التصنيف الجديد" style="margin-top:6px"></div>
   <label class="f" for="f-u">الوحدة (اختياري)</label><input type="text" id="f-u" name="unit" value="${esc(i.unit || '')}" placeholder="كغ، لتر، ربطة…">
   <label class="f" for="f-b">الميزانية الشهرية بـ${BN()} (اختياري)</label><input type="text" inputmode="decimal" id="f-b" name="budget" value="${esc(i.budget || '')}">
   <p class="mut">مع الوحدة والميزانية يحسب لك التقرير كم تكفي الميزانية من هذه السلعة.</p>`,
  async fd => {
    const name = (fd.get('name') || '').trim(); if (!name) { toast('اكتب اسم البند'); return false; }
    let cat = fd.get('cat') || ''; if (cat === '__new') { const n = (fd.get('newcat') || '').trim(); cat = ''; if (n) { cat = uid(); await put('cats', cat, {name: n, ord: Date.now()}); } }
    const o = {name, cat, unit: (fd.get('unit') || '').trim()}; const b = num(fd.get('budget')); if (b > 0) o.budget = b; return put('items', id || uid(), o);
  }, id ? () => del('items', id, 'حُذف البند') : null);
  $('#f-c').onchange = e => { $('#newcat').hidden = e.target.value !== '__new'; };
}
function catSheet(id) {
  const c = id ? S.cats[id] : {name: '', budget: ''};
  sheet(id ? 'تعديل تصنيف' : 'تصنيف جديد', `<label class="f" for="f-n">الاسم</label><input type="text" id="f-n" name="name" value="${esc(c.name)}" placeholder="مثل طعام">
   <label class="f" for="f-b">الميزانية الشهرية بـ${BN()} (اختياري)</label><input type="text" inputmode="decimal" id="f-b" name="budget" value="${esc(c.budget || '')}">`,
  async fd => { const name = (fd.get('name') || '').trim(); if (!name) { toast('اكتب الاسم'); return false; } const o = {name, ord: c.ord || Date.now()}; const b = num(fd.get('budget')); if (b > 0) o.budget = b; return put('cats', id || uid(), o); },
  id ? () => del('cats', id, 'حُذف التصنيف') : null);
}
function placeSheet(id) {
  const p = id ? S.places[id] : {name: ''};
  sheet(id ? 'تعديل مكان' : 'مكان جديد', `<label class="f" for="f-n">الاسم</label><input type="text" id="f-n" name="name" value="${esc(p.name)}" placeholder="مثل بقالة الحي">`,
    fd => { const name = (fd.get('name') || '').trim(); if (!name) { toast('اكتب الاسم'); return false; } return put('places', id || uid(), {name}); }, id ? () => del('places', id, 'حُذف المكان') : null);
}
function schedSheet(id, scale) {
  const cur = id ? S.dsched[id] : schedFor(today());
  const parts = (cur?.parts || [{n: 'الظهر', a: ''}, {n: 'الليل', a: ''}]).map(p => ({n: p.n, a: scale && p.a ? Math.round(p.a * scale / 1e4) * 1e4 : p.a}));
  const pr = p => { const u = pickUnit(+p.a, 'k'); return `<div class="line"><div><div class="flds"><input type="text" name="pn" value="${esc(p.n)}" placeholder="الاسم" aria-label="اسم الجزء"><input type="text" inputmode="decimal" name="pa" value="${esc(shownAmt(p.a, 'IRR', u))}" placeholder="المبلغ" aria-label="المبلغ"></div><select name="pu" aria-label="الوحدة" style="margin-top:6px">${optsH([['k', 'ألف ريال'], ['m', 'مليون ريال']], u)}</select></div><button type="button" class="icon" data-rmline aria-label="حذف">✕</button></div>`; };
  sheet(id ? 'تعديل التقدير' : 'المصروف اليومي', `<p class="mut" style="margin:0">مبالغ بالريال تُحتسب كل يوم تلقائيًا. تغيير التقدير يسري من التاريخ الذي تختاره، ويبقى ما قبله كما هو.</p>
   <div id="parts">${parts.map(pr).join('')}</div><button type="button" class="btn ghost" id="addpart">+ جزء آخر</button>
   <label class="f" for="f-date">يسري من</label><input type="date" id="f-date" name="date" value="${esc(id ? cur.from : today())}">`,
  async fd => {
    const ns = fd.getAll('pn'), as = fd.getAll('pa'), us = fd.getAll('pu'); const parts = [];
    ns.forEach((n, i) => { const a = num(as[i]) * (us[i] === 'm' ? 1e6 : 1e3); n = String(n).trim(); if (n && a > 0) parts.push({n, a}); });
    if (!parts.length) { toast('أدخل جزءًا واحدًا على الأقل بمبلغه'); return false; }
    const from = fd.get('date') || today(); const same = Object.entries(S.dsched).find(([, s]) => s.from === from);
    return put('dsched', id || same?.[0] || uid(), {from, parts, ts: Date.now()});
  }, id && Object.keys(S.dsched).length > 1 ? () => del('dsched', id, 'حُذف التقدير') : null);
  $('#addpart').onclick = () => $('#parts').insertAdjacentHTML('beforeend', pr({n: '', a: ''}));
}
function daySheet(d) {
  const i = dayInfo(d); if (!i.has) { toast('أدخل تقدير المصروف اليومي أولًا'); return; }
  const du = pickUnit(Math.abs(+i.adj.delta || 0), 'k');
  sheet(dLong(d), `<label class="chk"><input type="checkbox" name="skip" ${i.adj.skip ? 'checked' : ''}> استثناء هذا اليوم كله</label>
   ${i.parts.map(p => `<label class="chk"><input type="checkbox" name="on" value="${esc(p.n)}" ${(i.adj.off || []).includes(p.n) ? '' : 'checked'}> ${esc(p.n)} · ${esc(fR(p.a))}</label>`).join('')}
   <label class="f" for="f-dl">زيادة أو نقص، مثل 200 أو ‎-200</label><input type="text" inputmode="decimal" id="f-dl" name="delta" value="${esc(i.adj.delta ? String(+(i.adj.delta / (du === 'm' ? 1e6 : 1e3)).toFixed(4)) : '')}">
   ${segH('du', [['k', 'ألف ريال'], ['m', 'مليون ريال']], du)}
   <label class="f" for="f-note">ملاحظة</label><input type="text" id="f-note" name="note" value="${esc(i.adj.note || '')}">`,
  async fd => {
    const on = fd.getAll('on'), off = i.parts.map(p => p.n).filter(n => !on.includes(n));
    let dl = num(fd.get('delta')); dl = isFinite(dl) ? dl * (fd.get('du') === 'm' ? 1e6 : 1e3) : 0;
    const o = {}; if (fd.get('skip')) o.skip = true; if (off.length) o.off = off; if (dl) o.delta = dl; const n = (fd.get('note') || '').trim(); if (n) o.note = n;
    if (!Object.keys(o).length) { if (S.dadj[d]) { delete S.dadj[d]; schedule(); await IDB.del('docs', 'dadj/' + d); touch(); } return true; }
    return put('dadj', d, o);
  }, S.dadj[d] ? () => del('dadj', d, 'أُعيد اليوم كما كان') : null);
}
function skipSheet() {
  const s = schedFor(today());
  sheet('استثناء فترة', `<label class="f" for="f-from">من</label><input type="date" id="f-from" name="from" value="${today()}"><label class="f" for="f-to">إلى</label><input type="date" id="f-to" name="to" value="${addDays(today(), 6)}">
   <label class="f" for="f-w">ما الذي يُستثنى</label><select id="f-w" name="what">${optsH([['__all', 'اليوم كله'], ...(s?.parts || []).map(p => [p.n, p.n + ' فقط'])], '__all')}</select>`,
  async fd => {
    const f = fd.get('from'), t = fd.get('to'), w = fd.get('what'); if (!f || !t || t < f) { toast('تحقق من التاريخين'); return false; }
    const days = []; for (let d = f; d <= t; d = addDays(d, 1)) days.push(d); if (days.length > 180) { toast('الفترة طويلة جدًا (180 يومًا كحد أقصى)'); return false; }
    for (const d of days) { const o = {...(S.dadj[d] || {})}; if (w === '__all') o.skip = true; else o.off = [...new Set([...(o.off || []), w])]; if (!await put('dadj', d, o)) return false; }
    toast('استُثني ' + days.length + ' يومًا'); return true;
  }, null, 'استثناء');
}

/* ================= prices: photo + location ================= */
let photoBlob = null, curPos = null;
function getPos() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy)}), () => res(null), {enableHighAccuracy: true, timeout: 10000, maximumAge: 60000});
  });
}
function distM(a, b) { const R = 6371e3, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function nearPlace(pos) { let best = null; for (const p of Object.values(S.prices)) if (p.place && p.lat != null) { const d = distM(pos, p); if (d < 150 && (!best || d < best.d)) best = {d, name: p.place}; } return best; }
const mapLink = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
function priceSheet(id, pre) {
  const p = id ? S.prices[id] : {date: today(), price: '', name: '', item: '', place: '', qty: '', unit: '', ...(pre || {})};
  const nm = p.item ? itemName(p.item) : p.name || '';
  const names = [...new Set([...itemOpts().map(x => x[1]), ...Object.values(S.prices).map(x => x.name).filter(Boolean)])];
  const locOn = LS.get('loc', true);
  sheet(id ? (p.pending ? 'أكمل السعر' : 'تعديل سعر') : 'سعر سلعة', `
   ${pre?.preview ? `<img class="photo" alt="صورة السعر" src="${esc(pre.preview)}">` : p.photo ? `<img class="photo" alt="صورة السعر" data-ph="${esc(p.photo)}">` : ''}
   <label class="f" for="f-pn">السلعة</label><input type="text" id="f-pn" name="pname" list="pnames" value="${esc(nm)}" autocomplete="off" placeholder="مثل طماطم"><datalist id="pnames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
   ${amtH('price', p.price, 'IRR', ['IRR'], 'السعر', LS.get('u:price', 'k'))}
   <div data-prev="price" class="prev"></div>
   <div class="grid2"><div><label class="f" for="f-qty">الكمية</label><input type="text" inputmode="decimal" id="f-qty" name="qty" value="${esc(p.qty || '')}" placeholder="1"></div><div><label class="f" for="f-unit">الوحدة</label><input type="text" id="f-unit" name="unit" value="${esc(p.unit || S.items[p.item]?.unit || '')}" placeholder="كغ"></div></div>
   ${placeH(p.place)}
   ${p.lat != null ? `<p><a href="${esc(mapLink(p))}" target="_blank" rel="noopener">موقعه على الخريطة</a> <small>(بدقة ${esc(p.acc || '?')} م تقريبًا)</small></p>` : `<label class="chk"><input type="checkbox" name="loc" ${locOn ? 'checked' : ''}> احفظ موقعي الحالي على الخريطة</label><small id="locst"></small>`}
   <label class="f" for="f-date">التاريخ</label><input type="date" id="f-date" name="date" value="${esc(p.date)}">`,
  async fd => {
    const {a: v, u} = readAmt(fd, 'price'); const name = (fd.get('pname') || '').trim(), place = (fd.get('place') || '').trim();
    if (!(v > 0) && !photoBlob && !p.photo) { toast('اكتب السعر'); return false; }
    if (v > 0 && !name) { toast('اكتب اسم السلعة'); return false; }
    let photo = p.photo || '';
    if (!photo && photoBlob) { photo = 'ph' + uid(); try { await IDB.put('photos', photo, photoBlob); } catch (e) { toast('تعذّر حفظ الصورة'); return false; } }
    const item = Object.entries(S.items).find(([, i]) => i.name === name)?.[0] || '';
    const o = {date: fd.get('date') || today(), ts: p.ts || Date.now()}; if (item) o.item = item; else if (name) o.name = name;
    if (v > 0) o.price = v; else o.pending = true;
    const q = num(fd.get('qty')); if (q > 0) o.qty = q; const un = (fd.get('unit') || '').trim(); if (un) o.unit = un; if (place) o.place = place; if (photo) o.photo = photo;
    if (p.lat != null) { o.lat = p.lat; o.lng = p.lng; o.acc = p.acc; }
    else if (fd.get('loc')) { LS.set('loc', true); const pos = curPos || await getPos(); if (pos) Object.assign(o, pos); } else LS.set('loc', false);
    LS.set('u:price', u); ensurePlace(place); photoBlob = null; curPos = null;
    const ok = await put('prices', id || uid(), o); if (ok && o.pending) toast('حُفظت الصورة في «بانتظار الكتابة»'); return ok;
  }, id ? () => { const ph = S.prices[id]?.photo; del('prices', id, 'حُذف السعر'); if (ph && !Object.values(S.prices).some(x => x.photo === ph)) setTimeout(() => { if (!Object.values(S.prices).some(x => x.photo === ph)) IDB.del('photos', ph).catch(() => {}); }, 7000); } : null);
  // fetch location early so it is ready on save, and suggest a known nearby place
  if (p.lat == null && locOn) {
    curPos = null; const st = $('#locst'); if (st) st.textContent = 'جارٍ تحديد الموقع…';
    getPos().then(pos => { if (!dlg.open) return; curPos = pos; const st = $('#locst'); if (st) st.textContent = pos ? 'حُدد الموقع (بدقة ' + pos.acc + ' م).' : 'تعذّر تحديد الموقع. تأكد من السماح للمتصفح بالموقع.';
      if (pos) { const n = nearPlace(pos), f = $('#f-place'); if (n && f && !f.value) { f.value = n.name; if (st) st.textContent += ' المكان القريب: ' + n.name; } } });
  }
}
async function shrink(file) {
  try { const bm = await createImageBitmap(file); const sc = Math.min(1, 1600 / Math.max(bm.width, bm.height)); const c = document.createElement('canvas'); c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', .82)); }
  catch (e) { return file; }
}
async function onPhoto(e) {
  const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
  photoBlob = await shrink(f); priceSheet(null, {preview: URL.createObjectURL(photoBlob)});
}
$('#camIn').onchange = onPhoto; $('#galIn').onchange = onPhoto;
$('#psearch').addEventListener('input', () => rPrices());
function histSheet(k) {
  const r = priceRows(k).slice().reverse(), mx = Math.max(...r.map(x => x.b), 1e-9), unit = r[0]?.unit;
  sheet(keyName(k), `<p class="mut" style="margin:0">سعر ${unit ? 'الـ' + esc(unit) : 'الوحدة'} عبر الزمن بـ${BN()}. إن ارتفع بالريال وثبت بـ${BN()} فالسبب انخفاض الريال لا الغلاء.</p>
   <div class="pbars">${r.slice(0, 24).map(x => `<div><small>${esc(ago(x.date))}</small><span class="b" style="width:${Math.max(2, x.b / mx * 100)}%"></span><small>${esc(fB(x.b))}</small></div>`).join('')}</div>
   <div class="list">${r.map(x => `<button type="button" class="row" ${x.src === 'p' ? `data-price="${esc(x.id)}"` : `data-tx="${esc(x.id)}"`}><span class="l">${esc(dLong(x.date))}<small>${esc(x.place || (x.src === 't' ? 'من مصروف' : ''))}${x.lat != null ? ' · على الخريطة' : ''}${x.q !== 1 ? ' · ' + nf(x.q, 2) + ' ' + esc(x.unit) : ''}</small></span><span class="r">${esc(fR(x.r))}<small>${esc(fB(x.b))} · ${esc(fO(x.o))}</small></span></button>`).join('')}</div>`, null, null);
}

/* ================= plans ================= */
const H = n => `<input type="hidden" name="${n}">`;
function lineH(l) {
  const t = l.t || 'a', u = pickUnit(+(t === 'd' ? (l.per ?? dayTot()) : l.amt), t === 'd' ? 'k' : 'm');
  const uSel = `<select name="l_u" aria-label="الوحدة">${optsH([['k', 'ألف ريال'], ['m', 'مليون ريال']], u)}</select>`;
  let f, lbl;
  if (t === 'd') { lbl = 'مصروف يومي × أيام'; f = `<input type="text" inputmode="decimal" name="l_days" value="${esc(l.days ?? 30)}" placeholder="الأيام" aria-label="عدد الأيام"><input type="text" inputmode="decimal" name="l_per" value="${esc(shownAmt(l.per ?? dayTot(), 'IRR', u))}" placeholder="في اليوم" aria-label="المبلغ في اليوم">${uSel}${H('l_item')}${H('l_q')}${H('l_label')}${H('l_amt')}${H('l_cur')}`; }
  else if (t === 'i') { lbl = 'سلعة × كمية بآخر سعر'; f = `<select name="l_item" aria-label="السلعة">${optsH(itemOpts(), l.item, 'اختر سلعة')}</select><input type="text" inputmode="decimal" name="l_q" value="${esc(l.q || '')}" placeholder="الكمية" aria-label="الكمية">${H('l_days')}${H('l_per')}${H('l_u')}${H('l_label')}${H('l_amt')}${H('l_cur')}`; }
  else if (t === 'm') { lbl = 'بند بمتوسطه الشهري'; f = `<select name="l_item" aria-label="البند">${optsH(itemOpts(), l.item, 'اختر بندًا')}</select>${H('l_q')}${H('l_days')}${H('l_per')}${H('l_u')}${H('l_label')}${H('l_amt')}${H('l_cur')}`; }
  else { lbl = 'مبلغ'; const cur = l.cur || 'IRR'; f = `<input type="text" name="l_label" value="${esc(l.label || '')}" placeholder="مثل فاتورة الكهرباء" aria-label="البند"><input type="text" inputmode="decimal" name="l_amt" value="${esc(shownAmt(l.amt, cur, u))}" placeholder="المبلغ" aria-label="المبلغ"><select name="l_cur" aria-label="العملة">${optsH(curOpts(['IRR', 'USD', 'BHD']), cur)}</select>${uSel}${H('l_days')}${H('l_per')}${H('l_item')}${H('l_q')}`; }
  return `<div class="line"><div><small>${lbl}</small><div class="flds">${f}</div><small class="lc"></small></div><button type="button" class="icon" data-rmline aria-label="حذف">✕</button><input type="hidden" name="l_t" value="${t}"></div>`;
}
function readLines(fd) {
  const g = k => fd.getAll(k), T = g('l_t'), D = g('l_days'), P = g('l_per'), U = g('l_u'), I = g('l_item'), Q = g('l_q'), L = g('l_label'), A = g('l_amt'), C = g('l_cur');
  const m = i => U[i] === 'm' ? 1e6 : 1e3;
  return T.map((t, i) => t === 'd' ? {t, days: num(D[i]) || 0, per: (num(P[i]) || 0) * m(i)} : t === 'i' ? {t, item: I[i], q: num(Q[i]) || 0} : t === 'm' ? {t, item: I[i]} : {t, label: String(L[i]).trim(), cur: C[i] || 'IRR', amt: (num(A[i]) || 0) * ((C[i] || 'IRR') === 'IRR' ? m(i) : 1)});
}
function planPrev(f, p) {
  const fd = new FormData(f), lines = readLines(fd), {a, cur} = readAmt(fd, 'amt'), c = planCost({lines, inc: a || 0, icur: cur}), t = today();
  $$('.line', f).forEach((el, i) => { const l = c.lines[i]; if (!l) return; el.querySelector('.lc').textContent = (l.t === 'i' || l.t === 'm') && l.item && !l.c ? 'لا سعر أو متوسط مسجّل لهذا البند' : l.c ? '= ' + fB(l.c) + ' · ' + fR(toR(l.c, BASE(), t)) : ''; });
  const rem = c.inc - c.b, bs = budgetSum();
  p.innerHTML = `المجموع: <b>${esc(fB(c.b))}</b> · <small>${esc(fR(toR(c.b, BASE(), t)))}</small>${c.inc ? `<br>${rem < 0 ? 'العجز' : 'يتبقى من الدخل'}: <b>${esc(fB(Math.abs(rem)))}</b>` : ''}${bs ? `<br><small>مجموع ميزانياتك ${esc(fB(bs))}: ${c.b > bs ? 'الخطة تتجاوزها بـ ' + esc(fB(c.b - bs)) : 'يتبقى منها ' + esc(fB(bs - c.b))}</small>` : ''}`;
}
function planSheet(id, pre) {
  AVGc = null;
  const p = id ? S.plans[id] : (pre || {name: '', inc: CFG().fixed || '', icur: 'IRR', lines: [{t: 'd', days: 30, per: dayTot()}]});
  sheet(id ? 'تعديل خطة' : 'خطة جديدة', `<label class="f" for="f-n">اسم الخطة</label><input type="text" id="f-n" name="name" value="${esc(p.name || '')}" placeholder="مثل شهر عادي">
   ${amtH('amt', p.inc || '', p.icur || 'IRR', ['IRR', 'USD', 'BHD'], 'الدخل المتوقع', 'm')}
   <h3 style="margin-top:18px">البنود</h3><div id="lines">${(p.lines || []).map(lineH).join('')}</div>
   <div class="chips"><button type="button" class="chip add sm" data-addline="d">+ يومي</button><button type="button" class="chip add sm" data-addline="i">+ سلعة بكمية</button><button type="button" class="chip add sm" data-addline="m">+ بند بمتوسطه</button><button type="button" class="chip add sm" data-addline="a">+ مبلغ</button></div>
   <div data-prev="plan" class="prev" style="position:sticky;bottom:0"></div>`,
  async fd => {
    const {a, cur} = readAmt(fd, 'amt');
    const lines = readLines(fd).filter(l => l.t === 'd' ? l.days && l.per : l.t === 'i' ? l.item && l.q : l.t === 'm' ? l.item : l.amt);
    return put('plans', id || uid(), {name: (fd.get('name') || '').trim() || 'خطة', inc: a > 0 ? a : 0, icur: cur, lines, ts: Date.now()});
  }, id ? () => del('plans', id, 'حُذفت الخطة') : null);
}
function planFromAvg() {
  AVGc = null; const av = AVG();
  if (!av) { toast('لا توجد أشهر سابقة فيها مصروفات بعد'); return; }
  const lines = []; if (dayTot()) lines.push({t: 'd', days: 30, per: dayTot()});
  for (const [k, v] of Object.entries(av.items)) if (k !== '_none' && v.b > 0 && S.items[k]) lines.push({t: 'm', item: k});
  if (av.items._none?.b > 0) lines.push({t: 'a', label: 'مصروفات بلا بند', amt: +av.items._none.b.toFixed(3), cur: BASE()});
  planSheet(null, {name: 'متوسط ' + monthsTxt(av.n), inc: CFG().fixed || '', icur: 'IRR', lines});
}

/* ================= backup / restore / excel ================= */
let FOLDER = null;
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
async function dataURLToBlob(u) { return (await fetch(u)).blob(); }
async function makeBackup(withPhotos) {
  const docs = await IDB.all('docs'), o = {app: 'mizan', v: 1, at: new Date().toISOString(), docs};
  if (withPhotos) { const ph = await IDB.all('photos'); o.photos = {}; for (const [k, b] of Object.entries(ph)) o.photos[k] = await blobToDataURL(b); }
  return new File([JSON.stringify(o)], 'mizan-' + today() + '.json', {type: 'application/json'});
}
async function markBackup() { META.lastBackup = Date.now(); await IDB.put('meta', 'm', META); schedule(); }
function backupSheet() {
  const canShare = !!(navigator.canShare && navigator.share);
  sheet('نسخة احتياطية وتصدير', `<p class="mut" style="margin:0">النسخة ملف واحد فيه كل بياناتك. احفظه في مجلد يُرفع إلى السحابة (مثل Google Drive أو OneDrive)، وتستعيده من الإعدادات متى شئت.</p>
   <label class="chk"><input type="checkbox" id="bph" checked> مع الصور</label>
   <div class="acts" style="grid-template-columns:1fr">
    ${FOLDER ? `<button type="button" class="btn" data-bk="folder">حفظ في مجلد «${esc(FOLDER.name)}»</button>` : ''}
    ${canShare ? `<button type="button" class="btn ${FOLDER ? 'sec' : ''}" data-bk="share">مشاركة إلى Drive أو تطبيق آخر</button>` : ''}
    <button type="button" class="btn sec" data-bk="dl">تنزيل إلى الهاتف</button>
    <button type="button" class="btn sec" data-bk="xlsx">تصدير Excel للمراجعة</button>
   </div>
   <p class="mut">${META.lastBackup ? 'آخر نسخة: ' + esc(ago(ymd(new Date(META.lastBackup)))) : 'لم تُحفظ نسخة بعد.'}</p>`, null, null);
}
async function doBackup(how) {
  try {
    if (how === 'xlsx') return exportX();
    const file = await makeBackup($('#bph')?.checked !== false);
    if (how === 'folder' && FOLDER) {
      if ((await FOLDER.queryPermission?.({mode: 'readwrite'})) !== 'granted' && (await FOLDER.requestPermission?.({mode: 'readwrite'})) !== 'granted') { toast('لم يُسمح بالكتابة في المجلد'); return; }
      const fh = await FOLDER.getFileHandle(file.name, {create: true}); const w = await fh.createWritable(); await w.write(file); await w.close();
    } else if (how === 'share') {
      if (!navigator.canShare({files: [file]})) { toast('هذا المتصفح لا يدعم مشاركة الملفات. استخدم التنزيل.'); return; }
      await navigator.share({files: [file], title: 'نسخة ميزان الاحتياطية'});
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }
    await markBackup(); closeSheet(); toast('حُفظت النسخة الاحتياطية');
  } catch (e) { if (e?.name !== 'AbortError') toast('لم تكتمل النسخة الاحتياطية'); }
}
async function pickDir() { try { FOLDER = await window.showDirectoryPicker({id: 'mizan', mode: 'readwrite'}); await IDB.put('meta', 'dir', FOLDER); schedule(); toast('اختير المجلد'); } catch (e) { if (e?.name !== 'AbortError') toast('تعذّر اختيار المجلد'); } }
$('#restoreIn').onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
  let o; try { o = JSON.parse(await f.text()); } catch (er) { toast('الملف ليس نسخة صالحة'); return; }
  if (o?.app !== 'mizan' || typeof o.docs !== 'object') { toast('الملف ليس نسخة من ميزان'); return; }
  const n = Object.keys(o.docs).filter(k => k.startsWith('tx/')).length;
  sheet('استعادة النسخة', `<p>نسخة بتاريخ ${esc(String(o.at || '').slice(0, 10))} فيها ${n} عملية${o.photos ? ' وصور' : ''}.</p><div class="note">ستحل محل كل البيانات الموجودة الآن على هذا الجهاز.</div>`,
    async () => {
      await IDB.clear('docs'); for (const [k, v] of Object.entries(o.docs)) await IDB.put('docs', k, v);
      if (o.photos) { await IDB.clear('photos'); for (const [k, u] of Object.entries(o.photos)) { try { await IDB.put('photos', k, await dataURLToBlob(u)); } catch (er) {} } }
      await loadAll(); META.lastBackup = Date.now(); await IDB.put('meta', 'm', META); PH.clear(); render(); toast('استُعيدت البيانات'); return true;
    }, null, 'استعادة');
};
function loadX() { return new Promise((res, rej) => { if (window.XLSX) return res(); const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); }); }
async function exportX() {
  toast('جارٍ تجهيز الملف…');
  try { await loadX(); } catch (e) { toast('تصدير Excel يحتاج اتصالًا بالإنترنت أول مرة'); return; }
  const B = BASE(), O = OTH(), x3 = v => +v.toFixed(3);
  const tx = Object.values(S.tx).sort((a, b) => a.date < b.date ? -1 : 1).map(t => { const v = val(t.amt, t.cur, t.date); return [t.date, hDay(t.date) + ' ' + hName(mo(t.date).k), t.kind === 'e' ? 'مصروف' : t.kind === 'i' ? (t.fixed ? 'دخل ثابت' : 'دخل إضافي') : 'تصريف', t.kind === 'e' ? itemName(t.item) : '', t.kind === 'e' ? catName(catOf(t)) : '', t.amt, CN[t.cur], t.qty || '', t.place || '', t.note || '', t.kind === 'x' ? t.got : Math.round(v.r), x3(v.b), x3(v.o)]; });
  const daily = [], first = Object.values(S.dsched).map(s => s.from).sort()[0];
  if (first) for (let d = first; d <= today(); d = addDays(d, 1)) { const i = dayInfo(d), v = val(i.rial, 'IRR', d); daily.push([d, hDay(d) + ' ' + hName(mo(d).k), i.rial, x3(v.b), x3(v.o), i.adj.skip ? 'مستثنى' : (i.adj.off || []).join('، '), i.adj.note || '']); }
  const pr = priceKeys().flatMap(k => priceRows(k).map(x => [keyName(k), x.date, x.place, Math.round(x.r), x3(x.b), x3(x.o), x.unit, x.lat != null ? mapLink(x) : '']));
  const rates = [...RL.USD.map(r => [r.date, 'دولار', Math.round(r.r), r.src === 'x' ? 'تصريف' : 'يدوي']), ...RL.BHD.map(r => [r.date, 'دينار', Math.round(r.r), r.src === 'x' ? 'تصريف' : 'يدوي'])].sort((a, b) => a[0] < b[0] ? -1 : 1);
  const months = []; { let m = curMo(); for (let i = 0; i < 36; i++) { const a = agg(m.s, m.e); if (a.has || a.inc.r) months.unshift([hName(m.k), m.s, m.e, x3(a.incF.b), x3(a.incT.b), x3(a.exp.b), x3(a.daily.b), x3(a.total.b), x3(a.inc.b - a.total.b), Math.round(a.total.r)]); m = prevMo(m); } }
  const wb = XLSX.utils.book_new(), add = (n, h, r) => { const ws = XLSX.utils.aoa_to_sheet([h, ...r]); ws['!views'] = [{RTL: true}]; XLSX.utils.book_append_sheet(wb, ws, n); };
  add('ملخص شهري', ['الشهر', 'من', 'إلى', 'دخل ثابت ' + B, 'إضافات ' + B, 'المسجّل ' + B, 'اليومي ' + B, 'المجموع ' + B, 'الفائض ' + B, 'المجموع ريال'], months);
  add('العمليات', ['التاريخ', 'الهجري', 'النوع', 'البند', 'التصنيف', 'المبلغ', 'العملة', 'الكمية', 'المكان', 'ملاحظة', 'بالريال', B, O], tx);
  add('اليومي', ['التاريخ', 'الهجري', 'ريال', B, O, 'استثناء', 'ملاحظة'], daily);
  add('الأسعار', ['السلعة', 'التاريخ', 'المكان', 'ريال للوحدة', B, O, 'الوحدة', 'الخريطة'], pr);
  add('أسعار الصرف', ['التاريخ', 'العملة', 'بالريال', 'المصدر'], rates);
  XLSX.writeFile(wb, 'mizan-' + today() + '.xlsx');
}

/* ================= install ================= */
let INSTALL = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; schedule(); });
addEventListener('appinstalled', () => { INSTALL = null; schedule(); });

/* ================= events ================= */
function act(a) {
  ({inc: () => incSheet(), fixedinc: () => incSheet(null, {fixed: true, amt: CFG().fixed, cur: 'IRR'}), fixedset: fixedSheet, xchg: () => xSheet(), price: () => { photoBlob = null; priceSheet(); }, rate: () => rateSheet(), item: () => itemSheet(), cat: () => catSheet(), place: () => placeSheet(),
    sched: () => schedSheet(), skiprange: skipSheet, plan: () => planSheet(), planavg: planFromAvg, backup: backupSheet, restore: () => $('#restoreIn').click(), pickdir: pickDir,
    install: async () => { if (!INSTALL) return; INSTALL.prompt(); await INSTALL.userChoice.catch(() => {}); INSTALL = null; schedule(); },
    schedadj: () => { const s = schedFor(today()), tot = s.parts.reduce((x, p) => x + (+p.a || 0), 0), f = val(tot, 'IRR', s.from).b / val(tot, 'IRR', today()).b; schedSheet(null, f); },
    exp: () => expSheet()})[a]?.();
}
document.addEventListener('click', e => {
  const bk = e.target.closest('[data-bk]'); if (bk) return doBackup(bk.dataset.bk);
  const t = e.target.closest('[data-act],[data-exp],[data-tx],[data-day],[data-pkey],[data-price],[data-plan],[data-item],[data-cat],[data-place],[data-rate],[data-sched],[data-dm],[data-rm],[data-rmode],[data-hoff]'); if (!t) return;
  const d = t.dataset;
  if (d.act != null) return act(d.act);
  if (d.exp != null) return expSheet(null, d.exp);
  if (d.tx) { const x = S.tx[d.tx]; if (!x) return; return x.kind === 'i' ? incSheet(d.tx) : x.kind === 'x' ? xSheet(d.tx) : expSheet(d.tx); }
  if (d.day) return daySheet(d.day);
  if (d.pkey) return histSheet(d.pkey);
  if (d.price) { photoBlob = null; return priceSheet(d.price); }
  if (d.plan) return planSheet(d.plan);
  if (d.item) return itemSheet(d.item);
  if (d.cat) return catSheet(d.cat);
  if (d.place) return placeSheet(d.place);
  if (d.rate) return rateSheet(d.rate);
  if (d.sched) return schedSheet(d.sched);
  if (d.dm) { const m = mo(DMd); DMd = (+d.dm < 0 ? prevMo(m) : nextMo(m)).s; return render(); }
  if (d.rm) { const m = mo(RP.d); RP.d = (+d.rm < 0 ? prevMo(m) : nextMo(m)).s; return render(); }
  if (d.rmode) { RP.mode = d.rmode; return render(); }
  if (d.hoff) { const h = {...CFG().hoff}; h[d.hoff] = Math.max(-2, Math.min(2, (+h[d.hoff] || 0) + +d.v)); if (!h[d.hoff]) delete h[d.hoff]; return setCfg({hoff: h}); }
});
$('#fab').onclick = () => sheet('إضافة', `<div class="acts" style="grid-template-columns:repeat(2,minmax(0,1fr))">
  <button type="button" class="btn" data-act="exp">مصروف</button><button type="button" class="btn sec" data-act="inc">دخل</button>
  <button type="button" class="btn sec" data-act="xchg">تصريف</button><button type="button" class="btn sec" data-act="price">سعر سلعة</button>
  <label class="btn sec">صوّر سعرًا<input type="file" accept="image/*" capture="environment" id="camIn2" hidden></label>
  <button type="button" class="btn sec" data-act="rate">سعر صرف</button></div>`, null, null);
document.addEventListener('change', e => {
  if (e.target.id === 'camIn2') return onPhoto(e);
  if (e.target.name === 'sbase') return setCfg({base: e.target.value});
  if (e.target.id === 'srem') { const n = Math.round(num(e.target.value)); if (n > 0) setCfg({remind: n}); }
  if (e.target.id === 'rf') { RP.from = e.target.value || RP.from; render(); }
  if (e.target.id === 'rt') { RP.to = e.target.value || RP.to; render(); }
});
function route() { const h = location.hash.slice(1); view = ['home', 'daily', 'prices', 'plans', 'reports', 'settings'].includes(h) ? h : 'home'; if (dlg.open && !onSave) closeSheet(); render(); scrollTo(0, 0); }
addEventListener('hashchange', route);
// re-render after midnight or when coming back to the app
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

(async () => {
  try { await IDB.open(); await loadAll(); try { FOLDER = (await IDB.get('meta', 'dir')) || null; } catch (e) {} }
  catch (e) { $('#notes').innerHTML = '<div class="note">لا يمكن الحفظ في هذا المتصفح (ربما وضع التصفح الخاص). افتح ميزان في متصفح عادي.</div>'; }
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
