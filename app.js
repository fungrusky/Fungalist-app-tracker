"use strict";
const META_KEY = "fungalist_dnevnik_meta_v1";
const SYNC_KEY = "fungalist_sync_v1";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

/* ---------- shramba ---------- */
function readJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === "object" ? v : fallback; }
  catch (e) { return fallback; }
}
function writeJSON(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; }
  catch (e) { toast("Shranjevanje ni uspelo. Preveri prostor na telefonu."); return false; }
}
let meta = readJSON(META_KEY, null);
let program = null;
let db = {};

function programById(id) { return PROGRAMS.find(p => p.id === id) || PROGRAMS[0]; }
function loadProgram() { program = programById(meta.program); db = readJSON(program.storageKey, {}); }
function persist() { return writeJSON(program.storageKey, db); }
function saveMeta() { writeJSON(META_KEY, meta); }
function newUid() {
  const a = new Uint8Array(8); crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- ocene: osnovne za izdelek + lastni elementi ---------- */
function esc(t) { return String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function customs() { return ((meta.custom || {})[program.id] || []).filter(c => !c.off); }
function metrics() {
  return program.metrics.map(k => [k, LIBRARY[k][0], LIBRARY[k][1]]).concat(customs().map(c => [c.k, c.l, CUSTOM_HINT]));
}
function addCustom(label) {
  label = label.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!label) return false;
  if (customs().length >= CUSTOM_MAX) { toast("Največ " + CUSTOM_MAX + " elementi. Enega najprej odstrani."); return false; }
  meta.custom = meta.custom || {};
  const list = meta.custom[program.id] = meta.custom[program.id] || [];
  const old = list.find(c => c.l.toLowerCase() === label.toLowerCase());
  if (old) old.off = false;
  else { const a = new Uint8Array(3); crypto.getRandomValues(a); list.push({ k: "c_" + Array.from(a, b => b.toString(16).padStart(2, "0")).join(""), l: label }); }
  saveMeta(); return true;
}

/* ---------- pomožne ---------- */
function iso(d) { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); }
function today() { return iso(new Date()); }
function shiftDay(s, n) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); }
function short(d) { return d.slice(8, 10) + "." + d.slice(5, 7) + "."; }
function num(v) { return v === "" ? null : +v; }
function avg(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
function fmt(v) { return v == null ? "–" : (Math.round(v * 10) / 10).toFixed(1).replace(".", ","); }
function signed(v) { return v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v)); }
function dates() { return Object.keys(db).filter(d => DATE_RE.test(d)).sort(); }
function score(e, k) {
  if (k !== "__all") return typeof e[k] === "number" ? e[k] : null;
  return avg(metrics().map(([m]) => e[m]).filter(v => typeof v === "number"));
}
function avgOf(ds, k) { return avg(ds.map(d => score(db[d], k)).filter(v => v != null)); }
let toastTimer;
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove("on"), 2200); }
function setTog(el, on) { el.classList.toggle("on", !!on); el.setAttribute("aria-checked", on ? "true" : "false"); }
function isOn(el) { return el.classList.contains("on"); }
function fillPrograms(sel, value) {
  sel.innerHTML = "";
  PROGRAMS.forEach(p => { const o = document.createElement("option"); o.value = p.id; o.textContent = p.label || p.name; sel.appendChild(o); });
  sel.value = value;
}

/* ---------- odmerki: ključi in pomožne ---------- */
const dk = k => k.replace("took_", "drops_");
const tk = k => k.replace("took_", "time_");
function kapljic(n) { const m = n % 100; return m === 1 ? "kapljica" : m === 2 ? "kapljici" : m === 3 || m === 4 ? "kapljice" : "kapljic"; }
/* dan je ocenjen, ko ima vsaj eno oceno; samo odkljukan odmerek še ne šteje */
function isRated(e) { return !!e && Object.keys(e).some(k => (k in LIBRARY || k.startsWith("c_")) && typeof e[k] === "number"); }

