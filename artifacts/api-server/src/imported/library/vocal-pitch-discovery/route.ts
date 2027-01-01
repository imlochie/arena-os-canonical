import {isUuid} from "@workspace/arena/lib/api/ids";
import {requireUser} from "@workspace/arena/lib/waveyard/local-context";
import {discoveryVocalPitchProfiles} from "@workspace/arena/lib/waveyard/library/service";
export const runtime="nodejs";
export async function POST(request:Request){
 try{
  const user=await requireUser(); const reader=request.body?.getReader();if(!reader)return Response.json({error:"JSON body required"},{status:400});
  const chunks:Uint8Array[]=[];let n=0;
  for(;;){const r=await reader.read();if(r.done)break;n+=r.value.byteLength;if(n>65536){await reader.cancel();return Response.json({error:"Request too large"},{status:413});}chunks.push(r.value);}
  let body:unknown;try{body=JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));}catch{return Response.json({error:"Invalid JSON"},{status:400});}
  if(!Array.isArray(body)||body.length>64||!body.every(x=>x&&typeof x.trackId==="string"&&isUuid(x.trackId)&&typeof x.stemAssetId==="string"&&isUuid(x.stemAssetId)&&typeof x.sourceId==="string"&&isUuid(x.sourceId)&&typeof x.separationJobId==="string"&&isUuid(x.separationJobId)&&typeof x.sourceChecksumSha256==="string"&&/^[a-f0-9]{64}$/.test(x.sourceChecksumSha256)&&typeof x.stemChecksumSha256==="string"&&/^[a-f0-9]{64}$/.test(x.stemChecksumSha256)&&Number.isSafeInteger(x.frames)&&x.frames>0))return Response.json({error:"Exact track and selected Vocal IDs required"},{status:400});
  return Response.json({profiles:await discoveryVocalPitchProfiles(user.id,body)},{headers:{"cache-control":"no-store"}});
 }catch(e){if(e instanceof Response)return e;throw e;}
}
