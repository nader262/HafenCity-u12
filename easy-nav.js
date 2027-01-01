'use strict';
/* Easy-Nav layer (2027-01-01) — additive navigation over the existing
   role pages, per Nader's approved redesign plan:
   1) instant search on top (DE/AR/EN + synonyms, own-role features only)
   2) home = today (next training + replies first, 4 quick actions,
      needs-attention with count badges)
   3) 4-5 fixed bottom tabs per role
   4) grouped "Mehr" (Training/Team/Match/Money/System where they fit)
      with star pins into the quick actions, persisted per user.
   Nothing is removed: every item jumps to the existing section, and a
   "classic view" item keeps the old long page reachable as a fallback.
   Also: calendar-subscription card (coach/player/parent) and
   assistant-permissions UI (head coach) against the server contract
   POST /api/store {action:'calendar-token-status'|
   'calendar-token-create'|'calendar-token-rotate'|
   'calendar-token-revoke'|'assistant-permissions-list'|
   'assistant-permissions-set'|'session-meta'}. Errors are shown
   gracefully when the
   server side is not live yet. Assistant write controls follow
   meta.permissions when present; default is read-only. */
(function () {
  var script = document.currentScript;
  var PAGE_ROLE = (script && script.getAttribute('data-role')) || '';

  var UI = {
    de: { searchPh: 'Suchen: Kasse, Übung, تمرين …', noResult: 'Nichts gefunden. Versuch z. B. „Kasse“, „Training“ oder „Nachrichten“.',
      today: 'Heute wichtig', quick: 'Schnellzugriff', attention: 'Braucht deine Aufmerksamkeit',
      allGood: 'Alles erledigt – nichts wartet auf dich. ✓', more: 'Mehr', pin: 'An Schnellzugriff anheften',
      unpin: 'Vom Schnellzugriff lösen', close: 'Schließen', classic: 'Klassische Ansicht (alles untereinander)',
      classicSub: 'Die alte lange Seite – falls du etwas suchst', nextTraining: 'Nächstes Training',
      noNext: 'Kein kommendes Training eingetragen.', viewReplies: 'Zusagen ansehen', replyNow: 'Bitte antworten',
      openReplies: 'offene Antworten', requests: 'Anfragen warten auf Freigabe', newMsgs: 'neue Nachrichten',
      newReplies: 'neue Rückmeldungen', signupReq: 'Trainer-Anmeldungen warten', playerReq: 'Spieler-Anfragen offen',
      start: 'Start', calendar: 'Kalender', team: 'Team', messages: 'Nachrichten', training: 'Training', requestsTab: 'Anfragen',
      play: 'Spiel', myChild: 'Mein Kind', teams: 'Teams', report: 'Bericht', control: 'Steuerung',
      calTitle: 'Kalender-Abo (privater Link)',
      calText: 'Einmal in deinen Handy-Kalender (Samsung/Google/iPhone) einfügen – Trainings und Spiele erscheinen dann automatisch, auch bei Änderungen oder Absagen. Der Link ist nur für dich; gib ihn niemandem weiter.',
      calShow: 'Meinen Kalender-Link anzeigen', calCopy: 'Link kopieren', calCopied: 'Kopiert ✓',
      calCopyFail: 'Kopieren ging nicht – bitte den Link lange antippen und manuell kopieren.',
      calRotate: 'Neuen Link erzeugen', calRotateSure: 'Sicher? Alter Link wird ungültig – noch einmal tippen',
      calRevoke: 'Link widerrufen', calRevokeSure: 'Sicher? Kalender-Abo endet – noch einmal tippen',
      calRevoked: 'Link widerrufen. Du kannst jederzeit einen neuen anzeigen.',
      calRotated: 'Neuer Link erzeugt. Der alte ist jetzt ungültig.',
      calUnavailable: 'Das Kalender-Abo ist gerade noch nicht verfügbar. Versuch es später noch einmal.',
      calLoading: 'Lädt …', loading: 'Lädt …',
      permTitle: 'Rechte meiner Co-Trainer',
      permText: 'Standard ist nur Lesen. Schalte nur frei, was dein Co-Trainer wirklich braucht – Beiträge, Kasse und Bewertungen bleiben sonst bei dir.',
      permNone: 'Noch keine Co-Trainer in deinem Team.',
      permUnavailable: 'Die Rechte-Verwaltung ist gerade noch nicht verfügbar. Versuch es später noch einmal.',
      permSaved: 'Gespeichert ✓', permFail: 'Speichern ging nicht: ',
      calActive: 'Dein Kalender-Link ist aktiv (erstellt {date}). Aus Sicherheitsgründen wird er nicht noch einmal angezeigt – erzeuge einen neuen, wenn du ihn kopieren musst. Der alte wird dann ungültig.',
      calLastUsed: 'Zuletzt abgerufen: {date}', calNeverUsed: 'Noch nicht abgerufen – füge den Link in deinen Kalender ein.',
      langTitle: 'Sprache / اللغة / Language' },
    ar: { searchPh: 'دوّر: كاسة، تمرين، Kasse …', noResult: 'ما لقينا شي. جرّب مثلاً «كاسة» أو «تمرين» أو «رسائل».',
      today: 'المهم اليوم', quick: 'وصول سريع', attention: 'بيحتاج انتباهك',
      allGood: 'كل شي خالص، ما في شي بيستناك. ✓', more: 'المزيد', pin: 'ثبّت بالوصول السريع',
      unpin: 'شيل من الوصول السريع', close: 'إغلاق', classic: 'العرض الكلاسيكي (كل شي تحت بعضه)',
      classicSub: 'الصفحة الطويلة القديمة إذا عم تدوّر على شي', nextTraining: 'التمرين الجاي',
      noNext: 'ما في تمرين جاي مسجل.', viewReplies: 'شوف الردود', replyNow: 'ردّ من فضلك',
      openReplies: 'ردود مفتوحة', requests: 'طلبات بتستنى القبول', newMsgs: 'رسائل جديدة',
      newReplies: 'ردود حضور جديدة', signupReq: 'طلبات تسجيل مدربين بتستنى', playerReq: 'طلبات لاعبين مفتوحة',
      start: 'البداية', calendar: 'التقويم', team: 'الفريق', messages: 'الرسائل', training: 'التدريب', requestsTab: 'الطلبات',
      play: 'اللعب', myChild: 'ابني', teams: 'الفرق', report: 'التقرير', control: 'التحكم',
      calTitle: 'اشتراك التقويم (رابط خاص)',
      calText: 'حطّه مرة وحدة بتقويم موبايلك (سامسونغ/غوغل/آيفون) وبتصير التمارين والمباريات تظهر لحالها، حتى عند التغيير أو الإلغاء. الرابط إلك وحدك، لا تعطيه لحدا.',
      calShow: 'فرجيني رابط تقويمي', calCopy: 'انسخ الرابط', calCopied: 'اننسخ ✓',
      calCopyFail: 'النسخ ما زبط، اكبس مطولاً عالرابط وانسخه يدوياً.',
      calRotate: 'رابط جديد', calRotateSure: 'متأكد؟ الرابط القديم بيبطل، اكبس مرة تانية',
      calRevoke: 'إلغاء الرابط', calRevokeSure: 'متأكد؟ اشتراك التقويم بيوقف، اكبس مرة تانية',
      calRevoked: 'انلغى الرابط. فيك تعرض واحد جديد أي وقت.',
      calRotated: 'صار رابط جديد، والقديم بطل يشتغل.',
      calUnavailable: 'اشتراك التقويم لسا مو متاح هلا. جرّب بعدين.',
      calLoading: 'عم يحمّل …', loading: 'عم يحمّل …',
      permTitle: 'صلاحيات مساعديني',
      permText: 'الأصل قراءة بس. فعّل بس يلي مساعدك بيحتاجه فعلاً، والرسوم والكاسة والتقييم بيضلوا عندك غير هيك.',
      permNone: 'لسا ما في مساعدين بفريقك.',
      permUnavailable: 'إدارة الصلاحيات لسا مو متاحة هلا. جرّب بعدين.',
      permSaved: 'انحفظ ✓', permFail: 'الحفظ ما زبط: ',
      calActive: 'رابط تقويمك شغال (انعمل {date}). للأمان ما بينعرض مرة تانية، اعمل واحد جديد إذا بدك تنسخه، والقديم بيبطل.',
      calLastUsed: 'آخر مرة انسحب: {date}', calNeverUsed: 'لسا ما انسحب، حط الرابط بتقويمك.',
      langTitle: 'اللغة / Sprache / Language' },
    en: { searchPh: 'Search: cash box, drill, تمرين …', noResult: 'Nothing found. Try “cash”, “training” or “messages”.',
      today: 'Important today', quick: 'Quick access', attention: 'Needs your attention',
      allGood: 'All done – nothing is waiting for you. ✓', more: 'More', pin: 'Pin to quick access',
      unpin: 'Unpin from quick access', close: 'Close', classic: 'Classic view (everything in one list)',
      classicSub: 'The old long page, in case you are looking for something', nextTraining: 'Next training',
      noNext: 'No upcoming training entered.', viewReplies: 'View replies', replyNow: 'Please reply',
      openReplies: 'open replies', requests: 'requests waiting for approval', newMsgs: 'new messages',
      newReplies: 'new attendance replies', signupReq: 'coach registrations waiting', playerReq: 'open player requests',
      start: 'Start', calendar: 'Calendar', team: 'Team', messages: 'Messages', training: 'Training', requestsTab: 'Requests',
      play: 'Play', myChild: 'My child', teams: 'Teams', report: 'Report', control: 'Control',
      calTitle: 'Calendar subscription (private link)',
      calText: 'Add it once to your phone calendar (Samsung/Google/iPhone) – trainings and matches then appear automatically, including changes and cancellations. The link is only for you; never share it.',
      calShow: 'Show my calendar link', calCopy: 'Copy link', calCopied: 'Copied ✓',
      calCopyFail: 'Copy failed – long-press the link and copy it manually.',
      calRotate: 'Create a new link', calRotateSure: 'Sure? The old link stops working – tap again',
      calRevoke: 'Revoke link', calRevokeSure: 'Sure? The calendar subscription ends – tap again',
      calRevoked: 'Link revoked. You can show a new one anytime.',
      calRotated: 'New link created. The old one no longer works.',
      calUnavailable: 'The calendar subscription is not available yet. Please try again later.',
      calLoading: 'Loading …', loading: 'Loading …',
      permTitle: 'My assistant coaches’ permissions',
      permText: 'Read-only is the default. Only enable what your assistant really needs – fees, cash box and evaluations otherwise stay with you.',
      permNone: 'No assistant coaches in your team yet.',
      permUnavailable: 'Permission management is not available yet. Please try again later.',
      permSaved: 'Saved ✓', permFail: 'Saving failed: ',
      calActive: 'Your calendar link is active (created {date}). For security it is not shown again – create a new one if you need to copy it. The old one then stops working.',
      calLastUsed: 'Last fetched: {date}', calNeverUsed: 'Not fetched yet – add the link to your calendar.',
      langTitle: 'Language / Sprache / اللغة' }
  };

  var GROUPS = {
    training: { de: 'Training', ar: 'التدريب', en: 'Training' },
    team: { de: 'Team', ar: 'الفريق', en: 'Team' },
    match: { de: 'Spiel', ar: 'المباراة', en: 'Match' },
    money: { de: 'Geld', ar: 'المصاري', en: 'Money' },
    system: { de: 'System', ar: 'النظام', en: 'System' },
    requests: { de: 'Anfragen & Links', ar: 'الطلبات والروابط', en: 'Requests & links' },
    report: { de: 'Bericht & Statistik', ar: 'التقرير والإحصائيات', en: 'Report & statistics' },
    control: { de: 'Steuerung & Sicherheit', ar: 'التحكم والأمان', en: 'Control & security' }
  };
  var GROUP_ORDER = ['training', 'team', 'match', 'money', 'requests', 'report', 'control', 'system'];

  var PERM_FLAGS = ['attendance_write', 'plans_write', 'messages_write', 'players_write',
    'matchday_write', 'fees_view', 'fees_write', 'kasse_view', 'kasse_write',
    'evaluations_view', 'evaluations_write', 'export'];
  var PERM_LABELS = {
    attendance_write: { de: 'Anwesenheit eintragen', ar: 'تسجيل الحضور', en: 'Record attendance' },
    plans_write: { de: 'Trainingspläne ändern', ar: 'تعديل خطط التدريب', en: 'Edit training plans' },
    messages_write: { de: 'Nachrichten schreiben', ar: 'كتابة الرسائل', en: 'Write messages' },
    players_write: { de: 'Spieler verwalten (Anfragen, Liste)', ar: 'إدارة اللاعبين (طلبات وقائمة)', en: 'Manage players (requests, roster)' },
    matchday_write: { de: 'Matchday / Ergebnis eintragen', ar: 'إدخال المباراة والنتيجة', en: 'Enter matchday / result' },
    fees_view: { de: 'Beiträge sehen', ar: 'رؤية الرسوم', en: 'View fees' },
    fees_write: { de: 'Beiträge ändern', ar: 'تعديل الرسوم', en: 'Edit fees' },
    kasse_view: { de: 'Teamkasse sehen', ar: 'رؤية كاسة الفريق', en: 'View team cash box' },
    kasse_write: { de: 'Teamkasse ändern', ar: 'تعديل كاسة الفريق', en: 'Edit team cash box' },
    evaluations_view: { de: 'Entwicklung / Bewertungen sehen', ar: 'رؤية التطور والتقييم', en: 'View development / evaluations' },
    evaluations_write: { de: 'Bewertungen eintragen', ar: 'إدخال التقييمات', en: 'Enter evaluations' },
    export: { de: 'Export (CSV/PDF, Archiv)', ar: 'التصدير (CSV/PDF والأرشيف)', en: 'Export (CSV/PDF, archive)' }
  };

  var I = {
    home: 'M4 11 12 4l8 7v9h-6v-6H10v6H4v-9Z',
    cal: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c.8-3.5 3-5 6-5s5.2 1.5 6 5M16 5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2 3.8 5',
    msg: 'M4 5h16v11H9l-5 4V5Z',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5 3 2.2-1.1 3.5H10.1L9 10.2 12 8Zm-6.5 2L9 10.2M18.5 10 15 10.2M10.1 13.7 8 17M13.9 13.7 16 17',
    check: 'M5 12.5 10 17.5 19 7',
    book: 'M5 4h13v16H5zM5 4v16M9 8h6M9 12h6',
    chart: 'M5 20V10M12 20V4M19 20v-8',
    euro: 'M18 6a7 7 0 1 0 0 12M4 10h9M4 14h8',
    trophy: 'M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M12 18v3',
    shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Zm-3 9 2 2 4-4',
    bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 3H4l2-3Zm4 5a2 2 0 0 0 4 0',
    list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-7 8a7 7 0 0 0 14 0M12 18v3',
    key: 'M14 10a5 5 0 1 0 4.6 6.6L21 14v-3h-3v-3h-3l-.4.4A5 5 0 0 0 14 10Zm-3.5.5h.01',
    save: 'M5 4h11l3 3v13H5V4Zm3 0v5h8V4M8 20v-7h8v7',
    user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10c1-4 4-6 7-6s6 2 7 6',
    run: 'M13 4a2 2 0 1 0 0 .01M10 21l2-5-2-2 1-5 3 2 3 1M9 9l-3 2M12 14l3 3 1 4',
    eye: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Zm9 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    x: 'M6 6l12 12M18 6L6 18',
    search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L20 20'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (I[name] || I.ball) + '"/></svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lang() {
    var l = null;
    try { if (window.HC_I18N && HC_I18N.lang) l = HC_I18N.lang(); } catch (e) {}
    if (!UI[l]) l = lsGet('hc_lang');
    return UI[l] ? l : 'de';
  }
  function t(k, vars) {
    var v = (UI[lang()] && UI[lang()][k]) || UI.de[k] || k;
    if (vars) Object.keys(vars).forEach(function (x) {
      v = v.split('{' + x + '}').join(String(vars[x]));
    });
    return v;
  }
  function pick(o) { return o ? (o[lang()] || o.de || '') : ''; }
  function norm(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/ـ/g, '').replace(/\s+/g, ' ').trim();
  }
  function payload(token) {
    try {
      var p = String(token || '').split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      return JSON.parse(decodeURIComponent(escape(atob(p))));
    } catch (e) { return {}; }
  }
  function tokenFor() {
    if (PAGE_ROLE === 'coach') {
      if (sessionStorage.getItem('club_coach_preview_token')) return '';
      return lsGet('club_coach_token') || '';
    }
    if (PAGE_ROLE === 'kid') return lsGet('u12_store_token') || '';
    if (PAGE_ROLE === 'parent') return lsGet('club_parent_token') || '';
    if (PAGE_ROLE === 'admin') return lsGet('club_admin_token') || lsGet('u12_coach_store_token') || '';
    if (PAGE_ROLE === 'owner') return lsGet('u12_coach_store_token') || '';
    return '';
  }
  function apiStore(action, extra) {
    var tok = tokenFor();
    return fetch('/api/store', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' },
        tok ? { Authorization: 'Bearer ' + tok } : {}),
      body: JSON.stringify(Object.assign({ action: action }, extra || {}))
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return d;
      });
    });
  }
  function coachMeta() {
    try {
      return JSON.parse(sessionStorage.getItem('club_coach_preview_meta') ||
        lsGet('club_coach_meta') || '{}');
    } catch (e) { return {}; }
  }
  /* Login meta says 'head_coach', the session token says 'coach' for the
     same person. Comparing them raw made tick()/fetchSessionMeta() see a
     role change forever: rebuild -> remount -> fetch -> rebuild, snapping
     scroll to top every cycle (Nader's video, 2027-01-01). Canonicalise. */
  function canonRole(r) { return r === 'coach' ? 'head_coach' : (r || 'head_coach'); }
  function isPreview() {
    return PAGE_ROLE === 'coach' && !!sessionStorage.getItem('club_coach_preview_token');
  }
  /* Assistant permissions: meta.permissions when the server sends them
     (login meta or token payload); absent = read-only default. */
  function permissions() {
    if (PAGE_ROLE !== 'coach') return null;
    var m = coachMeta();
    var role = (typeof S !== 'undefined' && S.sessionMeta && S.sessionMeta.role) || m.role;
    if (role !== 'assistant_coach') return null; /* head coach: all */
    var p = (S.sessionMeta && S.sessionMeta.permissions) || m.permissions ||
      payload(lsGet('club_coach_token')).permissions || {};
    var out = {};
    PERM_FLAGS.forEach(function (f) { out[f] = p[f] === true; });
    if (out.fees_write) out.fees_view = true;
    if (out.kasse_write) out.kasse_view = true;
    if (out.evaluations_write) out.evaluations_view = true;
    return out;
  }
  function can(flag) {
    var p = permissions();
    if (!p) return !isPreview();
    return !!p[flag];
  }

  /* ---------- feature registry (own role only) ----------
     act: {tab,sel} coach tab+anchor · {view,sel} player/parent view ·
     {scroll} admin/owner anchor · {fn} special · {href} page */
  function F(id, ic, group, de, ar, en, sde, sar, sen, syn, act, extra) {
    var f = { id: id, icon: ic, group: group,
      label: { de: de, ar: ar, en: en }, sub: { de: sde, ar: sar, en: sen },
      syn: syn, act: act };
    if (extra) Object.assign(f, extra);
    return f;
  }
  var S = { mounted: false, tab: 'home', userId: '', subrole: '', homeTeam: false,
    badges: {}, today: null, todayAt: 0, calUrl: '', calState: 'idle',
    permsState: 'idle', sheet: null, landed: false, sessionMeta: null,
    calStatus: null, calStatusAt: 0 };

  function coachFeatures() {
    var p = permissions(); /* null = head coach */
    var list = [
      F('plans', 'book', 'training', 'Trainingspläne', 'خطط التدريب', 'Training plans',
        'Einheiten planen & veröffentlichen', 'خطط الجلسات ونشرها', 'Plan & publish sessions',
        'plan plane einheit session خطه خطط جلسه plan training', { tab: 'training', sel: '#plans' }),
      F('marked', 'check', 'training', 'Markierte Übung', 'التمرين المعلّم', 'Marked drill',
        'Übung für die nächste Einheit', 'تمرين الجلسة الجاية', 'Drill for the next session',
        'ubung drill markiert تمرين معلم drill', { tab: 'training', sel: '#marked' }),
      F('generator', 'list', 'training', 'Session-Generator', 'مولّد الجلسات', 'Session generator',
        'Komplette Einheit bauen lassen', 'بناء جلسة كاملة', 'Build a complete session',
        'generator einheit bauen توليد جلسه generate session', { tab: 'training', sel: '#genBtn' }),
      F('adaptive', 'users', 'training', 'Einheit nach Zusagen', 'جلسة حسب المؤكدين', 'Session by confirmations',
        'Gruppen an die Spielerzahl anpassen', 'تعديل المجموعات حسب العدد', 'Adapt groups to player count',
        'zusagen adaptiv spielerzahl مؤكدين عدد confirmations adaptive', { tab: 'training', sel: '#adBoard' }),
      F('season', 'cal', 'training', 'Saisonplan', 'خطة الموسم', 'Season plan',
        '12 Wochen mit steigenden Themen', '12 أسبوعاً بمواضيع متدرجة', '12 weeks, rising topics',
        'saison saisonplan wochen موسم فصل اسابيع season weeks', { tab: 'training', sel: '#spMeta' }),
      F('library', 'book', 'training', 'Übungsbibliothek (114)', 'مكتبة التمارين (114)', 'Drill library (114)',
        'Alle Übungen mit Erklärung', 'كل التمارين بشرحها', 'All drills with explanations',
        'bibliothek ubungen 114 مكتبة تمارين library drills exercises', { tab: 'training', sel: '#library' }),
      F('voice', 'mic', 'training', 'Sprachassistent', 'المساعد الصوتي', 'Voice assistant',
        'Einheit per Sprache ansagen', 'جلسة بالأمر الصوتي', 'Dictate a session by voice',
        'sprache stimme mikrofon صوت مساعد voice microphone', { tab: 'training', sel: '#f7Voice' }),
      F('calendar', 'cal', 'training', 'Trainingskalender', 'تقويم التدريب', 'Training calendar',
        'Termine, Zusagen, Absagen', 'المواعيد والردود والإلغاء', 'Dates, replies, cancellations',
        'kalender termine training تقويم مواعيد calendar dates', { tab: 'kalender', sel: '#calGrid' }),
      F('addsession', 'cal', 'training', 'Termin hinzufügen / absagen', 'إضافة موعد / إلغاء تمرين', 'Add date / cancel training',
        'Training anlegen oder absagen', 'إنشاء تمرين أو إلغاؤه', 'Create or cancel a session',
        'termin hinzufugen absagen الغاء اضافه موعد cancel add date', { tab: 'kalender', sel: '#calAddBtn' }),
      F('players', 'users', 'team', 'Spieler', 'اللاعبون', 'Players',
        'Liste deines Teams', 'قائمة فريقك', 'Your team list',
        'spieler kader liste لاعبين قائمه players roster squad', { tab: 'team', sel: '#roster' }),
      F('requests', 'user', 'team', 'Anfragen freigeben', 'قبول الطلبات', 'Approve requests',
        'Spieler- & Elternkonten', 'حسابات اللاعبين والأهل', 'Player & parent accounts',
        'anfragen freigabe konto طلبات قبول حساب requests approve accounts', { tab: 'team', sel: '#requests' }),
      F('usernames', 'key', 'team', 'Benutzernamen', 'أسماء الدخول', 'Usernames',
        'Suchen, kopieren, senden', 'بحث ونسخ وإرسال', 'Search, copy, send',
        'benutzernamen login اسماء دخول usernames logins', { href: 'usernames.html' }),
      F('attendance', 'check', 'team', 'Anwesenheit bestätigen', 'تأكيد الحضور', 'Confirm attendance',
        'Ein Tipp nach dem Training', 'كبسة بعد التمرين', 'One tap after training',
        'anwesenheit da gewesen غياب حضور attendance present register', { tab: 'kalender', sel: '#cuRegisterWrap' }),
      F('replies', 'msg', 'team', 'Rückmeldungen (Zusagen)', 'ردود الحضور', 'Attendance replies',
        'Wer kommt, wer fehlt, wer offen', 'مين جاي ومين غايب ومين ما رد', 'Coming, absent, open',
        'ruckmeldungen zusagen absagen ردود تأكيد اعتذار replies rsvp', { tab: 'kalender', sel: '#rsvpBoard' }),
      F('insights', 'chart', 'team', 'Zusagen & Verlauf', 'الردود والتقدم', 'Replies & progress',
        'Kreis, Anwesenheit, markierte Übung', 'الدائرة والحضور والتمرين المعلّم', 'Donut, attendance, marked drill',
        'verlauf statistik kreis تقدم احصائيات progress stats donut', { tab: 'team', sel: '#insights' }),
      F('absence', 'cal', 'team', 'Lange Abwesenheit', 'الغياب الطويل', 'Long absence',
        'Urlaub, Verletzung, Sonstiges', 'إجازة أو إصابة أو غيره', 'Holiday, injury, other',
        'abwesenheit urlaub verletzung غياب اجازه اصابه absence holiday injury', { tab: 'mehr', sel: '#f7Abs' }),
      F('trial', 'user', 'team', 'Probespieler & Warteliste', 'لاعبو التجربة والانتظار', 'Trial players & waiting list',
        'Schnuppern und Wartende führen', 'متابعة التجربة والمنتظرين', 'Manage trials and waiting',
        'probe warteliste schnuppern تجربه انتظار trial waiting', { tab: 'mehr', sel: '#f7Trial' }),
      F('tasks', 'list', 'team', 'Aufgaben', 'المهام', 'Tasks',
        'To-dos für dein Team', 'مهام فريقك', 'To-dos for your team',
        'aufgaben todo مهام tasks todos', { tab: 'mehr', sel: '#tasks' }),
      F('lineup', 'list', 'team', 'Aufstellung / Notizen', 'التشكيلة / ملاحظات', 'Line-up / notes',
        'Aufstellung und Notizen', 'التشكيلة والملاحظات', 'Line-up and notes',
        'aufstellung notizen تشكيله ملاحظات lineup notes', { tab: 'mehr', sel: '#lineup' }),
      F('messages', 'msg', 'team', 'Nachrichten', 'الرسائل', 'Messages',
        'An Spieler schreiben, privat', 'كتابة للاعبين بخصوصية', 'Write to players, privately',
        'nachrichten schreiben chat رسائل كتابه messages chat write', { tab: 'nachrichten', sel: '#inbox' }),
      F('matchday', 'ball', 'match', 'Matchday live', 'المباراة مباشرة', 'Matchday live',
        'Live-Ergebnis, Tore, Wechsel', 'نتيجة مباشرة وأهداف وتبديلات', 'Live score, goals, subs',
        'matchday live spiel ergebnis مباراه مباشره نتيجه live match score', { tab: 'mehr', sel: '#f7Live' }),
      F('matches', 'trophy', 'match', 'Spiele & Ergebnisse', 'المباريات والنتائج', 'Matches & results',
        'Aufstellung, Torschützen, Wechsel', 'تشكيلة وهدافون وتبديلات', 'Line-up, scorers, subs',
        'spiele ergebnisse tore مباريات نتائج اهداف matches results goals', { tab: 'mehr', sel: '#cuMatches' }),
      F('dfb', 'list', 'match', 'DFB-Spielplan (fussball.de)', 'جدول الاتحاد DFB', 'DFB schedule (fussball.de)',
        'Offizieller Spielplan & Tabelle', 'الجدول والترتيب الرسمي', 'Official schedule & table',
        'dfb fussball spielplan tabelle اتحاد جدول ترتيب federation schedule table', { tab: 'mehr', sel: '#f7Dfb' }),
      F('push', 'bell', 'system', 'Benachrichtigungen', 'الإشعارات', 'Notifications',
        'Antworten & Nachrichten aufs Handy', 'الردود والرسائل على الموبايل', 'Replies & messages on your phone',
        'benachrichtigungen push erinnerung اشعارات تنبيه notifications push reminder', { fn: 'pushCoach' }),
      F('callink', 'cal', 'system', 'Kalender-Abo (privater Link)', 'اشتراك التقويم (رابط خاص)', 'Calendar subscription (private link)',
        'Termine automatisch im Handy-Kalender', 'المواعيد تلقائياً بتقويم الموبايل', 'Dates automatically in your phone calendar',
        'kalender abo ics link abonnieren اشتراك تقويم رابط calendar subscription ics', { view: 'more', sel: '#enCalCard' }),
      F('archive', 'save', 'system', 'Saisonarchiv', 'أرشيف الموسم', 'Season archive',
        'Saison sichern & ansehen', 'حفظ الموسم وعرضه', 'Save & view the season',
        'archiv saison sichern ارشيف موسم archive season backup', { tab: 'mehr', sel: '#f7Arch' }),
      F('language', 'list', 'system', 'Sprache', 'اللغة', 'Language',
        'Deutsch / العربية / English', 'ألماني / عربي / إنجليزي', 'German / Arabic / English',
        'sprache language لغه deutsch arabisch english', { fn: 'language' }),
      F('guide', 'eye', 'system', 'Anleitung (?)', 'الدليل (؟)', 'Guide (?)',
        'Die Karten-Anleitung noch einmal', 'دليل البطاقات مرة تانية', 'Replay the card guide',
        'anleitung hilfe guide دليل مساعده help guide', { fn: 'guide' }),
      F('classic', 'list', 'system', UI.de.classic, UI.ar.classic, UI.en.classic,
        UI.de.classicSub, UI.ar.classicSub, UI.en.classicSub,
        'klassisch alt alles classic قديم', { tab: 'mehr', sel: '#tasks' }),
      F('refresh', 'check', 'system', 'Aktualisieren', 'تحديث', 'Refresh',
        'Daten neu laden', 'إعادة تحميل البيانات', 'Reload data',
        'aktualisieren neu laden تحديث refresh reload', { fn: 'refreshCoach' }),
      F('logout', 'x', 'system', 'Abmelden', 'تسجيل الخروج', 'Log out',
        'Auf diesem Gerät abmelden', 'الخروج من هالجهاز', 'Log out on this device',
        'abmelden logout خروج log out sign out', { fn: 'logoutCoach' })
    ];
    /* Money / evaluation / export / game / permissions: head coach, or
       assistant only with the matching permission flag. */
    if (!p || p.evaluations_view) list.splice(15, 0,
      F('development', 'chart', 'team', 'Entwicklung (alle 6 Wochen)', 'التطور (كل 6 أسابيع)', 'Development (every 6 weeks)',
        'Bewertungen deiner Spieler', 'تقييمات لاعبيك', 'Your players’ evaluations',
        'entwicklung bewertung تطور تقييم development evaluation', { tab: 'mehr', sel: '#cuDev' }));
    if (!p) list.push(
      F('assistantperms', 'shield', 'team', 'Rechte meiner Co-Trainer', 'صلاحيات مساعديني', 'Assistant permissions',
        'Wer darf was ändern', 'مين بيقدر يعدّل شو', 'Who may change what',
        'rechte co-trainer assistent صلاحيات مساعد permissions assistant rights', { view: 'more', sel: '#enPermCard' }));
    if (!p || p.kasse_view) list.push(
      F('kasse', 'euro', 'money', 'Teamkasse', 'كاسة الفريق', 'Team cash box',
        'Stand, Einnahmen, Ausgaben', 'الرصيد والدخل والمصروف', 'Balance, income, expenses',
        'kasse teamkasse geld مصاري كاسه صندوق cash money box', { tab: 'mehr', sel: '#kasseSection' }));
    if (!p || p.fees_view) list.push(
      F('fees', 'euro', 'money', 'Beiträge', 'الرسوم', 'Fees',
        'Bezahlt / offen je Spieler', 'مدفوع أو مفتوح لكل لاعب', 'Paid / open per player',
        'beitrage beitrag bezahlt رسوم اشتراك مدفوع fees paid contributions', { tab: 'mehr', sel: '#cuFees' }));
    if (!p || p.export) list.push(
      F('export', 'save', 'money', 'Export (CSV/PDF)', 'التصدير (CSV/PDF)', 'Export (CSV/PDF)',
        'Anwesenheit & Beiträge als Datei', 'الحضور والرسوم كملف', 'Attendance & fees as a file',
        'export csv pdf datei تصدير ملف export file download', { tab: 'mehr', sel: '#f7Export' }));
    var game = document.getElementById('gameSection');
    if (!p && game && !game.hidden) list.push(
      F('game', 'trophy', 'match', 'Spiel klug (Trainer-Ansicht)', 'العب بذكاء (عرض المدرب)', 'Play smart (coach view)',
        'Punkte, Schwächen, Übung vorschlagen', 'نقاط ونقاط ضعف وتمرين مقترح', 'Points, weaknesses, drill suggestion',
        'spiel klug punkte لعبه نقاط game points tactics', { tab: 'mehr', sel: '#gameSection' }));
    return list;
  }

  function kidFeatures() {
    var list = [
      F('nexttraining', 'run', 'training', 'Unser nächstes Training', 'تمريننا الجاي', 'Our next training',
        'Übung, Zeit und Ort', 'التمرين والوقت والمكان', 'Drill, time and place',
        'training ubung تمرين جلسه training drill', { view: 'training' }),
      F('anmeldung', 'check', 'training', 'Anmeldung: Kommst du?', 'الحضور: جاي؟', 'Attendance: are you coming?',
        'Zu- oder Absage mit einem Tipp', 'تأكيد أو اعتذار بكبسة', 'Confirm or decline with one tap',
        'anmeldung zusage absage حضور تأكيد اعتذار attendance confirm decline', { view: 'anmeldung' }),
      F('plan', 'cal', 'training', 'Mein Plan (Termine)', 'خطتي (المواعيد)', 'My plan (dates)',
        'Trainings und Spiele', 'التمارين والمباريات', 'Trainings and matches',
        'plan termine kalender خطه مواعيد تقويم plan dates calendar', { view: 'plan' }),
      F('feedback', 'chart', 'training', 'Wie war das Training?', 'كيف كان التمرين؟', 'How was training?',
        'Deine Rückmeldung an den Trainer', 'رأيك لمدربك', 'Your feedback to the coach',
        'feedback ruckmeldung رأي تقييم feedback how was', { view: 'feedback' }),
      F('profile', 'user', 'team', 'Mein Profil', 'بروفايلي', 'My profile',
        'Anwesenheit und deine Daten', 'حضورك وبياناتك', 'Attendance and your data',
        'profil anwesenheit بروفايل حضور profile attendance', { view: 'home', sel: '.profilecard' }),
      F('development', 'chart', 'team', 'Meine Entwicklung', 'تطوري', 'My development',
        'Was dein Trainer sieht', 'شو بيشوف مدربك', 'What your coach sees',
        'entwicklung bewertung تطور تقييم development evaluation', { view: 'home', sel: '#cuFamily' }),
      F('messages', 'msg', 'team', 'Nachrichten an den Trainer', 'رسائل للمدرب', 'Messages to the coach',
        'Privat, ohne Telefonnummer', 'بخصوصية وبلا رقم تلفون', 'Private, no phone number',
        'nachrichten trainer schreiben رسائل مدرب messages coach write', { view: 'messages' }),
      F('matches', 'trophy', 'match', 'Unsere Spiele', 'مبارياتنا', 'Our matches',
        'Ergebnisse und Aufstellung', 'النتائج والتشكيلة', 'Results and line-up',
        'spiele ergebnisse مباريات نتائج matches results', { view: 'home', sel: '#cuFamily' }),
      F('dfb', 'list', 'match', 'DFB-Spielplan', 'جدول الاتحاد DFB', 'DFB schedule',
        'Offizieller Spielplan & Tabelle', 'الجدول والترتيب الرسمي', 'Official schedule & table',
        'dfb spielplan tabelle اتحاد جدول federation schedule', { view: 'home', sel: '#f7FamilyDfb' }),
      F('fee', 'euro', 'money', 'Mein Beitrag', 'رسمي', 'My fee',
        'Bezahlt oder offen', 'مدفوع أو مفتوح', 'Paid or open',
        'beitrag bezahlt رسم اشتراك fee paid', { view: 'home', sel: '#cuFamily' }),
      F('callink', 'cal', 'system', 'Kalender-Abo (privater Link)', 'اشتراك التقويم (رابط خاص)', 'Calendar subscription (private link)',
        'Termine automatisch im Handy-Kalender', 'المواعيد تلقائياً بتقويم الموبايل', 'Dates automatically in your phone calendar',
        'kalender abo ics link اشتراك تقويم رابط calendar subscription', { fn: 'moreCal' }),
      F('push', 'bell', 'system', 'Benachrichtigungen', 'الإشعارات', 'Notifications',
        'Erinnerung ans Training', 'تذكير بالتمرين', 'Training reminders',
        'benachrichtigungen erinnerung اشعارات تذكير notifications reminders', { view: 'home', sel: '#push-card' }),
      F('theme', 'eye', 'system', 'Aussehen (Design)', 'المظهر (التصميم)', 'Appearance (theme)',
        'Farben der App wählen', 'اختيار ألوان التطبيق', 'Choose app colours',
        'aussehen design farbe مظهر تصميم الوان theme appearance colours', { view: 'home', sel: '.themecard' }),
      F('language', 'list', 'system', 'Sprache (Suche & Menü)', 'اللغة (البحث والقائمة)', 'Language (search & menu)',
        'Deutsch / العربية / English', 'ألماني / عربي / إنجليزي', 'German / Arabic / English',
        'sprache language لغه', { fn: 'moreLang' }),
      F('guide', 'eye', 'system', 'Anleitung (?)', 'الدليل (؟)', 'Guide (?)',
        'Die Karten-Anleitung noch einmal', 'دليل البطاقات مرة تانية', 'Replay the card guide',
        'anleitung hilfe دليل مساعده guide help', { fn: 'guide' }),
      F('logout', 'x', 'system', 'Abmelden', 'تسجيل الخروج', 'Log out',
        'Auf diesem Gerät abmelden', 'الخروج من هالجهاز', 'Log out on this device',
        'abmelden logout خروج log out', { view: 'home', sel: '.logout' })
    ];
    if (S.homeTeam) list.splice(7, 0,
      F('spielklug', 'ball', 'match', 'Spiel klug!', 'العب بذكاء!', 'Play smart!',
        'Punkte, Aufgaben, Herausforderungen', 'نقاط ومهام وتحديات', 'Points, tasks, challenges',
        'spiel klug spielen punkte لعبه نقاط game play points', { href: 'spiel-klug/' }));
    return list;
  }

  function parentFeatures() {
    return [
      F('termine', 'cal', 'training', 'Termine & antworten', 'المواعيد والرد', 'Dates & reply',
        'Training und Spiele, Zu-/Absage', 'تمارين ومباريات وتأكيد أو اعتذار', 'Training and matches, confirm/decline',
        'termine antworten zusage absage مواعيد رد تأكيد dates reply confirm', { view: 'termine' }),
      F('profile', 'user', 'team', 'Profil meines Kindes', 'بروفايل ابني', 'My child’s profile',
        'Nur Ihr Kind, keine anderen', 'ابنكن بس، لا غيره', 'Only your child, nobody else',
        'profil kind بروفايل ابني profile child', { view: 'profil', sel: '#profil-body' }),
      F('attendance', 'check', 'team', 'Anwesenheit', 'الحضور', 'Attendance',
        'Wie oft Ihr Kind dabei war', 'كم مرة كان ابنكن موجود', 'How often your child attended',
        'anwesenheit dabei حضور موجود attendance present', { view: 'profil', sel: '#profil-body' }),
      F('development', 'chart', 'team', 'Entwicklung', 'التطور', 'Development',
        'Einschätzung des Trainers', 'تقييم المدرب', 'The coach’s assessment',
        'entwicklung bewertung تطور تقييم development evaluation', { view: 'profil', sel: '#cuFamily' }),
      F('matches', 'trophy', 'match', 'Spiele & Ergebnisse', 'المباريات والنتائج', 'Matches & results',
        'Ergebnis und Aufstellung', 'النتيجة والتشكيلة', 'Result and line-up',
        'spiele ergebnisse مباريات نتائج matches results', { view: 'profil', sel: '#cuFamily' }),
      F('dfb', 'list', 'match', 'DFB-Spielplan', 'جدول الاتحاد DFB', 'DFB schedule',
        'Offizieller Spielplan & Tabelle', 'الجدول والترتيب الرسمي', 'Official schedule & table',
        'dfb spielplan tabelle اتحاد جدول federation schedule', { view: 'profil', sel: '#f7FamilyDfb' }),
      F('fee', 'euro', 'money', 'Beitrag meines Kindes', 'رسم ابني', 'My child’s fee',
        'Bezahlt oder offen, falls freigegeben', 'مدفوع أو مفتوح إن فعّله المدرب', 'Paid or open, if enabled',
        'beitrag bezahlt رسم اشتراك fee paid', { view: 'profil', sel: '#cuFamily' }),
      F('callink', 'cal', 'system', 'Kalender-Abo (privater Link)', 'اشتراك التقويم (رابط خاص)', 'Calendar subscription (private link)',
        'Termine automatisch im Handy-Kalender', 'المواعيد تلقائياً بتقويم الموبايل', 'Dates automatically in your phone calendar',
        'kalender abo ics link اشتراك تقويم رابط calendar subscription', { view: 'more', sel: '#enCalCard' }),
      F('push', 'bell', 'system', 'Benachrichtigungen', 'الإشعارات', 'Notifications',
        'Erinnerungen und Absagen', 'التذكير والإلغاء', 'Reminders and cancellations',
        'benachrichtigungen erinnerung اشعارات تذكير notifications reminders', { view: 'profil', sel: '#pushCardParent' }),
      F('language', 'list', 'system', 'Sprache (Suche & Menü)', 'اللغة (البحث والقائمة)', 'Language (search & menu)',
        'Deutsch / العربية / English', 'ألماني / عربي / إنجليزي', 'German / Arabic / English',
        'sprache language لغه', { view: 'more', sel: '#enLangCard' }),
      F('guide', 'eye', 'system', 'Anleitung (?)', 'الدليل (؟)', 'Guide (?)',
        'Die Karten-Anleitung noch einmal', 'دليل البطاقات مرة تانية', 'Replay the card guide',
        'anleitung hilfe دليل مساعده guide help', { fn: 'guide' }),
      F('logout', 'x', 'system', 'Abmelden', 'تسجيل الخروج', 'Log out',
        'Auf diesem Gerät abmelden', 'الخروج من هالجهاز', 'Log out on this device',
        'abmelden logout خروج log out', { fn: 'logoutParent' })
    ];
  }

  function adminFeatures() {
    return [
      F('teams', 'users', 'team', 'Teams', 'الفرق', 'Teams',
        'Alle Teams des Vereins', 'كل فرق النادي', 'All club teams',
        'teams mannschaften فرق teams squads', { scroll: '#teams' }),
      F('coaches', 'user', 'team', 'Trainer', 'المدربون', 'Coaches',
        'Konten aktivieren / deaktivieren', 'تفعيل أو تعطيل الحسابات', 'Enable / disable accounts',
        'trainer konten مدربين حسابات coaches accounts', { scroll: '#coaches' }),
      F('createteam', 'users', 'team', 'Team erstellen', 'إنشاء فريق', 'Create team',
        'Neues Team mit Code', 'فريق جديد مع كود', 'New team with code',
        'team erstellen neu انشاء فريق create team new', { scroll: '#newTeamName' }),
      F('invite', 'key', 'team', 'Trainer einladen', 'دعوة مدرب', 'Invite coach',
        'Einladungslink je Team', 'رابط دعوة لكل فريق', 'Invitation link per team',
        'einladen einladung دعوه invite invitation', { scroll: '#teams' }),
      F('usernames', 'key', 'team', 'Benutzernamen der Spieler', 'أسماء دخول اللاعبين', 'Player usernames',
        'Suchen und kopieren, keine PINs', 'بحث ونسخ، بلا PIN', 'Search and copy, no PINs',
        'benutzernamen spieler اسماء دخول لاعبين usernames players', { href: 'usernames.html' }),
      F('signups', 'check', 'requests', 'Anmeldungen freigeben', 'قبول طلبات التسجيل', 'Approve registrations',
        'Neue Trainer warten auf Freigabe', 'مدربون جدد بيستنوا القبول', 'New coaches waiting for approval',
        'anmeldungen freigabe طلبات قبول registrations approve signup', { scroll: '#signupRequests' }),
      F('signuplink', 'key', 'requests', 'Anmeldelink für Trainer', 'رابط تسجيل المدربين', 'Coach sign-up link',
        'Für WhatsApp kopieren', 'نسخ للواتساب', 'Copy for WhatsApp',
        'anmeldelink whatsapp رابط تسجيل sign-up link whatsapp', { scroll: '#signupLink' }),
      F('parentlink', 'key', 'requests', 'Elternbereich-Link (U10)', 'رابط الأهل (U10)', 'Parents’ link (U10)',
        'Für Eltern der Jüngsten', 'لأهل الصغار', 'For parents of the youngest',
        'eltern link u10 رابط اهل parents link', { scroll: '#parentLink' }),
      F('invites', 'list', 'requests', 'Offene Einladungen', 'الدعوات المفتوحة', 'Open invitations',
        'Links widerrufen', 'إلغاء الروابط', 'Revoke links',
        'einladungen offen widerrufen دعوات مفتوحه invitations open revoke', { scroll: '#invites' }),
      F('stats', 'chart', 'report', 'Club-Statistik', 'إحصائيات النادي', 'Club statistics',
        'Spieler, Trainer, Anwesenheit', 'لاعبون ومدربون وحضور', 'Players, coaches, attendance',
        'statistik zahlen احصائيات ارقام statistics numbers', { scroll: '#clubStats' }),
      F('tracking', 'chart', 'report', 'Trainings-Verlauf je Team', 'تقدم تدريب كل فريق', 'Training progress per team',
        'Anwesenheit und Planfortschritt', 'الحضور وتقدم الخطة', 'Attendance and plan progress',
        'verlauf fortschritt تقدم progress tracking', { scroll: '#insights' }),
      F('report', 'list', 'report', 'Wochenbericht', 'التقرير الأسبوعي', 'Weekly report',
        'Hinweise, die Aufmerksamkeit brauchen', 'تنبيهات بتحتاج انتباه', 'Notes that need attention',
        'wochenbericht bericht تقرير اسبوعي weekly report', { scroll: '#cuReport' }),
      F('backup', 'save', 'system', 'Sicherung', 'النسخ الاحتياطي', 'Backup',
        'Stand und Wiederherstellung', 'الحالة والاسترجاع', 'Status and restore',
        'sicherung backup نسخ احتياطي backup restore', { scroll: '#cuBackup' }),
      F('language', 'list', 'system', 'Sprache', 'اللغة', 'Language',
        'Deutsch / العربية / English', 'ألماني / عربي / إنجليزي', 'German / Arabic / English',
        'sprache language لغه', { fn: 'language' }),
      F('guide', 'eye', 'system', 'Anleitung (?)', 'الدليل (؟)', 'Guide (?)',
        'Die Karten-Anleitung noch einmal', 'دليل البطاقات مرة تانية', 'Replay the card guide',
        'anleitung hilfe دليل مساعده guide help', { fn: 'guide' }),
      F('classic', 'list', 'system', UI.de.classic, UI.ar.classic, UI.en.classic,
        UI.de.classicSub, UI.ar.classicSub, UI.en.classicSub,
        'klassisch alt alles classic قديم', { scroll: '#teams' }),
      F('refresh', 'check', 'system', 'Aktualisieren', 'تحديث', 'Refresh',
        'Daten neu laden', 'إعادة تحميل البيانات', 'Reload data',
        'aktualisieren تحديث refresh reload', { fn: 'refreshAdmin' }),
      F('logout', 'x', 'system', 'Abmelden', 'تسجيل الخروج', 'Log out',
        'Auf diesem Gerät abmelden', 'الخروج من هالجهاز', 'Log out on this device',
        'abmelden logout خروج log out', { fn: 'logoutAdmin' })
    ];
  }

  function ownerFeatures() {
    return [
      F('teams', 'users', 'team', 'الفرق', 'الفرق', 'Teams',
        'كل فرق النادي', 'كل فرق النادي', 'All club teams',
        'teams فرق mannschaften', { scroll: '#teams' }),
      F('coaches', 'user', 'team', 'المدربون', 'المدربون', 'Coaches',
        'التحكم بحسابات المدربين', 'التحكم بحسابات المدربين', 'Control coach accounts',
        'trainer مدربين coaches konten حسابات', { scroll: '#coaches' }),
      F('admins', 'shield', 'control', 'إدارة النادي', 'إدارة النادي', 'Club management',
        'دعوة أو تعطيل الإدارة', 'دعوة أو تعطيل الإدارة', 'Invite or disable management',
        'admin clubleitung اداره نادي management', { scroll: '#admins' }),
      F('signups', 'check', 'requests', 'طلبات بانتظار الموافقة', 'طلبات بانتظار الموافقة', 'Pending requests',
        'تسجيلات جديدة', 'تسجيلات جديدة', 'New registrations',
        'anfragen طلبات requests signup تسجيل', { scroll: '#signups' }),
      F('invites', 'list', 'requests', 'الدعوات المفتوحة', 'الدعوات المفتوحة', 'Open invitations',
        'روابط الدعوة الحالية', 'روابط الدعوة الحالية', 'Current invitation links',
        'einladungen دعوات invitations', { scroll: '#invites' }),
      F('links', 'key', 'requests', 'روابط النادي', 'روابط النادي', 'Club links',
        'روابط الأولاد والمدربين والإدارة', 'روابط الأولاد والمدربين والإدارة', 'Kids, coaches, management links',
        'links رابط روابط share مشاركه', { scroll: '#clubLinks' }),
      F('usernames', 'key', 'team', 'أسماء دخول اللاعبين', 'أسماء دخول اللاعبين', 'Player usernames',
        'بحث ونسخ، بلا PIN', 'بحث ونسخ، بلا PIN', 'Search and copy, no PINs',
        'benutzernamen اسماء دخول usernames', { href: '../usernames.html' }),
      F('stats', 'chart', 'report', 'إحصائيات سريعة', 'إحصائيات سريعة', 'Quick statistics',
        'أرقام النادي بنظرة وحدة', 'أرقام النادي بنظرة وحدة', 'Club numbers at a glance',
        'statistik احصائيات statistics zahlen ارقام', { scroll: '#stats' }),
      F('recovery', 'key', 'control', 'رمز استرجاع كلمة السر', 'رمز استرجاع كلمة السر', 'Password recovery code',
        'رمزك خارج الموبايل', 'رمزك خارج الموبايل', 'Your code outside the phone',
        'recovery استرجاع رمز code passwort كلمه سر', { scroll: '#recoveryState' }),
      F('tools', 'shield', 'control', 'أدوات حل المشاكل', 'أدوات حل المشاكل', 'Troubleshooting tools',
        'تنظيف وتأكد من السجل', 'تنظيف وتأكد من السجل', 'Cleanup and registry check',
        'tools ادوات مشاكل cleanup تنظيف fix اصلاح', { scroll: '[data-fix]' }),
      F('audit', 'list', 'control', 'سجل التغييرات', 'سجل التغييرات', 'Change log',
        'كل إجراء مسجل', 'كل إجراء مسجل', 'Every action is logged',
        'audit سجل تغييرات log protokoll', { scroll: '#audit' }),
      F('coachapp', 'ball', 'system', 'تطبيق المدرب', 'تطبيق المدرب', 'Coach app',
        'صفحتك كمدرب فريقك', 'صفحتك كمدرب فريقك', 'Your page as team coach',
        'trainer مدرب coach app تطبيق', { href: './' }),
      F('adminpage', 'shield', 'system', 'صفحة إدارة النادي', 'صفحة إدارة النادي', 'Club management page',
        'كما تراها الإدارة', 'كما تراها الإدارة', 'As management sees it',
        'admin اداره management clubleitung', { href: '/club-admin.html' }),
      F('language', 'list', 'system', 'اللغة', 'اللغة', 'Language',
        'Deutsch / العربية / English', 'Deutsch / العربية / English', 'German / Arabic / English',
        'sprache لغه language', { scroll: '#langSwitch' }),
      F('guide', 'eye', 'system', 'الدليل (؟)', 'الدليل (؟)', 'Guide (?)',
        'دليل البطاقات مرة تانية', 'دليل البطاقات مرة تانية', 'Replay the card guide',
        'anleitung دليل guide hilfe مساعده', { fn: 'guide' }),
      F('classic', 'list', 'system', UI.ar.classic, UI.ar.classic, UI.en.classic,
        UI.ar.classicSub, UI.ar.classicSub, UI.en.classicSub,
        'klassisch قديم classic', { scroll: '#clubLinks' }),
      F('refresh', 'check', 'system', 'تحديث', 'تحديث', 'Refresh',
        'إعادة تحميل البيانات', 'إعادة تحميل البيانات', 'Reload data',
        'aktualisieren تحديث refresh', { fn: 'refreshOwner' })
    ];
  }

  function features() {
    if (PAGE_ROLE === 'coach') return coachFeatures();
    if (PAGE_ROLE === 'kid') return kidFeatures();
    if (PAGE_ROLE === 'parent') return parentFeatures();
    if (PAGE_ROLE === 'admin') return adminFeatures();
    if (PAGE_ROLE === 'owner') return ownerFeatures();
    return [];
  }
  function featureById(id) {
    var list = features();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function defaultQuick() {
    if (PAGE_ROLE === 'coach') return ['attendance', 'plans', 'messages', 'matchday'];
    if (PAGE_ROLE === 'kid') return S.homeTeam
      ? ['anmeldung', 'spielklug', 'nexttraining', 'messages']
      : ['anmeldung', 'nexttraining', 'plan', 'messages'];
    if (PAGE_ROLE === 'parent') return ['termine', 'profile', 'callink', 'development'];
    if (PAGE_ROLE === 'admin') return ['signups', 'teams', 'report', 'usernames'];
    if (PAGE_ROLE === 'owner') return ['signups', 'teams', 'coaches', 'links'];
    return [];
  }
  function pinKey() { return 'hc_easy_pins:' + PAGE_ROLE + ':' + (S.userId || 'me'); }
  function pins() {
    try {
      var v = JSON.parse(lsGet(pinKey()) || '[]');
      return Array.isArray(v) ? v.filter(function (id) { return !!featureById(id); }) : [];
    } catch (e) { return []; }
  }
  function togglePin(id) {
    var list = pins();
    var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    else { list.unshift(id); list = list.slice(0, 4); }
    lsSet(pinKey(), JSON.stringify(list));
    refreshDynamic();
  }
  function quickFeatures() {
    var out = [], seen = {};
    pins().concat(defaultQuick()).forEach(function (id) {
      if (out.length >= 4 || seen[id]) return;
      var f = featureById(id);
      if (f) { out.push(f); seen[id] = 1; }
    });
    return out;
  }

  /* ---------- shared rendering ---------- */
  function rootAttrs() {
    return ' dir="' + (lang() === 'ar' ? 'rtl' : 'ltr') + '" lang="' + lang() + '"';
  }
  var SEARCH_PH = {
    coach: { de: 'Suchen: Spieler, Kasse, Übung …', ar: 'دوّر: لاعب، كاسة، تمرين …', en: 'Search: player, cash box, drill …' },
    kid: { de: 'Suchen: Training, Spiel, Nachricht …', ar: 'دوّر: تمرين، لعبة، رسالة …', en: 'Search: training, game, message …' },
    parent: { de: 'Suchen: Termin, Beitrag, Profil …', ar: 'دوّر: موعد، رسم، بروفايل …', en: 'Search: date, fee, profile …' },
    admin: { de: 'Suchen: Team, Trainer, Bericht …', ar: 'دوّر: فريق، مدرب، تقرير …', en: 'Search: team, coach, report …' },
    owner: { de: 'Suchen: Team, Trainer, طلبات …', ar: 'دوّر: فريق، مدرب، طلبات …', en: 'Search: team, coach, requests …' }
  };
  function searchHTML() {
    var ph = pick(SEARCH_PH[PAGE_ROLE] || {}) || t('searchPh');
    return '<div class="en-root en-search" data-en="search"' + rootAttrs() + '>' +
      '<div class="en-searchbox">' + icon('search') +
      '<input type="search" data-en-search autocomplete="off" enterkeyhint="search" ' +
      'placeholder="' + esc(ph) + '" aria-label="' + esc(ph) + '"></div>' +
      '<div class="en-results" data-en-results hidden></div></div>';
  }
  function bindSearch(root) {
    var input = root.querySelector('[data-en-search]');
    var box = root.querySelector('[data-en-results]');
    if (!input || input.dataset.enBound) return;
    input.dataset.enBound = '1';
    function render() {
      var q = norm(input.value);
      if (!q) { box.hidden = true; box.innerHTML = ''; return; }
      var hits = features().filter(function (f) {
        var hay = norm(f.label.de + ' ' + f.label.ar + ' ' + f.label.en + ' ' +
          f.sub.de + ' ' + f.sub.ar + ' ' + f.sub.en + ' ' + f.syn + ' ' +
          pick(GROUPS[f.group]));
        return q.split(' ').every(function (w) { return hay.indexOf(w) >= 0; });
      }).slice(0, 8);
      box.hidden = false;
      box.innerHTML = hits.length ? hits.map(function (f) {
        return '<button type="button" class="en-result" data-en-go="' + f.id + '">' +
          '<span class="en-ic">' + icon(f.icon) + '</span><span><b>' + esc(pick(f.label)) +
          '</b><small>' + esc(pick(GROUPS[f.group])) + ' · ' + esc(pick(f.sub)) +
          '</small></span></button>';
      }).join('') : '<div class="en-noresult">' + esc(t('noResult')) + '</div>';
      box.querySelectorAll('[data-en-go]').forEach(function (b) {
        b.onclick = function () {
          var f = featureById(b.getAttribute('data-en-go'));
          input.value = ''; box.hidden = true; input.blur();
          if (f) goFeature(f);
        };
      });
    }
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var first = box.querySelector('[data-en-go]');
        if (first) first.click();
      } else if (e.key === 'Escape') { input.value = ''; render(); input.blur(); }
    });
  }
  function quickHTML() {
    return '<div class="en-kicker">' + esc(t('quick')) + '</div><div class="en-quickgrid">' +
      quickFeatures().map(function (f) {
        return '<button type="button" class="en-quick" data-en-go="' + f.id + '">' +
          '<span class="en-ic">' + icon(f.icon) + '</span><b>' + esc(pick(f.label)) +
          '</b><small>' + esc(pick(f.sub)) + '</small></button>';
      }).join('') + '</div>';
  }
  function attentionItems() {
    var b = S.badges || {}, out = [];
    if (PAGE_ROLE === 'coach') {
      if (b.requests > 0) out.push({ id: 'requests', n: b.requests, text: t('requests') });
      if (b.rsvps > 0) out.push({ id: 'replies', n: b.rsvps, text: t('newReplies') });
      if (b.messages > 0) out.push({ id: 'messages', n: b.messages, text: t('newMsgs') });
    } else if (PAGE_ROLE === 'kid') {
      if (b.messages > 0) out.push({ id: 'messages', n: b.messages, text: t('newMsgs') });
      if (b.openReply) out.push({ id: 'anmeldung', n: 1, text: t('replyNow') });
    } else if (PAGE_ROLE === 'parent') {
      if (b.openReplies > 0) out.push({ id: 'termine', n: b.openReplies, text: t('openReplies') });
    } else if (PAGE_ROLE === 'admin') {
      if (b.signups > 0) out.push({ id: 'signups', n: b.signups, text: t('signupReq') });
      if (b.playerRequests > 0) out.push({ id: 'stats', n: b.playerRequests, text: t('playerReq') });
    } else if (PAGE_ROLE === 'owner') {
      if (b.signups > 0) out.push({ id: 'signups', n: b.signups, text: t('signupReq') });
    }
    return out.filter(function (x) { return !!featureById(x.id); });
  }
  function attentionHTML() {
    var items = attentionItems();
    return '<div class="en-kicker">' + esc(t('attention')) + '</div>' +
      '<div class="en-attention">' + (items.length ? items.map(function (x) {
        var f = featureById(x.id);
        return '<button type="button" class="en-att-row" data-en-go="' + x.id + '">' +
          '<span class="en-ic">' + icon(f.icon) + '</span><span><b>' + x.n + ' ' +
          esc(x.text) + '</b><small>' + esc(pick(f.label)) + '</small></span>' +
          '<span class="en-count">' + x.n + '</span></button>';
      }).join('') : '<div class="en-empty">' + esc(t('allGood')) + '</div>') + '</div>';
  }
  function bindGo(root) {
    root.querySelectorAll('[data-en-go]').forEach(function (b) {
      if (b.dataset.enBound) return;
      b.dataset.enBound = '1';
      b.onclick = function () {
        var f = featureById(b.getAttribute('data-en-go'));
        if (f) goFeature(f);
      };
    });
    root.querySelectorAll('[data-en-pin]').forEach(function (b) {
      if (b.dataset.enBound) return;
      b.dataset.enBound = '1';
      b.onclick = function () { togglePin(b.getAttribute('data-en-pin')); };
    });
  }
  function moreHTML(withCards) {
    var pinned = pins();
    var byGroup = {};
    features().forEach(function (f) {
      (byGroup[f.group] = byGroup[f.group] || []).push(f);
    });
    var html = GROUP_ORDER.filter(function (g) { return byGroup[g]; }).map(function (g) {
      return '<div class="en-group"><h3>' + esc(pick(GROUPS[g])) + '</h3><div class="en-items">' +
        byGroup[g].map(function (f) {
          var on = pinned.indexOf(f.id) >= 0;
          return '<div class="en-item">' +
            '<button type="button" class="en-item-main" data-en-go="' + f.id + '">' +
            '<span class="en-ic">' + icon(f.icon) + '</span><span><b>' + esc(pick(f.label)) +
            '</b><small>' + esc(pick(f.sub)) + '</small></span></button>' +
            '<button type="button" class="en-star' + (on ? ' on' : '') + '" data-en-pin="' + f.id +
            '" aria-label="' + esc(on ? t('unpin') : t('pin')) + '" aria-pressed="' + on + '">' +
            (on ? '★' : '☆') + '</button></div>';
        }).join('') + '</div></div>';
    }).join('');
    if (withCards) html += cardsHTML();
    return html;
  }
  function cardsHTML() {
    var html = '';
    if (PAGE_ROLE === 'coach' && !permissions() && !isPreview()) html += permCardHTML();
    if (['coach', 'kid', 'parent'].indexOf(PAGE_ROLE) >= 0 && !isPreview()) html += calCardHTML();
    if (PAGE_ROLE === 'kid' || PAGE_ROLE === 'parent') html += langCardHTML();
    return html;
  }
  function langCardHTML() {
    return '<div class="en-card" id="enLangCard"><h3>' + esc(t('langTitle')) + '</h3>' +
      '<div class="en-langrow">' + ['de', 'ar', 'en'].map(function (c) {
        return '<button type="button" data-en-lang="' + c + '"' +
          (lang() === c ? ' class="on"' : '') + '>' +
          (c === 'de' ? 'Deutsch' : c === 'ar' ? 'العربية' : 'English') + '</button>';
      }).join('') + '</div></div>';
  }
  function bindLangCard(root) {
    root.querySelectorAll('[data-en-lang]').forEach(function (b) {
      if (b.dataset.enBound) return;
      b.dataset.enBound = '1';
      b.onclick = function () {
        lsSet('hc_lang', b.getAttribute('data-en-lang'));
        rebuild();
      };
    });
  }

  /* ---------- calendar subscription card ---------- */
  function calCardHTML() {
    return '<div class="en-group"><h3>' + esc(pick(GROUPS.system)) + '</h3>' +
      '<div class="en-card" id="enCalCard"><h3>' + esc(t('calTitle')) + '</h3>' +
      '<p>' + esc(t('calText')) + '</p><div data-en-cal-body></div></div></div>';
  }
  function calFullUrl(d) {
    if (!d) return '';
    if (d.url) return String(d.url);
    if (d.url_path) {
      return /^https?:\/\//.test(d.url_path) ? d.url_path : location.origin + d.url_path;
    }
    return '';
  }
  function fmtStamp(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    var loc = lang() === 'ar' ? 'ar-u-nu-latn' : lang() === 'en' ? 'en-GB' : 'de-DE';
    return d.toLocaleDateString(loc, { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function renderCal() {
    document.querySelectorAll('[data-en-cal-body]').forEach(function (body) {
      var html = '';
      var st = S.calStatus;
      if (S.calState === 'loading') {
        html = '<div class="en-note">' + esc(t('calLoading')) + '</div>';
      } else if (S.calUrl) {
        html = '<div class="en-linkrow"><input readonly data-en-cal-url value="' +
          esc(S.calUrl) + '" aria-label="ICS"></div>' +
          '<div class="en-btnrow"><button type="button" class="en-btn" data-en-cal-copy>' +
          esc(t('calCopy')) + '</button></div>' +
          '<div class="en-btnrow">' +
          '<button type="button" class="en-btn ghost" data-en-cal-rotate>' + esc(t('calRotate')) + '</button>' +
          '<button type="button" class="en-btn danger" data-en-cal-revoke>' + esc(t('calRevoke')) + '</button></div>';
      } else if (st && st.exists) {
        /* Link exists but the token is never shown again (server keeps
           only its hash): rotating is the way to get a copyable link. */
        html = '<div class="en-note en-note-ok">' +
          esc(t('calActive', { date: fmtStamp(st.created_at) })) + '</div>' +
          '<div class="en-note">' + esc(st.last_used_at
            ? t('calLastUsed', { date: fmtStamp(st.last_used_at) })
            : t('calNeverUsed')) + '</div>' +
          '<div class="en-btnrow">' +
          '<button type="button" class="en-btn" data-en-cal-rotate>' + esc(t('calRotate')) + '</button>' +
          '<button type="button" class="en-btn danger" data-en-cal-revoke>' + esc(t('calRevoke')) + '</button></div>';
      } else if (st && !st.exists) {
        html = '<div class="en-btnrow"><button type="button" class="en-btn" data-en-cal-create>' +
          esc(t('calShow')) + '</button></div>';
      } else {
        html = '<div class="en-btnrow"><button type="button" class="en-btn" data-en-cal-status>' +
          esc(t('calShow')) + '</button></div>';
      }
      html += '<div class="en-note" data-en-cal-note></div>';
      body.innerHTML = html;
      bindCal(body);
    });
  }
  function calNote(msg, kind) {
    document.querySelectorAll('[data-en-cal-note]').forEach(function (n) {
      n.textContent = msg || '';
      n.className = 'en-note' + (kind ? ' en-note-' + kind : '');
    });
  }
  function calStatus(force) {
    if (!document.querySelector('[data-en-cal-body]')) return;
    if (!force && S.calStatus && Date.now() - S.calStatusAt < 60000) { renderCal(); return; }
    S.calState = 'loading'; renderCal();
    apiStore('calendar-token-status').then(function (d) {
      S.calState = 'idle';
      S.calStatus = d || { exists: false };
      S.calStatusAt = Date.now();
      renderCal();
    }).catch(function () {
      S.calState = 'idle'; renderCal(); calNote(t('calUnavailable'), 'bad');
    });
  }
  function calCall(action, doneMsg) {
    S.calState = 'loading'; renderCal();
    return apiStore(action).then(function (d) {
      S.calState = 'idle';
      if (action === 'calendar-token-revoke') {
        S.calUrl = '';
        S.calStatus = { exists: false };
        S.calStatusAt = Date.now();
        renderCal(); calNote(t('calRevoked'), 'ok');
        return;
      }
      var url = calFullUrl(d);
      S.calStatus = { exists: true, team: d && d.team,
        created_at: (d && d.created_at) || new Date().toISOString(),
        last_used_at: null };
      S.calStatusAt = Date.now();
      if (url && d.token) {
        S.calUrl = url; renderCal();
        if (doneMsg) calNote(doneMsg, 'ok');
      } else {
        /* exists already, token intentionally not re-shown */
        S.calUrl = ''; renderCal();
      }
    }).catch(function () {
      S.calState = 'idle'; renderCal(); calNote(t('calUnavailable'), 'bad');
    });
  }
  function bindCal(body) {
    var status = body.querySelector('[data-en-cal-status]');
    if (status) status.onclick = function () { calStatus(true); };
    var create = body.querySelector('[data-en-cal-create]');
    if (create) create.onclick = function () { calCall('calendar-token-create'); };
    var copy = body.querySelector('[data-en-cal-copy]');
    if (copy) copy.onclick = function () {
      var input = body.querySelector('[data-en-cal-url]');
      var done = function () { calNote(t('calCopied'), 'ok'); };
      var fail = function () {
        if (input) { input.focus(); input.select(); }
        calNote(t('calCopyFail'), 'bad');
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(S.calUrl).then(done).catch(fail);
      } else if (input) {
        input.focus(); input.select();
        try { document.execCommand('copy') ? done() : fail(); } catch (e) { fail(); }
      }
    };
    [['[data-en-cal-rotate]', 'calendar-token-rotate', 'calRotateSure', 'calRotated'],
     ['[data-en-cal-revoke]', 'calendar-token-revoke', 'calRevokeSure', null]
    ].forEach(function (cfg) {
      var btn = body.querySelector(cfg[0]);
      if (!btn) return;
      btn.onclick = function () {
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          btn.textContent = t(cfg[2]);
          setTimeout(function () { if (btn.isConnected) renderCal(); }, 6000);
          return;
        }
        calCall(cfg[1], cfg[3] ? t(cfg[3]) : null);
      };
    });
  }

  /* ---------- assistant permissions card (head coach) ---------- */
  function permCardHTML() {
    return '<div class="en-group"><h3>' + esc(pick(GROUPS.team)) + '</h3>' +
      '<div class="en-card" id="enPermCard"><h3>' + esc(t('permTitle')) + '</h3>' +
      '<p>' + esc(t('permText')) + '</p><div data-en-perm-body>' +
      '<div class="en-btnrow"><button type="button" class="en-btn" data-en-perm-load>' +
      esc(t('permTitle')) + '</button></div><div class="en-note" data-en-perm-note></div>' +
      '</div></div></div>';
  }
  function permNote(msg, kind) {
    document.querySelectorAll('[data-en-perm-note]').forEach(function (n) {
      n.textContent = msg || '';
      n.className = 'en-note' + (kind ? ' en-note-' + kind : '');
    });
  }
  function loadPerms() {
    var bodies = document.querySelectorAll('[data-en-perm-body]');
    if (!bodies.length || S.permsState === 'loading') return;
    S.permsState = 'loading';
    bodies.forEach(function (b) {
      b.innerHTML = '<div class="en-note">' + esc(t('loading')) + '</div>';
    });
    apiStore('assistant-permissions-list').then(function (d) {
      S.permsState = 'loaded';
      var assistants = (d && d.assistants) || [];
      bodies.forEach(function (body) {
        if (!assistants.length) {
          body.innerHTML = '<div class="en-note">' + esc(t('permNone')) + '</div>';
          return;
        }
        body.innerHTML = assistants.map(function (a, ai) {
          var perms = a.permissions || {};
          return '<div class="en-perm-assistant"><div class="en-perm-name">' +
            esc(a.name || '') + '</div>' + PERM_FLAGS.map(function (flag) {
              var on = perms[flag] === true;
              return '<div class="en-perm-row"><span>' + esc(pick(PERM_LABELS[flag])) +
                '</span><button type="button" class="en-switch" role="switch" ' +
                'aria-checked="' + on + '" aria-label="' + esc(pick(PERM_LABELS[flag])) +
                '" data-en-perm="' + flag + '" data-en-assistant="' + ai + '"><i></i></button></div>';
            }).join('') + '</div>';
        }).join('') + '<div class="en-note" data-en-perm-note></div>';
        body.querySelectorAll('[data-en-perm]').forEach(function (sw) {
          sw.onclick = function () {
            var a = assistants[Number(sw.getAttribute('data-en-assistant'))];
            var flag = sw.getAttribute('data-en-perm');
            var next = Object.assign({}, a.permissions || {});
            next[flag] = !(next[flag] === true);
            sw.disabled = true;
            var partial = {}; partial[flag] = next[flag];
            apiStore('assistant-permissions-set', { name: a.name, permissions: partial })
              .then(function (r) {
                a.permissions = (r && r.permissions) || next;
                if (r && r.permissions) {
                  PERM_FLAGS.forEach(function (f2) {
                    if (typeof r.permissions[f2] === 'boolean') a.permissions[f2] = r.permissions[f2];
                  });
                }
                sw.setAttribute('aria-checked', a.permissions[flag] === true ? 'true' : 'false');
                sw.disabled = false;
                permNote(t('permSaved'), 'ok');
              }).catch(function (e) {
                sw.disabled = false;
                permNote(t('permFail') + e.message, 'bad');
              });
          };
        });
      });
    }).catch(function () {
      S.permsState = 'idle';
      bodies.forEach(function (body) {
        body.innerHTML = '<div class="en-note en-note-bad">' + esc(t('permUnavailable')) + '</div>' +
          '<div class="en-btnrow"><button type="button" class="en-btn ghost" data-en-perm-load>' +
          esc(t('permTitle')) + '</button></div>';
        bindPermLoad(body);
      });
    });
  }
  function bindPermLoad(root) {
    root.querySelectorAll('[data-en-perm-load]').forEach(function (b) {
      if (b.dataset.enBound) return;
      b.dataset.enBound = '1';
      b.onclick = loadPerms;
    });
  }

  /* ---------- navigation ---------- */
  function flash(el) {
    if (!el) return;
    /* Instant jump, then verify: a long smooth scroll from the search
       box gets cancelled on Android when the keyboard closes and the
       viewport resizes, landing back at the top (Nader, 2027-01-01:
       tapping DFB returned home). Jump instantly and re-check. */
    function jump() {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
    setTimeout(function () {
      jump();
      el.classList.add('en-flash');
      setTimeout(function () { el.classList.remove('en-flash'); }, 1800);
      [350, 900].forEach(function (ms) {
        setTimeout(function () {
          var r = el.getBoundingClientRect();
          if (r.top < -80 || r.top > window.innerHeight - 80) jump();
        }, ms);
      });
    }, 60);
  }
  function scrollToSel(sel) {
    if (!sel) { window.scrollTo(0, 0); return; }
    var el = document.querySelector(sel);
    if (el) flash(el); else window.scrollTo(0, 0);
  }
  function closeSheet() {
    if (S.sheet) { S.sheet.remove(); S.sheet = null; }
  }
  function openSheet() {
    closeSheet();
    var back = document.createElement('div');
    back.className = 'en-sheet-back';
    back.innerHTML = '<div class="en-root en-sheet" role="dialog" aria-modal="true"' + rootAttrs() + '>' +
      '<div class="en-sheet-head"><h2>' + esc(t('more')) + '</h2>' +
      '<button type="button" class="en-close" data-en-close aria-label="' + esc(t('close')) + '">✕</button></div>' +
      '<div data-en-more>' + moreHTML(true) + '</div></div>';
    document.body.appendChild(back);
    S.sheet = back;
    back.addEventListener('click', function (e) { if (e.target === back) closeSheet(); });
    back.querySelector('[data-en-close]').onclick = closeSheet;
    bindGo(back); bindLangCard(back); bindPermLoad(back); renderCal(); calStatus();
  }
  function goFeature(f) {
    var act = f.act || {};
    closeSheet();
    if (act.href) { location.href = act.href; return; }
    if (act.fn) { specialFn(act.fn); return; }
    if (PAGE_ROLE === 'coach') {
      if (act.view === 'more') { goTab('more'); scrollToSel(act.sel); return; }
      goTab(act.tab || 'team');
      scrollToSel(act.sel);
      return;
    }
    if (PAGE_ROLE === 'kid') {
      if (typeof window.tabGo === 'function' && act.view !== 'feedback') window.tabGo(act.view || 'home');
      else if (typeof window.go === 'function') window.go(act.view || 'home');
      S.tab = act.view || 'home';
      paintTabs();
      setTimeout(function () { scrollToSel(act.sel); injectKidStrip(); }, 350);
      return;
    }
    if (PAGE_ROLE === 'parent') {
      parentShow(act.view || 'home');
      setTimeout(function () { scrollToSel(act.sel); }, 80);
      return;
    }
    /* admin / owner: one long page, jump + flash */
    S.tab = 'more'; paintTabs();
    scrollToSel(act.scroll);
  }
  function specialFn(fn) {
    if (fn === 'guide') { if (window.HC_GUIDE) HC_GUIDE.open(); return; }
    if (fn === 'language') {
      var sw = document.getElementById('langSwitch');
      if (sw) flash(sw);
      return;
    }
    if (fn === 'moreCal' || fn === 'moreLang') {
      openSheet();
      setTimeout(function () {
        scrollToSel(fn === 'moreCal' ? '#enCalCard' : '#enLangCard');
      }, 80);
      return;
    }
    if (fn === 'pushCoach') { goTab('home'); scrollToSel('#pushCardCoach'); return; }
    if (fn === 'refreshCoach' || fn === 'refreshAdmin' || fn === 'refreshOwner') {
      var rb = document.getElementById('refreshBtn');
      if (rb) rb.click();
      return;
    }
    if (fn === 'logoutCoach' || fn === 'logoutAdmin') {
      var lb = document.getElementById('logoutBtn');
      if (lb) lb.click();
      return;
    }
    if (fn === 'logoutParent') {
      var pb = document.getElementById('logout1');
      if (pb) pb.click();
      return;
    }
  }

  function tabsFor() {
    if (PAGE_ROLE === 'coach') {
      return permissions() || (coachMeta().role === 'assistant_coach')
        ? [['home', 'home', 'start'], ['kalender', 'cal', 'calendar'],
           ['team', 'users', 'team'], ['more', 'dots', 'more']]
        : [['home', 'home', 'start'], ['kalender', 'cal', 'calendar'],
           ['team', 'users', 'team'], ['nachrichten', 'msg', 'messages'],
           ['more', 'dots', 'more']];
    }
    if (PAGE_ROLE === 'kid') {
      return S.homeTeam
        ? [['home', 'home', 'start'], ['plan', 'cal', 'calendar'],
           ['spielklug', 'ball', 'play'], ['messages', 'msg', 'messages'],
           ['more', 'dots', 'more']]
        : [['home', 'home', 'start'], ['plan', 'cal', 'calendar'],
           ['training', 'run', 'training'], ['messages', 'msg', 'messages'],
           ['more', 'dots', 'more']];
    }
    if (PAGE_ROLE === 'parent') {
      return [['home', 'home', 'start'], ['termine', 'cal', 'calendar'],
        ['profil', 'user', 'myChild'], ['more', 'dots', 'more']];
    }
    if (PAGE_ROLE === 'admin') {
      return [['home', 'home', 'start'], ['teams', 'users', 'teams'],
        ['signups', 'check', 'requestsTab'], ['report', 'chart', 'report'],
        ['more', 'dots', 'more']];
    }
    if (PAGE_ROLE === 'owner') {
      return [['home', 'home', 'start'], ['teams', 'users', 'teams'],
        ['signups', 'check', 'requestsTab'], ['control', 'shield', 'control'],
        ['more', 'dots', 'more']];
    }
    return [];
  }
  function badgeFor(tab) {
    var b = S.badges || {};
    if (PAGE_ROLE === 'coach') {
      if (tab === 'team') return b.requests || 0;
      if (tab === 'kalender') return b.rsvps || 0;
      if (tab === 'nachrichten') return b.messages || 0;
    }
    if (PAGE_ROLE === 'kid' && tab === 'messages') return b.messages || 0;
    if (PAGE_ROLE === 'parent' && tab === 'termine') return b.openReplies || 0;
    if ((PAGE_ROLE === 'admin' || PAGE_ROLE === 'owner') && tab === 'signups') return b.signups || 0;
    return 0;
  }
  function bottomNavHTML() {
    return '<nav class="en-root en-bottomnav" data-en="bottomnav" aria-label="Navigation"' +
      rootAttrs() + '>' + tabsFor().map(function (tab) {
        var n = badgeFor(tab[0]);
        return '<button type="button" data-en-tab="' + tab[0] + '"' +
          (S.tab === tab[0] ? ' class="on"' : '') + '>' + icon(tab[1]) +
          '<span>' + esc(t(tab[2])) + '</span>' +
          (n > 0 ? '<span class="en-badge">' + (n > 99 ? '99+' : n) + '</span>' : '') +
          '</button>';
      }).join('') + '</nav>';
  }
  function paintTabs() {
    document.querySelectorAll('[data-en="bottomnav"]').forEach(function (nav) {
      var wrap = document.createElement('div');
      wrap.innerHTML = bottomNavHTML();
      var fresh = wrap.firstChild;
      nav.replaceWith(fresh);
      bindTabs(fresh);
    });
  }
  function bindTabs(nav) {
    nav.querySelectorAll('[data-en-tab]').forEach(function (b) {
      b.onclick = function () { goTab(b.getAttribute('data-en-tab')); };
    });
  }
  function goTab(tab) {
    if (PAGE_ROLE === 'coach') {
      S.tab = tab; paintTabs();
      var home = document.querySelector('.tab-easyhome');
      var more = document.querySelector('.tab-easymore');
      if (tab === 'home' || tab === 'more') {
        ['team', 'kalender', 'training', 'nachrichten', 'mehr'].forEach(function (x) {
          document.querySelectorAll('.tab-' + x).forEach(function (e) { e.hidden = true; });
        });
        if (home) home.hidden = tab !== 'home';
        if (more) more.hidden = tab !== 'more';
        window.scrollTo(0, 0);
        if (tab === 'home') refreshCoachToday(true);
        if (tab === 'more') calStatus();
      } else {
        if (home) home.hidden = true;
        if (more) more.hidden = true;
        if (typeof window.setTab === 'function') window.setTab(tab);
      }
      return;
    }
    if (PAGE_ROLE === 'kid') {
      if (tab === 'more') { openSheet(); return; }
      if (tab === 'spielklug') { location.href = 'spiel-klug/'; return; }
      S.tab = tab; paintTabs();
      if (typeof window.tabGo === 'function') window.tabGo(tab);
      setTimeout(injectKidStrip, 350);
      return;
    }
    if (PAGE_ROLE === 'parent') { parentShow(tab); return; }
    /* admin / owner */
    if (tab === 'more') { openSheet(); return; }
    S.tab = tab; paintTabs();
    if (tab === 'home') { window.scrollTo(0, 0); return; }
    var sel = { teams: '#teams', signups: PAGE_ROLE === 'admin' ? '#signupRequests' : '#signups',
      report: '#cuReport', control: '#coaches' }[tab];
    scrollToSel(sel || '#teams');
  }
  function parentShow(view) {
    S.tab = view; paintTabs();
    if (view === 'home' || view === 'more') {
      document.querySelectorAll('.screen').forEach(function (s) { s.classList.remove('on'); });
      var el = document.getElementById(view === 'home' ? 's-easyhome' : 's-easymore');
      if (el) el.classList.add('on');
      var tabs = document.getElementById('tabs');
      if (tabs) tabs.classList.remove('on');
      window.scrollTo(0, 0);
      refreshDynamic();
      if (view === 'more') calStatus();
      return;
    }
    if (typeof window.show === 'function') window.show(view);
  }

  /* ---------- home = today ---------- */
  function fmtDay(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d)) return iso;
    var loc = lang() === 'ar' ? 'ar-u-nu-latn' : lang() === 'en' ? 'en-GB' : 'de-DE';
    return d.toLocaleDateString(loc, { weekday: 'long', day: '2-digit', month: '2-digit' });
  }
  function todayHTML() {
    var d = S.today;
    var title, sub, cta = '';
    if (PAGE_ROLE === 'admin' || PAGE_ROLE === 'owner') {
      var b = S.badges || {};
      title = (b.signups > 0)
        ? b.signups + ' ' + t('signupReq')
        : t('allGood');
      sub = PAGE_ROLE === 'admin'
        ? pick({ de: 'Teams, Trainer und Bericht – alles über Suche oder „Mehr“. ',
            ar: 'الفرق والمدربون والتقرير، كل شي بالبحث أو «المزيد». ',
            en: 'Teams, coaches and report – everything via search or “More”. ' })
        : 'الفرق والمدربون والتحكم، كل شي بالبحث أو «المزيد». ';
      cta = '<button type="button" class="en-cta" data-en-go="signups">' +
        esc(pick(featureById('signups').label)) + '</button>';
    } else if (d && d.date) {
      title = t('nextTraining') + ': ' + fmtDay(d.date) + (d.time ? ' · ' + d.time : '');
      sub = [d.title, d.place].filter(Boolean).join(' · ');
      if (PAGE_ROLE === 'coach') {
        sub += (sub ? ' · ' : '') + pick({
          de: 'Zusagen und Absagen siehst du hier sofort.',
          ar: 'الردود والاعتذارات بتشوفها هون فوراً.',
          en: 'Confirmations and declines show here instantly.' });
        cta = '<button type="button" class="en-cta" data-en-go="replies">' +
          esc(t('viewReplies')) + '</button>';
      } else if (PAGE_ROLE === 'parent') {
        cta = '<button type="button" class="en-cta" data-en-go="termine">' +
          esc(t('replyNow')) + '</button>';
      }
    } else {
      title = t('noNext');
      sub = pick({ de: 'Sobald ein Termin eingetragen ist, steht er hier.',
        ar: 'أول ما ينحط موعد بيظهر هون.',
        en: 'As soon as a date is entered, it shows here.' });
    }
    return '<div class="en-kicker">' + esc(t('today')) + '</div>' +
      '<div class="en-today"><h2>' + esc(title) + '</h2><p>' + esc(sub) + '</p>' + cta + '</div>';
  }
  function homeHTML() {
    return '<div data-en-home>' + todayHTML() + quickHTML() + attentionHTML() + '</div>';
  }
  function refreshDynamic() {
    document.querySelectorAll('[data-en-home]').forEach(function (el) {
      el.innerHTML = todayHTML() + quickHTML() + attentionHTML();
      bindGo(el);
    });
    document.querySelectorAll('[data-en-more]').forEach(function (el) {
      el.innerHTML = moreHTML(true);
      bindGo(el); bindLangCard(el); bindPermLoad(el); renderCal();
    });
    paintTabs();
  }

  /* ---------- assistant write-control adaptation ----------
     Default (no meta.permissions): read-only, fees/kasse/evaluations/
     export hidden. With flags: only the granted areas become writable.
     The server stays the authority; this only shapes the UI. */
  function setShown(sel, show) {
    document.querySelectorAll(sel).forEach(function (e) {
      e.style.display = show ? '' : 'none';
    });
  }
  function setDisabled(sel, disabled) {
    document.querySelectorAll(sel).forEach(function (e) {
      if ('disabled' in e) e.disabled = disabled;
    });
  }
  function applyPermissions() {
    if (PAGE_ROLE !== 'coach') return;
    var p = permissions();
    if (!p) return; /* head coach / preview: page's own logic rules */
    var preview = isPreview();
    var w = function (flag) { return !preview && !!p[flag]; };
    /* start from read-only, then open granted areas */
    setShown('.write-only', false);
    if (w('players_write')) {
      setShown('#roster .write-only', true);
      setShown('#requests .write-only, #parentRequests .write-only', true);
      var rosterCard = document.getElementById('rosterEdit');
      if (rosterCard && rosterCard.closest('.write-only')) {
        rosterCard.closest('.write-only').style.display = '';
      }
      setShown('#f7AbsAdd, #f7TrialAdd, [data-f7-abs-del], [data-f7-trial-del], [data-f7-trial-convert]', true);
      setShown('#tasks', true);
      document.querySelectorAll('#tasks').forEach(function (e) {
        var card = e.closest('.card');
        if (card) card.querySelectorAll('.write-only').forEach(function (x) { x.style.display = ''; });
      });
    } else {
      setShown('#f7AbsAdd, #f7TrialAdd, [data-f7-abs-del], [data-f7-trial-del], [data-f7-trial-convert]', false);
    }
    setShown('#requests [data-approve], #requests [data-reject], ' +
      '#parentRequests [data-papprove], #parentRequests [data-preject]', w('players_write'));
    if (w('plans_write')) setShown('.tab-training .write-only', true);
    setShown('#f7Voice', w('plans_write') || !p);
    if (w('plans_write')) {
      document.querySelectorAll('.tab-kalender .card.write-only').forEach(function (e) {
        e.style.display = '';
      });
    }
    if (w('messages_write')) setShown('.tab-nachrichten .write-only', true);
    if (w('attendance_write')) setShown('#cuRegisterWrap .write-only', true);
    setDisabled('#cuRegisterWrap [data-reg], #cuRegisterWrap .cu-diff', !w('attendance_write'));
    setShown('#rsvpBoard [data-remind]', w('attendance_write'));
    if (w('matchday_write')) {
      setShown('#cuMatches .write-only', true);
      var lineup = document.getElementById('lineup');
      if (lineup && lineup.closest('.card')) {
        lineup.closest('.card').querySelectorAll('.write-only').forEach(function (x) {
          x.style.display = '';
        });
      }
    }
    setDisabled('#f7Live button, #f7DfbSave', !w('matchday_write'));
    setShown('#cuFees', !!p.fees_view);
    if (w('fees_write')) setShown('#cuFees .write-only', true);
    setDisabled('#cuFees [data-fee], #cuFeeAmount, #cuFeeFamily', !w('fees_write'));
    setShown('#kasseSection, #kasseHiddenCard', !!p.kasse_view);
    if (w('kasse_write')) setShown('#kasseSection .write-only, #kasseHiddenCard .write-only', true);
    setShown('#cuDev', !!p.evaluations_view);
    document.querySelectorAll('#insights [data-dev-body]').forEach(function (body) {
      var card = body.closest('.card');
      var head = card && card.previousElementSibling;
      if (card) card.style.display = p.evaluations_view ? '' : 'none';
      if (head && head.tagName === 'H2') head.style.display = p.evaluations_view ? '' : 'none';
    });
    setShown('#insights [data-eval-save]', w('evaluations_write'));
    setShown('#f7Export', !!p.export);
    setShown('#f7ArchCreate', w('export'));
  }

  /* ---------- per-role data for home/badges ---------- */
  function num(id) {
    var e = document.getElementById(id);
    var n = e ? parseInt(e.textContent, 10) : 0;
    return isFinite(n) ? n : 0;
  }
  function refreshCoachToday(force) {
    var now = Date.now();
    if (!force && now - S.todayAt < 60000) return;
    S.todayAt = now;
    S.badges = { requests: num('badgeTeam'), rsvps: num('badgeKalender'),
      messages: num('badgeNachrichten') };
    var month = new Date().toISOString().slice(0, 7);
    var call = (typeof window.api === 'function')
      ? window.api('coach-calendar', { team: coachMeta().team, month: month })
      : apiStore('coach-calendar', { team: coachMeta().team, month: month });
    Promise.resolve(call).then(function (d) {
      var up = (d && d.upcoming) || [];
      var next = up.filter(function (s) { return !s.cancelled; })[0] || up[0] || null;
      S.today = next;
      refreshDynamic();
    }).catch(function () { refreshDynamic(); });
  }
  function refreshParentToday() {
    var home = window.__hcParentHome;
    if (!home) return;
    var up = home.upcoming || [];
    S.today = up[0] || null;
    S.badges = { openReplies: up.filter(function (e) { return !e.my_status; }).length };
  }
  function refreshKidBadges() {
    var dot = document.getElementById('msg-dot');
    S.badges = { messages: (dot && dot.style.display !== 'none') ? 1 : 0 };
  }
  function refreshAdminBadges() {
    S.badges = { signups: num('signupBadge'), playerRequests: num('statsBadge') };
  }
  function refreshOwnerBadges() {
    var box = document.getElementById('signups');
    var n = 0;
    if (box) {
      var cards = box.querySelectorAll('.card');
      var text = box.textContent || '';
      n = /keine|لا|none/i.test(text) && cards.length <= 1 ? 0 : cards.length;
      if (!text.trim() || text.trim() === '…') n = 0;
    }
    S.badges = { signups: n };
  }

  /* session-meta is the authority for role + assistant permissions
     (login meta may be older than a permission change). */
  function fetchSessionMeta() {
    if (!tokenFor() || isPreview()) return;
    apiStore('session-meta').then(function (d) {
      if (!d || d.ok === false) return;
      var before = JSON.stringify(S.sessionMeta || {});
      S.sessionMeta = d;
      if (d.name) S.userId = d.name;
      var changed = before !== JSON.stringify(d);
      if (PAGE_ROLE === 'coach') {
        var role = canonRole(d.role || S.subrole);
        if (role !== S.subrole) { S.subrole = role; rebuild(); return; }
        if (changed) { applyPermissions(); refreshDynamic(); }
      } else if (PAGE_ROLE === 'kid') {
        var home = d.team === 'u12' ||
          (Array.isArray(d.teams) && d.teams.indexOf('u12') >= 0);
        if (home && !S.homeTeam) { S.homeTeam = true; refreshDynamic(); }
      }
    }).catch(function () { /* older server: meta/permissions fallback stays */ });
  }

  /* ---------- mounts ---------- */
  function elFrom(html) {
    var d = document.createElement('div');
    d.innerHTML = html;
    return d.firstChild;
  }
  function mountCoach() {
    var main = document.getElementById('main');
    if (!main || !main.classList.contains('on')) return false;
    if (document.querySelector('[data-en="search"]')) return true;
    var m = coachMeta();
    S.userId = m.name || 'coach';
    S.subrole = canonRole(m.role);
    var search = elFrom(searchHTML());
    var langBox = document.getElementById('langSwitch');
    var anchor = (langBox && langBox.parentNode && langBox.parentNode.parentNode === main)
      ? langBox.parentNode : main.querySelector('.tab-team');
    main.insertBefore(search, anchor);
    bindSearch(search);
    var home = elFrom('<div class="en-root tab-easyhome"' + rootAttrs() + '>' + homeHTML() + '</div>');
    var more = elFrom('<div class="en-root tab-easymore" hidden' + rootAttrs() + '>' +
      '<div data-en-more>' + moreHTML(true) + '</div></div>');
    var firstTab = main.querySelector('.tab-team');
    main.insertBefore(home, firstTab);
    main.insertBefore(more, firstTab);
    bindGo(home); bindGo(more); bindPermLoad(more); renderCal();
    /* Today first: the push card moves to the end of the home view
       instead of sitting above it on every tab. */
    var push = document.getElementById('pushCardCoach');
    if (push) home.appendChild(push);
    /* Calendar tab top strip: calendar subscription + DFB widget were
       buried at the end of "Mehr" (Nader could not find them). */
    var kal = main.querySelector('.tab-kalender');
    if (kal && !document.getElementById('enCalStrip')) {
      var dfbF = featureById('dfb'), calF = featureById('callink');
      var strip = elFrom('<div class="en-root en-calstrip" id="enCalStrip"' + rootAttrs() + '>' +
        (calF ? '<button type="button" class="en-calbtn" data-en-go="callink">' +
          '<span class="en-ic">' + icon('cal') + '</span><span><b>' + esc(pick(calF.label)) +
          '</b><small>' + esc(pick(calF.sub)) + '</small></span></button>' : '') +
        (dfbF ? '<button type="button" class="en-calbtn" data-en-go="dfb">' +
          '<span class="en-ic">' + icon('list') + '</span><span><b>' + esc(pick(dfbF.label)) +
          '</b><small>' + esc(pick(dfbF.sub)) + '</small></span></button>' : '') +
        '</div>');
      kal.insertBefore(strip, kal.firstChild);
      bindGo(strip);
    }
    document.body.appendChild(elFrom(bottomNavHTML()));
    bindTabs(document.querySelector('[data-en="bottomnav"]'));
    document.body.classList.add('en-active', 'en-coach');
    S.mounted = true;
    /* The page re-hides every .write-only after calendar loads; for an
       assistant with granted permissions, re-open granted areas right
       after the page's own pass instead of waiting for the tick. */
    if (typeof window.applyWriteOnly === 'function' && !window.applyWriteOnly._enPatched) {
      var origApply = window.applyWriteOnly;
      window.applyWriteOnly = function () { origApply(); applyPermissions(); };
      window.applyWriteOnly._enPatched = true;
    }
    goTab('home');
    applyPermissions();
    fetchSessionMeta();
    return true;
  }
  function injectKidStrip() {
    var app = document.getElementById('app');
    if (!app || S.tab !== 'home') return;
    if (app.querySelector('[data-en-home]')) return;
    var strip = elFrom('<div class="en-root"' + rootAttrs() + '>' + homeHTML() + '</div>');
    /* today for the player = the existing home card right below;
       the strip adds quick actions + attention on top of it. */
    var today = strip.querySelector('.en-today');
    if (today) {
      var kick = strip.querySelector('.en-kicker');
      if (kick) kick.remove();
      today.remove();
    }
    var first = app.firstElementChild;
    if (first && first.nextSibling) app.insertBefore(strip, first.nextSibling);
    else app.appendChild(strip);
    bindGo(strip);
  }
  function mountKid() {
    var nav = document.getElementById('bottomnav');
    var app = document.getElementById('app');
    if (!nav || !app || nav.style.display === 'none' || !tokenFor()) return false;
    var p = payload(tokenFor());
    S.userId = p.login || p.name || 'kid';
    var gameCard = !!document.querySelector('.gamecard');
    var homeTeam = gameCard || p.is_home_team === true || p.team === 'u12';
    if (document.querySelector('[data-en="search"]')) {
      if (homeTeam !== S.homeTeam) { S.homeTeam = homeTeam; refreshDynamic(); }
      return true;
    }
    S.homeTeam = homeTeam;
    var page = document.getElementById('page');
    var search = elFrom(searchHTML());
    page.insertBefore(search, app);
    bindSearch(search);
    document.body.appendChild(elFrom(bottomNavHTML()));
    bindTabs(document.querySelector('[data-en="bottomnav"]'));
    document.body.classList.add('en-active', 'en-player');
    S.mounted = true;
    var on = nav.querySelector('button.on');
    S.tab = on ? on.getAttribute('data-tab') : 'home';
    paintTabs();
    injectKidStrip();
    fetchSessionMeta();
    return true;
  }
  function mountParent() {
    var phone = document.querySelector('.phone');
    var loggedIn = document.getElementById('s-profil').classList.contains('on') ||
      document.getElementById('s-termine').classList.contains('on');
    if (!phone || !loggedIn || !tokenFor()) return false;
    if (document.querySelector('[data-en="search"]')) return true;
    var p = payload(tokenFor());
    S.userId = p.login || p.name || lsGet('club_parent_login') || 'parent';
    refreshParentToday();
    var header = phone.querySelector('header.top');
    var search = elFrom(searchHTML());
    header.parentNode.insertBefore(search, header.nextSibling);
    bindSearch(search);
    var home = elFrom('<section class="screen en-root" id="s-easyhome"' + rootAttrs() + '>' +
      homeHTML() + '</section>');
    var more = elFrom('<section class="screen en-root" id="s-easymore"' + rootAttrs() + '>' +
      '<h1>' + esc(t('more')) + '</h1><div data-en-more>' + moreHTML(true) + '</div></section>');
    var tabs = document.getElementById('tabs');
    phone.insertBefore(home, tabs);
    phone.insertBefore(more, tabs);
    bindGo(home); bindGo(more); bindLangCard(more); renderCal();
    document.body.appendChild(elFrom(bottomNavHTML()));
    bindTabs(document.querySelector('[data-en="bottomnav"]'));
    document.body.classList.add('en-active', 'en-parent');
    S.mounted = true;
    parentShow('home');
    fetchSessionMeta();
    return true;
  }
  function mountAdminLike(screenId, roleClass) {
    var screen = document.getElementById(screenId);
    if (!screen || !screen.classList.contains('on')) return false;
    if (document.querySelector('[data-en="search"]')) return true;
    S.userId = payload(tokenFor()).name || PAGE_ROLE;
    var search = elFrom(searchHTML());
    var errBox = document.getElementById(PAGE_ROLE === 'admin' ? 'adminErr' : 'mainErr');
    var anchor = errBox && errBox.parentNode === screen ? errBox : screen.firstChild;
    screen.insertBefore(search, anchor ? anchor.nextSibling : null);
    bindSearch(search);
    var home = elFrom('<div class="en-root"' + rootAttrs() + '>' + homeHTML() + '</div>');
    screen.insertBefore(home, search.nextSibling);
    bindGo(home);
    document.body.appendChild(elFrom(bottomNavHTML()));
    bindTabs(document.querySelector('[data-en="bottomnav"]'));
    document.body.classList.add('en-active', roleClass);
    S.mounted = true;
    S.tab = 'home'; paintTabs();
    return true;
  }
  function tryMount() {
    if (PAGE_ROLE === 'coach') return mountCoach();
    if (PAGE_ROLE === 'kid') return mountKid();
    if (PAGE_ROLE === 'parent') return mountParent();
    if (PAGE_ROLE === 'admin') return mountAdminLike('admin', 'en-admin');
    if (PAGE_ROLE === 'owner') return mountAdminLike('main', 'en-owner');
    return false;
  }
  function unmount() {
    closeSheet();
    var push = document.getElementById('pushCardCoach');
    var main = document.getElementById('main');
    if (push && main && push.closest('.tab-easyhome')) {
      main.insertBefore(push, main.querySelector('.tab-team'));
    }
    document.querySelectorAll('[data-en="search"], [data-en="bottomnav"], ' +
      '.tab-easyhome, .tab-easymore, #s-easyhome, #s-easymore, #enCalStrip').forEach(function (e) { e.remove(); });
    document.querySelectorAll('#app [data-en-home]').forEach(function (e) {
      var root = e.closest('.en-root');
      if (root) root.remove();
    });
    document.body.classList.remove('en-active', 'en-coach', 'en-player',
      'en-parent', 'en-admin', 'en-owner');
    S.mounted = false;
    S.permsState = 'idle';
  }
  function rebuild() {
    var tab = S.tab, y = window.scrollY;
    unmount();
    if (tryMount() && tab && tab !== 'home') goTab(tab);
    refreshDynamic();
    if (y > 0) window.scrollTo(0, y);
  }
  function loggedIn() {
    if (PAGE_ROLE === 'coach') {
      var m = document.getElementById('main');
      return !!(m && m.classList.contains('on'));
    }
    if (PAGE_ROLE === 'kid') {
      var nav = document.getElementById('bottomnav');
      return !!(nav && nav.style.display !== 'none' && tokenFor());
    }
    if (PAGE_ROLE === 'parent') {
      return !!tokenFor() && ['s-profil', 's-termine', 's-easyhome', 's-easymore']
        .some(function (id) {
          var e = document.getElementById(id);
          return e && e.classList.contains('on');
        });
    }
    if (PAGE_ROLE === 'admin') {
      var a = document.getElementById('admin');
      return !!(a && a.classList.contains('on'));
    }
    if (PAGE_ROLE === 'owner') {
      var o = document.getElementById('main');
      return !!(o && o.classList.contains('on'));
    }
    return false;
  }
  var lastBadgeKey = '';
  /* Scroll perf: never do DOM work mid-scroll (Brave Android jank);
     the 500ms poll defers until 350ms after the last scroll frame. */
  var lastScrollAt = 0;
  addEventListener('scroll', function () { lastScrollAt = Date.now(); },
    { passive: true });
  function tick() {
    if (Date.now() - lastScrollAt < 350) return;
    if (!loggedIn()) {
      if (S.mounted) unmount();
      return;
    }
    if (!S.mounted) { tryMount(); return; }
    /* role refined after login (assistant vs head, home team) */
    if (PAGE_ROLE === 'coach') {
      var role = canonRole((S.sessionMeta && S.sessionMeta.role) || coachMeta().role);
      if (role !== S.subrole) { S.subrole = role; rebuild(); return; }
      applyPermissions();
      var b = { requests: num('badgeTeam'), rsvps: num('badgeKalender'),
        messages: num('badgeNachrichten') };
      var key = JSON.stringify(b);
      if (key !== lastBadgeKey) { lastBadgeKey = key; S.badges = b; refreshDynamic(); }
    } else if (PAGE_ROLE === 'kid') {
      var nav = document.getElementById('bottomnav');
      var on = nav && nav.querySelector('button.on');
      var tab = on ? on.getAttribute('data-tab') : S.tab;
      if (tab && tab !== S.tab && !S.sheet) { S.tab = tab; paintTabs(); }
      refreshKidBadges();
      injectKidStrip();
      var gameCard = !!document.querySelector('.gamecard');
      if (gameCard && !S.homeTeam) { S.homeTeam = true; refreshDynamic(); }
    } else if (PAGE_ROLE === 'parent') {
      var before = JSON.stringify(S.badges) + (S.today && S.today.date);
      refreshParentToday();
      var after = JSON.stringify(S.badges) + (S.today && S.today.date);
      if (before !== after) refreshDynamic();
    } else if (PAGE_ROLE === 'admin') {
      refreshAdminBadges();
      var k2 = JSON.stringify(S.badges);
      if (k2 !== lastBadgeKey) { lastBadgeKey = k2; refreshDynamic(); }
    } else if (PAGE_ROLE === 'owner') {
      refreshOwnerBadges();
      var k3 = JSON.stringify(S.badges);
      if (k3 !== lastBadgeKey) { lastBadgeKey = k3; refreshDynamic(); }
    }
  }
  document.addEventListener('hc-lang', function () {
    if (S.mounted) rebuild();
  });
  setInterval(tick, 500);
  tick();
  window.HC_EASYNAV = { rebuild: rebuild, goTab: goTab, version: '2027-01-01' };
})();
