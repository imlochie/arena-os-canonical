import {timeStretch,timeStretchDrumAttacks} from "../elastic";
import {DRUM_SELECTIVE_HIGH_ATTACK_MODE,prepareSelectiveHighDrumAttacks} from "./drum-selective-high-attack-render";
import type {measureDrumBandClock} from "./drum-band-clock-evidence";
import {drumBandClockPreserved} from "./drum-band-clock-geometry";
export {DRUM_SELECTIVE_HIGH_ATTACK_MODE} from "./drum-selective-high-attack-render";
export const isDrumAttackRenderMode=(mode:unknown)=>mode===DRUM_ATTACK_RENDER_MODE||mode===DRUM_SELECTIVE_HIGH_ATTACK_MODE;
const SR=44100,CELL=88;
export const DRUM_ATTACK_RENDER_MODE="drum-attack-aligned-v1" as const;
export function drumAttackTransformEligible(ratio:number,pitch:number){return Number.isFinite(ratio)&&ratio>=.8&&ratio<=1.33&&ratio!==1&&pitch===0;}
type Attack={i:number;v:number};
export type DrumAttackQuarter={count:number;beforeTimingP90Ms:number;afterTimingP90Ms:number;beforePeakP10Db:number;afterPeakP10Db:number;beforeLost:number;afterLost:number;beforeOver:number;afterOver:number};
export type DrumAttackProof={version:typeof DRUM_ATTACK_RENDER_MODE|typeof DRUM_SELECTIVE_HIGH_ATTACK_MODE;sourceFrames:number;preparedFrames:number;ratio:number;quarters:DrumAttackQuarter[];activeWindows:number;quietWindows:number;activeLevelDeltaP90Db:number;stereoDeltaP90:number;quietViolations:number};
const quantile=(vs:number[],q:number)=>{const a=[...vs].sort((a,b)=>a-b);return a[Math.floor((a.length-1)*q)]??NaN;};
const db=(x:number)=>20*Math.log10(Math.max(1e-9,x));
function peakEnvelope(pcm:Float32Array){const env=new Float32Array(Math.floor(pcm.length/2/CELL));for(let i=0;i<env.length;i++){let peak=0;for(let j=i*CELL*2;j<(i+1)*CELL*2;j++)peak=Math.max(peak,Math.abs(pcm[j]!));env[i]=peak;}return env;}
function maxAt(e:Float32Array,a:number,b:number){let i=Math.max(0,a),v=0;for(let j=i;j<=Math.min(e.length-1,b);j++)if(e[j]!>v){v=e[j]!;i=j;}return {i,v};}
/** Independently select prominent isolated peaks on the input only. The
 * output comparison never drops a missing/weakened source event. */
