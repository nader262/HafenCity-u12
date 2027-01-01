'use strict';
/* Training-cancellation card for the coach app (push triggers, 2026-12-31).
   Injected under the coach-notifications card only; if that card never
   appears, this script does nothing. Cancelling records the date
   server-side and pushes "Training fällt aus" to the boys once. */
(function () {
  function nextTrainingDate() {
    var d = new Date();
    for (var i = 0; i < 8; i++) {
      var day = d.getDay();
      if (day === 2 || day === 4) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
          '-' + String(d.getDate()).padStart(2, '0');
      }
      d.setDate(d.getDate() + 1);
    }
    return '';
  }
  function inject() {
    if (document.getElementById('cancel-session-card')) return true;
    var heads = document.querySelectorAll('h3');
    var anchor = null;
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].textContent.indexOf('إشعارات المدرب') >= 0) { anchor = heads[i]; break; }
    }
    if (!anchor) return false;
    var card = anchor.closest ? anchor.closest('.card') : anchor.parentElement;
    if (!card || !card.parentElement) return false;
    var box = document.createElement('div');
    box.className = 'card';
    box.id = 'cancel-session-card';
    box.setAttribute('dir', 'rtl');
    box.innerHTML =
      '<h3 style="margin-top:0">🚫 إلغاء تمرين</h3>' +
      '<p>اختار تاريخ التمرين الملغي (ثلاثاء أو خميس). بينحفظ الإلغاء بالخادم، ' +
      'وبيوصل الأولاد إشعار «Training fällt aus»، وما بينبعت تذكير بهاليوم.</p>' +
      '<input type="date" id="cancel-session-date" value="' + nextTrainingDate() + '" ' +
      'style="width:100%;padding:12px;margin:8px 0;border-radius:10px;font-size:16px">' +
      '<button class="btn" id="cancel-session-btn" style="width:100%;background:#7a1f1f">' +
      'إلغاء هالتمرين وإشعار الأولاد</button>' +
      '<div id="cancel-session-msg"></div>';
    card.parentElement.insertBefore(box, card.nextSibling);
    if (!document.getElementById('club-admin-card')) {
      var club = document.createElement('div');
      club.className = 'card';
      club.id = 'club-admin-card';
      club.setAttribute('dir', 'rtl');
      club.innerHTML =
        '<h3 style="margin-top:0">🏟️ إدارة النادي</h3>' +
        '<p>الفرق والمدربون والدعوات لكل النادي.</p>' +
        '<a class="btn" href="club.html" style="display:block;text-align:center;' +
        'text-decoration:none;width:100%">فتح إدارة النادي</a>';
      box.parentElement.insertBefore(club, box.nextSibling);
    }
    var btn = box.querySelector('#cancel-session-btn');
    var msg = box.querySelector('#cancel-session-msg');
    var armed = false;
    btn.addEventListener('click', function () {
      var date = box.querySelector('#cancel-session-date').value;
      if (!date) { msg.innerHTML = '<div class="err">اختار التاريخ أولاً.</div>'; return; }
      if (!armed) {
        armed = true;
        btn.textContent = 'متأكد؟ كبس مرة تانية لإلغاء تمرين ' + date;
        setTimeout(function () {
          armed = false;
          btn.textContent = 'إلغاء هالتمرين وإشعار الأولاد';
        }, 8000);
        return;
      }
      armed = false;
      btn.disabled = true;
      btn.textContent = 'عم نلغي ونبعت الإشعار…';
      var token = '';
      try { token = localStorage.getItem('u12_coach_store_token') || ''; } catch (e) {}
      fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel-session', coachToken: token, date: date })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          btn.disabled = false;
          btn.textContent = 'إلغاء هالتمرين وإشعار الأولاد';
          if (res.ok && res.j && res.j.ok) {
            msg.innerHTML = '<p><b>✅ انلغى تمرين ' + date + '.</b> الإشعار انبعت لـ' +
              (res.j.sent || 0) + ' جهاز من أجهزة الأولاد المفعّلة' +
              (res.j.duplicate ? ' (كان مبعوت قبل، ما تكرر)' : '') + '.</p>';
          } else if (res.j && res.j.error === 'not a training day') {
            msg.innerHTML = '<div class="err">هالتاريخ مو ثلاثاء ولا خميس.</div>';
          } else if (res.j && res.j.error === 'coach session required') {
            msg.innerHTML = '<div class="err">جلستك خلصت. سجّل دخولك من جديد وجرّب.</div>';
          } else {
            msg.innerHTML = '<div class="err">ما زبط الإلغاء. تحقق من الإنترنت وجرّب مرة تانية.</div>';
          }
        }).catch(function () {
          btn.disabled = false;
          btn.textContent = 'إلغاء هالتمرين وإشعار الأولاد';
          msg.innerHTML = '<div class="err">ما زبط الإلغاء. تحقق من الإنترنت وجرّب مرة تانية.</div>';
        });
    });
    return true;
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (inject() || tries > 600) clearInterval(timer);
  }, 1000);
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () { inject(); });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();

