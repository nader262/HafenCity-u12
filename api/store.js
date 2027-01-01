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
  const h = Object.assign({ apikey: SB_KEY, 'Accept-Encoding': 'gzip' }, extra || {});
  if (SB_KEY && !SB_KEY.startsWith('sb_')) h.Authorization = 'Bearer ' + SB_KEY;
  return h;
}
const PLAYERS = ['Gulien','Navin','Mio','Fritz','Ibrahim','Freddy','Baran','Raysa','Dereck','Charlie','Tim','Luan','Vincent'];
/* spiel_klug_* keys are NOT public (audit fix 2027-01-01): the game
   belongs to the home team only, so anonymous callers and every other
   team are refused server-side (see gameKeyBlocked). */
const PUBLIC_KEYS = new Set(['team_roster','episode_visible','custom_next','u12_events_public']);
const ENCRYPTED_KEYS = new Set(['kid_accounts','kid_messages','kid_direct_messages','kid_feedback',
  'spiel_klug_parents','spiel_klug_trades','trainer_inbox_read','trainer_server_pin_v1','u12_profiles','analyzer_jobs',
  'custom_drills','drill_link_requests','u12_events','coach_helper_v1','coach_notify_v1','prompt_photo_requests',
  'coach_calendar_sessions','coach_inbox_read','player_evaluations_v1','season_plan_v1',
  'fees_v1','attendance_register_v1','matches_v1','development_v1','features7_v1']);
const COACH_ONLY = new Set(['trainer_inbox_read','trainer_server_pin_v1','push_subscriptions_v1','push_sent_v1',
  'drill_link_requests','custom_drills','u12_profiles','u12_tasks','u12_kasse','u12_lineup_current','u12_lineups',
  'u12_plans','u12_sessions','u12_session_draft','analyzer_jobs','u12_events','coach_helper_v1','coach_notify_v1','prompt_photo_requests','u12_cancelled_sessions','kid_notify_v1','coach_calendar_sessions','coach_inbox_read','player_evaluations_v1','season_plan_v1','fees_v1','attendance_register_v1','matches_v1','development_v1','team_settings_v1','features7_v1']);
const SHARED_GAME = new Set(['spiel_klug_challenges','spiel_klug_trades','spiel_klug_star',
  'spiel_klug_secret','spiel_klug_race','spiel_klug_parents','spiel_klug_tournament',
  'spiel_klug_weekly','spiel_klug_training','spiel_klug_coach']);
const PARENT_TTL_MS = 14 * 24 * 3600 * 1000;
/* ---- Multi-team layer (phase 1, 2027-01-01) ----
   Nader's current team is the first team ('u12'); its keys keep their
   legacy unprefixed names (dual-run, no data migration, no UI change).
   Every other team's private keys are stored prefixed team_<slug>__<key>
   and the signed session carries role + allowed teams. The proxy
   resolves the requested team BEFORE touching data and fails closed
   (403) for any team outside the session. Club admin reads details of
   every team (Nader's decision 2026-12-31) but writes another team's
   data only with an explicit adminEdit flag. Shared: drill library and
   question bank. Personal to the head coach: analyzer, prompt queue. */
const DEFAULT_TEAM = 'u12';
/* Home-team identity is the team id ONLY (audit fix 2027-01-01): a
   second team in the same age group (another U12) is not Nader's team
   and inherits nothing of it -- no coach name, rhythm, game or places.
   age_group is a label for logins/pickers, never an identity check. */
function isHomeTeam(team) { return team === DEFAULT_TEAM; }
/* Session lifetimes (audit fix 2027-01-01, was 180 days for everyone):
   owner/club-admin 30 days, coach/assistant 90, kid/parent 90.
   Sliding renewal: a session in its last third is re-issued in the
   X-Session-Token response header (same payload, fresh exp); clients
   that store it stay signed in, clients that ignore it simply expire
   at the stated lifetime. Preview/pending tokens never renew. */
const SESSION_TTL_MS = { ownerAdmin: 30 * 24 * 3600 * 1000,
  coach: 90 * 24 * 3600 * 1000, kidParent: 90 * 24 * 3600 * 1000 };
function sessionTtlMs(auth) {
  if (!auth || auth.preview === true) return 0;
  if (isOwner(auth) || isClubAdmin(auth)) return SESSION_TTL_MS.ownerAdmin;
  if (auth.role === 'coach' || auth.role === 'assistant_coach') return SESSION_TTL_MS.coach;
  if (auth.role === 'kid' || auth.role === 'parent') return SESSION_TTL_MS.kidParent;
  return 0;
}
function maybeRenewSession(res, auth) {
  try {
    const ttl = sessionTtlMs(auth);
    if (!ttl || !auth.exp) return;
    const remaining = auth.exp - Date.now();
    if (remaining <= 0 || remaining >= ttl / 3) return;
    res.setHeader('X-Session-Token',
      sign(Object.assign({}, auth, { exp: Date.now() + ttl })));
    res.setHeader('Access-Control-Expose-Headers', 'X-Session-Token');
  } catch (e) { /* renewal must never break the request itself */ }
}
const SHARED_KEYS = new Set(['custom_drills']);
const PERSONAL_COACH_KEYS = new Set(['analyzer_jobs','prompt_photo_requests',
  'trainer_server_pin_v1','coach_helper_v1','coach_notify_v1','push_subscriptions_v1','push_sent_v1']);
const ASSISTANT_BLOCKED = new Set(['u12_kasse','team_settings_v1','u12_profiles','analyzer_jobs','custom_drills',
  'drill_link_requests','trainer_inbox_read','trainer_server_pin_v1','coach_helper_v1',
  'coach_notify_v1','prompt_photo_requests','push_subscriptions_v1','push_sent_v1','kid_notify_v1','coach_inbox_read',
  'fees_v1','development_v1','player_evaluations_v1']);
/* ---- Assistant permissions (2027-01-01, head-coach controlled) ----
   Stored per assistant account on club_coaches_v1 (<name>.permissions),
   default all-off = read-only exactly as before. The head coach of the
   SAME team lists/sets them (assistant-permissions-list/-set); an
   assistant can never change his own flags, invite coaches, or reach
   admin/owner paths. Flags are re-read from the account record on
   every request (revalidateAuth attaches auth.permissions; gates call
   hasPerm), so a change hits existing sessions on their next request
   without logging the assistant out. Write implies view for the three
   view/write pairs (fees/kasse/evaluations): a save returns the read
   view, so write-without-view would write and then fail. The session
   meta / login responses carry the EFFECTIVE flags (implied included).
   Paths with no fitting flag stay head-coach-only and are documented
   at their gates: dfb-save, archive-create, coach game dashboard,
   analyzer/prompt/drill-link queues, custom_drills, u12_profiles,
   u12_tasks writes, spiel_klug_* writes, invites, club/owner actions. */
const ASSISTANT_PERMISSIONS = ['attendance_write','plans_write','messages_write',
  'players_write','matchday_write','fees_view','fees_write','kasse_view',
  'kasse_write','evaluations_view','evaluations_write','export'];
function normalizePermissions(raw) {
  const out = {};
  for (const f of ASSISTANT_PERMISSIONS)
    out[f] = !!(raw && typeof raw === 'object' && raw[f] === true);
  return out;
}
function effectivePermissions(raw) {
  const p = normalizePermissions(raw);
  if (p.fees_write) p.fees_view = true;
  if (p.kasse_write) p.kasse_view = true;
  if (p.evaluations_write) p.evaluations_view = true;
  return p;
}
function allPermissions() {
  const out = {};
  for (const f of ASSISTANT_PERMISSIONS) out[f] = true;
  return out;
}
/* Generic set keys an assistant may write with the named flag; every
   key not listed here stays blocked for assistants (fail closed). */
const ASSISTANT_SET_PERMS = {
  team_roster: 'players_write',
  u12_plans: 'plans_write', u12_sessions: 'plans_write',
  u12_session_draft: 'plans_write', u12_cancelled_sessions: 'plans_write',
  coach_calendar_sessions: 'plans_write', custom_next: 'plans_write',
  episode_visible: 'plans_write',
  kid_messages: 'messages_write', kid_direct_messages: 'messages_write',
  u12_events: 'matchday_write', u12_events_public: 'matchday_write',
  u12_lineup_current: 'matchday_write', u12_lineups: 'matchday_write',
  u12_kasse: 'kasse_write', team_settings_v1: 'kasse_write'
};
async function loadAssistantPermissions(auth) {
  if (!auth || auth.role !== 'assistant_coach') return null;
  if (auth.permissions) return auth.permissions;
  try {
    const coaches = (await sbGet('club_coaches_v1')) || {};
    const acc = coaches[auth.name];
    auth.permissions = (acc && acc.role === 'assistant_coach' &&
      acc.active !== false && acc.team === (auth.team || DEFAULT_TEAM))
      ? effectivePermissions(acc.permissions) : normalizePermissions(null);
  } catch (e) { auth.permissions = normalizePermissions(null); }
  return auth.permissions;
}
async function hasPerm(auth, flag) {
  if (!auth || isPreview(auth)) return false;
  if (auth.role === 'coach') return true;
  if (auth.role !== 'assistant_coach') return false;
  const perms = await loadAssistantPermissions(auth);
  return !!(perms && perms[flag]);
}
function permSync(auth, flag) {
  return !!(auth && auth.role === 'assistant_coach' && !isPreview(auth) &&
    auth.permissions && auth.permissions[flag]);
}
/* Assistant-only gate for read paths the head coach/admin already pass
   through their own checks: a non-assistant is untouched here. */
async function assistantGate(auth, ...flags) {
  if (!auth || auth.role !== 'assistant_coach') return;
  for (const f of flags)
    if (!(await hasPerm(auth, f))) throw forbid('assistant forbidden');
}
function baseKey(key) { return String(key).replace(/^team_[a-z0-9-]+__/, ''); }
function teamKey(key, team) {
  const k = baseKey(key);
  if (!team || team === DEFAULT_TEAM || SHARED_KEYS.has(k) || PERSONAL_COACH_KEYS.has(k)) return k;
  return 'team_' + team + '__' + k;
}
/* Owner-only key families: never readable/writable through generic
   get/set by anyone but the owner, whatever team_ prefix is used.
   Checks always run on the normalized base key (C1). */
const OWNER_ONLY_PREFIXES = ['club_', 'trainer_server_pin', 'analyzer', 'prompt', 'coach_helper'];
function isOwnerOnlyKey(key) {
  const k = baseKey(key);
  return OWNER_ONLY_PREFIXES.some((pre) => k.startsWith(pre));
}
/* Prototype-pollution guard: client-supplied object keys named
   __proto__/constructor/prototype are dropped recursively before any
   merge or store write (C2). */
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function cleanClientValue(value, depth) {
  depth = depth || 0;
  if (!value || typeof value !== 'object' || depth > 14) return value;
  if (Array.isArray(value)) return value.map((v) => cleanClientValue(v, depth + 1));
  const out = {};
  for (const k of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = cleanClientValue(value[k], depth + 1);
  }
  return out;
}
function isDangerousName(name) { return DANGEROUS_KEYS.has(String(name || '').trim()); }
/* Per-account PIN lockout (H1): consecutive failures are counted on the
   account record itself, so guessing is locked per account, not only
   per IP. 5 failures lock the account for 15 minutes; a success
   clears the counter. */
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
function pinLocked(rec) {
  return !!(rec && rec.locked_until && Date.parse(rec.locked_until) > Date.now());
}
function pinFail(rec) {
  if (!rec) return;
  rec.fail_count = (Number(rec.fail_count) || 0) + 1;
  if (rec.fail_count >= PIN_MAX_FAILS) {
    rec.locked_until = new Date(Date.now() + PIN_LOCK_MS).toISOString();
    rec.fail_count = 0;
  }
}
function pinOk(rec) {
  if (rec && (rec.fail_count || rec.locked_until)) {
    delete rec.fail_count; delete rec.locked_until; return true;
  }
  return false;
}
async function teamIsActive(team) {
  if (!team || team === DEFAULT_TEAM) return true;
  const teams = await clubTeams();
  const row = teams.find((t) => t.slug === team);
  return !!row && row.active !== false;
}
function isClubAdmin(auth) {
  return !!(auth && (auth.role === 'club_admin' ||
    (Array.isArray(auth.roles) && auth.roles.includes('club_admin'))));
}
function isOwner(auth) {
  return !!(auth && Array.isArray(auth.roles) && auth.roles.includes('owner'));
}
/* Owner coach-preview session: short-lived, one coach/team, read-only.
   Issued only by owner-coach-preview below; never carries owner/admin
   roles, so every owner/admin action answers it a plain 403. */
function isPreview(auth) { return !!(auth && auth.preview === true); }
/* Coach/admin session revocation: every account carries session_version;
   tokens carry sv at issue. Owner reset/revoke/disable/move/delete bumps
   or removes it, so already-issued tokens die on their next request.
   Legacy tokens without sv count as 0 and keep working until a bump. */
function accountSv(acc) { return Number(acc && acc.session_version) || 0; }
async function revalidateAuth(auth) {
  if (!auth) return auth;
  if (isNader(auth)) {
    /* Owner sessions end on PIN reset/change: trainer record carries sv;
       legacy tokens without sv count as 0 until the first bump. */
    const rec = await sbGet('trainer_server_pin_v1');
    if (accountSv(rec) !== (Number(auth.sv) || 0)) return null;
    return auth;
  }
  if (auth.role === 'club_admin') {
    const admins = (await sbGet('club_admins_v1')) || {};
    const acc = admins[auth.name];
    if (!acc || acc.active === false || accountSv(acc) !== (Number(auth.sv) || 0)) return null;
    return auth;
  }
  if (auth.role === 'kid') {
    /* Player sessions die on delete/deactivate/move/PIN change (sv
       bump) and when his team is disabled (H2). */
    const [reg, teamsNow] = await Promise.all([loadPlayerRegistry(), clubTeams()]);
    const player = reg.players.find((x) =>
      (auth.player_id && x.id === auth.player_id) ||
      (!auth.player_id && auth.login && x.login === auth.login));
    if (!player || player.active === false || isPending(player)) return null;
    if (player.team !== (auth.team || DEFAULT_TEAM)) return null;
    if ((Number(player.session_version) || 0) !== (Number(auth.sv) || 0)) return null;
    if (player.team && player.team !== DEFAULT_TEAM) {
      const row = teamsNow.find((t) => t.slug === player.team);
      if (!row || row.active === false) return null;
    }
    /* U10 and below: no direct player session, ever. A session issued
       before this rule (or before the team was marked U10) dies here;
       only the linked parent account may act for the child. */
    if (playerIsYoung(player, teamsNow)) return null;
    return auth;
  }
  if (auth.role === 'parent') {
    const [preg, reg, teamsNow] = await Promise.all(
      [loadParentRegistry(), loadPlayerRegistry(), clubTeams()]);
    const parent = preg.parents.find((x) => x.id === auth.parent_id);
    if (!parent || parent.status !== 'approved' || parent.active === false) return null;
    if ((Number(parent.session_version) || 0) !== (Number(auth.sv) || 0)) return null;
    const player = reg.players.find((x) => x.id === parent.player_id);
    if (!player || player.active === false || isPending(player)) return null;
    if (player.team !== parent.team || parent.team !== (auth.team || '')) return null;
    if (!playerIsYoung(player, teamsNow)) return null;
    const row = teamsNow.find((t) => t.slug === parent.team);
    if (!row || row.active === false) return null;
    return auth;
  }
  if ((auth.role === 'coach' || auth.role === 'assistant_coach') && auth.name && auth.name !== 'Trainer') {
    const [coachesRaw, teamsNow] = await Promise.all([sbGet('club_coaches_v1'), clubTeams()]);
    const coaches = coachesRaw || {};
    const acc = coaches[auth.name];
    if (!acc || acc.active === false) return null;
    if (acc.team && acc.team !== DEFAULT_TEAM) {
      const row = teamsNow.find((t) => t.slug === acc.team);
      if (!row || row.active === false) return null;
    }
    if (isPreview(auth)) {
      /* Owner preview stays bound to the coach's current team/role. */
      if (acc.team !== auth.team || acc.role !== (auth.roles || [])[0]) return null;
      if (auth.role === 'assistant_coach')
        auth.permissions = effectivePermissions(acc.permissions);
      return auth;
    }
    if (accountSv(acc) !== (Number(auth.sv) || 0)) return null;
    if (acc.team !== auth.team) return null;
    /* A role change (assistant <-> head coach) kills old sessions even
       if a future path forgets the sv bump; legacy records without a
       role keep working. Assistant flags attach fresh per request. */
    const wantRole = auth.role === 'coach' ? 'head_coach' : 'assistant_coach';
    if (acc.role && acc.role !== wantRole) return null;
    if (auth.role === 'assistant_coach')
      auth.permissions = effectivePermissions(acc.permissions);
    return auth;
  }
  return auth;
}
/* Nader's own session: new tokens carry owner; his pre-owner saved
   session (coach + club_admin on the first team) keeps working for his
   personal keys until he re-logs in. A standalone club_admin (role
   club_admin, not coach) and other teams' coaches never match. */
function isNader(auth) {
  return isOwner(auth) || !!(auth && auth.role === 'coach' && isClubAdmin(auth) &&
    (auth.team || DEFAULT_TEAM) === DEFAULT_TEAM);
}
/* Server audit log (owner only, encrypted club_audit_v1). Written by the
   proxy on club mutations; never served through get/set (club_* keys are
   blocked there) and never included in admin/coach responses. */
async function audit(auth, action, detail) {
  try {
    const log = (await sbGet('club_audit_v1')) || [];
    log.push({ at: new Date().toISOString(),
      actor: auth ? String(auth.name || auth.role || '?').slice(0, 80) : '?',
      role: isOwner(auth) ? 'owner' : (isClubAdmin(auth) ? 'club_admin' : (auth && auth.role) || '?'),
      action, detail: detail ? String(detail).slice(0, 200) : null });
    await sbSet('club_audit_v1', log.slice(-500));
  } catch (e) { /* audit failure must not break the mutation itself */ }
}
function authTeams(auth) {
  if (!auth) return [];
  if (Array.isArray(auth.teams)) return auth.teams;
  return [auth.team || DEFAULT_TEAM];
}
function resolveTeam(auth, requested) {
  const team = requested ? String(requested) : ((auth && auth.team) || DEFAULT_TEAM);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(team)) throw forbidTeam('bad team');
  if (!auth) {
    if (team === DEFAULT_TEAM && !requested) return team;
    if (team === DEFAULT_TEAM) return team; /* public keys only; canRead gates */
    throw forbidTeam('team forbidden');
  }
  if (team === DEFAULT_TEAM && requested && !isClubAdmin(auth) &&
      !authTeams(auth).includes(DEFAULT_TEAM)) throw forbidTeam('team forbidden');
  if (isClubAdmin(auth) || authTeams(auth).includes(team)) return team;
  throw forbidTeam('team forbidden');
}
function forbidTeam(msg) { const e = new Error(msg); e.code = 403; return e; }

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
/* Egress guard for large, rarely-changing rows: validate with a tiny
   updated_at-only read, reuse this function instance's decrypted copy
   when unchanged. Correctness is preserved because any write changes
   updated_at; a cold instance simply fetches once. */
const largeRowCache = new Map();
async function sbGetLarge(key) {
  const r = await fetch(SB + 'coach_store?select=updated_at&key=eq.' + encodeURIComponent(key),
    { headers: sbHeaders() });
  if (!r.ok) throw new Error('db ' + r.status);
  const meta = await r.json();
  const updatedAt = meta && meta.length ? meta[0].updated_at : null;
  const hit = largeRowCache.get(key);
  if (hit && hit.updatedAt === updatedAt) return hit.value;
  const row = await sbGetRaw(key);
  const value = row ? decryptValue(row.value) : null;
  largeRowCache.set(key, { updatedAt: row ? row.updated_at : updatedAt, value });
  return value;
}
async function sbSet(key, value) {
  const stored = ENCRYPTED_KEYS.has(baseKey(key)) || baseKey(key) === 'club_invites_v1' || baseKey(key) === 'club_coaches_v1' || baseKey(key) === 'club_teams_v1' || baseKey(key) === 'club_signup_requests_v1' || baseKey(key) === 'club_audit_v1' || baseKey(key) === 'club_admins_v1' || baseKey(key) === 'club_players_v1' || baseKey(key) === 'club_parents_v1' || baseKey(key) === 'club_owner_recovery_v1' || baseKey(key) === 'club_admin_seen_v1' || baseKey(key) === 'club_calendar_tokens_v1' || baseKey(key).startsWith('club_backup') ? encryptValue(value) : value;
  const r = await fetch(SB + 'coach_store?on_conflict=key', {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key, value: stored, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('db write ' + r.status);
  largeRowCache.delete(key);
}
async function sbLike(prefix) {
  const r = await fetch(SB + 'coach_store?select=key,value,updated_at&key=like.' + encodeURIComponent(prefix + '*'),
    { headers: sbHeaders() });
  if (!r.ok) throw new Error('db ' + r.status);
  return (await r.json()).map((row) => ({ key: row.key, value: decryptValue(row.value), updated_at: row.updated_at }));
}
/* Bounded-parallel map (order preserved): club-wide reads fan out to
   Supabase instead of one sequential round-trip per team. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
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
function mergeCustomDrills(existing, incoming) {
  const byId = new Map(); const order = [];
  const put = (d) => {
    if (!d || !d.id) return;
    const id = String(d.id);
    if (!byId.has(id)) { byId.set(id, d); order.push(id); return; }
    const old = byId.get(id);
    const ot = Date.parse(old.updated_at || old.created_at || '') || 0;
    const nt = Date.parse(d.updated_at || d.created_at || '') || 0;
    if (nt >= ot) byId.set(id, d);
  };
  (Array.isArray(existing) ? existing : []).forEach(put);
  (Array.isArray(incoming) ? incoming : []).forEach(put);
  return order.map((id) => byId.get(id));
}

/* Upcoming match/tournament events. The full list (including private
   events) is coach-only and encrypted at rest. The public key is derived
   here on the server from visible, non-deleted events only, with a narrow
   field set, so hiding in the interface is never the protection. */
function sanitizeEvent(e) {
  if (!e || !e.id || (e.type !== 'match' && e.type !== 'tournament')) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) || isNaN(Date.parse(e.date))) return null;
  return {
    id: String(e.id).slice(0, 80), type: e.type,
    title: String(e.title || '').slice(0, 120), date: e.date,
    time: /^\d{2}:\d{2}$/.test(String(e.time || '')) ? e.time : '',
    place: String(e.place || '').slice(0, 120),
    visible: !!e.visible, deleted: !!e.deleted,
    updated_at: e.updated_at || null
  };
}
function mergeEvents(existing, incoming) {
  const byId = new Map(); const order = [];
  const put = (raw) => {
    const e = sanitizeEvent(raw);
    if (!e) return;
    if (!byId.has(e.id)) { byId.set(e.id, e); order.push(e.id); return; }
    const ot = Date.parse(byId.get(e.id).updated_at || '') || 0;
    const nt = Date.parse(e.updated_at || '') || 0;
    if (nt >= ot) byId.set(e.id, e);
  };
  (Array.isArray(existing) ? existing : []).forEach(put);
  (Array.isArray(incoming) ? incoming : []).forEach(put);
  return order.map((id) => byId.get(id)).slice(-200);
}
function publicEvents(events) {
  return mergeEvents([], events)
    .filter((e) => e.visible && !e.deleted)
    .map((e) => ({ id: e.id, type: e.type, title: e.title, date: e.date, time: e.time, place: e.place }));
}
function filterForKid(key, value, name, auth) {
  const mine = (v) => v === name || (auth && (v === auth.login || v === auth.player_id));
  if (key === 'kid_messages') return (Array.isArray(value) ? value : []).filter((m) => m && (m.target === 'all' || mine(m.target)));
  if (key === 'kid_direct_messages') return (Array.isArray(value) ? value : []).filter((m) => m &&
    (m.from_login || m.player_id ? mine(m.from_login) || mine(m.player_id) : mine(m.from)));
  if (key === 'kid_feedback') {
    const out = {};
    for (const iso of Object.keys(value || {})) {
      const day = value[iso] || {};
      const k = [name, auth && auth.login, auth && auth.player_id].find((x) => x && day[x]);
      if (k) out[iso] = { [name]: day[k] };
    }
    return out;
  }
  if (key === 'kid_accounts') {
    const out = {};
    for (const n of Object.keys(value || {})) out[n] = { registered: true };
    return out;
  }
  return value;
}
/* Spiel klug is Nader's team's game only (2027-01-01): a kid session
   from any other team and every parent session are blocked from all
   spiel_klug_* keys on every path (get via canRead, set, like prefix).
   Home-team kids/coach and coach-game-dashboard are untouched.
   Anonymous callers (incl. the legacy parentId entry) are refused
   every game key; a game key addressed to a non-home team is refused
   for everyone, so no prefixed copy can be read or written. */
function isGameKey(key) { return baseKey(key).startsWith('spiel_klug_'); }
function gameKeyBlocked(auth) {
  /* Home team only: anonymous, parents, and every session whose teams
     do not include the home team id are blocked -- coach, assistant
     and kid alike. Owner/club-admin keep oversight access. */
  if (!auth || auth.role === 'parent') return true;
  if (isOwner(auth) || isClubAdmin(auth)) return false;
  return !authTeams(auth).includes(DEFAULT_TEAM);
}
function canRead(rawKey, auth, parentId) {
  if (auth && auth.role === 'parent') return false; /* parent: dedicated actions only */
  const key = baseKey(rawKey);
  if (isGameKey(key) && gameKeyBlocked(auth)) return false;
  if (key.startsWith('recipe_') || key.startsWith('club_')) return false;
  if (isOwnerOnlyKey(key)) return isNader(auth);
  if (key === 'kid_accounts') {
    return !!(auth && (auth.role === 'coach' || auth.role === 'kid' || isClubAdmin(auth)));
  }
  /* Player evaluations are served only through player-development
     (team-checked, assistant excluded), never via generic get. */
  if (['player_evaluations_v1','season_plan_v1','fees_v1','attendance_register_v1','matches_v1','development_v1','features7_v1'].includes(key)) return false;
  if (PERSONAL_COACH_KEYS.has(key)) return isNader(auth);
  if (PUBLIC_KEYS.has(key)) return true;
  if (!auth) return false;
  if (auth.role === 'assistant_coach') {
    if (key === 'u12_kasse' || key === 'team_settings_v1')
      return permSync(auth, 'kasse_view');
    return !ASSISTANT_BLOCKED.has(key);
  }
  if (auth.role === 'coach' || isClubAdmin(auth)) return true;
  if (COACH_ONLY.has(key)) return false;
  if (key.startsWith('spiel_klug_score_') || SHARED_GAME.has(key)) return true;
  return ['kid_messages','kid_direct_messages','kid_feedback'].includes(key);
}
/* Approved players are the roster source of truth. A stale coach device
   may still hold the old fixed roster; merging the registry here means a
   newly approved player appears in every coach list (incl. message
   recipients) immediately, and only his own team's players ever appear.
   Returned as an array: the legacy coach/kids apps normalize arrays only,
   so the old {players:[...]} shape silently fell back to the fixed 13. */
const rosterCache = new Map(); /* team+fingerprint -> {at, value}, 5s */
async function rosterForTeam(team, rawEntries) {
  const fp = team + ':' + crypto.createHash('sha256')
    .update(JSON.stringify(rawEntries || [])).digest('hex').slice(0, 16);
  const hit = rosterCache.get(fp);
  if (hit && Date.now() - hit.at < 5000)
    return JSON.parse(JSON.stringify(hit.value));
  const reg = isHomeTeam(team) ? await ensureU12Players()
    : await loadPlayerRegistry();
  const approved = reg.players.filter((x) => x.team === team && x.active !== false &&
    !isPending(x) && x.name !== 'Trainer (Test)');
  const byId = new Map(approved.map((x) => [x.id, x]));
  const byLogin = new Map(approved.map((x) => [x.login, x]));
  const used = new Set(); const out = [];
  for (const e of (Array.isArray(rawEntries) ? rawEntries : [])) {
    if (!e || typeof e !== 'object') continue;
    const player = (e.id && byId.get(e.id)) || (e.login && byLogin.get(e.login)) ||
      approved.find((x) => x.name === e.name && !used.has(x.id));
    if (!player || used.has(player.id)) continue;
    used.add(player.id);
    out.push({ id: player.id, name: player.name, login: player.login,
      position: String(e.position || ''), foot: String(e.foot || '') });
  }
  for (const player of approved) {
    if (!used.has(player.id)) out.push({ id: player.id, name: player.name, login: player.login, position: '', foot: '' });
  }
  rosterCache.set(fp, { at: Date.now(), value: out });
  if (rosterCache.size > 64) rosterCache.clear();
  return JSON.parse(JSON.stringify(out));
}
async function handleGet(keys, auth, parentId, team) {
  await loadAssistantPermissions(auth);
  /* Keys fetched in parallel (order preserved); each key's checks and
     filtering are unchanged, so team_roster no longer waits behind
     every other key's round-trip. */
  const rows = (await Promise.all(keys.map(async (rawKey) => {
    const key = baseKey(rawKey);
    if (!/^[a-z0-9_]+$/i.test(rawKey) || !canRead(key, auth, parentId) ||
        (isGameKey(key) && !isHomeTeam(team))) {
      const e = new Error('forbidden'); e.code = 403; throw e;
    }
    const row = await sbGetRaw(teamKey(key, team));
    if (!row) {
      if (key === 'team_roster') {
        let roster = await rosterForTeam(team, []);
        if (!auth || auth.role === 'kid') {
          roster = roster.map((e) => ({ name: e.name, position: e.position, foot: e.foot }));
        }
        return { key, value: roster, updated_at: null };
      }
      return null;
    }
    let value = decryptValue(row.value);
    if (key === 'team_roster') {
      let raw = value && Array.isArray(value.players) ? value.players
        : (Array.isArray(value) ? value : []);
      if (raw.some((e) => !e || typeof e !== 'object' || !e.login)) {
        raw = await syncRosterPlayers(team, raw);
      }
      value = await rosterForTeam(team, raw);
      /* Visitors/kids get names only: no player ids or login names
         (H3). Coach/assistant/admin keep the full roster. */
      if (!auth || auth.role === 'kid') {
        value = value.map((e) => ({ name: e.name, position: e.position, foot: e.foot }));
      }
    }
    if (key === 'kid_accounts') {
      /* PIN hashes never leave the server, for anyone (C3): every
         reader gets registered flags only. */
      value = filterForKid(key, value, auth && auth.name, auth);
    } else if (key === 'spiel_klug_parents' &&
        !(auth && (auth.role === 'coach' || isClubAdmin(auth)))) {
      /* Always filtered (H7): a caller sees only his own parent entry,
         and only while it is fresh. No parentId = empty. */
      value = parentId
        ? (Array.isArray(value) ? value : []).filter((e) => e && e.id === parentId &&
            Date.now() - (Date.parse(e.at) || 0) < PARENT_TTL_MS)
        : [];
    } else if (auth && auth.role === 'kid') {
      value = filterForKid(key, value, auth.name, auth);
    }
    return { key, value, updated_at: row.updated_at };
  }))).filter(Boolean);
  return rows;
}
/* Coach push: meaningful kid activity only. Message bodies never leave
   the app. An RSVP carries only the boy, coming/excused, session date and
   the fixed training time, at the coach's explicit request, and is sent
   solely to his enrolled coach devices / paired watch helper. */
const coachEvents = [];
const kidEvents = [];
const pushSends = [];
function queueKidEvent(type, eventId, detail) {
  kidEvents.push({ type, eventId: String(eventId).replace(/[^A-Za-z0-9:_-]/g, '-').slice(0, 120),
    detail: detail || null });
}
function queueCoachEvent(type, eventId, kidName, detail) {
  coachEvents.push({ type, eventId: String(eventId).replace(/[^A-Za-z0-9:_-]/g, '-').slice(0, 120),
    kidHash: crypto.createHash('sha256').update('kid:' + kidName).digest('hex').slice(0, 16),
    detail: detail || null });
}
/* Coach message -> push to that team's kid devices only. The proof is
   HMAC-bound to team + message id; api/push.js re-reads the message
   from the team's own kid_messages and filters recipients by team. */
function queuePushSend(team, messageId) {
  pushSends.push({ team: team || DEFAULT_TEAM, messageId: String(messageId) });
}
/* Event ids stay legacy-shaped for the first team (dedupe continuity)
   and gain the team slug for every other team, so identical events in
   two teams can never dedupe each other away. */
function teamEventId(base, team) {
  return (!team || team === DEFAULT_TEAM) ? base : base + '-' + team;
}
async function flushCoachEvents(req) {
  const events = coachEvents.splice(0, coachEvents.length);
  const kids = kidEvents.splice(0, kidEvents.length);
  const sends = pushSends.splice(0, pushSends.length);
  if ((!events.length && !kids.length && !sends.length) || !secret()) return;
  const host = String((req && req.headers && req.headers.host) || '');
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return;
  for (const ev of events.slice(0, 3)) {
    try {
      const proof = crypto.createHmac('sha256', secret())
        .update('coach-event:' + ev.type + ':' + ev.eventId + ':' + JSON.stringify(ev.detail || null)).digest('hex');
      await fetch('https://' + host + '/api/push', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'coach-event', type: ev.type, eventId: ev.eventId,
          kidHash: ev.kidHash, detail: ev.detail || null, proof }) });
    } catch (e) { /* push failure must never break the kid's write */ }
  }
  for (const ev of kids.slice(0, 3)) {
    try {
      const proof = crypto.createHmac('sha256', secret())
        .update('kid-event:' + ev.type + ':' + ev.eventId + ':' + JSON.stringify(ev.detail || null)).digest('hex');
      await fetch('https://' + host + '/api/push', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'kid-event', type: ev.type, eventId: ev.eventId,
          detail: ev.detail || null, proof }) });
    } catch (e) { /* push failure must never break the write */ }
  }
  /* Coach-message pushes: one call per message (a broadcast is one
     message; an RSVP reminder round is one per open player), small
     parallel batches so a big reminder round stays fast. */
  const sendBatch = sends.slice(0, 40);
  for (let i = 0; i < sendBatch.length; i += 5) {
    await Promise.all(sendBatch.slice(i, i + 5).map(async (s) => {
      try {
        const proof = crypto.createHmac('sha256', secret())
          .update('push-send:' + s.team + ':' + s.messageId).digest('hex');
        await fetch('https://' + host + '/api/push', { method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'send', team: s.team,
            messageId: s.messageId, proof }) });
      } catch (e) { /* push failure must never break the coach's write */ }
    }));
  }
}

/* ---- Unique player login names (2027-01-01) ----
   Display names may repeat (two Alis in one team, same name in other
   teams). Every player gets a club-wide unique readable login name
   generated server-side: <firstname>.<agegroup>, then .2/.3 on clash.
   Registry lives encrypted in club_players_v1; a removed player's login
   stays reserved so an old account can never be inherited. Attendance,
   scores and messages bind to the player id / login in the session,
   never to the display name alone. U12 legacy accounts keep their
   name key + PIN hash; name-pick login stays as a transition. */
let playerQueue = Promise.resolve();
function withPlayerLock(fn) {
  const run = playerQueue.then(fn, fn);
  playerQueue = run.then(() => {}, () => {});
  return run;
}
function loginPart(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '');
}
function agePart(ageGroup, team) {
  const m = String(ageGroup || '').toLowerCase().match(/u\s?(\d{1,2})/);
  if (m) return 'u' + m[1];
  const a = loginPart(ageGroup);
  if (a) return a.slice(0, 12);
  return loginPart(team) || 'team';
}
function makeLogin(reg, name, ageGroup, team) {
  const first = loginPart(String(name).trim().split(/\s+/)[0]) || 'spieler';
  const base = first + '.' + agePart(ageGroup, team);
  const taken = new Set((reg.players || []).map((x) => x.login).concat(reg.reserved || []));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken.has(base + '.' + n)) return base + '.' + n;
  return base + '.' + Date.now().toString(36);
}
async function loadPlayerRegistry() {
  /* sbGetLarge validates updated_at with a tiny read and reuses the
     decrypted copy; cloned here because callers mutate the registry
     before writing it back. */
  const rawReg = await sbGetLarge('club_players_v1');
  const reg = rawReg ? JSON.parse(JSON.stringify(rawReg)) : {};
  if (!Array.isArray(reg.players)) reg.players = [];
  if (!Array.isArray(reg.reserved)) reg.reserved = [];
  return reg;
}
async function teamAgeGroup(team) {
  if (team === DEFAULT_TEAM) return 'U12';
  const registry = (await sbGet('club_teams_v1')) || [];
  const row = registry.find((t) => t.slug === team);
  return row ? (row.age_group || '') : '';
}
function addPlayer(reg, name, team, ageGroup) {
  const player = { id: 'pl' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
    login: makeLogin(reg, name, ageGroup, team), name, team,
    age_group: ageGroup || '', active: true, created_at: new Date().toISOString() };
  reg.players.push(player);
  return player;
}
/* ---- Player self-signup with coach approval (2027-01-01) ----
   A player creates his own profile (name + team + own PIN). The login
   name is generated here, the account stays 'pending' in this encrypted
   registry (PIN hash only, no kid_accounts entry, no session, no team
   data) until the head coach of HIS team approves. Reject/expiry deletes
   the record and its PIN hash; the login name stays reserved forever.
   Players without a status field (all existing boys, coach-added roster
   players) are approved implicitly: accounts, PINs and sessions are
   untouched. Pending requests expire after 14 days. */
