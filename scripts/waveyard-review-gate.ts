/**
 * Fail-closed pre-review gate for Waveyard candidate evidence.
 *
 * This module only validates evidence bundles. It does not run production
 * workflows itself; a missing runner result therefore blocks readiness.
 */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REQUIRED_WAVEYARD_COVERAGE = [
  "generated-known-good",
  "generated-known-bad",
  "pinned-real-corpus-robustness",
  "import-decode",
  "local-analysis",
  "local-separation",
  "live-swap-restore",
  "studio-render",
  "export",
  "browser-playback",
  "output-safety",
  "performance-budget",
] as const;

export const REQUIRED_WAVEYARD_DIMENSIONS = [
  "tempo-and-local-phase",
  "phrase-and-bar-entry",
  "chord-progression",
  "melody-to-active-harmony",
  "unexplained-pitched-content",
  "role-swap-pitched-content-vocals",
  "role-swap-pitched-content-drums",
  "role-swap-pitched-content-bass",
  "role-swap-pitched-content-other",
  "role-aware-arrangement",
  "section-transition-continuity",
  "energy-and-masking",
  "source-fidelity",
  "output-safety",
  "playback",
  "performance",
] as const;

export const REQUIRED_WAVEYARD_STEM_ROLES = ["vocals", "drums", "bass", "other"] as const;

export type GateEvidence = {
  pairId: string;
  status: "pass" | "fail" | "unavailable";
  operator: "gte" | "lte" | "eq" | "observed";
  reference: string;
  evidenceSha256: string;
  measured: number | string | null;
  threshold: number | string | null;
  confidence: number | null;
  failureLocation: string | null;
};

export type WaveyardCandidateEvidence = {
  schemaVersion: 2;
  candidateRevision: string;
  generatedAt: string;
  candidatePair: {
    id: string;
    recipientTrackId: string;
    recipientTrackEvidence: string;
    recipientTrackSha256: string;
    donorTrackId: string;
    donorTrackEvidence: string;
    donorTrackSha256: string;
    stemRenders: Array<{
      role: typeof REQUIRED_WAVEYARD_STEM_ROLES[number];
      evidence: string;
      sha256: string;
      passageStartMs: number;
      passageDurationMs: number;
    }>;
  };
  scenarios: Array<{
    id: string;
    pairId: string;
    kind: "known-good" | "known-bad" | "realistic";
    source: "generated" | "pinned-corpus";
    recipientTrackId: string;
    recipientTrackEvidence: string;
    recipientTrackSha256: string;
    donorTrackId: string;
    donorTrackEvidence: string;
    donorTrackSha256: string;
    stemRole: typeof REQUIRED_WAVEYARD_STEM_ROLES[number] | null;
    passageStartMs: number;
    passageDurationMs: number;
    expectedOutcome: "accept" | "reject" | "abstain";
    observedOutcome: "accept" | "reject" | "abstain";
    status: "pass" | "fail";
    evidence: string;
    sha256: string;
  }>;
  coverage: Record<string, { pairId: string; status: "pass" | "fail" | "unavailable"; evidence: string; sha256: string; platform: string }>;
  dimensions: Record<string, GateEvidence>;
  unsupportedCases: string[];
};

export type WaveyardReviewGateReport = {
  schemaVersion: 2;
  candidateRevision: string;
  evidenceRevision: string | null;
  evidenceGeneratedAt: string | null;
  candidatePair: { id: string; recipientTrackId: string; donorTrackId: string; stemRenders: Array<{ role: string; evidence: string; sha256: string; passageStartMs: number; passageDurationMs: number }> } | null;
  status: "ready-for-review" | "blocked";
  blockers: string[];
  coverage: Array<{ id: string; status: "pass" | "fail" | "unavailable" | "missing"; pairId: string | null; evidence: string | null; sha256: string | null; platform: string | null }>;
  dimensions: Array<{ id: string; evidence: GateEvidence | null; status: "pass" | "fail" | "unavailable" | "missing" }>;
  scenarios: Array<{ id: string; pairId: string | null; kind: string; status: "pass" | "fail" | "missing"; expectedOutcome: string | null; observedOutcome: string | null; recipientTrackId: string | null; donorTrackId: string | null; stemRole: string | null; passageStartMs: number | null; passageDurationMs: number | null; evidence: string | null; sha256: string | null }>;
  unsupportedCases: string[];
};

