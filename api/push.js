'use strict';
/* Web Push for HafenCity U12 coach messages.
   - Subscriptions are stored encrypted in Supabase coach_store
     (key push_subscriptions_v1); only this function can decrypt them.
   - VAPID + decryption private keys live only in Vercel env vars.
   - A push is sent only for a message that already exists in
     kid_messages, once per message id, with a generic payload
     (no message title/body leaves the app).
   - Coach RSVP alerts are the one detailed exception, at the coach's
     request: boy + coming/excused + session date/time, only to his
     enrolled coach devices and paired watch helper. */
const crypto = require('crypto');

const SB = process.env.STORE_SB_BASE || 'https://opomryumeppnrzeoopfc.supabase.co/rest/v1/';
/* Server key only from Vercel env (Production). Never embed or fall back
   to the publishable key: missing env fails closed below. New sb_secret_
   keys are opaque and belong in the apikey header alone; a legacy
   service_role JWT also needs Authorization: Bearer. */
const SB_KEY = process.env.SUPABASE_SECRET_KEY || '';
function sbHeaders(extra) {
  const h = Object.assign({ apikey: SB_KEY }, extra || {});
  if (SB_KEY && !SB_KEY.startsWith('sb_')) h.Authorization = 'Bearer ' + SB_KEY;
  return h;
}
const SUBS_KEY = 'push_subscriptions_v1';
const SENT_KEY = 'push_sent_v1';
/* Android watch-helper: pairing code (one-time, hashed) + device tokens
   (hashed) + coach event feed. The feed is encrypted at rest below and
   readable only with a paired helper token; message text never enters it. */
