import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {sourceAssets,stemAssets} from "@workspace/db/waveyardSchema";
import {getStorage} from "@workspace/arena/lib/waveyard/storage";
import {checksumFile} from "@workspace/arena/lib/waveyard/audio";
import {decodeSourceToStereoPcm} from "@workspace/arena/lib/waveyard/measure/pcm";
import {decodeWav16} from "@workspace/arena/lib/waveyard/mixer/synth";
import {analyseStereoPcm,downsampleToAnalysisPcm,measuredIsolatedDrumPhaseGrid} from "@workspace/arena/lib/waveyard/studio/mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "@workspace/arena/lib/waveyard/worker-local/analysis-engine";
import {refineVerifiedNativeClock} from "@workspace/arena/lib/waveyard/studio/native-clock-refinement";
import {weightedPulseEnvelope,weightedPulseEnvelopeSet,measureCoherentPulse,describeSourcePulseCorroboration} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse";
import {qualifyLocalVocalPhraseClock} from "@workspace/arena/lib/waveyard/studio/native-local-vocal-phrase";
import {qualifyDraftPhaseClock,proposeDraftPreparedPhase,assembleDraftPreparedWindow} from "@workspace/arena/lib/waveyard/studio/draft-prepared-phase";
import {analyseNativeSourceClock} from "../../../../waveyard/projects/[id]/mashup/native-source-clock";
type Source=typeof sourceAssets.$inferSelect;type Stem=typeof stemAssets.$inferSelect;
type Clock=NonNullable<ReturnType<typeof qualifyDraftPhaseClock>>;
const MAX_FRAMES=44100*540,MAX_SOURCE_BYTES=256*1024*1024;
const verifiedClocks=new Map<string,Clock>();
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
async function readStem(stem:Stem,frames:number){
 if(stem.sampleRate!==44100||stem.channels!==2||stem.format.toLowerCase()!=="wav"||!sha(stem.checksumSha256)||frames<1||frames>MAX_FRAMES)return null;
 const bytes=await getStorage().getBuffer(stem.storageKey,frames*4+1024*1024);
 if(createHash("sha256").update(bytes).digest("hex")!==stem.checksumSha256)return null;
 const wav=decodeWav16(bytes);return wav&&wav.frames===frames&&wav.sampleRate===44100&&wav.channels===2?wav.samples:null;
}
async function sourceClock(source:Source,drum:Stem,frames:number):Promise<Clock|null>;
async function sourceClock(source:Source,drum:Stem,frames:number,range:{startMs:number;endMs:number}):Promise<NonNullable<ReturnType<typeof qualifyLocalVocalPhraseClock>>|null>;
async function sourceClock(source:Source,drum:Stem,frames:number,range?:{startMs:number;endMs:number}){
 if(source.projectId!==drum.projectId||source.id!==drum.sourceAssetId||drum.stemType!=="drums"||!sha(source.checksumSha256)||!sha(drum.checksumSha256)||source.fileSizeBytes>MAX_SOURCE_BYTES||frames<44100*45||frames>MAX_FRAMES)return null;
 const key=[source.projectId,source.id,source.checksumSha256,drum.id,drum.checksumSha256,frames].join(":");
 // Cache only analysis, not verification of current immutable bytes.
 const temp=await mkdtemp(join(tmpdir(),"waveyard-draft-phase-"));
 try{
  const file=join(temp,randomUUID());await getStorage().getToFile(source.storageKey,file);if(await checksumFile(file)!==source.checksumSha256)return null;
  const decoded=await decodeSourceToStereoPcm(file,{},{},{requireSampleRate:44100}),raw=decoded.pcm,dr=await readStem(drum,frames);
  if(raw.length!==frames*2||!dr)return null;
  const cached=verifiedClocks.get(key);if(cached&&!range)return cached;
  const measured=analyseNativeSourceClock(raw,dr);if(!measured.ok)return null;
  const {metadata}=measured,span=frames/44.1,fit=refineVerifiedNativeClock({...metadata,durationMs:span});
  if(range){
   // Never manufacture an observed clock from constant BPM. The current
   // measured beat grid is checked against independently extracted attacks
   // from the exact original mix and exact isolated drums in the draft range.
   const coarseBpm=fit?.bpm??metadata.bpm;
   const bands=weightedPulseEnvelopeSet(raw),drEnvelope=weightedPulseEnvelope(dr),measure=(env:typeof drEnvelope)=>measureCoherentPulse({...env,coarseBpm});
   const pulse=describeSourcePulseCorroboration({drums:measure(drEnvelope),broadband:measure(bands.all),bands:{low:measure(bands.low),middle:measure(bands.middle),upper:measure(bands.upper)}});
   if(pulse.status==="unverified"?pulse.reason==="conflicting stable spectral clock":Math.abs(pulse.bpm/coarseBpm-1)>.025)return null;
   return qualifyLocalVocalPhraseClock({sourceChecksumSha256:source.checksumSha256,drumChecksumSha256:drum.checksumSha256,frames,grid:metadata.beatGridMs,confidence:metadata.confidence,
    rawAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(raw)),drumAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(dr)),...range});
  }
  if(!fit)return null;
  const bands=weightedPulseEnvelopeSet(raw),drEnvelope=weightedPulseEnvelope(dr),measure=(env:typeof drEnvelope)=>measureCoherentPulse({...env,coarseBpm:fit.bpm});
  const rawPulse=describeSourcePulseCorroboration({drums:measure(drEnvelope),broadband:measure(bands.all),bands:{low:measure(bands.low),middle:measure(bands.middle),upper:measure(bands.upper)}});
  const base={sourceChecksumSha256:source.checksumSha256,drumChecksumSha256:drum.checksumSha256,frames,grid:metadata.beatGridMs,fit,confidence:metadata.confidence,rawPulse};
  let clock=qualifyDraftPhaseClock(base);
  if(!clock&&rawPulse.status==="unverified"&&rawPulse.reason!=="conflicting stable spectral clock"){
   const a=analyseStereoPcm(raw),b=analyseStereoPcm(dr);
   if(a.bpm&&a.beatConfidence&&a.beatGridMs&&b.bpm&&b.beatConfidence&&b.beatGridMs){
    const rawGridFit=refineVerifiedNativeClock({bpm:a.bpm,confidence:a.beatConfidence,durationMs:span,beatGridMs:a.beatGridMs}),isolatedGridFit=refineVerifiedNativeClock({bpm:b.bpm,confidence:b.beatConfidence,durationMs:span,beatGridMs:measuredIsolatedDrumPhaseGrid(b,span)??b.beatGridMs});
    clock=qualifyDraftPhaseClock({...base,rawGridFit,isolatedGridFit,rawConfidence:a.beatConfidence,isolatedConfidence:b.beatConfidence,threeTwoDrum:measureCoherentPulse({...drEnvelope,coarseBpm:fit.bpm*1.5})});
   }
  }
  if(clock){if(verifiedClocks.size>=4)verifiedClocks.delete(verifiedClocks.keys().next().value!);verifiedClocks.set(key,clock);}
  return clock;
 }finally{await rm(temp,{recursive:true,force:true}).catch(()=>undefined);}
}
/** Server-only analysis. No database mutation, no user-supplied clocks. The
 * caller checks complete bank identity, clip geometry and quiet draft edges.
 * Work on the immutable original and actual prepared source range. */