const PENDING_TTL_MS = 14 * 24 * 3600 * 1000;
const PENDING_TEAM_CAP = 20;
function isPending(x) { return !!(x && x.status === 'pending'); }
function prunePending(reg, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  let changed = false;
  reg.players = reg.players.filter((x) => {
    if (isPending(x) && now - (Date.parse(x.requested_at || x.created_at || '') || 0) > PENDING_TTL_MS) {
      if (!reg.reserved.includes(x.login)) reg.reserved.push(x.login);
      changed = true;
      return false;
    }
    return true;
  });
  return changed;
}
async function clubTeams() {
  const rawTeams = await sbGetLarge('club_teams_v1');
  const registry = rawTeams ? JSON.parse(JSON.stringify(rawTeams)) : [];
  const teams = Array.isArray(registry) ? registry.slice() : [];
  if (!teams.some((t) => t.slug === DEFAULT_TEAM)) {
    teams.unshift({ slug: DEFAULT_TEAM, name: '1./2. D-Jugend (U12)', age_group: 'U12', active: true, is_test: false });
  }
  return teams;
}
/* ---- U10 and below: parent-only access (2027-01-01, Nader) ----
   Teams whose age group is U10 or younger have NO direct player
   login and NO player self-signup. A parent account is linked to
   exactly one player, is approved by that team's head coach, and may
   only see that child's team plan and answer attendance for him.
   Age is read from the explicit U-number first; F/G/Bambini and a
   bare E-Jugend (which includes U10) count as young, an explicit
   U11+ never does. */
function ageNumberFromText(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/u\s?(\d{1,2})/);
  if (m) return Number(m[1]);
  if (/bambin|g\s?-?\s?jugend/.test(t)) return 7;
  if (/f\s?-?\s?jugend/.test(t)) return 9;
  if (/e\s?-?\s?jugend/.test(t)) return 10;
  return null;
}
function isYoungAge(ageGroup, teamName) {
  const n = ageNumberFromText(ageGroup);
  if (n !== null) return n <= 10;
  const m = ageNumberFromText(teamName);
  return m !== null && m <= 10;
}
function playerIsYoung(player, teams) {
  if (!player || player.team === DEFAULT_TEAM) return false;
  const row = (teams || []).find((t) => t.slug === player.team);
  if (row) return isYoungAge(row.age_group, row.name);
  return isYoungAge(player.age_group, '');
}
async function teamIsYoung(team) {
  if (!team || team === DEFAULT_TEAM) return false;
  const teams = await clubTeams();
  const row = teams.find((t) => t.slug === team);
  return !!row && isYoungAge(row.age_group, row.name);
}
async function loadParentRegistry() {
  const reg = (await sbGet('club_parents_v1')) || {};
  if (!Array.isArray(reg.parents)) reg.parents = [];
  if (!Array.isArray(reg.reserved)) reg.reserved = [];
  return reg;
}
function prunePendingParents(reg, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  let changed = false;
  reg.parents = reg.parents.filter((x) => {
    if (x.status === 'pending' &&
        now - (Date.parse(x.requested_at || x.created_at || '') || 0) > PENDING_TTL_MS) {
      if (!reg.reserved.includes(x.login)) reg.reserved.push(x.login);
      changed = true;
      return false;
    }
    return true;
  });
  return changed;
}
function makeParentLogin(preg, playerName, ageGroup, team) {
  const first = loginPart(String(playerName).trim().split(/\s+/)[0]) || 'kind';
  const base = 'eltern.' + first + '.' + agePart(ageGroup, team);
  const taken = new Set(preg.parents.map((x) => x.login).concat(preg.reserved || []));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken.has(base + '.' + n)) return base + '.' + n;
  return base + '.' + Date.now().toString(36);
}
/* Account entry lookup that never merges two same-name boys: the
   player-id key wins; the legacy name key counts only when it belongs
   to this player (or predates player ids). */
function accountEntryFor(player, accounts) {
  if (!player || !accounts) return null;
  if (accounts[player.id]) return accounts[player.id];
  const byName = accounts[player.name];
  if (byName && (!byName.player_id || byName.player_id === player.id)) return byName;
  return null;
}
function newAccountKey(player, reg, accounts) {
  if (player.team !== DEFAULT_TEAM) return player.id;
  const dup = reg.players.some((x) => x.id !== player.id && x.team === player.team &&
    x.name === player.name && x.active !== false && !isPending(x));
  const byName = accounts[player.name];
  if (dup || (byName && byName.player_id && byName.player_id !== player.id)) return player.id;
  return player.name;
}
/* Seed Nader's current boys exactly once each;
   PINs and legacy account keys are untouched. */
async function ensureU12Players() {
  return withPlayerLock(async () => {
    const reg = await loadPlayerRegistry();
    let changed = false;
    for (const name of PLAYERS) {
      if (!reg.players.some((x) => x.team === DEFAULT_TEAM && x.name === name && x.status !== 'pending')) {
        addPlayer(reg, name, DEFAULT_TEAM, 'U12'); changed = true;
      }
    }
    if (changed) await sbSet('club_players_v1', reg);
    return reg;
  });
}
/* Coach saves a roster (names or {id,name} entries): match by id first,
   then by unmatched same-name entries of this team, create the rest
   (duplicates get .2 logins), deactivate removed ones (login reserved).
   Returns enriched entries the coach UI shows with the login name. */
async function syncRosterPlayers(team, entries) {
  rosterCache.clear();
  return withPlayerLock(async () => {
    const reg = await loadPlayerRegistry();
    if (team === DEFAULT_TEAM) {
      for (const name of PLAYERS) {
        if (!reg.players.some((x) => x.team === DEFAULT_TEAM && x.name === name && x.status !== 'pending')) {
          addPlayer(reg, name, DEFAULT_TEAM, 'U12');
        }
      }
    }
    prunePending(reg);
    const ageGroup = await teamAgeGroup(team);
    const mine = reg.players.filter((x) => x.team === team);
    const used = new Set();
    const out = [];
    for (const entry of entries.slice(0, 60)) {
      const name = String((entry && typeof entry === 'object' ? entry.name : entry) || '')
        .trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!name) continue;
      let player = null;
      if (entry && entry.id) player = mine.find((x) => x.id === entry.id && !isPending(x) && !used.has(x.id));
      if (!player) player = mine.find((x) => x.name === name && x.active !== false && !isPending(x) && !used.has(x.id));
      if (!player) { player = addPlayer(reg, name, team, ageGroup); mine.push(player); }
      player.name = name; player.active = true; used.add(player.id);
      out.push({ id: player.id, name: player.name, login: player.login });
    }
    for (const x of mine) {
      /* Approved self-signup accounts survive a stale roster save that
         omits them; only coach-added entries deactivate by omission. */
      if (!used.has(x.id) && x.active && !isPending(x) && x.status !== 'approved' && x.name !== 'Trainer (Test)') {
        x.active = false;
        x.session_version = (Number(x.session_version) || 0) + 1;
        if (!reg.reserved.includes(x.login)) reg.reserved.push(x.login);
      }
    }
    await sbSet('club_players_v1', reg);
    return out;
  });
}
function accountKeyFor(player) {
  return player.team === DEFAULT_TEAM ? player.name : player.id;
}
async function playerByLogin(login) {
  const wanted = String(login || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(\.[a-z0-9]+)+$/.test(wanted)) return null;
  let reg = await loadPlayerRegistry();
  let player = reg.players.find((x) => x.login === wanted && x.active !== false);
  if (!player) { reg = await ensureU12Players(); player = reg.players.find((x) => x.login === wanted && x.active !== false); }
  return player || null;
}
function kidToken(player) {
  return sign({ role: 'kid', name: player.name, player_id: player.id, login: player.login,
    team: player.team, teams: [player.team], sv: Number(player.session_version) || 0,
    exp: Date.now() + SESSION_TTL_MS.kidParent });
}

async function handleSet(rowsIn, auth, parentId, team, adminEdit) {
  if (auth && auth.role === 'parent') { const e = new Error('parent read-only'); e.code = 403; throw e; }
  for (const rowIn of rowsIn) {
    const rawKey = String(rowIn.key || '');
    const key = baseKey(rawKey);
    if (isGameKey(key) && (gameKeyBlocked(auth) || !isHomeTeam(team))) {
      const e = new Error('game forbidden'); e.code = 403; throw e;
    }
    const row = { key, value: cleanClientValue(rowIn.value) };
    if (!/^[a-z0-9_]+$/i.test(rawKey) || key.startsWith('recipe_') || key.startsWith('club_') ||
        ['player_evaluations_v1','season_plan_v1','fees_v1','attendance_register_v1','matches_v1','development_v1','features7_v1'].includes(key) || key === 'kid_accounts' ||
        (isOwnerOnlyKey(key) && !isNader(auth))) {
      const e = new Error('forbidden'); e.code = 403; throw e;
    }
    if (JSON.stringify(row.value).length > 900000) { const e = new Error('too big'); e.code = 413; throw e; }
    if (auth && auth.role === 'assistant_coach') {
      const flag = ASSISTANT_SET_PERMS[key];
      if (!flag || !(await hasPerm(auth, flag))) {
        const e = new Error('assistant forbidden'); e.code = 403; throw e;
      }
    }
    if (auth && (auth.role === 'coach' || auth.role === 'assistant_coach' || isClubAdmin(auth))) {
      if ((PERSONAL_COACH_KEYS.has(key) || key === 'custom_drills') && !isNader(auth)) {
        const e = new Error('forbidden'); e.code = 403; throw e;
      }
      if (isClubAdmin(auth) && !authTeams(auth).includes(team) && !adminEdit) {
        const e = new Error('admin edit needs explicit flag'); e.code = 403; throw e;
      }
      const skey = teamKey(key, team);
      if (key === 'team_roster') {
        const raw = row.value && Array.isArray(row.value.players) ? row.value.players
          : (Array.isArray(row.value) ? row.value : []);
        const players = await syncRosterPlayers(team, raw);
        await sbSet(skey, { players });
      } else if (key === 'u12_events') {
        /* Merge by id (newer tombstone wins) so a stale coach device cannot
           erase a newer event, then re-derive the public list server-side. */
        const merged = mergeEvents(await sbGet(skey), row.value);
        await sbSet(skey, merged);
        await sbSet(teamKey('u12_events_public', team), publicEvents(merged));
      } else if (key === 'u12_events_public') {
        /* Never trust a client-written public list: re-derive it. */
        await sbSet(skey, publicEvents(await sbGet(teamKey('u12_events', team))));
      } else if (key === 'team_settings_v1') {
        /* Per-team coach settings (2027-01-01): only known flags are
           stored, merged over the previous value so a stale device
           cannot wipe other settings. kasse_hidden hides the team
           cash box in the coach UI; the kasse data itself is kept. */
        const prev = (await sbGet(skey)) || {};
        const next = Object.assign({}, prev);
        if (row.value && typeof row.value === 'object' &&
            typeof row.value.kasse_hidden === 'boolean') {
          next.kasse_hidden = row.value.kasse_hidden;
        }
        next.updated_at = new Date().toISOString();
        await sbSet(skey, next);
      } else if (key === 'custom_drills') {
        /* A stale coach device must not erase drills appended server-side
           by the extraction worker. Merge by id; newer tombstones win. */
        await sbSet(skey, mergeCustomDrills(await sbGet(skey), row.value));
      } else {
        if (key === 'spiel_klug_coach' && row.value && typeof row.value === 'object') {
          const prev = await sbGet(skey);
          const at = String(row.value.at || '');
          if (at && (!prev || String(prev.at || '') !== at)) {
            queueKidEvent('challenge', teamEventId('coach-challenge-' + at, team),
              { from: 'coach', coach: auth.name || '', team,
                round: Number(row.value.round) || null });
          }
        }
        await sbSet(skey, row.value);
      }
      if (adminEdit && !authTeams(auth).includes(team)) await audit(auth, 'admin-edit-write', team + ':' + key);
      if (auth.role === 'assistant_coach') await audit(auth, 'assistant-set', team + ':' + key);
      continue;
    }
    const skey = teamKey(key, team);
    if (key === 'spiel_klug_parents' && parentId) {
      const existing = (await sbGet(skey)) || [];
      const mine = (Array.isArray(row.value) ? row.value : []).filter((e) => e && e.id === parentId);
      if (!mine.length) { const e = new Error('parent entry'); e.code = 403; throw e; }
      await sbSet(skey, mergeArrays(existing, mine, () => true).slice(-60));
      continue;
    }
    if (!auth || auth.role !== 'kid') { const e = new Error('auth'); e.code = 401; throw e; }
    const name = auth.name;
    if (key === 'spiel_klug_score_' + slug(name) || key === 'spiel_klug_score_' + slug(name) + '_' ||
        (auth.login && key === 'spiel_klug_score_' + slug(auth.login))) {
      const v = row.value || {};
      if (v.name && v.name !== name) { const e = new Error('score name'); e.code = 403; throw e; }
      const prev = await sbGet(skey);
      const pts = Number(v.total != null ? v.total : (v.points != null ? v.points : v.pts));
      const prevPts = prev ? Number(prev.total != null ? prev.total : (prev.points != null ? prev.points : prev.pts)) : 0;
      if (isFinite(pts) && isFinite(prevPts) && pts < prevPts) { const e = new Error('score decrease'); e.code = 403; throw e; }
      /* Reasonable ceiling (H7): 1000 questions, points once each;
         20000 is twice the theoretical maximum. Topic counters and
         the answers map are capped the same way. */
      if (!isFinite(pts) || pts < 0 || pts > 20000) { const e = new Error('score cap'); e.code = 403; throw e; }
      for (const field of ['topicCorrect', 'topicWrong']) {
        const counters = v[field];
        if (counters && typeof counters === 'object') {
          for (const t of Object.keys(counters)) {
            const n = Number(counters[t]);
            if (!isFinite(n) || n < 0 || n > 1000) { const e = new Error('score cap'); e.code = 403; throw e; }
          }
        }
      }
      if (v.answers && typeof v.answers === 'object' &&
          Object.keys(v.answers).length > 1000) { const e = new Error('score cap'); e.code = 403; throw e; }
      await sbSet(skey, row.value);
      if (isFinite(pts) && pts > prevPts && (prevPts === 0 || pts - prevPts >= 30)) {
        queueCoachEvent('game', teamEventId('score-' + slug(name) + '-' + pts, team),
          name, { team });
      }
      continue;
    }
    if (key === 'kid_direct_messages') {
      const existing = (await sbGet(skey)) || [];
      const mine = (Array.isArray(row.value) ? row.value : [])
        .filter((m) => m && (m.from === name || m.from === auth.login || m.from === auth.player_id))
        .map((m) => ({ id: String(m.id || '').slice(0, 80), from: name,
          from_login: auth.login || null, player_id: auth.player_id || null,
          body: String(m.body || '').slice(0, 500),
          created_at: m.created_at || new Date().toISOString() }))
        .filter((m) => m.id && m.body);
      const known = new Set(existing.map((m) => m && m.id));
      await sbSet(skey, mergeArrays(existing, mine, (old) => old.from === name || old.from === auth.login).slice(-300));
      for (const m of mine) if (m.id && !known.has(m.id)) queueCoachEvent('message', 'dm-' + m.id, name, { team });
      continue;
    }
    if (key === 'kid_feedback') {
      const existing = (await sbGet(skey)) || {};
      for (const iso of Object.keys(row.value || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
        const src = row.value[iso] || {};
        const fk = [name, auth.login, auth.player_id].find((x) => x && src[x]);
        if (fk) {
          existing[iso] = existing[iso] || {};
          existing[iso][auth.login || name] = src[fk];
        }
      }
      await sbSet(skey, existing);
      queueCoachEvent('feedback',
        teamEventId('fb-' + slug(name) + '-' + new Date().toISOString().slice(0, 10), team),
        name, { team });
      continue;
    }
    if (SHARED_GAME.has(key) && key !== 'spiel_klug_parents') {
      if (Array.isArray(row.value)) {
        const existing = (await sbGet(skey)) || [];
        await sbSet(skey, mergeArrays(existing, row.value, () => true).slice(-120));
        if (key === 'spiel_klug_challenges') {
          const known = new Set(existing.map((e) => e && e.id));
          for (const e of row.value) if (e && e.id && !known.has(e.id)) {
            queueCoachEvent('game', teamEventId('challenge-' + e.id, team), name, { team });
            /* Other boys get the challenge push; sender excluded server-side.
               Only the authenticated writer's name is trusted as sender. */
            queueKidEvent('challenge', teamEventId('challenge-' + e.id, team),
              { from: name, from_login: auth.login || null, team,
                round: Number(e.round) || null });
          }
        }
      } else if (['spiel_klug_race','spiel_klug_secret','spiel_klug_star','spiel_klug_tournament'].includes(key)) {
        /* shared state objects: kid writes allowed (votes/race), coach keys stay coach-only below */
        if (key === 'spiel_klug_tournament') { const e = new Error('coach key'); e.code = 403; throw e; }
        await sbSet(skey, row.value);
      } else { const e = new Error('shared shape'); e.code = 403; throw e; }
      continue;
    }
    if (key === 'spiel_klug_parents') {
      const existing = (await sbGet(skey)) || [];
      const mine = (Array.isArray(row.value) ? row.value : []).filter((e) => e && (e.kid === name || e.kid === auth.login || e.kid === auth.player_id));
      await sbSet(skey, mergeArrays(existing, mine, (old) => old.kid === name).slice(-60)); continue;
    }
    const e = new Error('forbidden'); e.code = 403; throw e;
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
    headers: sbHeaders(opts.body || opts.prefer
      ? Object.assign(opts.body ? { 'Content-Type': 'application/json' } : {},
          { Prefer: opts.prefer || 'return=minimal' }) : {}),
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
/* Hall closed for clubs in the winter break: these sessions do not exist.
   Server-side guard so no plan, RSVP, marked drill or notification can
   recreate them; the next real session is 2027-01-05. */
const CANCELLED_SESSIONS = new Set(['2026-12-22','2026-12-24','2026-12-29','2026-12-31']);
/* team_id column probe: before Nader runs the SQL the tables have no
   team_id and non-default teams fail closed; after it, the same code
   scopes every table path by team automatically. Cached per instance. */
const teamColCache = new Map();
async function hasTeamCol(table) {
  if (!teamColCache.has(table)) {
    teamColCache.set(table, (async () => {
      try {
        const r = await fetch(SB + table + '?select=team_id&limit=1', { headers: sbHeaders() });
        return r.ok;
      } catch (e) { return false; }
    })());
  }
  return teamColCache.get(table);
}
function teamFilter(team, hasCol) {
  if (!hasCol) return '';
  return team === DEFAULT_TEAM ? '&or=(team_id.eq.' + DEFAULT_TEAM + ',team_id.is.null)'
    : '&team_id=eq.' + encodeURIComponent(team);
}
async function handleTable(data, auth, ip, team, adminEdit) {
  const action = data.action;
  const tableOf = { 'next-drill': 'video_drills', 'coach-drill-next': 'video_drills',
    'next-plan': 'training_sessions', 'coach-plan-publish': 'training_sessions',
    'my-rsvps': 'rsvps', 'rsvp-insert': 'rsvps', 'coach-rsvps': 'rsvps' }[action];
  const hasCol = tableOf ? await hasTeamCol(tableOf) : false;
  if (team !== DEFAULT_TEAM && action !== 'coach-drills') {
    /* Video-drill marking stays first-team only; other teams mark via
       their own custom_next key, so one team's mark can never steal
       another's. Everything else needs the team_id column (SQL). */
    if (action === 'coach-drill-next' || !hasCol) throw forbid('forbidden');
  }
  const tf = teamFilter(team, hasCol);
  if (action === 'next-drill') {
    const rows = await sbTable('video_drills?select=title,description_de,steps_de,attention_de,image_urls,next_session_date,episode_video_url&is_next=eq.true' + tf + '&limit=1');
    (rows || []).forEach((r) => { if (CANCELLED_SESSIONS.has(r.next_session_date)) r.next_session_date = '2027-01-05'; });
    return rows;
  }
  if (action === 'next-plan') {
    const floor = berlinYesterday();
    const date = isIsoDate(data.date) && data.date > floor ? data.date : floor;
    const limit = Math.max(1, Math.min(3, Number(data.limit) || 1));
    const rows = await sbTable('training_sessions?select=session_date,title,plan,updated_at&session_date=gte.' +
      date + tf + '&order=session_date.asc&limit=' + (limit + CANCELLED_SESSIONS.size));
    return (rows || []).filter((r) => !CANCELLED_SESSIONS.has(r.session_date)).slice(0, limit);
  }
  if (action === 'my-rsvps') {
    if (!auth || (auth.role !== 'kid' && auth.role !== 'parent')) throw forbid('kid only');
    const rsvpName = auth.rsvp_name || auth.name;
    return sbTable('rsvps?select=session_date,status,created_at&player_name=eq.' +
      encodeURIComponent(rsvpName) + tf + '&order=created_at.asc&limit=1000');
  }
  if (action === 'rsvp-insert') {
    if (!auth || (auth.role !== 'kid' && auth.role !== 'parent')) throw forbid('kid only');
    if (rateLimited(ip, 'rsvp', 30)) { const e = new Error('rate'); e.code = 429; throw e; }
    const row = data.row || {};
    if (!isIsoDate(row.session_date) || CANCELLED_SESSIONS.has(row.session_date) || !['zusage', 'absage'].includes(row.status)) throw forbid('bad rsvp');
    const cancelledDyn = (await sbGet(teamKey('u12_cancelled_sessions', team))) || [];
    if ((Array.isArray(cancelledDyn) ? cancelledDyn : [])
      .some((e) => (typeof e === 'string' ? e : (e && e.date)) === row.session_date)) throw forbid('session cancelled');
    const days = (Date.parse(row.session_date) - Date.now()) / 86400000;
    if (days < -7 || days > 180) throw forbid('rsvp date range');
    await sbTable('rsvps', { method: 'POST', body: [Object.assign(hasCol ? { team_id: team } : {}, {
      player_name: auth.rsvp_name || auth.name, session_date: row.session_date,
      session_label: String(row.session_label || '').slice(0, 200),
      status: row.status, note: row.note ? String(row.note).slice(0, 500) : null })] });
    queueCoachEvent('rsvp',
      'rsvp-' + slug(auth.player_name || auth.name) + '-' + row.session_date + '-' + row.status + '-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'),
      auth.player_name || auth.name,
      { player: auth.player_name || auth.name, status: row.status, sessionDate: row.session_date, team,
        by_parent: auth.role === 'parent' });
    return null;
  }
  if (!auth || (auth.role !== 'coach' && auth.role !== 'assistant_coach' && !isClubAdmin(auth))) throw forbid('coach only');
  /* Assistant reads tools/library; publishing a plan or marking a drill
     is the head coach's alone. */
  if (auth.role === 'assistant_coach' && (action === 'coach-plan-publish' || action === 'coach-drill-next') &&
      !(await hasPerm(auth, 'plans_write')))
    throw forbid('assistant forbidden');
  /* Club admin publishing a plan / marking a drill for a team that is
     not his own needs the explicit adminEdit flag, and is audited (H6). */
  const adminOutside = isClubAdmin(auth) && !authTeams(auth).includes(team) &&
    (action === 'coach-plan-publish' || action === 'coach-drill-next');
  if (adminOutside && !adminEdit) throw forbid('admin edit needs explicit flag');
  if (action === 'coach-rsvps') {
    const date = isIsoDate(data.date) ? '&session_date=eq.' + data.date : '';
    return sbTable('rsvps?select=player_name,session_date,status,note,created_at' + date + tf +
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
        body: { is_next: true, next_session_date: isIsoDate(data.date) && !CANCELLED_SESSIONS.has(data.date) ? data.date : '2027-01-05' } });
    }
    if (adminOutside) await audit(auth, 'admin-edit-drill-next', team + ':' + String(data.id || ''));
    return null;
  }
  if (action === 'coach-plan-publish') {
    const row = data.row || {};
    if (!isIsoDate(row.session_date) || CANCELLED_SESSIONS.has(row.session_date) || JSON.stringify(row.plan || {}).length > 200000) throw forbid('bad plan');
    await sbTable('training_sessions?on_conflict=' + (hasCol ? 'session_date,team_id' : 'session_date'),
      { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [Object.assign(hasCol ? { team_id: team } : {}, {
      session_date: row.session_date, title: String(row.title || '').slice(0, 200),
      plan: cleanClientValue(row.plan || {}), updated_at: new Date().toISOString() })] });
    if (adminOutside) await audit(auth, 'admin-edit-plan-publish', team + ':' + row.session_date);
    return null;
  }
  throw forbid('unknown table action');
}


/* ---- Training analyzer (coach-only) ----
   Coach uploads a clip to a private Supabase Storage bucket through a
   signed URL issued here (coach session only). Job metadata + report +
   annotated frames live encrypted in coach_store 'analyzer_jobs'.
   Processing runs on Muse's machine (local YOLO), authenticated by a
   worker key whose SHA-256 hash is pinned below; the raw key never
   leaves that machine and is not in the repository. Kids/parents and
   anonymous callers get nothing: every action needs coach or worker.
   No face recognition, no invented metrics: report numbers come from
   the local analysis summary only. */
const ANALYZER_WORKER_HASH = 'd37bf942c992dd7b82ee2bc640423145260093fd385ec664a51b4f53fad1bbd6';
const ANALYZER_BUCKET = 'training-analyzer';
/* Supabase free plan caps each storage object at 50MB and that global
   limit cannot be raised without a paid plan. So a clip up to 250MB is
   uploaded as 40MB parts (each object under the cap) and the local
   worker reassembles the parts in order before analysis. */
const ANALYZER_MAX_BYTES = 250 * 1024 * 1024;
const ANALYZER_PART_BYTES = 40 * 1024 * 1024;
/* Coach decision 2026-12-25: the original clip parts auto-delete 12h
   after analysis completes (free-plan storage/egress). The Arabic
   report and annotated frames stay in the encrypted job record. */