/* ---------- gradnja obrazca ---------- */
/* ključi za kapljice enega odmerka: pri paketu po en na gobo, sicer en sam */
function dropKeys(k) { return program.items ? program.items.map(i => [dk(k) + "_" + i.id, i.name]) : [[dk(k), "Kapljice"]]; }
function buildForm() {
  const rw = $("#reminders"); rw.innerHTML = "";
  const saved = meta.reminders || {}, def = { took_m: "08:00", took_n: "13:00", took_a: "17:00", took_e: "20:00" };
  DOSES.forEach(([k, l]) => {
    const r = document.createElement("div"); r.className = "row";
    r.innerHTML = `<label for="rem-${k}">${l}</label><input type="time" id="rem-${k}">`;
    rw.appendChild(r);
    $("#rem-" + k).value = saved[k] ?? def[k] ?? "";
  });
  $("#rem-log").value = saved.log ?? "21:00";
  $$("#app .tog").forEach(t => { if (!t.id.startsWith("set-")) t.addEventListener("click", () => setTog(t, !isOn(t))); });
  $("#metricsel").addEventListener("change", drawChart);
}
/* Odmerki se zgradijo za izbrani izdelek. Shranijo se takoj ob kljukici, brez čakanja na večerni vnos. */
function buildDoses() {
  const dw = $("#doses"); dw.innerHTML = "";
  DOSES.forEach(([k, l]) => {
    const r = document.createElement("div"); r.className = "row";
    r.innerHTML = `<label id="${k}-lbl">${l}</label><button class="tog" id="${k}" role="switch" aria-checked="false" aria-labelledby="${k}-lbl"></button>`;
    dw.appendChild(r);
    const x = document.createElement("div"); x.className = "dose-x" + (program.items ? " multi" : ""); x.id = "x-" + k; x.hidden = true;
    x.innerHTML = dropKeys(k).map(([id, name]) => `<div class="dose-f"><label for="${id}">${esc(name)}</label><input type="number" id="${id}" min="0" max="200" step="1" inputmode="numeric" placeholder="kapljic"></div>`).join("") +
      `<div class="dose-f"><label for="${tk(k)}">Ura</label><input type="time" id="${tk(k)}"></div>`;
    dw.appendChild(x);
    $("#" + k).addEventListener("click", () => { setTog($("#" + k), !isOn($("#" + k))); onDose(k); });
    x.querySelectorAll("input").forEach(i => i.addEventListener("change", () => saveDoses(k)));
  });
}
function onDose(k) {
  const on = isOn($("#" + k)), time = $("#" + tk(k));
  $("#x-" + k).hidden = !on;
  dropKeys(k).forEach(([id]) => { const i = $("#" + id); if (!on) i.value = ""; else if (i.value === "") i.value = lastDrops(k, id) ?? ""; });
  if (!on) time.value = "";
  else if (!time.value && $("#date").value === today()) { const n = new Date(); time.value = String(n.getHours()).padStart(2, "0") + ":" + String(n.getMinutes()).padStart(2, "0"); }
  saveDoses(k);
}
function doseFields() {
  const e = {}; let n = 0;
  DOSES.forEach(([k]) => {
    e[k] = isOn($("#" + k)); if (e[k]) n++;
    const vals = dropKeys(k).map(([id]) => { const v = e[k] ? num($("#" + id).value) : null; e[id] = v; return v; }).filter(v => v != null);
    e[dk(k)] = vals.length ? vals.reduce((x, y) => x + y, 0) : null; /* pri paketu vsota vseh gob */
    e[tk(k)] = e[k] ? ($("#" + tk(k)).value || null) : null;
  });
  e.took = n > 0; e.doses = n;
  return e;
}
function saveDoses(k) {
  const d = $("#date").value; if (!DATE_RE.test(d)) { toast("Izberi datum"); return; }
  db[d] = Object.assign({}, db[d] || {}, doseFields(), { saved: new Date().toISOString() });
  if (!persist()) return;
  const e = db[d], name = DOSES.find(x => x[0] === k)[1].toLowerCase();
  const what = program.items
    ? program.items.filter(i => e[dk(k) + "_" + i.id] != null).map(i => i.name.toLowerCase() + " " + e[dk(k) + "_" + i.id]).join(", ")
    : e[dk(k)] != null ? e[dk(k)] + " " + kapljic(e[dk(k)]) : "";
  toast(e[k] ? "Zabeleženo: " + name + (what ? ", " + what : "") + (e[tk(k)] ? " ob " + e[tk(k)] : "") : "Odstranjeno: " + name);
  renderHeader(); syncAll();
}
/* Zadnji odmerek za predizpolnitev. Pri paketu samo iz istega dela dneva, ker se gobi jemljeta ob različnih urah. */
function lastDrops(k, id) {
  const ds = dates().reverse(), keys = program.items ? [id] : [id, ...DOSES.map(x => dk(x[0]))];
  for (const key of keys) for (const d of ds) if (typeof db[d][key] === "number") return db[d][key];
  return null;
}
function buildMetrics() {
  const mw = $("#metrics"); mw.innerHTML = "";
  metrics().forEach(([k, l, h]) => {
    const d = document.createElement("div"); d.className = "m";
    d.innerHTML = `<div class="top"><div><label class="lbl" for="r-${k}">${esc(l)}</label><div class="hint">${esc(h)}</div></div><div class="val" id="val-${k}">5</div></div>
      <input type="range" min="1" max="10" step="1" value="5" id="r-${k}"><div class="ticks"><span>1</span><span>5</span><span>10</span></div>`;
    mw.appendChild(d);
    d.querySelector("input").addEventListener("input", e => { $("#val-" + k).textContent = e.target.value; });
  });
  $("#metricsel").innerHTML = `<option value="__all">Skupno povprečje</option>` + metrics().map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("");
  renderCustoms();
}
function renderCustoms() {
  const w = $("#customs"), list = customs(); w.innerHTML = "";
  list.forEach(c => {
    const r = document.createElement("div"); r.className = "row";
    const l = document.createElement("span"); l.textContent = c.l;
    const b = document.createElement("button"); b.className = "link"; b.textContent = "odstrani";
    b.addEventListener("click", () => { c.off = true; saveMeta(); refreshMetrics(); toast("Odstranjeno. Stare ocene ostanejo shranjene."); });
    r.append(l, b); w.appendChild(r);
  });
  $("#custom-add").hidden = list.length >= CUSTOM_MAX;
}
function refreshMetrics() { buildMetrics(); fill($("#date").value); }

