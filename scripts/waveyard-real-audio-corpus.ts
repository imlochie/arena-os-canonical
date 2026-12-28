/**
 * Fetches the real-audio acceptance corpus for Waveyard mashup generation.
 *
 * The audio is deliberately **not** committed (36 MB of mp3). This script
 * reproduces the exact corpus from a pinned upstream commit and verifies every
 * file against the sha256 in `fixtures/waveyard-real-audio/corpus.json`, so a
 * measurement taken today can be re-run later and is known to be the same input.
 *
 * Licence: CC0 1.0 (public domain dedication) — see the manifest. Nothing here
 * touches a commercial recording.
 *
 * Usage:
 *   tsx scripts/waveyard-real-audio-corpus.ts            # fetch + verify
 *   tsx scripts/waveyard-real-audio-corpus.ts --verify   # verify only
 *
 * Output: ./generated-artifacts/waveyard-real-audio/ (git-ignored).
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type CorpusTrack = {
  id: string;
  title: string;
  creator: string;
  file: string;
  path: string;
  bytes: number;
  sha256: string;
  durationSeconds: number;
  tags: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  proofPath: string;
  proofSha256: string;
  licenseCheckedAt: string;
};

export type CorpusManifest = {
  schemaVersion: number;
  purpose: string;
  license: { id: string; url: string; note: string };
  source: {
    repository: string;
    commit: string;
    catalogPath: string;
    catalogSha256: string;
    licensePath: string;
    licenseSha256: string;
    retrieved: string;
  };
  groundTruth: { status: string; detail: string; fields: string[] };
  tracks: CorpusTrack[];
};

type DownloadedFile = { bytes: Buffer; cached: boolean };

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "fixtures", "waveyard-real-audio", "corpus.json");
const outputDirectory = resolve(here, "..", "generated-artifacts", "waveyard-real-audio");
const provenanceDirectory = join(outputDirectory, "provenance");

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pinnedUrl(repository: string, commit: string, path: string): string {
  const repoPath = repository.replace(/^https:\/\/github\.com\//, "");
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return `https://raw.githubusercontent.com/${repoPath}/${commit}/${encodedPath}`;
}

/** Recover a transient upstream service error on the SAME pinned URL.
 * No alternate source, no retry of forbidden/not-found or bad checksum bytes. */
export async function fetchPinnedCorpusResponse(
  url:string, request:typeof fetch=fetch,
  wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
):Promise<Response>{
  for(let attempt=0;;attempt++){
    const response=await request(url,{signal:AbortSignal.timeout(120_000)});
    if(attempt===2||![429,500,502,503,504].includes(response.status))return response;
    await response.body?.cancel();
    await wait(attempt===0?1000:3000);
  }
}

