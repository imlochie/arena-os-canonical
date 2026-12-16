/**
 * Fetches the real-audio acceptance corpus for Waveyard mashup generation.
 *
 * The audio is deliberately **not** committed. This script
 * downloads the pinned Library of Congress Citizen DJ excerpts and verifies
 * every file's size and SHA-256 before caching it, so a measurement can be
 * reproduced against the exact same input bytes.
 *
 * Licence: CC0 1.0 (each selected item's creator dedication is recorded in the
 * manifest). No commercial recording or user media is accessed.
 *
 * Usage:
 *   tsx scripts/waveyard-real-audio-corpus.ts            # fetch + verify
 *   tsx scripts/waveyard-real-audio-corpus.ts --verify   # verify only
 *
 * Output: ./generated-artifacts/waveyard-real-audio/ (git-ignored).
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type CorpusTrack = {
  file: string;
  bytes: number;
  sha256: string;
  url: string;
  title: string;
  creator: string;
  itemUrl: string;
};

type CorpusManifest = {
  schemaVersion: number;
  purpose: string;
  license: { id: string; url: string; note: string };
  source: { repository: string; revision: string; retrieved: string };
  groundTruth: { status: string; detail: string; fields: string[] };
  tracks: CorpusTrack[];
};

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "fixtures", "waveyard-real-audio", "corpus.json");
const outputDirectory = resolve(here, "..", "generated-artifacts", "waveyard-real-audio");

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function main(): Promise<void> {
  const verifyOnly = process.argv.includes("--verify");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  mkdirSync(outputDirectory, { recursive: true });

  let fetched = 0;
  let alreadyPresent = 0;
  const failures: string[] = [];

  for (const track of manifest.tracks) {
    const downloadUrl = new URL(track.url);
    const rightsUrl = new URL(track.itemUrl);
    if (!/^[a-z0-9][a-z0-9._-]*\.mp3$/i.test(track.file)
      || downloadUrl.origin !== "https://citizen-dj.labs.loc.gov"
      || !downloadUrl.pathname.startsWith("/audio/samplepacks/loc-fma/")
      || rightsUrl.origin !== "https://citizen-dj.labs.loc.gov"
      || !/^\/items\/loc-fma\/fma-[0-9]+\/$/.test(rightsUrl.pathname)
      || !/^[a-f0-9]{64}$/.test(track.sha256)
      || !Number.isSafeInteger(track.bytes) || track.bytes <= 0) {
      failures.push(`${track.file || "<unnamed>"}: malformed pinned source record`);
      continue;
    }
    const destination = join(outputDirectory, track.file);
    let bytes: Buffer | null = null;

    if (existsSync(destination)) {
      const stat = lstatSync(destination);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        failures.push(`${track.file}: cached entry is not a regular file`);
        continue;
      }
      bytes = readFileSync(destination);
      if (sha256(bytes) !== track.sha256) {
        // Stale or partial file: refetch rather than trust it.
        bytes = null;
      } else {
        alreadyPresent += 1;
      }
    }

    if (bytes === null) {
      if (verifyOnly) {
        failures.push(`${track.file}: missing or checksum mismatch (verify-only mode)`);
        continue;
      }
      const response = await fetch(track.url);
      if (!response.ok) {
        failures.push(`${track.file}: HTTP ${response.status}`);
        continue;
      }
      bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== track.bytes) {
        failures.push(`${track.file}: ${bytes.length} bytes != expected ${track.bytes}`);
        continue;
      }
      const digest = sha256(bytes);
      if (digest !== track.sha256) {
        failures.push(`${track.file}: sha256 ${digest.slice(0, 12)}… != expected ${track.sha256.slice(0, 12)}…`);
        continue;
      }
      writeFileSync(destination, bytes);
      fetched += 1;
    }

    if (bytes.length !== track.bytes) {
      failures.push(`${track.file}: ${bytes.length} bytes != expected ${track.bytes}`);
    }
  }

  const report = {
    corpus: manifest.source.repository,
    revision: manifest.source.revision,
    license: manifest.license.id,
    groundTruth: manifest.groundTruth.status,
    outputDirectory,
    fetched,
    alreadyPresent,
    verified: manifest.tracks.length - failures.length,
    total: manifest.tracks.length,
    failures,
  };
  console.log(JSON.stringify(report, null, 2));
  if (failures.length > 0) process.exitCode = 1;
}

/** Decodes one corpus track to mono PCM at the analyser's rate, using ffmpeg. */
export function decodeCorpusTrack(file: string, ffmpegPath?: string): Float32Array {
  const ffmpeg = ffmpegPath ?? process.env.ARENA_FFMPEG_PATH;
  if (!ffmpeg) throw new Error("ARENA_FFMPEG_PATH must point at an ffmpeg binary to decode the corpus.");
  const stdout = execFileSync(
    ffmpeg,
    ["-v", "error", "-i", join(outputDirectory, file), "-ac", "1", "-ar", "22050", "-f", "f32le", "-"],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4);
}

export const REAL_AUDIO_CORPUS_DIRECTORY = outputDirectory;

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
