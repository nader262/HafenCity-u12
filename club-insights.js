'use strict';
/* Shared charts (2027-01-01): RSVP donut, training tracking, player
   development. Used by trainer-team.html (own team) and
   club-admin.html (team picker). All strings via HC_I18N; all numbers
   come from the server (coach-insights / player-development), missing
   data renders as — / explicit empty states, never invented. */
(function () {
  var COLORS = { coming: '#34D399', absent: '#F472B6', open: '#FBBF24' };
  var SKILLS = ['passing', 'receiving', 'defending1v1', 'decision', 'effort'];
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function T() { return window.HC_I18N; }
  function injectCss() {
    if (document.getElementById('hc-insights-css')) return;
    var st = document.createElement('style');
    st.id = 'hc-insights-css';
    st.textContent =
      '.hci-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}' +
      '.hci-seg button{margin:0;background:rgba(255,255,255,.055);border:1px solid rgba(125,211,252,.22);color:#7DD3FC}' +
      '.hci-seg button.on{background:#38BDF8;color:#0B1220}' +
      '.hci-donut{display:block;margin:6px auto}' +
      '.hci-legend{display:grid;gap:8px;margin-top:10px}' +
      '.hci-legend button{margin:0;display:flex;justify-content:space-between;align-items:center;' +
      'background:rgba(255,255,255,.055);border:1px solid rgba(125,211,252,.22);color:#E2E8F0;text-align:start}' +
      '.hci-dot{display:inline-block;width:12px;height:12px;border-radius:99px;margin-inline-end:8px;vertical-align:-1px}' +
      '.hci-names{margin-top:10px;line-height:1.9}' +
      '.hci-stack{display:flex;height:18px;border-radius:99px;overflow:hidden;background:rgba(148,163,184,.18);margin:10px 0}' +
      '.hci-stack i{display:block;height:100%}' +
      '.hci-row{padding:11px 0;border-top:1px solid rgba(125,211,252,.15)}' +
      '.hci-row:first-child{border-top:0}' +
      '.hci-kpis{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:12px 0}' +
      '.hci-kpi{background:rgba(255,255,255,.055);border:1px solid rgba(125,211,252,.22);border-radius:18px;padding:12px;text-align:center}' +
      '.hci-kpi b{font-size:26px;color:#7DD3FC;display:block}.hci-kpi span{font-size:12px;color:#B6C2D2}' +
      '.hci-bar{height:12px;border-radius:99px;background:rgba(148,163,184,.18);overflow:hidden;margin:5px 0 10px}' +
      '.hci-bar i{display:block;height:100%;background:#38BDF8;border-radius:99px}' +
      '.hci-monthnav{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0}' +
      '.hci-monthnav button{width:auto;margin:0;padding:8px 16px}' +
      '.hci-chart{width:100%;height:auto;display:block}';
    document.head.appendChild(st);
  }
  function donutSvg(counts) {
    var total = counts.coming + counts.absent + counts.open;
    var cx = 85, cy = 85, r = 72, inner = 46;
    if (!total) {
      return '<svg class="hci-donut" width="170" height="170" viewBox="0 0 170 170" role="img">' +
        '<circle cx="85" cy="85" r="59" fill="none" stroke="rgba(148,163,184,.25)" stroke-width="26"/>' +
        '<text x="85" y="82" text-anchor="middle" fill="#E2E8F0" font-size="34" font-weight="800">—</text>' +
        '<text x="85" y="106" text-anchor="middle" fill="#B6C2D2" font-size="12">' +
        esc(T().t('donut.total')) + '</text></svg>';
    }
    var a0 = -Math.PI / 2, paths = '';
    ['coming', 'absent', 'open'].forEach(function (k) {
      var n = counts[k];
      if (!n) return;
      var a1 = a0 + (n / total) * Math.PI * 2;
      var large = (a1 - a0) > Math.PI ? 1 : 0;
      var p = function (ang, rad) {
        return (cx + rad * Math.cos(ang)).toFixed(1) + ' ' + (cy + rad * Math.sin(ang)).toFixed(1);
      };
      if (n === total) {
        paths += '<circle data-slice="' + k + '" cx="85" cy="85" r="59" fill="none" stroke="' +
          COLORS[k] + '" stroke-width="26" style="cursor:pointer"><title>' +
          esc(T().t('donut.' + k)) + ': ' + n + '</title></circle>';
      } else {
        paths += '<path data-slice="' + k + '" d="M ' + p(a0, r) + ' A ' + r + ' ' + r + ' 0 ' + large +
          ' 1 ' + p(a1, r) + ' L ' + p(a1, inner) + ' A ' + inner + ' ' + inner + ' 0 ' + large +
          ' 0 ' + p(a0, inner) + ' Z" fill="' + COLORS[k] + '" style="cursor:pointer"><title>' +
          esc(T().t('donut.' + k)) + ': ' + n + '</title></path>';
      }
      a0 = a1;
    });
    return '<svg class="hci-donut" width="170" height="170" viewBox="0 0 170 170" role="img">' + paths +
      '<text x="85" y="82" text-anchor="middle" fill="#E2E8F0" font-size="34" font-weight="800">' +
      esc(T().fmtNum(total)) + '</text>' +
      '<text x="85" y="106" text-anchor="middle" fill="#B6C2D2" font-size="12">' +
      esc(T().t('donut.total')) + '</text></svg>';
  }
  var mountSeq = 0;
  function mount(el, opts) {
    injectCss();
    var uid = 'hci' + (++mountSeq) + '-';
    var state = { data: null, mode: 'next', slice: null, month: null,
      playerId: null, dev: null, msg: '', err: '' };
    function team() { return typeof opts.team === 'function' ? opts.team() : opts.team; }
    function load() {
      el.innerHTML = '<div class="card"><div class="muted">' + esc(T().t('common.loading')) + '</div></div>';
      return opts.api('coach-insights', { team: team(), month: state.month || undefined })
        .then(function (d) {
          state.data = d;
          state.month = d.tracking.month;
          if (!state.playerId && d.players.length) state.playerId = d.players[0].id;
          render();
          if (state.playerId) loadDev();
        })
        .catch(function (e) {
          el.innerHTML = '<div class="card"><div class="muted">' +
            esc(e.status === 403 ? T().t('common.forbidden')
              : T().t('common.error', { msg: e.message })) + '</div></div>';
        });
    }
    function loadDev() {
      if (!state.playerId) { state.dev = null; renderDev(); return; }
      opts.api('player-development', { team: team(), player_id: state.playerId })
        .then(function (d) { state.dev = d; renderDev(); })
        .catch(function (e) {
          state.dev = { error: e.status === 403 ? T().t('common.forbidden') : e.message };
          renderDev();
        });
    }
    function donutBlock() {
      var d = state.data, t = T();
      var seg = '<div class="hci-seg">' +
        '<button type="button" data-mode="next" class="' + (state.mode === 'next' ? 'on' : '') + '">' +
        esc(t.t('donut.nextSession')) + '</button>' +
        '<button type="button" data-mode="d30" class="' + (state.mode === 'd30' ? 'on' : '') + '">' +
        esc(t.t('donut.last30')) + '</button></div>';
      var src = state.mode === 'next' ? d.donut_next : d.donut_30;
      if (!src || (state.mode === 'd30' && !src.sessions)) {
        return '<h2>' + esc(t.t('donut.title')) + '</h2><div class="card">' + seg + donutSvg({ coming: 0, absent: 0, open: 0 }) +
          '<div class="muted" style="text-align:center">' +
          esc(t.t(state.mode === 'next' ? 'donut.noNext' : 'donut.noSessions30')) + '</div></div>';
      }
      var head = state.mode === 'next'
        ? '<div class="name">' + esc(t.fmtDate(src.date)) +
          (src.time ? ' · ' + esc(src.time) : '') + '</div>' +
          (src.place ? '<div class="muted">' + esc(src.place) + '</div>' : '')
        : '<div class="name">' + esc(t.t('donut.last30')) + '</div><div class="muted">' +
          esc(t.t('donut.sessions30', { n: t.fmtNum(src.sessions),
            from: t.fmtDate(src.from, { day: '2-digit', month: '2-digit' }),
            to: t.fmtDate(src.to, { day: '2-digit', month: '2-digit', year: 'numeric' }) })) + '</div>';
      var legend = ['coming', 'absent', 'open'].map(function (k) {
        return '<button type="button" data-slice-btn="' + k + '"><span><span class="hci-dot" style="background:' +
          COLORS[k] + '"></span>' + esc(t.t('donut.' + k)) + '</span><b>' +
          esc(t.fmtNum(src.counts[k])) + '</b></button>';
      }).join('');
      var names = '';
      if (state.slice) {
        var list = src[state.slice] || [];
        names = '<div class="hci-names"><b>' + esc(t.t('donut.' + state.slice)) + ':</b> ' +
          (list.length ? list.map(function (p) {
            return esc(p.name) + (p.n && p.n > 1 ? ' (' + esc(t.t('donut.times', { n: t.fmtNum(p.n) })) + ')' : '');
          }).join('، ') : '—') + '</div>';
      }
      var remind = '';
      if (state.mode === 'next' && state.slice === 'open' && d.can_write && src.counts.open > 0) {
        remind = '<button type="button" data-remind="1">' + esc(t.t('donut.remind')) + '</button>';
      }
      return '<h2>' + esc(t.t('donut.title')) + '</h2><div class="card">' + seg + head +
        donutSvg(src.counts) + '<div class="hci-legend">' + legend + '</div>' +
        '<div class="muted">' + esc(t.t('donut.tapSlice')) + '</div>' + names + remind +
        (state.msg ? '<div class="muted" style="color:#34D399">' + esc(state.msg) + '</div>' : '') +
        (state.err ? '<div class="muted" style="color:#F472B6">' + esc(state.err) + '</div>' : '') +
        '</div>';
    }
    function trackingBlock() {
      var d = state.data, t = T(), tr = d.tracking, c = tr.counts;
      var total = c.done + c.upcoming + c.cancelled;
      var stack = total
        ? '<div class="hci-stack" role="img" aria-label="' + esc(t.t('tracking.title')) + '">' +
          (c.done ? '<i style="background:#34D399;width:' + (c.done / total * 100) + '%"></i>' : '') +
          (c.upcoming ? '<i style="background:#38BDF8;width:' + (c.upcoming / total * 100) + '%"></i>' : '') +
          (c.cancelled ? '<i style="background:#F472B6;width:' + (c.cancelled / total * 100) + '%"></i>' : '') +
          '</div>'
        : '';
      var kpis = '<div class="hci-kpis">' +
        [['done', c.done, '#34D399'], ['upcoming', c.upcoming, '#38BDF8'], ['cancelled', c.cancelled, '#F472B6']]
          .map(function (x) {
            return '<div class="hci-kpi"><b style="color:' + x[2] + '">' + esc(t.fmtNum(x[1])) +
              '</b><span>' + esc(t.t('tracking.' + x[0])) + '</span></div>';
          }).join('') + '</div>';
      var rows = tr.sessions.length ? tr.sessions.map(function (s) {
        var pill = s.state === 'cancelled' ? 'pill off' : (s.state === 'done' ? 'pill' : 'pill warn');
        return '<div class="hci-row"><div class="row"><div><div class="name">' +
          esc(t.fmtDate(s.date)) + (s.time ? ' · ' + esc(s.time) : '') + '</div>' +
          '<div class="muted">' + esc(s.title) + (s.place ? ' · ' + esc(s.place) : '') + '</div>' +
          '<div class="muted">' + esc(t.t('tracking.replies', {
            coming: t.fmtNum(s.counts.coming), absent: t.fmtNum(s.counts.absent),
            open: t.fmtNum(s.counts.open) })) + '</div>' +
          (s.marked_drill ? '<div class="muted">' + esc(t.t('tracking.markedDrill')) + ': <b>' +
            esc(s.marked_drill) + '</b></div>' : '') +
          (s.cancelled && s.cancel_reason ? '<div class="muted">' +
            esc(t.t('tracking.cancelReason', { reason: s.cancel_reason })) + '</div>' : '') +
          '</div><span class="' + pill + '">' + esc(t.t('tracking.' + s.state)) + '</span></div></div>';
      }).join('') : '<div class="muted">' + esc(t.t('tracking.noSessions')) + '</div>';
      var marked = tr.marked_drill
        ? '<div class="muted">' + esc(t.t('tracking.markedDrill')) + ': <b>' + esc(tr.marked_drill.title) +
          '</b>' + (tr.marked_drill.date ? ' · ' + esc(t.fmtDate(tr.marked_drill.date)) : '') + '</div>'
        : '<div class="muted">' + esc(t.t('tracking.noMarkedDrill')) + '</div>';
      return '<h2>' + esc(t.t('tracking.title')) + '</h2><div class="card">' +
        '<div class="hci-monthnav"><button type="button" class="ghost" data-month="-1" aria-label="' +
        esc(t.t('tracking.prevMonth')) + '">‹</button><div class="name">' + esc(t.fmtMonth(tr.month)) +
        '</div><button type="button" class="ghost" data-month="1" aria-label="' +
        esc(t.t('tracking.nextMonth')) + '">›</button></div>' +
        stack + kpis + marked + rows +
        '<div class="muted">' + esc(t.t('tracking.libraryNote')) + '</div></div>';
    }
    function devShell() {
      var t = T(), d = state.data;
      var optsHtml = d.players.map(function (p) {
        return '<option value="' + esc(p.id) + '"' +
          (p.id === state.playerId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('');
      return '<h2>' + esc(t.t('dev.title')) + '</h2><div class="card">' +
        '<label for="' + uid + 'player">' + esc(t.t('dev.pickPlayer')) + '</label>' +
        '<select id="' + uid + 'player" data-dev-player="1">' + optsHtml + '</select>' +
        '<div data-dev-body="1"><div class="muted">' + esc(t.t('common.loading')) + '</div></div>' +
        '<div class="muted">' + esc(t.t('dev.privateNote')) + '</div></div>';
    }
    function attendanceChart(series) {
      var pts = [], cumC = 0, cumR = 0;
      series.forEach(function (s, i) {
        if (s.status) { cumR++; if (s.status === 'zusage') cumC++; }
        pts.push({ i: i, rate: cumR ? cumC / cumR : null, status: s.status, date: s.date });
      });
      var W = 640, H = 220, padL = 44, padR = 14, padT = 16, padB = 34;
      var x = function (i) {
        return padL + (series.length <= 1 ? (W - padL - padR) / 2
          : i / (series.length - 1) * (W - padL - padR));
      };
      var y = function (rate) { return padT + (1 - rate) * (H - padT - padB); };
      var grid = [0, 0.5, 1].map(function (g) {
        return '<line x1="' + padL + '" y1="' + y(g) + '" x2="' + (W - padR) + '" y2="' + y(g) +
          '" stroke="rgba(148,163,184,.25)"/><text x="' + (padL - 6) + '" y="' + (y(g) + 4) +
          '" text-anchor="end" fill="#B6C2D2" font-size="12">' + esc(T().fmtPercent(g * 100)) + '</text>';
      }).join('');
      var line = pts.filter(function (p) { return p.rate != null; })
        .map(function (p) { return x(p.i).toFixed(1) + ',' + y(p.rate).toFixed(1); }).join(' ');
      var dots = pts.map(function (p) {
        if (!p.status) return '';
        var col = p.status === 'zusage' ? COLORS.coming : COLORS.absent;
        return '<circle cx="' + x(p.i).toFixed(1) + '" cy="' + y(p.rate).toFixed(1) +
          '" r="5" fill="' + col + '"><title>' + esc(p.date) + '</title></circle>';
      }).join('');
      var first = series[0], lastS = series[series.length - 1];
      var axis = first ? '<text x="' + padL + '" y="' + (H - 10) + '" fill="#B6C2D2" font-size="12">' +
        esc(T().fmtDate(first.date, { day: '2-digit', month: '2-digit' })) + '</text>' +
        '<text x="' + (W - padR) + '" y="' + (H - 10) + '" text-anchor="end" fill="#B6C2D2" font-size="12">' +
        esc(T().fmtDate(lastS.date, { day: '2-digit', month: '2-digit', year: 'numeric' })) + '</text>' : '';
      return '<svg class="hci-chart" viewBox="0 0 640 220" role="img" aria-label="' +
        esc(T().t('dev.attendance')) + '">' + grid +
        (line ? '<polyline points="' + line + '" fill="none" stroke="#38BDF8" stroke-width="3" stroke-linejoin="round"/>' : '') +
        dots + axis + '</svg>';
    }
    function renderDev() {
      var body = el.querySelector('[data-dev-body]');
      if (!body) return;
      var t = T(), d = state.dev;
      if (!d) { body.innerHTML = '<div class="muted">' + esc(t.t('common.noData')) + '</div>'; return; }
      if (d.error) { body.innerHTML = '<div class="muted">' + esc(d.error) + '</div>'; return; }
      var a = d.attendance;
      var html = '<div class="hci-kpis">' +
        '<div class="hci-kpi"><b>' + (a.rate == null ? '—' : esc(t.fmtPercent(a.rate))) +
        '</b><span>' + esc(t.t('dev.attendanceRate')) + '</span></div>' +
        '<div class="hci-kpi"><b>' + esc(t.fmtNum(a.coming)) + '</b><span>' + esc(t.t('donut.coming')) + '</span></div>' +
        '<div class="hci-kpi"><b>' + esc(t.fmtNum(a.absent)) + '</b><span>' + esc(t.t('donut.absent')) + '</span></div></div>';
      html += '<div class="muted">' + esc(t.t('dev.repliedOf', {
        replied: t.fmtNum(a.replied), sessions: t.fmtNum(a.sessions) })) +
        (a.low_data ? ' · ' + esc(t.t('common.lowData')) : '') + '</div>';
      html += a.series.length && a.replied
        ? attendanceChart(a.series)
        : '<div class="muted">' + esc(t.t('dev.noSessionsYet')) + '</div>';
      html += '<div class="muted">' + esc(t.t('dev.lastReply')) + ': ' +
        (a.last_reply ? esc(t.fmtDate(a.last_reply.session_date)) + ' · ' +
          esc(t.t(a.last_reply.status === 'zusage' ? 'donut.coming' : 'donut.absent'))
          : esc(t.t('dev.noReplyYet'))) + '</div>';
      /* Spiel klug — only where the game belongs to this team/role
         (opts.showGame); other teams and assistant coaches see no
         empty game block. */
      var showGame = !opts.showGame || opts.showGame();
      if (showGame) {
      html += '<h2 style="font-size:16px">' + esc(t.t('dev.game')) + '</h2>';
      if (!d.game) {
        html += '<div class="muted">' + esc(t.t('dev.gameNoData')) + '</div>';
      } else {
        var g = d.game;
        html += '<div class="row"><span>' + esc(t.t('dev.gamePoints')) + '</span><b>' +
          esc(t.fmtNum(g.total)) + '</b></div>' +
          '<div class="row"><span>' + esc(t.t('dev.gameAnswered')) + '</span><b>' +
          esc(t.fmtNum(g.answered)) + '</b></div>' +
          (g.low_data ? '<div class="muted">' + esc(t.t('common.lowData')) + '</div>' : '') +
          (g.weakest ? '<div class="row"><span>' + esc(t.t('dev.weakest')) + '</span><b>' +
            esc(g.weakest.label) + ' · ' + esc(t.fmtPercent(g.weakest.rate)) + '</b></div>' : '') +
          (g.strongest ? '<div class="row"><span>' + esc(t.t('dev.strongest')) + '</span><b>' +
            esc(g.strongest.label) + ' · ' + esc(t.fmtPercent(g.strongest.rate)) + '</b></div>' : '') +
          g.topics.filter(function (x) { return x.total > 0; }).map(function (x) {
            return '<div class="muted">' + esc(x.label) + ' · ' +
              (x.rate == null ? '—' : esc(t.fmtPercent(x.rate))) + ' (' + esc(t.fmtNum(x.total)) + ')</div>' +
              '<div class="hci-bar"><i style="width:' + (x.rate || 0) + '%"></i></div>';
          }).join('');
      }
      }
      /* Evaluations */
      html += '<h2 style="font-size:16px">' + esc(t.t('dev.evaluations')) + '</h2>';
      var evals = d.evaluations || [];
      if (!evals.length) {
        html += '<div class="muted">' + esc(t.t('dev.noEvaluation')) + '</div>';
      } else {
        var latest = evals[evals.length - 1];
        html += SKILLS.filter(function (s) { return latest.scores[s] != null; }).map(function (s) {
          return '<div class="muted">' + esc(t.t('skill.' + s)) + ' · ' +
            esc(t.fmtNum(latest.scores[s])) + '/5</div>' +
            '<div class="hci-bar"><i style="width:' + (latest.scores[s] / 5 * 100) + '%"></i></div>';
        }).join('');
        html += evals.slice().reverse().map(function (e) {
          var parts = Object.keys(e.scores).map(function (s) {
            return esc(t.t('skill.' + s) === 'skill.' + s ? s : t.t('skill.' + s)) +
              ' ' + esc(t.fmtNum(e.scores[s])) + '/5';
          }).join(' · ');
          return '<div class="hci-row"><div class="name">' + esc(t.fmtDate(e.date)) +
            ' <span class="muted">' + esc(t.t('dev.evalBy', { name: e.by || '' })) + '</span></div>' +
            '<div class="muted">' + parts + '</div>' +
            (e.note ? '<div class="muted">' + esc(e.note) + '</div>' : '') + '</div>';
        }).join('');
      }
      if (d.can_evaluate) {
        html += '<div class="muted" style="margin-top:14px">' + esc(t.t('dev.scale')) + '</div>' +
          SKILLS.map(function (s) {
            return '<label for="' + uid + 'eval-' + s + '">' + esc(t.t('skill.' + s)) + '</label>' +
              '<select id="' + uid + 'eval-' + s + '" data-eval-skill="' + s + '"><option value="">—</option>' +
              [1, 2, 3, 4, 5].map(function (n) {
                return '<option value="' + n + '">' + n + '</option>';
              }).join('') + '</select>';
          }).join('') +
          '<label for="' + uid + 'eval-date">' + esc(t.t('dev.evalDate')) + '</label>' +
          '<input type="date" id="' + uid + 'eval-date" data-eval-date="1" value="' + esc(state.data.today) + '">' +
          '<label for="' + uid + 'eval-note">' + esc(t.t('dev.evalNote')) + '</label>' +
          '<textarea id="' + uid + 'eval-note" data-eval-note="1" maxlength="500"></textarea>' +
          '<button type="button" data-eval-save="1">' + esc(t.t('dev.addEvaluation')) + '</button>' +
          '<div class="muted" data-eval-msg="1"></div>';
      }
      body.innerHTML = html;
      var saveBtn = body.querySelector('[data-eval-save]');
      if (saveBtn) saveBtn.onclick = function () {
        var scores = {};
        body.querySelectorAll('[data-eval-skill]').forEach(function (sel) {
          if (sel.value) scores[sel.getAttribute('data-eval-skill')] = Number(sel.value);
        });
        var msgEl = body.querySelector('[data-eval-msg]');
        if (!Object.keys(scores).length) { msgEl.textContent = t.t('dev.scale'); return; }
        saveBtn.disabled = true;
        opts.api('player-evaluation-add', { team: team(), player_id: state.playerId,
          date: body.querySelector('[data-eval-date]').value,
          scores: scores, note: body.querySelector('[data-eval-note]').value })
          .then(function () { msgEl.textContent = t.t('dev.evalSaved'); loadDev(); })
          .catch(function (e) {
            msgEl.textContent = t.t('common.error', { msg: e.message });
            saveBtn.disabled = false;
          });
      };
    }
    function render() {
      if (!state.data) return;
      el.innerHTML = donutBlock() + trackingBlock() + devShell();
      el.querySelectorAll('[data-mode]').forEach(function (b) {
        b.onclick = function () { state.mode = b.getAttribute('data-mode'); state.slice = null; render(); renderDev(); };
      });
      var pick = function (k) { state.slice = state.slice === k ? null : k; render(); renderDev(); };
      el.querySelectorAll('[data-slice]').forEach(function (p) {
        p.onclick = function () { pick(p.getAttribute('data-slice')); };
      });
      el.querySelectorAll('[data-slice-btn]').forEach(function (b) {
        b.onclick = function () { pick(b.getAttribute('data-slice-btn')); };
      });
      var remindBtn = el.querySelector('[data-remind]');
      if (remindBtn) remindBtn.onclick = function () {
        remindBtn.disabled = true; state.msg = ''; state.err = '';
        opts.api('coach-remind-noreply', { team: team(), date: state.data.donut_next.date })
          .then(function (d) {
            state.msg = T().t('donut.reminded', { n: T().fmtNum(d.reminded) }) +
              (d.skipped ? ' ' + T().t('donut.remindSkipped', { n: T().fmtNum(d.skipped) }) : '');
            render(); renderDev();
          })
          .catch(function (e) {
            state.err = T().t('common.error', { msg: e.message });
            render(); renderDev();
          });
      };
      el.querySelectorAll('[data-month]').forEach(function (b) {
        b.onclick = function () {
          var p = state.month.split('-').map(Number);
          var d = new Date(p[0], p[1] - 1 + Number(b.getAttribute('data-month')), 15);
          state.month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
          load();
        };
      });
      var sel = el.querySelector('[data-dev-player]');
      if (sel) sel.onchange = function () { state.playerId = sel.value; loadDev(); };
      renderDev();
    }
    document.addEventListener('hc-lang', function () { if (state.data) render(); });
    return { load: load, reload: load,
      setTeam: function () { state.playerId = null; state.dev = null; state.slice = null; return load(); } };
  }
  window.HC_INSIGHTS = { mount: mount };
})();
