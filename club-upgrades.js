'use strict';
/* Club upgrades 7 (2027-01-01): fees, one-tap register, director
   weekly report, daily backup, full matches, periodic development,
   plus the Web-Push opt-in cards for parents (eltern.html, parentToken)
   and team coaches (trainer-team.html, coachToken).
   One shared UI injected into the existing pages; every read/write
   goes through the team-checked server actions in api/store.js and
   api/push.js. Feature strings live in the local dictionary below
   (de/ar/en): coach/admin follow HC_I18N and re-render on hc-lang,
   parent/kid pages stay German like the rest of those pages. */
(function () {
  var mode = (document.currentScript && document.currentScript.dataset.mode) || '';
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var DICT = {
    de: {
      loading: 'Lädt …', loadFailed: 'Konnte nicht laden ({msg}).',
      saveFailed: 'Speichern fehlgeschlagen: {msg}', noPlayers: 'Noch keine Spieler.',
      regTitle: 'Anwesenheit bestätigen',
      regHint: 'Nach dem Training: Wer da war, ist aus den Zusagen vorbelegt. Ein Tipp ändert einen Spieler. Die bestätigte Anwesenheit zählt für Profil und Wochenbericht.',
      regDay: 'Trainingstag', regDifficulty: 'Wie schwer war die Einheit?',
      diffEasy: 'Leicht', diffRight: 'Genau richtig', diffHard: 'Schwer',
      regSave: 'Anwesenheit speichern', rsvpYes: 'Zusage', rsvpNo: 'Absage',
      rsvpNone: 'Keine Antwort', presentYes: '✓ Da', presentNo: '✕ Fehlt',
      presentOpen: 'Offen', regConfirmed: 'Bereits bestätigt am {date}.',
      regSaved: 'Anwesenheit gespeichert. Danke!',
      feesTitle: 'Beiträge',
      feesHint: 'Monatsbeitrag je Spieler. Kein Bezahlen in der App – du markierst nur bezahlt/offen. Erinnerungen gehen erst nach deinem Tipp raus.',
      month: 'Monat', amount: 'Betrag (€)',
      familySee: 'Spieler/Eltern dürfen ihren eigenen Beitragsstatus sehen',
      feeTotals: 'Eingegangen {received} · Offen {open} · {paid}/{total} bezahlt',
      feeAmountWarn: 'Bitte Monatsbeitrag eingeben – ohne Betrag bleiben die Summen 0,00 €.',
      feeSave: 'Beiträge speichern', feeRemindPrepare: 'Erinnerungen vorbereiten',
      feePaid: '✓ Bezahlt', feePaidPlain: 'Bezahlt', feeOpen: 'Offen',
      feeCash: 'bar', feeTransfer: 'Überweisung', feeReminded: 'erinnert',
      feeUnsaved: 'Noch nicht gespeichert – unten „Beiträge speichern“ tippen.',
      feeSaved: 'Beiträge gespeichert.',
      feeNonePaid: 'Alle Beiträge sind bezahlt. Keine Erinnerung nötig.',
      feePrepared: '{n} Erinnerungen vorbereitet – noch nichts gesendet:',
      feeSendNow: 'Jetzt an diese Spieler senden',
      feeSent: '{n} Erinnerungen gesendet.',
      feePrepareFailed: 'Vorbereiten fehlgeschlagen: {msg}',
      feeSendFailed: 'Senden fehlgeschlagen: {msg}',
      matchesTitle: 'Spiele',
      matchesHint: 'Ergebnis, Aufstellung, Wechsel und Torschützen – Spieler und Eltern sehen nur die Spiele ihres Teams.',
      noMatches: 'Noch kein Spiel eingetragen.', date: 'Datum', opponent: 'Gegner',
      opponentPh: 'z. B. FC Beispiel', ourGoals: 'Unsere Tore', theirGoals: 'Gegner-Tore',
      formation: 'Formation (optional)', formationPh: 'z. B. 1-2-1',
      lineupTap: 'Aufstellung (antippen)', benchTap: 'Bank (antippen)',
      scorers: 'Torschützen (Name + Minute, eine Zeile je Tor: Name 12)',
      subs: 'Wechsel (eine Zeile: Raus > Rein 30)', matchSave: 'Spiel speichern',
      matchSaved: 'Spiel gespeichert.', goals: 'Tore', lineup: 'Aufstellung',
      subsLabel: 'Wechsel', we: 'Wir',
      devTitle: 'Entwicklung (alle 6 Wochen)',
      devHint: 'Vier Fähigkeiten, eine Notiz, ein nächster Schritt. Jeder Spieler sieht nur seine eigene Entwicklung – kein Vergleich, keine Rangliste.',
      devDue: '{n} Spieler sind für die nächste Einschätzung fällig (6 Wochen).',
      devDuePill: 'fällig', nextStep: 'Nächster Schritt', noEval: 'Noch keine Einschätzung.',
      notePh: 'Notiz (optional)', nextPh: 'Nächster Schritt',
      devSave: 'Einschätzung speichern', devSaved: 'Einschätzung gespeichert.',
      skill_passen: 'Passen', skill_erste_beruehrung: 'Erste Berührung',
      skill_entscheidung: 'Entscheidung', skill_tempo_mit_ball: 'Tempo mit Ball',
      reportTitle: 'Wochenbericht',
      reportHint: 'Alle Teams: Anwesenheit (4 Wochen), Saisonplan-Fortschritt und höchstens zwei Hinweise. Nur Team-Summen, keine einzelnen Spieler.',
      noAlerts: 'Keine Hinweise – alles im Plan.',
      playersSessions: '{players} Spieler · {sessions} Einheiten (4 Wochen)',
      planProgress: 'Plan {done}/{total}', feesOpenN: '{n} Beiträge offen',
      backupTitle: 'Sicherung',
      backupHint: 'Tägliche verschlüsselte Sicherung aller Club-Daten, 30 Tage aufbewahrt. Wiederherstellung nur durch den Inhaber, mit zwei Bestätigungen.',
      lastBackup: 'Letzte Sicherung',
      backupMeta: '{rows} Datensätze · Prüfsumme {sha}… · {count} Sicherungen (30 Tage)',
      noBackup: 'Noch keine Sicherung.',
      backupTest: 'Wiederherstellung testen (ohne echte Daten)',
      backupTestOk: 'Test bestanden: {restored}/{rows} Datensätze, Prüfsumme stimmt. Echte Daten unverändert.',
      backupTestFail: 'Test fehlgeschlagen – bitte nicht wiederherstellen.',
      backupRestore: 'Auf {date} wiederherstellen',
      backupRestoreConfirm: 'Wirklich wiederherstellen? Aktueller Stand wird vorher gesichert.',
      backupRestored: 'Wiederhergestellt: {written} Datensätze vom {date}.',
      backupRestoreFailed: 'Wiederherstellung fehlgeschlagen: {msg}',
      familyFee: 'Monatsbeitrag', familyDev: 'Entwicklung',
      pushTitle: 'Benachrichtigungen',
      pushHintParent: 'Kurze Nachricht aufs Handy bei Trainings-Erinnerung, Absage und wichtigen Team-Infos für Ihr Kind. Kein Standort, keine Werbung – jederzeit wieder ausmachbar.',
      pushHintCoach: 'Kurze Nachricht aufs Handy bei Rückmeldungen, Nachrichten und Anfragen deines Teams. Kein Standort, keine Werbung – jederzeit wieder ausmachbar.',
      pushOn: '✅ Benachrichtigungen sind an.',
      pushOnBtn: '🔔 Benachrichtigungen an', pushOffBtn: '🔕 Benachrichtigungen aus',
      pushIos: 'Auf dem iPhone geht das erst in der installierten App: unten auf Teilen tippen, „Zum Home-Bildschirm“ wählen, die App vom Home-Bildschirm öffnen und hier Benachrichtigungen anmachen.',
      pushUnsupported: 'Dieses Handy oder dieser Browser kann keine Benachrichtigungen. Bitte die Seite einfach öfter öffnen und nachsehen.',
      pushDenied: 'Benachrichtigungen sind für diese Seite blockiert. Bitte in den Handy-/Browser-Einstellungen wieder erlauben.',
      pushError: 'Das hat nicht geklappt. Bitte Internet prüfen und noch einmal tippen.',
      pushDone: '✅ Fertig! Benachrichtigungen sind an.',
      pushDisabledNote: '🔕 Ausgemacht. Es kommen keine Handy-Benachrichtigungen mehr.',
      pushRoleNote: 'Benachrichtigungen kann nur der Trainer des Teams anmachen (nicht Assistenztrainer oder Vorschau).',
      pushBusy: 'Einen Moment …'
    },
    ar: {
      loading: 'جارٍ التحميل …', loadFailed: 'تعذر التحميل ({msg}).',
      saveFailed: 'فشل الحفظ: {msg}', noPlayers: 'لا لاعبون بعد.',
      regTitle: 'تأكيد الحضور',
      regHint: 'بعد التدريب: الحاضرون معبّأون مسبقاً من الردود. ضغطة واحدة تغيّر لاعباً. الحضور المؤكد يُحسب في الملف والتقرير الأسبوعي.',
      regDay: 'يوم التدريب', regDifficulty: 'كم كانت الحصة صعبة؟',
      diffEasy: 'خفيفة', diffRight: 'مناسبة تماماً', diffHard: 'صعبة',
      regSave: 'حفظ الحضور', rsvpYes: 'رد: حاضر', rsvpNo: 'رد: غائب',
      rsvpNone: 'لا رد', presentYes: '✓ حاضر', presentNo: '✕ غائب',
      presentOpen: 'مفتوح', regConfirmed: 'مؤكد سابقاً بتاريخ {date}.',
      regSaved: 'انحفظ الحضور. شكراً!',
      feesTitle: 'الرسوم',
      feesHint: 'رسم شهري لكل لاعب. لا دفع داخل التطبيق – تعلّم فقط مدفوع/مفتوح. التذكيرات تخرج فقط بعد ضغطتك.',
      month: 'الشهر', amount: 'المبلغ (€)',
      familySee: 'يسمح للاعب/الأهل برؤية حالة رسمهم الخاصة',
      feeTotals: 'الواصل {received} · المفتوح {open} · {paid}/{total} مدفوع',
      feeAmountWarn: 'أدخل الرسم الشهري – بلا مبلغ تبقى المجاميع 0,00 €.',
      feeSave: 'حفظ الرسوم', feeRemindPrepare: 'تحضير التذكيرات',
      feePaid: '✓ مدفوع', feePaidPlain: 'مدفوع', feeOpen: 'مفتوح',
      feeCash: 'نقداً', feeTransfer: 'تحويل', feeReminded: 'ذُكّر',
      feeUnsaved: 'لم يُحفظ بعد – اضغط «حفظ الرسوم» في الأسفل.',
      feeSaved: 'انحفظت الرسوم.',
      feeNonePaid: 'كل الرسوم مدفوعة. لا حاجة لتذكير.',
      feePrepared: 'حُضّرت {n} تذكيرات – لم يُرسل شيء بعد:',
      feeSendNow: 'إرسال الآن لهؤلاء اللاعبين',
      feeSent: 'أُرسلت {n} تذكيرات.',
      feePrepareFailed: 'فشل التحضير: {msg}',
      feeSendFailed: 'فشل الإرسال: {msg}',
      matchesTitle: 'المباريات',
      matchesHint: 'النتيجة والتشكيلة والتبديلات والمسجلون – اللاعبون والأهل يرون مباريات فريقهم فقط.',
      noMatches: 'لا مباراة مسجلة بعد.', date: 'التاريخ', opponent: 'الخصم',
      opponentPh: 'مثلاً FC Beispiel', ourGoals: 'أهدافنا', theirGoals: 'أهداف الخصم',
      formation: 'التشكيل (اختياري)', formationPh: 'مثلاً 1-2-1',
      lineupTap: 'التشكيلة (اضغط)', benchTap: 'الاحتياط (اضغط)',
      scorers: 'المسجلون (الاسم + الدقيقة، سطر لكل هدف: الاسم 12)',
      subs: 'التبديلات (سطر واحد: خارج > داخل 30)', matchSave: 'حفظ المباراة',
      matchSaved: 'انحفظت المباراة.', goals: 'الأهداف', lineup: 'التشكيلة',
      subsLabel: 'التبديلات', we: 'نحن',
      devTitle: 'التطوير (كل 6 أسابيع)',
      devHint: 'أربع مهارات، ملاحظة، خطوة تالية واحدة. كل لاعب يرى تطويره فقط – لا مقارنة ولا ترتيب.',
      devDue: '{n} لاعبين مستحقون للتقييم التالي (6 أسابيع).',
      devDuePill: 'مستحق', nextStep: 'الخطوة التالية', noEval: 'لا تقييم بعد.',
      notePh: 'ملاحظة (اختياري)', nextPh: 'الخطوة التالية',
      devSave: 'حفظ التقييم', devSaved: 'انحفظ التقييم.',
      skill_passen: 'التمرير', skill_erste_beruehrung: 'اللمسة الأولى',
      skill_entscheidung: 'القرار', skill_tempo_mit_ball: 'السرعة مع الكرة',
      reportTitle: 'التقرير الأسبوعي',
      reportHint: 'كل الفرق: الحضور (4 أسابيع)، تقدم خطة الموسم، وتنبيهان كحد أقصى. مجاميع فرق فقط، لا لاعبون أفراد.',
      noAlerts: 'لا تنبيهات – كل شيء حسب الخطة.',
      playersSessions: '{players} لاعباً · {sessions} حصص (4 أسابيع)',
      planProgress: 'الخطة {done}/{total}', feesOpenN: '{n} رسوم مفتوحة',
      backupTitle: 'النسخ الاحتياطي',
      backupHint: 'نسخة مشفرة يومية لكل بيانات النادي، محفوظة 30 يوماً. الاسترجاع للمالك فقط وبتأكيدين.',
      lastBackup: 'آخر نسخة',
      backupMeta: '{rows} سجلاً · البصمة {sha}… · {count} نسخ (30 يوماً)',
      noBackup: 'لا نسخة بعد.',
      backupTest: 'اختبار الاسترجاع (دون بيانات حقيقية)',
      backupTestOk: 'نجح الاختبار: {restored}/{rows} سجلاً والبصمة صحيحة. البيانات الحقيقية لم تتغير.',
      backupTestFail: 'فشل الاختبار – لا تسترجع.',
      backupRestore: 'الاسترجاع إلى {date}',
      backupRestoreConfirm: 'استرجاع فعلاً؟ سيُحفظ الوضع الحالي قبلها.',
      backupRestored: 'استرُجع: {written} سجلاً من {date}.',
      backupRestoreFailed: 'فشل الاسترجاع: {msg}',
      familyFee: 'الرسم الشهري', familyDev: 'التطوير',
      pushTitle: 'الإشعارات',
      pushHintParent: 'رسالة قصيرة على الموبايل عند تذكير التدريب والإلغاء ومعلومات الفريق المهمة لطفلك. لا موقع ولا إعلانات – ويمكن إطفاؤها متى شئت.',
      pushHintCoach: 'رسالة قصيرة على الموبايل عند ردود ورسائل وطلبات فريقك. لا موقع ولا إعلانات – ويمكن إطفاؤها متى شئت.',
      pushOn: '✅ الإشعارات شغالة.',
      pushOnBtn: '🔔 تشغيل الإشعارات', pushOffBtn: '🔕 إطفاء الإشعارات',
      pushIos: 'على آيفون يعمل هذا فقط داخل التطبيق المثبت: اضغط مشاركة في الأسفل، اختر «إضافة إلى الشاشة الرئيسية»، افتح التطبيق من الشاشة الرئيسية وشغّل الإشعارات هنا.',
      pushUnsupported: 'هذا الموبايل أو المتصفح لا يدعم الإشعارات. افتح الصفحة بانتظام وتفقدها.',
      pushDenied: 'الإشعارات محظورة لهذه الصفحة. اسمح بها مجدداً من إعدادات الموبايل/المتصفح.',
      pushError: 'لم ينجح. تحقق من الإنترنت واضغط مجدداً.',
      pushDone: '✅ تم! الإشعارات شغالة.',
      pushDisabledNote: '🔕 أُطفئت. لن تصل إشعارات موبايل بعد.',
      pushRoleNote: 'الإشعارات يشغّلها مدرب الفريق فقط (لا المساعد ولا المعاينة).',
      pushBusy: 'لحظة …'
    },
    en: {
      loading: 'Loading …', loadFailed: 'Could not load ({msg}).',
      saveFailed: 'Saving failed: {msg}', noPlayers: 'No players yet.',
      regTitle: 'Confirm attendance',
      regHint: 'After training: who was there is prefilled from the replies. One tap changes a player. Confirmed attendance counts for the profile and weekly report.',
      regDay: 'Training day', regDifficulty: 'How hard was the session?',
      diffEasy: 'Easy', diffRight: 'Just right', diffHard: 'Hard',
      regSave: 'Save attendance', rsvpYes: 'Replied: coming', rsvpNo: 'Replied: absent',
      rsvpNone: 'No reply', presentYes: '✓ There', presentNo: '✕ Absent',
      presentOpen: 'Open', regConfirmed: 'Already confirmed on {date}.',
      regSaved: 'Attendance saved. Thanks!',
      feesTitle: 'Fees',
      feesHint: 'Monthly fee per player. No paying in the app – you only mark paid/open. Reminders only go out after your tap.',
      month: 'Month', amount: 'Amount (€)',
      familySee: 'Players/parents may see their own fee status',
      feeTotals: 'Received {received} · Open {open} · {paid}/{total} paid',
      feeAmountWarn: 'Please enter the monthly fee – without an amount the sums stay €0.00.',
      feeSave: 'Save fees', feeRemindPrepare: 'Prepare reminders',
      feePaid: '✓ Paid', feePaidPlain: 'Paid', feeOpen: 'Open',
      feeCash: 'cash', feeTransfer: 'transfer', feeReminded: 'reminded',
      feeUnsaved: 'Not saved yet – tap “Save fees” below.',
      feeSaved: 'Fees saved.',
      feeNonePaid: 'All fees are paid. No reminder needed.',
      feePrepared: '{n} reminders prepared – nothing sent yet:',
      feeSendNow: 'Send to these players now',
      feeSent: '{n} reminders sent.',
      feePrepareFailed: 'Preparing failed: {msg}',
      feeSendFailed: 'Sending failed: {msg}',
      matchesTitle: 'Matches',
      matchesHint: 'Result, lineup, substitutions and scorers – players and parents only see their own team’s matches.',
      noMatches: 'No match entered yet.', date: 'Date', opponent: 'Opponent',
      opponentPh: 'e.g. FC Example', ourGoals: 'Our goals', theirGoals: 'Opponent goals',
      formation: 'Formation (optional)', formationPh: 'e.g. 1-2-1',
      lineupTap: 'Lineup (tap)', benchTap: 'Bench (tap)',
      scorers: 'Scorers (name + minute, one line per goal: Name 12)',
      subs: 'Substitutions (one line: Out > In 30)', matchSave: 'Save match',
      matchSaved: 'Match saved.', goals: 'Goals', lineup: 'Lineup',
      subsLabel: 'Substitutions', we: 'We',
      devTitle: 'Development (every 6 weeks)',
      devHint: 'Four skills, one note, one next step. Every player only sees their own development – no comparison, no ranking.',
      devDue: '{n} players are due for the next assessment (6 weeks).',
      devDuePill: 'due', nextStep: 'Next step', noEval: 'No assessment yet.',
      notePh: 'Note (optional)', nextPh: 'Next step',
      devSave: 'Save assessment', devSaved: 'Assessment saved.',
      skill_passen: 'Passing', skill_erste_beruehrung: 'First touch',
      skill_entscheidung: 'Decision', skill_tempo_mit_ball: 'Speed with the ball',
      reportTitle: 'Weekly report',
      reportHint: 'All teams: attendance (4 weeks), season-plan progress and at most two alerts. Team totals only, no individual players.',
      noAlerts: 'No alerts – everything on plan.',
      playersSessions: '{players} players · {sessions} sessions (4 weeks)',
      planProgress: 'Plan {done}/{total}', feesOpenN: '{n} fees open',
      backupTitle: 'Backup',
      backupHint: 'Daily encrypted backup of all club data, kept 30 days. Restore by the owner only, with two confirmations.',
      lastBackup: 'Last backup',
      backupMeta: '{rows} records · checksum {sha}… · {count} backups (30 days)',
      noBackup: 'No backup yet.',
      backupTest: 'Test restore (without real data)',
      backupTestOk: 'Test passed: {restored}/{rows} records, checksum matches. Real data unchanged.',
      backupTestFail: 'Test failed – please do not restore.',
      backupRestore: 'Restore to {date}',
      backupRestoreConfirm: 'Really restore? The current state is backed up first.',
      backupRestored: 'Restored: {written} records from {date}.',
      backupRestoreFailed: 'Restore failed: {msg}',
      familyFee: 'Monthly fee', familyDev: 'Development',
      pushTitle: 'Notifications',
      pushHintParent: 'A short message on your phone for training reminders, cancellations and important team info for your child. No location, no ads – switch it off any time.',
      pushHintCoach: 'A short message on your phone for replies, messages and requests from your team. No location, no ads – switch it off any time.',
      pushOn: '✅ Notifications are on.',
      pushOnBtn: '🔔 Turn notifications on', pushOffBtn: '🔕 Turn notifications off',
      pushIos: 'On iPhone this only works in the installed app: tap Share below, choose “Add to Home Screen”, open the app from the home screen and turn notifications on here.',
      pushUnsupported: 'This phone or browser cannot do notifications. Please open this page regularly and check.',
      pushDenied: 'Notifications are blocked for this page. Please allow them again in your phone/browser settings.',
      pushError: 'That did not work. Please check your internet and tap again.',
      pushDone: '✅ Done! Notifications are on.',
      pushDisabledNote: '🔕 Turned off. No more phone notifications.',
      pushRoleNote: 'Only the team coach can turn notifications on (not the assistant coach or preview).',
      pushBusy: 'One moment …'
    }
  };
  function lang() {
    if ((mode === 'coach' || mode === 'admin') && window.HC_I18N) {
      var l = window.HC_I18N.lang();
      if (DICT[l]) return l;
    }
    return 'de';
  }
  function T(key, vars) {
    var v = (DICT[lang()] && DICT[lang()][key]) || DICT.de[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) {
      v = v.split('{' + k + '}').join(String(vars[k]));
    });
    return v;
  }
  function locale() {
    return lang() === 'ar' ? 'ar-u-nu-latn' : lang() === 'en' ? 'en-GB' : 'de-DE';
  }
  var eur = function (n) {
    return new Intl.NumberFormat(locale(),
      { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
  };
  var fmtDate = function (iso) {
    if (!iso) return '';
    return new Date(iso + 'T12:00:00').toLocaleDateString(locale(),
      { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  function dots(n) {
    var h = '<span style="letter-spacing:3px;color:#7DD3FC">';
    for (var i = 1; i <= 5; i++) h += i <= n ? '●' : '<span style="color:#475569">●</span>';
    return h + '</span>';
  }
  function card(title, inner) {
    return '<h2>' + esc(title) + '</h2><div class="card">' + inner + '</div>';
  }
  var css = document.createElement('style');
  css.textContent = '.cu-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-top:1px solid rgba(125,211,252,.15)}' +
    '.cu-row:first-child{border-top:0}.cu-pill{font-size:12px;padding:3px 10px;border-radius:999px;background:rgba(56,189,248,.16);color:#7DD3FC;white-space:nowrap}' +
    '.cu-pill.open{background:rgba(244,114,182,.16);color:#f9a8d4}.cu-pill.ok{background:rgba(52,211,153,.16);color:#6ee7b7}' +
    '.cu-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.cu-toggle{min-height:44px}' +
    '.cu-check{display:flex;gap:10px;align-items:center;padding:6px 0}.cu-check input{width:auto;margin:0}' +
    '.cu-score{display:flex;align-items:center;gap:8px}.cu-score button{width:44px;min-height:44px;margin:0;padding:0}' +
    '.cu-lbl{font-size:13px;color:#B6C2D2;display:block;margin-top:12px}';
  document.head.appendChild(css);

  /* ---------- Web Push opt-in (parent + coach) -------------------- */
  function pushIsIos() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function pushStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
  }
  function pushSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window &&
      'Notification' in window && window.isSecureContext;
  }
  function b64u(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function randomHex(n) {
    var b = new Uint8Array(n); crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) {
      return ('0' + x.toString(16)).slice(-2);
    }).join('');
  }
  /* Same encrypted-record protocol as the kids app: ECDH P-256 +
     HKDF('u12-push-sub-v1'/'subscription') + AES-256-GCM, so the
     subscription endpoint/keys never travel or rest in plain text. */
  function encryptRecord(subJson, publicJwk, secretHash, player) {
    return crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
      .then(function (pair) {
        return Promise.all([
          crypto.subtle.exportKey('raw', pair.publicKey),
          crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
        ]).then(function (res) {
          return crypto.subtle.deriveBits({ name: 'ECDH', public: res[1] }, pair.privateKey, 256)
            .then(function (shared) {
              return crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
            }).then(function (hkdf) {
              return crypto.subtle.deriveKey(
                { name: 'HKDF', hash: 'SHA-256',
                  salt: new TextEncoder().encode('u12-push-sub-v1'),
                  info: new TextEncoder().encode('subscription') },
                hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
            }).then(function (key) {
              var iv = crypto.getRandomValues(new Uint8Array(12));
              var plain = new TextEncoder().encode(JSON.stringify({
                player: player, endpoint: subJson.endpoint,
                keys: subJson.keys, secretHash: secretHash }));
              return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plain)
                .then(function (ct) {
                  return { epk: b64u(res[0]), iv: b64u(iv), ct: b64u(ct) };
                });
            });
        });
      });
  }
  /* The parent session knows its child server-side, but no parent
     response exposes the child's login, and /api/push only accepts a
     record whose encrypted player equals that login. The login is
     derived exactly like the server derives it (first name + age
     part, optional .2/.3… suffix for duplicates); the parent login
     (eltern.<first>.<age>[.n]) gives the same base. Wrong candidates
     are rejected by the server before anything is saved, and the
     subscription is bound to the session's own child regardless —
     a candidate can never subscribe another family. */
  function loginPart(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '');
  }
  function parentPlayerCandidates() {
    var bases = [];
    var parentLogin = '';
    try { parentLogin = localStorage.getItem('club_parent_login') || ''; } catch (e) {}
    var m = parentLogin.match(/^eltern\.(.+?)(?:\.\d+)?$/);
    if (m) bases.push(m[1]);
    var childName = '', ageGroup = '';
    try {
      var h = window.__hcParentHome;
      if (h && h.child) { childName = h.child.name || ''; ageGroup = h.child.age_group || ''; }
    } catch (e) {}
    if (childName) {
      var first = loginPart(childName.trim().split(/\s+/)[0]) || 'spieler';
      var am = String(ageGroup).toLowerCase().match(/u\s?(\d{1,2})/);
      var age = am ? 'u' + am[1] : loginPart(ageGroup).slice(0, 12);
      if (age) bases.push(first + '.' + age);
    }
    var out = [];
    bases.forEach(function (base) {
      [base, base + '.2', base + '.3', base + '.4', base + '.5'].forEach(function (c) {
        if (out.indexOf(c) < 0) out.push(c);
      });
    });
    return out;
  }
  function mountPush(host, kind) {
    if (!host) return;
    var storeKey = kind === 'parent' ? 'club_parent_push' : 'club_coach_push';
    var busy = false, note = '';
    function local() {
      try { return JSON.parse(localStorage.getItem(storeKey) || 'null'); }
      catch (e) { return null; }
    }
    function roleBlocked() {
      if (kind !== 'coach') return false;
      try {
        return (typeof isPreview === 'function' && isPreview()) ||
          (typeof meta === 'function' && meta().role === 'assistant_coach');
      } catch (e) { return false; }
    }
    function paint(state) {
      var hint = kind === 'parent' ? T('pushHintParent') : T('pushHintCoach');
      var h = '<h2>' + esc(T('pushTitle')) + '</h2><div class="card">' +
        '<div class="muted">' + esc(hint) + '</div>';
      if (state === 'role') h += '<div class="muted" style="margin-top:10px">' + esc(T('pushRoleNote')) + '</div>';
      else if (state === 'ios') h += '<div class="muted" style="margin-top:10px">' + esc(T('pushIos')) + '</div>';
      else if (state === 'unsupported') h += '<div class="muted" style="margin-top:10px">' + esc(T('pushUnsupported')) + '</div>';
      else if (state === 'denied') h += '<div class="muted" style="margin-top:10px">' + esc(T('pushDenied')) + '</div>';
      else if (state === 'on') {
        h += '<div style="margin-top:10px"><b>' + esc(T('pushOn')) + '</b></div>' +
          (note ? '<div class="muted" style="margin-top:8px">' + esc(note) + '</div>' : '') +
          '<button type="button" class="btn ghost" data-push-off="1"' + (busy ? ' disabled' : '') + '>' +
          esc(busy ? T('pushBusy') : T('pushOffBtn')) + '</button>';
      } else {
        h += (note ? '<div class="muted" style="margin-top:8px">' + esc(note) + '</div>' : '') +
          '<button type="button" class="btn" data-push-on="1"' + (busy ? ' disabled' : '') + '>' +
          esc(busy ? T('pushBusy') : T('pushOnBtn')) + '</button>';
      }
      host.innerHTML = h + '</div>';
      var onBtn = host.querySelector('[data-push-on]');
      if (onBtn) onBtn.onclick = enable;
      var offBtn = host.querySelector('[data-push-off]');
      if (offBtn) offBtn.onclick = disable;
    }
    function refresh() {
      if (roleBlocked()) { paint('role'); return; }
      if (pushIsIos() && !pushStandalone()) { paint('ios'); return; }
      if (!pushSupported()) { paint('unsupported'); return; }
      if (Notification.permission === 'denied') { paint('denied'); return; }
      paint('off');
      if (local()) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          return reg ? reg.pushManager.getSubscription() : null;
        }).then(function (sub) { if (sub && local()) paint('on'); })
          .catch(function () {});
      }
    }
    function enable() {
      if (busy) return;
      busy = true; note = ''; paint('off');
      var cfg = null, reg = null;
      fetch('/api/push?action=config').then(function (r) {
        if (!r.ok) throw new Error('config');
        return r.json();
      }).then(function (c) {
        cfg = c;
        return navigator.serviceWorker.register('sw.js');
      }).then(function (r) {
        reg = r;
        return Notification.requestPermission();
      }).then(function (perm) {
        if (perm !== 'granted') throw new Error('denied');
        return reg.pushManager.getSubscription().then(function (old) {
          return old || reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: unb64u(cfg.vapidPublicKey) });
        });
      }).then(function (sub) {
        var id = 'push-' + randomHex(12), secret = randomHex(24);
        return crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
          .then(function (digest) {
            var hash = Array.prototype.map.call(new Uint8Array(digest), function (x) {
              return ('0' + x.toString(16)).slice(-2);
            }).join('');
            var platform = pushIsIos() ? 'ios'
              : (/Android/.test(navigator.userAgent) ? 'android' : 'other');
            var token = '';
            try {
              token = kind === 'parent'
                ? (localStorage.getItem('club_parent_token') || '')
                : (typeof window.token === 'function' ? window.token()
                   : (localStorage.getItem('club_coach_token') || ''));
            } catch (e) {}
            var candidates = kind === 'parent' ? parentPlayerCandidates() : ['__coach__'];
            if (!candidates.length) throw new Error('no-player');
            var attempt = function (i) {
              var player = candidates[i];
              return encryptRecord(sub.toJSON(), cfg.encryptPublicJwk, hash, player)
                .then(function (enc) {
                  var body = { action: 'subscribe',
                    record: Object.assign({ id: id, player: player, platform: platform }, enc) };
                  if (kind === 'parent') body.parentToken = token;
                  else body.coachToken = token;
                  return fetch('/api/push', { method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body) });
                }).then(function (r) {
                  if (r.ok) return player;
                  if (r.status === 400 && i + 1 < candidates.length) return attempt(i + 1);
                  throw new Error('save-' + r.status);
                });
            };
            return attempt(0).then(function (player) {
              try {
                localStorage.setItem(storeKey,
                  JSON.stringify({ id: id, secret: secret, player: player }));
              } catch (e) {}
            });
          });
      }).then(function () {
        busy = false; note = T('pushDone'); paint('on');
      }).catch(function (e) {
        busy = false;
        if ((e && e.message === 'denied') ||
            (window.Notification && Notification.permission === 'denied')) {
          paint('denied'); return;
        }
        note = T('pushError'); paint('off');
      });
    }
    function disable() {
      if (busy) return;
      busy = true; paint('on');
      var rec = local();
      var done = function () {
        try { localStorage.removeItem(storeKey); } catch (e) {}
        busy = false; note = T('pushDisabledNote'); paint('off');
      };
      /* Only this role's server record is removed; the browser
         subscription itself stays, because another role on the same
         device (e.g. a kid) may share the same endpoint. */
      if (!rec) { done(); return; }
      fetch('/api/push', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe', id: rec.id, secret: rec.secret }) })
        .then(done).catch(done);
    }
    refresh();
  }

  /* ---------- coach: fees + register + matches + development ---- */
  function coachUI() {
    var mehr = document.querySelector('.tab-mehr');
    var kal = document.querySelector('.tab-kalender');
    if (!mehr || document.getElementById('cuFees')) return;
    mountPush(document.getElementById('pushCardCoach'), 'coach');
    var team = function () {
      try { return (typeof meta === 'function' && meta().team) || undefined; }
      catch (e) { return undefined; }
    };
    var readOnly = function () {
      try {
        return (typeof meta === 'function' && meta().role === 'assistant_coach') ||
          (typeof isPreview === 'function' && isPreview());
      } catch (e) { return false; }
    };
    var note = function (id, msg, bad) {
      var e = document.getElementById(id);
      if (e) { e.textContent = msg || ''; e.style.color = bad ? '#f9a8d4' : '#6ee7b7'; }
    };

    /* register (Kalender tab) */
    if (kal) {
      var reg = document.createElement('div');
      reg.id = 'cuRegisterWrap';
      reg.innerHTML = card(T('regTitle'),
        '<div class="muted">' + esc(T('regHint')) + '</div>' +
        '<label for="cuRegDate">' + esc(T('regDay')) + '</label><input id="cuRegDate" type="date">' +
        '<div id="cuRegList"><div class="muted">' + esc(T('loading')) + '</div></div>' +
        '<span class="cu-lbl" id="cuRegDiffLbl">' + esc(T('regDifficulty')) + '</span>' +
        '<div class="cu-grid" role="group" aria-labelledby="cuRegDiffLbl" style="grid-template-columns:1fr 1fr 1fr">' +
        ['leicht|diffEasy', 'genau_richtig|diffRight', 'schwer|diffHard'].map(function (x) {
          var p = x.split('|');
          return '<button type="button" class="ghost cu-diff" data-diff="' + p[0] + '">' + esc(T(p[1])) + '</button>';
        }).join('') + '</div>' +
        '<div class="write-only"><button id="cuRegSave">' + esc(T('regSave')) + '</button></div>' +
        '<div class="muted" id="cuRegNote"></div>');
      kal.appendChild(reg);
      var regState = { date: null, present: {}, difficulty: null };
      var loadRegister = function (date) {
        api('attendance-register', { team: team(), date: date || undefined }).then(function (d) {
          regState.date = d.date; regState.difficulty = d.difficulty;
          regState.present = {};
          document.getElementById('cuRegDate').value = d.date;
          document.getElementById('cuRegList').innerHTML = d.players.length
            ? d.players.map(function (p) {
                regState.present[p.id] = p.present === true;
                return '<div class="cu-row"><div><div class="name">' + esc(p.name) + '</div>' +
                  '<div class="muted">' + esc(p.rsvp === 'zusage' ? T('rsvpYes') :
                    p.rsvp === 'absage' ? T('rsvpNo') : T('rsvpNone')) + '</div></div>' +
                  '<button type="button" class="ghost cu-toggle" data-reg="' + esc(p.id) + '">' +
                  esc(p.present === true ? T('presentYes') : p.present === false ? T('presentNo') : T('presentOpen')) +
                  '</button></div>';
              }).join('')
            : '<div class="muted">' + esc(T('noPlayers')) + '</div>';
          document.querySelectorAll('[data-reg]').forEach(function (b) {
            b.onclick = function () {
              var id = b.dataset.reg;
              regState.present[id] = !regState.present[id];
              b.textContent = regState.present[id] ? T('presentYes') : T('presentNo');
            };
          });
          document.querySelectorAll('.cu-diff').forEach(function (b) {
            b.style.outline = b.dataset.diff === regState.difficulty
              ? '2px solid #38BDF8' : '';
            b.onclick = function () {
              regState.difficulty = b.dataset.diff;
              document.querySelectorAll('.cu-diff').forEach(function (x) {
                x.style.outline = x === b ? '2px solid #38BDF8' : '';
              });
            };
          });
          note('cuRegNote', d.saved_at ? T('regConfirmed', { date: fmtDate(d.date) }) : '');
        }).catch(function (e) {
          document.getElementById('cuRegList').innerHTML =
            '<div class="muted">' + esc(T('loadFailed', { msg: e.message })) + '</div>';
        });
      };
      document.getElementById('cuRegDate').onchange = function (e) { loadRegister(e.target.value); };
      document.getElementById('cuRegSave').onclick = function () {
        if (readOnly()) return;
        api('attendance-register-save', { team: team(), date: regState.date,
          difficulty: regState.difficulty,
          present: Object.keys(regState.present).map(function (id) {
            return { id: id, present: regState.present[id] };
          }) }).then(function () {
          note('cuRegNote', T('regSaved'));
          loadRegister(regState.date);
        }).catch(function (e) { note('cuRegNote', T('saveFailed', { msg: e.message }), true); });
      };
      window.__cuLoadRegister = loadRegister;
    }

    /* fees + matches + development (Mehr tab) */
    var wrap = document.createElement('div');
    wrap.id = 'cuWrap';
    wrap.innerHTML =
      '<div id="cuFees">' + card(T('feesTitle'),
        '<div class="muted">' + esc(T('feesHint')) + '</div>' +
        '<div class="cu-grid"><div><label for="cuFeeMonth">' + esc(T('month')) + '</label><input id="cuFeeMonth" type="month"></div>' +
        '<div><label for="cuFeeAmount">' + esc(T('amount')) + '</label><input id="cuFeeAmount" inputmode="decimal" placeholder="0"></div></div>' +
        '<label class="cu-check" for="cuFeeFamily"><input type="checkbox" id="cuFeeFamily"> ' +
        esc(T('familySee')) + '</label>' +
        '<div id="cuFeeTotals" class="muted"></div>' +
        '<div id="cuFeeWarn" class="muted" style="color:#fbbf24"></div>' +
        '<div id="cuFeeList"><div class="muted">' + esc(T('loading')) + '</div></div>' +
        '<div class="write-only"><button id="cuFeeSave">' + esc(T('feeSave')) + '</button>' +
        '<button class="ghost" id="cuFeeRemind">' + esc(T('feeRemindPrepare')) + '</button>' +
        '<div id="cuFeePrepared"></div></div>' +
        '<div class="muted" id="cuFeeNote"></div>') + '</div>' +
      '<div id="cuMatches">' + card(T('matchesTitle'),
        '<div class="muted">' + esc(T('matchesHint')) + '</div>' +
        '<div id="cuMatchList"><div class="muted">' + esc(T('loading')) + '</div></div>' +
        '<div class="write-only"><label for="cuMatchDate">' + esc(T('date')) + '</label><input id="cuMatchDate" type="date">' +
        '<label for="cuMatchOpp">' + esc(T('opponent')) + '</label><input id="cuMatchOpp" placeholder="' + esc(T('opponentPh')) + '">' +
        '<div class="cu-grid"><div><label for="cuMatchUs">' + esc(T('ourGoals')) + '</label><input id="cuMatchUs" type="number" min="0" value="0"></div>' +
        '<div><label for="cuMatchThem">' + esc(T('theirGoals')) + '</label><input id="cuMatchThem" type="number" min="0" value="0"></div></div>' +
        '<label for="cuMatchForm">' + esc(T('formation')) + '</label><input id="cuMatchForm" placeholder="' + esc(T('formationPh')) + '">' +
        '<span class="cu-lbl" id="cuLineupLbl">' + esc(T('lineupTap')) + '</span><div id="cuMatchLineup" role="group" aria-labelledby="cuLineupLbl"></div>' +
        '<span class="cu-lbl" id="cuBenchLbl">' + esc(T('benchTap')) + '</span><div id="cuMatchBench" role="group" aria-labelledby="cuBenchLbl"></div>' +
        '<label for="cuMatchGoals">' + esc(T('scorers')) + '</label>' +
        '<textarea id="cuMatchGoals" placeholder="Ali 12"></textarea>' +
        '<label for="cuMatchSubs">' + esc(T('subs')) + '</label>' +
        '<textarea id="cuMatchSubs" placeholder="Ali &gt; Ben 30"></textarea>' +
        '<button id="cuMatchSave">' + esc(T('matchSave')) + '</button></div>' +
        '<div class="muted" id="cuMatchNote"></div>') + '</div>' +
      '<div id="cuDev">' + card(T('devTitle'),
        '<div class="muted">' + esc(T('devHint')) + '</div>' +
        '<div id="cuDevList"><div class="muted">' + esc(T('loading')) + '</div></div>' +
        '<div class="muted" id="cuDevNote"></div>') + '</div>';
    mehr.appendChild(wrap);

    var feeState = { month: null, rows: [] };
    /* Totals are recomputed locally from the rows + amount field, so
       marking a player paid updates the count immediately (before
       saving). With amount 0 the money sums stay 0 by logic,
       but the paid count must still move — and we say why. */
    var feeAmount = function () {
      var v = Number(String(document.getElementById('cuFeeAmount').value)
        .replace(',', '.'));
      return isFinite(v) && v > 0 ? v : 0;
    };
    var renderFeeTotals = function () {
      var rows = feeState.rows || [];
      var paid = rows.filter(function (r) { return r.status === 'paid'; }).length;
      var amount = feeAmount();
      document.getElementById('cuFeeTotals').textContent = T('feeTotals', {
        received: eur(paid * amount), open: eur((rows.length - paid) * amount),
        paid: paid, total: rows.length });
      document.getElementById('cuFeeWarn').textContent = amount > 0 ? ''
        : T('feeAmountWarn');
    };
    var feeStatusText = function (r) {
      return r.status === 'paid'
        ? T('feePaidPlain') + (r.method === 'cash' ? ' · ' + T('feeCash')
          : r.method === 'transfer' ? ' · ' + T('feeTransfer') : '')
        : T('feeOpen') + (r.reminded_at ? ' · ' + T('feeReminded') : '');
    };
    var loadFees = function (month) {
      api('fees', { team: team(), month: month || undefined }).then(function (d) {
        feeState = d;
        document.getElementById('cuFeeMonth').value = d.month;
        document.getElementById('cuFeeAmount').value = d.amount || '';
        document.getElementById('cuFeeFamily').checked = d.show_to_family;
        renderFeeTotals();
        document.getElementById('cuFeeList').innerHTML = d.rows.length
          ? d.rows.map(function (r) {
              return '<div class="cu-row"><div><div class="name">' + esc(r.name) + '</div>' +
                '<div class="muted" data-fee-status="' + esc(r.id) + '">' +
                esc(feeStatusText(r)) + '</div></div>' +
                '<button type="button" class="ghost cu-toggle" data-fee="' + esc(r.id) + '">' +
                esc(r.status === 'paid' ? T('feePaid') : T('feeOpen')) + '</button></div>';
            }).join('')
          : '<div class="muted">' + esc(T('noPlayers')) + '</div>';
        document.querySelectorAll('[data-fee]').forEach(function (b) {
          b.onclick = function () {
            var r = feeState.rows.find(function (x) { return x.id === b.dataset.fee; });
            if (!r) return;
            r.status = r.status === 'paid' ? 'open' : 'paid';
            if (r.status === 'paid' && !r.method) r.method = 'transfer';
            b.textContent = r.status === 'paid' ? T('feePaid') : T('feeOpen');
            var st = document.querySelector(
              '[data-fee-status="' + CSS.escape(r.id) + '"]');
            if (st) st.textContent = feeStatusText(r);
            renderFeeTotals();
            note('cuFeeNote', T('feeUnsaved'));
          };
        });
      }).catch(function (e) {
        document.getElementById('cuFeeList').innerHTML =
          '<div class="muted">' + esc(T('loadFailed', { msg: e.message })) + '</div>';
      });
    };
    document.getElementById('cuFeeMonth').onchange = function (e) { loadFees(e.target.value); };
    document.getElementById('cuFeeAmount').oninput = renderFeeTotals;
    document.getElementById('cuFeeSave').onclick = function () {
      if (readOnly()) return;
      api('fees-save', { team: team(), month: feeState.month,
        amount: Number(String(document.getElementById('cuFeeAmount').value).replace(',', '.')) || 0,
        show_to_family: document.getElementById('cuFeeFamily').checked,
        entries: feeState.rows.map(function (r) {
          return { id: r.id, status: r.status, method: r.method };
        }) }).then(function () {
        note('cuFeeNote', T('feeSaved')); loadFees(feeState.month);
      }).catch(function (e) { note('cuFeeNote', T('saveFailed', { msg: e.message }), true); });
    };
    document.getElementById('cuFeeRemind').onclick = function () {
      if (readOnly()) return;
      api('fees-remind', { team: team(), month: feeState.month }).then(function (d) {
        var box = document.getElementById('cuFeePrepared');
        if (!d.prepared.length) {
          box.innerHTML = '<div class="muted">' + esc(T('feeNonePaid')) + '</div>';
          return;
        }
        box.innerHTML = '<div class="muted">' + esc(T('feePrepared', { n: d.prepared.length })) + '</div>' +
          d.prepared.map(function (p) {
            return '<div class="cu-row"><span>' + esc(p.name) + '</span>' +
              '<span class="cu-pill open">' + esc(T('feeOpen')) + '</span></div>';
          }).join('') +
          '<button id="cuFeeSend">' + esc(T('feeSendNow')) + '</button>';
        document.getElementById('cuFeeSend').onclick = function () {
          api('fees-remind', { team: team(), month: feeState.month, send: true })
            .then(function (r) {
              box.innerHTML = '<div class="muted">' + esc(T('feeSent', { n: r.count })) + '</div>';
              loadFees(feeState.month);
            }).catch(function (e) { note('cuFeeNote', T('feeSendFailed', { msg: e.message }), true); });
        };
      }).catch(function (e) { note('cuFeeNote', T('feePrepareFailed', { msg: e.message }), true); });
    };

    var matchState = { players: [], lineup: {}, bench: {} };
    var renderMatchPickers = function () {
      ['Lineup', 'Bench'].forEach(function (kind) {
        var el = document.getElementById('cuMatch' + kind);
        var sel = kind === 'Lineup' ? matchState.lineup : matchState.bench;
        el.innerHTML = matchState.players.map(function (p) {
          return '<button type="button" class="ghost cu-toggle" data-' + kind.toLowerCase() +
            '="' + esc(p.id) + '" aria-pressed="' + (sel[p.id] ? 'true' : 'false') +
            '" style="width:auto;margin:3px;' +
            (sel[p.id] ? 'outline:2px solid #38BDF8;' : '') + '">' + esc(p.name) + '</button>';
        }).join('') || '<div class="muted">' + esc(T('noPlayers')) + '</div>';
        el.querySelectorAll('button').forEach(function (b) {
          b.onclick = function () {
            var id = b.dataset[kind.toLowerCase()];
            sel[id] = !sel[id];
            b.style.outline = sel[id] ? '2px solid #38BDF8' : '';
            b.setAttribute('aria-pressed', sel[id] ? 'true' : 'false');
          };
        });
      });
    };
    var matchLine = function (m) {
      return '<div class="cu-row"><div><div class="name">' +
        esc(m.home ? T('we') : m.opponent) + ' ' + m.score_us + ':' + m.score_them +
        ' ' + esc(m.home ? m.opponent : T('we')) + '</div>' +
        '<div class="muted">' + fmtDate(m.date) +
        (m.formation ? ' · ' + esc(m.formation) : '') +
        (m.goals.length ? '<br>' + esc(T('goals')) + ': ' + m.goals.map(function (g) {
          return esc(g.name) + ' ' + g.minute + '′';
        }).join(', ') : '') +
        (m.lineup_names.length ? '<br>' + esc(T('lineup')) + ': ' +
          m.lineup_names.map(esc).join(', ') : '') +
        (m.subs.length ? '<br>' + esc(T('subsLabel')) + ': ' + m.subs.map(function (s) {
          return esc(s.out_name) + ' → ' + esc(s.in_name) + ' ' + s.minute + '′';
        }).join(', ') : '') + '</div></div>' +
        '<span class="cu-pill">' + m.score_us + ':' + m.score_them + '</span></div>';
    };
    var loadMatches = function () {
      api('matches', { team: team() }).then(function (d) {
        matchState.players = d.players;
        renderMatchPickers();
        document.getElementById('cuMatchList').innerHTML = d.matches.length
          ? d.matches.map(matchLine).join('')
          : '<div class="muted">' + esc(T('noMatches')) + '</div>';
      }).catch(function (e) {
        document.getElementById('cuMatchList').innerHTML =
          '<div class="muted">' + esc(T('loadFailed', { msg: e.message })) + '</div>';
      });
    };
    document.getElementById('cuMatchDate').value = new Date().toISOString().slice(0, 10);
    document.getElementById('cuMatchSave').onclick = function () {
      if (readOnly()) return;
      var byName = {};
      matchState.players.forEach(function (p) { byName[p.name.toLowerCase()] = p.id; });
      var goals = document.getElementById('cuMatchGoals').value.split('\n')
        .map(function (line) {
          var m = line.trim().match(/^(.*?)\s+(\d{1,3})$/);
          if (!m) return null;
          var id = byName[m[1].trim().toLowerCase()];
          return id ? { player_id: id, minute: Number(m[2]) } : null;
        }).filter(Boolean);
      var subs = document.getElementById('cuMatchSubs').value.split('\n')
        .map(function (line) {
          var m = line.trim().match(/^(.*?)\s*>\s*(.*?)\s+(\d{1,3})$/);
          if (!m) return null;
          var out = byName[m[1].trim().toLowerCase()];
          var inn = byName[m[2].trim().toLowerCase()];
          return out && inn ? { out_id: out, in_id: inn, minute: Number(m[3]) } : null;
        }).filter(Boolean);
      api('match-save', { team: team(), match: {
        date: document.getElementById('cuMatchDate').value,
        opponent: document.getElementById('cuMatchOpp').value,
        score_us: Number(document.getElementById('cuMatchUs').value) || 0,
        score_them: Number(document.getElementById('cuMatchThem').value) || 0,
        formation: document.getElementById('cuMatchForm').value,
        lineup: Object.keys(matchState.lineup).filter(function (id) { return matchState.lineup[id]; }),
        bench: Object.keys(matchState.bench).filter(function (id) { return matchState.bench[id]; }),
        goals: goals, subs: subs } }).then(function () {
        note('cuMatchNote', T('matchSaved'));
        matchState.lineup = {}; matchState.bench = {};
        loadMatches();
      }).catch(function (e) { note('cuMatchNote', T('saveFailed', { msg: e.message }), true); });
    };

    var loadDev = function () {
      api('development', { team: team() }).then(function (d) {
        document.getElementById('cuDevList').innerHTML =
          (d.due_count ? '<div class="note">' + esc(T('devDue', { n: d.due_count })) + '</div>' : '') +
          (d.rows.length ? d.rows.map(function (r) {
            return '<div style="padding:10px 0;border-top:1px solid rgba(125,211,252,.15)">' +
              '<div class="cu-row" style="border:0;padding:0"><div class="name">' + esc(r.name) + '</div>' +
              (r.due ? '<span class="cu-pill open">' + esc(T('devDuePill')) + '</span>'
                     : '<span class="cu-pill ok">' + fmtDate(r.last.date) + '</span>') + '</div>' +
              (r.last ? d.skills.map(function (k) {
                  return '<div class="cu-row"><span>' + esc(T('skill_' + k)) + '</span>' +
                    dots(r.last.scores[k] || 0) + '</div>';
                }).join('') +
                (r.last.note ? '<div class="muted">„' + esc(r.last.note) + '“</div>' : '') +
                (r.last.next_step ? '<div class="muted">' + esc(T('nextStep')) + ': ' +
                  esc(r.last.next_step) + '</div>' : '')
              : '<div class="muted">' + esc(T('noEval')) + '</div>') +
              '<div class="write-only" data-dev-form="' + esc(r.id) + '">' +
              d.skills.map(function (k) {
                return '<div class="cu-row"><span id="cuDevLbl-' + esc(r.id) + '-' + k + '">' +
                  esc(T('skill_' + k)) + '</span>' +
                  '<span class="cu-score"><button type="button" class="ghost" aria-label="-" data-dev-minus="' +
                  esc(r.id) + ':' + k + '">−</button><b id="cuDev-' + esc(r.id) + '-' + k +
                  '" aria-labelledby="cuDevLbl-' + esc(r.id) + '-' + k + '">3</b>' +
                  '<button type="button" class="ghost" aria-label="+" data-dev-plus="' +
                  esc(r.id) + ':' + k + '">+</button></span></div>';
              }).join('') +
              '<label class="cu-lbl" for="cuDevNote-' + esc(r.id) + '">' + esc(T('notePh')) + '</label>' +
              '<input placeholder="' + esc(T('notePh')) + '" id="cuDevNote-' + esc(r.id) + '">' +
              '<label class="cu-lbl" for="cuDevNext-' + esc(r.id) + '">' + esc(T('nextPh')) + '</label>' +
              '<input placeholder="' + esc(T('nextPh')) + '" id="cuDevNext-' + esc(r.id) + '">' +
              '<button data-dev-save="' + esc(r.id) + '">' + esc(T('devSave')) + '</button></div></div>';
          }).join('') : '<div class="muted">' + esc(T('noPlayers')) + '</div>');
        var bump = function (key, delta) {
          var p = key.split(':');
          var el = document.getElementById('cuDev-' + p[0] + '-' + p[1]);
          if (el) el.textContent = Math.max(1, Math.min(5,
            (Number(el.textContent) || 3) + delta));
        };
        document.querySelectorAll('[data-dev-minus]').forEach(function (b) {
          b.onclick = function () { bump(b.dataset.devMinus, -1); };
        });
        document.querySelectorAll('[data-dev-plus]').forEach(function (b) {
          b.onclick = function () { bump(b.dataset.devPlus, 1); };
        });
        document.querySelectorAll('[data-dev-save]').forEach(function (b) {
          b.onclick = function () {
            if (readOnly()) return;
            var id = b.dataset.devSave;
            var scores = {};
            d.skills.forEach(function (k) {
              scores[k] = Number(document.getElementById('cuDev-' + id + '-' + k).textContent) || 3;
            });
            api('development-save', { team: team(), player_id: id, scores: scores,
              note: document.getElementById('cuDevNote-' + id).value,
              next_step: document.getElementById('cuDevNext-' + id).value })
              .then(function () { note('cuDevNote', T('devSaved')); loadDev(); })
              .catch(function (e) { note('cuDevNote', T('saveFailed', { msg: e.message }), true); });
          };
        });
        if (typeof applyWriteOnly === 'function') applyWriteOnly();
      }).catch(function (e) {
        document.getElementById('cuDevList').innerHTML =
          '<div class="muted">' + esc(T('loadFailed', { msg: e.message })) + '</div>';
      });
    };
    window.__cuLoadAll = function () {
      if (window.__cuLoadRegister) window.__cuLoadRegister();
      loadFees(); loadMatches(); loadDev();
    };
    /* Load once the coach session exists (login happens in page code);
       on a language re-render the session already exists, load now. */
    var main = document.getElementById('main');
    if (main && main.classList.contains('on')) { window.__cuLoadAll(); return; }
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      var m = document.getElementById('main');
      if (m && m.classList.contains('on')) {
        clearInterval(iv); window.__cuLoadAll();
      } else if (tries > 120) clearInterval(iv);
    }, 1000);
  }

  /* ---------- admin: weekly report + backup ---------------------- */
  function adminUI() {
    var admin = document.getElementById('admin');
    if (!admin || document.getElementById('cuReport')) return;
    var wrap = document.createElement('div');
    wrap.id = 'cuAdminWrap';
    wrap.innerHTML =
      '<div id="cuReport">' + card(T('reportTitle'),
        '<div class="muted">' + esc(T('reportHint')) + '</div>' +
        '<div id="cuReportBody"><div class="muted">' + esc(T('loading')) + '</div></div>') + '</div>' +
      '<div id="cuBackup">' + card(T('backupTitle'),
        '<div class="muted">' + esc(T('backupHint')) + '</div>' +
        '<div id="cuBackupBody"><div class="muted">' + esc(T('loading')) + '</div></div>') + '</div>';
    var refresh = document.getElementById('refreshBtn');
    if (refresh && refresh.parentNode === admin) admin.insertBefore(wrap, refresh);
    else admin.appendChild(wrap);
    var load = function () {
      api('weekly-report', {}).then(function (d) {
        document.getElementById('cuReportBody').innerHTML =
          (d.alerts.length ? d.alerts.map(function (a) {
            return '<div class="note">⚠ ' + esc(a.text) + '</div>';
          }).join('') : '<div class="muted">' + esc(T('noAlerts')) + '</div>') +
          d.teams.map(function (t) {
            return '<div class="cu-row"><div><div class="name">' + esc(t.team_name) + '</div>' +
              '<div class="muted">' + esc(T('playersSessions',
                { players: t.players, sessions: t.sessions_4w })) +
              (t.plan ? ' · ' + esc(T('planProgress', { done: t.plan.done, total: t.plan.total })) : '') +
              (t.fees_open !== null ? ' · ' + esc(T('feesOpenN', { n: t.fees_open })) : '') +
              '</div></div><span class="cu-pill">' +
              (t.attendance_rate === null ? '—' : t.attendance_rate + ' %') + '</span></div>';
          }).join('');
      }).catch(function (e) {
        document.getElementById('cuReportBody').innerHTML =
          '<div class="muted">' + esc(T('loadFailed', { msg: e.message })) + '</div>';
      });
      api('backup-status', {}).then(function (d) {
        var last = d.snapshots[0];
        document.getElementById('cuBackupBody').innerHTML =
          '<div class="cu-row"><span>' + esc(T('lastBackup')) + '</span><span class="cu-pill ok">' +
          esc(last ? last.date : '—') + '</span></div>' +
          '<div class="muted">' + (last
            ? esc(T('backupMeta', { rows: last.rows_count,
                sha: String(last.sha256).slice(0, 12), count: d.snapshots.length }))
            : esc(T('noBackup'))) + '</div>' +
          '<button class="ghost" id="cuBackupTest">' + esc(T('backupTest')) + '</button>' +
          '<div class="muted" id="cuBackupNote"></div>' +
          (last ? '<button class="danger" id="cuBackupRestore">' +
            esc(T('backupRestore', { date: last.date })) + '</button>' : '');
        var testBtn = document.getElementById('cuBackupTest');
        if (testBtn) testBtn.onclick = function () {
          api('backup-restore-test', {}).then(function (r) {
            document.getElementById('cuBackupNote').textContent = r.ok
              ? T('backupTestOk', { restored: r.restored_count, rows: r.rows_count })
              : T('backupTestFail');
          }).catch(function (e) {
            document.getElementById('cuBackupNote').textContent =
              T('backupTestFail') + ' ' + e.message;
          });
        };
        var restoreBtn = document.getElementById('cuBackupRestore');
        if (restoreBtn) restoreBtn.onclick = function () {
          if (restoreBtn.dataset.armed !== '1') {
            restoreBtn.dataset.armed = '1';
            restoreBtn.textContent = T('backupRestoreConfirm');
            setTimeout(function () {
              restoreBtn.dataset.armed = '';
              restoreBtn.textContent = T('backupRestore', { date: last.date });
            }, 8000);
            return;
          }
          api('backup-restore', { date: last.date, confirm: 'RESTORE' })
            .then(function (r) {
              document.getElementById('cuBackupNote').textContent =
                T('backupRestored', { written: r.written, date: r.date });
              load();
            }).catch(function (e) {
              document.getElementById('cuBackupNote').textContent =
                T('backupRestoreFailed', { msg: e.message });
            });
        };
      }).catch(function () {
        /* Backup is owner-only: a plain club admin simply sees no card. */
        var el = document.getElementById('cuBackup');
        if (el) el.style.display = 'none';
      });
    };
    if (admin.classList.contains('on')) { load(); return; }
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      if (admin.classList.contains('on')) { clearInterval(iv); load(); }
      else if (tries > 120) clearInterval(iv);
    }, 1000);
  }

  /* ---------- parent / kid: own fee, matches, development -------- */
  function familyHTML(d) {
    var h = '';
    if (d.fee) {
      h += card(T('familyFee'),
        '<div class="cu-row"><span>' + esc(d.fee.month) + ' · ' + eur(d.fee.amount) + '</span>' +
        '<span class="cu-pill ' + (d.fee.status === 'paid' ? 'ok' : 'open') + '">' +
        esc(d.fee.status === 'paid' ? T('feePaid') : T('feeOpen')) + '</span></div>');
    }
    if (d.matches && d.matches.length) {
      h += card(T('matchesTitle'), d.matches.map(function (m) {
        return '<div class="cu-row"><div><div class="name">' + esc(T('we')) + ' ' + m.score_us + ':' +
          m.score_them + ' ' + esc(m.opponent) + '</div>' +
          '<div class="muted">' + fmtDate(m.date) +
          (m.goals.length ? '<br>' + esc(T('goals')) + ': ' + m.goals.map(function (g) {
            return esc(g.name) + ' ' + g.minute + '′';
          }).join(', ') : '') +
          (m.lineup_names.length ? '<br>' + esc(T('lineup')) + ': ' +
            m.lineup_names.map(esc).join(', ') : '') +
          (m.subs.length ? '<br>' + esc(T('subsLabel')) + ': ' + m.subs.map(function (s) {
            return esc(s.out_name) + ' → ' + esc(s.in_name) + ' ' + s.minute + '′';
          }).join(', ') : '') + '</div></div>' +
          '<span class="cu-pill">' + m.score_us + ':' + m.score_them + '</span></div>';
      }).join(''));
    }
    if (d.development && d.development.length) {
      h += card(T('familyDev'), d.development.map(function (e) {
        return '<div style="padding:8px 0;border-top:1px solid rgba(125,211,252,.15)">' +
          '<div class="muted">' + fmtDate(e.date) + '</div>' +
          d.skills.map(function (k) {
            return '<div class="cu-row"><span>' + esc(T('skill_' + k)) + '</span>' +
              dots(e.scores[k] || 0) + '</div>';
          }).join('') +
          (e.note ? '<div class="muted">„' + esc(e.note) + '“</div>' : '') +
          (e.next_step ? '<div class="muted">' + esc(T('nextStep')) + ': ' +
            esc(e.next_step) + '</div>' : '') + '</div>';
      }).join(''));
    }
    return h;
  }
  function parentUI() {
    mountPush(document.getElementById('pushCardParent'), 'parent');
    var host = document.getElementById('profil-body');
    if (!host || document.getElementById('cuFamily')) return;
    var box = document.createElement('div');
    box.id = 'cuFamily';
    host.parentNode.insertBefore(box, host.nextSibling);
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      var screen = document.getElementById('s-profil');
      if (screen && screen.classList.contains('on') &&
          localStorage.getItem('club_parent_token')) {
        clearInterval(iv);
        api('my-club', {}).then(function (d) { box.innerHTML = familyHTML(d); })
          .catch(function () { box.innerHTML = ''; });
      } else if (tries > 180) clearInterval(iv);
    }, 1000);
  }
  function kidUI() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      var app = document.getElementById('app');
      var nav = document.getElementById('bottomnav');
      var token = localStorage.getItem('u12_store_token');
      if (app && nav && nav.style.display !== 'none' && token &&
          !document.getElementById('cuFamily')) {
        fetch('/api/store', { method: 'POST',
          headers: { 'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token },
          body: JSON.stringify({ action: 'my-club' }) })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            if (!d || !document.getElementById('app')) return;
            var html = familyHTML(d);
            if (!html) return;
            var box = document.createElement('div');
            box.id = 'cuFamily';
            box.innerHTML = html;
            document.getElementById('app').appendChild(box);
          }).catch(function () {});
      }
      if (tries > 300) clearInterval(iv);
    }, 2000);
  }

  /* Language switch (coach/admin): rebuild the injected feature UI in
     the new language instead of leaving German cards behind. */
  if (mode === 'coach' || mode === 'admin') {
    document.addEventListener('hc-lang', function () {
      ['cuRegisterWrap', 'cuWrap', 'cuAdminWrap'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.remove();
      });
      if (mode === 'coach') coachUI(); else adminUI();
    });
  }

  if (mode === 'coach') coachUI();
  else if (mode === 'admin') adminUI();
  else if (mode === 'parent') parentUI();
  else if (mode === 'kid') kidUI();
})();
