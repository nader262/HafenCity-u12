/* Spiel klug Schritt 1 (2026-12-31): Scannen vor der Annahme,
   Entscheidung per Tippen auf Spieler/Raum, Zeitdruck durch
   heranrueckenden roten Gegner. Kein Sound, keine Punkteaenderung:
   Punkte bleiben genau einmal je Aufgabe wie bisher. Diese Schicht
   liegt ueber dem Spiel und fasst Fragen/Punkte nicht an. */
(function(){
  'use strict';
  var SCAN_MS=2400;
  /* Zeit je Level: Level 1-8 = 16s, dann schrittweise weniger,
     mindestens 8s. Der Timer laeuft ab dem ersten Moment der
     Aufgabe und ist immer sichtbar; Tippen geht sofort. */
  var pressureMs=12000, scanHintUntil=0, hintSwitched=true;
  var sig=null, phase='idle', decideStart=0, banner=null, timer=null;
  function q(s,r){return (r||document).querySelector(s);}
  function layout(){return q('.tk-layout');}
  function decide(){return q('.tk-decide');}
  function isBlitz(){
    var k=q('.tk-kicker');
    return Boolean(q('.tk-blitz'))||Boolean(k&&/Blitz|Schnee-Arena/.test(k.textContent||''));
  }
  function signature(){
    var h=q('.tk-intro h2'), d=decide(), k=q('.tk-kicker');
    if(!h||!d||!q('.tk-options .tk-option',d))return null;
    var task=((k?k.textContent:'').match(/Aufgabe \d+\/\d+/)||[''])[0];
    return [task,h.textContent,(q('.tk-intro p:not(.tk-kicker)')||{}).textContent||'',(q('h3',d)||{}).textContent||''].join('|');
  }
  function ensureBanner(){
    var lay=layout(); if(!lay)return null;
    if(banner&&banner.isConnected)return banner;
    banner=document.createElement('div');
    banner.className='sk1-banner'; banner.setAttribute('aria-live','polite');
    banner.innerHTML='<div class="sk1-row"><div class="sk1-text"></div>'+
      '<span class="sk1-clock" aria-label="Zeit">⏱️ --</span></div>'+
      '<div class="sk1-track" aria-hidden="true"><span class="sk1-opp">🔴</span><span class="sk1-ball">⚽</span></div>'+
      '<div class="sk1-bar" aria-hidden="true"><i></i></div>';
    lay.parentNode.insertBefore(banner,lay);
    return banner;
  }
  function setBanner(main,sub,skip){
    var b=ensureBanner(); if(!b)return;
    b.querySelector('.sk1-text').innerHTML='';
    b.querySelector('.sk1-text').appendChild(document.createTextNode(main));
    if(sub){var s=document.createElement('small');s.textContent=sub;b.querySelector('.sk1-text').appendChild(s);}
  }
  function levelMs(){
    /* Kicker: "… · Level N · Aufgabe x/y". Level 1-8: 16s,
       dann jede 8 Level eine Sekunde weniger, mindestens 8s. */
    var k=q('.tk-kicker'), m=k&&(k.textContent||'').match(/Level\s*(\d+)/);
    var level=m?parseInt(m[1],10):1;
    if(!(level>=1))level=1;
    return Math.max(8,16-Math.floor((level-1)/8))*1000;
  }
  function setClock(leftMs){
    var b=ensureBanner(); if(!b)return;
    var c=b.querySelector('.sk1-clock');
    if(c)c.textContent='⏱️ '+Math.max(0,Math.ceil(leftMs/1000))+'s';
  }
  function setProgress(frac,oppFrac){
    var b=ensureBanner(); if(!b)return;
    b.querySelector('.sk1-bar i').style.width=Math.max(0,Math.min(100,frac*100))+'%';
    b.querySelector('.sk1-opp').style.left=(4+Math.max(0,Math.min(1,oppFrac))*86)+'%';
    b.classList.toggle('sk1-hot',frac<0.34&&phase==='decide');
  }
  function strengthenTapHint(){
    var d=decide(); if(!d)return;
    var hints=d.querySelectorAll('p.tk-muted');
    for(var i=0;i<hints.length;i++){
      if(/tippen/.test(hints[i].textContent||'')){
        var want='👆 Tippe direkt auf den Spieler oder den freien Raum auf dem Feld. Die Knöpfe unten sind nur Hilfe.';
        if(hints[i].textContent!==want)hints[i].textContent=want;
        hints[i].classList.add('sk1-taphint');
      }
    }
  }
  function startScan(){
    /* Kein Warten mehr: Die Aufgabe ist ab sofort antippbar.
       Der Scan-Hinweis steht nur kurz oben, der Timer laeuft
       von Anfang an und richtet sich nach dem Level. */
    phase='decide'; decideStart=Date.now();
    pressureMs=levelMs();
    scanHintUntil=decideStart+SCAN_MS; hintSwitched=false;
    var lay=layout(); if(lay)lay.classList.remove('sk1-scanning');
    var b=ensureBanner(); if(b)b.classList.remove('sk1-done','sk1-hot');
    setBanner('👀 Schau dich um – und entscheide!',
      '👆 Tippe direkt auf den Spieler oder den freien Raum. Die Zeit läuft!',false);
    setProgress(1,0); setClock(pressureMs);
  }
  function finishCorrect(){
    phase='done';
    var secs=(Date.now()-decideStart)/1000;
    var praise=secs<=pressureMs/3000?'⚡ Schnell entschieden!':secs<=pressureMs*2/3000?'👏 Gut entschieden!':'✅ Geschafft!';
    var b=ensureBanner(); if(b){b.classList.add('sk1-done');b.classList.remove('sk1-hot');}
    setBanner(praise,'Geschaut, entschieden, gespielt. Weiter geht es!',false);
    setProgress(1,Math.min(1,secs*1000/pressureMs)); setClock(Math.max(0,pressureMs-secs*1000));
  }
  var lastTick=Date.now();
  function tick(){
    /* Schritt 2 offen: Timer pausiert, damit die Wiederholung und die
       Folgelage keine Entscheidungszeit fressen. Keine Strafe. */
    var now=Date.now();
    if(document.body&&document.body.getAttribute('data-sk2open')==='1'&&(phase==='decide'||phase==='late')){
      decideStart+=now-lastTick; scanHintUntil+=now-lastTick;
    }
    lastTick=now;
    strengthenTapHint();
    var s=signature();
    if(!s){
      if(banner&&banner.isConnected)banner.remove();
      banner=null; sig=null; phase='idle';
      return;
    }
    if(s!==sig){
      sig=s;
      if(q('.tk-feedback.tk-right')){phase='done';if(banner&&banner.isConnected)banner.remove();banner=null;return;}
      if(isBlitz()){
        phase='blitz';
        if(banner&&banner.isConnected)banner.remove(); banner=null;
        var lay=layout(); if(lay)lay.classList.remove('sk1-scanning');
        return;
      }
      startScan();
      return;
    }
    if(phase==='decide'){
      if(q('.tk-feedback.tk-right')){finishCorrect();return;}
      var elapsed=Date.now()-decideStart;
      if(!hintSwitched&&Date.now()>=scanHintUntil){
        hintSwitched=true;
        setBanner('⚽ Der Ball kommt – entscheide!',
          '👆 Tippe auf den Spieler oder den freien Raum. Rot rückt heran!',false);
      }
      var frac=1-elapsed/pressureMs;
      setClock(pressureMs-elapsed);
      if(frac<=0){
        phase='late'; setProgress(0,1); setClock(0);
        setBanner('🔴 Rot ist da! Entscheide trotzdem in Ruhe.',
          'Keine Strafe – schau noch einmal genau hin.',false);
      }else{
        setProgress(frac,elapsed/pressureMs);
      }
    }else if(phase==='late'){
      if(q('.tk-feedback.tk-right'))finishCorrect();
    }
  }
  timer=setInterval(tick,120);
  tick();
})();