/* ---------- opomniki: koledarska datoteka s ponavljajočimi se alarmi ---------- */
function icsText(t) { return String(t).replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n"); }
function reminderFile() {
  const pad = n => String(n).padStart(2, "0"), d = new Date();
  const day = "" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
  const stamp = d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const count = (+$("#rem-weeks").value || 6) * 7, times = {};
  const events = DOSES.map(([k, l]) => {
    const t = $("#rem-" + k).value; times[k] = t;
    if (!/^\d\d:\d\d$/.test(t)) return "";
    const title = icsText(program.name + ": " + l.toLowerCase());
    return ["BEGIN:VEVENT", "UID:" + meta.uid + "-" + program.id + "-" + k + "@fungalist-dnevnik", "DTSTAMP:" + stamp,
      "DTSTART:" + day + "T" + t.replace(":", "") + "00", "DURATION:PT5M", "RRULE:FREQ=DAILY;COUNT=" + count,
      "SUMMARY:" + title, "DESCRIPTION:" + icsText("Vzemi odmerek in ga označi v dnevniku."),
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + title, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT"].join("\r\n");
  }).filter(Boolean);
  times.log = $("#rem-log").value; meta.reminders = times; saveMeta();
  if (!events.length) { toast("Vpiši vsaj eno uro"); return null; }
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fungalist//Dnevnik//SL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...events, "END:VCALENDAR"].join("\r\n") + "\r\n";
}

function fill(date) {
  const e = db[date] || {};
  DOSES.forEach(([k]) => { setTog($("#" + k), e[k]); $("#x-" + k).hidden = !e[k]; dropKeys(k).forEach(([id]) => { $("#" + id).value = e[id] ?? ""; }); $("#" + tk(k)).value = e[tk(k)] || ""; });
  $("#sleep").value = e.sleep ?? "";
  $("#coffee").value = e.coffee ?? "";
  setTog($("#alc"), e.alc); setTog($("#sport"), e.sport);
  $("#flow").value = e.flow ?? "";
  $("#notes").value = e.notes || "";
  metrics().forEach(([k]) => { const v = e[k] ?? 5; $("#r-" + k).value = v; $("#val-" + k).textContent = v; });
  $("#save").textContent = isRated(db[date]) ? "Posodobi dan" : "Shrani dan";
}
function read() {
  const e = doseFields();
  e.sleep = num($("#sleep").value); e.coffee = num($("#coffee").value);
  e.alc = isOn($("#alc")); e.sport = isOn($("#sport"));
  e.flow = num($("#flow").value); e.notes = $("#notes").value.trim();
  e.saved = new Date().toISOString();
  metrics().forEach(([k]) => { e[k] = +$("#r-" + k).value; });
  /* ocene, ki jih obrazec ne kaže več, ob popravku dneva ostanejo */
  return Object.assign({}, db[$("#date").value] || {}, e);
}

/* ---------- napredek ---------- */
function streak() {
  let d = db[today()] ? today() : shiftDay(today(), -1), n = 0;
  while (db[d]) { n++; d = shiftDay(d, -1); }
  return n;
}
function renderStats() {
  const all = dates(), ds = all.filter(d => isRated(db[d]));
  const base = ds.slice(0, BASELINE_DAYS), after = ds.slice(BASELINE_DAYS).slice(-7);
  const b = avgOf(base, "__all"), a = after.length ? avgOf(after, "__all") : null;
  $("#avg7").textContent = fmt(avgOf(ds.slice(-7), "__all"));
  $("#avg0").textContent = fmt(b);
  $("#avg0d").textContent = "prvi " + BASELINE_DAYS + " dnevi";
  $("#delta").textContent = a == null || b == null ? "–" : signed(a - b);
  const took = all.filter(d => db[d].took).length;
  const perDay = avg(all.filter(d => db[d].took).map(d => db[d].doses ?? 1));
  $("#days").textContent = took;
  $("#daysd").textContent = "od " + all.length + " dni" + (perDay ? ", povprečno " + fmt(perDay) + " odmerka na dan" : "");
  $("#streak").textContent = streak();
  const fl = ds.slice(-7).map(d => db[d].flow).filter(v => v != null);
  $("#flowavg").textContent = fl.length ? Math.round(avg(fl)) : "–";
  renderReport(); drawChart(); renderChanges(); renderTable();
}
function renderChanges() {
  const t = $("#changes"), note = $("#changes-note"), ds = dates();
  /* izhodišče vsake ocene so prvi dnevi, ko je bila ocenjena (lastni element je lahko dodan pozneje) */
  const rows = metrics().map(([k, l]) => {
    const has = ds.filter(d => typeof db[d][k] === "number");
    const after = has.slice(BASELINE_DAYS).slice(-7);
    const b = avgOf(has.slice(0, BASELINE_DAYS), k), a = after.length ? avgOf(after, k) : null;
    return { l, b, a, d: a != null && b != null ? a - b : null };
  }).sort((x, y) => (y.d ?? -99) - (x.d ?? -99));
  note.textContent = "Izhodišče so prvi " + BASELINE_DAYS + " dnevi z oceno, zdaj je povprečje zadnjih 7 dni po njih. Razlika se pokaže po " + (BASELINE_DAYS + 1) + " vnosih.";
  t.innerHTML = `<tr><th>Ocena</th><th class="num">Izh.</th><th class="num">Zdaj</th><th class="num">Razlika</th></tr>` +
    rows.map(r => `<tr><td class="wrap">${esc(r.l)}</td><td class="num">${fmt(r.b)}</td><td class="num">${fmt(r.a)}</td><td class="num"><b>${signed(r.d)}</b></td></tr>`).join("");
}
function drawChart() {
  const c = $("#chart"), k = $("#metricsel").value, ds = dates().slice(-42);
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = 240;
  if (!W) return;
  c.width = W * dpr; c.height = H * dpr; const g = c.getContext("2d"); g.scale(dpr, dpr);
  g.clearRect(0, 0, W, H);
  const padL = 26, padR = 10, padT = 12, padB = 28, iw = W - padL - padR, ih = H - padT - padB;
  const font = '300 10px "Neue Machina", system-ui, sans-serif';
  const y = v => padT + ih - (v - 1) / 9 * ih;
  g.strokeStyle = "rgba(10,10,10,.22)"; g.lineWidth = 1; g.fillStyle = "rgba(10,10,10,.6)"; g.font = font; g.textAlign = "right";
  [1, 5, 10].forEach(v => { g.beginPath(); g.moveTo(padL, y(v)); g.lineTo(W - padR, y(v)); g.stroke(); g.fillText(v, padL - 6, y(v) + 3); });
  if (!ds.length) { g.textAlign = "center"; g.fillText("Še ni vnosov", W / 2, H / 2); return; }
  const x = i => ds.length === 1 ? padL + iw / 2 : padL + i / (ds.length - 1) * iw;
  const vals = ds.map(d => score(db[d], k));
  g.fillStyle = "#0A0A0A";
  ds.forEach((d, i) => { if (db[d].took) g.fillRect(x(i) - 2, H - padB + 6, 4, 4); });
  const line = (pts) => { let pen = false; g.beginPath(); pts.forEach((v, i) => { if (v == null) return; pen ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)); pen = true; }); g.stroke(); };
  g.setLineDash([3, 4]); g.strokeStyle = "rgba(10,10,10,.6)"; g.lineWidth = 1.5;
  line(vals.map((v, i) => avg(vals.slice(Math.max(0, i - 6), i + 1).filter(z => z != null))));
  g.setLineDash([]); g.strokeStyle = "#0A0A0A"; g.lineWidth = 2; line(vals);
  g.fillStyle = "#FBF4F3";
  vals.forEach((v, i) => { if (v == null) return; g.beginPath(); g.rect(x(i) - 3, y(v) - 3, 6, 6); g.fill(); g.stroke(); });
  g.fillStyle = "rgba(10,10,10,.6)"; g.textAlign = "center";
  const step = Math.max(1, Math.ceil(ds.length / 6));
  ds.forEach((d, i) => { if (i % step === 0 || i === ds.length - 1) g.fillText(short(d), x(i), H - 4); });
}
function renderTable() {
  const ds = dates().reverse(), t = $("#tbl");
  if (!ds.length) { t.innerHTML = "<tr><td>Še ni vnosov.</td></tr>"; return; }
  t.innerHTML = `<tr><th>Datum</th><th>Odmerki</th><th class="num">Spanje</th><th class="num">Flow</th><th class="num">Povp.</th><th></th></tr>` +
    ds.map(d => { const e = db[d]; return `<tr><td>${short(d)}</td><td>${e.took ? (e.doses ?? 1) : "–"}</td><td class="num">${e.sleep == null ? "–" : +e.sleep}</td><td class="num">${e.flow == null ? "–" : +e.flow}</td><td class="num"><b>${fmt(score(e, "__all"))}</b></td><td><button class="link" data-d="${d}">uredi</button></td></tr>`; }).join("");
  t.querySelectorAll(".link").forEach(b => b.addEventListener("click", () => { $("#date").value = b.dataset.d; fill(b.dataset.d); showView("v-entry"); }));
}

