/** Source-bound, linked-stereo transient level correction. Never relocates,
 * substitutes or invents an attack. The caller must independently test the
 * actual result against the complete source and the accepted rhythm clock.
 * This pure recipe can be replayed by preview and export. */
export const DRUM_SOURCE_ATTACK_GAIN_MODE="drum-source-attack-gain-v1" as const;
const SR=44100,CELL=88;
export const drumSourceAttackGainEligible=(ratio:number,pitch:number)=>Number.isFinite(ratio)&&ratio>=.8&&ratio<=1.33&&ratio!==1&&pitch===0;
const db=(x:number)=>20*Math.log10(Math.max(x,1e-9));
function peakEnvelope(pcm:Float32Array){
 const env=new Float32Array(Math.floor(pcm.length/2/CELL));
 for(let i=0;i<env.length;i++)for(let j=i*CELL*2;j<(i+1)*CELL*2;j++)env[i]=Math.max(env[i]!,Math.abs(pcm[j]!));
 return env;
}
function peak(e:Float32Array,lo:number,hi:number){let i=Math.max(0,lo),x=0;for(let j=i;j<=Math.min(e.length-1,hi);j++)if(e[j]!>x){x=e[j]!;i=j;}return {i,x};}
type Attack={i:number;x:number};
function sourceAttacks(a:Float32Array){
 const events:Attack[]=[];
 for(let i=30;i<a.length-30;i++){
  const x=a[i]!;if(x<.036||x<1.03*a[i-1]!||x<a[i+1]!||peak(a,i-10,i+10).i!==i)continue;
  const prior=peak(a,i-9,i-3).x,runner=Math.max(peak(a,i-12,i-3).x,peak(a,i+3,i+12).x);
  if(x<1.8*prior||x<1.28*runner)continue;
  if(events.length&&i-events.at(-1)!.i<45){if(x>events.at(-1)!.x)events[events.length-1]={i,x};}else events.push({i,x});
 }
 return events;
}
const quantile=(values:number[],f:number)=>values.sort((a,b)=>a-b)[Math.floor((values.length-1)*f)]??null;
export type DrumSourceAttackGainQuarter={n:number;beforePeakP10:number|null;afterPeakP10:number|null;beforeTimingP90:number|null;afterTimingP90:number|null};
export type DrumSourceAttackGainEvidence={version:typeof DRUM_SOURCE_ATTACK_GAIN_MODE;sourceFrames:number;preparedFrames:number;ratio:number;changes:number;quarters:DrumSourceAttackGainQuarter[]};
export function restoreDrumSourceAttackGain(source:Float32Array,before:Float32Array,ratio:number):{pcm:Float32Array;evidence:DrumSourceAttackGainEvidence}|null{
 const sourceFrames=source.length/2,preparedFrames=before.length/2;
 if(!drumSourceAttackGainEligible(ratio,0)||!Number.isSafeInteger(sourceFrames)||sourceFrames<45*SR||sourceFrames>360*SR||preparedFrames!==Math.round(sourceFrames*ratio)||!source.every(Number.isFinite)||!before.every(Number.isFinite))return null;
 const a=peakEnvelope(source),v=peakEnvelope(before),events=sourceAttacks(a),after=Float32Array.from(before);
 let changes=0;
 for(const e of events){
  const target=Math.round(e.i*ratio),hit=peak(v,target-6,target+6),gainDb=db(e.x/Math.max(1e-9,hit.x));
  // Weak/missing or grossly mismatched outputs are not gain targets.
  if(gainDb<.3||gainDb>3||hit.x<.025)continue;
  const amount=Math.min(1.25,.8*gainDb),center=(hit.i+.5)*CELL,lo=Math.max(0,Math.round(center-6*SR/1000)),hi=Math.min(preparedFrames,Math.round(center+18*SR/1000));
  // The whole-source crop tapers are not rewritten by this mode.
  if(lo<.01*SR||hi>preparedFrames-.01*SR)continue;
  for(let j=lo;j<hi;j++){const t=j-center,w=t<0?Math.max(0,1+t/(6*SR/1000)):Math.max(0,1-t/(18*SR/1000)),g=10**(amount*w/20);after[j*2]=after[j*2]!*g;after[j*2+1]=after[j*2+1]!*g;}
  changes++;
 }
 const n=peakEnvelope(after),quarters:DrumSourceAttackGainQuarter[]=[];
 for(let i=0;i<4;i++){
  const selected=events.filter(e=>e.i*CELL>=sourceFrames*i/4&&e.i*CELL<sourceFrames*(i+1)/4);
  const score=(out:Float32Array)=>selected.map(e=>{const target=Math.round(e.i*ratio),x=peak(out,target-13,target+13);return {level:db(x.x/e.x),time:Math.abs(x.i-target)*CELL/SR*1000};});
  const a=score(v),b=score(n);quarters.push({n:selected.length,beforePeakP10:quantile(a.map(x=>x.level),.1),afterPeakP10:quantile(b.map(x=>x.level),.1),beforeTimingP90:quantile(a.map(x=>x.time),.9),afterTimingP90:quantile(b.map(x=>x.time),.9)});
 }
 return {pcm:after,evidence:{version:DRUM_SOURCE_ATTACK_GAIN_MODE,sourceFrames,preparedFrames,ratio,changes,quarters}};
}
export function drumSourceAttackGainAccepted(e:DrumSourceAttackGainEvidence|null|undefined):e is DrumSourceAttackGainEvidence{
 if(!e||e.version!==DRUM_SOURCE_ATTACK_GAIN_MODE||!drumSourceAttackGainEligible(e.ratio,0)||!Number.isSafeInteger(e.sourceFrames)||e.sourceFrames<45*SR||e.sourceFrames>360*SR||e.preparedFrames!==Math.round(e.sourceFrames*e.ratio)||!Number.isSafeInteger(e.changes)||e.changes<20||!Array.isArray(e.quarters)||e.quarters.length!==4)return false;
 if(e.quarters.some(q=>!Number.isSafeInteger(q.n)||q.n<12||![q.beforePeakP10,q.afterPeakP10,q.beforeTimingP90,q.afterTimingP90].every(x=>x!==null&&Number.isFinite(x))||q.beforeTimingP90!<0||q.afterTimingP90!<0||q.afterTimingP90!>Math.min(12,q.beforeTimingP90!+1e-6)||q.afterPeakP10!<q.beforePeakP10!||q.afterPeakP10!>1))return false;
 return e.changes<=e.quarters.reduce((n,q)=>n+q.n,0)&&e.quarters.filter(q=>q.afterPeakP10!-q.beforePeakP10!>=.6&&q.afterPeakP10!>=-3).length>=3;
}
