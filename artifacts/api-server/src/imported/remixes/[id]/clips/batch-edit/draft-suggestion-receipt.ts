import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
// Process-local receipt: generation writes nothing. Restart invalidates it,
// and manual checked edits remain available. No external telemetry.
const key=randomBytes(32), lifetimeMs=30*60*1000;
const sign=(payload:string)=>createHmac("sha256",key).update(payload).digest();
function valid(rough:number, correction:number, final:number){
 return [rough,correction,final].every(Number.isSafeInteger)&&Math.abs(rough)>=10&&Math.abs(rough)<=5000&&Math.abs(correction)>=10&&Math.abs(correction)<=150&&final===rough+correction&&Math.abs(final)<=5000;
}
export function issueDraftSuggestionReceipt(scope:string,roughDeltaMs:number,correctionMs:number,now=Date.now()){
 const suggestedDeltaMs=roughDeltaMs+correctionMs;
 if(!/^[a-f0-9]{64}$/.test(scope)||!valid(roughDeltaMs,correctionMs,suggestedDeltaMs))return null;
 const payload=Buffer.from(JSON.stringify({v:1,scope,roughDeltaMs,correctionMs,suggestedDeltaMs,issuedAt:now}),"utf8").toString("base64url");
 return payload+"."+sign(payload).toString("base64url");
}
export function checkDraftSuggestionReceipt(token:unknown,scope:string,delta:number,now=Date.now()){
 if(typeof token!=="string"||token.length>1024)return null;
 const parts=token.split(".");
 if(parts.length!==2||!parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null;
 const [payload,mac]=parts,provided=Buffer.from(mac,"base64url"),expected=sign(payload);
 if(provided.length!==expected.length||!timingSafeEqual(provided,expected))return null;
 try{
  const r=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
  if(r.v!==1||r.scope!==scope||!Number.isSafeInteger(r.issuedAt)||r.issuedAt>now||now-r.issuedAt>lifetimeMs||!valid(r.roughDeltaMs,r.correctionMs,r.suggestedDeltaMs)||r.suggestedDeltaMs!==delta)return null;
  return {kind:"explicitly-approved-rhythmic-cleanup-v1" as const,roughDeltaMs:r.roughDeltaMs as number,correctionMs:r.correctionMs as number,suggestedDeltaMs:r.suggestedDeltaMs as number};
 }catch{return null;}
}
