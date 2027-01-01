/**
 * Waveyard listening-layer service (docs/waveyard-evolution-plan.md P1).
 *
 * Real persistence for TRACKS / QUEUE / PLAYLISTS / PLAYBACK STATE on top of
 * the EXISTING source/stem/analysis infrastructure:
 *
 *  - intake wraps `ingestSourceFile` (the same probe → checksum → private
 *    storage → source_assets + jobs path the studio uses) inside an
 *    auto-created library container project (wy_projects.kind='library');
 *  - a Track REFERENCES a source asset — audio is never duplicated, and
 *    re-adding the same file is idempotent (checksum dedupe);
 *  - queue and playlists are lightweight ordered relations over tracks;
 *  - playback state persists only durable transport state (live meters,
 *    positions etc. stay client-side);
 *  - "Open in Studio" is the container project itself — the same musical
 *    object, no copies.
 *
 * Every function is owner-scoped (single-owner local app today, but the
 * scoping is real so multi-user never leaks).
 */

import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";

import { db, pool } from "@workspace/db";
import { currentBeatConfidence, currentBpmConfidence, currentKeyConfidence } from "../types/analysis-provenance";
import { assertExpectedOrder, withOrderingLock, type OrderingTransaction } from "./ordering";
export { OrderingConflictError } from "./ordering";
import {
  listenSessions,
  listenSessionTracks,
  playbackState,
  playlistItems,
  playlists,
  PROCESSING_JOB_TERMINAL_STATUSES,
  processingJobIsActive,
  processingJobs,
  projects,
  drumAnalyses,
  vocalAnalyses, vocalPitchFrames,
  queueItems,
  remixClips,
  remixSessions,
  remixTracks,
  smartCollections,
  sourceAnalyses,
  sourceAssets,
  stemAssets,
  tracks,
} from "@workspace/db/waveyardSchema";
import {
  LOCAL_DRUM_ANALYSIS_ENGINE,
  LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
  normaliseIsolatedDrumTempoEvidence,
  type IsolatedDrumTempoEvidence,
} from "../types/drum-analysis";
import { checksumFile, probeAudio } from "@workspace/arena/lib/waveyard/audio";
import {
  normalizeLabels,
  normalizeRating,
  normaliseSmartRules,
  parseSmartRules,
  type SmartCollection,
} from "./collections";
import { ingestSourceFile } from "@workspace/arena/lib/waveyard/source-ingest"
import { defaultSeparationModel } from "@workspace/arena/lib/waveyard/separation/selection";
import { DEEP_FOUR_MODEL_ID, DEEP_MODEL_ID, DEEP_STEM_TYPES } from "../separation/modes";
import { deepEngineStatusForThisRuntime } from "../separation/deep";
import { startSeparationJob, type ProcessingJobRow, type StartSeparationDeps } from "../separation/claim";
import {
  deriveTrackMetadata,
  libraryContainerProjectName,
  normalizeStemMix,
  parseStemMix,
  resolveStemAvailability,
  serializeStemMix,
  type StemAvailability,
  type StemMix,
} from "./model";

import {LOCAL_VOCAL_ANALYSIS_ENGINE,LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION} from "../types/vocal-analysis";
import {completeDiscoveryVocalPitch,sameDiscoveryVocalPitchIdentity,type DiscoveryVocalPitchIdentity,type DiscoveryVocalPitchEvidence,type DiscoveryVocalPitchTarget} from "./discovery-vocal-pitch";
import {discoveryVocalRoleFromMetadata,type DiscoveryVocalRoleEvidence} from "./discovery-vocal-role";
import {completeDiscoveryDrumBank,discoveryDrumTextureFromMetadata,type DiscoveryDrumTextureEvidence} from "./discovery-drum-texture";
import { hasCompleteNativeBank, selectPlaybackStemBank, selectPinnedPlaybackStemBank } from "./playback-stem-bank";
import type { LeadClockBank } from "./lead-clock-witness";
import { getStorage } from "../storage";
import { coherentFullBankDuration, readExactStemGeometryFromStorage, type StemPcmGeometry } from "./pcm-stem-geometry";

// ---------------------------------------------------------------- track views

export interface TrackSummary {
  id: string;
  /** Private source asset ID used by the owner's original-file download action. */
  sourceAssetId: string | null;
  title: string;
  artist: string;
  album: string;
  durationSeconds: number;
  playCount: number;
  /** Star rating 0 (unrated) .. 5. */
  rating: number;
  /** Curated labels (normalised, ordered as stored). */
  labels: string[];
  lastPlayedAt: string | null;
  addedAt: string;
  stemAvailability: StemAvailability;
  /** Exact currently selected Vocal ID, for explicit measured pitch-activity discovery. */
  vocalPitchTarget?: DiscoveryVocalPitchTarget;
  /** Tempo/key data used by the live mixer when available. */
  analysis?: TrackAnalysis | null;
  /** The existing container project — "Open in Studio" routes here. */
  studioProjectId: string;
}

export interface TrackStem {
  id: string;
  stemType: string;
  engine: string;
  durationSeconds: number;
  /** Exact decoded PCM geometry when the stored canonical header is verified. */
  pcmGeometry?: StemPcmGeometry;
  /** Local canonical geometry can request the authenticated byte-verified clock. */
  localExactPcmRange?: true;
  checksumSha256?: string;
  separationJobId?: string;
}

export interface TrackAnalysis {
  status: string;
  bpm: number | null;
  bpmConfidence: number | null;
  beatConfidence: number | null;
  keyConfidence: number | null;
  musicalKey: string | null;
  isolatedDrumTempo?: IsolatedDrumTempoEvidence | null;
  vocalRoleCoverage?: DiscoveryVocalRoleEvidence | null;
  drumTextureProfile?: DiscoveryDrumTextureEvidence | null;
  /** Exact eligible selected complete bank for an explicit one-track analysis. */
  drumTextureTargetStemId?: string | null;
}

export interface TrackDetail extends TrackSummary {
  source: {
    id: string;
    originalFilename: string;
    codec: string;
    sampleRate: number;
    channels: number;
    bitrate: number | null;
    /** Keep source-mode transport independent of separated-bank geometry. */
    durationSeconds?: number;
  };
  stems: TrackStem[];
  /** Previous exact assets for saved donor choices, never part of playback. */
  alternateStems?: TrackStem[];
  /** Hidden source-residual asset used only when the full stem mix is played. */
  mixCorrectionAssetId: string | null;
  analysis: TrackAnalysis | null;
  /** What the player should load. Stems when separated (any count), the
   * source asset itself otherwise — honest, always real audio. */
  playback: { assetIds: string[]; kind: "stems" | "source" };
}

export type StartTrackSeparationResult =
  | { outcome: "not-found" }
  | { outcome: "deep-unavailable"; reason: string }
  | { outcome: "deep-needs-stems"; reason: string }
  | { outcome: "already-separated"; stemCount: number }
  | { outcome: "already-active"; job: ProcessingJobRow | null }
  | { outcome: "previous-attempt"; job: ProcessingJobRow }
  | { outcome: "queued"; job: ProcessingJobRow }
  | { outcome: "not-queued"; job: ProcessingJobRow; reason: string };

interface TrackRow {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSeconds: number;
  playCount: number;
  rating: number;
  labels: string | null;
  lastPlayedAt: Date | null;
  createdAt: Date;
  projectId: string;
  sourceAssetId: string;
}

