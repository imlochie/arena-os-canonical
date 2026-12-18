export const REQUIRED_MUSICAL_DIMENSIONS = [
  "tempoAgreement",
  "beatPhraseEntry",
  "localPhaseDrift",
  "harmonyRecognition",
  "melodyHarmonyFit",
  "vocalPhraseIntegrity",
  "rolePlacement",
  "sectionTransition",
  "energyMasking",
  "sourceFidelity",
  "outputSafety",
  "playback",
  "performance",
] as const;

export const REQUIRED_PRODUCTION_PATHS = [
  "importDecode",
  "productionAnalysis",
  "localSeparation",
  "liveSwap",
  "restore",
  "studioRender",
  "export",
] as const;

export type MusicalDimension = (typeof REQUIRED_MUSICAL_DIMENSIONS)[number];
export type ProductionPath = (typeof REQUIRED_PRODUCTION_PATHS)[number];
export type ScenarioKind = "known-good" | "known-bad" | "realistic";

export type GateEvidence = {
  status: "pass" | "fail" | "unavailable";
  confidence: number | null;
  value: number | null;
  threshold: number | null;
  evidenceRef: string;
};

export type QualityScenarioEvidence = {
  id: string;
  kind: ScenarioKind;
  expectedFailures?: MusicalDimension[];
  source: {
    kind: "synthetic-exact-truth" | "licensed-real";
    evidenceRef: string;
    rightsVerified: boolean;
    assetSha256?: string;
    licenseId?: string;
  };
  dimensions: Partial<Record<MusicalDimension, GateEvidence>>;
};

export type ReviewReadinessInput = {
  candidateRevision: string;
  evidenceRevision: string;
  generatedAt: string;
  committed: boolean;
  isolatedEnvironment: {
    database: boolean;
    storage: boolean;
    worker: boolean;
    browser: boolean;
    userLibraryUntouched: boolean;
  };
  productionPaths: Partial<Record<ProductionPath, "passed" | "failed" | "not-run">>;
  scenarios: QualityScenarioEvidence[];
};

export type ReviewReadinessResult = {
  status: "ready-for-review" | "blocked";
  blockers: string[];
  evidenceSummary: {
    scenarios: number;
    scenarioKinds: Record<ScenarioKind, number>;
    passedProductionPaths: number;
    requiredProductionPaths: number;
  };
};

const MIN_CONFIDENCE = 0.75;
const MAX_EVIDENCE_AGE_MS = 24 * 60 * 60 * 1000;
const SHA256 = /^[a-f0-9]{64}$/i;

export function evaluateReviewReadiness(
  input: ReviewReadinessInput,
  options: { nowMs?: number; maxEvidenceAgeMs?: number; minimumConfidence?: number } = {},
): ReviewReadinessResult {
  const nowMs = options.nowMs ?? Date.now();
  const maxAge = options.maxEvidenceAgeMs ?? MAX_EVIDENCE_AGE_MS;
  const minimumConfidence = options.minimumConfidence ?? MIN_CONFIDENCE;
  const blockers: string[] = [];
  const scenarioKinds: Record<ScenarioKind, number> = {
    "known-good": 0,
    "known-bad": 0,
    realistic: 0,
  };

  if (!input.candidateRevision.trim()) blockers.push("Candidate code revision is missing.");
  if (!input.evidenceRevision.trim()) blockers.push("Evidence code revision is missing.");
  if (input.candidateRevision !== input.evidenceRevision) {
    blockers.push("Evidence was produced by a different candidate revision.");
  }
  if (!input.committed) blockers.push("Candidate changes are not committed to a reviewable revision.");

  const generatedAtMs = Date.parse(input.generatedAt);
  if (!Number.isFinite(generatedAtMs)) blockers.push("Evidence generation time is missing or invalid.");
  else if (generatedAtMs > nowMs) blockers.push("Evidence generation time is in the future.");
  else if (nowMs - generatedAtMs > maxAge) blockers.push("Evidence is stale and must be regenerated.");

  for (const [name, isolated] of Object.entries(input.isolatedEnvironment)) {
    if (!isolated) blockers.push(`Disposable environment requirement is not proven: ${name}.`);
  }

  let passedProductionPaths = 0;
  for (const path of REQUIRED_PRODUCTION_PATHS) {
    const status = input.productionPaths[path] ?? "not-run";
    if (status === "passed") passedProductionPaths += 1;
    else blockers.push(`Required production path ${path} is ${status}.`);
  }

  for (const scenario of input.scenarios) {
    scenarioKinds[scenario.kind] += 1;
    if (!scenario.id.trim()) blockers.push("A quality scenario has no stable identifier.");
    if (!scenario.source.evidenceRef.trim()) blockers.push(`Scenario ${scenario.id} has no source or construction-truth reference.`);
    if (scenario.kind === "realistic") {
      if (scenario.source.kind !== "licensed-real" || !scenario.source.rightsVerified
        || !scenario.source.assetSha256 || !SHA256.test(scenario.source.assetSha256)
        || !scenario.source.licenseId?.trim()) {
        blockers.push(`Realistic scenario ${scenario.id} lacks pinned, rights-verified source evidence.`);
      }
    } else if (scenario.source.kind !== "synthetic-exact-truth") {
      blockers.push(`Scenario ${scenario.id} must identify its synthetic construction truth.`);
    }

    const expectedFailures = new Set(scenario.expectedFailures ?? []);
    if (scenario.kind === "known-bad" && expectedFailures.size === 0) {
      blockers.push(`Known-bad scenario ${scenario.id} does not declare its intentional defects.`);
    }

    for (const dimension of REQUIRED_MUSICAL_DIMENSIONS) {
      const evidence = scenario.dimensions[dimension];
      if (!evidence) {
        blockers.push(`Scenario ${scenario.id} is missing ${dimension} evidence.`);
        continue;
      }
      if (!evidence.evidenceRef.trim()) blockers.push(`Scenario ${scenario.id} has no evidence reference for ${dimension}.`);
      if (evidence.confidence === null || !Number.isFinite(evidence.confidence)
        || evidence.confidence < minimumConfidence || evidence.confidence > 1) {
        blockers.push(`Scenario ${scenario.id} has low or invalid confidence for ${dimension}.`);
      }
      if (evidence.status === "unavailable") {
        blockers.push(`Scenario ${scenario.id} has unavailable ${dimension} evidence.`);
        continue;
      }

      const expectedToFail = expectedFailures.has(dimension);
      if (scenario.kind === "known-bad" && expectedToFail) {
        if (evidence.status !== "fail") {
          blockers.push(`Scenario ${scenario.id} failed to detect its expected ${dimension} defect.`);
        }
      } else if (evidence.status !== "pass") {
        blockers.push(`Scenario ${scenario.id} has an unexpected ${dimension} failure.`);
      }
    }
  }

  for (const kind of ["known-good", "known-bad", "realistic"] as const) {
    if (scenarioKinds[kind] === 0) blockers.push(`No ${kind} scenario was evaluated.`);
  }

  return {
    status: blockers.length === 0 ? "ready-for-review" : "blocked",
    blockers,
    evidenceSummary: {
      scenarios: input.scenarios.length,
      scenarioKinds,
      passedProductionPaths,
      requiredProductionPaths: REQUIRED_PRODUCTION_PATHS.length,
    },
  };
}