/* Spiel klug coach dashboard (step 3, 2026-12-31). Coach-only card:
   the server computes everything and refuses without a coach session,
   so kids/parents never see another kid's data here. The suggested
   drill is only marked for the next session after the coach taps. */
(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function token() {
    try { return localStorage.getItem('u12_coach_store_token') || ''; } catch (e) { return ''; }
  }
  function bar(rate) {
    var v = rate == null ? 0 : rate;
    var color = v >= 70 ? '#2e9e5b' : v >= 45 ? '#d99a16' : '#c0392b';
    return '<span style="display:inline-block;width:90px;height:8px;background:#26334d;border-radius:4px;vertical-align:middle">' +
      '<span style="display:block;height:8px;border-radius:4px;background:' + color + ';width:' + v + '%"></span></span>';
  }
  function render(box, d) {
    var h = '<h3 style="margin-top:0">🎮 لوحة Spiel klug — المدرب فقط</h3>';
    if (!d || !d.kids || !d.kids.length) {
      box.innerHTML = h + '<p>لسا ما في بيانات لعب محفوظة للأولاد.</p>';
      return;
    }
    h += '<p>' + (d.period === 'week'
      ? 'أضعف موضوع بآخر ٧ أيام'
      : 'بيانات آخر ٧ أيام قليلة، فهاد أضعف موضوع بالمجمل') + ': <b>' +
      (d.weakestTeam ? esc(d.weakestTeam.label) + ' (' + d.weakestTeam.rate + '٪ صح من ' +
        d.weakestTeam.total + ' إجابة)' : 'بيانات قليلة') + '</b></p>';
    h += '<div>';
    (d.topics || []).forEach(function (t) {
      h += '<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0">' +
        '<span>' + esc(t.label) + (t.lowData ? ' <small>(بيانات قليلة)</small>' : '') + '</span>' +
        '<span>' + bar(t.rate) + ' ' + (t.rate == null ? '—' : t.rate + '٪') +
        ' <small>(' + t.total + ')</small></span></div>';
    });
    h += '</div>';
    if (d.drill) {
      h += '<p style="margin-top:12px">تمرين مقترح من المكتبة لموضوع <b>' + esc(d.drill.label) +
        '</b>:<br><b>' + esc(d.drill.title) + '</b>' +
        (d.drill.category ? ' <small>(' + esc(d.drill.category) + ')</small>' : '') + '</p>' +
        (d.drill.isNext
          ? '<p>✅ هاد التمرين معلّم أصلاً للجلسة الجاية' +
            (d.drill.nextSessionDate ? ' (' + esc(d.drill.nextSessionDate) + ')' : '') + '.</p>'
          : '<button class="btn" id="sk-add-drill" style="width:100%">أضفه للجلسة الجاية</button>' +
            '<div id="sk-add-msg"></div>');
    } else {
      h += '<p style="margin-top:12px">ما لقيت تمريناً بالمكتبة بيطابق أضعف موضوع.</p>';
    }
    if (d.groups && d.groups.length) {
      h += '<h4>مجموعات بنفس الضعف</h4>';
      d.groups.forEach(function (g) {
        h += '<p><b>' + esc(g.label) + ':</b> ' + g.names.map(esc).join('، ') + '</p>';
      });
    }
    h += '<h4>كل ولد لحالو</h4>';
    d.kids.forEach(function (k) {
      h += '<div style="padding:8px 0;border-top:1px solid #26334d"><b>' + esc(k.name) + '</b>' +
        ' <small>(' + k.answered + ' سؤال مجاب، ' + k.weekAnswers + ' هالأسبوع)</small><br>' +
        (k.lowData
          ? '<small>بيانات قليلة لسا — ما في حكم موثوق على القوة والضعف.</small>'
          : 'قوة: <b>' + esc(k.strongest.label) + '</b> ' + k.strongest.rate + '٪ · ' +
            'ضعف: <b>' + esc(k.weakest.label) + '</b> ' + k.weakest.rate + '٪') +
        '</div>';
    });
    h += '<p><small>هاللوحة للمدرب فقط ومحمية من الخادم؛ كل ولد وأهله بيشوفوا بياناته هو بس.</small></p>';
    box.innerHTML = h;
    var btn = box.querySelector('#sk-add-drill');
    if (btn && d.drill) {
      var armed = false;
      btn.addEventListener('click', function () {
        var msg = box.querySelector('#sk-add-msg');
        if (!armed) {
          armed = true;
          btn.textContent = 'متأكد؟ كبس مرة تانية لتعليم هالتمرين للجلسة الجاية';
          setTimeout(function () { armed = false; btn.textContent = 'أضفه للجلسة الجاية'; }, 8000);
          return;
        }
        armed = false; btn.disabled = true; btn.textContent = 'عم نضيف…';
        fetch('/api/store', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
          body: JSON.stringify({ action: 'coach-game-add-drill', drillId: d.drill.id })
        }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
          .then(function (res) {
            if (res.ok && res.j && res.j.ok) {
              btn.textContent = '✅ انضاف للجلسة الجاية' + (res.j.date ? ' (' + res.j.date + ')' : '');
              if (msg) msg.innerHTML = '<p>صار التمرين المعلّم للجلسة الجاية.</p>';
            } else {
              btn.disabled = false; btn.textContent = 'أضفه للجلسة الجاية';
              if (msg) msg.innerHTML = '<div class="err">ما زبطت الإضافة. سجّل دخولك من جديد وجرّب.</div>';
            }
          }).catch(function () {
            btn.disabled = false; btn.textContent = 'أضفه للجلسة الجاية';
            if (msg) msg.innerHTML = '<div class="err">ما زبطت الإضافة. تحقق من الإنترنت.</div>';
          });
      });
    }
  }
  function inject() {
    if (document.getElementById('sk-dashboard-card')) return true;
    var anchor = document.getElementById('cancel-session-card');
    if (!anchor || !anchor.parentElement) return false;
    var box = document.createElement('div');
    box.className = 'card';
    box.id = 'sk-dashboard-card';
    box.setAttribute('dir', 'rtl');
    box.innerHTML = '<h3 style="margin-top:0">🎮 لوحة Spiel klug — المدرب فقط</h3><p>عم نحمّل…</p>';
    anchor.parentElement.insertBefore(box, anchor.nextSibling);
    fetch('/api/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ action: 'coach-game-dashboard' })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok && res.j && res.j.dashboard) render(box, res.j.dashboard);
        else box.innerHTML = '<h3 style="margin-top:0">🎮 لوحة Spiel klug — المدرب فقط</h3>' +
          '<p>ما قدرت أحمّل اللوحة. سجّل دخولك كمدرب من جديد وجرّب.</p>';
      }).catch(function () {
        box.innerHTML = '<h3 style="margin-top:0">🎮 لوحة Spiel klug — المدرب فقط</h3>' +
          '<p>ما قدرت أحمّل اللوحة. تحقق من الإنترنت.</p>';
      });
    return true;
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (inject() || tries > 600) clearInterval(timer);
  }, 1000);
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () { inject(); });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();

