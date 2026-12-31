/* Spiel klug Schritt 1 (2026-12-31): Scannen vor der Annahme,
   Entscheidung per Tippen auf Spieler/Raum, Zeitdruck durch
   heranrueckenden roten Gegner. Kein Sound, keine Punkteaenderung:
   Punkte bleiben genau einmal je Aufgabe wie bisher. Diese Schicht
   liegt ueber dem Spiel und fasst Fragen/Punkte nicht an. */
(function(){
  'use strict';
  var SCAN_MS=2400, PRESSURE_MS=12000;
  var sig=null, phase='idle', scanEnd=0, decideStart=0, banner=null, timer=null;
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
      '<button type="button" class="sk1-skip" hidden>Bereit!</button></div>'+
      '<div class="sk1-track" aria-hidden="true"><span class="sk1-opp">🔴</span><span class="sk1-ball">⚽</span></div>'+
      '<div class="sk1-bar" aria-hidden="true"><i></i></div>';
    lay.parentNode.insertBefore(banner,lay);
    banner.querySelector('.sk1-skip').addEventListener('click',function(){
      if(phase==='scan')startDecide();
    });
    return banner;
  }
  function setBanner(main,sub,skip){
    var b=ensureBanner(); if(!b)return;
    b.querySelector('.sk1-text').innerHTML='';
    b.querySelector('.sk1-text').appendChild(document.createTextNode(main));
    if(sub){var s=document.createElement('small');s.textContent=sub;b.querySelector('.sk1-text').appendChild(s);}
    b.querySelector('.sk1-skip').hidden=!skip;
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
    phase='scan'; scanEnd=Date.now()+SCAN_MS;
    var lay=layout(); if(lay)lay.classList.add('sk1-scanning');
    var b=ensureBanner(); if(b)b.classList.remove('sk1-done','sk1-hot');
    setBanner('👀 Schau dich um! Wo ist der freie Mitspieler?',
      'Erst schauen, dann kommt der Ball. Wie im echten Spiel!',true);
    setProgress(1,0);
  }
  function startDecide(){
    phase='decide'; decideStart=Date.now();
    var lay=layout(); if(lay)lay.classList.remove('sk1-scanning');
    setBanner('⚽ Der Ball kommt – entscheide!',
      '👆 Tippe auf den Spieler oder den freien Raum. Rot rückt heran!',false);
    setProgress(1,0);
  }
  function finishCorrect(){
    phase='done';
    var secs=(Date.now()-decideStart)/1000;
    var praise=secs<=4?'⚡ Schnell entschieden!':secs<=8?'👏 Gut entschieden!':'✅ Geschafft!';
    var b=ensureBanner(); if(b){b.classList.add('sk1-done');b.classList.remove('sk1-hot');}
    setBanner(praise,'Geschaut, entschieden, gespielt. Weiter geht es!',false);
    setProgress(1,Math.min(1,secs*1000/PRESSURE_MS));
  }
  function tick(){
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
    if(phase==='scan'){
      var left=scanEnd-Date.now();
      setProgress(left/SCAN_MS,0);
      if(left<=0)startDecide();
    }else if(phase==='decide'){
      if(q('.tk-feedback.tk-right')){finishCorrect();return;}
      var elapsed=Date.now()-decideStart;
      var frac=1-elapsed/PRESSURE_MS;
      if(frac<=0){
        phase='late'; setProgress(0,1);
        setBanner('🔴 Rot ist da! Entscheide trotzdem in Ruhe.',
          'Keine Strafe – schau noch einmal genau hin.',false);
      }else{
        setProgress(frac,elapsed/PRESSURE_MS);
      }
    }else if(phase==='late'){
      if(q('.tk-feedback.tk-right'))finishCorrect();
    }
  }
  timer=setInterval(tick,120);
  tick();
})();
