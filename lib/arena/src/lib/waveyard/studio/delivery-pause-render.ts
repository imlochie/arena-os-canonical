import {prepareMashupVocalSegment,type MashupSegment} from "./mashup";
import {measureDeliveryPauseTone} from "./delivery-pause-tone";
import {completeInstantVocalTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange} from "./local-tempo-map";
import type {PhrasePauseEdit} from "./phrase-pause";
import {measurePreparedVocalTiming,type VocalTimingKnot} from "./native-vocal-source-timing";
import {measureVocalQuietGaps,comparePreparedVocalGaps} from "./native-vocal-pause-proof";
import {verifiedStereoVocalCut,verifyRenderedDeliveryPausePhase,type DeliveryPauseClocks,type DeliveryPausePhaseProof} from "./delivery-pause-phase";
const round=(ms:number)=>Math.round(ms*44.1);
const ms=(f:number)=>f/44.1;
function knots(s:MashupSegment,sourceFrames:number,outputFrames:number):VocalTimingKnot[]|null{
 const points=s.localTempoMap?.points;if(!points||points.length<2)return null;
 const k=points.map(p=>({sourceFrame:round(p.sourceMs),outputFrame:round(p.outputMs)}));
 if(Math.abs(k.at(-1)!.sourceFrame-sourceFrames)>45||Math.abs(k.at(-1)!.outputFrame-outputFrames)>45)return null;
 k[k.length-1]={sourceFrame:sourceFrames,outputFrame:outputFrames};
 return k.every((p,i)=>!i||p.sourceFrame>k[i-1]!.sourceFrame&&p.outputFrame>k[i-1]!.outputFrame)?k:null;
}
function at(ks:VocalTimingKnot[],frame:number){
 const i=ks.findIndex(k=>k.sourceFrame>=frame);if(i<=0)return i===0?ks[0]!.outputFrame:NaN;
 const a=ks[i-1]!,b=ks[i]!;return Math.round(a.outputFrame+(frame-a.sourceFrame)*(b.outputFrame-a.outputFrame)/(b.sourceFrame-a.sourceFrame));
}
/** Fresh, independently rendered audition. No other roles are touched.
 * Only bounded untransposed vocal fits are eligible for this automatic edit.
 * Render using exactly the same segment preparation as production playback,
 * and test the corresponding source events and real acoustic rest geometry. */