const HELPER_KEY = 'coach_helper_v1';
function sha256hex(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
async function helperState() {
  const st = (await sbGet(HELPER_KEY)) || {};
  st.devices = Array.isArray(st.devices) ? st.devices : [];
  st.events = Array.isArray(st.events) ? st.events : [];
  return st;
}
const COACH_ID = '__coach__';
const PLAYERS = ['Gulien','Navin','Mio','Fritz','Ibrahim','Freddy','Baran','Raysa','Dereck','Charlie','Tim','Luan','Vincent','Trainer (Test)'];
const PUSH_HOSTS = [
  /(^|\.)fcm\.googleapis\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.microsoft\.com$/
];

function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function storeSecret() {
  const s = process.env.STORE_SECRET || process.env.VAPID_PRIVATE_KEY || '';
  const p = process.env.PUSH_DECRYPT_PRIVATE_JWK || '';
  if (!s && !p) return null;
  return crypto.createHash('sha256').update('u12-store-v1:' + s + ':' + p).digest();
}
function verifyTokenPayload(token) {
  try {
    const sec = storeSecret(); if (!sec) return null;
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const expect = crypto.createHmac('sha256', sec).update(parts[0]).digest('base64url');
    if (parts[1].length !== expect.length ||
        !crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now() || payload.preview === true) return null;
    return payload;
  } catch (e) { return null; }
}
function isOwnerPayload(p) {
  return !!(p && ((Array.isArray(p.roles) && p.roles.includes('owner')) ||
    (p.role === 'coach' && Array.isArray(p.roles) && p.roles.includes('club_admin') &&
     (p.team || 'u12') === 'u12')));
}
async function teamIsActivePush(team) {
  if (!team || team === 'u12') return true;
  const registry = (await sbGet('club_teams_v1')) || [];
  const row = (Array.isArray(registry) ? registry : []).find((t) => t.slug === team);
  return !!row && row.active !== false;
}
/* Coach tokens are revalidated against the account record on every
   use (C4): account exists, active, same team, same session_version,
   team still active, never a preview token. */
async function verifyCoachAuth(token) {
  const p = verifyTokenPayload(token);
  if (!p || p.role !== 'coach') return null;
  if (isOwnerPayload(p)) {
    const rec = await sbGet('trainer_server_pin_v1');
    if (!rec || !rec.hash) return null;
    if ((Number(rec.session_version) || 0) !== (Number(p.sv) || 0)) return null;
    return Object.assign({}, p, { team: p.team || 'u12', owner: true });
  }
  const coaches = (await sbGet('club_coaches_v1')) || {};
  const acc = coaches[p.name];
  if (!acc || acc.active === false) return null;
  if (acc.team !== p.team) return null;
  if ((Number(acc.session_version) || 0) !== (Number(p.sv) || 0)) return null;
  if (!(await teamIsActivePush(acc.team))) return null;
  return p;
}
/* Kid subscription needs a live kid session for that same player (H4). */
async function verifyKidAuth(token) {
  const p = verifyTokenPayload(token);
  if (!p || p.role !== 'kid') return null;
  const reg = (await sbGet('club_players_v1')) || {};
  const player = (reg.players || []).find((x) =>
    (p.player_id && x.id === p.player_id) || (!p.player_id && p.login && x.login === p.login));
  if (!player || player.active === false || player.status === 'pending') return null;
  if (player.team !== (p.team || 'u12')) return null;
  if ((Number(player.session_version) || 0) !== (Number(p.sv) || 0)) return null;
  if (!(await teamIsActivePush(player.team))) return null;
  return Object.assign({}, p, { player });
}
function unb64u(s) { return Buffer.from(String(s || ''), 'base64url'); }
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
async function sbGet(key) {
  const r = await fetch(SB + 'coach_store?select=value&key=eq.' + encodeURIComponent(key), {
    headers: sbHeaders()
  });
  if (!r.ok) throw new Error('db ' + r.status);
  const rows = await r.json();
  const value = rows && rows.length ? rows[0].value : null;
  /* kid_messages may be AES-GCM encrypted at rest by api/store.js */
  if (value && typeof value === 'object' && value.__enc === 1) {
    const secret = crypto.createHash('sha256')
      .update('u12-store-v1:' + (process.env.STORE_SECRET || process.env.VAPID_PRIVATE_KEY || '') +
        ':' + (process.env.PUSH_DECRYPT_PRIVATE_JWK || '')).digest();
    const ct = Buffer.from(value.ct, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', secret, Buffer.from(value.iv, 'base64url'));
    decipher.setAuthTag(ct.subarray(ct.length - 16));
    return JSON.parse(Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]).toString('utf8'));
  }
  return value;
}
const ENCRYPTED_KEYS = new Set([HELPER_KEY, 'coach_notify_v1', 'kid_notify_v1']);
function encryptValue(value) {
  const secret = crypto.createHash('sha256')
    .update('u12-store-v1:' + (process.env.STORE_SECRET || process.env.VAPID_PRIVATE_KEY || '') +
      ':' + (process.env.PUSH_DECRYPT_PRIVATE_JWK || '')).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { __enc: 1, iv: iv.toString('base64url'), ct: ct.toString('base64url') };
}
async function sbSet(key, value) {
  const stored = ENCRYPTED_KEYS.has(key) ? encryptValue(value) : value;
  const r = await fetch(SB + 'coach_store?on_conflict=key', {
    method: 'POST',
    headers: sbHeaders({
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    }),
    body: JSON.stringify([{ key, value: stored, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('db write ' + r.status);
}

/* ---- subscription decryption (ECDH P-256 + HKDF + AES-256-GCM) ---- */
function decryptRecord(rec) {
  const privJwk = JSON.parse(process.env.PUSH_DECRYPT_PRIVATE_JWK || '{}');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(unb64u(privJwk.d));
  const shared = ecdh.computeSecret(unb64u(rec.epk));
  const key = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from('u12-push-sub-v1'), Buffer.from('subscription'), 32));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, unb64u(rec.iv));
  const ct = unb64u(rec.ct);
  decipher.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}
async function knownPlayer(player, team) {
  if (player === COACH_ID) return true;
  try {
    const reg = (await sbGet('club_players_v1')) || {};
    return (reg.players || []).some((x) => x && x.team === (team || 'u12') &&
      x.active !== false && x.status !== 'pending' &&
      (x.login === player || x.name === player || x.id === player));
  } catch (e) { return false; }
}
function validSubscription(sub, player) {
  if (!sub || sub.player !== player) return false;
  let u;
  try { u = new URL(sub.endpoint); } catch (e) { return false; }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(u.hostname))) return false;
  const p256 = unb64u(sub.keys && sub.keys.p256dh);
  const auth = unb64u(sub.keys && sub.keys.auth);
  return p256.length === 65 && p256[0] === 4 && auth.length >= 16 && auth.length <= 64;
}