/** Compute honest stem availability for many tracks in two queries. */
async function availabilityBySource(
  sourceAssetIds: string[],
): Promise<{ availability:Map<string,StemAvailability>; drumStemIds:Map<string,string>; vocalStemIds:Map<string,string>; vocalPitchStemIds:Map<string,DiscoveryVocalPitchIdentity>; drumTextureStemIds:Map<string,string> }> {
  const map = new Map<string, StemAvailability>();
  const drumStemIds = new Map<string,string>();
  const vocalStemIds = new Map<string,string>();
  const vocalPitchStemIds = new Map<string,DiscoveryVocalPitchIdentity>();
  const drumTextureStemIds = new Map<string,string>();
  if (sourceAssetIds.length === 0) return {availability:map,drumStemIds,vocalStemIds,vocalPitchStemIds,drumTextureStemIds};
  const [stemRows, jobRows] = await Promise.all([
    db
      .select({
        sourceAssetId: stemAssets.sourceAssetId, id:stemAssets.id, stemType: stemAssets.stemType, engine: stemAssets.engine,
        separationJobId: stemAssets.separationJobId, model: stemAssets.model, createdAt: stemAssets.createdAt,
        sourceChecksumSha256:sourceAssets.checksumSha256,stemChecksumSha256:stemAssets.checksumSha256,fileSizeBytes:stemAssets.fileSizeBytes,sampleRate:stemAssets.sampleRate,channels:stemAssets.channels,format:stemAssets.format,codec:stemAssets.codec,durationSeconds:stemAssets.durationSeconds,
      })
      .from(stemAssets).innerJoin(sourceAssets,and(eq(sourceAssets.id,stemAssets.sourceAssetId),eq(sourceAssets.projectId,stemAssets.projectId)))
      .where(inArray(stemAssets.sourceAssetId, sourceAssetIds)),
    db
      .select({
        id: processingJobs.id,
        sourceAssetId: processingJobs.sourceAssetId,
        status: processingJobs.status,
        stage: processingJobs.stage,
        model: processingJobs.model,
        errorCode: processingJobs.errorCode,
        metadata: processingJobs.metadata,
      })
      .from(processingJobs)
      .where(
        and(
          inArray(processingJobs.sourceAssetId, sourceAssetIds),
          eq(processingJobs.type, "separation"),
        ),
      )
      .orderBy(desc(processingJobs.updatedAt), desc(processingJobs.createdAt)),
  ]);
  const pendingBySource = new Set(
    jobRows
      .filter((row) => isActiveSeparation(row.status))
      .map((row) => row.sourceAssetId),
  );
  const latestJobBySource = new Map<string, (typeof jobRows)[number]>();
  for (const job of jobRows) {
    const selected = latestJobBySource.get(job.sourceAssetId);
    if (!selected || (isActiveSeparation(job.status) && !isActiveSeparation(selected.status))) {
      latestJobBySource.set(job.sourceAssetId, job);
    }
  }
  const jobsById = new Map(jobRows.map(job=>[job.id,job]));
  const rowsBySource = new Map<string, typeof stemRows>();
  for (const row of stemRows) {
    const group = rowsBySource.get(row.sourceAssetId) ?? [];
    group.push(row);
    rowsBySource.set(row.sourceAssetId, group);
  }
  for (const id of sourceAssetIds) {
    const stems = selectPlaybackStemBank(rowsBySource.get(id) ?? []);
    const drum=stems.find(stem=>stem.stemType==="drums"&&stem.engine!=="passthrough-unseparated");
    if(drum){
      drumStemIds.set(id,drum.id);
      const job=jobsById.get(drum.separationJobId);
      if(completeDiscoveryDrumBank(stems)&&job?.status==="complete"&&
        ((job.model==="stems_4"&&drum.engine==="mdx"&&drum.model==="kuielab_b_drums")||(job.model==="deep_4s"&&drum.engine==="demucs"&&drum.model==="deep_4s")))drumTextureStemIds.set(id,drum.id);
    }
    const vocal=stems.find(stem=>stem.stemType==="vocals"&&stem.engine!=="passthrough-unseparated");
    if(vocal){
      vocalStemIds.set(id,vocal.id);
      const job=jobsById.get(vocal.separationJobId);
      if(completeDiscoveryDrumBank(stems)&&stems.filter(s=>s.stemType!=="mix-correction").every(s=>s.separationJobId===vocal.separationJobId)&&job?.status==="complete"&&
        ((job.model==="stems_4"&&vocal.engine==="mdx"&&vocal.model==="kim_vocal_2")||(job.model==="deep_4s"&&vocal.engine==="demucs"&&vocal.model==="deep_4s"))){
        const frames=(vocal.fileSizeBytes-44)/4;
        if(vocal.sourceChecksumSha256&&/^[a-f0-9]{64}$/.test(vocal.sourceChecksumSha256)&&/^[a-f0-9]{64}$/.test(vocal.stemChecksumSha256)&&vocal.sampleRate===44100&&vocal.channels===2&&vocal.format==="wav"&&vocal.codec==="pcm_s16le"&&Number.isSafeInteger(frames)&&frames>0&&Math.round(frames/44100)===vocal.durationSeconds)
          vocalPitchStemIds.set(id,{sourceId:id,sourceChecksumSha256:vocal.sourceChecksumSha256,stemAssetId:vocal.id,stemChecksumSha256:vocal.stemChecksumSha256,separationJobId:vocal.separationJobId,frames});
      }
    }
    map.set(
      id,
      resolveStemAvailability({
        stems,
        deepFourAvailable: hasCompleteNativeBank(rowsBySource.get(id) ?? [], DEEP_FOUR_MODEL_ID),
        deepSixAvailable: hasCompleteNativeBank(rowsBySource.get(id) ?? [], DEEP_MODEL_ID),
        separationPending: pendingBySource.has(id),
        separationJob: latestJobBySource.get(id),
      }),
    );
  }
  return {availability:map,drumStemIds,vocalStemIds,vocalPitchStemIds,drumTextureStemIds};
}

function toSummary(row: TrackRow, availability: StemAvailability): TrackSummary {
  return {
    id: row.id,
    sourceAssetId: row.sourceAssetId,
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationSeconds: row.durationSeconds,
    playCount: row.playCount,
    rating: row.rating,
    labels: parseStoredLabels(row.labels),
    lastPlayedAt: row.lastPlayedAt?.toISOString() ?? null,
    addedAt: row.createdAt.toISOString(),
    stemAvailability: availability,
    studioProjectId: row.projectId,
  };
}