const ANALYZER_CLIP_TTL_MS = 12 * 3600 * 1000;
function isWorker(req) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!t || t.length < 32) return false;
  const h = crypto.createHash('sha256').update(t).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(ANALYZER_WORKER_HASH));
}
function storageBase() { return SB.replace(/\/rest\/v1\/?$/, '/storage/v1'); }
async function storageCall(path, opts) {
  opts = opts || {};
  const r = await fetch(storageBase() + path, {
    method: opts.method || 'GET',
    headers: sbHeaders(opts.body ? { 'Content-Type': 'application/json' } : {}),
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  return { ok: r.ok, status: r.status, json: j, text: t };
}
let _bucketReady = false;
async function ensureAnalyzerBucket() {
  if (_bucketReady) return;
  const got = await storageCall('/bucket/' + ANALYZER_BUCKET);
  if (!got.ok) {
    const made = await storageCall('/bucket', { method: 'POST',
      body: { id: ANALYZER_BUCKET, name: ANALYZER_BUCKET, public: false } });
    if (!made.ok && made.status !== 409) { const e = new Error('bucket ' + made.status + ' ' + String(made.text || '').slice(0, 200)); e.code = 502; throw e; }
  }
  _bucketReady = true;
}
async function signedUploadUrl(path) {
  const r = await storageCall('/object/upload/sign/' + ANALYZER_BUCKET + '/' + path,
    { method: 'POST', body: {} });
  if (!r.ok || !r.json || !r.json.url) { const e = new Error('sign upload ' + r.status + ' ' + String(r.text || '').slice(0, 200)); e.code = 502; throw e; }
  return storageBase() + r.json.url;
}
async function signedDownloadUrl(path, expiresIn) {
  const r = await storageCall('/object/sign/' + ANALYZER_BUCKET + '/' + path,
    { method: 'POST', body: { expiresIn: expiresIn || 3600 } });
  if (!r.ok || !r.json || !r.json.signedURL) { const e = new Error('sign download ' + r.status + ' ' + String(r.text || '').slice(0, 200)); e.code = 502; throw e; }
  return storageBase() + r.json.signedURL;
}
async function deleteObject(path) {
  const r = await storageCall('/object/' + ANALYZER_BUCKET, { method: 'DELETE', body: { prefixes: [path] } });
  if (!r.ok) { const e = new Error('storage delete ' + r.status); e.code = 502; throw e; }
  return true;
}
async function analyzerJobs() {
  const v = await sbGetLarge('analyzer_jobs');
  return (v && Array.isArray(v.jobs)) ? v.jobs : [];
}
async function saveAnalyzerJobs(jobs) { await sbSet('analyzer_jobs', { jobs: jobs.slice(-20) }); }
function publicJob(j) {
  const { path, paths, ...rest } = j || {};
  return rest;
}
function jobPaths(j) {
  if (j && Array.isArray(j.paths) && j.paths.length) return j.paths;
  return (j && j.path) ? [j.path] : [];
}
function clipDeleteAtMs(j) {
  if (!j || j.status !== 'done') return null;
  const stamped = Date.parse(j.clip_delete_at || '');
  if (Number.isFinite(stamped)) return stamped;
  const done = Date.parse(j.done_at || '');
  return Number.isFinite(done) ? done + ANALYZER_CLIP_TTL_MS : null;
}
/* Delete original clip parts for done jobs whose 12h are up. Report and
   frames are untouched. A job is only marked deleted after every part
   delete succeeds, so a storage failure retries on the next queue check
   instead of claiming a deletion that did not happen. Idempotent. */
async function cleanupAnalyzerClips(jobs, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const deleted = [];
  let changed = false;
  for (const job of jobs) {
    const due = clipDeleteAtMs(job);
    if (due === null || job.clip_deleted_at) continue;
    const dueIso = new Date(due).toISOString();
    if (job.clip_delete_at !== dueIso) { job.clip_delete_at = dueIso; changed = true; }
    if (due > now) continue;
    for (const path of jobPaths(job)) await deleteObject(path);
    job.clip_deleted_at = new Date(now).toISOString();
    job.paths = []; job.path = null;
    deleted.push(job.id);
    changed = true;
  }
  return { deleted, changed };
}
async function cleanupAnalyzerClipsSafe(jobs) {
  try {
    const r = await cleanupAnalyzerClips(jobs);
    if (r.changed) await saveAnalyzerJobs(jobs);
    return r;
  } catch (e) {
    /* Listing/pending must not break because storage hiccuped; the job
       stays honestly un-deleted and the next check retries. */
    return { deleted: [], changed: false, error: String(e && e.message || e) };
  }
}
async function handleAnalyzer(data, auth, req) {
  const action = data.action;
  const coach = isNader(auth);
  const worker = isWorker(req);
  if (action.startsWith('analyzer-worker-')) {
    if (!worker) throw forbid('worker only');
  } else if (!coach) throw forbid('coach only');

  if (action === 'analyzer-create') {
    const size = Number(data.size) || 0;
    const type = String(data.type || '');
    if (!size || size > ANALYZER_MAX_BYTES) { const e = new Error('bad size'); e.code = 413; throw e; }
    if (!/^video\//.test(type)) throw forbid('video only');
    const ext = (String(data.name || '').match(/\.(mp4|mov|webm|mkv|avi|3gp)$/i) || [])[1] || 'mp4';
    const id = 'az' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    const parts = Math.max(1, Math.ceil(size / ANALYZER_PART_BYTES));
    const paths = [];
    for (let i = 0; i < parts; i++) {
      paths.push(parts === 1
        ? 'jobs/' + id + '/input.' + ext.toLowerCase()
        : 'jobs/' + id + '/part-' + String(i).padStart(3, '0') + '.bin');
    }
    await ensureAnalyzerBucket();
    const uploadUrls = [];
    for (const path of paths) uploadUrls.push(await signedUploadUrl(path));
    const jobs = await analyzerJobs();
    const job = { id, name: String(data.name || 'clip').slice(0, 160), size,
      duration: Number(data.duration) || null, status: 'uploading',
      path: paths[0], paths, parts, part_bytes: ANALYZER_PART_BYTES,
      created_at: new Date().toISOString() };
    jobs.push(job);
    await saveAnalyzerJobs(jobs);
    return { job: publicJob(job), uploadUrl: uploadUrls[0], uploadUrls,
      partBytes: ANALYZER_PART_BYTES };
  }
  if (action === 'analyzer-confirm') {
    const jobs = await analyzerJobs();
    const job = jobs.find((j) => j.id === data.id);
    if (!job) { const e = new Error('not found'); e.code = 404; throw e; }
    if (job.status === 'uploading') { job.status = 'pending'; job.uploaded_at = new Date().toISOString(); }
    await saveAnalyzerJobs(jobs);
    return { job: publicJob(job) };
  }
  if (action === 'analyzer-list') {
    const jobs = await analyzerJobs();
    await cleanupAnalyzerClipsSafe(jobs);
    return { jobs: jobs.slice().reverse().map(publicJob) };
  }
  if (action === 'analyzer-delete') {
    const jobs = await analyzerJobs();
    const job = jobs.find((j) => j.id === data.id);
    if (job) { for (const path of jobPaths(job)) await deleteObject(path).catch(() => {}); }
    await saveAnalyzerJobs(jobs.filter((j) => j.id !== data.id));
    return { ok: true };
  }
  if (action === 'analyzer-worker-cleanup') {
    const jobs = await analyzerJobs();
    const r = await cleanupAnalyzerClips(jobs);
    if (r.changed) await saveAnalyzerJobs(jobs);
    return { ok: true, deleted: r.deleted,
      kept: jobs.filter((j) => j.status === 'done' && !j.clip_deleted_at).map((j) => j.id) };
  }
  if (action === 'analyzer-worker-pending') {
    await ensureAnalyzerBucket();
    const jobs = await analyzerJobs();
    /* The 5-minute queue check also executes due clip deletions. */
    await cleanupAnalyzerClipsSafe(jobs);
    return { jobs: jobs.filter((j) => j.status === 'pending' || j.status === 'processing')
      .map((j) => ({ id: j.id, name: j.name, size: j.size, duration: j.duration,
        parts: jobPaths(j).length, status: j.status, created_at: j.created_at })) };
  }
  if (action === 'analyzer-worker-claim') {
    const jobs = await analyzerJobs();
    const job = jobs.find((j) => j.id === data.id);
    if (!job) { const e = new Error('not found'); e.code = 404; throw e; }
    job.status = 'processing'; job.claimed_at = new Date().toISOString();
    await saveAnalyzerJobs(jobs);
    const downloadUrls = [];
    for (const path of jobPaths(job)) downloadUrls.push(await signedDownloadUrl(path, 3600));
    return { job: publicJob(job), downloadUrl: downloadUrls[0], downloadUrls };
  }
  if (action === 'analyzer-worker-complete') {
    const jobs = await analyzerJobs();
    const job = jobs.find((j) => j.id === data.id);
    if (!job) { const e = new Error('not found'); e.code = 404; throw e; }
    const frames = (Array.isArray(data.frames) ? data.frames : []).slice(0, 4)
      .filter((f) => typeof f === 'string' && f.startsWith('data:image/') && f.length < 400000);
    job.status = 'done'; job.done_at = new Date().toISOString();
    job.clip_delete_at = new Date(Date.parse(job.done_at) + ANALYZER_CLIP_TTL_MS).toISOString();
    job.clip_deleted_at = null;
    job.report_ar = String(data.report_ar || '').slice(0, 6000);
    job.suggestion_ar = String(data.suggestion_ar || '').slice(0, 2000);
    job.metrics = (data.metrics && typeof data.metrics === 'object') ? data.metrics : {};
    job.frames = frames;
    await saveAnalyzerJobs(jobs);
    return { ok: true };
  }
  if (action === 'analyzer-worker-fail') {
    const jobs = await analyzerJobs();
    const job = jobs.find((j) => j.id === data.id);
    if (job) {
      job.status = 'failed'; job.failed_at = new Date().toISOString();
      job.error_ar = String(data.error_ar || 'تعذّرت المعالجة').slice(0, 1000);
      await saveAnalyzerJobs(jobs);
    }
    return { ok: true };
  }
  throw forbid('unknown analyzer action');
}

/* ---- Drill extraction worker (coach-only queue) ----
   The coach app stores extraction requests in coach_store
   'drill_link_requests' (coach-only above). Since RLS tightening the
   local queue helper can no longer read that key anonymously, so the
   same pinned worker key as the analyzer gets narrow actions here:
   list pending, claim, complete (append to custom_drills + mark done),
   fail. No other keys are reachable through this path. */
const DRILL_CARD_ICONS = new Set(['ball','pass','run','eye','goal','cone','team','star',
  'whistle','shield','speed','heart','pitch','check']);

const PITCH_ELEMENT_TYPES = new Set(['blue','red','yellow','gk','referee','cone','coneYellow','coneRed','coneBlue',
  'discYellow','discRed','discBlue','ball','goal','goalBig','ring','hurdle','pole','ladder','mannequin',
  'zone','triangle','text','cardRed','cardYellow','cardBlue']);
const PITCH_ARROW_TYPES = new Set(['pass','run','dribble','shot','blocked']);
function clampPitchNum(v, min, max, def) {
  const n = Number(v); return Math.max(min, Math.min(max, isFinite(n) ? n : def));
}
function sanitizePitchElements(list, prefix) {
  if (!Array.isArray(list)) return [];
  return list.filter((e) => e && PITCH_ELEMENT_TYPES.has(e.type)).slice(0, 40).map((e, i) => ({
    id: String(e.id || ((prefix || 'el') + i)).slice(0, 80), type: e.type,
    x: clampPitchNum(e.x, 2, 98, 50), y: clampPitchNum(e.y, 2, 138, 70),
    w: clampPitchNum(e.w, 8, 94, 36), h: clampPitchNum(e.h, 6, 134, 24),
    text: String(e.text || '').slice(0, 24),
    label: String(e.label || '').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 4),
    ghost: !!e.ghost
  }));
}
function sanitizePitchArrows(list, prefix) {
  if (!Array.isArray(list)) return [];
  return list.filter((a) => a && PITCH_ARROW_TYPES.has(a.type)).slice(0, 16).map((a, i) => ({
    id: String(a.id || ((prefix || 'ar') + i)).slice(0, 80), type: a.type,
    x1: clampPitchNum(a.x1, 1, 99, 20), y1: clampPitchNum(a.y1, 1, 139, 100),
    x2: clampPitchNum(a.x2, 1, 99, 80), y2: clampPitchNum(a.y2, 1, 139, 40)
  }));
}
function sanitizeTacticalSteps(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || (list.length && (list.length < 3 || list.length > 7))) {
    throw forbid('tactical_steps 3-7');
  }
  return list.map((step, i) => {
    const title = String((step && step.title_de) || '').trim();
    const text = String((step && step.text_de) || '').trim();
    const callout = String((step && step.callout_de) || '').trim();
    if (!title || !text || title.length > 60 || text.length > 240 || callout.length > 48) {
      throw forbid('tactical step ' + (i + 1));
    }
    if (/[\u0600-\u06FF]/.test(title + text + callout)) throw forbid('tactical german ' + (i + 1));
    const elements = sanitizePitchElements(step.elements, 'ts' + i + 'el');
    if (elements.length < 2) throw forbid('tactical elements ' + (i + 1));
    return { step: i + 1, title_de: title, text_de: text, callout_de: callout,
      icon: DRILL_CARD_ICONS.has(step.icon) ? step.icon : 'pitch',
      elements, arrows: sanitizePitchArrows(step.arrows, 'ts' + i + 'ar') };
  });
}

function sanitizeWorkerDrill(d, now) {
  if (!d || !String(d.title || '').trim()) throw forbid('drill title');
  if (!Array.isArray(d.cards) || d.cards.length < 4 || d.cards.length > 7) throw forbid('cards 4-7');
  const cards = d.cards.map((c, i) => {
    const title = String((c && c.title_de) || '').trim();
    const text = String((c && c.text_de) || '').trim();
    if (!title || !text || title.length > 60 || text.length > 240) throw forbid('card ' + (i + 1));
    if (/[\u0600-\u06FF]/.test(title + text)) throw forbid('card german ' + (i + 1));
    return { step: i + 1, title_de: title, text_de: text,
      icon: DRILL_CARD_ICONS.has(c.icon) ? c.icon : 'ball' };
  });
  const tactical = sanitizeTacticalSteps(d.tactical_steps);
  if (!tactical.length) throw forbid('tactical_steps required');
  return {
    id: String(d.id || ('link-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex'))).slice(0, 100),
    title: String(d.title).trim().slice(0, 200), category: String(d.category || 'أخرى').slice(0, 80),
    age: String(d.age || 'U12').slice(0, 40), players: String(d.players || '').slice(0, 80),
    equipment: String(d.equipment || '').slice(0, 300), duration_min: String(d.duration_min || '').slice(0, 40),
    description_ar: String(d.description_ar || '').slice(0, 4000), steps_ar: String(d.steps_ar || '').slice(0, 4000),
    attention_ar: String(d.attention_ar || '').slice(0, 2000), description_de: String(d.description_de || '').slice(0, 2000),
    steps_de: String(d.steps_de || '').slice(0, 3000), attention_de: String(d.attention_de || '').slice(0, 1500),
    source: ['link','text','designer'].includes(d.source) ? d.source : 'link',
    source_url: String(d.source_url || '').slice(0, 1000), source_text: String(d.source_text || '').slice(0, 4000),
    source_language: String(d.source_language || '').slice(0, 40), source_title: String(d.source_title || '').slice(0, 300),
    coach_notes: String(d.coach_notes || '').slice(0, 4000), cards, tactical_steps: tactical,
    elements: sanitizePitchElements(d.elements, 'el'), arrows: sanitizePitchArrows(d.arrows, 'ar'),
    created_at: now, updated_at: now
  };
}
async function drillRequests() {
  const v = await sbGetLarge('drill_link_requests');
  return (v && Array.isArray(v.requests)) ? v.requests : [];
}
async function handleDrillWorker(data, req) {
  if (!isWorker(req)) throw forbid('worker only');
  const action = data.action;
  if (action === 'drill-worker-pending') {
    const reqs = await drillRequests();
    return { requests: reqs.filter((r) => r.status === 'pending' || r.status === 'processing')
      .map((r) => ({ id: r.id, kind: r.kind || 'link', url: r.url || '', note: r.note || '',
        text: r.text || '', status: r.status, created_at: r.created_at })) };
  }
  /* Coach-decision restore path (2026-12-26): Nader asked Muse to put the
     Barcelona pentagon back as the marked drill for 2027-01-05 after a
     newly extracted drill had been marked instead. The worker key gets two
     narrow actions only: read the marking state, and mark ONE existing
     video drill (matched by a unique title fragment) for one session date,
     clearing custom_next so the kids page shows the video drill again.
     The custom library itself is never touched. */
  if (action === 'drill-worker-next-state' || action === 'drill-worker-mark-next') {
    const plansSummary = async () => {
      const plans = await sbGetLarge('u12_plans');
      const list = Array.isArray(plans) ? plans : (plans && Array.isArray(plans.plans) ? plans.plans : []);
      return list.slice(0, 10).map((p) => ({
        date: (p && (p.date || p.session_date)) || null,
        title: (p && p.title) || null,
        sections: ((p && (p.sections || p.blocks || p.parts)) || []).slice(0, 12)
          .map((s) => (s && (s.title || s.name || s.heading)) || null)
      }));
    };
    const state = async () => {
      const custom = await sbGet('custom_next');
      const video = await sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
      const library = (await sbGetLarge('custom_drills')) || [];
      return {
        custom_next: custom && custom.drill
          ? { title: custom.drill.title || null, session_date: custom.session_date || null } : null,
        video_next: video && video.length ? video[0] : null,
        library_size: Array.isArray(library) ? library.length : 0,
        library_titles: (Array.isArray(library) ? library : []).map((d) => d && d.title).filter(Boolean).slice(-5),
        plans: await plansSummary()
      };
    };
    if (action === 'drill-worker-next-state') return { ok: true, state: await state() };
    const date = isIsoDate(data.date) && !CANCELLED_SESSIONS.has(data.date) ? data.date : null;
    if (!date) throw forbid('bad date');
    const needle = String(data.title_contains || '').trim();
    if (needle.length < 4 || /[%_\\]/.test(needle)) throw forbid('title_contains');
    const rows = await sbTable('video_drills?select=id,title&title=ilike.*' +
      encodeURIComponent(needle) + '*&limit=5');
    if (!rows || rows.length !== 1) {
      const e = new Error('title match ' + (rows ? rows.length : 0) + ': ' +
        (rows || []).map((r) => r.title).join(' | '));
      e.code = 409; throw e;
    }
    const drill = rows[0];
    const before = await state();
    /* {} not null: coach_store.value rejects SQL NULL, and both apps'
       normalizeCustomNext({}) already means "no custom drill marked". */
    await sbSet('custom_next', { cleared_at: new Date().toISOString() });
    await sbTable('video_drills?is_next=eq.true', { method: 'PATCH',
      body: { is_next: false, next_session_date: null } });
    await sbTable('video_drills?id=eq.' + drill.id, { method: 'PATCH',
      body: { is_next: true, next_session_date: date } });
    return { ok: true, marked: { id: drill.id, title: drill.title, date },
      before, after: await state() };
  }

  /* Tactical-card update for an existing extracted drill. This narrow
     worker action touches custom_drills only: it never writes custom_next
     and never changes video_drills.is_next, so a marked video drill (the
     Barcelona pentagon) cannot be replaced by adding tactical scenes. */
  if (action === 'drill-worker-update-tactical') {
    const title = String(data.title || '').trim();
    if (title.length < 4) throw forbid('title');
    const tacticalSteps = sanitizeTacticalSteps(data.tactical_steps);
    if (!tacticalSteps.length) throw forbid('tactical_steps required');
    const list = (await sbGetLarge('custom_drills')) || [];
    const matches = (Array.isArray(list) ? list : []).filter((d) => d && d.title === title && !d._deleted);
    if (matches.length !== 1) {
      const e = new Error('drill title match ' + matches.length); e.code = 409; throw e;
    }
    const now = new Date().toISOString();
    const updated = Object.assign({}, matches[0], {
      tactical_steps: tacticalSteps,
      elements: sanitizePitchElements(data.elements, 'el'),
      arrows: sanitizePitchArrows(data.arrows, 'ar'),
      coach_notes: data.coach_notes != null ? String(data.coach_notes).slice(0, 4000) : (matches[0].coach_notes || ''),
      updated_at: now
    });
    await sbSet('custom_drills', mergeCustomDrills(list, [updated]));
    const custom = await sbGet('custom_next');
    const video = await sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
    return { ok: true, drill_id: updated.id, title: updated.title,
      tactical_steps: tacticalSteps.length,
      custom_next: custom && custom.drill
        ? { title: custom.drill.title || null, session_date: custom.session_date || null } : null,
      video_next: video && video.length ? video[0] : null };
  }

  /* Deep-review path (2026-12-26): Nader asked for a full audit of every
     added drill and its tactical cards. Worker-only read of the whole
     custom library plus a narrow per-drill update that preserves id,
     source and created_at, and never writes custom_next or
     video_drills.is_next, so the marked drill cannot change. */
  if (action === 'drill-worker-library-full' || action === 'drill-worker-update-drill') {
    const list = (await sbGetLarge('custom_drills')) || [];
    const active = (Array.isArray(list) ? list : []).filter((d) => d && !d._deleted);
    if (action === 'drill-worker-library-full') {
      return { ok: true, library_size: active.length, drills: active };
    }
    const title = String(data.title || '').trim();
    const byId = String(data.id || '').trim();
    const matches = byId ? active.filter((d) => String(d.id) === byId)
      : active.filter((d) => d.title === title);
    if (matches.length !== 1) {
      const e = new Error('drill title match ' + matches.length); e.code = 409; throw e;
    }
    const src = data.drill || {};
    const now = new Date().toISOString();
    const updated = Object.assign({}, matches[0]);
    const textFields = ['title','category','age','players','equipment','duration_min',
      'description_ar','steps_ar','attention_ar','description_de','steps_de',
      'attention_de','coach_notes','source_language','source_title'];
    for (const f of textFields) {
      if (src[f] != null) updated[f] = String(src[f]).slice(0, 4000);
    }
    if (src.cards != null) {
      if (!Array.isArray(src.cards) || src.cards.length < 4 || src.cards.length > 7) throw forbid('cards 4-7');
      updated.cards = src.cards.map((c, i) => {
        const t = String((c && c.title_de) || '').trim();
        const x = String((c && c.text_de) || '').trim();
        if (!t || !x || t.length > 60 || x.length > 240) throw forbid('card ' + (i + 1));
        if (/[\u0600-\u06FF]/.test(t + x)) throw forbid('card german ' + (i + 1));
        return { step: i + 1, title_de: t, text_de: x,
          icon: DRILL_CARD_ICONS.has(c.icon) ? c.icon : 'ball' };
      });
    }
    if (src.tactical_steps != null) updated.tactical_steps = sanitizeTacticalSteps(src.tactical_steps);
    if (src.elements != null) updated.elements = sanitizePitchElements(src.elements, 'el');
    if (src.arrows != null) updated.arrows = sanitizePitchArrows(src.arrows, 'ar');
    if (data.delete === true) updated._deleted = true;
    updated.updated_at = now;
    await sbSet('custom_drills', mergeCustomDrills(list, [updated]));
    const marked = await sbGet('custom_next');
    if (marked && marked.drill && String(marked.drill.id) === String(updated.id)) {
      await sbSet('custom_next', Object.assign({}, marked, { drill: updated }));
    }
    return { ok: true, drill_id: updated.id, title: updated.title,
      tactical_steps: (updated.tactical_steps || []).length };
  }
  /* Pachat audit (2026-12-27): worker-only full read of the 114 video
     drills and deletion of exact-content duplicates only. Canonical
     content excludes identity/timestamps/marking fields; the server
     re-verifies equality and refuses to delete a marked drill. */
  if (action === 'drill-worker-video-library-full' ||
      action === 'drill-worker-video-delete-exact') {
    const rows = await sbTable('video_drills?select=*&order=id.asc&limit=300');
    const list = Array.isArray(rows) ? rows : [];
    if (action === 'drill-worker-video-library-full') {
      return { ok: true, library_size: list.length, drills: list };
    }
    const keepId = String(data.keep_id || '');
    const deleteIds = Array.isArray(data.delete_ids)
      ? [...new Set(data.delete_ids.map(String))] : [];
    if (!/^[A-Za-z0-9-]+$/.test(keepId) || !deleteIds.length || deleteIds.length > 20 ||
        deleteIds.some((id) => !/^[A-Za-z0-9-]+$/.test(id) || id === keepId)) {
      throw forbid('exact duplicate ids');
    }
    const canon = (row) => {
      const out = {};
      Object.keys(row || {}).sort().forEach((k) => {
        if (!['id','created_at','updated_at','is_next','next_session_date'].includes(k)) out[k] = row[k];
      });
      return JSON.stringify(out);
    };
    const keep = list.find((r) => String(r.id) === keepId);
    if (!keep) throw forbid('keeper missing');
    const targets = deleteIds.map((id) => list.find((r) => String(r.id) === id));
    if (targets.some((r) => !r || r.is_next || canon(r) !== canon(keep))) {
      throw forbid('not exact duplicates');
    }
    for (const id of deleteIds) {
      await sbTable('video_drills?id=eq.' + id, { method: 'DELETE' });
    }
    const after = await sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
    return { ok: true, kept: { id: keep.id, title: keep.title },
      deleted_ids: deleteIds, video_next: after && after.length ? after[0] : null };
  }
  /* Curated batch import (2026-12-26): Nader asked for all useful ideas
     from a coach profile in the library. Worker-only and idempotent by
     drill id or exact title; touches custom_drills only and never writes
     custom_next or video_drills.is_next, so the marked drill is safe. */
  if (action === 'drill-worker-library-titles' || action === 'drill-worker-add-batch') {
    const list = (await sbGetLarge('custom_drills')) || [];
    const active = (Array.isArray(list) ? list : []).filter((d) => d && !d._deleted);
    const markedState = async () => {
      const custom = await sbGet('custom_next');
      const video = await sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
      return {
        custom_next: custom && custom.drill
          ? { title: custom.drill.title || null, session_date: custom.session_date || null } : null,
        video_next: video && video.length ? video[0] : null
      };
    };
    if (action === 'drill-worker-library-titles') {
      return { ok: true, library_size: active.length,
        titles: active.map((d) => d.title).filter(Boolean), marked: await markedState() };
    }
    if (!Array.isArray(data.drills) || !data.drills.length || data.drills.length > 12) throw forbid('drills 1-12');
    const now = new Date().toISOString();
    const incoming = data.drills.map((d) => sanitizeWorkerDrill(d, now));
    const seenIds = new Set(active.map((d) => String(d.id)));
    const seenTitles = new Set(active.map((d) => String(d.title || '').trim().toLowerCase()));
    const added = [], skipped = [];
    for (const drill of incoming) {
      const titleKey = drill.title.trim().toLowerCase();
      if (seenIds.has(String(drill.id)) || seenTitles.has(titleKey)) { skipped.push(drill.title); continue; }
      seenIds.add(String(drill.id)); seenTitles.add(titleKey); added.push(drill);
    }
    const next = mergeCustomDrills(list, added);
    if (added.length) await sbSet('custom_drills', next);
    return { ok: true, added: added.map((d) => ({ id: d.id, title: d.title,
        tactical_steps: d.tactical_steps.length, cards: d.cards.length })),
      skipped, library_size: next.filter((d) => d && !d._deleted).length,
      marked: await markedState() };
  }
  /* Coach-approved session plan (2026-12-27): worker may upsert ONE
     coach-only plan into u12_plans. It never writes training_sessions,
     custom_next, or video_drills.is_next, so nothing is published to
     boys/parents and the marked drill cannot change. */
  if (action === 'drill-worker-plan-upsert') {
    const p = data.plan || {};
    if (!p.id || !isIsoDate(p.date) || CANCELLED_SESSIONS.has(p.date)) throw forbid('plan date');
    if (!Array.isArray(p.blocks) || !p.blocks.length || p.blocks.length > 12) throw forbid('plan blocks');
    const clean = (v, n) => String(v || '').slice(0, n || 2000);
    const blocks = p.blocks.map((b) => ({
      kind: clean(b && b.kind, 120), minutes: Math.max(1, Math.min(90, +((b && b.minutes) || 10))),
      title: clean(b && b.title, 200), desc_ar: clean(b && b.desc_ar, 2000),
      desc_de: clean(b && b.desc_de, 2000), equipment: clean(b && b.equipment, 500),
      drillId: clean(b && b.drillId, 120), drillTitle: clean(b && b.drillTitle, 200)
    }));
    const total = blocks.reduce((s, b) => s + b.minutes, 0);
    if (total !== (+p.minutes || 90)) throw forbid('plan total ' + total);
    const now = new Date().toISOString();
    const plan = {
      id: clean(p.id, 120), date: p.date, focus: clean(p.focus, 120),
      minutes: +p.minutes || 90, count: clean(p.count, 20), title: clean(p.title, 200),
      equipment: clean(p.equipment, 1000), alternatives: clean(p.alternatives, 2000),
      blocks, updated_at: now
    };
    const existing = await sbGetLarge('u12_plans');
    const list = Array.isArray(existing) ? existing : [];
    const next = list.filter((x) => x && x.id !== plan.id);
    next.push(plan);
    await sbSet('u12_plans', next);
    const custom = await sbGet('custom_next');
    const video = await sbTable('video_drills?select=id,title,next_session_date&is_next=eq.true&limit=1');
    return { ok: true, plan: { id: plan.id, date: plan.date, title: plan.title,
      blocks: blocks.map((b) => ({ kind: b.kind, minutes: b.minutes, title: b.title })) },
      plans_size: next.length,
      custom_next: custom && custom.drill
        ? { title: custom.drill.title || null, session_date: custom.session_date || null } : null,
      video_next: video && video.length ? video[0] : null };
  }
  const reqs = await drillRequests();
  const r = reqs.find((x) => x.id === data.id);
  if (!r) { const e = new Error('not found'); e.code = 404; throw e; }
  if (action === 'drill-worker-claim') {
    r.status = 'processing'; r.claimed_at = new Date().toISOString();
    await sbSet('drill_link_requests', { requests: reqs });
    return { ok: true };
  }
  if (action === 'drill-worker-fail') {
    r.status = 'failed';
    r.fail_reason = String(data.reason || 'تعذّر استخراج التمرين من الرابط.').slice(0, 1000);
    r.completed_at = new Date().toISOString();
    await sbSet('drill_link_requests', { requests: reqs });
    return { ok: true };
  }
  if (action === 'drill-worker-complete') {
    const d = data.drill || {};
    if (!d.title) throw forbid('drill title');
    if (!Array.isArray(d.cards) || d.cards.length < 4 || d.cards.length > 7) throw forbid('cards 4-7');
    const cards = d.cards.map((c, i) => {
      const title = String((c && c.title_de) || '').trim();
      const text = String((c && c.text_de) || '').trim();
      if (!title || !text || title.length > 60 || text.length > 240) throw forbid('card ' + (i + 1));
      if (/[\u0600-\u06FF]/.test(title + text)) throw forbid('card german ' + (i + 1));
      return { step: i + 1, title_de: title, text_de: text,
        icon: DRILL_CARD_ICONS.has(c.icon) ? c.icon : 'ball' };
    });
    const now = new Date().toISOString();
    const drill = {
      id: d.id || ('link-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex')),
      title: String(d.title).slice(0, 200), category: d.category || 'أخرى', age: d.age || 'U12',
      players: d.players || '', equipment: d.equipment || '', duration_min: d.duration_min || '',
      description_ar: d.description_ar || '', steps_ar: d.steps_ar || '', attention_ar: d.attention_ar || '',
      description_de: d.description_de || '', steps_de: d.steps_de || '', attention_de: d.attention_de || '',
      source: r.kind === 'text' ? 'text' : 'link', source_url: r.url || '', source_text: r.text || '',
      source_language: d.source_language || '', source_title: d.source_title || '',
      coach_notes: d.coach_notes || '', cards,
      tactical_steps: sanitizeTacticalSteps(d.tactical_steps),
      elements: sanitizePitchElements(d.elements, 'el'),
      arrows: sanitizePitchArrows(d.arrows, 'ar'),
      created_at: now, updated_at: now
    };
    const list = (await sbGetLarge('custom_drills')) || [];
    const next = mergeCustomDrills(list, [drill]);
    await sbSet('custom_drills', next);
    r.status = 'done'; r.drill_id = drill.id; r.title = drill.title; r.completed_at = now;
    await sbSet('drill_link_requests', { requests: reqs });
    return { ok: true, drill_id: drill.id, library_size: next.length };
  }
  throw forbid('unknown drill worker action');
}


/* ---- Prompt-photo queue (Nader's prompts app, coach-only) ----
   The Android app sends a prompt + adjustments + his reference photo
   here with his coach session (same PIN login as the coach app, token
   kept on his phone). Requests live AES-256-GCM encrypted in
   coach_store 'prompt_photo_requests'. Muse's local worker (same
   pinned worker key) claims, generates the image, and completes with
   the result image; the app polls, saves the result locally, then
   acks, which deletes result + reference from the server. Reference
   photos are cleared on complete/fail. Anonymous/kid callers get
   nothing. No sharing sheet, no publishing. */
async function promptPhotoRequests() {
  const v = await sbGetLarge('prompt_photo_requests');
  return (v && Array.isArray(v.requests)) ? v.requests : [];
}
async function savePromptPhotoRequests(reqs) {
  await sbSet('prompt_photo_requests', { requests: reqs.slice(-20) });
}
function validDataImage(v, max) {
  return typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= max;
}
function publicPromptReq(r, withResult) {
  const out = { id: r.id, title: r.title, status: r.status,
    created_at: r.created_at, completed_at: r.completed_at || null,
    error_ar: r.error_ar || null };
  if (withResult && r.status === 'done' && r.result) out.result = r.result;
  return out;
}
async function handlePromptPhoto(data, auth, req) {
  const action = data.action;
  const worker = action.startsWith('prompt-photo-worker-');
  if (worker) { if (!isWorker(req)) throw forbid('worker only'); }
  else if (!isNader(auth)) throw forbid('forbidden');

  if (action === 'prompt-photo-create') {
    const prompt = String(data.prompt || '').trim().slice(0, 6000);
    if (!prompt) { const e = new Error('bad prompt'); e.code = 400; throw e; }
    const kind = data.kind === 'link' ? 'link' : 'photo';
    if (kind === 'photo' && !validDataImage(data.ref, 900000)) { const e = new Error('bad reference image'); e.code = 400; throw e; }
    const reqs = await promptPhotoRequests();
    const id = 'pp' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    const item = { id, kind, title: String(data.title || 'برومبت').slice(0, 160),
      prompt, mods: Array.isArray(data.mods) ? data.mods.map((x) => String(x).slice(0, 120)).slice(0, 12) : [],
      ref: kind === 'photo' ? data.ref : null, ref_choice: Number(data.ref_choice) || 1,
      status: 'pending', created_at: new Date().toISOString() };
    reqs.push(item);
    await savePromptPhotoRequests(reqs);
    return { ok: true, request: publicPromptReq(item, false) };
  }
  if (action === 'prompt-photo-list') {
    const reqs = await promptPhotoRequests();
    return { ok: true, requests: reqs.slice().reverse().map((r) => publicPromptReq(r, true)) };
  }
  if (action === 'prompt-photo-ack' || action === 'prompt-photo-delete') {
    const reqs = await promptPhotoRequests();
    await savePromptPhotoRequests(reqs.filter((r) => r.id !== data.id));
    return { ok: true };
  }
  if (action === 'prompt-photo-worker-pending') {
    const reqs = await promptPhotoRequests();
    const now = Date.now();
    return { ok: true, requests: reqs.filter((r) =>
      r.status === 'pending' ||
      (r.status === 'processing' && now - (Date.parse(r.claimed_at || '') || 0) > 30 * 60 * 1000))
      .map((r) => ({ id: r.id, kind: r.kind || 'photo', title: r.title, status: r.status, created_at: r.created_at })) };
  }
  if (action === 'prompt-photo-worker-claim') {
    const reqs = await promptPhotoRequests();
    const r = reqs.find((x) => x.id === data.id);
    if (!r) { const e = new Error('not found'); e.code = 404; throw e; }
    r.status = 'processing'; r.claimed_at = new Date().toISOString();
    r.attempts = (r.attempts || 0) + 1;
    await savePromptPhotoRequests(reqs);
    return { ok: true, request: { id: r.id, kind: r.kind || 'photo', title: r.title, prompt: r.prompt,
      mods: r.mods || [], ref: r.ref, ref_choice: r.ref_choice || 1 } };
  }
  if (action === 'prompt-photo-worker-complete') {
    if (!validDataImage(data.result, 1600000)) { const e = new Error('bad result image'); e.code = 400; throw e; }
    const reqs = await promptPhotoRequests();
    const r = reqs.find((x) => x.id === data.id);
    if (!r) { const e = new Error('not found'); e.code = 404; throw e; }
    r.status = 'done'; r.completed_at = new Date().toISOString();
    r.result = data.result; r.ref = null; r.error_ar = null;
    await savePromptPhotoRequests(reqs);
    return { ok: true };
  }
  if (action === 'prompt-photo-worker-fail') {
    const reqs = await promptPhotoRequests();
    const r = reqs.find((x) => x.id === data.id);
    if (r) {
      r.status = 'failed'; r.completed_at = new Date().toISOString();
      r.error_ar = String(data.error_ar || 'تعذّرت التجربة').slice(0, 500); r.ref = null;
      await savePromptPhotoRequests(reqs);
    }
    return { ok: true };
  }
  throw forbid('unknown prompt-photo action');
}

async function migrateEncrypted() {
  const done = [];
  for (const key of ENCRYPTED_KEYS) {
    const row = await sbGetRaw(key);
    if (row && !(row.value && row.value.__enc === 1)) { await sbSet(key, row.value); done.push(key); }
  }
  return done;
}
/* ---- Spiel klug coach dashboard (step 3, 2026-12-31) ----
   Coach-only, computed on the server from the per-kid score rows:
   answers are stored per kid with timestamps, topicCorrect/topicWrong
   are cumulative counters per topic. Weekly weakness uses answers from
   the last 7 days (first=false = needed a retry) mapped to topics via
   the compact map below (1000 questions, topic index per question,
   generated from the live question set with the game's own topicOf
   rules). If weekly data is too thin, it falls back to the cumulative
   counters and says so (period field) instead of inventing a week.
   Kids/parents never receive this payload: no coach session, no data. */
const GAME_TOPICS = ['Standards','Kontern','Pressing','Aufbau','Verteidigen','Passen','Raum','Training'];
const GAME_TOPIC_DE = { Standards:'Standards', Kontern:'Kontern', Pressing:'Pressing',
  Aufbau:'Spielaufbau', Verteidigen:'Verteidigen', Passen:'Passen', Raum:'Raum finden', Training:'Training' };
const GAME_TOPIC_MAP = '5536624341550563535556551551566551551565551561565551565565511333333313333333333353555355535553555355333333333333333333335355535553555355535533333333333333333333535553555355535553553333333333333333333363615260565565555635555555555555555555555555333355656555555650565215216665215215655565556555655565556555655565555555555555555555556565655565556555654444444444566516515656515515566515615565515665665113333333134545454545454545454544444444444545454545655550555552521521522521521525421421424221525525211525225215665566556655665566555555555555556655665555756577417776665270555556667674466656252656606566330666666646664444444044444444044442444401111111011100011111111330332133333333333133333333333333303013313333323333330333444444443404344444444444434444444444444444443444144440044056506600050066563656566660664664556665655056505556665555101111111111111111111111111011111111111111110111111111111000000000000000000000000000000000000000000000000000000000465645454230645455500556565645105455505605255502256532';
const DRILL_WORDS = {
  Standards: ['ecke','eckball','freistoß','freistoss','einwurf','standard','elfmeter','abstoß'],
  Kontern: ['konter','umschalten','gegenstoß','schnell','tempo','ballgewinn','transition'],
  Pressing: ['pressing','pressen','druck','anlaufen','jagen','attackieren'],
  Aufbau: ['aufbau','spielaufbau','herausspielen','von hinten','eröffnung','rückpass','fünfeck','pentagon'],
  Verteidigen: ['verteidig','decken','absichern','zweikampf','mitte dicht','schieben'],
  Passen: ['pass','passen','doppelpass','kombination','anspielbar','rondo'],
  Raum: ['raum','freie','lücke','breite','tiefe','flügel','platz','offene seite'],
  Training: ['training','übung','koordination','ballgefühl','jonglieren','slalom'],
};
function topicStats() {
  const o = {};
  for (const t of GAME_TOPICS) o[t] = { topic: t, label: GAME_TOPIC_DE[t], correct: 0, wrong: 0, total: 0, rate: null };
  return o;
}
function finishStats(o) {
  return GAME_TOPICS.map((t) => {
    const s = o[t]; s.total = s.correct + s.wrong;
    s.rate = s.total ? Math.round((s.correct / s.total) * 100) : null;
    s.lowData = s.total < 5;
    return s;
  });
}
async function coachGameDashboard(auth, team) {
  if (!auth || (auth.role !== 'coach' && !isClubAdmin(auth))) throw forbid('coach only');
  if (!isHomeTeam(team) || gameKeyBlocked(auth)) throw forbid('game forbidden');
  const rows = await sbLike(teamKey('spiel_klug_score_', team));
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const teamCum = topicStats(), teamWeek = topicStats();
  const kids = [];
  for (const row of rows || []) {
    const v = row && row.value;
    if (!v || typeof v !== 'object' || typeof v.name !== 'string' || v.name === 'Trainer (Test)') continue;
    const cum = topicStats();
    for (const t of GAME_TOPICS) {
      cum[t].correct = Number((v.topicCorrect || {})[t]) || 0;
      cum[t].wrong = Number((v.topicWrong || {})[t]) || 0;
      teamCum[t].correct += cum[t].correct; teamCum[t].wrong += cum[t].wrong;
    }
    let weekAnswers = 0;
    for (const [qid, a] of Object.entries(v.answers || {})) {
      const at = Date.parse(a && a.at);
      if (!at || at < weekAgo) continue;
      const m = /^v2-(\d+)$/.exec(qid);
      if (!m) continue;
      const ti = Number(GAME_TOPIC_MAP[Number(m[1])]);
      if (!GAME_TOPICS[ti]) continue;
      weekAnswers++;
      if (a.first) teamWeek[GAME_TOPICS[ti]].correct++;
      else teamWeek[GAME_TOPICS[ti]].wrong++;
    }
    const topics = finishStats(cum);
    const played = topics.filter((s) => s.total >= 5);
    const weakest = played.length ? played.slice().sort((a, b) => a.rate - b.rate)[0] : null;
    const strongest = played.length ? played.slice().sort((a, b) => b.rate - a.rate)[0] : null;
    kids.push({ name: v.name, total: Number(v.total) || 0,
      answered: Object.keys(v.answers || {}).length, weekAnswers,
      lastAt: typeof v.lastAt === 'string' ? v.lastAt : '',
      topics, weakest, strongest, lowData: !played.length });
  }
  kids.sort((a, b) => a.name.localeCompare(b.name));
  const weekTopics = finishStats(teamWeek);
  const weekPlayed = weekTopics.filter((s) => s.total >= 5);
  const cumTopics = finishStats(teamCum);
  const cumPlayed = cumTopics.filter((s) => s.total >= 5);
  const useWeek = weekPlayed.length > 0;
  const basis = useWeek ? weekTopics : cumTopics;
  const weakestTeam = (useWeek ? weekPlayed : cumPlayed).slice().sort((a, b) => a.rate - b.rate)[0] || null;
  /* Group kids sharing the same weakest topic (no public ranking). */
  const groups = {};
  for (const k of kids) {
    if (!k.weakest) continue;
    (groups[k.weakest.topic] = groups[k.weakest.topic] || []).push(k.name);
  }
  const groupList = Object.entries(groups).filter(([, n]) => n.length >= 2)
    .map(([topic, names]) => ({ topic, label: GAME_TOPIC_DE[topic], names }));
  /* Drill suggestion from the library for the weakest topic. */
  let drill = null;
  if (weakestTeam) {
    const words = DRILL_WORDS[weakestTeam.topic] || [];
    const lib = await sbTable('video_drills?select=id,title,category,duration_min,is_next,next_session_date&limit=300');
    let best = null, bestScore = 0;
    for (const d of lib || []) {
      const text = ((d.title || '') + ' ' + (d.category || '')).toLowerCase();
      const score = words.filter((w) => text.includes(w)).length;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    if (best) drill = { id: best.id, title: best.title, category: best.category || '',
      durationMin: best.duration_min || null, isNext: !!best.is_next,
      nextSessionDate: best.next_session_date || null, topic: weakestTeam.topic,
      label: weakestTeam.label };
  }
  return { period: useWeek ? 'week' : 'all', weakestTeam, topics: basis,
    kids, groups: groupList, drill, generatedAt: new Date().toISOString() };
}
async function coachGameAddDrill(data, auth) {
  if (!isNader(auth)) throw forbid('forbidden');
  const id = String(data.drillId || '');
  if (!/^\d+$/.test(id)) throw forbid('bad id');
  const found = await sbTable('video_drills?select=id,title&id=eq.' + id + '&limit=1');
  if (!found || !found.length) throw forbid('drill not found');
  /* Next real training day (Tue/Thu, Berlin), skipping cancelled dates. */
  const cancelled = (await sbGet(teamKey('u12_cancelled_sessions', DEFAULT_TEAM))) || [];
  const cancelledSet = new Set((Array.isArray(cancelled) ? cancelled : [])
    .map((e) => (typeof e === 'string' ? e : e && e.date)).filter(Boolean));
  let date = null;
  for (let i = 0; i < 21 && !date; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const berlin = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin',
      year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d);
    const get = (t) => (berlin.find((p) => p.type === t) || {}).value;
    const iso = get('year') + '-' + get('month') + '-' + get('day');
    if (['Tue', 'Thu'].includes(get('weekday')) && !CANCELLED_SESSIONS.has(iso) && !cancelledSet.has(iso)) date = iso;
  }
  await sbTable('video_drills?is_next=eq.true', { method: 'PATCH',
    body: { is_next: false, next_session_date: null } });
  await sbTable('video_drills?id=eq.' + id, { method: 'PATCH',
    body: { is_next: true, next_session_date: date } });
  return { ok: true, drillId: Number(id), title: found[0].title, date };
}


/* ---- Coach full page (2027-01-01): calendar, RSVP board, two-way
   messages, in-page badges, club stats. Fail-closed: a coach/assistant
   only ever resolves his own team (another team = 403), the assistant
   cancels only with plans_write and sends/reminds only with
   messages_write, club admin + owner read every
   team and the stats; a plain coach gets 403 on stats. Calendar
   appointments live in the coach-only coach_calendar_sessions key, so
   kids/parents see nothing new except their coach's messages; a
   cancellation uses the existing u12_cancelled_sessions mechanism
   (blocks RSVPs + the training reminder) plus a team message. ---- */
function berlinTodayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDaysIso(iso, n) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function requireTeamReader(auth, team) {
  if (!auth || (auth.role !== 'coach' && auth.role !== 'assistant_coach' && !isClubAdmin(auth)))
    throw forbid('coach only');
  if (!isClubAdmin(auth) && !authTeams(auth).includes(team)) throw forbid('team forbidden');
}
function requireHeadCoach(auth, team) {
  if (!auth || auth.role !== 'coach' || isPreview(auth)) throw forbid('head coach only');
  if (!authTeams(auth).includes(team)) throw forbid('team forbidden');
}
/* Head coach of the team, or his assistant with the named flag.
   Club admin is deliberately NOT a writer here (same as
   requireHeadCoach before); fees keep their admin exception. */