async function ensurePinnedFile(options: {
  repository: string;
  commit: string;
  upstreamPath: string;
  destination: string;
  expectedSha256: string;
  expectedBytes?: number;
  verifyOnly: boolean;
  failures: string[];
}): Promise<DownloadedFile | null> {
  const check = (bytes: Buffer) =>
    sha256(bytes) === options.expectedSha256
    && (options.expectedBytes === undefined || bytes.length === options.expectedBytes);

  if (existsSync(options.destination)) {
    const cached = readFileSync(options.destination);
    if (check(cached)) return { bytes: cached, cached: true };
  }

  if (options.verifyOnly) {
    options.failures.push(`${options.upstreamPath}: missing or checksum/size mismatch (verify-only mode)`);
    return null;
  }

  const response = await fetchPinnedCorpusResponse(pinnedUrl(options.repository, options.commit, options.upstreamPath));
  if (!response.ok) {
    options.failures.push(`${options.upstreamPath}: HTTP ${response.status}`);
    return null;
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (!check(bytes)) {
    const size = options.expectedBytes === undefined ? "" : `, ${bytes.length} bytes`;
    options.failures.push(`${options.upstreamPath}: checksum/size mismatch (${sha256(bytes)}${size})`);
    return null;
  }

  mkdirSync(dirname(options.destination), { recursive: true });
  writeFileSync(options.destination, bytes);
  return { bytes, cached: false };
}

function catalogEntryMatches(track: CorpusTrack, catalog: { items?: Array<Record<string, unknown>> }): boolean {
  const entry = catalog.items?.find((candidate) => candidate.id === track.id);
  return Boolean(
    entry
    && entry.title === track.title
    && entry.creator === track.creator
    && entry.file === track.path
    && entry.sha256 === track.sha256
    && entry.bytes === track.bytes
    && entry.durationSeconds === track.durationSeconds
    && entry.tags === track.tags
    && entry.license === track.license
    && entry.licenseUrl === track.licenseUrl
    && entry.sourceUrl === track.sourceUrl
    && entry.proof === track.proofPath
    && entry.licenseCheckedAt === track.licenseCheckedAt,
  );
}

export function verifyWaveyardRealAudioCorpusCache() {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  const failures: string[] = [];
  const catalogPath = join(provenanceDirectory, "catalog.json");
  const licensePath = join(provenanceDirectory, "LICENSE");
  const catalogBytes = existsSync(catalogPath) ? readFileSync(catalogPath) : null;
  const licenseBytes = existsSync(licensePath) ? readFileSync(licensePath) : null;

  if (!catalogBytes || sha256(catalogBytes) !== manifest.source.catalogSha256) {
    failures.push("pinned catalog missing or checksum mismatch");
  }
  if (!licenseBytes || sha256(licenseBytes) !== manifest.source.licenseSha256) {
    failures.push("pinned CC0 license missing or checksum mismatch");
  }
  const licenseVerified = Boolean(
    licenseBytes
    && sha256(licenseBytes) === manifest.source.licenseSha256
    && licenseBytes.toString("utf8").includes("CC0 1.0 Universal"),
  );
  if (licenseBytes && !licenseVerified) failures.push("pinned license does not verify as CC0 1.0");

  let catalog: { items?: Array<Record<string, unknown>> } | null = null;
  if (catalogBytes && sha256(catalogBytes) === manifest.source.catalogSha256) {
    try {
      catalog = JSON.parse(catalogBytes.toString("utf8")) as { items?: Array<Record<string, unknown>> };
      if (!Array.isArray(catalog.items)) {
        failures.push("pinned catalog has no items array");
        catalog = null;
      }
    } catch {
      failures.push("pinned catalog is invalid JSON");
    }
  }

  const tracks = manifest.tracks.map((track) => {
    const audioPath = join(outputDirectory, track.file);
    const proofPath = join(provenanceDirectory, `${track.id}.license-proof.html`);
    const audio = existsSync(audioPath) ? readFileSync(audioPath) : null;
    const proof = existsSync(proofPath) ? readFileSync(proofPath) : null;
    const catalogVerified = Boolean(catalog && catalogEntryMatches(track, catalog));
    const proofVerified = Boolean(
      proof
      && sha256(proof) === track.proofSha256
      && proof.toString("utf8").includes("creativecommons.org/publicdomain/zero/1.0"),
    );
    const audioVerified = Boolean(
      audio
      && audio.length === track.bytes
      && sha256(audio) === track.sha256,
    );

    if (!catalogVerified) failures.push(`${track.id}: manifest does not match the pinned catalog`);
    if (!proofVerified) failures.push(`${track.id}: saved CC0 source proof is missing or invalid`);
    if (!audioVerified) failures.push(`${track.id}: audio is missing or checksum/size mismatch`);

    return {
      id: track.id,
      title: track.title,
      creator: track.creator,
      file: track.file,
      durationSeconds: track.durationSeconds,
      license: track.license,
      licenseCheckedAt: track.licenseCheckedAt,
      sourceUrl: track.sourceUrl,
      audioSha256: track.sha256,
      proofSha256: track.proofSha256,
      rightsVerified: catalogVerified && proofVerified,
      audioVerified,
      verified: catalogVerified && proofVerified && audioVerified,
    };
  });

  return {
    ok: failures.length === 0,
    provenanceVerified: licenseVerified && tracks.every((track) => track.verified),
    source: {
      repository: manifest.source.repository,
      commit: manifest.source.commit,
      catalogSha256: manifest.source.catalogSha256,
      licenseSha256: manifest.source.licenseSha256,
      retrieved: manifest.source.retrieved,
    },
    license: manifest.license,
    tracks,
    failures,
  };
}

async function main(): Promise<void> {
  const verifyOnly = process.argv.includes("--verify");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  mkdirSync(outputDirectory, { recursive: true });

  let fetched = 0;
  let alreadyPresent = 0;
  const failures: string[] = [];

  const pinnedCatalog = await ensurePinnedFile({
    repository: manifest.source.repository,
    commit: manifest.source.commit,
    upstreamPath: manifest.source.catalogPath,
    destination: join(provenanceDirectory, "catalog.json"),
    expectedSha256: manifest.source.catalogSha256,
    verifyOnly,
    failures,
  });
  const pinnedLicense = await ensurePinnedFile({
    repository: manifest.source.repository,
    commit: manifest.source.commit,
    upstreamPath: manifest.source.licensePath,
    destination: join(provenanceDirectory, "LICENSE"),
    expectedSha256: manifest.source.licenseSha256,
    verifyOnly,
    failures,
  });

  let catalog: { items?: Array<Record<string, unknown>> } | null = null;
  if (pinnedCatalog) {
    try {
      catalog = JSON.parse(pinnedCatalog.bytes.toString("utf8")) as { items?: Array<Record<string, unknown>> };
      if (!Array.isArray(catalog.items)) failures.push(`${manifest.source.catalogPath}: missing catalog items`);
    } catch {
      failures.push(`${manifest.source.catalogPath}: invalid JSON`);
    }
  }
  if (pinnedLicense && !pinnedLicense.bytes.toString("utf8").includes("CC0 1.0 Universal")) {
    failures.push(`${manifest.source.licensePath}: does not identify CC0 1.0`);
  }

  const catalogMatchesAllTracks = Boolean(
    catalog?.items
    && manifest.tracks.every((track) => catalogEntryMatches(track, catalog!)),
  );
  const licenseVerified = Boolean(
    pinnedLicense?.bytes.toString("utf8").includes("CC0 1.0 Universal"),
  );

  if (catalog) {
    for (const track of manifest.tracks) {
      if (!catalogEntryMatches(track, catalog)) {
        failures.push(`${track.id}: selected metadata does not match the pinned catalog`);
      }
    }
  }

  for (const track of manifest.tracks) {
    const destination = join(outputDirectory, track.file);
    const proofDestination = join(provenanceDirectory, `${track.id}.license-proof.html`);
    const proof =
      catalogMatchesAllTracks && licenseVerified
        ? await ensurePinnedFile({
            repository: manifest.source.repository,
            commit: manifest.source.commit,
            upstreamPath: track.proofPath,
            destination: proofDestination,
            expectedSha256: track.proofSha256,
            verifyOnly,
            failures,
          })
        : null;
    const proofVerified = Boolean(
      proof
      && proof.bytes.toString("utf8").includes("creativecommons.org/publicdomain/zero/1.0"),
    );
    if (proof && !proofVerified) {
      failures.push(`${track.id}: saved source page does not show the CC0 license`);
    }

    if (!verifyOnly && (!catalogMatchesAllTracks || !licenseVerified || !proofVerified)) {
      continue;
    }

    const audio = await ensurePinnedFile({
      repository: manifest.source.repository,
      commit: manifest.source.commit,
      upstreamPath: track.path,
      destination,
      expectedSha256: track.sha256,
      expectedBytes: track.bytes,
      verifyOnly,
      failures,
    });
    if (audio) {
      if (audio.cached) alreadyPresent += 1;
      else fetched += 1;
    }
  }

  const cacheVerification = verifyWaveyardRealAudioCorpusCache();
  const rightsProvenanceVerified = Boolean(
    pinnedCatalog
    && pinnedLicense
    && catalogMatchesAllTracks
    && licenseVerified
    && cacheVerification.tracks.every((track) => track.rightsVerified),
  );
  const audioAssetsVerified = cacheVerification.tracks.every((track) => track.audioVerified);
  const verifiedCount = cacheVerification.tracks.filter((track) => track.verified).length;
  const report = {
    corpus: manifest.source.repository,
    commit: manifest.source.commit,
    license: manifest.license.id,
    groundTruth: manifest.groundTruth.status,
    outputDirectory,
    rightsProvenanceVerified,
    audioAssetsVerified,
    provenanceVerified: cacheVerification.provenanceVerified,
    fetched,
    alreadyPresent,
    verified: verifiedCount,
    total: manifest.tracks.length,
    failures: [...new Set([...failures, ...cacheVerification.failures])],
  };
  console.log(JSON.stringify(report, null, 2));
  if (!cacheVerification.ok || failures.length > 0) process.exitCode = 1;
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