/* ---------- obvestila (Web Push prek strežnika PUSH_URL) ---------- */
const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function pushReminders() {
  const times = {}, list = [];
  DOSES.forEach(([k, l]) => { const t = $("#rem-" + k).value; times[k] = t; if (t) list.push({ t, title: program.name + ": " + l.toLowerCase(), body: "Vzemi odmerek in ga označi v dnevniku." }); });
  const lt = $("#rem-log").value; times.log = lt;
  if (lt) list.push({ t: lt, title: "Dnevnik: oceni današnji dan", body: "Ena minuta." });
  meta.reminders = times; saveMeta();
  return list;
}
function renderPush(msg) {
  const box = $("#push-box"), st = $("#push-status"), btn = $("#push-btn");
  box.hidden = !PUSH_URL; if (!PUSH_URL) return;
  btn.hidden = !pushSupported; $("#push-off").hidden = !(pushSupported && meta.push);
  btn.textContent = meta.push ? "Posodobi obvestila" : "Vklopi obvestila";
  if (msg) st.textContent = msg;
  else if (!pushSupported) st.textContent = isIOS && !standalone() ? "Na iPhonu obvestila delujejo šele, ko aplikacijo dodaš na začetni zaslon in jo odpreš prek ikone." : "Ta brskalnik ne podpira obvestil. Uporabi koledar spodaj.";
  else st.textContent = meta.push ? "Obvestila so vklopljena. Po spremembi ur tapni Posodobi." : "Telefon te vpraša za dovoljenje. Potrdi ga.";
}
async function pushCall(path, body) {
  const r = await fetch(PUSH_URL + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
async function enablePush(quiet) {
  try {
    const perm = quiet ? Notification.permission : await Notification.requestPermission();
    if (perm !== "granted") { if (!quiet) renderPush("Obvestila so blokirana. Dovoli jih v nastavitvah telefona."); return; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const key = (await (await fetch(PUSH_URL + "/key")).json()).key.replace(/-/g, "+").replace(/_/g, "/");
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key), c => c.charCodeAt(0)) });
    }
    const res = await pushCall("/subscribe", { uid: meta.uid, sub: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, reminders: pushReminders() });
    if (!res.ok) throw new Error("push " + (res.push || res.error));
    meta.push = true; saveMeta(); renderPush();
    if (!quiet) toast("Vklopljeno. Prišlo bo potrdilno obvestilo.");
  } catch (e) { if (!quiet) renderPush("Ni uspelo. Preveri povezavo in poskusi znova."); }
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    await pushCall("/unsubscribe", { uid: meta.uid });
  } catch (e) { /* strežnik mrtvo naročnino pobriše sam */ }
  meta.push = false; saveMeta(); renderPush();
}

