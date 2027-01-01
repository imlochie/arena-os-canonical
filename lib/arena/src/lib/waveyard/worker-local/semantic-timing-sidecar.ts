import {createHash} from "node:crypto";
const RATE=22050,HOP=441,MAX=RATE*900;
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const rec=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const int=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x);
const keys=(x:Record<string,unknown>,expected:string[])=>Object.keys(x).length===expected.length&&expected.every(k=>Object.hasOwn(x,k));
export const LEGACY_LINUX_SEMANTIC_WRAPPER_SHA="abbb5066c12bc83f7ecdc66652b7e3b3eccf8e3eecc03abc9e3f6d838967275d";
export const SEMANTIC_WRAPPER_SHA="45825f8fcb80b529bb61966dda7cfb6ca164b05856a59f2422c2c4d10c3b4017";
export const supportedSemanticWrapperSha=(digest:unknown):boolean=>digest===SEMANTIC_WRAPPER_SHA||digest===LEGACY_LINUX_SEMANTIC_WRAPPER_SHA;
export const BEAT_THIS_SMALL0={model:"small0",upstream:"6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b",converted:"8e31b2fe0a60751d2644e2f12c75ba6c1b72a6d4beba2fe9f65734b00e5491bc",bytes:8423232} as const;
export type SemanticTimingSourceBinding={
 projectId:string;sourceAssetId:string;sourceAnalysisId:string;sourceChecksumSha256:string;
 canonicalFrames:number;canonicalSampleRate:44100;canonicalChannels:2;canonicalPcmSha256:string;
 monoSamples:number;monoPcmSha256:string;
 /** Server independently verifies the installed pinned runtime, not the sidecar. */
 runtimeManifestSha256:string;decoderVersion:string;wrapperSha256:string;
 dependencies:Readonly<Record<string,string>>;
};
type Peak={frame:number;source_sample:number;logit:number};
type Link={raw_downbeat_frame:number;beat_frame:number;difference_samples:number};
export type SemanticTimingCandidateReceipt={
 version:"source-semantic-timing-candidates-v1";status:"unverified-model-candidates";source:SemanticTimingSourceBinding;
 model:typeof BEAT_THIS_SMALL0;monoRate:22050;hop:441;timestampUncertaintySamples:220;
 beatLogitsSha256:string;downbeatLogitsSha256:string;logitFrames:number;
 beatPeaks:Peak[];downbeatPeaks:Peak[];boundedUniqueRawLinks:Link[];
};
/** Recompute the reviewed raw local maxima; never consume the snapped decoder output. */
function peaks(a:number[],samples:number):Peak[]{
 const result:Peak[]=[];
 for(let i=0;i<a.length;i++){
  const x=a[i]!;if(!(x>0))continue;
  let max=-Infinity;for(let j=Math.max(0,i-3);j<Math.min(a.length,i+4);j++)max=Math.max(max,a[j]!);
  if(x!==max)continue;
  if(result.length&&i===result.at(-1)!.frame+1){if(x>result.at(-1)!.logit)result[result.length-1]={frame:i,source_sample:i*HOP,logit:x};}
  else result.push({frame:i,source_sample:i*HOP,logit:x});
 }
 return result.filter(x=>x.source_sample<samples);
}
function links(b:Peak[],d:Peak[]):Link[]{
 const result:Link[]=[];
 // Peaks are sorted. Bound the scan to neighboring candidates instead of all-pairs.
 let lo=0,backLo=0;
 for(const x of d){
  while(lo<b.length&&b[lo]!.frame<x.frame-2)lo++;
  let hi=lo;while(hi<b.length&&b[hi]!.frame<=x.frame+2)hi++;
  if(hi-lo!==1)continue;const y=b[lo]!;
  while(backLo<d.length&&d[backLo]!.frame<y.frame-2)backLo++;
  let backHi=backLo;while(backHi<d.length&&d[backHi]!.frame<=y.frame+2)backHi++;
  if(backHi-backLo===1)result.push({raw_downbeat_frame:x.frame,beat_frame:y.frame,difference_samples:x.source_sample-y.source_sample});
 }
 return result;
}
const sameRows=(raw:unknown,expected:Record<string,number>[])=>Array.isArray(raw)&&raw.length===expected.length&&raw.every((row,i)=>rec(row)&&keys(row,Object.keys(expected[i]!))&&Object.entries(expected[i]!).every(([k,v])=>row[k]===v));
function logitHash(a:number[]){
 const bytes=Buffer.alloc(a.length*4);for(let i=0;i<a.length;i++)bytes.writeFloatLE(a[i]!,i*4);
 return createHash("sha256").update(bytes).digest("hex");
}
/** Server-owned boundary, not a public submission API or a semantic authority.
 * The caller has already checksum-verified input bytes and decoded geometry. */
