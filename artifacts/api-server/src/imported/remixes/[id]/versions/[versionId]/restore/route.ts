import {validSavedInitialProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-snapshot";
import { createHash } from "node:crypto";
import {readSessionPeakMixContract,sessionPeakInitialBankBindingsMatch} from "@workspace/arena/lib/waveyard/studio/session-peak-mix-contract";
import { isUuid } from "@workspace/arena/lib/api/ids";

import { SOURCE_DURATION_ROUNDING_TOLERANCE_MS } from "@workspace/arena/lib/waveyard/types/clip-editing";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  remixAutomationPoints,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  stemAssets,
  sourceAssets,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { crossfadeError, normaliseRemixState } from "@workspace/arena/lib/waveyard/remix";
import { parsePersistedClipTempoMap, clipTempoMapMatches } from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import { restoredSessionFields, restoredTrackFields, buildVersionSnapshot, restoredMashupProvenance, bindRestoredMashupProvenance } from "@workspace/arena/lib/waveyard/remix-versioning";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
) {
  try {
    const user = await requireUser();
    const { id, versionId } = await params;
    if (!isUuid(id) || !isUuid(versionId)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    
    const [remix] = await db
      .select()
      .from(remixSessions)
      .where(eq(remixSessions.id, id))
      .limit(1);
    if (!remix)
      return Response.json({ error: "Remix session not found." }, { status: 404 });
    await requireProjectRole(user.id, remix.projectId, "editor");
    const [version] = await db
      .select()
      .from(remixVersions)
      .where(eq(remixVersions.id, versionId))
      .limit(1);
    if (!version || version.remixSessionId !== remix.id)
      return Response.json({ error: "Remix version not found." }, { status: 404 });
    const rawSnapshot=JSON.parse(version.snapshot);
    let state = normaliseRemixState(rawSnapshot);
    if (!state)
      return Response.json({ error: "Stored remix version is invalid." }, { status: 422 });
    const referencedStemIds = [...new Set(state.tracks.flatMap((track) => [
      track.stemAssetId,
      ...track.clips.map((clip) => clip.stemAssetId),
    ]))];
    const referencedStems = referencedStemIds.length
      ? await db
      .select({ id: stemAssets.id, durationSeconds: stemAssets.durationSeconds, projectId: stemAssets.projectId, sourceAssetId:stemAssets.sourceAssetId, checksumSha256:stemAssets.checksumSha256,channels:stemAssets.channels,format:stemAssets.format,stemType:stemAssets.stemType,separationJobId:stemAssets.separationJobId,sampleRate:stemAssets.sampleRate,codec:stemAssets.codec,fileSizeBytes:stemAssets.fileSizeBytes })
      .from(stemAssets)
      .where(inArray(stemAssets.id, referencedStemIds))
      : [];
    if (referencedStems.length !== referencedStemIds.length)
      return Response.json({ error: "This version references a removed asset." }, { status: 409 });
    const linkedProjectIds = [...new Set(referencedStems
      .map((stem) => stem.projectId)
      .filter((projectId) => projectId !== remix.projectId))];
    await Promise.all(linkedProjectIds.map((projectId) =>
      requireProjectRole(user.id, projectId, "viewer"),
    ));
    const durationByAssetId = new Map(referencedStems.map((asset) => [asset.id, asset.durationSeconds * 1000]));
    if (state.tracks.some((track) => !durationByAssetId.has(track.stemAssetId) || track.clips.some((clip) => !durationByAssetId.has(clip.stemAssetId))))
      return Response.json({ error: "This version references a removed asset." }, { status: 409 });
    if (state.tracks.some((track) => track.clips.some((clip) => !clip.tempoSyncEnabled
      && clip.sourceOffsetMs + clip.durationMs
      > durationByAssetId.get(clip.stemAssetId)! + SOURCE_DURATION_ROUNDING_TOLERANCE_MS)))
      return Response.json({ error: "This version extends beyond its source stem." }, { status: 422 });
    // Normalized user-input BPM is rounded to two decimals, but an immutable
    // fitted version binds the exact measured master clock. Restoring the
    // rounded tempo corrupts every prepared map, even though the restore POST
    // succeeded. Validate all stored maps against current immutable assets
    // and the original snapshot geometry before preserving that exact value.
    const rawMaps=rawSnapshot?.mashupPlan?.clipTimingMaps;
    const requiredKept=rawSnapshot?.mashupPlan?.requiredKeptLeadClipIds;
    const requiredQuiet=rawSnapshot?.mashupPlan?.requiredSelectedVocalQuietClipIds;
    const structural=rawSnapshot?.mashupPlan;
    if(!validSavedInitialProtectedVocalTiming(structural))return Response.json({error:"Saved local vocal timing provenance is invalid."},{status:422});
    const peak=readSessionPeakMixContract(structural);
    if(peak.status==="invalid"||peak.status==="valid"&&createHash("sha256").update(peak.canonical).digest("hex")!==peak.sha256)
      return Response.json({error:"Stored protected Session mix contract is invalid."},{status:422});
    if(peak.status==="valid"){
      const sourceIds=[...new Set(referencedStems.map(s=>s.sourceAssetId))];
      const sources=sourceIds.length?await db.select({id:sourceAssets.id,projectId:sourceAssets.projectId,checksumSha256:sourceAssets.checksumSha256})
        .from(sourceAssets).where(inArray(sourceAssets.id,sourceIds)):[];
      if(!sessionPeakInitialBankBindingsMatch(peak.contract,referencedStems,sources))
        return Response.json({error:"Stored protected Session mix source changed."},{status:422});
    }
    if(structural?.structuralVocalOutroSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuralVocalOutroSha256)
      return Response.json({error:"Stored structural vocal outro fingerprint is invalid."},{status:422});
    if(structural?.structuredBassPreparationSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuredBassPreparationSha256)
      return Response.json({error:"Stored structured Bass preparation fingerprint is invalid."},{status:422});
    if(structural?.nativeRolePlan?.nativeStructuredBassPreparation!==undefined||structural?.structuredBassPreparationSha256!==undefined||structural?.structuredBassPreparationClipId!==undefined||structural?.nativeRolePlan?.nativeStructuralVocalOutro!==undefined||structural?.structuralVocalOutroSha256!==undefined||structural?.requiredStructuralVocalOutroClipIds!==undefined||rawMaps!==undefined||requiredKept!==undefined||requiredQuiet!==undefined||rawSnapshot?.mashupPlan?.selectedVocalQuietReplay!==undefined||rawSnapshot?.mashupPlan?.selectedVocalQuietReplaySha256!==undefined){
      const {parseSavedClipTimingMaps}=await import("@workspace/arena/lib/waveyard/studio/local-tempo-map");
      if(!parseSavedClipTimingMaps(rawMaps,new Set(state.tracks.flatMap(t=>t.clips.flatMap(c=>c.id?[c.id]:[]))),requiredKept,requiredQuiet,{receipt:rawSnapshot?.mashupPlan?.selectedVocalQuietReplay,receiptSha256:rawSnapshot?.mashupPlan?.selectedVocalQuietReplaySha256},{plan:structural?.nativeRolePlan,sha256:structural?.structuralVocalOutroSha256,ids:structural?.requiredStructuralVocalOutroClipIds,bassSha256:structural?.structuredBassPreparationSha256,bassClipId:structural?.structuredBassPreparationClipId}))
        return Response.json({error:"Stored accepted lead timing bindings are missing or invalid."},{status:422});
    }
    if(rawMaps!==undefined){
      if(!Array.isArray(rawMaps))return Response.json({error:"Stored fitted timing bindings are invalid."},{status:422});
      if(rawMaps.length){
        const exact=rawSnapshot.tempoBpm;
        if(typeof exact!=="number"||!Number.isFinite(exact)||exact<20||exact>300)
          return Response.json({error:"Stored fitted master tempo is invalid."},{status:422});
        const stemById=new Map(referencedStems.map(s=>[s.id,s]));
        const sources=await db.select({id:sourceAssets.id,projectId:sourceAssets.projectId,checksumSha256:sourceAssets.checksumSha256}).from(sourceAssets)
          .where(inArray(sourceAssets.id,[...new Set(referencedStems.map(s=>s.sourceAssetId))]));
        const sourceById=new Map(sources.map(s=>[s.id,s])),seen=new Set<string>();
        for(const raw of rawMaps){
          const map=parsePersistedClipTempoMap(raw),track=map&&state.tracks.find(t=>t.id===map.remixTrackId);
          const clip=track?.clips.find(c=>c.id===map?.clipId),stem=clip&&stemById.get(clip.stemAssetId),source=stem&&sourceById.get(stem.sourceAssetId);
          if(!map||seen.has(map.clipId)||!track||!clip||!stem||!source||source.projectId!==stem.projectId||stem.channels!==2||stem.format?.toLowerCase()!=="wav"||
            !clipTempoMapMatches(map,{clipId:clip.id!,remixTrackId:track.id,stemAssetId:clip.stemAssetId,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256??"",sourceOffsetMs:clip.sourceOffsetMs,timelineStartMs:clip.timelineStartMs,durationMs:clip.durationMs,sessionTempoBpm:exact,stemDurationMs:stem.durationSeconds*1000,stemDurationIsRounded:true})||
            map.preparedRole&&(clip.pitchShiftSemitones!==map.preparedRole.pitchSemitones||!clip.tempoSyncEnabled||clip.sourceRate!==null))
              return Response.json({error:"Stored fitted version does not match its exact source, tempo or timeline."},{status:422});
          const kept=map.preparedRole?.keptReplay,quiet=map.preparedRole?.selectedVocalQuietReplay;
          if(quiet&&createHash("sha256").update(JSON.stringify(quiet.receipt)).digest("hex")!==quiet.receiptSha256)
            return Response.json({error:"Stored selected quiet replay is invalid."},{status:422});
          if(kept&&createHash("sha256").update(JSON.stringify(kept.receipt)).digest("hex")!==kept.receiptSha256)
            return Response.json({error:"Stored accepted lead clock is invalid."},{status:422});
          seen.add(map.clipId);
        }
        state={...state,tempoBpm:exact};
      }
    }    const crossfadeMessage = state.tracks.map(crossfadeError).find(Boolean);
    if (crossfadeMessage) return Response.json({ error: crossfadeMessage }, { status: 422 });

    const checkpoint = await db.transaction(async (tx) => {
      // Lock the current live revision before rewriting its clips. A stale
      // restore must never silently overwrite edits made after validation.
      const [restoredRemix] = await tx.update(remixSessions)
        .set(restoredSessionFields(state, remix))
        .where(and(eq(remixSessions.id, remix.id), eq(remixSessions.version, remix.version)))
        .returning();
      if (!restoredRemix)
        throw Response.json({error:"The arrangement changed before restore. Reload and try again."},{status:409});
      const [latest] = await tx.select().from(remixVersions)
        .where(eq(remixVersions.remixSessionId, remix.id))
        .orderBy(desc(remixVersions.createdAt)).limit(1);
      const provenance = restoredMashupProvenance(version.snapshot, latest?.snapshot ?? null);
      if (!provenance)
        throw Response.json({error:"Stored mashup provenance is invalid."},{status:422});
      const currentTracks = await tx.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remix.id));
      const currentIds = new Set(currentTracks.map((track) => track.id));
      const snapshotIds = new Set(state.tracks.map((track) => track.id));
      const removedIds = currentTracks.filter((track) => !snapshotIds.has(track.id)).map((track) => track.id);
      if (currentTracks.length)
        await tx.delete(remixClips).where(inArray(remixClips.remixTrackId, currentTracks.map((track) => track.id)));
      if (removedIds.length)
        await tx.delete(remixTracks).where(inArray(remixTracks.id, removedIds));
      for (const track of state.tracks) {
        const fields = restoredTrackFields(remix.id, track);
        if (currentIds.has(track.id))
          await tx.update(remixTracks).set(fields).where(eq(remixTracks.id, track.id));
        else await tx.insert(remixTracks).values({ id: track.id, ...fields });
      }
      await tx.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId, remix.id));
      const automationPoints = (state.automation ?? []).flatMap((lane) => lane.points.map((point) => ({
        remixSessionId: remix.id,
        remixTrackId: lane.remixTrackId,
        parameter: lane.parameter,
        timelineMs: point.timelineMs,
        value: point.value,
      })));
      if (automationPoints.length) await tx.insert(remixAutomationPoints).values(automationPoints);
      const clips = state.tracks.flatMap((track) => track.clips.map((clip) => ({
        ...(clip.id ? { id: clip.id } : {}),
        remixTrackId: track.id,
        stemAssetId: clip.stemAssetId,
        timelineStartMs: clip.timelineStartMs,
        durationMs: clip.durationMs,
        sourceOffsetMs: clip.sourceOffsetMs,
        gain: clip.gain,
        fadeInMs: clip.fadeInMs,
        fadeOutMs: clip.fadeOutMs,
        tempoSyncEnabled: clip.tempoSyncEnabled,
        keySyncEnabled: clip.keySyncEnabled,
        pitchShiftSemitones: clip.pitchShiftSemitones,
        sourceRate: clip.sourceRate,
        beatSnapEnabled: clip.beatSnapEnabled,
        chopStepIndex: clip.chopStepIndex ?? null,
        chopSampleDurationMs: clip.chopSampleDurationMs ?? null,
      })));
      if (clips.length) await tx.insert(remixClips).values(clips);
      // GET/Save/meeting-points all consume the latest immutable version plan.
      // If the restored plan differs, append a snapshot of the actual restored
      // rows with the SELECTED provenance. Never mutate historical versions,
      // or carry a later warp/duck curve into an older vocal arrangement.
      if (!provenance.appendCheckpoint) return null;
      const restoredTracks = await tx.select().from(remixTracks)
        .where(eq(remixTracks.remixSessionId, remix.id)).orderBy(asc(remixTracks.sortOrder));
      const restoredClips = restoredTracks.length
        ? await tx.select().from(remixClips).where(inArray(remixClips.remixTrackId, restoredTracks.map((track) => track.id))) : [];
      const restoredAutomation = await tx.select().from(remixAutomationPoints)
        .where(eq(remixAutomationPoints.remixSessionId, remix.id)).orderBy(asc(remixAutomationPoints.timelineMs));
      const snapshot = bindRestoredMashupProvenance(
        buildVersionSnapshot({remix:restoredRemix,tracks:restoredTracks,clips:restoredClips,automation:restoredAutomation}),
        provenance.plan,
      );
      const [saved] = await tx.insert(remixVersions).values({
        remixSessionId:remix.id,createdById:user.id,
        name:("Restored "+version.name).slice(0,120),
        snapshot:JSON.stringify(snapshot),
        createdAt:new Date(Math.max(Date.now(),(latest?.createdAt.getTime()??0)+1)),
      }).returning({id:remixVersions.id});
      return saved?.id ?? null;
    });
    return Response.json({ ok: true, restoredCheckpointId:checkpoint,...(peak.status==="valid"?{sessionPeakMixContract:peak.contract}:{}) });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("remix restore failed", error);
    return Response.json({ error: "Could not restore this remix version." }, { status: 500 });
  }
}
