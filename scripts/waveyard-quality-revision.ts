import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const MAX_UNTRACKED_FILE_BYTES = 32 * 1024 * 1024;
export type WaveyardQualityRevision = {
  head: string;
  revision: string;
  committed: boolean;
  contentDigest: string;
  changedPaths: string[];
};

/**
 * Bind evidence to HEAD plus the actual tracked and untracked source diff.
 * Generated artifacts and user-uploaded audio are deliberately excluded.
 */
export function getWaveyardQualityRevision(projectRoot: string): WaveyardQualityRevision {
  const excludes = [".", ":!attached_assets", ":!generated-artifacts", ":!node_modules"];
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: projectRoot, encoding: "utf8" }).trim();
    const diff = execFileSync(
      "git",
      ["diff", "HEAD", "--binary", "--", ...excludes],
      { cwd: projectRoot },
    );
    const status = execFileSync(
      "git",
      ["status", "--porcelain", "--untracked-files=all", "--", ...excludes],
      { cwd: projectRoot, encoding: "utf8" },
    ).trim();
    const statusPaths = status.split("\n").filter(Boolean).map((line) => line.slice(3).trim());
    const untrackedOutput = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z", "--", ...excludes],
      { cwd: projectRoot },
    ).toString("utf8");
    const untrackedPaths = untrackedOutput
      .split("\0")
      .filter(Boolean);

    const digest = createHash("sha256");
    digest.update(diff);
    for (const path of untrackedPaths.sort()) {
      const absolutePath = resolve(projectRoot, path);
      const fileStat = statSync(absolutePath);
      if (!fileStat.isFile() || fileStat.size > MAX_UNTRACKED_FILE_BYTES) {
        throw new Error(`Cannot fingerprint untracked file safely: ${path}`);
      }
      digest.update(`\0${path}\0`);
      digest.update(readFileSync(absolutePath));
    }
    const contentDigest = digest.digest("hex");
    const committed = statusPaths.length === 0;
    return {
      head,
      revision: committed ? head : `${head}+tree:${contentDigest}`,
      committed,
      contentDigest,
      changedPaths: statusPaths,
    };
  } catch {
    return {
      head: "",
      revision: "",
      committed: false,
      contentDigest: "",
      changedPaths: [],
    };
  }
}