function sourceAttacks(e:Float32Array){const result:Attack[]=[];for(let i=30;i<e.length-30;i++){const v=e[i]!;if(v<.036||v<1.03*e[i-1]!||v<e[i+1]!||maxAt(e,i-10,i+10).i!==i)continue;const prior=maxAt(e,i-9,i-3).v,runner=Math.max(maxAt(e,i-12,i-3).v,maxAt(e,i+3,i+12).v);if(v<1.8*prior||v<1.28*runner)continue;if(result.length&&i-result.at(-1)!.i<45){if(v>result.at(-1)!.v)result[result.length-1]={i,v};}else result.push({i,v});}return result;}
function levels(pcm:Float32Array,lo:number,hi:number){lo=Math.max(0,lo);hi=Math.min(pcm.length/2,hi);let l=0,r=0,c=0;for(let i=lo;i<hi;i++){const a=pcm[i*2]!,b=pcm[i*2+1]!;l+=a*a;r+=b*b;c+=a*b;}return {rms:Math.sqrt((l+r)/Math.max(2,2*(hi-lo))),stereo:c/Math.max(1e-12,Math.sqrt(l*r))};}
export function drumAttackProofAccepted(p:DrumAttackProof|null):p is DrumAttackProof{
 if(!p||!isDrumAttackRenderMode(p.version)||!drumAttackTransformEligible(p.ratio,0)||!Number.isSafeInteger(p.sourceFrames)||p.sourceFrames<SR*45||p.sourceFrames>SR*360||p.preparedFrames!==Math.round(p.sourceFrames*p.ratio)||!Array.isArray(p.quarters)||p.quarters.length!==4||!Number.isSafeInteger(p.activeWindows)||p.activeWindows<100||!Number.isSafeInteger(p.quietWindows)||p.quietWindows<0||!Number.isFinite(p.activeLevelDeltaP90Db)||p.activeLevelDeltaP90Db>1||p.activeLevelDeltaP90Db<0||!Number.isFinite(p.stereoDeltaP90)||p.stereoDeltaP90>.12||p.stereoDeltaP90<0||p.quietViolations!==0)return false;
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
 const before=timeStretch(source,ratio,SR),after=timeStretchDrumAttacks(source,ratio,SR);
 return measurePreparedDrumAttackComparison(source,ratio,before,after,DRUM_ATTACK_RENDER_MODE,bandGuard);
}
function measurePreparedDrumAttackComparison(source:Float32Array,ratio:number,before:Float32Array,after:Float32Array,version:DrumAttackProof["version"],bandGuard?:DrumPreparationBandGuard):DrumAttackProof|null{
 const sourceFrames=source.length/2;
 const env=peakEnvelope(source),events=sourceAttacks(env),quarterEvents=Array.from({length:4},(_,i)=>events.filter(x=>x.i*CELL>=sourceFrames*i/4&&x.i*CELL<sourceFrames*(i+1)/4));
 if(quarterEvents.some(x=>x.length<6))return null;
 const preparedFrames=Math.round(sourceFrames*ratio);
 if(before.length!==preparedFrames*2||after.length!==before.length||!before.every(Number.isFinite)||!after.every(Number.isFinite))return null;
 const eb=peakEnvelope(before),ea=peakEnvelope(after);
 const score=(quarter:Attack[],output:Float32Array)=>{let lost=0,over=0;const err:number[]=[],peak:number[]=[];for(const x of quarter){const target=Math.round(x.i*ratio),v=maxAt(output,target-13,target+13);err.push(Math.abs(v.i-target)*CELL*1000/SR);const p=db(v.v/x.v);peak.push(p);if(p<-6)lost++;if(p>4)over++;}return {time:quantile(err,.9),peak:quantile(peak,.1),lost,over};};
 const quarters=quarterEvents.map(q=>{const a=score(q,eb),b=score(q,ea);return {count:q.length,beforeTimingP90Ms:a.time,afterTimingP90Ms:b.time,beforePeakP10Db:a.peak,afterPeakP10Db:b.peak,beforeLost:a.lost,afterLost:b.lost,beforeOver:a.over,afterOver:b.over};});
 let quietWindows=0,quietViolations=0;const d:number[]=[],stereo:number[]=[];for(let i=4410;i+4410<sourceFrames-4410;i+=4410){const s=levels(source,i,i+4410),a=levels(before,Math.round(i*ratio),Math.round((i+4410)*ratio)),b=levels(after,Math.round(i*ratio),Math.round((i+4410)*ratio));if(s.rms<.005){quietWindows++;if(db(b.rms)>Math.max(-43,db(a.rms)+1.5))quietViolations++;}else if(s.rms>=.014&&a.rms>=.007){d.push(Math.abs(db(b.rms/a.rms)));stereo.push(Math.abs(b.stereo-a.stereo));}}
 const proof:DrumAttackProof={version,sourceFrames,preparedFrames,ratio,quarters,activeWindows:d.length,quietWindows,activeLevelDeltaP90Db:quantile(d,.9),stereoDeltaP90:quantile(stereo,.9),quietViolations};
 // Existing persisted v1 proof/renderer retain their original semantics.
 // Fresh candidate selection now checks weaker independent stereo bands.
 if(drumAttackProofAccepted(proof)&&bandGuard&&!bandGuard(source,before,after,ratio))return null;
 return proof;
}

import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
export type BoundDrumAttackProof=DrumAttackProof&{sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;selectivePatchCount?:number;bandClock?:ReturnType<typeof measureDrumBandClock>};
function plainSelectedDrum(plan:NativeRoleClockPlan){
 const dr=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 if(!dr||!v||plan.roles.length!==4||dr.native||dr.sourceId===plan.leadSourceId||!drumAttackTransformEligible(dr.durationRatio,dr.pitchSemitones)||plan.durationFrames!==v.preparedSourceFrames||!v.native||
  plan.nativeDeepBacking||plan.nativeDrumEntry||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeMeterAlias||plan.crossPulse||plan.nativeCoherentRhythm||plan.groupBalance||
  plan.roles.some(r=>r.role!=="drums"&&(!r.native||r.sourceId!==plan.leadSourceId||r.renderMode!==undefined))||
  !dr.passes.length||dr.passes[0]?.sourceOffsetFrame!==0||dr.passes[0]?.sourceDurationFrames!==dr.preparedSourceFrames)return null;
 return dr;
}
/** The new source-preserving renderer may also retain a longer single
 * donor drum performance over its unchanged original accompaniment. This
 * never broadens the existing v1 eligibility or permits non-unity faders. */