const SHA_RE = /^[a-f0-9]{40}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const MAX_EVIDENCE_AGE_MS = 24 * 60 * 60 * 1000;
const MIN_GATE_CONFIDENCE = 0.8;

export function candidateWorkingTreeBlocker(candidateRevision: string, headRevision: string, porcelainStatus: string): string | null {
  if (!SHA_RE.test(headRevision)) return "Could not verify the checked-out Git revision.";
  if (candidateRevision !== headRevision) return "Candidate revision does not match the checked-out Git revision.";
  if (porcelainStatus.trim().length > 0) {
    return "Candidate worktree has uncommitted or untracked changes; review evidence must match a clean committed revision.";
  }
  return null;
}

function isEvidence(value: unknown): value is GateEvidence {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Partial<GateEvidence>;
  return ["pass", "fail", "unavailable"].includes(item.status ?? "")
    && typeof item.pairId === "string" && item.pairId.trim().length > 0
    && ["gte", "lte", "eq", "observed"].includes(item.operator ?? "")
    && typeof item.reference === "string" && item.reference.trim().length > 0
    && typeof item.evidenceSha256 === "string" && SHA256_RE.test(item.evidenceSha256)
    && (typeof item.measured === "number" || typeof item.measured === "string" || item.measured === null)
    && (typeof item.threshold === "number" || typeof item.threshold === "string" || item.threshold === null)
    && (typeof item.confidence === "number" || item.confidence === null)
    && (typeof item.failureLocation === "string" || item.failureLocation === null);
}

