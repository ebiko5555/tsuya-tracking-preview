/* TSUYA • compare 01. One detector, six estimators. All distances in image pixels.
   The A/B estimators keep their original per-draw updates for a fair visual reference.
   C/C+/D/E advance once per new measurement, so screen refresh rate cannot move the tips. */
(function(root){
  'use strict';
  const tips = [4,8,12,16,20];
  const bones = [[0,5],[0,17],[5,17],[0,9],[0,13],[9,17]];
  const minRatios = [.240,.173,.188,.173,.143];
  const clamp = (x,a,b)=>Math.min(b,Math.max(a,x));
  const mix = (a,b,t)=>a+(b-a)*t;
  const gap = (a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const turn = x=>Math.atan2(Math.sin(x),Math.cos(x));
  const alpha = (hz,dt)=>1- Math.exp(-2*Math.PI*hz*dt);
  const legacyAlpha = (hz,dt)=>{ const r = 2*Math.PI*hz*dt; return r/(1+r); };
  const point = (p,w,h,mirror)=>({x:(mirror ? 1-p.x : p.x)*w, y:p.y*h, z:(p.z||0)*w});
  const size = pts=>Math.max(...bones.map(([a,b])=>gap(pts[a],pts[b])));
  const valid = hand=>hand?.length===21 && hand.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
  function baseline(version){
    let lm, last, state;
    function reset(){ lm=null; last=null; state=[]; }
    reset();
    function expire(t){ if(version==='B' && last!==null && t-last>=280)reset(); }
    function measure(hand,t){
      expire(t);
      if(!hand){ if(last!==null && t-last>280)reset(); return; }
      const dt=clamp((t-(last??t-16))*.001,.001,.1);
      last=t;
      if(!lm){lm=hand.map(p=>({x:p.x,y:p.y,vx:0,vy:0}));return;}
      hand.forEach((p,i)=>{
        const s=lm[i];
        for(const ax of ['x','y']){
          const v='v'+ax, d=p[ax]-s[ax], small=Math.abs(d)<.003;
          if(small){ s[v]*=.5; if(version==='A')continue; }
          else s[v]+=legacyAlpha(1,dt)*(d/dt-s[v]);
          s[ax]+=legacyAlpha(small ? .55 : .55+32*Math.abs(s[v]),dt)*d;
        }
      });
    }
    function frame(t,w,h,mirror){
      expire(t);
      if(!lm)return [];
      const pts=lm.map(p=>point(p,w,h,mirror)), ref=size(pts);
      return tips.map((tip,i)=>{
        const a=pts[tip], b=pts[tip-1], d=gap(a,b), min=ref*minRatios[i];
        const length=Math.max(d,min), hasDir=version==='A'||d>=Math.max(2,min*.3);
        if(length<4||(!hasDir&&!state[i]))return null;
        const angle=hasDir?Math.atan2(a.y-b.y,a.x-b.x):state[i].ang;
        const s=state[i]|| (state[i]={len:length,ang:angle});
        const dl=length-s.len, da=version==='A'?((angle-s.ang+Math.PI*3)%(Math.PI*2))-Math.PI:turn(angle-s.ang);
        if(Math.abs(dl)>s.len*.035)s.len+=dl*Math.min(1,.12+Math.abs(dl)/s.len);
        if(Math.abs(da)>.035)s.ang+=da*Math.min(1,.15+Math.abs(da)*2);
        return {x:a.x,y:a.y,len:s.len,ang:s.ang,width:1};
      });
    }
    return {measure,frame,reset};
  }

  // A small displacement must persist in the same direction to unlock position.
  // All decisions use distance from this finger's last displayed position, never a palm transform.
  // The second difference rejects steady motion. Estimate high-frequency uncertainty
  // in this finger only. A rigid move shared by the tip and the joint is not noise.
  function observeNoise(s,a,b,scale,dt){
    const vx=a.x-s.raw.x,vy=a.y-s.raw.y,ux=b.x-s.base.x,uy=b.y-s.base.y;
    const residual=Math.hypot(vx-ux,vy-uy);
    if(s.delta){
      const [x,y,u,v]=s.delta;
      const acc=Math.hypot(vx-x,vy-y,ux-u,uy-v);
      const spike=Math.min(s.len*.22,acc*.39);
      const coherent=residual<Math.max(.5*scale,Math.hypot(vx,vy)*.24);
      const high=coherent ? 0 : spike;
      s.noise=mix(s.noise,high,alpha(high>s.noise?2.15:1.35,dt));
    }
    s.delta=[vx,vy,ux,uy];
  }
  function follow(s,p,dt,fast,scale,elapsed){
    const dx=p.x-s.x,dy=p.y-s.y,d=Math.hypot(dx,dy);
    const band=Math.max(.72*scale,Math.min(2.1*scale,.029*s.len),s.noise*1.18);
    const prior=Math.hypot(s.dx,s.dy);
    const aligned=dx*s.dx+dy*s.dy > .96*d*prior;
    s.persist=aligned?s.persist+elapsed:0;
    const inertia=alpha(1.5,dt);
    s.cx=mix(s.cx,p.x,inertia);s.cy=mix(s.cy,p.y,inertia);
    const drift=Math.hypot(s.cx-s.x,s.cy-s.y);
    // Keep early, alternating samples below the unlock threshold. A persistent
    // movement can still release the lock even if it is smaller than that threshold.
    const sustained=drift>Math.max(1.55*scale,band*1.12) && d>band*.72;
    const micro=s.persist>=100 && drift>band*.42;
    const continuing=s.glide && aligned && d<=prior*1.15 && d>.03*scale;
    const large=d>Math.max(6*scale,band*2.45);
    s.dx=dx;s.dy=dy;
    if(!large && !sustained && !continuing && !micro){s.glide=0;return;}
    const run=fast?clamp((d/band-1.3)/4,0,1):0;
    const gain=alpha(fast?3.05+run*11:1.15+Math.min(4,d/band*.45),dt);
    // Suppress an isolated sample when uncertainty is high.
    const trust=large||continuing||micro ? 1 : clamp(1-s.noise/Math.max(d,.1),.12,1);
    s.x+=mix(s.cx-s.x,dx,trust)*gain;
    s.y+=mix(s.cy-s.y,dy,trust)*gain;
    if(large){s.cx=p.x;s.cy=p.y;}
    s.glide=1;
  }
  // Independent hysteresis for angle, length and foreshortening. Positions never unlock rotation.
  function followScalar(s,key,value,threshold,dt,fast,circular=false){
    const d=circular?turn(value-s[key]):value-s[key];
    const e=Math.abs(d)/threshold;
    const k=key+'Drift';
    const prev=key+'Last';
    const continuing=d*s[prev]>0 && Math.abs(d)<Math.abs(s[prev]) && e>.27;
    s[k]=mix(s[k]||0,d,alpha(1.9,dt));
    if(!continuing && e<=2.65 && Math.abs(s[k])<threshold*1.12){s[prev]=0;return;}
    s[prev]=d;
    const gain=alpha((fast?3:1.7)+Math.min(fast?12:6,e*.86),dt);
    s[key]+=d*gain;
    if(circular)s[key]=turn(s[key]);
    s[k]*=1-gain;
  }
  // Distinguish an isolated wrong direction from turning the hand over.
  // A confirmed change establishes a new direction immediately. Never rotate
  // through all intermediate angles when the fingertip crosses behind its joint.
  function followDirection(s,angle,dt,scale,stamp){
    const da=turn(angle-s.ang), diff=Math.abs(da);
    const pending=s.proposal;
    s.proposal=null;
    if(diff>1.05){
      const confirmed=pending && stamp-pending.time<=145 &&
        Math.abs(turn(angle-pending.angle))<1.15;
      if(!confirmed){s.proposal={angle,time:stamp};return;}
      s.ang=angle;
      s.turnUntil=stamp+140;
      s.angDrift=0;s.angLast=0;
      return;
    }
    // Compare the full angular error against noise before smoothing. Limiting the
    // error before this check can lock a rotating tip at high detection rates.
    // A real turn also raises the position-noise estimate. For the next few
    // measurements, keep that estimate from locking the last part of the turn.
    const noiseBand=Math.max(.036,1.62*scale/s.len,1.27*s.noise/s.len);
    const band=stamp<s.turnUntil ? Math.min(.065,noiseBand) : noiseBand;
    if(diff>Math.min(.57,Math.max(.14,band*2.65))){
      if(diff>.55)s.turnUntil=stamp+140;
      s.ang=turn(s.ang+da*alpha(12+12*clamp(diff/.72,0,1),dt));
      s.angDrift=0;s.angLast=0;
    }else{
      followScalar(s,'ang',angle,band,dt,true,true);
    }
  }
  // C+ only. Scale comes from knuckle spacing, independently of tip foreshortening.
  // Keep a separate size ratio for each finger. Palm motion never drives tip position.
  const tipRatio=[.38,.305,.338,.307,.242];
  const distance3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  function fitScale(model,pts,ref,dt){
    const path=distance3(pts[5],pts[9])+distance3(pts[9],pts[13])+distance3(pts[13],pts[17]);
    const span=distance3(pts[5],pts[17]);
    const observed=.65*span+.35*path;
    const credible=Number.isFinite(observed)&&span>ref*.33&&observed<ref*1.18&&path<span*1.44;
    const ratios=model.ratios;
    if(!model.size)model.size=credible?observed:ref*.76;
    // Require agreement from more than one dimension before accepting a large zoom.
    const longitudinal=distance3(pts[0],pts[9]);
    if(!model.depth && Number.isFinite(longitudinal))model.depth=longitudinal;
    const side=pts[17], index=pts[5];
    const axis=Math.atan2(pts[9].y-pts[0].y,pts[9].x-pts[0].x);
    const flat=Math.abs(index.z-side.z)<model.size*.48;
    const open=tips.slice(1).filter(k=>{
      const d=pts[k],j=pts[k-1];
      return Math.cos(Math.atan2(d.y-j.y,d.x-j.x)-axis)>.68 && gap(d,j)>.15*model.size;
    }).length>=3;
    const phase=open?'open':'folded';
    if(credible && Number.isFinite(longitudinal)){
      let ratio=observed/model.size;
      const change=longitudinal/Math.max(1,model.depth);
      if(model.phase!==phase){model.phase=phase;model.settle=0;}
      model.settle+=dt;
      // A roll alone can collapse the projected knuckle row. Do not shrink all
      // five nails during the few samples that the hand is edge-on.
      if(!flat||model.settle<.115){
        ratio=clamp(ratio,Math.min(1,change),Math.max(1,change));
      }
      if(Math.abs(ratio-1)>.022){
        const step=clamp(Math.log(ratio)*alpha(4.8,dt),-1.72*dt,1.72*dt);
        model.size*=Math.exp(step);
        model.depth=mix(model.depth,longitudinal,alpha(4.8,dt));
      }else model.depth=mix(model.depth,longitudinal,alpha(2,dt));
      if(open && flat && model.settle>.12 && Math.abs(ratio-1)<.07){
        tips.forEach((tip,i)=>{
          const a=pts[tip], b=pts[tip-1];
          const r=gap(a,b)/observed;
          const aligned=Math.cos(Math.atan2(a.y-b.y,a.x-b.x)-axis);
          if(aligned<(i===0 ? .42 : .70)||r<tipRatio[i]*.74||r>tipRatio[i]*1.32)return;
          const sample=clamp(r,tipRatio[i]*.86,tipRatio[i]*1.15);
          if(Math.abs(sample-ratios[i])>.008)ratios[i]=mix(ratios[i],sample,alpha(.65,dt));
        });
      }
    }
    return {axis, size:model.size,ratios};
  }

  function fitSeat(s,pts,tip,i,fit,dt,dir){
    // When the finger comes back toward the palm, slide the attachment point
    // back from the end of the finger towards the nail bed. All offsets are in
    // the local axes of this hand, so the correction mirrors with the camera.
    if(!dir)return;
    const bend=clamp((-.08-Math.cos(s.ang-fit.axis))/.70,0,1);
    const back=bend*(i===0 ? .10 : .255)*s.len;
    const tipPt=pts[tip], pip=pts[tip-2];
    const nx=-Math.sin(fit.axis),ny=Math.cos(fit.axis);
    const lateral=clamp((pip.x-tipPt.x)*nx+(pip.y-tipPt.y)*ny,-.9*s.len,.9*s.len);
    const side=bend*(i===0?0:.16)*lateral;
    const x=-back*Math.cos(s.ang)+side*nx, y=-back*Math.sin(s.ang)+side*ny;
    const gain=alpha(8,dt);
    if(s.seatX==null){s.seatX=x;s.seatY=y;}
    else if(Math.hypot(x-s.seatX,y-s.seatY)>s.len*.023){
      s.seatX=mix(s.seatX,x,gain);s.seatY=mix(s.seatY,y,gain);
    }
  }

  function candidate(version){
    const fitted=version==='C2', fast=version!=='C'&&!fitted, robust=version==='E'||fitted;
    let states,last,observed,miss,expiry,model;
    function reset(){model=fitted?{ratios:tipRatio.slice()}:null;states=[];last=null;observed=null;miss=false;expiry=robust?150:280;}
    reset();
    function expire(t){ if(last!==null && t-last>=expiry) reset(); }
    function measure(hand,t,stamp,w,h,mirror){
      expire(t);
      // The result belongs to the frame sent, not to the time the callback ran.
      if(robust && (t-stamp>=180 || (observed!==null && stamp<=observed)))return;
      if(!hand){miss=true;return;}
      const pts=hand.map(p=>point(p,w,h,mirror)), ref=size(pts);
      if(ref<12)return;
      const scale=Math.max(.5,Math.min(w,h)/720);
      if(robust && last!==null){
        // Re-entering far away must not interpolate across the gap.
        const jumps=states.filter((s,i)=>s && gap(s,pts[tips[i]])>Math.max(ref*.56,s.len*2)).length;
        if((miss && (jumps>=2 || t-last>105))||jumps>=4) reset();
      }
      const ms=clamp(stamp-(observed??stamp-33),1,100),dt=ms/1000;
      if(robust && observed!==null && !miss)expiry=clamp(ms*2.8+40,135,210);
      last=t; observed=stamp; miss=false;
      const fit=fitted?fitScale(model,pts,ref,dt):null;
      // Roll affects only the projected width, and only when reliable depth is present.
      const cross=gap(pts[5],pts[17]),depth=Math.abs(pts[5].z-pts[17].z);
      const roll=Number.isFinite(depth)&&cross>ref*.14?cross/Math.hypot(cross,depth):1;
      tips.forEach((tip,i)=>{
        const a=pts[tip], b=pts[tip-1], segment=gap(a,b), floor=ref*minRatios[i];
        let s=states[i];
        const angle=Math.atan2(a.y-b.y,a.x-b.x);
        const dir=segment>=Math.max(2*scale,floor*(robust?(s?.weak ? .57 : .42):.3));
        const length=fitted?fit.size*fit.ratios[i]:Math.max(segment,floor);
        const width=robust&&!fitted?clamp(1-(1-roll)*(i===0 ? .14 : .31),.84,1):1;
        if(length<4*scale)return;
        if(!s){
          if(dir && (!robust || segment<ref*.85)){
            states[i]={x:a.x,y:a.y,dx:0,dy:0,cx:a.x,cy:a.y,noise:scale*1.1,len:length,ang:angle,width,persist:0,base:b,raw:a,weak:false};
            if(fitted)fitSeat(states[i],pts,tip,i,fit,dt,dir);
          }
          return;
        }
        if(robust){
          // Reject a lone inconsistent tip for one sample. A coherent translation passes immediately.
          const outlier=gap(a,s.raw)>.49*s.len && gap(b,s.base)<.18*s.len;
          if(outlier && !s.suspect){
            s.suspect=true;
            s.proposal=dir?{angle,time:stamp}:null;
            return;
          }
          s.suspect=false;
          if(segment>ref*.88){ if((s.bad=(s.bad||0)+ms)>150)states[i]=null;return; }
          s.bad=0;
        }
        observeNoise(s,a,b,scale,dt);
        s.raw=a;s.base=b;
        // Keep C's resting behavior, reduce lag on a clear translation.
        follow(s,a,dt,fast||(fitted&&gap(a,s)>.13*s.len),scale,ms);
        s.weak=!dir;
        if(robust){
          if(dir)followDirection(s,angle,dt,scale,stamp);
          else{
            s.angDrift=0;s.angLast=0;
            // A foreshortened section cannot lead rotation. Retain a tentative
            // bearing briefly so that one clear sample can confirm a turn.
            if(segment>=Math.max(3*scale,.30*floor))s.proposal={angle,time:stamp};
            else s.proposal=null;
          }
        }else if(dir){
          followScalar(s,'ang',angle,Math.max(.036,1.62*scale/s.len,1.27*s.noise/s.len),dt,fast,true);
        }else s.angDrift=0;
        if(fitted){
          s.len=length;
          fitSeat(s,pts,tip,i,fit,dt,dir);
          return;
        }
        // Cap impossible size jumps while preserving full design length and the per-finger minimum.
        const target=robust?clamp(length,s.len*Math.exp(-dt*3.6),s.len*Math.exp(dt*3.6)):length;
        followScalar(s,'len',target,Math.max(1.62*scale,.036*s.len,1.27*s.noise),dt,fast);
        if(robust)followScalar(s,'width',width,.019,dt,true);
      });
    }
    function frame(t){
      expire(t);
      return states.map(s=>s?{x:s.x+(s.seatX||0),y:s.y+(s.seatY||0),len:s.len,ang:s.ang,width:s.width}:null);
    }
    return {measure,frame,reset};
  }
  function create(){
    const filters={A:baseline('A'),B:baseline('B'),C:candidate('C'),C2:candidate('C2'),D:candidate('D'),E:candidate('E')};
    const entries=Object.entries(filters);
    let geometry=null;
    function reset(){geometry=null;for(const [,filter] of entries)filter.reset();}
    function check(w,h,mirror){
      const key=w+'x'+h+'/'+mirror;
      if(key!==geometry){reset();geometry=key;}
    }
    function measure(hand,t,stamp,w,h,mirror){
      check(w,h,mirror);
      const input=valid(hand)?hand:null;
      for(const [,filter] of entries)filter.measure(input,t,stamp,w,h,mirror);
    }
    function frame(t,w,h,mirror){
      check(w,h,mirror);
      const result={};
      for(const [key,filter] of entries)result[key]=filter.frame(t,w,h,mirror);
      return result;
    }
    return {measure,frame,reset};
  }
  root.TsuyaComparison={create};
})(globalThis);
