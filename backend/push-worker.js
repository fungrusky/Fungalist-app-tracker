/**
 * Fungalist dnevnik: strežnik za obvestila (Cloudflare Worker + D1).
 *
 * Hrani samo naslov telefona za obvestila, časovni pas in ure opomnikov. Nobenih ocen.
 * Vsako minuto preveri, komu je treba poslati opomnik, in ga pošlje prek Web Push.
 *
 * Vezave: DB (D1). Spremenljivki: ALLOWED_ORIGINS (z vejico ločeni naslovi aplikacije),
 * CONTACT (https naslov ali mailto za ponudnike obvestil).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const BATCH = 40; /* brezplačni paket dovoli 50 zunanjih zahtevkov na zagon */
const enc = new TextEncoder();

/* ---------- pomožne ---------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}

/* ---------- shema in ključ VAPID ---------- */
async function setup(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS subs (uid TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, tz TEXT NOT NULL, updated TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS rem (uid TEXT NOT NULL, t TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS rem_t ON rem (t)"),
    db.prepare("CREATE INDEX IF NOT EXISTS rem_uid ON rem (uid)"),
    db.prepare("CREATE TABLE IF NOT EXISTS q (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, due INTEGER NOT NULL)")
  ]);
}
/* Ključ nastane na strežniku ob prvem klicu in ga nikoli ne zapusti. */
async function vapid(db) {
  let row = await db.prepare("SELECT v FROM config WHERE k = 'vapid'").first();
  if (!row) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    await db.prepare("INSERT OR IGNORE INTO config (k, v) VALUES ('vapid', ?)").bind(JSON.stringify(jwk)).run();
    row = await db.prepare("SELECT v FROM config WHERE k = 'vapid'").first();
  }
  const jwk = JSON.parse(row.v);
  const pub = b64u(concat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y)));
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { pub, key };
}

/* ---------- Web Push (RFC 8291 šifriranje, RFC 8292 VAPID) ---------- */
async function encrypt(sub, text) {
  const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode("WebPush: info\0"), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(enc.encode(text), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, body);
}
async function sendPush(env, v, sub, payload) {
  const url = new URL(sub.endpoint);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: url.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.CONTACT || "https://www.fungalist.si" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, enc.encode(head + "." + claims));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high", Authorization: "vapid t=" + head + "." + claims + "." + b64u(sig) + ", k=" + v.pub },
    body: await encrypt(sub, JSON.stringify(payload))
  });
  return res.status;
}
/* Pošlje in ob mrtvem naslovu (404/410) naročnino pobriše. */
async function deliver(env, v, sub, payload) {
  let status = 0;
  try { status = await sendPush(env, v, sub, payload); } catch (e) { status = 0; }
  if (status === 404 || status === 410) await forget(env.DB, sub.uid);
  return status;
}
async function forget(db, uid) {
  await db.batch([db.prepare("DELETE FROM rem WHERE uid = ?").bind(uid), db.prepare("DELETE FROM subs WHERE uid = ?").bind(uid), db.prepare("DELETE FROM q WHERE uid = ?").bind(uid)]);
}

/* ---------- urnik ---------- */
function localTime(tz, ms) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  return p.find(x => x.type === "hour").value + ":" + p.find(x => x.type === "minute").value;
}
async function tick(env, ms) {
  const db = env.DB;
  await setup(db);
  const zones = (await db.prepare("SELECT DISTINCT tz FROM subs").all()).results;
  for (const { tz } of zones) {
    let t; try { t = localTime(tz, ms); } catch (e) { continue; }
    await db.prepare("INSERT INTO q (uid, title, body, due) SELECT rem.uid, rem.title, rem.body, ? FROM rem JOIN subs ON subs.uid = rem.uid WHERE subs.tz = ? AND rem.t = ?").bind(ms, tz, t).run();
  }
  await db.prepare("DELETE FROM q WHERE due < ?").bind(ms - 30 * 60000).run();
  const due = (await db.prepare("SELECT q.id, q.title, q.body, subs.uid, subs.endpoint, subs.p256dh, subs.auth FROM q JOIN subs ON subs.uid = q.uid ORDER BY q.id LIMIT ?").bind(BATCH).all()).results;
  if (!due.length) return 0;
  const v = await vapid(db);
  await Promise.all(due.map(r => deliver(env, v, r, { title: r.title, body: r.body })));
  await db.prepare("DELETE FROM q WHERE id IN (" + due.map(() => "?").join(",") + ")").bind(...due.map(r => r.id)).run();
  return due.length;
}

/* ---------- HTTP ---------- */
function cors(env, req) {
  const origin = req.headers.get("Origin") || "";
  const ok = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).includes(origin);
  return { "Access-Control-Allow-Origin": ok ? origin : "null", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}
const clip = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

export default {
  async fetch(req, env) {
    const h = cors(env, req), url = new URL(req.url);
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...h, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    try {
      await setup(env.DB);
      if (req.method === "GET" && url.pathname === "/key") return json({ key: (await vapid(env.DB)).pub });
      if (req.method !== "POST") return json({ error: "not found" }, 404);
      if (h["Access-Control-Allow-Origin"] === "null") return json({ error: "origin" }, 403);
      const b = await req.json();
      if (!/^[0-9a-f]{16}$/.test(b.uid || "")) return json({ error: "uid" }, 400);

      if (url.pathname === "/unsubscribe") { await forget(env.DB, b.uid); return json({ ok: true }); }

      if (url.pathname === "/subscribe") {
        const s = b.sub || {}, k = s.keys || {};
        let ep; try { ep = new URL(s.endpoint); } catch (e) { return json({ error: "endpoint" }, 400); }
        const hostOk = ep.protocol === "https:" && PUSH_HOSTS.some(r => r.test(ep.hostname));
        if (!hostOk && !(env.TEST_PUSH_HOST && ep.host === env.TEST_PUSH_HOST)) return json({ error: "endpoint" }, 400);
        if (typeof k.p256dh !== "string" || typeof k.auth !== "string" || unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length !== 16) return json({ error: "keys" }, 400);
        try { localTime(b.tz, Date.now()); } catch (e) { return json({ error: "tz" }, 400); }
        const rems = (Array.isArray(b.reminders) ? b.reminders : []).filter(r => r && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.t)).slice(0, 8);
        const db = env.DB;
        await db.batch([
          db.prepare("INSERT INTO subs (uid, endpoint, p256dh, auth, tz, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, tz = excluded.tz, updated = excluded.updated")
            .bind(b.uid, ep.href, k.p256dh, k.auth, b.tz, new Date().toISOString()),
          db.prepare("DELETE FROM rem WHERE uid = ?").bind(b.uid),
          ...rems.map(r => db.prepare("INSERT INTO rem (uid, t, title, body) VALUES (?, ?, ?, ?)").bind(b.uid, r.t, clip(r.title, 60) || "Fungalist dnevnik", clip(r.body, 120)))
        ]);
        /* takojšnje potrdilo, da stranka vidi, da obvestila delujejo */
        const status = await deliver(env, await vapid(db), { uid: b.uid, endpoint: ep.href, p256dh: k.p256dh, auth: k.auth },
          { title: "Obvestila so vklopljena", body: rems.length ? "Opomniki: " + rems.map(r => r.t).join(", ") : "Ni izbranih ur." });
        return json({ ok: status >= 200 && status < 300, push: status, reminders: rems.length });
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: "server" }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, event.scheduledTime));
  }
};
