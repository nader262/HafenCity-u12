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
