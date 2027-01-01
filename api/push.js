'use strict';
/* Web Push for every HafenCity club team (multi-team, 2027-01-01).
   - Subscriptions are stored encrypted in Supabase coach_store
     (key push_subscriptions_v1), each bound to one team at subscribe
     time; only this function can decrypt them. Every send filters by
     that team, so one team's event can never reach another team.
   - VAPID + decryption private keys live only in Vercel env vars.
   - A push is sent only for a message that already exists in the
     team's kid_messages, once per message id, with a generic payload
     (no message title/body leaves the app).
   - Notification text carries the team's own name and its actual
     session time/place (coach calendar / published plans). Only the
     first team ('u12') keeps its legacy wording, Tue/Thu 18:30 rhythm
     and places; no other team ever inherits them.
   - Coach RSVP alerts are the one detailed exception, at the coach's
     request: boy + coming/excused + session date/time, only to his
     enrolled coach devices (the paired watch helper is the owner's,
     so only first-team events enter its feed). */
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
/* ---- Multi-team identity + session data (2027-01-01) ----
   The first team keeps its legacy unprefixed keys and its exact legacy
   notification wording. Every other team reads its own prefixed keys
   (team_<slug>__<key>, same scheme as api/store.js) and its own
   calendar/plans for time and place; nothing is borrowed from U12. */
const DEFAULT_TEAM = 'u12';
/* Home-team identity is the team id ONLY: another team in the same
   age group (a second U12) never inherits Nader's name, brand or
   Tue/Thu rhythm. age_group never decides identity here. */
function isHomeTeam(team) { return team === DEFAULT_TEAM; }
function validTeamSlug(team) { return /^[a-z0-9][a-z0-9-]{0,39}$/.test(String(team || '')); }
function teamKeyPush(key, team) {
  return (!team || team === DEFAULT_TEAM) ? key : 'team_' + team + '__' + key;
}
async function clubTeamRows() {
  const registry = (await sbGet('club_teams_v1')) || [];
  const teams = (Array.isArray(registry) ? registry : []).filter((t) => t && validTeamSlug(t.slug));
  if (!teams.some((t) => t.slug === DEFAULT_TEAM)) {
    teams.unshift({ slug: DEFAULT_TEAM, name: '1./2. D-Jugend (U12)', age_group: 'U12', active: true });
  }
  return teams;
}
function ageNumberPush(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/u\s?(\d{1,2})/);
  if (m) return Number(m[1]);
  if (/bambin|g\s?-?\s?jugend/.test(t)) return 7;
  if (/f\s?-?\s?jugend/.test(t)) return 9;
  if (/e\s?-?\s?jugend/.test(t)) return 10;
  return null;
}
function isYoungRowPush(row) {
  if (!row || isHomeTeam(row.slug)) return false;
  const n = ageNumberPush(row.age_group);
  if (n !== null) return n <= 10;
  const m = ageNumberPush(row.name);
  return m !== null && m <= 10;
}
async function teamRowPush(team) {
  const slug = validTeamSlug(team) ? team : DEFAULT_TEAM;
  const rows = await clubTeamRows();
  return rows.find((t) => t.slug === slug) || null;
}
/* Display label in notification titles. U12 keeps the exact legacy
   brand; other teams carry their own registered name. */
