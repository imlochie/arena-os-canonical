import {createHash} from "node:crypto";
const FOUR=["bass","drums","other","vocals"] as const;
const DEEP=["bass","drums","guitar","other","piano","vocals"] as const;
type StemIdentity={id:string;sourceAssetId:string;separationJobId:string;stemType:string;checksumSha256:string;sampleRate:number;channels:number};
type Bank={info:{source:string;separationJobId?:string};allStems:readonly StemIdentity[]};
const digest=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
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