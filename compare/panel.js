/* Local-only visual comparison. Capture the already mirrored background before
   nail rendering and keep the six simultaneous pose snapshots with that frame. */
const studyPanel=(()=>{
  const panel=$('study'), record=$('studyRecord'), play=$('playStudy'), seek=$('studyTime');
  const modes=[...panel.querySelectorAll('[data-track]')], lengths=[...panel.querySelectorAll('[data-len]')];
  const params=new URLSearchParams(location.search);
  let selected=modes.find(b=>b.dataset.track===params.get('track'))?.dataset.track||'E';
  const shifts=[...panel.querySelectorAll('[data-shift]')];
  let rightPercent=Number(shifts.find(b=>b.dataset.shift===params.get('shift'))?.dataset.shift??10);
  const adjustable=()=>selected==='C'||selected==='C2';
  const shiftX=width=>adjustable()?width*rightPercent/100:0;
  const duration=4000, limit=60, maxPixels=190000;
  let frames=[], state='live', playing=false, start=0, position=0, previous=-1, nextSample=0, noticeTimer;
  function notice(text,ms=2700){
    clearTimeout(noticeTimer);
    $('studyNotice').textContent=text;
    if(text&&ms)noticeTimer=setTimeout(()=>notice(''),ms);
  }
  function renderControls(){
    const replay=state==='replay';
    document.body.dataset.study=state;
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
    discard();state='live';playing=false;notice('');renderControls();
  }
  function resume(){
    trackingSession++;clearLivePose();cancel();
    if(stream && video.paused)video.play().catch(()=>notice('カメラを開き直してください'));
  }
  function started(){renderControls();notice('手を映して「4秒で比較」をタップ',3600);}
  function capture(now,poses){
    const ratio=Math.min(1,Math.sqrt(maxPixels/(canvas.width*canvas.height)));
    const image=document.createElement('canvas');
    image.width=Math.max(1,Math.round(canvas.width*ratio));
    image.height=Math.max(1,Math.round(canvas.height*ratio));
    const g=image.getContext('2d',{alpha:false});
    if(!g)throw Error('canvas unavailable');
    g.drawImage(canvas,0,0,image.width,image.height);
    frames.push({time:frames.length?Math.round(now-start):0,image,poses});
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
    return poses[selected];
  }
  function drawReplay(now){
    if(!frames.length)return;
    if(playing)position=Math.max(0,now-start)%duration;
    let i=frames.length-1;
    while(i>0&&frames[i].time>position)i--;
    if(i===previous)return;
    previous=i;
    const f=frames[i];
    ctx.drawImage(f.image,0,0,canvas.width,canvas.height);
    currentPoses=f.poses[selected];drawNails();
    if(playing)seek.value=String(Math.round(position));
    $('studyClock').textContent=(position/1000).toFixed(1)+'秒';
  }
  // Repaint the same frame; the original measurements and stored frames stay intact.
  for(const b of shifts)b.onclick=()=>{
    if(state!=='replay'||playing||!adjustable())return;
    rightPercent=Number(b.dataset.shift);
    renderControls();
    drawReplay(performance.now());
  };
  for(const b of modes)b.onclick=()=>{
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
  return {cancel,started,sample,drawReplay,shiftX,replaying:()=>state==='replay'};
})();
