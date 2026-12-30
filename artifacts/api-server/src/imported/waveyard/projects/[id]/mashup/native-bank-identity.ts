import {createHash} from "node:crypto";
const FOUR=["bass","drums","other","vocals"] as const;
const DEEP=["bass","drums","guitar","other","piano","vocals"] as const;
type StemIdentity={id:string;sourceAssetId:string;separationJobId:string;stemType:string;checksumSha256:string;sampleRate:number;channels:number};
type Bank={info:{source:string;separationJobId?:string};allStems:readonly StemIdentity[]};
const digest=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
/** A production Standard worker can store a source-minus-stems residual
 * alongside its four physical roles. It is not a fifth instrument, nor an
 * audible part of native stem swap. Ignore only the exact documented hidden
 * correction row with a completed source-bound manifest. Other or malformed
 * additional roles remain unsupported. No stored asset is changed. */
export function nativePhysicalBankRows<T extends StemIdentity&{engine?:string;model?:string;modelVersion?:string;format?:string;codec?:string;projectId?:string}>(
 sourceId:string,job:{id:string;model:string;metadata:string|null},rows:readonly T[]):T[]{
 const unchanged=()=>[...rows];
 if(job.model!=="stems_4"||rows.length!==5)return unchanged();
 const correction=rows.filter(s=>s.stemType==="mix-correction"),physical=rows.filter(s=>s.stemType!=="mix-correction");
 if(correction.length!==1||physical.length!==4||!FOUR.every(role=>physical.filter(s=>s.stemType===role).length===1))return unchanged();
 const x=correction[0]!;
 if(x.engine!=="waveyard-source-residual"||x.model!=="source-minus-separated-stems"||x.modelVersion!=="1"||x.format!=="wav"||x.codec!=="pcm_s16le"||
  x.sourceAssetId!==sourceId||x.separationJobId!==job.id||x.channels!==2||x.sampleRate!==44100||!/^[a-f0-9]{64}$/.test(x.checksumSha256)||
  physical.some(s=>s.sourceAssetId!==sourceId||s.separationJobId!==job.id||s.projectId!==x.projectId||s.id===x.id))return unchanged();
 try{
  const m=JSON.parse(job.metadata??"{}");
  if(typeof m.sourceChecksumSha256!=="string"||!/^[a-f0-9]{64}$/.test(m.sourceChecksumSha256)||
    m.mixCorrection?.available!==true||m.mixCorrection?.hidden!==true||!Number.isFinite(m.mixCorrection.gain)||m.mixCorrection.gain<=0||m.mixCorrection.gain>1||
    m.outputCount!==4||!Array.isArray(m.stems)||m.stems.length!==4||!FOUR.every(r=>m.stems.includes(r)))return unchanged();
 }catch{return unchanged();}
 return physical;
}
export function describeNativeAuditionBank(sourceId:string,bank:Bank){
 const roles=bank.allStems.map(s=>s.stemType).sort(),job=bank.info.separationJobId;
 const exact=(expected:readonly string[])=>roles.length===expected.length&&roles.every((r,i)=>r===expected[i]);
 const kind=exact(FOUR)?"four":exact(DEEP)?"deep":"unsupported";
 const valid=kind!=="unsupported"&&bank.info.source==="separated"&&job&&
  new Set(bank.allStems.map(s=>s.id)).size===roles.length&&
  (kind!=="deep"||new Set(bank.allStems.map(s=>s.checksumSha256)).size===roles.length)&&
  bank.allStems.every(s=>s.sourceAssetId===sourceId&&s.separationJobId===job&&/^[a-f0-9]{64}$/i.test(s.checksumSha256)&&s.sampleRate===44100&&s.channels===2);
 return {sourceId,kind:valid?kind:"unsupported" as const,roles,...(valid?{jobId:job}:{}),
  fingerprint:valid?digest([sourceId,job,[...bank.allStems].sort((a,b)=>a.stemType.localeCompare(b.stemType)).map(s=>[s.stemType,s.id,s.checksumSha256,s.sampleRate,s.channels])]):null};
}
export function describeNativeAuditionBanks(vocalsId:string,vocalBank:Bank,bedId:string,bedBank:Bank){
 const vocal=describeNativeAuditionBank(vocalsId,vocalBank),bed=describeNativeAuditionBank(bedId,bedBank);
 return {vocal,bed,nativeBankFingerprint:vocal.fingerprint&&bed.fingerprint?digest([vocal.fingerprint,bed.fingerprint]):null};
}

/** Check the caller's actual keys before default retain entries hide unsupported roles. */
export function explicitNativeRolesMatch(value:unknown,deepBacking:boolean):boolean{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const allowed:readonly string[]=deepBacking?DEEP:FOUR;
 return Object.keys(value).every(role=>role!=="vocals"&&allowed.includes(role));
}