function teamLabel(row, team) {
  if (!team || isHomeTeam(team)) return 'HafenCity U12';
  const name = String((row && row.name) || team).trim().slice(0, 60);
  return 'HafenCity ' + name;
}
async function headCoachName(team) {
  if (!team || isHomeTeam(team)) return 'Nader';
  try {
    const coaches = (await sbGet('club_coaches_v1')) || {};
    const hit = Object.entries(coaches).find(([, a]) => a && a.team === team &&
      a.active !== false && (a.role || 'head_coach') === 'head_coach');
    return hit ? String(hit[0]).slice(0, 60) : '';
  } catch (e) { return ''; }
}
function trainerLabel(name) {
  const n = String(name || '').trim().slice(0, 60);
  if (!n) return 'Dein Trainer';
  return /^trainer\b/i.test(n) ? n : 'Trainer ' + n;
}
async function sbTablePush(path) {
  const r = await fetch(SB + path, { headers: sbHeaders() });
  if (!r.ok) throw new Error('db ' + r.status);
  return r.json();
}
let teamColProbe = null;
async function hasTeamColPush() {
  if (teamColProbe === null) {
    try {
      const r = await fetch(SB + 'training_sessions?select=team_id&limit=1', { headers: sbHeaders() });
      teamColProbe = r.ok;
    } catch (e) { teamColProbe = false; }
  }
  return teamColProbe;
}
function parseSessionTime(time) {
  const m = String(time || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return { start: String(h).padStart(2, '0') + ':' + m[2], minutes: h * 60 + min };
}
/* The team's actual session on a date: coach calendar entry (time +
   place) wins, then a saved/published plan proves the session exists.
   Only U12 falls back to its known Tue/Thu 18:30 rhythm. A session
   without a recorded time/place returns them empty — the text then
   omits them instead of inventing another team's. */
async function sessionFor(team, date) {
  const slug = validTeamSlug(team) ? team : DEFAULT_TEAM;
  const out = { exists: false, title: 'Training', time: '', place: '', start: null, startMinutes: null };
  if (!isIsoDate(date)) return out;
  const [calRaw, plansRaw, tableRows] = await Promise.all([
    sbGet(teamKeyPush('coach_calendar_sessions', slug)).catch(() => null),
    sbGet(teamKeyPush('u12_plans', slug)).catch(() => null),
    (async () => {
      try {
        const hasCol = await hasTeamColPush();
        if (slug !== DEFAULT_TEAM && !hasCol) return [];
        const tf = slug === DEFAULT_TEAM
          ? '&or=(team_id.eq.' + DEFAULT_TEAM + ',team_id.is.null)'
          : '&team_id=eq.' + encodeURIComponent(slug);
        return await sbTablePush('training_sessions?select=session_date,title,plan&session_date=eq.' +
          date + tf + '&limit=1') || [];
      } catch (e) { return []; }
    })()
  ]);
  const plan = (Array.isArray(plansRaw) ? plansRaw : []).find((p) => p && p.date === date);
  if (plan) {
    out.exists = true;
    if (plan.title) out.title = String(plan.title).slice(0, 120);
    if (plan.time) out.time = String(plan.time).slice(0, 30);
    if (plan.place) out.place = String(plan.place).slice(0, 120);
  }
  const row = (Array.isArray(tableRows) ? tableRows : [])[0];
  if (row) {
    out.exists = true;
    if (row.title) out.title = String(row.title).slice(0, 120);
    const rp = row.plan && typeof row.plan === 'object' ? row.plan : {};
    if (!out.time && rp.time) out.time = String(rp.time).slice(0, 30);
    if (!out.place && rp.place) out.place = String(rp.place).slice(0, 120);
  }
  const cal = (Array.isArray(calRaw) ? calRaw : []).find((c) => c && c.date === date);
  if (cal) {
    out.exists = true;
    if (cal.title) out.title = String(cal.title).slice(0, 120);
    if (cal.time) out.time = String(cal.time).slice(0, 30);
    if (cal.place) out.place = String(cal.place).slice(0, 120);
  }
  if (slug === DEFAULT_TEAM) {
    const day = new Date(date + 'T12:00:00Z').getUTCDay();
    if (day === 2 || day === 4) {
      out.exists = true;
      if (!out.time) out.time = '18:30–20:00';
      if (!out.place) out.place = day === 2 ? 'Marckmannstraße 61' : 'Traglufthalle';
    }
  }
  const parsed = parseSessionTime(out.time);
  if (parsed) { out.start = parsed.start; out.startMinutes = parsed.minutes; }
  return out;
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
  /* U10 and below: no kid device; the parent device receives instead. */
  if (isYoungRowPush(await teamRowPush(player.team))) return null;
  return Object.assign({}, p, { player });
}
/* Parent device (U10 and below): live approved parent session linked
   to exactly this player; the subscription binds to the child's login
   so reminder/cancel reach the parent, never another family. */
async function verifyParentAuth(token) {
  const p = verifyTokenPayload(token);
  if (!p || p.role !== 'parent') return null;
  const preg = (await sbGet('club_parents_v1')) || {};
  const parent = (preg.parents || []).find((x) => x.id === p.parent_id);
  if (!parent || parent.status !== 'approved' || parent.active === false) return null;
  if ((Number(parent.session_version) || 0) !== (Number(p.sv) || 0)) return null;
  if (parent.team !== p.team) return null;
  const reg = (await sbGet('club_players_v1')) || {};
  const player = (reg.players || []).find((x) => x.id === parent.player_id);
  if (!player || player.active === false || player.status === 'pending') return null;
  if (player.team !== parent.team) return null;
  if (!(await teamIsActivePush(parent.team))) return null;
  if (!isYoungRowPush(await teamRowPush(parent.team))) return null;
  return Object.assign({}, p, { parent, player });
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
const ENCRYPTED_KEYS = new Set([HELPER_KEY, 'coach_notify_v1', 'kid_notify_v1',
  'club_backup_status_v1']);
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
async function sendOne(sub, payload, topic, urgency, ttlSeconds) {
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidHeader(sub.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttlSeconds || 86400), Urgency: urgency || 'high', Topic: topic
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
   protection flags generic identical notifications from unknown origins.
   The first team's coach reads Arabic (legacy wording, unchanged);
   every other team's coach gets the same events in German, titled
   with his own team's name. */
const COACH_TITLE_AR = {
  message: 'رسالة جديدة للمدرب',
  feedback: 'إجابة بعد التمرين',
  rsvp: 'رد حضور جديد',
  game: 'نشاط بلعبة التكتيك',
  test: 'اختبار إشعارات المدرب',
  'player-request': 'طلب حساب لاعب جديد',
  'backup-failed': 'فشلت النسخة الاحتياطية اليومية'
};
const COACH_TEXT_AR = {
  message: 'أحد لاعبي فريقك بعتلك رسالة. افتح تطبيق المدرب لقراءتها.',
  feedback: 'أحد لاعبي فريقك جاوب على أسئلة ما بعد التمرين.',
  rsvp: 'أحد لاعبي فريقك رد على حضور التمرين الجاي.',
  game: 'أحد لاعبي فريقك لعب بلعبة التكتيك Spiel klug.',
  test: 'هاد إشعار اختبار طلبتو أنت من تطبيق المدرب، والإشعارات شغالة.',
  'player-request': 'في لاعب عمل بروفايل وبانتظار قبولك. افتح تطبيق المدرب لقبول الطلب أو رفضه.',
  'backup-failed': 'النسخة الاحتياطية اليومية للنادي فشلت اليوم. افتح حالة النسخ الاحتياطي لتشوف آخر نسخة ناجحة والخطأ.'
};
const COACH_TITLE_DE = {
  message: 'Neue Nachricht an den Trainer',
  feedback: 'Antwort nach dem Training',
  rsvp: 'Neue Rückmeldung zum Training',
  game: 'Aktivität in Spiel klug',
  test: 'Test der Trainer-Benachrichtigungen',
  'player-request': 'Neuer Spieler-Account wartet',
  'backup-failed': 'Tägliches Backup fehlgeschlagen'
};
const COACH_TEXT_DE = {
  message: 'Ein Spieler deines Teams hat dir geschrieben. Öffne die Trainer-App zum Lesen.',
  feedback: 'Ein Spieler deines Teams hat die Fragen nach dem Training beantwortet.',
  rsvp: 'Ein Spieler deines Teams hat zum nächsten Training geantwortet.',
  game: 'Ein Spieler deines Teams hat Spiel klug gespielt.',
  test: 'Das ist eine Test-Benachrichtigung aus deiner Trainer-App. Benachrichtigungen funktionieren.',
  'player-request': 'Ein Spieler hat ein Profil erstellt und wartet auf deine Freigabe in der Trainer-App.',
  'backup-failed': 'Das tägliche Club-Backup ist heute fehlgeschlagen. Bitte den Backup-Status prüfen.'
};
const COACH_THROTTLE_MS = { message: 2 * 60000, feedback: 10 * 60000, rsvp: 0, game: 6 * 3600000, test: 60000, 'player-request': 0, 'backup-failed': 24 * 3600000 };
function coachNotification(type, detail, ctx) {
  const team = (ctx && ctx.team) || DEFAULT_TEAM;
  const label = (ctx && ctx.label) || teamLabel(null, team);
  const session = (ctx && ctx.session) || null;
  const ar = team === DEFAULT_TEAM;
  if (type === 'rsvp' && detail &&
      typeof detail.player === 'string' && detail.player.trim() &&
      detail.player.length <= 60 &&
      ['zusage', 'absage'].includes(detail.status) &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(detail.sessionDate || ''))) {
    const d = new Date(detail.sessionDate + 'T12:00:00Z');
    if (!isNaN(d)) {
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const coming = detail.status === 'zusage';
      const when = session && session.time ? ' · ' + session.time : '';
      const where = session && session.place ? ' · ' + session.place : '';
      if (ar) {
        const weekday = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', timeZone: 'UTC' }).format(d);
        return {
          title: detail.player + (coming ? ' جاي' : ' معتذر') + ' — ' + weekday + ' ' + dd + '.' + mm,
          body: 'تمرين ' + weekday + ' ' + dd + '.' + mm + '.' + d.getUTCFullYear() + when + where
        };
      }
      const weekdayDe = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(d);
      return {
        title: detail.player + (coming ? ' kommt' : ' ist entschuldigt') +
          ' — ' + weekdayDe + ' ' + dd + '.' + mm + '.',
        body: label + ' · Training ' + weekdayDe + ' ' + dd + '.' + mm + '.' +
          d.getUTCFullYear() + when + where
      };
    }
  }
  const titles = ar ? COACH_TITLE_AR : COACH_TITLE_DE;
  const texts = ar ? COACH_TEXT_AR : COACH_TEXT_DE;
  return { title: label + ' — ' + (titles[type] || titles.message),
    body: texts[type] || texts.message };
}
async function sendCoachPush(type, eventId, kidHash, detail) {
  const flightKey = 'coach:' + eventId;
  if (sendingNow.has(flightKey)) return { duplicate: true, sent: 0 };
  sendingNow.add(flightKey);
  try { return await sendCoachPushInner(type, eventId, kidHash, detail); }
  finally { sendingNow.delete(flightKey); }
}
async function sendCoachPushInner(type, eventId, kidHash, detail) {
  const eventTeam = detail && validTeamSlug(detail.team) ? detail.team : DEFAULT_TEAM;
  if (!(await teamIsActivePush(eventTeam))) {
    return { sent: 0, failed: 0, devices: 0, skipped: 'team inactive' };
  }
  const row = await teamRowPush(eventTeam);
  const session = type === 'rsvp' && detail && isIsoDate(detail.sessionDate)
    ? await sessionFor(eventTeam, detail.sessionDate) : null;
  const note = coachNotification(type, detail,
    { team: eventTeam, label: teamLabel(row, eventTeam), session });
  const state = (await sbGet('coach_notify_v1')) || {};
  state.last = state.last || {}; state.seen = state.seen || [];
  if (state.seen.includes(eventId)) return { duplicate: true, sent: 0 };
  const throttleKey = eventTeam + ':' + type + ':' + (kidHash || 'all');
  const wait = COACH_THROTTLE_MS[type] || 0;
  if (wait && state.last[throttleKey] && Date.now() - state.last[throttleKey] < wait) {
    return { throttled: true, sent: 0 };
  }
  /* Log to the watch-helper feed first, so the native Android helper
     alerts even when no web-push device exists. The same title/body go
     to the watch, so name, answer, date and time survive Mi Fitness.
     The helper is the owner's own watch: only first-team events enter
     it, never another team's coach events. */
  let helperLogged = false;
  if (eventTeam === DEFAULT_TEAM) {
    try {
      const hs = await helperState();
      hs.events = hs.events.concat([{
        id: eventId, type: type, at: Date.now(),
        title: note.title,
        body: note.body
      }]).slice(-50);
      await sbSet(HELPER_KEY, hs);
      helperLogged = true;
    } catch (e) { /* web push below must not depend on the helper feed */ }
  }
  const list = (await sbGet(SUBS_KEY)) || [];
  const targets = (Array.isArray(list) ? list : []).filter((r) =>
    r && r.player === COACH_ID && (r.team || DEFAULT_TEAM) === eventTeam);
  const firstTeam = eventTeam === DEFAULT_TEAM;
  const payload = JSON.stringify({
    title: note.title, body: note.body,
    url: firstTeam ? '/trainer-2e871dd2/' : '/trainer-team.html',
    /* Unique tag per event: a same-tag update can be treated as silent
       by phone/watch mirroring even with renotify. */
    tag: 'coach-' + type + '-' + sha256hex(eventId).slice(0, 10),
    icon: firstTeam ? '/coach-avatar.jpg' : '/icon-192.png',
    image: firstTeam ? '/coach-avatar.jpg' : undefined,
    lang: firstTeam ? 'ar' : 'de', dir: firstTeam ? 'rtl' : 'ltr',
    actionLabel: firstTeam ? 'فتح المدرب' : 'Trainer-App öffnen'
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
  /* Total failure (no device, no watch feed) does not consume the
     event or start the throttle: a later retry can still deliver. */
  const delivered = ok > 0 || helperLogged;
  if (delivered) {
    state.seen = state.seen.concat([eventId]).slice(-1000);
    state.last[throttleKey] = Date.now();
    await sbSet('coach_notify_v1', state);
  }
  return { sent: ok, failed, devices: targets.length, delivered,
    retryable: !delivered };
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
  const slug = validTeamSlug(team) ? team : DEFAULT_TEAM;
  const v = (await sbGet(teamKeyPush(CANCELLED_KEY, slug))) || [];
  /* The fixed winter closure was the first team's hall closure only. */
  const set = new Set(slug === DEFAULT_TEAM ? WINTER_CANCELLED : []);
  (Array.isArray(v) ? v : []).forEach((e) => {
    const d = typeof e === 'string' ? e : (e && e.date);
    if (isIsoDate(d)) set.add(d);
  });
  return set;
}
function kidNotification(type, detail, ctx, audience) {
  const parent = audience === 'parent';
  const team = (ctx && ctx.team) || DEFAULT_TEAM;
  const label = (ctx && ctx.label) || teamLabel(null, team);
  const session = (ctx && ctx.session) || null;
  const coach = (ctx && ctx.coach) || '';
  const d = detail && isIsoDate(detail.date) ? new Date(detail.date + 'T12:00:00Z') : null;
  const weekdayDe = d ? new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(d) : '';
  const ddmm = d ? String(d.getUTCDate()).padStart(2, '0') + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + '.' : '';
  if (type === 'reminder' && d) {
    const start = session && session.start ? ' um ' + session.start : '';
    const when = session && session.time ? ' ' + session.time : '';
    const where = session && session.place ? ', ' + session.place : '';
    return { title: label + ' — Heute Training' + start,
      body: 'Heute (' + weekdayDe + ', ' + ddmm + ') Training' + when + where +
        (parent ? '. Bitte Zu- oder Absage für Ihr Kind in der Eltern-App!'
          : '. Bitte Zu- oder Absage in der Team-App!'),
      url: parent ? '/eltern.html' : '/?anmeldung=1' };
  }
  if (type === 'cancel' && d) {
    const start = session && session.start ? ' um ' + session.start : '';
    const where = session && session.place ? ' (' + session.place + ')' : '';
    return { title: label + ' — Training fällt aus',
      body: 'Das Training am ' + weekdayDe + ', ' + ddmm + start + where +
        ' fällt aus. ' + trainerLabel(coach) +
        ' meldet sich mit dem nächsten Termin.',
      url: parent ? '/eltern.html' : '/' };
  }
  if (type === 'challenge' && detail) {
    const from = detail.from === 'coach' ? trainerLabel(coach) :
      (typeof detail.from === 'string' && detail.from.trim() &&
       detail.from.length <= 40 ? detail.from : null);
    if (!from) return null;
    const round = Number(detail.round);
    return { title: label + ' — Neue Herausforderung in Spiel klug!',
      body: 'Neue Herausforderung von ' + from +
        (Number.isInteger(round) && round >= 1 && round <= 200 ? ' (Runde ' + round + ')' : '') +
        '. Schaffst du mehr? Öffne Spiel klug!',
      url: '/spiel-klug/' };
  }
  return null;
}
async function sendKidPush(type, eventId, detail) {
  const flightKey = 'kid:' + eventId;
  if (sendingNow.has(flightKey)) return { duplicate: true, sent: 0 };
  sendingNow.add(flightKey);
  try { return await sendKidPushInner(type, eventId, detail); }
  finally { sendingNow.delete(flightKey); }
}
async function sendKidPushInner(type, eventId, detail) {
  const eventTeam = detail && validTeamSlug(detail.team) ? detail.team : DEFAULT_TEAM;
  if (!(await teamIsActivePush(eventTeam))) {
    return { sent: 0, failed: 0, devices: 0, skipped: 'team inactive' };
  }
  const row = await teamRowPush(eventTeam);
  const session = detail && isIsoDate(detail.date)
    ? await sessionFor(eventTeam, detail.date) : null;
  let coach = (detail && detail.coach) || await headCoachName(eventTeam);
  if (eventTeam === DEFAULT_TEAM && (!coach || coach === 'Trainer')) coach = 'Nader';
  const ctx = { team: eventTeam, label: teamLabel(row, eventTeam), session, coach };
  const note = kidNotification(type, detail, ctx, 'kid');
  const parentNote = kidNotification(type, detail, ctx, 'parent');
  if (!note) return { sent: 0, failed: 0, devices: 0, invalid: true };
  const state = (await sbGet(KID_NOTIFY_KEY)) || {};
  state.seen = Array.isArray(state.seen) ? state.seen : [];
  if (state.seen.includes(eventId)) return { duplicate: true, sent: 0 };
  const exclude = new Set([detail && detail.from, detail && detail.from_login].filter(Boolean));
  /* Long absence (holiday/injury): no training reminder for that
     player/parent while the absence covers the session date. */
  if (type === 'reminder' && detail && isIsoDate(detail.date)) {
    try {
      const [f7, reg] = await Promise.all([
        sbGet(teamKeyPush('features7_v1', eventTeam)),
        sbGet('club_players_v1')]);
      const abs = f7 && Array.isArray(f7.absences) ? f7.absences : [];
      const players = reg && Array.isArray(reg.players) ? reg.players : [];
      abs.filter((a) => a && a.from <= detail.date && detail.date <= a.to)
        .forEach((a) => {
          const pl = players.find((x) => x.id === a.player_id);
          if (pl) { exclude.add(pl.login); exclude.add(pl.name); exclude.add(pl.id); }
        });
    } catch (e) { /* absence lookup must never block reminders */ }
  }
  const list = (await sbGet(SUBS_KEY)) || [];
  const targets = (Array.isArray(list) ? list : []).filter((r) =>
    r && r.player !== COACH_ID && !exclude.has(r.player) &&
    (type !== 'challenge' || r.role !== 'parent') &&
    (r.team || DEFAULT_TEAM) === eventTeam);
  /* Role-filtered payloads: parents get parent wording and the
     parents' page, never the kid text or the kid PIN page. */
  const payloadFor = (rec) => {
    const n = rec.role === 'parent' && parentNote ? parentNote : note;
    return JSON.stringify({
      title: n.title, body: n.body, url: n.url,
      tag: 'kid-' + type + '-' + sha256hex(eventId).slice(0, 10),
      lang: 'de', dir: 'ltr',
      actionLabel: rec.role === 'parent' ? 'Eltern-App öffnen' : 'Team-App öffnen'
    });
  };
  /* Short TTL: a reminder is useless after the session starts and a
     cancellation must not arrive a day late on a phone that was off. */
  const ttl = type === 'reminder' ? 2 * 3600 : (type === 'cancel' ? 6 * 3600 : 86400);
  const topic = b64u(crypto.createHash('sha256').update(eventId).digest().subarray(0, 16));
  let ok = 0, failed = 0; const dead = new Set();
  for (const rec of targets) {
    try {
      const sub = decryptRecord(rec);
      if (!validSubscription(sub, rec.player)) { dead.add(rec.id); failed++; continue; }
      const status = await sendOne(sub, payloadFor(rec), topic,
        type === 'challenge' ? 'normal' : 'high', ttl);
      if (status >= 200 && status < 300) ok++;
      else { if (status === 404 || status === 410) dead.add(rec.id); failed++; }
    } catch (e) { failed++; }
  }
  if (dead.size) await sbSet(SUBS_KEY, list.filter((r) => !dead.has(r.id)));
  /* Nothing delivered (all failed or no device yet): keep the event
     unconsumed so the scheduler / a repeat cancel tap can retry. */
  if (ok > 0) {
    state.seen = state.seen.concat([eventId]).slice(-1000);
    await sbSet(KID_NOTIFY_KEY, state);
  }
  return { sent: ok, failed, devices: targets.length, retryable: ok === 0 };
}

/* Daily club backup (2027-01-01): the scheduler already calls the
   training-reminder endpoint every few minutes, so the first call of
   each Berlin day copies the raw stored rows (already encrypted
   where applicable) into one encrypted snapshot with a SHA-256,
   30 days kept. Same format api/store.js restores from. A backup
   failure never blocks reminders. */
const BACKUP_STATUS_KEY = 'club_backup_status_v1';
async function recordBackupStatusPush(patch) {
  try {
    const prev = (await sbGet(BACKUP_STATUS_KEY)) || {};
    await sbSet(BACKUP_STATUS_KEY, Object.assign({}, prev, patch));
    return Object.assign({}, prev, patch);
  } catch (e) { return null; }
}
async function ensureDailyBackupPush(date) {
  try {
    const index = (await sbGet('club_backup_index_v1')) || { snapshots: [] };
    const snaps = Array.isArray(index.snapshots) ? index.snapshots : [];
    if (snaps.some((x) => x && x.date === date)) return;
    const rows = [];
    for (let offset = 0; offset < 5000; offset += 1000) {
      const r = await fetch(SB + 'coach_store?select=key,value&order=key.asc' +
        '&limit=1000&offset=' + offset, { headers: sbHeaders() });
      if (!r.ok) throw new Error('db ' + r.status);
      const page = await r.json();
      rows.push(...page);
      if (page.length < 1000) break;
    }
    const kept = rows.filter((r) => r && r.key &&
      !r.key.startsWith('recipe_') && !r.key.startsWith('club_backup'));
    const sha256 = crypto.createHash('sha256')
      .update(JSON.stringify(kept.map((r) => [r.key, r.value]))).digest('hex');
    const created_at = new Date().toISOString();
    const write = async (key, value) => {
      const r = await fetch(SB + 'coach_store?on_conflict=key', {
        method: 'POST',
        headers: sbHeaders({ 'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify([{ key, value: encryptValue(value),
          updated_at: created_at }]) });
      if (!r.ok) throw new Error('db write ' + r.status);
    };
    await write('club_backup_' + date, { date, created_at,
      rows_count: kept.length, sha256, rows: kept });
    const next = snaps.filter((x) => x && x.date !== date);
    next.push({ date, created_at, rows_count: kept.length, sha256 });
    next.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const drop = next.slice(0, -30);
    await write('club_backup_index_v1', { snapshots: next.slice(-30) });
    for (const old of drop) {
      await fetch(SB + 'coach_store?key=eq.' +
        encodeURIComponent('club_backup_' + old.date),
        { method: 'DELETE', headers: sbHeaders({ Prefer: 'return=minimal' }) })
        .catch(() => {});
    }
    await recordBackupStatusPush({ last_attempt_at: created_at,
      last_success_at: created_at, last_success_date: date,
      last_error: null, last_error_at: null, source: 'push',
      rows_count: kept.length, sha256 });
  } catch (e) {
    /* Record the failure under the owner-readable status key and
       alert the owner/coach devices once per day; reminders still
       continue whatever happens here. */
    const nowIso = new Date().toISOString();
    const status = await recordBackupStatusPush({
      last_attempt_at: nowIso,
      last_error: String((e && e.message) || e).slice(0, 200),
      last_error_at: nowIso, source: 'push' });
    try {
      if (!status || status.last_notified_date !== date) {
        const r = await sendCoachPush('backup-failed',
          'backup-failed-' + date, '', { team: DEFAULT_TEAM });
        if (r && r.delivered)
          await recordBackupStatusPush({ last_notified_date: date });
      }
    } catch (e2) { /* alert failure must not block reminders */ }
  }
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
      /* Fired by the scheduler (legacy: Tue/Thu ~17:30 Berlin for U12).
         Every active team is checked against its own session today:
         a reminder goes out 70–15 minutes before that team's recorded
         start (U12: 18:30, so the legacy 17:20–18:15 window), never
         for a cancelled session, once per team and date. A session
         known only from a plan (no recorded start) is reminded in the
         legacy late-afternoon window. ?team=<slug> scopes the check
         to one team; the scheduler may call more often than Tue/Thu
         so teams training on other days/times are covered too. */
      const now = berlinNow();
      await ensureDailyBackupPush(now.date);
      const onlyTeam = url.searchParams.get('team');
      if (onlyTeam && !validTeamSlug(onlyTeam)) return json(res, 400, { error: 'bad team' });
      /* Only teams with an enrolled kid device can receive anything;
         checking the rest would just burn database reads. */
      const subs = (await sbGet(SUBS_KEY)) || [];
      const teamsWithKids = new Set((Array.isArray(subs) ? subs : [])
        .filter((r) => r && r.player !== COACH_ID)
        .map((r) => r.team || DEFAULT_TEAM));
      const rows = (await clubTeamRows()).filter((t) =>
        t.active !== false && (!onlyTeam || t.slug === onlyTeam) &&
        (onlyTeam || t.slug === DEFAULT_TEAM || teamsWithKids.has(t.slug)));
      const results = [];
      for (const row of rows) {
        const team = row.slug;
        if ((await cancelledDates(team)).has(now.date)) {
          results.push({ team, skipped: 'session cancelled' }); continue;
        }
        const session = await sessionFor(team, now.date);
        if (!session.exists) { results.push({ team, skipped: 'no session today' }); continue; }
        const inWindow = session.startMinutes !== null
          ? now.minutes >= session.startMinutes - 70 && now.minutes <= session.startMinutes - 15
          : now.minutes >= 17 * 60 + 20 && now.minutes <= 18 * 60 + 15;
        if (!inWindow) { results.push({ team, skipped: 'outside reminder window' }); continue; }
        const eventId = team === DEFAULT_TEAM
          ? 'reminder-' + now.date : 'reminder-' + team + '-' + now.date;
        const r = await sendKidPush('reminder', eventId, { date: now.date, team });
        results.push(Object.assign({ team }, r));
      }
      const first = results.find((r) => r.team === DEFAULT_TEAM) || {};
      return json(res, 200, Object.assign(
        { ok: true, date: now.date, teams: results },
        onlyTeam && results[0] ? results[0] : {},
        !onlyTeam && first.sent !== undefined ? { sent: first.sent } : {}));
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
      let boundRole = null;
      if (data.parentToken) {
        const parent = await verifyParentAuth(data.parentToken);
        if (!parent) return json(res, 403, { error: 'parent session required' });
        if (![parent.player.name, parent.player.login, parent.player.id].includes(rec.player)) {
          return json(res, 403, { error: 'player mismatch' });
        }
        boundTeam = parent.player.team;
        boundRole = 'parent';
        rec.player = parent.player.login;
      } else if (rec.player === COACH_ID) {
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
        id: rec.id, player: rec.player, team: boundTeam,
        ...(boundRole ? { role: boundRole } : {}),
        epk: rec.epk, iv: rec.iv, ct: rec.ct,
        platform: ['ios', 'android', 'other'].indexOf(rec.platform) >= 0 ? rec.platform : 'other',
        created_at: new Date().toISOString()
      });
      await sbSet(SUBS_KEY, clean.slice(-1000));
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
      /* The team is never taken on trust from the request alone: a
         coach session binds it to the coach's own team, and the
         server proof is HMAC-bound to team + message. The legacy
         unbound proof stays valid for the first team only. */
      const reqTeam = data.team === undefined || data.team === null || data.team === ''
        ? null : String(data.team);
      if (reqTeam !== null && !validTeamSlug(reqTeam)) return json(res, 400, { error: 'bad team' });
      const secSend = storeSecret();
      const proofFor = (team) => secSend ? crypto.createHmac('sha256', secSend)
        .update('push-send:' + team + ':' + messageId).digest('hex') : '';
      const legacyProof = secSend ? crypto.createHmac('sha256', secSend)
        .update('push-send:' + messageId).digest('hex') : '';
      const givenSend = String(data.proof || '');
      const proofMatches = (expect) => !!expect && givenSend.length === expect.length &&
        crypto.timingSafeEqual(Buffer.from(givenSend), Buffer.from(expect));
      let team = null;
      if (reqTeam && proofMatches(proofFor(reqTeam))) team = reqTeam;
      else if ((!reqTeam || reqTeam === DEFAULT_TEAM) && proofMatches(legacyProof)) team = DEFAULT_TEAM;
      else {
        const coach = await verifyCoachAuth(data.coachToken);
        if (!coach) return json(res, 403, { error: 'coach session required' });
        team = coach.team || DEFAULT_TEAM;
        if (reqTeam && reqTeam !== team) return json(res, 403, { error: 'team forbidden' });
      }
      if (!(await teamIsActivePush(team))) {
        return json(res, 200, { ok: true, sent: 0, devices: 0, skipped: 'team inactive' });
      }
      const sentKey = team === DEFAULT_TEAM ? messageId : team + ':' + messageId;
      if (sendingNow.has(sentKey)) return json(res, 200, { ok: true, duplicate: true });
      const messages = (await sbGet(teamKeyPush('kid_messages', team))) || [];
      const msg = (Array.isArray(messages) ? messages : []).find((m) => m && m.id === messageId);
      if (!msg) return json(res, 404, { error: 'message not found' });
      const sent = (await sbGet(SENT_KEY)) || {};
      if (sent[sentKey]) return json(res, 200, { ok: true, duplicate: true, sent: sent[sentKey].sent || 0 });
      sendingNow.add(sentKey);
      try {
        const list = (await sbGet(SUBS_KEY)) || [];
        let targetNames = [msg.target];
        if (msg.target && msg.target !== 'all') {
          try {
            const reg = (await sbGet('club_players_v1')) || {};
            const hit = (reg.players || []).find((x) => x && x.team === team &&
              (x.login === msg.target || x.id === msg.target || x.name === msg.target));
            if (hit) targetNames = [hit.login, hit.id, hit.name];
          } catch (e) { /* fall back to exact target match */ }
        }
        /* Recipients: this team's enrolled kid devices only — a
           broadcast ('all') means all of THIS team, never the club. */
        const targets = (Array.isArray(list) ? list : []).filter((r) =>
          r && r.player !== COACH_ID && (r.team || DEFAULT_TEAM) === team &&
          (msg.target === 'all' || targetNames.indexOf(r.player) >= 0));
        const row = await teamRowPush(team);
        let fromName = String(msg.from || '').trim().slice(0, 60) ||
          await headCoachName(team);
        /* The owner's session name is the bare word 'Trainer'; his
           boys know him as Trainer Nader (legacy title). */
        if (team === DEFAULT_TEAM && (!fromName || fromName === 'Trainer')) {
          fromName = 'Nader';
        }
        /* Parents (U10) receive parent wording + the parents' page;
           kids keep their text and page. Role comes from the
           subscription record bound at subscribe time. */
        const payloadFor = (rec) => rec.role === 'parent'
          ? JSON.stringify({
              title: teamLabel(row, team) + ' — Nachricht von ' + trainerLabel(fromName),
              body: 'Der Trainer hat eine Nachricht für Ihr Kind geschrieben. Öffnen Sie die Eltern-App.',
              url: '/eltern.html', tag: messageId, lang: 'de', dir: 'ltr',
              actionLabel: 'Eltern-App öffnen' })
          : JSON.stringify({
              title: teamLabel(row, team) + ' — Nachricht von ' + trainerLabel(fromName),
              body: 'Dein Trainer hat dir geschrieben. Öffne die Team-App und tippe auf Nachrichten.',
              url: '/?nachrichten=1', tag: messageId, lang: 'de', dir: 'ltr',
              actionLabel: 'Team-App öffnen' });
        const topic = b64u(crypto.createHash('sha256').update(messageId).digest().subarray(0, 16));
        let ok = 0, failed = 0; const dead = new Set();
        for (const rec of targets) {
          try {
            const sub = decryptRecord(rec);
            if (!validSubscription(sub, rec.player)) { dead.add(rec.id); failed++; continue; }
            const status = await sendOne(sub, payloadFor(rec), topic);
            if (status >= 200 && status < 300) ok++;
            else if (status === 404 || status === 410) { dead.add(rec.id); failed++; }
            else failed++;
          } catch (e) { failed++; }
        }
        if (dead.size) await sbSet(SUBS_KEY, list.filter((r) => !dead.has(r.id)));
        /* Total failure stays retryable: the message is only marked
           sent once at least one device actually received it. */
        if (ok > 0) {
          sent[sentKey] = { at: new Date().toISOString(), sent: ok, failed, devices: targets.length };
          const keys = Object.keys(sent).sort();
          while (keys.length > 500) delete sent[keys.shift()];
          await sbSet(SENT_KEY, sent);
        }
        return json(res, 200, { ok: true, sent: ok, failed, devices: targets.length,
          removed: dead.size, retryable: ok === 0 });
      } finally { sendingNow.delete(sentKey); }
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
      if (!['message', 'rsvp', 'game', 'feedback', 'player-request', 'backup-failed'].includes(type) || !/^[A-Za-z0-9:_-]{4,120}$/.test(eventId)) {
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
      if (team === DEFAULT_TEAM) {
        const day = new Date(date + 'T12:00:00Z').getUTCDay();
        if (day !== 2 && day !== 4) return json(res, 400, { error: 'not a training day' });
      }
      const cancelKey = teamKeyPush(CANCELLED_KEY, team);
      const existing = (await sbGet(cancelKey)) || [];
      const list = (Array.isArray(existing) ? existing : [])
        .filter((e) => isIsoDate(typeof e === 'string' ? e : (e && e.date)));
      /* Cancellation instance id (timestamp) in the event id: cancel
         -> uncancel -> cancel again notifies again, while a repeat
         tap reuses the same instance id (dedupe, or retry after a
         fully failed first push). */
      let entry = list.find((e) =>
        (typeof e === 'string' ? e : e && e.date) === date);
      const already = !!entry;
      if (!entry) {
        entry = { date, at: new Date().toISOString() };
        list.push(entry);
        await sbSet(cancelKey, list.slice(-60));
      }
      const inst = entry && entry.at && !isNaN(Date.parse(entry.at))
        ? '-' + Date.parse(entry.at).toString(36) : '';
      const r = await sendKidPush('cancel',
        (team === DEFAULT_TEAM ? 'cancel-' + date : 'cancel-' + team + '-' + date) + inst,
        { date, team, coach: coach.name || '' });
      return json(res, 200, Object.assign({ ok: true, date, duplicate: already }, r));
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