/* ---------- pošiljanje Fungalistu ---------- */
const syncOn = () => !!SYNC_URL && meta && meta.share;
function post(body) {
  /* text/plain + no-cors: Google Apps Script sprejme zahtevek brez preverjanja CORS. */
  return fetch(SYNC_URL, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
}
let syncing = false;
async function syncAll() {
  if (!syncOn() || syncing || !navigator.onLine) { renderSync(); return; }
  syncing = true;
  const state = readJSON(SYNC_KEY, {});
  try {
    for (const p of PROGRAMS) {
      const log = p.id === program.id ? db : readJSON(p.storageKey, {});
      for (const d of Object.keys(log)) {
        if (!DATE_RE.test(d) || state[p.id + "|" + d] === log[d].saved) continue;
        const cs = ((meta.custom || {})[p.id] || []).filter(c => typeof log[d][c.k] === "number").map(c => ({ l: c.l, v: log[d][c.k] }));
        await post({ v: 1, action: "upsert", uid: meta.uid, program: p.id, date: d, entry: log[d], custom: cs });
        state[p.id + "|" + d] = log[d].saved; writeJSON(SYNC_KEY, state);
      }
    }
    /* vprašalnik in cilji: pošlje se ob vsaki spremembi */
    const pk = "profile|" + program.id, stamp = (meta.profile || {}).done;
    if (stamp && state[pk] !== stamp) {
      const names = Object.fromEntries(metrics().map(([k, l]) => [k, l])), rh = meta.profile.rhythm || {};
      await post({ v: 1, action: "profile", uid: meta.uid, program: program.id, note: meta.profile.note || "",
        rhythm: Object.fromEntries(RHYTHM.map(([k, , o]) => [k, rh[k] != null ? o[rh[k]] : ""])),
        goals: Object.entries(goals()).filter(([k]) => names[k]).map(([k, g]) => ({ k, l: names[k], start: g.start, target: g.target })) });
      state[pk] = stamp; writeJSON(SYNC_KEY, state);
    }
  } catch (e) { /* brez povezave: poskusi ob naslednjem odprtju */ }
  syncing = false; renderSync();
}
function pending() {
  const state = readJSON(SYNC_KEY, {}); let n = 0;
  PROGRAMS.forEach(p => { const log = readJSON(p.storageKey, {}); Object.keys(log).forEach(d => { if (DATE_RE.test(d) && state[p.id + "|" + d] !== log[d].saved) n++; }); });
  return n;
}
function renderSync() {
  const s = $("#sync-status"), t = $("#set-share");
  setTog(t, syncOn()); t.disabled = !SYNC_URL;
  if (!SYNC_URL) s.textContent = "Deljenje še ni na voljo. Vnosi ostanejo samo na tem telefonu.";
  else if (!meta.share) s.textContent = "Izklopljeno. Vnosi ostanejo samo na tem telefonu.";
  else { const n = pending(); s.textContent = n ? "Čaka na pošiljanje: " + n + ". Pošljem, ko bo povezava." : "Vsi vnosi so poslani."; }
  $("#forget").hidden = !SYNC_URL;
}
async function forgetRemote() {
  if (!SYNC_URL) return true;
  try { await post({ v: 1, action: "delete", uid: meta.uid }); localStorage.removeItem(SYNC_KEY); return true; }
  catch (e) { return false; }
}

/* ---------- izvoz ---------- */
function csv() {
  const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const head = ["datum", ...DOSES.map(d => d[1].toLowerCase()), "odmerki", ...DOSES.map(d => "kapljice_" + d[1].toLowerCase()), ...(program.items ? DOSES.flatMap(d => program.items.map(i => i.id + "_" + d[1].toLowerCase())) : []), ...DOSES.map(d => "ura_" + d[1].toLowerCase()), "odmerek_opis", "ure_spanja", "kave", "alkohol", "sport", "flow_min", ...metrics().map(m => m[0].startsWith("c_") ? m[1] : m[0]), "povprecje", "opombe"];
  const rows = dates().map(d => { const e = db[d]; return [d, ...DOSES.map(([k]) => e[k] ? 1 : 0), e.doses ?? (e.took ? 1 : 0), ...DOSES.map(([k]) => e[dk(k)] ?? ""), ...(program.items ? DOSES.flatMap(([k]) => program.items.map(i => e[dk(k) + "_" + i.id] ?? "")) : []), ...DOSES.map(([k]) => e[tk(k)] ?? ""), e.dose, e.sleep ?? "", e.coffee ?? "", e.alc ? 1 : 0, e.sport ? 1 : 0, e.flow ?? "", ...metrics().map(([k]) => e[k] ?? ""), fmt(score(e, "__all")), e.notes].map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(","); });
  return "﻿" + [head.map(q).join(","), ...rows].join("\n");
}
async function share(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function importFile(f) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const j = JSON.parse(r.result); let n = 0;
      Object.keys(j).forEach(d => { if (DATE_RE.test(d) && j[d] && typeof j[d] === "object") { db[d] = j[d]; if (!db[d].saved) db[d].saved = new Date().toISOString(); n++; } });
      if (!n) throw new Error("prazno");
      persist(); fill($("#date").value); renderStats(); syncAll(); toast("Uvoženo: " + n + " dni");
    } catch (x) { toast("Datoteka ni veljavna"); }
  };
  r.readAsText(f);
}