export function measureDeliveryPauseRender(input:{
 source:Float32Array;baseline:MashupSegment;edit:PhrasePauseEdit;ratio:number;
 clocks:DeliveryPauseClocks;phaseProof:DeliveryPausePhaseProof;
}){
 const {source,baseline,edit,ratio,clocks,phaseProof}=input;
 const [a,b]=edit.segments,S=source.length/2,cut=round(edit.sourceCutMs);
 // Bound extra planning work and reject independently edited source spans.
 if(!Number.isSafeInteger(S)||S<44100*45||S>44100*300||baseline.vocalsFromMs!==0||
 Math.abs(round(baseline.vocalsToMs)-S)>44||a.vocalsFromMs!==0||a.vocalsToMs!==b.vocalsFromMs||b.vocalsToMs!==baseline.vocalsToMs||
 a.mashupStartMs!==baseline.mashupStartMs||b.mashupEndMs!==baseline.mashupEndMs+edit.addedPauseMs||
 b.mashupStartMs-a.mashupEndMs!==edit.addedPauseMs||edit.addedPauseMs!==phaseProof.extraMs||
 !Number.isFinite(ratio)||ratio<.75||ratio>1.33||!verifiedStereoVocalCut(source,edit.sourceCutMs))return null;
 const old=prepareMashupVocalSegment(source,baseline,44100,ratio,0);
 const left=prepareMashupVocalSegment(source,a,44100,ratio,0),right=prepareMashupVocalSegment(source,b,44100,ratio,0);
 const start=round(a.mashupStartMs),leftEnd=round(a.mashupEndMs)-start,rightStart=round(b.mashupStartMs)-start,end=round(b.mashupEndMs)-start;
 if(Math.abs(old.length/2-(round(baseline.mashupEndMs)-start))>44||Math.abs(left.length/2-leftEnd)>44||Math.abs(right.length/2-(end-rightStart))>44)return null;
 // Verify the exact persisted Studio and WAV worker renderer for both clips.
 // An interpolated map endpoint or different source slice cannot silently
 // turn an accepted musical decision into a different saved arrangement.
 const savedClipRmsErrorSampleLevels:number[]=[];
 for(const [seg,prepared] of [[a,left],[b,right]] as const){
   const span=seg.vocalsToMs-seg.vocalsFromMs,duration=seg.mashupEndMs-seg.mashupStartMs;
   const map=completeInstantVocalTempoMap(baseline.vocalsToMs-seg.vocalsFromMs,span,duration,ratio,seg.localTempoMap);
   if(!map)return null;
   const window=makeLocalTempoMapWindow(map,44100,0,map.points.at(-1)!.outputMs,0);if(!window)return null;
   const offset=round(seg.vocalsFromMs);
   const saved=renderLocalTempoMapRange(source.subarray((offset+window.inputStartFrame)*2,(offset+window.inputEndFrame)*2),44100,window,0);
   if(!saved||saved.length!==prepared.length)return null;
   // Compare the exact overlap that the clip actually plays, with a tiny
   // tolerance for float arithmetic. A re-preparation is not a new take.
   let error=0,count=Math.min(saved.length,prepared.length);
   for(let j=0;j<count;j++){const d=saved[j]!-prepared[j]!;error+=d*d;}
   if(!count||Math.sqrt(error/count)>1/32768)return null;
   savedClipRmsErrorSampleLevels.push(Math.sqrt(error/count)*32768);
 }
 const next=new Float32Array(end*2);next.set(left.subarray(0,leftEnd*2));next.set(right.subarray(0,(end-rightStart)*2),rightStart*2);
 // The join must really stay quiet after independent WSOLA preparation.
 const seam=(leftEnd+rightStart)/2;
 if(!verifiedStereoVocalCut(next,ms(seam)))return null;
 const oldMap=knots(baseline,S,old.length/2),leftMap=knots(a,cut,leftEnd),rightMap=knots(b,S-cut,end-rightStart);
 if(!oldMap||!leftMap||!rightMap)return null;
 // Make the duration insertion a monotone mapping only *inside* the
 // independently quiet 100ms source area. Outside it the exact split
 // render maps apply, including all original anchors.
 const edge=round(50),pa=cut-edge,pb=cut+edge;
 const nextMap=[...leftMap.filter(k=>k.sourceFrame<pa),{sourceFrame:pa,outputFrame:at(leftMap,pa)},
   {sourceFrame:pb,outputFrame:rightStart+at(rightMap,edge)},
   ...rightMap.filter(k=>k.sourceFrame>edge).map(k=>({sourceFrame:k.sourceFrame+cut,outputFrame:k.outputFrame+rightStart}))];
 const before=measurePreparedVocalTiming(source,old,44100,oldMap),after=measurePreparedVocalTiming(source,next,44100,nextMap);
 if(!before||!after||before.sourceEvents!==after.sourceEvents)return null;
 const matches=new Map(after.rows.map(r=>[r.sourceFrame,r]));
 if(before.rows.some(p=>{
   const q=matches.get(p.sourceFrame);
   if(!q||p.kind!==q.kind)return true;
   // Do not trade a formerly verified articulation for a newly matched one.
   return p.status==="matched"&&(q.status!=="matched"||p.lagMs===null||q.lagMs===null||
     Math.abs(q.lagMs)>Math.max(25,Math.abs(p.lagMs)+5));
 }))return null;
 if(after.quarters.some((q,i)=>{const p=before.quarters[i]!;return q.sourceEvents<10||q.matched<.8*q.sourceEvents||q.matched<p.matched||
 q.absoluteLagP90Ms===null||p.absoluteLagP90Ms===null||q.absoluteLagP90Ms>Math.max(20,p.absoluteLagP90Ms+5)||q.largeLagEvents>p.largeLagEvents;}))return null;
 const actualPhase=verifyRenderedDeliveryPausePhase({clocks,proof:phaseProof,cutMs:edit.sourceCutMs,sourceEndMs:baseline.vocalsToMs,timelineStartMs:baseline.mashupStartMs,baseline:before.rows,candidate:after.rows,sampleRate:44100});
 if(!actualPhase)return null;
 const sourceGaps=measureVocalQuietGaps(source,44100);if(!sourceGaps)return null;
 const oldGaps=measureVocalQuietGaps(old,44100,sourceGaps.thresholdDb),newGaps=measureVocalQuietGaps(next,44100,sourceGaps.thresholdDb);
 const gapMap=(ks:VocalTimingKnot[])=>ks.map(k=>({sourceMs:ms(k.sourceFrame),outputMs:ms(k.outputFrame)}));
 const x=oldGaps&&comparePreparedVocalGaps(sourceGaps,oldGaps,gapMap(oldMap)),y=newGaps&&comparePreparedVocalGaps(sourceGaps,newGaps,gapMap(nextMap));
 if(!x||!y||x.measured!==y.measured||y.preserved<x.preserved||
 x.rows.some(p=>p.status==="preserved"&&!y.rows.some(q=>q.sourceStartMs===p.sourceStartMs&&q.sourceEndMs===p.sourceEndMs&&q.status==="preserved")))return null;
 const gap=y.rows.find(r=>r.sourceStartMs<edit.sourceCutMs&&r.sourceEndMs>edit.sourceCutMs);
 const originalGap=x.rows.find(r=>r.sourceStartMs<edit.sourceCutMs&&r.sourceEndMs>edit.sourceCutMs);
 if(!gap||gap.status!=="preserved"||!originalGap||originalGap.status!=="preserved")return null;
 const originalGapMs=originalGap.actualEndMs!-originalGap.actualStartMs!;
 const actualGapMs=gap.actualEndMs!-gap.actualStartMs!;
 if(actualGapMs<=originalGapMs||Math.abs(actualGapMs-originalGapMs-edit.addedPauseMs)>30)return null;
 const tone=measureDeliveryPauseTone(source,old,next,oldMap,nextMap);if(!tone)return null;
 return {tone,sourceEvents:before.sourceEvents,baselineTiming:before.quarters,candidateTiming:after.quarters,actualPhase,sourceGaps:y.measured,beforePreservedGaps:x.preserved,afterPreservedGaps:y.preserved,
  originalGapMs,actualGapMs,savedClipRmsErrorSampleLevels,sourceFrames:S,preparedFrames:next.length/2};
}
export type DeliveryPauseRenderProof=NonNullable<ReturnType<typeof measureDeliveryPauseRender>>;