export async function suggestPreparedDraftPhase(input:{
 leadSource:Source;leadDrum:Stem;leadFrames:number;donorSource:Source;donorDrum:Stem;vocal:Stem;donorFrames:number;
 ratio:number;preparedFrames:number;clipStartFrame:number;clipFrames:number;parentStartFrame:number;
 backingStartFrame:number;backingSourceOffsetFrame:number;backingFrames:number;targetFrames:number;
 otherVocalIntervals:{startFrame:number;endFrame:number}[];
 readPrepared:(from:number,to:number)=>Promise<Float32Array|null>;
}){
 try{
  const {leadSource,leadDrum,leadFrames,donorSource,donorDrum,vocal,donorFrames,ratio,preparedFrames,clipStartFrame,clipFrames,parentStartFrame,backingStartFrame,backingSourceOffsetFrame,backingFrames,targetFrames,otherVocalIntervals,readPrepared}=input;
  if(vocal.stemType!=="vocals"||vocal.sourceAssetId!==donorSource.id||vocal.separationJobId!==donorDrum.separationJobId||vocal.projectId!==donorSource.projectId||
   leadSource.projectId!==donorSource.projectId||clipFrames<44100*8||clipFrames>44100*120||preparedFrames!==Math.round(donorFrames*ratio)||parentStartFrame<0||parentStartFrame+clipFrames>preparedFrames)return null;
  const lead=await sourceClock(leadSource,leadDrum,leadFrames),donor=await sourceClock(donorSource,donorDrum,donorFrames);
  const localEligible=clipFrames>=44100*16&&clipFrames<=44100*40;
  if((!lead||!donor)&&!localEligible)return null;
  const source=await readStem(vocal,donorFrames);if(!source)return null;
  const margin=8820,sourceMin=Math.max(0,Math.floor(parentStartFrame/ratio)-margin),sourceMax=Math.min(donorFrames,Math.ceil((parentStartFrame+clipFrames)/ratio)+margin);
  const mono=downsampleToAnalysisPcm(source.subarray(sourceMin*2,sourceMax*2)),voiced=detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null);
  const voicedAttacksMs=detectSpectralAttacks(mono).filter(a=>a.confidence>=.5&&a.strength>=.15&&voiced.some(f=>Math.abs(f.timestampMs-a.timestampMs)<=100)).map(a=>a.timestampMs+sourceMin/44.1).filter(t=>t<donorFrames/44.1);
  const from=Math.max(0,parentStartFrame-margin),to=Math.min(preparedFrames,parentStartFrame+clipFrames+margin),prepared=await assembleDraftPreparedWindow({from,to,preparedFrames,read:readPrepared});
  if(!prepared||prepared.length!==(to-from)*2)return null;
  const preparedAttacksMs=detectSpectralAttacks(downsampleToAnalysisPcm(prepared)).filter(a=>a.confidence>=.5&&a.strength>=.15).map(a=>a.timestampMs+from/44.1).filter(t=>t<preparedFrames/44.1);
  const evidence={vocalChecksumSha256:vocal.checksumSha256,ratio,preparedFrames,clipStartFrame,clipFrames,parentStartFrame,backingStartFrame,backingSourceOffsetFrame,backingFrames,targetFrames,voicedAttacksMs,preparedAttacksMs,otherVocalIntervals};
  const global=lead&&donor?proposeDraftPreparedPhase({...evidence,lead,donor}):null;
  if(global||!localEligible)return global;
  const sourceStart=parentStartFrame/44.1/ratio,sourceEnd=(parentStartFrame+clipFrames)/44.1/ratio;
  const bedStart=(clipStartFrame-backingStartFrame+backingSourceOffsetFrame)/44.1,bedEnd=bedStart+clipFrames/44.1;
  const range=(startMs:number,endMs:number,frames:number)=>({startMs:Math.max(0,startMs-900),endMs:Math.min(frames/44.1,endMs+900)});
  const sr=range(sourceStart,sourceEnd,donorFrames),br=range(bedStart,bedEnd,leadFrames);
  if([sr,br].some(r=>r.endMs-r.startMs<16000||r.endMs-r.startMs>45000))return null;
  const localLead=await sourceClock(leadSource,leadDrum,leadFrames,br),localDonor=await sourceClock(donorSource,donorDrum,donorFrames,sr);
  return localLead&&localDonor?proposeDraftPreparedPhase({...evidence,lead:localLead,donor:localDonor}):null;
 }catch{return null;}
}