function selectiveSelectedDrum(plan:NativeRoleClockPlan){
 const d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 const g=plan.groupBalance;
 if(!d||!v||plan.roles.length!==4||d.native||!v.native||d.sourceId===plan.leadSourceId||!drumAttackTransformEligible(d.durationRatio,d.pitchSemitones)||
 d.entryFrame!==0||d.passes.length!==1||d.preparedOutputFrames!==plan.durationFrames||d.preparedSourceFrames<SR*45||d.preparedSourceFrames>SR*360||
 plan.nativeDeepBacking||plan.nativeDrumEntry||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeMeterAlias||plan.crossPulse||plan.nativeCoherentRhythm||plan.nativeVariableDrumProof||plan.nativeRepeatedDrumPocket||plan.nativeTripletDrumClock||plan.nativeStructuredRhythm||
 g&&(g.status!=="unchanged"||g.appliedDifferenceDb!==0||plan.roles.some(r=>g.volume[r.role]!==1)))return null;
 const pass=d.passes[0]!;
 if(pass.timelineStartFrame!==0||pass.sourceOffsetFrame!==0||pass.durationFrames!==d.preparedOutputFrames||pass.sourceDurationFrames!==d.preparedSourceFrames||d.warpPoints||d.quietPhraseRotation||d.restartGapFrames||d.drumQuietTailGapFrames)return null;
 const points=pass.tempoMap?.points;
 if(!points||points.length<2||Math.abs(points[0]!.sourceMs)>.03||Math.abs(points[0]!.outputMs)>.03||
 Math.abs(points.at(-1)!.sourceMs-d.preparedSourceFrames/44.1)>.05||Math.abs(points.at(-1)!.outputMs-d.preparedOutputFrames/44.1)>.05||
 points.some((x,i)=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||Math.abs(x.outputMs-x.sourceMs*d.durationRatio)>.05||
   i>0&&(x.sourceMs<=points[i-1]!.sourceMs||x.outputMs<=points[i-1]!.outputMs)))return null;
 // Every remaining role must be original and untouched. The singer is
 // complete once; the native bass/instruments share every source repeat.
 const native=plan.roles.filter(r=>r!==d),bass=native.find(r=>r.role==="bass"),other=native.find(r=>r.role==="other");
 if(!bass||!other||native.some(r=>!r.native||r.sourceId!==plan.leadSourceId||r.sourceChecksumSha256!==v.sourceChecksumSha256||r.durationRatio!==1||r.pitchSemitones!==0||r.renderMode!==undefined||r.warpPoints||r.quietPhraseRotation||r.entryFrame!==0||r.preparedSourceFrames!==v.preparedSourceFrames||r.preparedOutputFrames!==v.preparedSourceFrames||r.nativeBackingRestartGapFrames||r.nativeRepeatStartFrame))return null;
 const first=v.passes[0];if(v.passes.length!==1||!first||first.timelineStartFrame!==0||first.sourceOffsetFrame!==0||first.sourceDurationFrames!==v.preparedSourceFrames||first.durationFrames!==v.preparedSourceFrames||first.tempoMap!==null||plan.durationFrames<v.preparedSourceFrames)return null;
 if(JSON.stringify(bass.passes)!==JSON.stringify(other.passes))return null;
 let cursor=0;for(const p of bass.passes){const n=Math.min(v.preparedSourceFrames,plan.durationFrames-cursor);if(n<=0||p.timelineStartFrame!==cursor||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==n||p.durationFrames!==n||p.tempoMap!==null)return null;cursor+=n;}
 return cursor===plan.durationFrames?d:null;
}
function validSelectiveBandClock(value:unknown):boolean{
 if(!Array.isArray(value)||value.length!==2)return false;
 const bands=["low","low-mid","mid","high"];
 const count=(x:unknown)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
 const metric=(x:unknown)=>x===null||typeof x==="number"&&Number.isFinite(x)&&x>=0;
 for(const report of value){
  if(!report||!Array.isArray(report.bandRows)||report.bandRows.length!==4||!Array.isArray(report.rapidRows))return false;
  for(let i=0;i<4;i++){const b=report.bandRows[i];if(!b||b.band!==bands[i]||!Array.isArray(b.quarters)||b.quarters.length!==4)return false;
   for(const q of b.quarters){if(!q||![q.source,q.beforeMatched,q.afterMatched,q.lostPreviouslyMatched].every(count)||q.beforeMatched>q.source||q.afterMatched>q.source||q.lostPreviouslyMatched>q.beforeMatched||
    ![q.beforeTimingP90Ms,q.afterTimingP90Ms,q.beforeTextureP10,q.afterTextureP10,q.beforeBandLevelErrorP90Db,q.afterBandLevelErrorP90Db].every(metric))return false;}
  }
  for(const r of report.rapidRows){if(!r||![r.source,r.beforeMatched,r.afterMatched,r.lostPreviouslyMatched].every(count)||r.beforeMatched>r.source||r.afterMatched>r.source||r.lostPreviouslyMatched>r.beforeMatched||![r.startMs,r.endMs,r.beforeGapP90Ms,r.afterGapP90Ms].every(metric)||r.endMs<=r.startMs)return false;}
 }
 return drumBandClockPreserved(value as ReturnType<typeof measureDrumBandClock>);
}
export function validateNativeDrumAttackPlan(plan:NativeRoleClockPlan){
 const p=plan.nativeDrumAttackProof;
 const selective=p?.version===DRUM_SELECTIVE_HIGH_ATTACK_MODE;
 const dr=selective?selectiveSelectedDrum(plan):plainSelectedDrum(plan);
 return Boolean(dr&&p&&dr.renderMode===p.version&&drumAttackProofAccepted(p)&&p.sourceId===dr.sourceId&&p.sourceChecksumSha256===dr.sourceChecksumSha256&&p.stemChecksumSha256===dr.stemChecksumSha256&&p.sourceFrames===dr.preparedSourceFrames&&p.preparedFrames===dr.preparedOutputFrames&&p.ratio===dr.durationRatio&&
 (!selective||Number.isSafeInteger(p.selectivePatchCount)&&p.selectivePatchCount!>=24&&validSelectiveBandClock(p.bandClock)));
}
export function fitNativeSelectiveHighDrumAttack(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],bandMeasure:typeof measureDrumBandClock):NativeRoleClockPlan{
 const d=selectiveSelectedDrum(plan);if(!d||d.renderMode!==undefined||plan.nativeDrumAttackProof)return plan;
 const s=selected.find(x=>x.role==="drums"&&x.sourceId===d.sourceId);if(!s||s.sampleRate!==44100||s.sourceChecksumSha256!==d.sourceChecksumSha256||s.stemChecksumSha256!==d.stemChecksumSha256||s.pcm.length!==d.preparedSourceFrames*2)return plan;
 const before=timeStretch(s.pcm,d.durationRatio,SR),after=prepareSelectiveHighDrumAttacks(s.pcm,d.durationRatio,before);
 if(after.patches.length<24)return plan;
 const proof=measurePreparedDrumAttackComparison(s.pcm,d.durationRatio,before,after.pcm,DRUM_SELECTIVE_HIGH_ATTACK_MODE);
 if(!drumAttackProofAccepted(proof))return plan;
 const bandClock=bandMeasure(s.pcm,before,after.pcm,d.durationRatio);if(!drumBandClockPreserved(bandClock))return plan;
 const next:NativeRoleClockPlan={...plan,nativeDrumAttackProof:{...proof,sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,selectivePatchCount:after.patches.length,bandClock},roles:plan.roles.map(r=>r===d?{...r,renderMode:DRUM_SELECTIVE_HIGH_ATTACK_MODE}:r)};
 return validateNativeDrumAttackPlan(next)?next:plan;
}
export function fitNativeDrumAttackPreparation(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],bandGuard?:DrumPreparationBandGuard):NativeRoleClockPlan{
 const dr=plainSelectedDrum(plan);if(!bandGuard||!dr||dr.renderMode!==undefined||plan.nativeDrumAttackProof)return plan;
 const s=selected.find(x=>x.role==="drums"&&x.sourceId===dr.sourceId);if(!s||s.sampleRate!==44100||s.sourceChecksumSha256!==dr.sourceChecksumSha256||s.stemChecksumSha256!==dr.stemChecksumSha256||s.pcm.length!==dr.preparedSourceFrames*2)return plan;
 const proof=measureDrumAttackPreparation(s.pcm,dr.durationRatio,bandGuard);if(!drumAttackProofAccepted(proof))return plan;
 const next:NativeRoleClockPlan={...plan,nativeDrumAttackProof:{...proof,sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256},roles:plan.roles.map(r=>r===dr?{...r,renderMode:DRUM_ATTACK_RENDER_MODE}:r)};
 return validateNativeDrumAttackPlan(next)?next:plan;
}
