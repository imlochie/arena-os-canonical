import {eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {sourceAssets} from "@workspace/db/waveyardSchema";
import {requireUser,requireProjectRole} from "@workspace/arena/lib/waveyard/local-context";
import {readSemanticTiming,requestSemanticTiming} from "@workspace/arena/lib/waveyard/worker-local/semantic-timing-job";
async function ownedSource(id:string){
 const user=await requireUser();
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Response.json({error:"Source not found."},{status:404});
 const [s]=await db.select().from(sourceAssets).where(eq(sourceAssets.id,id)).limit(1);
 if(!s)throw Response.json({error:"Source not found."},{status:404});
 await requireProjectRole(user.id,s.projectId,"owner");return s;
}
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 try{return Response.json(await readSemanticTiming(await ownedSource((await params).id)));}
 catch(e){if(e instanceof Response)return e;return Response.json({error:"Local timing status unavailable."},{status:503});}
}
async function hasBody(request:Request){
 if(!request.body)return false;
 const reader=request.body.getReader();
 try{for(;;){const next=await reader.read();if(next.done)return false;if(next.value.byteLength){await reader.cancel();return true;}}}
 finally{reader.releaseLock();}
}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{const s=await ownedSource((await params).id);
  if(await hasBody(request))return Response.json({error:"Timing analysis accepts no uploaded input or settings."},{status:422});
  const r=await requestSemanticTiming(s);return Response.json("error" in r?{error:r.error}:{jobId:r.jobId},{status:r.status});
 }catch(e){if(e instanceof Response)return e;return Response.json({error:"Local timing request unavailable."},{status:503});}
}
