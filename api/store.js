'use strict';
/* Privacy proxy for HafenCity U12 coach_store (football keys only).
   - Signed sessions after server-side PIN verification (kids) / coach PIN hash.
   - Sensitive values are AES-256-GCM encrypted at rest in coach_store, so a
     direct anonymous Supabase read returns ciphertext, not messages/accounts.
   - Role filtering + merge-on-write so a kid can never delete others' data.
   - recipe_* keys are NOT served here (different app, untouched).
   Secret material is derived from existing Vercel env secrets; nothing new
   is stored in the repository. */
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
const PLAYERS = ['Gulien','Navin','Mio','Fritz','Ibrahim','Freddy','Baran','Raysa','Dereck','Charlie','Tim','Luan','Vincent','Trainer (Test)'];
const PUBLIC_KEYS = new Set(['team_roster','episode_visible','custom_next','custom_drills',
  'spiel_klug_weekly','spiel_klug_training','spiel_klug_tournament','spiel_klug_coach']);
const ENCRYPTED_KEYS = new Set(['kid_accounts','kid_messages','kid_direct_messages','kid_feedback',
  'spiel_klug_parents','spiel_klug_trades','trainer_inbox_read','trainer_server_pin_v1','u12_profiles']);
const COACH_ONLY = new Set(['trainer_inbox_read','trainer_server_pin_v1','push_subscriptions_v1','push_sent_v1',
  'drill_link_requests','u12_profiles','u12_tasks','u12_kasse','u12_lineup_current','u12_lineups',
  'u12_plans','u12_sessions','u12_session_draft']);
const SHARED_GAME = new Set(['spiel_klug_challenges','spiel_klug_trades','spiel_klug_star',
  'spiel_klug_secret','spiel_klug_race','spiel_klug_parents','spiel_klug_tournament',
  'spiel_klug_weekly','spiel_klug_training','spiel_klug_coach']);
const PARENT_TTL_MS = 14 * 24 * 3600 * 1000;

