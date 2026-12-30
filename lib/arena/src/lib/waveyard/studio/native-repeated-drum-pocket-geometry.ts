import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {InstrumentTransferSummary} from "./native-instrument-rate";
export type RepeatedDrumWitness={sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;selectedBpm:number;rawDoubleBpm:number;drumDoubleBpm:number;rawBands:number[];drumBands:number[]};
export type RepeatedDrumPhase={train:number;heldout:number;trainWindows:number;heldoutWindows:number};
export type RepeatedDrumPocketProof={version:"repeated-drum-pocket-v1";lead:RepeatedDrumWitness;donor:RepeatedDrumWitness;previousRatio:number;ratio:number;entryFrame:number;gapFrames:number;transfer:InstrumentTransferSummary;
 sourceFirst:RepeatedDrumPhase;sourceRepeat:RepeatedDrumPhase;beforeFirst:RepeatedDrumPhase;beforeRepeat:RepeatedDrumPhase;afterFirst:RepeatedDrumPhase;afterRepeat:RepeatedDrumPhase};
const finite=(x:number)=>Number.isFinite(x);
const sha=(x:string)=>/^[a-f0-9]{64}$/.test(x);
export function validRepeatedDrumWitness(w:RepeatedDrumWitness){
 return w&&!!w.sourceId&&sha(w.sourceChecksumSha256)&&sha(w.drumChecksumSha256)&&Number.isSafeInteger(w.frames)&&w.frames>=45*44100&&w.frames<=360*44100&&
 finite(w.selectedBpm)&&w.selectedBpm>=60&&w.selectedBpm<=180&&[w.rawDoubleBpm,w.drumDoubleBpm].every(b=>finite(b)&&Math.abs(b/(2*w.selectedBpm)-1)<=.02)&&Math.abs(w.rawDoubleBpm-w.drumDoubleBpm)<=.12&&
 Array.isArray(w.rawBands)&&w.rawBands.length>=2&&w.rawBands.length<=3&&Array.isArray(w.drumBands)&&w.drumBands.length>=1&&w.drumBands.length<=3&&[...w.rawBands,...w.drumBands].every(b=>finite(b)&&Math.abs(b-w.drumDoubleBpm)<=.12);
}
export function repeatedDrumPlacement(r:NativeRolePlacement,frames:number,ratio:number,entry:number,gap:number):NativeRolePlacement|null{
 const whole=Math.round(r.preparedSourceFrames*ratio),second=entry+whole+gap,remaining=frames-second;
 if(!finite(ratio)||ratio<.75||ratio>1.33||!Number.isSafeInteger(entry)||entry<0||!Number.isSafeInteger(gap)||gap<0||gap>17640||remaining<=0||remaining>whole)return null;
 const n=Math.min(r.preparedSourceFrames,Math.ceil(remaining/ratio));
 const a=donorClipTempoMap(r.preparedSourceFrames/44.1,whole/44.1,ratio),b=donorClipTempoMap(n/44.1,remaining/44.1,ratio);if(!a||!b)return null;
 return {...r,durationRatio:ratio,preparedOutputFrames:whole,entryFrame:entry,...(gap?{restartGapFrames:gap}:{restartGapFrames:undefined}),passes:[
 {timelineStartFrame:entry,durationFrames:whole,sourceOffsetFrame:0,sourceDurationFrames:r.preparedSourceFrames,tempoMap:a},
 {timelineStartFrame:second,durationFrames:remaining,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:b}]};
}
export function repeatedDrumScope(plan:NativeRoleClockPlan){
 const drum=plan.roles.find(r=>r.role==="drums");
 if(!drum||drum.native||drum.sourceId===plan.leadSourceId||drum.pitchSemitones!==0||drum.passes.length!==2||drum.renderMode||drum.warpPoints||drum.quietPhraseRotation||
 plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||plan.roles.some(r=>r!==drum&&(!r.native||r.sourceId!==plan.leadSourceId||r.entryFrame!==0||r.durationRatio!==1||r.pitchSemitones!==0||r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||r.passes.length!==1||r.passes[0]?.timelineStartFrame!==0||r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.durationFrames!==plan.durationFrames||r.passes[0]?.sourceDurationFrames!==plan.durationFrames||r.passes[0]?.tempoMap!==null))||
 plan.nativeDeepBacking||plan.crossPulse||plan.nativeDrumEntry||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeTripletDrumClock||plan.nativeVariableDrumProof||plan.nativeDrumAttackProof||plan.nativeDrumQuietTail||plan.nativeMeterAlias||
 drum.passes[0]?.sourceDurationFrames!==drum.preparedSourceFrames||drum.passes[0]?.durationFrames!==drum.preparedOutputFrames||drum.preparedSourceFrames<45*44100||drum.preparedSourceFrames>360*44100||plan.durationFrames>360*44100)return null;
 return drum;
}
const phase=(p:RepeatedDrumPhase,repeat:boolean)=>!!p&&[p.train,p.heldout].every(v=>finite(v)&&v>=-1&&v<=1)&&Number.isInteger(p.trainWindows)&&Number.isInteger(p.heldoutWindows)&&p.trainWindows>=(repeat?3:8)&&p.heldoutWindows>=(repeat?3:8);
export function repeatedDrumPhaseImproved(before:RepeatedDrumPhase,source:RepeatedDrumPhase,after:RepeatedDrumPhase,repeat:boolean){
 return phase(before,repeat)&&phase(source,repeat)&&phase(after,repeat)&&before.trainWindows===after.trainWindows&&before.heldoutWindows===after.heldoutWindows&&
 source.train>=.25&&source.heldout>=.20&&after.train>=.25&&after.heldout>=.20&&after.train>=before.train+.15&&after.heldout>=before.heldout+.15;
}
export function repeatedDrumTransferAccepted(t:InstrumentTransferSummary){
 return !!t&&Number.isInteger(t.matched)&&t.matched>=12&&Number.isInteger(t.heldout)&&t.heldout>=6&&
 [t.beforeMedianMs,t.afterMedianMs,t.beforeP90Ms,t.afterP90Ms].every(x=>finite(x)&&x>=0&&x<=500)&&t.beforeMedianMs>=20&&t.beforeP90Ms>=40&&t.afterMedianMs<=15&&t.afterMedianMs<=t.beforeMedianMs*.5&&t.afterP90Ms<=30&&t.afterP90Ms<=t.beforeP90Ms*.5&&
 [t.beforeCorrelation,t.afterCorrelation].every(x=>finite(x)&&x>=.2&&x<=1+1e-8)&&t.afterCorrelation>=t.beforeCorrelation-.05;
}
export function repeatedDrumQuietEdges(pcm:Float32Array){
 if(pcm.length<17640)return false;
 for(const start of [0,pcm.length-8820]){let energy=0,peak=0;for(let i=start;i<start+8820;i++){const x=pcm[i]!;if(!finite(x))return false;energy+=x*x;peak=Math.max(peak,Math.abs(x));}
 if(Math.sqrt(energy/8820)>10**(-45/20)||peak>10**(-35/20))return false;}
 return true;
}
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
export function validateNativeRepeatedDrumPocket(plan:NativeRoleClockPlan):boolean{
 // Other established render modes may use a different independently verified
 // geometry. This marker is specifically for a constant prepared donor.
 const p=(plan as NativeRoleClockPlan&{nativeRepeatedDrumPocket?:RepeatedDrumPocketProof}).nativeRepeatedDrumPocket;
 if(!p)return !plan.roles.some(r=>r.role==="drums"&&!r.native&&r.restartGapFrames&&!r.renderMode);
 const d=repeatedDrumScope(plan);
 if(!d||p.version!=="repeated-drum-pocket-v1"||!validRepeatedDrumWitness(p.lead)||!validRepeatedDrumWitness(p.donor)||
 p.lead.sourceId!==plan.leadSourceId||p.lead.sourceChecksumSha256!==plan.roles.find(r=>r.native)!.sourceChecksumSha256||p.lead.frames!==plan.durationFrames||
 p.donor.sourceId!==d.sourceId||p.donor.sourceChecksumSha256!==d.sourceChecksumSha256||p.donor.drumChecksumSha256!==d.stemChecksumSha256||p.donor.frames!==d.preparedSourceFrames||
 Math.abs(p.lead.selectedBpm/plan.masterBpm-1)>.02||Math.abs(p.donor.selectedBpm/(plan.masterBpm*p.previousRatio)-1)>.02||
 !finite(p.previousRatio)||p.previousRatio<.75||p.previousRatio>1.33||p.ratio!==p.donor.drumDoubleBpm/p.lead.drumDoubleBpm||p.ratio!==d.durationRatio||
 Math.abs(p.ratio/p.previousRatio-1)>.005||Math.abs(p.ratio-p.previousRatio)*d.preparedSourceFrames/44.1<60||Math.abs(p.ratio-p.previousRatio)*d.preparedSourceFrames/44.1>1500||
 p.entryFrame!==d.entryFrame||p.gapFrames!==(d.restartGapFrames??0)||p.entryFrame+p.gapFrames>Math.ceil(120000/p.lead.drumDoubleBpm*44.1)||
 !repeatedDrumTransferAccepted(p.transfer)||!repeatedDrumPhaseImproved(p.beforeFirst,p.sourceFirst,p.afterFirst,false)||!repeatedDrumPhaseImproved(p.beforeRepeat,p.sourceRepeat,p.afterRepeat,true))return false;
 const expected=repeatedDrumPlacement(d,plan.durationFrames,p.ratio,p.entryFrame,p.gapFrames);
 return !!expected&&expected.preparedOutputFrames===d.preparedOutputFrames&&JSON.stringify(canonical(expected.passes))===JSON.stringify(canonical(d.passes));
}