async function requireWriter(auth, team, flag) {
  if (!auth || isPreview(auth)) throw forbid('head coach only');
  if (!authTeams(auth).includes(team)) throw forbid('team forbidden');
  if (auth.role === 'coach') return;
  if (auth.role === 'assistant_coach' && (await hasPerm(auth, flag))) return;
  throw forbid('assistant forbidden');
}
async function approvedPlayers(team) {
  const reg = isHomeTeam(team) ? await ensureU12Players()
    : await loadPlayerRegistry();
  return reg.players.filter((x) => x.team === team && x.active !== false &&
    !isPending(x) && x.name !== 'Trainer (Test)')
    .sort((a, b) => a.name.localeCompare(b.name) || a.login.localeCompare(b.login));
}
async function cancelledSetFor(team) {
  const raw = (await sbGet(teamKey('u12_cancelled_sessions', team))) || [];
  const map = new Map();
  (Array.isArray(raw) ? raw : []).forEach((e) => {
    const date = typeof e === 'string' ? e : (e && e.date);
    if (isIsoDate(date)) map.set(date, (e && e.reason) || '');
  });
  if (team === DEFAULT_TEAM) CANCELLED_SESSIONS.forEach((d) => { if (!map.has(d)) map.set(d, ''); });
  return map;
}
async function teamSessions(team, fromIso, toIso) {
  const byDate = new Map();
  const put = (date, patch) => {
    if (!isIsoDate(date) || date < fromIso || date > toIso) return;
    const cur = byDate.get(date) || { date, title: 'Training', time: '', place: '', source: '' };
    Object.assign(cur, Object.fromEntries(Object.entries(patch).filter(([, v]) => v)));
    byDate.set(date, cur);
  };
  /* Independent sources fetched in parallel; merge order below is
     unchanged (plan < calendar < published plan < U12 rhythm). */
  const [plansRaw, calRaw, tableRows, cancelled] = await Promise.all([
    sbGet(teamKey('u12_plans', team)),
    sbGet(teamKey('coach_calendar_sessions', team)),
    (async () => {
      try {
        const hasCol = await hasTeamCol('training_sessions');
        if (team !== DEFAULT_TEAM && !hasCol) return [];
        return await sbTable('training_sessions?select=session_date,title&session_date=gte.' +
          fromIso + '&session_date=lte.' + toIso + teamFilter(team, hasCol) +
          '&order=session_date.asc&limit=200') || [];
      } catch (e) { return []; /* plans + calendar entries still answer */ }
    })(),
    cancelledSetFor(team)
  ]);
  const plans = plansRaw || [];
  (Array.isArray(plans) ? plans : []).forEach((pl) => pl && put(pl.date,
    { title: String(pl.title || 'Training').slice(0, 120), source: 'plan' }));
  const cal = calRaw || [];
  (Array.isArray(cal) ? cal : []).forEach((c) => c && put(c.date,
    { id: c.id || null, title: String(c.title || 'Training').slice(0, 120),
      time: String(c.time || '').slice(0, 30), place: String(c.place || '').slice(0, 120),
      source: 'calendar' }));
  (tableRows || []).forEach((r) => put(r.session_date,
    { title: String(r.title || 'Training').slice(0, 120), source: 'plan' }));
  if (team === DEFAULT_TEAM) {
    /* Known U12 rhythm Tue/Thu 18:30 (kids app); generated only near
       today so no invented history appears in old months. */
    const floor = addDaysIso(berlinTodayIso(), -45);
    for (let d = fromIso > floor ? fromIso : floor; d <= toIso; d = addDaysIso(d, 1)) {
      const day = new Date(d + 'T12:00:00Z').getUTCDay();
      if (day === 2 || day === 4) put(d, { time: '18:30–20:00',
        place: day === 2 ? 'Marckmannstraße 61' : 'Traglufthalle', source: 'regular' });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => Object.assign(s, { cancelled: cancelled.has(s.date),
      cancel_reason: cancelled.get(s.date) || '' }));
}
async function teamRsvpRows(team, fromIso, toIso) {
  const hasCol = await hasTeamCol('rsvps');
  if (team !== DEFAULT_TEAM && !hasCol) return null; /* fail closed, no leak */
  return sbTable('rsvps?select=player_name,session_date,status,note,created_at&session_date=gte.' +
    fromIso + '&session_date=lte.' + toIso + teamFilter(team, hasCol) +
    '&order=created_at.asc&limit=2000');
}
function rsvpPlayerMap(players) {
  const map = new Map();
  players.forEach((p) => {
    map.set(p.login, p); map.set(p.name + ' (' + p.login + ')', p);
    if (!players.some((x) => x.id !== p.id && x.name === p.name)) map.set(p.name, p);
  });
  return map;
}
async function rsvpBoard(team, pre) {
  const today = berlinTodayIso();
  const from = addDaysIso(today, -14), to = addDaysIso(today, 60);
  const [players, rows, sessionsIn] = pre
    ? [pre.players, pre.rows, pre.sessions]
    : await Promise.all([approvedPlayers(team), teamRsvpRows(team, from, to),
        teamSessions(team, from, to)]);
  if (rows === null) throw forbid('rsvps not enabled for team');
  const sessions = sessionsIn.slice();
  const seenDates = new Set(sessions.map((s) => s.date));
  (rows || []).forEach((r) => {
    if (!seenDates.has(r.session_date)) {
      sessions.push({ date: r.session_date, title: 'Training', time: '', place: '',
        source: 'rsvp', cancelled: false, cancel_reason: '' });
      seenDates.add(r.session_date);
    }
  });
  sessions.sort((a, b) => a.date.localeCompare(b.date));
  const byKey = rsvpPlayerMap(players);
  const latest = new Map();
  (rows || []).forEach((r) => {
    const p = byKey.get(r.player_name);
    if (p) latest.set(r.session_date + '|' + p.id, r);
  });
  return sessions.map((s) => {
    const coming = [], absent = [], open = [];
    players.forEach((p) => {
      const r = latest.get(s.date + '|' + p.id);
      const entry = { id: p.id, name: p.name, login: p.login };
      if (!r) open.push(entry);
      else if (r.status === 'zusage') coming.push(entry);
      else absent.push(Object.assign(entry, { reason: String(r.note || '').slice(0, 200) }));
    });
    return Object.assign({}, s, { coming, absent, open,
      counts: { coming: coming.length, absent: absent.length, open: open.length } });
  });
}
async function coachReadState(team) {
  const v = (await sbGet(teamKey('coach_inbox_read', team))) || {};
  if (!v.coaches || typeof v.coaches !== 'object') v.coaches = {};
  return v;
}
function coachMarker(state, auth) {
  const m = state.coaches[auth && auth.name] || {};
  return { threads: m.threads || {}, rsvp_seen_at: m.rsvp_seen_at || null,
    requests_seen_at: m.requests_seen_at || null };
}
async function saveCoachMarker(team, auth, patch) {
  const state = await coachReadState(team);
  const name = String(auth.name || 'coach');
  state.coaches[name] = Object.assign({}, state.coaches[name] || {}, patch);
  await sbSet(teamKey('coach_inbox_read', team), state);
}
async function teamThreads(team, auth) {
  const players = await approvedPlayers(team);
  const direct = (await sbGet(teamKey('kid_direct_messages', team))) || [];
  const sent = (await sbGet(teamKey('kid_messages', team))) || [];
  const state = await coachReadState(team);
  const marker = coachMarker(state, auth);
  const byLogin = new Map(players.map((p) => [p.login, p]));
  const byId = new Map(players.map((p) => [p.id, p]));
  const threads = new Map();
  const threadFor = (key, player, label) => {
    if (!threads.has(key)) threads.set(key, { key,
      player: player ? { id: player.id, name: player.name, login: player.login } : null,
      label: label || (player ? player.name : key), messages: [], unread: 0 });
    return threads.get(key);
  };
  (Array.isArray(direct) ? direct : []).forEach((m) => {
    if (!m || !m.body) return;
    let player = (m.from_login && byLogin.get(m.from_login)) ||
      (m.player_id && byId.get(m.player_id)) || null;
    if (!player && m.from) {
      const hits = players.filter((p) => p.name === m.from);
      if (hits.length === 1) player = hits[0];
    }
    const key = player ? player.login : 'name:' + String(m.from || '?');
    const t = threadFor(key, player, String(m.from || 'Spieler'));
    t.messages.push({ id: m.id || null, dir: 'in', body: String(m.body).slice(0, 1000),
      at: m.created_at || null });
  });
  const broadcasts = [];
  (Array.isArray(sent) ? sent : []).forEach((m) => {
    if (!m || !(m.body || m.text)) return;
    const entry = { id: m.id || null, dir: 'out', title: String(m.title || ''),
      body: String(m.body || m.text).slice(0, 1000), at: m.at || m.created_at || null,
      kind: m.kind || null, session_date: m.session_date || null };
    if (m.target === 'all') broadcasts.push(entry);
    else {
      const player = byLogin.get(m.target) ||
        players.find((p) => p.name === m.target) || null;
      if (player) threadFor(player.login, player).messages.push(entry);
    }
  });
  const list = [...threads.values()].map((t) => {
    t.messages.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    const seenAt = marker.threads[t.key] || null;
    t.unread = t.messages.filter((m) => m.dir === 'in' &&
      (!seenAt || String(m.at || '') > seenAt)).length;
    t.last_at = t.messages.length ? t.messages[t.messages.length - 1].at : null;
    t.messages = t.messages.slice(-100);
    return t;
  }).sort((a, b) => String(b.last_at || '').localeCompare(String(a.last_at || '')));
  broadcasts.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return { threads: list, broadcasts: broadcasts.slice(0, 20),
    unread_total: list.reduce((n, t) => n + t.unread, 0) };
}
async function appendKidMessages(team, msgs) {
  const key = teamKey('kid_messages', team);
  const existing = (await sbGet(key)) || [];
  const list = Array.isArray(existing) ? existing.slice() : [];
  msgs.forEach((m) => list.push(m));
  await sbSet(key, list.slice(-300));
  return msgs;
}
function coachMsgId() {
  return 'msg-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
}
async function coachBadges(auth, team) {
  requireTeamReader(auth, team);
  const inbox = await teamThreads(team, auth);
  const reg = await loadPlayerRegistry();
  const state = await coachReadState(team);
  const marker = coachMarker(state, auth);
  const pending = reg.players.filter((x) => x.team === team && isPending(x));
  const pregB = await loadParentRegistry();
  const parentPending = pregB.parents.filter((x) => x.team === team && x.status === 'pending');
  const requestsNew = pending.concat(parentPending).filter((x) => !marker.requests_seen_at ||
    String(x.requested_at || x.created_at || '') > marker.requests_seen_at).length;
  let rsvpsNew = 0;
  try {
    const today = berlinTodayIso();
    const rows = await teamRsvpRows(team, addDaysIso(today, -14), addDaysIso(today, 60));
    const floor = marker.rsvp_seen_at || new Date(Date.now() - 7 * 86400000).toISOString();
    rsvpsNew = (rows || []).filter((r) => String(r.created_at || '') > floor).length;
  } catch (e) { rsvpsNew = 0; }
  return { team, messages: inbox.unread_total, requests: requestsNew,
    requests_pending: pending.length + parentPending.length, rsvps: rsvpsNew };
}
/* Short in-instance cache for club stats: admin-only (checked before
   the cache is read), identical for every club admin, no per-team or
   per-user data, 8s TTL + in-flight sharing. generated_at stays the
   real generation time, so staleness is never hidden. */
let clubStatsCache = null; /* { at, value } */
let clubStatsInflight = null;
async function clubStats(auth) {
  if (!isClubAdmin(auth) || isPreview(auth)) throw forbid('forbidden');
  if (clubStatsCache && Date.now() - clubStatsCache.at < 8000) return clubStatsCache.value;
  if (clubStatsInflight) return clubStatsInflight;
  clubStatsInflight = (async () => {
    const [reg, teams, coachesRawIn, signupsRaw] = await Promise.all([
      ensureU12Players(), clubTeams(), sbGet('club_coaches_v1'),
      sbGet('club_signup_requests_v1')]);
    const coachesRaw = coachesRawIn || {};
    const today = berlinTodayIso();
    const from30 = addDaysIso(today, -30);
    const weekAgo = Date.now() - 7 * 86400000;
    const playersByTeam = new Map(), pendingByTeam = new Map(), coachesByTeam = new Map();
    (reg.players || []).forEach((x) => {
      if (isPending(x)) pendingByTeam.set(x.team, (pendingByTeam.get(x.team) || 0) + 1);
      else if (x.active !== false && x.name !== 'Trainer (Test)') {
        if (!playersByTeam.has(x.team)) playersByTeam.set(x.team, []);
        playersByTeam.get(x.team).push(x);
      }
    });
    Object.values(coachesRaw).forEach((c) => {
      if (c && c.active !== false) coachesByTeam.set(c.team, (coachesByTeam.get(c.team) || 0) + 1);
    });
    /* Per-team RSVP + game reads in bounded parallel (was: 2 sequential
       round-trips x every team). Same queries, same per-team scoping,
       results merged back in team order. */
    const perTeam = await mapLimit(teams, 18, async (t) => {
      const players = playersByTeam.get(t.slug) || [];
      const [rows, scoreRows] = await Promise.all([
        teamRsvpRows(t.slug, from30, today).catch(() => null),
        sbLike(teamKey('spiel_klug_score_', t.slug)).catch(() => null)
      ]);
      let attendance = null, sessions30 = 0, responses30 = 0;
      if (rows !== null) {
        const latest = latestRsvpMap(rows, players);
        const vals = [...latest.values()];
        responses30 = vals.length;
        sessions30 = new Set(vals.map((r) => r.session_date)).size;
        if (responses30) attendance = Math.round(
          vals.filter((r) => r.status === 'zusage').length / responses30 * 100);
      }
      let teamWeekAnswers = 0, teamAnswered = 0;
      const topicCum = topicStats();
      (scoreRows || []).forEach((row) => {
        const v = row && row.value;
        if (!v || typeof v !== 'object' || v.name === 'Trainer (Test)') return;
        teamAnswered += Object.keys(v.answers || {}).length;
        Object.values(v.answers || {}).forEach((a) => {
          if (Date.parse(a && a.at) >= weekAgo) teamWeekAnswers++;
        });
        GAME_TOPICS.forEach((topic) => {
          topicCum[topic].correct += Number((v.topicCorrect || {})[topic]) || 0;
          topicCum[topic].wrong += Number((v.topicWrong || {})[topic]) || 0;
        });
      });
      return { topicCum, row: { slug: t.slug, name: t.name, age_group: t.age_group || '',
        active: t.active !== false, players: players.length,
        pending: pendingByTeam.get(t.slug) || 0,
        coaches: (coachesByTeam.get(t.slug) || 0) + (t.slug === DEFAULT_TEAM ? 1 : 0),
        attendance30: attendance, sessions30, responses30,
        game_week_answers: teamWeekAnswers, game_answered: teamAnswered } };
    });
    const topicCum = topicStats();
    let gameWeek = 0, gameAnswered = 0;
    const teamRows = perTeam.map(({ topicCum: tc, row }) => {
      GAME_TOPICS.forEach((topic) => {
        topicCum[topic].correct += tc[topic].correct;
        topicCum[topic].wrong += tc[topic].wrong;
      });
      gameWeek += row.game_week_answers; gameAnswered += row.game_answered;
      return row;
    });
    const topics = finishStats(topicCum).filter((x) => x.total >= 5);
    const weakest = topics.length ? topics.slice().sort((a, b) => a.rate - b.rate)[0] : null;
    const signups = (signupsRaw || []).filter((r) => r.status === 'pending').length;
    const value = { generated_at: new Date().toISOString(),
      totals: { teams: teams.filter((t) => t.active !== false).length,
        players: teamRows.reduce((n, t) => n + t.players, 0),
        coaches: Object.values(coachesRaw).filter((c) => c.active !== false).length + 1,
        pending_players: teamRows.reduce((n, t) => n + t.pending, 0),
        pending_signups: signups },
      teams: teamRows,
      game: { week_answers: gameWeek, answered: gameAnswered,
        weakest: weakest ? { topic: weakest.topic, label: weakest.label, rate: weakest.rate } : null } };
    clubStatsCache = { at: Date.now(), value };
    return value;
  })();
  try { return await clubStatsInflight; }
  finally { clubStatsInflight = null; }
}

/* ---- Owner recovery code (forgotten PIN) ----
   Shown once to Nader from his owner page; the server keeps only its
   SHA-256 hash (encrypted record), never the code. Reset needs the
   code + a new PIN, attempts are capped with a temporary lock, the
   used code dies and a fresh one is issued, and every owner session
   ends (sv bump). No email/SMS path and no admin reset of the owner:
   if code and PIN are both lost there is deliberately no back door. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeRecoveryCode() {
  const bytes = crypto.randomBytes(12);
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return [chars.slice(0, 4).join(''), chars.slice(4, 8).join(''), chars.slice(8, 12).join('')].join('-');
}
function recoveryHash(code) {
  const norm = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update('club-owner-recovery-v1:' + norm).digest('hex');
}
async function issueRecoveryCode() {
  const code = makeRecoveryCode();
  await sbSet('club_owner_recovery_v1', { hash: recoveryHash(code),
    created_at: new Date().toISOString(), attempts: 0, locked_until: null });
  return code;
}

/* ---- Separate links + charts (2027-01-01): RSVP donut, player
   development, training tracking, per-user language preference.
   Fail-closed like the rest: a coach/assistant only ever resolves his
   own team (another team = 403), club admin + owner read every team,
   player development needs evaluations_view for an assistant and an
   evaluation write needs evaluations_write. Every number comes
   from real RSVPs / game scores / recorded sessions; missing data is
   returned as null/empty, never invented. ---- */
function latestRsvpMap(rows, players) {
  const byKey = rsvpPlayerMap(players);
  const latest = new Map();
  (rows || []).forEach((r) => {
    const p = byKey.get(r.player_name);
    if (p) latest.set(r.session_date + '|' + p.id, r);
  });
  return latest;
}
async function markedDrillFor(team) {
  const cn = await sbGet(teamKey('custom_next', team));
  if (cn && cn.drill && cn.drill.title)
    return { title: String(cn.drill.title).slice(0, 200), date: cn.session_date || null, source: 'custom' };
  if (team === DEFAULT_TEAM) {
    try {
      const rows = await sbTable('video_drills?select=title,next_session_date&is_next=eq.true&limit=1');
      if (rows && rows.length)
        return { title: String(rows[0].title || '').slice(0, 200),
          date: rows[0].next_session_date || null, source: 'library' };
    } catch (e) { /* no marked drill is a valid answer */ }
  }
  return null;
}
async function coachInsights(auth, team, monthIn) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const today = berlinTodayIso();
  const from30 = addDaysIso(today, -30), to30 = addDaysIso(today, -1);
  const boardFrom = addDaysIso(today, -14), boardTo = addDaysIso(today, 60);
  const month = /^\d{4}-\d{2}$/.test(String(monthIn || '')) ? monthIn : today.slice(0, 7);
  const mFrom = month + '-01';
  const mTo = addDaysIso(addDaysIso(month + '-28', 10).slice(0, 8) + '01', -1);
  /* One parallel fan-out instead of ~20 sequential round-trips (the
     registry, sessions and RSVPs were each re-fetched per section).
     Same team-scoped queries and ranges; sessions are fetched once
     over the union range when it is narrow (the usual current-month
     view) and sliced per section, otherwise per range in parallel,
     so the training_sessions row limit keeps its old meaning. */
  const wideFrom = [from30, boardFrom, mFrom].sort()[0];
  const wideTo = [to30, boardTo, mTo].sort()[2];
  const narrow = (Date.parse(wideTo) - Date.parse(wideFrom)) / 86400000 <= 180;
  const [players, wideSessions, boardRows, rows30, mRows, marked] = await Promise.all([
    approvedPlayers(team),
    narrow ? teamSessions(team, wideFrom, wideTo) : Promise.resolve(null),
    teamRsvpRows(team, boardFrom, boardTo),
    teamRsvpRows(team, from30, to30),
    teamRsvpRows(team, mFrom, mTo),
    markedDrillFor(team)
  ]);
  const sliceSessions = async (from, to) => narrow
    ? wideSessions.filter((x) => x.date >= from && x.date <= to)
    : teamSessions(team, from, to);
  const [boardSessions, sessions30All, mSessions] = await Promise.all([
    sliceSessions(boardFrom, boardTo), sliceSessions(from30, to30),
    sliceSessions(mFrom, mTo)]);
  const board = await rsvpBoard(team, { players, rows: boardRows, sessions: boardSessions });
  const next = board.find((x) => x.date >= today && !x.cancelled) || null;
  const donutNext = next ? { date: next.date, time: next.time || '', place: next.place || '',
    title: next.title || 'Training', counts: next.counts,
    coming: next.coming, absent: next.absent, open: next.open } : null;
  /* Last 30 days donut: recorded sessions only (plan/calendar/published
     plan, plus the U12 Tue/Thu rhythm teamSessions already bounds to
     ±45/60 days), cancelled excluded, latest reply per player wins. */
  const sessions30 = sessions30All.filter((x) => !x.cancelled);
  if (rows30 === null) throw forbid('rsvps not enabled for team');
  const latest30 = latestRsvpMap(rows30, players);
  const agg = { coming: 0, absent: 0, open: 0 };
  const names30 = { coming: new Map(), absent: new Map(), open: new Map() };
  sessions30.forEach((sess) => {
    players.forEach((pl) => {
      const r = latest30.get(sess.date + '|' + pl.id);
      const k = !r ? 'open' : (r.status === 'zusage' ? 'coming' : 'absent');
      agg[k]++;
      names30[k].set(pl.name, (names30[k].get(pl.name) || 0) + 1);
    });
  });
  const nameList = (m) => [...m.entries()].map(([name, n]) => ({ name, n }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const donut30 = { from: from30, to: to30, sessions: sessions30.length,
    counts: agg, coming: nameList(names30.coming),
    absent: nameList(names30.absent), open: nameList(names30.open) };
  /* Training tracking for one month: done / upcoming / cancelled from
     recorded sessions, each with its real reply counts and the marked
     drill when its date matches. */
  if (mRows === null) throw forbid('rsvps not enabled for team');
  const mLatest = latestRsvpMap(mRows, players);
  const trackingSessions = mSessions.map((sess) => {
    let coming = 0, absent = 0;
    players.forEach((pl) => {
      const r = mLatest.get(sess.date + '|' + pl.id);
      if (r && r.status === 'zusage') coming++;
      else if (r) absent++;
    });
    return { date: sess.date, title: sess.title || 'Training', time: sess.time || '',
      place: sess.place || '', source: sess.source || '', cancelled: !!sess.cancelled,
      cancel_reason: sess.cancel_reason || '',
      state: sess.cancelled ? 'cancelled' : (sess.date < today ? 'done' : 'upcoming'),
      counts: { coming, absent, open: players.length - coming - absent },
      marked_drill: marked && marked.date === sess.date ? marked.title : null };
  });
  const tracking = { month,
    counts: { done: trackingSessions.filter((x) => x.state === 'done').length,
      upcoming: trackingSessions.filter((x) => x.state === 'upcoming').length,
      cancelled: trackingSessions.filter((x) => x.state === 'cancelled').length },
    sessions: trackingSessions, marked_drill: marked };
  return { team, today, players: players.map((pl) => ({ id: pl.id, name: pl.name, login: pl.login })),
    donut_next: donutNext, donut_30: donut30, tracking,
    can_write: !!(auth && auth.role === 'coach' && !isPreview(auth) && authTeams(auth).includes(team)),
    can_evaluate: canWriteTeam(auth, team, 'evaluations_write') };
}

async function playerDevelopment(auth, team, playerId) {
  requireTeamReader(auth, team);
  /* Evaluations + game + attendance of one player: evaluations_view. */
  await assistantGate(auth, 'evaluations_view');
  const players = await approvedPlayers(team);
  const player = players.find((p) => p.id === String(playerId || '') || p.login === String(playerId || ''));
  if (!player) { const e = new Error('player not found'); e.code = 404; throw e; }
  const today = berlinTodayIso();
  const from = addDaysIso(today, -180);
  const sessions = (await teamSessions(team, from, today)).filter((s) => !s.cancelled);
  const rows = await teamRsvpRows(team, from, addDaysIso(today, 60));
  if (rows === null) throw forbid('rsvps not enabled for team');
  const latest = latestRsvpMap(rows, players);
  const seen = new Set(sessions.map((s) => s.date));
  (rows || []).forEach((r) => {
    if (r.session_date <= today && !seen.has(r.session_date)) {
      sessions.push({ date: r.session_date, title: 'Training', source: 'rsvp' });
      seen.add(r.session_date);
    }
  });
  sessions.sort((a, b) => a.date.localeCompare(b.date));
  const series = sessions.map((s) => {
    const r = latest.get(s.date + '|' + player.id);
    return { date: s.date, title: s.title || 'Training',
      status: r ? r.status : null, note: r ? String(r.note || '').slice(0, 200) : '' };
  });
  const replied = series.filter((x) => x.status);
  const coming = replied.filter((x) => x.status === 'zusage').length;
  const myRows = (rows || []).filter((r) => {
    const p = rsvpPlayerMap(players).get(r.player_name);
    return p && p.id === player.id;
  }).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const last = myRows.length ? myRows[myRows.length - 1] : null;
  /* Spiel klug: his real score row only (matched by login key, falling
     back to a unique display name). No row = no game data, said plainly. */
  let game = null;
  try {
    const scoreRows = await sbLike(teamKey('spiel_klug_score_', team));
    const byLoginKey = 'spiel_klug_score_' + slug(player.login);
    const byNameKey = 'spiel_klug_score_' + slug(player.name);
    const uniqueName = !players.some((p) => p.id !== player.id && p.name === player.name);
    const row = (scoreRows || []).find((r) => baseKey(r.key) === byLoginKey) ||
      (uniqueName ? (scoreRows || []).find((r) => baseKey(r.key) === byNameKey &&
        r.value && r.value.name === player.name) : null);
    if (row && row.value && typeof row.value === 'object') {
      const v = row.value;
      const cum = topicStats();
      GAME_TOPICS.forEach((t) => {
        cum[t].correct = Number((v.topicCorrect || {})[t]) || 0;
        cum[t].wrong = Number((v.topicWrong || {})[t]) || 0;
      });
      const topics = finishStats(cum);
      const played = topics.filter((x) => x.total >= 5);
      game = { total: Number(v.total) || 0,
        answered: Object.keys(v.answers || {}).length,
        last_at: typeof v.lastAt === 'string' ? v.lastAt : null,
        topics, low_data: !played.length,
        weakest: played.length ? played.slice().sort((a, b) => a.rate - b.rate)[0] : null,
        strongest: played.length ? played.slice().sort((a, b) => b.rate - a.rate)[0] : null };
    }
  } catch (e) { game = null; }
  const evalRaw = await sbGet(teamKey('player_evaluations_v1', team));
  const entries = (evalRaw && Array.isArray(evalRaw.entries) ? evalRaw.entries : [])
    .filter((e) => e && e.player_id === player.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
      String(a.at || '').localeCompare(String(b.at || '')));
  return { team, player: { id: player.id, name: player.name, login: player.login },
    attendance: { series, sessions: series.length, replied: replied.length,
      coming, absent: replied.length - coming,
      rate: replied.length ? Math.round(coming / replied.length * 100) : null,
      low_data: replied.length < 3,
      last_reply: last ? { at: last.created_at || null, status: last.status,
        session_date: last.session_date } : null },
    game, evaluations: entries,
    can_evaluate: canWriteTeam(auth, team, 'evaluations_write') };
}
async function playerEvaluationAdd(data, auth, team) {
  await requireWriter(auth, team, 'evaluations_write');
  const players = await approvedPlayers(team);
  const player = players.find((p) => p.id === String(data.player_id || '') ||
    p.login === String(data.player_id || ''));
  if (!player) { const e = new Error('player not found'); e.code = 404; throw e; }
  const today = berlinTodayIso();
  const date = isIsoDate(data.date) ? data.date : today;
  if (date > addDaysIso(today, 1) || date < addDaysIso(today, -365))
    throw forbid('bad date');
  const scoresIn = (data.scores && typeof data.scores === 'object') ? data.scores : {};
  const scores = {};
  Object.entries(scoresIn).slice(0, 8).forEach(([k, v]) => {
    const key = String(k).toLowerCase();
    const n = Math.round(Number(v));
    if (/^[a-z][a-z0-9_]{1,29}$/.test(key) && isFinite(n) && n >= 1 && n <= 5) scores[key] = n;
  });
  if (!Object.keys(scores).length) throw forbid('bad scores');
  const key = teamKey('player_evaluations_v1', team);
  const raw = await sbGet(key);
  const entries = raw && Array.isArray(raw.entries) ? raw.entries.slice() : [];
  const entry = { id: 'ev' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
    player_id: player.id, date, scores,
    note: String(data.note || '').trim().slice(0, 500),
    by: String(auth.name || 'coach').slice(0, 80), at: new Date().toISOString() };
  entries.push(entry);
  await sbSet(key, { entries: entries.slice(-2000) });
  await audit(auth, 'player-evaluation-add', team + ':' + player.name + ':' + date);
  return { ok: true, entry };
}
/* Per-user language preference, stored on the account record itself so
   it follows the user across devices. Format-checked only: a future
   language needs no server change. Free text is never translated. */
function validLang(v) {
  const s = String(v || '').trim();
  return /^[a-z]{2,3}(-[A-Za-z]{2})?$/.test(s) ? s : null;
}
async function setLangPref(auth, lang) {
  if (!auth) throw forbid('auth');
  if (isNader(auth)) {
    const rec = await sbGet('trainer_server_pin_v1');
    if (!rec || !rec.hash) throw forbid('forbidden');
    rec.lang = lang; await sbSet('trainer_server_pin_v1', rec); return;
  }
  if (auth.role === 'club_admin') {
    const admins = (await sbGet('club_admins_v1')) || {};
    if (!admins[auth.name]) throw forbid('forbidden');
    admins[auth.name].lang = lang; await sbSet('club_admins_v1', admins); return;
  }
  if (auth.role === 'coach' || auth.role === 'assistant_coach') {
    const coaches = (await sbGet('club_coaches_v1')) || {};
    if (!coaches[auth.name]) throw forbid('forbidden');
    coaches[auth.name].lang = lang; await sbSet('club_coaches_v1', coaches); return;
  }
  if (auth.role === 'parent') {
    const preg = await loadParentRegistry();
    const parent = preg.parents.find((x) => x.id === auth.parent_id);
    if (!parent) throw forbid('forbidden');
    parent.lang = lang; await sbSet('club_parents_v1', preg); return;
  }
  if (auth.role === 'kid') {
    const accKey = teamKey('kid_accounts', auth.team || DEFAULT_TEAM);
    const accounts = (await sbGet(accKey)) || {};
    const k = Object.keys(accounts).find((n) => accounts[n] &&
      (accounts[n].player_id === auth.player_id || accounts[n].login === auth.login || n === auth.name));
    if (!k) throw forbid('forbidden');
    accounts[k].lang = lang; await sbSet(accKey, accounts); return;
  }
  throw forbid('forbidden');
}


/* ---- Adaptive session + season plan (2027-01-01, approved by Nader) ----
   Adaptive session: the coach opens a session day and sees his own
   team's real Zusagen; the suggestion itself is built in the coach UI
   from the shared drill library + his added drills, and nothing
   changes until he taps "Vorschlag uebernehmen"
   (adaptive-session-apply publishes to training_sessions, composite
   key session_date+team_id).
   Season plan: one encrypted coach_store value per team
   (team_<slug>__season_plan_v1; the first team keeps the legacy
   unprefixed key), served only through these actions - generic get/set
   refuse the key, exactly like player_evaluations_v1. Assistant and
   owner preview read; only the team's own head coach writes; club
   admin/owner read every team but never write another team's plan.
   Another team's coach gets 403 from resolveTeam before any data. */
function canWriteTeam(auth, team, flag) {
  if (!auth || isPreview(auth) || !authTeams(auth).includes(team)) return false;
  if (auth.role === 'coach') return true;
  return !!(flag && permSync(auth, flag));
}
function sanitizeBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : []).slice(0, 8).map((b) => ({
    label: String((b && b.label) || '').slice(0, 80),
    minutes: Math.max(1, Math.min(180, Math.round(Number(b && b.minutes) || 15))),
    drill_id: b && b.drill_id != null ? String(b.drill_id).slice(0, 40) : null,
    title: String((b && b.title) || '').slice(0, 160),
    groups: String((b && b.groups) || '').slice(0, 200),
    source: String((b && b.source) || '').slice(0, 40)
  })).filter((b) => b.title || b.label);
}
function sanitizeSessionPlan(plan, date) {
  const p = plan && typeof plan === 'object' ? plan : {};
  return {
    title: String(p.title || 'Training').slice(0, 200),
    date,
    focus: String(p.focus || '').slice(0, 120),
    minutes: Math.max(15, Math.min(240, Math.round(Number(p.minutes) || 90))),
    blocks: sanitizeBlocks(p.blocks),
    confirmed_count: Math.max(0, Math.min(80,
      Math.round(Number(p.confirmed_count) || 0))),
    source: String(p.source || '').slice(0, 40),
    updated_at: new Date().toISOString()
  };
}
async function publishTrainingSession(team, date, title, plan) {
  const hasCol = await hasTeamCol('training_sessions');
  if (team !== DEFAULT_TEAM && !hasCol) throw forbid('forbidden');
  await sbTable('training_sessions?on_conflict=' +
    (hasCol ? 'session_date,team_id' : 'session_date'),
    { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [Object.assign(hasCol ? { team_id: team } : {}, {
        session_date: date, title: String(title || 'Training').slice(0, 200),
        plan: cleanClientValue(plan), updated_at: new Date().toISOString() })] });
}
async function adaptiveSession(auth, team, dateIn) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const today = berlinTodayIso();
  let date = isIsoDate(dateIn) ? dateIn : null;
  if (!date) {
    const upcoming = await teamSessions(team, today, addDaysIso(today, 21));
    const next = upcoming.find((x) => !x.cancelled);
    date = next ? next.date : today;
  }
  if (date < addDaysIso(today, -30) || date > addDaysIso(today, 180))
    throw forbid('bad date');
  const [players, rows, cancelled] = await Promise.all([
    approvedPlayers(team), teamRsvpRows(team, date, date),
    cancelledSetFor(team)]);
  if (rows === null) throw forbid('rsvps not enabled for team');
  const latest = latestRsvpMap(rows, players);
  const coming = [], absent = [], open = [];
  players.forEach((pl) => {
    const r = latest.get(date + '|' + pl.id);
    const entry = { id: pl.id, name: pl.name, login: pl.login };
    if (!r) open.push(entry);
    else if (r.status === 'zusage') coming.push(entry);
    else absent.push(Object.assign(entry,
      { reason: String(r.note || '').slice(0, 200) }));
  });
  /* The session that is published right now: it stays untouched until
     the coach explicitly takes over a suggestion. */
  let current = null;
  try {
    const hasCol = await hasTeamCol('training_sessions');
    if (team === DEFAULT_TEAM || hasCol) {
      const found = await sbTable(
        'training_sessions?select=session_date,title,plan,updated_at' +
        '&session_date=eq.' + date + teamFilter(team, hasCol) + '&limit=1');
      if (found && found.length) current = {
        date: found[0].session_date, title: found[0].title || 'Training',
        plan: found[0].plan || null, updated_at: found[0].updated_at || null };
    }
  } catch (e) { /* no published session is a valid answer */ }
  return { team, date, today, cancelled: cancelled.has(date),
    cancel_reason: cancelled.get(date) || '',
    roster_count: players.length, coming, absent, open,
    counts: { coming: coming.length, absent: absent.length,
      open: open.length },
    current, can_write: canWriteTeam(auth, team, 'plans_write') };
}
async function adaptiveSessionApply(data, auth, team) {
  await requireWriter(auth, team, 'plans_write');
  const date = data.date;
  const today = berlinTodayIso();
  if (!isIsoDate(date) || date < today ||
      date > addDaysIso(today, 180)) throw forbid('bad date');
  const cancelled = await cancelledSetFor(team);
  if (cancelled.has(date)) throw forbid('session cancelled');
  const plan = sanitizeSessionPlan(data.plan, date);
  if (!plan.blocks.length) throw forbid('bad plan');
  await publishTrainingSession(team, date, plan.title, plan);
  await audit(auth, 'adaptive-session-apply',
    team + ':' + date + ':' + plan.confirmed_count);
  return { ok: true, date, title: plan.title };
}
function sanitizeSeasonPlan(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const weeks = (Array.isArray(p.weeks) ? p.weeks : []).slice(0, 26)
    .map((w, wi) => ({
      n: wi + 1,
      topic: String((w && w.topic) || '').slice(0, 120),
      goal: String((w && w.goal) || '').slice(0, 240),
      sessions: (Array.isArray(w && w.sessions) ? w.sessions : [])
        .slice(0, 5).filter((x) => x && isIsoDate(x.date))
        .map((x) => ({
          date: x.date,
          title: String(x.title || 'Training').slice(0, 200),
          focus: String(x.focus || '').slice(0, 120),
          minutes: Math.max(15, Math.min(240,
            Math.round(Number(x.minutes) || 90))),
          blocks: sanitizeBlocks(x.blocks),
          published_at: isIsoDate(String(x.published_at || '').slice(0, 10))
            ? String(x.published_at).slice(0, 40) : null
        }))
    }));
  if (!weeks.length || !weeks.some((w) => w.sessions.length))
    throw forbid('bad season plan');
  const out = {
    weeks_count: weeks.length,
    start_date: isIsoDate(p.start_date) ? p.start_date : null,
    focus: String(p.focus || '').slice(0, 120),
    age_group: String(p.age_group || '').slice(0, 40),
    days: [...new Set((Array.isArray(p.days) ? p.days : [])
      .map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
    weeks,
    updated_at: new Date().toISOString()
  };
  if (JSON.stringify(out).length > 300000) throw forbid('season plan too big');
  return out;
}
async function seasonPlanRead(auth, team) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const [stored, teams, sessions] = await Promise.all([
    sbGet(teamKey('season_plan_v1', team)), clubTeams(),
    teamSessions(team, berlinTodayIso(), addDaysIso(berlinTodayIso(), 60))]);
  const row = teams.find((t) => t.slug === team) || {};
  /* Suggested training weekdays from this team's recorded sessions
     (regular rhythm / calendar / published plans); the coach confirms
     or changes them in the UI before generating. */
  const dayCounts = {};
  sessions.filter((x) => !x.cancelled).forEach((x) => {
    const d = new Date(x.date + 'T12:00:00Z').getUTCDay();
    dayCounts[d] = (dayCounts[d] || 0) + 1;
  });
  const suggestedDays = Object.entries(dayCounts)
    .sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([d]) => Number(d)).sort();
  return { team, team_name: row.name || team,
    age_group: row.age_group || '', suggested_days: suggestedDays,
    plan: stored && Array.isArray(stored.weeks) ? stored : null,
    can_write: canWriteTeam(auth, team, 'plans_write') };
}
async function seasonPlanSave(data, auth, team) {
  await requireWriter(auth, team, 'plans_write');
  const plan = sanitizeSeasonPlan(data.plan);
  await sbSet(teamKey('season_plan_v1', team), plan);
  await audit(auth, 'season-plan-save',
    team + ':' + plan.weeks_count + 'w:' + (plan.start_date || ''));
  return { ok: true, plan };
}
async function seasonPlanPublish(data, auth, team) {
  await requireWriter(auth, team, 'plans_write');
  const date = data.date;
  if (!isIsoDate(date) || date < berlinTodayIso()) throw forbid('bad date');
  const stored = await sbGet(teamKey('season_plan_v1', team));
  const weeks = stored && Array.isArray(stored.weeks) ? stored.weeks : [];
  let session = null;
  weeks.forEach((w) => (w.sessions || []).forEach((x) => {
    if (x.date === date) session = x;
  }));
  if (!session) throw forbid('session not in season plan');
  const cancelled = await cancelledSetFor(team);
  if (cancelled.has(date)) throw forbid('session cancelled');
  const plan = sanitizeSessionPlan(Object.assign({}, session,
    { source: 'season-plan' }), date);
  await publishTrainingSession(team, date, plan.title, plan);
  session.published_at = new Date().toISOString();
  stored.updated_at = session.published_at;
  await sbSet(teamKey('season_plan_v1', team), stored);
  await audit(auth, 'season-plan-publish', team + ':' + date);
  return { ok: true, date, title: plan.title,
    published_at: session.published_at };
}

/* ---- Club upgrades 6 (2027-01-01, approved by Nader) ----
   Fees, one-tap register, director weekly report, daily backup,
   full matches, periodic development. Every value lives in an
   encrypted per-team coach_store key served only through these
   actions; generic get/set refuse the keys. The assistant reads
   fees/development/evaluations only with the matching view flag and
   writes only with the matching write flag (club
   admin may set fees / read the report; backup is owner-only).
   Another team's coach, a kid and a parent get 403 before data,
   except my-club which serves exactly the caller's own child/self. */
