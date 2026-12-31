/** Optional v3 fingerprint extension; a durable reference to the exact grid
 * used by the worker. Store the full grid in the first section only. */
export type SectionGridAuthority = { kind: "source" } | {
  kind: "isolated-drums";
  drumAnalysisId: string;
  stemAssetId: string;
  stemChecksumSha256: string;
  separationJobId: string;
};
export type SectionGridIdentity = {
  sourceChecksumSha256: string;
  sourceAnalysisId: string;
  sectionAnalysisId: string;
  durationMs: number;
  confidence: number | null;
  authority: SectionGridAuthority;
  beatsMs: number[];
};
export type SectionGridWitness = {
  version: 1;
  sha256: string;
  identity?: SectionGridIdentity;
};

export function parseSectionGridWitness(raw: unknown): SectionGridWitness | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const sha = (x: unknown): x is string => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
  const id = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 256;
  if (v.version !== 1 || !sha(v.sha256)) return undefined;
  if (v.identity === undefined) return { version: 1, sha256: v.sha256 };
  if (!v.identity || typeof v.identity !== "object" || Array.isArray(v.identity)) return undefined;
  const i = v.identity as Record<string, unknown>;
  if (!sha(i.sourceChecksumSha256) || !id(i.sourceAnalysisId) || !id(i.sectionAnalysisId)
    || !Number.isSafeInteger(i.durationMs) || Number(i.durationMs) <= 0
    || !(i.confidence === null || typeof i.confidence === "number" && Number.isFinite(i.confidence) && i.confidence >= 0 && i.confidence <= 1)
    || !Array.isArray(i.beatsMs) || i.beatsMs.length < 2 || i.beatsMs.length > 100_000
    || i.beatsMs.some((n,k) => !Number.isSafeInteger(n) || n < 0 || n > Number(i.durationMs) || (k > 0 && n <= (i.beatsMs as number[])[k-1]!))
    || !i.authority || typeof i.authority !== "object" || Array.isArray(i.authority)) return undefined;
  const a = i.authority as Record<string, unknown>;
  const authority: SectionGridAuthority | null = a.kind === "source" ? { kind: "source" }
    : a.kind === "isolated-drums" && id(a.drumAnalysisId) && id(a.stemAssetId)
      && sha(a.stemChecksumSha256) && id(a.separationJobId)
    ? {kind:"isolated-drums", drumAnalysisId:a.drumAnalysisId, stemAssetId:a.stemAssetId,
        stemChecksumSha256:a.stemChecksumSha256, separationJobId:a.separationJobId} : null;
  if (!authority) return undefined;
  return { version: 1, sha256: v.sha256, identity: {
    sourceChecksumSha256: i.sourceChecksumSha256, sourceAnalysisId:i.sourceAnalysisId,
    sectionAnalysisId:i.sectionAnalysisId, durationMs:Number(i.durationMs),
    confidence:i.confidence as number|null, authority, beatsMs:i.beatsMs as number[],
  } };
}

/** Resolve measured ordinal coordinates separately from the playback clock.
 * Undefined is an in-process legacy caller; persisted API responses explicitly
 * use null when the worker's exact ordinal witness is unavailable. */
export type SectionClockCarrier = {
  beatGridMs: number[] | null;
  sectionOrdinalClock?: { beatsMs: number[]; confidence: number | null } | null;
};
export function sectionMeasurementGrid(part: SectionClockCarrier): number[] | null {
  return part.sectionOrdinalClock === undefined ? part.beatGridMs
    : part.sectionOrdinalClock?.beatsMs ?? null;
}
