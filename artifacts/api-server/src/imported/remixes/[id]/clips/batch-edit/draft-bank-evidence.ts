import { createHash } from "node:crypto";
import { deepModelSpec, isDeepSeparationMode } from "@workspace/arena/lib/waveyard/separation/modes";

export type DraftBankJob = { id: string; projectId: string; sourceAssetId: string; status: string; model: string; type: string };
export type DraftBankStem = {
  id: string; projectId: string; sourceAssetId: string; separationJobId: string; stemType: string;
  engine: string; model: string; modelVersion: string; checksumSha256: string;
  sampleRate: number; channels: number; format: string;
};
const four = ["vocals", "drums", "bass", "other"] as const;
const sha = (s: string) => /^[a-f0-9]{64}$/i.test(s);

/** Only the complete, named bank may authorize an independent rhythm witness.
 * A missing guitar/piano in Deep is not a four-role equivalent. */
export function verifyDraftBank<T extends DraftBankStem>(job: DraftBankJob | undefined, rows: readonly T[], projectId: string, sourceId: string) {
  if (!job || job.type !== "separation" || job.status !== "complete" || job.projectId !== projectId || job.sourceAssetId !== sourceId) return null;
  const deep = isDeepSeparationMode(job.model);
  const roles: readonly string[] = deep ? deepModelSpec(job.model).stems : four;
  const bank = rows.filter(s => s.separationJobId === job.id);
  if (bank.some(s => s.projectId !== projectId || s.sourceAssetId !== sourceId)) return null;
  const visible = bank.filter(s => s.stemType !== "mix-correction");
  // Hidden Standard reconstruction is not an audible backing role.
  if (bank.length - visible.length > 1 || deep && bank.length !== visible.length) return null;
  if (visible.length !== roles.length || roles.some(r => visible.filter(s => s.stemType === r).length !== 1)) return null;
  if (visible.some(s => !sha(s.checksumSha256) || s.sampleRate !== 44100 || s.channels !== 2 || s.format.toLowerCase() !== "wav")) return null;
  if (deep && visible.some(s => s.engine !== "demucs" || s.model !== job.model || s.modelVersion !== visible[0]!.modelVersion)) return null;
  if (!deep && visible.some(s => s.engine === "passthrough-unseparated" || s.engine === "demucs")) return null;
  return { roles, backing: visible.filter(s => s.stemType !== "vocals"), vocal: visible.find(s => s.stemType === "vocals")!, drum: visible.find(s => s.stemType === "drums")! };
}

export function matchesCompleteDraftBacking(bank: { backing: readonly DraftBankStem[] }, selected: readonly DraftBankStem[]) {
  return selected.length === bank.backing.length && bank.backing.every(s => selected.filter(t => t.id === s.id && t.stemType === s.stemType && t.checksumSha256 === s.checksumSha256).length === 1);
}

/** Include every witness row, including the donor drums which are not in the
 * arrangement. Re-read on preview and apply even if the editor revision has
 * not changed. Sorting ensures DB result order is irrelevant. */
export function draftBankReceiptScope(baseScope: string, jobs: readonly DraftBankJob[], stems: readonly DraftBankStem[]) {
  return createHash("sha256").update(JSON.stringify({ baseScope,
    jobs: [...jobs].sort((a,b)=>a.id.localeCompare(b.id)),
    stems: [...stems].sort((a,b)=>a.id.localeCompare(b.id)),
  })).digest("hex");
}