const UPGRADE_KEYS = ['fees_v1','attendance_register_v1','matches_v1','development_v1'];
function validMonth(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || '')); }
function thisMonth() { return berlinTodayIso().slice(0, 7); }
function money(v) {
  const n = Math.round(Number(v) * 100) / 100;
  return isFinite(n) && n >= 0 && n <= 10000 ? n : null;
}
async function feesRead(auth, team, monthIn) {
  /* Assistant reads fees (Beiträge) only with fees_view (fees_write
     implies it). */
  await assistantGate(auth, 'fees_view');
  requireTeamReader(auth, team);
  const month = validMonth(monthIn) ? monthIn : thisMonth();
  const [players, raw] = await Promise.all([
    approvedPlayers(team), sbGet(teamKey('fees_v1', team))]);
  const fees = raw && typeof raw === 'object' ? raw : {};
  const amount = money(fees.amount) || 0;
  const months = fees.months && typeof fees.months === 'object' ? fees.months : {};
  const entries = months[month] && typeof months[month] === 'object' ? months[month] : {};
  const rows = players.map((p) => {
    const e = entries[p.id] || {};
    return { id: p.id, name: p.name, login: p.login,
      status: e.status === 'paid' ? 'paid' : 'open',
      method: ['transfer','cash'].includes(e.method) ? e.method : null,
      paid_at: e.paid_at || null, reminded_at: e.reminded_at || null };
  });
  const paid = rows.filter((r) => r.status === 'paid').length;
  return { team, month, amount, show_to_family: fees.show_to_family === true,
    rows, totals: { players: rows.length, paid, open: rows.length - paid,
      received: Math.round(paid * amount * 100) / 100,
      outstanding: Math.round((rows.length - paid) * amount * 100) / 100 },
    can_write: canWriteTeam(auth, team, 'fees_write') || (isClubAdmin(auth) && !isPreview(auth)) };
}
async function requireFeesWriter(auth, team) {
  if (isClubAdmin(auth) && !isPreview(auth) && auth.role !== 'assistant_coach') return;
  await requireWriter(auth, team, 'fees_write');
}
async function feesSave(data, auth, team) {
  await requireFeesWriter(auth, team);
  const month = validMonth(data.month) ? data.month : thisMonth();
  const key = teamKey('fees_v1', team);
  const fees = (await sbGet(key)) || {};
  if (data.amount !== undefined) {
    const amount = money(data.amount);
    if (amount === null) throw forbid('bad amount');
    fees.amount = amount;
  }
  if (data.show_to_family !== undefined)
    fees.show_to_family = data.show_to_family === true;
  if (Array.isArray(data.entries)) {
    const players = await approvedPlayers(team);
    const ids = new Set(players.map((p) => p.id));
    fees.months = fees.months && typeof fees.months === 'object' ? fees.months : {};
    const entries = fees.months[month] && typeof fees.months[month] === 'object'
      ? fees.months[month] : {};
    data.entries.slice(0, 200).forEach((e) => {
      if (!e || !ids.has(String(e.id))) return;
      const prev = entries[e.id] || {};
      const status = e.status === 'paid' ? 'paid' : 'open';
      entries[e.id] = { status,
        method: status === 'paid' && ['transfer','cash'].includes(e.method)
          ? e.method : (status === 'paid' ? prev.method || null : null),
        paid_at: status === 'paid'
          ? (prev.status === 'paid' && prev.paid_at ? prev.paid_at : new Date().toISOString())
          : null,
        reminded_at: prev.reminded_at || null };
    });
    fees.months[month] = entries;
    /* keep at most 24 months */
    Object.keys(fees.months).sort().slice(0, -24)
      .forEach((m) => delete fees.months[m]);
  }
  fees.updated_at = new Date().toISOString();
  await sbSet(key, fees);
  await audit(auth, 'fees-save', team + ':' + month);
  return Object.assign({ ok: true }, await feesRead(auth, team, month));
}
async function feesRemind(data, auth, team) {
  /* Preparing the list is a fees read; actually sending also needs
     messages_write for an assistant. Head coach/admin unchanged. */
  if (data.send === true) {
    await requireFeesWriter(auth, team);
    await assistantGate(auth, 'messages_write');
  } else {
    await assistantGate(auth, 'fees_view');
    requireTeamReader(auth, team);
  }
  const month = validMonth(data.month) ? data.month : thisMonth();
  const view = await feesRead(auth, team, month);
  const open = view.rows.filter((r) => r.status === 'open');
  const label = month.slice(5) + '/' + month.slice(0, 4);
  const prepared = open.map((r) => ({ id: r.id, name: r.name, login: r.login,
    text: 'Hallo ' + r.name + ', der Monatsbeitrag für ' + label +
      (view.amount ? ' (' + view.amount.toFixed(2).replace('.', ',') + ' €)' : '') +
      ' ist noch offen. Bitte beim Trainer melden. Danke!' }));
  if (data.send !== true)
    return { ok: true, sent: false, month, prepared };
  /* Only this explicit send tap delivers, one private message per
     open player of this team, never a broadcast. */
  const msgs = prepared.map((p) => ({ id: coachMsgId(), target: p.login,
    title: 'Monatsbeitrag', body: p.text, at: new Date().toISOString(),
    kind: 'fees-reminder' }));
  if (msgs.length) await appendKidMessages(team, msgs);
  const key = teamKey('fees_v1', team);
  const fees = (await sbGet(key)) || {};
  fees.months = fees.months || {};
  const entries = fees.months[month] = fees.months[month] || {};
  open.forEach((r) => {
    entries[r.id] = Object.assign({}, entries[r.id] || { status: 'open' },
      { reminded_at: new Date().toISOString() });
  });
  await sbSet(key, fees);
  await audit(auth, 'fees-remind', team + ':' + month + ':' + msgs.length);
  return { ok: true, sent: true, month, count: msgs.length, prepared };
}
async function registerRead(auth, team, dateIn) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const today = berlinTodayIso();
  let date = isIsoDate(dateIn) ? dateIn : null;
  if (!date) {
    const past = await teamSessions(team, addDaysIso(today, -21), today);
    const last = past.filter((s) => !s.cancelled).pop();
    date = last ? last.date : today;
  }
  if (date < addDaysIso(today, -365) || date > today) throw forbid('bad date');
  const [players, rows, raw, f7] = await Promise.all([
    approvedPlayers(team), teamRsvpRows(team, date, date),
    sbGet(teamKey('attendance_register_v1', team)),
    sbGet(teamKey('features7_v1', team))]);
  if (rows === null) throw forbid('rsvps not enabled for team');
  const latest = latestRsvpMap(rows, players);
  const saved = raw && raw.sessions && raw.sessions[date] ? raw.sessions[date] : null;
  const list = players.map((p) => {
    const r = latest.get(date + '|' + p.id);
    const confirmed = saved && saved.present && typeof saved.present[p.id] === 'boolean'
      ? saved.present[p.id] : null;
    const exc = absenceFor(f7, p.id, date);
    return { id: p.id, name: p.name, login: p.login,
      rsvp: r ? r.status : null, excused: exc ? exc.kind : null,
      present: exc ? null : (confirmed !== null ? confirmed : (r ? r.status === 'zusage' : null)) };
  });
  return { team, date, today, players: list,
    difficulty: saved ? saved.difficulty || null : null,
    saved_at: saved ? saved.saved_at || null : null,
    can_write: canWriteTeam(auth, team, 'attendance_write') };
}
async function registerSave(data, auth, team) {
  await requireWriter(auth, team, 'attendance_write');
  const date = data.date;
  const today = berlinTodayIso();
  if (!isIsoDate(date) || date > today || date < addDaysIso(today, -365))
    throw forbid('bad date');
  const difficulty = ['leicht','genau_richtig','schwer'].includes(data.difficulty)
    ? data.difficulty : null;
  const players = await approvedPlayers(team);
  const ids = new Set(players.map((p) => p.id));
  const present = {};
  (Array.isArray(data.present) ? data.present : []).slice(0, 200).forEach((e) => {
    if (e && ids.has(String(e.id))) present[e.id] = e.present === true;
  });
  const key = teamKey('attendance_register_v1', team);
  const raw = (await sbGet(key)) || {};
  raw.sessions = raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {};
  raw.sessions[date] = { present, difficulty,
    saved_at: new Date().toISOString(), by: String(auth.name || 'coach').slice(0, 80) };
  Object.keys(raw.sessions).sort().slice(0, -200)
    .forEach((d) => delete raw.sessions[d]);
  await sbSet(key, raw);
  await audit(auth, 'register-save', team + ':' + date + ':' +
    Object.values(present).filter(Boolean).length + '/' + players.length);
  return Object.assign({ ok: true }, await registerRead(auth, team, date));
}
/* Actual attendance (register) wins over RSVP where the coach
   confirmed it; used by the weekly report and player profile. */
function actualRate(sessions, latest, register, playerId, f7) {
  let counted = 0, present = 0;
  sessions.forEach((s) => {
    if (f7 && absenceFor(f7, playerId, s.date)) return;
    const reg = register && register.sessions ? register.sessions[s.date] : null;
    if (reg && reg.present && typeof reg.present[playerId] === 'boolean') {
      counted++; if (reg.present[playerId]) present++;
      return;
    }
    const r = latest.get(s.date + '|' + playerId);
    if (r) { counted++; if (r.status === 'zusage') present++; }
  });
  return { counted, present,
    rate: counted ? Math.round(present / counted * 100) : null };
}
async function weeklyReport(auth) {
  if (!isClubAdmin(auth) || isPreview(auth)) throw forbid('forbidden');
  const today = berlinTodayIso();
  const from = addDaysIso(today, -28);
  const teams = (await clubTeams()).filter((t) => t.active !== false);
  const alerts = [];
  const rows = await mapLimit(teams, 4, async (t) => {
    const team = t.slug;
    const [players, sessions, rsvps, register, season, feesRaw] = await Promise.all([
      approvedPlayers(team).catch(() => []),
      teamSessions(team, from, today).catch(() => []),
      teamRsvpRows(team, from, today).catch(() => null),
      sbGet(teamKey('attendance_register_v1', team)).catch(() => null),
      sbGet(teamKey('season_plan_v1', team)).catch(() => null),
      sbGet(teamKey('fees_v1', team)).catch(() => null)]);
    const past = sessions.filter((s) => !s.cancelled && s.date <= today);
    let rate = null, counted = 0;
    if (rsvps !== null && players.length && past.length) {
      const latest = latestRsvpMap(rsvps, players);
      let present = 0;
      players.forEach((p) => {
        const a = actualRate(past, latest, register, p.id);
        counted += a.counted; present += a.present;
      });
      rate = counted ? Math.round(present / counted * 100) : null;
    }
    let planDone = 0, planTotal = 0;
    if (season && Array.isArray(season.weeks)) {
      season.weeks.forEach((w) => (w.sessions || []).forEach((s) => {
        planTotal++; if (s.published_at || s.date < today) planDone++;
      }));
    }
    const month = thisMonth();
    const feeEntries = feesRaw && feesRaw.months && feesRaw.months[month]
      ? feesRaw.months[month] : {};
    const feesOpen = players.filter((p) =>
      !(feeEntries[p.id] && feeEntries[p.id].status === 'paid')).length;
    const lastSession = past.length ? past[past.length - 1] : null;
    const registerMissing = !!(lastSession && !(register && register.sessions &&
      register.sessions[lastSession.date]));
    const hardCount = register && register.sessions
      ? Object.entries(register.sessions)
          .filter(([d, s]) => d >= from && s && s.difficulty === 'schwer').length : 0;
    if (!players.length)
      alerts.push({ team, team_name: t.name, kind: 'no_players',
        text: t.name + ': noch keine Spieler eingetragen.' });
    else if (rate !== null && counted >= 10 && rate < 60)
      alerts.push({ team, team_name: t.name, kind: 'low_attendance',
        text: t.name + ': Anwesenheit nur ' + rate + ' % in den letzten 4 Wochen.' });
    else if (registerMissing)
      alerts.push({ team, team_name: t.name, kind: 'register_missing',
        text: t.name + ': Anwesenheit vom ' + lastSession.date + ' noch nicht bestätigt.' });
    else if (hardCount >= 2)
      alerts.push({ team, team_name: t.name, kind: 'too_hard',
        text: t.name + ': ' + hardCount + ' Einheiten als „schwer“ markiert.' });
    else if (feesRaw && money(feesRaw.amount) > 0 && feesOpen > 0)
      alerts.push({ team, team_name: t.name, kind: 'fees_open',
        text: t.name + ': ' + feesOpen + ' Beiträge für ' + month + ' offen.' });
    return { team, team_name: t.name, age_group: t.age_group || '',
      players: players.length, sessions_4w: past.length,
      attendance_rate: rate, attendance_counted: counted,
      plan: planTotal ? { done: planDone, total: planTotal,
        pct: Math.round(planDone / planTotal * 100) } : null,
      fees_open: feesRaw && money(feesRaw.amount) > 0 ? feesOpen : null,
      register_missing: registerMissing };
  });
  return { generated_at: new Date().toISOString(), from, to: today,
    teams: rows, alerts: alerts.slice(0, 2) };
}
/* Daily backup: raw stored rows (already encrypted where applicable)
   copied into one encrypted snapshot per Berlin date, SHA-256 over
   the canonical row list, 30 days kept. recipe_* (another app) and
   the snapshots themselves are excluded. */
async function sbAllRawRows() {
  const out = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const r = await fetch(SB + 'coach_store?select=key,value&order=key.asc' +
      '&limit=1000&offset=' + offset, { headers: sbHeaders() });
    if (!r.ok) throw new Error('db ' + r.status);
    const rows = await r.json();
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out.filter((r) => r && r.key &&
    !r.key.startsWith('recipe_') && !r.key.startsWith('club_backup'));
}
async function sbSetRaw(key, value) {
  const r = await fetch(SB + 'coach_store?on_conflict=key', {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key, value, updated_at: new Date().toISOString() }]) });
  if (!r.ok) throw new Error('db write ' + r.status);
  largeRowCache.delete(key);
}
async function sbDeleteKey(key) {
  const r = await fetch(SB + 'coach_store?key=eq.' + encodeURIComponent(key),
    { method: 'DELETE', headers: sbHeaders({ Prefer: 'return=minimal' }) });
  if (!r.ok) throw new Error('db delete ' + r.status);
}
function backupSha(rows) {
  return crypto.createHash('sha256')
    .update(JSON.stringify(rows.map((r) => [r.key, r.value]))).digest('hex');
}
const BACKUP_STATUS_KEY = 'club_backup_status_v1';
/* Last backup outcome (success + error) under an owner-only club_ key,
   read back through backup-status; recording never breaks a backup. */
async function recordBackupStatus(patch) {
  try {
    const prev = (await sbGet(BACKUP_STATUS_KEY)) || {};
    await sbSet(BACKUP_STATUS_KEY, Object.assign({}, prev, patch));
  } catch (e) { /* status recording is best-effort */ }
}
async function createBackup(date) {
  const rows = await sbAllRawRows();
  const snap = { date, created_at: new Date().toISOString(),
    rows_count: rows.length, sha256: backupSha(rows), rows };
  await sbSet('club_backup_' + date, snap);
  const index = (await sbGet('club_backup_index_v1')) || { snapshots: [] };
  index.snapshots = (Array.isArray(index.snapshots) ? index.snapshots : [])
    .filter((s) => s && s.date !== date);
  index.snapshots.push({ date, created_at: snap.created_at,
    rows_count: snap.rows_count, sha256: snap.sha256 });
  index.snapshots.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const drop = index.snapshots.slice(0, -30);
  index.snapshots = index.snapshots.slice(-30);
  await sbSet('club_backup_index_v1', index);
  for (const s of drop) {
    try { await sbDeleteKey('club_backup_' + s.date); } catch (e) {}
  }
  await recordBackupStatus({ last_attempt_at: snap.created_at,
    last_success_at: snap.created_at, last_success_date: date,
    last_error: null, last_error_at: null, source: 'store',
    rows_count: snap.rows_count, sha256: snap.sha256 });
  return { date, created_at: snap.created_at,
    rows_count: snap.rows_count, sha256: snap.sha256 };
}
async function ensureDailyBackup() {
  const today = berlinTodayIso();
  try {
    const index = (await sbGet('club_backup_index_v1')) || { snapshots: [] };
    const hit = (index.snapshots || []).find((s) => s && s.date === today);
    if (hit) return Object.assign({ created: false }, hit);
    return Object.assign({ created: true }, await createBackup(today));
  } catch (e) {
    await recordBackupStatus({ last_attempt_at: new Date().toISOString(),
      last_error: String((e && e.message) || e).slice(0, 200),
      last_error_at: new Date().toISOString(), source: 'store' });
    throw e;
  }
}
async function backupStatus(auth) {
  if (!isNader(auth) || isPreview(auth)) throw forbid('owner only');
  /* A failed backup is reported in-band (status + error), not as a
     bare 500, so the owner always sees the last success and error. */
  let today = null, error = null;
  try { today = await ensureDailyBackup(); }
  catch (e) { error = String((e && e.message) || e).slice(0, 200); }
  const [index, statusIn] = await Promise.all([
    sbGet('club_backup_index_v1'), sbGet(BACKUP_STATUS_KEY)]);
  let status = statusIn || null;
  if (today && today.date && (!status || status.last_success_date !== today.date)) {
    /* Snapshot exists (maybe created via the push path): reconcile a
       stale failure status instead of alarming the owner wrongly. */
    const patch = { last_success_date: today.date,
      last_success_at: today.created_at || new Date().toISOString(),
      last_error: null, last_error_at: null };
    await recordBackupStatus(patch);
    status = Object.assign({}, status || {}, patch);
  }
  return { today, error, status,
    snapshots: (((index || {}).snapshots) || []).slice().reverse(),
    retention_days: 30 };
}
async function backupRestoreTest(auth, dateIn) {
  if (!isNader(auth) || isPreview(auth)) throw forbid('owner only');
  const index = (await sbGet('club_backup_index_v1')) || { snapshots: [] };
  const meta = (index.snapshots || []).filter((s) => s)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .find((s) => !dateIn || s.date === dateIn);
  if (!meta) throw forbid('no backup');
  const snap = await sbGet('club_backup_' + meta.date);
  if (!snap || !Array.isArray(snap.rows)) throw forbid('backup unreadable');
  const shaOk = backupSha(snap.rows) === snap.sha256 &&
    snap.sha256 === meta.sha256;
  /* Simulated restore into memory only: every row round-trips and
     decrypts where it was encrypted; real data is never touched. */
  const restored = new Map();
  let decryptErrors = 0;
  snap.rows.forEach((r) => {
    try { decryptValue(r.value); restored.set(r.key, r.value); }
    catch (e) { decryptErrors++; }
  });
  return { date: meta.date, rows_count: snap.rows.length,
    restored_count: restored.size, sha256_ok: shaOk,
    decrypt_errors: decryptErrors,
    ok: shaOk && decryptErrors === 0 && restored.size === snap.rows.length };
}
async function backupRestore(auth, data) {
  if (!isNader(auth) || isPreview(auth)) throw forbid('owner only');
  if (data.confirm !== 'RESTORE' || !isIsoDate(data.date))
    throw forbid('confirm required');
  const test = await backupRestoreTest(auth, data.date);
  if (!test.ok) throw forbid('backup check failed');
  const snap = await sbGet('club_backup_' + data.date);
  /* Safety snapshot of the current state first, under its own date
     key suffix, so a restore can itself be undone. */
  const safetyDate = berlinTodayIso() + '-pre-restore';
  const current = await sbAllRawRows();
  await sbSet('club_backup_' + safetyDate, { date: safetyDate,
    created_at: new Date().toISOString(), rows_count: current.length,
    sha256: backupSha(current), rows: current });
  let written = 0;
  for (const row of snap.rows) { await sbSetRaw(row.key, row.value); written++; }
  await audit(auth, 'backup-restore', data.date + ':' + written);
  return { ok: true, date: data.date, written, safety: safetyDate };
}
/* External nightly backup export (2027-01-01): Muse's device holds an
   Ed25519 private key and signs timestamp+nonce; only the public key
   lives here. Nonces are one-time (hashed, pruned after 10 minutes),
   timestamps must be fresh, and the export covers every club table,
   not just coach_store, so a copy outside Supabase can rebuild the
   club if the database itself is lost. recipe_* and prior snapshots
   stay excluded. */
const BACKUP_EXPORT_PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\n' +
  'MCowBQYDK2VwAyEApFOaEcBRsXnvjJJGN+skkGininj2Qm3/Zj8A7SRtSyg=\n' +
  '-----END PUBLIC KEY-----';
async function sbAllTableRows(table, order) {
  const out = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const rows = await sbTable(table + '?select=*&order=' + order +
      '&limit=1000&offset=' + offset);
    if (!Array.isArray(rows)) throw new Error('db table shape ' + table);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function backupExport(data) {
  const timestamp = Number(data.timestamp);
  const nonce = String(data.nonce || '');
  const signature = String(data.signature || '');
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 5 * 60000 ||
      !/^[A-Za-z0-9_-]{16,80}$/.test(nonce) ||
      !/^[A-Za-z0-9_-]{40,120}$/.test(signature)) throw forbid('bad export proof');
  let ok = false;
  try {
    ok = crypto.verify(null,
      Buffer.from('backup-export-v1\n' + timestamp + '\n' + nonce),
      BACKUP_EXPORT_PUBLIC_KEY, Buffer.from(signature, 'base64url'));
  } catch (e) { ok = false; }
  if (!ok) throw forbid('bad export proof');
  const nonceHash = crypto.createHash('sha256').update(nonce).digest('hex');
  const seenRaw = (await sbGet('club_backup_export_nonces_v1')) || { nonces: [] };
  const seen = (Array.isArray(seenRaw.nonces) ? seenRaw.nonces : [])
    .filter((n) => n && Date.now() - Number(n.at || 0) < 10 * 60000);
  if (seen.some((n) => n.hash === nonceHash)) throw forbid('export nonce reused');
  seen.push({ hash: nonceHash, at: Date.now() });
  await sbSet('club_backup_export_nonces_v1', { nonces: seen.slice(-50) });
  const [coachStore, rsvps, sessions, drills, teams, members] = await Promise.all([
    sbAllRawRows(),
    sbAllTableRows('rsvps', 'created_at.asc,session_date.asc,player_name.asc'),
    sbAllTableRows('training_sessions', 'session_date.asc,team_id.asc'),
    sbAllTableRows('video_drills', 'id.asc'),
    sbAllTableRows('teams', 'created_at.asc,id.asc'),
    sbAllTableRows('team_members', 'created_at.asc,team_id.asc,person_name.asc,role.asc'),
  ]);
  const raw = { coach_store: coachStore, rsvps, training_sessions: sessions,
    video_drills: drills, teams, team_members: members };
  const tables = {};
  let rowsCount = 0;
  for (const name of Object.keys(raw).sort()) {
    const rows = raw[name];
    rowsCount += rows.length;
    tables[name] = { rows_count: rows.length,
      sha256: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
      rows };
  }
  const canonical = JSON.stringify(Object.keys(tables).sort()
    .map((n) => [n, tables[n].sha256, tables[n].rows_count]));
  const snapshot = { format: 'hafencity-club-backup-v1',
    date: berlinTodayIso(), created_at: new Date().toISOString(),
    rows_count: rowsCount,
    sha256: crypto.createHash('sha256').update(canonical).digest('hex'),
    tables };
  await audit(null, 'backup-export', snapshot.date + ':' + rowsCount);
  return { ok: true, snapshot };
}
function sanitizeMatch(m, players) {
  const ids = new Set(players.map((p) => p.id));
  const pick = (arr, cap) => [...new Set((Array.isArray(arr) ? arr : [])
    .map(String).filter((id) => ids.has(id)))].slice(0, cap);
  const goals = (Array.isArray(m && m.goals) ? m.goals : []).slice(0, 30)
    .map((g) => ({ player_id: g && ids.has(String(g.player_id)) ? String(g.player_id) : null,
      minute: Math.max(0, Math.min(130, Math.round(Number(g && g.minute) || 0))),
      own: !!(g && g.own) }))
    .filter((g) => g.player_id || g.own);
  const subs = (Array.isArray(m && m.subs) ? m.subs : []).slice(0, 20)
    .map((s) => ({ out_id: s && ids.has(String(s.out_id)) ? String(s.out_id) : null,
      in_id: s && ids.has(String(s.in_id)) ? String(s.in_id) : null,
      minute: Math.max(0, Math.min(130, Math.round(Number(s && s.minute) || 0))) }))
    .filter((s) => s.out_id && s.in_id && s.out_id !== s.in_id);
  const score = (v) => Math.max(0, Math.min(99, Math.round(Number(v) || 0)));
  return {
    id: m && /^[a-z0-9-]{4,60}$/i.test(String(m.id || ''))
      ? String(m.id) : 'match-' + Date.now().toString(36) +
        crypto.randomBytes(3).toString('hex'),
    date: isIsoDate(m && m.date) ? m.date : berlinTodayIso(),
    opponent: String((m && m.opponent) || '').trim().slice(0, 80),
    place: String((m && m.place) || '').trim().slice(0, 120),
    home: !m || m.home !== false,
    formation: String((m && m.formation) || '').trim().slice(0, 30),
    lineup: pick(m && m.lineup, 16), bench: pick(m && m.bench, 16),
    subs, goals,
    score_us: score(m && m.score_us), score_them: score(m && m.score_them),
    status: ['geplant','live','halbzeit','beendet'].includes(m && m.status) ? m.status : 'geplant',
    clock_minute: Math.max(0, Math.min(130, Math.round(Number(m && m.clock_minute) || 0))),
    live_updated_at: m && m.live_updated_at ? String(m.live_updated_at).slice(0, 40) : null,
    note: String((m && m.note) || '').trim().slice(0, 500),
    updated_at: new Date().toISOString() };
}
function matchView(m, players) {
  const byId = new Map(players.map((p) => [p.id, p.name]));
  const name = (id) => byId.get(id) || '—';
  return Object.assign({}, m, {
    lineup_names: (m.lineup || []).map(name),
    bench_names: (m.bench || []).map(name),
    goals: (m.goals || []).map((g) => Object.assign({}, g,
      { name: g.player_id ? name(g.player_id) : 'Eigentor' })),
    subs: (m.subs || []).map((s) => Object.assign({}, s,
      { out_name: name(s.out_id), in_name: name(s.in_id) })) });
}
async function matchesRead(auth, team) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const [players, raw] = await Promise.all([
    approvedPlayers(team), sbGet(teamKey('matches_v1', team))]);
  const list = (raw && Array.isArray(raw.matches) ? raw.matches : [])
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { team, players: players.map((p) => ({ id: p.id, name: p.name })),
    matches: list.map((m) => matchView(m, players)),
    can_write: canWriteTeam(auth, team, 'matchday_write') };
}
async function matchSave(data, auth, team) {
  await requireWriter(auth, team, 'matchday_write');
  const players = await approvedPlayers(team);
  const key = teamKey('matches_v1', team);
  const raw = (await sbGet(key)) || {};
  raw.matches = Array.isArray(raw.matches) ? raw.matches : [];
  if (data.delete_id) {
    raw.matches = raw.matches.filter((m) => m.id !== String(data.delete_id));
  } else {
    const match = sanitizeMatch(data.match, players);
    if (!match.opponent) throw forbid('opponent required');
    const i = raw.matches.findIndex((m) => m.id === match.id);
    if (i >= 0) raw.matches[i] = match; else raw.matches.push(match);
    raw.matches = raw.matches.slice(-100);
  }
  await sbSet(key, raw);
  await audit(auth, 'match-save', team + ':' + (data.delete_id || 'save'));
  return Object.assign({ ok: true }, await matchesRead(auth, team));
}
const DEV_SKILLS = ['passen','erste_beruehrung','entscheidung','tempo_mit_ball'];
async function developmentRead(auth, team) {
  /* Periodic development / individual ratings: evaluations_view. */
  await assistantGate(auth, 'evaluations_view');
  requireTeamReader(auth, team);
  const [players, raw] = await Promise.all([
    approvedPlayers(team), sbGet(teamKey('development_v1', team))]);
  const entries = (raw && Array.isArray(raw.entries) ? raw.entries : [])
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const today = berlinTodayIso();
  const rows = players.map((p) => {
    const mine = entries.filter((e) => e.player_id === p.id);
    const last = mine[0] || null;
    const due = !last || last.date <= addDaysIso(today, -42);
    return { id: p.id, name: p.name, login: p.login, due,
      last: last ? { date: last.date, scores: last.scores, note: last.note,
        next_step: last.next_step } : null,
      history: mine.slice(0, 6).map((e) => ({ date: e.date,
        scores: e.scores, note: e.note, next_step: e.next_step })) };
  });
  return { team, skills: DEV_SKILLS, rows,
    due_count: rows.filter((r) => r.due).length,
    can_write: canWriteTeam(auth, team, 'evaluations_write') };
}
async function developmentSave(data, auth, team) {
  await requireWriter(auth, team, 'evaluations_write');
  const players = await approvedPlayers(team);
  const player = players.find((p) => p.id === String(data.player_id || ''));
  if (!player) { const e = new Error('player not found'); e.code = 404; throw e; }
  const scores = {};
  DEV_SKILLS.forEach((k) => {
    const n = Math.round(Number(data.scores && data.scores[k]));
    if (isFinite(n) && n >= 1 && n <= 5) scores[k] = n;
  });
  if (Object.keys(scores).length !== DEV_SKILLS.length)
    throw forbid('all skills required');
  const key = teamKey('development_v1', team);
  const raw = (await sbGet(key)) || {};
  raw.entries = Array.isArray(raw.entries) ? raw.entries : [];
  raw.entries.push({ id: 'dev' + Date.now().toString(36) +
      crypto.randomBytes(3).toString('hex'),
    player_id: player.id, date: berlinTodayIso(), scores,
    note: String(data.note || '').trim().slice(0, 500),
    next_step: String(data.next_step || '').trim().slice(0, 300),
    by: String(auth.name || 'coach').slice(0, 80),
    at: new Date().toISOString() });
  raw.entries = raw.entries.slice(-2000);
  await sbSet(key, raw);
  await audit(auth, 'development-save', team + ':' + player.name);
  return Object.assign({ ok: true }, await developmentRead(auth, team));
}
/* Kid/parent own view: his fee status (only if the coach enabled
   family visibility), his team's matches, his development history.
   Identity comes from the signed session only. */
async function myClub(auth) {
  if (!auth || (auth.role !== 'kid' && auth.role !== 'parent'))
    throw forbid('forbidden');
  const team = auth.team || DEFAULT_TEAM;
  const players = await approvedPlayers(team);
  const player = players.find((p) => p.id === auth.player_id ||
    (auth.login && p.login === auth.login));
  if (!player) throw forbid('forbidden');
  const [feesRaw, matchesRaw, devRaw, f7] = await Promise.all([
    sbGet(teamKey('fees_v1', team)), sbGet(teamKey('matches_v1', team)),
    sbGet(teamKey('development_v1', team)), sbGet(teamKey('features7_v1', team))]);
  const month = thisMonth();
  let fee = null;
  if (feesRaw && feesRaw.show_to_family === true && money(feesRaw.amount) > 0) {
    const e = feesRaw.months && feesRaw.months[month]
      ? feesRaw.months[month][player.id] : null;
    fee = { month, amount: money(feesRaw.amount),
      status: e && e.status === 'paid' ? 'paid' : 'open' };
  }
  const matches = (matchesRaw && Array.isArray(matchesRaw.matches)
    ? matchesRaw.matches : [])
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 10).map((m) => matchView(m, players));
  const development = (devRaw && Array.isArray(devRaw.entries)
    ? devRaw.entries : [])
    .filter((e) => e.player_id === player.id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 6).map((e) => ({ date: e.date, scores: e.scores,
      note: e.note, next_step: e.next_step }));
  const myAbsence = absenceFor(f7, player.id, berlinTodayIso());
  return { team, is_home_team: isHomeTeam(team), player: { name: player.name }, fee, matches,
    dfb: f7 && f7.dfb ? f7.dfb : null,
    absence: myAbsence ? { kind: myAbsence.kind, from: myAbsence.from, to: myAbsence.to } : null,
    development, skills: DEV_SKILLS };
}


/* ---- Features 7 (2027-01-01, approved by Nader) ----
   1 DFB official widget ids per team, 2 matchday live state (in
   matches_v1), 3 long absences (holiday/injury), 4 trial players +
   waiting list, 5 attendance/fees export data, 6 season archive,
   7 voice session assistant (UI; reuses adaptive-session).
   One encrypted per-team key features7_v1, actions only. Assistant
   reads dfb/absences/trials/matchday; absence writes need
   attendance_write, trial writes players_write, export/archive-read
   their export flags, dfb-save and archive-create stay head-only. */
