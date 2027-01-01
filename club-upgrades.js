'use strict';
/* Club upgrades 6 (2027-01-01): fees, one-tap register, director
   weekly report, daily backup, full matches, periodic development.
   One shared UI injected into the existing pages; every read/write
   goes through the team-checked server actions in api/store.js. */
(function () {
  var mode = (document.currentScript && document.currentScript.dataset.mode) || '';
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var eur = function (n) {
    return Number(n || 0).toFixed(2).replace('.', ',') + ' €';
  };
  var fmtDate = function (iso) {
    if (!iso) return '';
    return new Date(iso + 'T12:00:00').toLocaleDateString('de-DE',
      { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  var SKILLS = { passen: 'Passen', erste_beruehrung: 'Erste Berührung',
    entscheidung: 'Entscheidung', tempo_mit_ball: 'Tempo mit Ball' };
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
    '.cu-score{display:flex;align-items:center;gap:8px}.cu-score button{width:44px;min-height:44px;margin:0;padding:0}';
  document.head.appendChild(css);

  /* ---------- coach: fees + register + matches + development ---- */
  function coachUI() {
    var mehr = document.querySelector('.tab-mehr');
    var kal = document.querySelector('.tab-kalender');
    if (!mehr || document.getElementById('cuFees')) return;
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
      reg.innerHTML = card('Anwesenheit bestätigen',
        '<div class="muted">Nach dem Training: Wer da war, ist aus den Zusagen vorbelegt. ' +
        'Ein Tipp ändert einen Spieler. Die bestätigte Anwesenheit zählt für Profil und Wochenbericht.</div>' +
        '<label>Trainingstag</label><input id="cuRegDate" type="date">' +
        '<div id="cuRegList"><div class="muted">Lädt …</div></div>' +
        '<label>Wie schwer war die Einheit?</label>' +
        '<div class="cu-grid" style="grid-template-columns:1fr 1fr 1fr">' +
        ['leicht|Leicht', 'genau_richtig|Genau richtig', 'schwer|Schwer'].map(function (x) {
          var p = x.split('|');
          return '<button type="button" class="ghost cu-diff" data-diff="' + p[0] + '">' + p[1] + '</button>';
        }).join('') + '</div>' +
        '<div class="write-only"><button id="cuRegSave">Anwesenheit speichern</button></div>' +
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
                  '<div class="muted">' + (p.rsvp === 'zusage' ? 'Zusage' :
                    p.rsvp === 'absage' ? 'Absage' : 'Keine Antwort') + '</div></div>' +
                  '<button type="button" class="ghost cu-toggle" data-reg="' + esc(p.id) + '">' +
                  (p.present === true ? '✓ Da' : p.present === false ? '✕ Fehlt' : 'Offen') +
                  '</button></div>';
              }).join('')
            : '<div class="muted">Noch keine Spieler.</div>';
          document.querySelectorAll('[data-reg]').forEach(function (b) {
            b.onclick = function () {
              var id = b.dataset.reg;
              regState.present[id] = !regState.present[id];
              b.textContent = regState.present[id] ? '✓ Da' : '✕ Fehlt';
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
          note('cuRegNote', d.saved_at ? 'Bereits bestätigt am ' + fmtDate(d.date) + '.' : '');
        }).catch(function (e) {
          document.getElementById('cuRegList').innerHTML =
            '<div class="muted">Konnte nicht laden (' + esc(e.message) + ').</div>';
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
          note('cuRegNote', 'Anwesenheit gespeichert. Danke!');
          loadRegister(regState.date);
        }).catch(function (e) { note('cuRegNote', 'Speichern fehlgeschlagen: ' + e.message, true); });
      };
      window.__cuLoadRegister = loadRegister;
    }

    /* fees + matches + development (Mehr tab) */
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div id="cuFees">' + card('Beiträge',
        '<div class="muted">Monatsbeitrag je Spieler. Kein Bezahlen in der App – ' +
        'du markierst nur bezahlt/offen. Erinnerungen gehen erst nach deinem Tipp raus.</div>' +
        '<div class="cu-grid"><div><label>Monat</label><input id="cuFeeMonth" type="month"></div>' +
        '<div><label>Betrag (€)</label><input id="cuFeeAmount" inputmode="decimal" placeholder="0"></div></div>' +
        '<label class="cu-check"><input type="checkbox" id="cuFeeFamily"> ' +
        'Spieler/Eltern dürfen ihren eigenen Beitragsstatus sehen</label>' +
        '<div id="cuFeeTotals" class="muted"></div>' +
        '<div id="cuFeeWarn" class="muted" style="color:#fbbf24"></div>' +
        '<div id="cuFeeList"><div class="muted">Lädt …</div></div>' +
        '<div class="write-only"><button id="cuFeeSave">Beiträge speichern</button>' +
        '<button class="ghost" id="cuFeeRemind">Erinnerungen vorbereiten</button>' +
        '<div id="cuFeePrepared"></div></div>' +
        '<div class="muted" id="cuFeeNote"></div>') + '</div>' +
      '<div id="cuMatches">' + card('Spiele',
        '<div class="muted">Ergebnis, Aufstellung, Wechsel und Torschützen – ' +
        'Spieler und Eltern sehen nur die Spiele ihres Teams.</div>' +
        '<div id="cuMatchList"><div class="muted">Lädt …</div></div>' +
        '<div class="write-only"><label>Datum</label><input id="cuMatchDate" type="date">' +
        '<label>Gegner</label><input id="cuMatchOpp" placeholder="z. B. FC Beispiel">' +
        '<div class="cu-grid"><div><label>Unsere Tore</label><input id="cuMatchUs" type="number" min="0" value="0"></div>' +
        '<div><label>Gegner-Tore</label><input id="cuMatchThem" type="number" min="0" value="0"></div></div>' +
        '<label>Formation (optional)</label><input id="cuMatchForm" placeholder="z. B. 1-2-1">' +
        '<label>Aufstellung (antippen)</label><div id="cuMatchLineup"></div>' +
        '<label>Bank (antippen)</label><div id="cuMatchBench"></div>' +
        '<label>Torschützen (Name + Minute, eine Zeile je Tor: Name 12)</label>' +
        '<textarea id="cuMatchGoals" placeholder="Ali 12"></textarea>' +
        '<label>Wechsel (eine Zeile: Raus &gt; Rein 30)</label>' +
        '<textarea id="cuMatchSubs" placeholder="Ali &gt; Ben 30"></textarea>' +
        '<button id="cuMatchSave">Spiel speichern</button></div>' +
        '<div class="muted" id="cuMatchNote"></div>') + '</div>' +
      '<div id="cuDev">' + card('Entwicklung (alle 6 Wochen)',
        '<div class="muted">Vier Fähigkeiten, eine Notiz, ein nächster Schritt. ' +
        'Jeder Spieler sieht nur seine eigene Entwicklung – kein Vergleich, keine Rangliste.</div>' +
        '<div id="cuDevList"><div class="muted">Lädt …</div></div>' +
        '<div class="muted" id="cuDevNote"></div>') + '</div>';
    mehr.appendChild(wrap);

    var feeState = { month: null, rows: [] };
    /* Totals are recomputed locally from the rows + amount field, so
       marking a player paid updates the count immediately (before
       saving). With amount 0 the money sums stay 0,00 € by logic,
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
      document.getElementById('cuFeeTotals').textContent =
        'Eingegangen ' + eur(paid * amount) +
        ' · Offen ' + eur((rows.length - paid) * amount) +
        ' · ' + paid + '/' + rows.length + ' bezahlt';
      document.getElementById('cuFeeWarn').textContent = amount > 0 ? ''
        : 'Bitte Monatsbeitrag eingeben – ohne Betrag bleiben die Summen 0,00 €.';
    };
    var feeStatusText = function (r) {
      return r.status === 'paid'
        ? 'Bezahlt' + (r.method === 'cash' ? ' · bar'
          : r.method === 'transfer' ? ' · Überweisung' : '')
        : 'Offen' + (r.reminded_at ? ' · erinnert' : '');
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
                (r.status === 'paid' ? '✓ Bezahlt' : 'Offen') + '</button></div>';
            }).join('')
          : '<div class="muted">Noch keine Spieler.</div>';
        document.querySelectorAll('[data-fee]').forEach(function (b) {
          b.onclick = function () {
            var r = feeState.rows.find(function (x) { return x.id === b.dataset.fee; });
            if (!r) return;
            r.status = r.status === 'paid' ? 'open' : 'paid';
            if (r.status === 'paid' && !r.method) r.method = 'transfer';
            b.textContent = r.status === 'paid' ? '✓ Bezahlt' : 'Offen';
            var st = document.querySelector(
              '[data-fee-status="' + CSS.escape(r.id) + '"]');
            if (st) st.textContent = feeStatusText(r);
            renderFeeTotals();
            note('cuFeeNote', 'Noch nicht gespeichert – unten „Beiträge speichern“ tippen.');
          };
        });
      }).catch(function (e) {
        document.getElementById('cuFeeList').innerHTML =
          '<div class="muted">Konnte nicht laden (' + esc(e.message) + ').</div>';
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
        note('cuFeeNote', 'Beiträge gespeichert.'); loadFees(feeState.month);
      }).catch(function (e) { note('cuFeeNote', 'Speichern fehlgeschlagen: ' + e.message, true); });
    };
    document.getElementById('cuFeeRemind').onclick = function () {
      if (readOnly()) return;
      api('fees-remind', { team: team(), month: feeState.month }).then(function (d) {
        var box = document.getElementById('cuFeePrepared');
        if (!d.prepared.length) {
          box.innerHTML = '<div class="muted">Alle Beiträge sind bezahlt. Keine Erinnerung nötig.</div>';
          return;
        }
        box.innerHTML = '<div class="muted">' + d.prepared.length +
          ' Erinnerungen vorbereitet – noch nichts gesendet:</div>' +
          d.prepared.map(function (p) {
            return '<div class="cu-row"><span>' + esc(p.name) + '</span>' +
              '<span class="cu-pill open">offen</span></div>';
          }).join('') +
          '<button id="cuFeeSend">Jetzt an diese Spieler senden</button>';
        document.getElementById('cuFeeSend').onclick = function () {
          api('fees-remind', { team: team(), month: feeState.month, send: true })
            .then(function (r) {
              box.innerHTML = '<div class="muted">' + r.count + ' Erinnerungen gesendet.</div>';
              loadFees(feeState.month);
            }).catch(function (e) { note('cuFeeNote', 'Senden fehlgeschlagen: ' + e.message, true); });
        };
      }).catch(function (e) { note('cuFeeNote', 'Vorbereiten fehlgeschlagen: ' + e.message, true); });
    };

    var matchState = { players: [], lineup: {}, bench: {} };
    var renderMatchPickers = function () {
      ['Lineup', 'Bench'].forEach(function (kind) {
        var el = document.getElementById('cuMatch' + kind);
        var sel = kind === 'Lineup' ? matchState.lineup : matchState.bench;
        el.innerHTML = matchState.players.map(function (p) {
          return '<button type="button" class="ghost cu-toggle" data-' + kind.toLowerCase() +
            '="' + esc(p.id) + '" style="width:auto;margin:3px;' +
            (sel[p.id] ? 'outline:2px solid #38BDF8;' : '') + '">' + esc(p.name) + '</button>';
        }).join('') || '<div class="muted">Noch keine Spieler.</div>';
        el.querySelectorAll('button').forEach(function (b) {
          b.onclick = function () {
            var id = b.dataset[kind.toLowerCase()];
            sel[id] = !sel[id];
            b.style.outline = sel[id] ? '2px solid #38BDF8' : '';
          };
        });
      });
    };
    var loadMatches = function () {
      api('matches', { team: team() }).then(function (d) {
        matchState.players = d.players;
        renderMatchPickers();
        document.getElementById('cuMatchList').innerHTML = d.matches.length
          ? d.matches.map(function (m) {
              return '<div class="cu-row"><div><div class="name">' +
                esc(m.home ? 'Wir' : m.opponent) + ' ' + m.score_us + ':' + m.score_them +
                ' ' + esc(m.home ? m.opponent : 'Wir') + '</div>' +
                '<div class="muted">' + fmtDate(m.date) +
                (m.formation ? ' · ' + esc(m.formation) : '') +
                (m.goals.length ? '<br>Tore: ' + m.goals.map(function (g) {
                  return esc(g.name) + ' ' + g.minute + '′';
                }).join(', ') : '') +
                (m.lineup_names.length ? '<br>Aufstellung: ' +
                  m.lineup_names.map(esc).join(', ') : '') +
                (m.subs.length ? '<br>Wechsel: ' + m.subs.map(function (s) {
                  return esc(s.out_name) + ' → ' + esc(s.in_name) + ' ' + s.minute + '′';
                }).join(', ') : '') + '</div></div>' +
                '<span class="cu-pill">' + m.score_us + ':' + m.score_them + '</span></div>';
            }).join('')
          : '<div class="muted">Noch kein Spiel eingetragen.</div>';
      }).catch(function (e) {
        document.getElementById('cuMatchList').innerHTML =
          '<div class="muted">Konnte nicht laden (' + esc(e.message) + ').</div>';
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
        note('cuMatchNote', 'Spiel gespeichert.');
        matchState.lineup = {}; matchState.bench = {};
        loadMatches();
      }).catch(function (e) { note('cuMatchNote', 'Speichern fehlgeschlagen: ' + e.message, true); });
    };

    var loadDev = function () {
      api('development', { team: team() }).then(function (d) {
        document.getElementById('cuDevList').innerHTML =
          (d.due_count ? '<div class="note">' + d.due_count +
            ' Spieler sind für die nächste Einschätzung fällig (6 Wochen).</div>' : '') +
          (d.rows.length ? d.rows.map(function (r) {
            return '<div style="padding:10px 0;border-top:1px solid rgba(125,211,252,.15)">' +
              '<div class="cu-row" style="border:0;padding:0"><div class="name">' + esc(r.name) + '</div>' +
              (r.due ? '<span class="cu-pill open">fällig</span>'
                     : '<span class="cu-pill ok">' + fmtDate(r.last.date) + '</span>') + '</div>' +
              (r.last ? d.skills.map(function (k) {
                  return '<div class="cu-row"><span>' + esc(SKILLS[k]) + '</span>' +
                    dots(r.last.scores[k] || 0) + '</div>';
                }).join('') +
                (r.last.note ? '<div class="muted">„' + esc(r.last.note) + '“</div>' : '') +
                (r.last.next_step ? '<div class="muted">Nächster Schritt: ' +
                  esc(r.last.next_step) + '</div>' : '')
              : '<div class="muted">Noch keine Einschätzung.</div>') +
              '<div class="write-only" data-dev-form="' + esc(r.id) + '">' +
              d.skills.map(function (k) {
                return '<div class="cu-row"><span>' + esc(SKILLS[k]) + '</span>' +
                  '<span class="cu-score"><button type="button" class="ghost" data-dev-minus="' +
                  esc(r.id) + ':' + k + '">−</button><b id="cuDev-' + esc(r.id) + '-' + k + '">3</b>' +
                  '<button type="button" class="ghost" data-dev-plus="' +
                  esc(r.id) + ':' + k + '">+</button></span></div>';
              }).join('') +
              '<input placeholder="Notiz (optional)" id="cuDevNote-' + esc(r.id) + '">' +
              '<input placeholder="Nächster Schritt" id="cuDevNext-' + esc(r.id) + '">' +
              '<button data-dev-save="' + esc(r.id) + '">Einschätzung speichern</button></div></div>';
          }).join('') : '<div class="muted">Noch keine Spieler.</div>');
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
              .then(function () { note('cuDevNote', 'Einschätzung gespeichert.'); loadDev(); })
              .catch(function (e) { note('cuDevNote', 'Speichern fehlgeschlagen: ' + e.message, true); });
          };
        });
        if (typeof applyWriteOnly === 'function') applyWriteOnly();
      }).catch(function (e) {
        document.getElementById('cuDevList').innerHTML =
          '<div class="muted">Konnte nicht laden (' + esc(e.message) + ').</div>';
      });
    };
    window.__cuLoadAll = function () {
      if (window.__cuLoadRegister) window.__cuLoadRegister();
      loadFees(); loadMatches(); loadDev();
    };
    /* Load once the coach session exists (login happens in page code). */
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      var main = document.getElementById('main');
      if (main && main.classList.contains('on')) {
        clearInterval(iv); window.__cuLoadAll();
      } else if (tries > 120) clearInterval(iv);
    }, 1000);
  }

  /* ---------- admin: weekly report + backup ---------------------- */
  function adminUI() {
    var admin = document.getElementById('admin');
    if (!admin || document.getElementById('cuReport')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div id="cuReport">' + card('Wochenbericht',
        '<div class="muted">Alle Teams: Anwesenheit (4 Wochen), Saisonplan-Fortschritt ' +
        'und höchstens zwei Hinweise. Nur Team-Summen, keine einzelnen Spieler.</div>' +
        '<div id="cuReportBody"><div class="muted">Lädt …</div></div>') + '</div>' +
      '<div id="cuBackup">' + card('Sicherung',
        '<div class="muted">Tägliche verschlüsselte Sicherung aller Club-Daten, ' +
        '30 Tage aufbewahrt. Wiederherstellung nur durch den Inhaber, mit zwei Bestätigungen.</div>' +
        '<div id="cuBackupBody"><div class="muted">Lädt …</div></div>') + '</div>';
    var refresh = document.getElementById('refreshBtn');
    if (refresh && refresh.parentNode === admin) admin.insertBefore(wrap, refresh);
    else admin.appendChild(wrap);
    var load = function () {
      api('weekly-report', {}).then(function (d) {
        document.getElementById('cuReportBody').innerHTML =
          (d.alerts.length ? d.alerts.map(function (a) {
            return '<div class="note">⚠ ' + esc(a.text) + '</div>';
          }).join('') : '<div class="muted">Keine Hinweise – alles im Plan.</div>') +
          d.teams.map(function (t) {
            return '<div class="cu-row"><div><div class="name">' + esc(t.team_name) + '</div>' +
              '<div class="muted">' + t.players + ' Spieler · ' + t.sessions_4w +
              ' Einheiten (4 Wochen)' +
              (t.plan ? ' · Plan ' + t.plan.done + '/' + t.plan.total : '') +
              (t.fees_open !== null ? ' · ' + t.fees_open + ' Beiträge offen' : '') +
              '</div></div><span class="cu-pill">' +
              (t.attendance_rate === null ? '—' : t.attendance_rate + ' %') + '</span></div>';
          }).join('');
      }).catch(function (e) {
        document.getElementById('cuReportBody').innerHTML =
          '<div class="muted">Konnte nicht laden (' + esc(e.message) + ').</div>';
      });
      api('backup-status', {}).then(function (d) {
        var last = d.snapshots[0];
        document.getElementById('cuBackupBody').innerHTML =
          '<div class="cu-row"><span>Letzte Sicherung</span><span class="cu-pill ok">' +
          esc(last ? last.date : '—') + '</span></div>' +
          '<div class="muted">' + (last
            ? last.rows_count + ' Datensätze · Prüfsumme ' +
              esc(String(last.sha256).slice(0, 12)) + '… · ' +
              d.snapshots.length + ' Sicherungen (30 Tage)'
            : 'Noch keine Sicherung.') + '</div>' +
          '<button class="ghost" id="cuBackupTest">Wiederherstellung testen (ohne echte Daten)</button>' +
          '<div class="muted" id="cuBackupNote"></div>' +
          (last ? '<button class="danger" id="cuBackupRestore">Auf ' + esc(last.date) +
            ' wiederherstellen</button>' : '');
        var testBtn = document.getElementById('cuBackupTest');
        if (testBtn) testBtn.onclick = function () {
          api('backup-restore-test', {}).then(function (r) {
            document.getElementById('cuBackupNote').textContent = r.ok
              ? 'Test bestanden: ' + r.restored_count + '/' + r.rows_count +
                ' Datensätze, Prüfsumme stimmt. Echte Daten unverändert.'
              : 'Test fehlgeschlagen – bitte nicht wiederherstellen.';
          }).catch(function (e) {
            document.getElementById('cuBackupNote').textContent =
              'Test fehlgeschlagen: ' + e.message;
          });
        };
        var restoreBtn = document.getElementById('cuBackupRestore');
        if (restoreBtn) restoreBtn.onclick = function () {
          if (restoreBtn.dataset.armed !== '1') {
            restoreBtn.dataset.armed = '1';
            restoreBtn.textContent = 'Wirklich wiederherstellen? Aktueller Stand wird vorher gesichert.';
            setTimeout(function () {
              restoreBtn.dataset.armed = '';
              restoreBtn.textContent = 'Auf ' + last.date + ' wiederherstellen';
            }, 8000);
            return;
          }
          api('backup-restore', { date: last.date, confirm: 'RESTORE' })
            .then(function (r) {
              document.getElementById('cuBackupNote').textContent =
                'Wiederhergestellt: ' + r.written + ' Datensätze vom ' + r.date + '.';
              load();
            }).catch(function (e) {
              document.getElementById('cuBackupNote').textContent =
                'Wiederherstellung fehlgeschlagen: ' + e.message;
            });
        };
      }).catch(function () {
        /* Backup is owner-only: a plain club admin simply sees no card. */
        var el = document.getElementById('cuBackup');
        if (el) el.style.display = 'none';
      });
    };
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
      h += card('Monatsbeitrag',
        '<div class="cu-row"><span>' + esc(d.fee.month) + ' · ' + eur(d.fee.amount) + '</span>' +
        '<span class="cu-pill ' + (d.fee.status === 'paid' ? 'ok' : 'open') + '">' +
        (d.fee.status === 'paid' ? '✓ Bezahlt' : 'Offen') + '</span></div>');
    }
    if (d.matches && d.matches.length) {
      h += card('Spiele', d.matches.map(function (m) {
        return '<div class="cu-row"><div><div class="name">Wir ' + m.score_us + ':' +
          m.score_them + ' ' + esc(m.opponent) + '</div>' +
          '<div class="muted">' + fmtDate(m.date) +
          (m.goals.length ? '<br>Tore: ' + m.goals.map(function (g) {
            return esc(g.name) + ' ' + g.minute + '′';
          }).join(', ') : '') +
          (m.lineup_names.length ? '<br>Aufstellung: ' +
            m.lineup_names.map(esc).join(', ') : '') +
          (m.subs.length ? '<br>Wechsel: ' + m.subs.map(function (s) {
            return esc(s.out_name) + ' → ' + esc(s.in_name) + ' ' + s.minute + '′';
          }).join(', ') : '') + '</div></div>' +
          '<span class="cu-pill">' + m.score_us + ':' + m.score_them + '</span></div>';
      }).join(''));
    }
    if (d.development && d.development.length) {
      h += card('Entwicklung', d.development.map(function (e) {
        return '<div style="padding:8px 0;border-top:1px solid rgba(125,211,252,.15)">' +
          '<div class="muted">' + fmtDate(e.date) + '</div>' +
          d.skills.map(function (k) {
            return '<div class="cu-row"><span>' + esc(SKILLS[k]) + '</span>' +
              dots(e.scores[k] || 0) + '</div>';
          }).join('') +
          (e.note ? '<div class="muted">„' + esc(e.note) + '“</div>' : '') +
          (e.next_step ? '<div class="muted">Nächster Schritt: ' +
            esc(e.next_step) + '</div>' : '') + '</div>';
      }).join(''));
    }
    return h;
  }
  function parentUI() {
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

  if (mode === 'coach') coachUI();
  else if (mode === 'admin') adminUI();
  else if (mode === 'parent') parentUI();
  else if (mode === 'kid') kidUI();
})();