/* ---- Web Push payload encryption (RFC 8291, aes128gcm) ---- */
function encryptPayload(sub, payload) {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, info, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const plain = Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])]);
  const ct = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ct]);
}
function vapidHeader(endpoint) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: 'https://hafencity-u12-vercel1.vercel.app/'
  }));
  const pub = unb64u(process.env.VAPID_PUBLIC_KEY);
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)),
    d: process.env.VAPID_PRIVATE_KEY
  };
  const key = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + body + '.' + b64u(sig) + ', k=' + process.env.VAPID_PUBLIC_KEY;
}
async function sendOne(sub, payload, topic, urgency) {
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidHeader(sub.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400', Urgency: urgency || 'high', Topic: topic
    },
    body: encryptPayload(sub, payload)
  });
  return r.status;
}

/* tiny in-memory rate limit (per warm instance) */
const hits = new Map();
function rateLimited(ip, action, max) {
  const k = ip + ':' + action, now = Date.now();
  const arr = (hits.get(k) || []).filter((t) => now - t < 60000);
  arr.push(now); hits.set(k, arr);
  return arr.length > max;
}
const sendingNow = new Set();

/* Specific, branded, non-repetitive titles: Chrome's on-device spam
   protection flags generic identical notifications from unknown origins. */
const COACH_TITLE = {
  message: 'HafenCity U12 — رسالة جديدة للمدرب',
  feedback: 'HafenCity U12 — إجابة بعد التمرين',
  rsvp: 'HafenCity U12 — رد حضور جديد',
  game: 'HafenCity U12 — نشاط بلعبة التكتيك',
  test: 'HafenCity U12 — اختبار إشعارات المدرب',
  'player-request': 'HafenCity U12 — طلب حساب لاعب جديد'
};
const COACH_TEXT = {
  message: 'أحد لاعبي فريقك بعتلك رسالة. افتح تطبيق المدرب لقراءتها.',
  feedback: 'أحد لاعبي فريقك جاوب على أسئلة ما بعد التمرين.',
  rsvp: 'أحد لاعبي فريقك رد على حضور التمرين الجاي.',
  game: 'أحد لاعبي فريقك لعب بلعبة التكتيك Spiel klug.',
  test: 'هاد إشعار اختبار طلبتو أنت من تطبيق المدرب، والإشعارات شغالة.',
  'player-request': 'في لاعب عمل بروفايل وبانتظار قبولك. افتح تطبيق المدرب لقبول الطلب أو رفضه.'
};
const COACH_THROTTLE_MS = { message: 2 * 60000, feedback: 10 * 60000, rsvp: 0, game: 6 * 3600000, test: 60000, 'player-request': 0 };
function coachNotification(type, detail) {
  if (type === 'rsvp' && detail && PLAYERS.includes(detail.player) &&
      ['zusage', 'absage'].includes(detail.status) &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(detail.sessionDate || ''))) {
    const d = new Date(detail.sessionDate + 'T12:00:00Z');
    if (!isNaN(d)) {
      const weekday = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', timeZone: 'UTC' }).format(d);
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const coming = detail.status === 'zusage';
      return {
        title: detail.player + (coming ? ' جاي' : ' معتذر') + ' — ' + weekday + ' ' + dd + '.' + mm,
        body: 'تمرين ' + weekday + ' ' + dd + '.' + mm + '.' + d.getUTCFullYear() + ' · 18:30–20:00'
      };
    }
  }
  return { title: COACH_TITLE[type] || COACH_TITLE.message,
    body: COACH_TEXT[type] || COACH_TEXT.message };
}
async function sendCoachPush(type, eventId, kidHash, detail) {
  const note = coachNotification(type, detail);
  const state = (await sbGet('coach_notify_v1')) || {};
  state.last = state.last || {}; state.seen = state.seen || [];
  if (state.seen.includes(eventId)) return { duplicate: true, sent: 0 };
  const throttleKey = type + ':' + (kidHash || 'all');
  const wait = COACH_THROTTLE_MS[type] || 0;
  if (wait && state.last[throttleKey] && Date.now() - state.last[throttleKey] < wait) {
    return { throttled: true, sent: 0 };
  }
  /* Log to the watch-helper feed first, so the native Android helper
     alerts even when no web-push device exists. The same title/body go
     to the watch, so name, answer, date and time survive Mi Fitness. */
  try {
    const hs = await helperState();
    hs.events = hs.events.concat([{
      id: eventId, type: type, at: Date.now(),
      title: note.title,
      body: note.body
    }]).slice(-50);
    await sbSet(HELPER_KEY, hs);
  } catch (e) { /* web push below must not depend on the helper feed */ }
  const list = (await sbGet(SUBS_KEY)) || [];
  const eventTeam = (detail && detail.team) || 'u12';
  const targets = (Array.isArray(list) ? list : []).filter((r) =>
    r && r.player === COACH_ID && (r.team || 'u12') === eventTeam);
  const payload = JSON.stringify({
    title: note.title, body: note.body,
    url: '/trainer-2e871dd2/',
    /* Unique tag per event: a same-tag update can be treated as silent
       by phone/watch mirroring even with renotify. */
    tag: 'coach-' + type + '-' + sha256hex(eventId).slice(0, 10),
    icon: '/coach-avatar.jpg', image: '/coach-avatar.jpg',
    lang: 'ar', dir: 'rtl', actionLabel: 'فتح المدرب'
  });
  const topic = b64u(crypto.createHash('sha256').update(eventId).digest().subarray(0, 16));
  let ok = 0, failed = 0; const dead = new Set();
  for (const rec of targets) {
    try {
      const sub = decryptRecord(rec);
      if (!validSubscription(sub, rec.player)) { dead.add(rec.id); failed++; continue; }
      const status = await sendOne(sub, payload, topic, (type === 'test' || type === 'game') ? 'normal' : 'high');
      if (status >= 200 && status < 300) ok++;
      else { if (status === 404 || status === 410) dead.add(rec.id); failed++; }
    } catch (e) { failed++; }
  }
  if (dead.size) await sbSet(SUBS_KEY, list.filter((r) => !dead.has(r.id)));
  state.seen = state.seen.concat([eventId]).slice(-200);
  state.last[throttleKey] = Date.now();
  await sbSet('coach_notify_v1', state);
  return { sent: ok, failed, devices: targets.length };
}


