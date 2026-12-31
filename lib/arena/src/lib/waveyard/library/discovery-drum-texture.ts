import {boundSelectedDrumTextureProfile,type SelectedDrumTextureProfile,type SourceDrumQuarter} from "../studio/selected-drum-texture-profile";

/** A compact, source-clock measurement of exactly one selected separated
 * drum lane. It is not a metrical analysis or a claim of drum quality. */
export type DiscoveryDrumTextureEvidence=SelectedDrumTextureProfile&{stemAssetId:string};
const canonicalRoles=new Set(["vocals","drums","bass","other"]);
export function completeDiscoveryDrumBank(stems:readonly {stemType:string;engine:string}[]):boolean {
 const lanes=stems.filter(s=>s.stemType!=="mix-correction");
 return lanes.length===4&&new Set(lanes.map(s=>s.stemType)).size===4&&lanes.every(s=>canonicalRoles.has(s.stemType)&&s.engine!=="passthrough-unseparated");
}

/** The library never decodes audio during browsing. Only the exact completed
 * selected bank's producer receipt can provide these descriptors. */
export function discoveryDrumTextureFromMetadata(input:{
 metadata:string;sourceId:string;sourceChecksumSha256:string|null;stemAssetId:string;
 stemChecksumSha256:string;separationJobId:string;engine:string;bankModel:string;
 model:string;modelVersion:string;fileSizeBytes:number;durationSeconds:number;
 sampleRate:number;channels:number;format:string;codec:string;
}):DiscoveryDrumTextureEvidence|null {
 const {sourceId,sourceChecksumSha256,stemAssetId,stemChecksumSha256,separationJobId,engine,bankModel,model,modelVersion,fileSizeBytes,durationSeconds,sampleRate,channels,format,codec}=input;
 if(!stemAssetId||!sourceChecksumSha256||sampleRate!==44100||channels!==2||format!=="wav"||codec!=="pcm_s16le"||!Number.isSafeInteger(fileSizeBytes)||fileSizeBytes<=44||(fileSizeBytes-44)%4!==0)return null;
 const frames=(fileSizeBytes-44)/4;if(Math.round(frames/44100)!==durationSeconds)return null;
 if(!((bankModel==="stems_4"&&engine==="mdx"&&model==="kuielab_b_drums")||(bankModel==="deep_4s"&&engine==="demucs"&&model==="deep_4s")))return null;
 let profile:unknown;
 try {
  const job=JSON.parse(input.metadata);
  if(job.sourceChecksumSha256!==sourceChecksumSha256||job.model!==bankModel||job.engine!==engine||
    job.outputCount!==4||!Array.isArray(job.stems)||job.stems.length!==4||new Set(job.stems).size!==4||!job.stems.every((r:unknown)=>typeof r==="string"&&canonicalRoles.has(r)))return null;
  profile=job.drumTextureProfile;
 }catch{return null;}
 const measured=boundSelectedDrumTextureProfile(profile,{role:"drums",sourceId,sourceChecksumSha256,stemChecksumSha256,separationJobId,engine,bankModel,model,modelVersion,sampleRate:44100,channels:2,frames});
 return measured?{...measured,stemAssetId}:null;
}

type SelectedDrumIdentity={sourceId?:string|null;stemChecksumSha256?:string;separationJobId?:string;frames?:number};
/** Bind the trusted service summary again to the selected player asset. A
 * missing, stale or different bank is unknown, never an inferred texture. */
export function boundDiscoveryDrumTexture(e:DiscoveryDrumTextureEvidence|null|undefined,selectedStemId:string|null|undefined,identity:SelectedDrumIdentity={}):DiscoveryDrumTextureEvidence|null{
 if(!e||!selectedStemId||e.stemAssetId!==selectedStemId||
   (identity.sourceId&&e.sourceId!==identity.sourceId)||(identity.stemChecksumSha256&&e.stemChecksumSha256!==identity.stemChecksumSha256)||
   (identity.separationJobId&&e.separationJobId!==identity.separationJobId)||(identity.frames!==undefined&&e.frames!==identity.frames))return null;
 const checked=boundSelectedDrumTextureProfile(e,{role:"drums",sourceId:e.sourceId,sourceChecksumSha256:e.sourceChecksumSha256,stemChecksumSha256:e.stemChecksumSha256,separationJobId:e.separationJobId,engine:e.engine,bankModel:e.bankModel,model:e.model,modelVersion:e.modelVersion,sampleRate:44100,channels:2,frames:e.frames});
 return checked?{...checked,stemAssetId:selectedStemId}:null;
}