export function evaluateWaveyardReviewGate(
  candidateRevision: string,
  input: unknown,
  now = Date.now(),
  verifyArtifact?: (reference: string, expectedSha256: string) => boolean,
): WaveyardReviewGateReport {
  const blockers: string[] = [];
  const evidence = typeof input === "object" && input !== null
    ? input as Partial<WaveyardCandidateEvidence>
    : {};
  const evidenceRevision = typeof evidence.candidateRevision === "string" ? evidence.candidateRevision : null;
  const generatedAt = typeof evidence.generatedAt === "string" ? evidence.generatedAt : null;

  if (!SHA_RE.test(candidateRevision)) blockers.push("Candidate revision must be a full 40-character Git SHA.");
  if (evidence.schemaVersion !== 2) blockers.push("Evidence schemaVersion must be 2.");
  if (!evidenceRevision || !SHA_RE.test(evidenceRevision)) blockers.push("Evidence is missing a valid full candidateRevision.");
  else if (evidenceRevision !== candidateRevision) blockers.push("Evidence revision does not match the candidate revision.");

  const timestamp = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  if (!Number.isFinite(timestamp)) blockers.push("Evidence is missing a valid generatedAt timestamp.");
  else if (timestamp > now + 60_000) blockers.push("Evidence timestamp is in the future.");
  else if (now - timestamp > MAX_EVIDENCE_AGE_MS) blockers.push("Evidence is stale (older than 24 hours).");

  let candidatePair: WaveyardReviewGateReport["candidatePair"] = null;
  const rawCandidatePair = evidence.candidatePair;
  if (typeof rawCandidatePair !== "object" || rawCandidatePair === null) {
    blockers.push("Evidence must identify the actual candidate recipient/donor song pair.");
  } else {
    const pair = rawCandidatePair as Record<string, unknown>;
    const validPair = typeof pair.id === "string" && pair.id.trim().length > 0
      && typeof pair.recipientTrackId === "string" && pair.recipientTrackId.trim().length > 0
      && typeof pair.recipientTrackEvidence === "string" && pair.recipientTrackEvidence.trim().length > 0
      && typeof pair.recipientTrackSha256 === "string" && SHA256_RE.test(pair.recipientTrackSha256)
      && typeof pair.donorTrackId === "string" && pair.donorTrackId.trim().length > 0
      && typeof pair.donorTrackEvidence === "string" && pair.donorTrackEvidence.trim().length > 0
      && typeof pair.donorTrackSha256 === "string" && SHA256_RE.test(pair.donorTrackSha256)
      && Array.isArray(pair.stemRenders);
    if (!validPair) {
      blockers.push("Candidate song-pair evidence is missing source identities, artifact hashes, or stem renders.");
    } else {
      const recipientTrackId = pair.recipientTrackId as string;
      const donorTrackId = pair.donorTrackId as string;
      const pairId = pair.id as string;
      const renders = pair.stemRenders as unknown[];
      const parsedRenders: Array<{ role: string; evidence: string; sha256: string; passageStartMs: number; passageDurationMs: number }> = [];
      if (recipientTrackId === donorTrackId) blockers.push("Candidate recipient and donor must be different tracks.");
      if (!artifactMatches(pair.recipientTrackEvidence as string, pair.recipientTrackSha256 as string, verifyArtifact)) {
        blockers.push("Candidate recipient source artifact is missing or its bytes do not match the declared SHA-256.");
      }
      if (!artifactMatches(pair.donorTrackEvidence as string, pair.donorTrackSha256 as string, verifyArtifact)) {
        blockers.push("Candidate donor source artifact is missing or its bytes do not match the declared SHA-256.");
      }
      for (const rawRender of renders) {
        if (typeof rawRender !== "object" || rawRender === null) {
          blockers.push(`Candidate pair ${pairId} has malformed stem-render evidence.`);
          continue;
        }
        const render = rawRender as Record<string, unknown>;
        const validRender = (REQUIRED_WAVEYARD_STEM_ROLES as readonly string[]).includes(String(render.role))
          && typeof render.evidence === "string" && render.evidence.trim().length > 0
          && typeof render.sha256 === "string" && SHA256_RE.test(render.sha256)
          && typeof render.passageStartMs === "number" && Number.isFinite(render.passageStartMs) && render.passageStartMs >= 0
          && typeof render.passageDurationMs === "number" && Number.isFinite(render.passageDurationMs) && render.passageDurationMs >= 8_000;
        if (!validRender) {
          blockers.push(`Candidate pair ${pairId} has malformed or too-short stem-render evidence.`);
          continue;
        }
        const role = render.role as string;
        if (!artifactMatches(render.evidence as string, render.sha256 as string, verifyArtifact)) {
          blockers.push(`Candidate pair ${pairId} ${role} render artifact is missing or has a SHA-256 mismatch.`);
        }
        parsedRenders.push({
          role,
          evidence: render.evidence as string,
          sha256: render.sha256 as string,
          passageStartMs: render.passageStartMs as number,
          passageDurationMs: render.passageDurationMs as number,
        });
      }
      const renderRoles = parsedRenders.map((render) => render.role);
      for (const role of REQUIRED_WAVEYARD_STEM_ROLES) {
        if (!renderRoles.includes(role)) blockers.push(`Candidate song pair ${pairId} is missing its rendered ${role} stem swap.`);
      }
      if (new Set(renderRoles).size !== renderRoles.length) blockers.push(`Candidate song pair ${pairId} contains duplicate stem-role renders.`);
      candidatePair = { id: pairId, recipientTrackId, donorTrackId, stemRenders: parsedRenders };
    }
  }

  const suppliedScenarios = Array.isArray(evidence.scenarios) ? evidence.scenarios : [];
  const scenarios = suppliedScenarios.map((raw) => {
    if (typeof raw !== "object" || raw === null) {
      blockers.push("Scenario evidence is malformed.");
      return { id: "unknown", pairId: null, kind: "unknown", status: "missing" as const, expectedOutcome: null, observedOutcome: null, recipientTrackId: null, donorTrackId: null, stemRole: null, passageStartMs: null, passageDurationMs: null, evidence: null, sha256: null };
    }
    const item = raw as Record<string, unknown>;
    const valid = typeof item.id === "string" && item.id.trim().length > 0
      && typeof item.pairId === "string" && item.pairId.trim().length > 0
      && ["known-good", "known-bad", "realistic"].includes(String(item.kind))
      && ["generated", "pinned-corpus"].includes(String(item.source))
      && typeof item.recipientTrackId === "string" && item.recipientTrackId.trim().length > 0
      && typeof item.recipientTrackEvidence === "string" && item.recipientTrackEvidence.trim().length > 0
      && typeof item.recipientTrackSha256 === "string" && SHA256_RE.test(item.recipientTrackSha256)
      && typeof item.donorTrackId === "string" && item.donorTrackId.trim().length > 0
      && typeof item.donorTrackEvidence === "string" && item.donorTrackEvidence.trim().length > 0
      && typeof item.donorTrackSha256 === "string" && SHA256_RE.test(item.donorTrackSha256)
      && ((item.kind === "realistic" && item.source === "pinned-corpus" && item.stemRole === null)
        || (REQUIRED_WAVEYARD_STEM_ROLES as readonly string[]).includes(String(item.stemRole)))
      && typeof item.passageStartMs === "number" && Number.isFinite(item.passageStartMs) && item.passageStartMs >= 0
      && typeof item.passageDurationMs === "number" && Number.isFinite(item.passageDurationMs) && item.passageDurationMs >= 8_000
      && ["accept", "reject", "abstain"].includes(String(item.expectedOutcome))
      && ["accept", "reject", "abstain"].includes(String(item.observedOutcome))
      && ["pass", "fail"].includes(String(item.status))
      && typeof item.evidence === "string" && item.evidence.trim().length > 0
      && typeof item.sha256 === "string" && SHA256_RE.test(item.sha256);
    if (!valid) {
      blockers.push("Scenario evidence is missing its song pair, track artifact hashes, stem role, full passage window, verdict, or rendered artifact.");
      return { id: String(item.id ?? "unknown"), pairId: null, kind: String(item.kind ?? "unknown"), status: "missing" as const, expectedOutcome: null, observedOutcome: null, recipientTrackId: null, donorTrackId: null, stemRole: null, passageStartMs: null, passageDurationMs: null, evidence: null, sha256: null };
    }
    const expectedOutcome = item.expectedOutcome as "accept" | "reject" | "abstain";
    const observedOutcome = item.observedOutcome as "accept" | "reject" | "abstain";
    const status = item.status as "pass" | "fail";
    if (valid && !artifactMatches(item.evidence as string, item.sha256 as string, verifyArtifact)) {
      blockers.push(`Scenario artifact is missing or its bytes do not match the declared SHA-256: ${String(item.id)}.`);
    }
    if (valid && (item.recipientTrackId === item.donorTrackId
      || !artifactMatches(item.recipientTrackEvidence as string, item.recipientTrackSha256 as string, verifyArtifact)
      || !artifactMatches(item.donorTrackEvidence as string, item.donorTrackSha256 as string, verifyArtifact))) {
      blockers.push(`Scenario song-pair source artifact is missing, duplicated, or its bytes do not match the declared SHA-256: ${String(item.id)}.`);
    }
    if (item.kind === "known-good" && (item.source !== "generated" || expectedOutcome !== "accept")) {
      blockers.push("Known-good controls must be generated cases expected to be accepted.");
    }
    if (item.kind === "known-bad" && (item.source !== "generated" || expectedOutcome !== "reject")) {
      blockers.push("Known-bad controls must be generated cases expected to be rejected.");
    }
    if (item.kind === "realistic" && (item.source !== "pinned-corpus" || expectedOutcome !== "abstain")) {
      blockers.push("Realistic corpus cases are robustness checks and must abstain without verified musical truth.");
    }
    if (status !== "pass" || expectedOutcome !== observedOutcome) {
      blockers.push(`Scenario did not match its expected verdict: ${String(item.id)}.`);
    }
    return {
      id: item.id as string,
      pairId: item.pairId as string,
      kind: item.kind as string,
      status,
      expectedOutcome,
      observedOutcome,
      recipientTrackId: item.recipientTrackId as string,
      donorTrackId: item.donorTrackId as string,
      stemRole: item.stemRole as string | null,
      passageStartMs: item.passageStartMs as number,
      passageDurationMs: item.passageDurationMs as number,
      evidence: item.evidence as string,
      sha256: item.sha256 as string,
    };
  });
  if (!suppliedScenarios.some((item) => typeof item === "object" && item !== null && (item as Record<string, unknown>).kind === "known-good" && (item as Record<string, unknown>).source === "generated")) {
    blockers.push("Evidence must include an executed generated known-good control.");
  }
  if (!suppliedScenarios.some((item) => typeof item === "object" && item !== null && (item as Record<string, unknown>).kind === "known-bad" && (item as Record<string, unknown>).source === "generated")) {
    blockers.push("Evidence must include an executed generated known-bad sensitivity case.");
  }
  if (!suppliedScenarios.some((item) => typeof item === "object" && item !== null && (item as Record<string, unknown>).kind === "realistic" && (item as Record<string, unknown>).source === "pinned-corpus")) {
    blockers.push("Evidence must include a pinned-corpus realistic robustness case.");
  }
  for (const kind of ["known-good", "known-bad", "realistic"] as const) {
    const requiredSource = kind === "realistic" ? "pinned-corpus" : "generated";
    const pairGroups = new Map<string, Array<Record<string, unknown>>>();
    suppliedScenarios
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .filter((item) => item.kind === kind && item.source === requiredSource)
      .forEach((item) => {
        if (typeof item.pairId !== "string" || item.pairId.trim().length === 0) return;
        pairGroups.set(item.pairId, [...(pairGroups.get(item.pairId) ?? []), item]);
      });
    if (pairGroups.size === 0) blockers.push(`${kind} evidence must identify at least one song pair.`);
    for (const [pairId, pairScenarios] of pairGroups) {
      // Unknown real recordings are robustness inputs: their stem-role labels
      // are not ground truth, and quality must abstain. Four-role coverage is
      // required only for the generated controls whose roles are exact.
      if (kind !== "realistic") {
        const seenRoles = new Set(pairScenarios.map((item) => item.stemRole));
        for (const role of REQUIRED_WAVEYARD_STEM_ROLES) {
          if (!seenRoles.has(role)) blockers.push(`${kind} song pair ${pairId} is missing the ${role} stem swap.`);
        }
      }
      const recipients = new Set(pairScenarios.map((item) => item.recipientTrackId));
      const donors = new Set(pairScenarios.map((item) => item.donorTrackId));
      const recipientArtifacts = new Set(pairScenarios.map((item) => `${item.recipientTrackEvidence}:${item.recipientTrackSha256}`));
      const donorArtifacts = new Set(pairScenarios.map((item) => `${item.donorTrackEvidence}:${item.donorTrackSha256}`));
      if (recipients.size > 1 || donors.size > 1 || recipientArtifacts.size > 1 || donorArtifacts.size > 1) {
        blockers.push(`${kind} song pair ${pairId} changed recipient/donor identity or source bytes between stem-role renders.`);
      }
    }
  }
  if (scenarios.length === 0) blockers.push("Evidence must identify at least one executed scenario.");
  if (scenarios.length !== new Set(scenarios.map((item) => item.id)).size) blockers.push("Evidence contains duplicate scenario IDs.");

  const suppliedCoverage = evidence.coverage && typeof evidence.coverage === "object"
    ? evidence.coverage as Record<string, unknown>
    : {};
  const coverage = REQUIRED_WAVEYARD_COVERAGE.map((id) => {
    const raw = suppliedCoverage[id];
    if (typeof raw !== "object" || raw === null) {
      blockers.push(`Required workflow coverage is missing: ${id}.`);
      return { id, status: "missing" as const, pairId: null, evidence: null, sha256: null, platform: null };
    }
    const item = raw as Record<string, unknown>;
    const validStatus = ["pass", "fail", "unavailable"].includes(String(item.status));
    const evidenceRef = typeof item.evidence === "string" && item.evidence.trim().length > 0 ? item.evidence : null;
    const evidenceSha256 = typeof item.sha256 === "string" && SHA256_RE.test(item.sha256) ? item.sha256 : null;
    const platform = typeof item.platform === "string" && item.platform.trim().length > 0 ? item.platform : null;
    const pairId = typeof item.pairId === "string" && item.pairId.trim().length > 0 ? item.pairId : null;
    if (!validStatus || !evidenceRef || !evidenceSha256 || !platform || !pairId) {
      blockers.push(`Workflow coverage evidence is malformed: ${id}.`);
      return { id, status: "missing" as const, pairId, evidence: evidenceRef, sha256: evidenceSha256, platform };
    }
    // Workflow path coverage can use its own isolated acceptance fixtures.
    // Candidate quality dimensions below remain tied to the exact candidate
    // pair, so workflow coverage cannot certify a different mashup as musical.
    if (!artifactMatches(evidenceRef, evidenceSha256, verifyArtifact)) {
      blockers.push(`Workflow coverage artifact is missing or its bytes do not match the declared SHA-256: ${id}.`);
    }
    if (item.status !== "pass") blockers.push(`Required workflow coverage did not pass: ${id} (${String(item.status)}).`);
    return { id, status: item.status as "pass" | "fail" | "unavailable", pairId, evidence: evidenceRef, sha256: evidenceSha256, platform };
  });
  const suppliedDimensions = evidence.dimensions && typeof evidence.dimensions === "object"
    ? evidence.dimensions as Record<string, unknown>
    : {};
  const dimensions = REQUIRED_WAVEYARD_DIMENSIONS.map((id) => {
    const raw = suppliedDimensions[id];
    if (!isEvidence(raw)) {
      blockers.push(`Required musical/technical evidence is missing or malformed: ${id}.`);
      return { id, evidence: null, status: "missing" as const };
    }
    if (!candidatePair || raw.pairId !== candidatePair.id) {
      blockers.push(`Gate evidence is not tied to the candidate song pair: ${id}.`);
    }
    if (!artifactMatches(raw.reference, raw.evidenceSha256, verifyArtifact)) {
      blockers.push(`Gate evidence artifact is missing or its bytes do not match the declared SHA-256: ${id}.`);
    }
    if (raw.confidence === null || !Number.isFinite(raw.confidence) || raw.confidence < MIN_GATE_CONFIDENCE || raw.confidence > 1) {
      blockers.push(`Evidence confidence must be at least ${MIN_GATE_CONFIDENCE} and at most 1: ${id}.`);
    }
    if (raw.operator !== "observed") {
      const measured = typeof raw.measured === "number" ? raw.measured : Number.NaN;
      const threshold = typeof raw.threshold === "number" ? raw.threshold : Number.NaN;
      if (!Number.isFinite(measured) || !Number.isFinite(threshold)) {
        blockers.push(`Numeric gate evidence needs finite measured and threshold values: ${id}.`);
      } else {
        const criterionPasses = raw.operator === "gte" ? measured >= threshold
          : raw.operator === "lte" ? measured <= threshold
            : measured === threshold;
        if ((raw.status === "pass") !== criterionPasses) {
          blockers.push(`Reported status contradicts the measured threshold: ${id}.`);
        }
      }
    }
    if (raw.status !== "pass") {
      blockers.push(`Required gate did not pass: ${id} (${raw.status}).`);
    }
    if (raw.status === "pass" && raw.failureLocation !== null) {
      blockers.push(`Passing evidence must not report a failure location: ${id}.`);
    }
    if (raw.status !== "pass" && !raw.failureLocation) {
      blockers.push(`Failed or unavailable evidence must identify its failure location: ${id}.`);
    }
    return { id, evidence: raw, status: raw.status };
  });

  const unsupportedCases = Array.isArray(evidence.unsupportedCases)
    ? evidence.unsupportedCases.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  if (unsupportedCases.length > 0) blockers.push(`${unsupportedCases.length} unsupported case(s) remain.`);

  return {
    schemaVersion: 2,
    candidateRevision,
    evidenceRevision,
    evidenceGeneratedAt: generatedAt,
    candidatePair,
    status: blockers.length === 0 ? "ready-for-review" : "blocked",
    blockers,
    coverage,
    dimensions,
    scenarios,
    unsupportedCases,
  };
}

