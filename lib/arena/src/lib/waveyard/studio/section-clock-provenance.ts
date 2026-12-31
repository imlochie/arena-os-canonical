import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { drumAnalyses, stemAssets, processingJobs } from "@workspace/db/waveyardSchema";
import { selectPlaybackStemBank } from "../library/playback-stem-bank";
import { LOCAL_DRUM_ANALYSIS_ENGINE, LOCAL_DRUM_ANALYSIS_ENGINE_VERSION, normaliseIsolatedDrumTempoEvidence } from "../types/drum-analysis";
import { parseSectionGridWitness, type SectionGridAuthority, type SectionGridIdentity } from "../types/section-clock-witness";
import { sourceSectionsAreValid, type SourceSection } from "../types/source-sections";
import { bindSectionOrdinalClock, type SectionOrdinalClock } from "./section-ordinal-clock";

function digest(identity: SectionGridIdentity): string {
  // Stable field ordering independent of jsonb object-key ordering.
  const authority = identity.authority.kind === "source" ? ["source"]
    : ["isolated-drums", identity.authority.drumAnalysisId, identity.authority.stemAssetId,
      identity.authority.stemChecksumSha256, identity.authority.separationJobId];
  return createHash("sha256").update(JSON.stringify([1, identity.sourceChecksumSha256,
    identity.sourceAnalysisId, identity.sectionAnalysisId, identity.durationMs,
    identity.confidence, authority, identity.beatsMs])).digest("hex");
}
export function attachSectionGridWitness(sections: SourceSection[], identity: SectionGridIdentity): SourceSection[] {
  const sha256 = digest(identity);
  return sections.map((section, index) => ({
    ...section,
    passageFingerprint: section.passageFingerprint ? {
      ...section.passageFingerprint,
      sectionGridWitness: {version: 1, sha256, ...(index === 0 ? {identity} : {})},
    } : null,
  }));
}
type ClockCandidate = {
  beatsMs: number[] | null;
  confidence: number | null;
};
type GridInput = {
  projectId: string; sourceAssetId: string; sourceChecksumSha256: string;
  sourceAnalysisId: string; sectionAnalysisId: string;
  durationMs: number; sections: SourceSection[];
  source: ClockCandidate;
  /** Optional pinned playback bank must match isolated drum identity. */
  activeDrumAssetId?: string | null;
};
function exactGrid(a: readonly number[]|null,b: readonly number[]) {
  return a !== null && a.length === b.length && a.every((n,k)=>n===b[k]);
}
/** Strict, independently current binding for the exact persisted worker grid.
 * Legacy rows cannot establish interior ordinal identity even if endpoints agree. */
export async function loadVerifiedSectionGrid(database: any, input: GridInput): Promise<SectionOrdinalClock|null> {
  if (!input.sections.length) return null;
  const first = parseSectionGridWitness(input.sections[0]?.passageFingerprint?.sectionGridWitness);
  const identity = first?.identity;
  if (!first || !identity || first.sha256 !== digest(identity)
    || identity.sourceChecksumSha256 !== input.sourceChecksumSha256
    || identity.sourceAnalysisId !== input.sourceAnalysisId || identity.sectionAnalysisId !== input.sectionAnalysisId
    || identity.durationMs !== input.durationMs
    || !input.sections.every((s,index) => {
      const fp=s.passageFingerprint;
      const w=parseSectionGridWitness(fp?.sectionGridWitness);
      return !!w && w.sha256===first.sha256 && (index===0 || w.identity===undefined)
        && fp?.sourceChecksumSha256===input.sourceChecksumSha256 && fp?.decodedDurationMs===input.durationMs;
    }) || !sourceSectionsAreValid(input.sections,identity.beatsMs,input.durationMs)) return null;

  const auth: SectionGridAuthority = identity.authority;
  if (auth.kind==="source") {
    if (!exactGrid(input.source.beatsMs,identity.beatsMs) || input.source.confidence!==identity.confidence) return null;
  } else {
    if (input.activeDrumAssetId !== undefined && input.activeDrumAssetId !== auth.stemAssetId) return null;
    const rows = await database.select({stem:stemAssets,job:processingJobs})
      .from(stemAssets).innerJoin(processingJobs,eq(stemAssets.separationJobId,processingJobs.id))
      .where(and(eq(stemAssets.projectId,input.projectId),eq(stemAssets.sourceAssetId,input.sourceAssetId),
        eq(processingJobs.projectId,input.projectId),eq(processingJobs.sourceAssetId,input.sourceAssetId),
        eq(processingJobs.type,"separation"))).orderBy(desc(stemAssets.createdAt));
    const bank = selectPlaybackStemBank(rows.map((row:any)=>row.stem)) as (typeof stemAssets.$inferSelect)[];
    const drum = bank.find(s=>s.stemType==="drums") ?? bank.find(s=>s.stemType==="percussion");
    const job = rows.find((row:any)=>row.job.id===drum?.separationJobId)?.job;
    let jobChecksum: unknown;
    try { jobChecksum=JSON.parse(job?.metadata ?? "null")?.sourceChecksumSha256; } catch { return null; }
    if (!drum || drum.id!==auth.stemAssetId || drum.checksumSha256!==auth.stemChecksumSha256
      || drum.separationJobId!==auth.separationJobId || job?.status!=="complete" || jobChecksum!==input.sourceChecksumSha256) return null;
    const [analysis] = await database.select().from(drumAnalyses).where(and(
      eq(drumAnalyses.id,auth.drumAnalysisId),eq(drumAnalyses.projectId,input.projectId),
      eq(drumAnalyses.sourceAssetId,input.sourceAssetId),eq(drumAnalyses.stemAssetId,drum.id),
      eq(drumAnalyses.status,"complete"),eq(drumAnalyses.sourceChecksumSha256,input.sourceChecksumSha256),
      eq(drumAnalyses.stemChecksumSha256,auth.stemChecksumSha256),
      eq(drumAnalyses.analysisEngine,LOCAL_DRUM_ANALYSIS_ENGINE),
      eq(drumAnalyses.analysisEngineVersion,LOCAL_DRUM_ANALYSIS_ENGINE_VERSION))).limit(1);
    if (!analysis) return null;
    let beatGrid:unknown;
    try { beatGrid=JSON.parse(analysis.beatGrid); } catch { return null; }
    const measured=normaliseIsolatedDrumTempoEvidence({bpm:analysis.bpm,bpmConfidence:analysis.bpmConfidence,
      beatConfidence:analysis.beatConfidence,beatGrid,durationMs:input.durationMs});
    if (!measured || !exactGrid(measured.beatGridMs,identity.beatsMs)
      || measured.beatConfidence!==identity.confidence) return null;
  }
  return bindSectionOrdinalClock({sourceChecksumSha256:input.sourceChecksumSha256,sections:input.sections,
    beatsMs:identity.beatsMs,durationMs:input.durationMs,confidence:identity.confidence,requireEverySection:true});
}
