import {createHash} from "node:crypto";
import {detectSpectralAttacks,detectSpectralAttacksCooperative} from "./analysis-engine";
import type {SemanticTimingCandidateReceipt} from "./semantic-timing-sidecar";

/** No musical meter authority; never consumed by a planner. Server-owned identity
 * inputs come only from the owner-verified current source, completed selected
 * separation job, selected Drums asset, and validated current model job. */
export type RhythmCorroborationBinding = {
  projectId:string; sourceAssetId:string; sourceAnalysisId:string;
  sourceChecksumSha256:string; semanticJobId:string; semanticReceiptSha256:string;
  separationJobId:string; stemAssetId:string; stemType:"drums";
  stemChecksumSha256:string; canonicalFrames:number; canonicalSampleRate:44100;
  canonicalChannels:2; drumCanonicalFrames:number; drumCanonicalSampleRate:44100;
  drumCanonicalChannels:2; drumMonoPcmSha256:string;
};
type Attack = {timestampMs:number;strength:number;confidence:number};
export type RhythmWindow = {
  startMs:number; endMs:number; pairedAttacks:number; modelCandidates:number;
  direct:number; midpoint:number; thirdOne:number; thirdTwo:number;
  status:"insufficient"|"direct-leading"|"tied"|"rival-leading";
};
const RATE=22050,WINDOW=12000,MAX=RATE*900;
const hash=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const jsonHash=(v:unknown)=>hash(JSON.stringify(v));
const validHash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const bytes=(v:Float32Array)=>new Uint8Array(v.buffer,v.byteOffset,v.byteLength);
function nearest(xs:readonly number[],t:number):number|undefined {
  let l=0,r=xs.length;while(l<r){const m=(l+r)>>>1;if(xs[m]!<t)l=m+1;else r=m;}
  if(!l)return xs[0];if(l===xs.length)return xs[l-1];
  return Math.abs(xs[l]!-t)<Math.abs(xs[l-1]!-t)?xs[l]:xs[l-1];
}
function eligible(xs:readonly Attack[],durationMs:number):number[] {
  return [...new Set(xs.filter(x=>Number.isFinite(x.timestampMs)&&x.timestampMs>=0&&x.timestampMs<durationMs&&
    Number.isFinite(x.confidence)&&x.confidence>=.5&&Number.isFinite(x.strength)&&x.strength>=.15).map(x=>x.timestampMs))].sort((a,b)=>a-b);
}
/** Pure diagnostic of exact source-space attack positions, not beat semantics.
 * Reciprocal matches are unique, and each candidate time counts once per window.
 * Adjacent raw model peaks define the midpoint/third rival lattices. */
export function rhythmCorroborationWindows(input:{
  durationMs:number; sourceAttacks:readonly Attack[]; drumAttacks:readonly Attack[];
  rawModelTimesMs:readonly number[];
}):RhythmWindow[]|null {
  const {durationMs}=input;
  if(!Number.isFinite(durationMs)||durationMs<1000||durationMs>900000||
    input.sourceAttacks.length>100000||input.drumAttacks.length>100000||
    input.rawModelTimesMs.length>45002)return null;
  const beats=input.rawModelTimesMs;
  if(!beats.every((t,i)=>Number.isFinite(t)&&t>=0&&t<durationMs&&(i===0||t>beats[i-1]!)))return null;
  const raw=eligible(input.sourceAttacks,durationMs),drum=eligible(input.drumAttacks,durationMs);
  const quarter=(x:number)=>Math.min(3,Math.floor(x/durationMs*4));
  const pairs:Array<readonly [number,number]>=[];
  for(const t of raw){
    const u=nearest(drum,t);
    if(u!==undefined&&Math.abs(u-t)<=24&&nearest(raw,u)===t&&quarter(t)===quarter(u))pairs.push([t,u]);
  }
  const rival=(f:number)=>beats.slice(0,-1).map((t,i)=>t+(beats[i+1]!-t)*f);
  const grids=[beats,rival(.5),rival(1/3),rival(2/3)];
  const count=(ps:typeof pairs,grid:readonly number[])=>{
    const hits=new Set<number>();
    for(const [a,b] of ps){const g=nearest(grid,a);if(g!==undefined&&Math.abs(a-g)<=30&&Math.abs(b-g)<=30)hits.add(g);}
    return hits.size;
  };
  const rows:RhythmWindow[]=[];
  for(let startMs=0;startMs<durationMs;startMs+=WINDOW){
    const endMs=Math.min(startMs+WINDOW,durationMs);
    const ps=pairs.filter(p=>p[0]>=startMs&&p[0]<endMs);
    const [direct,midpoint,thirdOne,thirdTwo]=grids.map(g=>count(ps,g)) as [number,number,number,number];
    const maxRival=Math.max(midpoint,thirdOne,thirdTwo);
    rows.push({startMs,endMs,pairedAttacks:ps.length,modelCandidates:beats.filter(t=>t>=startMs&&t<endMs).length,
      direct,midpoint,thirdOne,thirdTwo,status:ps.length<6||Math.max(direct,maxRival)===0?"insufficient":direct>maxRival?"direct-leading":direct===maxRival?"tied":"rival-leading"});
  }
  return rows;
}
export type RhythmCorroborationReceipt={
  version:"source-local-rhythm-corroboration-v1";binding:RhythmCorroborationBinding;
  detector:"spectral-attacks-v1";windows:RhythmWindow[];
};
/** Only invoke after current original/stem bytes and bank geometry are verified
 * using the same canonical decoder as the model; mono bytes are independently
 * rechecked here. Does not persist, authorize or change any playback state. */
