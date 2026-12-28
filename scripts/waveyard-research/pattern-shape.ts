import {inspectPatternTrack,type Observation,type PatternPeriod} from './recurring-pattern';
const bands=['low','mid','high'] as const;
type Shape=number[][];
const BINS_PER_BEAT=48;
function cosine(a:number[],b:number[],shift=0) {
  let p=0,aa=0,bb=0;
  // Compare contrasts rather than high baseline activity (e.g. hiss).
  const am=a.reduce((s,x)=>s+x,0)/a.length,bm=b.reduce((s,x)=>s+x,0)/b.length;
  for(let i=0;i<a.length;i++){
    const x=a[i]!-am,y=b[(i+shift+b.length)%b.length]!-bm;
    p+=x*y;aa+=x*x;bb+=y*y;
  }
  return aa>1e-10&&bb>1e-10?p/Math.sqrt(aa*bb):0;
}
function shape(o:Observation,start:number,end:number,period:PatternPeriod,beat:number):Shape{
  // Align whole cycles to a common source origin, not each window.
  const stride=period*beat;
  start=Math.ceil((start-1e-6)/stride)*stride;
  const bins=period*BINS_PER_BEAT,cycles=Math.floor((end-start+1e-6)/stride);
  const usedEnd=start+cycles*period*beat;
  const rows=bands.map(b=>{
    const frames=Array.from({length:cycles},()=>Array<number>(bins).fill(0));
    for(const e of o.channels[b]??[]){
      if(!Number.isFinite(e.timeMs)||!Number.isFinite(e.strength)||e.timeMs<start||e.timeMs>=usedEnd||e.strength<=0||e.strength>1)continue;
      const t=(e.timeMs-start)/(period*beat),c=Math.floor(t),q=(t-c)*bins;
      if(!frames[c])continue;
      for(let d=-3;d<=3;d++){
        const k=Math.round(q)+d;
        // Wrap only within the pattern's circular descriptor, not audio.
        const j=(k+bins)%bins;
        frames[c]![j]=Math.max(frames[c]![j]!,e.strength*Math.exp(-.5*((k-q)/1.1)**2));
      }
    }
    // Each full cycle must have observations; no missing cycles filled from neighbors.
    if(frames.filter(f=>f.some(x=>x>0)).length<Math.ceil(cycles*.8))return [];
    return Array.from({length:bins},(_,i)=>frames.reduce((s,f)=>s+f[i]!,0)/cycles);
  });
  return rows;
}
function compare(a:Shape,b:Shape){
  let support=0,valid=0;
  for(let i=0;i<a.length;i++){
    const x=a[i]!,y=b[i]!;if(!x.length||x.length!==y.length)continue;
    valid++;
    const actual=cosine(x,y);
    // Reject equal-period patterns whose phase is wrong, even when another
    // circular shift gives a better fit. No offset optimized on held-out data.
    const controls=[-.375,-.25,-.125,.125,.25,.375].map(f=>cosine(x,y,Math.round(f*BINS_PER_BEAT)));
    if(actual>=.55&&actual-Math.max(...controls)>=.10)support++;
  }
  return {support,valid,matched:support>=2};
}
function aggregate(rows:Shape[]):Shape{
  return bands.map((_,b)=>{
    const usable=rows.map(r=>r[b]!).filter(x=>x.length);
    if(usable.length<2||usable.length<Math.ceil(rows.length*.8))return [];
    return Array.from({length:usable[0]!.length},(_,i)=>usable.reduce((s,a)=>s+a[i]!,0)/usable.length);
  });
}
export function auditPatternShape(source:Observation,drums:Observation,beatMs:number,clockVerified:boolean){
  const track=inspectPatternTrack(source,drums,beatMs,clockVerified);
  // Same underlying source origin only; no cross-song inferred beat phase.
  // Only independently observed shared period qualifies for cross-view evidence.
  return track.stablePeriods.map(period=>{
    const p=period as PatternPeriod;
    const training=track.windows.filter((w,i)=>i%2===0&&w.periodBeats===p);
    const holdout=track.windows.filter((w,i)=>i%2===1&&w.periodBeats===p);
    const s=aggregate(training.map(w=>shape(source,w.startMs,w.endMs,p,beatMs)));
    const d=aggregate(training.map(w=>shape(drums,w.startMs,w.endMs,p,beatMs)));
    // Training consensus is not enough: both independent held-out views must
    // agree with both training descriptors, at fixed common-source phase.
    const agreement=compare(s,d);
    const checks=holdout.map(w=>{
      const a=shape(source,w.startMs,w.endMs,p,beatMs),b=shape(drums,w.startMs,w.endMs,p,beatMs);
      return [compare(s,a),compare(d,b),compare(s,b),compare(d,a),compare(a,b)].every(c=>c.matched);
    });
    const matching=checks.filter(Boolean).length;
    return {period:p,trainingWindows:training.length,holdoutWindows:holdout.length,trainingAgreement:agreement.matched,heldoutMatching:matching,commonShape:agreement.matched&&matching>=2&&matching>=Math.ceil(holdout.length*.75)};
  });
}

// This weaker evidence describes the separated lane only, never the original
// mix's beat or groove authority. A held-out mismatch cannot move any stem.
export function auditDrumLaneShape(source:Observation,drums:Observation,beatMs:number,clockVerified:boolean){
 const track=inspectPatternTrack(source,drums,beatMs,clockVerified);
 return track.drumLaneStablePeriods.map(period=>{
   const p=period as PatternPeriod;
   const training=track.windows.filter((w,i)=>i%2===0&&w.drumsPeriodBeats===p);
   const holdout=track.windows.filter((w,i)=>i%2===1&&w.drumsPeriodBeats===p);
   const d=aggregate(training.map(w=>shape(drums,w.startMs,w.endMs,p,beatMs)));
   const matched=holdout.filter(w=>compare(d,shape(drums,w.startMs,w.endMs,p,beatMs)).matched).length;
   return {period:p,trainingWindows:training.length,holdoutWindows:holdout.length,heldoutMatching:matched,descriptiveStable:matched>=2&&matched>=Math.ceil(holdout.length*.75)};
 });
}
