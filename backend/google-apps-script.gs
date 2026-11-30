/**
 * Fungalist dnevnik: sprejem vnosov v Google Sheet.
 *
 * Postavitev:
 * 1. Odpri Google Sheet, kamor naj se zbirajo podatki. Razširitve > Apps Script.
 * 2. Prilepi to datoteko namesto privzete kode in shrani.
 * 3. Uvedi > Nova uvedba > Spletna aplikacija. Izvedi kot: jaz. Dostop: vsi.
 * 4. Naslov, ki se konča z /exec, vpiši v programs.js kot SYNC_URL.
 *
 * Vsak vnos je ena vrstica; ponoven vnos istega dne isto vrstico prepiše.
 */
var SHEET = "vnosi";
var SLOTS = ["m", "n", "a", "e"];
var per = function (p, suffix) { return SLOTS.map(function (x) { return p + x + (suffix || ""); }); };
var FIELDS = per("took_").concat(["doses", "dose"], per("drops_"), per("drops_", "_bradovec"), per("drops_", "_reishi"), per("time_"), [ "sleep", "coffee", "alc", "sport", "flow",
  "anx", "eff", "hook", "switch", "energy", "off", "clarity", "social", "morning", "memory", "drive", "mood", "sleepq", "health",
  "notes", "custom", "saved"]);
var HEAD = ["uid", "program", "date"].concat(FIELDS).concat(["received"]);
var PROGRAMS = ["bradovec", "reishi", "paket", "adaptogenius", "cognigenius", "somnigenius"];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var b = JSON.parse(e.postData.contents);
    if (!/^[0-9a-f]{16}$/.test(b.uid)) return out("bad uid");
    var sh = sheet();
    if (b.action === "delete") { removeUid(sh, b.uid); removeUid(profileSheet(), b.uid); return out("deleted"); }
    if (b.action === "profile") return saveProfile(b);
    if (b.action !== "upsert" || PROGRAMS.indexOf(b.program) < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !b.entry) return out("bad request");
    /* lastni elementi stranke: [{l: ime, v: ocena}] kot besedilo v enem stolpcu */
    b.entry.custom = JSON.stringify((b.custom || []).slice(0, 10).map(function (c) { return { l: String(c.l).slice(0, 40), v: Number(c.v) }; }));
    var row = [b.uid, b.program, b.date].concat(FIELDS.map(function (f) { return clean(b.entry[f]); })).concat([new Date().toISOString()]);
    var at = find(sh, b.uid, b.program, b.date);
    if (at) sh.getRange(at, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    return out("ok");
  } catch (err) {
    return out("error");
  } finally {
    lock.releaseLock();
  }
}

/* Vprašalnik in cilji: ena vrstica na stranko in izdelek, na listu "profili". */
var PROFILE_HEAD = ["uid", "program", "sleep", "coffee", "move", "work", "stress", "note", "goals", "received"];
function profileSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName("profili") || ss.insertSheet("profili");
  if (sh.getLastRow() === 0) { sh.appendRow(PROFILE_HEAD); sh.setFrozenRows(1); }
  return sh;
}
function saveProfile(b) {
  if (PROGRAMS.indexOf(b.program) < 0) return out("bad request");
  var r = b.rhythm || {}, sh = profileSheet();
  var goals = JSON.stringify((b.goals || []).slice(0, 5).map(function (g) { return { k: String(g.k).slice(0, 20), l: String(g.l).slice(0, 40), start: Number(g.start), target: Number(g.target) }; }));
  var row = [b.uid, b.program, clean(r.sleep), clean(r.coffee), clean(r.move), clean(r.work), clean(r.stress), clean(b.note), goals, new Date().toISOString()];
  var n = sh.getLastRow(), at = 0;
  if (n > 1) { var v = sh.getRange(2, 1, n - 1, 2).getDisplayValues(); for (var i = 0; i < v.length; i++) if (v[i][0] === b.uid && v[i][1] === b.program) at = i + 2; }
  if (at) sh.getRange(at, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return out("ok");
}

function sheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) { sh.appendRow(HEAD); sh.setFrozenRows(1); sh.getRange("C:C").setNumberFormat("@"); }
  return sh;
}
/* Besedilo skrajša in mu odvzame možnost, da bi ga Sheet izvedel kot formulo. */
function clean(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  var s = String(v).slice(0, 2000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function find(sh, uid, program, date) {
  var n = sh.getLastRow();
  if (n < 2) return 0;
  var v = sh.getRange(2, 1, n - 1, 3).getDisplayValues();
  for (var i = 0; i < v.length; i++) if (v[i][0] === uid && v[i][1] === program && v[i][2] === date) return i + 2;
  return 0;
}
function removeUid(sh, uid) {
  var n = sh.getLastRow();
  if (n < 2) return;
  var v = sh.getRange(2, 1, n - 1, 1).getDisplayValues();
  for (var i = v.length - 1; i >= 0; i--) if (v[i][0] === uid) sh.deleteRow(i + 2);
}
function out(t) { return ContentService.createTextOutput(t); }
