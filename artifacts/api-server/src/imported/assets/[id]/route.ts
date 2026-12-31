import {validSavedInitialProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-snapshot";
import {readVerifiedNativeRecoveryRange} from "../recovery-range";
import {recoveryStemBinding} from "@workspace/arena/lib/waveyard/native-poisoned-bank-recovery";
import { isUuid } from "@workspace/arena/lib/api/ids";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { eq,desc } from "drizzle-orm";
import { createHash } from "node:crypto";
import {preparedRangeBindingMatches} from "@workspace/arena/lib/waveyard/studio/prepared-range-binding";
import { decodeWav16 } from "@workspace/arena/lib/waveyard/mixer/synth";
import { clipTempoMapMatches,parseSavedClipTimingMaps,type PersistedClipTempoMap,prepareWholeRoleSource,preparedRoleModeMatchesStem,taperPreparedRoleRange,preparedRoleSourceRange } from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import { db } from "@workspace/db";
import {
  sourceAssets,
  stemAssets,
  remixClips,remixTracks,remixSessions,remixVersions,
} from "@workspace/db/waveyardSchema";
import { getStorage } from "@workspace/arena/lib/waveyard/storage";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";

import {prepareSelectedVocalQuietReplayRole} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-replay";
import { replayKeptLeadClip } from "@workspace/arena/lib/waveyard/library/kept-lead-replay";
import { preparedRoleRanges, preparedRoleKey, PREPARED_MAX_BYTES, PREPARED_RAM_BYTES } from "../prepared-role-range-cache";

/** Only saved authorized clip bindings can use the prepared-role cache. */
async function preparedRoleRange(userId:string,stem:typeof stemAssets.$inferSelect,search:URLSearchParams){
  const clipId=search.get("nativeClip");
  const fromRaw=search.get("fromFrame"),toRaw=search.get("toFrame");
  const from=Number(fromRaw),to=Number(toRaw);
  if(!clipId||!isUuid(clipId)||fromRaw===null||toRaw===null||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)
    ||from<0||to<=from||to-from>44100*15)return Response.json({error:"Invalid prepared audio range."},{status:400});
  const [row]=await db.select({clip:remixClips,track:remixTracks,remix:remixSessions})
    .from(remixClips).innerJoin(remixTracks,eq(remixClips.remixTrackId,remixTracks.id))
    .innerJoin(remixSessions,eq(remixTracks.remixSessionId,remixSessions.id)).where(eq(remixClips.id,clipId)).limit(1);
  if(!row||row.clip.stemAssetId!==stem.id||row.track.stemAssetId!==stem.id)
    return Response.json({error:"Prepared clip not found for this asset."},{status:404});
  // Asset access AND remix access are independently checked: a Studio
  // session can link an existing Library stem in a different project.
  await requireProjectRole(userId,row.remix.projectId,"viewer");
  const [version]=await db.select({snapshot:remixVersions.snapshot}).from(remixVersions)
    .where(eq(remixVersions.remixSessionId,row.remix.id)).orderBy(desc(remixVersions.createdAt)).limit(1);
  const [original]=await db.select().from(sourceAssets).where(eq(sourceAssets.id,stem.sourceAssetId)).limit(1);
  let map:PersistedClipTempoMap|undefined;
  try {
    const plan=JSON.parse(version?.snapshot??"{}").mashupPlan;
    if(!validSavedInitialProtectedVocalTiming(plan))throw Error("Invalid saved local vocal timing provenance.");
    if(plan?.structuralVocalOutroSha256!==undefined&&createHash("sha256").update(JSON.stringify(plan.nativeRolePlan??null)).digest("hex")!==plan.structuralVocalOutroSha256)throw Error("Invalid structural outro fingerprint.");
    if(plan?.structuredBassPreparationSha256!==undefined&&createHash("sha256").update(JSON.stringify(plan.nativeRolePlan??null)).digest("hex")!==plan.structuredBassPreparationSha256)throw Error("Invalid structured Bass preparation fingerprint.");
    map=parseSavedClipTimingMaps(plan?.clipTimingMaps,new Set([clipId]),plan?.requiredKeptLeadClipIds,plan?.requiredSelectedVocalQuietClipIds,{receipt:plan?.selectedVocalQuietReplay,receiptSha256:plan?.selectedVocalQuietReplaySha256},{plan:plan?.nativeRolePlan,sha256:plan?.structuralVocalOutroSha256,ids:plan?.requiredStructuralVocalOutroClipIds,bassSha256:plan?.structuredBassPreparationSha256,bassClipId:plan?.structuredBassPreparationClipId})?.get(clipId);
  }catch{}
  if(!map?.preparedRole||!original||original.projectId!==stem.projectId||stem.channels!==2||stem.format?.toLowerCase()!=="wav"||
    !row.clip.tempoSyncEnabled||row.clip.sourceRate!==null||row.clip.pitchShiftSemitones!==map.preparedRole.pitchSemitones||
    !clipTempoMapMatches(map,{clipId,remixTrackId:row.track.id,stemAssetId:stem.id,sourceAssetId:stem.sourceAssetId,
      sourceChecksumSha256:original.checksumSha256,stemChecksumSha256:stem.checksumSha256??"",
      sourceOffsetMs:row.clip.sourceOffsetMs,timelineStartMs:row.clip.timelineStartMs,durationMs:row.clip.durationMs,
      sessionTempoBpm:row.remix.tempoBpm,stemDurationMs:stem.durationSeconds*1000,stemDurationIsRounded:true}))
    return Response.json({error:"Saved prepared role no longer matches its original stem and clip."},{status:422});
  if(!preparedRangeBindingMatches(map,search.get("preparedBinding"),search.get("expectedVersion"),row.remix.version))return Response.json({error:"This prepared preview is stale. Reopen or recheck the arrangement."},{status:409});
  const p=map.preparedRole,ratio=map.uniformStretchRatio!;
  const kept=p.keptReplay,quiet=p.selectedVocalQuietReplay;
  const quietClip=quiet?.receipt.clips.find(c=>c.clipId===quiet.clipId);
  if(quiet&&(!quietClip||quietClip.role!==stem.stemType||row.remix.projectId!==stem.projectId||
    createHash("sha256").update(JSON.stringify(quiet.receipt)).digest("hex")!==quiet.receiptSha256))
    return Response.json({error:"Selected quiet replay identity is invalid."},{status:422});
  if(row.remix.projectId!==stem.projectId&&!kept)return Response.json({error:"Prepared clip not found for this asset."},{status:404});
  const exactKeptClip=kept?.receipt.clips.find(c=>c.clipId===kept.clipId);
  if(kept&&(!exactKeptClip||exactKeptClip.role!==stem.stemType||
    createHash("sha256").update(JSON.stringify(kept.receipt)).digest("hex")!==kept.receiptSha256))
    return Response.json({error:"Accepted lead replay identity is invalid."},{status:422});
  if(!preparedRoleModeMatchesStem(p.renderMode,stem.stemType)||p.quietPhraseRotation&&stem.stemType!=="vocals"||p.nativeRepeatStartFrame!==undefined&&!["drums","bass","other"].includes(stem.stemType))return Response.json({error:"Prepared role version does not match the fitted stem."},{status:422});
  if(to>p.clipFrames||p.sourceFrames*8>PREPARED_MAX_BYTES||p.preparedFrames*8>PREPARED_MAX_BYTES)
    return Response.json({error:"Prepared role exceeds the server preview budget or clip range."},{status:422});
  // A quiet arrangement's vocal cycle, release and echo all crop one exact
  // unscaled prepared lane. Cache that lane once, not separately per clip.
  const quietFrames=quietClip&&quiet?quietClip.role==="vocals"?quiet.receipt.previewFrames:quietClip.sourceFrames:null;
  if(quietFrames!==null&&quietFrames*8>PREPARED_MAX_BYTES)return Response.json({error:"Selected quiet replay exceeds the preview budget."},{status:422});
  const key=quiet?JSON.stringify(["selected-vocal-quiet-replay-v1",stem.id,stem.checksumSha256,quiet.receiptSha256]):kept?JSON.stringify(["kept-lead-replay-v1",stem.id,stem.checksumSha256,kept.clipId,kept.receiptSha256]):
    preparedRoleKey(stem.id,stem.checksumSha256!,ratio,p.pitchSemitones,p.renderMode,p.sourceFrames,p.preparedFrames,p.warpPoints,p.quietPhraseRotation);
  const sourceRange=quietClip?{from:quietClip.timelineStartFrame+from,to:quietClip.timelineStartFrame+to}:preparedRoleSourceRange(p,from,to);
  if(!sourceRange)return Response.json({error:"Invalid prepared role slice."},{status:422});
  const range=await preparedRoleRanges.read({key,sourceFrames:p.sourceFrames,preparedFrames:quietFrames??p.preparedFrames,
    pitchSemitones:p.pitchSemitones,from:sourceRange.from,to:sourceRange.to,
    ...(quiet&&quietFrames!==null&&quietClip?.role==="vocals"?{workingBytes:256*1024*1024+p.sourceFrames*8*3+quietFrames*8*3}:{}),
    ...(kept?{workingBytes:512*1024*1024+p.sourceFrames*8*3+(kept.receipt.schedule.sourceFrames+kept.receipt.schedule.outputFrames)*8*4}:{}),
    prepare:async()=>{
      // WAV16 is half the decoded stereo Float32 size. Keep a bounded extra
      // allowance for a legitimate WAV header / metadata.
      const bytes=await getStorage().getBuffer(stem.storageKey,Math.max(PREPARED_RAM_BYTES,p.sourceFrames*4+1024*1024));
      if(createHash("sha256").update(bytes).digest("hex")!==stem.checksumSha256)throw Error("Prepared stem checksum mismatch.");
      const decoded=decodeWav16(bytes);
      if(!decoded||decoded.sampleRate!==44100||decoded.channels!==2||decoded.frames!==p.sourceFrames)throw Error("Prepared stem frame clock mismatch.");
      if(quiet){
        const rendered=prepareSelectedVocalQuietReplayRole(quiet.receipt,{sourceId:original.id,stemAssetId:stem.id,
          sourceChecksumSha256:original.checksumSha256,stemChecksumSha256:stem.checksumSha256!,pcm:decoded.samples});
        if(!rendered||rendered.pcm.length!==quietFrames!*2)throw Error("Selected quiet replay could not reconstruct the exact role.");
        return rendered.pcm;
      }
      if(kept){
        const rendered=replayKeptLeadClip(kept.receipt,kept.clipId,{sourceAssetId:original.id,stemAssetId:stem.id,
          sourceChecksum:original.checksumSha256,stemChecksum:stem.checksumSha256!,pcm:decoded.samples});
        if(!rendered||rendered.length!==p.preparedFrames*2)throw Error("Accepted lead replay could not reconstruct the exact clip.");
        return rendered;
      }
      return prepareWholeRoleSource(decoded.samples,ratio,p.pitchSemitones,p.renderMode,p.warpPoints,p.quietPhraseRotation);
    }});
  if(range.status!==200)return Response.json({error:range.error},{status:range.status});
  const slice=taperPreparedRoleRange(range.samples,p,from,to);
  if(!slice)return Response.json({error:"Prepared role crop could not be reconstructed."},{status:422});
  // Explicit little endian payload for browsers; no PCM16 requantization.
  const bytes=new ArrayBuffer(slice.length*4),view=new DataView(bytes);
  for(let i=0;i<slice.length;i++)view.setFloat32(i*4,slice[i]!,true);
  return new Response(bytes,{headers:{"Content-Type":"application/octet-stream","Content-Length":String(bytes.byteLength),
    "Cache-Control":"private, no-store","X-Waveyard-Prepared-Frames":String(to-from),"X-Waveyard-Sample-Rate":"44100"}});
}
export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(); const { id } = await params; 
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    const [stem] = await db.select().from(stemAssets).where(eq(stemAssets.id, id)).limit(1);
    const [source] = stem ? [undefined] : await db.select().from(sourceAssets).where(eq(sourceAssets.id, id)).limit(1);
    const asset = stem ?? source;
    if (!asset) return Response.json({ error: "Audio asset not found." }, { status: 404 });
    await requireProjectRole(user.id, asset.projectId, "viewer");
    const search=new URL(request.url).searchParams;
    if(search.has("nativeRecovery")){
      let binding;try{binding=recoveryStemBinding(JSON.parse(search.get("nativeRecovery")!));}catch{}
      if(!binding||!stem||stem.id!==binding.id||stem.sourceAssetId!==binding.sourceAssetId||stem.separationJobId!==binding.separationJobId||stem.stemType!==binding.role||
        stem.checksumSha256!==binding.checksumSha256||stem.engine==="passthrough-unseparated"||stem.format!=="wav"||stem.codec!=="pcm_s16le"||stem.sampleRate!==44100||stem.channels!==2||
        stem.fileSizeBytes!==binding.frames*4+44||stem.durationSeconds!==Math.round(binding.frames/44100))
        return Response.json({error:"Native recovery source identity is no longer verified."},{status:409});
      const localPath=getStorage().getLocalPath(stem.storageKey);
      if(!localPath)return Response.json({error:"Exact local audio is unavailable for safe native recovery."},{status:422});
      try{return await readVerifiedNativeRecoveryRange(localPath,binding,request.headers.get("range"),request.signal);}
      catch{return Response.json({error:"Exact source bytes could not be verified for native recovery."},{status:422});}
    }
    if(search.has("nativeClip")){
      if(!stem)return Response.json({error:"Prepared clips require a stem asset."},{status:400});
      return await preparedRoleRange(user.id,stem,search);
    }
    const download = search.get("download") === "1";
    const range = request.headers.get("range");
    const downloadName = source ? source.originalFilename : `${stem!.stemType}.wav`;
    const storage = getStorage();
    const signed = await storage.createDownloadUrl(asset.storageKey, 60, download ? downloadName : undefined);
    if (signed) {
      if (!range) return Response.redirect(signed);
      const upstream = await fetch(signed, { headers: { Range: range }, cache: "no-store" });
      if (upstream.status !== 206 || !upstream.body) {
        return Response.json({ error: "Audio storage does not support bounded preview reads." }, { status: 502 });
      }
      const headers = new Headers({
        "Content-Type": source ? (source.mimeType ?? "application/octet-stream") : "audio/wav",
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
      });
      const contentLength = upstream.headers.get("content-length");
      const contentRange = upstream.headers.get("content-range");
      if (contentLength) headers.set("Content-Length", contentLength);
      if (contentRange) headers.set("Content-Range", contentRange);
      return new Response(upstream.body, {
        status: 206,
        headers,
      });
    }
    const localPath = storage.getLocalPath(asset.storageKey);
    if (!localPath) return Response.json({ error: "Storage cannot serve this asset." }, { status: 500 });
    const file = await stat(localPath); const contentType = stem ? "audio/wav" : (source?.mimeType ?? "application/octet-stream");
    if (range) {
      const [startRaw, endRaw] = range.replace(/bytes=/, "").split("-"); const start = Number(startRaw); const end = endRaw ? Number(endRaw) : file.size - 1;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= file.size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
      return new Response(Readable.toWeb(createReadStream(localPath, { start, end })) as ReadableStream, { status: 206, headers: { "Content-Type": contentType, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${file.size}`, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", ...(download ? { "Content-Disposition": `attachment; filename="${downloadName.replace(/[\\"\r\n]/g, "_")}"` } : {}) } });
    }
    return new Response(Readable.toWeb(createReadStream(localPath)) as ReadableStream, { headers: { "Content-Type": contentType, "Content-Length": String(file.size), "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", ...(download ? { "Content-Disposition": `attachment; filename="${downloadName.replace(/[\\"\r\n]/g, "_")}"` } : {}) } });
  } catch (error) { if (error instanceof Response) return error; console.error("asset stream failed", error); return Response.json({ error: "Audio could not be read." }, { status: 500 }); }
}
