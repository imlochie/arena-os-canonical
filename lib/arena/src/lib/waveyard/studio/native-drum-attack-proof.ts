import {timeStretch,timeStretchDrumAttacks} from "../elastic";
const SR=44100,CELL=88;
export const DRUM_ATTACK_RENDER_MODE="drum-attack-aligned-v1" as const;
export function drumAttackTransformEligible(ratio:number,pitch:number){return Number.isFinite(ratio)&&ratio>=.8&&ratio<=1.33&&ratio!==1&&pitch===0;}
type Attack={i:number;v:number};
export type DrumAttackQuarter={count:number;beforeTimingP90Ms:number;afterTimingP90Ms:number;beforePeakP10Db:number;afterPeakP10Db:number;beforeLost:number;afterLost:number;beforeOver:number;afterOver:number};
export type DrumAttackProof={version:typeof DRUM_ATTACK_RENDER_MODE;sourceFrames:number;preparedFrames:number;ratio:number;quarters:DrumAttackQuarter[];activeWindows:number;quietWindows:number;activeLevelDeltaP90Db:number;stereoDeltaP90:number;quietViolations:number};
const quantile=(vs:number[],q:number)=>{const a=[...vs].sort((a,b)=>a-b);return a[Math.floor((a.length-1)*q)]??NaN;};
const db=(x:number)=>20*Math.log10(Math.max(1e-9,x));
function peakEnvelope(pcm:Float32Array){const env=new Float32Array(Math.floor(pcm.length/2/CELL));for(let i=0;i<env.length;i++){let peak=0;for(let j=i*CELL*2;j<(i+1)*CELL*2;j++)peak=Math.max(peak,Math.abs(pcm[j]!));env[i]=peak;}return env;}
function maxAt(e:Float32Array,a:number,b:number){let i=Math.max(0,a),v=0;for(let j=i;j<=Math.min(e.length-1,b);j++)if(e[j]!>v){v=e[j]!;i=j;}return {i,v};}
/** Independently select prominent isolated peaks on the input only. The
 * output comparison never drops a missing/weakened source event. */
function sourceAttacks(e:Float32Array){const result:Attack[]=[];for(let i=30;i<e.length-30;i++){const v=e[i]!;if(v<.036||v<1.03*e[i-1]!||v<e[i+1]!||maxAt(e,i-10,i+10).i!==i)continue;const prior=maxAt(e,i-9,i-3).v,runner=Math.max(maxAt(e,i-12,i-3).v,maxAt(e,i+3,i+12).v);if(v<1.8*prior||v<1.28*runner)continue;if(result.length&&i-result.at(-1)!.i<45){if(v>result.at(-1)!.v)result[result.length-1]={i,v};}else result.push({i,v});}return result;}
function levels(pcm:Float32Array,lo:number,hi:number){lo=Math.max(0,lo);hi=Math.min(pcm.length/2,hi);let l=0,r=0,c=0;for(let i=lo;i<hi;i++){const a=pcm[i*2]!,b=pcm[i*2+1]!;l+=a*a;r+=b*b;c+=a*b;}return {rms:Math.sqrt((l+r)/Math.max(2,2*(hi-lo))),stereo:c/Math.max(1e-12,Math.sqrt(l*r))};}
export function drumAttackProofAccepted(p:DrumAttackProof|null):p is DrumAttackProof{
 if(!p||p.version!==DRUM_ATTACK_RENDER_MODE||!drumAttackTransformEligible(p.ratio,0)||!Number.isSafeInteger(p.sourceFrames)||p.sourceFrames<SR*45||p.sourceFrames>SR*360||p.preparedFrames!==Math.round(p.sourceFrames*p.ratio)||!Array.isArray(p.quarters)||p.quarters.length!==4||!Number.isSafeInteger(p.activeWindows)||p.activeWindows<100||!Number.isSafeInteger(p.quietWindows)||p.quietWindows<0||!Number.isFinite(p.activeLevelDeltaP90Db)||p.activeLevelDeltaP90Db>1||p.activeLevelDeltaP90Db<0||!Number.isFinite(p.stereoDeltaP90)||p.stereoDeltaP90>.12||p.stereoDeltaP90<0||p.quietViolations!==0)return false;
 if(!p.quarters.every(q=>Number.isSafeInteger(q.count)&&q.count>=6&&[q.beforeTimingP90Ms,q.afterTimingP90Ms,q.beforePeakP10Db,q.afterPeakP10Db].every(Number.isFinite)&&q.beforeTimingP90Ms>=0&&q.afterTimingP90Ms>=0&&q.afterTimingP90Ms<=Math.min(12,q.beforeTimingP90Ms+2.1)&&q.afterPeakP10Db>=Math.max(-3,q.beforePeakP10Db-.35)&&[q.beforeLost,q.afterLost,q.beforeOver,q.afterOver].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=q.count)&&q.afterLost<=q.beforeLost&&q.afterOver<=q.beforeOver))return false;
 return p.quarters.filter(q=>q.beforeTimingP90Ms-q.afterTimingP90Ms>=1.9||q.afterPeakP10Db-q.beforePeakP10Db>=.6).length>=3;
}
/** A conservative whole-source screen for the explicitly selected drum
 * role. Does not decide placement, tempo, harmony or listener preference. */