export function parseSemanticTimingSidecar(raw:unknown,source:SemanticTimingSourceBinding):SemanticTimingCandidateReceipt|null{
 if(!rec(raw)||![source.projectId,source.sourceAssetId,source.sourceAnalysisId,source.decoderVersion].every(x=>typeof x==="string"&&x.length>0&&x.length<=256)||
  ![source.sourceChecksumSha256,source.canonicalPcmSha256,source.monoPcmSha256,source.runtimeManifestSha256,source.wrapperSha256].every(sha)||
  !supportedSemanticWrapperSha(source.wrapperSha256)||source.canonicalSampleRate!==44100||source.canonicalChannels!==2||!int(source.canonicalFrames)||!int(source.monoSamples)||source.monoSamples<RATE||source.monoSamples>MAX||
  Math.abs(source.canonicalFrames-2*source.monoSamples)>1)return null;
 const deps=raw.deps;
 if(raw.version!=="research-beatthis-raw-logit-v1"||!rec(raw.source_identity)||!keys(raw.source_identity,["kind","source_sha256"])||
  raw.source_identity.kind!=="authorized-local-exact"||raw.source_identity.source_sha256!==source.sourceChecksumSha256||raw.pcm_sha256!==source.monoPcmSha256||
  raw.pcm_rate!==RATE||raw.pcm_samples!==source.monoSamples||raw.hop!==HOP||raw.truth!==null||
  raw.model!==BEAT_THIS_SMALL0.model||raw.upstream_checkpoint_sha256!==BEAT_THIS_SMALL0.upstream||raw.converted_numeric_sha256!==BEAT_THIS_SMALL0.converted||
  !rec(deps)||!keys(deps,["beat-this","torch","torchaudio","numpy","soxr","einops","rotary-embedding-torch"])||
  !keys(source.dependencies,Object.keys(deps))||deps["beat-this"]!=="1.1.0"||deps.torch!=="2.11.0+cpu"||deps.torchaudio!=="2.11.0+cpu"||
  !Object.entries(source.dependencies).every(([k,v])=>typeof v==="string"&&v.length>0&&deps[k]===v))return null;
 const b=raw.beat_logits,d=raw.downbeat_logits;
 const valid=(v:unknown):v is number[]=>Array.isArray(v)&&v.length<=Math.ceil(MAX/HOP)+2&&v.every(x=>typeof x==="number"&&Number.isFinite(x)&&Math.fround(x)===x);
 if(!valid(b)||!valid(d)||b.length!==d.length||Math.abs(b.length-(Math.floor(source.monoSamples/HOP)+1))>1)return null;
 const bp=peaks(b,source.monoSamples),dp=peaks(d,source.monoSamples),l=links(bp,dp);
 if(!sameRows(raw.raw_beat_peaks,bp)||!sameRows(raw.raw_downbeat_peaks,dp)||!sameRows(raw.bounded_unique_raw_links,l))return null;
 return {version:"source-semantic-timing-candidates-v1",status:"unverified-model-candidates",source:{...source,dependencies:{...source.dependencies}},model:BEAT_THIS_SMALL0,
 monoRate:RATE,hop:HOP,timestampUncertaintySamples:220,beatLogitsSha256:logitHash(b),downbeatLogitsSha256:logitHash(d),logitFrames:b.length,
 beatPeaks:bp,downbeatPeaks:dp,boundedUniqueRawLinks:l};
}
