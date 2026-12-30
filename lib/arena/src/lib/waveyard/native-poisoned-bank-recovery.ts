/** Explicit, complete ordinary-bank recovery permission. Only canonical
 * PCM geometry and the exact selected immutable separation cohort qualify. */
export type RecoveryStemBinding={id:string;sourceAssetId:string;separationJobId:string;role:string;checksumSha256:string;frames:number};
export type OrdinaryRecoveryBank={sourceAssetId:string;stems:RecoveryStemBinding[];localRangeAvailable?:true};
const SHA=/^[a-f0-9]{64}$/;
export const MAX_RECOVERY_FRAMES=44100*900;
export function recoveryStemBinding(raw:unknown):RecoveryStemBinding|null{
 if(!raw||typeof raw!=="object")return null;
 const x=raw as Record<string,unknown>;
 if(["id","sourceAssetId","separationJobId","role","checksumSha256"].some(k=>typeof x[k]!=="string"||!(x[k] as string).length||String(x[k]).length>128)||
  !["vocals","drums","bass","other","guitar","piano"].includes(x.role as string)||!SHA.test(x.checksumSha256 as string)||
  !Number.isSafeInteger(x.frames)||Number(x.frames)<=0||Number(x.frames)>MAX_RECOVERY_FRAMES)return null;
 return {id:x.id as string,sourceAssetId:x.sourceAssetId as string,separationJobId:x.separationJobId as string,role:x.role as string,checksumSha256:x.checksumSha256 as string,frames:x.frames as number};
}
export function recoveryBindingKey(b:RecoveryStemBinding){return JSON.stringify(recoveryStemBinding(b));}
export function validOrdinaryRecoveryBank(raw:OrdinaryRecoveryBank):boolean{
 const x=raw.stems.map(recoveryStemBinding);
 const roles=x.map(b=>b?.role).sort().join(",");
 return x.every(b=>b&&b.sourceAssetId===raw.sourceAssetId&&b.separationJobId===x[0]?.separationJobId&&b.frames===x[0]?.frames)&&
 (roles==="bass,drums,other,vocals"||roles==="bass,drums,guitar,other,piano,vocals")&&new Set(x.map(b=>b?.id)).size===x.length;
}
export function ordinaryRecoveryBankFor(item:{sourceAssetId:string|null;mixCorrectionAssetId?:string|null;stems:readonly {id:string;stemType:string;engine:string;checksumSha256?:string;separationJobId?:string;localExactPcmRange?:true;pcmGeometry?:{frames:number;sampleRate:number;channels:number}}[];playback?:{kind:string;assetIds:readonly string[]}|null}|null):OrdinaryRecoveryBank|null{
 if(!item?.sourceAssetId||item.mixCorrectionAssetId||item.playback?.kind!=="stems")return null;
 const stems:RecoveryStemBinding[]=[];
 for(const s of item.stems){
  if(s.engine==="passthrough-unseparated"||s.pcmGeometry?.sampleRate!==44100||s.pcmGeometry.channels!==2)return null;
  const b=recoveryStemBinding({id:s.id,sourceAssetId:item.sourceAssetId,separationJobId:s.separationJobId,role:s.stemType,checksumSha256:s.checksumSha256,frames:s.pcmGeometry.frames});
  if(!b)return null;stems.push(b);
 }
 const bank={sourceAssetId:item.sourceAssetId,stems,...(item.stems.every(s=>s.localExactPcmRange===true)?{localRangeAvailable:true as const}:{})};
 return validOrdinaryRecoveryBank(bank)&&JSON.stringify(stems.map(s=>s.id).sort())===JSON.stringify([...item.playback.assetIds].sort())?bank:null;
}
export function ordinaryRecoveryBankKey(bank:OrdinaryRecoveryBank){return JSON.stringify({sourceAssetId:bank.sourceAssetId,stems:[...bank.stems].sort((a,b)=>a.id.localeCompare(b.id)).map(recoveryStemBinding)});}
export function exactOrdinaryRecoveryBank(banks:readonly OrdinaryRecoveryBank[],ids:readonly string[]):OrdinaryRecoveryBank|null{
 const key=JSON.stringify([...ids].sort());
 const matching=banks.filter(b=>validOrdinaryRecoveryBank(b)&&JSON.stringify(b.stems.map(s=>s.id).sort())===key);
 if(!matching.length||matching.some(b=>ordinaryRecoveryBankKey(b)!==ordinaryRecoveryBankKey(matching[0]!)))return null;
 return matching[0]!;
}
