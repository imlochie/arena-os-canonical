import {isUuid} from "@workspace/arena/lib/api/ids";
import {and,desc,eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {remixSessions,vocalDraftPreferences,projects} from "@workspace/db/waveyardSchema";
import {LOCAL_OWNER_ID} from "@workspace/arena/lib/waveyard/local-context";
import {assertSameOrigin,authenticatedRequestIdentity} from "@workspace/arena/lib/requestIdentity";
import {requireLocalPrivacyAccess} from "../../../privacy/local-access";
import {refineFittedVocal} from "../clips/batch-edit/refine-fitted-vocal";

type Context={params:Promise<{id:string}>};
const error=(message:string,status=400)=>Response.json({error:message},{status});
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const allowed=new Set(["expectedVersion","clipId","timelineDeltaMs","fingerprint","suggestionReceipt","auditionStartMs","originalAuditionStartMs","offsetAuditionStartMs","preference","reason"]);
const prefs=["original","offset","neither"], reasons=["timing-pocket","breathing-phrasing","ending","other"];
const integer=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x);
function parse(x:unknown){
 if(!x||typeof x!=="object"||Array.isArray(x))return null;
 const b=x as Record<string,unknown>;
 if(Object.keys(b).some(k=>!allowed.has(k))||
  !integer(b.expectedVersion)||b.expectedVersion<1||typeof b.clipId!=="string"||!isUuid(b.clipId)||
  !integer(b.timelineDeltaMs)||Math.abs(b.timelineDeltaMs)<10||Math.abs(b.timelineDeltaMs)>5000||!sha(b.fingerprint)||
  b.suggestionReceipt!==undefined&&(typeof b.suggestionReceipt!=="string"||b.suggestionReceipt.length>16384)||
  !integer(b.auditionStartMs)||b.auditionStartMs<0||b.auditionStartMs>900000||b.originalAuditionStartMs!==b.auditionStartMs||b.offsetAuditionStartMs!==b.auditionStartMs||
  typeof b.preference!=="string"||!prefs.includes(b.preference)||b.reason!==null&&(typeof b.reason!=="string"||!reasons.includes(b.reason)))return null;
 return b;
}
async function owner(request:Request,context:Context){
 // This private preference route does not inherit the broad development
 // owner shim. Either the protected packaged loopback or a verified
 // passkey session is required. An internal bearer is not owner identity.
 let userId:string;
 try{assertSameOrigin(request);}catch{throw error("Cross-origin preference request denied.",403);}
 if(requireLocalPrivacyAccess(request)===null)userId=LOCAL_OWNER_ID;
 else{try{userId=(await authenticatedRequestIdentity(request)).ownerId;}catch{throw error("Authentication required.",401);}}
 const {id}=await context.params;
 if(!isUuid(id))throw error("Invalid arrangement id.");
 const [row]=await db.select({remix:remixSessions}).from(remixSessions).innerJoin(projects,eq(projects.id,remixSessions.projectId))
  .where(and(eq(remixSessions.id,id),eq(remixSessions.ownerId,userId),eq(projects.ownerId,userId))).limit(1);
 if(!row)throw error("Arrangement not found.",404);
 return {userId,remix:row.remix};
}
const scope=(userId:string,remix:typeof remixSessions.$inferSelect)=>and(eq(vocalDraftPreferences.ownerId,userId),eq(vocalDraftPreferences.remixSessionId,remix.id),eq(vocalDraftPreferences.projectId,remix.projectId));
export async function GET(request:Request,context:Context){
 try{
  const {userId,remix}=await owner(request,context),fingerprint=new URL(request.url).searchParams.get("fingerprint");
  if(fingerprint!==null&&!sha(fingerprint))return error("Invalid comparison fingerprint.");
  const where=scope(userId,remix);
  const rows=await db.select().from(vocalDraftPreferences).where(fingerprint?and(where,eq(vocalDraftPreferences.proposalFingerprint,fingerprint)):where)
   .orderBy(desc(vocalDraftPreferences.updatedAt)).limit(200);
  return Response.json({preferences:rows},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){if(e instanceof Response)return e;throw e;}
}
export async function POST(request:Request,context:Context){
 try{
  const {userId,remix}=await owner(request,context),body=parse(await request.json().catch(()=>null));
  if(!body)return error("A checked comparison, same cue and structured preference are required.");
  return await db.transaction(async tx=>{
   const [project]=await tx.select({ownerId:projects.ownerId}).from(projects).where(eq(projects.id,remix.projectId)).for("share").limit(1);
   if(project?.ownerId!==userId)return error("Arrangement not found.",404);
   const [locked]=await tx.select().from(remixSessions).where(eq(remixSessions.id,remix.id)).for("update").limit(1);
   if(!locked||locked.ownerId!==userId||locked.projectId!==remix.projectId||locked.version!==body.expectedVersion)return error("The arrangement changed. Check and listen again.",409);
   return refineFittedVocal(tx,locked,userId,[String(body.clipId)],{...body,operation:"refine-feedback"});
  });
 }catch(e){if(e instanceof Response)return e;throw e;}
}
export async function DELETE(request:Request,context:Context){
 try{
  const {userId,remix}=await owner(request,context),id=new URL(request.url).searchParams.get("id");
  if(!id||!isUuid(id))return error("Invalid preference id.");
  const [removed]=await db.delete(vocalDraftPreferences).where(and(scope(userId,remix),eq(vocalDraftPreferences.id,id))).returning({id:vocalDraftPreferences.id});
  return removed?Response.json({ok:true}):error("Preference not found.",404);
 }catch(e){if(e instanceof Response)return e;throw e;}
}