/** Stored labels column → normalised label list (corrupt JSON reads as none). */
function parseStoredLabels(raw: string | null): string[] {
  if (raw === null || raw.trim() === "") return [];
  try {
    return normalizeLabels(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function summariesFor(rows: TrackRow[]): Promise<TrackSummary[]> {
  const sourceAssetIds = rows.map((row) => row.sourceAssetId);
  const [{availability,drumStemIds,vocalStemIds,vocalPitchStemIds,drumTextureStemIds}, analyses] = await Promise.all([
    availabilityBySource(sourceAssetIds),
    analysisBySource(sourceAssetIds),
  ]);
  // A historical Standard bank can still have a valid drum analysis when
  // a newer Deep bank becomes the default player. Never let that different
  // stem become the library's recommendation reference.
  const [drumTempo,vocalCoverage,drumTexture]=await Promise.all([isolatedDrumTempoBySource(sourceAssetIds,drumStemIds),discoveryVocalCoverageBySource(sourceAssetIds,vocalStemIds),discoveryDrumTextureBySource(sourceAssetIds,drumTextureStemIds)]);
  return rows.map((row) => ({
    ...toSummary(row, availability.get(row.sourceAssetId) ?? resolveStemAvailability({ stems: [] })),
    ...(vocalPitchStemIds.has(row.sourceAssetId)?{vocalPitchTarget:{trackId:row.id,...vocalPitchStemIds.get(row.sourceAssetId)!}}:{}),
    analysis: analyses.has(row.sourceAssetId) || drumTempo.has(row.sourceAssetId) || vocalCoverage.has(row.sourceAssetId) || drumTexture.has(row.sourceAssetId) || drumTextureStemIds.has(row.sourceAssetId)
      ? {
        status: analyses.get(row.sourceAssetId)?.status ?? "complete",
        bpm: analyses.get(row.sourceAssetId)?.bpm ?? null,
        bpmConfidence: analyses.get(row.sourceAssetId)?.bpmConfidence ?? null,
        beatConfidence: analyses.get(row.sourceAssetId)?.beatConfidence ?? null,
        keyConfidence: analyses.get(row.sourceAssetId)?.keyConfidence ?? null,
        musicalKey: analyses.get(row.sourceAssetId)?.musicalKey ?? null,
        isolatedDrumTempo: drumTempo.get(row.sourceAssetId) ?? null,
        vocalRoleCoverage: vocalCoverage.get(row.sourceAssetId) ?? null,
        drumTextureProfile: drumTexture.get(row.sourceAssetId) ?? null,
        drumTextureTargetStemId: drumTextureStemIds.get(row.sourceAssetId) ?? null,
      }
      : null,
  }));
}

/** Explicit bounded read only. No analysis is queued nor are pitch/note values returned.
 * Exact currently selected stock Vocal and source-bound complete normalized frame rows only. */
export async function discoveryVocalPitchProfiles(ownerId:string,targets:readonly DiscoveryVocalPitchTarget[]){
 if(!targets.length||targets.length>64)return [];
 const owned=await db.select({trackId:tracks.id,sourceId:tracks.sourceAssetId}).from(tracks).innerJoin(sourceAssets,and(eq(sourceAssets.id,tracks.sourceAssetId),eq(sourceAssets.projectId,tracks.projectId))).innerJoin(projects,and(eq(projects.id,tracks.projectId),eq(projects.ownerId,ownerId))).where(and(eq(tracks.ownerId,ownerId),inArray(tracks.id,[...new Set(targets.map(t=>t.trackId))])));
 const ownedById=new Map(owned.map(r=>[r.trackId,r.sourceId]));
 const ids=[...new Set(owned.map(r=>r.sourceId))];
 if(!ids.length)return [];
 const {vocalPitchStemIds}=await availabilityBySource(ids);
 const accepted=targets.filter(t=>{const s=ownedById.get(t.trackId);return !!s&&sameDiscoveryVocalPitchIdentity(vocalPitchStemIds.get(s),t);});
 if(!accepted.length)return [];
 const v=vocalPitchFrames;
 const rows=await db.select({
  sourceId:sourceAssets.id,sourceChecksumSha256:vocalAnalyses.sourceChecksumSha256,stemAssetId:stemAssets.id,stemChecksumSha256:vocalAnalyses.stemChecksumSha256,
  separationJobId:processingJobs.id,analysisId:vocalAnalyses.id,analysisEngine:vocalAnalyses.analysisEngine,analysisEngineVersion:vocalAnalyses.analysisEngineVersion,
  fileSizeBytes:stemAssets.fileSizeBytes,durationSeconds:stemAssets.durationSeconds,sampleRate:stemAssets.sampleRate,channels:stemAssets.channels,format:stemAssets.format,codec:stemAssets.codec,
  frameCount:sql<number>`count(*)`,voicedFrames:sql<number>`count(*) filter (where ${v.voiced} and ${v.confidence}>=0.75)`,minIndex:sql<number>`min(${v.frameIndex})`,maxIndex:sql<number>`max(${v.frameIndex})`,
  validRows:sql<boolean>`bool_and(${v.timestampMs}=round((${v.frameIndex}::numeric*660+662)*1000/22050) and ${v.confidence} between 0 and 1 and case when ${v.voiced} then ${v.frequencyHz} is not null and ${v.frequencyHz} between 50 and 1200 and ${v.midiFloat} is not null and ${v.midiFloat} between 20 and 120 and ${v.nearestMidiNote} is not null and ${v.nearestMidiNote} between 20 and 120 else ${v.frequencyHz} is null and ${v.midiFloat} is null and ${v.nearestMidiNote} is null end)`
 }).from(vocalAnalyses).innerJoin(v,eq(v.vocalAnalysisId,vocalAnalyses.id))
 .innerJoin(stemAssets,eq(stemAssets.id,vocalAnalyses.stemAssetId)).innerJoin(sourceAssets,eq(sourceAssets.id,vocalAnalyses.sourceAssetId)).innerJoin(processingJobs,eq(processingJobs.id,stemAssets.separationJobId))
 .where(and(inArray(stemAssets.id,[...new Set(accepted.map(t=>t.stemAssetId))]),inArray(sourceAssets.id,ids),
  eq(vocalAnalyses.status,"complete"),eq(vocalAnalyses.stage,"complete"),sql`${vocalAnalyses.analyzedAt} is not null and ${vocalAnalyses.completedAt} is not null`,
  eq(vocalAnalyses.analysisEngine,LOCAL_VOCAL_ANALYSIS_ENGINE),eq(vocalAnalyses.analysisEngineVersion,LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION),
  eq(vocalAnalyses.sourceChecksumSha256,sourceAssets.checksumSha256),eq(vocalAnalyses.stemChecksumSha256,stemAssets.checksumSha256),
  eq(vocalAnalyses.projectId,stemAssets.projectId),eq(sourceAssets.projectId,stemAssets.projectId),eq(sourceAssets.id,stemAssets.sourceAssetId),
  eq(processingJobs.projectId,stemAssets.projectId),eq(processingJobs.sourceAssetId,sourceAssets.id),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete"),eq(stemAssets.stemType,"vocals"),
  or(and(eq(processingJobs.model,"stems_4"),eq(stemAssets.engine,"mdx"),eq(stemAssets.model,"kim_vocal_2")),and(eq(processingJobs.model,"deep_4s"),eq(stemAssets.engine,"demucs"),eq(stemAssets.model,"deep_4s")))))
 .groupBy(vocalAnalyses.id,stemAssets.id,sourceAssets.id,processingJobs.id);
 const current=(await availabilityBySource(ids)).vocalPitchStemIds;
 const result:{target:DiscoveryVocalPitchTarget;evidence:DiscoveryVocalPitchEvidence}[]=[];
 for(const target of accepted){
  const sourceId=ownedById.get(target.trackId);if(!sourceId||!sameDiscoveryVocalPitchIdentity(current.get(sourceId),target))continue;
  const r=rows.find(x=>x.sourceId===sourceId&&x.stemAssetId===target.stemAssetId);if(!r||r.sampleRate!==44100||r.channels!==2||r.format!=="wav"||r.codec!=="pcm_s16le"||r.fileSizeBytes<=44||(r.fileSizeBytes-44)%4!==0)continue;
  const frames=(r.fileSizeBytes-44)/4;if(Math.round(frames/44100)!==r.durationSeconds)continue;
  const evidence=completeDiscoveryVocalPitch({role:"vocals",sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemAssetId:r.stemAssetId,stemChecksumSha256:r.stemChecksumSha256,separationJobId:r.separationJobId,analysisId:r.analysisId,frames,analysisEngine:r.analysisEngine,analysisEngineVersion:r.analysisEngineVersion,frameCount:Number(r.frameCount),voicedFrames:Number(r.voicedFrames),minIndex:Number(r.minIndex),maxIndex:Number(r.maxIndex),validRows:r.validRows},target);
  if(evidence)result.push({target,evidence});
 }
 return result;
}

/** No audio decoding on a catalogue query. Evidence must come from the
 * completed exact selected vocal bank, not a recent attempt or old bank. */
async function discoveryVocalCoverageBySource(sourceAssetIds:string[],selectedVocals:string|ReadonlyMap<string,string>){
 const allowed=typeof selectedVocals==="string"?[selectedVocals]:[...new Set(selectedVocals.values())],result=new Map<string,DiscoveryVocalRoleEvidence>();
 if(!allowed.length||!sourceAssetIds.length)return result;
 const rows=await db.select({sourceId:stemAssets.sourceAssetId,sourceChecksumSha256:sourceAssets.checksumSha256,stemAssetId:stemAssets.id,stemChecksumSha256:stemAssets.checksumSha256,
   fileSizeBytes:stemAssets.fileSizeBytes,durationSeconds:stemAssets.durationSeconds,sampleRate:stemAssets.sampleRate,channels:stemAssets.channels,format:stemAssets.format,codec:stemAssets.codec,metadata:processingJobs.metadata})
  .from(stemAssets).innerJoin(sourceAssets,eq(sourceAssets.id,stemAssets.sourceAssetId)).innerJoin(processingJobs,eq(processingJobs.id,stemAssets.separationJobId))
  .where(and(inArray(stemAssets.sourceAssetId,[...new Set(sourceAssetIds)]),inArray(stemAssets.id,allowed),eq(stemAssets.stemType,"vocals"),eq(stemAssets.engine,"mdx"),eq(stemAssets.model,"kim_vocal_2"),
    eq(processingJobs.sourceAssetId,stemAssets.sourceAssetId),eq(processingJobs.projectId,stemAssets.projectId),eq(sourceAssets.projectId,stemAssets.projectId),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete")));
 for(const row of rows){if(typeof selectedVocals!=="string"&&selectedVocals.get(row.sourceId)!==row.stemAssetId)continue;const e=discoveryVocalRoleFromMetadata(row);if(e)result.set(row.sourceId,e);}
 return result;
}

/** Exact selected drum texture receipts; do not reuse a completed historical job. */
async function discoveryDrumTextureBySource(sourceAssetIds:string[],selectedDrums:string|ReadonlyMap<string,string>){
 const allowed=typeof selectedDrums==="string"?[selectedDrums]:[...new Set(selectedDrums.values())], result=new Map<string,DiscoveryDrumTextureEvidence>();
 if(!allowed.length||!sourceAssetIds.length)return result;
 const rows=await db.select({sourceId:stemAssets.sourceAssetId,sourceChecksumSha256:sourceAssets.checksumSha256,stemAssetId:stemAssets.id,stemChecksumSha256:stemAssets.checksumSha256,
  separationJobId:stemAssets.separationJobId,engine:stemAssets.engine,model:stemAssets.model,modelVersion:stemAssets.modelVersion,bankModel:processingJobs.model,
  fileSizeBytes:stemAssets.fileSizeBytes,durationSeconds:stemAssets.durationSeconds,sampleRate:stemAssets.sampleRate,channels:stemAssets.channels,format:stemAssets.format,codec:stemAssets.codec,metadata:processingJobs.metadata})
  .from(stemAssets).innerJoin(sourceAssets,eq(sourceAssets.id,stemAssets.sourceAssetId)).innerJoin(processingJobs,eq(processingJobs.id,stemAssets.separationJobId))
  .where(and(inArray(stemAssets.sourceAssetId,[...new Set(sourceAssetIds)]),inArray(stemAssets.id,allowed),eq(stemAssets.stemType,"drums"),
   eq(processingJobs.sourceAssetId,stemAssets.sourceAssetId),eq(processingJobs.projectId,stemAssets.projectId),eq(sourceAssets.projectId,stemAssets.projectId),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete")));
 for(const row of rows){
  if(typeof selectedDrums!=="string"&&selectedDrums.get(row.sourceId)!==row.stemAssetId)continue;
  const e=discoveryDrumTextureFromMetadata(row);if(e)result.set(row.sourceId,e);
 }
 return result;
}

/** Only current, completed local drum estimates may influence live timing. */
async function isolatedDrumTempoBySource(sourceAssetIds:string[], selectedDrums:string|ReadonlyMap<string,string>) {
  const uniqueIds = [...new Set(sourceAssetIds)];
  const allowed=typeof selectedDrums==="string"?[selectedDrums]:[...new Set(selectedDrums.values())];
  if (uniqueIds.length === 0||allowed.length===0) return new Map<string, IsolatedDrumTempoEvidence>();
  const rows = await db.select({
    sourceAssetId: drumAnalyses.sourceAssetId,
    stemAssetId: drumAnalyses.stemAssetId,
    sourceChecksumSha256: drumAnalyses.sourceChecksumSha256,
    currentSourceChecksumSha256: sourceAssets.checksumSha256,
    stemChecksumSha256: drumAnalyses.stemChecksumSha256,
    currentStemChecksumSha256: stemAssets.checksumSha256,
    sourceDurationSeconds: sourceAssets.durationSeconds,
    stemDurationSeconds: stemAssets.durationSeconds,
    bpm: drumAnalyses.bpm,
    bpmConfidence: drumAnalyses.bpmConfidence,
    beatGrid: drumAnalyses.beatGrid,
    beatConfidence: drumAnalyses.beatConfidence,
    analysisEngine: drumAnalyses.analysisEngine,
    analysisEngineVersion: drumAnalyses.analysisEngineVersion,
  }).from(drumAnalyses)
    .innerJoin(sourceAssets, eq(sourceAssets.id, drumAnalyses.sourceAssetId))
    .innerJoin(stemAssets, eq(stemAssets.id, drumAnalyses.stemAssetId))
    .where(and(
      inArray(drumAnalyses.sourceAssetId, uniqueIds),
      eq(drumAnalyses.status, "complete"),
      eq(drumAnalyses.analysisEngine, LOCAL_DRUM_ANALYSIS_ENGINE),
      eq(drumAnalyses.analysisEngineVersion, LOCAL_DRUM_ANALYSIS_ENGINE_VERSION),
      eq(drumAnalyses.sourceChecksumSha256, sourceAssets.checksumSha256),
      eq(drumAnalyses.stemChecksumSha256, stemAssets.checksumSha256),
      eq(stemAssets.sourceAssetId, drumAnalyses.sourceAssetId),
      eq(stemAssets.stemType, "drums"),
      inArray(stemAssets.id,allowed),
    ));
  const result = new Map<string, IsolatedDrumTempoEvidence>();
  for (const row of rows) {
    if (result.has(row.sourceAssetId) || row.beatGrid === null
      || (typeof selectedDrums!=="string"&&selectedDrums.get(row.sourceAssetId)!==row.stemAssetId)) continue;
    let beatGrid: unknown;
    try { beatGrid = JSON.parse(row.beatGrid); } catch { continue; }
    const measured = normaliseIsolatedDrumTempoEvidence({
      bpm: row.bpm,
      bpmConfidence: row.bpmConfidence,
      beatGrid,
      beatConfidence: row.beatConfidence,
      durationMs: Math.round(Math.min(row.sourceDurationSeconds, row.stemDurationSeconds) * 1000),
    });
    if (!measured) continue;
    result.set(row.sourceAssetId, {
      ...measured,
      stemAssetId: row.stemAssetId,
      sourceChecksumSha256: row.sourceChecksumSha256,
      stemChecksumSha256: row.stemChecksumSha256,
      analysisEngine: row.analysisEngine,
      analysisEngineVersion: row.analysisEngineVersion,
    });
  }
  return result;
}

async function analysisBySource(sourceAssetIds: string[]): Promise<Map<string, TrackAnalysis>> {
  const uniqueIds = [...new Set(sourceAssetIds)];
  if (uniqueIds.length === 0) return new Map();
  const rows = await db
    .select({
      sourceAssetId: sourceAnalyses.sourceAssetId,
      status: sourceAnalyses.status,
      bpm: sourceAnalyses.bpm,
      bpmConfidence: sourceAnalyses.bpmConfidence,
      beatConfidence: sourceAnalyses.beatConfidence,
      keyConfidence: sourceAnalyses.keyConfidence,
      analysisEngine: sourceAnalyses.analysisEngine,
      analysisEngineVersion: sourceAnalyses.analysisEngineVersion,
      musicalKey: sourceAnalyses.musicalKey,
      sourceChecksumSha256: sourceAnalyses.sourceChecksumSha256,
      currentChecksumSha256: sourceAssets.checksumSha256,
    })
    .from(sourceAnalyses)
    .innerJoin(sourceAssets, eq(sourceAssets.id, sourceAnalyses.sourceAssetId))
    .where(inArray(sourceAnalyses.sourceAssetId, uniqueIds));
  return new Map(rows.map((row) => [
    row.sourceAssetId,
    {
      status: row.sourceChecksumSha256 === row.currentChecksumSha256 ? row.status : "stale",
      bpm: row.sourceChecksumSha256 === row.currentChecksumSha256 ? row.bpm : null,
      bpmConfidence: row.sourceChecksumSha256 === row.currentChecksumSha256 ? currentBpmConfidence(row) : null,
      beatConfidence: row.sourceChecksumSha256 === row.currentChecksumSha256 ? currentBeatConfidence(row) : null,
      keyConfidence: row.sourceChecksumSha256 === row.currentChecksumSha256 ? currentKeyConfidence(row) : null,
      musicalKey: row.sourceChecksumSha256 === row.currentChecksumSha256 ? row.musicalKey : null,
    },
  ]));
}

const trackSelection = {
  id: tracks.id,
  title: tracks.title,
  artist: tracks.artist,
  album: tracks.album,
  durationSeconds: tracks.durationSeconds,
  playCount: tracks.playCount,
  rating: tracks.rating,
  labels: tracks.labels,
  lastPlayedAt: tracks.lastPlayedAt,
  createdAt: tracks.createdAt,
  projectId: tracks.projectId,
  sourceAssetId: tracks.sourceAssetId,
};

// -------------------------------------------------------------------- intake

export interface AddTrackResult {
  track: TrackSummary;
  /** False when an identical file (same checksum) was already in the
   * library — the existing track is returned and NO new audio stored. */
  created: boolean;
  /** Honest enqueue state from the shared intake path. */
  separationQueued: boolean;
}

export interface DuplicateTrackRepairResult {
  mergedTrackCount: number;
  checksumIdentityCount: number;
}

/**
 * Repair tracks created before checksum-locked intake. The migration-owned
 * database function is also run during desktop upgrades, so calling this is
 * safe to repeat after an interrupted upgrade or when repairing an existing
 * library on demand. Migration 0023 keeps the oldest track identity, prefers
 * the most complete nonblank title/artist/album candidate, and breaks ties in
 * favor of the keeper before older candidates. Blank candidates never erase
 * populated metadata.
 */
export async function repairDuplicateLibraryTracks(): Promise<DuplicateTrackRepairResult> {
  const result = await db.execute(sql`
    SELECT tracks_merged, checksums_backfilled
    FROM repair_waveyard_library_track_duplicates()
  `);
  const rows = (result as unknown as {
    rows?: Array<{ tracks_merged: number | string; checksums_backfilled: number | string }>;
  }).rows ?? [];
  return {
    mergedTrackCount: Number(rows[0]?.tracks_merged ?? 0),
    checksumIdentityCount: Number(rows[0]?.checksums_backfilled ?? 0),
  };
}

/**
 * Serialize library intake for the same owner and audio content across API
 * processes. The lock is session-scoped because ingestion uses the shared DB
 * pool and must not hold an open transaction while writing files/enqueuing.
 */
async function withLibraryUploadLock<T>(
  ownerId: string,
  checksum: string,
  operation: () => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const lockKey = `waveyard-library-upload:${ownerId}:${checksum}`;
  let locked = false;
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [lockKey]);
    locked = true;
    return await operation();
  } finally {
    try {
      if (locked) {
        await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [lockKey]);
      }
    } finally {
      client.release();
    }
  }
}

/**
 * Add an audio FILE as MUSIC: create (or reuse) the library container
 * project, run the existing source-intake pipeline (probe, checksum, private
 * storage, separation/waveform jobs), and create the listening Track.
 *
 * Idempotent per file content: a second add of the same bytes returns the
 * existing track without storing anything.
 */
export async function addTrackFromAudioFile(input: {
  ownerId: string;
  filePath: string;
  filename: string;
  mimeType: string;
  model?: string;
  device?: "auto" | "cpu" | "cuda";
  title?: string;
  artist?: string;
  album?: string;
  prepareSeparation?: boolean;
}): Promise<AddTrackResult> {
  const checksum = await checksumFile(input.filePath);

  return withLibraryUploadLock(input.ownerId, checksum, async () => {
    const [existing] = await db
      .select(trackSelection)
      .from(tracks)
      .innerJoin(sourceAssets, eq(tracks.sourceAssetId, sourceAssets.id))
      .where(and(eq(tracks.ownerId, input.ownerId), eq(sourceAssets.checksumSha256, checksum)))
      .orderBy(desc(tracks.createdAt))
      .limit(1);
    if (existing !== undefined) {
      const [summary] = await summariesFor([existing]);
      return { track: summary, created: false, separationQueued: false };
    }

    const probedAudio = await probeAudio(input.filePath);
    const derived = deriveTrackMetadata(input.filename);
    const title = (input.title ?? "").trim() || probedAudio.tags?.title || derived.title;
    const artist = (input.artist ?? "").trim() || probedAudio.tags?.artist || derived.artist;
    const album = (input.album ?? "").trim() || probedAudio.tags?.album || "";

    // A previous request may have completed source/job creation but lost its
    // client before it inserted the library track. Reuse that committed intake
    // rather than storing the same audio and scheduling another job.
    const [orphanedIntake] = await db
      .select({ source: sourceAssets, projectId: projects.id })
      .from(sourceAssets)
      .innerJoin(projects, eq(sourceAssets.projectId, projects.id))
      .where(and(
        eq(projects.ownerId, input.ownerId),
        eq(projects.kind, "library"),
        eq(sourceAssets.checksumSha256, checksum),
      ))
      .orderBy(asc(sourceAssets.createdAt))
      .limit(1);

    if (orphanedIntake !== undefined) {
      const [row] = await db
        .insert(tracks)
        .values({
          ownerId: input.ownerId,
          sourceChecksumSha256: checksum,
          title,
          artist,
          album,
          sourceAssetId: orphanedIntake.source.id,
          projectId: orphanedIntake.projectId,
          durationSeconds: orphanedIntake.source.durationSeconds,
        })
        .returning(trackSelection);
      const [summary] = await summariesFor([row]);
      const [activeSeparation] = await db
        .select({ id: processingJobs.id })
        .from(processingJobs)
        .where(and(
          eq(processingJobs.sourceAssetId, orphanedIntake.source.id),
          eq(processingJobs.type, "separation"),
          inArray(processingJobs.status, ["queued", "running"]),
        ))
        .limit(1);
      return { track: summary, created: true, separationQueued: activeSeparation !== undefined };
    }

    const [container] = await db
      .insert(projects)
      .values({
        ownerId: input.ownerId,
        title: libraryContainerProjectName(title),
        description: "Waveyard library container — created automatically when this track was added as music.",
        kind: "library",
        visibility: "private",
      })
      .returning({ id: projects.id });

    const ingestInput = {
      projectId: container.id,
      filePath: input.filePath,
      filename: input.filename,
      mimeType: input.mimeType,
      probedAudio,
      model: input.model ?? defaultSeparationModel(),
      device: input.device ?? "auto",
      provenance: { method: "local-upload" as const, title, artist, metadata: { intake: "waveyard-library" } },
    };
    const ingest = input.prepareSeparation === false
      ? await ingestSourceFile({ ...ingestInput, prepareProcessing: false })
      : await ingestSourceFile({ ...ingestInput, prepareProcessing: true });

    const [row] = await db
      .insert(tracks)
      .values({
        ownerId: input.ownerId,
        sourceChecksumSha256: checksum,
        title,
        artist,
        album,
        sourceAssetId: ingest.source.id,
        projectId: container.id,
        durationSeconds: ingest.source.durationSeconds,
      })
      .returning(trackSelection);
    const [summary] = await summariesFor([row]);
    return { track: summary, created: true, separationQueued: ingest.separationQueued };
  });
}

// ------------------------------------------------------------- track reading

export async function listTracks(input: {
  ownerId: string;
  search?: string;
  limit?: number;
  /** Explicit curation only; never infer liking from playback or imports. */
  favourites?: boolean;
}): Promise<TrackSummary[]> {
  const search = (input.search ?? "").trim().replace(/\s+/g, " ");
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 500);
  if (input.favourites === true) {
    // Filter the entire owner's catalogue before taking a bounded page, so an
    // older high rating is not hidden by the latest-import window.
    const rows = await db.select(trackSelection).from(tracks).where(and(
      eq(tracks.ownerId, input.ownerId), gte(tracks.rating, 4),
      search ? or(ilike(tracks.title, `%${search}%`), ilike(tracks.artist, `%${search}%`), ilike(tracks.album, `%${search}%`)) : undefined,
    )).orderBy(desc(tracks.rating), desc(tracks.createdAt), asc(tracks.id)).limit(Number.isSafeInteger(limit) ? limit : 200);
    return summariesFor(rows);
  }
  const rows = search
    ? await db
        .select(trackSelection)
        .from(tracks)
        .where(
          and(
            eq(tracks.ownerId, input.ownerId),
            or(
              ilike(tracks.title, `%${search}%`),
              ilike(tracks.artist, `%${search}%`),
              ilike(tracks.album, `%${search}%`),
            ),
          ),
        )
        .orderBy(desc(tracks.createdAt))
        .limit(limit)
    : await db
        .select(trackSelection)
        .from(tracks)
        .where(eq(tracks.ownerId, input.ownerId))
        .orderBy(desc(tracks.createdAt))
        .limit(limit);
  return summariesFor(rows);
}

export async function listRecentlyPlayed(ownerId: string, limit = 12): Promise<TrackSummary[]> {
  const rows = await db
    .select(trackSelection)
    .from(tracks)
    .where(and(eq(tracks.ownerId, ownerId), sql`${tracks.lastPlayedAt} is not null`))
    .orderBy(desc(tracks.lastPlayedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  return summariesFor(rows);
}

/**
 * Read-only deletion protection. Library audio removal is not implemented;
 * callers must not turn a missing deletion workflow into a source/project
 * cascade. Include clip-only references as well as each lane's default stem.
 */
export async function getTrackDeletionProtection(ownerId: string, trackId: string) {
  const [track] = await db.select({ sourceAssetId: tracks.sourceAssetId })
    .from(tracks).where(and(eq(tracks.id, trackId), eq(tracks.ownerId, ownerId))).limit(1);
  if (!track) return null;
  const references = track.sourceAssetId
    ? await db.selectDistinct({
      id: projects.id, name: projects.title, ownerId: projects.ownerId,
    }).from(remixSessions)
      .innerJoin(projects, eq(projects.id, remixSessions.projectId))
      .innerJoin(remixTracks, eq(remixTracks.remixSessionId, remixSessions.id))
      .leftJoin(remixClips, eq(remixClips.remixTrackId, remixTracks.id))
      .innerJoin(stemAssets, or(
        eq(stemAssets.id, remixTracks.stemAssetId),
        eq(stemAssets.id, remixClips.stemAssetId),
      ))
      .where(eq(stemAssets.sourceAssetId, track.sourceAssetId))
    : [];
  return {
    inUse: references.length > 0,
    // Do not reveal another owner's project names through an owned song.
    studioProjects: references.filter(project => project.ownerId === ownerId)
      .map(({ id, name }) => ({ id, name })),
  };
}

export async function getTrack(ownerId: string, trackId: string, pin?: LeadClockBank): Promise<TrackDetail | null> {
  if(pin && pin.trackId!==trackId)return null;
  const [row] = await db
    .select(trackSelection)
    .from(tracks)
    .where(and(eq(tracks.id, trackId), eq(tracks.ownerId, ownerId)))
    .limit(1);
  if (row === undefined) return null;

  const [source] = await db.select().from(sourceAssets).where(eq(sourceAssets.id, row.sourceAssetId)).limit(1);
  if (source === undefined) return null;

  const stemRows = await db
    .select({
      id: stemAssets.id,
      stemType: stemAssets.stemType,
      engine: stemAssets.engine,
      durationSeconds: stemAssets.durationSeconds,
      codec: stemAssets.codec,
      format: stemAssets.format,
      sampleRate: stemAssets.sampleRate,
      channels: stemAssets.channels,
      fileSizeBytes: stemAssets.fileSizeBytes,
      storageKey: stemAssets.storageKey,
      checksumSha256: stemAssets.checksumSha256,
      separationJobId: stemAssets.separationJobId,
      model: stemAssets.model,
      createdAt: stemAssets.createdAt,
    })
    .from(stemAssets)
    .where(and(eq(stemAssets.sourceAssetId, row.sourceAssetId), eq(stemAssets.projectId, row.projectId)));
  const pinned = pin ? selectPinnedPlaybackStemBank(stemRows,pin) : null;
  if(pin && !pinned)return null;
  const stemBank = pinned?.bank ?? selectPlaybackStemBank(stemRows);
  const mixCorrectionAssetId = stemBank.find((stem) => stem.stemType === "mix-correction")?.id ?? null;
  const activeIds = new Set(stemBank.map(stem => stem.id));
  const alternateRows = stemRows.filter(stem => !activeIds.has(stem.id)
    && stem.engine !== "passthrough-unseparated" && stem.stemType !== "mix-correction"
    && !stem.stemType.includes("/"));
  const geometries = new Map<string, StemPcmGeometry>();
  const storage = getStorage();
  // At most 44 bytes per candidate, sequentially; do not read the full audio
  // or assume arbitrary WAV file sizes represent decoded frame counts.
  for (const stem of [...stemBank, ...alternateRows]) {
    const exact = await readExactStemGeometryFromStorage(stem, storage);
    if (exact) geometries.set(stem.id, exact);
  }
  const exactBankSeconds = coherentFullBankDuration(stemBank, geometries);
  // A retained, non-current bank must still be the exact complete canonical
  // bank that was heard. An incomplete or displaced file is not permission
  // to substitute the newer separation. Preserve current-bank compatibility.
  if(pinned?.historical && exactBankSeconds===null)return null;
  if(pin && !(await Promise.all(stemBank.map(stem=>storage.exists(stem.storageKey)))).every(Boolean))return null;
  const toTrackStem = ({ id, stemType, engine, durationSeconds, checksumSha256, separationJobId, storageKey }: typeof stemRows[number]): TrackStem => {
    const pcmGeometry = geometries.get(id);
    return { id, stemType, engine, durationSeconds: pcmGeometry ? pcmGeometry.frames / pcmGeometry.sampleRate : durationSeconds,
      ...(pcmGeometry ? { pcmGeometry, ...(checksumSha256 && /^[a-f0-9]{64}$/.test(checksumSha256) ? {checksumSha256,separationJobId,...(storage.getLocalPath(storageKey)?{localExactPcmRange:true as const}:{})} : {}) } : {}) };
  };
  const visibleStemRows = stemBank.filter((stem) => stem.stemType !== "mix-correction").map(toTrackStem);
  const alternateStems = alternateRows.map(toTrackStem);

  const [analysis] = await db
    .select({
      status: sourceAnalyses.status,
      bpm: sourceAnalyses.bpm,
      bpmConfidence: sourceAnalyses.bpmConfidence,
      beatConfidence: sourceAnalyses.beatConfidence,
      keyConfidence: sourceAnalyses.keyConfidence,
      analysisEngine: sourceAnalyses.analysisEngine,
      analysisEngineVersion: sourceAnalyses.analysisEngineVersion,
      musicalKey: sourceAnalyses.musicalKey,
      sourceChecksumSha256: sourceAnalyses.sourceChecksumSha256,
    })
    .from(sourceAnalyses)
    .where(eq(sourceAnalyses.sourceAssetId, row.sourceAssetId))
    .limit(1);
  const activeDrums = visibleStemRows.find(stem => stem.stemType === "drums");
  const isolatedDrumTempo = activeDrums
    ? (await isolatedDrumTempoBySource([row.sourceAssetId], activeDrums.id)).get(row.sourceAssetId) ?? null
    : null;
  const drumTextureProfile=activeDrums&&completeDiscoveryDrumBank(visibleStemRows)?(await discoveryDrumTextureBySource([row.sourceAssetId],activeDrums.id)).get(row.sourceAssetId)??null:null;
  const activeVocal=visibleStemRows.find(stem=>stem.stemType==="vocals"&&stem.engine!=="passthrough-unseparated");
  const vocalRoleCoverage=activeVocal?(await discoveryVocalCoverageBySource([row.sourceAssetId],activeVocal.id)).get(row.sourceAssetId)??null:null;

  const [latestJob] = await db
    .select({
      id: processingJobs.id,
      status: processingJobs.status,
      stage: processingJobs.stage,
      model: processingJobs.model,
      errorCode: processingJobs.errorCode,
      metadata: processingJobs.metadata,
    })
    .from(processingJobs)
    .where(and(eq(processingJobs.sourceAssetId, row.sourceAssetId), eq(processingJobs.type, "separation")))
    .orderBy(desc(processingJobIsActive(processingJobs.status)), desc(processingJobs.updatedAt), desc(processingJobs.createdAt))
    .limit(1);
  const availability = resolveStemAvailability({
    stems: stemBank,
    deepFourAvailable: hasCompleteNativeBank(stemRows, DEEP_FOUR_MODEL_ID),
    deepSixAvailable: hasCompleteNativeBank(stemRows, DEEP_MODEL_ID),
    separationPending: latestJob !== undefined && isActiveSeparation(latestJob.status),
    separationJob: latestJob,
  });
  const realStems = visibleStemRows.filter((stem) => stem.engine !== "passthrough-unseparated");
  const passthrough = visibleStemRows.find((stem) => stem.engine === "passthrough-unseparated");
  const playback =
    realStems.length > 0
      ? { assetIds: realStems.map((stem) => stem.id), kind: "stems" as const }
      : { assetIds: [passthrough?.id ?? source.id], kind: "source" as const };

  const pitchIdentity=(await availabilityBySource([row.sourceAssetId])).vocalPitchStemIds.get(row.sourceAssetId);
  const vocalPitchTarget=pitchIdentity&&activeVocal?.id===pitchIdentity.stemAssetId?{trackId:row.id,...pitchIdentity}:undefined;
  return {
    ...toSummary(row, availability),
    ...(vocalPitchTarget?{vocalPitchTarget}:{}),
    ...(playback.kind === "stems" && exactBankSeconds !== null ? { durationSeconds: exactBankSeconds } : {}),
    source: {
      id: source.id,
      originalFilename: source.originalFilename,
      codec: source.codec,
      sampleRate: source.sampleRate,
      channels: source.channels,
      bitrate: source.bitrate,
      durationSeconds: row.durationSeconds,
    },
    stems: visibleStemRows,
    ...(alternateStems.length > 0 ? { alternateStems } : {}),
    mixCorrectionAssetId,
    analysis: analysis === undefined && isolatedDrumTempo === null && vocalRoleCoverage===null && drumTextureProfile===null ? null : {
      status: analysis === undefined
        ? "complete"
        : analysis.sourceChecksumSha256 === source.checksumSha256 ? analysis.status : "stale",
      bpm: analysis?.sourceChecksumSha256 === source.checksumSha256 ? analysis.bpm : null,
      bpmConfidence: analysis?.sourceChecksumSha256 === source.checksumSha256 ? currentBpmConfidence(analysis) : null,
      beatConfidence: analysis?.sourceChecksumSha256 === source.checksumSha256 ? currentBeatConfidence(analysis) : null,
      keyConfidence: analysis?.sourceChecksumSha256 === source.checksumSha256 ? currentKeyConfidence(analysis) : null,
      musicalKey: analysis?.sourceChecksumSha256 === source.checksumSha256 ? analysis.musicalKey : null,
      isolatedDrumTempo,
      vocalRoleCoverage,
      drumTextureProfile,
    },
    playback,
  };
}

function isActiveSeparation(status: string): boolean {
  return !(PROCESSING_JOB_TERMINAL_STATUSES as readonly string[]).includes(status);
}

/** Start the standard separation, or explicitly run Deep on an existing
 * stem bank without deleting it. The claim helper handles duplicate clicks. */
export async function startSeparationForTrack(
  ownerId: string,
  trackId: string,
  deps?: StartSeparationDeps & { deepStatus?: (model: typeof DEEP_MODEL_ID | typeof DEEP_FOUR_MODEL_ID) => { prepared: true } | { prepared: false; reason: string } },
  requestedModel?: typeof DEEP_MODEL_ID | typeof DEEP_FOUR_MODEL_ID,
): Promise<StartTrackSeparationResult> {
  const [track] = await db
    .select({ projectId: tracks.projectId, sourceAssetId: tracks.sourceAssetId })
    .from(tracks)
    .where(and(eq(tracks.ownerId, ownerId), eq(tracks.id, trackId)))
    .limit(1);
  if (!track) return { outcome: "not-found" };

  const [stemRows, previousJobs] = await Promise.all([
    db
      .select({
        engine: stemAssets.engine, stemType: stemAssets.stemType,
        separationJobId: stemAssets.separationJobId, model: stemAssets.model, createdAt: stemAssets.createdAt,
      })
      .from(stemAssets)
      .where(eq(stemAssets.sourceAssetId, track.sourceAssetId)),
    db
      .select()
      .from(processingJobs)
      .where(and(
        eq(processingJobs.sourceAssetId, track.sourceAssetId),
        eq(processingJobs.type, "separation"),
      ))
      .orderBy(desc(processingJobIsActive(processingJobs.status)), desc(processingJobs.updatedAt), desc(processingJobs.createdAt))
      .limit(1),
  ]);

  const realStems = selectPlaybackStemBank(stemRows).filter((stem) =>
    stem.engine !== "passthrough-unseparated" && stem.stemType !== "mix-correction",
  );
  const deep = requestedModel === DEEP_MODEL_ID || requestedModel === DEEP_FOUR_MODEL_ID;
  if (deep && realStems.length === 0) {
    return { outcome: "deep-needs-stems", reason: "Start standard separation before running a Deep pass." };
  }
  const requestedBank = deep ? selectPlaybackStemBank(stemRows.filter(stem => stem.model === requestedModel)).filter(stem => stem.stemType !== "mix-correction") : [];
  const requiredRoles = requestedModel === DEEP_FOUR_MODEL_ID ? ["vocals", "drums", "bass", "other"] : DEEP_STEM_TYPES;
  if (realStems.length > 0 && (!deep || requiredRoles.every(type =>
    requestedBank.some(stem => stem.stemType === type),
  ))) {
    return { outcome: "already-separated", stemCount: deep ? requestedBank.length : realStems.length };
  }

  const previousJob = previousJobs[0];
  if (previousJob && isActiveSeparation(previousJob.status)) {
    return { outcome: "already-active", job: previousJob };
  }
  if (!deep && previousJob && previousJob.status !== "cancelled") {
    return { outcome: "previous-attempt", job: previousJob };
  }

  if (deep) {
    const status = deps?.deepStatus ? deps.deepStatus(requestedModel!) : deepEngineStatusForThisRuntime(process.env, requestedModel);
    if (!status.prepared) return { outcome: "deep-unavailable", reason: status.reason };
  }
  const model = requestedModel ?? defaultSeparationModel();
  const started = await startSeparationJob(
    db,
    {
      projectId: track.projectId,
      sourceAssetId: track.sourceAssetId,
      type: "separation",
      status: "queued",
      stage: "queued",
      idempotencyKey: deep
        ? `separation-deep:${track.sourceAssetId}${requestedModel === DEEP_FOUR_MODEL_ID ? ":four" : ""}`
        : `separation:${track.sourceAssetId}:${model}`,
      model,
      requestedDevice: "auto",
      metadata: JSON.stringify({ intake: "waveyard-library", trigger: deep ? "library-deep" : "direct-start" }),
    },
    (job) => ({
      processingJobId: job.id,
      projectId: track.projectId,
      sourceAssetId: track.sourceAssetId,
      model,
      requestedDevice: "auto",
    }),
    deps,
  );

  if (started.outcome === "active") return { outcome: "already-active", job: started.active };
  if (started.outcome === "not-queued") {
    return { outcome: "not-queued", job: started.job, reason: started.reason };
  }
  return { outcome: "queued", job: started.job };
}

// ------------------------------------------------------- play count + state

export async function recordPlay(
  ownerId: string,
  trackId: string,
): Promise<TrackSummary | null> {
  const [updated] = await db
    .update(tracks)
    .set({ playCount: sql`${tracks.playCount} + 1`, lastPlayedAt: new Date() })
    .where(and(eq(tracks.id, trackId), eq(tracks.ownerId, ownerId)))
    .returning(trackSelection);
  if (updated === undefined) return null;
  await savePlaybackState(ownerId, { currentTrackId: trackId });
  const [summary] = await summariesFor([updated]);
  return summary;
}

export interface PlaybackStatePayload {
  currentTrackId: string | null;
  positionSeconds: number;
  stemMix: StemMix;
  masterVolume: number;
  repeatMode: "off" | "all" | "one";
  shuffle: boolean;
  updatedAt: string;
}

export async function getPlaybackState(ownerId: string): Promise<PlaybackStatePayload> {
  const [row] = await db.select().from(playbackState).where(eq(playbackState.ownerId, ownerId)).limit(1);
  if (row === undefined) {
    return {
      currentTrackId: null,
      positionSeconds: 0,
      stemMix: {},
      masterVolume: 1,
      repeatMode: "off",
      shuffle: false,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    currentTrackId: row.currentTrackId,
    positionSeconds: row.positionSeconds,
    stemMix: parseStemMix(row.stemMix),
    masterVolume: row.masterVolume,
    repeatMode: (["off", "all", "one"] as const).includes(row.repeatMode as "off")
      ? (row.repeatMode as "off" | "all" | "one")
      : "off",
    shuffle: row.shuffle,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function savePlaybackState(
  ownerId: string,
  patch: {
    currentTrackId?: string | null;
    positionSeconds?: number;
    stemMix?: StemMix;
    masterVolume?: number;
    repeatMode?: "off" | "all" | "one";
    shuffle?: boolean;
  },
): Promise<PlaybackStatePayload> {
  const values = {
    ownerId,
    currentTrackId: patch.currentTrackId ?? null,
    positionSeconds:
      typeof patch.positionSeconds === "number" && Number.isFinite(patch.positionSeconds)
        ? Math.max(0, patch.positionSeconds)
        : 0,
    stemMix: serializeStemMix(patch.stemMix !== undefined ? normalizeStemMix(patch.stemMix) : {}),
    masterVolume:
      typeof patch.masterVolume === "number" && Number.isFinite(patch.masterVolume)
        ? Math.min(1.5, Math.max(0, patch.masterVolume))
        : 1,
    repeatMode: patch.repeatMode ?? "off",
    shuffle: patch.shuffle === true,
    updatedAt: new Date(),
  };
  if (values.currentTrackId !== null) {
    // Never persist a pointer to a track this owner does not have.
    const [owned] = await db
      .select({ id: tracks.id })
      .from(tracks)
      .where(and(eq(tracks.id, values.currentTrackId), eq(tracks.ownerId, ownerId)))
      .limit(1);
    if (owned === undefined) values.currentTrackId = null;
  }
  await db
    .insert(playbackState)
    .values(values)
    .onConflictDoUpdate({
      target: playbackState.ownerId,
      set: {
        currentTrackId: values.currentTrackId,
        positionSeconds: values.positionSeconds,
        stemMix: values.stemMix,
        masterVolume: values.masterVolume,
        repeatMode: values.repeatMode,
        shuffle: values.shuffle,
        updatedAt: values.updatedAt,
      },
    });
  return getPlaybackState(ownerId);
}

// -------------------------------------------------------------------- queue

export interface QueueItemPayload {
  id: string;
  position: number;
  track: TrackSummary;
}

export interface QueueEditPayload {
  queue: QueueItemPayload[];
  affectedSessionIds: string[];
}

export interface QueueAddPayload {
  queue: QueueItemPayload[];
  addedQueueItemId: string;
}

async function queueTracks(ownerId: string): Promise<QueueItemPayload[]> {
  const rows = await db
    .select({ item: queueItems, track: trackSelection })
    .from(queueItems)
    .innerJoin(tracks, eq(queueItems.trackId, tracks.id))
    .where(eq(queueItems.ownerId, ownerId))
    .orderBy(asc(queueItems.position));
  const summaries = await summariesFor(rows.map((row) => row.track));
  return rows.map((row, index) => ({
    id: row.item.id,
    position: index,
    track: summaries[index],
  }));
}

export async function listQueue(ownerId: string): Promise<QueueItemPayload[]> {
  return queueTracks(ownerId);
}

/** Add a track to the queue — at the end, or "next" (right after the
 * currently playing track; at the head when nothing relevant is queued). */
export async function addToQueue(input: {
  ownerId: string;
  trackId: string;
  at?: "end" | "next";
  /** The currently playing track (positions "next" right after it). */
  currentTrackId?: string | null;
}): Promise<QueueAddPayload> {
  const [track] = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(eq(tracks.id, input.trackId), eq(tracks.ownerId, input.ownerId)))
    .limit(1);
  if (track === undefined) throw new TrackNotFoundError();

  const itemId = await withOrderingLock(input.ownerId, async (tx) => {
    const rows = await tx
      .select({ id: queueItems.id, trackId: queueItems.trackId })
      .from(queueItems)
      .where(eq(queueItems.ownerId, input.ownerId))
      .orderBy(asc(queueItems.position), asc(queueItems.id));

    const [item] = await tx
      .insert(queueItems)
      .values({ ownerId: input.ownerId, trackId: input.trackId, position: rows.length })
      .returning({ id: queueItems.id });

    let orderedIds = [...rows.map((row) => row.id), item.id];
    if ((input.at ?? "end") === "next") {
      orderedIds = orderedIds.filter((id) => id !== item.id);
      let insertAt = 0;
      if (input.currentTrackId !== undefined && input.currentTrackId !== null) {
        const currentIndex = rows.findIndex((row) => row.trackId === input.currentTrackId);
        if (currentIndex >= 0) insertAt = currentIndex + 1;
      }
      orderedIds.splice(insertAt, 0, item.id);
    }
    await resequenceQueue(input.ownerId, orderedIds, tx);
    return item.id;
  });
  return { queue: await queueTracks(input.ownerId), addedQueueItemId: itemId };
}

async function resequenceQueue(ownerId: string, orderedIds: string[], tx: OrderingTransaction): Promise<void> {
  for (const [index, id] of orderedIds.entries()) {
    await tx.update(queueItems).set({ position: index }).where(and(eq(queueItems.id, id), eq(queueItems.ownerId, ownerId)));
  }
}

async function resequenceSessionsAfterQueueEdit(sessionIds: string[], tx: OrderingTransaction): Promise<void> {
  for (const sessionId of sessionIds) {
    const rows = await tx
      .select({ id: listenSessionTracks.id })
      .from(listenSessionTracks)
      .where(eq(listenSessionTracks.sessionId, sessionId))
      .orderBy(asc(listenSessionTracks.position), asc(listenSessionTracks.id));
    for (const [position, row] of rows.entries()) {
      await tx.update(listenSessionTracks).set({ position }).where(eq(listenSessionTracks.id, row.id));
    }
  }
}

async function linkedQueueEntries(ownerId: string, tx: OrderingTransaction, queueIds?: string[]) {
  const rows = await tx
    .select({ sessionId: listenSessionTracks.sessionId, sessionTrackId: listenSessionTracks.id })
    .from(queueItems)
    .innerJoin(listenSessionTracks, eq(listenSessionTracks.queueItemId, queueItems.id))
    .where(queueIds === undefined
      ? eq(queueItems.ownerId, ownerId)
      : and(eq(queueItems.ownerId, ownerId), inArray(queueItems.id, queueIds)));
  return rows;
}

async function deleteSavedQueueItems(ownerId: string, itemIds?: string[]): Promise<string[]> {
  return withOrderingLock(ownerId, async (tx) => {
    const rows = await linkedQueueEntries(ownerId, tx, itemIds);
    const sessionIds = [...new Set(rows.map((row) => row.sessionId))];
    const now = new Date();
    if (sessionIds.length > 0) {
      await tx.update(listenSessions)
        .set({ updatedAt: now })
        .where(and(eq(listenSessions.ownerId, ownerId), inArray(listenSessions.id, sessionIds)));
      await tx.update(listenSessions)
        .set({ currentTrackId: null, positionSeconds: 0, updatedAt: now })
        .where(and(
          eq(listenSessions.ownerId, ownerId),
          inArray(listenSessions.currentTrackId, rows.map((row) => row.sessionTrackId)),
        ));
    }
    await tx.delete(queueItems).where(itemIds === undefined
      ? eq(queueItems.ownerId, ownerId)
      : and(eq(queueItems.ownerId, ownerId), inArray(queueItems.id, itemIds)));
    await resequenceSessionsAfterQueueEdit(sessionIds, tx);
    await resequenceQueue(ownerId, await remainingIds(ownerId, tx), tx);
    return sessionIds;
  });
}

export async function removeQueueItem(ownerId: string, itemId: string): Promise<QueueEditPayload> {
  const affectedSessionIds = await deleteSavedQueueItems(ownerId, [itemId]);
  return { queue: await queueTracks(ownerId), affectedSessionIds };
}

async function remainingIds(ownerId: string, tx: OrderingTransaction): Promise<string[]> {
  const rows = await tx
    .select({ id: queueItems.id })
    .from(queueItems)
    .where(eq(queueItems.ownerId, ownerId))
    .orderBy(asc(queueItems.position), asc(queueItems.id));
  return rows.map((row) => row.id);
}

export async function moveQueueItem(
  ownerId: string,
  itemId: string,
  position: number,
  sessionId?: string,
  expectedOrder?: string[],
): Promise<QueueEditPayload> {
  const affectedSessionIds: string[] = [];
  await withOrderingLock(ownerId, async (tx) => {
    const ids = await remainingIds(ownerId, tx);
    assertExpectedOrder(ids, expectedOrder);
    const from = ids.indexOf(itemId);
    if (from === -1) throw new QueueItemNotFoundError();
    const to = Math.min(Math.max(Math.trunc(position), 0), ids.length - 1);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    for (const [index, id] of ids.entries()) {
      await tx.update(queueItems)
        .set({ position: index })
        .where(and(eq(queueItems.id, id), eq(queueItems.ownerId, ownerId)));
    }

    if (sessionId === undefined) return;
    const [ownedSession] = await tx
      .select({ id: listenSessions.id })
      .from(listenSessions)
      .where(and(eq(listenSessions.id, sessionId), eq(listenSessions.ownerId, ownerId)))
      .limit(1);
    if (ownedSession === undefined) throw new QueueSessionNotFoundError();

    const sessionRows = await tx
      .select({ id: listenSessionTracks.id, queueItemId: listenSessionTracks.queueItemId })
      .from(listenSessionTracks)
      .where(eq(listenSessionTracks.sessionId, sessionId))
      .orderBy(asc(listenSessionTracks.position), asc(listenSessionTracks.id));
    const queueRank = new Map(ids.map((id, index) => [id, index]));
    const linkedRows = sessionRows
      .filter((row) => row.queueItemId !== null && queueRank.has(row.queueItemId))
      .sort((a, b) => queueRank.get(a.queueItemId!)! - queueRank.get(b.queueItemId!)!);
    if (linkedRows.length < 2) return;

    // Reorder only the session positions occupied by saved-queue entries.
    // Direct playlist/session additions keep their positions and relative order.
    const reorderedIds = sessionRows.map((row) => row.id);
    const linkedPositions = sessionRows
      .map((row, index) => row.queueItemId !== null && queueRank.has(row.queueItemId) ? index : -1)
      .filter((index) => index >= 0);
    linkedPositions.forEach((position, index) => {
      reorderedIds[position] = linkedRows[index].id;
    });
    if (reorderedIds.every((id, index) => id === sessionRows[index].id)) return;

    for (const [position, id] of reorderedIds.entries()) {
      await tx.update(listenSessionTracks)
        .set({ position })
        .where(and(eq(listenSessionTracks.id, id), eq(listenSessionTracks.sessionId, sessionId)));
    }
    await tx.update(listenSessions)
      .set({ updatedAt: new Date() })
      .where(and(eq(listenSessions.id, sessionId), eq(listenSessions.ownerId, ownerId)));
    affectedSessionIds.push(sessionId);
  });

  return { queue: await queueTracks(ownerId), affectedSessionIds };
}

export async function clearQueue(ownerId: string): Promise<QueueEditPayload> {
  const affectedSessionIds = await deleteSavedQueueItems(ownerId);
  return { queue: [], affectedSessionIds };
}

// ---------------------------------------------------------------- playlists

export interface PlaylistSummary {
  id: string;
  name: string;
  trackCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistItemPayload {
  id: string;
  position: number;
  track: TrackSummary;
}

export interface PlaylistDetail {
  id: string;
  name: string;
  items: PlaylistItemPayload[];
}

export class TrackNotFoundError extends Error {
  constructor() {
    super("Track not found.");
  }
}

export class QueueItemNotFoundError extends Error {
  constructor() {
    super("Queue item not found.");
  }
}

export class QueueSessionNotFoundError extends Error {
  constructor() {
    super("Listening session not found.");
  }
}

export class PlaylistNotFoundError extends Error {
  constructor() {
    super("Playlist not found.");
  }
}

export async function createPlaylist(ownerId: string, name: string): Promise<PlaylistSummary> {
  const [row] = await db
    .insert(playlists)
    .values({ ownerId, name })
    .returning();
  return { id: row.id, name: row.name, trackCount: 0, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export async function listPlaylists(ownerId: string): Promise<PlaylistSummary[]> {
  const rows = await db
    .select({
      id: playlists.id,
      name: playlists.name,
      createdAt: playlists.createdAt,
      updatedAt: playlists.updatedAt,
      trackCount: sql<number>`cast(count(${playlistItems.id}) as int)`,
    })
    .from(playlists)
    .leftJoin(playlistItems, eq(playlistItems.playlistId, playlists.id))
    .where(eq(playlists.ownerId, ownerId))
    .groupBy(playlists.id)
    .orderBy(desc(playlists.updatedAt));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    trackCount: row.trackCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

async function ownedPlaylist(ownerId: string, playlistId: string) {
  const [row] = await db
    .select({ id: playlists.id })
    .from(playlists)
    .where(and(eq(playlists.id, playlistId), eq(playlists.ownerId, ownerId)))
    .limit(1);
  if (row === undefined) throw new PlaylistNotFoundError();
  return row;
}

async function playlistPayload(playlistId: string): Promise<PlaylistDetail> {
  const rows = await db
    .select({ item: playlistItems, track: trackSelection })
    .from(playlistItems)
    .innerJoin(tracks, eq(playlistItems.trackId, tracks.id))
    .where(eq(playlistItems.playlistId, playlistId))
    .orderBy(asc(playlistItems.position));
  const [playlist] = await db.select().from(playlists).where(eq(playlists.id, playlistId)).limit(1);
  const summaries = await summariesFor(rows.map((row) => row.track));
  return {
    id: playlistId,
    name: playlist?.name ?? "",
    items: rows.map((row, index) => ({ id: row.item.id, position: index, track: summaries[index] })),
  };
}

export async function getPlaylist(ownerId: string, playlistId: string): Promise<PlaylistDetail> {
  await ownedPlaylist(ownerId, playlistId);
  return playlistPayload(playlistId);
}

export async function renamePlaylist(ownerId: string, playlistId: string, name: string): Promise<PlaylistSummary> {
  await ownedPlaylist(ownerId, playlistId);
  const [row] = await db
    .update(playlists)
    .set({ name, updatedAt: new Date() })
    .where(eq(playlists.id, playlistId))
    .returning();
  const count = await playlistTrackCount(playlistId);
  return { id: row.id, name: row.name, trackCount: count, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

async function playlistTrackCount(playlistId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(playlistItems)
    .where(eq(playlistItems.playlistId, playlistId));
  return row?.count ?? 0;
}

export async function deletePlaylist(ownerId: string, playlistId: string): Promise<void> {
  await ownedPlaylist(ownerId, playlistId);
  await db.delete(playlists).where(eq(playlists.id, playlistId));
}

export async function addTrackToPlaylist(input: {
  ownerId: string;
  playlistId: string;
  trackId: string;
  position?: number;
}): Promise<PlaylistDetail> {
  await ownedPlaylist(input.ownerId, input.playlistId);
  const [track] = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(eq(tracks.id, input.trackId), eq(tracks.ownerId, input.ownerId)))
    .limit(1);
  if (track === undefined) throw new TrackNotFoundError();

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .where(eq(playlistItems.playlistId, input.playlistId))
      .orderBy(asc(playlistItems.position));
    const [item] = await tx
      .insert(playlistItems)
      .values({ playlistId: input.playlistId, trackId: input.trackId, position: rows.length })
      .returning({ id: playlistItems.id });
    const ordered = [...rows.map((row) => row.id), item.id];
    if (input.position !== undefined) {
      const to = Math.min(Math.max(Math.trunc(input.position), 0), ordered.length - 1);
      const from = ordered.length - 1;
      ordered.splice(to, 0, ordered.splice(from, 1)[0]);
    }
    for (const [index, id] of ordered.entries()) {
      await tx.update(playlistItems).set({ position: index }).where(and(eq(playlistItems.id, id), eq(playlistItems.playlistId, input.playlistId)));
    }
    await tx.update(playlists).set({ updatedAt: new Date() }).where(eq(playlists.id, input.playlistId));
  });
  return playlistPayload(input.playlistId);
}

export async function removePlaylistItem(
  ownerId: string,
  playlistId: string,
  itemId: string,
): Promise<PlaylistDetail> {
  await ownedPlaylist(ownerId, playlistId);
  await db.transaction(async (tx) => {
    await tx.delete(playlistItems).where(and(eq(playlistItems.id, itemId), eq(playlistItems.playlistId, playlistId)));
    const rows = await tx
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .where(eq(playlistItems.playlistId, playlistId))
      .orderBy(asc(playlistItems.position));
    for (const [index, row] of rows.entries()) {
      await tx.update(playlistItems).set({ position: index }).where(and(eq(playlistItems.id, row.id), eq(playlistItems.playlistId, playlistId)));
    }
    await tx.update(playlists).set({ updatedAt: new Date() }).where(eq(playlists.id, playlistId));
  });
  return playlistPayload(playlistId);
}

export async function movePlaylistItem(
  ownerId: string,
  playlistId: string,
  itemId: string,
  position: number,
): Promise<PlaylistDetail> {
  await ownedPlaylist(ownerId, playlistId);
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .where(eq(playlistItems.playlistId, playlistId))
      .orderBy(asc(playlistItems.position));
    const ids = rows.map((row) => row.id);
    const from = ids.indexOf(itemId);
    if (from === -1) throw new QueueItemNotFoundError();
    const to = Math.min(Math.max(Math.trunc(position), 0), ids.length - 1);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    for (const [index, id] of ids.entries()) {
      await tx.update(playlistItems).set({ position: index }).where(and(eq(playlistItems.id, id), eq(playlistItems.playlistId, playlistId)));
    }
    await tx.update(playlists).set({ updatedAt: new Date() }).where(eq(playlists.id, playlistId));
  });
  return playlistPayload(playlistId);
}

// ------------------------------------------------------------ studio listing

/**
 * Studio-facing project listing: production projects only. Library container
 * projects (kind='library') are implementation details of tracks and must
 * never appear here ("Open in Studio" still routes to them directly by id).
 */
export async function listStudioProjects(ownerId: string) {
  return db
    .select()
    .from(projects)
    .where(and(eq(projects.ownerId, ownerId), or(isNull(projects.kind), eq(projects.kind, "studio"))))
    .orderBy(desc(projects.updatedAt))
    .limit(50);
}

// ------------------------------------------------- track curation (HOME)

export type TrackCuration = { id: string; rating: number; labels: string[] };

/**
 * Update a track's rating and/or labels. Rating normalises to 0..5; labels
 * are normalised (trim/dedupe/cap) before storage. Returns the persisted
 * curation, or null when the track does not exist for this owner.
 */
export async function updateTrackCuration(
  ownerId: string,
  trackId: string,
  patch: { rating?: unknown; labels?: unknown },
): Promise<TrackCuration | null> {
  const values: Partial<{ rating: number; labels: string; updatedAt: Date }> = {};
  if (patch.rating !== undefined) values.rating = normalizeRating(patch.rating);
  if (patch.labels !== undefined) {
    if (!Array.isArray(patch.labels)) return null;
    values.labels = JSON.stringify(normalizeLabels(patch.labels));
  }
  if (Object.keys(values).length === 0) return null;
  values.updatedAt = new Date();
  const [row] = await db
    .update(tracks)
    .set(values)
    .where(and(eq(tracks.id, trackId), eq(tracks.ownerId, ownerId)))
    .returning();
  if (!row) return null;
  return { id: row.id, rating: row.rating, labels: parseStoredLabels(row.labels) };
}

// ------------------------------------------------- smart collections (HOME)

type SmartCollectionRow = typeof smartCollections.$inferSelect;

function collectionFromRow(row: SmartCollectionRow): SmartCollection | null {
  const rules = parseSmartRules(row.rulesJson);
  if (rules === null) return null; // corrupt row — readers skip it
  const match = row.match === "any" ? "any" : "all";
  return { id: row.id, name: row.name, match, rules };
}

export async function listSmartCollections(ownerId: string): Promise<SmartCollection[]> {
  const rows = await db
    .select()
    .from(smartCollections)
    .where(eq(smartCollections.ownerId, ownerId))
    .orderBy(asc(smartCollections.createdAt));
  return rows.map(collectionFromRow).filter((c): c is SmartCollection => c !== null);
}

export async function createSmartCollection(
  ownerId: string,
  input: { name: string; match: "all" | "any"; rules: unknown },
): Promise<SmartCollection | null> {
  const rules = normaliseSmartRules(input.rules);
  if (rules === null) return null;
  if (input.match !== "all" && input.match !== "any") return null;
  const [row] = await db
    .insert(smartCollections)
    .values({
      ownerId,
      name: input.name,
      match: input.match,
      rulesJson: JSON.stringify(rules),
    })
    .returning();
  return row ? collectionFromRow(row) : null;
}

export async function updateSmartCollection(
  ownerId: string,
  collectionId: string,
  patch: { name?: string; match?: "all" | "any"; rules?: unknown },
): Promise<SmartCollection | null> {
  const values: Partial<{ name: string; match: string; rulesJson: string; updatedAt: Date }> = {};
  if (patch.name !== undefined) values.name = patch.name;
  if (patch.match !== undefined) {
    if (patch.match !== "all" && patch.match !== "any") return null;
    values.match = patch.match;
  }
  if (patch.rules !== undefined) {
    const rules = normaliseSmartRules(patch.rules);
    if (rules === null) return null;
    values.rulesJson = JSON.stringify(rules);
  }
  if (Object.keys(values).length === 0) return null;
  values.updatedAt = new Date();
  const [row] = await db
    .update(smartCollections)
    .set(values)
    .where(and(eq(smartCollections.id, collectionId), eq(smartCollections.ownerId, ownerId)))
    .returning();
  return row ? collectionFromRow(row) : null;
}

export async function deleteSmartCollection(ownerId: string, collectionId: string): Promise<boolean> {
  const rows = await db
    .delete(smartCollections)
    .where(and(eq(smartCollections.id, collectionId), eq(smartCollections.ownerId, ownerId)))
    .returning({ id: smartCollections.id });
  return rows.length > 0;
}
