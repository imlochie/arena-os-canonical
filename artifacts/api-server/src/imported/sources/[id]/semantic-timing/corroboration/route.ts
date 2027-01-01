import {eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {sourceAssets} from "@workspace/db/waveyardSchema";
import {requireUser,requireProjectRole} from "@workspace/arena/lib/waveyard/local-context";
import {corroborateLocalRhythm,parseRhythmCorroborationSelection} from "@workspace/arena/lib/waveyard/worker-local/semantic-rhythm-corroboration-local";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  const user=await requireUser(),{id}=await params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return Response.json({error:"Source not found."},{status:404});
  const [source]=await db.select().from(sourceAssets).where(eq(sourceAssets.id,id)).limit(1);
  if(!source)return Response.json({error:"Source not found."},{status:404});
  await requireProjectRole(user.id,source.projectId,"owner");
  const reader=request.body?.getReader();if(!reader)return Response.json({error:"Exact selected identities required."},{status:422});
  const pieces:Uint8Array[]=[];let size=0;
  try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>1024){await reader.cancel();return Response.json({error:"Only selected identities are accepted."},{status:422});}pieces.push(next.value);}}
  finally{reader.releaseLock();}
  let selection;try{selection=parseRhythmCorroborationSelection(JSON.parse(Buffer.concat(pieces).toString("utf8")));}catch{}
  if(!selection)return Response.json({error:"Exact selected identities required."},{status:422});
  const result=await corroborateLocalRhythm(source,selection,request.signal);
  await requireProjectRole(user.id,source.projectId,"owner");request.signal.throwIfAborted();
  return Response.json("receipt" in result?result.receipt:{error:result.error},{status:result.status,headers:{"Cache-Control":"private, no-store"}});
 }catch(error){if(error instanceof Response)return error;return Response.json({error:"Local rhythm comparison unavailable."},{status:503});}
}
