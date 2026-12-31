import {validSavedInitialProtectedVocalTiming} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-snapshot";
import { createHash } from "node:crypto";
import {readSessionPeakMixContract,sessionPeakInitialBankBindingsMatch,type SessionPeakMixContract} from "@workspace/arena/lib/waveyard/studio/session-peak-mix-contract";
import { isUuid } from "@workspace/arena/lib/api/ids";

import { nearestBeat } from "@workspace/arena/lib/waveyard/types";
import { SOURCE_DURATION_ROUNDING_TOLERANCE_MS } from "@workspace/arena/lib/waveyard/types/clip-editing";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { AutomaticRemixCompatibilityReport } from "@workspace/arena/lib/waveyard/types/automatic-remix";
import { db } from "@workspace/db";
import {
  automaticRemixGenerations,
  remixAutomationPoints,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAssets,
  sourceAnalyses,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { crossfadeError, normaliseRemixState } from "@workspace/arena/lib/waveyard/remix";
import {
  clipTempoMapMatches,
  parseSavedClipTimingMaps,
  type PersistedClipTempoMap,
} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";

function persistedBeatGrid(value: string | null) {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

async function getRemixAccess(
  userId: string,
  id: string,
  minimum: "viewer" | "editor",
) {
  
  const [remix] = await db
    .select()
    .from(remixSessions)
    .where(eq(remixSessions.id, id))
    .limit(1);
  if (!remix) throw new Response("Remix session not found.", { status: 404 });
  await requireProjectRole(userId, remix.projectId, minimum);
  const [linkedProjectRows, linkedClipProjectRows] = await Promise.all([
    db
      .select({ projectId: stemAssets.projectId })
      .from(remixTracks)
      .innerJoin(stemAssets, eq(remixTracks.stemAssetId, stemAssets.id))
      .where(eq(remixTracks.remixSessionId, remix.id)),
    db
      .select({ projectId: stemAssets.projectId })
      .from(remixClips)
      .innerJoin(remixTracks, eq(remixClips.remixTrackId, remixTracks.id))
      .innerJoin(stemAssets, eq(remixClips.stemAssetId, stemAssets.id))
      .where(eq(remixTracks.remixSessionId, remix.id)),
  ]);
  const linkedProjectIds = [...new Set([...linkedProjectRows, ...linkedClipProjectRows]
    .map((row) => row.projectId)
    .filter((projectId) => projectId !== remix.projectId))];
  await Promise.all(linkedProjectIds.map((projectId) =>
    requireProjectRole(userId, projectId, "viewer"),
  ));
  return remix;
}

async function stateFor(remix: typeof remixSessions.$inferSelect) {
  
  const tracks = await db
    .select()
    .from(remixTracks)
    .where(eq(remixTracks.remixSessionId, remix.id))
    .orderBy(asc(remixTracks.sortOrder));
  const clips = tracks.length
    ? await db
        .select()
        .from(remixClips)
        .where(
          inArray(
            remixClips.remixTrackId,
            tracks.map((track) => track.id),
          ),
        )
        .orderBy(asc(remixClips.timelineStartMs))
    : [];
  const automation = await db
    .select()
    .from(remixAutomationPoints)
    .where(eq(remixAutomationPoints.remixSessionId, remix.id))
    .orderBy(asc(remixAutomationPoints.timelineMs));
  const [generation] = await db
    .select()
    .from(automaticRemixGenerations)
    .where(eq(automaticRemixGenerations.remixSessionId, remix.id))
    .limit(1);
  const referencedStemIds = [...new Set([
    ...tracks.map((track) => track.stemAssetId),
    ...clips.map((clip) => clip.stemAssetId),
  ])];
  const stems = referencedStemIds.length
    ? await db
        .select({
          id: stemAssets.id,
          projectId: stemAssets.projectId,
          sourceAssetId: stemAssets.sourceAssetId,
          stemType: stemAssets.stemType,
          engine: stemAssets.engine,
          separationJobId: stemAssets.separationJobId,
          durationSeconds: stemAssets.durationSeconds,
          sampleRate: stemAssets.sampleRate,
          channels: stemAssets.channels,
          codec: stemAssets.codec,
          format: stemAssets.format,
          fileSizeBytes: stemAssets.fileSizeBytes,
          checksumSha256: stemAssets.checksumSha256,
        })
        .from(stemAssets)
        .where(
          inArray(
            stemAssets.id,
            referencedStemIds,
          ),
        )
    : [];
  const sourceIds = [...new Set(stems.map((stem) => stem.sourceAssetId))];
  const [sources, mapVersions] = await Promise.all([
    sourceIds.length
      ? db.select({
          id: sourceAssets.id,
          checksumSha256: sourceAssets.checksumSha256,
          projectId: sourceAssets.projectId,
        }).from(sourceAssets).where(inArray(sourceAssets.id, sourceIds))
      : Promise.resolve([]),
    db.select({ snapshot: remixVersions.snapshot })
      .from(remixVersions)
      .where(eq(remixVersions.remixSessionId, remix.id))
      .orderBy(desc(remixVersions.createdAt))
      .limit(1),
  ]);
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const stemById = new Map(stems.map((stem) => [stem.id, stem]));
  const mapByClipId = new Map<string, PersistedClipTempoMap>();
  let sessionPeakMixContract:SessionPeakMixContract|undefined;
  let instantMixContract: import("@workspace/arena/lib/waveyard/studio/instant-mix-contract").InstantMixContract | null = null;
  for (const { snapshot } of mapVersions) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(snapshot);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const mashupPlan = (parsed as Record<string, unknown>).mashupPlan;
    if (!mashupPlan || typeof mashupPlan !== "object" || Array.isArray(mashupPlan)) continue;
    const peak=readSessionPeakMixContract(mashupPlan);
    if(peak.status==="invalid"||peak.status==="valid"&&(createHash("sha256").update(peak.canonical).digest("hex")!==peak.sha256
      ||stems.length!==referencedStemIds.length||!sessionPeakInitialBankBindingsMatch(peak.contract,stems,sources)))
      throw Response.json({error:"The saved protected Session mix contract is invalid or its source changed."},{status:422});
    if(peak.status==="valid")sessionPeakMixContract=peak.contract;
    const rawMix = (mashupPlan as Record<string, unknown>).instantMixContract;
    if (rawMix !== undefined) {
      const {parseInstantMixContract} = await import("@workspace/arena/lib/waveyard/studio/instant-mix-contract");
      const verifiedMix = parseInstantMixContract(rawMix);
      if (!verifiedMix) throw Response.json({error:"The saved Instant Mashup mix automation is invalid."},{status:422});
      instantMixContract = verifiedMix.contract;
    }
    const bindings = (mashupPlan as Record<string, unknown>).clipTimingMaps;
    const structural=mashupPlan as Record<string,unknown>;
    if(!validSavedInitialProtectedVocalTiming(mashupPlan))throw Response.json({error:"Saved local vocal timing provenance is invalid."},{status:422});
    if(structural.structuralVocalOutroSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuralVocalOutroSha256)
      throw Response.json({error:"The saved structural vocal outro fingerprint is invalid."},{status:422});
    if(structural.structuredBassPreparationSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuredBassPreparationSha256)
      throw Response.json({error:"The saved structured Bass preparation fingerprint is invalid."},{status:422});
    const maps=parseSavedClipTimingMaps(bindings,new Set(clips.map(c=>c.id)),(mashupPlan as Record<string,unknown>).requiredKeptLeadClipIds,(mashupPlan as Record<string,unknown>).requiredSelectedVocalQuietClipIds,{receipt:(mashupPlan as Record<string,unknown>).selectedVocalQuietReplay,receiptSha256:(mashupPlan as Record<string,unknown>).selectedVocalQuietReplaySha256},{plan:structural.nativeRolePlan,sha256:structural.structuralVocalOutroSha256,ids:structural.requiredStructuralVocalOutroClipIds,bassSha256:structural.structuredBassPreparationSha256,bassClipId:structural.structuredBassPreparationClipId});
    if(!maps)throw Response.json({error:"Saved prepared clip timing bindings are invalid or duplicated. Regenerate the fit."},{status:422});
    for(const [id,map] of maps)mapByClipId.set(id,map);
  }
  const clipWithLocalTempoMap = (
    clip: typeof clips[number],
    remixTrackId: string,
  ) => {
    const map = mapByClipId.get(clip.id);
    if (!map) return clip;
    const stem = stemById.get(clip.stemAssetId);
    const source = stem ? sourceById.get(stem.sourceAssetId) : undefined;
    const kept=map.preparedRole?.keptReplay,quiet=map.preparedRole?.selectedVocalQuietReplay;
    if(quiet&&createHash("sha256").update(JSON.stringify(quiet.receipt)).digest("hex")!==quiet.receiptSha256)
      throw Response.json({error:"The saved selected quiet replay is invalid."},{status:422});
    if(kept&&createHash("sha256").update(JSON.stringify(kept.receipt)).digest("hex")!==kept.receiptSha256)
      throw Response.json({error:"The saved accepted lead clock is invalid."},{status:422});
    if (!stem || !source || source.projectId !== stem.projectId || !kept&&stem.projectId !== remix.projectId
      || stem.format?.toLowerCase() !== "wav"
      || stem.channels !== 2
      || !clipTempoMapMatches(map, {
        clipId: clip.id,
        remixTrackId,
        stemAssetId: clip.stemAssetId,
        sourceAssetId: stem.sourceAssetId,
        sourceChecksumSha256: source.checksumSha256,
        stemChecksumSha256: stem.checksumSha256 ?? "",
        sourceOffsetMs: clip.sourceOffsetMs,
        timelineStartMs: clip.timelineStartMs,
        durationMs: clip.durationMs,
        sessionTempoBpm: remix.tempoBpm,
        stemDurationMs: stem.durationSeconds * 1_000,
        stemDurationIsRounded: true,
      })) {
      if(map.preparedRole)throw Response.json({error:"A saved native role clip no longer matches its source or timeline. Regenerate its fit instead of silently changing the audio."},{status:422});
      return clip;
    }
    if(map.preparedRole&&(clip.pitchShiftSemitones!==map.preparedRole.pitchSemitones||!clip.tempoSyncEnabled||clip.sourceRate!==null))
      throw Response.json({error:"The saved native role transform has changed. Regenerate its fit."},{status:422});
    return { ...clip, localTempoMap: map };
  };
  return {
    remix,
    ...(instantMixContract ? {instantMixContract} : {}),
    ...(sessionPeakMixContract ? {sessionPeakMixContract} : {}),
    tracks: tracks.map((track) => ({
      ...track,
      inserts: parseStoredInserts(track.inserts),
      clips: clips.filter((clip) => clip.remixTrackId === track.id)
        .map((clip) => clipWithLocalTempoMap(clip, track.id)),
    })),
    generation: generation ? {
      engine: generation.engine,
      engineVersion: generation.engineVersion,
      variant: generation.variant,
      createdAt: generation.createdAt,
      ...(parseStoredCompatibility(generation.provenance) ? { compatibility: parseStoredCompatibility(generation.provenance) } : {}),
    } : null,
    automation: [...new Map(automation.map((point) => [
      `${point.remixTrackId}:${point.parameter}`,
      {
        remixTrackId: point.remixTrackId,
        parameter: point.parameter,
        points: automation.filter((candidate) => candidate.remixTrackId === point.remixTrackId && candidate.parameter === point.parameter)
          .map(({ id: pointId, timelineMs, value }) => ({ id: pointId, timelineMs, value })),
      },
    ])).values()],
    stems,
  };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    return Response.json(
      await stateFor(await getRemixAccess(user.id, id, "viewer")),
    );
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
}

/** Stored insert-chain JSON → parsed chain; corrupt data degrades to empty, never 500s a GET. */
function parseStoredInserts(raw: string | null | undefined): unknown[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseStoredCompatibility(raw: string | null | undefined): AutomaticRemixCompatibilityReport | undefined {
  if (!raw) return undefined;
  try {
    const provenance = JSON.parse(raw) as { passageCompatibility?: unknown };
    const report = provenance.passageCompatibility;
    if (!report || typeof report !== "object" || Array.isArray(report)) return undefined;
    const value = report as Partial<AutomaticRemixCompatibilityReport>;
    if (!Number.isSafeInteger(value.evaluatedPairs) || !Number.isSafeInteger(value.eligiblePairs)
      || !Array.isArray(value.pairs) || !Array.isArray(value.missingEvidence) || typeof value.note !== "string") return undefined;
    return value as AutomaticRemixCompatibilityReport;
  } catch {
    return undefined;
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    const remix = await getRemixAccess(user.id, id, "editor");
    const rawInput = await request.json().catch(() => null);
    const expectedVersion = rawInput && typeof rawInput === "object"
      ? (rawInput as { expectedVersion?: unknown }).expectedVersion
      : undefined;
    if (!Number.isInteger(expectedVersion) || (expectedVersion as number) < 1) {
      return Response.json(
        { error: "A valid arrangement version is required.", code: "REMIX_VERSION_REQUIRED" },
        { status: 400 },
      );
    }
    let input = normaliseRemixState(rawInput);
    if (!input)
      return Response.json(
        { error: "Invalid remix arrangement." },
        { status: 400 },
      );
    
    const existingTracks = await db
      .select()
      .from(remixTracks)
      .where(eq(remixTracks.remixSessionId, remix.id));
    const trackById = new Map(existingTracks.map((track) => [track.id, track]));
    if (
      input.tracks.length !== existingTracks.length ||
      input.tracks.some(
        (track) =>
          !trackById.has(track.id) ||
          trackById.get(track.id)!.stemAssetId !== track.stemAssetId,
      )
    ) {
      return Response.json(
        { error: "Remix tracks do not match this session." },
        { status: 409 },
      );
    }
    const existingClips = existingTracks.length
      ? await db.select().from(remixClips).where(inArray(remixClips.remixTrackId, existingTracks.map((track) => track.id)))
      : [];
    const requestedClipIds = input.tracks.flatMap((track) =>
      track.clips.flatMap((clip) => clip.id ? [clip.id] : []),
    );
    const requestedClipIdSet = new Set(requestedClipIds);
    if (requestedClipIds.length !== requestedClipIdSet.size || requestedClipIds.some((clipId) => !isUuid(clipId))) {
      return Response.json({ error: "Remix clip identities are invalid." }, { status: 400 });
    }
    const existingClipById = new Map(existingClips.map((clip) => [clip.id, clip]));
    const occupiedClipRows = requestedClipIds.length
      ? await db.select({ id: remixClips.id, remixTrackId: remixClips.remixTrackId })
        .from(remixClips).where(inArray(remixClips.id, requestedClipIds))
      : [];
    const occupiedClipById = new Map(occupiedClipRows.map((clip) => [clip.id, clip]));
    for (const track of input.tracks) {
      for (const clip of track.clips) {
        if (!clip.id) continue;
        const occupied = occupiedClipById.get(clip.id);
        const existing = existingClipById.get(clip.id);
        if ((occupied && !existing)
          || (existing && (existing.remixTrackId !== track.id || existing.stemAssetId !== clip.stemAssetId))) {
          return Response.json({ error: "A remix clip identity belongs to another arrangement or source." }, { status: 409 });
        }
      }
    }
    const projectStems = await db
      .select({
        id: stemAssets.id,
        sourceAssetId: stemAssets.sourceAssetId,
        durationSeconds: stemAssets.durationSeconds,
      })
      .from(stemAssets)
      .where(eq(stemAssets.projectId, remix.projectId));
    const referencedStemIds = [...new Set([
      ...existingTracks.map((track) => track.stemAssetId),
      ...input.tracks.flatMap((track) => track.clips.map((clip) => clip.stemAssetId)),
    ])];
    const linkedStemRows = referencedStemIds.length
      ? await db.select({
          id: stemAssets.id,
          sourceAssetId: stemAssets.sourceAssetId,
          durationSeconds: stemAssets.durationSeconds,
          projectId: stemAssets.projectId,
      }).from(stemAssets).where(inArray(stemAssets.id, referencedStemIds))
      : [];
    const linkedProjectIds = [...new Set(linkedStemRows
      .map((stem) => stem.projectId)
      .filter((projectId) => projectId !== remix.projectId))];
    await Promise.all(linkedProjectIds.map((projectId) =>
      requireProjectRole(user.id, projectId, "viewer"),
    ));
    const allowedStems = [...new Map(
      [...projectStems, ...linkedStemRows].map((stem) => [stem.id, stem]),
    ).values()];
    const durationByAssetId = new Map(
      allowedStems.map((stem) => [stem.id, stem.durationSeconds * 1000]),
    );
    // Beat snapping resolves source-side metadata at the persistence boundary.
    // Unavailable analysis deliberately leaves freehand coordinates untouched.
    const sourceIds = [...new Set(allowedStems.map((stem) => stem.sourceAssetId))];
    const analyses = sourceIds.length
      ? await db.select().from(sourceAnalyses).where(inArray(sourceAnalyses.sourceAssetId, sourceIds))
      : [];
    const beatGridBySourceId = new Map(analyses.map((analysis) => [analysis.sourceAssetId, analysis]));
    const sourceByStemId = new Map(allowedStems.map((stem) => [stem.id, stem.sourceAssetId]));
    input = {
      ...input,
      tracks: input.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => {
          if (!clip.beatSnapEnabled) return clip;
          const analysis = beatGridBySourceId.get(sourceByStemId.get(clip.stemAssetId) ?? "");
          const snappedOffset = analysis?.status === "complete"
            ? nearestBeat(clip.sourceOffsetMs, persistedBeatGrid(analysis.beatGrid))
            : null;
          return snappedOffset === null ? clip : { ...clip, sourceOffsetMs: snappedOffset };
        }),
      })),
    };
    if (
      input.tracks.some((track) =>
        track.clips.some((clip) => !durationByAssetId.has(clip.stemAssetId)),
      )
    )
      return Response.json(
        { error: "A clip references audio unavailable to this arrangement." },
        { status: 403 },
      );
    if (
      input.tracks.some((track) =>
        track.clips.some(
          (clip) =>
            !clip.tempoSyncEnabled && clip.sourceOffsetMs + clip.durationMs >
            durationByAssetId.get(clip.stemAssetId)! + SOURCE_DURATION_ROUNDING_TOLERANCE_MS,
        ),
      )
    )
      return Response.json(
        { error: "A clip extends beyond its source stem." },
        { status: 422 },
      );
    // Native fits bind to the exact analyzed master tempo and sample clock.
    // Ordinary Studio normalization rounds BPM to two decimals; a mixer-only
    // edit must not round away the persisted native clock. Validate before
    // the transaction so a rejected transform never corrupts the saved blend.
    const currentState = await stateFor(remix);
    // Ordinary full-song fits also bind the exact measured BPM, even
    // without a preparedRole. A mixer-only PUT carries the same BPM but
    // normaliseRemixState rounds it; that used to orphan the entire saved
    // vocal warp (e.g. 95.703 -> 95.70) on a real contrasting song pair.
    // Preserve exact BPM only when the user did not request a tempo edit.
    const hasSavedTiming=currentState.tracks.some(t=>t.clips.some(c=>"localTempoMap" in c&&!!c.localTempoMap));
    if(hasSavedTiming&&rawInput.tempoBpm===remix.tempoBpm)input={...input,tempoBpm:remix.tempoBpm};
    const nativeClips = new Map(currentState.tracks.flatMap(track =>
      track.clips.flatMap(clip => "localTempoMap" in clip && clip.localTempoMap?.preparedRole
        ? [[clip.id, clip] as const] : [])));
    if (nativeClips.size) {
      if (rawInput.tempoBpm !== remix.tempoBpm) {
        return Response.json({ error: "Regenerate the native fit before changing its master tempo." }, { status: 422 });
      }
      input = { ...input, tempoBpm: remix.tempoBpm };
      for (const track of input.tracks) {
        for (const clip of track.clips) {
          const original = clip.id ? nativeClips.get(clip.id) : undefined;
          if (original && (clip.stemAssetId!==original.stemAssetId||track.id!==original.remixTrackId||clip.sourceOffsetMs !== original.sourceOffsetMs
            || clip.timelineStartMs !== original.timelineStartMs
            || clip.durationMs !== original.durationMs
            || clip.pitchShiftSemitones !== original.pitchShiftSemitones
            || clip.tempoSyncEnabled !== original.tempoSyncEnabled
            || clip.sourceRate !== original.sourceRate)) {
            return Response.json({ error: "Regenerate the native fit before changing its source or timeline." }, { status: 422 });
          }
        }
      }
    }
    const crossfadeMessage = input.tracks.map(crossfadeError).find(Boolean);
    if (crossfadeMessage)
      return Response.json({ error: crossfadeMessage }, { status: 422 });
    await db.transaction(async (tx) => {
      const [claimedVersion] = await tx
        .update(remixSessions)
        .set({
          name: input.name || remix.name,
          masterVolume: input.masterVolume,
          loopStartMs: input.loopStartMs,
          loopEndMs: input.loopEndMs,
          tempoBpm: input.tempoBpm,
          timeSignatureNumerator: input.timeSignatureNumerator,
          timeSignatureDenominator: input.timeSignatureDenominator,
          gridDivision: input.gridDivision,
          snapEnabled: input.snapEnabled,
          targetKey: input.targetKey,
          ...(input.masterInserts !== undefined
            ? { masterInserts: JSON.stringify(input.masterInserts) }
            : {}),
          version: (expectedVersion as number) + 1,
          updatedAt: new Date(),
        })
        .where(and(
          eq(remixSessions.id, remix.id),
          eq(remixSessions.version, expectedVersion as number),
        ))
        .returning({ id: remixSessions.id });
      if (!claimedVersion) {
        throw Response.json({
          error: "Another Studio edit was saved first. Your arrangement was not changed.",
          code: "REMIX_VERSION_CONFLICT",
        }, { status: 409 });
      }
      for (const track of input.tracks) {
        await tx
          .update(remixTracks)
          .set({
            name: track.name,
            sortOrder: track.sortOrder,
            volume: track.volume,
            pan: track.pan,
            muted: track.muted,
            solo: track.solo,
            ...(track.inserts !== undefined
              ? { inserts: JSON.stringify(track.inserts) }
              : {}),
            ...(track.phaseInverted !== undefined
              ? { phaseInverted: track.phaseInverted }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(remixTracks.id, track.id));
      }
      if (input.automation !== undefined) {
        await tx.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId, remix.id));
        const points = input.automation.flatMap((lane) => lane.points.map((point) => ({
          remixSessionId: remix.id,
          remixTrackId: lane.remixTrackId,
          parameter: lane.parameter,
          timelineMs: point.timelineMs,
          value: point.value,
        })));
        if (points.length) await tx.insert(remixAutomationPoints).values(points);
      }
      await tx.delete(remixClips).where(
        inArray(
          remixClips.remixTrackId,
          existingTracks.map((track) => track.id),
        ),
      );
      const clips = input.tracks.flatMap((track) =>
        track.clips.map((clip) => ({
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
        })),
      );
      if (clips.length) await tx.insert(remixClips).values(clips);
    });
    const [updated] = await db
      .select()
      .from(remixSessions)
      .where(eq(remixSessions.id, remix.id))
      .limit(1);
    return Response.json(await stateFor(updated));
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("remix save failed", error);
    return Response.json(
      { error: "Remix could not be saved." },
      { status: 500 },
    );
  }
}