export type DrumTextureRelation="closer"|"contrasting"|"unknown";
const bands=["low","body","high"] as const;
// A nearly silent band can still have normalized events. Require material
// source-time activity in at least three quarters before using its ratios.
const informative=(p:DiscoveryDrumTextureEvidence,b:typeof bands[number])=>{
 const useful=(v:typeof p.full[typeof b])=>v.peakDb>=-35&&v.eventsPerSecond>=.15&&v.activeFraction>=.02;
 return useful(p.full[b])&&p.quarters.filter(q=>useful(q[b])).length>=3;
};
export const discoveryDrumTextureComparable=(p:DiscoveryDrumTextureEvidence|null|undefined)=>!!p&&bands.every(b=>informative(p,b));
const usefulQuarterBand=(v:SourceDrumQuarter[keyof SourceDrumQuarter])=>v.peakDb>=-35&&v.eventsPerSecond>=.15&&v.activeFraction>=.02;
const bounded=(value:number)=>Math.max(0,Math.min(1,value));
const relativeBandDb=(q:SourceDrumQuarter,b:typeof bands[number])=>Math.max(-40,q[b].rmsDb-Math.max(...bands.map(k=>q[k].rmsDb)));
const logRatioDistance=(a:number,b:number,offset:number)=>bounded(Math.abs(Math.log((a+offset)/(b+offset)))/Math.log(4));
/**
 * Compare validated source-time drum texture over the whole song and four
 * quarters. This is an auditable distance for browsing, not a groove,
 * compatibility, or quality score. Missing/inactive quarter bands are not
 * guessed; the profiles must still pass the existing full-bank evidence gate.
 */
export function discoveryDrumTextureDistance(a:DiscoveryDrumTextureEvidence|null|undefined,b:DiscoveryDrumTextureEvidence|null|undefined):number|null{
 if(!a||!b||!discoveryDrumTextureComparable(a)||!discoveryDrumTextureComparable(b))return null;
 const left=[a.full,...a.quarters],right=[b.full,...b.quarters],differences:number[]=[];
 for(let window=0;window<left.length;window++)for(const name of bands){
  const x=left[window]![name],y=right[window]![name];
  if(!usefulQuarterBand(x)||!usefulQuarterBand(y))continue;
  differences.push(logRatioDistance(x.eventsPerSecond,y.eventsPerSecond,.15));
  differences.push(Math.abs(x.activeFraction-y.activeFraction));
  differences.push(bounded(Math.abs(relativeBandDb(left[window]!,name)-relativeBandDb(right[window]!,name))/24));
  if(typeof x.gapP90Seconds==="number"&&typeof y.gapP90Seconds==="number")
   differences.push(logRatioDistance(x.gapP90Seconds,y.gapP90Seconds,.05));
 }
 return differences.length?differences.reduce((sum,value)=>sum+value,0)/differences.length:null;
}
/** Compare source-time event rates and active fractions, and relative band
 * energy rather than rewarding louder files. These deliberately broad
 * thresholds are audition descriptors, not a groove or phase verdict. */
export function describeDiscoveryDrumTexture(lead:DiscoveryDrumTextureEvidence|null|undefined,candidate:DiscoveryDrumTextureEvidence|null|undefined):{relation:DrumTextureRelation;label?:string}{
 if(!candidate)return {relation:"unknown",label:"Drum texture unverified"};
 const candidateBands=bands.filter(b=>informative(candidate,b));
 const density=bands.map(b=>candidateBands.includes(b)?candidate.full[b].eventsPerSecond.toFixed(1):"—").join(" / ");
 const description=`Low / body / high events/s: ${density}`;
 if(candidateBands.length!==3)return {relation:"unknown",label:`${description} · incomplete band evidence`};
 const relative=(p:DiscoveryDrumTextureEvidence,b:typeof bands[number])=>Math.max(-40,p.full[b].rmsDb-Math.max(...bands.map(k=>p.full[k].rmsDb)));
 const lowGap=candidate.full.low.gapP90Seconds;
 const character=`${description} · body / high relative to strongest band: ${relative(candidate,"body").toFixed(1)} / ${relative(candidate,"high").toFixed(1)} dB${typeof lowGap==="number"&&Number.isFinite(lowGap)?` · low-band 90th percentile inter-event gap: ${lowGap.toFixed(1)}s`:""}`;
 if(!lead||bands.some(b=>!informative(lead,b)))return {relation:"unknown",label:`${character} · reference texture unverified`};
 const rateDelta=Math.max(...bands.map(b=>Math.abs(lead.full[b].eventsPerSecond-candidate.full[b].eventsPerSecond)/Math.max(.5,lead.full[b].eventsPerSecond,candidate.full[b].eventsPerSecond)));
 const relativeEnergyDelta=Math.max(...bands.map(b=>Math.abs(relative(lead,b)-relative(candidate,b))));
 const activityDelta=Math.max(...bands.map(b=>Math.abs(lead.full[b].activeFraction-candidate.full[b].activeFraction)));
 const relation:DrumTextureRelation=rateDelta<=.30&&relativeEnergyDelta<=6&&activityDelta<=.20?"closer":"contrasting";
 return {relation,label:`${character} · ${relation==="closer"?"Closer measured texture":"Contrasting measured texture"}`};
}
