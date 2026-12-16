const SEPARATION_ROLES = ["vocals", "drums", "bass", "other"] as const;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && SHA256_PATTERN.test(value);
}

/** Validate exact-truth separation evidence. Missing roles or provenance fail closed. */
export function separationQualityFailure(report: unknown): string | null {
  if (!isRecord(report) || report.schemaVersion !== 1 || report.status !== "measured") {
    return "Exact-truth separation report is missing or malformed.";
  }
  const source = report.source;
  if (!isRecord(source) || !isSha256(source.sha256)) {
    return "Exact-truth separation report is missing the verified source hash.";
  }
  const alignment = report.referenceAlignment;
  if (!isRecord(alignment) || alignment.status !== "verified") {
    return "The generated role references do not sum and align to the separated source.";
  }
  const threshold = report.minimumImprovementOverMixtureDb;
  if (typeof threshold !== "number" || !Number.isFinite(threshold)) {
    return "Exact-truth separation report is missing a finite improvement threshold.";
  }
  const stems = report.stems;
  if (!isRecord(stems)) return "Exact-truth separation report is missing all four stem roles.";

  const failingRoles: string[] = [];
  for (const role of SEPARATION_ROLES) {
    const stem = stems[role];
    if (!isRecord(stem) || !isSha256(stem.sourceSha256) || !isSha256(stem.estimateSha256)) {
      failingRoles.push(`${role}=missing verified source/estimate hashes`);
      continue;
    }
    const metrics = stem.metrics;
    const improvement = isRecord(metrics) ? metrics.siSdrImprovementDb : undefined;
    if (typeof improvement !== "number" || !Number.isFinite(improvement) || improvement < threshold) {
      failingRoles.push(`${role}=${typeof improvement === "number" && Number.isFinite(improvement) ? `${improvement.toFixed(2)} dB` : "missing metric"}`);
    }
  }
  const unexpectedRoles = Object.keys(stems).filter((role) => !SEPARATION_ROLES.includes(role as typeof SEPARATION_ROLES[number]));
  if (unexpectedRoles.length > 0) failingRoles.push(`unexpected roles=${unexpectedRoles.join(",")}`);
  return failingRoles.length === 0
    ? null
    : `Separated role stem did not beat the original mix by ${threshold} dB: ${failingRoles.join(", ")}.`;
}