/* ---------- navigacija in zagon ---------- */
function showView(id) {
  $$(".tab").forEach(x => x.classList.toggle("on", x.dataset.v === id));
  $$(".view").forEach(v => v.classList.toggle("on", v.id === id));
  if (id === "v-stats") renderStats();
  if (id === "v-settings") { renderSync(); renderPush(); }
  window.scrollTo(0, 0);
}
function renderHeader() {
  $("#h-title").textContent = program.name;
  const n = dates().length;
  $("#h-sub").textContent = n ? "Dan " + n + ". Vsak dan ena minuta." : "Vsak dan ena minuta.";
}
function startApp() {
  loadProgram();
  $("#onboard").hidden = true; $("#app").hidden = false;
  if (!startApp.built) { buildForm(); startApp.built = true; }
  buildDoses(); buildMetrics();
  $("#date").max = today(); $("#date").value = today(); fill(today());
  fillPrograms($("#set-program"), program.id);
  $("#uid").textContent = meta.uid;
  renderHeader(); renderSync(); syncAll();
}
function wire() {
  $("#date").addEventListener("change", e => fill(e.target.value));
  $("#save").addEventListener("click", () => {
    const d = $("#date").value; if (!DATE_RE.test(d)) { toast("Izberi datum"); return; }
    db[d] = read(); if (!persist()) return;
    fill(d); renderHeader(); toast("Shranjeno: " + short(d)); syncAll();
  });
  $$(".tab").forEach(t => t.addEventListener("click", () => showView(t.dataset.v)));
  $("#set-program").addEventListener("change", e => { meta.program = e.target.value; saveMeta(); loadProgram(); buildDoses(); buildMetrics(); $("#date").value = today(); fill(today()); renderHeader(); toast("Dnevnik: " + program.name); if (PUSH_URL && meta.push) enablePush(true); });
  $("#set-share").addEventListener("click", () => {
    if (!SYNC_URL) return;
    meta.share = !meta.share; if (meta.share) meta.consentAt = new Date().toISOString();
    saveMeta(); renderSync(); syncAll();
  });
  $("#forget").addEventListener("click", async () => {
    if (!confirm("Fungalist izbriše vse vnose pod tvojo oznako in deljenje se izklopi. Vnosi na telefonu ostanejo.")) return;
    meta.share = false; saveMeta();
    toast(await forgetRemote() ? "Zahteva za izbris je poslana" : "Ni povezave. Poskusi znova."); renderSync();
  });
  const addC = () => { const i = $("#custom-new"); if (addCustom(i.value)) { i.value = ""; refreshMetrics(); toast("Dodano. Oceniš ga pri vnosu."); } };
  $("#custom-btn").addEventListener("click", addC);
  $("#custom-new").addEventListener("keydown", e => { if (e.key === "Enter") addC(); });
  const editIntake = () => showIntake(() => { $("#app").hidden = false; showView("v-stats"); });
  $("#set-intake").addEventListener("click", editIntake);
  $("#rep-edit").addEventListener("click", editIntake);
  $("#in-save").addEventListener("click", saveIntake);
  $("#in-skip").addEventListener("click", skipIntake);
  $("#in-back").addEventListener("click", () => { $("#intake").hidden = true; if (intakeBack) intakeBack(); });
  $("#push-btn").addEventListener("click", () => enablePush(false));
  $("#push-off").addEventListener("click", async () => { await disablePush(); toast("Obvestila so izklopljena"); });
  $("#rem-btn").addEventListener("click", () => {
    const text = reminderFile(); if (!text) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    a.download = "opomniki-" + program.id + ".ics"; document.body.appendChild(a); a.click(); a.remove();
  });
  $("#export").addEventListener("click", () => share(program.id + "-" + today() + ".csv", csv(), "text/csv"));
  $("#backup").addEventListener("click", () => share(program.id + "-backup-" + today() + ".json", JSON.stringify(db, null, 1), "application/json"));
  $("#restore").addEventListener("click", () => $("#file").click());
  $("#file").addEventListener("change", e => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ""; });
  $("#wipe").addEventListener("click", async () => {
    if (!confirm("Izbrišem vse vnose na tem telefonu" + (SYNC_URL ? " in pri Fungalistu" : "") + ". Tega ni mogoče razveljaviti.")) return;
    if (SYNC_URL && !(await forgetRemote())) { toast("Ni povezave. Izbris pri Fungalistu ni uspel, poskusi znova."); return; }
    if (PUSH_URL && meta.push) await disablePush();
    PROGRAMS.forEach(p => localStorage.removeItem(p.storageKey));
    localStorage.removeItem(META_KEY); localStorage.removeItem(SYNC_KEY);
    location.reload();
  });
  window.addEventListener("online", syncAll);
  window.addEventListener("resize", () => { if ($("#v-stats").classList.contains("on")) drawChart(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && meta) { $("#date").max = today(); syncAll(); } });
}
let onboardWired = false;
function onboard() {
  $("#onboard").hidden = false; window.scrollTo(0, 0);
  if (onboardWired) return; /* ob vrnitvi z naslednjega koraka izbire ostanejo, kot so bile */
  onboardWired = true;
  fillPrograms($("#ob-program"), PROGRAMS[0].id);
  if (!SYNC_URL) { $("#ob-share-row").hidden = true; $("#ob-share-note").hidden = true; }
  const t = $("#ob-share"); t.addEventListener("click", () => setTog(t, !isOn(t)));
  $("#ob-start").addEventListener("click", () => {
    const sh = !!SYNC_URL && isOn(t), now = new Date().toISOString(), id = $("#ob-program").value;
    if (meta && meta.uid) {
      /* vrnitev s poznejšega koraka: ista oznaka, nova izbira izdelka in elementa */
      Object.assign(meta, { program: id, share: sh, consentAt: sh ? meta.consentAt || now : null, custom: {}, goals: {} });
    } else meta = { uid: newUid(), program: id, share: sh, started: now, consentAt: sh ? now : null, custom: {} };
    program = programById(meta.program); addCustom($("#ob-custom").value);
    saveMeta(); showIntake(startApp, onboard);
  });
  $("#ob-back").addEventListener("click", () => { $("#onboard").hidden = true; $("#front").hidden = false; window.scrollTo(0, 0); });
}

/* ---------- vprašalnik: ritem življenja in cilji ---------- */
let intakeDone = null, intakeBack = null;
function goals() { return (meta.goals || {})[program.id] || {}; }
function showIntake(after, back) {
  intakeDone = after; intakeBack = back || null; $("#in-back").hidden = !back;
  const prof = meta.profile || {}, rh = prof.rhythm || {}, gs = goals();
  $("#in-rhythm").innerHTML = RHYTHM.map(([k, l, opts]) => `<div class="stack"><label for="in-${k}">${l}</label><select id="in-${k}"><option value="">izberi</option>${opts.map((o, i) => `<option value="${i}">${o}</option>`).join("")}</select></div>`).join("");
  RHYTHM.forEach(([k]) => { $("#in-" + k).value = rh[k] ?? ""; });
  const gw = $("#in-goals"); gw.innerHTML = "";
  metrics().forEach(([k, l]) => {
    const g = gs[k], d = document.createElement("div");
    d.innerHTML = `<div class="row"><label id="g-${k}-lbl">${esc(l)}</label><button class="tog" id="g-${k}" role="switch" aria-checked="false" aria-labelledby="g-${k}-lbl"></button></div>
      <div class="goal-x" id="gx-${k}" hidden>${[["gs", "Danes", g ? g.start : 4], ["gt", "Cilj", g ? g.target : 8]].map(([p, t, v]) => `<div class="m"><div class="top"><label class="lbl" for="${p}-${k}">${t}</label><div class="val" id="${p}v-${k}">${v}</div></div><input type="range" min="1" max="10" step="1" value="${v}" id="${p}-${k}"></div>`).join("")}</div>`;
    gw.appendChild(d);
    const t = $("#g-" + k); setTog(t, !!g); $("#gx-" + k).hidden = !g;
    t.addEventListener("click", () => {
      const on = !isOn(t);
      if (on && $$("#in-goals .tog.on").length >= GOALS_MAX) { toast("Največ " + GOALS_MAX + " cilji. Enega najprej izklopi."); return; }
      setTog(t, on); $("#gx-" + k).hidden = !on;
    });
    ["gs", "gt"].forEach(p => $("#" + p + "-" + k).addEventListener("input", e => { $("#" + p + "v-" + k).textContent = e.target.value; }));
  });
  $("#in-note").value = prof.note || "";
  ["#front", "#onboard", "#app"].forEach(x => { $(x).hidden = true; });
  $("#intake").hidden = false; window.scrollTo(0, 0);
}
function closeIntake() { $("#intake").hidden = true; window.scrollTo(0, 0); if (intakeDone) intakeDone(); }
function saveIntake() {
  const rh = {}, gs = {}, old = goals();
  RHYTHM.forEach(([k]) => { const v = $("#in-" + k).value; rh[k] = v === "" ? null : +v; });
  for (const [k, l] of metrics()) {
    if (!isOn($("#g-" + k))) continue;
    const start = +$("#gs-" + k).value, target = +$("#gt-" + k).value;
    if (target <= start) { toast(l + ": cilj naj bo višji od danes."); return; }
    gs[k] = { start, target, set: (old[k] || {}).set || today() };
  }
  meta.profile = { done: new Date().toISOString(), rhythm: rh, note: $("#in-note").value.trim() };
  meta.goals = meta.goals || {}; meta.goals[program.id] = gs;
  saveMeta(); closeIntake(); toast("Shranjeno"); syncAll();
}
function skipIntake() { if (!meta.profile) { meta.profile = { skipped: true }; saveMeta(); } closeIntake(); }

