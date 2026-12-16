/* C / nail study. Look for the two sidewalls and the curved proximal edge
   inside each finger. The input is the unpainted camera frame, resampled
   with the fingertip at (32,0) and the last joint at (32,32). */
const nailBed=(()=>{
  const S=32,W=64,N=W*S;
  const gx=new Float32Array(N),gy=new Float32Array(N);

  // Local changes in brightness and two colour differences. No fixed skin
  // colour. A single bright reflection cannot supply all three boundaries.
  function distance(r,g,b){
    const l=(r+2*g+b)*.12, u=(r-g)*.7,v=b-g;
    return Math.sqrt(l*l+u*u+v*v);
  }
  function edge(d,i,s){
    const a=i+s,b=i-s,c=b-s;
    if(d[a+3]!==255||d[c+3]!==255)return 0;
    const r=d[i]+d[a]-d[b]-d[c];
    const g=d[i+1]+d[a+1]-d[b+1]-d[c+1];
    const bl=d[i+2]+d[a+2]-d[b+2]-d[c+2];
    return Math.min(20,.5*distance(r,g,bl));
  }
  function side(x,y){
    // Support must extend along the side of the nail, not just a corner.
    let sum=0, hits=0;
    const first=Math.max(1,y-15),end=y-3;
    for(let t=first;t<end;t++){
      const j=t*W+x;
      const e=gx[j];
      sum+=Math.min(e,14);
      if(e>4)hits++;
    }
    return hits>=(end-first)*.48?sum/(end-first):0;
  }
  function find(data,i,pair,anchor){
    const start=i*N*4;
    if(!data||data.length<start+N*4)return null;
    const center=pair?pair.offset*S:anchor*S;
    const width=pair?(pair.right-pair.left)*S:25;
    const low=pair?pair.left*S:-15,high=pair?pair.right*S:15;
    if(width<18||width>38)return null;
    for(let y=0;y<28;y++){
      for(let x=11;x<=53;x++){
        const k=y*W+x,p=start+k*4;
        gx[k]=edge(data,p,4);
        if(y>=2)gy[k]=edge(data,p,W*4);
      }
    }
    let best=0,hit=null;
    const limit=pair?(i===0?6:4):5;
    const h0=Math.max(5,Math.round(width*.215)),h1=Math.min(11,Math.round(width*.375));
    for(let x=Math.max(-8,Math.ceil(center-limit));x<=Math.min(8,center+limit);x++){
      for(let h=h0;h<=h1;h++){
        if(x-h<low+1||x+h>high-1)continue;
        const l=S+x-h,r=S+x+h;
        for(let y=9;y<=24;y++){
          const left=side(l,y),right=side(r,y);
          if(Math.min(left,right)<4.1)continue;
          // Fit a shallow U to several columns. Its central point is the
          // cuticle anchor. Reject creases, cropped fingers and isolated flecks.
          let total=0,flat=0,above=0,below=0,hits=0,dr=0,dg=0,db=0,energy=0,peak=0,glare=0;
          const span=Math.round(h*.8);
          for(let t=-span;t<=span;t++){
            const bend=Math.round(.52*t*t/h);
            const j=(y-1-bend)*W+S+x+t;
            const a=start+4*(j-3*W),b=start+4*(j+3*W);
            if(data[a+3]!==255||data[b+3]!==255){hits=-100;break;}
            const v=gy[j];
            total+=Math.min(v,16);
            if(v>5)hits++;
            const straight=(y-1)*W+S+x+t;
            flat+=Math.min(gy[straight],16);
            above+=Math.min(gy[straight-W],16);
            below+=Math.min(gy[straight+W],16);
            peak+=Math.min(gy[j+W*3],16);
            const vr=data[a]-data[b],vg=data[a+1]-data[b+1],vb=data[a+2]-data[b+2];
            dr+=vr;dg+=vg;db+=vb;
            energy+=distance(vr,vg,vb);
            if(data[a]>239&&data[a+1]>233&&data[a+2]>227)glare++;
          }
          const n=span*2+1;
          if(hits<n*.62||glare>n*.45||total<peak*1.18)continue;
          const arc=total/n,contrast=distance(dr,dg,db)/n;
          // The colours across a real cuticle change in a similar direction.
          // Reject noise, straight bands and broad overexposed highlights.
          const line=Math.max(flat,above,below);
          if(arc<6.4||contrast<9||contrast*n<energy*.75||total<line*.945||line>15.6*n)continue;
          const mid=(y-1)*W+S+x;
          if(gy[mid-1]+gy[mid]+gy[mid+1]<arc*1.75)continue;
          const sides=.6*Math.min(left,right)+.2*(left+right);
          const penalty=(x-center)**2*(i===0 ? .055 : .19)+.23*(h-width*.302)**2;
          const score=arc+.5*sides+.21*Math.min(24,contrast)-penalty;
          if(score>best && score>(pair?12.6:15)){
            best=score;
            hit={x:x/S,depth:y/S,half:h/S};
          }
        }
      }
    }
    return hit;
  }

  // Keep all correction distances in the finger's axes. Only repeated
  // agreement can take over from C. No raw camera pixels are retained.
  const holdMs=115;
  function follow(s,candidate,stamp,dt){
    const old=s.probe;
    s.probe=candidate;
    const match=old&&candidate&&Math.abs(old.x-candidate.x)<.075&&
      Math.abs(old.depth-candidate.depth)<.095&&Math.abs(old.half-candidate.half)<.08;
    s.run=match?(s.run||0)+1:0;
    if(s.run>=2){
      // An expired estimate may still be fading. Do not mix it into the
      // first confirmed measurement of a newly acquired nail.
      const reacquired=s.run===2 && stamp-s.good>=holdMs;
      const p=reacquired?null:s.bed;
      const gain=1-Math.exp(-dt/110);
      const q={};
      for(const k of ['x','depth','half']){
        const value=(old[k]+candidate[k])*.5;
        q[k]=!p?value:Math.abs(value-p[k])<.021?p[k]:p[k]+(value-p[k])*gain;
      }
      s.bed=q;s.good=stamp;
    }
    if(!s.bed)return null;
    const fresh=stamp-s.good<holdMs;
    s.blend=(s.blend||0)+(Number(fresh)-(s.blend||0))*(1-Math.exp(-dt/85));
    if(!fresh&&s.blend<.035){s.bed=null;s.blend=0;return null;}
    return {...s.bed,blend:s.blend,fresh};
  }
  return {find,follow};
})();