function validRhythmCorroborationInput(
  binding:RhythmCorroborationBinding,model:SemanticTimingCandidateReceipt,
  sourceMono:Float32Array,drumMono:Float32Array
):boolean {
  const s=model.source;
  if(model.version!=="source-semantic-timing-candidates-v1"||model.status!=="unverified-model-candidates"||
    ![binding.projectId,binding.sourceAssetId,binding.sourceAnalysisId,binding.semanticJobId,binding.separationJobId,binding.stemAssetId].every(v=>typeof v==="string"&&v.length>0&&v.length<=256)||
    ![binding.sourceChecksumSha256,binding.semanticReceiptSha256,binding.stemChecksumSha256,binding.drumMonoPcmSha256,s.monoPcmSha256].every(validHash)||
    binding.projectId!==s.projectId||binding.sourceAssetId!==s.sourceAssetId||binding.sourceAnalysisId!==s.sourceAnalysisId||
    binding.sourceChecksumSha256!==s.sourceChecksumSha256||jsonHash(model)!==binding.semanticReceiptSha256||
    binding.stemType!=="drums"||binding.canonicalFrames!==s.canonicalFrames||binding.canonicalFrames!==binding.drumCanonicalFrames||
    binding.canonicalSampleRate!==44100||binding.drumCanonicalSampleRate!==44100||binding.canonicalChannels!==2||binding.drumCanonicalChannels!==2||
    model.monoRate!==RATE||model.hop!==441||!Number.isSafeInteger(binding.canonicalFrames)||
    Math.abs(binding.canonicalFrames-2*sourceMono.length)>1||
    sourceMono.length!==s.monoSamples||sourceMono.length!==drumMono.length||sourceMono.length<RATE||sourceMono.length>MAX||
    hash(bytes(sourceMono))!==s.monoPcmSha256||hash(bytes(drumMono))!==binding.drumMonoPcmSha256||
    !sourceMono.every(Number.isFinite)||!drumMono.every(Number.isFinite))return false;
  return true;
}
function makeReceipt(binding:RhythmCorroborationBinding,model:SemanticTimingCandidateReceipt,sourceAttacks:readonly Attack[],drumAttacks:readonly Attack[]):RhythmCorroborationReceipt|null{
  const windows=rhythmCorroborationWindows({durationMs:binding.canonicalFrames/44.1,sourceAttacks,drumAttacks,
    rawModelTimesMs:model.beatPeaks.map(p=>p.source_sample/RATE*1000)});
  return windows?{version:"source-local-rhythm-corroboration-v1",binding:{...binding},detector:"spectral-attacks-v1",windows}:null;
}
export function measureRhythmCorroboration(binding:RhythmCorroborationBinding,model:SemanticTimingCandidateReceipt,sourceMono:Float32Array,drumMono:Float32Array):RhythmCorroborationReceipt|null{
  if(!validRhythmCorroborationInput(binding,model,sourceMono,drumMono))return null;
  return makeReceipt(binding,model,detectSpectralAttacks(sourceMono),detectSpectralAttacks(drumMono));
}
export async function measureRhythmCorroborationCooperative(binding:RhythmCorroborationBinding,model:SemanticTimingCandidateReceipt,sourceMono:Float32Array,drumMono:Float32Array,signal:AbortSignal):Promise<RhythmCorroborationReceipt|null>{
  signal.throwIfAborted();
  if(!validRhythmCorroborationInput(binding,model,sourceMono,drumMono))return null;
  const source=await detectSpectralAttacksCooperative(sourceMono,signal);
  const drums=await detectSpectralAttacksCooperative(drumMono,signal);
  signal.throwIfAborted();
  return makeReceipt(binding,model,source,drums);
}