function absenceFor(f7, playerId, date) {
  const list = f7 && Array.isArray(f7.absences) ? f7.absences : [];
  return list.find((a) => a && a.player_id === playerId &&
    a.from <= date && date <= a.to) || null;
}
async function features7Raw(team) {
  const raw = await sbGet(teamKey('features7_v1', team));
  const f = raw && typeof raw === 'object' ? raw : {};
  if (!f.dfb || typeof f.dfb !== 'object') f.dfb = { spielplan_id: '', tabelle_id: '', url: '' };
  if (!Array.isArray(f.absences)) f.absences = [];
  if (!Array.isArray(f.trials)) f.trials = [];
  if (!Array.isArray(f.archives)) f.archives = [];
  return f;
}
async function features7Read(auth, team) {
  requireTeamReader(auth, team);
  await loadAssistantPermissions(auth);
  const [players, f] = await Promise.all([approvedPlayers(team), features7Raw(team)]);
  const byId = new Map(players.map((p) => [p.id, p.name]));
  const today = berlinTodayIso();
  return { team, today,
    players: players.map((p) => ({ id: p.id, name: p.name })),
    dfb: f.dfb,
    absences: f.absences.map((a) => Object.assign({}, a,
      { name: byId.get(a.player_id) || '—', active: a.from <= today && today <= a.to })),
    trials: f.trials,
    archives: f.archives.map((a) => ({ id: a.id, label: a.label,
      created_at: a.created_at, players: (a.rows || []).length,
      totals: a.totals || null })),
    /* Writes here are split: absences = attendance_write, trials =
       players_write, dfb widget stays head-coach-only. */
    can_write: canWriteTeam(auth, team) || permSync(auth, 'attendance_write') ||
      permSync(auth, 'players_write') };
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function dfbId(v) {
  const t = String(v || '').trim();
  const m = t.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0].toLowerCase() : '';
}
async function dfbSave(data, auth, team) {
  /* No fitting assistant flag for the DFB widget ids: head-only. */
  requireHeadCoach(auth, team);
  const f = await features7Raw(team);
  f.dfb = { spielplan_id: dfbId(data.spielplan_id),
    tabelle_id: dfbId(data.tabelle_id),
    url: /^https:\/\/(www\.)?fussball\.de\//.test(String(data.url || '').trim())
      ? String(data.url).trim().slice(0, 300) : '' };
  f.updated_at = new Date().toISOString();
  await sbSet(teamKey('features7_v1', team), f);
  await audit(auth, 'dfb-widget-save', team);
  return Object.assign({ ok: true }, await features7Read(auth, team));
}
async function absenceSave(data, auth, team) {
  await requireWriter(auth, team, 'attendance_write');
  const f = await features7Raw(team);
  if (data.delete_id) {
    f.absences = f.absences.filter((a) => a.id !== String(data.delete_id));
  } else {
    const players = await approvedPlayers(team);
    const player = players.find((p) => p.id === String(data.player_id || ''));
    if (!player) { const e = new Error('player not found'); e.code = 404; throw e; }
    if (!isIsoDate(data.from) || !isIsoDate(data.to) || data.to < data.from ||
        data.to > addDaysIso(berlinTodayIso(), 730)) throw forbid('bad dates');
    f.absences.push({ id: 'abs' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      player_id: player.id, from: data.from, to: data.to,
      kind: ['urlaub','verletzung','sonstiges'].includes(data.kind) ? data.kind : 'sonstiges',
      note: String(data.note || '').trim().slice(0, 200),
      created_at: new Date().toISOString() });
    f.absences = f.absences.slice(-300);
  }
  await sbSet(teamKey('features7_v1', team), f);
  await audit(auth, 'absence-save', team);
  return Object.assign({ ok: true }, await features7Read(auth, team));
}
async function trialSave(data, auth, team) {
  await requireWriter(auth, team, 'players_write');
  const f = await features7Raw(team);
  if (data.delete_id) {
    f.trials = f.trials.filter((t) => t.id !== String(data.delete_id));
  } else if (data.convert_id) {
    const t = f.trials.find((x) => x.id === String(data.convert_id));
    if (!t) { const e = new Error('trial not found'); e.code = 404; throw e; }
    const ageGroup = await teamAgeGroup(team);
    const player = await withPlayerLock(async () => {
      const reg = await loadPlayerRegistry();
      const p = addPlayer(reg, t.name, team, ageGroup);
      p.status = 'approved';
      await sbSet('club_players_v1', reg);
      return p;
    });
    f.trials = f.trials.filter((x) => x.id !== t.id);
    await sbSet(teamKey('features7_v1', team), f);
    await audit(auth, 'trial-convert', team + ':' + player.login);
    return Object.assign({ ok: true, converted: { name: player.name, login: player.login } },
      await features7Read(auth, team));
  } else {
    const name = String(data.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) throw forbid('name required');
    const until = isIsoDate(data.until) ? data.until
      : addDaysIso(berlinTodayIso(), 14);
    f.trials.push({ id: 'tri' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      name, status: data.status === 'warteliste' ? 'warteliste' : 'probe',
      from: berlinTodayIso(), until,
      note: String(data.note || '').trim().slice(0, 200),
      created_at: new Date().toISOString() });
    f.trials = f.trials.slice(-100);
  }
  await sbSet(teamKey('features7_v1', team), f);
  await audit(auth, 'trial-save', team);
  return Object.assign({ ok: true }, await features7Read(auth, team));
}
async function exportData(auth, team, monthIn) {
  /* Export contains the fees view, so an assistant needs both flags. */
  await assistantGate(auth, 'export', 'fees_view');
  requireTeamReader(auth, team);
  const today = berlinTodayIso();
  const from = addDaysIso(today, -180);
  const [players, sessions, rsvps, register, f7, fees] = await Promise.all([
    approvedPlayers(team), teamSessions(team, from, today),
    teamRsvpRows(team, from, today),
    sbGet(teamKey('attendance_register_v1', team)),
    features7Raw(team), feesRead(auth, team, monthIn)]);
  if (rsvps === null) throw forbid('rsvps not enabled for team');
  const past = sessions.filter((s) => !s.cancelled && s.date <= today);
  const latest = latestRsvpMap(rsvps, players);
  const attendance = players.map((p) => {
    const a = actualRate(past, latest, register, p.id, f7);
    return { name: p.name, login: p.login, counted: a.counted,
      present: a.present, rate: a.rate };
  });
  return { team, generated_at: new Date().toISOString(), from, to: today,
    sessions: past.length, attendance, fees };
}
async function archiveCreate(data, auth, team) {
  /* Head-only even with export: create can reset register/matches/
     development (data.reset), which no flag should unlock. */
  requireHeadCoach(auth, team);
  const label = String(data.label || '').trim().slice(0, 60) ||
    ('Saison ' + berlinTodayIso().slice(0, 4));
  const [exp, matchesRaw, devRaw, f] = await Promise.all([
    exportData(auth, team, data.month), sbGet(teamKey('matches_v1', team)),
    sbGet(teamKey('development_v1', team)), features7Raw(team)]);
  const matches = matchesRaw && Array.isArray(matchesRaw.matches) ? matchesRaw.matches : [];
  const dev = devRaw && Array.isArray(devRaw.entries) ? devRaw.entries : [];
  const rows = exp.attendance.map((a) => {
    const fee = (exp.fees.rows || []).find((r) => r.login === a.login) || {};
    return Object.assign({}, a, { fee_status: fee.status || null });
  });
  const archive = { id: 'arc' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
    label, created_at: new Date().toISOString(), rows,
    totals: { players: rows.length, sessions: exp.sessions,
      matches: matches.length,
      wins: matches.filter((m) => m.score_us > m.score_them).length,
      draws: matches.filter((m) => m.score_us === m.score_them).length,
      losses: matches.filter((m) => m.score_us < m.score_them).length,
      goals_for: matches.reduce((s, m) => s + (m.score_us || 0), 0),
      goals_against: matches.reduce((s, m) => s + (m.score_them || 0), 0),
      development_entries: dev.length,
      fees_received: exp.fees.totals.received,
      fees_outstanding: exp.fees.totals.outstanding },
    matches: matches.slice(-100), development: dev.slice(-500) };
  f.archives.push(archive);
  f.archives = f.archives.slice(-20);
  await sbSet(teamKey('features7_v1', team), f);
  await audit(auth, 'season-archive', team + ':' + label);
  if (data.reset === true && data.confirm === 'RESET') {
    await Promise.all([
      sbSet(teamKey('attendance_register_v1', team), { sessions: {} }),
      sbSet(teamKey('matches_v1', team), { matches: [] }),
      sbSet(teamKey('development_v1', team), { entries: [] })]);
    await audit(auth, 'season-reset', team + ':' + label);
  }
  return Object.assign({ ok: true, archive_id: archive.id,
    reset: data.reset === true && data.confirm === 'RESET' },
    await features7Read(auth, team));
}
async function archiveRead(auth, team, id) {
  /* Archive rows carry fee status + development entries. */
  await assistantGate(auth, 'export', 'fees_view', 'evaluations_view');
  requireTeamReader(auth, team);
  const f = await features7Raw(team);
  const a = f.archives.find((x) => x.id === String(id || ''));
  if (!a) { const e = new Error('archive not found'); e.code = 404; throw e; }
  return { archive: a };
}
async function matchdaySave(data, auth, team) {
  await requireWriter(auth, team, 'matchday_write');
  const players = await approvedPlayers(team);
  const key = teamKey('matches_v1', team);
  const raw = (await sbGet(key)) || {};
  raw.matches = Array.isArray(raw.matches) ? raw.matches : [];
  let match = raw.matches.find((m) => m.id === String(data.match_id || ''));
  if (!match) {
    match = sanitizeMatch({ date: berlinTodayIso(),
      opponent: data.opponent || 'Gegner', home: data.home !== false }, players);
    raw.matches.push(match);
  }
  const ids = new Set(players.map((p) => p.id));
  const minute = Math.max(0, Math.min(130, Math.round(Number(data.minute) || match.clock_minute || 0)));
  if (data.event === 'goal_us' || data.event === 'goal_them') {
    if (data.event === 'goal_us') match.score_us = Math.min(99, (match.score_us || 0) + 1);
    else match.score_them = Math.min(99, (match.score_them || 0) + 1);
    match.goals = Array.isArray(match.goals) ? match.goals : [];
    match.goals.push({ player_id: ids.has(String(data.player_id || '')) ? String(data.player_id) : null,
      minute, own: data.event === 'goal_them' && !data.player_id });
  } else if (data.event === 'sub') {
    if (!ids.has(String(data.out_id || '')) || !ids.has(String(data.in_id || '')))
      throw forbid('bad sub');
    match.subs = Array.isArray(match.subs) ? match.subs : [];
    match.subs.push({ out_id: String(data.out_id), in_id: String(data.in_id), minute });
    match.lineup = (match.lineup || []).filter((id) => id !== String(data.out_id));
    if (!match.lineup.includes(String(data.in_id))) match.lineup.push(String(data.in_id));
    match.bench = (match.bench || []).filter((id) => id !== String(data.in_id));
    if (!match.bench.includes(String(data.out_id))) match.bench.push(String(data.out_id));
  } else if (data.event === 'lineup') {
    const pick = (arr) => [...new Set((Array.isArray(arr) ? arr : [])
      .map(String).filter((id) => ids.has(id)))].slice(0, 16);
    match.lineup = pick(data.lineup); match.bench = pick(data.bench);
    if (data.opponent) match.opponent = String(data.opponent).trim().slice(0, 80);
    if (data.formation !== undefined) match.formation = String(data.formation || '').slice(0, 30);
  }
  if (['geplant','live','halbzeit','beendet'].includes(data.status)) match.status = data.status;
  match.clock_minute = minute;
  match.live_updated_at = new Date().toISOString();
  match.updated_at = match.live_updated_at;
  raw.matches = raw.matches.slice(-100);
  await sbSet(key, raw);
  await audit(auth, 'matchday', team + ':' + (data.event || data.status || 'save'));
  return Object.assign({ ok: true, match: matchView(match, players) },
    await matchesRead(auth, team));
}

/* ---- Subscribable calendar (#7) + assistant permission admin ----
   Calendar: every signed-in coach/assistant (own team), player (own
   team) and parent (child's team only) can hold ONE private feed
   token for exactly that team. Only the SHA-256 hash is stored
   (encrypted club_calendar_tokens_v1), so the token/link is shown
   once at create/rotate; status can never re-show it, rotate is the
   way to get a fresh link, revoke/rotate kill the old one at once.
   GET /api/calendar?token=... (api/calendar.js) answers text/calendar
   with the team's upcoming trainings + matches, Europe/Berlin times
   (VTIMEZONE + TZID), cancellations as STATUS:CANCELLED, and no
   player names (free-text titles/places are scrubbed against the
   roster). Invalid/revoked/orphaned tokens all get the same plain
   404; the subject account is revalidated on every fetch, so a
   deactivated/moved account's feed dies with it. */
