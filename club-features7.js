'use strict';
/* Features 7 (2027-01-01, approved by Nader), one by one:
   1 official DFB widget per team (two-click: nothing external loads
     until the user taps, then only fussball.de widgets.js + its frame),
   2 matchday live mode, 3 long absences, 4 trial/waiting list,
   5 attendance/fees export (CSV for Excel + print/PDF),
   6 season archive, 7 voice session assistant (Web Speech, de-DE,
     text fallback; fills count/focus of Einheit nach Zusagen).
   All data through team-checked actions in api/store.js. */
(function () {
  var mode = (document.currentScript && document.currentScript.dataset.mode) || '';
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function lang() {
    try {
      var l = window.HC_I18N && window.HC_I18N.lang;
      if (l === 'ar' || l === 'en') return l;
    } catch (e) {}
    return 'de';
  }
  var D = {
    de: { dfb: 'DFB-Spielplan & Tabelle', dfbHint: 'Offizielles fussball.de-Widget deines Teams. Einmal die Widget-IDs aus dem Einbindungscode eintragen (fussball.de → Meine Widgets). Geladen wird erst nach Tipp – vorher geht nichts an fussball.de.',
      spielplan: 'Widget-ID Spielplan', tabelle: 'Widget-ID Tabelle', teamUrl: 'fussball.de-Teamlink (optional)',
      save: 'Speichern', saved: 'Gespeichert.', load: 'DFB-Widget laden', dfbPrivacy: 'Beim Laden verbindet sich dein Handy mit fussball.de (DFB). Es werden keine Vereinsdaten gesendet.',
      dfbNone: 'Noch kein DFB-Widget für dein Team hinterlegt.', openDfb: 'Auf fussball.de öffnen',
      live: 'Spieltag live', liveHint: 'Aufstellung antippen, dann live Tore und Wechsel mit einem Tipp – Spieler und Eltern sehen den Stand sofort.',
      opponent: 'Gegner', start: 'Anpfiff (live)', half: 'Halbzeit', end: 'Abpfiff', goalUs: '⚽ Tor für uns', goalThem: 'Tor Gegner',
      scorer: 'Torschütze (optional)', minute: 'Minute', sub: 'Wechsel', subOut: 'Raus', subIn: 'Rein', doSub: 'Wechseln',
      lineup: 'Aufstellung (antippen)', bench: 'Bank (antippen)', saveLineup: 'Aufstellung speichern',
      abs: 'Lange Abwesenheit', absHint: 'Urlaub oder Verletzung mit Zeitraum: zählt nicht als Fehlen und bekommt keine Trainings-Erinnerung.',
      player: 'Spieler', from: 'Von', to: 'Bis', kind: 'Grund', urlaub: 'Urlaub', verletzung: 'Verletzung', sonstiges: 'Sonstiges',
      add: 'Eintragen', del: 'Löschen', active: 'läuft gerade',
      trial: 'Probe & Warteliste', trialHint: 'Probespieler ohne Konto. Mit einem Tipp wird daraus ein echter Spieler (PIN erstellt er dann selbst).',
      name: 'Name', status: 'Status', probe: 'Probe', warteliste: 'Warteliste', until: 'Bis', convert: 'Zum Spieler machen',
      converted: '{name} ist jetzt Spieler. Benutzername: {login}',
      exp: 'Export Anwesenheit & Beiträge', expHint: 'Für die Vereinsverwaltung: CSV öffnet in Excel, PDF über Drucken speichern.',
      csv: 'CSV herunterladen (Excel)', pdf: 'PDF / Drucken',
      arch: 'Saisonarchiv', archHint: 'Momentaufnahme der Saison je Spieler und Team. Optional danach Register, Spiele und Entwicklung für die neue Saison leeren – das Archiv bleibt.',
      archLabel: 'Bezeichnung', archCreate: 'Saison archivieren', archReset: 'Danach neue Saison leer starten (Register/Spiele/Entwicklung)',
      archDone: 'Archiviert: {label}', view: 'Ansehen',
      voice: 'Einheit per Stimme', voiceHint: 'Sag z. B. „Neun kommen, Passen“. Ich fülle Spielerzahl und Schwerpunkt unten aus – übernehmen musst du selbst.',
      voiceBtn: '🎙 Sprechen', voicePh: 'oder hier schreiben: Neun kommen, Passen', voiceGo: 'Auswerten',
      voiceOk: 'Verstanden: {n} Spieler{focus}. Vorschlag unten angepasst.',
      voiceNo: 'Keine Spielerzahl erkannt. Beispiel: „Neun kommen, Passen“.',
      voiceUnsupported: 'Sprache geht auf diesem Handy nicht – bitte schreiben.',
      loading: 'Lädt …', failed: 'Fehlgeschlagen: {msg}', none: 'Noch nichts eingetragen.' },
    ar: { dfb: 'مباريات وجدول DFB', dfbHint: 'ودجت fussball.de الرسمي لفريقك. أدخل معرفات الودجت مرة واحدة. لا يُحمّل شيء قبل الضغط.',
      spielplan: 'معرف ودجت المباريات', tabelle: 'معرف ودجت الجدول', teamUrl: 'رابط الفريق على fussball.de (اختياري)',
      save: 'حفظ', saved: 'انحفظ.', load: 'تحميل ودجت DFB', dfbPrivacy: 'عند التحميل يتصل موبايلك بـfussball.de. لا تُرسل بيانات النادي.',
      dfbNone: 'لا ودجت DFB لفريقك بعد.', openDfb: 'فتح على fussball.de',
      live: 'يوم المباراة مباشر', liveHint: 'اختر التشكيلة ثم أهداف وتبديلات بضغطة – اللاعبون والأهل يرون النتيجة فوراً.',
      opponent: 'الخصم', start: 'بداية (مباشر)', half: 'استراحة', end: 'نهاية', goalUs: '⚽ هدف لنا', goalThem: 'هدف الخصم',
      scorer: 'الهداف (اختياري)', minute: 'الدقيقة', sub: 'تبديل', subOut: 'خارج', subIn: 'داخل', doSub: 'بدّل',
      lineup: 'التشكيلة (اضغط)', bench: 'الاحتياط (اضغط)', saveLineup: 'حفظ التشكيلة',
      abs: 'غياب طويل', absHint: 'إجازة أو إصابة بفترة: لا يُحسب غياباً ولا يصله تذكير.',
      player: 'اللاعب', from: 'من', to: 'إلى', kind: 'السبب', urlaub: 'إجازة', verletzung: 'إصابة', sonstiges: 'أخرى',
      add: 'إضافة', del: 'حذف', active: 'جارٍ الآن',
      trial: 'تجربة وقائمة انتظار', trialHint: 'لاعب تجريبي بلا حساب. بضغطة يصير لاعباً حقيقياً.',
      name: 'الاسم', status: 'الحالة', probe: 'تجربة', warteliste: 'قائمة انتظار', until: 'حتى', convert: 'حوّله للاعب',
      converted: '{name} صار لاعباً. اسم الدخول: {login}',
      exp: 'تصدير الحضور والرسوم', expHint: 'CSV يفتح في Excel، وPDF عبر الطباعة.',
      csv: 'تنزيل CSV (Excel)', pdf: 'PDF / طباعة',
      arch: 'أرشيف الموسم', archHint: 'لقطة موسم لكل لاعب وفريق، وبداية نظيفة اختيارية بلا حذف التاريخ.',
      archLabel: 'الاسم', archCreate: 'أرشفة الموسم', archReset: 'بعدها بداية موسم فارغة',
      archDone: 'تأرشف: {label}', view: 'عرض',
      voice: 'جلسة بالصوت', voiceHint: 'قل مثلاً «تسعة جايين، تمرير» بالألمانية. أعبّي العدد والتركيز والاعتماد عليك.',
      voiceBtn: '🎙 احكِ', voicePh: 'أو اكتب هنا', voiceGo: 'حلّل',
      voiceOk: 'فهمت: {n} لاعبين{focus}.', voiceNo: 'ما فهمت عدداً.',
      voiceUnsupported: 'الصوت لا يعمل هنا – اكتب.',
      loading: 'جارٍ التحميل …', failed: 'فشل: {msg}', none: 'لا شيء بعد.' },
    en: { dfb: 'DFB fixtures & table', dfbHint: 'Official fussball.de widget for your team. Enter the widget IDs once. Nothing loads before you tap.',
      spielplan: 'Widget ID fixtures', tabelle: 'Widget ID table', teamUrl: 'fussball.de team link (optional)',
      save: 'Save', saved: 'Saved.', load: 'Load DFB widget', dfbPrivacy: 'Loading connects your phone to fussball.de (DFB). No club data is sent.',
      dfbNone: 'No DFB widget stored for your team yet.', openDfb: 'Open on fussball.de',
      live: 'Matchday live', liveHint: 'Tap the lineup, then goals and subs in one tap – players and parents see the score at once.',
      opponent: 'Opponent', start: 'Kick-off (live)', half: 'Half-time', end: 'Full-time', goalUs: '⚽ Goal for us', goalThem: 'Opponent goal',
      scorer: 'Scorer (optional)', minute: 'Minute', sub: 'Substitution', subOut: 'Off', subIn: 'On', doSub: 'Substitute',
      lineup: 'Lineup (tap)', bench: 'Bench (tap)', saveLineup: 'Save lineup',
      abs: 'Long absence', absHint: 'Holiday or injury with dates: not counted as missing, no training reminder.',
      player: 'Player', from: 'From', to: 'To', kind: 'Reason', urlaub: 'Holiday', verletzung: 'Injury', sonstiges: 'Other',
      add: 'Add', del: 'Delete', active: 'running now',
      trial: 'Trial & waiting list', trialHint: 'Trial player without an account. One tap turns him into a real player.',
      name: 'Name', status: 'Status', probe: 'Trial', warteliste: 'Waiting list', until: 'Until', convert: 'Make player',
      converted: '{name} is now a player. Login: {login}',
      exp: 'Export attendance & fees', expHint: 'CSV opens in Excel, PDF via print.',
      csv: 'Download CSV (Excel)', pdf: 'PDF / print',
      arch: 'Season archive', archHint: 'Season snapshot per player and team, optional clean start without deleting history.',
      archLabel: 'Label', archCreate: 'Archive season', archReset: 'Then start new season empty',
      archDone: 'Archived: {label}', view: 'View',
      voice: 'Session by voice', voiceHint: 'Say e.g. “Neun kommen, Passen”. I fill count and focus below – you approve.',
      voiceBtn: '🎙 Speak', voicePh: 'or type here', voiceGo: 'Parse',
      voiceOk: 'Understood: {n} players{focus}.', voiceNo: 'No player count recognised.',
      voiceUnsupported: 'Voice does not work here – please type.',
      loading: 'Loading …', failed: 'Failed: {msg}', none: 'Nothing yet.' }
  };
  function T(k, vars) {
    var s = (D[lang()] && D[lang()][k]) || D.de[k] || k;
    if (vars) Object.keys(vars).forEach(function (x) { s = s.split('{' + x + '}').join(vars[x]); });
    return s;
  }
  function card(title, inner) {
    return '<h2>' + esc(title) + '</h2><div class="card">' + inner + '</div>';
  }
  function note(id, msg, bad) {
    var e = document.getElementById(id);
    if (e) { e.textContent = msg || ''; e.style.color = bad ? '#f9a8d4' : '#6ee7b7'; }
  }
  function team() {
    try { return (typeof meta === 'function' && meta().team) || undefined; }
    catch (e) { return undefined; }
  }
  function readOnly() {
    try {
      return (typeof meta === 'function' && meta().role === 'assistant_coach') ||
        (typeof isPreview === 'function' && isPreview());
    } catch (e) { return false; }
  }

  /* 1) DFB widget, two-click consent. Only the UUID is stored; the
     official script is loaded from fussball.de after the tap. */
  function dfbHTML(dfb, editable) {
    dfb = dfb || {};
    var has = dfb.spielplan_id || dfb.tabelle_id;
    var h = '<div class="muted">' + esc(T('dfbHint')) + '</div>';
    if (editable && !readOnly()) {
      h += '<div class="write-only">' +
        '<label>' + esc(T('spielplan')) + '</label><input id="f7DfbPlan" value="' + esc(dfb.spielplan_id || '') + '" placeholder="01234567-89ab-cdef-0123-456789abcdef">' +
        '<label>' + esc(T('tabelle')) + '</label><input id="f7DfbTable" value="' + esc(dfb.tabelle_id || '') + '" placeholder="01234567-89ab-cdef-0123-456789abcdef">' +
        '<label>' + esc(T('teamUrl')) + '</label><input id="f7DfbUrl" value="' + esc(dfb.url || '') + '" placeholder="https://www.fussball.de/…">' +
        '<button id="f7DfbSave">' + esc(T('save')) + '</button></div>';
    }
    if (has) {
      h += '<div class="muted" style="margin-top:10px">' + esc(T('dfbPrivacy')) + '</div>' +
        '<button class="ghost" data-f7-dfb-load="1">' + esc(T('load')) + '</button>' +
        '<div data-f7-dfb-host="1"></div>';
    } else h += '<div class="muted" style="margin-top:10px">' + esc(T('dfbNone')) + '</div>';
    if (dfb && dfb.url) h += '<div style="margin-top:8px"><a href="' + esc(dfb.url) +
      '" target="_blank" rel="noopener noreferrer">' + esc(T('openDfb')) + '</a></div>';
    h += '<div class="muted" id="f7DfbNote"></div>';
    return h;
  }
  function bindDfb(root, dfb) {
    var btn = root.querySelector('[data-f7-dfb-load]');
    if (!btn) return;
    btn.onclick = function () {
      btn.disabled = true;
      var host = root.querySelector('[data-f7-dfb-host]');
      host.innerHTML = '';
      [dfb.spielplan_id, dfb.tabelle_id].filter(Boolean).forEach(function (id) {
        var div = document.createElement('div');
        div.className = 'fussballde_widget';
        div.setAttribute('data-id', id);
        div.setAttribute('data-type', 'team');
        host.appendChild(div);
      });
      var s = document.createElement('script');
      s.src = 'https://www.fussball.de/widgets.js';
      s.async = true;
      s.onerror = function () { note('f7DfbNote', T('failed', { msg: 'fussball.de' }), true); btn.disabled = false; };
      document.body.appendChild(s);
    };
  }

  function coachUI() {
    var mehr = document.querySelector('.tab-mehr');
    if (!mehr || document.getElementById('f7Wrap')) return;
    var wrap = document.createElement('div');
    wrap.id = 'f7Wrap';
    wrap.innerHTML =
      '<div id="f7Dfb">' + card(T('dfb'), '<div class="muted">' + esc(T('loading')) + '</div>') + '</div>' +
      '<div id="f7Live">' + card(T('live'), '<div class="muted">' + esc(T('loading')) + '</div>') + '</div>' +
      '<div id="f7Abs">' + card(T('abs'), '<div class="muted">' + esc(T('loading')) + '</div>') + '</div>' +
      '<div id="f7Trial">' + card(T('trial'), '<div class="muted">' + esc(T('loading')) + '</div>') + '</div>' +
      '<div id="f7Export">' + card(T('exp'),
        '<div class="muted">' + esc(T('expHint')) + '</div>' +
        '<button id="f7Csv">' + esc(T('csv')) + '</button>' +
        '<button class="ghost" id="f7Pdf">' + esc(T('pdf')) + '</button>' +
        '<div class="muted" id="f7ExpNote"></div>') + '</div>' +
      '<div id="f7Arch">' + card(T('arch'), '<div class="muted">' + esc(T('loading')) + '</div>') + '</div>';
    mehr.appendChild(wrap);
    voiceUI();

    var state = null, live = { match: null, players: [], lineup: new Set(), bench: new Set() };

    function renderAll(d) {
      state = d;
      var dfbBox = document.getElementById('f7Dfb');
      dfbBox.innerHTML = card(T('dfb'), dfbHTML(d.dfb, true));
      bindDfb(dfbBox, d.dfb);
      var save = document.getElementById('f7DfbSave');
      if (save) save.onclick = function () {
        api('dfb-save', { team: team(),
          spielplan_id: document.getElementById('f7DfbPlan').value,
          tabelle_id: document.getElementById('f7DfbTable').value,
          url: document.getElementById('f7DfbUrl').value })
          .then(function (r) { renderAll(r); note('f7DfbNote', T('saved')); })
          .catch(function (e) { note('f7DfbNote', T('failed', { msg: e.message }), true); });
      };
      renderAbs(d); renderTrial(d); renderArch(d);
    }
    function playerOptions(sel) {
      return (state.players || []).map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('');
    }
    function renderAbs(d) {
      var box = document.getElementById('f7Abs');
      var rows = d.absences.length ? d.absences.map(function (a) {
        return '<div class="cu-row"><div><div class="name">' + esc(a.name) + '</div>' +
          '<div class="muted">' + esc(T(a.kind)) + ' · ' + esc(a.from) + ' – ' + esc(a.to) +
          (a.active ? ' · ' + esc(T('active')) : '') + '</div></div>' +
          (readOnly() ? '' : '<button class="ghost" data-f7-abs-del="' + esc(a.id) + '">' + esc(T('del')) + '</button>') + '</div>';
      }).join('') : '<div class="muted">' + esc(T('none')) + '</div>';
      box.innerHTML = card(T('abs'),
        '<div class="muted">' + esc(T('absHint')) + '</div>' + rows +
        (readOnly() ? '' : '<div class="write-only"><label>' + esc(T('player')) + '</label>' +
          '<select id="f7AbsPlayer">' + playerOptions() + '</select>' +
          '<div class="cu-grid"><div><label>' + esc(T('from')) + '</label><input id="f7AbsFrom" type="date"></div>' +
          '<div><label>' + esc(T('to')) + '</label><input id="f7AbsTo" type="date"></div></div>' +
          '<label>' + esc(T('kind')) + '</label><select id="f7AbsKind">' +
          ['urlaub', 'verletzung', 'sonstiges'].map(function (k) {
            return '<option value="' + k + '">' + esc(T(k)) + '</option>'; }).join('') + '</select>' +
          '<button id="f7AbsAdd">' + esc(T('add')) + '</button></div>') +
        '<div class="muted" id="f7AbsNote"></div>');
      box.querySelectorAll('[data-f7-abs-del]').forEach(function (b) {
        b.onclick = function () {
          api('absence-save', { team: team(), delete_id: b.dataset.f7AbsDel })
            .then(renderAll).catch(function (e) { note('f7AbsNote', T('failed', { msg: e.message }), true); });
        };
      });
      var add = document.getElementById('f7AbsAdd');
      if (add) add.onclick = function () {
        api('absence-save', { team: team(),
          player_id: document.getElementById('f7AbsPlayer').value,
          from: document.getElementById('f7AbsFrom').value,
          to: document.getElementById('f7AbsTo').value,
          kind: document.getElementById('f7AbsKind').value })
          .then(renderAll).catch(function (e) { note('f7AbsNote', T('failed', { msg: e.message }), true); });
      };
    }
    function renderTrial(d) {
      var box = document.getElementById('f7Trial');
      var rows = d.trials.length ? d.trials.map(function (t) {
        return '<div class="cu-row"><div><div class="name">' + esc(t.name) + '</div>' +
          '<div class="muted">' + esc(T(t.status)) + ' · ' + esc(T('until')) + ' ' + esc(t.until) + '</div></div>' +
          (readOnly() ? '' : '<span><button data-f7-trial-convert="' + esc(t.id) + '">' + esc(T('convert')) + '</button>' +
            '<button class="ghost" data-f7-trial-del="' + esc(t.id) + '">' + esc(T('del')) + '</button></span>') + '</div>';
      }).join('') : '<div class="muted">' + esc(T('none')) + '</div>';
      box.innerHTML = card(T('trial'),
        '<div class="muted">' + esc(T('trialHint')) + '</div>' + rows +
        (readOnly() ? '' : '<div class="write-only"><label>' + esc(T('name')) + '</label><input id="f7TrialName">' +
          '<div class="cu-grid"><div><label>' + esc(T('status')) + '</label><select id="f7TrialStatus">' +
          '<option value="probe">' + esc(T('probe')) + '</option><option value="warteliste">' + esc(T('warteliste')) + '</option></select></div>' +
          '<div><label>' + esc(T('until')) + '</label><input id="f7TrialUntil" type="date"></div></div>' +
          '<button id="f7TrialAdd">' + esc(T('add')) + '</button></div>') +
        '<div class="muted" id="f7TrialNote"></div>');
      box.querySelectorAll('[data-f7-trial-del]').forEach(function (b) {
        b.onclick = function () {
          api('trial-save', { team: team(), delete_id: b.dataset.f7TrialDel })
            .then(renderAll).catch(function (e) { note('f7TrialNote', T('failed', { msg: e.message }), true); });
        };
      });
      box.querySelectorAll('[data-f7-trial-convert]').forEach(function (b) {
        b.onclick = function () {
          if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = T('convert') + '?'; return; }
          api('trial-save', { team: team(), convert_id: b.dataset.f7TrialConvert })
            .then(function (r) {
              renderAll(r);
              if (r.converted) note('f7TrialNote', T('converted', r.converted));
            }).catch(function (e) { note('f7TrialNote', T('failed', { msg: e.message }), true); });
        };
      });
      var add = document.getElementById('f7TrialAdd');
      if (add) add.onclick = function () {
        api('trial-save', { team: team(),
          name: document.getElementById('f7TrialName').value,
          status: document.getElementById('f7TrialStatus').value,
          until: document.getElementById('f7TrialUntil').value || undefined })
          .then(renderAll).catch(function (e) { note('f7TrialNote', T('failed', { msg: e.message }), true); });
      };
    }
    function renderArch(d) {
      var box = document.getElementById('f7Arch');
      var rows = d.archives.length ? d.archives.map(function (a) {
        return '<div class="cu-row"><div><div class="name">' + esc(a.label) + '</div>' +
          '<div class="muted">' + esc(String(a.created_at || '').slice(0, 10)) + ' · ' +
          a.players + ' ' + esc(T('player')) + '</div></div>' +
          '<button class="ghost" data-f7-arch-view="' + esc(a.id) + '">' + esc(T('view')) + '</button></div>';
      }).join('') : '<div class="muted">' + esc(T('none')) + '</div>';
      box.innerHTML = card(T('arch'),
        '<div class="muted">' + esc(T('archHint')) + '</div>' + rows +
        '<div id="f7ArchDetail"></div>' +
        (readOnly() ? '' : '<div class="write-only"><label>' + esc(T('archLabel')) + '</label>' +
          '<input id="f7ArchLabel" placeholder="Saison 2026/27">' +
          '<label class="cu-check"><input type="checkbox" id="f7ArchReset"> ' + esc(T('archReset')) + '</label>' +
          '<button id="f7ArchCreate">' + esc(T('archCreate')) + '</button></div>') +
        '<div class="muted" id="f7ArchNote"></div>');
      box.querySelectorAll('[data-f7-arch-view]').forEach(function (b) {
        b.onclick = function () {
          api('archive-read', { team: team(), id: b.dataset.f7ArchView }).then(function (r) {
            var a = r.archive, t = a.totals || {};
            document.getElementById('f7ArchDetail').innerHTML =
              '<div class="muted" style="margin-top:10px"><b>' + esc(a.label) + '</b> · ' +
              (t.matches || 0) + ' Spiele · ' + (t.wins || 0) + 'S ' + (t.draws || 0) + 'U ' +
              (t.losses || 0) + 'N · ' + (t.goals_for || 0) + ':' + (t.goals_against || 0) + '</div>' +
              (a.rows || []).map(function (x) {
                return '<div class="cu-row"><span>' + esc(x.name) + '</span><span>' +
                  x.present + '/' + x.counted + (x.rate === null ? '' : ' · ' + x.rate + ' %') + '</span></div>';
              }).join('');
          }).catch(function (e) { note('f7ArchNote', T('failed', { msg: e.message }), true); });
        };
      });
      var create = document.getElementById('f7ArchCreate');
      if (create) create.onclick = function () {
        var reset = document.getElementById('f7ArchReset').checked;
        if (create.dataset.armed !== '1') {
          create.dataset.armed = '1';
          create.textContent = T('archCreate') + '?';
          setTimeout(function () { create.dataset.armed = ''; create.textContent = T('archCreate'); }, 6000);
          return;
        }
        api('archive-create', { team: team(),
          label: document.getElementById('f7ArchLabel').value,
          reset: reset, confirm: reset ? 'RESET' : undefined })
          .then(function (r) { renderAll(r); note('f7ArchNote', T('archDone', { label: document.getElementById('f7ArchLabel') ? '' : '' })); })
          .catch(function (e) { note('f7ArchNote', T('failed', { msg: e.message }), true); });
      };
    }

    /* 2) Matchday live */
    function renderLive() {
      var box = document.getElementById('f7Live');
      var m = live.match;
      var chips = function (set, attr) {
        return live.players.map(function (p) {
          var on = set.has(p.id);
          return '<button type="button" class="ghost" data-f7-' + attr + '="' + esc(p.id) + '" style="width:auto;margin:3px;padding:8px 12px;' +
            (on ? 'background:#38BDF8;color:#0B1220' : '') + '">' + esc(p.name) + '</button>';
        }).join('');
      };
      box.innerHTML = card(T('live'),
        '<div class="muted">' + esc(T('liveHint')) + '</div>' +
        (m ? '<div style="text-align:center;font-size:34px;font-weight:800;margin:12px 0">' +
          m.score_us + ' : ' + m.score_them + '</div>' +
          '<div class="muted" style="text-align:center">' + esc(m.opponent) + ' · ' +
          esc(m.status || 'geplant') + ' · ' + (m.clock_minute || 0) + '′</div>' : '') +
        (readOnly() ? '' : '<div class="write-only">' +
          '<label>' + esc(T('opponent')) + '</label><input id="f7Opp" value="' + esc(m ? m.opponent : '') + '">' +
          '<span class="cu-lbl">' + esc(T('lineup')) + '</span><div>' + chips(live.lineup, 'lineup') + '</div>' +
          '<span class="cu-lbl">' + esc(T('bench')) + '</span><div>' + chips(live.bench, 'bench') + '</div>' +
          '<button id="f7LineupSave">' + esc(T('saveLineup')) + '</button>' +
          '<div class="cu-grid" style="grid-template-columns:1fr 1fr 1fr">' +
          '<button id="f7Start">' + esc(T('start')) + '</button>' +
          '<button class="ghost" id="f7Half">' + esc(T('half')) + '</button>' +
          '<button class="ghost" id="f7End">' + esc(T('end')) + '</button></div>' +
          '<div class="cu-grid"><div><label>' + esc(T('minute')) + '</label><input id="f7Minute" type="number" min="0" max="130" value="' + (m ? m.clock_minute || 0 : 0) + '"></div>' +
          '<div><label>' + esc(T('scorer')) + '</label><select id="f7Scorer"><option value="">—</option>' +
          live.players.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="cu-grid"><button id="f7GoalUs">' + esc(T('goalUs')) + '</button>' +
          '<button class="ghost" id="f7GoalThem">' + esc(T('goalThem')) + '</button></div>' +
          '<span class="cu-lbl">' + esc(T('sub')) + '</span>' +
          '<div class="cu-grid"><div><label>' + esc(T('subOut')) + '</label><select id="f7SubOut">' +
          live.players.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></div>' +
          '<div><label>' + esc(T('subIn')) + '</label><select id="f7SubIn">' +
          live.players.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></div></div>' +
          '<button class="ghost" id="f7Sub">' + esc(T('doSub')) + '</button></div>') +
        '<div class="muted" id="f7LiveNote"></div>');
      box.querySelectorAll('[data-f7-lineup]').forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.f7Lineup;
          if (live.lineup.has(id)) live.lineup.delete(id);
          else { live.lineup.add(id); live.bench.delete(id); }
          renderLive();
        };
      });
      box.querySelectorAll('[data-f7-bench]').forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.f7Bench;
          if (live.bench.has(id)) live.bench.delete(id);
          else { live.bench.add(id); live.lineup.delete(id); }
          renderLive();
        };
      });
      var send = function (extra) {
        var body = Object.assign({ team: team(),
          match_id: live.match ? live.match.id : undefined,
          opponent: (document.getElementById('f7Opp') || {}).value,
          minute: Number((document.getElementById('f7Minute') || {}).value) || 0 }, extra || {});
        return api('matchday-save', body).then(function (r) {
          live.match = r.match; live.players = r.players || live.players;
          live.lineup = new Set(r.match.lineup || []);
          live.bench = new Set(r.match.bench || []);
          renderLive();
        }).catch(function (e) { note('f7LiveNote', T('failed', { msg: e.message }), true); });
      };
      var on = function (id, fn) { var e = document.getElementById(id); if (e) e.onclick = fn; };
      on('f7LineupSave', function () {
        send({ event: 'lineup', lineup: Array.from(live.lineup), bench: Array.from(live.bench) });
      });
      on('f7Start', function () { send({ status: 'live' }); });
      on('f7Half', function () { send({ status: 'halbzeit' }); });
      on('f7End', function () { send({ status: 'beendet' }); });
      on('f7GoalUs', function () {
        send({ event: 'goal_us', status: 'live',
          player_id: document.getElementById('f7Scorer').value || undefined });
      });
      on('f7GoalThem', function () { send({ event: 'goal_them', status: 'live' }); });
      on('f7Sub', function () {
        send({ event: 'sub', out_id: document.getElementById('f7SubOut').value,
          in_id: document.getElementById('f7SubIn').value });
      });
    }
    function loadLive() {
      api('matches', { team: team() }).then(function (d) {
        live.players = d.players || [];
        var today = new Date().toISOString().slice(0, 10);
        live.match = (d.matches || []).find(function (m) { return m.status === 'live' || m.status === 'halbzeit'; }) ||
          (d.matches || []).find(function (m) { return m.date === today; }) ||
          (d.matches || [])[0] || null;
        if (live.match) {
          live.lineup = new Set(live.match.lineup || []);
          live.bench = new Set(live.match.bench || []);
        }
        renderLive();
      }).catch(function () { renderLive(); });
    }

    /* 5) Export */
    function exportRows(d) {
      var feeBy = {};
      (d.fees.rows || []).forEach(function (r) { feeBy[r.login] = r; });
      return d.attendance.map(function (a) {
        var f = feeBy[a.login] || {};
        return [a.name, a.login, a.present, a.counted,
          a.rate === null ? '' : a.rate + ' %', f.status || '',
          d.fees.amount || '', d.fees.month || ''];
      });
    }
    var csvBtn = document.getElementById('f7Csv');
    if (csvBtn) csvBtn.onclick = function () {
      api('export-data', { team: team() }).then(function (d) {
        var head = ['Name', 'Benutzername', 'Anwesend', 'Einheiten', 'Quote', 'Beitrag', 'Betrag EUR', 'Monat'];
        var lines = [head].concat(exportRows(d)).map(function (r) {
          return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';');
        });
        var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'anwesenheit-beitraege-' + d.to + '.csv';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }).catch(function (e) { note('f7ExpNote', T('failed', { msg: e.message }), true); });
    };
    var pdfBtn = document.getElementById('f7Pdf');
    if (pdfBtn) pdfBtn.onclick = function () {
      api('export-data', { team: team() }).then(function (d) {
        var w = window.open('', '_blank');
        if (!w) { note('f7ExpNote', T('failed', { msg: 'Popup' }), true); return; }
        var rows = exportRows(d).map(function (r) {
          return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
        }).join('');
        w.document.write('<!doctype html><html lang="de"><head><meta charset="utf-8">' +
          '<title>Anwesenheit & Beiträge</title><style>body{font-family:system-ui,sans-serif;padding:24px}' +
          'table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:left}</style></head><body>' +
          '<h1>Anwesenheit & Beiträge</h1><p>' + esc(d.from) + ' – ' + esc(d.to) + ' · ' +
          d.sessions + ' Einheiten · Beitrag ' + esc(d.fees.month) + '</p>' +
          '<table><tr><th>Name</th><th>Benutzername</th><th>Anwesend</th><th>Einheiten</th><th>Quote</th><th>Beitrag</th><th>Betrag €</th><th>Monat</th></tr>' +
          rows + '</table><script>window.onload=function(){window.print()}<\/script></body></html>');
        w.document.close();
      }).catch(function (e) { note('f7ExpNote', T('failed', { msg: e.message }), true); });
    };

    api('features7', { team: team() }).then(renderAll)
      .catch(function (e) {
        wrap.querySelectorAll('.card .muted').forEach(function (el) {
          el.textContent = T('failed', { msg: e.message });
        });
      });
    loadLive();
  }

  /* 7) Voice session assistant */
  var NUM_WORDS = { eins: 1, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, 'fünf': 5,
    sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwoelf: 12, 'zwölf': 12,
    dreizehn: 13, vierzehn: 14, fuenfzehn: 15, 'fünfzehn': 15, sechzehn: 16,
    siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20 };
  function parseVoice(text) {
    var t = String(text || '').toLowerCase();
    var n = null;
    var m = t.match(/\d{1,2}/);
    if (m) n = Number(m[0]);
    if (n === null) {
      Object.keys(NUM_WORDS).forEach(function (w) {
        if (n === null && new RegExp('\\b' + w + '\\b').test(t)) n = NUM_WORDS[w];
      });
    }
    var focusKeys = ['passen', 'pass', 'dribbling', 'torschuss', 'abschluss',
      'verteidigen', 'rondo', 'doppelpass', 'spielaufbau', '1 gegen 1',
      'ballannahme', 'umschalten', 'pressing', 'flanke'];
    var focus = focusKeys.find(function (k) { return t.includes(k); }) || '';
    return { count: n, focus: focus };
  }
  function voiceUI() {
    var training = document.querySelector('.tab-training');
    if (!training || document.getElementById('f7Voice')) return;
    var box = document.createElement('div');
    box.id = 'f7Voice';
    box.innerHTML = card(T('voice'),
      '<div class="muted">' + esc(T('voiceHint')) + '</div>' +
      '<button id="f7VoiceBtn">' + esc(T('voiceBtn')) + '</button>' +
      '<input id="f7VoiceText" placeholder="' + esc(T('voicePh')) + '">' +
      '<button class="ghost" id="f7VoiceGo">' + esc(T('voiceGo')) + '</button>' +
      '<div class="muted" id="f7VoiceNote"></div>');
    training.insertBefore(box, training.firstChild);
    var apply = function (text) {
      var p = parseVoice(text);
      if (!p.count || p.count < 2 || p.count > 40) {
        note('f7VoiceNote', T('voiceNo'), true); return;
      }
      var countEl = document.getElementById('adCount');
      var focusEl = document.getElementById('adFocus');
      if (countEl) countEl.value = p.count;
      var focusLabel = '';
      if (focusEl && p.focus) {
        var opt = Array.from(focusEl.options).find(function (o) {
          return o.value && (o.value.toLowerCase().includes(p.focus) ||
            p.focus.includes(o.value.toLowerCase()));
        });
        if (opt) { focusEl.value = opt.value; focusLabel = ' · ' + opt.value; }
      }
      if (typeof renderAdSuggestion === 'function') renderAdSuggestion();
      note('f7VoiceNote', T('voiceOk', { n: p.count, focus: focusLabel }));
      var ad = document.getElementById('adOut');
      if (ad) ad.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    document.getElementById('f7VoiceGo').onclick = function () {
      apply(document.getElementById('f7VoiceText').value);
    };
    document.getElementById('f7VoiceBtn').onclick = function () {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { note('f7VoiceNote', T('voiceUnsupported'), true); return; }
      var rec = new SR();
      rec.lang = 'de-DE';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = function (e) {
        var text = e.results[0][0].transcript;
        document.getElementById('f7VoiceText').value = text;
        apply(text);
      };
      rec.onerror = function () { note('f7VoiceNote', T('voiceUnsupported'), true); };
      try { rec.start(); } catch (e) { note('f7VoiceNote', T('voiceUnsupported'), true); }
    };
  }

  /* Family: DFB widget (own team only, from my-club) */
  function familyUI() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      var token = '';
      try {
        token = mode === 'parent'
          ? (localStorage.getItem('club_parent_token') || '')
          : (localStorage.getItem('u12_store_token') || '');
      } catch (e) {}
      if (token && !document.getElementById('f7FamilyDfb')) {
        fetch('/api/store', { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ action: 'my-club' }) })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            /* Always render the card (with the "none yet" note when no
               widget IDs are stored), otherwise tapping DFB in search
               jumps to a missing anchor and lands back at the top. */
            if (!d) return;
            if (document.getElementById('f7FamilyDfb')) return;
            var box = document.createElement('div');
            box.id = 'f7FamilyDfb';
            box.innerHTML = card(T('dfb'), dfbHTML(d.dfb, false));
            var host = document.getElementById('cuFamily') ||
              document.getElementById('app') || document.body;
            host.appendChild(box);
            bindDfb(box, d.dfb);
          }).catch(function () {});
      }
      if (tries > 60) clearInterval(iv);
    }, 2000);
  }

  if (mode === 'coach') {
    coachUI();
    document.addEventListener('hc-lang', function () {
      var el = document.getElementById('f7Wrap');
      if (el) el.remove();
      var v = document.getElementById('f7Voice');
      if (v) v.remove();
      coachUI();
    });
  } else if (mode === 'parent' || mode === 'kid') familyUI();
})();
