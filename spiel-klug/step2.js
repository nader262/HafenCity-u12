/* Spiel klug Schritt 2 (2026-12-31): Wiederholung mit Trainerauge
   (Feld von oben, eine verbundene Bewegungslinie, die auslaeuft und
   schmaler wird, ein Ball, keine Geisterbaelle) plus ein Satz, warum
   die Entscheidung richtig oder falsch war. Danach veraendert sich
   die Lage: richtig = Angriff geht weiter, falsch = jetzt verteidigen.
   Hoechstens zwei Entscheidungen in einer Kette. Punkte gibt es nur
   fuer die Originalaufgabe im Spiel selbst; die Folgelage bringt
   keine Punkte und ist keine neue Aufgabe aus den 1000.
   Bewegte Wiederholung nur, wenn die Positionen in den Aufgabendaten
   bestaetigt sind; sonst nur der Erklaersatz, keine erfundene Bewegung.
   Kein Sound. Diese Schicht fasst Fragen/Punkte/Herausforderungen
   nicht an und laeuft ueber dem Spiel wie Schritt 1. */
(function(){
  'use strict';
  var REPLAY_MS=3000;
  var DEF_TAGS={'Innen sichern':1,'Passweg decken':1,'Lenken':1,'Kompakt stehen':1,'Pressing absichern':1};
  var sig=null, chosenText=null, doneSigs={}, overlay=null, timers=[], rafId=0, openSig=null;
  function q(s,r){return (r||document).querySelector(s);}
  function qa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
  function norm(t){return (t||'').replace(/\s+/g,' ').trim();}
  function later(fn,ms){var id=setTimeout(fn,ms);timers.push(id);return id;}
  function clearTimers(){timers.forEach(clearTimeout);timers=[];if(rafId)cancelAnimationFrame(rafId);rafId=0;}

  function isBlitz(){
    var k=q('.tk-kicker');
    return Boolean(q('.tk-blitz'))||Boolean(k&&/Blitz|Schnee-Arena/.test(k.textContent||''));
  }
  function signature(){
    var h=q('.tk-intro h2'), d=q('.tk-decide'), k=q('.tk-kicker');
    if(!h||!d||!q('.tk-options .tk-option',d))return null;
    var task=((k?k.textContent:'').match(/Aufgabe \d+\/\d+/)||[''])[0];
    return [task,norm(h.textContent),norm((q('.tk-intro p:not(.tk-kicker)')||{}).textContent),norm((q('h3',d)||{}).textContent)].join('|');
  }
  function optionText(btn){
    var c=btn.cloneNode(true);
    qa('.tk-letter',c).forEach(function(n){n.remove();});
    return norm(c.textContent).replace(/^[✓×]\s*/,'');
  }
  /* Aufgabendaten aus den React-Props des Spielfelds lesen. Nur
     verwenden, wenn Titel/Aufbau/Wahl exakt zur sichtbaren Aufgabe
     passen; sonst gilt die Lage als nicht bestaetigt. */
  function readLevel(){
    try{
      var el=q('.tk-field canvas'); if(!el)return null;
      var fk=Object.keys(el).filter(function(k){return k.indexOf('__reactFiber')===0;})[0];
      if(!fk)return null;
      var f=el[fk], hops=0;
      while(f&&hops<40){
        var p=f.memoizedProps;
        if(p&&p.level&&Array.isArray(p.level.choices))return p.level;
        f=f.return; hops++;
      }
    }catch(e){}
    return null;
  }
  function isPt(a){return Array.isArray(a)&&a.length>=2&&isFinite(a[0])&&isFinite(a[1])&&a[0]>=-5&&a[0]<=325&&a[1]>=-5&&a[1]<=245;}
  function dist(a,b){var dx=a[0]-b[0],dy=a[1]-b[1];return Math.sqrt(dx*dx+dy*dy);}
  function teamPos(level,label){
    for(var i=0;i<(level.team||[]).length;i++)if(String(level.team[i][0])===String(label))return [level.team[i][1],level.team[i][2]];
    return null;
  }
  function runTarget(level,choice,label){
    var runs=(choice.play&&choice.play.runs)||[];
    for(var i=0;i<runs.length;i++)if(String(runs[i][0])===String(label)&&isPt(runs[i][1]))return runs[i][1];
    return null;
  }
  /* Bewegungszug der gewaehlten Entscheidung aus den Daten:
     Paesse, Tragen, Lauf von/nach oder der Lauf der eigenen Figur. */
  function movement(level,choice){
    var play=choice.play||{};
    if(Array.isArray(play.passes)&&play.passes.length&&play.passes.every(function(p){return isPt(p[0])&&isPt(p[1]);})){
      var pts=[play.passes[0][0]]; play.passes.forEach(function(p){pts.push(p[1]);});
      return {pts:pts,ballMoves:true};
    }
    if(play.carry){
      var t=runTarget(level,choice,play.carry), s=teamPos(level,play.carry)||level.ball;
      if(t&&isPt(s))return {pts:[s,t],ballMoves:true};
    }
    if(isPt(choice.from)&&isPt(choice.to)&&dist(choice.from,choice.to)>8&&(choice.from[0]||choice.from[1])){
      return {pts:[choice.from,choice.to],ballMoves:choice.path!=='lauf'};
    }
    if(level.hero){
      var ht=runTarget(level,choice,level.hero), hs=teamPos(level,level.hero);
      if(ht&&hs)return {pts:[hs,ht],ballMoves:false};
    }
    return null;
  }
  function confirmed(level,choice,domTitle,domSetup){
    if(!level||!choice)return null;
    if(norm(level.title)!==domTitle||norm(level.setup)!==domSetup)return null;
    if(!Array.isArray(level.team)||level.team.length<2||!Array.isArray(level.opp)||!level.opp.length||!isPt(level.ball))return null;
    var okTeam=level.team.every(function(p){return isPt([p[1],p[2]]);});
    var okOpp=level.opp.every(isPt);
    if(!okTeam||!okOpp)return null;
    var mv=movement(level,choice);
    if(!mv)return null;
    var total=0; for(var i=1;i<mv.pts.length;i++)total+=dist(mv.pts[i-1],mv.pts[i]);
    if(total<10)return null;
    return mv;
  }
  function endState(level,choice,mv){
    var team=level.team.map(function(p){
      var t=runTarget(level,choice,p[0]);
      return [String(p[0]),t?t[0]:p[1],t?t[1]:p[2]];
    });
    var opp=level.opp.map(function(p,i){
      var t=runTarget(level,choice,'r'+i);
      return t?[t[0],t[1]]:[p[0],p[1]];
    });
    var ball=mv.ballMoves?mv.pts[mv.pts.length-1]:level.ball;
    return {team:team,opp:opp,ball:ball,hero:level.hero?String(level.hero):null};
  }
  function isDefense(level,domText){
    if(level&&(level.ownGoal===true||DEF_TAGS[level.tag]))return true;
    return /verteidig|mitte sch|lenken|pressing|druck starten|passweg|innen sichern|kompakt/i.test(domText||'');
  }
  function firstSentence(t){
    t=norm(t); if(!t)return '';
    var m=t.match(/^.*?[.!?](?=\s|$)/);
    return m?m[0]:t;
  }
  function hash(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h;}
  function rotate(arr,n){n=((n%arr.length)+arr.length)%arr.length;return arr.slice(n).concat(arr.slice(0,n));}

  /* Folgelage: deterministisch aus Thema und Ergebnis der Aufgabe,
     mit den echten Endpositionen, wenn bestaetigt. Keine Punkte. */
  function followUp(level,choice,ok,state,domText){
    var defense=isDefense(level,domText);
    var fu={title:'',ask:'',options:[],state:state,carrier:null,redCarrier:false,marks:[]};
    function freeAndCovered(){
      if(!state)return null;
      var carrier=state.ball, best=null,worst=null;
      state.team.forEach(function(p){
        var pos=[p[1],p[2]];
        if(dist(pos,carrier)<6)return;
        var near=Math.min.apply(null,state.opp.map(function(o){return dist(pos,o);}));
        if(!best||near>best.near)best={label:p[0],pos:pos,near:near};
        if(!worst||near<worst.near)worst={label:p[0],pos:pos,near:near};
      });
      return best&&worst&&best.label!==worst.label?{best:best,worst:worst}:null;
    }
    var fc=freeAndCovered();
    if(ok&&!defense){
      fu.title='⚽ Der Angriff geht weiter!';
      fu.ask='Und jetzt? Der Ball ist beim freien Mitspieler.';
      if(fc){
        fu.marks=[fc.best.label,fc.worst.label];
        fu.options=[
          {text:'Flach weiter zu '+fc.best.label+' – er steht frei.',ok:true,why:'Genau! Der freie Mitspieler bringt den Angriff weiter nach vorne.'},
          {text:'Zu '+fc.worst.label+' passen, obwohl Rot direkt bei ihm steht.',ok:false,why:'Rot steht direkt bei '+fc.worst.label+'. Der freie Mitspieler ist die bessere Wahl.'},
          {text:'Ball lange halten, bis Rot bei dir ist.',ok:false,why:'Warten macht es eng. Spiel schnell zum freien Mitspieler.'}];
      }else{
        fu.options=[
          {text:'Schnell zum freien Mitspieler spielen.',ok:true,why:'Genau! Schnell weiter, solange der Weg frei ist.'},
          {text:'In die Mitte dribbeln, wo Rot steht.',ok:false,why:'In der Mitte wartet Rot. Die freie Seite ist besser.'},
          {text:'Ball lange halten, bis Rot bei dir ist.',ok:false,why:'Warten macht es eng. Spiel schnell weiter.'}];
      }
    }else if(!ok&&!defense){
      fu.title='🔴 Ball weg! Jetzt verteidigen!';
      fu.ask='Rot hat den Ball. Was machst du?';
      fu.redCarrier=true;
      fu.options=[
        {text:'Halte ihn auf und lenke ihn nach außen.',ok:true,why:'Stark! Außen ist er weit weg vom Tor, und dein Team kann zurückkommen.'},
        {text:'Spring sofort voll drauf und grätsch.',ok:false,why:'Zu wild! Er spielt leicht an dir vorbei. Halte ihn auf und lenke ihn nach außen.'},
        {text:'Lauf weg vom Ball und schau zu.',ok:false,why:'Dann läuft Rot frei aufs Tor. Halte ihn auf und lenke ihn nach außen.'}];
    }else if(ok&&defense){
      fu.title='⚽ Ball gewonnen! Und jetzt?';
      fu.ask='Ihr habt den Ball. Wie geht es weiter?';
      if(fc){
        fu.marks=[fc.best.label,fc.worst.label];
        fu.options=[
          {text:'Schnell flach zu '+fc.best.label+' – er steht frei.',ok:true,why:'Genau! Nach dem Ballgewinn schnell zum freien Mitspieler.'},
          {text:'Zu '+fc.worst.label+' passen, obwohl Rot direkt bei ihm steht.',ok:false,why:'Rot steht direkt bei '+fc.worst.label+'. Nimm den freien Mitspieler.'},
          {text:'Ball einfach weit wegschlagen.',ok:false,why:'Dann hat Rot den Ball gleich wieder. Spiel zum freien Mitspieler.'}];
      }else{
        fu.options=[
          {text:'Schnell zum freien Mitspieler spielen.',ok:true,why:'Genau! Nach dem Ballgewinn schnell und flach weiter.'},
          {text:'In die Mitte dribbeln, wo Rot steht.',ok:false,why:'In der Mitte wartet Rot. Die freie Seite ist besser.'},
          {text:'Ball einfach weit wegschlagen.',ok:false,why:'Dann hat Rot den Ball gleich wieder. Spiel flach weiter.'}];
      }
    }else{
      fu.title='🔴 Rot ist durch! Was jetzt?';
      fu.ask='Rot läuft auf euer Tor zu. Was machst du?';
      fu.redCarrier=true;
      if(state){ /* Rot traegt den Ball Richtung eigenes Tor (unten) */
        state.ball=[state.ball[0],Math.min(228,state.ball[1]+34)];
      }
      fu.options=[
        {text:'Lauf zurück und sichere die Mitte vor dem Tor.',ok:true,why:'Stark! Die Mitte vor dem Tor ist der gefährlichste Raum.'},
        {text:'Bleib stehen und schau zu.',ok:false,why:'Dann schießt Rot frei. Lauf zurück und sichere die Mitte.'},
        {text:'Grätsch von hinten in seine Beine.',ok:false,why:'Das gibt Freistoß und tut weh. Lauf zurück und sichere die Mitte.'}];
    }
    fu.options=rotate(fu.options,hash(sig||fu.title)%3);
    return fu;
  }

  /* Feld von oben als SVG. Eine verbundene Linie, die auslaeuft und
     schmaler wird, ein Ball, keine Geisterbaelle. */
  function pitchSVG(state,opts){
    opts=opts||{};
    var s='<svg class="sk2-pitch" viewBox="0 0 320 240" role="img" aria-label="Feld von oben">';
    s+='<defs><linearGradient id="sk2fade" gradientUnits="userSpaceOnUse" x1="'+(opts.x1||0)+'" y1="'+(opts.y1||0)+'" x2="'+(opts.x2||320)+'" y2="'+(opts.y2||240)+'">'
      +'<stop offset="0" stop-color="#fde047" stop-opacity=".12"/><stop offset="1" stop-color="#fde047" stop-opacity=".95"/></linearGradient></defs>';
    s+='<rect x="2" y="2" width="316" height="236" rx="10" class="sk2-grass"/>';
    s+='<line x1="2" y1="120" x2="318" y2="120" class="sk2-line"/><circle cx="160" cy="120" r="34" class="sk2-linefill"/>';
    s+='<rect x="105" y="2" width="110" height="34" class="sk2-linefill"/><rect x="105" y="204" width="110" height="34" class="sk2-linefill"/>';
    s+='<rect x="140" y="0" width="40" height="7" class="sk2-goal"/><rect x="140" y="233" width="40" height="7" class="sk2-goal"/>';
    if(opts.ribbon)s+='<polygon class="sk2-ribbon" fill="url(#sk2fade)" points=""/>';
    if(opts.arrow)s+='<polygon class="sk2-arrow" points=""/>';
    state.opp.forEach(function(p,i){
      s+='<g class="sk2-opp" data-opp="'+i+'" transform="translate('+p[0]+','+p[1]+')"><circle r="11"/><text y="4">✕</text></g>';
    });
    state.team.forEach(function(p){
      var hero=state.hero&&String(p[0])===state.hero;
      var mark=(opts.marks||[]).indexOf(String(p[0]))>=0;
      s+='<g class="sk2-team'+(hero?' sk2-hero':'')+'" data-team="'+p[0]+'" transform="translate('+p[1]+','+p[2]+')">'
        +(hero?'<circle class="sk2-ring" r="16"/>':'')+'<circle r="11"/><text y="4">'+p[0]+'</text>'
        +(mark?'<g class="sk2-mark" transform="translate(13,-13)"><circle r="8"/><text y="4">?</text></g>':'')+'</g>';
    });
    if(opts.redCarrier){
      s+='<g class="sk2-opp sk2-carrier" transform="translate('+state.ball[0]+','+state.ball[1]+')"><circle class="sk2-ring" r="16"/><circle r="11"/><text y="4">✕</text></g>';
    }
    s+='<circle class="sk2-ball" r="5.5" cx="'+state.ball[0]+'" cy="'+state.ball[1]+'"/>';
    s+='</svg>';
    return s;
  }
  function partialPts(pts,frac){
    var segs=[],total=0,i;
    for(i=1;i<pts.length;i++){var d=dist(pts[i-1],pts[i]);segs.push(d);total+=d;}
    var want=total*Math.max(0,Math.min(1,frac)),out=[pts[0]];
    for(i=1;i<pts.length;i++){
      if(want>=segs[i-1]){out.push(pts[i]);want-=segs[i-1];}
      else{var t=segs[i-1]?want/segs[i-1]:0;
        out.push([pts[i-1][0]+(pts[i][0]-pts[i-1][0])*t,pts[i-1][1]+(pts[i][1]-pts[i-1][1])*t]);break;}
    }
    return out;
  }
  function ribbonPoints(pts){
    if(pts.length<2)return '';
    var left=[],right=[];
    for(var i=0;i<pts.length;i++){
      var a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
      var dx=b[0]-a[0],dy=b[1]-a[1],len=Math.sqrt(dx*dx+dy*dy)||1;
      var w=3.6-(2.7*i/(pts.length-1)); if(w<0.8)w=0.8;
      left.push((pts[i][0]-dy/len*w).toFixed(1)+','+(pts[i][1]+dx/len*w).toFixed(1));
      right.unshift((pts[i][0]+dy/len*w).toFixed(1)+','+(pts[i][1]-dx/len*w).toFixed(1));
    }
    return left.concat(right).join(' ');
  }
  function arrowPoints(pts){
    if(pts.length<2)return '';
    var a=pts[pts.length-2],b=pts[pts.length-1];
    var dx=b[0]-a[0],dy=b[1]-a[1],len=Math.sqrt(dx*dx+dy*dy)||1;
    var ux=dx/len,uy=dy/len;
    var tip=[b[0]+ux*4,b[1]+uy*4],base=[b[0]-ux*9,b[1]-uy*9];
    return tip[0].toFixed(1)+','+tip[1].toFixed(1)+' '
      +(base[0]-uy*6).toFixed(1)+','+(base[1]+ux*6).toFixed(1)+' '
      +(base[0]+uy*6).toFixed(1)+','+(base[1]-ux*6).toFixed(1);
  }

  function closeOverlay(){
    clearTimers();
    if(overlay&&overlay.isConnected)overlay.remove();
    overlay=null; openSig=null;
    document.body.removeAttribute('data-sk2open');
    document.documentElement.style.overflow='';
  }
  function showFollowUp(fu){
    if(!overlay)return;
    clearTimers();
    var card=q('.sk2-card',overlay);
    var html='<button type="button" class="sk2-skip" aria-label="Überspringen">✕</button>'
      +'<div class="sk2-tag">▶ Und jetzt? · Ohne Punkte – nur zum Lernen</div>'
      +'<h3 class="sk2-title">'+fu.title+'</h3><p class="sk2-ask">'+fu.ask+'</p>';
    if(fu.state)html+=pitchSVG(fu.state,{marks:fu.marks,redCarrier:fu.redCarrier});
    html+='<div class="sk2-options">'+fu.options.map(function(o,i){
      return '<button type="button" class="sk2-option" data-i="'+i+'">'+o.text+'</button>';
    }).join('')+'</div><p class="sk2-why" aria-live="polite"></p>'
      +'<button type="button" class="sk2-next" hidden>Weiter ›</button>';
    card.innerHTML=html;
    q('.sk2-skip',card).addEventListener('click',closeOverlay);
    qa('.sk2-option',card).forEach(function(btn){
      btn.addEventListener('click',function(){
        var o=fu.options[parseInt(btn.getAttribute('data-i'),10)];
        qa('.sk2-option',card).forEach(function(b){b.disabled=true;});
        btn.classList.add(o.ok?'sk2-hit':'sk2-miss');
        q('.sk2-why',card).textContent=(o.ok?'✅ ':'💡 ')+o.why;
        var nx=q('.sk2-next',card); nx.hidden=false; nx.focus();
      });
    });
    q('.sk2-next',card).addEventListener('click',closeOverlay);
  }
  function showReplay(ctx){
    closeOverlay();
    openSig=sig;
    document.body.setAttribute('data-sk2open','1');
    document.documentElement.style.overflow='hidden';
    overlay=document.createElement('div');
    overlay.className='sk2-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-label','Wiederholung mit Trainerauge');
    var sentence=(ctx.ok?'✅ Gut! ':'💡 Nicht ganz. ')+ctx.sentence;
    var html='<div class="sk2-card"><button type="button" class="sk2-skip" aria-label="Überspringen">✕</button>'
      +'<div class="sk2-tag">▶ Wiederholung · Trainerauge</div>';
    if(ctx.state){
      var pts=ctx.mv.pts;
      html+='<div class="sk2-replay" title="Tippen zum Überspringen">'
        +pitchSVG(ctx.startState,{ribbon:true,arrow:true,x1:pts[0][0],y1:pts[0][1],x2:pts[pts.length-1][0],y2:pts[pts.length-1][1]})
        +'</div><p class="sk2-hint">Tippen = weiter</p>';
    }
    html+='<p class="sk2-sentence">'+sentence+'</p></div>';
    overlay.innerHTML=html;
    document.body.appendChild(overlay);
    var fu=ctx.followUp;
    q('.sk2-skip',overlay).addEventListener('click',function(e){e.stopPropagation();closeOverlay();});
    var replayEl=q('.sk2-replay',overlay);
    if(replayEl){
      replayEl.addEventListener('click',function(){showFollowUp(fu);});
      animateReplay(ctx);
    }
    later(function(){if(overlay&&openSig===sig)showFollowUp(fu);},REPLAY_MS);
  }
  function animateReplay(ctx){
    var svg=q('.sk2-pitch',overlay); if(!svg)return;
    var ribbon=q('.sk2-ribbon',svg), arrow=q('.sk2-arrow',svg), ball=q('.sk2-ball',svg);
    var pts=ctx.mv.pts;
    var runs=[];
    if(ctx.level&&ctx.choice){
      (ctx.level.team||[]).forEach(function(p){
        var t=runTarget(ctx.level,ctx.choice,p[0]);
        if(t)runs.push({el:q('[data-team="'+p[0]+'"]',svg),from:[p[1],p[2]],to:t});
      });
      (ctx.level.opp||[]).forEach(function(p,i){
        var t=runTarget(ctx.level,ctx.choice,'r'+i);
        if(t)runs.push({el:q('[data-opp="'+i+'"]',svg),from:p,to:t});
      });
    }
    function draw(frac){
      var part=partialPts(pts,frac);
      if(ribbon)ribbon.setAttribute('points',ribbonPoints(part));
      if(arrow)arrow.setAttribute('points',frac>0.92?arrowPoints(pts):'');
      var end=part[part.length-1];
      if(ball&&ctx.mv.ballMoves){ball.setAttribute('cx',end[0]);ball.setAttribute('cy',end[1]);}
      runs.forEach(function(r){
        if(!r.el)return;
        var x=r.from[0]+(r.to[0]-r.from[0])*frac, y=r.from[1]+(r.to[1]-r.from[1])*frac;
        r.el.setAttribute('transform','translate('+x+','+y+')');
      });
    }
    var reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduced){draw(1);return;}
    var t0=performance.now(), dur=REPLAY_MS-500;
    function frame(now){
      if(!overlay)return;
      var f=Math.min(1,(now-t0)/dur);
      draw(f<0.5?2*f*f:1-Math.pow(-2*f+2,2)/2);
      if(f<1)rafId=requestAnimationFrame(frame);
    }
    rafId=requestAnimationFrame(frame);
  }

  function trigger(feedback){
    var ok=feedback.classList.contains('tk-right');
    var domTitle=norm((q('.tk-intro h2')||{}).textContent);
    var domSetup=norm((q('.tk-intro p:not(.tk-kicker)')||{}).textContent);
    var domText=domTitle+' '+domSetup+' '+norm((q('.tk-decide h3')||{}).textContent);
    var level=readLevel(), choice=null;
    if(level&&chosenText){
      for(var i=0;i<level.choices.length;i++)
        if(norm(level.choices[i].text)===chosenText){choice=level.choices[i];break;}
    }
    var mv=confirmed(level,choice,domTitle,domSetup);
    var state=mv?endState(level,choice,mv):null;
    var startState=mv?{team:level.team.map(function(p){return [String(p[0]),p[1],p[2]];}),
      opp:level.opp.map(function(p){return [p[0],p[1]];}),ball:level.ball,
      hero:level.hero?String(level.hero):null}:null;
    var why='';
    if(choice&&choice.why)why=firstSentence(choice.why);
    if(!why){var p=q('p',feedback); if(p)why=firstSentence(p.textContent);}
    if(!why)why=ok?'Das war die richtige Entscheidung.':'Schau dir die Situation noch einmal genau an.';
    var fu=followUp(mv?level:null,choice,ok,state,domText);
    showReplay({ok:ok,sentence:why,level:mv?level:null,choice:choice,mv:mv,
      state:state,startState:startState,followUp:fu});
  }

  document.addEventListener('click',function(e){
    var btn=e.target.closest?e.target.closest('.tk-decide .tk-options .tk-option'):null;
    if(btn)chosenText=optionText(btn);
  },true);

  function tick(){
    var s=signature();
    if(!s){sig=null;chosenText=null;if(overlay)closeOverlay();return;}
    if(s!==sig){
      sig=s; chosenText=null;
      if(overlay&&openSig!==s)closeOverlay();
      return;
    }
    if(overlay||doneSigs[s]||isBlitz())return;
    var picked=q('.tk-decide .tk-option.tk-picked');
    if(picked)chosenText=optionText(picked);
    var fb=q('.tk-decide .tk-feedback')||q('.tk-feedback');
    if(fb&&(fb.classList.contains('tk-right')||fb.classList.contains('tk-try'))&&chosenText){
      doneSigs[s]=1;
      var keys=Object.keys(doneSigs); if(keys.length>30)delete doneSigs[keys[0]];
      later(function(){
        if(signature()===s&&!overlay){
          var f2=q('.tk-decide .tk-feedback')||q('.tk-feedback');
          if(f2)trigger(f2);
        }
      },400);
    }
  }
  setInterval(tick,150);
  tick();
})();
