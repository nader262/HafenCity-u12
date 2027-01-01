'use strict';
/* HafenCity onboarding card guide (2027-01-01).
   One self-contained component for every role page. The page declares
   its role via data-role on this script tag; the signed session payload
   only refines coach vs assistant and the per-user "seen" key. Content
   is strictly per role: a role never sees another role's features.
   Shows once after first login, skippable, replayable via the help
   button. German first, Arabic/English included, dark glass. */
(function () {
  var script = document.currentScript;
  var PAGE_ROLE = (script && script.getAttribute('data-role')) || '';
  var VERSION = 'v2'; /* v2: easy-nav, calendar link, assistant permissions */

  var UI = {
    de: { skip: 'Überspringen', back: 'Zurück', next: 'Weiter', done: 'Los geht’s', guide: 'Anleitung', of: 'von', replay: 'Anleitung ansehen' },
    ar: { skip: 'تخطي', back: 'رجوع', next: 'التالي', done: 'يلا نبلش', guide: 'الدليل', of: 'من', replay: 'عرض الدليل' },
    en: { skip: 'Skip', back: 'Back', next: 'Next', done: 'Let’s go', guide: 'Guide', of: 'of', replay: 'View guide' }
  };

  /* Each card: [icon, title, body]. Icons are inline SVG paths. */
  var I = {
    ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5 3 2.2-1.1 3.5H10.1L9 10.2 12 8Zm-6.5 2L9 10.2M18.5 10 15 10.2M10.1 13.7 8 17M13.9 13.7 16 17',
    home: 'M4 11 12 4l8 7v9h-6v-6H10v6H4v-9Z',
    run: 'M13 4a2 2 0 1 0 0 .01M10 21l2-5-2-2 1-5 3 2 3 1M9 9l-3 2M12 14l3 3 1 4',
    check: 'M5 12.5 10 17.5 19 7',
    cal: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
    msg: 'M4 5h16v11H9l-5 4V5Z',
    user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10c1-4 4-6 7-6s6 2 7 6',
    bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 3H4l2-3Zm4 5a2 2 0 0 0 4 0',
    shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Zm-3 9 2 2 4-4',
    chart: 'M5 20V10M12 20V4M19 20v-8',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c.8-3.5 3-5 6-5s5.2 1.5 6 5M16 5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2 3.8 5',
    book: 'M5 4h13v16H5zM5 4v16M9 8h6M9 12h6',
    euro: 'M18 6a7 7 0 1 0 0 12M4 10h9M4 14h8',
    trophy: 'M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M12 18v3',
    eye: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Zm9 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    key: 'M14 10a5 5 0 1 0 4.6 6.6L21 14v-3h-3v-3h-3l-.4.4A5 5 0 0 0 14 10Zm-3.5.5h.01',
    save: 'M5 4h11l3 3v13H5V4Zm3 0v5h8V4M8 20v-7h8v7',
    list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-7 8a7 7 0 0 0 14 0M12 18v3'
  };

  var CARDS = {
    kid: {
      de: [
        ['ball', 'Willkommen in deiner Team-App!', 'Hier siehst du nur dein Team. Deine PIN ist nur für dich – gib sie niemandem weiter.'],
        ['home', 'Start', 'Auf der Startseite siehst du dein nächstes Training, neue Nachrichten und wie dein letztes Training war.'],
        ['run', 'Training', 'Hier zeigt dir dein Trainer die Übung für das nächste Training – mit Bildern und einfacher Erklärung.'],
        ['check', 'Anmeldung: Kommst du?', 'Sag mit einem Tipp zu oder ab. So weiß dein Trainer sofort, wer kommt, und die Übung passt zur Zahl.'],
        ['cal', 'Plan und Termine', 'Im Plan stehen Trainings und Spiele deines Teams mit Zeit und Ort. Auch der Spielplan vom Verband kann hier erscheinen.'],
        ['msg', 'Nachrichten', 'Du kannst deinem Trainer hier schreiben – ganz ohne Telefonnummer. Die Nachrichten bleiben privat in der App.'],
        ['user', 'Dein Profil', 'Hier siehst du deine Anwesenheit und deine Entwicklung. Niemand wird mit anderen verglichen.'],
        ['bell', 'Erinnerungen und Sprache', 'Aktiviere Benachrichtigungen, damit du kein Training verpasst. Die Sprache kannst du jederzeit wechseln, und diese Anleitung findest du über das Fragezeichen wieder.']
      ],
      ar: [
        ['ball', 'أهلاً فيك بتطبيق فريقك!', 'هون بتشوف فريقك بس. الـPIN تبعك إلك وحدك، لا تعطيه لحدا.'],
        ['home', 'البداية', 'بالصفحة الرئيسية بتشوف تمرينك الجاي ورسائل جديدة وكيف كان آخر تمرين.'],
        ['run', 'التمرين', 'هون مدربك بيفرجيك تمرين الجلسة الجاية بصور وشرح بسيط.'],
        ['check', 'الحضور: جاي؟', 'أكد أو اعتذر بكبسة وحدة، هيك مدربك بيعرف مين جاي والتمرين بيناسب العدد.'],
        ['cal', 'الخطة والمواعيد', 'بالخطة تمارين ومباريات فريقك بالوقت والمكان، وممكن يظهر جدول الاتحاد كمان.'],
        ['msg', 'الرسائل', 'فيك تكتب لمدربك هون بلا رقم تلفون، والرسائل بتضل خاصة بالتطبيق.'],
        ['user', 'بروفايلك', 'هون بتشوف حضورك وتطورك، وما حدا بينقارن بغيره.'],
        ['bell', 'التذكير واللغة', 'فعّل الإشعارات حتى ما يفوتك تمرين. اللغة بتتغير أي وقت، والدليل بيرجع من علامة الاستفهام.']
      ],
      en: [
        ['ball', 'Welcome to your team app!', 'You only see your own team here. Your PIN is yours alone – never share it.'],
        ['home', 'Start', 'The start page shows your next training, new messages and how your last training felt.'],
        ['run', 'Training', 'Your coach shows the drill for the next session here, with pictures and a simple explanation.'],
        ['check', 'Attendance: Are you coming?', 'Confirm or decline with one tap. Your coach instantly knows who is coming and the drill fits the number.'],
        ['cal', 'Plan and dates', 'The plan lists your team’s trainings and matches with time and place. The federation schedule can appear here too.'],
        ['msg', 'Messages', 'You can write to your coach here – no phone number needed. Messages stay private in the app.'],
        ['user', 'Your profile', 'Here you see your attendance and your development. Nobody is compared with anyone else.'],
        ['bell', 'Reminders and language', 'Turn on notifications so you never miss training. You can switch language anytime, and reopen this guide via the question mark.']
      ]
    },
    parent: {
      de: [
        ['shield', 'Willkommen im Elternbereich', 'Sie sehen nur Ihr eigenes Kind und sein Team – keine anderen Kinder, keine Listen.'],
        ['user', 'Profil Ihres Kindes', 'Name, Team und Position, dazu Anwesenheit und die Entwicklungseinschätzung des Trainers – ohne Vergleich mit anderen.'],
        ['cal', 'Termine: Training und Spiele', 'Alle kommenden Trainings und Spiele des Teams Ihres Kindes mit Zeit und Ort, auf Wunsch mit dem offiziellen Spielplan des Verbands.'],
        ['check', 'Zu- oder Absage', 'Melden Sie Ihr Kind mit einem Tipp an oder ab. Der Trainer sieht es sofort und kann die Einheit an die Zahl anpassen.'],
        ['euro', 'Beitrag und Spiel', 'Falls der Trainer es freigibt, sehen Sie den Beitragsstatus Ihres Kindes. Spielergebnisse und Aufstellung erscheinen hier ebenfalls.'],
        ['bell', 'Erinnerungen', 'Aktivieren Sie Benachrichtigungen für Trainingserinnerungen und Absagen – nur für das Team Ihres Kindes.'],
        ['shield', 'Ihre Daten bleiben hier', 'Keine E-Mail, keine Telefonnummer, keine Daten an fremde Firmen. Nachrichten laufen privat in der App.'],
        ['list', 'Sprache und Anleitung', 'Die Sprache lässt sich jederzeit wechseln. Diese Anleitung öffnen Sie jederzeit über das Fragezeichen.']
      ],
      ar: [
        ['shield', 'أهلاً بصفحة الأهل', 'بتشوفوا ابنكن وفريقه بس، لا أولاد تانيين ولا قوائم.'],
        ['user', 'بروفايل ابنكن', 'الاسم والفريق والمركز، مع الحضور وتقييم تطوره من المدرب، بلا مقارنة بغيره.'],
        ['cal', 'المواعيد: تمارين ومباريات', 'كل التمارين والمباريات الجاية لفريق ابنكن بالوقت والمكان، ومع جدول الاتحاد الرسمي إن فعّله المدرب.'],
        ['check', 'تأكيد أو اعتذار', 'أكدوا حضور ابنكن أو اعتذروا بكبسة وحدة، والمدرب بيشوف فوراً وبيعدّل الجلسة حسب العدد.'],
        ['euro', 'الرسم والمباراة', 'إن فعّل المدرب، بتشوفوا حالة رسم ابنكن. ونتيجة المباراة والتشكيلة بيظهروا هون كمان.'],
        ['bell', 'التذكير', 'فعّلوا الإشعارات لتذكير التمرين والإلغاء، لفريق ابنكن بس.'],
        ['shield', 'بياناتكن بتضل هون', 'بلا إيميل وبلا رقم تلفون وبلا بيانات لشركات غريبة، والرسائل خاصة بالتطبيق.'],
        ['list', 'اللغة والدليل', 'اللغة بتتغير أي وقت، والدليل بينفتح أي وقت من علامة الاستفهام.']
      ],
      en: [
        ['shield', 'Welcome to the parents’ area', 'You only see your own child and their team – no other children, no lists.'],
        ['user', 'Your child’s profile', 'Name, team and position, plus attendance and the coach’s development note – with no comparison to others.'],
        ['cal', 'Dates: training and matches', 'All upcoming trainings and matches of your child’s team with time and place, optionally with the official federation schedule.'],
        ['check', 'Confirm or decline', 'Confirm or decline your child with one tap. The coach sees it instantly and can adapt the session to the number.'],
        ['euro', 'Fee and match', 'If the coach enables it, you see your child’s fee status. Match results and line-up appear here too.'],
        ['bell', 'Reminders', 'Turn on notifications for training reminders and cancellations – only for your child’s team.'],
        ['shield', 'Your data stays here', 'No email, no phone number, no data to outside companies. Messages stay private in the app.'],
        ['list', 'Language and guide', 'You can switch language anytime. Reopen this guide anytime via the question mark.']
      ]
    },
    coach: {
      de: [
        ['ball', 'Willkommen, Trainer!', 'Du siehst nur dein eigenes Team. Alles hier spart dir Organisationszeit – Zusagen, Termine und Nachrichten an einem Ort.'],
        ['users', 'Team', 'Spieler anlegen, Anmeldungen deiner Spieler und Eltern freigeben, Benutzernamen kopieren, Probespieler und Warteliste führen und lange Abwesenheiten eintragen.'],
        ['cal', 'Kalender', 'Trainings und Spiele anlegen, eine Einheit absagen (dein Team wird benachrichtigt), Anwesenheit nach dem Training bestätigen und die Schwierigkeit bewerten.'],
        ['book', 'Training', '114 Übungen mit einfacher Erklärung, Übung für die nächste Einheit markieren, Einheiten generieren, an die Zusagen anpassen, Saisonplan über 12 Wochen und Sprachassistent.'],
        ['chart', 'Zusagen auf einen Blick', 'Der Kreis zeigt: Wer kommt, wer fehlt, wer hat noch nicht geantwortet – mit Erinnerung an die, die fehlen.'],
        ['msg', 'Nachrichten', 'Schreibe einzelnen Spielern oder deinem Team – privat in der App, ohne Nummern auszutauschen. Neue Nachrichten zeigen eine Markierung.'],
        ['euro', 'Mehr: Beiträge, Kasse, Spiele', 'Beiträge als bezahlt/offen markieren, Teamkasse führen oder ausblenden, Spiele mit Aufstellung, Wechseln und Torschützen, Entwicklung alle 6 Wochen, Export und Saisonarchiv.'],
        ['shield', 'Datenschutz und Erinnerungen', 'Keine E-Mails, keine Nummern, keine Daten an Fremde. Aktiviere Benachrichtigungen und teile den Elternlink aus dem Menü. Sprache und diese Anleitung: über das Fragezeichen.']
      ],
      ar: [
        ['ball', 'أهلاً مدرب!', 'بتشوف فريقك بس. كل شي هون بيوفّر عليك وقت التنظيم: ردود ومواعيد ورسائل بمكان واحد.'],
        ['users', 'الفريق', 'ضيف لاعبين، اقبل حسابات لاعبيك والأهل، انسخ أسماء الدخول، تابع لاعبي التجربة وقائمة الانتظار، وسجّل الغياب الطويل.'],
        ['cal', 'التقويم', 'ضيف تمارين ومباريات، ألغي جلسة وبيوصل فريقك إشعار، أكد الحضور بعد التمرين وقيّم صعوبته.'],
        ['book', 'التدريب', '114 تمريناً بشرح بسيط، علّم تمرين الجلسة الجاية، ولّد جلسات وعدّلها حسب المؤكدين، خطة فصل 12 أسبوعاً ومساعد صوت.'],
        ['chart', 'الردود بنظرة وحدة', 'الدائرة بتفرجي مين جاي ومين غايب ومين ما رد، مع تذكير للي ما ردوا.'],
        ['msg', 'الرسائل', 'اكتب للاعب أو لفريقك بخصوصية بالتطبيق وبلا تبادل أرقام، والرسائل الجديدة إلها شارة.'],
        ['euro', 'المزيد: رسوم وصندوق ومباريات', 'علّم الرسوم مدفوعة أو مفتوحة، تابع صندوق الفريق أو أخفيه، مباريات بتشكيلة وتبديلات وهدافين، تطور كل 6 أسابيع، تصدير وأرشيف موسم.'],
        ['shield', 'الخصوصية والتذكير', 'بلا إيميلات وبلا أرقام وبلا بيانات لغرباء. فعّل الإشعارات وشارك رابط الأهل من القائمة، والدليل من علامة الاستفهام.']
      ],
      en: [
        ['ball', 'Welcome, coach!', 'You only see your own team. Everything here saves you organisation time – replies, dates and messages in one place.'],
        ['users', 'Team', 'Add players, approve your players’ and parents’ accounts, copy usernames, manage trial players and the waiting list, and record long absences.'],
        ['cal', 'Calendar', 'Create trainings and matches, cancel a session (your team is notified), confirm attendance after training and rate its difficulty.'],
        ['book', 'Training', '114 drills with simple explanations, mark the next drill, generate sessions, adapt them to confirmations, a 12-week season plan and a voice assistant.'],
        ['chart', 'Replies at a glance', 'The circle shows who is coming, who is absent and who has not replied – with a reminder for those missing.'],
        ['msg', 'Messages', 'Write to single players or your team – privately in the app, without exchanging numbers. New messages show a badge.'],
        ['euro', 'More: fees, cash box, matches', 'Mark fees paid or open, keep or hide the team cash box, matches with line-up, substitutions and scorers, development every 6 weeks, export and season archive.'],
        ['shield', 'Privacy and reminders', 'No emails, no numbers, no data to outsiders. Turn on notifications and share the parents’ link from the menu. Language and this guide: via the question mark.']
      ]
    },
    assistant: {
      de: [
        ['eye', 'Willkommen als Co-Trainer!', 'Du siehst dein Team und kannst alles mitlesen – Änderungen macht der Cheftrainer. So bleibt klar, wer entscheidet.'],
        ['users', 'Team und Kalender', 'Spielerliste, Termine, Zusagen und Absagen deines Teams siehst du jederzeit aktuell.'],
        ['book', 'Training und Bibliothek', 'Die markierte Übung, den Plan und alle 114 Übungen mit Erklärung kannst du ansehen und dich vorbereiten.'],
        ['msg', 'Nachrichten und Markierungen', 'Neue Nachrichten und Antworten erkennst du an den Markierungen an den Tabs.'],
        ['shield', 'Was du nicht siehst', 'Beiträge, Teamkasse und Entwicklungseinschätzungen bleiben beim Cheftrainer – zum Schutz der Spieler.'],
        ['bell', 'Erinnerungen und Sprache', 'Aktiviere Benachrichtigungen für dein Team. Sprache wechseln und diese Anleitung wieder öffnen: über das Fragezeichen.']
      ],
      ar: [
        ['eye', 'أهلاً مساعد مدرب!', 'بتشوف فريقك وبتقرأ كل شي، والتعديلات عند المدرب الرئيسي حتى يضل واضح مين بيقرر.'],
        ['users', 'الفريق والتقويم', 'قائمة اللاعبين والمواعيد والردود والاعتذارات لفريقك محدثة دايماً.'],
        ['book', 'التدريب والمكتبة', 'التمرين المعلّم والخطة وكل الـ114 تمريناً بشرحهن فيك تشوفهن وتتحضر.'],
        ['msg', 'الرسائل والشارات', 'الرسائل والردود الجديدة بتبين بشارات على التبويبات.'],
        ['shield', 'شو ما بتشوف', 'الرسوم وصندوق الفريق وتقييمات التطور بيضلوا عند المدرب الرئيسي حماية للاعبين.'],
        ['bell', 'التذكير واللغة', 'فعّل إشعارات فريقك، وبدّل اللغة وارجع للدليل من علامة الاستفهام.']
      ],
      en: [
        ['eye', 'Welcome, assistant coach!', 'You can see your team and read everything – changes are made by the head coach, so it stays clear who decides.'],
        ['users', 'Team and calendar', 'Player list, dates, confirmations and declines of your team are always up to date for you.'],
        ['book', 'Training and library', 'The marked drill, the plan and all 114 drills with explanations are there for your preparation.'],
        ['msg', 'Messages and badges', 'New messages and replies show as badges on the tabs.'],
        ['shield', 'What you do not see', 'Fees, the team cash box and development assessments stay with the head coach – to protect the players.'],
        ['bell', 'Reminders and language', 'Turn on notifications for your team. Switch language and reopen this guide via the question mark.']
      ]
    },
    admin: {
      de: [
        ['chart', 'Willkommen in der Clubleitung', 'Du siehst alle Teams des Vereins mit Spielern, Trainern und Statistiken – aber keine privaten Nachrichten der Teams.'],
        ['users', 'Teams und Trainer', 'Teams anlegen, Trainer einladen, Konten aktivieren oder deaktivieren und offene Einladungen verwalten.'],
        ['check', 'Anmeldungen freigeben', 'Neue Trainer melden sich über den Anmeldelink an und warten auf deine Freigabe. Vorher haben sie keinen Zugriff auf Daten.'],
        ['list', 'Benutzernamen', 'Alle Spielernamen und Benutzernamen des Vereins an einem Ort, mit Suche – PINs werden nie angezeigt.'],
        ['chart', 'Wochenbericht', 'Anwesenheit und Planfortschritt jedes Teams plus höchstens zwei Hinweise, die Aufmerksamkeit brauchen.'],
        ['eye', 'Als Trainer ansehen', 'Du kannst die Seite eines Teams so ansehen, wie der Trainer sie sieht – nur lesend, ohne seine PIN.'],
        ['shield', 'Grenzen und Datenschutz', 'Keine E-Mails, keine Nummern, keine Daten an Fremde. Jedes Team sieht nur sich selbst; du siehst den Verein.'],
        ['bell', 'Sprache und Anleitung', 'Sprache wechseln und diese Anleitung wieder öffnen: über das Fragezeichen.']
      ],
      ar: [
        ['chart', 'أهلاً بإدارة النادي', 'بتشوف كل فرق النادي بلاعبيها ومدربيها وإحصائياتها، بلا رسائل الفرق الخاصة.'],
        ['users', 'الفرق والمدربون', 'أنشئ فرقاً، ادعُ مدربين، فعّل أو عطّل حسابات، وتابع الدعوات المفتوحة.'],
        ['check', 'قبول الطلبات', 'المدربون الجدد بيسجلوا من رابط التسجيل وبيستنوا قبولك، وقبلها ما عندهم أي وصول للبيانات.'],
        ['list', 'أسماء الدخول', 'كل أسماء اللاعبين وأسماء دخولهم بالنادي بمكان واحد مع بحث، والـPIN ما بيظهر أبداً.'],
        ['chart', 'التقرير الأسبوعي', 'حضور كل فريق وتقدم خطته مع تنبيهين كحد أقصى بيحتاجوا انتباه.'],
        ['eye', 'معاينة كمدرب', 'فيك تشوف صفحة أي فريق متل ما بيشوفها مدربه، قراءة فقط وبلا PINه.'],
        ['shield', 'الحدود والخصوصية', 'بلا إيميلات وبلا أرقام وبلا بيانات لغرباء. كل فريق بيشوف حاله وانت بتشوف النادي.'],
        ['bell', 'اللغة والدليل', 'بدّل اللغة وارجع للدليل من علامة الاستفهام.']
      ],
      en: [
        ['chart', 'Welcome to club management', 'You see all teams of the club with players, coaches and statistics – but not the teams’ private messages.'],
        ['users', 'Teams and coaches', 'Create teams, invite coaches, enable or disable accounts and manage open invitations.'],
        ['check', 'Approve registrations', 'New coaches register via the sign-up link and wait for your approval. Before that they have no access to any data.'],
        ['list', 'Usernames', 'All player names and usernames of the club in one place, with search – PINs are never shown.'],
        ['chart', 'Weekly report', 'Attendance and plan progress of every team plus at most two notes that need attention.'],
        ['eye', 'View as coach', 'You can view a team’s page exactly as its coach sees it – read-only, without their PIN.'],
        ['shield', 'Boundaries and privacy', 'No emails, no numbers, no data to outsiders. Each team sees only itself; you see the club.'],
        ['bell', 'Language and guide', 'Switch language and reopen this guide via the question mark.']
      ]
    },
    owner: {
      de: [
        ['key', 'Deine private Seite', 'Diese Seite sieht nur du. Für alle anderen bist du einfach der Trainer deines Teams.'],
        ['users', 'Trainer-Konten steuern', 'Team und Rolle ändern, Konto deaktivieren, Sitzungen beenden, PIN zurücksetzen oder Konto löschen – jede Aktion wird protokolliert.'],
        ['eye', 'Als Trainer ansehen', 'Öffne die Seite jedes Teams genau so, wie der Trainer sie sieht – nur lesend und ohne seine PIN.'],
        ['shield', 'Clubleitung einladen', 'Nur du kannst eine Clubleitung einladen oder deaktivieren. Sie sieht alle Teams, aber nicht diese Seite.'],
        ['key', 'Wiederherstellungscode', 'Erstelle deinen Code und bewahre ihn außerhalb des Handys auf. Ohne Code und PIN gibt es bewusst keine Hintertür.'],
        ['save', 'Sicherung', 'Täglich verschlüsselt, 30 Tage aufbewahrt, zusätzlich eine Kopie außerhalb der Datenbank. Bei einem Fehler wirst du benachrichtigt.'],
        ['list', 'Links und Protokoll', 'Die teilbaren Links für Kinder, Trainer und Leitung findest du hier; dein privater Link wird nie angezeigt. Änderungen stehen im Protokoll.'],
        ['bell', 'Sprache und Anleitung', 'Sprache wechseln und diese Anleitung wieder öffnen: über das Fragezeichen.']
      ],
      ar: [
        ['key', 'صفحتك الخاصة', 'هالصفحة إلك وحدك، وعند الباقيين انت بس مدرب فريقك.'],
        ['users', 'التحكم بحسابات المدربين', 'غيّر الفريق والدور، عطّل حساباً، أنهِ الجلسات، صفّر PIN أو احذف حساباً، وكل إجراء بيتسجل.'],
        ['eye', 'معاينة كمدرب', 'افتح صفحة أي فريق متل ما بيشوفها مدربه تماماً، قراءة فقط وبلا PINه.'],
        ['shield', 'دعوة إدارة النادي', 'انت وحدك بتدعو إدارة النادي أو بتعطلها، وهي بتشوف كل الفرق بس مو هالصفحة.'],
        ['key', 'رمز الاسترجاع', 'أنشئ رمزك واحفظه برا الموبايل، وبلا الرمز والـPIN ما في باب خلفي عن قصد.'],
        ['save', 'النسخ الاحتياطي', 'يومي ومشفر ومحفوظ 30 يوماً، مع نسخة برا قاعدة البيانات، وعند الفشل بيوصلك تنبيه.'],
        ['list', 'الروابط والسجل', 'روابط الأولاد والمدربين والإدارة القابلة للمشاركة هون، ورابطك الخاص ما بيظهر أبداً، والتغييرات بالسجل.'],
        ['bell', 'اللغة والدليل', 'بدّل اللغة وارجع للدليل من علامة الاستفهام.']
      ],
      en: [
        ['key', 'Your private page', 'Only you see this page. To everyone else you are simply the coach of your team.'],
        ['users', 'Control coach accounts', 'Change team and role, disable an account, end sessions, reset a PIN or delete an account – every action is logged.'],
        ['eye', 'View as coach', 'Open any team’s page exactly as its coach sees it – read-only and without their PIN.'],
        ['shield', 'Invite club management', 'Only you can invite or disable club management. They see all teams, but not this page.'],
        ['key', 'Recovery code', 'Create your code and keep it outside your phone. Without code and PIN there is deliberately no back door.'],
        ['save', 'Backup', 'Daily, encrypted, kept 30 days, plus a copy outside the database. You are notified if it fails.'],
        ['list', 'Links and log', 'The shareable links for kids, coaches and management are here; your private link is never shown. Changes are in the log.'],
        ['bell', 'Language and guide', 'Switch language and reopen this guide via the question mark.']
      ]
    }
  };

  var GAME_CARD = {
    de: ['trophy', 'Spiel klug!', 'Das Taktikspiel gehört zu deinem Team: Entscheide schnell, sammle Punkte und fordere deine Mitspieler heraus – ohne Ton.'],
    ar: ['trophy', 'العب بذكاء!', 'لعبة التكتيك لفريقك: قرر بسرعة واجمع نقاط وتحدى رفاقك، بلا صوت.'],
    en: ['trophy', 'Play smart!', 'The tactics game belongs to your team: decide fast, collect points and challenge your teammates – with no sound.']
  };


  /* v2 additions: easy navigation + calendar link (+ assistant rights
     for coach/assistant). Inserted before each role's last card. */
  var NAV_CARDS = {
    kid: {
      de: ['list', 'Suchen, Schnellzugriff & Kalender', 'Oben kannst du alles suchen – auch auf Arabisch oder Englisch. In „Mehr“ heftest du mit dem Stern deine Lieblinge an den Schnellzugriff. Dort findest du auch deinen privaten Kalender-Link fürs Handy.'],
      ar: ['list', 'البحث والوصول السريع والتقويم', 'من فوق فيك تدوّر على كل شي، بالعربي أو الألماني أو الإنجليزي. وبـ«المزيد» ثبّت بالنجمة شغلاتك المفضلة بالوصول السريع، وهنيك رابط تقويمك الخاص للموبايل.'],
      en: ['list', 'Search, quick access & calendar', 'Search everything at the top – in German, Arabic or English. In “More”, pin your favourites to quick access with the star. Your private calendar link for your phone is there too.']
    },
    parent: {
      de: ['list', 'Suchen, Schnellzugriff & Kalender', 'Oben suchen Sie alles – auch auf Arabisch oder Englisch. In „Mehr“ heften Sie mit dem Stern Ihre Favoriten an den Schnellzugriff. Dort steht auch Ihr privater Kalender-Link: einmal ins Handy eintragen, Termine erscheinen automatisch.'],
      ar: ['list', 'البحث والوصول السريع والتقويم', 'من فوق بتدوّروا على كل شي بالعربي أو الألماني أو الإنجليزي. وبـ«المزيد» ثبّتوا بالنجمة المفضلة بالوصول السريع، وهنيك رابط تقويمكن الخاص: مرة وحدة بالموبايل والمواعيد بتظهر لحالها.'],
      en: ['list', 'Search, quick access & calendar', 'Search everything at the top – in German, Arabic or English. In “More”, pin your favourites to quick access with the star. Your private calendar link is there too: add it once to your phone and dates appear automatically.']
    },
    coach: {
      de: ['list', 'Suchen, Schnellzugriff, Kalender & Rechte', 'Oben suchst du alles („Kasse“, „تمرين“, „fees“). „Start“ zeigt heute: nächstes Training, Schnellzugriff (Stern in „Mehr“ heftet an) und was Aufmerksamkeit braucht. In „Mehr“ stehen auch dein privater Kalender-Link und die Rechte deiner Co-Trainer – Standard ist nur Lesen, du schaltest frei, was sie brauchen.'],
      ar: ['list', 'البحث والوصول السريع والتقويم والصلاحيات', 'من فوق بتدوّر على كل شي («كاسة»، Kasse، fees). «البداية» بتفرجي اليوم: التمرين الجاي والوصول السريع (النجمة بـ«المزيد» بتثبّت) وشو بيحتاج انتباهك. وبـ«المزيد» رابط تقويمك الخاص وصلاحيات مساعدينك، الأصل قراءة بس وانت بتفعّل يلي بيحتاجوه.'],
      en: ['list', 'Search, quick access, calendar & rights', 'Search everything at the top (“cash”, “تمرين”, “fees”). “Start” shows today: next training, quick access (star in “More” pins items) and what needs attention. “More” also holds your private calendar link and your assistant coaches’ permissions – read-only by default, you enable what they need.']
    },
    assistant: {
      de: ['list', 'Suchen & deine Rechte', 'Oben suchst du alles in deinem Team. Du liest standardmäßig nur mit; dein Cheftrainer kann dir einzelne Rechte freischalten (z. B. Anwesenheit eintragen). Was du ändern darfst, siehst du direkt an den Knöpfen. Deinen privaten Kalender-Link findest du in „Mehr“.'],
      ar: ['list', 'البحث وصلاحياتك', 'من فوق بتدوّر على كل شي بفريقك. الأصل إنك تقرأ بس، ومدربك الرئيسي بيقدر يفعّلك صلاحيات معينة (مثلاً تسجيل الحضور). يلي بتقدر تعدّله بيبين من الأزرار نفسها، ورابط تقويمك الخاص بـ«المزيد».'],
      en: ['list', 'Search & your permissions', 'Search everything in your team at the top. You are read-only by default; your head coach can enable single permissions for you (e.g. recording attendance). What you may change shows directly on the buttons. Your private calendar link is in “More”.']
    },
    admin: {
      de: ['list', 'Suchen & Schnellzugriff', 'Oben suchst du alles – auch auf Arabisch oder Englisch. „Start“ zeigt, was Aufmerksamkeit braucht, die Tabs unten bleiben immer gleich, und in „Mehr“ heftest du mit dem Stern deine Favoriten an den Schnellzugriff.'],
      ar: ['list', 'البحث والوصول السريع', 'من فوق بتدوّر على كل شي بالعربي أو الألماني أو الإنجليزي. «البداية» بتفرجي شو بيحتاج انتباهك، التبويبات تحت ثابتة، وبـ«المزيد» ثبّت بالنجمة مفضلتك بالوصول السريع.'],
      en: ['list', 'Search & quick access', 'Search everything at the top – in German, Arabic or English. “Start” shows what needs attention, the bottom tabs never move, and in “More” you pin favourites to quick access with the star.']
    },
    owner: {
      de: ['list', 'Suchen & Schnellzugriff', 'Oben suchst du alles – auch auf Arabisch oder Englisch. „Start“ zeigt offene Anfragen, die Tabs unten bleiben gleich, und in „Mehr“ heftest du mit dem Stern deine Favoriten an.'],
      ar: ['list', 'البحث والوصول السريع', 'من فوق بتدوّر على كل شي بالعربي أو الألماني أو الإنجليزي. «البداية» بتفرجي الطلبات المفتوحة، التبويبات تحت ثابتة، وبـ«المزيد» ثبّت بالنجمة مفضلتك.'],
      en: ['list', 'Search & quick access', 'Search everything at the top – in German, Arabic or English. “Start” shows open requests, the bottom tabs never move, and in “More” you pin your favourites with the star.']
    }
  };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function payload(token) {
    try {
      var p = String(token || '').split('.')[0];
      p = p.replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      return JSON.parse(decodeURIComponent(escape(atob(p))));
    } catch (e) { return {}; }
  }
  function visible(el) {
    return !!(el && el.offsetParent !== null || (el && getComputedStyle(el).display !== 'none' && el.classList.contains('on')));
  }
  function screenOn(id) {
    var el = document.getElementById(id);
    return !!(el && el.classList.contains('on'));
  }

  function session() {
    if (PAGE_ROLE === 'kid') {
      var t = lsGet('u12_store_token');
      var nav = document.getElementById('bottomnav');
      if (!t || !nav || nav.style.display === 'none') return null;
      var p = payload(t);
      return { role: 'kid', id: p.login || p.name || 'kid', home: !!(p.is_home_team || p.team === 'u12') };
    }
    if (PAGE_ROLE === 'parent') {
      var pt = lsGet('club_parent_token');
      if (!pt || !(screenOn('s-profil') || screenOn('s-termine'))) return null;
      var pp = payload(pt);
      return { role: 'parent', id: pp.login || pp.name || 'parent' };
    }
    if (PAGE_ROLE === 'coach') {
      if (sessionStorage.getItem('club_coach_preview_token')) return null; /* owner preview */
      var ct = lsGet('club_coach_token');
      if (!ct || !screenOn('main')) return null;
      var cp = payload(ct);
      var meta = {};
      try { meta = JSON.parse(lsGet('club_coach_meta') || '{}'); } catch (e) {}
      var role = (meta.role === 'assistant_coach' || cp.role === 'assistant_coach') ? 'assistant' : 'coach';
      return { role: role, id: meta.name || cp.name || role };
    }
    if (PAGE_ROLE === 'admin') {
      var at = lsGet('club_admin_token');
      if (!at || !screenOn('admin')) return null;
      return { role: 'admin', id: payload(at).name || 'admin' };
    }
    if (PAGE_ROLE === 'owner') {
      var ot = lsGet('u12_coach_store_token');
      if (!ot || !screenOn('main')) return null;
      return { role: 'owner', id: 'owner' };
    }
    return null;
  }

  function lang() {
    var l = lsGet('hc_lang') || document.documentElement.getAttribute('lang') || 'de';
    return UI[l] ? l : 'de';
  }

  var css = [
    '.hc-guide-back{position:fixed;inset:0;z-index:99990;background:rgba(4,10,20,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:flex-end;justify-content:center;padding:16px}',
    '.hc-guide{width:100%;max-width:430px;background:linear-gradient(160deg,#123A4D,#0F1B2E 45%,#0B1220);background-color:#0F1B2E;border:1px solid rgba(125,211,252,.35);border-radius:26px;padding:24px 22px 20px;color:#E2E8F0;box-shadow:0 24px 60px rgba(0,0,0,.55);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;animation:hcGuideUp 320ms ease-out both}',
    '@keyframes hcGuideUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){.hc-guide{animation:none}}',
    '.hc-guide-top{display:flex;justify-content:space-between;align-items:center;gap:10px}',
    '.hc-guide-kicker{font-size:11px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:#7DD3FC}',
    '.hc-guide-langs{display:flex;gap:6px}',
    '.hc-guide-langs button{min-height:36px;padding:6px 10px;border-radius:99px;border:1px solid rgba(125,211,252,.35);background:transparent;color:#B6C2D2;font-weight:800;cursor:pointer;font-family:inherit}',
    '.hc-guide-langs button.on{background:#38BDF8;color:#0B1220;border-color:#38BDF8}',
    '.hc-guide-icon{width:72px;height:72px;border-radius:22px;background:rgba(56,189,248,.16);border:1px solid rgba(125,211,252,.35);display:grid;place-items:center;margin:20px 0 14px}',
    '.hc-guide-icon svg{width:38px;height:38px;stroke:#7DD3FC;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}',
    '.hc-guide h2{font-size:24px;line-height:1.2;margin:0 0 10px}',
    '.hc-guide p{color:#C7D3E4;font-size:16px;line-height:1.65;margin:0;min-height:82px}',
    '.hc-guide-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.10);margin:18px 0 8px;overflow:hidden}',
    '.hc-guide-bar i{display:block;height:100%;background:#38BDF8;border-radius:99px;transition:width 250ms ease}',
    '.hc-guide-count{color:#94A3B8;font-size:13px;font-weight:700}',
    '.hc-guide-actions{display:flex;gap:10px;margin-top:16px}',
    '.hc-guide-actions button{min-height:52px;border-radius:15px;font-weight:900;font-size:16px;cursor:pointer;font-family:inherit;padding:12px 16px}',
    '.hc-guide-next{flex:1;border:0;background:#38BDF8;color:#0B1220}',
    '.hc-guide-backbtn{border:1px solid rgba(125,211,252,.35);background:transparent;color:#7DD3FC}',
    '.hc-guide-skip{width:100%;margin-top:10px;min-height:44px;border:0;background:transparent;color:#94A3B8;font-weight:800;cursor:pointer;font-family:inherit;font-size:15px}',
    '.hc-guide-help{position:fixed;inset-inline-end:16px;bottom:96px;z-index:99980;width:52px;height:52px;border-radius:50%;border:1px solid rgba(125,211,252,.45);background:rgba(11,18,32,.88);color:#7DD3FC;font-size:24px;font-weight:900;cursor:pointer;box-shadow:0 12px 30px rgba(0,0,0,.45);backdrop-filter:blur(10px)}'
  ].join('\n');

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var current = null; /* {role,id,home} */
  var helpBtn = null;
  var openState = null;

  function seenKey(s) { return 'hc_guide_seen:' + VERSION + ':' + s.role + ':' + s.id; }

  function cardsFor(s, l) {
    var cards = (CARDS[s.role] && (CARDS[s.role][l] || CARDS[s.role].de)) || [];
    cards = cards.slice();
    if (s.role === 'kid' && s.home) cards.splice(cards.length - 1, 0, GAME_CARD[l] || GAME_CARD.de);
    var nav = NAV_CARDS[s.role];
    if (nav) cards.splice(cards.length - 1, 0, nav[l] || nav.de);
    return cards;
  }

  function close(markSeen) {
    if (!openState) return;
    if (markSeen && current) lsSet(seenKey(current), '1');
    openState.back.remove();
    document.removeEventListener('keydown', openState.onKey);
    openState = null;
  }

  function open(s) {
    if (openState || !s) return;
    var l = lang();
    var idx = 0;
    var back = document.createElement('div');
    back.className = 'hc-guide-back';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    document.body.appendChild(back);

    function render() {
      var ui = UI[l];
      var cards = cardsFor(s, l);
      var c = cards[idx];
      back.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');
      back.setAttribute('lang', l);
      back.innerHTML =
        '<div class="hc-guide">' +
          '<div class="hc-guide-top"><span class="hc-guide-kicker">' + ui.guide + '</span>' +
          '<span class="hc-guide-langs">' +
            ['de', 'ar', 'en'].map(function (code) {
              return '<button type="button" data-lang="' + code + '"' + (code === l ? ' class="on"' : '') + '>' +
                (code === 'de' ? 'DE' : code === 'ar' ? 'عربي' : 'EN') + '</button>';
            }).join('') +
          '</span></div>' +
          '<div class="hc-guide-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (I[c[0]] || I.ball) + '"/></svg></div>' +
          '<h2></h2><p></p>' +
          '<div class="hc-guide-bar"><i style="width:' + Math.round(((idx + 1) / cards.length) * 100) + '%"></i></div>' +
          '<div class="hc-guide-count">' + (idx + 1) + ' ' + ui.of + ' ' + cards.length + '</div>' +
          '<div class="hc-guide-actions">' +
            (idx > 0 ? '<button type="button" class="hc-guide-backbtn" data-act="back">' + ui.back + '</button>' : '') +
            '<button type="button" class="hc-guide-next" data-act="next">' + (idx === cards.length - 1 ? ui.done : ui.next) + '</button>' +
          '</div>' +
          '<button type="button" class="hc-guide-skip" data-act="skip">' + ui.skip + '</button>' +
        '</div>';
      back.querySelector('h2').textContent = c[1];
      back.querySelector('p').textContent = c[2];
      back.querySelectorAll('[data-lang]').forEach(function (b) {
        b.onclick = function () {
          l = b.getAttribute('data-lang');
          lsSet('hc_lang', l);
          if (window.HC_I18N && HC_I18N.setLang) HC_I18N.setLang(l);
          render();
        };
      });
      back.querySelector('[data-act="next"]').onclick = function () {
        if (idx === cards.length - 1) close(true);
        else { idx++; render(); }
      };
      var bb = back.querySelector('[data-act="back"]');
      if (bb) bb.onclick = function () { idx--; render(); };
      back.querySelector('[data-act="skip"]').onclick = function () { close(true); };
      var nextBtn = back.querySelector('[data-act="next"]');
      if (nextBtn) nextBtn.focus();
    }

    var touchX = null;
    back.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
    back.addEventListener('touchend', function (e) {
      if (touchX == null) return;
      var dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      var cards = cardsFor(s, l);
      var forward = l === 'ar' ? dx > 50 : dx < -50;
      var backward = l === 'ar' ? dx < -50 : dx > 50;
      if (forward && idx < cards.length - 1) { idx++; render(); }
      else if (backward && idx > 0) { idx--; render(); }
    }, { passive: true });

    function onKey(e) {
      var cards = cardsFor(s, l);
      if (e.key === 'Escape') close(true);
      else if (e.key === 'ArrowRight' && idx < cards.length - 1) { idx++; render(); }
      else if (e.key === 'ArrowLeft' && idx > 0) { idx--; render(); }
    }
    document.addEventListener('keydown', onKey);
    openState = { back: back, onKey: onKey };
    render();
  }

  function ensureHelp(s) {
    if (helpBtn) { var lbl = UI[lang()].replay;
      if (helpBtn.getAttribute('aria-label') !== lbl) helpBtn.setAttribute('aria-label', lbl);
      return; }
    helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'hc-guide-help';
    helpBtn.textContent = '?';
    helpBtn.setAttribute('aria-label', UI[lang()].replay);
    helpBtn.title = UI[lang()].replay;
    helpBtn.onclick = function () { if (current) open(current); };
    document.body.appendChild(helpBtn);
  }

  function tick() {
    var s = session();
    if (!s) {
      current = null;
      if (helpBtn) { helpBtn.remove(); helpBtn = null; }
      return;
    }
    var isNewUser = !current || current.role !== s.role || current.id !== s.id;
    current = s;
    ensureHelp(s);
    if (isNewUser && !lsGet(seenKey(s))) {
      /* Let the page finish its first render before covering it. */
      setTimeout(function () {
        if (current && current.id === s.id && !lsGet(seenKey(s))) open(s);
      }, 900);
    }
  }

  /* Public hook: settings screens can call HC_GUIDE.open() to replay. */
  window.HC_GUIDE = {
    open: function () { if (current) open(current); },
    reset: function () { if (current) { try { localStorage.removeItem(seenKey(current)); } catch (e) {} } }
  };

  setInterval(tick, 2000);
  tick();
})();