/* ---- Kid notifications: training reminder, cancellation, Spiel klug
   challenge. German, generic-but-specific text built here on the server;
   no message bodies, no scores beyond the challenge round. Once per
   event id (kid_notify_v1), kids' devices only, sender excluded. ---- */
const KID_NOTIFY_KEY = 'kid_notify_v1';
const CANCELLED_KEY = 'u12_cancelled_sessions';
const WINTER_CANCELLED = new Set(['2026-12-22','2026-12-24','2026-12-29','2026-12-31']);
function isIsoDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s)); }
async function cancelledDates(team) {
  const key = (!team || team === 'u12') ? CANCELLED_KEY
    : 'team_' + team + '__' + CANCELLED_KEY;
  const v = (await sbGet(key)) || [];
  const set = new Set(WINTER_CANCELLED);
  (Array.isArray(v) ? v : []).forEach((e) => {
    const d = typeof e === 'string' ? e : (e && e.date);
    if (isIsoDate(d)) set.add(d);
  });
  return set;
}
function kidNotification(type, detail) {
  const d = detail && isIsoDate(detail.date) ? new Date(detail.date + 'T12:00:00Z') : null;
  const weekdayDe = d ? new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(d) : '';
  const ddmm = d ? String(d.getUTCDate()).padStart(2, '0') + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + '.' : '';
  if (type === 'reminder' && d) {
    const place = d.getUTCDay() === 2 ? 'Marckmannstraße 61' : 'Traglufthalle';
    return { title: 'HafenCity U12 — Heute Training um 18:30',
      body: 'Heute (' + weekdayDe + ', ' + ddmm + ') Training 18:30–20:00, ' + place + '. Bitte Zu- oder Absage in der Team-App!',
      url: '/?anmeldung=1' };
  }
  if (type === 'cancel' && d) {
    return { title: 'HafenCity U12 — Training fällt aus',
      body: 'Das Training am ' + weekdayDe + ', ' + ddmm + ' um 18:30 fällt aus. Trainer Nader meldet sich mit dem nächsten Termin.',
      url: '/' };
  }
  if (type === 'challenge' && detail) {
    const from = detail.from === 'coach' ? 'Trainer Nader' :
      ((PLAYERS.includes(detail.from) || detail.from_login) &&
       typeof detail.from === 'string' && detail.from.length <= 40 ? detail.from : null);
    if (!from) return null;
    const round = Number(detail.round);
    return { title: 'HafenCity U12 — Neue Herausforderung in Spiel klug!',
      body: 'Neue Herausforderung von ' + from +
        (Number.isInteger(round) && round >= 1 && round <= 200 ? ' (Runde ' + round + ')' : '') +
        '. Schaffst du mehr? Öffne Spiel klug!',
      url: '/spiel-klug/' };
  }
  return null;
}
async function sendKidPush(type, eventId, detail) {
  const note = kidNotification(type, detail);
  if (!note) return { sent: 0, failed: 0, devices: 0, invalid: true };
  const state = (await sbGet(KID_NOTIFY_KEY)) || {};
  state.seen = Array.isArray(state.seen) ? state.seen : [];
  if (state.seen.includes(eventId)) return { duplicate: true, sent: 0 };
  const exclude = new Set([detail && detail.from, detail && detail.from_login].filter(Boolean));
  const list = (await sbGet(SUBS_KEY)) || [];
  const eventTeam = (detail && detail.team) || 'u12';
  const targets = (Array.isArray(list) ? list : []).filter((r) =>
    r && r.player !== COACH_ID && !exclude.has(r.player) &&
    (r.team || 'u12') === eventTeam);
  const payload = JSON.stringify({
    title: note.title, body: note.body, url: note.url,
    tag: 'kid-' + type + '-' + sha256hex(eventId).slice(0, 10),
    lang: 'de', dir: 'ltr', actionLabel: 'Team-App öffnen'
  });
  const topic = b64u(crypto.createHash('sha256').update(eventId).digest().subarray(0, 16));
  let ok = 0, failed = 0; const dead = new Set();
  for (const rec of targets) {
    try {
      const sub = decryptRecord(rec);
      if (!validSubscription(sub, rec.player)) { dead.add(rec.id); failed++; continue; }
      const status = await sendOne(sub, payload, topic, type === 'challenge' ? 'normal' : 'high');
      if (status >= 200 && status < 300) ok++;
      else { if (status === 404 || status === 410) dead.add(rec.id); failed++; }
    } catch (e) { failed++; }
  }
  if (dead.size) await sbSet(SUBS_KEY, list.filter((r) => !dead.has(r.id)));
  state.seen = state.seen.concat([eventId]).slice(-300);
  await sbSet(KID_NOTIFY_KEY, state);
  return { sent: ok, failed, devices: targets.length };
}
function berlinNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date());
  const m = {}; parts.forEach((p) => { m[p.type] = p.value; });
  return { date: m.year + '-' + m.month + '-' + m.day,
    minutes: Number(m.hour) * 60 + Number(m.minute), weekday: m.weekday };
}