function artifactMatches(reference: string, expectedSha256: string, verifyArtifact?: (reference: string, expectedSha256: string) => boolean): boolean {
  return verifyArtifact?.(reference, expectedSha256) === true;
}

function verifyBundleArtifact(repoRoot: string, evidenceFile: string, reference: string, expectedSha256: string): boolean {
  try {
    if (!reference || isAbsolute(reference)) return false;
    const bundleDir = dirname(resolve(evidenceFile));
    const artifactPath = resolve(bundleDir, reference);
    const relativeToRepo = relative(resolve(repoRoot), artifactPath);
    if (relativeToRepo === ".." || relativeToRepo.startsWith(`..${sep}`) || isAbsolute(relativeToRepo)) return false;
    const generatedRoot = resolve(repoRoot, "generated-artifacts");
    const relativeToGenerated = relative(generatedRoot, artifactPath);
    if (relativeToGenerated === ".." || relativeToGenerated.startsWith(`..${sep}`) || isAbsolute(relativeToGenerated)) return false;
    const generatedRootStat = lstatSync(generatedRoot);
    if (!generatedRootStat.isDirectory() || generatedRootStat.isSymbolicLink()) return false;
    let cursor = generatedRoot;
    for (const segment of relativeToGenerated.split(sep)) {
      cursor = resolve(cursor, segment);
      if (lstatSync(cursor).isSymbolicLink()) return false;
    }
    const stat = lstatSync(artifactPath);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const realArtifact = realpathSync(artifactPath);
    const realGenerated = realpathSync(generatedRoot);
    const generatedRelativeToRepo = relative(resolve(repoRoot), realGenerated);
    if (generatedRelativeToRepo === ".." || generatedRelativeToRepo.startsWith(`..${sep}`) || isAbsolute(generatedRelativeToRepo)) return false;
    const realRelative = relative(realGenerated, realArtifact);
    if (realRelative === ".." || realRelative.startsWith(`..${sep}`) || isAbsolute(realRelative)) return false;
    const actualSha256 = createHash("sha256").update(readFileSync(realArtifact)).digest("hex");
    return actualSha256.toLowerCase() === expectedSha256.toLowerCase();
  } catch {
    return false;
  }
}

