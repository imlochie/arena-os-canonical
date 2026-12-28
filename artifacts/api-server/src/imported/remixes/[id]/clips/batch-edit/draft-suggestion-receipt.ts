import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
// Process-local receipt: generation writes nothing. Restart invalidates it,
// and manual checked edits remain available. No external telemetry.
const key=randomBytes(32), lifetimeMs=30*60*1000, maxTokenLength=8192;
const sign=(payload:string)=>createHmac("sha256",key).update(payload).digest();
type Witness="raw-spectral"|"independent-grid-and-three-two-drum"|"local-original-and-drums-heldout";
type Row={n:number;eligible:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
export type DraftSuggestionEvidence={leadWitness:Witness;donorWitness:Witness;proof:{beats:Row[];sourceAttacks:Row[];preparedAttacks:Row[]}};
function valid(rough:number, correction:number, final:number){
 return [rough,correction,final].every(Number.isSafeInteger)&&Math.abs(rough)>=10&&Math.abs(rough)<=5000&&Math.abs(correction)>=10&&Math.abs(correction)<=150&&final===rough+correction&&Math.abs(final)>=10&&Math.abs(final)<=5000;
}
// Keep only bounded, numeric server-derived evidence. It records the
// planner's proof, not a listening rating or permission to retime later.
function evidenceOf(value:unknown):DraftSuggestionEvidence|null{
 if(!value||typeof value!=="object")return null;
 const e=value as DraftSuggestionEvidence;
 const witnesses=["raw-spectral","independent-grid-and-three-two-drum","local-original-and-drums-heldout"];
 if(!witnesses.includes(e.leadWitness)||!witnesses.includes(e.donorWitness)||!e.proof)return null;
 const local=e.leadWitness==="local-original-and-drums-heldout";
 if(local!==(e.donorWitness==="local-original-and-drums-heldout"))return null;
 const groups=[e.proof.beats,e.proof.sourceAttacks,e.proof.preparedAttacks];
 const parts=groups[0]?.length;
 if((parts!==2&&parts!==4)||(local&&parts!==4)||groups.some(g=>!Array.isArray(g)||g.length!==parts))return null;
 const rows=groups.map(g=>g.map(r=>{
  if(!r||!Number.isSafeInteger(r.n)||!Number.isSafeInteger(r.eligible)||r.n<1||r.eligible<r.n||r.eligible>20000||
    ![r.beforeMeanMs,r.afterMeanMs,r.beforeP90Ms,r.afterP90Ms].every(x=>Number.isFinite(x)&&x>=0&&x<=1500))return null;
  return {n:r.n,eligible:r.eligible,beforeMeanMs:r.beforeMeanMs,afterMeanMs:r.afterMeanMs,beforeP90Ms:r.beforeP90Ms,afterP90Ms:r.afterP90Ms};
 }));
 if(rows.some(g=>g.some(r=>r===null)))return null;
 const [beats,sourceAttacks,preparedAttacks]=rows as Row[][];
 return {leadWitness:e.leadWitness,donorWitness:e.donorWitness,proof:{beats:beats!,sourceAttacks:sourceAttacks!,preparedAttacks:preparedAttacks!}};
}
export function issueDraftSuggestionReceipt(scope:string,roughDeltaMs:number,correctionMs:number,evidence:DraftSuggestionEvidence,now=Date.now()){
 const suggestedDeltaMs=roughDeltaMs+correctionMs,verified=evidenceOf(evidence);
 if(!/^[a-f0-9]{64}$/.test(scope)||!valid(roughDeltaMs,correctionMs,suggestedDeltaMs)||!verified||!Number.isSafeInteger(now))return null;
 const payload=Buffer.from(JSON.stringify({v:2,scope,roughDeltaMs,correctionMs,suggestedDeltaMs,issuedAt:now,evidence:verified}),"utf8").toString("base64url");
 const token=payload+"."+sign(payload).toString("base64url");
 return token.length<=maxTokenLength?token:null;
}
export function checkDraftSuggestionReceipt(token:unknown,scope:string,delta:number,now=Date.now()){
 if(typeof token!=="string"||token.length>maxTokenLength)return null;
 const parts=token.split(".");
 if(parts.length!==2||!parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null;
 const [payload,mac]=parts,provided=Buffer.from(mac,"base64url"),expected=sign(payload);
 if(provided.length!==expected.length||!timingSafeEqual(provided,expected))return null;
 try{
  const r=JSON.parse(Buffer.from(payload,"base64url").toString("utf8")),evidence=evidenceOf(r.evidence);
  if(r.v!==2||r.scope!==scope||!Number.isSafeInteger(r.issuedAt)||r.issuedAt>now||now-r.issuedAt>lifetimeMs||!valid(r.roughDeltaMs,r.correctionMs,r.suggestedDeltaMs)||r.suggestedDeltaMs!==delta||!evidence)return null;
  return {kind:"explicitly-approved-rhythmic-cleanup-v2" as const,roughDeltaMs:r.roughDeltaMs as number,correctionMs:r.correctionMs as number,suggestedDeltaMs:r.suggestedDeltaMs as number,evidenceScope:scope,evidence};
 }catch{return null;}
}