module.exports = async (req, res) => {
  try {
    if (!SB_KEY || !process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY ||
        !process.env.PUSH_ENCRYPT_PUBLIC_JWK || !process.env.PUSH_DECRYPT_PRIVATE_JWK) {
      return json(res, 503, { error: 'push not configured' });
    }
    const url = new URL(req.url, 'https://x');
    if (req.method === 'GET' && url.searchParams.get('action') === 'config') {
      return json(res, 200, {
        vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
        encryptPublicJwk: JSON.parse(process.env.PUSH_ENCRYPT_PUBLIC_JWK)
      });
    }
    if (req.method === 'GET' && url.searchParams.get('action') === 'training-reminder') {
      /* Fired by the coach's scheduler Tue/Thu ~17:30 Berlin. The window
         + per-date dedupe make stray or repeated calls harmless: no
         reminder outside 17:20–18:15 Berlin on a training day, and
         never for a cancelled session. */
      const now = berlinNow();
      if (!['Tue', 'Thu'].includes(now.weekday)) return json(res, 200, { ok: true, skipped: 'no training day' });
      if (now.minutes < 17 * 60 + 20 || now.minutes > 18 * 60 + 15) {
        return json(res, 200, { ok: true, skipped: 'outside reminder window' });
      }
      if ((await cancelledDates()).has(now.date)) return json(res, 200, { ok: true, skipped: 'session cancelled' });
      const r = await sendKidPush('reminder', 'reminder-' + now.date, { date: now.date });
      return json(res, 200, Object.assign({ ok: true, date: now.date }, r));
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 20000) return json(res, 413, { error: 'too big' }); }
    const data = JSON.parse(body || '{}');
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown';

    if (data.action === 'subscribe') {
      if (rateLimited(ip, 'subscribe', 20)) return json(res, 429, { error: 'rate' });
      const rec = data.record || {};
      /* Coach device: revalidated coach session, bound to his team.
         Kid device: live kid session for that same player (H4). */
      let boundTeam = null;
      if (rec.player === COACH_ID) {
        const coach = await verifyCoachAuth(data.coachToken);
        if (!coach) return json(res, 403, { error: 'coach session required' });
        boundTeam = coach.team || 'u12';
      } else {
        const kid = await verifyKidAuth(data.kidToken || data.coachToken);
        if (!kid) return json(res, 403, { error: 'kid session required' });
        if (![kid.player.name, kid.player.login, kid.player.id].includes(rec.player)) {
          return json(res, 403, { error: 'player mismatch' });
        }
        boundTeam = kid.player.team;
        rec.player = kid.player.login;
      }
      if (!/^[A-Za-z0-9_-]{16,80}$/.test(rec.id || '') || !(await knownPlayer(rec.player, boundTeam)) ||
          unb64u(rec.epk).length !== 65 || unb64u(rec.iv).length !== 12 ||
          unb64u(rec.ct).length < 80 || unb64u(rec.ct).length > 4000) {
        return json(res, 400, { error: 'bad record' });
      }
      let sub;
      try { sub = decryptRecord(rec); } catch (e) { return json(res, 400, { error: 'bad encryption' }); }
      if (!validSubscription(sub, rec.player)) return json(res, 400, { error: 'bad subscription' });
      const list = (await sbGet(SUBS_KEY)) || [];
      const clean = (Array.isArray(list) ? list : []).filter((r) => r && r.id !== rec.id);
      clean.push({
        id: rec.id, player: rec.player, team: boundTeam, epk: rec.epk, iv: rec.iv, ct: rec.ct,
        platform: ['ios', 'android', 'other'].indexOf(rec.platform) >= 0 ? rec.platform : 'other',
        created_at: new Date().toISOString()
      });
      await sbSet(SUBS_KEY, clean.slice(-200));
      return json(res, 200, { ok: true, devices: clean.filter((r) => r.player === rec.player).length });
    }

    if (data.action === 'unsubscribe') {
      if (rateLimited(ip, 'unsubscribe', 20)) return json(res, 429, { error: 'rate' });
      const list = (await sbGet(SUBS_KEY)) || [];
      const rec = (Array.isArray(list) ? list : []).find((r) => r && r.id === data.id);
      if (!rec) return json(res, 200, { ok: true, removed: 0 });
      let sub;
      try { sub = decryptRecord(rec); } catch (e) { return json(res, 400, { error: 'bad record' }); }
      const given = crypto.createHash('sha256').update(String(data.secret || '')).digest('hex');
      if (!sub.secretHash || given !== sub.secretHash) return json(res, 403, { error: 'proof' });
      await sbSet(SUBS_KEY, list.filter((r) => r.id !== data.id));
      return json(res, 200, { ok: true, removed: 1 });
    }

    if (data.action === 'send') {
      if (rateLimited(ip, 'send', 10)) return json(res, 429, { error: 'rate' });
      const messageId = String(data.messageId || '');
      if (!/^msg-[A-Za-z0-9-]{6,60}$/.test(messageId)) return json(res, 400, { error: 'bad id' });
      /* Authenticated coach or server HMAC proof only (H4): knowing a
         message id is never enough to trigger a push. */
      const secSend = storeSecret();
      const expectSend = secSend ? crypto.createHmac('sha256', secSend)
        .update('push-send:' + messageId).digest('hex') : '';
      const givenSend = String(data.proof || '');
      const proofOk = !!expectSend && givenSend.length === expectSend.length &&
        crypto.timingSafeEqual(Buffer.from(givenSend), Buffer.from(expectSend));
      if (!proofOk && !(await verifyCoachAuth(data.coachToken))) {
        return json(res, 403, { error: 'coach session required' });
      }
      if (sendingNow.has(messageId)) return json(res, 200, { ok: true, duplicate: true });
      const messages = (await sbGet('kid_messages')) || [];
      const msg = (Array.isArray(messages) ? messages : []).find((m) => m && m.id === messageId);
      if (!msg) return json(res, 404, { error: 'message not found' });
      const sent = (await sbGet(SENT_KEY)) || {};
      if (sent[messageId]) return json(res, 200, { ok: true, duplicate: true, sent: sent[messageId].sent || 0 });
      sendingNow.add(messageId);
      try {
        const list = (await sbGet(SUBS_KEY)) || [];
        let targetNames = [msg.target];
        if (msg.target && msg.target !== 'all') {
          try {
            const reg = (await sbGet('club_players_v1')) || {};
            const hit = (reg.players || []).find((x) => x && x.team === 'u12' &&
              (x.login === msg.target || x.id === msg.target));
            if (hit) targetNames = [hit.login, hit.id, hit.name];
          } catch (e) { /* fall back to exact target match */ }
        }
        const targets = (Array.isArray(list) ? list : []).filter((r) =>
          r && (msg.target === 'all' || targetNames.indexOf(r.player) >= 0));
        const payload = JSON.stringify({
          title: 'HafenCity U12 — Nachricht von Trainer Nader',
          body: 'Dein Trainer hat dir geschrieben. Öffne die Team-App und tippe auf Nachrichten.',
          url: '/?nachrichten=1', tag: messageId, lang: 'de', dir: 'ltr', actionLabel: 'Team-App öffnen'
        });
        const topic = b64u(crypto.createHash('sha256').update(messageId).digest().subarray(0, 16));
        let ok = 0, failed = 0; const dead = new Set();
        for (const rec of targets) {
          try {
            const sub = decryptRecord(rec);
            if (!validSubscription(sub, rec.player)) { dead.add(rec.id); failed++; continue; }
            const status = await sendOne(sub, payload, topic);
            if (status >= 200 && status < 300) ok++;
            else if (status === 404 || status === 410) { dead.add(rec.id); failed++; }
            else failed++;
          } catch (e) { failed++; }
        }
        if (dead.size) await sbSet(SUBS_KEY, list.filter((r) => !dead.has(r.id)));
        sent[messageId] = { at: new Date().toISOString(), sent: ok, failed, devices: targets.length };
        const keys = Object.keys(sent).sort();
        while (keys.length > 100) delete sent[keys.shift()];
        await sbSet(SENT_KEY, sent);
        return json(res, 200, { ok: true, sent: ok, failed, devices: targets.length, removed: dead.size });
      } finally { sendingNow.delete(messageId); }
    }
    if (data.action === 'coach-test') {
      const coach = await verifyCoachAuth(data.coachToken);
      if (!coach) return json(res, 403, { error: 'coach session required' });
      if (rateLimited(ip, 'coach-test', 5)) return json(res, 429, { error: 'rate' });
      const r = await sendCoachPush('test', 'coach-test-' + Date.now(), '',
        { team: coach.team || 'u12' });
      return json(res, 200, Object.assign({ ok: true }, r));
    }
    if (data.action === 'coach-event') {
      const type = String(data.type || '');
      const eventId = String(data.eventId || '');
      if (!['message', 'rsvp', 'game', 'feedback', 'player-request'].includes(type) || !/^[A-Za-z0-9:_-]{4,120}$/.test(eventId)) {
        return json(res, 400, { error: 'bad event' });
      }
      const detail = data.detail || null;
      const sec = storeSecret();
      const expect = sec ? crypto.createHmac('sha256', sec)
        .update('coach-event:' + type + ':' + eventId + ':' + JSON.stringify(detail)).digest('hex') : '';
      const given = String(data.proof || '');
      if (!expect || given.length !== expect.length ||
          !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expect))) {
        return json(res, 403, { error: 'proof' });
      }
      const r = await sendCoachPush(type, eventId, String(data.kidHash || ''), detail);
      return json(res, 200, Object.assign({ ok: true }, r));
    }
    if (data.action === 'kid-event') {
      const type = String(data.type || '');
      const eventId = String(data.eventId || '');
      if (!['reminder', 'cancel', 'challenge'].includes(type) || !/^[A-Za-z0-9:_-]{4,120}$/.test(eventId)) {
        return json(res, 400, { error: 'bad event' });
      }
      const detail = data.detail || null;
      const sec = storeSecret();
      const expect = sec ? crypto.createHmac('sha256', sec)
        .update('kid-event:' + type + ':' + eventId + ':' + JSON.stringify(detail)).digest('hex') : '';
      const given = String(data.proof || '');
      if (!expect || given.length !== expect.length ||
          !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expect))) {
        return json(res, 403, { error: 'proof' });
      }
      const r = await sendKidPush(type, eventId, detail);
      return json(res, 200, Object.assign({ ok: true }, r));
    }
    if (data.action === 'cancel-session') {
      const coach = await verifyCoachAuth(data.coachToken);
      if (!coach) return json(res, 403, { error: 'coach session required' });
      if (rateLimited(ip, 'cancel-session', 10)) return json(res, 429, { error: 'rate' });
      const date = String(data.date || '');
      if (!isIsoDate(date)) return json(res, 400, { error: 'bad date' });
      /* Cancellation is bound to the coach's own team (C4): the team
         comes from the revalidated session, never from the request. */
      const team = coach.team || 'u12';
      if (team === 'u12') {
        const day = new Date(date + 'T12:00:00Z').getUTCDay();
        if (day !== 2 && day !== 4) return json(res, 400, { error: 'not a training day' });
      }
      const cancelKey = team === 'u12' ? CANCELLED_KEY
        : 'team_' + team + '__' + CANCELLED_KEY;
      const existing = (await sbGet(cancelKey)) || [];
      const list = (Array.isArray(existing) ? existing : [])
        .filter((e) => isIsoDate(typeof e === 'string' ? e : (e && e.date)));
      if (!list.some((e) => (typeof e === 'string' ? e : e.date) === date)) {
        list.push({ date, at: new Date().toISOString() });
        await sbSet(cancelKey, list.slice(-60));
      }
      const r = await sendKidPush('cancel', team === 'u12' ? 'cancel-' + date : 'cancel-' + team + '-' + date, { date, team });
      return json(res, 200, Object.assign({ ok: true, date }, r));
    }
    if (data.action === 'helper-pair-create') {
      const coach = await verifyCoachAuth(data.coachToken);
      if (!coach || !coach.owner) return json(res, 403, { error: 'coach session required' });
      if (rateLimited(ip, 'helper-pair-create', 10)) return json(res, 429, { error: 'rate' });
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      const bytes = crypto.randomBytes(8);
      for (let i = 0; i < 8; i++) code += alphabet[bytes[i] % alphabet.length];
      const hs = await helperState();
      hs.pairHash = sha256hex('pair:' + code);
      hs.pairExp = Date.now() + 10 * 60000;
      await sbSet(HELPER_KEY, hs);
      return json(res, 200, { ok: true, code: code.slice(0, 4) + '-' + code.slice(4), expiresInMin: 10, devices: hs.devices.length });
    }
    if (data.action === 'helper-pair') {
      if (rateLimited(ip, 'helper-pair', 10)) return json(res, 429, { error: 'rate' });
      const code = String(data.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const hs = await helperState();
      if (!hs.pairHash || !hs.pairExp || hs.pairExp < Date.now() ||
          sha256hex('pair:' + code) !== hs.pairHash) {
        return json(res, 403, { error: 'bad or expired code' });
      }
      const token = crypto.randomBytes(32).toString('base64url');
      hs.devices = hs.devices.concat([{
        id: 'helper-' + crypto.randomBytes(6).toString('hex'),
        tokenHash: sha256hex('helper:' + token),
        created: new Date().toISOString(), lastSeen: Date.now()
      }]).slice(-5);
      delete hs.pairHash; delete hs.pairExp;
      await sbSet(HELPER_KEY, hs);
      return json(res, 200, { ok: true, token: token, now: Date.now() });
    }
    if (data.action === 'helper-events') {
      if (rateLimited(ip, 'helper-events', 120)) return json(res, 429, { error: 'rate' });
      const hs = await helperState();
      const th = sha256hex('helper:' + String(data.token || ''));
      const dev = hs.devices.find((d) => d && d.tokenHash === th);
      if (!dev) return json(res, 403, { error: 'unknown device' });
      const since = Number(data.since || 0);
      const events = hs.events.filter((e) => e && e.at > since).slice(-20);
      if (Date.now() - (dev.lastSeen || 0) > 3600000) {
        dev.lastSeen = Date.now();
        await sbSet(HELPER_KEY, hs);
      }
      return json(res, 200, { ok: true, now: Date.now(), events: events });
    }
    if (data.action === 'helper-revoke') {
      const coach = await verifyCoachAuth(data.coachToken);
      if (!coach || !coach.owner) return json(res, 403, { error: 'coach session required' });
      const hs = await helperState();
      hs.devices = []; delete hs.pairHash; delete hs.pairExp;
      await sbSet(HELPER_KEY, hs);
      return json(res, 200, { ok: true, devices: 0 });
    }
    return json(res, 400, { error: 'unknown action' });
  } catch (e) {
    return json(res, 500, { error: 'server' });
  }
};
