/* Read five strips from the very frame used for hand detection, before any
   artwork or skin effects. Distances are in tip-to-joint lengths, in the
   finger's own coordinate system. An extended strip lets nail.js also inspect the cuticle. */
const fingerCenter=(()=>{
  const W=64,S=32;
  let surface,g,prior=[],latest=[],last=-Infinity,geometry;
  function reset(){prior=[];latest=[];last=-Infinity;}
  function axes(hand,w,h){
    return [4,8,12,16,20].map(t=>{
      const a=hand[t], b=hand[t-1];
      const x=a.x*w,y=a.y*h,dx=x-b.x*w,dy=y-b.y*h,len=Math.hypot(dx,dy);
      return {x,y,bx:b.x*w,by:b.y*h,len,nx:-dy/len,ny:dx/len};
    });
  }
  function read(image,points,w,h,H){
    if(!g){
      surface=document.createElement('canvas');
      surface.width=W;surface.height=5*H;
      g=surface.getContext('2d',{willReadFrequently:true});
    }
    if(surface.height!==5*H)surface.height=5*H;
    g.setTransform(1,0,0,1,0,0);
    g.clearRect(0,0,W,5*H);
    for(const [i,p] of points.entries()){
      if(!(p.len>=14))continue;
      const a=S*p.nx/p.len,b=S*p.ny/p.len;
      g.save();
      try{
        g.beginPath();g.rect(0,i*H,W,H);g.clip();
        g.setTransform(a,-b,b,a,S-a*p.x-b*p.y,i*H-1+b*p.x-a*p.y);
        g.drawImage(image,0,0,w,h);
      }finally{g.restore();}
    }
    return g.getImageData(0,0,W,5*H).data;
  }
  // Seek two persistent colour transitions straddling the finger. A single
  // edge, a cropped strip, or two edges that disagree across rows are unsafe.
  function edges(pixels,index,H){
    const rows=[],scores=new Float32Array(W);
    for(let j=0;j<12;j+=3){
      const start=(index*H+j)*W*4;
      for(let x=4;x<=W-4;x++){
        let r=0,g=0,b=0;
        for(let y=0;y<3;y++){
          const i=start+4*(y*W+x);
          if(pixels[i-5]!==255||pixels[i+7]!==255){r=g=b=0;break;}
          r+=pixels[i]+pixels[i+4]-pixels[i-8]-pixels[i-4];
          g+=pixels[i+1]+pixels[i+5]-pixels[i-7]-pixels[i-3];
          b+=pixels[i+2]+pixels[i+6]-pixels[i-6]-pixels[i-2];
        }
        scores[x]=(Math.abs(r)+Math.abs(g)+Math.abs(b))/18;
      }
      let best=0,pair;
      for(let l=6;l<=28;l++){
        if(scores[l]<14 || scores[l]<scores[l-1] || scores[l]<=scores[l+1])continue;
        for(let r=36;r<=58;r++){
          const width=r-l,offset=(l+r)*.5-S;
          if(width<16||width>39||Math.abs(offset)>7.5)continue;
          if(scores[r]<14 || scores[r]<scores[r-1] || scores[r]<=scores[r+1])continue;
          const quality=Math.min(55,scores[l],scores[r])+.22*Math.min(85,Math.max(scores[l],scores[r]));
          const score=quality/(1+.005*(width-25)**2+.006*offset**2);
          if(score>best){best=score;pair={l,r,offset};}
        }
      }
      if(best>13)rows.push(pair);
    }
    if(rows.length<3)return null;
    rows.sort((a,b)=>a.offset-b.offset);
    const mid=rows[Math.floor(rows.length/2)];
    const good=rows.filter(r=>Math.abs(r.offset-mid.offset)<=2 && Math.abs(r.r-mid.r)<=4 && Math.abs(r.l-mid.l)<=4);
    if(good.length<3)return null;
    const avg=k=>good.reduce((sum,r)=>sum+r[k],0)/good.length;
    return {left:(avg('l')-S)/S,right:(avg('r')-S)/S,offset:avg('offset')/S};
  }
  function measure(image,hand,stamp,w,h,mirror,nails=false){
    const key=w+'x'+h+'/'+mirror;
    if(key!==geometry||stamp-last>200){reset();geometry=key;}
    if(hand?.length!==21||!hand.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y))){reset();return;}
    const points=axes(hand,w,h);
    const H=nails?32:12;
    let pixels;
    try{pixels=read(image,points,w,h,H);}catch(_){/* Keep C available without pixel readback. */}
    const dt=Math.min(90,Math.max(1,stamp-last));
    last=stamp;
    latest=points.map((p,i)=>{
      const {x,y,nx,ny,len}=p;
      let s=prior[i];
      if(!s||Math.hypot(x-s.x,y-s.y)>len*.85||nx*s.nx+ny*s.ny<.68)
        s=prior[i]={value:0,seen:-Infinity};
      Object.assign(s,{x,y,nx,ny});
      const crowded=points.some(q=>q!==p && Math.hypot(q.x-x,q.y-y)<.56*len);
      const pair=pixels&&!crowded&&len>=14?edges(pixels,i,H):null;
      if(pair && s.prev!=null && Math.abs(pair.offset-s.prev)<.065){
        const target=Math.max(-.20,Math.min(.20,(pair.offset+s.prev)/2));
        if(Math.abs(target-s.value)>.014)s.value+=(target-s.value)*(1-Math.exp(-dt/95));
        s.seen=stamp;
      }else if(stamp-s.seen>130){
        s.value*=Math.exp(-dt/85);
        if(Math.abs(s.value)<.006)s.value=0;
      }
      s.prev=pair?.offset;
      const sign=mirror?-1:1;
      let bed=null;
      if(nails&&!crowded&&len>=24){
        const candidate=nailBed.find(pixels,i,pair,s.value);
        const stable=nailBed.follow(s,candidate,stamp,dt);
        if(stable)bed={...stable,x:sign*stable.x};
      }else{
        s.probe=s.bed=null;s.blend=s.run=0;
      }
      return {x:mirror?w-x:x,y,bx:mirror?w-p.bx:p.bx,by:p.by,bed,
        offset:sign*s.value,paired:s.seen===stamp,
        edges:s.seen===stamp?[pair.left,pair.right].map(t=>({
          x:mirror?w-(x+len*(nx*t-ny*.22)):x+len*(nx*t-ny*.22),
          y:y+len*(ny*t+nx*.22)
        })):null};
    });
  }
  function snapshot(){return latest;}
  return {reset,measure,snapshot};
})();