function secret() {
  const s = process.env.STORE_SECRET || process.env.VAPID_PRIVATE_KEY || '';
  const p = process.env.PUSH_DECRYPT_PRIVATE_JWK || '';
  if (!s && !p) return null;
  return crypto.createHash('sha256').update('u12-store-v1:' + s + ':' + p).digest();
}
function b64u(b) { return Buffer.from(b).toString('base64url'); }
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return body + '.' + sig;
}
function verify(token) {
  try {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const expect = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}
function encryptValue(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { __enc: 1, iv: b64u(iv), ct: b64u(ct) };
}
function decryptValue(value) {
  if (!value || typeof value !== 'object' || value.__enc !== 1) return value;
  const ct = Buffer.from(value.ct, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', secret(), Buffer.from(value.iv, 'base64url'));
  decipher.setAuthTag(ct.subarray(ct.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]).toString('utf8'));
}
async function sbGetRaw(key) {
  const r = await fetch(SB + 'coach_store?select=key,value,updated_at&key=eq.' + encodeURIComponent(key),
    { headers: sbHeaders() });
  if (!r.ok) throw new Error('db ' + r.status);
  const rows = await r.json();
  return rows && rows.length ? rows[0] : null;
}
async function sbGet(key) {
  const row = await sbGetRaw(key);
  return row ? decryptValue(row.value) : null;
}
async function sbSet(key, value) {
  const stored = ENCRYPTED_KEYS.has(key) ? encryptValue(value) : value;
  const r = await fetch(SB + 'coach_store?on_conflict=key', {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key, value: stored, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('db write ' + r.status);
}
async function sbLike(prefix) {
  const r = await fetch(SB + 'coach_store?select=key,value,updated_at&key=like.' + encodeURIComponent(prefix + '*'),
    { headers: sbHeaders() });
  if (!r.ok) throw new Error('db ' + r.status);
  return (await r.json()).map((row) => ({ key: row.key, value: decryptValue(row.value), updated_at: row.updated_at }));
}
function slug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_'); }
function pinHash(name, pin) {
  return crypto.createHash('sha256').update('u12kids:' + name + ':' + pin).digest('hex');
}
const hits = new Map();
function rateLimited(ip, action, max) {
  const k = ip + ':' + action, now = Date.now();
  const arr = (hits.get(k) || []).filter((t) => now - t < 60000);
  arr.push(now); hits.set(k, arr);
  return arr.length > max;
}
function mergeArrays(existing, incoming, canReplace) {
  const out = Array.isArray(existing) ? existing.slice() : [];
  const idx = new Map(out.map((e, i) => [e && e.id ? 'id:' + e.id : 'j:' + JSON.stringify(e), i]));
  for (const e of (Array.isArray(incoming) ? incoming : [])) {
    const k = e && e.id ? 'id:' + e.id : 'j:' + JSON.stringify(e);
    if (idx.has(k)) { if (canReplace(out[idx.get(k)], e)) out[idx.get(k)] = e; }
    else { idx.set(k, out.length); out.push(e); }
  }
  return out;
}
function filterForKid(key, value, name) {
  if (key === 'kid_messages') return (Array.isArray(value) ? value : []).filter((m) => m && (m.target === 'all' || m.target === name));
  if (key === 'kid_direct_messages') return (Array.isArray(value) ? value : []).filter((m) => m && m.from === name);
  if (key === 'kid_feedback') {
    const out = {};
    for (const iso of Object.keys(value || {})) if (value[iso] && value[iso][name]) out[iso] = { [name]: value[iso][name] };
    return out;
  }
  if (key === 'kid_accounts') {
    const out = {};
    for (const n of Object.keys(value || {})) out[n] = { registered: true };
    return out;
  }
  return value;
}
function canRead(key, auth, parentId) {
  if (key.startsWith('recipe_')) return false;
  if (PUBLIC_KEYS.has(key) || key === 'kid_accounts') return true;
  if (key === 'spiel_klug_parents' && parentId) return true;
  if (!auth) return false;
  if (auth.role === 'coach') return true;
  if (COACH_ONLY.has(key)) return false;
  if (key.startsWith('spiel_klug_score_') || SHARED_GAME.has(key)) return true;
  return ['kid_messages','kid_direct_messages','kid_feedback'].includes(key);
}
async function handleGet(keys, auth, parentId) {
  const rows = [];
  for (const key of keys) {
    if (!/^[a-z0-9_]+$/i.test(key) || !canRead(key, auth, parentId)) {
      const e = new Error('forbidden ' + key); e.code = 403; throw e;
    }
    const row = await sbGetRaw(key);
    if (!row) continue;
    let value = decryptValue(row.value);
    if (key === 'spiel_klug_parents' && parentId && (!auth || auth.role !== 'coach')) {
      value = (Array.isArray(value) ? value : []).filter((e) => e && e.id === parentId &&
        Date.now() - (Date.parse(e.at) || 0) < PARENT_TTL_MS);
    } else if (auth && auth.role === 'kid') {
      value = filterForKid(key, value, auth.name);
    } else if (!auth && key === 'kid_accounts') {
      value = filterForKid(key, value, null);
    }
    rows.push({ key, value, updated_at: row.updated_at });
  }
  return rows;
}
async function handleSet(rowsIn, auth, parentId) {
  for (const row of rowsIn) {
    const key = String(row.key || '');
    if (!/^[a-z0-9_]+$/i.test(key) || key.startsWith('recipe_')) {
      const e = new Error('forbidden ' + key); e.code = 403; throw e;
    }
    if (JSON.stringify(row.value).length > 900000) { const e = new Error('too big'); e.code = 413; throw e; }
    if (auth && auth.role === 'coach') { await sbSet(key, row.value); continue; }
    if (key === 'spiel_klug_parents' && parentId) {
      const existing = (await sbGet(key)) || [];
      const mine = (Array.isArray(row.value) ? row.value : []).filter((e) => e && e.id === parentId);
      if (!mine.length) { const e = new Error('parent entry'); e.code = 403; throw e; }
      await sbSet(key, mergeArrays(existing, mine, () => true).slice(-60));
      continue;
    }
    if (!auth || auth.role !== 'kid') { const e = new Error('auth'); e.code = 401; throw e; }
    const name = auth.name;
    if (key === 'spiel_klug_score_' + slug(name) || key === 'spiel_klug_score_' + slug(name) + '_') {
      const v = row.value || {};
      if (v.name && v.name !== name) { const e = new Error('score name'); e.code = 403; throw e; }
      const prev = await sbGet(key);
      const pts = Number(v.total != null ? v.total : (v.points != null ? v.points : v.pts));
      const prevPts = prev ? Number(prev.total != null ? prev.total : (prev.points != null ? prev.points : prev.pts)) : 0;
      if (isFinite(pts) && isFinite(prevPts) && pts < prevPts) { const e = new Error('score decrease'); e.code = 403; throw e; }
      await sbSet(key, row.value); continue;
    }
    if (key === 'kid_direct_messages') {
      const existing = (await sbGet(key)) || [];
      const mine = (Array.isArray(row.value) ? row.value : []).filter((m) => m && m.from === name);
      await sbSet(key, mergeArrays(existing, mine, (old) => old.from === name).slice(-300)); continue;
    }
    if (key === 'kid_feedback') {
      const existing = (await sbGet(key)) || {};
      for (const iso of Object.keys(row.value || {})) {
        if (row.value[iso] && row.value[iso][name]) {
          existing[iso] = existing[iso] || {};
          existing[iso][name] = row.value[iso][name];
        }
      }
      await sbSet(key, existing); continue;
    }
    if (SHARED_GAME.has(key) && key !== 'spiel_klug_parents') {
      if (Array.isArray(row.value)) {
        const existing = (await sbGet(key)) || [];
        await sbSet(key, mergeArrays(existing, row.value, () => true).slice(-120));
      } else if (['spiel_klug_race','spiel_klug_secret','spiel_klug_star','spiel_klug_tournament'].includes(key)) {
        /* shared state objects: kid writes allowed (votes/race), coach keys stay coach-only below */
        if (key === 'spiel_klug_tournament') { const e = new Error('coach key'); e.code = 403; throw e; }
        await sbSet(key, row.value);
      } else { const e = new Error('shared shape'); e.code = 403; throw e; }
      continue;
    }
    if (key === 'spiel_klug_parents') {
      const existing = (await sbGet(key)) || [];
      const mine = (Array.isArray(row.value) ? row.value : []).filter((e) => e && e.kid === name);
      await sbSet(key, mergeArrays(existing, mine, (old) => old.kid === name).slice(-60)); continue;
    }
    const e = new Error('forbidden ' + key); e.code = 403; throw e;
  }
}

/* ---- Tables (rsvps / video_drills / training_sessions) via proxy ----
   Web kids + coach no longer touch these tables directly with the
   publishable key. Public reads stay narrow (next drill / next plan),
   a kid reads/writes only own RSVPs, coach-only reads/writes need the
   signed coach session. Direct anon access is then tightened by RLS
   (parents page + old APKs keep: constrained RSVP insert, next-drill
   safe columns, upcoming plan). */
async function sbTable(path, opts) {
  opts = opts || {};
  const r = await fetch(SB + path, {
    method: opts.method || 'GET',
    headers: sbHeaders(opts.body ? { 'Content-Type': 'application/json',
      Prefer: opts.prefer || 'return=minimal' } : {}),
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (!r.ok) throw new Error('db table ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
function isIsoDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s)); }
/* Server-side floor for public next-plan: yesterday in Europe/Berlin.
   A caller-supplied start date can only move the window forward, never
   back into past plans. */
function berlinYesterday() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function forbid(msg) { const e = new Error(msg || 'forbidden'); e.code = 403; return e; }
async function handleTable(data, auth, ip) {
  const action = data.action;
  if (action === 'next-drill') {
    const rows = await sbTable('video_drills?select=title,description_de,steps_de,attention_de,image_urls,next_session_date,episode_video_url&is_next=eq.true&limit=1');
    const row = rows && rows[0];
    /* One-time date correction approved by the coach on 2026-12-24: the
       marked Barcelona pentagon drill was recorded for the cancelled
       2026-12-22 session; it actually runs on 2027-01-05. Only the date
       field changes, marking and content stay untouched. */
    if (row && row.title === 'Wie Barcelona: Pass-Fünfeck!' && row.next_session_date === '2026-12-22') {
      await sbTable('video_drills?is_next=eq.true&next_session_date=eq.2026-12-22',
        { method: 'PATCH', body: { next_session_date: '2027-01-05' } });
      row.next_session_date = '2027-01-05';
    }
    return rows;
  }
  if (action === 'next-plan') {
    const floor = berlinYesterday();
    const date = isIsoDate(data.date) && data.date > floor ? data.date : floor;
    const limit = Math.max(1, Math.min(3, Number(data.limit) || 1));
    return sbTable('training_sessions?select=session_date,title,plan,updated_at&session_date=gte.' +
      date + '&order=session_date.asc&limit=' + limit);
  }
  if (action === 'my-rsvps') {
    if (!auth || auth.role !== 'kid') throw forbid('kid only');
    return sbTable('rsvps?select=session_date,status,created_at&player_name=eq.' +
      encodeURIComponent(auth.name) + '&order=created_at.asc&limit=1000');
  }
  if (action === 'rsvp-insert') {
    if (!auth || auth.role !== 'kid') throw forbid('kid only');
    if (rateLimited(ip, 'rsvp', 30)) { const e = new Error('rate'); e.code = 429; throw e; }
    const row = data.row || {};
    if (!isIsoDate(row.session_date) || !['zusage', 'absage'].includes(row.status)) throw forbid('bad rsvp');
    const days = (Date.parse(row.session_date) - Date.now()) / 86400000;
    if (days < -7 || days > 180) throw forbid('rsvp date range');
    await sbTable('rsvps', { method: 'POST', body: [{
      player_name: auth.name, session_date: row.session_date,
      session_label: String(row.session_label || '').slice(0, 200),
      status: row.status, note: row.note ? String(row.note).slice(0, 500) : null }] });
    return null;
  }
  if (!auth || auth.role !== 'coach') throw forbid('coach only');
  if (action === 'coach-rsvps') {
    const date = isIsoDate(data.date) ? '&session_date=eq.' + data.date : '';
    return sbTable('rsvps?select=player_name,session_date,status,note,created_at' + date +
      '&order=created_at.asc&limit=1000');
  }
  if (action === 'coach-drills') {
    if (data.id != null) {
      if (!/^\d+$/.test(String(data.id))) throw forbid('bad id');
      return sbTable('video_drills?select=image_urls&id=eq.' + data.id);
    }
    if (data.idsOnly) return sbTable('video_drills?select=id&limit=1000');
    if (data.nextOnly) return sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
    return sbTable('video_drills?select=id,title,category,players,duration_min,description_de,steps_de,attention_de,description_ar,steps_ar,attention_ar,errors_ar,video_url,is_next,next_session_date,episode_video_url,created_at&order=created_at.asc&limit=300');
  }
  if (action === 'coach-drill-next') {
    await sbTable('video_drills?is_next=eq.true', { method: 'PATCH',
      body: { is_next: false, next_session_date: null } });
    if (data.id != null) {
      if (!/^\d+$/.test(String(data.id))) throw forbid('bad id');
      await sbTable('video_drills?id=eq.' + data.id, { method: 'PATCH',
        body: { is_next: true, next_session_date: isIsoDate(data.date) ? data.date : null } });
    }
    return null;
  }
  if (action === 'coach-plan-publish') {
    const row = data.row || {};
    if (!isIsoDate(row.session_date) || JSON.stringify(row.plan || {}).length > 200000) throw forbid('bad plan');
    await sbTable('training_sessions?on_conflict=session_date', { method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal', body: [{
      session_date: row.session_date, title: String(row.title || '').slice(0, 200),
      plan: row.plan || {}, updated_at: new Date().toISOString() }] });
    return null;
  }
  throw forbid('unknown table action');
}

async function migrateEncrypted() {
  const done = [];
  for (const key of ENCRYPTED_KEYS) {
    const row = await sbGetRaw(key);
    if (row && !(row.value && row.value.__enc === 1)) { await sbSet(key, row.value); done.push(key); }
  }
  return done;
}
module.exports = async (req, res) => {
  try {
    if (!SB_KEY || !secret()) return json(res, 503, { error: 'store not configured' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 1200000) return json(res, 413, { error: 'too big' }); }
    const data = JSON.parse(body || '{}');
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown';
    const auth = verify(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));

    if (data.action === 'login' || data.action === 'register') {
      if (rateLimited(ip, data.action, 20)) return json(res, 429, { error: 'rate' });
      const name = String(data.name || ''), pin = String(data.pin || '');
      if (PLAYERS.indexOf(name) < 0 || !/^\d{4}$/.test(pin)) return json(res, 400, { error: 'bad login' });
      const accounts = (await sbGet('kid_accounts')) || {};
      if (data.action === 'login') {
        const acc = accounts[name];
        if (!acc || acc.pin_hash !== pinHash(name, pin)) return json(res, 401, { error: 'wrong pin' });
      } else {
        if (accounts[name]) return json(res, 409, { error: 'exists' });
        accounts[name] = { pin_hash: pinHash(name, pin), created_at: new Date().toISOString() };
        await sbSet('kid_accounts', accounts);
      }
      const accRow = await sbGetRaw('kid_accounts');
      if (accRow && !(accRow.value && accRow.value.__enc === 1)) await sbSet('kid_accounts', accounts);
      return json(res, 200, { ok: true, name,
        token: sign({ role: 'kid', name, exp: Date.now() + 180 * 24 * 3600 * 1000 }) });
    }
    if (data.action === 'coach') {
      if (rateLimited(ip, 'coach', 20)) return json(res, 429, { error: 'rate' });
      const hash = String(data.pinHash || '');
      if (!/^[a-f0-9]{64}$/.test(hash)) return json(res, 400, { error: 'bad hash' });
      const stored = await sbGet('trainer_server_pin_v1');
      if (!stored || !stored.hash) {
        /* trust-on-first-use: coach link is unlisted; first coach device claims */
        await sbSet('trainer_server_pin_v1', { hash, claimed_at: new Date().toISOString() });
      } else if (stored.hash !== hash) return json(res, 401, { error: 'wrong coach pin' });
      await migrateEncrypted();
      return json(res, 200, { ok: true,
        token: sign({ role: 'coach', name: 'Trainer', exp: Date.now() + 180 * 24 * 3600 * 1000 }) });
    }
    if (data.action === 'coach-change') {
      if (!auth || auth.role !== 'coach') return json(res, 401, { error: 'coach only' });
      const hash = String(data.pinHash || '');
      if (!/^[a-f0-9]{64}$/.test(hash)) return json(res, 400, { error: 'bad hash' });
      await sbSet('trainer_server_pin_v1', { hash, changed_at: new Date().toISOString() });
      return json(res, 200, { ok: true });
    }
    if (data.action === 'get') {
      const keys = Array.isArray(data.keys) ? data.keys.map(String).slice(0, 40) : [];
      return json(res, 200, { rows: await handleGet(keys, auth, data.parentId ? String(data.parentId) : null) });
    }
    if (data.action === 'like') {
      const prefix = String(data.prefix || '');
      if (!auth) return json(res, 401, { error: 'auth' });
      if (prefix === 'spiel_klug_score_') return json(res, 200, { rows: await sbLike(prefix) });
      if (prefix === 'spiel_klug_' && auth.role === 'coach') return json(res, 200, { rows: await sbLike(prefix) });
      return json(res, 403, { error: 'forbidden prefix' });
    }
    if (data.action === 'set') {
      const rows = Array.isArray(data.rows) ? data.rows.slice(0, 20) : [];
      await handleSet(rows, auth, data.parentId ? String(data.parentId) : null);
      return json(res, 200, { ok: true });
    }
    if (['next-drill','next-plan','my-rsvps','rsvp-insert','coach-rsvps','coach-drills',
         'coach-drill-next','coach-plan-publish'].includes(data.action)) {
      const rows = await handleTable(data, auth, ip);
      return json(res, 200, { ok: true, rows: rows });
    }
    if (data.action === 'migrate') {
      if (!auth || auth.role !== 'coach') return json(res, 401, { error: 'coach only' });
      const done = await migrateEncrypted();
      return json(res, 200, { ok: true, encrypted: done });
    }
    return json(res, 400, { error: 'unknown action' });
  } catch (e) {
    return json(res, e.code || 500, { error: e.code ? e.message : 'server' });
  }
};