/* Player account requests (2027-01-01). Arabic card for Nader: pending
   self-signups of HIS team only (server enforces it), approve/reject,
   and his players' login names with copy/send. PINs never appear. */
(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function token() {
    try { return localStorage.getItem('u12_coach_store_token') || ''; } catch (e) { return ''; }
  }
  function call(action, extra) {
    var body = { action: action };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    return fetch('/api/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; });
    });
  }
  function loginText(name, login) {
    return 'Hallo ' + name + '! Dein Benutzername für die Team-App: ' + login + '\n' +
      'Anmelden: ' + location.origin + '/\n' +
      'Gib dort deine eigene PIN ein. Die PIN kennt nur du.';
  }
  function render(box, requests, players, note) {
    var h = '<h3 style="margin-top:0">🧑‍🤝‍🧑 حسابات اللاعبين — قبول المدرب</h3>';
    if (note) h += '<p><b>' + esc(note) + '</b></p>';
    h += '<h4>طلبات بانتظار القبول (' + requests.length + ')</h4>';
    if (!requests.length) {
      h += '<p>ما في طلبات معلّقة. أي لاعب بيعمل بروفايل لفريقك بيظهر هون، ' +
        'وما بيقدر يدخل ولا يشوف بيانات الفريق قبل ما تقبله أنت.</p>';
    }
    requests.forEach(function (x) {
      var when = x.requested_at ? new Date(x.requested_at).toLocaleString('de-DE',
        { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      h += '<div style="padding:10px 0;border-top:1px solid #26334d"><b>' + esc(x.name) + '</b>' +
        ' <small>' + esc(x.team_name || '') + (when ? ' · ' + esc(when) : '') +
        (x.duplicate ? ' · ⚠ Name doppelt (الاسم مكرر)' : '') + '</small>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px">' +
        '<button class="btn" data-approve="' + esc(x.id) + '" data-name="' + esc(x.name) + '">✓ قبول</button>' +
        '<button class="btn" data-reject="' + esc(x.id) + '" data-name="' + esc(x.name) +
        '" style="background:#7a1f1f">رفض</button></div></div>';
    });
    h += '<p><small>الرفض بيحذف الحساب وPIN، واسم الدخول بيبقى محجوزاً ما بينورث. ' +
      'مدرب أي فريق تاني ما بيشوف طلبات فريقك ولا بيقدر يقبلها.</small></p>';
    h += '<h4>أسماء دخول لاعبيك</h4>';
    if (!players.length) h += '<p>ما قدرت أحمّل قائمة اللاعبين.</p>';
    players.forEach(function (x) {
      h += '<div style="padding:8px 0;border-top:1px solid #26334d"><b>' + esc(x.name) + '</b>' +
        '<br><small dir="ltr">' + esc(x.login) + '</small>' +
        (x.registered ? ' <small>· PIN محطوطة ✓</small>' : ' <small>· لسا ما حط PIN</small>') +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px">' +
        '<button class="btn" data-copy="' + esc(x.login) + '" data-name="' + esc(x.name) + '">Kopieren نسخ</button>' +
        '<button class="btn" data-send="' + esc(x.login) + '" data-name="' + esc(x.name) + '">Senden إرسال</button>' +
        '</div></div>';
    });
    h += '<p><small>النص الجاهز فيه اسم الدخول ورابط الدخول وتذكير إنو PINه هو — ' +
      'PIN ما بتظهر ولا بتنبعت أبداً.</small></p><div id="pa-msg"></div>';
    box.innerHTML = h;
    function msg(t) { var m = box.querySelector('#pa-msg'); if (m) m.innerHTML = '<p>' + esc(t) + '</p>'; }
    box.querySelectorAll('[data-approve]').forEach(function (b) {
      b.addEventListener('click', function () { decide(box, b, 'approve'); });
    });
    box.querySelectorAll('[data-reject]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.armed !== '1') {
          b.dataset.armed = '1';
          b.textContent = 'متأكد؟ بينحذف الحساب وPIN';
          setTimeout(function () { b.dataset.armed = ''; b.textContent = 'رفض'; }, 6000);
          return;
        }
        decide(box, b, 'reject');
      });
    });
    box.querySelectorAll('[data-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var text = loginText(b.dataset.name, b.dataset.copy);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            msg('اننسخ نص اسم دخول ' + b.dataset.name + ' — جاهز للصق.');
          }).catch(function () { msg('ما زبط النسخ. اسم الدخول: ' + b.dataset.copy); });
        } else msg('ما زبط النسخ. اسم الدخول: ' + b.dataset.copy);
      });
    });
    box.querySelectorAll('[data-send]').forEach(function (b) {
      b.addEventListener('click', function () {
        var text = loginText(b.dataset.name, b.dataset.send);
        if (navigator.share) {
          navigator.share({ title: 'Team-App Anmeldung', text: text }).catch(function () {});
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            msg('اننسخ النص — الصقه وابعته لـ' + b.dataset.name + '.');
          }).catch(function () { msg('ما زبط النسخ. اسم الدخول: ' + b.dataset.send); });
        }
      });
    });
  }
  function decide(box, btn, decision) {
    btn.disabled = true;
    call('player-request-decide', { id: btn.dataset.approve || btn.dataset.reject, decision: decision })
      .then(function (res) {
        if (res.ok && res.j && res.j.ok) {
          load(box, decision === 'approve'
            ? '✅ انقبل ' + btn.dataset.name + ' وصار يقدر يدخل بـPINه. اسم دخوله: ' + res.j.login
            : 'انرفض طلب ' + btn.dataset.name + ' وانحذف الحساب وPIN.');
        } else {
          btn.disabled = false;
          load(box, 'ما زبط القرار. سجّل دخولك كمدرب من جديد وجرّب.');
        }
      }).catch(function () {
        btn.disabled = false;
        load(box, 'ما زبط القرار. تحقق من الإنترنت.');
      });
  }
  function load(box, note) {
    Promise.all([
      call('player-requests', { team: 'u12' }),
      call('team-players', { team: 'u12' })
    ]).then(function (res) {
      var requests = (res[0].ok && res[0].j && res[0].j.requests) || [];
      var players = (res[1].ok && res[1].j && res[1].j.players) || [];
      render(box, requests, players, note || '');
    }).catch(function () {
      box.innerHTML = '<h3 style="margin-top:0">🧑‍🤝‍🧑 حسابات اللاعبين — قبول المدرب</h3>' +
        '<p>ما قدرت أحمّل الطلبات. تحقق من الإنترنت وسجّل دخولك كمدرب.</p>';
    });
  }
  function inject() {
    if (document.getElementById('player-approval-card')) return true;
    var anchor = document.getElementById('club-admin-card') ||
      document.getElementById('cancel-session-card');
    if (!anchor || !anchor.parentElement) return false;
    var box = document.createElement('div');
    box.className = 'card';
    box.id = 'player-approval-card';
    box.setAttribute('dir', 'rtl');
    box.innerHTML = '<h3 style="margin-top:0">🧑‍🤝‍🧑 حسابات اللاعبين — قبول المدرب</h3><p>عم نحمّل…</p>';
    anchor.parentElement.insertBefore(box, anchor.nextSibling);
    load(box, '');
    return true;
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (inject() || tries > 600) clearInterval(timer);
  }, 1000);
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () { inject(); });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();

