
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {cropPreparedRole,prepareWholeRoleSource} from "./local-tempo-map";
import {isQuietDrumTail,isAudibleRepeat,validDrumQuietTailPlacement,validateNativeDrumQuietTailGeometry,type DrumQuietTailLevel,type NativeDrumQuietTailProof} from "./native-drum-quiet-tail-geometry";
export function measureDrumTailLevel(pcm:Float32Array,a:number,b:number):DrumQuietTailLevel|null{
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>pcm.length/2||pcm.length%2)return null;
 let sum=0,peak=0,maxBlock=-Infinity;
 for(let at=a;at<b;at+=441){const end=Math.min(b,at+441);let e=0;for(let i=at*2;i<end*2;i++){const x=pcm[i]!;if(!Number.isFinite(x))return null;e+=x*x;peak=Math.max(peak,Math.abs(x));}sum+=e;maxBlock=Math.max(maxBlock,10*Math.log10(Math.max(1e-20,e/((end-at)*2))));}
 return {rmsDb:10*Math.log10(Math.max(1e-20,sum/((b-a)*2))),peakDb:20*Math.log10(Math.max(1e-10,peak)),maxBlockRmsDb:maxBlock};
}
const tail=(pcm:Float32Array)=>measureDrumTailLevel(pcm,pcm.length/2-44100,pcm.length/2);
function repeatLevel(r:NativeRolePlacement,prepared:Float32Array,gap:number,at:number){
 const repeat=cropPreparedRole(prepared,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:at,clipFrames:gap,pitchSemitones:r.pitchSemitones,taper:true},0,gap);
 return repeat?measureDrumTailLevel(repeat,0,gap):null;
}
export function verifyQuietDrumTailAudio(r:NativeRolePlacement,frames:number,prepared:Float32Array){
 if(!validDrumQuietTailPlacement(r,frames)||prepared.length!==r.preparedOutputFrames*2)return false;
 const gap=r.drumQuietTailGapFrames!,level=repeatLevel(r,prepared,gap,frames-gap);
 return !!level&&isAudibleRepeat(level);
}
/** Keep the entire first donor drum performance. An otherwise audible
 * sub-half-second repeat must not add an isolated final hit to a genuinely
 * quiet original ending. Exactly the selected lead source, native drum and
 * retained three lanes must all verify one full second of quietness. */
export function fitNativeDrumQuietTail(input:{plan:NativeRoleClockPlan;selected:readonly NativeRolePcm[];nativeDrums:NativeRolePcm;leadOriginal:{sourceId:string;checksum:string;pcm:Float32Array}}):NativeRoleClockPlan{
 const {plan,selected,nativeDrums,leadOriginal}=input,drum=plan.roles.find(r=>r.role==="drums"&&!r.native),last=drum?.passes.at(-1),first=drum?.passes[0],gap=last?.durationFrames;
 if(!drum||!last||!first||drum.passes.length!==2||typeof gap!=="number"||!Number.isSafeInteger(gap)||gap<5292||gap>22050||
    last.sourceOffsetFrame!==0||last.sourceDurationFrames!==Math.ceil(gap/drum.durationRatio)||last.timelineStartFrame!==first.timelineStartFrame+first.durationFrames||last.timelineStartFrame+gap!==plan.durationFrames||
    leadOriginal.sourceId!==plan.leadSourceId||nativeDrums.sourceId!==plan.leadSourceId||nativeDrums.role!=="drums"||nativeDrums.sourceChecksumSha256!==leadOriginal.checksum||
    nativeDrums.sampleRate!==44100||nativeDrums.pcm.length!==plan.durationFrames*2||leadOriginal.pcm.length!==plan.durationFrames*2)return plan;
 const nextRole={...drum,passes:[first],drumQuietTailGapFrames:gap};
 if(!validDrumQuietTailPlacement(nextRole,plan.durationFrames))return plan;
 const raw=tail(leadOriginal.pcm),native=tail(nativeDrums.pcm);
 if(!raw||!native||!isQuietDrumTail(raw)||!isQuietDrumTail(native))return plan;
 const retained:NativeDrumQuietTailProof["retained"]=[];
 for(const role of ["vocals","bass","other"] as const){
  const r=plan.roles.find(x=>x.role===role),matches=selected.filter(x=>x.role===role&&x.sourceId===plan.leadSourceId);
  if(!r||!r.native||matches.length!==1)return plan;const s=matches[0]!;
  if(s.sourceChecksumSha256!==leadOriginal.checksum||s.stemChecksumSha256!==r.stemChecksumSha256||s.sampleRate!==44100||s.pcm.length!==plan.durationFrames*2)return plan;
  const level=tail(s.pcm);if(!level||!isQuietDrumTail(level))return plan;retained.push({role,stemChecksumSha256:s.stemChecksumSha256,level});
 }
 const selectedDonor=selected.filter(s=>s.role==="drums"&&s.sourceId===drum.sourceId);
 if(selectedDonor.length!==1)return plan;const s=selectedDonor[0]!;
 if(s.sourceChecksumSha256!==drum.sourceChecksumSha256||s.stemChecksumSha256!==drum.stemChecksumSha256||s.sampleRate!==44100||s.pcm.length!==drum.preparedSourceFrames*2)return plan;
 const prepared=prepareWholeRoleSource(s.pcm,drum.durationRatio,0),repeat=repeatLevel(drum,prepared,gap,last.timelineStartFrame);
 if(!repeat||!isAudibleRepeat(repeat)||repeat.rmsDb-native.rmsDb<12||repeat.rmsDb-raw.rmsDb<12)return plan;
 const next={...plan,roles:plan.roles.map(r=>r===drum?nextRole:r),nativeDrumQuietTail:{gapFrames:gap,leadSourceChecksumSha256:leadOriginal.checksum,leadDrumChecksumSha256:nativeDrums.stemChecksumSha256,donorStemChecksumSha256:s.stemChecksumSha256,rawTail:raw,originalDrumTail:native,retained,removedRepeat:repeat}};
 return validateNativeDrumQuietTailGeometry(next)&&verifyQuietDrumTailAudio(nextRole,plan.durationFrames,prepared)?next:plan;
}
export function verifyRetainedDrumTailSource(r:NativeRolePlacement,s:NativeRolePcm){
 return !!r.native&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.pcm.length===r.preparedSourceFrames*2&&isQuietDrumTail(tail(s.pcm)!);
}