function readArg(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index < 0 ? null : process.argv[index + 1] ?? null;
}

async function main() {
  const evidencePath = readArg("--evidence");
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  let headRevision = "";
  let porcelainStatus = "";
  let worktreeReadError: string | null = null;
  try {
    headRevision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    porcelainStatus = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: repoRoot, encoding: "utf8" });
  } catch {
    worktreeReadError = "Could not verify the candidate Git worktree state.";
  }
  const candidate = readArg("--candidate") ?? headRevision;
  const worktreeBlocker = worktreeReadError ?? candidateWorkingTreeBlocker(candidate, headRevision, porcelainStatus);
  let input: unknown = null;
  let evidenceReadError: string | null = null;
  if (evidencePath) {
    try {
      input = JSON.parse(readFileSync(resolve(evidencePath), "utf8"));
    } catch {
      evidenceReadError = "Evidence file is missing or is not valid JSON.";
    }
  }
  const report = evaluateWaveyardReviewGate(
    candidate,
    input,
    Date.now(),
    evidencePath ? (reference, sha256) => verifyBundleArtifact(repoRoot, evidencePath, reference, sha256) : undefined,
  );
  if (evidenceReadError) report.blockers.unshift(evidenceReadError);
  if (worktreeBlocker) report.blockers.unshift(worktreeBlocker);
  report.status = report.blockers.length === 0 ? "ready-for-review" : "blocked";
  const outputPath = resolve(readArg("--out") ?? "generated-artifacts/waveyard-quality-lab/review-gate.json");
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ outputPath, status: report.status, blockers: report.blockers }, null, 2));
  if (report.status !== "ready-for-review") process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) await main();