const CALENDAR_TOKEN_KEY = 'club_calendar_tokens_v1';
let calendarQueue = Promise.resolve();
function withCalendarLock(fn) {
  const run = calendarQueue.then(fn, fn);
  calendarQueue = run.then(() => {}, () => {});
  return run;
}
function calendarTokenHash(token) {
  return crypto.createHash('sha256')
    .update('calendar-token-v1:' + String(token || '')).digest('hex');
}
function calendarSubject(auth) {
  if (!auth || isPreview(auth)) return null;
  if (auth.role === 'coach') {
    if (isNader(auth)) return { kind: 'coach', name: 'Nader Alsrraj', team: DEFAULT_TEAM };
    if (!auth.name || auth.name === 'Trainer') return null;
    return { kind: 'coach', name: auth.name, team: auth.team || DEFAULT_TEAM };
  }
  if (auth.role === 'assistant_coach') {
    if (!auth.name || auth.name === 'Trainer') return null;
    return { kind: 'assistant', name: auth.name, team: auth.team || DEFAULT_TEAM };
  }
  if (auth.role === 'kid') {
    if (!auth.player_id && !auth.login && !auth.name) return null;
    return { kind: 'kid', player_id: auth.player_id || null,
      login: auth.login || null, name: auth.name || null,
      team: auth.team || DEFAULT_TEAM };
  }
  if (auth.role === 'parent') {
    if (!auth.parent_id) return null;
    return { kind: 'parent', parent_id: auth.parent_id, team: auth.team || '' };
  }
  return null;
}
function calendarSubjectKey(x) {
  return x.kind + ':' + (x.name && x.kind !== 'kid' ? x.name
    : (x.player_id || x.parent_id || x.login || x.name || '')) + ':' + x.team;
}
async function loadCalendarTokens() {
  const raw = await sbGet(CALENDAR_TOKEN_KEY);
  const list = raw && Array.isArray(raw.tokens) ? raw.tokens : [];
  return list.filter((t) => t && t.hash && t.team && t.kind);
}
async function saveCalendarTokens(list) {
  const cutoff = Date.now() - 90 * 24 * 3600 * 1000;
  const kept = list.filter((t) => !t.revoked_at ||
    Date.parse(t.revoked_at) > cutoff).slice(-1000);
  await sbSet(CALENDAR_TOKEN_KEY, { tokens: kept });
}
function activeCalendarToken(list, subject) {
  const key = calendarSubjectKey(subject);
  return list.find((t) => !t.revoked_at &&
    calendarSubjectKey(t) === key) || null;
}
async function calendarTokenAction(action, auth, data) {
  const subject = calendarSubject(auth);
  if (!subject) throw forbid('forbidden');
  if (data && data.team && String(data.team) !== subject.team)
    throw forbid('team forbidden');
  return withCalendarLock(async () => {
    const list = await loadCalendarTokens();
    const active = activeCalendarToken(list, subject);
    if (action === 'calendar-token-status') {
      return { ok: true, exists: !!active, team: subject.team,
        created_at: active ? active.created_at : null,
        last_used_at: active ? active.last_used_at || null : null };
    }
    if (action === 'calendar-token-revoke') {
      if (active) {
        active.revoked_at = new Date().toISOString();
        await saveCalendarTokens(list);
        await audit(auth, 'calendar-token-revoke', subject.team + ':' + subject.kind);
      }
      return { ok: true, exists: false, revoked: !!active, team: subject.team };
    }
    /* create is idempotent, rotate always replaces. */
    if (action === 'calendar-token-create' && active) {
      return { ok: true, exists: true, created: false, token: null,
        url_path: null, team: subject.team, created_at: active.created_at };
    }
    if (active) active.revoked_at = new Date().toISOString();
    const token = crypto.randomBytes(32).toString('base64url');
    const rec = { id: 'cal' + Date.now().toString(36) +
        crypto.randomBytes(3).toString('hex'),
      hash: calendarTokenHash(token), kind: subject.kind, team: subject.team,
      name: subject.name || null, player_id: subject.player_id || null,
      login: subject.login || null, parent_id: subject.parent_id || null,
      created_at: new Date().toISOString(), last_used_at: null,
      revoked_at: null };
    list.push(rec);
    await saveCalendarTokens(list);
    await audit(auth, action === 'calendar-token-rotate'
      ? 'calendar-token-rotate' : 'calendar-token-create',
      subject.team + ':' + subject.kind);
    return { ok: true, exists: true, created: true,
      rotated: action === 'calendar-token-rotate',
      token, url_path: '/api/calendar?token=' + token,
      team: subject.team, created_at: rec.created_at };
  });
}
async function calendarSubjectAlive(rec) {
  const teams = await clubTeams();
  const row = teams.find((t) => t.slug === rec.team);
  if (!row || row.active === false) return false;
  if (rec.kind === 'coach' || rec.kind === 'assistant') {
    if (rec.kind === 'coach' && rec.name === 'Nader Alsrraj' &&
        rec.team === DEFAULT_TEAM) return true;
    const coaches = (await sbGet('club_coaches_v1')) || {};
    const acc = coaches[rec.name];
    return !!(acc && acc.active !== false && acc.team === rec.team &&
      acc.role === (rec.kind === 'coach' ? 'head_coach' : 'assistant_coach'));
  }
  if (rec.kind === 'kid') {
    const reg = await loadPlayerRegistry();
    const player = reg.players.find((x) =>
      (rec.player_id && x.id === rec.player_id) ||
      (!rec.player_id && rec.login && x.login === rec.login) ||
      (!rec.player_id && !rec.login && rec.name && x.name === rec.name &&
        x.team === rec.team));
    return !!(player && player.active !== false && !isPending(player) &&
      player.team === rec.team && !playerIsYoung(player, teams));
  }
  if (rec.kind === 'parent') {
    const [preg, reg] = await Promise.all(
      [loadParentRegistry(), loadPlayerRegistry()]);
    const parent = preg.parents.find((x) => x.id === rec.parent_id);
    if (!parent || parent.status !== 'approved' || parent.active === false ||
        parent.team !== rec.team) return false;
    const player = reg.players.find((x) => x.id === parent.player_id);
    return !!(player && player.active !== false && !isPending(player) &&
      player.team === rec.team && playerIsYoung(player, teams));
  }
  return false;
}
function icsEscape(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;')
    .replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function icsFold(line) {
  /* RFC 5545: fold at 75 octets, never inside a UTF-8 sequence. */
  const out = [];
  let cur = '';
  for (const ch of String(line)) {
    if (Buffer.byteLength(cur + ch, 'utf8') > 74 && cur) {
      out.push(cur); cur = ' ' + ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}
function parseTimeRange(text) {
  const t = String(text || '');
  const valid = (h, m) => h >= 0 && h <= 23 && m >= 0 && m <= 59;
  let m = t.match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
  if (m && valid(+m[1], +m[2]) && valid(+m[3], +m[4])) {
    const start = (+m[1]) * 60 + (+m[2]), end = (+m[3]) * 60 + (+m[4]);
    return { start, end: end > start ? end : start + 90 };
  }
  m = t.match(/(\d{1,2}):(\d{2})/);
  if (m && valid(+m[1], +m[2])) {
    const start = (+m[1]) * 60 + (+m[2]);
    return { start, end: start + 90 };
  }
  return null;
}
function icsDateTime(date, minutes) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + Math.floor(minutes / 1440));
  const mins = ((minutes % 1440) + 1440) % 1440;
  const pad = (n) => String(n).padStart(2, '0');
  return d.toISOString().slice(0, 10).replace(/-/g, '') + 'T' +
    pad(Math.floor(mins / 60)) + pad(mins % 60) + '00';
}
const ICS_VTIMEZONE = ['BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200',
  'TZNAME:CEST', 'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100',
  'TZNAME:CET', 'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
function buildIcs(teamName, events, nowMs) {
  const stamp = new Date(nowMs || Date.now()).toISOString()
    .replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0',
    'PRODID:-//HafenCity//Team Calendar//DE', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsEscape(teamName || 'Team'),
    'X-WR-TIMEZONE:Europe/Berlin'].concat(ICS_VTIMEZONE);
  for (const ev of events.slice(0, 300)) {
    lines.push('BEGIN:VEVENT', 'UID:' + ev.uid, 'DTSTAMP:' + stamp);
    if (ev.time) {
      lines.push('DTSTART;TZID=Europe/Berlin:' + icsDateTime(ev.date, ev.time.start),
        'DTEND;TZID=Europe/Berlin:' + icsDateTime(ev.date, ev.time.end));
    } else {
      lines.push('DTSTART;VALUE=DATE:' + ev.date.replace(/-/g, ''),
        'DTEND;VALUE=DATE:' + addDaysIso(ev.date, 1).replace(/-/g, ''));
    }
    lines.push('SUMMARY:' + icsEscape(ev.summary));
    if (ev.location) lines.push('LOCATION:' + icsEscape(ev.location));
    if (ev.description) lines.push('DESCRIPTION:' + icsEscape(ev.description));
    if (ev.cancelled) lines.push('STATUS:CANCELLED');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
async function buildCalendarIcs(rec) {
  const team = rec.team;
  const today = berlinTodayIso();
  const to = addDaysIso(today, 180);
  const staff = rec.kind === 'coach' || rec.kind === 'assistant';
  const [sessions, eventsRaw, matchesRaw, teams, players] = await Promise.all([
    teamSessions(team, today, to),
    sbGet(teamKey('u12_events', team)),
    sbGet(teamKey('matches_v1', team)),
    clubTeams(),
    approvedPlayers(team).catch(() => [])
  ]);
  const teamRow = teams.find((t) => t.slug === team) || {};
  /* No player names in the feed: any free text containing a roster
     name (full or first name) falls back to a generic label. */
  const nameWords = new Set();
  players.forEach((p) => String(p.name || '').split(/\s+/)
    .forEach((w) => { if (w.length >= 3) nameWords.add(w.toLowerCase()); }));
  const scrub = (text, fallback) => {
    const t = String(text || '').trim().slice(0, 160);
    if (!t) return fallback || '';
    const words = t.toLowerCase().split(/[^\p{L}\p{M}]+/u);
    return words.some((w) => nameWords.has(w)) ? (fallback || '') : t;
  };
  const events = [];
  sessions.forEach((s) => events.push({
    uid: 'training-' + team + '-' + s.date + '@hafencity-u12',
    date: s.date, time: parseTimeRange(s.time),
    summary: (s.cancelled ? 'Abgesagt: ' : '') + scrub(s.title, 'Training'),
    location: scrub(s.place, ''),
    description: s.cancelled ? 'Training fällt aus.' : '',
    cancelled: !!s.cancelled }));
  const seenMatch = [];
  mergeEvents([], eventsRaw)
    .filter((e) => !e.deleted && e.date >= today && e.date <= to &&
      (staff || e.visible))
    .forEach((e) => {
      seenMatch.push({ date: e.date, title: String(e.title || '').toLowerCase() });
      events.push({
        uid: 'event-' + team + '-' + String(e.id).replace(/[^a-z0-9-]/gi, '-') +
          '@hafencity-u12',
        date: e.date, time: parseTimeRange(e.time),
        summary: scrub(e.title, e.type === 'tournament' ? 'Turnier' : 'Spiel'),
        location: scrub(e.place, ''), description: '', cancelled: false });
    });
  const rawMatches = matchesRaw && Array.isArray(matchesRaw.matches)
    ? matchesRaw.matches : [];
  rawMatches
    .filter((m) => m && isIsoDate(m.date) && m.date >= today && m.date <= to &&
      m.status !== 'beendet')
    .forEach((m) => {
      const opp = String(m.opponent || '').trim().toLowerCase();
      const dup = opp && seenMatch.some((x) => x.date === m.date &&
        (x.title.includes(opp) || opp.includes(x.title)));
      if (dup) return;
      const cleanOpp = scrub(m.opponent, '');
      events.push({
        uid: 'match-' + team + '-' +
          String(m.id || m.date).replace(/[^a-z0-9-]/gi, '-') + '@hafencity-u12',
        date: m.date, time: parseTimeRange(m.time || ''),
        summary: cleanOpp
          ? (m.home === false ? 'Auswärtsspiel bei ' : 'Heimspiel gegen ') + cleanOpp
          : 'Spiel',
        location: scrub(m.place, ''), description: '', cancelled: false });
    });
  events.sort((a, b) => a.date.localeCompare(b.date) ||
    ((a.time ? a.time.start : -1) - (b.time ? b.time.start : -1)));
  return buildIcs(teamRow.name || team, events);
}
async function handleCalendarGet(req, res) {
  try {
    if (!SB_KEY || !secret()) return json(res, 503, { error: 'store not configured' });
    if (req.method !== 'GET') return json(res, 405, { error: 'method' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown';
    if (rateLimited(ip, 'calendar', 180)) return json(res, 429, { error: 'rate' });
    const url = new URL(req.url || '/', 'http://localhost');
    const token = String(url.searchParams.get('token') || '');
    const notFound = () => {
      if (rateLimited(ip, 'calendar-bad', 30))
        return json(res, 429, { error: 'rate' });
      return json(res, 404, { error: 'not found' });
    };
    if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return notFound();
    const hash = calendarTokenHash(token);
    const list = await loadCalendarTokens();
    const rec = list.find((t) => !t.revoked_at && t.hash === hash) || null;
    if (!rec) return notFound();
    if (!(await calendarSubjectAlive(rec))) return notFound();
    const ics = await buildCalendarIcs(rec);
    /* last_used_at at most hourly, so polling stays a pure read. */
    if (!rec.last_used_at || Date.now() - Date.parse(rec.last_used_at) > 3600000) {
      rec.last_used_at = new Date().toISOString();
      saveCalendarTokens(list).catch(() => {});
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline; filename="team.ics"');
    res.end(ics);
  } catch (e) {
    return json(res, e.code || 500, { error: e.code ? e.message : 'server' });
  }
}

/* Assistant permission admin: the head coach of the SAME team only.
   A standalone club admin, another team's head coach, an assistant
   (incl. for himself) and owner preview all get a plain 403. */
function requirePermissionAdmin(auth, data) {
  if (!auth || auth.role !== 'coach' || isPreview(auth))
    throw forbid('head coach only');
  const team = auth.team || DEFAULT_TEAM;
  if (data && data.team && String(data.team) !== team)
    throw forbid('team forbidden');
  return team;
}
async function assistantPermissionsList(auth, data) {
  const team = requirePermissionAdmin(auth, data);
  const coaches = (await sbGet('club_coaches_v1')) || {};
  const assistants = Object.entries(coaches)
    .filter(([, a]) => a && a.role === 'assistant_coach' && a.team === team)
    .map(([name, a]) => ({ name, team, active: a.active !== false,
      created_at: a.created_at || null,
      permissions: effectivePermissions(a.permissions) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, team, permission_flags: ASSISTANT_PERMISSIONS.slice(),
    assistants };
}
async function assistantPermissionsSet(auth, data) {
  const team = requirePermissionAdmin(auth, data);
  const name = String((data && data.name) || '').trim();
  const patch = data && data.permissions;
  if (!name || !patch || typeof patch !== 'object' || Array.isArray(patch))
    throw forbid('bad permissions');
  for (const [k, v] of Object.entries(patch)) {
    if (!ASSISTANT_PERMISSIONS.includes(k) || typeof v !== 'boolean') {
      const e = new Error('bad permissions'); e.code = 400; throw e;
    }
  }
  const coaches = (await sbGet('club_coaches_v1')) || {};
  const acc = coaches[name];
  if (!acc || acc.role !== 'assistant_coach' || acc.team !== team) {
    const e = new Error('assistant not found'); e.code = 404; throw e;
  }
  acc.permissions = normalizePermissions(
    Object.assign({}, acc.permissions || {}, patch));
  acc.permissions_updated_at = new Date().toISOString();
  acc.permissions_updated_by = String(auth.name || 'coach').slice(0, 80);
  await sbSet('club_coaches_v1', coaches);
  const effective = effectivePermissions(acc.permissions);
  await audit(auth, 'assistant-permissions-set', team + ':' + name + ':' +
    ASSISTANT_PERMISSIONS.filter((f) => effective[f]).join(','));
  return { ok: true, name, team, permissions: effective };
}

module.exports = async (req, res) => {
  try {
    if (!SB_KEY || !secret()) return json(res, 503, { error: 'store not configured' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 2400000) return json(res, 413, { error: 'too big' }); }
    const data = JSON.parse(body || '{}');
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown';
    let auth = verify(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    /* A pending-signup status token is never a session: as an auth
       header it counts as anonymous everywhere. */
    if (auth && (auth.role === 'pending' || auth.role === 'pending_parent')) auth = null;
    auth = await revalidateAuth(auth);
    maybeRenewSession(res, auth);
    if (isPreview(auth) && !['get','session-meta','coach-rsvps','coach-drills','coach-game-dashboard','team-players','player-requests',
        'coach-calendar','coach-rsvp-board','coach-messages','coach-badges',
        'coach-insights','player-development','adaptive-session','season-plan',
        'fees','attendance-register','matches','development'].includes(data.action)) {
      return json(res, 403, { error: 'preview read-only' });
    }

    if (data.action === 'login' || data.action === 'register' ||
        data.action === 'kid-login' || data.action === 'kid-register') {
      if (rateLimited(ip, data.action, 20)) return json(res, 429, { error: 'rate' });
      const pin = String(data.pin || '');
      if (!/^\d{4}$/.test(pin)) return json(res, 400, { error: 'bad login' });
      let player = null;
      if (data.action === 'kid-login' || data.action === 'kid-register') {
        player = await playerByLogin(data.login);
        if (!player) return json(res, 401, { error: 'wrong pin' });
      } else {
        const name = String(data.name || '');
        if (PLAYERS.indexOf(name) < 0) return json(res, 400, { error: 'bad login' });
        const reg = await ensureU12Players();
        player = reg.players.find((x) => x.team === DEFAULT_TEAM && x.name === name && !isPending(x));
      }
      if (!player) return json(res, 401, { error: 'wrong pin' });
      /* Disabled player or disabled team: no login by name or login
         name, no registration (H2). */
      if (!isPending(player) && player.active === false) return json(res, 401, { error: 'wrong pin' });
      if (!(await teamIsActive(player.team))) return json(res, 403, { error: 'forbidden' });
      if (await teamIsYoung(player.team)) return json(res, 403, { error: 'parent_only', parent_only: true });
      if (pinLocked(player)) return json(res, 429, { error: 'locked' });
      const savePlayerLock = async (failed) => {
        const regL = await loadPlayerRegistry();
        const rec = regL.players.find((x) => x.id === player.id);
        if (!rec) return;
        if (failed) { pinFail(rec); await sbSet('club_players_v1', regL); }
        else if (pinOk(rec)) await sbSet('club_players_v1', regL);
      };
      /* Pending self-signup: no session and no data before his own
         coach approves, even with the correct login name + PIN. The
         pending answer goes only to whoever proves the PIN. */
      if (isPending(player)) {
        if (player.pin_hash && player.pin_hash === pinHash(player.name, pin)) {
          await savePlayerLock(false);
          return json(res, 403, { error: 'pending', pending: true, name: player.name, team: player.team });
        }
        await savePlayerLock(true);
        return json(res, 401, { error: 'wrong pin' });
      }
      const accKey = teamKey('kid_accounts', player.team);
      const accounts = (await sbGet(accKey)) || {};
      const isRegister = data.action === 'register' || data.action === 'kid-register';
      if (!isRegister) {
        const acc = accountEntryFor(player, accounts);
        if (!acc || acc.pin_hash !== pinHash(player.name, pin)) {
          await savePlayerLock(true);
          return json(res, 401, { error: 'wrong pin' });
        }
        await savePlayerLock(false);
      } else {
        if (accountEntryFor(player, accounts)) return json(res, 409, { error: 'exists' });
        const regNow2 = await loadPlayerRegistry();
        accounts[newAccountKey(player, regNow2, accounts)] = { pin_hash: pinHash(player.name, pin),
          login: player.login, player_id: player.id, created_at: new Date().toISOString() };
        await sbSet(accKey, accounts);
      }
      if (player.team === DEFAULT_TEAM) {
        const accRow = await sbGetRaw('kid_accounts');
        if (accRow && !(accRow.value && accRow.value.__enc === 1)) await sbSet('kid_accounts', accounts);
      }
      /* Duplicate display name in this team: RSVPs carry the login so
         the two boys never merge in attendance. */
      const regNow = await loadPlayerRegistry();
      const dup = regNow.players.some((x) => x.team === player.team && x.name === player.name && x.id !== player.id && x.active !== false && !isPending(x));
      const tokenPayload = { role: 'kid', name: player.name, player_id: player.id,
        login: player.login, team: player.team, teams: [player.team],
        rsvp_name: dup ? player.name + ' (' + player.login + ')' : player.name,
        sv: Number(player.session_version) || 0,
        exp: Date.now() + SESSION_TTL_MS.kidParent };
      const kidAcc = accountEntryFor(player, accounts);
      return json(res, 200, { ok: true, name: player.name, login: player.login,
        player_id: player.id, team: player.team, is_home_team: isHomeTeam(player.team), lang: (kidAcc && kidAcc.lang) || null,
        token: sign(tokenPayload) });
    }
    if (data.action === 'player-logins') {
      /* Public U12 name picker enrichment: display name + login name
         only for visitors (H3: no player id, no registered flag,
         never hashes). Coach/admin keep id + registered. */
      if (rateLimited(ip, 'player-logins', 30)) return json(res, 429, { error: 'rate' });
      const reg = await ensureU12Players();
      const staff = !!(auth && (auth.role === 'coach' || auth.role === 'assistant_coach' || isClubAdmin(auth)));
      if (!staff) return json(res, 403, { error: 'coach only' });
      const accounts = (await sbGet('kid_accounts')) || {};
      return json(res, 200, { ok: true, players: reg.players
        .filter((x) => x.team === DEFAULT_TEAM && x.active !== false && !isPending(x))
        .map((x) => ({ id: x.id, name: x.name, login: x.login, registered: !!accountEntryFor(x, accounts) })) });
    }
    if (data.action === 'team-players') {
      if (!auth || (auth.role !== 'coach' && auth.role !== 'assistant_coach' && !isClubAdmin(auth)))
        return json(res, 403, { error: 'coach only' });
      const team = resolveTeam(auth, data.team);
      if (team === DEFAULT_TEAM) await ensureU12Players();
      const reg = await loadPlayerRegistry();
      const accounts = (await sbGet(teamKey('kid_accounts', team))) || {};
      return json(res, 200, { ok: true, players: reg.players
        .filter((x) => x.team === team && x.active !== false && !isPending(x))
        .map((x) => ({ id: x.id, name: x.name, login: x.login,
          registered: !!accountEntryFor(x, accounts) })) });
    }
    if (data.action === 'all-player-logins') {
      /* Owner + club admin only: login names of every team's approved
         players, grouped by team. A team coach gets a plain 403 here
         and uses team-players for his own team only. PIN hashes are
         never included for anyone. */
      if (!isClubAdmin(auth)) return json(res, 403, { error: 'forbidden' });
      await ensureU12Players();
      const reg = await loadPlayerRegistry();
      const teams = await clubTeams();
      const out = [];
      for (const t of teams) {
        const players = reg.players
          .filter((x) => x.team === t.slug && x.active !== false && !isPending(x))
          .map((x) => ({ id: x.id, name: x.name, login: x.login }))
          .sort((a, b) => a.name.localeCompare(b.name) || a.login.localeCompare(b.login));
        out.push({ slug: t.slug, name: t.name, age_group: t.age_group || '',
          active: t.active !== false, players });
      }
      return json(res, 200, { ok: true, scope: 'all', teams: out });
    }
    if (data.action === 'player-teams') {
      /* Public team picker for the player profile form: team names and
         age groups only, never players or logins of other teams. */
      if (rateLimited(ip, 'player-teams', 30)) return json(res, 429, { error: 'rate' });
      const teams = await clubTeams();
      return json(res, 200, { ok: true, teams: teams
        .filter((t) => t.active !== false)
        .map((t) => ({ slug: t.slug, name: t.name, age_group: t.age_group || '', is_home_team: isHomeTeam(t.slug),
          parent_only: !isHomeTeam(t.slug) && isYoungAge(t.age_group, t.name) })) });
    }
    if (data.action === 'player-signup') {
      /* Player creates his own profile: name + team + own PIN. Login
         name is generated server-side and saved on his phone by the
         app; the account stays pending (no session, no team data)
         until the head coach of his team approves it. */
      if (rateLimited(ip, 'player-signup', 5)) return json(res, 429, { error: 'rate' });
      if (String(data.website || '')) return json(res, 200, { ok: true, pending: true }); /* honeypot */
      const name = String(data.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const team = String(data.team || '').trim().toLowerCase();
      const pin = String(data.pin || '');
      if (name.length < 2 || !/^[\p{L}][\p{L}\p{M}'’ .-]*$/u.test(name) ||
          !/^[a-z0-9][a-z0-9-]{0,39}$/.test(team) || !/^\d{4}$/.test(pin)) {
        return json(res, 400, { error: 'bad signup' });
      }
      const teams = await clubTeams();
      const teamRow = teams.find((t) => t.slug === team && t.active !== false);
      if (!teamRow) return json(res, 400, { error: 'bad signup' });
      if (await teamIsYoung(team))
        return json(res, 403, { error: 'parent_only', parent_only: true });
      const created = await withPlayerLock(async () => {
        const reg = await loadPlayerRegistry();
        if (team === DEFAULT_TEAM) {
          for (const n of PLAYERS) {
            if (!reg.players.some((x) => x.team === DEFAULT_TEAM && x.name === n && !isPending(x))) {
              addPlayer(reg, n, DEFAULT_TEAM, 'U12');
            }
          }
        }
        prunePending(reg);
        const pendingMine = reg.players.filter((x) => x.team === team && isPending(x));
        if (pendingMine.length >= PENDING_TEAM_CAP) return null;
        const player = addPlayer(reg, name, team, teamRow.age_group || '');
        player.status = 'pending';
        player.pin_hash = pinHash(name, pin);
        player.requested_at = new Date().toISOString();
        await sbSet('club_players_v1', reg);
        return player;
      });
      if (!created) return json(res, 429, { error: 'too many pending' });
      /* The request pushes to that team's coach devices only.
         No player name in the push text. */
      queueCoachEvent('player-request', 'player-request-' + created.id,
        created.name, { team });
      await flushCoachEvents(req);
      await audit(null, 'player-signup-request', team);
      return json(res, 200, { ok: true, pending: true, name: created.name,
        login: created.login, team, team_name: teamRow.name,
        status_token: sign({ role: 'pending', player_id: created.id, login: created.login,
          team, exp: Date.now() + PENDING_TTL_MS }) });
    }
    if (data.action === 'player-status') {
      /* Own request status only: signed pending token from signup, or
         login name + PIN proof. Never a session, never team data. */
      if (rateLimited(ip, 'player-status', 20)) return json(res, 429, { error: 'rate' });
      let player = null;
      const pendingAuth = verify(String(data.status_token || ''));
      const reg = await loadPlayerRegistry();
      if (pendingAuth && pendingAuth.role === 'pending' && pendingAuth.player_id) {
        player = reg.players.find((x) => x.id === pendingAuth.player_id) || null;
        if (!player) return json(res, 200, { ok: true, status: 'gone' });
      } else {
        player = await playerByLogin(data.login);
        const pin = String(data.pin || '');
        if (!player || !/^\d{4}$/.test(pin)) return json(res, 401, { error: 'wrong pin' });
        if (pinLocked(player)) return json(res, 429, { error: 'locked' });
        let pinGood = false;
        if (isPending(player)) {
          pinGood = !!(player.pin_hash && player.pin_hash === pinHash(player.name, pin));
        } else {
          const accounts = (await sbGet(teamKey('kid_accounts', player.team))) || {};
          const acc = accountEntryFor(player, accounts);
          pinGood = !!(acc && acc.pin_hash === pinHash(player.name, pin));
        }
        const regL = await loadPlayerRegistry();
        const recL = regL.players.find((x) => x.id === player.id);
        if (recL) {
          if (!pinGood) { pinFail(recL); await sbSet('club_players_v1', regL); }
          else if (pinOk(recL)) await sbSet('club_players_v1', regL);
        }
        if (!pinGood) return json(res, 401, { error: 'wrong pin' });
      }
      if (isPending(player) &&
          Date.now() - (Date.parse(player.requested_at || player.created_at || '') || 0) > PENDING_TTL_MS) {
        await withPlayerLock(async () => {
          const reg2 = await loadPlayerRegistry();
          if (prunePending(reg2)) await sbSet('club_players_v1', reg2);
        });
        return json(res, 200, { ok: true, status: 'gone' });
      }
      const teams = await clubTeams();
      const teamRow = teams.find((t) => t.slug === player.team);
      return json(res, 200, { ok: true,
        status: isPending(player) ? 'pending' : 'approved',
        name: player.name, login: player.login, team: player.team,
        team_name: teamRow ? teamRow.name : player.team });
    }
    if (data.action === 'player-requests' || data.action === 'player-request-decide') {
      /* Only the head coach of the player's own team decides; his
         assistant may read the list. Another team's coach, a standalone
         club admin and anonymous callers get a plain 403, and the list
         never contains login names or PIN material. */
      const decide = data.action === 'player-request-decide';
      if (!auth || (auth.role !== 'coach' && auth.role !== 'assistant_coach')) {
        return json(res, 403, { error: 'coach only' });
      }
      if (decide && auth.role === 'assistant_coach' &&
          !(await hasPerm(auth, 'players_write')))
        return json(res, 403, { error: 'assistant forbidden' });
      if (!decide) {
        const team = String(data.team || auth.team || DEFAULT_TEAM);
        if (!authTeams(auth).includes(team)) return json(res, 403, { error: 'team forbidden' });
        const listed = await withPlayerLock(async () => {
          const reg = await loadPlayerRegistry();
          if (prunePending(reg)) await sbSet('club_players_v1', reg);
          const teams = await clubTeams();
          const teamRow = teams.find((t) => t.slug === team);
          return reg.players
            .filter((x) => x.team === team && isPending(x))
            .sort((a, b) => String(a.requested_at || '').localeCompare(String(b.requested_at || '')))
            .map((x) => ({ id: x.id, name: x.name, team: x.team,
              team_name: teamRow ? teamRow.name : team,
              requested_at: x.requested_at || x.created_at || null,
              duplicate: reg.players.some((y) => y.id !== x.id && y.team === team &&
                y.name === x.name && y.active !== false) }));
        });
        return json(res, 200, { ok: true, requests: listed });
      }
      const decision = String(data.decision || '');
      if (decision !== 'approve' && decision !== 'reject') {
        return json(res, 400, { error: 'bad decision' });
      }
      const outcome = await withPlayerLock(async () => {
        const reg = await loadPlayerRegistry();
        prunePending(reg);
        const player = reg.players.find((x) => x.id === String(data.id || '') && isPending(x));
        if (!player) { await sbSet('club_players_v1', reg); return { code: 404, error: 'request not found' }; }
        if (!authTeams(auth).includes(player.team)) return { code: 403, error: 'team forbidden' };
        if (decision === 'reject') {
          reg.players = reg.players.filter((x) => x.id !== player.id);
          if (!reg.reserved.includes(player.login)) reg.reserved.push(player.login);
          await sbSet('club_players_v1', reg);
          return { ok: true, rejected: true, name: player.name, team: player.team };
        }
        const accKey = teamKey('kid_accounts', player.team);
        const accounts = (await sbGet(accKey)) || {};
        accounts[newAccountKey(player, reg, accounts)] = { pin_hash: player.pin_hash,
          login: player.login, player_id: player.id,
          created_at: player.requested_at || new Date().toISOString(),
          approved_at: new Date().toISOString() };
        await sbSet(accKey, accounts);
        player.status = 'approved';
        player.active = true;
        player.approved_at = new Date().toISOString();
        delete player.pin_hash;
        await sbSet('club_players_v1', reg);
        /* Join the team roster so every coach list shows him and a
           later roster save can never deactivate him by omission. */
        const rosterKey = teamKey('team_roster', player.team);
        const rosterRaw = await sbGet(rosterKey);
        const entries = rosterRaw && Array.isArray(rosterRaw.players) ? rosterRaw.players
          : (Array.isArray(rosterRaw) ? rosterRaw : []);
        const metaById = new Map(entries.filter((e) => e && e.id).map((e) => [e.id, e]));
        const roster = reg.players
          .filter((x) => x.team === player.team && x.active !== false && !isPending(x) &&
            x.name !== 'Trainer (Test)')
          .map((x) => ({ id: x.id, name: x.name, login: x.login,
            position: String((metaById.get(x.id) || {}).position || ''),
            foot: String((metaById.get(x.id) || {}).foot || '') }));
        await sbSet(rosterKey, roster);
        return { ok: true, approved: true, name: player.name, login: player.login,
          player_id: player.id, team: player.team };
      });
      if (outcome.code) return json(res, outcome.code, { error: outcome.error });
      await audit(auth, decision === 'approve' ? 'player-request-approve' : 'player-request-reject',
        outcome.team + ':' + outcome.name);
      return json(res, 200, outcome);
    }
    if (data.action === 'parent-signup' || data.action === 'parent-login' ||
        data.action === 'parent-status' || data.action === 'parent-me' ||
        data.action === 'parent-home' ||
        data.action === 'parent-requests' || data.action === 'parent-request-decide') {
      /* U10 and below: the parent account is the only way in. It is
         linked to exactly one player, stays pending (no session, no
         data) until the head coach of that team approves, and then
         may only read that team's plan and answer that child's
         attendance. No roster, no messages, no game, no other child. */
      if (data.action === 'parent-signup') {
        if (rateLimited(ip, 'parent-signup', 5)) return json(res, 429, { error: 'rate' });
        if (String(data.website || '')) return json(res, 200, { ok: true, pending: true });
        const parentName = String(data.parent_name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const playerName = String(data.player_name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const team = String(data.team || '').trim().toLowerCase();
        const pin = String(data.pin || '');
        const nameOk = (n) => n.length >= 2 && /^[\p{L}][\p{L}\p{M}'’ .-]*$/u.test(n);
        if (!nameOk(parentName) || !nameOk(playerName) ||
            !/^[a-z0-9][a-z0-9-]{0,39}$/.test(team) || !/^\d{4}$/.test(pin)) {
          return json(res, 400, { error: 'bad signup' });
        }
        const teams = await clubTeams();
        const teamRow = teams.find((t) => t.slug === team && t.active !== false);
        if (!teamRow) return json(res, 400, { error: 'bad signup' });
        if (!isYoungAge(teamRow.age_group, teamRow.name))
          return json(res, 400, { error: 'not parent team' });
        const created = await withPlayerLock(async () => {
          const preg = await loadParentRegistry();
          prunePendingParents(preg);
          const pendingMine = preg.parents.filter((x) => x.team === team && x.status === 'pending');
          if (pendingMine.length >= 30) return null;
          const dup = preg.parents.some((x) => x.team === team && x.status !== 'rejected' &&
            x.parent_name.toLowerCase() === parentName.toLowerCase() &&
            x.player_name.toLowerCase() === playerName.toLowerCase());
          if (dup) return 'dup';
          const parent = { id: 'pa' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
            login: makeParentLogin(preg, playerName, teamRow.age_group || '', team),
            parent_name: parentName, player_name: playerName, team,
            status: 'pending', active: true,
            pin_hash: pinHash('parent:' + parentName, pin),
            requested_at: new Date().toISOString() };
          preg.parents.push(parent);
          await sbSet('club_parents_v1', preg);
          return parent;
        });
        if (created === 'dup') return json(res, 409, { error: 'exists' });
        if (!created) return json(res, 429, { error: 'too many pending' });
        queueCoachEvent('player-request', 'parent-request-' + created.id,
          created.player_name, { team });
        await flushCoachEvents(req);
        await audit(null, 'parent-signup-request', team);
        return json(res, 200, { ok: true, pending: true, login: created.login,
          player_name: created.player_name, team, team_name: teamRow.name,
          status_token: sign({ role: 'pending_parent', parent_id: created.id,
            login: created.login, team, exp: Date.now() + PENDING_TTL_MS }) });
      }
      if (data.action === 'parent-login' || data.action === 'parent-status') {
        if (rateLimited(ip, data.action, 20)) return json(res, 429, { error: 'rate' });
        let parent = null;
        const statusAuth = verify(String(data.status_token || ''));
        const preg = await loadParentRegistry();
        if (data.action === 'parent-status' && statusAuth &&
            statusAuth.role === 'pending_parent' && statusAuth.parent_id) {
          parent = preg.parents.find((x) => x.id === statusAuth.parent_id) || null;
          if (!parent) return json(res, 200, { ok: true, status: 'gone' });
        } else {
          const login = String(data.login || '').trim().toLowerCase();
          const pin = String(data.pin || '');
          parent = preg.parents.find((x) => x.login === login && x.active !== false) || null;
          if (!parent || !/^\d{4}$/.test(pin)) return json(res, 401, { error: 'wrong pin' });
          if (pinLocked(parent)) return json(res, 429, { error: 'locked' });
          const pinGood = parent.pin_hash === pinHash('parent:' + parent.parent_name, pin);
          const pregL = await loadParentRegistry();
          const recL = pregL.parents.find((x) => x.id === parent.id);
          if (recL) {
            if (!pinGood) { pinFail(recL); await sbSet('club_parents_v1', pregL); }
            else if (pinOk(recL)) await sbSet('club_parents_v1', pregL);
          }
          if (!pinGood) return json(res, 401, { error: 'wrong pin' });
        }
        if (parent.status === 'pending' &&
            Date.now() - (Date.parse(parent.requested_at || '') || 0) > PENDING_TTL_MS) {
          await withPlayerLock(async () => {
            const preg2 = await loadParentRegistry();
            if (prunePendingParents(preg2)) await sbSet('club_parents_v1', preg2);
          });
          return json(res, 200, { ok: true, status: 'gone' });
        }
        const teams = await clubTeams();
        const teamRow = teams.find((t) => t.slug === parent.team);
        if (data.action === 'parent-status') {
          return json(res, 200, { ok: true,
            status: parent.status === 'pending' ? 'pending' : 'approved',
            login: parent.login, player_name: parent.player_name,
            team: parent.team, team_name: teamRow ? teamRow.name : parent.team });
        }
        if (parent.status !== 'approved')
          return json(res, 403, { error: 'pending', pending: true });
        if (!(await teamIsActive(parent.team)) || !(await teamIsYoung(parent.team)))
          return json(res, 403, { error: 'forbidden' });
        const reg = await loadPlayerRegistry();
        const player = reg.players.find((x) => x.id === parent.player_id);
        if (!player || player.active === false || isPending(player))
          return json(res, 403, { error: 'forbidden' });
        const dup = reg.players.some((x) => x.team === player.team &&
          x.name === player.name && x.id !== player.id && x.active !== false && !isPending(x));
        return json(res, 200, { ok: true, login: parent.login,
          parent_name: parent.parent_name, player_name: player.name,
          player_id: player.id, team: parent.team,
          team_name: teamRow ? teamRow.name : parent.team,
          lang: parent.lang || null,
          token: sign({ role: 'parent', name: parent.parent_name,
            parent_id: parent.id, login: parent.login,
            player_id: player.id, player_name: player.name,
            team: parent.team, teams: [parent.team],
            rsvp_name: dup ? player.name + ' (' + player.login + ')' : player.name,
            sv: Number(parent.session_version) || 0,
            exp: Date.now() + SESSION_TTL_MS.kidParent }) });
      }
      if (data.action === 'parent-me') {
        if (!auth || auth.role !== 'parent') return json(res, 403, { error: 'parent only' });
        const teams = await clubTeams();
        const teamRow = teams.find((t) => t.slug === auth.team);
        return json(res, 200, { ok: true, parent_name: auth.name,
          player_name: auth.player_name, team: auth.team,
          team_name: teamRow ? teamRow.name : auth.team,
          age_group: teamRow ? (teamRow.age_group || '') : '' });
      }
      if (data.action === 'parent-home') {
        /* Elternbereich (v2, approved 2027-01-01): exactly one child —
           his profile, his attendance, the coach's latest evaluation,
           and his team's upcoming trainings + visible matches. The
           child and team come from the signed parent session only;
           nothing in the request can widen them. No other player, no
           roster, no messages, no game, no team statistics. */
        if (!auth || auth.role !== 'parent') return json(res, 403, { error: 'parent only' });
        const team = auth.team;
        const today = berlinTodayIso();
        const players = await approvedPlayers(team);
        const player = players.find((p) => p.id === auth.player_id);
        if (!player) return json(res, 403, { error: 'forbidden' });
        const teams = await clubTeams();
        const teamRow = teams.find((t) => t.slug === team);
        const [rosterRaw, pastSessions, futureSessions, rows, evalRaw, eventsRaw] =
          await Promise.all([
            sbGet(teamKey('team_roster', team)),
            teamSessions(team, addDaysIso(today, -180), today),
            teamSessions(team, today, addDaysIso(today, 90)),
            teamRsvpRows(team, addDaysIso(today, -180), addDaysIso(today, 90)),
            sbGet(teamKey('player_evaluations_v1', team)),
            sbGet(teamKey('u12_events', team))
          ]);
        if (rows === null) return json(res, 403, { error: 'forbidden' });
        const roster = rosterRaw && Array.isArray(rosterRaw.players) ? rosterRaw.players
          : (Array.isArray(rosterRaw) ? rosterRaw : []);
        const mine = roster.find((e) => e && (e.id === player.id || e.login === player.login));
        const latest = latestRsvpMap(rows, players);
        const past = pastSessions.filter((s) => !s.cancelled);
        const seenPast = new Set(past.map((s) => s.date));
        (rows || []).forEach((r) => {
          if (r.session_date < today && !seenPast.has(r.session_date)) {
            past.push({ date: r.session_date }); seenPast.add(r.session_date);
          }
        });
        let replied = 0, coming = 0;
        past.forEach((s) => {
          const r = latest.get(s.date + '|' + player.id);
          if (r) { replied++; if (r.status === 'zusage') coming++; }
        });
        const evals = (evalRaw && Array.isArray(evalRaw.entries) ? evalRaw.entries : [])
          .filter((e) => e && e.player_id === player.id)
          .sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
            String(a.at || '').localeCompare(String(b.at || '')));
        const lastEval = evals.length ? evals[evals.length - 1] : null;
        const myStatus = (date) => {
          const r = latest.get(date + '|' + player.id);
          return r ? r.status : null;
        };
        const trainings = futureSessions.filter((s) => !s.cancelled).map((s) => ({
          type: 'training', date: s.date, title: s.title || 'Training',
          time: s.time || '', place: s.place || '', my_status: myStatus(s.date) }));
        const matches = publicEvents(eventsRaw)
          .filter((e) => e.date >= today && e.date <= addDaysIso(today, 180))
          .map((e) => ({ type: e.type, date: e.date, title: e.title,
            time: e.time || '', place: e.place || '', my_status: myStatus(e.date) }));
        const upcoming = trainings.concat(matches)
          .sort((a, b) => a.date.localeCompare(b.date) ||
            String(a.time).localeCompare(String(b.time))).slice(0, 20);
        return json(res, 200, { ok: true,
          parent_name: auth.name,
          child: { name: player.name, login: player.login,
            team_name: teamRow ? teamRow.name : team,
            age_group: teamRow ? (teamRow.age_group || '') : '',
            position: mine ? String(mine.position || '').slice(0, 60) : '' },
          attendance: { sessions: past.length, replied, coming,
            absent: replied - coming,
            rate: replied ? Math.round(coming / replied * 100) : null,
            low_data: replied < 3 },
          evaluation: lastEval ? { date: lastEval.date,
            scores: lastEval.scores || {}, note: String(lastEval.note || '').slice(0, 500) } : null,
          upcoming });
      }
      /* Coach side: only the head coach of the child's team decides. */
      const decide = data.action === 'parent-request-decide';
      if (!auth || (auth.role !== 'coach' && auth.role !== 'assistant_coach'))
        return json(res, 403, { error: 'coach only' });
      if (decide && auth.role === 'assistant_coach' &&
          !(await hasPerm(auth, 'players_write')))
        return json(res, 403, { error: 'assistant forbidden' });
      if (!decide) {
        const team = String(data.team || auth.team || DEFAULT_TEAM);
        if (!authTeams(auth).includes(team)) return json(res, 403, { error: 'team forbidden' });
        const listed = await withPlayerLock(async () => {
          const preg = await loadParentRegistry();
          if (prunePendingParents(preg)) await sbSet('club_parents_v1', preg);
          const reg = await loadPlayerRegistry();
          return preg.parents
            .filter((x) => x.team === team && x.status === 'pending')
            .sort((a, b) => String(a.requested_at || '').localeCompare(String(b.requested_at || '')))
            .map((x) => ({ id: x.id, parent_name: x.parent_name,
              player_name: x.player_name, team: x.team,
              requested_at: x.requested_at || null,
              candidates: reg.players
                .filter((pl) => pl.team === team && pl.active !== false && !isPending(pl) &&
                  pl.name.toLowerCase() === x.player_name.toLowerCase())
                .map((pl) => ({ id: pl.id, name: pl.name, login: pl.login })) }));
        });
        return json(res, 200, { ok: true, requests: listed });
      }
      const decision = String(data.decision || '');
      if (decision !== 'approve' && decision !== 'reject')
        return json(res, 400, { error: 'bad decision' });
      const outcome = await withPlayerLock(async () => {
        const preg = await loadParentRegistry();
        prunePendingParents(preg);
        const parent = preg.parents.find((x) => x.id === String(data.id || '') &&
          x.status === 'pending');
        if (!parent) { await sbSet('club_parents_v1', preg); return { code: 404, error: 'request not found' }; }
        if (!authTeams(auth).includes(parent.team)) return { code: 403, error: 'team forbidden' };
        if (decision === 'reject') {
          preg.parents = preg.parents.filter((x) => x.id !== parent.id);
          if (!preg.reserved.includes(parent.login)) preg.reserved.push(parent.login);
          await sbSet('club_parents_v1', preg);
          return { ok: true, rejected: true, player_name: parent.player_name, team: parent.team };
        }
        const reg = await loadPlayerRegistry();
        const teams = await clubTeams();
        const teamRow = teams.find((t) => t.slug === parent.team);
        let player = null;
        if (data.player_id) {
          player = reg.players.find((x) => x.id === String(data.player_id) &&
            x.team === parent.team && x.active !== false && !isPending(x)) || null;
          if (!player) return { code: 400, error: 'bad player' };
        } else {
          const matches = reg.players.filter((x) => x.team === parent.team &&
            x.active !== false && !isPending(x) &&
            x.name.toLowerCase() === parent.player_name.toLowerCase());
          if (matches.length > 1) return { code: 409, error: 'choose player',
            candidates: matches.map((x) => ({ id: x.id, name: x.name, login: x.login })) };
          player = matches[0] || null;
        }
        if (!player) {
          player = addPlayer(reg, parent.player_name, parent.team,
            teamRow ? (teamRow.age_group || '') : '');
          player.status = 'approved';
          player.parent_only = true;
          player.approved_at = new Date().toISOString();
        }
        parent.status = 'approved';
        parent.player_id = player.id;
        parent.player_name = player.name;
        parent.approved_at = new Date().toISOString();
        await sbSet('club_players_v1', reg);
        await sbSet('club_parents_v1', preg);
        const rosterKey = teamKey('team_roster', parent.team);
        const rosterRaw = await sbGet(rosterKey);
        const entries = rosterRaw && Array.isArray(rosterRaw.players) ? rosterRaw.players
          : (Array.isArray(rosterRaw) ? rosterRaw : []);
        if (!entries.some((e) => e && e.id === player.id)) {
          entries.push({ id: player.id, name: player.name, login: player.login,
            position: '', foot: '' });
          await sbSet(rosterKey, { players: entries });
        }
        return { ok: true, approved: true, player_name: player.name,
          player_id: player.id, team: parent.team };
      });
      if (outcome.code) return json(res, outcome.code, outcome);
      await audit(auth, decision === 'approve' ? 'parent-request-approve' : 'parent-request-reject',
        outcome.team + ':' + outcome.player_name);
      return json(res, 200, outcome);
    }
    if (data.action === 'player-home') {
      /* Spielerbereich (>U10, 2027-01-01): the player sees exactly
         himself — his profile, his attendance, his coach's latest
         evaluation, and his team's upcoming trainings + visible
         matches/tournaments. Player and team come from the signed
         kid session only; nothing in the request can widen them
         (same logic as parent-home, for the player himself).
         Spiel klug is visible to Nader's team only. */
      if (!auth || auth.role !== 'kid') return json(res, 403, { error: 'kid only' });
      const team = auth.team || DEFAULT_TEAM;
      const today = berlinTodayIso();
      const players = await approvedPlayers(team);
      const player = players.find((p) => p.id === auth.player_id ||
        (auth.login && p.login === auth.login));
      if (!player) return json(res, 403, { error: 'forbidden' });
      const teams = await clubTeams();
      const teamRow = teams.find((t) => t.slug === team);
      const [rosterRaw, pastSessions, futureSessions, rows, evalRaw, eventsRaw, coachesRaw] =
        await Promise.all([
          sbGet(teamKey('team_roster', team)),
          teamSessions(team, addDaysIso(today, -180), today),
          teamSessions(team, today, addDaysIso(today, 90)),
          teamRsvpRows(team, addDaysIso(today, -180), addDaysIso(today, 90)),
          sbGet(teamKey('player_evaluations_v1', team)),
          sbGet(teamKey('u12_events', team)),
          sbGet('club_coaches_v1')
        ]);
      if (rows === null) return json(res, 403, { error: 'forbidden' });
      const roster = rosterRaw && Array.isArray(rosterRaw.players) ? rosterRaw.players
        : (Array.isArray(rosterRaw) ? rosterRaw : []);
      const mine = roster.find((e) => e && (e.id === player.id || e.login === player.login));
      const latest = latestRsvpMap(rows, players);
      const past = pastSessions.filter((s) => !s.cancelled);
      const seenPast = new Set(past.map((s) => s.date));
      (rows || []).forEach((r) => {
        if (r.session_date < today && !seenPast.has(r.session_date)) {
          past.push({ date: r.session_date }); seenPast.add(r.session_date);
        }
      });
      let replied = 0, coming = 0;
      past.forEach((s) => {
        const r = latest.get(s.date + '|' + player.id);
        if (r) { replied++; if (r.status === 'zusage') coming++; }
      });
      const evals = (evalRaw && Array.isArray(evalRaw.entries) ? evalRaw.entries : [])
        .filter((e) => e && e.player_id === player.id)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
          String(a.at || '').localeCompare(String(b.at || '')));
      const lastEval = evals.length ? evals[evals.length - 1] : null;
      const myStatus = (date) => {
        const r = latest.get(date + '|' + player.id);
        return r ? r.status : null;
      };
      const trainings = futureSessions.filter((s) => !s.cancelled).map((s) => ({
        type: 'training', date: s.date, title: s.title || 'Training',
        time: s.time || '', place: s.place || '', my_status: myStatus(s.date) }));
      const matches = publicEvents(eventsRaw)
        .filter((e) => e.date >= today && e.date <= addDaysIso(today, 180))
        .map((e) => ({ type: e.type === 'tournament' ? 'turnier' : 'spiel',
          date: e.date, title: e.title,
          time: e.time || '', place: e.place || '', my_status: myStatus(e.date) }));
      const upcoming = trainings.concat(matches)
        .sort((a, b) => a.date.localeCompare(b.date) ||
          String(a.time).localeCompare(String(b.time))).slice(0, 20);
      /* club_coaches_v1: { <name>: { team, role, active, ... } }.
         His head coach by name; Nader's own account is not in it, so
         the default team falls back to 'Nader'. */
      const coaches = coachesRaw || {};
      const headName = Object.keys(coaches).find((n) => coaches[n] &&
        coaches[n].team === team && coaches[n].role === 'head_coach' &&
        coaches[n].active !== false);
      return json(res, 200, { ok: true,
        player: { name: player.name, login: player.login, team,
          team_name: teamRow ? teamRow.name : team,
          age_group: teamRow ? (teamRow.age_group || '') : (player.age_group || ''),
          position: mine ? String(mine.position || '').slice(0, 60) : '',
          coach_name: headName || (team === DEFAULT_TEAM ? 'Nader' : '') },
        attendance: { sessions: past.length, replied, coming,
          absent: replied - coming,
          rate: replied ? Math.round(coming / replied * 100) : null,
          low_data: replied < 3 },
        evaluation: lastEval ? { date: lastEval.date,
          scores: lastEval.scores || {}, note: String(lastEval.note || '').slice(0, 500) } : null,
        upcoming,
        game: { visible: team === DEFAULT_TEAM, total: 1000 } });
    }
    if (data.action === 'coach') {
      if (rateLimited(ip, 'coach', 20)) return json(res, 429, { error: 'rate' });
      const hash = String(data.pinHash || '');
      if (!/^[a-f0-9]{64}$/.test(hash)) return json(res, 400, { error: 'bad hash' });
      const stored = await sbGet('trainer_server_pin_v1');
      if (!stored || !stored.hash) {
        /* Fail closed (C5): no trust-on-first-use claim of the owner
           account. A missing PIN record is a setup error, never an
           invitation for the first caller to become owner. */
        return json(res, 503, { error: 'owner not configured' });
      }
      if (pinLocked(stored)) return json(res, 429, { error: 'locked' });
      if (stored.hash !== hash) {
        pinFail(stored); await sbSet('trainer_server_pin_v1', stored);
        return json(res, 401, { error: 'wrong coach pin' });
      }
      if (pinOk(stored)) await sbSet('trainer_server_pin_v1', stored);
      await migrateEncrypted();
      /* Phase-1 dual-run: first coach login registers the first team in
         teams/team_members (idempotent, invisible to kids/parents). */
      try {
        const teams = await sbTable('teams?select=id,name&limit=50');
        if (!(teams || []).some((t) => t.name === '1./2. D-Jugend (U12)')) {
          const made = await sbTable('teams', { method: 'POST', prefer: 'return=representation',
            body: [{ name: '1./2. D-Jugend (U12)', age_group: 'U12', is_test: false, active: true }] });
          const teamId = made && made[0] && made[0].id;
          if (teamId) await sbTable('team_members', { method: 'POST', prefer: 'return=minimal',
            body: [{ team_id: teamId, person_name: 'Nader Alsrraj', role: 'club_admin' },
                   { team_id: teamId, person_name: 'Nader Alsrraj', role: 'head_coach' }] });
        }
      } catch (e) { /* registry must never block coach login */ }
      const pinRec = await sbGet('trainer_server_pin_v1');
      return json(res, 200, { ok: true, lang: (pinRec && pinRec.lang) || null, permissions: allPermissions(),
        token: sign({ role: 'coach', name: 'Trainer', team: DEFAULT_TEAM, teams: [DEFAULT_TEAM], roles: ['head_coach','club_admin','owner'], sv: accountSv(pinRec), exp: Date.now() + SESSION_TTL_MS.ownerAdmin }) });
    }
    if (data.action === 'coach-change') {
      if (!isNader(auth)) return json(res, 403, { error: 'forbidden' });
      const hash = String(data.pinHash || '');
      if (!/^[a-f0-9]{64}$/.test(hash)) return json(res, 400, { error: 'bad hash' });
      const prevPin = await sbGet('trainer_server_pin_v1');
      await sbSet('trainer_server_pin_v1', { hash, changed_at: new Date().toISOString(),
        lang: (prevPin && prevPin.lang) || null,
        session_version: accountSv(prevPin) + 1 });
      await audit(auth, 'owner-pin-change', null);
      return json(res, 200, { ok: true });
    }
    if (data.action === 'password-reset') {
      /* Owner forgotten-PIN reset via recovery code only. Uniform
         failure: never reveals whether a code/account exists. */
      if (rateLimited(ip, 'password-reset', 10)) return json(res, 429, { error: 'rate' });
      const fail = () => json(res, 403, { error: 'reset failed' });
      const hash = String(data.pinHash || '');
      if (String(data.account || '') !== 'owner' || !/^[a-f0-9]{64}$/.test(hash)) return fail();
      const rec = await sbGet('club_owner_recovery_v1');
      if (!rec || !rec.hash) return fail();
      if (rec.locked_until && Date.parse(rec.locked_until) > Date.now()) return fail();
      const given = recoveryHash(data.code);
      const match = given.length === rec.hash.length &&
        crypto.timingSafeEqual(Buffer.from(given), Buffer.from(rec.hash));
      if (!match) {
        rec.attempts = (Number(rec.attempts) || 0) + 1;
        if (rec.attempts >= 5) {
          rec.locked_until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
          rec.attempts = 0;
        }
        await sbSet('club_owner_recovery_v1', rec);
        await audit({ name: 'recovery', role: 'owner' }, 'owner-password-reset-failed', null);
        return fail();
      }
      const prevPin = await sbGet('trainer_server_pin_v1');
      await sbSet('trainer_server_pin_v1', { hash, changed_at: new Date().toISOString(),
        lang: (prevPin && prevPin.lang) || null,
        session_version: accountSv(prevPin) + 1 });
      const code = await issueRecoveryCode();
      await audit({ name: 'recovery', role: 'owner' }, 'owner-password-reset', null);
      return json(res, 200, { ok: true, recovery_code: code });
    }
    if (data.action === 'get') {
      const keys = Array.isArray(data.keys) ? data.keys.map(String).slice(0, 40) : [];
      if (!auth && keys.some((k) => baseKey(k) === 'team_roster') &&
          rateLimited(ip, 'team-roster', 60)) return json(res, 429, { error: 'rate' });
      const team = resolveTeam(auth, data.team);
      return json(res, 200, { rows: await handleGet(keys, auth, data.parentId ? String(data.parentId) : null, team) });
    }
    if (data.action === 'like') {
      const prefix = String(data.prefix || '');
      if (!auth) return json(res, 401, { error: 'auth' });
      const team = resolveTeam(auth, data.team);
      if (isGameKey(prefix) && (gameKeyBlocked(auth) || !isHomeTeam(team)))
        return json(res, 403, { error: 'game forbidden' });
      if (isOwnerOnlyKey(prefix) || baseKey(prefix).startsWith('club_')) return json(res, 403, { error: 'forbidden' });
      if (prefix === 'spiel_klug_score_') return json(res, 200, { rows: await sbLike(teamKey(prefix, team)) });
      if (prefix === 'spiel_klug_' && auth.role === 'coach') return json(res, 200, { rows: await sbLike(teamKey(prefix, team)) });
      return json(res, 403, { error: 'forbidden prefix' });
    }
    if (data.action === 'set') {
      const rows = Array.isArray(data.rows) ? data.rows.slice(0, 20) : [];
      await handleSet(rows, auth, data.parentId ? String(data.parentId) : null,
        resolveTeam(auth, data.team), data.adminEdit === true);
      await flushCoachEvents(req);
      return json(res, 200, { ok: true });
    }
    if (data.action === 'coach-game-dashboard') {
      return json(res, 200, { ok: true, dashboard: await coachGameDashboard(auth, resolveTeam(auth, data.team)) });
    }
    if (data.action === 'coach-game-add-drill') {
      return json(res, 200, await coachGameAddDrill(data, auth));
    }
    if (['next-drill','next-plan','my-rsvps','rsvp-insert','coach-rsvps','coach-drills',
         'coach-drill-next','coach-plan-publish'].includes(data.action)) {
      const rows = await handleTable(data, auth, ip, resolveTeam(auth, data.team), data.adminEdit === true);
      await flushCoachEvents(req);
      return json(res, 200, { ok: true, rows: rows });
    }
    if (String(data.action||'').startsWith('analyzer-')) {
      return json(res, 200, await handleAnalyzer(data, auth, req));
    }
    if (String(data.action||'').startsWith('drill-worker-')) {
      return json(res, 200, await handleDrillWorker(data, req));
    }
    if (String(data.action||'').startsWith('prompt-photo-')) {
      return json(res, 200, await handlePromptPhoto(data, auth, req));
    }
    if (data.action === 'team-bootstrap' || data.action === 'team-list') {
      if (!isClubAdmin(auth)) return json(res, 403, { error: 'forbidden' });
      let teams = await sbTable('teams?select=id,name,age_group,is_test,active&order=created_at.asc');
      if (data.action === 'team-bootstrap' && !(teams || []).some((t) => t.name === '1./2. D-Jugend (U12)')) {
        const made = await sbTable('teams', { method: 'POST', prefer: 'return=representation',
          body: [{ name: '1./2. D-Jugend (U12)', age_group: 'U12', is_test: false, active: true }] });
        const teamId = made && made[0] && made[0].id;
        if (teamId) {
          await sbTable('team_members', { method: 'POST', prefer: 'return=minimal',
            body: [{ team_id: teamId, person_name: 'Nader Alsrraj', role: 'club_admin' },
                   { team_id: teamId, person_name: 'Nader Alsrraj', role: 'head_coach' }] });
        }
        teams = await sbTable('teams?select=id,name,age_group,is_test,active&order=created_at.asc');
      }
      const members = ((await sbTable('team_members?select=team_id,person_name,role,active&order=created_at.asc')) || [])
        .filter((m) => m.role !== 'owner' && !(m.role === 'club_admin' && m.person_name === 'Nader Alsrraj'));
      return json(res, 200, { ok: true, teams: teams || [], members: members || [] });
    }
    if (data.action === 'team-invite-create' || data.action === 'team-invite-revoke') {
      if (!auth || auth.role === 'assistant_coach' || (auth.role !== 'coach' && !isClubAdmin(auth))) return json(res, 403, { error: 'coach only' });
      const invites = (await sbGet('club_invites_v1')) || [];
      if (data.action === 'team-invite-revoke') {
        const target = invites.find((i) => i.id === data.id);
        if (!target || (!isClubAdmin(auth) && !authTeams(auth).includes(target.team))) return json(res, 403, { error: 'team forbidden' });
        const next = invites.map((i) => i.id === data.id ? Object.assign({}, i, { revoked: true }) : i);
        await sbSet('club_invites_v1', next);
        await audit(auth, 'invite-revoke', target.team + ':' + target.role);
        return json(res, 200, { ok: true });
      }
      const team = resolveTeam(auth, data.team);
      const role = data.role === 'assistant_coach' ? 'assistant_coach' : 'head_coach';
      /* A head coach may invite an assistant for his own team only;
         creating another head coach needs club admin / owner (H6). */
      if (role === 'head_coach' && !isClubAdmin(auth)) {
        return json(res, 403, { error: 'head coach invite needs club admin' });
      }
      const token = crypto.randomBytes(24).toString('base64url');
      const invite = { id: 'inv' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        token_hash: crypto.createHash('sha256').update(token).digest('hex'),
        team, role, created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        used_at: null, revoked: false };
      invites.push(invite);
      await sbSet('club_invites_v1', invites.slice(-100));
      await audit(auth, 'invite-create', team + ':' + role);
      return json(res, 200, { ok: true, invite: { id: invite.id, team, role,
        expires_at: invite.expires_at }, token });
    }
    if (data.action === 'team-invite-redeem') {
      if (rateLimited(ip, 'invite', 20)) return json(res, 429, { error: 'rate' });
      const name = String(data.name || '').trim().slice(0, 80);
      const hash = String(data.pinHash || '');
      if (!name || isDangerousName(name) || !/^[a-f0-9]{64}$/.test(hash)) return json(res, 400, { error: 'bad redeem' });
      const tokenHash = crypto.createHash('sha256').update(String(data.token || '')).digest('hex');
      const invites = (await sbGet('club_invites_v1')) || [];
      const invite = invites.find((i) => i.token_hash === tokenHash && !i.used_at && !i.revoked &&
        Date.parse(i.expires_at) > Date.now());
      if (!invite) return json(res, 403, { error: 'invite invalid' });
      if (invite.role === 'club_admin') {
        const admins = (await sbGet('club_admins_v1')) || {};
        if (admins[name]) return json(res, 409, { error: 'exists' });
        admins[name] = { pin_hash: hash, active: true, created_at: new Date().toISOString() };
        await sbSet('club_admins_v1', admins);
        invite.used_at = new Date().toISOString(); invite.used_by = name;
        await sbSet('club_invites_v1', invites);
        await audit({ name, role: 'club_admin' }, 'admin-account-created', name);
        return json(res, 200, { ok: true, name, role: 'club_admin', lang: null,
          token: sign({ role: 'club_admin', name, team: null, teams: [], roles: ['club_admin'], sv: 0,
            exp: Date.now() + SESSION_TTL_MS.ownerAdmin }) });
      }
      const registry = (await sbGet('club_teams_v1')) || [];
      const teamRow = registry.find((t) => t.slug === invite.team);
      if (teamRow && teamRow.active === false) return json(res, 403, { error: 'forbidden' });
      const coaches = (await sbGet('club_coaches_v1')) || {};
      if (coaches[name]) return json(res, 409, { error: 'exists' });
      coaches[name] = { pin_hash: hash, team: invite.team, role: invite.role,
        created_at: new Date().toISOString() };
      await sbSet('club_coaches_v1', coaches);
      invite.used_at = new Date().toISOString(); invite.used_by = name;
      await sbSet('club_invites_v1', invites);
      await audit({ name, role: invite.role }, 'coach-account-created', invite.team + ':' + invite.role);
      return json(res, 200, { ok: true, name, team: invite.team, role: invite.role,
        permissions: invite.role === 'assistant_coach'
          ? effectivePermissions(null) : allPermissions(),
        team_name: teamRow ? teamRow.name : invite.team,
        token: sign({ role: invite.role === 'assistant_coach' ? 'assistant_coach' : 'coach',
          name, team: invite.team, teams: [invite.team], roles: [invite.role], sv: 0,
          exp: Date.now() + SESSION_TTL_MS.coach }) });
    }
    if (data.action === 'coach2') {
      if (rateLimited(ip, 'coach2', 20)) return json(res, 429, { error: 'rate' });
      let name = String(data.name || '').trim();
      const hash = String(data.pinHash || '');
      const coaches = (await sbGet('club_coaches_v1')) || {};
      let acc = coaches[name];
      if (!acc) {
        /* Name is not a secret, the PIN is: accept any letter case and,
           when it resolves to exactly one account whose PIN matches, a
           unique first name (e.g. "Test" for "Test Trainer Muse"). */
        const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
        const q = norm(name);
        const exact = Object.entries(coaches).filter(([n]) => norm(n) === q);
        const pool = exact.length ? exact
          : Object.entries(coaches).filter(([n, a]) =>
              norm(n).startsWith(q + ' ') && a.pin_hash === hash && a.active !== false);
        if (pool.length === 1) { name = pool[0][0]; acc = pool[0][1]; }
      }
      if (acc && pinLocked(acc)) return json(res, 429, { error: 'locked' });
      if (!acc || acc.pin_hash !== hash || acc.active === false) {
        /* The club owner is also head coach of the first team, but his
           PIN lives in trainer_server_pin_v1 (private-link login), not
           in club_coaches_v1 — so his own PIN was rejected here.
           Accept it for his name only, with the same lockout record,
           and issue the same session his private login issues. */
        const normName = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
        if ((normName === 'nader' || normName === 'nader alsrraj') &&
            /^[a-f0-9]{64}$/.test(hash)) {
          const pinRec = await sbGet('trainer_server_pin_v1');
          if (pinRec && pinRec.hash) {
            if (pinLocked(pinRec)) return json(res, 429, { error: 'locked' });
            if (pinRec.hash === hash) {
              if (pinOk(pinRec)) await sbSet('trainer_server_pin_v1', pinRec);
              const registry = (await sbGet('club_teams_v1')) || [];
              const teamRow = registry.find((t) => t.slug === DEFAULT_TEAM);
              return json(res, 200, { ok: true, name: 'Nader Alsrraj',
                team: DEFAULT_TEAM, role: 'head_coach',
                lang: pinRec.lang || null, permissions: allPermissions(),
                team_name: teamRow ? teamRow.name : '1./2. D-Jugend (U12)',
                token: sign({ role: 'coach', name: 'Trainer', team: DEFAULT_TEAM,
                  teams: [DEFAULT_TEAM], roles: ['head_coach', 'club_admin', 'owner'],
                  sv: accountSv(pinRec), exp: Date.now() + SESSION_TTL_MS.ownerAdmin }) });
            }
            pinFail(pinRec); await sbSet('trainer_server_pin_v1', pinRec);
          }
        }
        if (acc && acc.active !== false) { pinFail(acc); await sbSet('club_coaches_v1', coaches); }
        return json(res, 401, { error: 'wrong pin' });
      }
      if (pinOk(acc)) await sbSet('club_coaches_v1', coaches);
      const registry = (await sbGet('club_teams_v1')) || [];
      const teamRow = registry.find((t) => t.slug === acc.team);
      if (teamRow && teamRow.active === false) return json(res, 403, { error: 'forbidden' });
      return json(res, 200, { ok: true, name, team: acc.team, role: acc.role,
        lang: acc.lang || null,
        permissions: acc.role === 'assistant_coach'
          ? effectivePermissions(acc.permissions) : allPermissions(),
        team_name: teamRow ? teamRow.name : acc.team,
        token: sign({ role: acc.role === 'assistant_coach' ? 'assistant_coach' : 'coach',
          name, team: acc.team, teams: [acc.team], roles: [acc.role], sv: accountSv(acc),
          exp: Date.now() + SESSION_TTL_MS.coach }) });
    }

    if (data.action === 'admin2') {
      if (rateLimited(ip, 'admin2', 20)) return json(res, 429, { error: 'rate' });
      let name = String(data.name || '').trim();
      const hash = String(data.pinHash || '');
      const admins = (await sbGet('club_admins_v1')) || {};
      let acc = admins[name];
      if (!acc) {
        const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
        const q = norm(name);
        const exact = Object.entries(admins).filter(([n]) => norm(n) === q);
        const pool = exact.length ? exact
          : Object.entries(admins).filter(([n, a]) =>
              norm(n).startsWith(q + ' ') && a.pin_hash === hash && a.active !== false);
        if (pool.length === 1) { name = pool[0][0]; acc = pool[0][1]; }
      }
      if (acc && pinLocked(acc)) return json(res, 429, { error: 'locked' });
      if (!acc || acc.pin_hash !== hash || acc.active === false) {
        if (acc && acc.active !== false) { pinFail(acc); await sbSet('club_admins_v1', admins); }
        return json(res, 401, { error: 'wrong pin' });
      }
      if (pinOk(acc)) await sbSet('club_admins_v1', admins);
      return json(res, 200, { ok: true, name, role: 'club_admin', lang: acc.lang || null,
        token: sign({ role: 'club_admin', name, team: null, teams: [], roles: ['club_admin'], sv: accountSv(acc),
          exp: Date.now() + SESSION_TTL_MS.ownerAdmin }) });
    }
    /* ---- Owner (Nader only, hidden) ----
       Issued solely by his own PIN login above. Every owner action
       answers a plain 403 to coach/admin/anonymous callers, and nothing
       in coach/admin responses mentions this layer. */
    if (String(data.action || '').startsWith('owner-')) {
      /* isNader, not only isOwner: Nader's saved pre-owner session
         (coach + club_admin on the first team, uniquely his) must reach
         the preview directly from the admin tab with no hidden PIN
         re-login step. Plain club_admin and other coaches never match
         isNader, so they still get a plain 403. */
      if (!isNader(auth)) return json(res, 403, { error: 'forbidden' });
      if (data.action === 'owner-state') {
        const registry = (await sbGet('club_teams_v1')) || [];
        if (!registry.some((t) => t.slug === DEFAULT_TEAM)) registry.unshift({ slug: DEFAULT_TEAM, name: '1./2. D-Jugend (U12)', age_group: 'U12', active: true, is_test: false });
        const coachesRaw = (await sbGet('club_coaches_v1')) || {};
        const adminsRaw = (await sbGet('club_admins_v1')) || {};
        const invites = ((await sbGet('club_invites_v1')) || [])
          .map((i) => ({ id: i.id, team: i.team, role: i.role, expires_at: i.expires_at, used_at: i.used_at, used_by: i.used_by || null, revoked: !!i.revoked }));
        const signups = ((await sbGet('club_signup_requests_v1')) || [])
          .filter((r) => r.status === 'pending')
          .map((r) => ({ id: r.id, coach_name: r.coach_name, team_name: r.team_name, age_group: r.age_group, created_at: r.created_at }));
        const log = (await sbGet('club_audit_v1')) || [];
        const recovery = await sbGet('club_owner_recovery_v1');
        return json(res, 200, { ok: true, teams: registry,
          recovery: { configured: !!(recovery && recovery.hash),
            created_at: recovery ? recovery.created_at || null : null,
            locked: !!(recovery && recovery.locked_until && Date.parse(recovery.locked_until) > Date.now()) },
          coaches: Object.entries(coachesRaw).map(([name, a]) => ({ name, team: a.team, role: a.role, active: a.active !== false, created_at: a.created_at || null })),
          admins: Object.entries(adminsRaw).map(([name, a]) => ({ name, active: a.active !== false, created_at: a.created_at || null })),
          invites, signup_requests: signups,
          audit: log.slice(-200).reverse(),
          health: {
            teams: registry.length,
            teams_without_coach: registry.filter((t) => t.slug !== DEFAULT_TEAM &&
              !Object.values(coachesRaw).some((c) => c.team === t.slug && c.active !== false)).map((t) => t.slug),
            coaches: Object.keys(coachesRaw).length,
            suspended_coaches: Object.entries(coachesRaw).filter(([, a]) => a.active === false).map(([n]) => n),
            admins: Object.keys(adminsRaw).length,
            open_invites: invites.filter((i) => !i.used_at && !i.revoked && Date.parse(i.expires_at) > Date.now()).length,
            pending_signups: signups.length,
            audit_entries: log.length } });
      }
      if (data.action === 'owner-coach-preview') {
        const name = String(data.name || '').trim();
        const coaches = (await sbGet('club_coaches_v1')) || {};
        const acc = coaches[name];
        if (!acc) return json(res, 404, { error: 'coach not found' });
        if (acc.active === false) return json(res, 403, { error: 'forbidden' });
        const registry = (await sbGet('club_teams_v1')) || [];
        const teamRow = registry.find((t) => t.slug === acc.team);
        if (teamRow && teamRow.active === false) return json(res, 403, { error: 'forbidden' });
        await audit(auth, 'owner-coach-preview', name + ':' + acc.team);
        return json(res, 200, { ok: true, name, team: acc.team, role: acc.role,
          permissions: acc.role === 'assistant_coach'
            ? effectivePermissions(acc.permissions) : allPermissions(),
          team_name: teamRow ? teamRow.name : acc.team,
          token: sign({ role: acc.role === 'assistant_coach' ? 'assistant_coach' : 'coach',
            name, team: acc.team, teams: [acc.team], roles: [acc.role],
            preview: true, exp: Date.now() + 30 * 60 * 1000 }) });
      }
      if (data.action.startsWith('owner-coach-') && data.action !== 'owner-coach-preview') {
        /* Full control over coach accounts, owner session only (the
           owner- gate above already answered everyone else a plain
           403). Nader's own account is not in club_coaches_v1 and is
           additionally name-protected here. Every action is audited
           with before/after; a reset PIN itself is never logged. */
        const name = String(data.name || '').trim();
        if (!name || name === 'Nader Alsrraj' || name === 'Trainer')
          return json(res, 403, { error: 'forbidden' });
        const coaches = (await sbGet('club_coaches_v1')) || {};
        const acc = coaches[name];
        if (!acc) return json(res, 404, { error: 'coach not found' });
        const before = acc.team + ':' + acc.role + ':' + (acc.active !== false);
        if (data.action === 'owner-coach-set-active') {
          acc.active = data.active !== false;
          if (!acc.active) acc.session_version = accountSv(acc) + 1;
          acc.updated_at = new Date().toISOString();
          await sbSet('club_coaches_v1', coaches);
          await audit(auth, 'owner-coach-set-active', name + ' ' + before + ' -> ' + acc.team + ':' + acc.role + ':' + acc.active);
          return json(res, 200, { ok: true, name, active: acc.active });
        }
        if (data.action === 'owner-coach-revoke-sessions') {
          acc.session_version = accountSv(acc) + 1;
          acc.updated_at = new Date().toISOString();
          await sbSet('club_coaches_v1', coaches);
          await audit(auth, 'owner-coach-revoke-sessions', name + ' ' + before);
          return json(res, 200, { ok: true, name });
        }
        if (data.action === 'owner-coach-reset-pin') {
          const pin = String(crypto.randomInt(100000, 1000000));
          acc.pin_hash = crypto.createHash('sha256').update('u12team:' + pin).digest('hex');
          acc.session_version = accountSv(acc) + 1;
          acc.updated_at = new Date().toISOString();
          await sbSet('club_coaches_v1', coaches);
          await audit(auth, 'owner-coach-reset-pin', name + ' ' + before);
          return json(res, 200, { ok: true, name, pin });
        }
        if (data.action === 'owner-coach-update') {
          const team = String(data.team || '');
          const role = String(data.role || '');
          if (role !== 'head_coach' && role !== 'assistant_coach')
            return json(res, 400, { error: 'bad role' });
          const registry = (await sbGet('club_teams_v1')) || [];
          if (team !== DEFAULT_TEAM && !registry.some((t) => t.slug === team))
            return json(res, 400, { error: 'bad team' });
          acc.team = team; acc.role = role;
          acc.session_version = accountSv(acc) + 1;
          acc.updated_at = new Date().toISOString();
          await sbSet('club_coaches_v1', coaches);
          await audit(auth, 'owner-coach-update', name + ' ' + before + ' -> ' + team + ':' + role + ':' + (acc.active !== false));
          return json(res, 200, { ok: true, name, team, role });
        }
        if (data.action === 'owner-coach-delete') {
          if (data.confirm2 !== true || String(data.confirm_name || '').trim() !== name)
            return json(res, 400, { error: 'confirm name' });
          delete coaches[name];
          await sbSet('club_coaches_v1', coaches);
          await audit(auth, 'owner-coach-delete', name + ' ' + before);
          return json(res, 200, { ok: true, name, deleted: true });
        }
        return json(res, 400, { error: 'unknown action' });
      }
      if (data.action === 'owner-admin-invite-create') {
        const invites = (await sbGet('club_invites_v1')) || [];
        const token = crypto.randomBytes(24).toString('base64url');
        const invite = { id: 'inv' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          token_hash: crypto.createHash('sha256').update(token).digest('hex'),
          team: null, role: 'club_admin', created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          used_at: null, revoked: false };
        invites.push(invite);
        await sbSet('club_invites_v1', invites.slice(-100));
        await audit(auth, 'admin-invite-create', null);
        return json(res, 200, { ok: true, invite: { id: invite.id, role: 'club_admin', expires_at: invite.expires_at }, token });
      }
      if (data.action === 'owner-recovery-create') {
        /* Code shown once in his page; only its hash is stored and any
           previous code dies immediately. Never logged. */
        const code = await issueRecoveryCode();
        await audit(auth, 'owner-recovery-create', null);
        return json(res, 200, { ok: true, recovery_code: code });
      }
      if (data.action === 'owner-admin-reset-pin') {
        const admins = (await sbGet('club_admins_v1')) || {};
        const acc = admins[String(data.name || '')];
        if (!acc) return json(res, 404, { error: 'not found' });
        const pin = String(crypto.randomInt(100000, 1000000));
        acc.pin_hash = crypto.createHash('sha256').update('u12team:' + pin).digest('hex');
        acc.session_version = accountSv(acc) + 1;
        acc.updated_at = new Date().toISOString();
        await sbSet('club_admins_v1', admins);
        await audit(auth, 'owner-admin-reset-pin', String(data.name));
        return json(res, 200, { ok: true, name: data.name, pin });
      }
      if (data.action === 'owner-admin-set-active') {
        const admins = (await sbGet('club_admins_v1')) || {};
        const acc = admins[String(data.name || '')];
        if (!acc) return json(res, 404, { error: 'not found' });
        acc.active = data.active !== false;
        if (!acc.active) acc.session_version = accountSv(acc) + 1;
        await sbSet('club_admins_v1', admins);
        await audit(auth, 'admin-set-active', String(data.name) + ':' + acc.active);
        return json(res, 200, { ok: true, name: data.name, active: acc.active });
      }
      if (data.action === 'owner-fix') {
        const fix = String(data.fix || '');
        let result = {};
        if (fix === 'cleanup-invites') {
          const invites = (await sbGet('club_invites_v1')) || [];
          const kept = invites.filter((i) => !i.used_at && !i.revoked && Date.parse(i.expires_at) > Date.now());
          await sbSet('club_invites_v1', kept);
          result = { removed: invites.length - kept.length, kept: kept.length };
        } else if (fix === 'cleanup-signups') {
          const requests = (await sbGet('club_signup_requests_v1')) || [];
          const kept = requests.filter((r) => r.status === 'pending');
          await sbSet('club_signup_requests_v1', kept);
          result = { removed: requests.length - kept.length, kept: kept.length };
        } else if (fix === 'ensure-registry') {
          const registry = (await sbGet('club_teams_v1')) || [];
          if (!registry.some((t) => t.slug === DEFAULT_TEAM)) {
            registry.unshift({ slug: DEFAULT_TEAM, name: '1./2. D-Jugend (U12)', age_group: 'U12', active: true, is_test: false });
            await sbSet('club_teams_v1', registry);
          }
          result = { teams: registry.length };
        } else return json(res, 400, { error: 'unknown fix' });
        await audit(auth, 'owner-fix', fix + ' ' + JSON.stringify(result));
        return json(res, 200, { ok: true, fix, result });
      }
      return json(res, 400, { error: 'unknown action' });
    }
    if (data.action === 'team-signup-request') {
      /* Public WhatsApp link: creates a PENDING request only. No session,
         no team, no data access until club admin approves. */
      if (rateLimited(ip, 'signup', 5)) return json(res, 429, { error: 'rate' });
      if (String(data.website || '')) return json(res, 200, { ok: true, pending: true }); /* honeypot */
      const coachName = String(data.coach_name || '').trim().slice(0, 80);
      const teamName = String(data.team_name || '').trim().slice(0, 80);
      const ageGroup = String(data.age_group || '').trim().slice(0, 30);
      const hash = String(data.pinHash || '');
      if (coachName.length < 2 || isDangerousName(coachName) || teamName.length < 2 || !ageGroup || !/^[a-f0-9]{64}$/.test(hash))
        return json(res, 400, { error: 'bad signup' });
      const requests = (await sbGet('club_signup_requests_v1')) || [];
      const pending = requests.filter((r) => r.status === 'pending');
      if (pending.length >= 50) return json(res, 429, { error: 'too many pending' });
      const coaches = (await sbGet('club_coaches_v1')) || {};
      if (coaches[coachName] || pending.some((r) => r.coach_name.toLowerCase() === coachName.toLowerCase()))
        return json(res, 409, { error: 'exists' });
      const req = { id: 'req' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        coach_name: coachName, team_name: teamName, age_group: ageGroup, pin_hash: hash,
        status: 'pending', created_at: new Date().toISOString() };
      requests.push(req);
      await sbSet('club_signup_requests_v1', requests.slice(-200));
      return json(res, 200, { ok: true, pending: true });
    }

    if (['calendar-token-status','calendar-token-create','calendar-token-rotate',
         'calendar-token-revoke','assistant-permissions-list',
         'assistant-permissions-set','session-meta'].includes(data.action)) {
      if (data.action === 'session-meta') {
        if (!auth) return json(res, 401, { error: 'auth' });
        await loadAssistantPermissions(auth);
        return json(res, 200, { ok: true, role: auth.role === 'coach' ? 'head_coach' : auth.role,
          name: auth.name || null, team: auth.team || null,
          teams: authTeams(auth), preview: isPreview(auth),
          permissions: auth.role === 'assistant_coach' ? auth.permissions
            : (auth.role === 'coach' ? allPermissions() : null) });
      }
      if (data.action.startsWith('assistant-permissions-')) {
        return json(res, 200, data.action === 'assistant-permissions-list'
          ? await assistantPermissionsList(auth, data)
          : await assistantPermissionsSet(auth, data));
      }
      if (rateLimited(ip, 'calendar-token', 30))
        return json(res, 429, { error: 'rate' });
      return json(res, 200, await calendarTokenAction(data.action, auth, data));
    }
    if (data.action === 'coach-calendar' || data.action === 'coach-session-add' ||
        data.action === 'coach-session-cancel' || data.action === 'coach-session-uncancel' ||
        data.action === 'coach-rsvp-board' || data.action === 'coach-rsvp-seen' ||
        data.action === 'coach-remind-noreply' || data.action === 'coach-messages' ||
        data.action === 'coach-message-send' || data.action === 'coach-messages-read' ||
        data.action === 'coach-badges' || data.action === 'coach-requests-seen') {
      const team = resolveTeam(auth, data.team);
      await loadAssistantPermissions(auth);
      if (data.action === 'coach-calendar') {
        requireTeamReader(auth, team);
        const month = /^\d{4}-\d{2}$/.test(String(data.month || ''))
          ? data.month : berlinTodayIso().slice(0, 7);
        const from = month + '-01';
        const to = addDaysIso(month + '-28', 10).slice(0, 8) + '01';
        const sessions = await teamSessions(team, from, addDaysIso(to, -1));
        const today = berlinTodayIso();
        const upcoming = await teamSessions(team, today, addDaysIso(today, 60));
        return json(res, 200, { ok: true, team, month, sessions, upcoming,
          can_write: canWriteTeam(auth, team, 'plans_write') });
      }
      if (data.action === 'coach-session-add') {
        await requireWriter(auth, team, 'plans_write');
        const date = String(data.date || '');
        const title = String(data.title || 'Training').trim().slice(0, 120) || 'Training';
        if (!isIsoDate(date) || date < addDaysIso(berlinTodayIso(), -1) ||
            date > addDaysIso(berlinTodayIso(), 365))
          return json(res, 400, { error: 'bad date' });
        const entry = { id: 'cal-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          date, title, time: String(data.time || '').trim().slice(0, 30),
          place: String(data.place || '').trim().slice(0, 120),
          created_by: auth.name || 'coach', created_at: new Date().toISOString() };
        const calKey = teamKey('coach_calendar_sessions', team);
        const cal = (await sbGet(calKey)) || [];
        await sbSet(calKey, (Array.isArray(cal) ? cal : []).concat([entry]).slice(-300));
        /* Re-adding a cancelled date reactivates it. */
        const cancelKey = teamKey('u12_cancelled_sessions', team);
        const cancelled = (await sbGet(cancelKey)) || [];
        const kept = (Array.isArray(cancelled) ? cancelled : [])
          .filter((e) => (typeof e === 'string' ? e : e && e.date) !== date);
        if (kept.length !== (Array.isArray(cancelled) ? cancelled.length : 0))
          await sbSet(cancelKey, kept);
        await audit(auth, 'coach-session-add', team + ':' + date);
        return json(res, 200, { ok: true, session: entry });
      }
      if (data.action === 'coach-session-cancel' || data.action === 'coach-session-uncancel') {
        /* Cancelling also posts the team message + push: that notice
           is part of the plan action, so plans_write alone gates it. */
        await requireWriter(auth, team, 'plans_write');
        const date = String(data.date || '');
        if (!isIsoDate(date)) return json(res, 400, { error: 'bad date' });
        const cancelKey = teamKey('u12_cancelled_sessions', team);
        const cancelled = (await sbGet(cancelKey)) || [];
        const list = Array.isArray(cancelled) ? cancelled.slice() : [];
        if (data.action === 'coach-session-uncancel') {
          await sbSet(cancelKey, list.filter((e) =>
            (typeof e === 'string' ? e : e && e.date) !== date));
          await audit(auth, 'coach-session-uncancel', team + ':' + date);
          return json(res, 200, { ok: true, date, cancelled: false });
        }
        const message = String(data.message || '').trim().slice(0, 500);
        /* One cancellation instance per cancel tap after an uncancel:
           its timestamp is part of the push event id, so a second
           cancellation of the same date notifies again, while a
           repeat tap on an already-cancelled date neither stacks a
           new team message nor re-notifies (push dedupe by the same
           instance id; a fully failed first push stays retryable). */
        let entry = list.find((e) =>
          (typeof e === 'string' ? e : e && e.date) === date);
        const already = !!entry;
        if (!entry) {
          entry = { date, reason: message, cancelled_by: auth.name || 'coach',
            at: new Date().toISOString() };
          list.push(entry);
          await sbSet(cancelKey, list.slice(-200));
          const ddmm = date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4);
          await appendKidMessages(team, [{ id: coachMsgId(), target: 'all',
            title: 'Training fällt aus',
            body: message || ('Das Training am ' + ddmm + ' fällt aus. ' +
              'Dein Trainer meldet sich mit dem nächsten Termin.'),
            text: message || ('Das Training am ' + ddmm + ' fällt aus.'),
            from: auth.name || 'Trainer', kind: 'cancel', session_date: date,
            at: new Date().toISOString(), created_at: new Date().toISOString() }]);
        }
        const inst = entry && entry.at && !isNaN(Date.parse(entry.at))
          ? '-' + Date.parse(entry.at).toString(36) : '';
        queueKidEvent('cancel',
          (team === DEFAULT_TEAM ? 'cancel-' + date : 'cancel-' + team + '-' + date) + inst,
          { date, team, coach: auth.name || '' });
        await flushCoachEvents(req);
        await audit(auth, 'coach-session-cancel', team + ':' + date);
        return json(res, 200, { ok: true, date, cancelled: true, duplicate: already });
      }
      if (data.action === 'coach-rsvp-board') {
        requireTeamReader(auth, team);
        return json(res, 200, { ok: true, team, sessions: await rsvpBoard(team),
          can_write: canWriteTeam(auth, team, 'messages_write') });
      }
      if (data.action === 'coach-rsvp-seen' || data.action === 'coach-requests-seen') {
        requireTeamReader(auth, team);
        if (isPreview(auth) || isClubAdmin(auth) && !authTeams(auth).includes(team))
          return json(res, 200, { ok: true, seen: false });
        const patch = data.action === 'coach-rsvp-seen'
          ? { rsvp_seen_at: new Date().toISOString() }
          : { requests_seen_at: new Date().toISOString() };
        await saveCoachMarker(team, auth, patch);
        return json(res, 200, { ok: true, seen: true });
      }
      if (data.action === 'coach-remind-noreply') {
        await requireWriter(auth, team, 'messages_write');
        if (rateLimited(ip, 'remind-noreply', 10)) return json(res, 429, { error: 'rate' });
        const date = String(data.date || '');
        if (!isIsoDate(date)) return json(res, 400, { error: 'bad date' });
        const board = await rsvpBoard(team);
        const session = board.find((s) => s.date === date);
        if (!session) return json(res, 404, { error: 'session not found' });
        if (session.cancelled) return json(res, 400, { error: 'session cancelled' });
        const sent = (await sbGet(teamKey('kid_messages', team))) || [];
        const recent = new Set((Array.isArray(sent) ? sent : [])
          .filter((m) => m && m.kind === 'rsvp-reminder' && m.session_date === date &&
            Date.now() - (Date.parse(m.at || m.created_at || '') || 0) < 12 * 3600000)
          .map((m) => m.target));
        const ddmm = date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4);
        const msgs = session.open.filter((p) => !recent.has(p.login)).map((p) => ({
          id: coachMsgId(), target: p.login,
          title: 'Bitte Rückmeldung zum Training',
          body: 'Hallo ' + p.name + '! Kommst du zum Training am ' + ddmm +
            (session.time ? ' (' + session.time + ')' : '') +
            '? Bitte gib in der Team-App eine Zu- oder Absage. Danke!',
          text: 'Bitte Rückmeldung zum Training am ' + ddmm,
          from: auth.name || 'Trainer', kind: 'rsvp-reminder', session_date: date,
          at: new Date().toISOString(), created_at: new Date().toISOString() }));
        if (msgs.length) {
          await appendKidMessages(team, msgs);
          msgs.forEach((m) => queuePushSend(team, m.id));
          await flushCoachEvents(req);
        }
        await audit(auth, 'coach-remind-noreply', team + ':' + date + ':' + msgs.length);
        return json(res, 200, { ok: true, date, reminded: msgs.length,
          skipped: session.open.length - msgs.length,
          names: session.open.filter((p) => !recent.has(p.login)).map((p) => p.name) });
      }
      if (data.action === 'coach-messages') {
        requireTeamReader(auth, team);
        const inbox = await teamThreads(team, auth);
        return json(res, 200, Object.assign({ ok: true, team,
          can_write: canWriteTeam(auth, team, 'messages_write') }, inbox));
      }
      if (data.action === 'coach-messages-read') {
        requireTeamReader(auth, team);
        if (isPreview(auth) || (isClubAdmin(auth) && !authTeams(auth).includes(team)))
          return json(res, 200, { ok: true, seen: false });
        const key = String(data.key || '').slice(0, 120);
        if (!key) return json(res, 400, { error: 'bad key' });
        const state = await coachReadState(team);
        const marker = coachMarker(state, auth);
        marker.threads[key] = new Date().toISOString();
        await saveCoachMarker(team, auth, { threads: marker.threads });
        return json(res, 200, { ok: true, seen: true });
      }
      if (data.action === 'coach-message-send') {
        await requireWriter(auth, team, 'messages_write');
        if (rateLimited(ip, 'coach-message', 30)) return json(res, 429, { error: 'rate' });
        const text = String(data.text || '').trim().slice(0, 1000);
        const target = String(data.target || 'all');
        if (!text) return json(res, 400, { error: 'empty' });
        if (target !== 'all') {
          const players = await approvedPlayers(team);
          if (!players.some((p) => p.login === target))
            return json(res, 403, { error: 'player not in team' });
        }
        const msg = { id: coachMsgId(), target,
          title: String(data.title || 'Nachricht von deinem Trainer').slice(0, 120),
          body: text, text, from: auth.name || 'Trainer', kind: 'coach',
          at: new Date().toISOString(), created_at: new Date().toISOString() };
        await appendKidMessages(team, [msg]);
        queuePushSend(team, msg.id);
        await flushCoachEvents(req);
        await audit(auth, 'coach-message-send', team + ':' + target);
        return json(res, 200, { ok: true, message: msg });
      }
      if (data.action === 'coach-badges') {
        return json(res, 200, Object.assign({ ok: true }, await coachBadges(auth, team)));
      }
    }
    if (data.action === 'club-stats' || data.action === 'club-badges' ||
        data.action === 'club-badges-seen') {
      if (!isClubAdmin(auth) || isPreview(auth)) return json(res, 403, { error: 'forbidden' });
      if (data.action === 'club-stats')
        return json(res, 200, { ok: true, stats: await clubStats(auth) });
      const reg = await loadPlayerRegistry();
      const pendingPlayers = reg.players.filter((x) => isPending(x));
      const signups = ((await sbGet('club_signup_requests_v1')) || [])
        .filter((r) => r.status === 'pending');
      if (data.action === 'club-badges-seen') {
        const seen = (await sbGet('club_admin_seen_v1')) || {};
        if (!isDangerousName(auth.name)) seen[auth.name || 'admin'] = new Date().toISOString();
        await sbSet('club_admin_seen_v1', seen);
        return json(res, 200, { ok: true, seen: true });
      }
      const seen = (await sbGet('club_admin_seen_v1')) || {};
      const floor = seen[auth.name || 'admin'] || null;
      const isNew = (iso) => !floor || String(iso || '') > floor;
      return json(res, 200, { ok: true,
        player_requests: pendingPlayers.filter((x) =>
          isNew(x.requested_at || x.created_at)).length,
        player_requests_pending: pendingPlayers.length,
        signup_requests: signups.filter((r) => isNew(r.created_at)).length,
        signup_requests_pending: signups.length });
    }
    if (data.action === 'coach-insights' || data.action === 'player-development' ||
        data.action === 'player-evaluation-add' || data.action === 'lang-pref') {
      if (data.action === 'lang-pref') {
        const lang = validLang(data.lang);
        if (!lang) return json(res, 400, { error: 'bad lang' });
        await setLangPref(auth, lang);
        return json(res, 200, { ok: true, lang });
      }
      const team = resolveTeam(auth, data.team);
      if (data.action === 'coach-insights')
        return json(res, 200, Object.assign({ ok: true },
          await coachInsights(auth, team, data.month)));
      if (data.action === 'player-development')
        return json(res, 200, Object.assign({ ok: true },
          await playerDevelopment(auth, team, data.player_id)));
      return json(res, 200, await playerEvaluationAdd(data, auth, team));
    }
    if (['adaptive-session','adaptive-session-apply','season-plan',
         'season-plan-save','season-plan-publish'].includes(data.action)) {
      const team = resolveTeam(auth, data.team);
      if (data.action === 'adaptive-session')
        return json(res, 200, Object.assign({ ok: true },
          await adaptiveSession(auth, team, data.date)));
      if (data.action === 'adaptive-session-apply')
        return json(res, 200, await adaptiveSessionApply(data, auth, team));
      if (data.action === 'season-plan')
        return json(res, 200, Object.assign({ ok: true },
          await seasonPlanRead(auth, team)));
      if (data.action === 'season-plan-save')
        return json(res, 200, await seasonPlanSave(data, auth, team));
      return json(res, 200, await seasonPlanPublish(data, auth, team));
    }
    if (['fees','fees-save','fees-remind','attendance-register','attendance-register-save',
         'matches','match-save','development','development-save'].includes(data.action)) {
      const team = resolveTeam(auth, data.team);
      if (data.action === 'fees')
        return json(res, 200, Object.assign({ ok: true },
          await feesRead(auth, team, data.month)));
      if (data.action === 'fees-save')
        return json(res, 200, await feesSave(data, auth, team));
      if (data.action === 'fees-remind')
        return json(res, 200, await feesRemind(data, auth, team));
      if (data.action === 'attendance-register')
        return json(res, 200, Object.assign({ ok: true },
          await registerRead(auth, team, data.date)));
      if (data.action === 'attendance-register-save')
        return json(res, 200, await registerSave(data, auth, team));
      if (data.action === 'matches')
        return json(res, 200, Object.assign({ ok: true },
          await matchesRead(auth, team)));
      if (data.action === 'match-save')
        return json(res, 200, await matchSave(data, auth, team));
      if (data.action === 'development')
        return json(res, 200, Object.assign({ ok: true },
          await developmentRead(auth, team)));
      return json(res, 200, await developmentSave(data, auth, team));
    }
    if (['features7','dfb-save','absence-save','trial-save','export-data',
         'archive-create','archive-read','matchday-save'].includes(data.action)) {
      const team = resolveTeam(auth, data.team);
      if (data.action === 'features7')
        return json(res, 200, Object.assign({ ok: true }, await features7Read(auth, team)));
      if (data.action === 'dfb-save') return json(res, 200, await dfbSave(data, auth, team));
      if (data.action === 'absence-save') return json(res, 200, await absenceSave(data, auth, team));
      if (data.action === 'trial-save') return json(res, 200, await trialSave(data, auth, team));
      if (data.action === 'export-data')
        return json(res, 200, Object.assign({ ok: true }, await exportData(auth, team, data.month)));
      if (data.action === 'archive-create') return json(res, 200, await archiveCreate(data, auth, team));
      if (data.action === 'archive-read')
        return json(res, 200, Object.assign({ ok: true }, await archiveRead(auth, team, data.id)));
      return json(res, 200, await matchdaySave(data, auth, team));
    }
    if (data.action === 'weekly-report')
      return json(res, 200, Object.assign({ ok: true }, await weeklyReport(auth)));
    if (data.action === 'backup-export') {
      if (rateLimited(ip, 'backup-export', 10)) return json(res, 429, { error: 'rate' });
      return json(res, 200, await backupExport(data));
    }
    if (data.action === 'backup-status')
      return json(res, 200, Object.assign({ ok: true }, await backupStatus(auth)));
    if (data.action === 'backup-restore-test')
      return json(res, 200, Object.assign({ ok: true },
        await backupRestoreTest(auth, data.date)));
    if (data.action === 'backup-restore')
      return json(res, 200, await backupRestore(auth, data));
    if (data.action === 'my-club')
      return json(res, 200, Object.assign({ ok: true }, await myClub(auth)));
    if (String(data.action||'').startsWith('club-') || data.action === 'team-create' || data.action === 'team-set-active' || data.action === 'coach-set-active') {
      if (!isClubAdmin(auth)) return json(res, 403, { error: 'forbidden' });
      const registry = (await sbGet('club_teams_v1')) || [];
      if (!registry.some((t) => t.slug === DEFAULT_TEAM)) registry.unshift({ slug: DEFAULT_TEAM, name: '1./2. D-Jugend (U12)', age_group: 'U12', active: true, is_test: false });
      if (data.action === 'team-create') {
        const name = String(data.name || '').trim().slice(0, 80);
        const slug = String(data.slug || '').trim().toLowerCase();
        if (!name || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) || slug === DEFAULT_TEAM) return json(res, 400, { error: 'bad team' });
        if (registry.some((t) => t.slug === slug)) return json(res, 409, { error: 'exists' });
        const team = { slug, name, age_group: String(data.age_group || '').trim().slice(0, 30), active: true, is_test: false, created_at: new Date().toISOString() };
        registry.push(team); await sbSet('club_teams_v1', registry);
        try { await sbTable('teams', { method: 'POST', prefer: 'return=minimal', body: [{ name, age_group: team.age_group || null, is_test: false, active: true }] }); } catch (e) {}
        await audit(auth, 'team-create', slug);
        return json(res, 200, { ok: true, team });
      }
      if (data.action === 'team-set-active') {
        const team = registry.find((t) => t.slug === String(data.team || ''));
        if (!team || team.slug === DEFAULT_TEAM) return json(res, 404, { error: 'team not found' });
        team.active = data.active !== false; await sbSet('club_teams_v1', registry);
        await audit(auth, 'team-set-active', team.slug + ':' + team.active);
        return json(res, 200, { ok: true, team });
      }
      if (data.action === 'coach-set-active') {
        const coaches = (await sbGet('club_coaches_v1')) || {};
        const acc = coaches[String(data.name || '')];
        if (!acc) return json(res, 404, { error: 'coach not found' });
        acc.active = data.active !== false;
        if (!acc.active) acc.session_version = accountSv(acc) + 1;
        await sbSet('club_coaches_v1', coaches);
        await audit(auth, 'coach-set-active', String(data.name) + ':' + acc.active);
        return json(res, 200, { ok: true, name: data.name, active: acc.active });
      }
      if (data.action === 'club-signup-approve' || data.action === 'club-signup-reject') {
        const requests = (await sbGet('club_signup_requests_v1')) || [];
        const req = requests.find((r) => r.id === String(data.id || '') && r.status === 'pending');
        if (!req) return json(res, 404, { error: 'request not found' });
        if (data.action === 'club-signup-reject') {
          req.status = 'rejected'; req.pin_hash = null; req.decided_at = new Date().toISOString();
          await sbSet('club_signup_requests_v1', requests);
          await audit(auth, 'signup-reject', req.coach_name);
          return json(res, 200, { ok: true, rejected: true });
        }
        const coaches = (await sbGet('club_coaches_v1')) || {};
        if (coaches[req.coach_name]) return json(res, 409, { error: 'exists' });
        let slug = (req.age_group + '-' + req.team_name).toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
        if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) || slug === DEFAULT_TEAM) slug = 'team-' + req.id.slice(3);
        let base = slug, n = 2;
        while (registry.some((t) => t.slug === slug)) slug = (base.slice(0, 36) + '-' + (n++)).slice(0, 40);
        const team = { slug, name: req.team_name, age_group: req.age_group, active: true,
          is_test: false, created_at: new Date().toISOString() };
        registry.push(team); await sbSet('club_teams_v1', registry);
        coaches[req.coach_name] = { pin_hash: req.pin_hash, team: slug, role: 'head_coach',
          created_at: new Date().toISOString() };
        await sbSet('club_coaches_v1', coaches);
        req.status = 'approved'; req.pin_hash = null; req.team_slug = slug;
        req.decided_at = new Date().toISOString();
        await sbSet('club_signup_requests_v1', requests);
        try { await sbTable('teams', { method: 'POST', prefer: 'return=minimal',
          body: [{ name: team.name, age_group: team.age_group || null, is_test: false, active: true }] }); } catch (e) {}
        await audit(auth, 'signup-approve', req.coach_name + ':' + slug);
        return json(res, 200, { ok: true, team, coach: req.coach_name });
      }
      const coachesRaw = (await sbGet('club_coaches_v1')) || {};
      const coaches = Object.entries(coachesRaw).map(([name, a]) => ({ name, team: a.team, role: a.role, active: a.active !== false, created_at: a.created_at || null }));
      const invites = ((await sbGet('club_invites_v1')) || []).filter((i) => i.role !== 'club_admin')
        .map((i) => ({ id: i.id, team: i.team, role: i.role, expires_at: i.expires_at, used_at: i.used_at, used_by: i.used_by || null, revoked: !!i.revoked }));
      let tableTeams = []; try { tableTeams = await sbTable('teams?select=id,name,age_group,is_test,active&order=created_at.asc') || []; } catch (e) {}
      const signupRequests = ((await sbGet('club_signup_requests_v1')) || [])
        .filter((r) => r.status === 'pending')
        .map((r) => ({ id: r.id, coach_name: r.coach_name, team_name: r.team_name,
          age_group: r.age_group, created_at: r.created_at }));
      return json(res, 200, { ok: true, can_preview: isNader(auth), teams: registry, table_teams: tableTeams, coaches, invites, signup_requests: signupRequests });
    }
    if (data.action === 'migrate') {
      if (!isNader(auth)) return json(res, 403, { error: 'forbidden' });
      const done = await migrateEncrypted();
      return json(res, 200, { ok: true, encrypted: done });
    }
    return json(res, 400, { error: 'unknown action' });
  } catch (e) {
    return json(res, e.code || 500, { error: e.code ? e.message : 'server' });
  }
};

/* api/calendar.js delegates here so the feed shares this module's
   store access, team scoping and session rules. __test exposes the
   pure/gating helpers for node tests; nothing here is reachable
   through the HTTP handler. */
module.exports.__calendar = handleCalendarGet;
module.exports.__test = { ASSISTANT_PERMISSIONS, ASSISTANT_SET_PERMS,
  normalizePermissions, effectivePermissions, allPermissions, hasPerm,
  permSync, canRead, canWriteTeam, parseTimeRange, icsEscape, icsFold,
  buildIcs, calendarTokenHash, calendarSubject, calendarTokenAction,
  assistantPermissionsList, assistantPermissionsSet, handleSet, feesRead,
  developmentRead, exportData };
