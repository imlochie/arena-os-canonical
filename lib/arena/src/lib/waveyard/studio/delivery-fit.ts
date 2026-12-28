import { detectSpectralAttacks } from "../worker-local/analysis-engine";
import { downsampleToAnalysisPcm, type MashupPlan } from "./mashup";
import { planDeliverySpace, retainDeliverySpaceAfterPause, type DeliverySpaceWindow } from "./delivery-space";
import { extendMeasuredPhrasePause, type PhrasePauseEdit } from "./phrase-pause";
import {measureDeliveryPauseRender,type DeliveryPauseRenderProof} from "./delivery-pause-render";
import {chooseDeliveryPausePhase,verifiedStereoVocalCut,type DeliveryPauseClocks,type DeliveryPausePhaseProof} from "./delivery-pause-phase";

const blockMs = 25;
const RATE = 22_050;
const clamp = (v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
function levels(pcm:Float32Array) {
  const result:number[]=[];
  for(let i=0;i*blockMs*RATE/1000<pcm.length;i++){
    const start=Math.round(i*blockMs*RATE/1000),end=Math.min(pcm.length,Math.round((i+1)*blockMs*RATE/1000));
    if(end<=start)break;let power=0;for(let j=start;j<end;j++)power+=pcm[j]!**2;
    result.push(20*Math.log10(Math.max(1e-9,Math.sqrt(power/(end-start)))));
  }
  return result;
}
function median(xs:number[]) {const sorted=[...xs].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]??0;}
export function rankDeliveryPauses(input:{ levelsDb: readonly number[]; windows: readonly DeliverySpaceWindow[]; segment: MashupPlan["segments"][number]; leadDurationMs:number; mapSourceMs:(ms:number)=>number; }): Array<{cutMs:number; fromMs:number; toMs:number; mappedMs:number; compressionMs:number; extraMs:number; score:number; relativeLevelDb:number}> {
  const {levelsDb,windows,segment,leadDurationMs,mapSourceMs}=input;
  if(levelsDb.length<100||levelsDb.some(x=>!Number.isFinite(x))||windows.length<4)return [];
  const sorted=[...levelsDb].sort((a,b)=>a-b),reference=sorted[Math.floor(.75*sorted.length)]!,floor=sorted[Math.floor(.2*sorted.length)]!;
  if(reference-floor<12)return [];
  const threshold=reference-18;
  const densityMedian=median(windows.filter(w=>w.voiceAttacks>=8).map(w=>w.voiceAttacks*1000/(w.endMs-w.startMs)));
  const out:ReturnType<typeof rankDeliveryPauses>=[];let start=-1;
  const finish=(end:number)=>{
    if(start<0)return;const fromMs=start*blockMs,toMs=end*blockMs;start=-1;
    const sourceSpan=toMs-fromMs;if(sourceSpan<175||sourceSpan>500||fromMs<=segment.vocalsFromMs+15000||toMs>=segment.vocalsToMs-15000)return;
    const from=mapSourceMs(fromMs),to=mapSourceMs(toMs),mappedMs=to-from,compressionMs=sourceSpan-mappedMs;
    if(!Number.isFinite(compressionMs)||compressionMs<8)return;
    const centre=(from+to)/2;
    const prev=[...windows].reverse().find(w=>w.startMs<=centre),next=windows.find(w=>w.endMs>centre+1500);if(!prev||!next)return;
    const pressure=(w:DeliverySpaceWindow)=>{const seconds=(w.endMs-w.startMs)/1000;return {rate:w.voiceAttacks/seconds,excess:(w.bedAttacks-w.originalBedAttacks)/seconds}};
    const a=pressure(prev),b=pressure(next),dense=Math.min(a.rate,b.rate),excess=Math.min(a.excess,b.excess);
    if(dense<densityMedian||excess<1.5)return;
    let cutMs=-1,cutLevel=Infinity;
    // Prefer a quiet neighbourhood near the middle, never a syllable edge.
    for(let j=Math.ceil((fromMs+50)/blockMs);j<=Math.floor((toMs-50)/blockMs);j++){
      const quiet=Math.max(levelsDb[j-1]??0,levelsDb[j]??0),at=j*blockMs;
      if(quiet-reference>-24)continue;
      const metric=quiet+Math.abs(at-(fromMs+toMs)/2)/50;
      if(metric<cutLevel){cutLevel=metric;cutMs=at;}
    }
    if(cutMs<0)return;
    const relativeLevelDb=Math.max(levelsDb[cutMs/blockMs-1]!,levelsDb[cutMs/blockMs]!)-reference;
    // Restore the actual amount of lost silence plus a bounded delivery-space
    // allowance driven by how dense both sides of the pause are.
    const added= Math.round(clamp(compressionMs+Math.min(25,excess*8),10,70));
    if(segment.mashupEndMs+added>leadDurationMs)return;
    out.push({cutMs,fromMs,toMs,mappedMs,compressionMs,extraMs:added,score:compressionMs*dense*excess,relativeLevelDb});
  };
  for(let i=0;i<=levelsDb.length;i++){if(i<levelsDb.length&&levelsDb[i]!<threshold){if(start<0)start=i;}else finish(i);}
  return out.sort((a,b)=>b.score-a.score);
}

/** Full-length independent vocal over an intact, same-clock backing only.
 * Caller verifies source/role identity and sample rate, and chooses whether to
 * apply the measured proposals. Never claim attacks are transcribed syllables. */