/* ---------- poročilo: cilji, napoved, povezave z ritmom ---------- */
function plural(n, forms) { const m = n % 100; return forms[m === 1 ? 0 : m === 2 ? 1 : m === 3 || m === 4 ? 2 : 3]; }
function dayNum(d) { return Math.round(new Date(d + "T12:00:00").getTime() / 86400000); }
function slope(pts) {
  const mx = avg(pts.map(p => p[0])), my = avg(pts.map(p => p[1]));
  const den = pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0);
  return den ? pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / den : 0;
}
function goalCard(label, g, now, pct, text) {
  return `<div class="goal"><div class="g-top"><b>${esc(label)}</b><span>${g.start} → ${now == null ? "–" : fmt(now)} → ${g.target}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div><p class="small g-legend">začetek → zdaj → cilj</p><p>${text}</p></div>`;
}
function renderReport() {
  const rated = dates().filter(d => isRated(db[d])), t = today();
  /* teden */
  const w1 = rated.filter(d => d > shiftDay(t, -7)), w0 = rated.filter(d => d > shiftDay(t, -14) && d <= shiftDay(t, -7));
  const a1 = avgOf(w1, "__all"), a0 = avgOf(w0, "__all");
  $("#rep-week").textContent = w1.length
    ? "Zadnjih 7 dni: " + w1.length + " " + plural(w1.length, ["ocenjen dan", "ocenjena dneva", "ocenjeni dnevi", "ocenjenih dni"]) + ", povprečje " + fmt(a1) + (a0 != null ? " (" + signed(a1 - a0) + " glede na teden prej)." : ".")
    : "V zadnjih 7 dneh ni ocenjenih dni.";
  /* cilji */
  const gs = goals(), names = Object.fromEntries(metrics().map(([k, l]) => [k, l])), keys = Object.keys(gs).filter(k => names[k]);
  $("#rep-goals").innerHTML = !keys.length
    ? "<p>Ciljev še nimaš. Z njimi poročilo pokaže, kje si začel, kje si in koliko še manjka.</p>"
    : keys.map(k => {
      const g = gs[k], has = rated.filter(d => typeof db[d][k] === "number"), last = has.slice(-7);
      if (last.length < 3) return goalCard(names[k], g, null, 0, "Poročilo za ta cilj pride po 3 ocenjenih dneh. Še " + (3 - last.length) + ".");
      const now = avgOf(last, k), pct = Math.max(0, Math.min(100, Math.round((now - g.start) / (g.target - g.start) * 100)));
      let msg;
      if (now >= g.target) msg = "Cilj je dosežen. Zdaj drži ritem.";
      else if (has.length < 14) msg = "Napoved pride po 14 ocenjenih dneh. Še " + (14 - has.length) + ".";
      else {
        const sl = slope(has.slice(-21).map(d => [dayNum(d), db[d][k]]));
        const weeks = sl > 0.01 ? Math.ceil((g.target - now) / sl / 7) : null;
        msg = weeks == null ? "Zadnje tri tedne stoji na mestu." : weeks > 26 ? "Premika se, a počasi. Ob tem tempu več kot pol leta." : "Ob tem tempu približno " + weeks + " " + plural(weeks, ["teden", "tedna", "tedne", "tednov"]) + " do cilja.";
      }
      return goalCard(names[k], g, now, pct, pct + " % poti. " + msg);
    }).join("");
  /* ritem: kaj si napovedal in kaj kaže dnevnik */
  const out = [], rh = (meta.profile || {}).rhythm || {}, recent = dates().slice(-14);
  const said = k => rh[k] != null ? RHYTHM.find(r => r[0] === k)[2][rh[k]] : null;
  const sl = recent.map(d => db[d].sleep).filter(v => v != null), cf = recent.map(d => db[d].coffee).filter(v => v != null), rr = recent.filter(d => isRated(db[d]));
  if (sl.length >= 3) out.push("Spanje: v dnevniku povprečno " + fmt(avg(sl)) + " ure" + (said("sleep") ? ", v vprašalniku " + said("sleep") + "." : "."));
  if (cf.length >= 3) out.push("Kava: v dnevniku povprečno " + fmt(avg(cf)) + " na dan" + (said("coffee") ? ", v vprašalniku " + said("coffee") + "." : "."));
  if (rr.length >= 7) out.push("Gibanje: " + rr.filter(d => db[d].sport).length + " od zadnjih " + rr.length + " dni" + (said("move") ? ", v vprašalniku " + said("move") + " na teden." : "."));
  /* povezave: primerjava povprečja ocen med dvema skupinama dni, vsaj 4 dni v vsaki */
  const prev = d => db[shiftDay(d, -1)];
  const found = [
    ["Manj kot 6 ur spanja", "7 ur ali več", d => db[d].sleep != null && db[d].sleep < 6, d => db[d].sleep != null && db[d].sleep >= 7],
    ["Dan po alkoholu", "Dan brez", d => !!prev(d) && prev(d).alc === true, d => !!prev(d) && prev(d).alc === false],
    ["Dan z gibanjem", "Dan brez", d => db[d].sport === true, d => db[d].sport === false],
    ["3 kave ali več", "Manj kot 3", d => db[d].coffee != null && db[d].coffee >= 3, d => db[d].coffee != null && db[d].coffee < 3]
  ].map(([la, lb, fa, fb]) => {
    const A = rated.filter(fa), B = rated.filter(fb);
    if (A.length < 4 || B.length < 4) return null;
    const a = avgOf(A, "__all"), b = avgOf(B, "__all");
    return { d: a - b, t: la + ": " + fmt(a) + " (" + A.length + " dni). " + lb + ": " + fmt(b) + " (" + B.length + " dni). Razlika " + signed(a - b) + "." };
  }).filter(x => x && Math.abs(x.d) >= 0.3).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  found.forEach(x => out.push(x.t));
  if (!found.length) out.push("Povezave z ritmom se pokažejo, ko je v vsaki skupini vsaj 4 dni. Vnašaj spanje, kavo, alkohol in gibanje.");
  $("#rep-rhythm").innerHTML = out.map(x => "<p>" + esc(x) + "</p>").join("");
}

