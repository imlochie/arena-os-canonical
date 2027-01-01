import {and,asc,desc,eq,gt,inArray} from "drizzle-orm";
import {db} from "@workspace/db";
import {nativeDrumAuditionPreferences as prefs,sourceAssets} from "@workspace/db/waveyardSchema";
import {isUuid} from "@workspace/arena/lib/api/ids";
import {feedbackOwner,feedbackSelection,lockFeedbackOwner,recheckFeedbackOwner,currentFeedbackContext,verifyFeedbackReceipt,preferenceError} from "../mashup/native-drum-feedback";
type Context={params:Promise<{id:string}>};
const reply=(x:unknown)=>Response.json(x,{headers:{"Cache-Control":"private, no-store"}});
const keys=["nativeSourceId","donorSourceId","nativeJobId","donorJobId","bankFingerprint","planFingerprint"];
const values=["fits","does-not-fit"],reasons=["timing-pocket","texture","section","other"];
async function scope(request:Request,c:Context){const ownerId=await feedbackOwner(request),{id:projectId}=await c.params;if(!isUuid(projectId))throw preferenceError("Invalid project.");return {ownerId,projectId};}
export async function GET(request:Request,c:Context){
 try{const {ownerId,projectId}=await scope(request,c),q=new URL(request.url).searchParams;
  if([...q.keys()].some(k=>!keys.includes(k)&&k!=="history"&&k!=="after")||[...q.keys()].some(k=>q.getAll(k).length!==1))return preferenceError("Invalid feedback query.");
  const after=q.get("after"),history=q.get("history")==="1"&&q.size===(after?2:1)&&(!after||isUuid(after)),s=history?null:feedbackSelection(Object.fromEntries(q));
  if(q.has("history")&&!history||q.has("after")&&!history||!history&&!s)return preferenceError("An exact current drum audition is required.");
  return await db.transaction(async tx=>{await lockFeedbackOwner(tx,ownerId,projectId);
   const filters=[eq(prefs.ownerId,ownerId),eq(prefs.projectId,projectId)];
   if(s){const current=await currentFeedbackContext(tx,projectId,s);if(!current)return preferenceError("Selected source or bank changed.",409);filters.push(eq(prefs.contextDigest,current.contextDigest));}
   // Bounded owner history permits erasure even when a prior exact bank is stale.
   if(history&&after)filters.push(gt(prefs.id,after));
   const page=await tx.select({id:prefs.id,nativeSourceId:prefs.nativeSourceId,donorSourceId:prefs.donorSourceId,planFingerprint:prefs.planFingerprint,preference:prefs.preference,reason:prefs.reason,updatedAt:prefs.updatedAt}).from(prefs).where(and(...filters)).orderBy(history?asc(prefs.id):desc(prefs.updatedAt)).limit(history?31:30);
   const rows=page.slice(0,30),nextCursor=history&&page.length>30?rows.at(-1)!.id:null;
   const sourceIds=[...new Set(rows.flatMap(r=>[r.nativeSourceId,r.donorSourceId]))];
   const names=sourceIds.length?await tx.select({id:sourceAssets.id,name:sourceAssets.originalFilename}).from(sourceAssets).where(and(eq(sourceAssets.projectId,projectId),inArray(sourceAssets.id,sourceIds))):[];
   const titles=new Map(names.map(x=>[x.id,x.name]));
   await recheckFeedbackOwner(request,tx,ownerId);
   return reply({preferences:rows.map(r=>({...r,nativeTitle:titles.get(r.nativeSourceId)??"Native source",donorTitle:titles.get(r.donorSourceId)??"Incoming source"})),nextCursor});
  });
 }catch(e){if(e instanceof Response)return e;throw e;}
}
export async function POST(request:Request,c:Context){
 try{const {ownerId,projectId}=await scope(request,c);
  const declared=request.headers.get("content-length");if(declared!==null&&(!/^[0-9]+$/.test(declared)||Number(declared)>8192))return preferenceError("Feedback request too large.",413);
  const text=await request.text();if(Buffer.byteLength(text,"utf8")>8192)return preferenceError("Feedback request too large.",413);
  let raw:unknown;try{raw=JSON.parse(text);}catch{return preferenceError("Invalid feedback.");}
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return preferenceError("Invalid feedback.");
  const x=raw as Record<string,unknown>;
  if(Object.keys(x).some(k=>![...keys,"receipt","preference","reason"].includes(k))||typeof x.preference!=="string"||!values.includes(x.preference)||x.reason!==null&&(typeof x.reason!=="string"||!reasons.includes(x.reason)))return preferenceError("An explicit feedback choice is required.");
  const s=feedbackSelection(x);if(!s)return preferenceError("An exact current drum audition is required.");
  const r=verifyFeedbackReceipt(x.receipt,ownerId,projectId,s);if(!r)return preferenceError("This verified preview expired or changed. Render again.",409);
  const preference=x.preference,reason=x.reason as string|null;
  return await db.transaction(async tx=>{await lockFeedbackOwner(tx,ownerId,projectId);const current=await currentFeedbackContext(tx,projectId,s);
   if(!current||current.contextDigest!==r.contextDigest)return preferenceError("Selected source or bank changed. Render again.",409);
   await recheckFeedbackOwner(request,tx,ownerId);
   if(!verifyFeedbackReceipt(x.receipt,ownerId,projectId,s))return preferenceError("This verified preview expired. Render again.",409);
   const [saved]=await tx.insert(prefs).values({ownerId,projectId,nativeSourceId:s.nativeSourceId,donorSourceId:s.donorSourceId,nativeJobId:s.nativeJobId,donorJobId:s.donorJobId,bankFingerprint:s.bankFingerprint,contextDigest:r.contextDigest,planFingerprint:s.planFingerprint,durationFrames:r.durationFrames,preference,reason})
    .onConflictDoUpdate({target:[prefs.ownerId,prefs.projectId,prefs.contextDigest,prefs.planFingerprint],set:{preference,reason,updatedAt:new Date()}}).returning({id:prefs.id});
   return reply({ok:true,id:saved?.id});
  });
 }catch(e){if(e instanceof Response)return e;throw e;}
}
export async function DELETE(request:Request,c:Context){
 try{const {ownerId,projectId}=await scope(request,c),q=new URL(request.url).searchParams,id=q.get("id");
  if(!id||!isUuid(id)||q.size!==1)return preferenceError("Invalid feedback id.");
  return await db.transaction(async tx=>{await lockFeedbackOwner(tx,ownerId,projectId);
   await recheckFeedbackOwner(request,tx,ownerId);
   const [removed]=await tx.delete(prefs).where(and(eq(prefs.id,id),eq(prefs.ownerId,ownerId),eq(prefs.projectId,projectId))).returning({id:prefs.id});return removed?reply({ok:true}):preferenceError("Feedback not found.",404);
  });
 }catch(e){if(e instanceof Response)return e;throw e;}
}