export function measureFullLengthDeliveryFit(input:{ plan:MashupPlan; vocalPcm:Float32Array; nativeOtherPcm:Float32Array; leadOtherPcm:Float32Array; leadBeatGridMs:readonly number[]; pauseClocks?:DeliveryPauseClocks }) {
  const {plan}=input,segment=plan.segments[0],pocket=plan.phrasePocket;
  if(plan.alignmentStrategy!=="full-length"||plan.segments.length!==1||!segment?.localTempoMap||plan.backingLoopMs||plan.bedStretchRatio||segment.vocalsFromMs!==0)return null;
  const measured = segment.localTempoMap.correctedFit;
  // A bounded full-performance map can support gain-only space even when a
  // repeating motif was not identified. Keep automatic pause edits reserved
  // for an evidenced phrase pocket.
  if(!pocket&&(measured.comparedBeats<24||measured.matchedBeats/measured.comparedBeats<.85||measured.meanErrorMs>45))return null;
  const pts=segment.localTempoMap.points;
  const mapSourceMs=(ms:number)=>{if(ms<pts[0]!.sourceMs||ms>pts.at(-1)!.sourceMs)return NaN;let end=pts.findIndex(p=>p.sourceMs>=ms);if(end<=0)return segment.mashupStartMs;const a=pts[end-1]!,b=pts[end]!;return segment.mashupStartMs+a.outputMs+(ms-a.sourceMs)*(b.outputMs-a.outputMs)/(b.sourceMs-a.sourceMs);};
  const voice=downsampleToAnalysisPcm(input.vocalPcm),native=downsampleToAnalysisPcm(input.nativeOtherPcm),lead=downsampleToAnalysisPcm(input.leadOtherPcm);
  if(voice.length!==native.length||lead.length===0)return null;
  const rms=levels(voice);const sorted=[...rms].sort((a,b)=>a-b),ref=sorted[Math.floor(.75*sorted.length)]??-100;
  const attacks=(pcm:Float32Array)=>detectSpectralAttacks(pcm).filter(a=>a.confidence>=.6);
  const voiced=attacks(voice).filter(a=>(rms[Math.min(rms.length-1,Math.max(0,Math.round(a.timestampMs/blockMs)))]??-120)>ref-20);
  const v=voiced.map(a=>mapSourceMs(a.timestampMs)).filter(Number.isFinite);
  const n=attacks(native).map(a=>mapSourceMs(a.timestampMs)).filter(Number.isFinite), b=attacks(lead).map(a=>a.timestampMs);
  const grid=input.leadBeatGridMs;const windows:DeliverySpaceWindow[]=[];
  const startIndex=pocket?.index??grid.findIndex(t=>t>=Math.max(segment.mashupStartMs,v[0]??Infinity));
  if(startIndex<0)return null;
  for(let i=startIndex;i+16<grid.length&&grid[i]!<segment.mashupEndMs;i+=16){const startMs=Math.round(grid[i]!),endMs=Math.round(grid[i+16]!);if(endMs>plan.durationMs||endMs-startMs<1000)break;const count=(xs:number[])=>xs.filter(t=>t>=startMs&&t<endMs).length;windows.push({startMs,endMs,voiceAttacks:count(v),bedAttacks:count(b),originalBedAttacks:count(n)});}
  const envelope=planDeliverySpace(windows);
  const candidates=envelope&&pocket?rankDeliveryPauses({levelsDb:rms,windows,segment,leadDurationMs:plan.durationMs,mapSourceMs}):[];
  let pause:PhrasePauseEdit|null=null,phaseProof:DeliveryPausePhaseProof|null=null,renderProof:DeliveryPauseRenderProof|null=null;
  // Density can suggest a rest but cannot decide where the next phrase lands.
  // Keep the gain-only proposal when independent source clocks, the actual
  // stereo cut, or any later quarter do not justify changing the vocal.
  if(input.pauseClocks&&plan.vocalsPitchSemitones===0){
    for(const chosen of candidates.slice(0,8)){
      if(!verifiedStereoVocalCut(input.vocalPcm,chosen.cutMs))continue;
      const proof=chooseDeliveryPausePhase({clocks:input.pauseClocks,cutMs:chosen.cutMs,sourceEndMs:segment.vocalsToMs,
        mapSourceMs,voiceAttacksMs:voiced.map(a=>a.timestampMs),maximumExtraMs:chosen.extraMs});
      if(!proof)continue;
      const edit=extendMeasuredPhrasePause({segment,pause:{startMs:chosen.fromMs,endMs:chosen.toMs,relativeLevelDb:chosen.relativeLevelDb},preferredSourceCutMs:chosen.cutMs,extraMs:proof.extraMs,leadDurationMs:plan.durationMs,independentVocal:true});
      if(edit){
        // A whole-render comparison costs real CPU. Do not retry a sequence
        // of candidates until one happens to satisfy the held-out evidence.
        try{renderProof=measureDeliveryPauseRender({source:input.vocalPcm,baseline:segment,edit,ratio:plan.vocalsStretchRatio,clocks:input.pauseClocks,phaseProof:proof});}catch{renderProof=null;}
        if(renderProof){pause=edit;phaseProof=proof;}
        break;
      }
    }
  }
  const fittedEnvelope = envelope && pause ? retainDeliverySpaceAfterPause(envelope,windows,pause.segments[1].mashupStartMs) : envelope;
  return {windows,envelope:fittedEnvelope,pause,phaseProof,renderProof,candidates};
}
