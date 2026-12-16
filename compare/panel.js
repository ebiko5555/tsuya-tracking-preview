/* Local-only visual comparison. Capture the already mirrored background before
   nail rendering and keep the six simultaneous pose snapshots with that frame. */
const studyPanel=(()=>{
  const panel=$('study'), record=$('studyRecord'), play=$('playStudy'), seek=$('studyTime');
  const modes=[...panel.querySelectorAll('[data-track]')], lengths=[...panel.querySelectorAll('[data-len]')];
  const params=new URLSearchParams(location.search);
  // Carry only the controls across a round trip to this artwork. Keep the
  // original links and let an explicit trial selection take precedence.
  const returnKey='tsuya.compare.retry';
  try{
    const saved=JSON.parse(sessionStorage.getItem(returnKey));
    if(saved && params.get('work')!==saved.work){
      sessionStorage.removeItem(returnKey);
      if(params.get('try')===saved.work && !['track','fit','shift'].some(k=>params.has(k))){
        for(const k of ['track','fit','shift'])params.set(k,saved[k]);
      }
    }
  }catch(_){/* Storage may be disabled. Normal navigation still works. */}
  let selected=modes.find(b=>b.dataset.track===params.get('track'))?.dataset.track||'E';
  const shifts=[...panel.querySelectorAll('[data-shift]')];
  let rightPercent=Number(shifts.find(b=>b.dataset.shift===params.get('shift'))?.dataset.shift??10);
  let fit=params.get('fit')==='nail'?'nail':params.get('fit')==='1'?'finger':'fixed';
  for(const id of ['globalBack','tryWorkBack']){
    $(id).addEventListener('click',event=>{
      if(!document.body.classList.contains('work-tryon'))return;
      const work=new URL(event.currentTarget.href).searchParams.get('work');
      if(!work)return;
      try{
        sessionStorage.setItem(returnKey,JSON.stringify({
          work,track:selected,fit:fit==='finger'?'1':fit,shift:rightPercent
        }));
      }catch(_){/* Back must work even without storage. */}
    });
  }
  let inspect=false, details=[];
  const centering=()=>selected==='C' && fit!=='fixed';
  const byNail=()=>selected==='C' && fit==='nail';
  // A fitted SHORT and LONG cover the same nail width. Their heights differ.
  function chipGeometry(lenPct,scale){
    const short=TRY_LENGTHS.short/100, long=TRY_LENGTHS.long/100;
    if(byNail() && (lenPct===short || lenPct===long)){
      const enlarged=scale*1.09;
      return {widthLength:short,widthScale:enlarged,heightScale:lenPct===short?enlarged:scale};
    }
    return {widthLength:lenPct,widthScale:scale,heightScale:scale};
  }
  const readNails=()=>byNail()||state==='record';
  const inspecting=()=>selected==='C' && inspect;
  const readEdges=()=>centering()||inspecting()||state==='record';
  const adjustable=()=>selected==='C2'||(selected==='C'&&fit==='fixed');
  // Each frame keeps its own measurements for paused and live comparison.
  // Keep C's motion, direction and size untouched. Never edit a saved pose.
  function display(poses,points){
    details=points;
    if(!centering())return poses[selected];
    if(byNail()){
      const count=points.filter((point,i)=>point.bed?.fresh && poses.C[i]).length;
      const label=count?'候補'+count+'本':poses.C.some(Boolean)?'指で補正':'';
      if($('nailCount').textContent!==label)$('nailCount').textContent=label;
    }
    return poses.C.map((p,i)=>{
      const point=points[i];
      if(!p||!point)return p;
      let shift=point.offset;
      if(byNail()&&point.bed){
        const bed=point.bed,delta=bed.x-shift;
        // The centre of the nail and that of the finger often coincide.
        // Suppress small disagreements, particularly on an already steady C.
        const dead=point.paired ? .038 : .012;
        const weight=Math.min(1,Math.max(0,(Math.abs(delta)-dead)/.06));
        shift+=bed.blend*weight*delta;
      }
      if(!shift)return p;
      const d=shift*p.len;
      return {...p,x:p.x-Math.sin(p.ang)*d,y:p.y+Math.cos(p.ang)*d};
    });
  }
  function seat(i,len,height,original){
    if(!byNail())return original;
    const bed=details[i]?.bed;
    // Anchor the root, including during acquisition and fade-out. The
    // fallback is C's original LONG root at the current artwork scale.
    const ref=TRY_LENGTHS.long/100;
    const fallback=len*(.56*.94*ref*tuneVals.nailSize/100-(.10+.30*(ref-1)));
    const correction=bed?bed.blend*Math.max(-.26*len,Math.min(.26*len,fallback-bed.depth*len)):0;
    return .56*height-fallback+correction;
  }
  function outline(c){
    const unit=Math.max(.8,Math.min(canvas.width,canvas.height)/400);
    c.lineWidth=2.8*unit;c.strokeStyle='rgba(22,23,28,.8)';c.stroke();
    c.lineWidth=1.25*unit;c.strokeStyle='#fff';c.stroke();
  }
  function markers(c,i){
    const point=details[i];
    if(!point)return;
    const k=Math.max(.8,Math.min(canvas.width,canvas.height)/400);
    function dot(x,y,r,color){
      c.beginPath();c.arc(x,y,r*k,0,Math.PI*2);
      c.fillStyle=color;c.fill();c.lineWidth=1.2*k;c.strokeStyle='#202126';c.stroke();
    }
    c.save();
    c.strokeStyle='rgba(25,28,34,.64)';c.lineWidth=k;
    c.beginPath();c.moveTo(point.bx,point.by);c.lineTo(point.x,point.y);c.stroke();
    dot(point.x,point.y,3,'#fff');dot(point.bx,point.by,2.25,'#fff');
    for(const edge of point.edges||[])dot(edge.x,edge.y,2.6,'#4de4f5');
    if(byNail()&&point.bed?.fresh){
      const bed=point.bed, dx=point.x-point.bx,dy=point.y-point.by;
      const len=Math.hypot(dx,dy),w=bed.half*len,y=bed.depth*len;
      c.translate(point.x,point.y);c.rotate(Math.atan2(dy,dx)+Math.PI/2);
      c.translate(bed.x*len,0);
      const side=y-.52*w, top=Math.max(len*.05,y-len*.46);
      c.beginPath();c.moveTo(-w,top);c.lineTo(-w,side);
      c.quadraticCurveTo(0,y+.52*w,w,side);c.lineTo(w,top);
      c.strokeStyle='#443126';c.lineWidth=3*k;c.stroke();
      c.strokeStyle='#ffdb63';c.lineWidth=1.7*k;c.stroke();
      dot(0,y,2.7,'#ffdb63');
    }
    c.restore();
  }
  const shiftX=width=>adjustable()?width*rightPercent/100:0;
  const duration=4000, limit=60, maxPixels=190000;
  let frames=[], state='live', playing=false, start=0, position=0, previous=-1, nextSample=0, noticeTimer;
  function notice(text,ms=2700){
    clearTimeout(noticeTimer);
    $('studyNotice').textContent=text;
    if(text&&ms)noticeTimer=setTimeout(()=>notice(''),ms);
  }
  if(byNail()){
    $('compareIntro').querySelector('p').textContent='自爪の根元に合わせる';
    $('compareIntro').querySelector('span').replaceChildren('爪が見えるように手の甲をカメラへ。',document.createElement('br'),'「認識を見る」で黄色の線を確認できます。');
  }else if(centering()){
    $('compareIntro').querySelector('p').textContent='指先とチップを見比べる';
    $('compareIntro').querySelector('span').replaceChildren('Cの動きのまま、指ごとに位置を補正。',document.createElement('br'),'「認識を見る」で自爪との重なりを確認。');
  }
  function renderControls(){
    const replay=state==='replay';
    document.body.dataset.study=state;
    $('centerTools').hidden=selected!=='C';
    $('oldCenter').setAttribute('aria-pressed',String(fit==='fixed'));
    $('autoCenter').setAttribute('aria-pressed',String(fit==='finger'));
    $('nailFit').setAttribute('aria-pressed',String(fit==='nail'));
    if(!byNail()||!details.length)$('nailCount').textContent='';
    $('seeCenter').setAttribute('aria-pressed',String(inspect));
    $('seeCenter').textContent=inspect?'チップに戻る':'認識を見る';
    $('studyAlign').hidden=!(replay && !playing && adjustable());
    for(const b of shifts)b.setAttribute('aria-pressed',String(Number(b.dataset.shift)===rightPercent));
    for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.track===selected));
    for(const b of lengths)b.setAttribute('aria-pressed',String(b.dataset.len===inferTryLength(tuneVals)));
    record.textContent=replay?'ライブに戻る':state==='record'?'中止':'4秒で比較';
    play.textContent=playing?'一時停止':'再生';
    previous=-1;
  }
  function discard(){
    for(const f of frames){f.image.width=0;f.image.height=0;}
    frames=[];
  }
  function cancel(){
    details=[];inspect=false;discard();state='live';playing=false;notice('');renderControls();
  }
  function resume(){
    trackingSession++;clearLivePose();cancel();
    if(stream && video.paused)video.play().catch(()=>notice('カメラを開き直してください'));
  }
  function started(){
    renderControls();
    notice(centering()?'「認識を見る」で指とチップの重なりを確認':'手を映して「4秒で比較」をタップ',3600);
  }
  function capture(now,poses){
    const ratio=Math.min(1,Math.sqrt(maxPixels/(canvas.width*canvas.height)));
    const image=document.createElement('canvas');
    image.width=Math.max(1,Math.round(canvas.width*ratio));
    image.height=Math.max(1,Math.round(canvas.height*ratio));
    const g=image.getContext('2d',{alpha:false});
    if(!g)throw Error('canvas unavailable');
    g.drawImage(canvas,0,0,image.width,image.height);
    frames.push({time:frames.length?Math.round(now-start):0,image,poses,points:fingerCenter.snapshot()});
  }
  function sample(now,poses){
    if(state==='record'){
      if(!frames.length)start=now;
      const elapsed=now-start;
      if(elapsed>=duration && frames.length){
        if(!frames.some(f=>f.poses.B.some(Boolean)||f.poses.E.some(Boolean))){
          cancel();notice('手を検出できませんでした。手全体を映してもう一度。',4000);
        }else{
          trackingSession++;clearLivePose();
          state='replay';playing=true;position=0;start=now;
          renderControls();notice(adjustable()?'一時停止でチップの横位置を調整できます':'同じ4秒を再生中。ボタンで切り替え',4000);
          // Enter replay on frame zero, even if paused before the next display tick.
          return replayFrame(now);
        }
      }else if(elapsed>=nextSample && frames.length<limit){
        try{
          capture(now,poses);
          nextSample=(Math.floor(elapsed*limit/duration)+1)*duration/limit;
          const seconds=Math.ceil((duration-elapsed)/1000);
          if(record.dataset.seconds!==String(seconds)){
            record.dataset.seconds=seconds;
            notice('記録中　残り'+seconds+'秒　・　指を動かして止める',0);
          }
        }catch(_){cancel();notice('記録を続けられません。ライブで比較できます。');}
      }
    }
    return display(poses,fingerCenter.snapshot());
  }
  function drawReplay(now){
    const poses=replayFrame(now);
    if(!poses)return;
    currentPoses=poses;
    drawNails();
  }
  function replayFrame(now){
    if(!frames.length)return;
    if(playing)position=Math.max(0,now-start)%duration;
    let i=frames.length-1;
    while(i>0&&frames[i].time>position)i--;
    if(i===previous)return;
    previous=i;
    const f=frames[i];
    ctx.drawImage(f.image,0,0,canvas.width,canvas.height);
    seek.value=String(Math.round(position));
    $('studyClock').textContent=(position/1000).toFixed(1)+'秒';
    return display(f.poses,f.points);
  }
  function switchCenter(value){
    if(selected!=='C')return;
    if(value===null)inspect=!inspect;
    else fit=value;
    if(state==='live'&&!readEdges())fingerCenter.reset();
    lastTrailPositions.clear();trails.length=0;
    renderControls();
    const hint=byNail()?'黄色は自爪の候補　白線はチップ　水色は指の両端':'白点は指先と関節　水色は指の両端　白線はチップ';
    notice(inspect?hint:byNail()?'爪の境目が見えない指は、指の中心で補正':'',4200);
    if(state==='replay')drawReplay(performance.now());
  }
  $('oldCenter').onclick=()=>switchCenter('fixed');
  $('autoCenter').onclick=()=>switchCenter('finger');
  $('nailFit').onclick=()=>switchCenter('nail');
  $('seeCenter').onclick=()=>switchCenter(null);
  // Repaint the same frame; the original measurements and stored frames stay intact.
  for(const b of shifts)b.onclick=()=>{
    if(state!=='replay'||playing||!adjustable())return;
    rightPercent=Number(b.dataset.shift);
    renderControls();
    drawReplay(performance.now());
  };
  for(const b of modes)b.onclick=()=>{
    if(selected!==b.dataset.track){
      inspect=false;
      if(state!=='record')notice('');
      if(state==='live')fingerCenter.reset();
    }
    selected=b.dataset.track;lastTrailPositions.clear();trails.length=0;
    renderControls();
    if(state==='replay')drawReplay(performance.now());
  };
  for(const b of lengths)b.onclick=()=>{
    applyTryLength(b.dataset.len);
    if(document.body.classList.contains('source-tryon'))sourceTryLength=b.dataset.len;
    else{
      const link=new URL($('globalBack').href);link.searchParams.set('length',b.dataset.len);$('globalBack').href=link.href;
    }
    renderControls();
    if(state==='replay')drawReplay(performance.now());
  };
  record.onclick=()=>{
    if(state!=='live'){resume();return;}
    if(mode!=='live'||cameraStarting||video.readyState<2){notice('カメラの準備中です');return;}
    cancelCaptureTimer();discard();nextSample=0;record.dataset.seconds='';
    state='record';renderControls();
  };
  play.onclick=()=>{
    playing=!playing;
    if(playing)start=performance.now()-position;
    notice('');renderControls();
    if(!playing)drawReplay(performance.now());
  };
  seek.oninput=()=>{
    playing=false;position=Number(seek.value);notice('');renderControls();drawReplay(performance.now());
  };
  function suspend(){
    if(cameraStarting)return;
    trackingSession++;clearLivePose();cancel();cancelCaptureTimer();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)suspend();
    else if(stream&&mode==='live'&&video.paused)video.play().catch(()=>notice('カメラを開き直してください'));
  });
  window.addEventListener('pagehide',()=>{
    trackingSession++;clearLivePose();cancel();cancelCaptureTimer();
    stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;
    mode='idle';
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  renderControls();
  return {cancel,started,sample,drawReplay,shiftX,readEdges,readNails,seat,chipGeometry,inspecting,markers,outline,replaying:()=>state==='replay'};
})();