/* Message recipients (2027-01-01): the legacy coach screen builds the
   recipient list from the device-local roster, which can predate a newly
   approved player. Rebuild it from the server's approved players of
   Nader's team only; the option value is the unique login name so two
   same-name boys never merge, and the login is shown when a name repeats. */
(function () {
  var cache = null, cacheAt = 0, loading = false;
  function token() {
    try { return localStorage.getItem('u12_coach_store_token') || ''; } catch (e) { return ''; }
  }
  function apply(players) {
    var sel = document.getElementById('msg-target');
    if (!sel || !players) return;
    var counts = {};
    players.forEach(function (x) { counts[x.name] = (counts[x.name] || 0) + 1; });
    var wanted = players.map(function (x) { return x.login; }).join('|');
    if (sel.dataset.recipients === wanted) return;
    var current = sel.value;
    sel.innerHTML = '';
    var all = document.createElement('option');
    all.value = 'all'; all.textContent = 'كل الفريق';
    sel.appendChild(all);
    players.forEach(function (x) {
      var o = document.createElement('option');
      o.value = x.login;
      o.textContent = x.name + (counts[x.name] > 1 ? ' (' + x.login + ')' : '') + ' فقط';
      sel.appendChild(o);
    });
    sel.dataset.recipients = wanted;
    var values = ['all'].concat(players.map(function (x) { return x.login; }));
    /* Legacy draft may hold a display name: map it to that boy's login. */
    if (values.indexOf(current) < 0) {
      var byName = players.filter(function (x) { return x.name === current; });
      current = byName.length === 1 ? byName[0].login : 'all';
    }
    sel.value = current;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function refresh(force) {
    var sel = document.getElementById('msg-target');
    if (!sel) return;
    if (cache && !force && Date.now() - cacheAt < 10000) { apply(cache); return; }
    if (loading) return;
    loading = true;
    fetch('/api/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ action: 'team-players', team: 'u12' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      loading = false;
      if (j && j.ok && Array.isArray(j.players)) {
        cache = j.players; cacheAt = Date.now(); apply(cache);
      }
    }).catch(function () { loading = false; });
  }
  var timer = setInterval(function () { refresh(false); }, 1000);
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () { refresh(false); });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();

/* Bottom bar with its own «الإدارة» tab (2027-01-01). Owner/club-admin
   session only: the tab never renders for a plain team coach, and the
   server still refuses every admin action without the role. */
(function () {
  function roles() {
    try {
      var t = localStorage.getItem('u12_coach_store_token') || '';
      var p = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      var payload = JSON.parse(atob(p));
      return Array.isArray(payload.roles) ? payload.roles : [payload.role];
    } catch (e) { return []; }
  }
  function inject() {
    if (document.getElementById('club-bottombar')) return true;
    var r = roles();
    if (r.indexOf('club_admin') < 0 && r.indexOf('owner') < 0) return false;
    if (!document.getElementById('app')) return false;
    var style = document.createElement('style');
    style.textContent =
      '#club-bottombar{position:fixed;inset-inline:0;bottom:0;z-index:9990;display:flex;gap:4px;' +
      'padding:8px 10px calc(8px + env(safe-area-inset-bottom));background:rgba(11,18,32,0.92);' +
      'border-top:1px solid rgba(125,211,252,0.22);backdrop-filter:blur(14px);direction:rtl}' +
      '#club-bottombar a,#club-bottombar button{flex:1;display:flex;flex-direction:column;align-items:center;' +
      'gap:2px;min-height:52px;justify-content:center;color:#94A3B8;text-decoration:none;font-size:12px;' +
      'font-weight:700;border-radius:14px;background:none;border:0;cursor:pointer;font-family:inherit}' +
      '#club-bottombar .on{background:rgba(56,189,248,0.16);color:#7DD3FC}' +
      '#club-bottombar svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.8;' +
      'stroke-linecap:round;stroke-linejoin:round}' +
      'body{padding-bottom:84px}';
    document.head.appendChild(style);
    var bar = document.createElement('nav');
    bar.id = 'club-bottombar';
    bar.setAttribute('aria-label', 'التنقل');
    bar.innerHTML =
      '<button type="button" class="on" data-go="home">' +
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg><span>فريقي</span></button>' +
      '<button type="button" data-go="players">' +
      '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5M16 5.5a3.5 3.5 0 0 1 0 5.6M18.5 15.4c1.6.7 2.5 2.2 2.5 4.6"/></svg><span>اللاعبون</span></button>' +
      '<button type="button" data-go="kidmessages">' +
      '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg><span>الرسائل</span></button>' +
      '<a href="club.html">' +
      '<svg viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M2 21h20M9 7h2M9 11h2M9 15h2"/></svg><span>الإدارة</span></a>';
    document.body.appendChild(bar);
    bar.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        bar.querySelectorAll('.on').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var target = b.getAttribute('data-go');
        if (target === 'home') {
          if (typeof window.nhGoHome === 'function') window.nhGoHome();
          else window.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (typeof window.go === 'function') {
          window.go(target);
        }
      });
    });
    return true;
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (inject() || tries > 600) clearInterval(timer);
  }, 1000);
  if (window.MutationObserver) {
    var obs = new MutationObserver(function () { inject(); });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