export type DrumPreparationBandGuard=(source:Float32Array,before:Float32Array,after:Float32Array,ratio:number)=>boolean;
export function measureDrumAttackPreparation(source:Float32Array,ratio:number,bandGuard?:DrumPreparationBandGuard):DrumAttackProof|null{
 const sourceFrames=source.length/2;
 if(!drumAttackTransformEligible(ratio,0)||!Number.isSafeInteger(sourceFrames)||sourceFrames<SR*45||sourceFrames>SR*360||!source.every(Number.isFinite))return null;
 const env=peakEnvelope(source),events=sourceAttacks(env),quarterEvents=Array.from({length:4},(_,i)=>events.filter(x=>x.i*CELL>=sourceFrames*i/4&&x.i*CELL<sourceFrames*(i+1)/4));
 if(quarterEvents.some(x=>x.length<6))return null;
 const before=timeStretch(source,ratio,SR),after=timeStretchDrumAttacks(source,ratio,SR),preparedFrames=Math.round(sourceFrames*ratio);
 if(before.length!==preparedFrames*2||after.length!==before.length||!before.every(Number.isFinite)||!after.every(Number.isFinite))return null;
 const eb=peakEnvelope(before),ea=peakEnvelope(after);
 const score=(quarter:Attack[],output:Float32Array)=>{let lost=0,over=0;const err:number[]=[],peak:number[]=[];for(const x of quarter){const target=Math.round(x.i*ratio),v=maxAt(output,target-13,target+13);err.push(Math.abs(v.i-target)*CELL*1000/SR);const p=db(v.v/x.v);peak.push(p);if(p<-6)lost++;if(p>4)over++;}return {time:quantile(err,.9),peak:quantile(peak,.1),lost,over};};
 const quarters=quarterEvents.map(q=>{const a=score(q,eb),b=score(q,ea);return {count:q.length,beforeTimingP90Ms:a.time,afterTimingP90Ms:b.time,beforePeakP10Db:a.peak,afterPeakP10Db:b.peak,beforeLost:a.lost,afterLost:b.lost,beforeOver:a.over,afterOver:b.over};});
 let quietWindows=0,quietViolations=0;const d:number[]=[],stereo:number[]=[];for(let i=4410;i+4410<sourceFrames-4410;i+=4410){const s=levels(source,i,i+4410),a=levels(before,Math.round(i*ratio),Math.round((i+4410)*ratio)),b=levels(after,Math.round(i*ratio),Math.round((i+4410)*ratio));if(s.rms<.005){quietWindows++;if(db(b.rms)>Math.max(-43,db(a.rms)+1.5))quietViolations++;}else if(s.rms>=.014&&a.rms>=.007){d.push(Math.abs(db(b.rms/a.rms)));stereo.push(Math.abs(b.stereo-a.stereo));}}
 const proof:DrumAttackProof={version:DRUM_ATTACK_RENDER_MODE,sourceFrames,preparedFrames,ratio,quarters,activeWindows:d.length,quietWindows,activeLevelDeltaP90Db:quantile(d,.9),stereoDeltaP90:quantile(stereo,.9),quietViolations};
 // Existing persisted v1 proof/renderer retain their original semantics.
 // Fresh candidate selection now checks weaker independent stereo bands.
 if(drumAttackProofAccepted(proof)&&bandGuard&&!bandGuard(source,before,after,ratio))return null;
 return proof;
}

import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
export type BoundDrumAttackProof=DrumAttackProof&{sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string};
function plainSelectedDrum(plan:NativeRoleClockPlan){
 const dr=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 if(!dr||!v||plan.roles.length!==4||dr.native||dr.sourceId===plan.leadSourceId||!drumAttackTransformEligible(dr.durationRatio,dr.pitchSemitones)||plan.durationFrames!==v.preparedSourceFrames||!v.native||
  plan.nativeDeepBacking||plan.nativeDrumEntry||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeMeterAlias||plan.crossPulse||plan.nativeCoherentRhythm||plan.groupBalance||
  plan.roles.some(r=>r.role!=="drums"&&(!r.native||r.sourceId!==plan.leadSourceId||r.renderMode!==undefined))||
  !dr.passes.length||dr.passes[0]?.sourceOffsetFrame!==0||dr.passes[0]?.sourceDurationFrames!==dr.preparedSourceFrames)return null;
 return dr;
}
export function validateNativeDrumAttackPlan(plan:NativeRoleClockPlan){
 const dr=plainSelectedDrum(plan),p=plan.nativeDrumAttackProof;
 return Boolean(dr&&p&&dr.renderMode===DRUM_ATTACK_RENDER_MODE&&drumAttackProofAccepted(p)&&p.sourceId===dr.sourceId&&p.sourceChecksumSha256===dr.sourceChecksumSha256&&p.stemChecksumSha256===dr.stemChecksumSha256&&p.sourceFrames===dr.preparedSourceFrames&&p.preparedFrames===dr.preparedOutputFrames&&p.ratio===dr.durationRatio);
}
export function fitNativeDrumAttackPreparation(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],bandGuard?:DrumPreparationBandGuard):NativeRoleClockPlan{
 const dr=plainSelectedDrum(plan);if(!bandGuard||!dr||dr.renderMode!==undefined||plan.nativeDrumAttackProof)return plan;
 const s=selected.find(x=>x.role==="drums"&&x.sourceId===dr.sourceId);if(!s||s.sampleRate!==44100||s.sourceChecksumSha256!==dr.sourceChecksumSha256||s.stemChecksumSha256!==dr.stemChecksumSha256||s.pcm.length!==dr.preparedSourceFrames*2)return plan;
 const proof=measureDrumAttackPreparation(s.pcm,dr.durationRatio,bandGuard);if(!drumAttackProofAccepted(proof))return plan;
 const next:NativeRoleClockPlan={...plan,nativeDrumAttackProof:{...proof,sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256},roles:plan.roles.map(r=>r===dr?{...r,renderMode:DRUM_ATTACK_RENDER_MODE}:r)};
 return validateNativeDrumAttackPlan(next)?next:plan;
}