/* ---------- namestitev na začetni zaslon ---------- */
const UA = navigator.userAgent;
const isAndroid = /Android/.test(UA);
const inAppBrowser = /Instagram|FBAN|FBAV|FB_IAB|Messenger|Line\/|TikTok/.test(UA);
const SHARE = '<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-label="ikona za deljenje"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg>';
const DOTS = '<svg class="glyph" viewBox="0 0 24 24" fill="currentColor" aria-label="tri pike"><rect x="10.5" y="4" width="3" height="3"/><rect x="10.5" y="10.5" width="3" height="3"/><rect x="10.5" y="17" width="3" height="3"/></svg>';
let installEvent = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; });
function installSteps() {
  if (inAppBrowser) return ["Ta pogled je znotraj druge aplikacije in ikone ne zna dodati.", "Tapni meni " + DOTS + " in izberi <b>Odpri v brskalniku</b>.", "Tam znova tapni <b>Dodaj na začetni zaslon</b>."];
  if (isIOS && /CriOS|FxiOS|EdgiOS/.test(UA)) return ["Tapni ikono za deljenje " + SHARE + " desno v naslovni vrstici.", "Pomakni se navzdol in izberi <b>Dodaj na začetni zaslon</b>.", "Potrdi z <b>Dodaj</b>. Ikona Dnevnik je na začetnem zaslonu."];
  if (isIOS) return ["Tapni ikono za deljenje " + SHARE + " spodaj na sredini.", "Pomakni se navzdol in izberi <b>Dodaj na začetni zaslon</b>.", "Potrdi z <b>Dodaj</b>. Ikona Dnevnik je na začetnem zaslonu."];
  if (isAndroid) return ["Tapni meni " + DOTS + " desno zgoraj.", "Izberi <b>Dodaj na začetni zaslon</b> ali <b>Namesti aplikacijo</b>.", "Potrdi. Ikona Dnevnik je na začetnem zaslonu."];
  return ["Dnevnik je narejen za telefon.", "Na telefonu odpri naslov <b>" + esc(location.host + location.pathname.replace(/\/$/, "")) + "</b>.", "Tam tapni <b>Dodaj na začetni zaslon</b>."];
}
function showInstall() {
  $("#inst-steps").innerHTML = installSteps().map((t, i) => `<div class="step"><b>Korak ${i + 1}</b><p>${t}</p></div>`).join("");
  $("#inst-native").hidden = !installEvent;
  $("#front").hidden = true; $("#install").hidden = false; window.scrollTo(0, 0);
}

/* ---------- prva stran: pozdrav, niže razlaga ---------- */
function front() {
  const known = !!(meta && meta.uid), h = new Date().getHours();
  $("#f-hello").textContent = h < 10 ? "Dobro jutro." : h < 18 ? "Dober dan." : "Dober večer.";
  let sub = "Tvoj dnevnik ob gobah.", go = "Začni";
  if (known) {
    const p = programById(meta.program), log = readJSON(p.storageKey, {});
    const n = Object.keys(log).filter(d => DATE_RE.test(d)).length, t = log[today()], done = isRated(t);
    const state = done ? "Danes je že vneseno." : t && t.took ? "Odmerki danes: " + t.doses + ". Ocene še čakajo." : "Danes še ni vnosa.";
    sub = p.name + (n ? ", dan " + (t ? n : n + 1) + ". " : ". ") + state;
    go = done ? "Odpri dnevnik" : "Vnesi današnji dan";
  }
  $("#f-sub").textContent = sub;
  /* v brskalniku na telefonu je prvi korak namestitev; vnosi iz zavihka se v ikono ne prenesejo */
  const needInstall = !standalone() && (isIOS || isAndroid);
  $("#f-install").hidden = !needInstall;
  $("#f-install").addEventListener("click", showInstall);
  $("#inst-close").addEventListener("click", () => { $("#install").hidden = true; $("#front").hidden = false; window.scrollTo(0, 0); });
  $("#inst-go").addEventListener("click", async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice; installEvent = null; $("#inst-native").hidden = true; });
  $$(".f-go").forEach(b => { b.textContent = go; b.addEventListener("click", () => {
    $("#front").hidden = true; window.scrollTo(0, 0);
    if (known) startApp(); else onboard();
  }); });
  if (needInstall) { const b = $(".front-hero .f-go"); b.classList.add("ghost"); b.textContent = "Nadaljuj v brskalniku"; }
  $("#front").hidden = false;
}

wire();
front();
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
