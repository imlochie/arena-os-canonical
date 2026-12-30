import {isUuid} from "@workspace/arena/lib/api/ids";
import {requireUser} from "@workspace/arena/lib/waveyard/local-context";
import {backfillSelectedDrumTexture} from "@workspace/arena/lib/waveyard/library/selected-drum-texture-backfill";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  const user=await requireUser(),{id}=await params;
  if(!isUuid(id))return Response.json({error:"Invalid track id."},{status:400});
  let body:unknown;try{body=await request.json();}catch{return Response.json({error:"Body must be JSON."},{status:400});}
  const stemAssetId=body&&typeof body==="object"&&"stemAssetId" in body?body.stemAssetId:null;
  if(typeof stemAssetId!=="string"||!isUuid(stemAssetId))return Response.json({error:"An exact selected drum stem id is required."},{status:400});
  const r=await backfillSelectedDrumTexture(user.id,id,stemAssetId);
  return Response.json(r,{status:r.status==="not-found"?404:r.status==="busy"||r.status==="stale"?409:200});
 }catch(e){if(e instanceof Response)return e;throw e;}
}
