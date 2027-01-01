import {createHash} from "node:crypto";
import {DESKTOP_ANALYSIS_ENGINE,DESKTOP_ANALYSIS_ENGINE_VERSION} from "@workspace/arena/lib/waveyard/types/analysis-provenance";

/** Only call after project authorization and current byte verification. This
 * process-local cache contains derived analysis, never source/stem PCM. */
export function verifiedNativeAnalysisKey(scope:{userId:string;projectId:string},stage:"source-clock"|"role-fit",verifiedMetadata:unknown):string{
 return createHash("sha256").update(JSON.stringify(["waveyard-native-analysis-v1",DESKTOP_ANALYSIS_ENGINE,DESKTOP_ANALYSIS_ENGINE_VERSION,scope.userId,scope.projectId,stage,verifiedMetadata])).digest("hex");
}

/** Bounded by entry count, age and a conservative per-entry metadata budget.
 * Cloning protects both callers and later requests against mutable arrays. */
export class NativeAnalysisCache<T>{
 private readonly entries=new Map<string,{metadata:T;createdAt:number}>();
 constructor(private readonly limit=8,private readonly ttlMs=10*60_000,private readonly now=Date.now,private readonly maxMetadataChars=1_000_000){
  if(!Number.isSafeInteger(limit)||limit<1||!Number.isFinite(ttlMs)||ttlMs<=0||!Number.isSafeInteger(maxMetadataChars)||maxMetadataChars<1)throw Error("Invalid native analysis cache bounds.");
 }
 get(key:string):T|undefined{
  const entry=this.entries.get(key);
  if(!entry)return undefined;
  if(this.now()-entry.createdAt>=this.ttlMs){this.entries.delete(key);return undefined;}
  this.entries.delete(key);this.entries.set(key,entry);
  return structuredClone(entry.metadata);
 }
 remember(key:string,compute:()=>T,cacheable:(value:T)=>boolean):T{
  const hit=this.get(key);if(hit!==undefined)return hit;
  const value=compute();
  if(cacheable(value)){
   // Reject binary buffers/typed arrays even if an accidental future caller
   // passes them inside a larger object. All current results are plain data.
   let containsBinary=false;
   const serialised=JSON.stringify(value,(_key,node:unknown)=>{
    if(node&&typeof node==="object"&&!Array.isArray(node)&&Object.getPrototypeOf(node)!==Object.prototype){
     containsBinary=true;return null;
    }
    return node;
   });
   if(containsBinary||serialised===undefined||serialised.length>this.maxMetadataChars)return value;
   const metadata=structuredClone(value);
   while(this.entries.size>=this.limit)this.entries.delete(this.entries.keys().next().value!);
   this.entries.set(key,{metadata,createdAt:this.now()});
  }
  return value;
 }
}

/** Only a successfully rendered, checksum-current plan may reuse its master
 * scalar. No decoded source, prepared stem, or preview PCM is cached here. */
export type NativeMasterGainMetadata={frames:number;masterGain:number};
export function verifiedNativeMasterGainKey(scope:{userId:string;projectId:string},planFingerprint:string,verifiedRoles:unknown):string{
 return verifiedNativeAnalysisKey(scope,"role-fit",["native-static-master-v1",planFingerprint,verifiedRoles]);
}
export function cachedNativeMasterGain(cache:NativeAnalysisCache<NativeMasterGainMetadata>,key:string,frames:number):number|null{
 const value=cache.get(key);
 return value&&Number.isSafeInteger(frames)&&frames>0&&value.frames===frames&&Number.isFinite(value.masterGain)&&value.masterGain>0&&value.masterGain<=1?value.masterGain:null;
}

/** Exact current source and selected-bank drum identity. Call only after the
 * request independently verified its bytes as in verifiedNativeAnalysisKey. */
export function verifiedVocalConflictFamilyKey(scope:{userId:string;projectId:string},kind:"incoming-alias"|"native-ordinary",clock:{sourceId:string;sourceChecksumSha256:string;frames:number;bpm:number},drumChecksumSha256:string){
 return verifiedNativeAnalysisKey(scope,"source-clock",["native-vocal-rate-conflict-family-v1",kind,clock.sourceId,clock.sourceChecksumSha256,drumChecksumSha256,clock.frames,clock.bpm]);
}
export function verifiedVocalConflictVoiceKey(scope:{userId:string;projectId:string},donorFamily:unknown,verifiedVoiceRole:unknown){
 return verifiedNativeAnalysisKey(scope,"role-fit",["native-vocal-rate-conflict-voice-v1",donorFamily,verifiedVoiceRole]);
}
