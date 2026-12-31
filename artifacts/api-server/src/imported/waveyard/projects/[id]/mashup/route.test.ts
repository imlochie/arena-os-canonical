/**
 * API-level mashup render acceptance.
 *
 * This boots PostgreSQL, applies canonical migrations, seeds private audio and
 * calls the production route handlers. By default it uses generated tones for
 * exact stem-routing assertions. With WAVEYARD_MASHUP_REAL_FIXTURE_MANIFEST it
 * instead exercises full real source/stem files, Studio persistence/reopen and
 * the persisted-version WAV export worker. Passing the real fixture path proves
 * technical workflow execution, not subjective mashup quality.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, desc, eq, inArray } from "drizzle-orm";

import {validNativeVocalRestReview} from "@workspace/arena/lib/waveyard/studio/native-vocal-rest-review";
import { decodeWav16, encodeWav16 } from "@workspace/arena/lib/waveyard/mixer/synth";
import { measureUnexplainedPitchedContent } from "@workspace/arena/lib/waveyard/mixer/pitched-artifacts";
import { applyEvidenceStemRecommendations } from "@workspace/arena/lib/waveyard/studio/mashup-bed";
import {
  createPersistedClipTempoMap,
  makeLocalTempoMapWindow,
  renderLocalTempoMapRange,
} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import {
  drumAnalysisIdempotencyKey,
  LOCAL_DRUM_ANALYSIS_ENGINE,
  LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
} from "@workspace/arena/lib/waveyard/types/drum-analysis";
import {
  bassAnalysisIdempotencyKey,
  LOCAL_BASS_ANALYSIS_ENGINE,
  LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
  midiToFrequencyHz,
} from "@workspace/arena/lib/waveyard/types/bass-analysis";
import {
  LOCAL_STEM_HARMONY_ANALYSIS_ENGINE,
  LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION,
  stemHarmonyAnalysisIdempotencyKey,
} from "@workspace/arena/lib/waveyard/types/stem-harmony-analysis";
import {
  LOCAL_VOCAL_ANALYSIS_ENGINE,
  LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
  vocalAnalysisIdempotencyKey,
} from "@workspace/arena/lib/waveyard/types/vocal-analysis";

const root = fileURLToPath(new URL("../../../../../../../../", import.meta.url));
const requireFromDb = createRequire(path.join(root, "lib/db/package.json"));
const { Client } = requireFromDb("pg") as typeof import("pg");
const RATE = 44_100;
const BED_SECONDS = 4;
const VOCAL_SECONDS = 2;
type FixtureStemType = "vocals" | "drums" | "bass" | "other";
type RealSeparationProvenance = {
  engine: "mdx" | "demucs";
  recipeModel: string;
  models: Record<FixtureStemType, { id: string; sha256: string }>;
  reportPath: string;
};
type RealMashupSourceFixture = {
  path: string;
  filename: string;
  durationSeconds: number;
  stems: Record<FixtureStemType, string>;
  separation: RealSeparationProvenance;
};
type RealMashupFixtureManifest = {
  acceptanceProfile?: "full-length-cc0";
  roleComparison?: "drums"|"bass-other"|"drums-bass"|"drums-other"|"other";
  vocals: RealMashupSourceFixture;
  bed: RealMashupSourceFixture;
  analysisReportPath: string;
};

function realFixturePath(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

function realRecordingKey(filename: string): string {
  const normalized = path.basename(filename).toLowerCase();
  if (/another[\s_-]+one[\s_-]+bites[\s_-]+the[\s_-]+dust/.test(normalized)) {
    return "another-one-bites-the-dust";
  }
  if (/\bseptember\b/.test(normalized)) return "september";
  return path.basename(filename, path.extname(filename))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function sourceAudioMetadata(filename: string) {
  const extension = path.extname(filename).toLowerCase();
  if (extension === ".mp3") return { extension, mimeType: "audio/mpeg", codec: "mp3" };
  if (extension === ".m4a" || extension === ".mp4") return { extension: ".m4a", mimeType: "audio/mp4", codec: "aac" };
  if (extension === ".flac") return { extension, mimeType: "audio/flac", codec: "flac" };
  return { extension: extension || ".wav", mimeType: "audio/wav", codec: "pcm_s16le" };
}

function findPostgresBinary(name: string): string | undefined {
  const extension = process.platform === "win32" ? ".exe" : "";
  const platform = process.platform === "win32" ? "windows-x64" : process.platform === "darwin" ? "darwin-x64" : "linux-x64";
  const bundledCandidates = [
    path.join(root, "node_modules", "@embedded-postgres", platform, "native", "bin", `${name}${extension}`),
    path.join(root, "desktop", "node_modules", "@embedded-postgres", platform, "native", "bin", `${name}${extension}`),
  ];
  const bundled = bundledCandidates.find(existsSync);
  if (bundled) return bundled;
  const located = spawnSync(process.platform === "win32" ? "where.exe" : "which", [`${name}${extension}`], { encoding: "utf8" })
    .stdout?.trim().split(/\r?\n/)[0];
  return located && existsSync(located) ? located : undefined;
}

const postgresBinaries = {
  initdb: findPostgresBinary("initdb"),
  postgres: findPostgresBinary("postgres"),
  pgCtl: findPostgresBinary("pg_ctl"),
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function tone(frequencies: number[], seconds: number, amplitude = 0.2): Float32Array {
  const frames = Math.round(seconds * RATE);
  const pcm = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    let value = 0;
    for (const frequency of frequencies) {
      value += Math.sin((2 * Math.PI * frequency * frame) / RATE);
    }
    value = (value / Math.max(1, frequencies.length)) * amplitude;
    pcm[frame * 2] = value;
    pcm[frame * 2 + 1] = value;
  }
  return pcm;
}

/**
 * End-to-end musical acceptance fixture.
 *
 * The older fixtures are pure tones where the bed's drum stem and a donor's
 * drum stem are *the same 260 Hz tone*. That makes "did the replacement
 * actually remove the original drums?" unanswerable: any 260 Hz energy left in
 * the export could be either source. These fixtures give every role a distinct
 * frequency and give the percussive roles a real section structure, so source
 * attribution and section re-derivation are both measurable from the exported
 * audio alone.
 *
 * Percussive parts are short decaying hits on a bar grid rather than sustained
 * tones: a sustained tone has no transients, and section detection works from
 * the onset envelope. Without hits there is nothing to derive sections from,
 * which is exactly what the old fixture could not express.
 */
const ACCEPTANCE = {
  originalBedDrumsHz: 260,
  donorDrumsHz: 420,
  bedBassHz: 70,
  bedOtherHz: 110,
  bedVocalHz: 1_000,
  donorVocalHz: 1_500,
  bpm: 120,
  bedSeconds: 32,
  donorVocalSeconds: 8,
  donorDrumsSeconds: 16,
  /** The intro case's own drum tone, so it cannot be confused with the others. */
  introBedDrumsHz: 330,
  introSeconds: 8,
} as const;

function acceptancePitchTruth(frequencyHz: number, startMs: number, endMs: number) {
  return {
    startMs,
    endMs,
    midi: Math.round(69 + 12 * Math.log2(frequencyHz / 440)),
    confidence: 1,
  };
}

/** One decaying percussive hit. */
function hit(frames: Int32Array, startFrame: number, frequency: number, amplitude: number) {
  const length = Math.round(RATE * 0.12);
  for (let offset = 0; offset < length && startFrame + offset < frames.length; offset += 1) {
    const t = offset / RATE;
    const envelope = Math.exp(-28 * t);
    const value = Math.sin(2 * Math.PI * frequency * t) * envelope * amplitude;
    frames[startFrame + offset] += Math.round(value * 32_767);
  }
}

/**
 * A bar-structured percussive part: hits on every beat, with a louder accent on
 * each bar downbeat, and the pattern changing every four bars so the onset
 * envelope has genuine section transitions to find.
 */
function percussiveStem(
  frequency: number,
  seconds: number,
  options: {
    beatsPerBar?: number;
    barsPerSection?: number;
    amplitude?: number;
    /** Leading silence, so the part can start after a detectable intro. */
    leadInSeconds?: number;
    /** The pulse this part carries, when it is not the fixture's default. */
    bpm?: number;
  } = {},
): Int16Array {
  const beatsPerBar = options.beatsPerBar ?? 4;
  const barsPerSection = options.barsPerSection ?? 4;
  const amplitude = options.amplitude ?? 0.5;
  const leadInFrames = Math.round((options.leadInSeconds ?? 0) * RATE);
  const frames = new Int32Array(Math.round(seconds * RATE));
  const beatFrames = Math.round((60 / (options.bpm ?? ACCEPTANCE.bpm)) * RATE);
  const totalBeats = Math.floor(frames.length / beatFrames);
  for (let beat = 0; beat < totalBeats; beat += 1) {
    const bar = Math.floor(beat / beatsPerBar);
    const beatInBar = beat % beatsPerBar;
    const section = Math.floor(bar / barsPerSection);
    // Downbeats are accented; every other section drops to half density so the
    // boundary between sections is visible in the envelope, not just implied.
    const sparse = section % 2 === 1;
    if (sparse && beatInBar !== 0) continue;
    const accent = beatInBar === 0 ? 1 : 0.45;
    hit(frames, leadInFrames + beat * beatFrames, frequency, amplitude * accent);
  }
  const pcm = new Int16Array(frames.length * 2);
  for (let frame = 0; frame < frames.length; frame += 1) {
    pcm[frame * 2] = frames[frame]!;
    pcm[frame * 2 + 1] = frames[frame]!;
  }
  return pcm;
}

/** A sustained role (bass, pads, vocal): steady tone, no percussion. */
function sustainedStem(frequency: number, seconds: number, amplitude = 0.12): Int16Array {
  const mono = tone([frequency], seconds, amplitude);
  const pcm = new Int16Array(mono.length);
  for (let index = 0; index < mono.length; index += 1) {
    pcm[index] = Math.round((mono[index] ?? 0) * 32_767);
  }
  return pcm;
}

function encodeInt16Wav(pcm: Int16Array, sampleRate = RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([header, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)]);
}

function mixTones(parts: Array<[number, number]>, seconds: number): Float32Array {
  const frames = Math.round(seconds * RATE);
  const pcm = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    let value = 0;
    for (const [frequency, amplitude] of parts) {
      value += Math.sin((2 * Math.PI * frequency * frame) / RATE) * amplitude;
    }
    pcm[frame * 2] = value;
    pcm[frame * 2 + 1] = value;
  }
  return pcm;
}

function windowRms(samples: Float32Array, channels: number, sampleRate: number, fromMs: number, toMs: number): number {
  const start = Math.max(0, Math.floor(fromMs * sampleRate / 1000) * channels);
  const end = Math.min(samples.length, Math.floor(toMs * sampleRate / 1000) * channels);
  let sum = 0;
  let count = 0;
  for (let index = start; index < end; index += 1) {
    sum += samples[index]! * samples[index]!;
    count += 1;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

function findAudibleSourceOffsetMs(
  decoded: NonNullable<ReturnType<typeof decodeWav16>>,
  windowMs: number,
): number {
  const durationMs = decoded.frames * 1000 / decoded.sampleRate;
  for (let startMs = 0; startMs + windowMs <= durationMs; startMs += 10) {
    if (windowRms(decoded.samples, decoded.channels, decoded.sampleRate, startMs, startMs + windowMs) > 0.003)
      return startMs;
  }
  throw new Error(`No audible ${windowMs}ms window exists in the fixture stem.`);
}

function energyAt(pcm: Float32Array, frequency: number, startMs: number, endMs: number): number {
  const start = Math.floor((startMs / 1000) * RATE);
  const end = Math.floor((endMs / 1000) * RATE);
  let real = 0;
  let imaginary = 0;
  let count = 0;
  const span = Math.max(1, end - start);
  for (let frame = start; frame < end; frame += 1) {
    const sample = pcm[frame * 2]!;
    // Hann window: a rectangular window leaks the strong bed tones into the
    // vocal-frequency bin and would make exclusion look like leakage.
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (frame - start)) / span);
    const phase = (2 * Math.PI * frequency * frame) / RATE;
    real += sample * window * Math.cos(phase);
    imaginary += sample * window * Math.sin(phase);
    count += 1;
  }
  return Math.hypot(real, imaginary) / Math.max(1, count);
}

/** A measured-or-unavailable musical evidence leaf, as the route serialises it. */
interface AcceptanceEvidenceValue {
  status: "measured" | "unavailable";
  value?: Array<{ label: string; startMs: number; endMs: number }>;
  /** `summarizeEvidencePacket` flattens provenance onto the leaf. */
  analysisEngine?: string;
  analysisEngineVersion?: string;
  persistence?: string;
  subject?: string;
  reason?: string;
}

/** The parts of a mashup plan this acceptance reads. */
interface MashupPlanShape {
  durationMs: number;
  masterBpm: number;
  vocalsStretchRatio: number;
  vocalsPitchSemitones: number;
  keyRelationship: "same" | "fifth" | "relative" | "other" | "unknown";
  segments: Array<{
    mashupStartMs: number;
    mashupEndMs: number;
    vocalsFromMs: number;
    vocalsToMs: number;
  }>;
  warnings: string[];
}

/**
 * The strongest tone in a band, to the nearest Hz.
 *
 * The acceptance needs to answer "is the donor vocal present, and at what
 * pitch?" — not "is there energy at a frequency I already assumed". Assuming
 * the frequency is how an export missing the vocal entirely can look like a
 * pass: the assertion probes an empty bin and the number is small but the
 * conclusion is unearned. This scans the band so the measured pitch is
 * reported, and a key shift shows up as a number rather than a mismatch to
 * explain away.
 */
function dominantFrequencyInBand(
  pcm: Float32Array,
  lowHz: number,
  highHz: number,
  startMs: number,
  endMs: number,
): { hz: number; energy: number } {
  let best = { hz: 0, energy: -1 };
  for (let hz = lowHz; hz <= highHz; hz += 1) {
    const energy = energyAt(pcm, hz, startMs, endMs);
    if (energy > best.energy) best = { hz, energy };
  }
  return best;
}

/** Semitones between two frequencies, for checking a key-sync contract. */
function semitonesBetween(fromHz: number, toHz: number): number {
  return 12 * Math.log2(toHz / fromHz);
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const hasRealMashupFixture = Boolean(process.env.WAVEYARD_MASHUP_REAL_FIXTURE_MANIFEST?.trim());
test(
  hasRealMashupFixture
    ? "Waveyard real-song mashup persists, reopens, edits, restores, and exports"
    : "Waveyard synthetic routes, paired-grid Studio timing maps, and Arena handoff regressions",
  async (t) => {
  const accTrace = (step: string) => console.error(`ACCEPTANCE_PROGRESS ${step}`);
  accTrace("test:start");
  assert.equal(realRecordingKey("0_another_one_bites_the_dust_1793860743093.mp3"), "another-one-bites-the-dust");
  assert.equal(realRecordingKey("September.mp3"), "september");
  if (!postgresBinaries.initdb || !postgresBinaries.postgres || !postgresBinaries.pgCtl) {
    accTrace("test:skip-no-postgres");
    t.skip("PostgreSQL binaries are unavailable");
    return;
  }

  const fixtureRoot = await mkdtemp(path.join(tmpdir(), "waveyard-mashup-route-test-"));
  const dataDir = path.join(fixtureRoot, "data", "postgres");
  const databaseName = "arena_mashup_route_test";
  const databasePassword = "mashup-route-test-password";
  const port = await freePort();
  let postgresProcess: ReturnType<typeof spawn> | undefined;
  // Hoisted so `finally` can address the cluster it started. They were scoped
  // inside `try`, which left teardown unable to inspect or reach the server.
  let postgresPort: number | undefined;
  let postgresPassword: string | undefined;
  let postgresDatabase: string | undefined;
  let dbModule: typeof import("@workspace/db") | undefined;
  let routeModule: typeof import("./route") | undefined;
  let realVocalAnalysisId: string | null = null;
  let realGrooveTimingSummary: string | null = null;
  let realPersistedBassAttackCount: number | null = null;
  let realBassDecodedProof:{decodedDurationMs:number;catalogDurationMs:number;expectedStemDurationMs:number;attackCount:number;tailAttackCount:number;latestAttackMs:number}|null=null;
  let realSectionPassageEvidence: {
    vocals: { status: string; sectionCount: number; fingerprintCount: number };
    bed: { status: string; sectionCount: number; fingerprintCount: number };
  } | null = null;
  let realSectionsBySourceChecksum: Record<string, Array<{
    startMs: number;
    endMs: number;
    label: string;
    labelConfidence: number;
    structuralConfidence: number;
    analysisEngine: string;
    analysisEngineVersion: string;
    sourceChecksumSha256: string;
  }>> = {};
  let realPitchContinuityRuns: Array<{
    startMs: number;
    endMs: number;
    confidence: number;
  }> = [];
  let realVocalVoicingEvidence: {
    count: number;
    firstVoicedRun: { startMs: number; endMs: number; confidence: number };
    lastVoicedRun: { startMs: number; endMs: number; confidence: number };
    activityIntervalCount: number;
    analysisEngine: string;
    analysisEngineVersion: string;
  } | null = null;

  try {
    await mkdir(dataDir, { recursive: true });
    const passwordFile = path.join(fixtureRoot, ".postgres-password");
    await writeFile(passwordFile, databasePassword, { mode: 0o600 });
    const init = spawnSync(postgresBinaries.initdb, [
      "-D", dataDir, "-U", "arena", "--pwfile", passwordFile, "-E", "UTF8", "--locale", "C", "-A", "scram-sha-256",
    ], { encoding: "utf8", timeout: 120_000 });
    await rm(passwordFile, { force: true });
    accTrace("setup:initdb-ok");
    if (init.status !== 0) throw new Error(`initdb failed (${init.status}): ${(init.stdout ?? "") + (init.stderr ?? "")}`.slice(0, 2000));

    postgresProcess = spawn(postgresBinaries.postgres, [
      "-D", dataDir, "-p", String(port), "-h", "127.0.0.1", "-F", "-c", "unix_socket_directories=",
    ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let postgresOutput = "";
    postgresProcess.stderr?.on("data", (chunk: Buffer) => {
      postgresOutput = (postgresOutput + chunk.toString()).slice(-4000);
    });

    postgresPort = port;
    postgresPassword = databasePassword;
    postgresDatabase = databaseName;
    const adminUrl = `postgres://arena:${databasePassword}@127.0.0.1:${port}/postgres`;
    const deadline = Date.now() + 30_000;
    let databaseCreated = false;
    let lastConnectionError: unknown;
    while (Date.now() < deadline && !databaseCreated) {
      const client = new Client({ connectionString: adminUrl });
      try {
        await client.connect();
        await client.query(`CREATE DATABASE ${databaseName}`);
        databaseCreated = true;
      } catch (error) {
        lastConnectionError = error;
        await client.end().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 150));
      } finally {
        if (databaseCreated) await client.end();
      }
    }
    accTrace("setup:database-created");
    if (!databaseCreated) throw new Error(`PostgreSQL did not become ready: ${String(lastConnectionError)} ${postgresOutput}`);

    const client = new Client({ connectionString: `postgres://arena:${databasePassword}@127.0.0.1:${port}/${databaseName}` });
    await client.connect();
    const { migrate } = await import("../../../../../../../../desktop/database.mjs");
    await migrate(client, path.join(root, "lib/arena/desktop-migrations"));
    await client.end();

    // Tag every connection the shared pool opens, so teardown can tell a pool
    // client from anything else. Without this, "one idle backend survives
    // pool.end()" is unattributable: it could be an unreleased pool client or a
    // connection the pool never owned.
    process.env.DATABASE_URL = `postgres://arena:${databasePassword}@127.0.0.1:${port}/${databaseName}?application_name=suite-pool`;
    process.env.WAVEYARD_STORAGE_DIR = path.join(fixtureRoot, "waveyard", "storage");
    process.env.NODE_ENV = "test";

    accTrace("setup:migrated");
    routeModule = await import("./route");
    const handoffRoute = await import("../arena-handoff/route");
    const projectArtifactsRoute = await import("../../../../projects/[id]/artifacts/route");
    const arenaProjectRoute = await import("../../../../projects/[id]/route");
    dbModule = await import("@workspace/db");
    const schema = await import("@workspace/db/waveyardSchema");
    const { LOCAL_OWNER_ID, artifacts: arenaArtifacts, projects: arenaProjects, roomHandoffs } = await import("@workspace/db/schema");
    const { getStorage } = await import("@workspace/arena/lib/waveyard/storage");
    const storage = getStorage();
    const realFixtureManifestPath = process.env.WAVEYARD_MASHUP_REAL_FIXTURE_MANIFEST?.trim();
    const realFixture = realFixtureManifestPath
      ? JSON.parse(await readFile(realFixturePath(realFixtureManifestPath), "utf8")) as RealMashupFixtureManifest
      : null;
    const analysisReference = realFixture
      ? JSON.parse(await readFile(realFixturePath(realFixture.analysisReportPath), "utf8")) as {
        tracks?: Array<{
          filename: string;
          sourceChecksumSha256: string;
          analysisEngine: string;
          analysisEngineVersion: string;
          analyzedDurationSeconds: number;
          bpm: number | null;
          bpmConfidence: number | null;
          musicalKey: string | null;
          keyConfidence: number | null;
        }>;
      }
      : null;

    accTrace("setup:routes-imported");
    const [project] = await dbModule.db.insert(schema.projects).values({
      ownerId: LOCAL_OWNER_ID,
      title: "Mashup route fixture",
      kind: "studio",
    }).returning({ id: schema.projects.id });
    assert.ok(project);

    accTrace("setup:project-created");
    const invalidHandoff = await handoffRoute.POST(
      new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "handoff", summary: "   " }) }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(invalidHandoff.status, 400);
    assert.equal((await dbModule.db.select().from(arenaProjects)).length, 0, "invalid handoff must not create a Core project");
    assert.equal((await dbModule.db.select().from(roomHandoffs)).length, 0, "invalid handoff must not create a project link");

    const linkRequest = () => new Request("http://localhost", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "link" }),
    });
    const concurrentLinks = await Promise.all([
      handoffRoute.POST(linkRequest(), { params: Promise.resolve({ id: project.id }) }),
      handoffRoute.POST(linkRequest(), { params: Promise.resolve({ id: project.id }) }),
    ]);
    assert.deepEqual(concurrentLinks.map((response) => response.status).sort(), [200, 201]);
    assert.equal((await dbModule.db.select().from(arenaProjects)).length, 1, "concurrent attachment must create one Core project");
    assert.equal((await dbModule.db.select().from(roomHandoffs)).filter((row) => row.kind === "room-project").length, 1);

    await dbModule.pool.query(`
      create function fail_waveyard_artifact_handoff() returns trigger language plpgsql as $$
      begin
        if new.kind = 'artifact' then raise exception 'forced handoff insert failure'; end if;
        return new;
      end $$;
      create trigger fail_waveyard_artifact_handoff before insert on arena_room_handoffs
      for each row execute function fail_waveyard_artifact_handoff();
    `);
    await assert.rejects(
      handoffRoute.POST(
        new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "handoff", summary: "A valid handoff summary" }) }),
        { params: Promise.resolve({ id: project.id }) },
      ),
      (error: Error & { cause?: Error }) => error.cause?.message.includes("forced handoff insert failure") === true,
    );
    assert.equal((await dbModule.db.select().from(arenaArtifacts)).length, 0, "artifact must roll back when handoff row insertion fails");
    await dbModule.pool.query("drop trigger fail_waveyard_artifact_handoff on arena_room_handoffs; drop function fail_waveyard_artifact_handoff();");

    const successfulHandoff = await handoffRoute.POST(
      new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "handoff", title: "Takeaway", summary: "Use the chorus arrangement in Studio." }) }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(successfulHandoff.status, 201);
    const persistedArtifact = await dbModule.db.select().from(arenaArtifacts);
    const persistedHandoff = (await dbModule.db.select().from(roomHandoffs)).find((row) => row.kind === "artifact");
    assert.equal(persistedArtifact.length, 1);
    assert.equal(persistedHandoff?.sourceId, persistedArtifact[0]?.id);
    const artifactReader = await projectArtifactsRoute.GET(
      new Request(`http://localhost/api/projects/${(await dbModule.db.select().from(arenaProjects))[0]!.id}/artifacts`, { headers: { host: "localhost" } }),
      { params: Promise.resolve({ id: (await dbModule.db.select().from(arenaProjects))[0]!.id }) },
    );
    assert.equal(artifactReader.status, 200);
    assert.equal((await artifactReader.json() as { artifacts: Array<{ id: string; kind: string; sourceType: string }> }).artifacts[0]?.id, persistedArtifact[0]?.id);
    const coreProject = (await dbModule.db.select().from(arenaProjects))[0]!;
    const projectWorkspace = await arenaProjectRoute.GET(new Request(`http://localhost/projects/${coreProject.id}`), { params: Promise.resolve({ id: coreProject.id }) });
    const workspaceBody = await projectWorkspace.json() as { artifacts: Array<{ id: string; kind: string; sourceType: string }> };
    assert.equal(workspaceBody.artifacts[0]?.id, persistedArtifact[0]?.id, "Core project page reader must expose the Waveyard artifact");
    assert.equal(workspaceBody.artifacts[0]?.kind, "room-handoff");
    assert.equal(workspaceBody.artifacts[0]?.sourceType, "waveyard");

    const vocalsFilename = realFixture?.vocals.filename ?? "vocals-original.wav";
    const bedFilename = realFixture?.bed.filename ?? "bed-original.wav";
    const vocalsAudio = sourceAudioMetadata(vocalsFilename);
    const bedAudio = sourceAudioMetadata(bedFilename);
    const vocalsDurationSeconds = realFixture
      ? Math.max(1, Math.round(realFixture.vocals.durationSeconds))
      : VOCAL_SECONDS;
    const bedDurationSeconds = realFixture
      ? Math.max(1, Math.round(realFixture.bed.durationSeconds))
      : BED_SECONDS;
    const vocalsOriginal = realFixture
      ? new Uint8Array(await readFile(realFixturePath(realFixture.vocals.path)))
      : encodeWav16(tone([1000], VOCAL_SECONDS, 0.2), RATE);
    // The generated fixture's bed vocal is deliberately loud. For real inputs,
    // the original is the user-provided compressed source file.
    const bedOriginal = realFixture
      ? new Uint8Array(await readFile(realFixturePath(realFixture.bed.path)))
      : encodeWav16(
        mixTones([[110, 0.1], [220, 0.1], [330, 0.1], [1500, 0.4]], BED_SECONDS),
        RATE,
      );
    const vocalsOriginalPath = path.join(fixtureRoot, `vocals-original${vocalsAudio.extension}`);
    const bedOriginalPath = path.join(fixtureRoot, `bed-original${bedAudio.extension}`);
    const vocalsStorageKey = `mashup-fixture/vocals-original${vocalsAudio.extension}`;
    const bedStorageKey = `mashup-fixture/bed-original${bedAudio.extension}`;
    await writeFile(vocalsOriginalPath, vocalsOriginal);
    await writeFile(bedOriginalPath, bedOriginal);

    const [vocalsSource] = await dbModule.db.insert(schema.sourceAssets).values({
      projectId: project.id,
      originalFilename: vocalsFilename,
      mimeType: vocalsAudio.mimeType,
      storageKey: vocalsStorageKey,
      checksumSha256: sha256(vocalsOriginal),
      durationSeconds: vocalsDurationSeconds,
      sampleRate: RATE,
      channels: 2,
      codec: vocalsAudio.codec,
      fileSizeBytes: vocalsOriginal.length,
    }).returning({ id: schema.sourceAssets.id });
    const [bedSource] = await dbModule.db.insert(schema.sourceAssets).values({
      projectId: project.id,
      originalFilename: bedFilename,
      mimeType: bedAudio.mimeType,
      storageKey: bedStorageKey,
      checksumSha256: sha256(bedOriginal),
      durationSeconds: bedDurationSeconds,
      sampleRate: RATE,
      channels: 2,
      codec: bedAudio.codec,
      fileSizeBytes: bedOriginal.length,
    }).returning({ id: schema.sourceAssets.id });
    assert.ok(vocalsSource && bedSource);

    await storage.putFile(vocalsStorageKey, vocalsOriginalPath);
    await storage.putFile(bedStorageKey, bedOriginalPath);

    const [vocalsJob] = await dbModule.db.insert(schema.processingJobs).values({
      projectId: project.id,
      sourceAssetId: vocalsSource.id,
      type: "separation",
      status: "complete",
      stage: "complete",
      attempts: 1,
      idempotencyKey: `mashup-vocals-${randomUUID()}`,
      model: realFixture?.vocals.separation.recipeModel ?? "test",
      metadata: JSON.stringify({ sourceChecksumSha256: sha256(vocalsOriginal) }),
      requestedDevice: "cpu",
      resolvedDevice: realFixture ? "cpu" : null,
      completedAt: new Date(),
    }).returning({ id: schema.processingJobs.id });
    const [bedJob] = await dbModule.db.insert(schema.processingJobs).values({
      projectId: project.id,
      sourceAssetId: bedSource.id,
      type: "separation",
      status: "complete",
      stage: "complete",
      attempts: 1,
      idempotencyKey: `mashup-bed-${randomUUID()}`,
      model: realFixture?.bed.separation.recipeModel ?? "test",
      metadata: JSON.stringify({ sourceChecksumSha256: sha256(bedOriginal) }),
      requestedDevice: "cpu",
      resolvedDevice: realFixture ? "cpu" : null,
      completedAt: new Date(),
    }).returning({ id: schema.processingJobs.id });
    assert.ok(vocalsJob && bedJob);

    const readRealStem = async (source: RealMashupSourceFixture, type: FixtureStemType) =>
      new Uint8Array(await readFile(realFixturePath(source.stems[type])));
    const vocalsStemWav = realFixture
      ? await readRealStem(realFixture.vocals, "vocals")
      : encodeWav16(tone([1000], VOCAL_SECONDS, 0.2), RATE);
    const vocalsStemPath = path.join(fixtureRoot, "vocals-stem.wav");
    await writeFile(vocalsStemPath, vocalsStemWav);
    await storage.putFile("mashup-fixture/vocals-stem.wav", vocalsStemPath);
    const decodedVocalStem = decodeWav16(vocalsStemWav);
    assert.ok(decodedVocalStem, "the donor vocal stem must be a decodable WAV");
    assert.equal(decodedVocalStem.sampleRate, RATE);
    assert.equal(decodedVocalStem.channels, 2);
    assert.ok(Math.abs(decodedVocalStem.frames / RATE - vocalsDurationSeconds) < 1.1,
      "the donor vocal stem must cover the full source duration");
    const [vocalsStemRow] = await dbModule.db.insert(schema.stemAssets).values({
      projectId: project.id,
      sourceAssetId: vocalsSource.id,
      separationJobId: vocalsJob.id,
      stemType: "vocals",
      engine: realFixture?.vocals.separation.engine ?? "demucs",
      model: realFixture?.vocals.separation.models.vocals.id ?? "test",
      modelVersion: realFixture?.vocals.separation.models.vocals.sha256 ?? "test",
      storageKey: "mashup-fixture/vocals-stem.wav",
      checksumSha256: sha256(vocalsStemWav),
      durationSeconds: vocalsDurationSeconds,
      sampleRate: RATE,
      channels: 2,
      codec: "wav",
      format: "wav",
      fileSizeBytes: vocalsStemWav.length,
    }).returning({ id: schema.stemAssets.id });
    assert.ok(vocalsStemRow);

    if (realFixture) {
      const donorDrumsWav = await readRealStem(realFixture.vocals, "drums");
      const donorDrumsPath = path.join(fixtureRoot, "donor-drums-stem.wav");
      await writeFile(donorDrumsPath, donorDrumsWav);
      await storage.putFile("mashup-fixture/donor-drums-stem.wav", donorDrumsPath);
      const decodedDonorDrums = decodeWav16(donorDrumsWav);
      assert.ok(decodedDonorDrums, "the donor's real separated drum stem must be decodable");
      assert.equal(decodedDonorDrums.sampleRate, RATE);
      assert.equal(decodedDonorDrums.channels, 2);
      assert.ok(Math.abs(decodedDonorDrums.frames / RATE - vocalsDurationSeconds) < 1.1,
        "the donor drum timing evidence must cover the source timeline");
      await dbModule.db.insert(schema.stemAssets).values({
        projectId: project.id,
        sourceAssetId: vocalsSource.id,
        separationJobId: vocalsJob.id,
        stemType: "drums",
        engine: realFixture.vocals.separation.engine,
        model: realFixture.vocals.separation.models.drums.id,
        modelVersion: realFixture.vocals.separation.models.drums.sha256,
        storageKey: "mashup-fixture/donor-drums-stem.wav",
        checksumSha256: sha256(donorDrumsWav),
        durationSeconds: vocalsDurationSeconds,
        sampleRate: RATE,
        channels: 2,
        codec: "wav",
        format: "wav",
        fileSizeBytes: donorDrumsWav.length,
      });
    }

    // Full native audition requires the complete donor bank, even when only
    // its vocal is selected. The older supervised phrase fixture remains
    // exactly as it was.
    if (realFixture?.acceptanceProfile === "full-length-cc0") {
      for (const role of ["bass", "other"] as const) {
        const wav=await readRealStem(realFixture.vocals,role);
        const decoded=decodeWav16(wav);
        assert.ok(decoded && decoded.sampleRate===RATE && decoded.channels===2);
        assert.equal(decoded.frames,decodedVocalStem.frames);
        const local=path.join(fixtureRoot,`donor-${role}-stem.wav`);
        const storageKey=`mashup-fixture/donor-${role}-stem.wav`;
        await writeFile(local,wav);
        await storage.putFile(storageKey,local);
        await dbModule.db.insert(schema.stemAssets).values({
          projectId:project.id,sourceAssetId:vocalsSource.id,separationJobId:vocalsJob.id,
          stemType:role,engine:realFixture.vocals.separation.engine,
          model:realFixture.vocals.separation.models[role].id,
          modelVersion:realFixture.vocals.separation.models[role].sha256,storageKey,
          checksumSha256:sha256(wav),durationSeconds:vocalsDurationSeconds,
          sampleRate:RATE,channels:2,codec:"wav",format:"wav",fileSizeBytes:wav.length,
        });
      }
    }

    if (realFixture && vocalsStemRow) {
      const [{
        decodeMonoPcm,
        detectVocalPitchFrames,
        detectVocalActivityIntervals,
        ANALYSIS_PCM_RATE,
      }, vocalTypes] = await Promise.all([
        import("@workspace/arena/lib/waveyard/worker-local/analysis-engine"),
        import("@workspace/arena/lib/waveyard/types/vocal-analysis"),
      ]);
      const analysisPcm = await decodeMonoPcm(vocalsStemPath);
      const pitchFrames = vocalTypes.normaliseVocalPitchFrames(
        detectVocalPitchFrames(analysisPcm), Math.floor(analysisPcm.length * 1000 / ANALYSIS_PCM_RATE),
      );
      assert.ok(pitchFrames, "real separated vocals must yield valid pitch observations");
      const activityIntervals = detectVocalActivityIntervals(analysisPcm, pitchFrames);
      assert.ok(activityIntervals.length > 0,
        "real isolated-vocal PCM must produce coarse activity intervals independently of lyric labels");
      const phrases = vocalTypes.segmentVocalPhrases(pitchFrames)
        .filter((phrase) => phrase.endMs > phrase.startMs && phrase.confidence >= 0.5);
      assert.ok(phrases.length > 0, "real separated vocals must yield at least one confidence-qualified voiced phrase");
      realPitchContinuityRuns = phrases.map(({ startMs, endMs, confidence }) => ({
        startMs,
        endMs,
        confidence,
      }));
      realVocalVoicingEvidence = {
        count: phrases.length,
        firstVoicedRun: phrases[0],
        lastVoicedRun: phrases[phrases.length - 1],
        activityIntervalCount: activityIntervals.length,
        analysisEngine: vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE,
        analysisEngineVersion: vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
      };
      const [vocalAnalysis] = await dbModule.db.insert(schema.vocalAnalyses).values({
        projectId: project.id,
        sourceAssetId: vocalsSource.id,
        stemAssetId: vocalsStemRow.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: vocalTypes.vocalAnalysisIdempotencyKey(
          vocalsStemRow.id,
          vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE,
          vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        ),
        analysisEngine: vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE,
        analysisEngineVersion: vocalTypes.LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(vocalsOriginal),
        stemChecksumSha256: sha256(vocalsStemWav),
        startedAt: new Date(),
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning({ id: schema.vocalAnalyses.id });
      assert.ok(vocalAnalysis);
      realVocalAnalysisId = vocalAnalysis.id;
      // Exercise the same persisted observations as the production vocal worker,
      // not just its phrase summary. Otherwise harmonic ranking is never used.
      for (let offset = 0; offset < pitchFrames.length; offset += 500) {
        await dbModule.db.insert(schema.vocalPitchFrames).values(
          pitchFrames.slice(offset, offset + 500).map((frame, index) => ({
            vocalAnalysisId: vocalAnalysis.id, frameIndex: offset + index, ...frame,
          })),
        );
      }
      await dbModule.db.insert(schema.vocalPhrases).values(phrases.map((phrase, phraseIndex) => ({
        vocalAnalysisId: vocalAnalysis.id,
        phraseIndex,
        startMs: phrase.startMs,
        endMs: phrase.endMs,
        confidence: phrase.confidence,
      })));
      await dbModule.db.insert(schema.vocalActivityIntervals).values(activityIntervals.map((interval, intervalIndex) => ({
        vocalAnalysisId: vocalAnalysis.id,
        intervalIndex,
        startMs: interval.startMs,
        endMs: interval.endMs,
        confidence: interval.confidence,
      })));
    } else if (vocalsStemRow) {
      const [vocalAnalysis] = await dbModule.db.insert(schema.vocalAnalyses).values({
        projectId: project.id,
        sourceAssetId: vocalsSource.id,
        stemAssetId: vocalsStemRow.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: vocalAnalysisIdempotencyKey(
          vocalsStemRow.id,
          LOCAL_VOCAL_ANALYSIS_ENGINE,
          LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        ),
        analysisEngine: LOCAL_VOCAL_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(vocalsOriginal),
        stemChecksumSha256: sha256(vocalsStemWav),
        startedAt: new Date(),
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning({ id: schema.vocalAnalyses.id });
      assert.ok(vocalAnalysis);
      await dbModule.db.insert(schema.vocalPhrases).values([
        { vocalAnalysisId: vocalAnalysis.id, phraseIndex: 0, startMs: 0, endMs: 250, confidence: 0.9 },
        { vocalAnalysisId: vocalAnalysis.id, phraseIndex: 1, startMs: 500, endMs: 750, confidence: 0.9 },
        { vocalAnalysisId: vocalAnalysis.id, phraseIndex: 2, startMs: 1_000, endMs: 1_250, confidence: 0.9 },
      ]);
    }

    const bedStemFixtures: Array<{ stemType: FixtureStemType; wav: Uint8Array }> = realFixture
      ? await Promise.all((["drums", "bass", "other", "vocals"] as const).map(async (stemType) => ({
        stemType,
        wav: await readRealStem(realFixture.bed, stemType),
      })))
      : ([
        ["drums", 110], ["bass", 220], ["other", 330], ["vocals", 1500],
      ] as const).map(([stemType, frequency]) => ({
        stemType,
        wav: encodeWav16(
          tone([frequency], BED_SECONDS, stemType === "vocals" ? 0.4 : 0.1),
          RATE,
        ),
      }));
    for (const { stemType, wav } of bedStemFixtures) {
      const storageKey = `mashup-fixture/bed-${stemType}.wav`;
      const filePath = path.join(fixtureRoot, `bed-${stemType}.wav`);
      await writeFile(filePath, wav);
      await storage.putFile(storageKey, filePath);
      const decodedStem = decodeWav16(wav);
      assert.ok(decodedStem, `${stemType} must be a decodable WAV`);
      assert.equal(decodedStem.sampleRate, RATE, `${stemType} must retain 44.1 kHz`);
      assert.equal(decodedStem.channels, 2, `${stemType} must remain stereo`);
      assert.ok(Math.abs(decodedStem.frames / RATE - bedDurationSeconds) < 1.1,
        `${stemType} must cover the full source duration`);
        await dbModule.db.insert(schema.stemAssets).values({
        projectId: project.id,
        sourceAssetId: bedSource.id,
        separationJobId: bedJob.id,
        stemType,
        engine: realFixture?.bed.separation.engine ?? "demucs",
        model: realFixture?.bed.separation.models[stemType].id ?? "test",
        modelVersion: realFixture?.bed.separation.models[stemType].sha256 ?? "test",
        storageKey,
        checksumSha256: sha256(wav),
        durationSeconds: bedDurationSeconds,
        sampleRate: RATE,
        channels: 2,
        codec: "wav",
        format: "wav",
        fileSizeBytes: wav.length,
      });
    }
    if (realFixture) {
      // The production separation flow queues local vocal analysis for every
      // published vocal stem, then refreshes source sections when those
      // timestamps complete. Mirror that dependency for the Queen bed too;
      // otherwise this acceptance would ask the form classifier to infer
      // repeated vocal roles without the vocal timing evidence it consumes.
      const [bedVocalStem] = await dbModule.db.select().from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, bedSource.id),
        eq(schema.stemAssets.stemType, "vocals"),
      ));
      assert.ok(bedVocalStem);
      const [vocalAnalysisJob] = await dbModule.db.insert(schema.vocalAnalyses).values({
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: bedVocalStem.id,
        status: "queued",
        stage: "queued",
        attempts: 0,
        idempotencyKey: vocalAnalysisIdempotencyKey(
          bedVocalStem.id,
          LOCAL_VOCAL_ANALYSIS_ENGINE,
          LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        ),
        analysisEngine: LOCAL_VOCAL_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(bedOriginal),
        stemChecksumSha256: bedVocalStem.checksumSha256,
      }).returning();
      assert.ok(vocalAnalysisJob);
      const { handleVocalAnalysisJob } = await import("@workspace/arena/lib/waveyard/worker-local/stem-analysis");
      await handleVocalAnalysisJob({
        vocalAnalysisId: vocalAnalysisJob.id,
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: bedVocalStem.id,
        analysisEngine: LOCAL_VOCAL_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
      }, { db: dbModule.db, storage });
      const [completedBedVocalAnalysis] = await dbModule.db.select().from(schema.vocalAnalyses)
        .where(eq(schema.vocalAnalyses.id, vocalAnalysisJob.id));
      assert.equal(completedBedVocalAnalysis?.status, "complete",
        "the bed's isolated vocal evidence must finish before semantic sections are evaluated");
    }

    if (!realFixture) {
      for (const [source, checksum] of [
        [vocalsSource, sha256(vocalsOriginal)],
        [bedSource, sha256(bedOriginal)],
      ] as const) {
        await dbModule.db.insert(schema.sourceAnalyses).values({
          projectId: project.id,
          sourceAssetId: source.id,
          status: "complete",
          stage: "complete",
          attempts: 1,
          idempotencyKey: `mashup-analysis-${randomUUID()}`,
          analysisEngine: "test",
          analysisEngineVersion: "test",
          sourceChecksumSha256: checksum,
          bpm: 120,
          bpmConfidence: 0.9,
          musicalKey: "C major",
          keyConfidence: 0.9,
          beatGrid: JSON.stringify(Array.from(
            { length: source.id === bedSource.id ? 8 : 4 },
            (_, index) => index * 500,
          )),
          beatConfidence: 0.9,
          completedAt: new Date(),
        });
      }
    }

    if (!realFixture) {
      const [drumStem] = await dbModule.db.select({
        id: schema.stemAssets.id,
        checksumSha256: schema.stemAssets.checksumSha256,
      }).from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, bedSource.id),
        eq(schema.stemAssets.stemType, "drums"),
      ));
      assert.ok(drumStem);
      const [drumAnalysis] = await dbModule.db.insert(schema.drumAnalyses).values({
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: drumStem.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: drumAnalysisIdempotencyKey(
          drumStem.id,
          LOCAL_DRUM_ANALYSIS_ENGINE,
          LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
        ),
        analysisEngine: LOCAL_DRUM_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(bedOriginal),
        stemChecksumSha256: drumStem.checksumSha256,
        startedAt: new Date(),
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning({ id: schema.drumAnalyses.id });
      assert.ok(drumAnalysis);
      await dbModule.db.insert(schema.drumEvents).values([2_500, 3_000, 3_500].map((timestampMs, eventIndex) => ({
        drumAnalysisId: drumAnalysis.id,
        eventIndex,
        timestampMs,
        strength: 0.9,
        confidence: 0.95,
        rhythmicClass: null,
        nearestBeatIndex: timestampMs / 500,
        beatOffsetMs: 0,
      })));
      const [bassStem] = await dbModule.db.select({
        id: schema.stemAssets.id,
        checksumSha256: schema.stemAssets.checksumSha256,
      }).from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, bedSource.id),
        eq(schema.stemAssets.stemType, "bass"),
      ));
      assert.ok(bassStem);
      const [bassAnalysis] = await dbModule.db.insert(schema.bassAnalyses).values({
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: bassStem.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: bassAnalysisIdempotencyKey(bassStem.id),
        analysisEngine: LOCAL_BASS_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(bedOriginal),
        stemChecksumSha256: bassStem.checksumSha256,
        startedAt: new Date(),
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning({ id: schema.bassAnalyses.id });
      assert.ok(bassAnalysis);
      await dbModule.db.insert(schema.bassEvents).values([2_500, 3_000, 3_500].map((timestampMs, eventIndex) => ({
        bassAnalysisId: bassAnalysis.id,
        eventIndex,
        timestampMs,
        strength: 0.85,
        confidence: 0.9,
        nearestBeatIndex: timestampMs / 500,
        beatOffsetMs: 0,
      })));
    } else if (realFixture) {
      const [bassStem] = await dbModule.db.select().from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, bedSource.id),
        eq(schema.stemAssets.stemType, "bass"),
      ));
      assert.ok(bassStem, "the real separation fixture must include its bass stem");
      const [bassAnalysis] = await dbModule.db.insert(schema.bassAnalyses).values({
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: bassStem.id,
        idempotencyKey: bassAnalysisIdempotencyKey(bassStem.id),
        analysisEngine: LOCAL_BASS_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: sha256(bedOriginal),
        stemChecksumSha256: bassStem.checksumSha256,
      }).returning();
      assert.ok(bassAnalysis);
      const { handleBassAnalysisJob } = await import("@workspace/arena/lib/waveyard/worker-local/stem-analysis");
      await handleBassAnalysisJob({
        bassAnalysisId: bassAnalysis.id,
        projectId: project.id,
        sourceAssetId: bedSource.id,
        stemAssetId: bassStem.id,
        analysisEngine: LOCAL_BASS_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
      }, { db: dbModule.db, storage });
      const persistedBass = await dbModule.db.select().from(schema.bassEvents)
        .where(eq(schema.bassEvents.bassAnalysisId, bassAnalysis.id));
      realPersistedBassAttackCount = persistedBass.length;
      assert.ok(persistedBass.length > 0, "the full-length real separated bass stem must yield persisted low-band attack events");
      const [completedBass]=await dbModule.db.select().from(schema.bassAnalyses)
        .where(eq(schema.bassAnalyses.id,bassAnalysis.id));
      assert.equal(completedBass?.status,"complete");
      assert.ok(typeof completedBass?.decodedDurationMs==="number");
      const bassFixture=bedStemFixtures.find(stem=>stem.stemType==="bass");
      const exactBass=bassFixture&&decodeWav16(bassFixture.wav);
      assert.ok(exactBass);
      const expectedStemDurationMs=Math.round(exactBass.frames/exactBass.sampleRate*1000);
      assert.ok(Math.abs(completedBass.decodedDurationMs-expectedStemDurationMs)<=1,"persisted bass bounds follow the actual separated WAV");
      assert.ok(persistedBass.every(e=>e.timestampMs<=completedBass.decodedDurationMs!),"no event extends beyond the measured stem");
      realBassDecodedProof={decodedDurationMs:completedBass.decodedDurationMs,catalogDurationMs:bedDurationSeconds*1000,
        expectedStemDurationMs,attackCount:persistedBass.length,tailAttackCount:persistedBass.filter(e=>e.timestampMs>bedDurationSeconds*1000).length,
        latestAttackMs:Math.max(...persistedBass.map(e=>e.timestampMs))};
      accTrace("real-bass-exact-duration:"+JSON.stringify(realBassDecodedProof));
    }

    const renderRequest = (
      alignmentStrategy?: "continuous" | "paired-grid" | "downbeat" | "phrase-aware",
      extra?: Record<string, unknown>,
    ) => new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "render",
        vocalsSourceId: vocalsSource.id,
        instrumentalSourceId: bedSource.id,
        ...(alignmentStrategy ? { alignmentStrategy } : {}),
        ...(extra ?? {}),
      }),
    });

    // Plan path reports the authoritative bed source before rendering.
    const planRequest = (alignmentStrategy?: "continuous" | "paired-grid" | "downbeat" | "phrase-aware") => new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "plan",
          vocalsSourceId: vocalsSource.id,
          instrumentalSourceId: bedSource.id,
          ...(alignmentStrategy ? { alignmentStrategy } : {}),
        }),
      });
    let planResponse = await routeModule.POST(
      planRequest(),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(planResponse.status, 200);
    let planBody = await planResponse.json() as {
      plan?: {
        masterBpm: number;
        vocalsStretchRatio: number;
        vocalsPitchSemitones: number;
        durationMs: number;
        warnings: string[];
        rationale: string[];
        segments: Array<{
          mashupStartMs: number;
          mashupEndMs: number;
          vocalsFromMs: number;
          vocalsToMs: number;
          crossfadeMs: number;
        }>;
        arrangement?: {
          selected: "continuous-overlay" | "coherent-overlay";
          unitsTotal: number;
          unitsPlaced: number;
          unitsSkipped: number;
          coherentUnitsPlaced: number;
          continuousUnitsPlaced: number;
          coherentScore: number;
          coherentEntryMs: number;
          overlayScore: number;
          pairedBeatPhaseFit: { score: number; matchedBeats: number; comparedBeats: number; meanErrorMs: number; toleranceMs: number } | null;
          baselineBeatPhaseFit: { score: number; matchedBeats: number; comparedBeats: number; meanErrorMs: number; toleranceMs: number } | null;
          evidence: { pairedBeatGrids: boolean };
          placements: Array<{ donorFromMs: number; donorToMs: number; bedStartMs: number }>;
          rationale: string[];
          warnings: string[];
        } | null;
        passageSearch?: {
          evaluatedDonorPassageCount: number;
          rankableDonorPassageCount: number;
          selectedDonorSectionId: string | null;
          selectedBedSectionId: string | null;
          evaluations: Array<{
            donorSectionId: string;
            vocalSourceSha256: string;
            donorStartMs: number;
            donorEndMs: number;
            status: string;
            selected: boolean;
            rankedBedCandidates?: Array<{
              rank: number;
              bedSourceSha256: string | null;
              bedSectionId: string;
              bedStartMs: number;
              bedEndMs: number;
              plannedEntryMs: number;
              relativeScore: number;
              selected: boolean;
            }>;
          }>;
        };
      };
      bed?: { source: string; warning: string };
      evidence?: {
        vocals: Record<string, {
          status: string;
          value?: unknown[];
          persistence?: string;
          subject?: string;
          stemAssetId?: string;
          stemType?: string;
          stemChecksumSha256?: string;
        }>;
        bed: Record<string, {
          status: string;
          value?: unknown[];
          persistence?: string;
          subject?: string;
          stemAssetId?: string;
          stemType?: string;
          stemChecksumSha256?: string;
        }>;
      };
    };
    if (realFixture) {
      const [{ handleStemHarmonyAnalysisJob }, harmonyTypes] = await Promise.all([
        import("@workspace/arena/lib/waveyard/worker-local/stem-analysis"),
        import("@workspace/arena/lib/waveyard/types/stem-harmony-analysis"),
      ]);
      const [otherStem] = await dbModule.db.select().from(schema.stemAssets).where(and(
        eq(schema.stemAssets.separationJobId, bedJob.id), eq(schema.stemAssets.stemType, "other"),
      ));
      assert.ok(otherStem);
      const [harmonyJob] = await dbModule.db.insert(schema.stemHarmonyAnalyses).values({
        projectId: project.id, sourceAssetId: bedSource.id, stemAssetId: otherStem.id,
        status: "queued", stage: "queued",
        idempotencyKey: harmonyTypes.stemHarmonyAnalysisIdempotencyKey(otherStem.id),
        sourceChecksumSha256: sha256(bedOriginal), stemChecksumSha256: otherStem.checksumSha256,
        analysisEngine: harmonyTypes.LOCAL_STEM_HARMONY_ANALYSIS_ENGINE,
        analysisEngineVersion: harmonyTypes.LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION,
      }).returning();
      assert.ok(harmonyJob);
      await handleStemHarmonyAnalysisJob({
        stemHarmonyAnalysisId: harmonyJob.id, projectId: project.id, sourceAssetId: bedSource.id,
        stemAssetId: otherStem.id, analysisEngine: harmonyJob.analysisEngine,
        analysisEngineVersion: harmonyJob.analysisEngineVersion,
      }, { db: dbModule.db, storage });
      assert.equal((await dbModule.db.select().from(schema.stemHarmonyAnalyses)
        .where(eq(schema.stemHarmonyAnalyses.id, harmonyJob.id)))[0]?.status, "complete");
      // The first plan decodes and persists full-track analysis. Run the
      // existing durable section worker on those exact original files, then
      // plan again so the production loader and planner consume the persisted
      // source-checksum-bound passage fingerprints.
      const [{ handleSectionAnalysisJob }, analysisTypes] = await Promise.all([
        import("@workspace/arena/lib/waveyard/worker-local/sections"),
        import("@workspace/arena/lib/waveyard/types/analysis-provenance"),
      ]);
      const sectionResults: Array<{ status: string; sectionCount: number; fingerprintCount: number }> = [];
      for (const sourceAssetId of [vocalsSource.id, bedSource.id]) {
        const [sourceAsset] = await dbModule.db.select().from(schema.sourceAssets)
          .where(and(eq(schema.sourceAssets.id, sourceAssetId), eq(schema.sourceAssets.projectId, project.id)));
        const [sourceAnalysis] = await dbModule.db.select().from(schema.sourceAnalyses)
          .where(and(
            eq(schema.sourceAnalyses.sourceAssetId, sourceAssetId),
            eq(schema.sourceAnalyses.projectId, project.id),
            eq(schema.sourceAnalyses.status, "complete"),
          ));
        assert.ok(sourceAsset && sourceAnalysis?.beatGrid,
          "the first production plan must persist a usable source beat grid before section analysis");
        const [sectionAnalysis] = await dbModule.db.insert(schema.sourceSectionAnalyses).values({
          projectId: project.id,
          sourceAssetId,
          sourceAnalysisId: sourceAnalysis.id,
          status: "queued",
          stage: "queued",
          attempts: 0,
          idempotencyKey: `real-stage3-sections-${sourceAssetId}`,
          analysisEngine: analysisTypes.DESKTOP_SECTION_ENGINE,
          analysisEngineVersion: analysisTypes.DESKTOP_SECTION_ENGINE_VERSION,
          sourceChecksumSha256: sourceAsset.checksumSha256,
        }).returning();
        assert.ok(sectionAnalysis);
        await handleSectionAnalysisJob({
          sourceSectionAnalysisId: sectionAnalysis.id,
          projectId: project.id,
          sourceAssetId,
          sourceAnalysisId: sourceAnalysis.id,
          analysisEngine: analysisTypes.DESKTOP_SECTION_ENGINE,
          analysisEngineVersion: analysisTypes.DESKTOP_SECTION_ENGINE_VERSION,
        });
        const [completed] = await dbModule.db.select().from(schema.sourceSectionAnalyses)
          .where(eq(schema.sourceSectionAnalyses.id, sectionAnalysis.id));
        const rows = await dbModule.db.select().from(schema.sourceSections)
          .where(and(
            eq(schema.sourceSections.projectId, project.id),
            eq(schema.sourceSections.sourceAssetId, sourceAssetId),
            eq(schema.sourceSections.sourceSectionAnalysisId, sectionAnalysis.id),
          ));
        assert.equal(completed?.status, "complete",
          "full-track real audio should produce current persisted section fingerprints for the acceptance pair");
        assert.ok(rows.length > 0, "the section worker must persist real source sections");
        if (sourceAssetId === bedSource.id
          && realRecordingKey(realFixture?.bed.filename ?? "") === "another-one-bites-the-dust") {
          assert.ok(rows.some(row => row.label === "verse") && rows.some(row => row.label === "chorus"),
            `the real ${realFixture?.bed.filename ?? "bed"} separated-vocal analysis must persist both inferred semantic roles; observed ${JSON.stringify(rows.map((row) => ({
              label: row.label,
              startMs: row.startMs,
              endMs: row.endMs,
              labelConfidence: row.labelConfidence,
              structuralConfidence: row.structuralConfidence,
            })))}`);
          assert.ok(rows.filter(row => ["verse", "chorus"].includes(row.label))
            .every(row => row.labelConfidence <= 0.7),
          "uncalibrated form hypotheses must not be published as high-confidence truth");
        }
        assert.ok(rows.every((row) => row.sourceChecksumSha256 === sourceAsset.checksumSha256),
          "every persisted section must remain bound to the original source checksum");
        realSectionsBySourceChecksum[sourceAsset.checksumSha256] = rows.map((row) => ({
          startMs: row.startMs,
          endMs: row.endMs,
          label: row.label,
          labelConfidence: row.labelConfidence,
          structuralConfidence: row.structuralConfidence,
          analysisEngine: row.analysisEngine,
          analysisEngineVersion: row.analysisEngineVersion,
          sourceChecksumSha256: row.sourceChecksumSha256,
        }));
        sectionResults.push({
          status: completed.status,
          sectionCount: rows.length,
          fingerprintCount: rows.filter((row) => row.passageFingerprint !== null).length,
        });
      }
      const profileReportPath = process.env.WAVEYARD_MASHUP_PROFILE_REPORT_PATH?.trim();
      if (profileReportPath) {
        const { loadSourceProfile } = await import("@workspace/arena/lib/waveyard/studio/mashup-sources");
        const vocalsProfile = await loadSourceProfile(project.id, vocalsSource.id, "vocals", dbModule.db, { separationJobId: vocalsJob.id });
        const bedProfile = await loadSourceProfile(project.id, bedSource.id, "instrumental", dbModule.db, { separationJobId: bedJob.id });
        assert.ok(vocalsProfile?.vocalPitchFrames?.length, "real pitch observations reach the planner profile");
        assert.ok(bedProfile?.harmonyEvents?.length, "real bed chord observations reach the planner profile");
        const output = realFixturePath(profileReportPath);
        await mkdir(path.dirname(output), { recursive: true });
        await writeFile(output, JSON.stringify({
          evidence: "real separated audio, existing production analyzers and persisted profile loader; not human ground truth",
          vocals: vocalsProfile, bed: bedProfile,
        }));
      }
      realSectionPassageEvidence = {
        vocals: sectionResults[0]!,
        bed: sectionResults[1]!,
      };
      planResponse = await routeModule.POST(planRequest(), { params: Promise.resolve({ id: project.id }) });
      assert.equal(planResponse.status, 200);
      planBody = await planResponse.json() as typeof planBody;
    }
    if(realFixture?.acceptanceProfile==="full-length-cc0") {
      // Run the actual full-length user workflow, not the previous
      // September/Queen supervised phrase oracle (which assumes a particular
      // ratio and arrangement). Save reports BEFORE checking admissions.
      const out=process.env.WAVEYARD_MASHUP_REAL_REPORT_PATH?.trim();
      assert.ok(out,"The full-length profile requires a technical report path");
      const reportFile=realFixturePath(out);
      await mkdir(path.dirname(reportFile),{recursive:true});
      const report:Record<string,unknown>={scope:"full CC0 Standard banks, actual production route; not listening parity",
        sourceSha256:{vocals:sha256(vocalsOriginal),bed:sha256(bedOriginal)},defaultPhrasePlan:planBody,
        realSectionPassageEvidence,realBassDecodedProof};
      const checkpoint=()=>writeFile(reportFile,JSON.stringify(report,null,2)+"\n");
      await checkpoint();
      // The actual worker may finish beyond the rounded whole-second
      // catalog duration. A complete checksum-current fingerprint set
      // must reach the planner, including the final decoded section.
      for(const role of ["vocals","bed"] as const){
        const stored=realSectionPassageEvidence?.[role];
        if(stored?.sectionCount&&stored.fingerprintCount===stored.sectionCount){
          const evidence=planBody.evidence?.[role]?.sections;
          assert.equal(evidence?.status,"measured",`${role}: complete real structural evidence must be admitted`);
          assert.equal(evidence?.value?.length,stored.sectionCount,`${role}: no real closing section may be discarded against the rounded catalog length`);
        }
      }
      for(const [source,which] of [[realFixture.vocals,"donor"],[realFixture.bed,"backing"]] as const){
        const r=JSON.parse(await readFile(realFixturePath(source.separation.reportPath),"utf8"));
        assert.equal(r.input.sha256,which==="donor"?sha256(vocalsOriginal):sha256(bedOriginal));
        assert.equal(r.input.processedStartSeconds,0);
        assert.equal(r.input.processedDurationSeconds,r.input.durationSeconds);
        const checks=r.result.objectiveOutputChecks;
        assert.equal(checks.allFourStemsMatchExcerptDuration,true);
        assert.equal(checks.allFourStemFilesReadablePcm16Stereo44100,true);
        assert.equal(checks.allSamplesFinite,true);
        assert.equal(checks.allSamplesWithinPcmRange,true);
        // This voice-over-backing route discards the backing's vocals,
        // whether the original is instrumental or a complete band recording.
        // Only the discarded role may fall below the active-stem floor.
        assert.ok((checks.belowLiveSwapEnergyFloorStems as string[]).every(role=>which==="backing"&&role==="vocals"),
          "Every selected musical stem must meet the original energy floor");
      }
      const params={params:Promise.resolve({id:project.id})};
      const call=(body:Record<string,unknown>)=>routeModule.POST(new Request(
        `http://localhost/api/waveyard/projects/${project.id}/mashup`,{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({vocalsSourceId:vocalsSource.id,instrumentalSourceId:bedSource.id,...body})}),params);
      const banksResponse=await call({action:"native-banks"});
      const banks=await banksResponse.json();
      report.banks={status:banksResponse.status,body:banks};await checkpoint();
      assert.equal(banksResponse.status,200);
      assert.match(banks.nativeBankFingerprint,/^[a-f0-9]{64}$/);
      assert.equal(banks.vocal.kind,"four");assert.equal(banks.bed.kind,"four");
      const nativePayload={alignmentStrategy:"full-length",nativeLeadSourceId:bedSource.id,
        nativeBankFingerprint:banks.nativeBankFingerprint,stemDecisions:{drums:"retain",bass:"retain",other:"retain"},
        nativeGroupBalance:"vocal-space"};
      const nativeReply=await call({action:"plan",...nativePayload});
      const nativePlan=await nativeReply.json();
      report.nativeAdmission={status:nativeReply.status,body:nativePlan};await checkpoint();
      const native=nativeReply.status===200;
      const selectedFrequencyPayload={...nativePayload,nativeGroupBalance:false,nativeSelectedVocalFrequencyAudition:true};
      const frequencySave=await call({action:"save",...selectedFrequencyPayload,nativePlanFingerprint:"a".repeat(64)});
      assert.equal(frequencySave.status,422);
      assert.match((await frequencySave.json()).error,/Selected-vocal frequency alone is preview-only; the exact quiet arrangement may be kept explicitly after render\./);
      const frequencyWithoutReceipt=await call({action:"render",...selectedFrequencyPayload});
      assert.equal(frequencyWithoutReceipt.status,422);
      const frequencyWithCue=await call({action:"plan",...selectedFrequencyPayload,nativeManualVocalEntryMs:100});
      assert.equal(frequencyWithCue.status,422);
      const quietWithoutFrequency=await call({action:"plan",...nativePayload,nativeSelectedVocalQuietArrangementAudition:true});
      assert.equal(quietWithoutFrequency.status,422);
      const quietSave=await call({action:"save",...selectedFrequencyPayload,nativeSelectedVocalQuietArrangementAudition:true,nativePlanFingerprint:"a".repeat(64)});
      assert.equal(quietSave.status,422);
      const quietWithoutReceipt=await call({action:"render",...selectedFrequencyPayload,nativeSelectedVocalQuietArrangementAudition:true});
      assert.equal(quietWithoutReceipt.status,422);
      const outroWithoutQuiet=await call({action:"plan",...selectedFrequencyPayload,nativeSelectedVocalOutroAudition:true});
      assert.equal(outroWithoutQuiet.status,422);
      const outroSave=await call({action:"save",...selectedFrequencyPayload,nativeSelectedVocalQuietArrangementAudition:true,nativeSelectedVocalOutroAudition:true,nativePlanFingerprint:"a".repeat(64)});
      assert.equal(outroSave.status,422);
      if(native){
        const unneededFrequency=await call({action:"plan",...selectedFrequencyPayload});
        assert.equal(unneededFrequency.status,422,"A valid ordinary native fit does not imply a frequency-only alternate");
      }
      let payload:Record<string,unknown>;
      let expectedFrames:number;
      if(native){
        assert.match(nativePlan.nativePlanFingerprint,/^[a-f0-9]{64}$/);
        const p=nativePlan.nativeRolePlan;
        assert.equal(p.leadSourceId,bedSource.id);
        assert.equal(p.roles.length,4);
        assert.ok(p.roles.every((r:any)=>r.sourceId===(r.role==="vocals"?vocalsSource.id:bedSource.id)));
        const vocal=p.roles.find((r:any)=>r.role==="vocals");
        assert.equal(vocal.preparedSourceFrames,decodedVocalStem.frames);
        if(vocal.preparedSourceFrames>=45*44100&&vocal.preparedSourceFrames<=900*44100){
          const coverage=nativePlan.vocalRoleCoverage;assert.ok(coverage,"Native plan exposes full-source vocal-role energy coverage");
          assert.equal(coverage.sourceId,vocal.sourceId);assert.equal(coverage.sourceChecksumSha256,vocal.sourceChecksumSha256);assert.equal(coverage.stemChecksumSha256,vocal.stemChecksumSha256);assert.equal(coverage.sourceFrames,vocal.preparedSourceFrames);
          assert.equal(coverage.quarters.reduce((n:number,q:any)=>n+q.windows,0),Math.floor(vocal.preparedSourceFrames/882));
          assert.ok(coverage.quarters.every((q:any)=>q.represented<=q.originalActive&&q.originalActive<=q.windows));
        }

        assert.equal(vocal.passes[0].sourceOffsetFrame,0);
        assert.equal(vocal.passes[0].durationFrames,vocal.preparedOutputFrames,
          "The first vocal pass must retain the entire prepared performance");
        if(vocal.preparedSourceFrames>=45*44100&&vocal.preparedSourceFrames<=300*44100){
          assert.ok(nativePlan.wholeVocalPocket,"A whole-performance entry decision must expose the actual evidence or abstention");
          const g=nativePlan.wholeVocalPocket;
          assert.ok(["unverified","unchanged","improved"].includes(g.status));
          assert.ok(g.coverage>=0&&g.coverage<=1&&g.verifiedWindows<=g.attemptedWindows);
          if(vocal.passes.length>1)assert.equal(g.scope,"first-complete-vocal-pass","the final repeated prefix is not silently included in the first performance verdict");
          if(p.clockRefinement||vocal.passes.length>1)assert.notEqual(g.status,"improved","report-only evidence cannot imply an accepted clock change");

          if(g.status==="improved"){
            assert.ok(g.coverage>=.75&&Number.isSafeInteger(g.proposedEntryFrame));
            assert.equal(g.candidate.length,4);assert.equal(g.candidateHeldOutBeats.length,4);
          }
        }
        assert.ok(p.roles.filter((r:any)=>r.role!=="vocals").every((r:any)=>r.native&&r.durationRatio===1&&r.pitchSemitones===0&&
          r.passes[0].sourceOffsetFrame===0&&r.passes[0].durationFrames===r.preparedSourceFrames));
        expectedFrames=p.durationFrames;
        payload={...nativePayload,nativePlanFingerprint:nativePlan.nativePlanFingerprint};
      }else{
        // An unsafe native fit must be honestly refused. Exercise the
        // ordinary complete-song path separately; never call this native.
        assert.equal(nativeReply.status,422,JSON.stringify(nativePlan));
        assert.equal(typeof nativePlan.error,"string");
        payload={alignmentStrategy:"full-length"};
        const full=await call({action:"plan",...payload});
        const body=await full.json();
        report.fullLengthFallback={status:full.status,body};await checkpoint();
        assert.equal(full.status,200,JSON.stringify(body));
        const p=body.plan;
        assert.equal(p.alignmentStrategy,"full-length");
        assert.ok(p.segments.length>0);
        const first=p.segments[0];
        assert.equal(first.vocalsFromMs,0);
        assert.ok(Math.abs(first.vocalsToMs-decodedVocalStem.frames*1000/RATE)<=1100,
          "The full-length route must not truncate the donor ending");
        expectedFrames=Math.round(p.durationMs*RATE/1000);
        report.note="Native fit abstained; ordinary full-length fallback lifecycle is separate evidence.";
      }
      const previewResponse=await call({action:"render",...payload});
      assert.equal(previewResponse.status,200,previewResponse.status===200?"":await previewResponse.text());
      const previewBytes=new Uint8Array(await previewResponse.arrayBuffer());
      const preview=decodeWav16(previewBytes);
      assert.ok(preview&&preview.sampleRate===RATE&&preview.channels===2);
      assert.ok(Math.abs(preview.frames-expectedFrames)<=(native?0:RATE*.025));
      assert.ok(preview.samples.some(x=>Math.abs(x)>.001));
      assert.ok(preview.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
      if(native)assert.equal(previewResponse.headers.get("x-waveyard-native-plan"),nativePlan.nativePlanFingerprint);
      const previewPath=process.env.WAVEYARD_MASHUP_REAL_OUTPUT_PATH?.trim();
      if(previewPath)await writeFile(realFixturePath(previewPath),previewBytes);
      const restHeader=previewResponse.headers.get("x-waveyard-vocal-rest-review");
      if(restHeader){assert(native);const q=JSON.parse(restHeader);assert(validNativeVocalRestReview(q,nativePlan.nativeRolePlan));assert.equal(nativePlan.vocalRestReview,undefined,"The review must originate from prepared role bytes, not planning metadata");report.vocalRestReview=q;}
      report.preview={frames:preview.frames,sha256:sha256(previewBytes),native};await checkpoint();
      if(!native){
        const receipt=previewResponse.headers.get("x-waveyard-ordinary-preview");
        assert.match(receipt??"",/^[a-f0-9]{64}$/,"the ordinary complete audition binds its exact save");
        const before=(await dbModule.db.select().from(schema.remixSessions)).length;
        const stale=await call({action:"save",...payload,expectedOrdinaryPreviewFingerprint:"0".repeat(64)});
        assert.equal(stale.status,409,await stale.text());
        assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before,"a stale audition writes no remix");
        payload={...payload,expectedOrdinaryPreviewFingerprint:receipt};
      }
      const savedResponse=await call({action:"save",...payload});
      const saved=await savedResponse.json();
      assert.equal(savedResponse.status,201,JSON.stringify(saved));
      assert.ok(saved.remix.id&&saved.version.id);
      if(native)assert.equal(saved.nativePlanFingerprint,nativePlan.nativePlanFingerprint);
      else assert.equal(saved.ordinaryPreviewFingerprint,previewResponse.headers.get("x-waveyard-ordinary-preview"));
      const remixParams={params:Promise.resolve({id:saved.remix.id})};
      const studio=await import("../../../../remixes/[id]/route");
      const versions=await import("../../../../remixes/[id]/versions/route");
      const restore=await import("../../../../remixes/[id]/versions/[versionId]/restore/route");
      const readStudio=async()=>{
        const r=await studio.GET(new Request(`http://localhost/api/remixes/${saved.remix.id}`),remixParams);
        assert.equal(r.status,200);return await r.json();
      };
      const reopened=await readStudio();
      assert.ok(reopened.tracks.length>=4);
      const signature=(state:any)=>state.tracks.flatMap((track:any)=>track.clips.map((clip:any)=>({
        id:clip.id,stemAssetId:clip.stemAssetId,timelineStartMs:clip.timelineStartMs,
        sourceOffsetMs:clip.sourceOffsetMs,durationMs:clip.durationMs,pitchShiftSemitones:clip.pitchShiftSemitones,
        localTempoMap:clip.localTempoMap??null}))).sort((a:any,b:any)=>a.id.localeCompare(b.id));
      const geometry=signature(reopened);
      assert.ok(geometry.length>=4);
      if(native)assert.ok(geometry.every((c:any)=>c.localTempoMap?.preparedRole),
        "Every native-clock clip must reopen with its exact prepared timing contract");
      const newLevel=reopened.remix.masterVolume===.85?.75:.85;
      const update=async(state:any,masterVolume:number)=>studio.PUT(new Request(`http://localhost/api/remixes/${saved.remix.id}`,{
        method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,masterVolume,
          tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),remixParams);
      assert.equal((await update(reopened,newLevel)).status,200);
      const edited=await readStudio();assert.equal(edited.remix.masterVolume,newLevel);
      report.mixerEditCheckpoint={beforeBpm:reopened.remix.tempoBpm,afterBpm:edited.remix.tempoBpm,
        beforeMappedClips:geometry.filter((c:any)=>c.localTempoMap).length,
        afterMappedClips:signature(edited).filter((c:any)=>c.localTempoMap).length};
      await checkpoint();
      assert.deepEqual(signature(edited),geometry,"Mixer edit must not change accepted clip geometry");
      const versionResponse=await versions.POST(new Request(`http://localhost/api/remixes/${saved.remix.id}/versions`,{
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Full-song acceptance edit"})}),remixParams);
      assert.equal(versionResponse.status,201);
      const editedVersion=await versionResponse.json();
      assert.ok(editedVersion.version.id);
      const restoredResponse=await restore.POST(new Request(`http://localhost/api/remixes/${saved.remix.id}/versions/${saved.version.id}/restore`,{method:"POST"}),
        {params:Promise.resolve({id:saved.remix.id,versionId:saved.version.id})});
      assert.equal(restoredResponse.status,200);
      const restored=await readStudio();assert.equal(restored.remix.masterVolume,reopened.remix.masterVolume);
      assert.deepEqual(signature(restored),geometry);
      report.studio={native,clips:geometry.length,restored:true,editedVersion:editedVersion.version.id};await checkpoint();
      const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,
        remixSessionId:saved.remix.id,remixVersionId:saved.version.id,requestedById:reopened.remix.ownerId??LOCAL_OWNER_ID,
        status:"queued",stage:"queued",idempotencyKey:`cc0-full-song-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
      assert.ok(job);
      const worker=await import("@workspace/arena/lib/waveyard/worker-local/export");
      await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:saved.remix.id,remixVersionId:saved.version.id,format:"wav"});
      const [complete]=await dbModule.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));
      assert.equal(complete.status,"complete",JSON.stringify(complete));
      const [asset]=await dbModule.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));
      assert.ok(asset);
      const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});
      assert.equal(media.status,200);
      const bytes=new Uint8Array(await media.arrayBuffer());assert.equal(sha256(bytes),asset.checksumSha256);
      const exported=decodeWav16(bytes);assert.ok(exported&&exported.sampleRate===RATE&&exported.channels===2);
      const compared=Math.min(exported.samples.length,preview.samples.length);
      let mean=0,max=0;
      for(let i=0;i<compared;i++){const delta=Math.abs(exported.samples[i]!-preview.samples[i]!);mean+=delta;max=Math.max(max,delta);}
      report.export={frames:exported.frames,sha256:sha256(bytes),previewFrames:preview.frames,meanSampleLevelDelta:mean/compared*32768,maxSampleLevelDelta:max*32768};
      const output=process.env.WAVEYARD_MASHUP_REAL_STUDIO_EXPORT_PATH?.trim();
      if(output)await writeFile(realFixturePath(output),bytes);
      await checkpoint();
      assert.equal(exported.frames,preview.frames,"The saved full arrangement must retain exact rendered duration");
      assert.ok(mean/compared*32768<=2,"Saved preview/export must agree within two 16-bit sample levels on average");
      report.lifecycleAccepted=true;await checkpoint();
      // The two explicit genre-control cases cover both possible complete
      // vocalist geometries: shorter backing repeats, or shorter singer
      // plays once. Use the real production bank, not a generated cue score.
      if(native&&(realFixture.roleComparison==="drums"||realFixture.roleComparison==="drums-bass")){
        const oldPlan=nativePlan.nativeRolePlan,oldVoice=oldPlan.roles.find((r:any)=>r.role==="vocals");
        const cueMs=375,cueFrame=Math.round(cueMs*44.1),once=oldVoice.passes.length>1;
        const manualPayload={...nativePayload,nativeManualVocalEntryMs:cueMs,...(once?{nativeVocalPlayOnce:true}:{})};
        const refused=await call({action:"plan",...manualPayload,nativeManualVocalEntryMs:-1});
        assert.equal(refused.status,422);
        const manualReply=await call({action:"plan",...manualPayload}),manual=await manualReply.json();
        report.manualVocalCue={status:manualReply.status,body:manual};await checkpoint();
        assert.equal(manualReply.status,200,JSON.stringify(manual));
        const p=manual.nativeRolePlan,v=p.roles.find((r:any)=>r.role==="vocals");
        assert.deepEqual(p.nativeManualVocalCue,{entryMs:cueMs,entryFrame:cueFrame});
        assert.equal(v.entryFrame,cueFrame);assert.equal(v.passes.length,1);assert.equal(v.passes[0].timelineStartFrame,cueFrame);
        assert.equal(v.passes[0].sourceOffsetFrame,0);assert.equal(v.passes[0].sourceDurationFrames,decodedVocalStem.frames);
        assert.equal(v.preparedOutputFrames,oldVoice.preparedOutputFrames);
        assert.equal(v.durationRatio,oldVoice.durationRatio);
        assert.equal(manual.wholeVocalPocket,undefined,"A manual placement must not inherit automatic pocket evidence.");
        assert.ok(manual.warnings.some((w:string)=>w.startsWith("Manual vocal cue:")));
        assert.notEqual(manual.nativePlanFingerprint,nativePlan.nativePlanFingerprint);
        for(const r of p.roles.filter((r:any)=>r.native)){
          const before=oldPlan.roles.find((x:any)=>x.role===r.role);
          assert.equal(r.sourceId,before.sourceId);assert.equal(r.stemChecksumSha256,before.stemChecksumSha256);
          assert.equal(r.durationRatio,1);assert.equal(r.pitchSemitones,0);
          assert.equal(r.passes.length,before.passes.length);
          assert.deepEqual(r.passes[0],before.passes[0]);
          for(let i=0;i<r.passes.length;i++)assert.equal(r.passes[i].timelineStartFrame,before.passes[i].timelineStartFrame);
        }
        const before=(await dbModule.db.select().from(schema.remixSessions)).length;
        assert.equal((await call({action:"save",...manualPayload})).status,422,"Manual save requires the explicit planned receipt.");
        const stale=await call({action:"save",...manualPayload,nativePlanFingerprint:nativePlan.nativePlanFingerprint});
        assert.equal(stale.status,409);assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before);
        const manualBound={...manualPayload,nativePlanFingerprint:manual.nativePlanFingerprint};
        const manualRender=await call({action:"render",...manualBound});assert.equal(manualRender.status,200);
        const manualPreview=decodeWav16(new Uint8Array(await manualRender.arrayBuffer()));assert.ok(manualPreview);
        assert.equal(manualPreview.frames,p.durationFrames);
        const manualSavedReply=await call({action:"save",...manualBound}),manualSaved=await manualSavedReply.json();assert.equal(manualSavedReply.status,201,JSON.stringify(manualSaved));
        assert.equal(manualSaved.nativePlanFingerprint,manual.nativePlanFingerprint);
        const manualRead=await studio.GET(new Request(`http://localhost/api/remixes/${manualSaved.remix.id}`),{params:Promise.resolve({id:manualSaved.remix.id})});
        assert.equal(manualRead.status,200);const manualState=await manualRead.json();
        const voiceTrack=manualState.tracks.find((r:any)=>r.name.startsWith("vocals "));
        assert.equal(voiceTrack.clips.length,1);assert.equal(voiceTrack.clips[0].timelineStartMs,cueMs);
        assert.equal(voiceTrack.clips[0].localTempoMap.preparedRole.timelineStartFrame,cueFrame);
        assert.equal(voiceTrack.clips[0].localTempoMap.preparedRole.sourceFrames,decodedVocalStem.frames);
        assert.equal(voiceTrack.clips[0].localTempoMap.preparedRole.clipFrames,v.preparedOutputFrames);
        const [manualJob]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,
          remixSessionId:manualSaved.remix.id,remixVersionId:manualSaved.version.id,requestedById:manualState.remix.ownerId??LOCAL_OWNER_ID,
          status:"queued",stage:"queued",idempotencyKey:`cc0-manual-vocal-cue-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
        await worker.handleExportJob({exportJobId:manualJob.id,projectId:project.id,remixSessionId:manualSaved.remix.id,remixVersionId:manualSaved.version.id,format:"wav"});
        const manualMedia=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${manualJob.id}/media`),{params:Promise.resolve({id:manualJob.id})});
        assert.equal(manualMedia.status,200);const manualExport=decodeWav16(new Uint8Array(await manualMedia.arrayBuffer()));assert.ok(manualExport);
        assert.equal(manualExport.frames,manualPreview.frames);
        let manualMean=0;for(let i=0;i<manualPreview.samples.length;i++)manualMean+=Math.abs(manualExport.samples[i]!-manualPreview.samples[i]!);
        const manualDelta=manualMean/manualPreview.samples.length*32768;
        assert.ok(manualDelta<=2);
        report.manualVocalCue={status:200,cueMs,cueFrame,once,completeSourceFrames:v.preparedSourceFrames,completeVocalFrames:v.preparedOutputFrames,previewFrames:manualPreview.frames,exportFrames:manualExport.frames,meanSampleLevelDelta:manualDelta,staleFingerprintRejected:true,lifecycleAccepted:true};await checkpoint();
      }
      // The longer CC0 singer exposes a genuine bass-sparse repeated intro.
      // Audition a measured expansion when the complete bank corroborates it,
      // otherwise test an explicit source selection without asserting parity.
      if(native&&realFixture.roleComparison==="drums"){
        const {chooseNativeBackingRepeatCue,validateNativeBackingRepeatCue}=await import("@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue-geometry");
        const {cropPreparedRole}=await import("@workspace/arena/lib/waveyard/studio/local-tempo-map");
        const {preparedRangeSourceBinding}=await import("@workspace/arena/lib/waveyard/studio/prepared-range-binding");
        const old=nativePlan.nativeRolePlan,suggested=nativePlan.recommendedBackingRepeatCue??null;
        const cueMs=suggested?.sourceStartMs??110800,geometry=chooseNativeBackingRepeatCue(old,cueMs);assert.ok(geometry,"The actual complete vocal and repeated Standard backing retain exact alternate geometry.");
        if(suggested){assert.ok(suggested.activity.candidateBassDrumVocalSeconds>=Math.max(6,.5*suggested.activity.originalBasslessVocalDrumSeconds));assert.ok(suggested.bassRiseDb>=10&&suggested.otherRiseDb>=10);}
        const request={...nativePayload,nativeBackingRepeatStartMs:cueMs};
        assert.equal((await call({action:"plan",...request,nativeBackingRepeatStartMs:-1})).status,422);
        const nextReply=await call({action:"plan",...request}),next=await nextReply.json();
        report.backingRepeatCue={status:nextReply.status,suggested,body:next};await checkpoint();
        assert.equal(nextReply.status,200,JSON.stringify(next));const p=next.nativeRolePlan;assert.ok(validateNativeBackingRepeatCue(p));
        assert.deepEqual(p.roles.find((r:any)=>r.role==="vocals"),old.roles.find((r:any)=>r.role==="vocals"));assert.equal(p.durationFrames,old.durationFrames);
        assert.equal(p.nativeBackingRepeatCue.sourceStartFrame,Math.round(cueMs*44.1));assert.ok(!next.wholeVocalPocket,"Old whole-song timing evidence cannot be reused for a changed backing repeat.");
        for(const r of p.roles.filter((r:any)=>r.native)){const before=old.roles.find((x:any)=>x.role===r.role);assert.deepEqual(r.passes[0],before.passes[0]);assert.equal(r.passes[1].timelineStartFrame,before.passes[1].timelineStartFrame);assert.equal(r.passes[1].durationFrames,before.passes[1].durationFrames);assert.equal(r.passes[1].sourceOffsetFrame,p.nativeBackingRepeatCue.sourceStartFrame);assert.equal(r.stemChecksumSha256,before.stemChecksumSha256);}
        assert.deepEqual(p.groupBalance?.volume,old.groupBalance?.volume,"comparison must retain original fader decisions");
        assert.notEqual(next.nativePlanFingerprint,nativePlan.nativePlanFingerprint);
        assert.equal((await call({action:"save",...request})).status,422);
        const previousCount=(await dbModule.db.select().from(schema.remixSessions)).length;
        assert.equal((await call({action:"save",...request,nativePlanFingerprint:nativePlan.nativePlanFingerprint})).status,409);
        assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,previousCount);
        const bound={...request,nativePlanFingerprint:next.nativePlanFingerprint};
        const audition=await call({action:"render",...bound});assert.equal(audition.status,200);const nextPreview=decodeWav16(new Uint8Array(await audition.arrayBuffer()));assert.ok(nextPreview);assert.equal(nextPreview.frames,preview.frames);
        const saveRepeat=await call({action:"save",...bound}),kept=await saveRepeat.json();assert.equal(saveRepeat.status,201,JSON.stringify(kept));assert.equal(kept.nativePlanFingerprint,next.nativePlanFingerprint);
        const reopenedRepeat=await studio.GET(new Request(`http://localhost/api/remixes/${kept.remix.id}`),{params:Promise.resolve({id:kept.remix.id})});assert.equal(reopenedRepeat.status,200);const state=await reopenedRepeat.json();
        const assetsRoute=await import("../../../../assets/[id]/route");let rangeChecks=0;
        for(const role of ["drums","bass","other"] as const){const track=state.tracks.find((r:any)=>r.name.startsWith(role+" "));assert.equal(track.clips.length,2);const clip=track.clips.find((c:any)=>c.localTempoMap?.preparedRole?.nativeRepeatStartFrame!==undefined);assert.ok(clip);const map=clip.localTempoMap,extent=map.preparedRole;
          assert.equal(extent.nativeRepeatStartFrame,p.nativeBackingRepeatCue.sourceStartFrame);assert.equal(extent.timelineStartFrame,p.nativeBackingRepeatCue.repeatStartFrame);assert.equal(extent.clipFrames,p.nativeBackingRepeatCue.repeatFrames);
          const source=decodeWav16(bedStemFixtures.find(x=>x.stemType===role)!.wav);assert.ok(source);const from=0,to=1024,binding=preparedRangeSourceBinding(map);assert.ok(binding);
          const url=new URL(`http://localhost/api/assets/${track.stemAssetId}`);url.searchParams.set("nativeClip",clip.id);url.searchParams.set("fromFrame",String(from));url.searchParams.set("toFrame",String(to));url.searchParams.set("preparedBinding",binding);url.searchParams.set("expectedVersion",String(state.remix.version));
          const range=await assetsRoute.GET(new Request(url),{params:Promise.resolve({id:track.stemAssetId})});assert.equal(range.status,200);const buffer=await range.arrayBuffer(),floats=new Float32Array(buffer);const expected=cropPreparedRole(source.samples,extent,from,to);assert.ok(expected);assert.deepEqual(floats,expected,`Disk-backed ${role} range must read the new exact source, tapering the repeat's own edges`);rangeChecks++;
        }
        const [repeatJob]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,requestedById:state.remix.ownerId??LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:`cc0-backing-repeat-cue-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
        await worker.handleExportJob({exportJobId:repeatJob.id,projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,format:"wav"});
        const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${repeatJob.id}/media`),{params:Promise.resolve({id:repeatJob.id})});assert.equal(media.status,200);const repeatExport=decodeWav16(new Uint8Array(await media.arrayBuffer()));assert.ok(repeatExport);assert.equal(repeatExport.frames,nextPreview.frames);let diff=0;for(let i=0;i<nextPreview.samples.length;i++)diff+=Math.abs(nextPreview.samples[i]!-repeatExport.samples[i]!);const delta=diff/nextPreview.samples.length*32768;assert.ok(delta<=2);
        report.backingRepeatCue={status:200,cueMs,sourceStartFrame:p.nativeBackingRepeatCue.sourceStartFrame,repeatStartFrame:p.nativeBackingRepeatCue.repeatStartFrame,repeatFrames:p.nativeBackingRepeatCue.repeatFrames,activity:next.backingRepeatActivity??null,suggestionVerified:Boolean(suggested),previewFrames:nextPreview.frames,exportFrames:repeatExport.frames,meanSampleLevelDelta:delta,rangeChecks,lifecycleAccepted:true};await checkpoint();
      }
      // The user may prefer not to repeat a shorter singer at all. Verify an
      // independently auditionable, editable complete-vocal alternative on
      // actual full production banks (not a shorter preview or silent trim).
      if(native&&nativePlan.nativeRolePlan.roles.find((r:any)=>r.role==="vocals").passes.length>1&&
        nativePlan.nativeRolePlan.roles.filter((r:any)=>r.role!=="vocals").every((r:any)=>r.passes.length===1)){
        const {nativeVocalOutroGeometry}=await import("@workspace/arena/lib/waveyard/studio/native-vocal-ending-geometry");
        const suggested=nativePlan.recommendedVocalOutro??null;
        const expectsSuggestion=nativePlan.warnings.some((w:string)=>w.startsWith("Vocal ending:"))?nativeVocalOutroGeometry(nativePlan.nativeRolePlan):null;
        assert.deepEqual(suggested,expectsSuggestion,"A real audible partial cut with exact outro geometry should offer the complete-vocal alternative");
        const {automaticVocalOutroProofMatches}=await import("@workspace/arena/lib/waveyard/studio/native-automatic-vocal-outro-geometry");
        const autoPayload={...nativePayload,nativeAutoVocalEnding:true};
        assert.equal((await call({action:"plan",...autoPayload,nativeVocalPlayOnce:true})).status,422);
        const autoReply=await call({action:"plan",...autoPayload}),automatic=await autoReply.json();assert.equal(autoReply.status,200,JSON.stringify(automatic));
        if(!automatic.automaticVocalOutro){
          assert.equal(automatic.nativePlanFingerprint,nativePlan.nativePlanFingerprint,"An unproved automatic ending must leave the current arrangement unchanged.");
          report.automaticVocalOutro={status:200,selected:false,lifecycleAccepted:false};await checkpoint();
        }else{
          const p=automatic.nativeRolePlan,proof=automatic.automaticVocalOutro,prior=nativePlan.nativeRolePlan;
          assert.ok(automaticVocalOutroProofMatches(p,proof));assert.deepEqual(p.roles.filter((r:any)=>r.role!=="vocals"),prior.roles.filter((r:any)=>r.role!=="vocals"));
          const v=p.roles.find((r:any)=>r.role==="vocals"),old=prior.roles.find((r:any)=>r.role==="vocals");assert.deepEqual(v.passes,[old.passes[0]]);
          assert.deepEqual({...v,passes:undefined,vocalPlayOnce:undefined},{...old,passes:undefined,vocalPlayOnce:undefined},"Automatic arrangement must not re-pitch, re-time or change the chosen source.");
          assert.deepEqual(p.groupBalance,prior.groupBalance);assert.notEqual(automatic.nativePlanFingerprint,nativePlan.nativePlanFingerprint);
          assert.equal(automatic.harmony.pitchSemitones,v.pitchSemitones,"The reported harmony must describe the retained complete vocalist's pitch.");
          assert.equal(automatic.harmony.passFits,undefined,"A discarded audible partial repeat cannot contribute evidence to the complete-vocal plan.");
          assert.match(automatic.harmony.reason,/Complete vocalist once|retained complete vocalist|complete-vocal harmonic assessment/);
          const before=(await dbModule.db.select().from(schema.remixSessions)).length;
          assert.equal((await call({action:"save",...autoPayload,nativePlanFingerprint:nativePlan.nativePlanFingerprint})).status,409);
          assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before);
          const bound={...autoPayload,nativePlanFingerprint:automatic.nativePlanFingerprint};
          const rendered=await call({action:"render",...bound});assert.equal(rendered.status,200);const autoPreview=decodeWav16(new Uint8Array(await rendered.arrayBuffer()));assert.ok(autoPreview);assert.equal(autoPreview.frames,preview.frames);
          let tailDifference=0;for(let i=proof.vocalEndFrame*2;i<autoPreview.samples.length;i++)tailDifference+=(autoPreview.samples[i]!-preview.samples[i]!)**2;
          const differenceRmsDb=10*Math.log10(Math.max(1e-20,tailDifference/(autoPreview.samples.length-proof.vocalEndFrame*2)));assert.ok(differenceRmsDb>-60,"The automatic choice has an actual audible arrangement difference.");
          const savedReply=await call({action:"save",...bound}),saved=await savedReply.json();assert.equal(savedReply.status,201,JSON.stringify(saved));assert.equal(saved.nativePlanFingerprint,automatic.nativePlanFingerprint);
          const coldReply=await studio.GET(new Request(`http://localhost/api/remixes/${saved.remix.id}`),{params:Promise.resolve({id:saved.remix.id})});assert.equal(coldReply.status,200);const state=await coldReply.json();
          assert.equal(state.tracks.length,4);assert.ok(state.tracks.every((r:any)=>r.clips.length===1&&r.clips[0].localTempoMap?.preparedRole));
          const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:saved.remix.id,remixVersionId:saved.version.id,requestedById:state.remix.ownerId??LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:`cc0-auto-vocal-outro-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
          await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:saved.remix.id,remixVersionId:saved.version.id,format:"wav"});
          const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});assert.equal(media.status,200);const audio=decodeWav16(new Uint8Array(await media.arrayBuffer()));assert.ok(audio);assert.equal(audio.frames,autoPreview.frames);
          let err=0;for(let i=0;i<audio.samples.length;i++)err+=Math.abs(audio.samples[i]!-autoPreview.samples[i]!);const delta=err/audio.samples.length*32768;assert.ok(delta<=2);
          report.automaticVocalOutro={status:200,selected:true,proof,differenceRmsDb,previewFrames:autoPreview.frames,exportFrames:audio.frames,meanSampleLevelDelta:delta,lifecycleAccepted:true};await checkpoint();
          // Full-source once is valid even when the exact local context
          // conservatively protects the entire vocalist. This generated
          // source has no claimed words. The original unopted preview and
          // actual native geometry must be identical after opt-in.
          if(automatic.nativeProtectedVocalTimingBinding){
            const identity=automatic.nativeProtectedVocalTimingBinding;
            assert.equal(identity.sourceId,v.sourceId);assert.equal(identity.stemChecksumSha256,v.stemChecksumSha256);
            assert.equal(identity.sourceFrames,v.preparedSourceFrames);
            const context={version:"protected-vocal-timing-v1",...identity,origin:"acoustic-continuity-context",protectedRanges:[{startFrame:0,endFrame:identity.sourceFrames}]};
            const request={...autoPayload,nativeProtectedVocalTiming:context};
            assert.equal((await call({action:"plan",...request,nativeProtectedVocalTiming:{...context,stemChecksumSha256:"0".repeat(64)}})).status,409);
            assert.equal((await call({action:"plan",...request,nativeProtectedVocalTiming:{...context,words:"should never be submitted"}})).status,409);
            const protectedReply=await call({action:"plan",...request}),protectedPlan=await protectedReply.json();
            assert.equal(protectedReply.status,200,JSON.stringify(protectedPlan));assert.deepEqual(protectedPlan.nativeRolePlan,p);
            assert.notEqual(protectedPlan.nativePlanFingerprint,automatic.nativePlanFingerprint);
            assert.deepEqual(protectedPlan.nativeProtectedVocalTimingReceipt.partialSourceCutFrames,[]);
            assert.equal(protectedPlan.nativeProtectedVocalTimingReceipt.completePasses,1);
            assert.equal((await call({action:"render",...autoPayload,nativePlanFingerprint:protectedPlan.nativePlanFingerprint})).status,409);
            const protectedRequest={...request,nativePlanFingerprint:protectedPlan.nativePlanFingerprint};
            const protectedRender=await call({action:"render",...protectedRequest});assert.equal(protectedRender.status,200);
            const protectedAudio=decodeWav16(new Uint8Array(await protectedRender.arrayBuffer()));assert.ok(protectedAudio);
            assert.equal(protectedAudio.frames,autoPreview.frames);assert.deepEqual(protectedAudio.samples,autoPreview.samples);
            const protectedSaveReply=await call({action:"save",...protectedRequest}),protectedSave=await protectedSaveReply.json();
            assert.equal(protectedSaveReply.status,201,JSON.stringify(protectedSave));assert.deepEqual(protectedSave.nativeProtectedVocalTimingReceipt,protectedPlan.nativeProtectedVocalTimingReceipt);
            const [savedRow]=await dbModule.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,protectedSave.version.id));
            const savedPlan=JSON.parse(savedRow.snapshot).mashupPlan;
            assert.deepEqual(savedPlan.protectedVocalTimingReceipt,protectedPlan.nativeProtectedVocalTimingReceipt);
            assert.equal(savedPlan.protectedVocalTimingReceiptSha256,protectedPlan.nativePlanFingerprint);
            assert.equal(JSON.stringify(savedPlan).includes("protectedRanges"),false);
            const protectedReopen=await studio.GET(new Request(`http://localhost/api/remixes/${protectedSave.remix.id}`),{params:Promise.resolve({id:protectedSave.remix.id})});
            assert.equal(protectedReopen.status,200);
            const restoreProtected=await (await import("../../../../remixes/[id]/versions/[versionId]/restore/route")).POST(
              new Request(`http://localhost/api/remixes/${protectedSave.remix.id}/versions/${protectedSave.version.id}/restore`,{method:"POST"}),
              {params:Promise.resolve({id:protectedSave.remix.id,versionId:protectedSave.version.id})});
            assert.equal(restoreProtected.status,200);
            const [protectedJob]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,
              remixSessionId:protectedSave.remix.id,remixVersionId:protectedSave.version.id,requestedById:state.remix.ownerId??LOCAL_OWNER_ID,
              status:"queued",stage:"queued",idempotencyKey:`cc0-protected-vocal-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
            await worker.handleExportJob({exportJobId:protectedJob.id,projectId:project.id,remixSessionId:protectedSave.remix.id,remixVersionId:protectedSave.version.id,format:"wav"});
            const protectedMedia=await(await import("../../../../exports/[id]/media/route")).GET(
              new Request(`http://localhost/api/exports/${protectedJob.id}/media`),{params:Promise.resolve({id:protectedJob.id})});
            assert.equal(protectedMedia.status,200);const exportedProtected=decodeWav16(new Uint8Array(await protectedMedia.arrayBuffer()));assert.ok(exportedProtected);
            assert.equal(exportedProtected.frames,protectedAudio.frames);
            let measuredDelta=0;for(let i=0;i<exportedProtected.samples.length;i++)measuredDelta+=Math.abs(exportedProtected.samples[i]!-protectedAudio.samples[i]!);
            assert.ok(measuredDelta/exportedProtected.samples.length*32768<=2);
            report.protectedVocalTiming={status:200,exactPreview:true,contextPrivate:true,lifecycleAccepted:true};await checkpoint();
          }
          const breakdownPayload={...autoPayload,nativeVocalBreakdownOpening:true};
          const breakdownReply=await call({action:"plan",...breakdownPayload}),breakdown=await breakdownReply.json();
          if(!automatic.recommendedBreakdownOpening){
            assert.equal(breakdownReply.status,422);report.breakdownOpening={selected:false,lifecycleAccepted:false};
          }else{
            assert.equal(breakdownReply.status,200,JSON.stringify(breakdown));
            const {verifyNativeVocalBreakdownOpening,breakdownOpeningCandidateFromProof}=await import("@workspace/arena/lib/waveyard/studio/native-vocal-breakdown-opening-geometry");
            const next=breakdown.nativeRolePlan,expected=breakdownOpeningCandidateFromProof(p,automatic.recommendedBreakdownOpening);
            assert.ok(verifyNativeVocalBreakdownOpening(next));assert.deepEqual(next,expected);assert.deepEqual(next.groupBalance,p.groupBalance);
            assert.equal(breakdown.automaticVocalOutro,undefined);assert.notEqual(breakdown.nativePlanFingerprint,automatic.nativePlanFingerprint);
            const before=(await dbModule.db.select().from(schema.remixSessions)).length;
            assert.equal((await call({action:"save",...breakdownPayload,nativePlanFingerprint:automatic.nativePlanFingerprint})).status,409);
            assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before);
            const bound={...breakdownPayload,nativePlanFingerprint:breakdown.nativePlanFingerprint};
            const rendered=await call({action:"render",...bound});assert.equal(rendered.status,200);
            const nextPreview=decodeWav16(new Uint8Array(await rendered.arrayBuffer()));assert.ok(nextPreview);assert.equal(nextPreview.frames,autoPreview.frames);
            let diff=0;for(let i=0;i<nextPreview.samples.length;i++)diff+=(nextPreview.samples[i]!-autoPreview.samples[i]!)**2;
            const differenceRmsDb=10*Math.log10(Math.max(1e-20,diff/nextPreview.samples.length));assert.ok(differenceRmsDb>-60);
            const savedReply=await call({action:"save",...bound}),saved=await savedReply.json();assert.equal(savedReply.status,201,JSON.stringify(saved));assert.equal(saved.nativePlanFingerprint,breakdown.nativePlanFingerprint);
            const coldReply=await studio.GET(new Request(`http://localhost/api/remixes/${saved.remix.id}`),{params:Promise.resolve({id:saved.remix.id})});assert.equal(coldReply.status,200);const state=await coldReply.json();
            assert.equal(state.tracks.length,4);assert.ok(state.tracks.every((r:any)=>r.clips.length===1&&r.clips[0].localTempoMap?.preparedRole));
            const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:saved.remix.id,remixVersionId:saved.version.id,requestedById:state.remix.ownerId??LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:`cc0-vocal-breakdown-opening-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
            await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:saved.remix.id,remixVersionId:saved.version.id,format:"wav"});
            const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});assert.equal(media.status,200);const audio=decodeWav16(new Uint8Array(await media.arrayBuffer()));assert.ok(audio);assert.equal(audio.frames,nextPreview.frames);
            let err=0;for(let i=0;i<audio.samples.length;i++)err+=Math.abs(audio.samples[i]!-nextPreview.samples[i]!);const delta=err/audio.samples.length*32768;assert.ok(delta<=2);
            report.breakdownOpening={selected:true,proof:next.nativeVocalBreakdownOpening,differenceRmsDb,previewFrames:nextPreview.frames,exportFrames:audio.frames,meanSampleLevelDelta:delta,lifecycleAccepted:true};
          }
          await checkpoint();
        }
        const oncePayload={...nativePayload,nativeVocalPlayOnce:true};
        const onceReply=await call({action:"plan",...oncePayload});
        const once=await onceReply.json();
        report.instrumentalOutro={status:onceReply.status,plan:once};await checkpoint();
        assert.equal(onceReply.status,200,JSON.stringify(once));assert.ok(once.nativeRolePlan.nativeVocalPlayOnce);
        assert.ok(!once.warnings.some((warning:string)=>warning.includes("final repeated prefix")),"Once-only arrangement cannot claim an unplayed repeat needs verification");
        assert.notEqual(once.nativePlanFingerprint,nativePlan.nativePlanFingerprint);
        const v=once.nativeRolePlan.roles.find((r:any)=>r.role==="vocals");
        const prev=nativePlan.nativeRolePlan.roles.find((r:any)=>r.role==="vocals");
        assert.equal(v.passes.length,1);assert.deepEqual(v.passes[0],prev.passes[0]);
        assert.equal(v.passes[0].sourceDurationFrames,decodedVocalStem.frames);
        assert.equal(once.nativeRolePlan.durationFrames,expectedFrames);
        assert.deepEqual(once.nativeRolePlan.roles.filter((r:any)=>r.role!=="vocals"),nativePlan.nativeRolePlan.roles.filter((r:any)=>r.role!=="vocals"));
        const before=(await dbModule.db.select().from(schema.remixSessions)).length;
        const stale=await call({action:"save",...oncePayload,nativePlanFingerprint:nativePlan.nativePlanFingerprint});
        assert.equal(stale.status,409);assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before);
        const bound={...oncePayload,nativePlanFingerprint:once.nativePlanFingerprint};
        const onceRender=await call({action:"render",...bound});assert.equal(onceRender.status,200);
        const oncePreview=decodeWav16(new Uint8Array(await onceRender.arrayBuffer()));assert.ok(oncePreview);
        assert.equal(oncePreview.frames,expectedFrames);
        // The arrangement choice must change the audible repeat region,
        // not merely its saving metadata. Retain a measured A/B summary of
        // the actual preview samples; full-pass mix gain may legitimately
        // be recomputed, so do not invent sample identity for that region.
        const outroStart=(v.entryFrame+v.preparedOutputFrames)*2;
        let oldTailEnergy=0,newTailEnergy=0,tailDifference=0,tailSamples=0;
        for(let i=outroStart;i<oncePreview.samples.length;i++){
          const a=preview.samples[i]!,b=oncePreview.samples[i]!;
          oldTailEnergy+=a*a;newTailEnergy+=b*b;tailDifference+=(a-b)**2;tailSamples++;
        }
        assert.ok(tailSamples>0);
        const db=(energy:number)=>10*Math.log10(Math.max(1e-12,energy/tailSamples));
        const actualTailComparison={samples:tailSamples,repeatRmsDb:db(oldTailEnergy),onceRmsDb:db(newTailEnergy),differenceRmsDb:db(tailDifference)};
        if(nativePlan.warnings.some((warning:string)=>warning.startsWith("Vocal ending:")))assert.ok(actualTailComparison.differenceRmsDb>-60,"An audible repeated vocal cannot be removed only in metadata");
        const onceSavedReply=await call({action:"save",...bound}),onceSaved=await onceSavedReply.json();assert.equal(onceSavedReply.status,201);
        assert.equal(onceSaved.nativePlanFingerprint,once.nativePlanFingerprint);
        const onceStateReply=await studio.GET(new Request(`http://localhost/api/remixes/${onceSaved.remix.id}`),{params:Promise.resolve({id:onceSaved.remix.id})});
        assert.equal(onceStateReply.status,200);const onceState=await onceStateReply.json();
        assert.equal(onceState.tracks.length,4);assert.ok(onceState.tracks.every((r:any)=>r.clips.length===1&&r.clips[0].localTempoMap?.preparedRole));
        const [onceJob]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,
          remixSessionId:onceSaved.remix.id,remixVersionId:onceSaved.version.id,requestedById:onceState.remix.ownerId??LOCAL_OWNER_ID,
          status:"queued",stage:"queued",idempotencyKey:`cc0-instrumental-outro-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
        await worker.handleExportJob({exportJobId:onceJob.id,projectId:project.id,remixSessionId:onceSaved.remix.id,remixVersionId:onceSaved.version.id,format:"wav"});
        const onceMedia=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${onceJob.id}/media`),{params:Promise.resolve({id:onceJob.id})});
        assert.equal(onceMedia.status,200);
        const onceExport=decodeWav16(new Uint8Array(await onceMedia.arrayBuffer()));assert.ok(onceExport);
        assert.equal(onceExport.frames,oncePreview.frames);
        let onceMean=0;for(let i=0;i<oncePreview.samples.length;i++)onceMean+=Math.abs(onceExport.samples[i]!-oncePreview.samples[i]!);
        const onceDelta=onceMean/oncePreview.samples.length*32768;
        assert.ok(onceDelta<=2);
        report.instrumentalOutro={status:200,recommendation:suggested,completeVocalFrames:v.preparedOutputFrames,outroFrames:expectedFrames-v.entryFrame-v.preparedOutputFrames,
          nativeBackingUnchanged:true,previousFingerprintRejected:true,studioClips:4,previewFrames:oncePreview.frames,exportFrames:onceExport.frames,meanSampleLevelDelta:onceDelta,actualTailComparison,lifecycleAccepted:true};await checkpoint();
        // An optional structural alternative is eligible only on actual
        // separated bass + Instruments expansion, not a guessed intro.
        const openingPayload={...oncePayload,nativeVocalGrooveOpening:true};
        const openedReply=await call({action:"plan",...openingPayload}),opened=await openedReply.json();
        report.grooveOpening={status:openedReply.status,body:opened};await checkpoint();
        if(openedReply.status===422){
          assert.match(opened.error,/groove opening|backing lead|complete vocal/i);
          if(opened.error.startsWith("Groove opening unavailable:")){
            assert.equal(opened.grooveOpeningEvidence?.status,"unavailable");
            assert.ok(typeof opened.grooveOpeningEvidence.code==="string"&&opened.grooveOpeningEvidence.reason.length>0);
          }
        }else{
          assert.equal(openedReply.status,200,JSON.stringify(opened));
          const p=opened.nativeRolePlan,proof=p.nativeVocalGrooveOpening,ov=p.roles.find((r:any)=>r.role==="vocals");
          assert.ok(proof&&p.nativeVocalPlayOnce);
          assert.equal(p.durationFrames,expectedFrames);
          assert.equal(ov.entryFrame,proof.entryFrame);assert.ok(ov.entryFrame>v.entryFrame);
          assert.deepEqual({...ov.passes[0],timelineStartFrame:0},{...v.passes[0],timelineStartFrame:0});
          assert.deepEqual(p.roles.filter((r:any)=>r.role!=="vocals"),once.nativeRolePlan.roles.filter((r:any)=>r.role!=="vocals"));
          assert.notEqual(opened.nativePlanFingerprint,once.nativePlanFingerprint);
          const staleOpening=await call({action:"save",...openingPayload,nativePlanFingerprint:once.nativePlanFingerprint});assert.equal(staleOpening.status,409);
          const openingBound={...openingPayload,nativePlanFingerprint:opened.nativePlanFingerprint};
          const render=await call({action:"render",...openingBound});assert.equal(render.status,200);
          const openingPreview=decodeWav16(new Uint8Array(await render.arrayBuffer()));assert.ok(openingPreview);
          assert.equal(openingPreview.frames,expectedFrames);
          const keptReply=await call({action:"save",...openingBound}),kept=await keptReply.json();assert.equal(keptReply.status,201);
          const stateReply=await studio.GET(new Request(`http://localhost/api/remixes/${kept.remix.id}`),{params:Promise.resolve({id:kept.remix.id})});
          assert.equal(stateReply.status,200);const state=await stateReply.json();assert.equal(state.tracks.length,4);
          assert.ok(state.tracks.every((r:any)=>r.clips.length===1&&r.clips[0].localTempoMap?.preparedRole));
          const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,requestedById:state.remix.ownerId??LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:`cc0-groove-opening-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
          await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,format:"wav"});
          const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});
          assert.equal(media.status,200);const openingExport=decodeWav16(new Uint8Array(await media.arrayBuffer()));assert.ok(openingExport);
          assert.equal(openingExport.frames,openingPreview.frames);let diff=0;
          for(let i=0;i<openingPreview.samples.length;i++)diff+=Math.abs(openingPreview.samples[i]!-openingExport.samples[i]!);
          const delta=diff/openingPreview.samples.length*32768;assert.ok(delta<=2);
          report.grooveOpening={status:200,proof,previewFrames:openingPreview.frames,exportFrames:openingExport.frames,meanSampleLevelDelta:delta,lifecycleAccepted:true};await checkpoint();
        }
      }
      // Exercise genuinely different stem swaps on the already-separated
      // genre-contrast songs, not just a further vocal-only arrangement.
      // An unavailable native fit is evidence of missing musical coverage,
      // NOT a successful role audition. Do not force it through a fallback.
      if(realFixture.roleComparison){
        const choice=realFixture.roleComparison;
        const fittedRoles=({drums:["drums"],"bass-other":["bass","other"],"drums-bass":["drums","bass"],"drums-other":["drums","other"],other:["other"]} as const)[choice];
        assert.ok(fittedRoles,"Unknown real role-comparison intent");
        const expectedRoles=new Set<string>(fittedRoles);
        const rolePayload={...nativePayload,nativeLeadSourceId:vocalsSource.id,
          stemDecisions:Object.fromEntries(["drums","bass","other"].map(role=>[role,expectedRoles.has(role)?"retain":"replace"]))};
        const planReply=await call({action:"plan",...rolePayload}),proposed=await planReply.json();
        report.roleComparison={choice,status:planReply.status,body:proposed,reason:proposed.error??null,lifecycleAccepted:false};await checkpoint();
        if(planReply.status===422){
          assert.ok(typeof proposed.error==="string"&&proposed.error.length>0,"Unavailable role fit must explain its own refusal");
        }else{
          assert.equal(planReply.status,200,JSON.stringify(proposed));
          assert.match(proposed.nativePlanFingerprint,/^[a-f0-9]{64}$/);
          const p=proposed.nativeRolePlan;
          assert.equal(p.leadSourceId,vocalsSource.id);assert.equal(p.roles.length,4);
          const bankRows=await dbModule.db.select().from(schema.stemAssets).where(eq(schema.stemAssets.projectId,project.id));
          const expectedAssetIds=new Set<string>();
          for(const r of p.roles){
            const fitted=expectedRoles.has(r.role),source=fitted?bedSource.id:vocalsSource.id,job=fitted?bedJob.id:vocalsJob.id;
            const asset=bankRows.find((row:any)=>row.sourceAssetId===source&&row.stemType===r.role&&row.separationJobId===job);
            assert.ok(asset,"The exact selected role must exist in the complete physical bank");
            assert.equal(r.sourceId,source);assert.equal(r.stemChecksumSha256,asset.checksumSha256);
            assert.equal(r.native,!fitted);expectedAssetIds.add(asset.id);
            assert.equal(r.passes[0].sourceOffsetFrame,0);
            assert.equal(r.passes[0].sourceDurationFrames,r.preparedSourceFrames);
            assert.equal(r.passes[0].durationFrames,r.preparedOutputFrames,"Complete first role performance must survive the new role choice");
            if(!fitted){assert.equal(r.pitchSemitones,0);assert.equal(r.durationRatio,1);assert.equal(r.entryFrame,0);assert.equal(r.preparedSourceFrames,decodedVocalStem.frames);}
          }
          assert.equal(expectedAssetIds.size,4);
          if(choice==="other"){
            const pitch=p.roles.find((r:any)=>r.role==="other").pitchSemitones;
            const review=proposed.harmony?.renderedInstrumentPitchReview;
            if(pitch!==0){assert.equal(review?.status,"accepted","A transposed Instruments donor requires actual rendered support");assert.equal(review.candidatePitch,pitch);}
            if(review&&review.status!=="accepted")assert.equal(pitch,0,"A rejected render cannot retain the proposed pitch");
          }
          const recommendedAlternative=proposed.recommendedInstrumentAlternative??null;
          if(choice==="drums-other"&&recommendedAlternative){
            assert.ok(["retain-original-instruments","compare-original-instruments"].includes(recommendedAlternative.kind));
            assert.equal(recommendedAlternative.nativePlanFingerprint,proposed.nativePlanFingerprint);
            assert.equal(recommendedAlternative.incomingInstrumentChecksumSha256,p.roles.find((r:any)=>r.role==="other").stemChecksumSha256);
            const originalOther=bankRows.find((row:any)=>row.sourceAssetId===vocalsSource.id&&row.stemType==="other"&&row.separationJobId===vocalsJob.id);
            assert.ok(originalOther);assert.equal(recommendedAlternative.originalInstrumentChecksumSha256,originalOther.checksumSha256);
            const alternate=await call({action:"plan",...rolePayload,stemDecisions:{drums:"retain",bass:"replace",other:"replace"}});
            assert.equal(alternate.status,200);
            const alternatePlan=await alternate.json();
            assert.equal(alternatePlan.nativeRolePlan.roles.find((r:any)=>r.role==="other").stemChecksumSha256,originalOther.checksumSha256);
            assert.equal(alternatePlan.nativeRolePlan.roles.find((r:any)=>r.role==="drums").stemChecksumSha256,p.roles.find((r:any)=>r.role==="drums").stemChecksumSha256);
            assert.notEqual(alternatePlan.nativePlanFingerprint,proposed.nativePlanFingerprint);
            // A recommendation never mutates the previously selected plan.
            assert.equal(p.roles.find((r:any)=>r.role==="other").sourceId,bedSource.id);
          }else if(choice!=="drums-other")assert.equal(recommendedAlternative,null);
          const fingerprint=proposed.nativePlanFingerprint,bound={...rolePayload,nativePlanFingerprint:fingerprint};
          const before=(await dbModule.db.select().from(schema.remixSessions)).length;
          const stale=await call({action:"save",...rolePayload,nativePlanFingerprint:"0".repeat(64)});
          assert.equal(stale.status,409);assert.equal((await dbModule.db.select().from(schema.remixSessions)).length,before);
          const audition=await call({action:"render",...bound});assert.equal(audition.status,200,audition.status===200?"":await audition.text());
          assert.equal(audition.headers.get("x-waveyard-native-plan"),fingerprint);
          const auditionBytes=new Uint8Array(await audition.arrayBuffer()),wave=decodeWav16(auditionBytes);
          assert.ok(wave&&wave.sampleRate===RATE&&wave.channels===2);assert.equal(wave.frames,p.durationFrames);
          assert.ok(wave.samples.some(x=>Math.abs(x)>.001)&&wave.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
          const keptReply=await call({action:"save",...bound}),kept=await keptReply.json();
          assert.equal(keptReply.status,201,JSON.stringify(kept));assert.equal(kept.nativePlanFingerprint,fingerprint);
          const stateReply=await studio.GET(new Request(`http://localhost/api/remixes/${kept.remix.id}`),{params:Promise.resolve({id:kept.remix.id})});
          assert.equal(stateReply.status,200);const state=await stateReply.json();
          assert.equal(state.tracks.length,4);
          const clips=state.tracks.flatMap((r:any)=>r.clips);
          assert.ok(clips.every((c:any)=>c.localTempoMap?.preparedRole));
          assert.deepEqual(new Set(clips.map((c:any)=>c.stemAssetId)),expectedAssetIds,"Cold reopen must keep each exact selected source stem");
          const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,
            requestedById:state.remix.ownerId??LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:`cc0-role-${choice}-${randomUUID()}`,format:"wav",sampleRate:RATE,channels:2}).returning();
          await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,format:"wav"});
          const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});
          assert.equal(media.status,200);const bytes=new Uint8Array(await media.arrayBuffer()),rendered=decodeWav16(bytes);assert.ok(rendered);
          assert.equal(rendered.frames,wave.frames);let diff=0;
          for(let i=0;i<wave.samples.length;i++)diff+=Math.abs(wave.samples[i]!-rendered.samples[i]!);
          const delta=diff/wave.samples.length*32768;assert.ok(delta<=2);
          report.roleComparison={choice,status:200,nativeRoles:p.roles.filter((r:any)=>r.native).map((r:any)=>r.role),
            selectedRoles:p.roles.map((r:any)=>({role:r.role,native:r.native,sourceId:r.sourceId,stemChecksumSha256:r.stemChecksumSha256,durationRatio:r.durationRatio,pitchSemitones:r.pitchSemitones,entryFrame:r.entryFrame})),
            harmony:proposed.harmony??null,recommendedInstrumentAlternative:recommendedAlternative,warnings:proposed.warnings??[],nativeMelodicRestart:p.nativeMelodicRestart??null,nativeMelodicGroupClock:p.nativeMelodicGroupClock??null,studioClips:clips.length,previewFrames:wave.frames,exportFrames:rendered.frames,
            previewSha256:sha256(auditionBytes),exportSha256:sha256(bytes),meanSampleLevelDelta:delta,lifecycleAccepted:true};await checkpoint();
        }
      }
      return;
    }
    if(!realFixture&&process.env.WAVEYARD_REPEAT_CUE_DB_ONLY==="1"){
      // Small deterministic DB/worker control for the new exact source-range
      // geometry. It is a numerical fixture, not a musical benchmark. All
      // three unmodified source stems share the same offset and new clip taper.
      const {cropPreparedRole,donorClipTempoMap}=await import("@workspace/arena/lib/waveyard/studio/local-tempo-map");
      const {preparedRangeSourceBinding}=await import("@workspace/arena/lib/waveyard/studio/prepared-range-binding");
      const {makeInstantMixContract}=await import("@workspace/arena/lib/waveyard/studio/instant-mix-contract");
      const original=await dbModule.db.select().from(schema.stemAssets).where(and(eq(schema.stemAssets.sourceAssetId,bedSource.id),eq(schema.stemAssets.separationJobId,bedJob.id)));
      const roles=["drums","bass","other"] as const,bank=roles.map(role=>original.find(s=>s.stemType===role)!);assert(bank.every(Boolean));
      const n=RATE*BED_SECONDS,clipFrames=RATE*1.5,offset=RATE+17,durationMs=1500;
      const [repeatSession]=await dbModule.db.insert(schema.remixSessions).values({projectId:project.id,ownerId:LOCAL_OWNER_ID,name:"Exact source repeat range control",tempoBpm:120,masterVolume:1}).returning();
      const tracks=await dbModule.db.insert(schema.remixTracks).values(bank.map((s,i)=>({remixSessionId:repeatSession.id,stemAssetId:s.id,name:roles[i],sortOrder:i,volume:1,pan:0}))).returning();
      const clips=await dbModule.db.insert(schema.remixClips).values(tracks.map(t=>({remixTrackId:t.id,stemAssetId:t.stemAssetId!,timelineStartMs:0,durationMs,sourceOffsetMs:0,gain:1,tempoSyncEnabled:true,pitchShiftSemitones:0}))).returning();
      const maps=clips.map(c=>{const stem=bank.find(s=>s.id===c.stemAssetId)!;const basic=donorClipTempoMap(durationMs,durationMs,1)!;const map=createPersistedClipTempoMap({clipId:c.id,remixTrackId:c.remixTrackId,stemAssetId:stem.id,sourceAssetId:bedSource.id,sourceChecksumSha256:sha256(bedOriginal),stemChecksumSha256:stem.checksumSha256!,sourceOffsetMs:0,timelineStartMs:0,durationMs,sessionTempoBpm:120,baseStretchRatio:1,map:{...basic,uniformStretchRatio:1,preparedRole:{sourceFrames:n,preparedFrames:n,timelineStartFrame:0,clipFrames,pitchSemitones:0,taper:true,nativeRepeatStartFrame:offset}}});assert(map);return map;});
      const hop=44,instantMixContract=makeInstantMixContract({hop,depth:new Float32Array(Math.ceil(clipFrames/hop))},RATE,clipFrames,0,[]);
      const [version]=await dbModule.db.insert(schema.remixVersions).values({remixSessionId:repeatSession.id,createdById:LOCAL_OWNER_ID,name:"Exact native repeat range",snapshot:JSON.stringify({...repeatSession,tracks:tracks.map(t=>({...t,clips:clips.filter(c=>c.remixTrackId===t.id)})),automation:[],mashupPlan:{clipTimingMaps:maps,instantMixContract}})}).returning();
      const studioRoute=await import("../../../../remixes/[id]/route"),reopened=await studioRoute.GET(new Request(`http://localhost/api/remixes/${repeatSession.id}`),{params:Promise.resolve({id:repeatSession.id})});assert.equal(reopened.status,200);const state=await reopened.json();
      const assetsRoute=await import("../../../../assets/[id]/route"),sum=new Float32Array(clipFrames*2);let ranges=0;
      for(const role of roles){const t=state.tracks.find((r:any)=>r.name===role),c=t.clips[0],m=c.localTempoMap,p=m.preparedRole;assert.equal(p.nativeRepeatStartFrame,offset);const stem=bedStemFixtures.find(x=>x.stemType===role)!;const decoded=decodeWav16(stem.wav);assert.ok(decoded);const all=cropPreparedRole(decoded.samples,p,0,clipFrames);assert.ok(all);for(let i=0;i<all.length;i++)sum[i]+=all[i]!;
        const url=new URL(`http://localhost/api/assets/${t.stemAssetId}`);url.searchParams.set("nativeClip",c.id);url.searchParams.set("fromFrame","0");url.searchParams.set("toFrame","1024");url.searchParams.set("preparedBinding",preparedRangeSourceBinding(m)!);url.searchParams.set("expectedVersion",String(state.remix.version));
        const response=await assetsRoute.GET(new Request(url),{params:Promise.resolve({id:t.stemAssetId})});assert.equal(response.status,200);assert.deepEqual(new Float32Array(await response.arrayBuffer()),all.slice(0,2048));ranges++;
      }
      const [job]=await dbModule.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:repeatSession.id,remixVersionId:version.id,requestedById:LOCAL_OWNER_ID,status:"queued",stage:"queued",idempotencyKey:randomUUID(),format:"wav",sampleRate:RATE,channels:2}).returning();
      const worker=await import("@workspace/arena/lib/waveyard/worker-local/export");await worker.handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:repeatSession.id,remixVersionId:version.id,format:"wav"});
      const media=await (await import("../../../../exports/[id]/media/route")).GET(new Request(`http://localhost/api/exports/${job.id}/media`),{params:Promise.resolve({id:job.id})});assert.equal(media.status,200);const wave=decodeWav16(new Uint8Array(await media.arrayBuffer()));assert.ok(wave);assert.equal(wave.frames,clipFrames);let error=0;for(let i=0;i<sum.length;i++)error+=Math.abs(sum[i]!-wave.samples[i]!);const delta=error/sum.length*32768;assert.ok(delta<=2,`exact repeat source export mean delta ${delta}`);
      console.log(JSON.stringify({nativeBackingRepeatDbControl:{coldRead:true,rangeChecks:ranges,sourceStartFrame:offset,exportFrames:wave.frames,meanSampleLevelDelta:delta}}));
      return;
    }
    assert.equal(planBody.bed?.source, "separated", "the plan must report the separated bed");
    assert.equal(planBody.evidence?.vocals.vocalPhrases.status, "measured",
      "the plan response must expose the current persisted vocal activity used by the planner");
    assert.equal(planBody.evidence?.bed.drumEvents.status, "measured",
      "the plan response must expose current persisted drum evidence");
    assert.equal(planBody.evidence?.bed.bassAttacks.status, "measured",
      "the plan response must expose current persisted bass-attack evidence");
    if (!realFixture) assert.equal(planBody.evidence?.bed.drumEvents.persistence, "database");
    if (!realFixture) assert.equal(
      planBody.evidence?.bed.bassAttacks.persistence,
      "database",
      JSON.stringify(planBody.evidence?.bed.bassAttacks),
    );
    if (!realFixture) assert.ok(planBody.bed?.warning.length, "the plan must explain leakage honestly");
    assert.ok(planBody.plan && planBody.plan.durationMs > 0, "the production planner must return an arrangement");
    if (!realFixture) {
      // The planner only sees tempo numbers that survived persistence. If the
      // pulse family (the octave alternatives of a measured tempo) were dropped
      // on the way from the database to the profile, a hats-heavy track stored
      // an octave high would halve or double the vocal's stretch and no unit
      // test would notice. Assert the production loader still carries it.
      const { loadSourceProfile: loadProfile } = await import("@workspace/arena/lib/waveyard/studio/mashup-sources");
      const loadedBed = await loadProfile(project.id, bedSource.id, "instrumental", dbModule.db, { separationJobId: bedJob.id });
      assert.ok(loadedBed?.bpm && loadedBed.bpmCandidates && loadedBed.bpmCandidates.length > 0,
        "the persisted-tempo profile must expose its pulse family so octave ambiguity stays resolvable");
      assert.equal(loadedBed.bpmCandidates[0], loadedBed.bpm,
        "the measured tempo must remain the first candidate for existing consumers");
      const persistedDrumAlignment = planBody.plan.rationale.find((line) =>
        line.includes("overlap measured drum transients") && line.includes("overlap low-band bass attacks"));
      assert.ok(persistedDrumAlignment, "the plan must report measured vocal-to-groove comparisons");
      assert.match(
        persistedDrumAlignment,
        /\d+\/\d+ (?:coarse vocal-activity interval starts|pitch-continuity run starts|combined vocal-activity and pitch-run starts) overlap measured drum transients/,
        "the route must report its available persisted vocal timing intervals against measured drum events",
      );
      assert.match(persistedDrumAlignment, /\d+\/\d+ overlap low-band bass attacks/,
        "the route must report persisted bass events without treating every attack as a preferred vocal onset");
       assert.ok(persistedDrumAlignment.includes("transient coincidences alone do not shift this passage-entry fallback"),
        "the route must not optimize entry timing on transient coincidence without a matching musical passage");
    } else {
      assert.equal(planBody.evidence?.bed.bassAttacks.persistence, "database",
        "the real-track plan must use events persisted by the local bass-analysis worker");
      assert.equal(typeof realPersistedBassAttackCount, "number");
      const realArrangement = planBody.plan.arrangement;
      assert.ok(realArrangement, "the real separated-stem route must produce a full-track placement decision");
      assert.equal(realArrangement.continuousUnitsPlaced, realArrangement.unitsTotal,
        "the continuous baseline must retain every eligible vocal unit");
      assert.equal(realArrangement.coherentUnitsPlaced, realArrangement.unitsTotal,
        "the whole-body candidate must retain every eligible vocal unit");
      assert.equal(realArrangement.unitsSkipped, 0,
        "no voice-bearing unit may be silently lost when a full placement fits");
      assert.ok(realArrangement.selected === "coherent-overlay" || realArrangement.selected === "continuous-overlay",
        "the real evidence may move the full vocal body only when paired musical evidence earns the move; otherwise retain the continuous entry");
      assert.ok(planBody.evidence?.vocals.tempo,
        "the route exposes tempo evidence used to synchronize the donor");
      assert.equal(planBody.evidence?.vocals.tempo.persistence, "request");
      assert.equal(planBody.evidence?.vocals.tempo.subject, "separated-stem");
      assert.equal(planBody.evidence?.vocals.tempo.stemType, "drums",
        "the donor's isolated drums, rather than a low-confidence full mix, establish its pulse");
      assert.equal(planBody.evidence?.bed.tempo.subject, "separated-stem");
      assert.equal(planBody.evidence?.bed.tempo.stemType, "drums",
        "the bed tempo also comes from its isolated drums");
      for (const timingEvidence of [planBody.evidence.vocals.tempo, planBody.evidence.bed.tempo]) {
        assert.ok(timingEvidence.stemAssetId, "the timing source identifies the exact separated stem asset");
        assert.match(timingEvidence.stemChecksumSha256 ?? "", /^[a-f0-9]{64}$/,
          "the request-time timing evidence carries the validated stem checksum");
      }
      for (const timingEvidence of [planBody.evidence.vocals.beatGrid, planBody.evidence.bed.beatGrid]) {
        assert.equal(timingEvidence.subject, "separated-stem",
          "paired beat alignment uses both tracks' isolated drum grids");
        assert.equal(timingEvidence.stemType, "drums");
      }
      assert.equal(realArrangement.evidence.pairedBeatGrids, true);
      assert.ok(realArrangement.pairedBeatPhaseFit);
      assert.ok(realArrangement.baselineBeatPhaseFit);
      assert.ok(realArrangement.pairedBeatPhaseFit.score >= realArrangement.baselineBeatPhaseFit.score - 0.01,
        "the chosen full-body alignment must not worsen paired donor/bed beat phase");
      assert.ok(planBody.plan.rationale.some((line) => line.includes("paired beat-grid fit")));
      assert.ok(planBody.plan.vocalsStretchRatio > 0.84 && planBody.plan.vocalsStretchRatio < 0.91,
        "the actual approximately 110 BPM donor is time-matched to the approximately 126 BPM bed");
      assert.equal(planBody.plan.segments.length, 1,
        "the mix preserves the full vocal flow as one clip instead of producing dozens of choppy fragments");
      assert.ok(realArrangement.placements.length >= 30);
      assert.ok(Math.abs(
        (realArrangement.placements.at(-1)!.bedStartMs - realArrangement.placements[0]!.bedStartMs)
        - Math.round(
          (realArrangement.placements.at(-1)!.donorFromMs - realArrangement.placements[0]!.donorFromMs)
          * planBody.plan.vocalsStretchRatio,
        ),
      ) <= 1, "all voice-active windows keep one global source-relative timing map after tempo stretch, within 1 ms rounding");
      assert.ok(planBody.plan.segments.every((segment) =>
        segment.crossfadeMs * 2 <= segment.mashupEndMs - segment.mashupStartMs),
      "every planned clip's two fades must fit within its own timeline span so the real Studio can save it");
      assert.equal(planBody.plan.vocalsPitchSemitones, 0,
        "low-confidence keys must not trigger an automatic pitch transform");
      assert.ok(planBody.plan.warnings.some((warning) => warning.includes("Key analysis confidence is below the trusted threshold")));
      assert.ok(planBody.plan.durationMs >= (bedDurationSeconds - 1) * 1000,
        "the arrangement must span essentially the complete instrumental source");
        assert.ok(planBody.plan.rationale.some((line) => line.includes("measured voiced activity")),
          "the production route must load persisted voiced intervals measured from the real isolated vocal");
        if (planBody.plan.passageSearch?.selectedDonorSectionId !== null
          && planBody.plan.passageSearch?.selectedDonorSectionId !== undefined) {
          assert.ok(planBody.plan.rationale.some((line) => line.includes("aligned voice-bearing donor section")),
            "a selected full-track passage must explain its measured donor-to-bed section alignment");
        } else {
          assert.ok(planBody.plan.rationale.some((line) => line.includes("measured bed beat")),
            "the evidence-insufficient fallback must retain the persisted trusted bed beat grid");
        }
        assert.ok(planBody.plan.rationale.some((line) => line.includes("word, syllable, and lyrical-meaning timing are not analyzed")),
          "the plan must distinguish voicing activity from lyric understanding");
        realGrooveTimingSummary = planBody.plan.rationale.find((line) =>
          line.includes("coarse vocal-activity interval starts overlap")
          || line.includes("combined vocal-activity and pitch-run starts overlap")
          || line.includes("pitch-continuity run starts overlap"),
        ) ?? null;
        assert.ok(realGrooveTimingSummary,
          "the real-stem plan must compare measured vocal activity with separated drum and bass attacks");
        assert.ok(realGrooveTimingSummary.includes("measured drum transients"));
        assert.ok(realGrooveTimingSummary.includes("low-band bass attacks"));
        assert.ok(realSectionPassageEvidence?.vocals.fingerprintCount,
          "the real donor's full-track section worker must persist source-bound passage fingerprints");
        assert.ok(realSectionPassageEvidence?.bed.fingerprintCount,
          "the real bed's full-track section worker must persist source-bound passage fingerprints");
        assert.ok(planBody.plan.passageSearch,
          "the production response must expose the whole-track donor passage evaluation");
        assert.equal(
          planBody.plan.passageSearch.evaluations.length,
          planBody.plan.passageSearch.evaluatedDonorPassageCount,
          "every voice-bearing donor section must have an explicit outcome, not only the selected passage",
        );
        const rankedPassages = planBody.plan.passageSearch.evaluations.filter(
          (evaluation) => (evaluation.rankedBedCandidates?.length ?? 0) > 0,
        );
        assert.equal(rankedPassages.length, planBody.plan.passageSearch.rankableDonorPassageCount,
          "the production API must expose every feasible ranking, without inventing one for missing evidence");
        if (rankedPassages.length === 0) {
          assert.equal(planBody.plan.passageSearch.selectedDonorSectionId, null);
          assert.equal(planBody.plan.passageSearch.selectedBedSectionId, null);
          assert.ok(planBody.plan.passageSearch.evaluations.every(evaluation => !evaluation.selected),
            "an evidence-limited fallback must not claim a selected passage");
          assert.match(JSON.stringify(planBody.plan), /fallback/,
            "absence of comparable passages must be explained instead of blocking the real render/export");
        }
        for (const evaluation of rankedPassages) {
          const rankedCandidates = evaluation.rankedBedCandidates!;
          assert.deepEqual(
            rankedCandidates.map((candidate) => candidate.rank),
            rankedCandidates.map((_, index) => index + 1),
            "the full feasible candidate ranking must survive production serialization in consecutive order",
          );
          assert.equal(
            rankedCandidates.filter((candidate) => candidate.selected).length,
            1,
            "each ranked donor passage must identify exactly one candidate selected by the existing planner",
          );
          assert.equal(
            rankedCandidates[0]?.selected,
            true,
            "the selected candidate must remain first without rescoring or reordering the rest");
          assert.ok(
            rankedCandidates.every(
              (candidate) =>
                /^[a-f0-9]{64}$/i.test(candidate.bedSourceSha256 ?? "")
                && candidate.bedSectionId.length > 0
                && Number.isFinite(candidate.relativeScore),
            ),
            "every ranked candidate must retain source identity, passage identity and its measured score",
          );
        }
        const passageDecision = planBody.plan.rationale.find((line) =>
          line.includes("aligned voice-bearing donor section")
          || line.includes("no voice-bearing donor passage"),
        );
        assert.ok(passageDecision,
          `the real pair must report its measured passage decision: ${JSON.stringify({ rationale: planBody.plan.rationale, warnings: planBody.plan.warnings })}`);
        if (planBody.plan.passageSearch.selectedDonorSectionId !== null) {
          assert.ok(planBody.plan.warnings.some((warning) =>
            warning.includes("relative evidence ranking") && warning.includes("not calibrated or listener-validated"),
          ), "a selected real passage must remain an audition candidate, not a sound-quality claim");
        } else {
          assert.ok(planBody.plan.warnings.some((warning) =>
            warning.includes("measured-beat fallback"),
          ), "when real evidence is insufficient, produce the mashup at the safe measured-beat fallback");
        }
    }
    const realSourceAnalyses = realFixture
      ? await dbModule.db.select({
        sourceAssetId: schema.sourceAnalyses.sourceAssetId,
        status: schema.sourceAnalyses.status,
        analysisEngine: schema.sourceAnalyses.analysisEngine,
        analysisEngineVersion: schema.sourceAnalyses.analysisEngineVersion,
        sourceChecksumSha256: schema.sourceAnalyses.sourceChecksumSha256,
        bpm: schema.sourceAnalyses.bpm,
        bpmConfidence: schema.sourceAnalyses.bpmConfidence,
        musicalKey: schema.sourceAnalyses.musicalKey,
        keyConfidence: schema.sourceAnalyses.keyConfidence,
      }).from(schema.sourceAnalyses).where(inArray(schema.sourceAnalyses.sourceAssetId, [vocalsSource.id, bedSource.id]))
      : [];
    if (realFixture) {
      assert.equal(realSourceAnalyses.length, 2,
        "the production route must persist analysis for both real original tracks");
      for (const analysis of realSourceAnalyses) {
        assert.equal(analysis.status, "complete");
        assert.ok(analysis.bpm !== null && Number.isFinite(analysis.bpm) && analysis.bpm > 0,
          "full real-song route analysis must produce a measured BPM");
        assert.ok(analysis.musicalKey, "full real-song route analysis must produce a measured key");
        const expectedChecksum = analysis.sourceAssetId === vocalsSource.id ? sha256(vocalsOriginal) : sha256(bedOriginal);
        const reference = analysisReference?.tracks?.find((track) => track.sourceChecksumSha256 === expectedChecksum);
        assert.ok(reference, "the route result must be comparable to the independently recorded full-track analysis");
        assert.equal(analysis.analysisEngine, reference.analysisEngine);
        assert.equal(analysis.analysisEngineVersion, reference.analysisEngineVersion);
        assert.ok(reference.bpm !== null && Number.isFinite(reference.bpm));
        assert.ok(Math.abs(analysis.bpm - reference.bpm) <= 0.1,
          `route BPM ${analysis.bpm} should match full-track reference ${reference.bpm}`);
        if ((reference.keyConfidence ?? 0) >= 0.5) {
          assert.equal(analysis.musicalKey, reference.musicalKey,
            "high-confidence measured keys should agree with full-track analysis");
        }
      }
      assert.equal(
        realSourceAnalyses.find((analysis) => analysis.sourceAssetId === vocalsSource.id)?.sourceChecksumSha256,
        sha256(vocalsOriginal),
        "the donor analysis must be tied to the exact original file bytes",
      );
      assert.equal(
        realSourceAnalyses.find((analysis) => analysis.sourceAssetId === bedSource.id)?.sourceChecksumSha256,
        sha256(bedOriginal),
        "the bed analysis must be tied to the exact original file bytes",
      );
    }

    if (realFixture) {
      const bassFixture = bedStemFixtures.find((stem) => stem.stemType === "bass");
      assert.ok(bassFixture, "the real bed fixture must include its separated bass stem");
      const [bassStemAsset] = await dbModule.db.select({
        id: schema.stemAssets.id,
      }).from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.stemType, "bass"),
      ));
      assert.ok(bassStemAsset);
      await dbModule.db.update(schema.stemAssets)
        .set({ checksumSha256: "stale-bass-stem-checksum" })
        .where(eq(schema.stemAssets.id, bassStemAsset.id));
      const staleBassPlanResponse = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "plan",
            vocalsSourceId: vocalsSource.id,
            instrumentalSourceId: bedSource.id,
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(staleBassPlanResponse.status, 200);
      const staleBassPlan = await staleBassPlanResponse.json() as {
        plan?: { rationale: string[]; warnings: string[] };
      };
      assert.ok(staleBassPlan.plan?.warnings.some((warning) => warning.includes("bass stem checksum does not match")),
        "bass attack evidence must fail closed when its saved checksum no longer matches the file");
      assert.ok(staleBassPlan.plan?.rationale.some((line) => line.includes("unavailable overlap low-band bass attacks")),
        "a stale bass stem must not contribute event matches");
      await dbModule.db.update(schema.stemAssets)
        .set({ checksumSha256: sha256(bassFixture.wav) })
        .where(eq(schema.stemAssets.id, bassStemAsset.id));
    }

    if (realFixture && realVocalAnalysisId) {
      await dbModule.db.update(schema.vocalAnalyses)
        .set({ stemChecksumSha256: "stale-vocal-stem-checksum" })
        .where(eq(schema.vocalAnalyses.id, realVocalAnalysisId));
      const stalePlanResponse = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "plan",
            vocalsSourceId: vocalsSource.id,
            instrumentalSourceId: bedSource.id,
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(stalePlanResponse.status, 200);
      const stalePlan = await stalePlanResponse.json() as { plan?: { rationale: string[]; warnings: string[] } };
      assert.ok(stalePlan.plan?.warnings.some((warning) => warning.includes("No current isolated-vocal voicing intervals")),
        "stale phrase analysis must be excluded from the plan");
      assert.ok(!stalePlan.plan?.rationale.some((line) => line.includes("measured voiced activity")),
        "a previous vocal-stem checksum must never guide current clip boundaries");
      await dbModule.db.update(schema.vocalAnalyses)
        .set({ stemChecksumSha256: sha256(vocalsStemWav) })
        .where(eq(schema.vocalAnalyses.id, realVocalAnalysisId));
    }

    const compareResponse = await routeModule.POST(
      new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "compare",
          vocalsSourceId: vocalsSource.id,
          instrumentalSourceId: bedSource.id,
        }),
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(compareResponse.status, 200, "the production route must compare the real planner strategies");
    const compareBody = await compareResponse.json() as {
      candidates?: Array<{
        id: string;
        available: boolean;
        unavailableReason?: string;
        plan: {
          alignmentStrategy: string;
          arrangement?: unknown;
          segments: Array<{ mashupStartMs: number; vocalsFromMs: number; localTempoMap?: unknown }>;
          passageSearch?: { selectedDonorSectionId: string | null; selectedBedSectionId: string | null } | null;
        } | null;
      }>;
    };
    assert.deepEqual(
      compareBody.candidates?.map((candidate) => candidate.id),
      ["continuous", "paired-grid", "downbeat", "phrase-aware", "full-length"],
      "all distinct alignment strategies must be returned in a stable presentation order",
    );
    assert.equal(
      compareBody.candidates?.find((candidate) => candidate.id === "full-length") !== undefined,
      true,
      "Full Length must be a selectable strategy, not only an internal planner mode",
    );
    assert.equal(compareBody.candidates?.find((candidate) => candidate.id === "continuous")?.available, true,
      "the continuous fallback must remain available when higher-evidence candidates cannot be proven");
    assert.ok(compareBody.candidates?.find((candidate) => candidate.id === "downbeat")?.unavailableReason,
      "the route must disclose why downbeat alignment is unavailable instead of inventing bar phase");
    const continuousCandidate = compareBody.candidates?.find((candidate) => candidate.id === "continuous");
    assert.ok(continuousCandidate?.plan);
    const continuousPlan = continuousCandidate.plan;

    // Actual production route render of the selected candidate strategy.
    const renderResponse = await routeModule.POST(renderRequest("continuous"), { params: Promise.resolve({ id: project.id }) });
    assert.equal(renderResponse.status, 200, "the render route must succeed");
    assert.match(renderResponse.headers.get("content-type") ?? "", /audio\/wav/);
    assert.equal(renderResponse.headers.get("x-waveyard-alignment-strategy"), "continuous");
    assert.equal(renderResponse.headers.get("x-waveyard-bed-source"), "separated", "the route must use the synthesized bed");
    const bedStemsHeader = (renderResponse.headers.get("x-waveyard-bed-stems") ?? "").split(",").filter(Boolean).sort();
    assert.deepEqual(bedStemsHeader, ["bass", "drums", "other"], "the bed must be drums + bass + other, not vocals");
    const bedWarning = renderResponse.headers.get("x-waveyard-bed-warning");
    if (!realFixture) {
      assert.ok(bedWarning, "the route must expose the leakage warning");
      assert.match(decodeURIComponent(bedWarning!), /leakage/i);
    }

    // Composition default: the donor supplies the vocal only. The donor's own
    // drums/bass/other are NOT added on top of the bed's rhythm section unless
    // the request names them, and the response says so.
    assert.equal(renderResponse.headers.get("x-waveyard-layer-stems"), "",
      "a default render must not layer any donor stem over the bed");
    assert.equal(renderResponse.headers.get("x-waveyard-mix-static-gain-db") !== null, true,
      "the route must report the static mix gain measured from the rendered PCM");
    assert.ok(["active", "not-required"].includes(renderResponse.headers.get("x-waveyard-mix-limiter") ?? ""),
      "the route must report whether the true-peak limiter acted");
    const balanceDb = Number(renderResponse.headers.get("x-waveyard-mix-balance-db"));
    assert.ok(Number.isFinite(balanceDb) && Math.abs(balanceDb) <= 9.0001,
      `the vocal-to-bed balance correction must be measured and bounded, got ${balanceDb}`);
    assert.ok(renderResponse.headers.get("x-waveyard-warning") !== null,
      "each render must carry the measured mix levels as an explicit warning entry");

    // The synthetic donor has a separated vocal but NO drum stem. Asking for
    // its drums is therefore a request this route cannot honour, and the old
    // behaviour — drop the bed's drums on request, find no donor drums, render
    // a mashup with no drum part at all, and still answer 200 — was the bug.
    // Both modes now fail closed and say which half is missing.
    for (const mode of ["replace", "layer", undefined] as const) {
      const unhonourable = await routeModule.POST(
        renderRequest("continuous", { layerStemTypes: ["drums"], ...(mode ? { stemLayerMode: mode } : {}) }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(unhonourable.status, 422,
        `requesting donor drums (${mode ?? "default replace"}) without a donor drum stem must fail closed`);
      assert.equal(unhonourable.headers.get("x-waveyard-replaced-bed-stems"), null,
        "a refused request must not report a replacement it did not perform");
      const body = await unhonourable.json() as { error?: string };
      assert.match(body.error ?? "", /donor/i,
        "the refusal must name the missing donor stem so the user can act on it");
    }

    // Positive replacement/layering cases live below, against fixtures whose
    // donor really has a drum stem and whose bed really has drums to remove.

    const badModeResponse = await routeModule.POST(
      renderRequest("continuous", { layerStemTypes: ["drums"], stemLayerMode: "stack" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(badModeResponse.status, 400);

    // ---------------------------------------------------------------------
    // Fail-closed replacement.
    //
    // A replacement is only legal when BOTH halves are provable: the donor's
    // separable stem exists in its authoritative run, and the bed genuinely
    // has a separate stem of that role to remove. Otherwise the route used to
    // remove the bed's drums on request and then report
    // `x-waveyard-replaced-bed-stems: drums` while the original drums were
    // still audible — or, with a missing donor, leave no drum part at all.
    // ---------------------------------------------------------------------
    const stemAssetIdFor = async (sourceId: string, stemType: string): Promise<string> => {
      const [row] = await dbModule.db.select({ id: schema.stemAssets.id }).from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, sourceId),
        eq(schema.stemAssets.stemType, stemType),
      ));
      assert.ok(row, `fixture must have a ${stemType} stem for source ${sourceId}`);
      return row.id;
    };

    /** Register an extra source with a completed separation run of its own. */
    const addFixtureSource = async (
      label: string,
      stems: Array<{ stemType: FixtureStemType | "instrumental"; seconds: number }>,
      options: { bpm?: number | null; bassHz?: number; drumsHz?: number } = {},
    ) => {
      const audioBytes = encodeWav16(tone([440], Math.max(...stems.map((stem) => stem.seconds)), 0.15), RATE);
      const storageKey = `mashup-fixture/${label}-original.wav`;
      const filePath = path.join(fixtureRoot, `${label}-original.wav`);
      await writeFile(filePath, audioBytes);
      await storage.putFile(storageKey, filePath);
      const [source] = await dbModule.db.insert(schema.sourceAssets).values({
        projectId: project.id,
        originalFilename: `${label}-original.wav`,
        mimeType: "audio/wav",
        storageKey,
        checksumSha256: sha256(audioBytes),
        durationSeconds: Math.max(...stems.map((stem) => stem.seconds)),
        sampleRate: RATE,
        channels: 2,
        codec: "pcm_s16le",
        fileSizeBytes: audioBytes.length,
      }).returning({ id: schema.sourceAssets.id });
      assert.ok(source);
      const [job] = await dbModule.db.insert(schema.processingJobs).values({
        projectId: project.id,
        sourceAssetId: source.id,
        type: "separation",
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: `mashup-${label}-${randomUUID()}`,
        model: "test",
        metadata: JSON.stringify({ sourceChecksumSha256: sha256(audioBytes) }),
        requestedDevice: "cpu",
        resolvedDevice: "cpu",
        completedAt: new Date(),
      }).returning({ id: schema.processingJobs.id });
      assert.ok(job);
      for (const { stemType, seconds } of stems) {
        const stemWav = encodeWav16(tone([
          stemType === "drums" ? options.drumsHz ?? 260 : stemType === "bass" ? options.bassHz ?? 70 : 110,
        ], seconds, 0.1), RATE);
        const stemStorageKey = `mashup-fixture/${label}-${stemType}.wav`;
        const stemPath = path.join(fixtureRoot, `${label}-${stemType}.wav`);
        await writeFile(stemPath, stemWav);
        await storage.putFile(stemStorageKey, stemPath);
        await dbModule.db.insert(schema.stemAssets).values({
          projectId: project.id,
          sourceAssetId: source.id,
          separationJobId: job.id,
          stemType,
          engine: "demucs",
          model: "test",
          modelVersion: "test",
          storageKey: stemStorageKey,
          checksumSha256: sha256(stemWav),
          durationSeconds: seconds,
          sampleRate: RATE,
          channels: 2,
          codec: "wav",
          format: "wav",
          fileSizeBytes: stemWav.length,
        });
      }
      await dbModule.db.insert(schema.sourceAnalyses).values({
        projectId: project.id,
        sourceAssetId: source.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: `mashup-analysis-${randomUUID()}`,
        analysisEngine: "test",
        analysisEngineVersion: "test",
        sourceChecksumSha256: sha256(audioBytes),
        // null means "tempo unverified", which is a real state the export
        // parity rules must handle honestly rather than assume away.
        bpm: options.bpm === undefined ? 120 : options.bpm,
        bpmConfidence: options.bpm === null ? null : 0.9,
        musicalKey: "C major",
        keyConfidence: 0.9,
        beatGrid: options.bpm === null ? null : JSON.stringify([0, 500, 1000, 1500, 2000, 2500, 3000, 3500]),
        beatConfidence: options.bpm === null ? null : 0.9,
        completedAt: new Date(),
      });
      return source.id;
    };

    // A bed whose separation run produced only a single combined
    // `instrumental` stem: nothing can be removed from it.
    const combinedInstrumentalBedId = await addFixtureSource("combined-instrumental-bed", [
      { stemType: "instrumental", seconds: BED_SECONDS },
    ]);
    // A donor with a separated vocal but no drum stem.
    const donorWithoutDrumsId = await addFixtureSource("donor-without-drums", [
      { stemType: "vocals", seconds: VOCAL_SECONDS },
    ]);
    // A bed with drums and other but no bass stem.
    const bedWithoutBassId = await addFixtureSource("bed-without-bass", [
      { stemType: "drums", seconds: BED_SECONDS },
      { stemType: "other", seconds: BED_SECONDS },
    ]);
    // A bed whose separation run produced only a vocal stem, so the bed falls
    // back to its original premixed file: nothing can be removed from it.
    const premixedBedId = await addFixtureSource("premixed-bed", [
      { stemType: "vocals", seconds: BED_SECONDS },
    ]);
    // A 140 BPM donor over a 100 BPM bed: the renderer stretches the donor.
    // Without a clip timing map or tempo sync the export would play it at its
    // native rate, which is a different arrangement from the one rendered.
    const slowBedId = await addFixtureSource("slow-bed", [
      { stemType: "drums", seconds: BED_SECONDS },
      { stemType: "bass", seconds: BED_SECONDS },
      { stemType: "other", seconds: BED_SECONDS },
    ], { bpm: 100 });
    const fastDonorId = await addFixtureSource("fast-donor", [
      { stemType: "vocals", seconds: VOCAL_SECONDS },
      { stemType: "drums", seconds: VOCAL_SECONDS },
    ], { bpm: 140 });
    // Same pair, but the donor's tempo was never analysed.
    const unanalysedDonorId = await addFixtureSource("unanalysed-donor", [
      { stemType: "vocals", seconds: VOCAL_SECONDS },
      { stemType: "drums", seconds: VOCAL_SECONDS },
    ], { bpm: null });

    // A bed with every stem, a donor with drums: the successful case.
    const fullBedId = await addFixtureSource("full-bed", [
      { stemType: "drums", seconds: BED_SECONDS },
      { stemType: "bass", seconds: BED_SECONDS },
      { stemType: "other", seconds: BED_SECONDS },
    ]);
    const donorWithDrumsId = await addFixtureSource("donor-with-drums-and-bass", [
      { stemType: "vocals", seconds: VOCAL_SECONDS },
      { stemType: "drums", seconds: VOCAL_SECONDS },
      { stemType: "bass", seconds: VOCAL_SECONDS },
    ], { bassHz: midiToFrequencyHz(36) });

    // Seed versioned pitch and chord rows on the exact separated stems consumed
    // by the production recommendation loader. The audio frequencies, MIDI
    // labels, source/stem checksums and analysis versions agree: the donor
    // sustains C against a C-major bed, while the retained 70 Hz fixture bass
    // is tracked as C#2 (about 1% frequency difference from the generated tone).
    const seedBassPitch = async (sourceId: string, midiNote: number, durationMs: number) => {
      const [source] = await dbModule.db.select().from(schema.sourceAssets)
        .where(and(eq(schema.sourceAssets.id, sourceId), eq(schema.sourceAssets.projectId, project.id)));
      const [stem] = await dbModule.db.select().from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, sourceId),
        eq(schema.stemAssets.stemType, "bass"),
      ));
      assert.ok(source && stem);
      const [analysis] = await dbModule.db.insert(schema.bassAnalyses).values({
        projectId: project.id,
        sourceAssetId: sourceId,
        stemAssetId: stem.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: bassAnalysisIdempotencyKey(stem.id),
        analysisEngine: LOCAL_BASS_ANALYSIS_ENGINE,
        analysisEngineVersion: LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: source.checksumSha256,
        stemChecksumSha256: stem.checksumSha256,
        startedAt: new Date(),
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning({ id: schema.bassAnalyses.id });
      assert.ok(analysis);
      await dbModule.db.insert(schema.bassPitchSegments).values([{
        bassAnalysisId: analysis.id,
        segmentIndex: 0,
        startMs: 0,
        endMs: durationMs,
        midiNote,
        frequencyHz: midiToFrequencyHz(midiNote),
        confidence: 0.95,
      }]);
      return stem;
    };
    await seedBassPitch(fullBedId, 37, BED_SECONDS * 1000);
    await seedBassPitch(donorWithDrumsId, 36, VOCAL_SECONDS * 1000);

    const [bedChordStem] = await dbModule.db.select().from(schema.stemAssets).where(and(
      eq(schema.stemAssets.projectId, project.id),
      eq(schema.stemAssets.sourceAssetId, fullBedId),
      eq(schema.stemAssets.stemType, "other"),
    ));
    const [fullBedSource] = await dbModule.db.select().from(schema.sourceAssets)
      .where(and(eq(schema.sourceAssets.id, fullBedId), eq(schema.sourceAssets.projectId, project.id)));
    assert.ok(bedChordStem && fullBedSource);
    const [bedHarmonyAnalysis] = await dbModule.db.insert(schema.stemHarmonyAnalyses).values({
      projectId: project.id,
      sourceAssetId: fullBedId,
      stemAssetId: bedChordStem.id,
      status: "complete",
      stage: "complete",
      attempts: 1,
      idempotencyKey: stemHarmonyAnalysisIdempotencyKey(bedChordStem.id),
      analysisEngine: LOCAL_STEM_HARMONY_ANALYSIS_ENGINE,
      analysisEngineVersion: LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: fullBedSource.checksumSha256,
      stemChecksumSha256: bedChordStem.checksumSha256,
      startedAt: new Date(),
      analyzedAt: new Date(),
      completedAt: new Date(),
    }).returning({ id: schema.stemHarmonyAnalyses.id });
    assert.ok(bedHarmonyAnalysis);
    await dbModule.db.insert(schema.stemHarmonyEvents).values([{
      stemHarmonyAnalysisId: bedHarmonyAnalysis.id,
      eventIndex: 0,
      startMs: 0,
      endMs: BED_SECONDS * 1000,
      root: "C",
      quality: "major",
      confidence: 0.95,
    }]);

    /**
     * Sources for the end-to-end musical acceptance (see ACCEPTANCE above).
     * Same bookkeeping as `addFixtureSource`, but each role gets its own
     * frequency and the percussive roles get real section structure.
     */
    const addAcceptanceSource = async (
      label: string,
      stems: Array<{ stemType: FixtureStemType; pcm: Int16Array }>,
      /**
       * The saved analysis for this source. It is the source's own verified
       * clock, so a fixture can declare a tempo that differs from the pulse
       * its audio carries.
       */
      analysis: { bpm?: number; bpmConfidence?: number } = {},
    ) => {
      const longest = stems.reduce((max, stem) => Math.max(max, stem.pcm.length), 0);
      const audioPcm = new Int16Array(longest);
      for (const stem of stems) for (let i = 0; i < stem.pcm.length; i += 1) audioPcm[i] = Math.max(-32768, Math.min(32767, audioPcm[i]! + stem.pcm[i]!));
      const audioBytes = encodeInt16Wav(audioPcm);
      const storageKey = `mashup-fixture/${label}-original.wav`;
      const filePath = path.join(fixtureRoot, `${label}-original.wav`);
      await writeFile(filePath, audioBytes);
      await storage.putFile(storageKey, filePath);
      const [source] = await dbModule.db.insert(schema.sourceAssets).values({
        projectId: project.id,
        originalFilename: `${label}-original.wav`,
        mimeType: "audio/wav",
        storageKey,
        checksumSha256: sha256(audioBytes),
        durationSeconds: longest / 2 / RATE,
        sampleRate: RATE,
        channels: 2,
        codec: "pcm_s16le",
        fileSizeBytes: audioBytes.length,
      }).returning({ id: schema.sourceAssets.id });
      assert.ok(source);
      const [job] = await dbModule.db.insert(schema.processingJobs).values({
        projectId: project.id,
        sourceAssetId: source.id,
        type: "separation",
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: `mashup-${label}-${randomUUID()}`,
        model: "test",
        metadata: JSON.stringify({ sourceChecksumSha256: sha256(audioBytes) }),
        requestedDevice: "cpu",
        resolvedDevice: "cpu",
        completedAt: new Date(),
      }).returning({ id: schema.processingJobs.id });
      assert.ok(job);
      for (const { stemType, pcm } of stems) {
        const stemWav = encodeInt16Wav(pcm);
        const stemStorageKey = `mashup-fixture/${label}-${stemType}.wav`;
        const stemPath = path.join(fixtureRoot, `${label}-${stemType}.wav`);
        await writeFile(stemPath, stemWav);
        await storage.putFile(stemStorageKey, stemPath);
        await dbModule.db.insert(schema.stemAssets).values({
          projectId: project.id,
          sourceAssetId: source.id,
          separationJobId: job.id,
          stemType,
          engine: "demucs",
          model: "test",
          modelVersion: "test",
          storageKey: stemStorageKey,
          checksumSha256: sha256(stemWav),
          durationSeconds: pcm.length / 2 / RATE,
          sampleRate: RATE,
          channels: 2,
          codec: "wav",
          format: "wav",
          fileSizeBytes: stemWav.length,
        });
      }
      const analysisBpm = analysis.bpm ?? ACCEPTANCE.bpm;
      await dbModule.db.insert(schema.sourceAnalyses).values({
        projectId: project.id,
        sourceAssetId: source.id,
        status: "complete",
        stage: "complete",
        attempts: 1,
        idempotencyKey: `mashup-analysis-${randomUUID()}`,
        analysisEngine: "test",
        analysisEngineVersion: "test",
        sourceChecksumSha256: sha256(audioBytes),
        bpm: analysisBpm,
        bpmConfidence: analysis.bpmConfidence ?? 0.9,
        musicalKey: "C major",
        keyConfidence: 0.9,
        beatGrid: JSON.stringify(
          Array.from({ length: Math.floor((longest / 2 / RATE) * (analysisBpm / 60)) + 1 },
            (_, beat) => Math.round(beat * (60 / analysisBpm) * 1000)),
        ),
        beatConfidence: 0.9,
        completedAt: new Date(),
      });
      return source.id;
    };

    accTrace("fixtures:acceptance-start");
    const acceptanceBedId = await addAcceptanceSource("acceptance-bed", [
      { stemType: "drums", pcm: percussiveStem(ACCEPTANCE.originalBedDrumsHz, ACCEPTANCE.bedSeconds) },
      { stemType: "bass", pcm: sustainedStem(ACCEPTANCE.bedBassHz, ACCEPTANCE.bedSeconds) },
      // Retained melodic/percussive layer enters at 4s. When the bed drums are
      // removed, derive the entry from this bed-clock event, not from donor
      // samples that happen to start at sample zero.
      { stemType: "other", pcm: percussiveStem(ACCEPTANCE.bedOtherHz, ACCEPTANCE.bedSeconds, { leadInSeconds: 4, amplitude: 0.2 }) },
    ]);
    // The same composition, but with a quiet intro: percussion and pads are
    // silent for the first 8s while the bass holds. The vocal must NOT enter at
    // zero here — that is what makes the zero entry in the case above a
    // measurement rather than a default.
    const introBedId = await addAcceptanceSource("acceptance-intro-bed", [
      { stemType: "drums", pcm: percussiveStem(ACCEPTANCE.introBedDrumsHz, ACCEPTANCE.bedSeconds, { leadInSeconds: ACCEPTANCE.introSeconds }) },
      { stemType: "bass", pcm: sustainedStem(ACCEPTANCE.bedBassHz, ACCEPTANCE.bedSeconds) },
      { stemType: "other", pcm: percussiveStem(ACCEPTANCE.bedOtherHz, ACCEPTANCE.bedSeconds, { leadInSeconds: ACCEPTANCE.introSeconds, amplitude: 0.2 }) },
    ]);
    // A real separation emits every stem at the source's full length, so the
    // vocal stem is padded to the donor source length with silence after the
    // vocal body. That is also the honest shape for the bed-outlasts-vocal case:
    // 8s of vocal inside a 16s donor inside a 32s bed.
    const acceptanceVocalStem = sustainedStem(ACCEPTANCE.donorVocalHz, ACCEPTANCE.donorVocalSeconds, 0.2);
    const acceptanceVocalPadded = new Int16Array(Math.round(ACCEPTANCE.donorDrumsSeconds * RATE) * 2);
    acceptanceVocalPadded.set(acceptanceVocalStem, 0);
    const acceptanceVocalId = await addAcceptanceSource("acceptance-vocal", [
      { stemType: "vocals", pcm: acceptanceVocalPadded },
      {
        stemType: "drums",
        pcm: percussiveStem(ACCEPTANCE.donorDrumsHz, ACCEPTANCE.donorDrumsSeconds, {
          beatsPerBar: 4,
          barsPerSection: 2,
          amplitude: 0.45,
        }),
      },
    ]);

    accTrace("fixtures:acceptance-done");
    /**
     * Two beds whose retained backing reads a DIFFERENT pulse than the bed's
     * own verified clock.
     *
     * The bed's clock is the pulse its drums carry (the route trusts
     * checksum-verified isolated-drum timing), and the retained melodic layer
     * carries the other pulse. Replacing the drums must not let that weaker
     * retained reading replace the verified clock: the retained stems are
     * part of the same recording, so the recording did not change tempo.
     */
    const CONFLICT = { fastBpm: 121.998, slowBpm: 80.75 } as const;
    // The retained backing reads a SLOWER pulse than the verified bed clock.
    const slowRetainedBedId = await addAcceptanceSource("conflict-slow-retained-bed", [
      { stemType: "drums", pcm: percussiveStem(ACCEPTANCE.originalBedDrumsHz, ACCEPTANCE.bedSeconds, { bpm: CONFLICT.fastBpm }) },
      { stemType: "bass", pcm: sustainedStem(ACCEPTANCE.bedBassHz, ACCEPTANCE.bedSeconds) },
      {
        stemType: "other",
        // A dense retained layer: its pulse has to be measurable, otherwise the
        // regression would pass because nothing was measured at all.
        pcm: percussiveStem(ACCEPTANCE.bedOtherHz, ACCEPTANCE.bedSeconds, {
          bpm: CONFLICT.slowBpm,
          amplitude: 0.2,
          barsPerSection: 100,
        }),
      },
    ], { bpm: CONFLICT.fastBpm });
    // The retained backing reads a FASTER pulse than the verified bed clock.
    const fastRetainedBedId = await addAcceptanceSource("conflict-fast-retained-bed", [
      { stemType: "drums", pcm: percussiveStem(ACCEPTANCE.originalBedDrumsHz, ACCEPTANCE.bedSeconds, { bpm: CONFLICT.slowBpm }) },
      { stemType: "bass", pcm: sustainedStem(ACCEPTANCE.bedBassHz, ACCEPTANCE.bedSeconds) },
      {
        stemType: "other",
        pcm: percussiveStem(ACCEPTANCE.bedOtherHz, ACCEPTANCE.bedSeconds, {
          bpm: CONFLICT.fastBpm,
          amplitude: 0.2,
          barsPerSection: 100,
        }),
      },
    ], { bpm: CONFLICT.slowBpm });
    // Donors that carry the same verified clock as their bed, so the only
    // disagreement under test is the retained backing's pulse.
    const slowRetainedDonorId = await addFixtureSource("conflict-slow-retained-donor", [
      { stemType: "vocals", seconds: ACCEPTANCE.donorVocalSeconds },
      { stemType: "drums", seconds: ACCEPTANCE.donorDrumsSeconds },
    ], { bpm: CONFLICT.fastBpm });
    const fastRetainedDonorId = await addFixtureSource("conflict-fast-retained-donor", [
      { stemType: "vocals", seconds: ACCEPTANCE.donorVocalSeconds },
      { stemType: "drums", seconds: ACCEPTANCE.donorDrumsSeconds },
    ], { bpm: CONFLICT.slowBpm });
    const stemIdForAcceptance = async (sourceId: string, stemType: FixtureStemType) => {
      const [row] = await dbModule.db.select().from(schema.stemAssets).where(and(
        eq(schema.stemAssets.projectId, project.id),
        eq(schema.stemAssets.sourceAssetId, sourceId),
        eq(schema.stemAssets.stemType, stemType),
      ));
      assert.ok(row, `the acceptance fixture must have a ${stemType} stem`);
      return row!.id;
    };
    const acceptanceDonorDrumsStemId = await stemIdForAcceptance(acceptanceVocalId, "drums");
    const acceptanceBedDrumsStemId = await stemIdForAcceptance(acceptanceBedId, "drums");

    const renderPair = (vocalsId: string, instrumentalId: string, extra: Record<string, unknown>) =>
      new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "render",
          vocalsSourceId: vocalsId,
          instrumentalSourceId: instrumentalId,
          alignmentStrategy: "continuous",
          ...extra,
        }),
      });

    if (!realFixture) {
      // Synthetic engineering check for the new, bounded two-source tempo
      // path. It does not assert that these tones constitute real music.
      const jointVocalId = await addFixtureSource("joint-tempo-vocal", [
        { stemType: "vocals", seconds: 4 },
        { stemType: "drums", seconds: 4 },
        { stemType: "bass", seconds: 4 },
        { stemType: "other", seconds: 4 },
      ], { bpm: 104 });
      const jointBedId = await addFixtureSource("joint-tempo-bed", [
        { stemType: "drums", seconds: 8 },
        { stemType: "bass", seconds: 8 },
        { stemType: "other", seconds: 8 },
      ], { bpm: 100 });
      const params = { params: Promise.resolve({ id: project.id }) };
      const jointPlanResponse = await routeModule.POST(renderPair(jointVocalId, jointBedId, { action: "plan" }), params);
      assert.equal(jointPlanResponse.status, 200);
      const jointPlan = await jointPlanResponse.json() as { plan: MashupPlanShape & { bedStretchRatio?: number } };
      assert.ok(jointPlan.plan.bedStretchRatio && jointPlan.plan.bedStretchRatio < 1);
      assert.ok(Math.abs(jointPlan.plan.masterBpm - 102) < 0.01);
      const jointRenderResponse = await routeModule.POST(renderPair(jointVocalId, jointBedId, {}), params);
      assert.equal(jointRenderResponse.status, 200);
      const jointRender = decodeWav16(new Uint8Array(await jointRenderResponse.arrayBuffer()));
      assert.ok(jointRender);
      assert.ok(Math.abs(jointRender!.frames / RATE * 1000 - jointPlan.plan.durationMs) < 15);
      const jointSaveResponse = await routeModule.POST(renderPair(jointVocalId, jointBedId, { action: "save" }), params);
      assert.equal(jointSaveResponse.status, 201, `shared-tempo save: ${await jointSaveResponse.clone().text()}`);
      const jointSaved = await jointSaveResponse.json() as { remix: { id: string }; version: { id: string } };
      const [jointVersion] = await dbModule.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id, jointSaved.version.id));
      assert.ok(jointVersion);
      const jointSnapshot = JSON.parse(jointVersion.snapshot) as { mashupPlan: { clipTimingMaps: Array<{ stemAssetId: string; baseStretchRatio: number }> } };
      const jointBedStems = await dbModule.db.select().from(schema.stemAssets).where(eq(schema.stemAssets.sourceAssetId, jointBedId));
      assert.equal(jointSnapshot.mashupPlan.clipTimingMaps.filter((map) =>
        jointBedStems.some((stem) => stem.id === map.stemAssetId)).length, jointBedStems.length,
      "every retained bed stem must carry the rendered timeline transformation into export");
      const reopened = await (await import("../../../../remixes/[id]/route")).GET(
        new Request(`http://localhost/api/remixes/${jointSaved.remix.id}`),
        { params: Promise.resolve({ id: jointSaved.remix.id }) },
      );
      assert.equal(reopened.status, 200);
      const [job] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: jointSaved.remix.id,
        remixVersionId: jointSaved.version.id,
        requestedById: (await dbModule.db.select().from(schema.remixSessions)
          .where(eq(schema.remixSessions.id, jointSaved.remix.id)))[0]!.ownerId,
        status: "queued", stage: "queued", idempotencyKey: `joint-tempo-${randomUUID()}`,
        format: "wav", sampleRate: RATE, channels: 2,
      }).returning();
      assert.ok(job);
      await (await import("@workspace/arena/lib/waveyard/worker-local/export")).handleExportJob({
        exportJobId: job.id, projectId: project.id,
        remixSessionId: jointSaved.remix.id, remixVersionId: jointSaved.version.id, format: "wav",
      });
      const exported = await (await import("../../../../exports/[id]/media/route")).GET(
        new Request(`http://localhost/api/exports/${job.id}/media`),
        { params: Promise.resolve({ id: job.id }) },
      );
      assert.equal(exported.status, 200, "the reopened shared-tempo arrangement must export");
      const jointExport = decodeWav16(new Uint8Array(await exported.arrayBuffer()));
      assert.ok(jointExport);
      assert.ok(Math.abs(jointExport!.frames - jointRender!.frames) < RATE / 5,
        "render and reopened export must occupy the same transformed timeline");
      assert.ok(energyAt(jointExport!.samples, 70, 1_000, 2_000) > 0.001,
        "the transformed bed bass must be audible in export");
      // Compare actual PCM, not merely the BPM label or WAV length. Once the
      // vocal has ended, gain differences may remain but bed timing should
      // correlate at the same absolute output positions in both paths.
      let agreement = -1;
      let bestLagFrames = 0;
      const bedOnlyStartFrame = Math.round((jointPlan.plan.segments.at(-1)!.mashupEndMs + 300) * RATE / 1000);
      const bedOnlyEndFrame = Math.min(bedOnlyStartFrame + RATE / 2, jointExport!.frames - RATE / 5);
      assert.ok(bedOnlyEndFrame > bedOnlyStartFrame + RATE / 4, "a bed-only comparison window must exist");
      for (let lag = -440; lag <= 440; lag += 20) {
        let dot = 0;
        let renderPower = 0;
        let exportPower = 0;
        for (let frame = bedOnlyStartFrame; frame < bedOnlyEndFrame; frame += 4) {
          const a = jointRender!.samples[frame * 2] ?? 0;
          const b = jointExport!.samples[(frame + lag) * 2] ?? 0;
          dot += a * b;
          renderPower += a * a;
          exportPower += b * b;
        }
        const correlation = dot / Math.sqrt(renderPower * exportPower);
        if (correlation > agreement) { agreement = correlation; bestLagFrames = lag; }
      }
      assert.ok(agreement > 0.7,
        `the saved/exported bed must track the rendered shared-tempo waveform, not just its duration (best correlation ${agreement}, lag ${bestLagFrames} frames)`);
      const sourceAnalysisBeforeGroove = await dbModule.db.select().from(schema.sourceAnalyses)
        .where(inArray(schema.sourceAnalyses.sourceAssetId, [jointVocalId, jointBedId]));
      for (const [mode, roles] of [
        ["replace", ["drums"]], ["layer", ["drums"]], ["replace", ["bass"]], ["replace", ["drums", "bass"]],
        ["replace", ["other"]], ["layer", ["other"]], ["replace", ["bass", "other"]],
      ] as const) {
        const extra = { layerStemTypes: [...roles], stemLayerMode: mode };
        const response = await routeModule.POST(renderPair(jointVocalId, jointBedId, {
          ...extra, action: "save",
        }), params);
        assert.equal(response.status, 201, `${mode} donor save: ${await response.clone().text()}`);
        const saved = await response.json() as { remix: { id: string }; version: { id: string } };
        const [version] = await dbModule.db.select().from(schema.remixVersions)
          .where(eq(schema.remixVersions.id, saved.version.id));
        const snapshot = JSON.parse(version!.snapshot) as {
          mashupPlan: {
            donorTempoStemIds: string[];
            clipTimingMaps: Array<{ stemAssetId: string; sourceOffsetMs: number; durationMs: number; points: Array<{ sourceMs: number; outputMs: number }> }>;
            crossStemGroove: {
              profiles: Array<{ sourceAssetId: string; evidence: { role: string; status: string; provenance?: { analysisEngine: string; stemAssetId: string; stemChecksumSha256: string } } }>;
              appliedEntryShiftMs: number;
              performanceProtection: unknown[];
            };
          };
        };
        assert.equal(snapshot.mashupPlan.donorTempoStemIds.length, roles.length + 1,
          "every transformed donor contribution, including the lead vocal, needs an export-required timing map");
        assert.ok(snapshot.mashupPlan.crossStemGroove);
        assert.ok(Array.isArray(snapshot.mashupPlan.crossStemGroove.performanceProtection),
          "performance-protection decisions must be preserved in the saved plan");
        assert.equal(snapshot.mashupPlan.crossStemGroove.appliedEntryShiftMs, 0,
          "pure tones do not authorize a groove correction");
        for (const role of roles) {
          assert.ok(snapshot.mashupPlan.crossStemGroove.profiles.some((profile) =>
            profile.sourceAssetId === jointVocalId && profile.evidence.role === role),
          "each selected donor role is reconsidered, including unavailable measurements");
          if (mode === "replace") assert.ok(!snapshot.mashupPlan.crossStemGroove.profiles.some((profile) =>
            profile.sourceAssetId === jointBedId && profile.evidence.role === role),
          "removed bed roles must not survive as composite groove evidence");
          if (role === "other") {
            const melodicProfile = snapshot.mashupPlan.crossStemGroove.profiles.find((profile) =>
              profile.sourceAssetId === jointVocalId && profile.evidence.role === "other")!;
            assert.equal(melodicProfile.evidence.provenance?.analysisEngine, "arena-js-dsp-spectral-attacks");
            assert.ok(melodicProfile.evidence.provenance?.stemAssetId);
            assert.match(melodicProfile.evidence.provenance!.stemChecksumSha256, /^[a-f0-9]{64}$/);
          }
        }
        const donorRows = await dbModule.db.select().from(schema.stemAssets)
          .where(eq(schema.stemAssets.sourceAssetId, jointVocalId));
        for (const type of ["vocals", ...roles]) {
          const stem = donorRows.find((candidate) => candidate.stemType === type);
          assert.ok(stem, `${type} donor stem must be persisted`);
          const map = snapshot.mashupPlan.clipTimingMaps.find((candidate) =>
            candidate.stemAssetId === stem!.id);
          assert.ok(map, `${mode} ${type} donor must have its own persisted map`);
          assert.ok(map.sourceOffsetMs + map.points.at(-1)!.sourceMs <= stem.durationSeconds * 1_000 + 1);
          assert.ok(Math.abs(map.durationMs - map.points.at(-1)!.outputMs) <= 1);
        }
        const reopenedDonor = await (await import("../../../../remixes/[id]/route")).GET(
          new Request(`http://localhost/api/remixes/${saved.remix.id}`),
          { params: Promise.resolve({ id: saved.remix.id }) },
        );
        assert.equal(reopenedDonor.status, 200);
        const [donorJob] = await dbModule.db.insert(schema.exportJobs).values({
          projectId: project.id, remixSessionId: saved.remix.id, remixVersionId: saved.version.id,
          requestedById: job.requestedById, status: "queued", stage: "queued",
          idempotencyKey: `donor-timing-${mode}-${randomUUID()}`,
          format: "wav", sampleRate: RATE, channels: 2,
        }).returning();
        await (await import("@workspace/arena/lib/waveyard/worker-local/export")).handleExportJob({
          exportJobId: donorJob!.id, projectId: project.id,
          remixSessionId: saved.remix.id, remixVersionId: saved.version.id, format: "wav",
        });
        const [completed] = await dbModule.db.select().from(schema.exportJobs)
          .where(eq(schema.exportJobs.id, donorJob!.id));
        assert.equal(completed!.status, "complete", `${mode} mapped donor export must complete`);
        // Deliberately corrupt only this test database's immutable snapshot:
        // a required donor map must not fall through to independent BPM sync.
        const broken = structuredClone(snapshot);
        broken.mashupPlan.clipTimingMaps = broken.mashupPlan.clipTimingMaps.filter((candidate) =>
          !broken.mashupPlan.donorTempoStemIds.includes(candidate.stemAssetId));
        await dbModule.db.update(schema.remixVersions).set({ snapshot: JSON.stringify(broken) })
          .where(eq(schema.remixVersions.id, saved.version.id));
        const [brokenJob] = await dbModule.db.insert(schema.exportJobs).values({
          projectId: project.id, remixSessionId: saved.remix.id, remixVersionId: saved.version.id,
          requestedById: job.requestedById, status: "queued", stage: "queued",
          idempotencyKey: `donor-missing-map-${mode}-${randomUUID()}`,
          format: "wav", sampleRate: RATE, channels: 2,
        }).returning();
        await assert.rejects(
          (await import("@workspace/arena/lib/waveyard/worker-local/export")).handleExportJob({
            exportJobId: brokenJob!.id, projectId: project.id,
            remixSessionId: saved.remix.id, remixVersionId: saved.version.id, format: "wav",
          }),
          /required saved stem timing map/i,
        );
      }
      const sourceAnalysisAfterGroove = await dbModule.db.select().from(schema.sourceAnalyses)
        .where(inArray(schema.sourceAnalyses.sourceAssetId, [jointVocalId, jointBedId]));
      const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
      assert.deepEqual(byId(sourceAnalysisAfterGroove), byId(sourceAnalysisBeforeGroove),
        "replacements/layers must not discard or rewrite valid source analysis");
      const removedLayer = await routeModule.POST(renderPair(jointVocalId, jointBedId, { action: "plan" }), params);
      assert.equal(removedLayer.status, 200);
      const removedLayerPlan = await removedLayer.json() as { plan: { crossStemGroove: { comparisons: unknown[]; appliedEntryShiftMs: number } } };
      assert.equal(removedLayerPlan.plan.crossStemGroove.comparisons.length, 0);
      assert.equal(removedLayerPlan.plan.crossStemGroove.appliedEntryShiftMs, 0,
        "removing a layer must not carry a previous composition's groove decision");
    }

    // (1) Single combined instrumental stem + requested replacement: refuse,
    // do not pretend, and do not silently layer instead.
    const combinedBedReplace = await routeModule.POST(
      renderPair(vocalsSource.id, combinedInstrumentalBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(combinedBedReplace.status, 422,
      "a replacement against a single combined instrumental stem must be refused, not claimed");
    const combinedBedReplaceBody = await combinedBedReplace.json() as { error?: string; code?: string };
    assert.equal(combinedBedReplaceBody.code, "stem-composition-unavailable");
    assert.match(combinedBedReplaceBody.error ?? "", /instrumental stem|separate/i,
      "the refusal must say why it cannot remove anything");
    assert.equal(combinedBedReplace.headers.get("x-waveyard-replaced-bed-stems"), null,
      "a refused replacement must not emit a replacement header at all");

    // (2) Premixed original-file bed + requested replacement: also refused.
    // The bed falls back to its original file when its separation run has no
    // usable instrumental stems, so the original drums are inside that file
    // and cannot be removed. Reporting a replacement here would be a lie.
    const premixedReplace = await routeModule.POST(
      renderPair(donorWithDrumsId, premixedBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(premixedReplace.status, 422,
      "a replacement against a premixed original-file bed must be refused, not claimed");
    const premixedReplaceBody = await premixedReplace.json() as { error?: string };
    assert.match(premixedReplaceBody.error ?? "", /original file|separation/i,
      "the refusal must explain that the premixed file has no separable stems");
    assert.equal(premixedReplace.headers.get("x-waveyard-replaced-bed-stems"), null);

    // Layering against the same premixed bed is still allowed — it is an
    // honest operation — and must say that nothing was removed.
    const premixedLayer = await routeModule.POST(
      renderPair(donorWithDrumsId, premixedBedId, { layerStemTypes: ["drums"], stemLayerMode: "layer" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(premixedLayer.status, 200,
      "explicit layering does not need a separable bed, so it must still work");
    assert.equal(premixedLayer.headers.get("x-waveyard-replaced-bed-stems"), "");
    assert.equal(premixedLayer.headers.get("x-waveyard-bed-separable"), "false");

    // (3) Missing donor replacement stem: the bed's drums must stay.
    const missingDonor = await routeModule.POST(
      renderPair(donorWithoutDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(missingDonor.status, 422,
      "replacement without the donor's stem must fail closed rather than strip the bed");
    const missingDonorBody = await missingDonor.json() as { error?: string };
    assert.match(missingDonorBody.error ?? "", /donor/i,
      "the refusal must name the missing donor stem");

    // (4) Missing matching bed stem: replacing bass in a bed that has no bass.
    const missingBedStem = await routeModule.POST(
      renderPair(donorWithDrumsId, bedWithoutBassId, { layerStemTypes: ["bass"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(missingBedStem.status, 422,
      "replacing a role the bed does not have separately must fail closed");
    const missingBedStemBody = await missingBedStem.json() as { error?: string };
    assert.match(missingBedStemBody.error ?? "", /bass/i);

    // (5) Successful replacement with both halves verified.
    const successfulReplace = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(successfulReplace.status, 200);
    assert.equal(successfulReplace.headers.get("x-waveyard-stem-layer-mode"), "replace");
    assert.equal(successfulReplace.headers.get("x-waveyard-replaced-bed-stems"), "drums");
    assert.equal(successfulReplace.headers.get("x-waveyard-bed-separable"), "true");
    assert.deepEqual(
      (successfulReplace.headers.get("x-waveyard-bed-stems") ?? "").split(",").filter(Boolean).sort(),
      ["bass", "other"],
      "the rendered bed must not carry its own drums when the donor replaces them",
    );
    const successfulReplaceWav = decodeWav16(new Uint8Array(await successfulReplace.arrayBuffer()));
    assert.ok(successfulReplaceWav);
    // The bed's drum tone (260 Hz) must be gone and the donor's drum content
    // present, measured from the returned WAV rather than from a header.
    assert.ok(energyAt(successfulReplaceWav!.samples, 260, 0, BED_SECONDS * 1000)
      < energyAt(successfulReplaceWav!.samples, 70, 0, BED_SECONDS * 1000),
      "the replaced bed drum tone must not dominate the render");

    // (6) Explicit layering keeps both sources and reports no replacement.
    const successfulLayer = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "layer" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(successfulLayer.status, 200);
    assert.equal(successfulLayer.headers.get("x-waveyard-stem-layer-mode"), "layer");
    assert.equal(successfulLayer.headers.get("x-waveyard-replaced-bed-stems"), "");
    assert.deepEqual(
      (successfulLayer.headers.get("x-waveyard-bed-stems") ?? "").split(",").filter(Boolean).sort(),
      ["bass", "drums", "other"],
      "explicit layering must keep the bed's drums alongside the donor's",
    );

    // A layering request whose donor stem is missing must also fail closed:
    // an unhonourable request must not render a different arrangement.
    const missingLayer = await routeModule.POST(
      renderPair(donorWithoutDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "layer" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(missingLayer.status, 422,
      "layering a donor stem that does not exist must fail rather than render only the bed");

    // ---------------------------------------------------------------------
    // Adaptive stem swap acceptance (ledger section 12).
    //
    // These prove the order and clock boundary: replacement must reach the
    // planner before planning, removed bed roles must not contribute stale
    // measurements, and donor events must not be merged at sample zero.
    // ---------------------------------------------------------------------

    // (AS-1/AS-2) A replacement changes the evidence the planner sees. The
    // full-bed's stems are all 110/70/260 Hz tones; replacing drums with the
    // donor's 260 Hz drum stem must remove the bed's own drum tone from the
    // retained-bed analysis, so the rendered bed cannot contain it.
    const planBefore = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, {}),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(planBefore.status, 200);

    const planAfterSwap = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(planAfterSwap.status, 200,
      "a verified replacement must still render");

    // AS-1/AS-3: role removal must reach planning, and the route must disclose
    // the signal clock. Donor placement is mapped separately by the planner.
    assert.equal(
      planAfterSwap.headers.get("x-waveyard-planned-against"),
      "composition",
      "the replacement must reach the planner before planning occurs",
    );
    assert.equal(
      planAfterSwap.headers.get("x-waveyard-planning-signal-scope"),
      "retained-bed-source-clock",
      "donor events must not be presented as bed-time events before placement",
    );
    const alternateGridDonorId = await addFixtureSource(
      "alternate-grid-donor",
      [{ stemType: "drums", seconds: 4 }],
      { bpm: 80, drumsHz: 880 },
    );
    const alternateGridPlan = await routeModule.POST(
      renderPair(alternateGridDonorId, fullBedId, {
        action: "plan",
        layerStemTypes: ["drums"],
        stemLayerMode: "replace",
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(alternateGridPlan.status, 200,
      "a second verified donor can be compared against the same retained bed");
    const alternateGridPlanBody = await alternateGridPlan.json() as {
      plannedAgainst: {
        kind: string;
        plannedBpm: number | null;
        plannedBeatGridPoints: number;
      };
    };
    assert.equal(alternateGridPlanBody.plannedAgainst.kind, "composition");
    assert.equal(
      alternateGridPlanBody.plannedAgainst.plannedBpm === null
        ? "none"
        : alternateGridPlanBody.plannedAgainst.plannedBpm.toFixed(2),
      planAfterSwap.headers.get("x-waveyard-planned-bpm"),
      "changing the donor's tempo and drum waveform must not change bed-clock BPM evidence",
    );
    assert.equal(
      String(alternateGridPlanBody.plannedAgainst.plannedBeatGridPoints),
      planAfterSwap.headers.get("x-waveyard-planned-beat-grid-points"),
      "changing the donor's drum waveform must not change retained-bed beat-grid evidence",
    );
    const [alternateDrum] = await dbModule.db.select().from(schema.stemAssets).where(and(
      eq(schema.stemAssets.sourceAssetId, alternateGridDonorId),
      eq(schema.stemAssets.stemType, "drums"),
    ));
    assert.ok(alternateDrum);
    const corruptedDrumPath = path.join(fixtureRoot, "alternate-grid-donor-drums-corrupt.wav");
    await writeFile(corruptedDrumPath, encodeWav16(tone([990], 4, 0.1), RATE));
    await storage.putFile(alternateDrum.storageKey, corruptedDrumPath);
    const corruptDonorPlan = await routeModule.POST(
      renderPair(alternateGridDonorId, fullBedId, {
        action: "plan",
        layerStemTypes: ["drums"],
        stemLayerMode: "replace",
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(corruptDonorPlan.status, 422,
      "changed donor bytes must fail the checksum gate instead of entering planning");
    await storage.putFile(alternateDrum.storageKey, path.join(fixtureRoot, "alternate-grid-donor-drums.wav"));

    const [fullBedDrum] = await dbModule.db.select().from(schema.stemAssets).where(and(
      eq(schema.stemAssets.sourceAssetId, fullBedId),
      eq(schema.stemAssets.stemType, "drums"),
    ));
    assert.ok(fullBedDrum);
    const [fullBedJob] = await dbModule.db.select().from(schema.processingJobs)
      .where(eq(schema.processingJobs.id, fullBedDrum.separationJobId));
    assert.ok(fullBedJob);
    await dbModule.db.update(schema.processingJobs)
      .set({ metadata: JSON.stringify({ sourceChecksumSha256: "0".repeat(64) }) })
      .where(eq(schema.processingJobs.id, fullBedJob.id));
    const staleBedPlan = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, {
        action: "plan",
        layerStemTypes: ["drums"],
        stemLayerMode: "replace",
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(staleBedPlan.status, 422,
      "a completed separation for different source bytes must not authorize removing a bed stem");
    await dbModule.db.update(schema.processingJobs)
      .set({ metadata: fullBedJob.metadata })
      .where(eq(schema.processingJobs.id, fullBedJob.id));

    // The same request WITHOUT the replacement must plan against the original
    // bed. If both said "composition" the header would prove nothing.
    assert.equal(
      planBefore.headers.get("x-waveyard-planned-against"),
      "original-bed",
      "with no replacement there is nothing to recompose, so planning must use the original bed",
    );

    // AS-3: the route must disclose the role choice and keep donor and bed
    // source clocks separate until the selected render map is applied.
    const swapWav = decodeWav16(new Uint8Array(await planAfterSwap.arrayBuffer()));
    assert.ok(swapWav, "the swapped render must be a decodable WAV");

    // AS-4: the donor's drums are present and the bed's own drums are gone.
    const swapBody = await routeModule.POST(
      renderPair(donorWithDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(swapBody.headers.get("x-waveyard-replaced-bed-stems"), "drums");

    // AS-5: retained stems survive. bass + other remain in the rendered bed.
    assert.deepEqual(
      (swapBody.headers.get("x-waveyard-bed-stems") ?? "").split(",").filter(Boolean).sort(),
      ["bass", "other"],
      "retained stems must remain intact after replacing drums",
    );

    // AS-6: no duplication. A replacement must not leave two drum parts: the
    // bed reports drums as replaced, and retained bed stems exclude it.
    assert.equal(
      (swapBody.headers.get("x-waveyard-bed-stems") ?? "").includes("drums"),
      false,
      "a replaced stem must not also appear among the retained bed stems",
    );

    // AS-7: honest fallback. Replacing a role the bed does not have as a
    // separate stem cannot produce a real composition, so the route must refuse
    // rather than plan against a composition it cannot build. `bedWithoutBassId`
    // has drums + other only, so a bass replacement is unhonourable.
    const unhonourable = await routeModule.POST(
      renderPair(donorWithDrumsId, bedWithoutBassId, { layerStemTypes: ["bass"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(unhonourable.status, 422,
      "a replacement the resulting composition cannot honour must fail closed, not plan against the original bed");
    // A premixed bed that fell back to its original file also cannot be composed.
    const premixed = await routeModule.POST(
      renderPair(donorWithDrumsId, premixedBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(premixed.status, 422,
      "a bed with no separable stems must refuse a replacement instead of substituting audio");

    // fixture helper retained for the Studio persistence assertions below
    void stemAssetIdFor;
    void bedWithoutBassId;

    // Donor vocals are the donor's default contribution; asking to layer them
    // again is a request error, not a silently ignored field.
    const invalidLayerResponse = await routeModule.POST(
      renderRequest("continuous", { layerStemTypes: ["vocals"] }),
      { params: Promise.resolve({ id: project.id }) },
    );
    assert.equal(invalidLayerResponse.status, 400,
      "donor vocals are the donor's default contribution and cannot be layered as an extra stem");

    const renderedBytes = new Uint8Array(await renderResponse.arrayBuffer());
    const rendered = decodeWav16(renderedBytes);
    assert.ok(rendered, "the route must return a decodable WAV");
    assert.equal(rendered!.sampleRate, RATE);
    assert.equal(rendered!.channels, 2);

    if (realFixture) {
      const frameCount = rendered!.samples.length / 2;
      const durationSeconds = frameCount / rendered!.sampleRate;
      let peak = 0;
      let squareSum = 0;
      let clippedFrames = 0;
      let silentFrames = 0;
      for (let frame = 0; frame < frameCount; frame += 1) {
        const left = rendered!.samples[frame * 2]!;
        const right = rendered!.samples[frame * 2 + 1]!;
        const magnitude = Math.max(Math.abs(left), Math.abs(right));
        peak = Math.max(peak, magnitude);
        squareSum += left * left + right * right;
        if (magnitude >= 0.999) clippedFrames += 1;
        if (magnitude < 0.0001) silentFrames += 1;
      }
      const metrics = {
        sampleRate: rendered!.sampleRate,
        channels: rendered!.channels,
        frames: frameCount,
        durationSeconds,
        peak,
        rms: Math.sqrt(squareSum / (frameCount * 2)),
        clippedFrames,
        silentFrameRatio: silentFrames / Math.max(1, frameCount),
        bytes: renderedBytes.byteLength,
        sha256: sha256(renderedBytes),
      };
      assert.ok(durationSeconds >= bedDurationSeconds - 1,
        `real output must preserve the full bed duration (${durationSeconds}s vs ${bedDurationSeconds}s)`);
      assert.ok(metrics.rms > 0.00001, "real output must contain non-silent PCM");
      assert.ok(metrics.peak <= 1, "real output must remain inside the normalized PCM range");

      const outputPath = process.env.WAVEYARD_MASHUP_REAL_OUTPUT_PATH?.trim();
      if (outputPath) {
        const resolvedOutputPath = realFixturePath(outputPath);
        await mkdir(path.dirname(resolvedOutputPath), { recursive: true });
        await writeFile(resolvedOutputPath, renderedBytes);
      }
      const reportPath = process.env.WAVEYARD_MASHUP_REAL_REPORT_PATH?.trim();
      if (reportPath) {
        const resolvedReportPath = realFixturePath(reportPath);
        await mkdir(path.dirname(resolvedReportPath), { recursive: true });
        const persistedStemEvidence = await dbModule.db.select({
          sourceAssetId: schema.stemAssets.sourceAssetId,
          separationJobId: schema.stemAssets.separationJobId,
          stemType: schema.stemAssets.stemType,
          checksumSha256: schema.stemAssets.checksumSha256,
          durationSeconds: schema.stemAssets.durationSeconds,
          sampleRate: schema.stemAssets.sampleRate,
          channels: schema.stemAssets.channels,
          fileSizeBytes: schema.stemAssets.fileSizeBytes,
        }).from(schema.stemAssets).where(eq(schema.stemAssets.projectId, project.id));
        const readSeparationEvidence = async (source: RealMashupSourceFixture) => {
          const report = JSON.parse(await readFile(realFixturePath(source.separation.reportPath), "utf8")) as {
            models?: Array<{ id?: string; sha256?: string }>;
            input?: { sha256?: string; durationSeconds?: number; sampleRate?: number; channels?: number };
            requestedDevice?: string;
            result?: {
              resolvedDevice?: string;
              elapsedMs?: number;
              realtimeFactor?: number;
              objectiveOutputChecks?: {
                allFourStemFilesReadablePcm16Stereo44100?: boolean;
                allFourStemsMatchExcerptDuration?: boolean;
                allSamplesFinite?: boolean;
                allSamplesWithinPcmRange?: boolean;
                belowLiveSwapEnergyFloorStems?: string[];
                soundQualityEvaluated?: boolean;
              };
            };
          };
          const original = new Uint8Array(await readFile(realFixturePath(source.path)));
          assert.equal(report.input?.sha256, sha256(original),
            "separation report must be tied to the original source bytes");
          assert.ok(Math.abs((report.input?.durationSeconds ?? 0) - source.durationSeconds) < 0.1);
          assert.equal(report.input?.sampleRate, RATE);
          assert.equal(report.input?.channels, 2);
          assert.equal(report.requestedDevice, "cpu");
          assert.equal(report.result?.resolvedDevice, "cpu");
          assert.equal(report.result?.objectiveOutputChecks?.allFourStemFilesReadablePcm16Stereo44100, true);
          assert.equal(report.result?.objectiveOutputChecks?.allFourStemsMatchExcerptDuration, true);
          assert.equal(report.result?.objectiveOutputChecks?.allSamplesFinite, true);
          assert.equal(report.result?.objectiveOutputChecks?.allSamplesWithinPcmRange, true);
          assert.deepEqual(report.result?.objectiveOutputChecks?.belowLiveSwapEnergyFloorStems, []);
          assert.equal(report.result?.objectiveOutputChecks?.soundQualityEvaluated, false,
            "objective checks must not be represented as subjective audio-quality evidence");
          for (const stemType of ["vocals", "drums", "bass", "other"] as const) {
            const expectedModel = source.separation.models[stemType];
            assert.ok(report.models?.some((model) =>
              model.id === expectedModel.id && model.sha256 === expectedModel.sha256),
            `separation report must verify the pinned ${stemType} model hash`);
          }
          return {
            reportPath: source.separation.reportPath,
            engine: source.separation.engine,
            recipeModel: source.separation.recipeModel,
            models: report.models,
            input: report.input,
            requestedDevice: report.requestedDevice,
            resolvedDevice: report.result?.resolvedDevice,
            elapsedMs: report.result?.elapsedMs,
            realtimeFactor: report.result?.realtimeFactor,
            objectiveOutputChecks: report.result?.objectiveOutputChecks,
          };
        };
        await writeFile(resolvedReportPath, `${JSON.stringify({
          schemaVersion: 1,
          evidence: "production route, full-length source files, real persisted separated stems",
          qualityLimit: "objective PCM checks do not establish musical quality or a listenable mashup",
          separation: {
            vocals: await readSeparationEvidence(realFixture.vocals),
            bed: await readSeparationEvidence(realFixture.bed),
          },
          analysisReportPath: realFixture.analysisReportPath,
          analysisReferenceTracks: analysisReference?.tracks?.filter((track) =>
            [sha256(vocalsOriginal), sha256(bedOriginal)].includes(track.sourceChecksumSha256)) ?? [],
          persistedSourceAnalyses: realSourceAnalyses,
          persistedVocalVoicingIntervals: realVocalVoicingEvidence,
          persistedBassAttackCount: realPersistedBassAttackCount,
          persistedSectionPassageEvidence: realSectionPassageEvidence,
          measuredGrooveTimingSummary: realGrooveTimingSummary,
          sources: {
            vocals: {
              filename: vocalsFilename,
              durationSeconds: realFixture.vocals.durationSeconds,
              roundedDatabaseDurationSeconds: vocalsDurationSeconds,
              checksumSha256: sha256(vocalsOriginal),
            },
            bed: {
              filename: bedFilename,
              durationSeconds: realFixture.bed.durationSeconds,
              roundedDatabaseDurationSeconds: bedDurationSeconds,
              checksumSha256: sha256(bedOriginal),
            },
          },
          stems: persistedStemEvidence,
          plan: planBody.plan,
          bed: planBody.bed,
          output: metrics,
        }, null, 2)}\n`);
      }
    } else {
      // Exact-frequency assertions apply only to the generated fixture, never
      // to real songs whose spectral content is not known in advance.
      const separatedVocalEnergy = energyAt(rendered!.samples, 1500, 0, 2);
      const drumEnergy = energyAt(rendered!.samples, 110, 0, 2);
      const bassEnergy = energyAt(rendered!.samples, 220, 0, 2);
      const otherEnergy = energyAt(rendered!.samples, 330, 0, 2);
      const donorVocalEnergy = energyAt(rendered!.samples, 1000, 2, 4);
      assert.ok(drumEnergy > 0.001, `drum stem should reach the render (${drumEnergy})`);
      assert.ok(bassEnergy > 0.001, `bass stem should reach the render (${bassEnergy})`);
      assert.ok(otherEnergy > 0.001, `other stem should reach the render (${otherEnergy})`);
      assert.ok(donorVocalEnergy > 0.001, `donor vocal should reach the render (${donorVocalEnergy})`);
      assert.ok(separatedVocalEnergy < 0.001, `bed vocals must be excluded (${separatedVocalEnergy})`);
    }
    if (!realFixture) {
      // An existing but undecodable stem must fail closed (422), never fall
      // back to the original file and reintroduce the bed's vocal.
      const garbagePath = path.join(fixtureRoot, "bed-bass-corrupt.wav");
      await writeFile(garbagePath, Buffer.from("not a wav file"));
      await storage.putFile("mashup-fixture/bed-bass.wav", garbagePath);
      const invalidResponse = await routeModule.POST(renderRequest(), { params: Promise.resolve({ id: project.id }) });
      assert.equal(invalidResponse.status, 422, "an invalid existing stem must fail the render");
      assert.equal(invalidResponse.headers.get("x-waveyard-bed-source"), null);
      assert.match(((await invalidResponse.json()) as { error: string }).error, /bass stem/);
      await storage.putFile("mashup-fixture/bed-bass.wav", path.join(fixtureRoot, "bed-bass.wav"));

      // A failed run falls back to the source only with a visible warning.
      await dbModule.db.update(schema.processingJobs)
        .set({ status: "failed", stage: "failed" })
        .where(eq(schema.processingJobs.id, bedJob.id));
      const fallbackResponse = await routeModule.POST(renderRequest(), { params: Promise.resolve({ id: project.id }) });
      assert.equal(fallbackResponse.status, 200);
      assert.equal(fallbackResponse.headers.get("x-waveyard-bed-source"), "original-fallback");
      assert.match(decodeURIComponent(fallbackResponse.headers.get("x-waveyard-bed-warning") ?? ""), /original/i);
      const fallbackBytes = new Uint8Array(await fallbackResponse.arrayBuffer());
      const fallback = decodeWav16(fallbackBytes);
      assert.ok(fallback);
      const fallbackVocalEnergy = energyAt(fallback!.samples, 1500, 0, 2);
      const separatedVocalEnergy = energyAt(rendered!.samples, 1500, 0, 2);
      assert.ok(fallbackVocalEnergy > 0.005, `the original bed's vocal should be audible in the fallback (${fallbackVocalEnergy})`);
      assert.ok(
        fallbackVocalEnergy > separatedVocalEnergy * 2,
        `the fallback must be distinguishable from the separated bed (${fallbackVocalEnergy} vs ${separatedVocalEnergy})`,
      );
    }

    // ---------------------------------------------------------------------
    // Persistence parity: the saved session must be the rendered arrangement.
    //
    // Before this, `action: "save"` inserted every non-vocal bed stem and no
    // donor stem, so a render with a replaced drum part could be saved as a
    // session that still contained the bed's original drums and none of the
    // donor's. Rendering one arrangement and saving another is the failure
    // this checks for, end to end, through the production routes and the real
    // export worker.
    // ---------------------------------------------------------------------
    {
      const saveFor = (extra: Record<string, unknown>) => new Request(
        `http://localhost/api/waveyard/projects/${project.id}/mashup`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "save",
            vocalsSourceId: donorWithDrumsId,
            instrumentalSourceId: fullBedId,
            alignmentStrategy: "continuous",
            ...extra,
          }),
        },
      );
      const donorDrumsStemId = await stemAssetIdFor(donorWithDrumsId, "drums");
      const donorBassStemId = await stemAssetIdFor(donorWithDrumsId, "bass");
      const donorVocalsStemId = await stemAssetIdFor(donorWithDrumsId, "vocals");
      const bedDrumsStemId = await stemAssetIdFor(fullBedId, "drums");
      const bedBassStemId = await stemAssetIdFor(fullBedId, "bass");
      const bedOtherStemId = await stemAssetIdFor(fullBedId, "other");

      /** The stem types behind one saved session, by source. */
      const savedProvenance = async (remixId: string) => {
        const tracks = await dbModule.db.select().from(schema.remixTracks)
          .where(eq(schema.remixTracks.remixSessionId, remixId));
        const stems = tracks.length
          ? await dbModule.db.select({
            stemAssetId: schema.stemAssets.id,
            sourceAssetId: schema.stemAssets.sourceAssetId,
            stemType: schema.stemAssets.stemType,
          }).from(schema.stemAssets).where(inArray(schema.stemAssets.id, tracks.map((track) => track.stemAssetId)))
          : [];
        return {
          tracks,
          stems,
          stemIds: stems.map((stem) => stem.stemAssetId).sort(),
          typesBySource: (sourceId: string) => stems
            .filter((stem) => stem.sourceAssetId === sourceId)
            .map((stem) => stem.stemType).sort(),
        };
      };

      // --- Replacement -----------------------------------------------------
      const replaceRender = await routeModule.POST(
        renderPair(donorWithDrumsId, fullBedId, { layerStemTypes: ["drums"], stemLayerMode: "replace" }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(replaceRender.status, 200);
      const renderedReplacePcm = decodeWav16(new Uint8Array(await replaceRender.arrayBuffer()));
      assert.ok(renderedReplacePcm);

      // =====================================================================
      // End-to-end musical acceptance: composition-first swap, all the way to
      // exported audio, with source attribution measured from the audio.
      //
      // The fixture gives every role its own frequency (bed drums 260 Hz,
      // donor drums 420 Hz, bed bass 70 Hz, bed pads 110 Hz, donor vocal
      // 1500 Hz), so "did the original drums leave?" and "did the donor drums
      // arrive?" are separate measurable questions instead of one number that
      // one source can satisfy by accident. The percussive parts are
      // bar-structured with alternating sparse sections, so retained bed roles
      // have genuine transitions for section detection after removal.
      // =====================================================================
      /** Progress marker, republished by the CI verdict script as an annotation. */
      const accMark = (step: string) => console.error(`ACCEPTANCE_PROGRESS ${step}`);

      const acceptanceSwapRequest = (extra: Record<string, unknown>) => renderPair(
        acceptanceVocalId,
        acceptanceBedId,
        { layerStemTypes: ["drums"], stemLayerMode: "replace", ...extra },
      );

      accMark("baseline-plan:start");
      // What the original bed alone would have planned, for comparison.
      const acceptanceOriginalPlanResponse = await routeModule.POST(
        renderPair(acceptanceVocalId, acceptanceBedId, { action: "plan" }),
        { params: Promise.resolve({ id: project.id }) },
      );
      const acceptanceOriginalPlan = await acceptanceOriginalPlanResponse.json() as {
        plan?: MashupPlanShape;
        error?: string;
        evidence?: { bed: { sections: AcceptanceEvidenceValue } };
      };
      assert.ok(acceptanceOriginalPlan.plan,
        `the original bed must still plan, for comparison; got ${JSON.stringify(acceptanceOriginalPlan)}`);
      // What the retained bed (bed minus drums) plans on the bed source clock.
      // Donor stems are placed separately once the planner selects an entry.
      accMark("baseline-plan:done");
      accMark("composed-plan:start");
      const acceptancePlanResponse = await routeModule.POST(
        acceptanceSwapRequest({ action: "plan" }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(acceptancePlanResponse.status, 200, "the acceptance composition must be plannable");
      const acceptancePlan = await acceptancePlanResponse.json() as {
        plan: MashupPlanShape;
        plannedAgainst: { kind: string; signalScope: string };
        evidence: { bed: { sections: AcceptanceEvidenceValue; key: AcceptanceEvidenceValue } };
      };
      assert.equal(acceptancePlan.plannedAgainst.kind, "composition",
        "the acceptance plan must be planned against the retained bed composition");
      assert.equal(acceptancePlan.plannedAgainst.signalScope, "retained-bed-source-clock",
        "donor events must not be treated as bed-clock events before placement");

      // Removing a role must invalidate its old section evidence and use the
      // remaining bed-clock activity, without mixing donor sample zero into
      // that timeline. The composition's CLOCK is deliberately not re-measured:
      // the retained stems are part of the same recording, so the verified
      // source grid stays and the entry may land on the same beat as before.
      // What has to change is the evidence behind the plan, and that change
      // must be disclosed.
      const acceptanceEntryMs = acceptancePlan.plan.segments[0]!.mashupStartMs;
      assert.equal(
        acceptancePlan.plan.masterBpm,
        acceptanceOriginalPlan.plan!.masterBpm,
        "removing the bed drums must not rewrite the composition's verified clock",
      );
      assert.notEqual(
        acceptancePlan.evidence.bed.sections.status,
        acceptanceOriginalPlan.evidence?.bed.sections.status,
        "removing the bed drums must re-measure the remaining bed activity instead of keeping the original mix's section evidence",
      );
      assert.ok(acceptancePlan.plan.warnings.some((warning) =>
        /re-measured on the retained bed source clock/i.test(warning)),
      "the plan must disclose that the retained composition was re-measured");

      // The detector's generic labels do not establish verse/chorus or
      // intro/body semantics. This fixture's selected clip starts on a beat but
      // not on a measured section boundary, so that limitation must be explicit.
      const originalSections = acceptanceOriginalPlan.evidence?.bed.sections;
      const composedSections = acceptancePlan.evidence.bed.sections;
      assert.equal(composedSections.status, "measured",
        `the retained bed's sections must be measured, not inherited or unavailable (${composedSections.reason ?? "no reason given"})`);
      const composedSectionList = composedSections.value ?? [];
      assert.ok(composedSectionList.length > 0, "the retained bed must have detectable sections");
      // The evidence must be about retained bed roles, not the original mix or
      // an unaligned donor overlay.
      assert.equal(composedSections.persistence, "request",
        "the retained bed's section evidence must be request-time, not saved analysis of the original mix");
      const beatMs = 60_000 / acceptancePlan.plan.masterBpm;
      const nearestBeatMs = Math.round(acceptanceEntryMs / beatMs) * beatMs;
      assert.ok(Math.abs(acceptanceEntryMs - nearestBeatMs) <= 15,
        "the current fallback entry must at least remain aligned to the measured beat phase");
      assert.ok(acceptancePlan.plan.warnings.some((warning) =>
        /does not coincide with a measured retained-bed section boundary/i.test(warning)),
      "a beat-aligned entry without section-boundary evidence must be disclosed, not called a verse/chorus match");
      assert.ok(
        acceptancePlan.plan.segments.every((segment) => segment.mashupStartMs >= 0
          && segment.mashupEndMs <= acceptancePlan.plan.durationMs),
        "every planned segment must lie inside the arrangement",
      );
      accMark("composed-plan:done");

      // ---------------------------------------------------------------------
      // Conflicting retained pulses, in both directions.
      //
      // The retained backing is a weaker reading of the SAME timeline. When
      // it disagrees with the verified source clock by more than the live Fit
      // policy can absorb, the verified clock must survive the role change,
      // the lead must not be warped onto the foreign pulse, and the
      // disagreement must be disclosed. Both directions are exercised: a
      // retained reading that is slower than the clock, and one that is
      // faster than it.
      // ---------------------------------------------------------------------
      for (const conflictCase of [
        {
          label: "slower retained pulse",
          bedId: slowRetainedBedId,
          donorId: slowRetainedDonorId,
          retainedBpm: CONFLICT.slowBpm,
        },
        {
          label: "faster retained pulse",
          bedId: fastRetainedBedId,
          donorId: fastRetainedDonorId,
          retainedBpm: CONFLICT.fastBpm,
        },
      ]) {
        const conflictBaselineResponse = await routeModule.POST(
          renderPair(conflictCase.donorId, conflictCase.bedId, { action: "plan" }),
          { params: Promise.resolve({ id: project.id }) },
        );
        assert.equal(conflictBaselineResponse.status, 200,
          `the conflicting-pulse baseline must plan: ${await conflictBaselineResponse.clone().text()}`);
        const conflictBaseline = await conflictBaselineResponse.json() as { plan: MashupPlanShape };
        const conflictComposedResponse = await routeModule.POST(
          renderPair(conflictCase.donorId, conflictCase.bedId, {
            action: "plan",
            layerStemTypes: ["drums"],
            stemLayerMode: "replace",
          }),
          { params: Promise.resolve({ id: project.id }) },
        );
        assert.equal(conflictComposedResponse.status, 200,
          `the conflicting-pulse composition must plan: ${await conflictComposedResponse.clone().text()}`);
        const conflictComposed = await conflictComposedResponse.json() as { plan: MashupPlanShape };
        assert.equal(
          conflictComposed.plan.masterBpm,
          conflictBaseline.plan.masterBpm,
          `${conflictCase.label}: removing the bed drums must not replace the verified source clock`,
        );
        assert.ok(
          Math.abs(conflictComposed.plan.masterBpm - conflictCase.retainedBpm) > 10,
          `${conflictCase.label}: the retained backing's ${conflictCase.retainedBpm} BPM reading must not become the mashup's clock (master ${conflictComposed.plan.masterBpm})`,
        );
        assert.ok(
          Math.abs(conflictComposed.plan.vocalsStretchRatio - 1) < 0.1,
          `${conflictCase.label}: the lead must not be warped onto the retained backing's pulse (stretch ${conflictComposed.plan.vocalsStretchRatio})`,
        );
        assert.ok(
          conflictComposed.plan.warnings.some((warning) => /retained backing measures/i.test(warning)),
          `${conflictCase.label}: the conflicting retained pulse must be disclosed (${JSON.stringify(conflictComposed.plan.warnings)})`,
        );
      }

      accMark("render:start");
      const acceptanceRender = await routeModule.POST(
        acceptanceSwapRequest({}),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(acceptanceRender.status, 200, "the acceptance replacement must render");
      assert.equal(acceptanceRender.headers.get("x-waveyard-planned-against"), "composition",
        "the acceptance render must be planned against retained bed roles");
      // Keep the exact bytes that are asserted on. Writing the artifact from a
      // second render request would leave the saved WAV unverified — the numbers
      // in the evidence file would describe audio the owner never receives.
      const acceptanceRenderBytes = new Uint8Array(await acceptanceRender.arrayBuffer());
      const acceptanceRenderWav = decodeWav16(acceptanceRenderBytes);
      assert.ok(acceptanceRenderWav && acceptanceRenderWav.frames > 0, "the acceptance render must be real audio");
      // Persist each piece of audio the moment it exists. Collecting all writes
      // at the end meant a crash anywhere later (including the known teardown
      // race, which fires after the assertions pass) lost the artifacts the
      // owner needs in order to listen — and a green CI job with no audio is
      // exactly what this work is not allowed to produce.
      const evidenceDir = process.env.WAVEYARD_ACCEPTANCE_ARTIFACT_DIR?.trim();
      if (evidenceDir) {
        await mkdir(evidenceDir, { recursive: true });
        await writeFile(path.join(evidenceDir, "acceptance-render.wav"), Buffer.from(acceptanceRenderBytes));
      }

      const renderWindow = Math.min(2000, Math.floor((acceptanceRenderWav!.frames / RATE) * 1000));
      const donorRenderStartMs = acceptancePlan.plan.segments[0]!.mashupStartMs;
      const donorRenderEndMs = Math.min(acceptancePlan.plan.durationMs, donorRenderStartMs + renderWindow);
      const renderOriginalDrums = energyAt(acceptanceRenderWav!.samples, ACCEPTANCE.originalBedDrumsHz, donorRenderStartMs, donorRenderEndMs);
      const renderDonorDrums = energyAt(acceptanceRenderWav!.samples, ACCEPTANCE.donorDrumsHz, donorRenderStartMs, donorRenderEndMs);
      const renderBass = energyAt(acceptanceRenderWav!.samples, ACCEPTANCE.bedBassHz, 0, renderWindow);
      const renderPads = energyAt(acceptanceRenderWav!.samples, ACCEPTANCE.bedOtherHz, 4_500, 6_500);
      assert.ok(renderBass > 0.001, `the retained bass must survive the swap (${renderBass})`);
      assert.ok(renderPads > 0.0002, `the retained pads must survive the swap (${renderPads})`);
      assert.ok(renderDonorDrums > renderOriginalDrums * 10,
        `the donor drums must dominate the replaced drums in the render (donor ${renderDonorDrums} vs original ${renderOriginalDrums})`);
      assert.ok(renderOriginalDrums < renderBass / 10,
        `the original drums must be absent from the render (${renderOriginalDrums} vs bass ${renderBass})`);

      // Contrast: the same swap on a bed whose first 8s carry no percussion at
      // all. The section detector emits structural labels only and has no intro
      // concept. If placement is not on a detected boundary, the plan must say
      // so rather than claim it has identified an intro/body transition.
      const accIntroCase = await (async () => {
        const introPlanResponse = await routeModule.POST(
          renderPair(
            acceptanceVocalId,
            introBedId,
            { action: "plan", alignmentStrategy: "continuous", layerStemTypes: ["drums"], stemLayerMode: "replace" },
          ),
          { params: Promise.resolve({ id: project.id }) },
        );
        assert.equal(introPlanResponse.status, 200, "the percussion-free-opening bed must be plannable");
        const introPlan = await introPlanResponse.json() as {
          plan: MashupPlanShape;
          evidence: { bed: { sections: AcceptanceEvidenceValue } };
        };
        const introSections = introPlan.evidence.bed.sections;
        assert.equal(introSections.status, "measured", "the intro bed's sections must be measured");
        const introSectionList = introSections.value ?? [];
        assert.ok(introSectionList.length > 0, "the intro bed must have detectable sections");
        const introEntryMs = introPlan.plan.segments[0]!.mashupStartMs;
        assert.ok(introEntryMs >= 0, "entry must be non-negative");
        const introBoundaryMatched = introSectionList.some((section) =>
          Math.abs(section.startMs - introEntryMs) <= 120);
        if (!introBoundaryMatched) {
          assert.ok(introPlan.plan.warnings.some((warning) =>
            /does not coincide with a measured retained-bed section boundary/i.test(warning)),
          "a beat-only fallback must disclose that section matching is unverified");
        }
        return {
          introSeconds: ACCEPTANCE.introSeconds,
          introSections: introSectionList,
          introEntryMs,
          introBoundaryMatched,
        };
      })();

      // Save the arrangement that was just rendered. `saveFor` is pinned to the
      // older full-bed fixtures, so the acceptance composition is saved from
      // its own sources; otherwise the persisted session would describe a
      // different arrangement than the one heard.
      accMark("render:done");
      accMark("save:start");
      const acceptanceSave = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "save",
            vocalsSourceId: acceptanceVocalId,
            instrumentalSourceId: acceptanceBedId,
            alignmentStrategy: "continuous",
            layerStemTypes: ["drums"],
            stemLayerMode: "replace",
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(acceptanceSave.status, 201, "the acceptance composition must be saveable");
      const acceptanceSaveBody = await acceptanceSave.json() as {
        remix: { id: string };
        version: { id: string };
        warnings?: string[];
        plannedAgainst?: string;
        replacedBedStemTypes?: string[];
        planningEvidenceScope?: string;
      };
      // The replacement is a replacement: one drums part, not two. Recording
      // it on the saved session is what lets a reopen distinguish a swap from
      // a layer instead of inferring it from the audio.
      assert.deepEqual(acceptanceSaveBody.replacedBedStemTypes, ["drums"],
        "the saved session must record that it replaced the bed's drums rather than layering them");
      assert.equal(acceptanceSaveBody.plannedAgainst, "composition",
        "the saved plan must record that bed roles were recomposed");
      assert.equal(acceptanceSaveBody.planningEvidenceScope, "retained-bed-source-clock",
        "the saved plan must record the retained-bed clock before donor placement");
      const acceptanceWarnings = acceptanceSaveBody.warnings ?? [];
      // The owner's fail-closed rule: if anything could not be re-analysed, the
      // session must say so rather than present the stale analysis as fresh.
      assert.ok(
        acceptanceWarnings.some((warning) => /re-measured on the retained bed source clock/i.test(warning)),
        `the saved plan must disclose what the arrangement was measured from; got ${JSON.stringify(acceptanceWarnings)}`,
      );
      assert.ok(
        !acceptanceWarnings.some((warning) => /could NOT be re-derived|could not be re-analysed/i.test(warning)),
        `retained-bed evidence must be genuinely re-analysed, not fall back with a warning; got ${JSON.stringify(acceptanceWarnings)}`,
      );

      accMark("save:done");
      accMark("reopen:start");
      const acceptanceReopen = await (await import("../../../../remixes/[id]/route")).GET(
        new Request(`http://localhost/api/remixes/${acceptanceSaveBody.remix.id}`),
        { params: Promise.resolve({ id: acceptanceSaveBody.remix.id }) },
      );
      assert.equal(acceptanceReopen.status, 200, "the saved acceptance session must reopen");
      const acceptanceReopened = await acceptanceReopen.json() as {
        remix: { id: string; version: number };
        tracks: Array<{
          stemAssetId: string;
          clips: Array<{ stemAssetId: string; timelineStartMs: number; durationMs: number; sourceOffsetMs: number }>;
        }>;
      };
      const accReopenedClips = acceptanceReopened.tracks.flatMap((track) => track.clips);
      assert.ok(accReopenedClips.length > 0, "the reopened session must keep its clips");
      const accReopenedStemIds = new Set(accReopenedClips.map((clip) => clip.stemAssetId));
      assert.equal(accReopenedStemIds.has(acceptanceBedDrumsStemId), false,
        "the reopened session must not contain the replaced bed drums");
      assert.ok(accReopenedStemIds.has(acceptanceDonorDrumsStemId),
        "the reopened session must carry the donor drums that replaced them");

      accMark("reopen:done");
      accMark("export:start");
      // Export the reopened session through the real export worker.
      const [acceptanceExportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: acceptanceSaveBody.remix.id,
        remixVersionId: acceptanceSaveBody.version.id,
        requestedById: (await dbModule.db.select().from(schema.remixSessions)
          .where(eq(schema.remixSessions.id, acceptanceSaveBody.remix.id)))[0]!.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `acceptance-export-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(acceptanceExportJob);
      const acceptanceExportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
      await acceptanceExportWorker.handleExportJob({
        exportJobId: acceptanceExportJob.id,
        projectId: project.id,
        remixSessionId: acceptanceSaveBody.remix.id,
        remixVersionId: acceptanceSaveBody.version.id,
        format: "wav",
      });
      const [acceptanceExportAsset] = await dbModule.db.select().from(schema.exportAssets)
        .where(eq(schema.exportAssets.exportJobId, acceptanceExportJob.id));
      assert.ok(acceptanceExportAsset, "the acceptance composition must survive the real export worker");
      const acceptanceExportMedia = await (await import("../../../../exports/[id]/media/route")).GET(
        new Request(`http://localhost/api/exports/${acceptanceExportJob.id}/media`),
        { params: Promise.resolve({ id: acceptanceExportJob.id }) },
      );
      assert.equal(acceptanceExportMedia.status, 200);
      const acceptanceExportBytes = new Uint8Array(await acceptanceExportMedia.arrayBuffer());
      if (evidenceDir) await writeFile(path.join(evidenceDir, "acceptance-export.wav"), Buffer.from(acceptanceExportBytes));
      accMark("export:media-ready");
      const acceptanceExportWav = decodeWav16(acceptanceExportBytes);
      assert.ok(acceptanceExportWav && acceptanceExportWav.frames > 0, "the export must be real audio");

      // The exported file is what the owner would listen to, so every part of
      // the intended composition has to be measurable in it — not just the
      // drums. The vocal is a first-class part of a mashup: an export that
      // drops it is a different arrangement however clean its drum spectrum is.
      const exportSeconds = acceptanceExportWav!.frames / RATE;
      const exportWindow = Math.floor(exportSeconds * 1000);

      const exportOriginalDrums = energyAt(acceptanceExportWav!.samples, ACCEPTANCE.originalBedDrumsHz, 0, exportWindow);
      const exportDonorDrums = energyAt(acceptanceExportWav!.samples, ACCEPTANCE.donorDrumsHz, 0, exportWindow);
      const exportBass = energyAt(acceptanceExportWav!.samples, ACCEPTANCE.bedBassHz, 0, exportWindow);
      const exportPads = energyAt(acceptanceExportWav!.samples, ACCEPTANCE.bedOtherHz, 0, exportWindow);
      assert.ok(exportBass > 0.001, `the exported session must retain the bed bass (${exportBass})`);
      assert.ok(exportPads > 0.0002, `the exported session must retain the bed pads (${exportPads})`);
      assert.ok(exportOriginalDrums < exportBass / 10,
        `the exported session must not contain the replaced bed drums (${exportOriginalDrums} vs bass ${exportBass})`);
      // The donor drums are percussive, so this is a ratio rather than an
      // absolute level. Export applies the donor's own track gain, which the
      // render does not use identically, so the bar is "present and the only
      // drums" rather than "bit-identical to the render".
      assert.ok(exportDonorDrums > exportOriginalDrums * 10,
        `the exported donor drums must be present and dominate the replaced drums (donor ${exportDonorDrums} vs original ${exportOriginalDrums})`);

      // The vocal, measured across the timeline it is actually supposed to
      // occupy — the planned segments, not an arbitrary opening window. A
      // vocal that only appears for the first two seconds is not the
      // arrangement; it is the arrangement's intro.
      const vocalSegments = acceptancePlan.plan.segments;
      const vocalSpanStartMs = Math.max(0, Math.min(...vocalSegments.map((segment) => segment.mashupStartMs)));
      const vocalSpanEndMs = Math.min(exportWindow, Math.max(...vocalSegments.map((segment) => segment.mashupEndMs)));
      assert.ok(vocalSpanEndMs - vocalSpanStartMs > 1000,
        `the acceptance must measure a real vocal span (${vocalSpanStartMs}–${vocalSpanEndMs}ms)`);

      // Where is the vocal, and at what pitch? Scan a band around the donor's
      // own tone and around the pitch the plan says it should move to.
      const expectedShift = acceptancePlan.plan.vocalsPitchSemitones;
      const expectedVocalHz = ACCEPTANCE.donorVocalHz * 2 ** (expectedShift / 12);
      const bandLow = Math.round(Math.min(ACCEPTANCE.donorVocalHz, expectedVocalHz) * 0.85);
      const bandHigh = Math.round(Math.max(ACCEPTANCE.donorVocalHz, expectedVocalHz) * 1.15);
      const exportVocal = dominantFrequencyInBand(
        acceptanceExportWav!.samples, bandLow, bandHigh, vocalSpanStartMs, vocalSpanEndMs,
      );
      const renderVocal = dominantFrequencyInBand(
        acceptanceRenderWav!.samples, bandLow, bandHigh, vocalSpanStartMs, vocalSpanEndMs,
      );

      // Present at all: compare against a band where the fixture has nothing,
      // so "quiet" and "absent" are distinguishable.
      const exportVocalFloor = energyAt(
        acceptanceExportWav!.samples,
        Math.round(ACCEPTANCE.donorVocalHz * 1.6),
        vocalSpanStartMs,
        vocalSpanEndMs,
      );
      assert.ok(exportVocal.energy > exportVocalFloor * 10,
        `the exported audio must contain the donor vocal, not merely lack it (${exportVocal.hz}Hz energy ${exportVocal.energy})`);

      // The plan states a key move; export must apply that same move. This is
      // the contract, established from the implementation rather than assumed:
      // `save` stores `targetKey`, export recomputes `semitoneShift(sourceKey,
      // targetKey)` and applies it per clip.
      const exportVocalShift = semitonesBetween(ACCEPTANCE.donorVocalHz, exportVocal.hz);
      assert.ok(Math.abs(exportVocalShift - expectedShift) < 0.4,
        `the exported vocal must receive the planned key move (${expectedShift} semitones planned, measured ${exportVocalShift.toFixed(2)} at ${exportVocal.hz}Hz)`);

      // And the render must agree with the plan about that same move. If render
      // and export disagree, the owner would hear one arrangement and download
      // another — which is exactly the state this acceptance found.
      const renderVocalShift = semitonesBetween(ACCEPTANCE.donorVocalHz, renderVocal.hz);
      assert.ok(Math.abs(renderVocalShift - expectedShift) < 0.4,
        `the rendered vocal must receive the same key move as the plan and the export (${expectedShift} planned, render measured ${renderVocalShift.toFixed(2)} at ${renderVocal.hz}Hz, export ${exportVocalShift.toFixed(2)})`);

      // The export must reproduce the planned length.
      assert.ok(
        Math.abs(exportSeconds - acceptancePlan.plan.durationMs / 1000) < 0.25,
        `the export must reproduce the planned length (${exportSeconds}s vs ${acceptancePlan.plan.durationMs}ms)`,
      );

      const routePitchTruth = [
        acceptancePitchTruth(ACCEPTANCE.bedBassHz, 0, exportWindow),
        acceptancePitchTruth(ACCEPTANCE.bedOtherHz, 0, exportWindow),
        acceptancePitchTruth(ACCEPTANCE.donorDrumsHz, donorRenderStartMs, donorRenderEndMs),
        ...vocalSegments.map((segment) => acceptancePitchTruth(
          expectedVocalHz,
          segment.mashupStartMs,
          segment.mashupEndMs,
        )),
      ];
      const renderPitchedArtifacts = measureUnexplainedPitchedContent(
        acceptanceRenderWav!.samples,
        RATE,
        routePitchTruth,
      );
      const exportPitchedArtifacts = measureUnexplainedPitchedContent(
        acceptanceExportWav!.samples,
        RATE,
        routePitchTruth,
      );
      assert.equal(renderPitchedArtifacts.status, "pass", `production render contains an unexplained pitched artifact: ${JSON.stringify(renderPitchedArtifacts)}`);
      assert.equal(exportPitchedArtifacts.status, "pass", `production export contains an unexplained pitched artifact: ${JSON.stringify(exportPitchedArtifacts)}`);

      // Preserve the audio evidence for download. A passing assertion without
      // the audible result is not evidence the owner can judge.
      if (evidenceDir) {
        await writeFile(path.join(evidenceDir, "acceptance-evidence.json"), JSON.stringify({
          fixture: ACCEPTANCE,
          note: "Percussive parts are synthetic bar-structured hits with one distinct frequency per role. This proves source attribution, section re-derivation, render/save/reopen/export agreement, and sustained unexplained-pitch rejection against exact fixture truth. It is not a complete musical-quality verdict.",
          plan: {
            plannedAgainst: acceptancePlan.plannedAgainst,
            masterBpm: acceptancePlan.plan.masterBpm,
            vocalsStretchRatio: acceptancePlan.plan.vocalsStretchRatio,
            durationMs: acceptancePlan.plan.durationMs,
            vocalEntryMs: acceptanceEntryMs,
            originalBedVocalEntryMs: acceptanceOriginalPlan.plan!.segments[0]!.mashupStartMs,
            replacedBedStemTypes: acceptanceSaveBody.replacedBedStemTypes ?? [],
            segments: acceptancePlan.plan.segments,
            warnings: acceptanceWarnings,
          },
          keyContract: {
            planKeyRelationship: acceptancePlan.plan.keyRelationship,
            planVocalsPitchSemitones: expectedShift,
            donorVocalHz: ACCEPTANCE.donorVocalHz,
            expectedExportedVocalHz: Number(expectedVocalHz.toFixed(1)),
            measuredRenderVocalHz: renderVocal.hz,
            measuredRenderShiftSemitones: Number(renderVocalShift.toFixed(3)),
            measuredExportVocalHz: exportVocal.hz,
            measuredExportShiftSemitones: Number(exportVocalShift.toFixed(3)),
            contract: "save persists targetKey = composed bed key; export applies semitoneShift(vocal source key, targetKey) per clip; the render must apply the same move",
          },
          vocalSpanMs: { start: vocalSpanStartMs, end: vocalSpanEndMs },
          sections: {
            note: "Retained-bed boundaries come from deriveSectionsForComposition. The detector emits structural labels only ('section', 'energy-rise', …) and has no intro/outro vocabulary, so `isIntro` never fires here. Recorded rather than papered over.",
            composed: composedSectionList,
            original: { status: originalSections?.status ?? "unavailable", reason: originalSections?.reason, value: originalSections?.value ?? null },
            selectedEntryMs: acceptanceEntryMs,
            nextDetectedSectionStartMs: composedSectionList.find((section) => section.startMs > acceptanceEntryMs)?.startMs ?? null,
            entryIsDetectedBoundary: composedSectionList.some((section) => section.startMs === acceptanceEntryMs),
          },
          introContrast: accIntroCase,
          render: {
            originalDrumsHz: renderOriginalDrums,
            donorDrumsHz: renderDonorDrums,
            bassHz: renderBass,
            padsHz: renderPads,
            vocalHz: renderVocal.hz,
            vocalEnergy: renderVocal.energy,
            pitchedArtifacts: renderPitchedArtifacts,
          },
          export: {
            originalDrumsHz: exportOriginalDrums,
            donorDrumsHz: exportDonorDrums,
            bassHz: exportBass,
            padsHz: exportPads,
            vocalHz: exportVocal.hz,
            vocalEnergy: exportVocal.energy,
            vocalFloorEnergy: exportVocalFloor,
            durationSeconds: exportSeconds,
            fileSizeBytes: acceptanceExportAsset.fileSizeBytes,
            checksumSha256: acceptanceExportAsset.checksumSha256,
            pitchedArtifacts: exportPitchedArtifacts,
          },
          reopened: {
            clipCount: accReopenedClips.length,
            containsReplacedBedDrums: accReopenedStemIds.has(acceptanceBedDrumsStemId),
            containsDonorDrums: accReopenedStemIds.has(acceptanceDonorDrumsStemId),
          },
        }, null, 2));
        accTrace("acceptance:complete-with-artifacts");
        console.error(`ACCEPTANCE_ARTIFACTS ${evidenceDir}`);
      } else {
        console.error("ACCEPTANCE_ARTIFACTS skipped: WAVEYARD_ACCEPTANCE_ARTIFACT_DIR is not set, so the rendered and exported audio were not preserved for listening");
      }

      const replaceSave = await routeModule.POST(
        saveFor({ layerStemTypes: ["drums"], stemLayerMode: "replace" }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(replaceSave.status, 201, "a verified replacement must be saveable");
      const replaceSaveBody = await replaceSave.json() as {
        remix: { id: string };
        version: { id: string };
        planningEvidenceScope: string;
      };

      const savedReplace = await savedProvenance(replaceSaveBody.remix.id);
      assert.deepEqual(savedReplace.typesBySource(fullBedId), ["bass", "other"],
        "the saved bed must not contain the drums the render replaced");
      assert.deepEqual(savedReplace.typesBySource(donorWithDrumsId), ["drums", "vocals"],
        "the saved session must contain the donor's replacing drum stem");
      assert.ok(savedReplace.stemIds.includes(bedDrumsStemId) === false,
        "the bed's own drum stem must not be referenced by the saved session at all");

      const [replaceVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, replaceSaveBody.version.id));
      const replaceSnapshot = JSON.parse(replaceVersion!.snapshot) as {
        mashupPlan?: {
          masterBpm?: number;
          vocalsStretchRatio?: number;
          planningEvidenceScope?: string;
          stemComposition?: { stemLayerMode?: string; replacedBedStemTypes?: string[]; layeredStemTypes?: string[] };
        };
      };
      assert.equal(replaceSnapshot.mashupPlan?.stemComposition?.stemLayerMode, "replace",
        "the persisted snapshot must record the composition that was saved");
      assert.equal(replaceSnapshot.mashupPlan?.planningEvidenceScope, "retained-bed-source-clock",
        "the persisted snapshot must retain the planning clock and avoid claiming unaligned donor events drove bed sections");
      assert.deepEqual(replaceSnapshot.mashupPlan?.stemComposition?.replacedBedStemTypes, ["drums"]);
      assert.deepEqual(replaceSnapshot.mashupPlan?.stemComposition?.layeredStemTypes, ["drums"]);
      // AS: the persisted plan must be the one planned against the RESULTING
      // composition. A reopened session must not revert to an arrangement that
      // was decided before the swap.
      assert.equal(replaceSaveBody.plannedAgainst, "composition",
        "the saved plan must record that bed roles were recomposed");
      assert.equal(replaceSaveBody.planningEvidenceScope, "retained-bed-source-clock",
        "the save response must disclose the signal clock used before donor placement");
      const replacePlanResponse = await routeModule.POST(
        renderPair(donorWithDrumsId, fullBedId, {
          action: "plan",
          layerStemTypes: ["drums"],
          stemLayerMode: "replace",
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      const replacePlanBody = await replacePlanResponse.json() as {
        plannedAgainst?: { kind: string; replacedStemTypes?: string[]; signalScope?: string };
        evidence?: { bed?: Record<string, { status: string; persistence?: string }> };
        plan: {
          alignmentStrategy: string;
          segments: Array<{ mashupStartMs: number; vocalsFromMs: number }>;
          warnings?: string[];
        };
      };
      assert.equal(replacePlanBody.plannedAgainst?.kind, "composition",
        "planning alone must also use retained bed roles, not only rendering");
      assert.equal(replacePlanBody.plannedAgainst?.signalScope, "retained-bed-source-clock",
        "the planning response must identify that donor events remain source-relative until placement");
      assert.deepEqual(replacePlanBody.plannedAgainst?.replacedStemTypes, ["drums"],
        "the plan must name which roles were recomposed");
      for (const feature of ["harmony", "drumEvents", "bassAttacks", "vocalPhrases"]) {
        assert.equal(replacePlanBody.evidence?.bed?.[feature]?.status, "unavailable",
          `post-swap ${feature} must not reuse measurements of the previous bed mix`);
      }

      const replaceClips = savedReplace.tracks.length
        ? await dbModule.db.select().from(schema.remixClips)
          .where(inArray(schema.remixClips.remixTrackId, savedReplace.tracks.map((track) => track.id)))
        : [];
      const donorDrumClip = replaceClips.find((clip) => clip.stemAssetId === donorDrumsStemId);
      assert.ok(donorDrumClip, "the donor drum stem must be placed as a real clip");
      // The reference MUST be the replace-mode plan, not `continuousPlan`.
      // `continuousPlan` comes from a `compare` request with no stem layer, so it
      // is planned against the ORIGINAL bed. Requiring the post-swap clip to
      // match it is exactly the defect composition-first planning removes: it
      // asserted that the swap kept the arrangement made for the replaced
      // percussion. Now that sections are re-derived from retained bed roles, the
      // post-swap plan legitimately differs, and comparing against the stale plan
      // is what failed.
      //
      // The reference is the replace-mode plan, not `continuousPlan`:
      // `continuousPlan` comes from a `compare` request with no stem layer, so
      // it describes the ORIGINAL bed.
      const replaceSegments = replacePlanBody.plan.segments;
      assert.ok(replaceSegments.length > 0, "the replace plan must place at least one segment");
      assert.equal(donorDrumClip!.sourceOffsetMs, replaceSegments[0]!.vocalsFromMs,
        "the donor clip must keep the same phrase-relative source offset the replace-mode plan used");
      assert.equal(donorDrumClip!.timelineStartMs, replaceSegments[0]!.mashupStartMs,
        "the donor clip must start at the same timeline position the replace-mode plan used");
      // And the re-planning must genuinely have happened against the retained
      // bed roles. The composition's clock is preserved, because the retained
      // stems are part of the same recording, so the two plans may place the
      // vocal on the same beat; what must differ is the evidence behind them.
      assert.equal(replacePlanBody.evidence?.bed?.sections?.status, "measured",
        "the replace-mode plan must measure the retained bed's sections");
      assert.equal(replacePlanBody.evidence?.bed?.sections?.persistence, "request",
        "the replace-mode plan's bed sections must come from the request-time re-measurement");
      assert.ok(replacePlanBody.plan.warnings?.some((warning) =>
        /re-measured on the retained bed source clock/i.test(warning)),
      "the replace-mode plan must disclose the retained-backing re-measurement");

      // Reopen through the production Studio route.
      const remixRoute = await import("../../../../remixes/[id]/route");
      const remixParams = { params: Promise.resolve({ id: replaceSaveBody.remix.id }) };
      const reopenResponse = await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${replaceSaveBody.remix.id}`),
        remixParams,
      );
      assert.equal(reopenResponse.status, 200);
      const reopenedReplace = await reopenResponse.json() as {
        remix: { id: string; version: number };
        tracks: Array<{ id: string; stemAssetId: string; clips: Array<Record<string, unknown>> }>;
        automation: unknown[];
      };
      const reopenedStemIds = reopenedReplace.tracks.map((track) => track.stemAssetId).sort();
      assert.deepEqual(reopenedStemIds, savedReplace.stemIds,
        "reopening must return exactly the stems that were saved");
      assert.ok(reopenedStemIds.includes(donorDrumsStemId), "donor drums survive reopen");
      assert.ok(!reopenedStemIds.includes(bedDrumsStemId), "bed drums do not come back on reopen");

      // Export the reopened session with the real worker, then measure it.
      const [replaceExportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: replaceSaveBody.remix.id,
        remixVersionId: replaceSaveBody.version.id,
        requestedById: (await dbModule.db.select().from(schema.remixSessions)
          .where(eq(schema.remixSessions.id, replaceSaveBody.remix.id)))[0]!.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `replacement-export-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(replaceExportJob);
      const exportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
      await exportWorker.handleExportJob({
        exportJobId: replaceExportJob.id,
        projectId: project.id,
        remixSessionId: replaceSaveBody.remix.id,
        remixVersionId: replaceSaveBody.version.id,
        format: "wav",
      });
      const [replaceExportAsset] = await dbModule.db.select().from(schema.exportAssets)
        .where(eq(schema.exportAssets.exportJobId, replaceExportJob.id));
      assert.ok(replaceExportAsset, "the replaced arrangement must survive the real export worker");
      const exportMedia = await (await import("../../../../exports/[id]/media/route")).GET(
        new Request(`http://localhost/api/exports/${replaceExportJob.id}/media`),
        { params: Promise.resolve({ id: replaceExportJob.id }) },
      );
      assert.equal(exportMedia.status, 200);
      const exportedReplacePcm = decodeWav16(new Uint8Array(await exportMedia.arrayBuffer()));
      assert.ok(exportedReplacePcm, "the exported replaced session must be a real WAV");

      // The exported session must contain the donor's drum content and not be
      // dominated by the bed's drum tone, measured from the audio itself.
      // Measure the exported audio itself: the bed's drum tone must be gone
      // while the bed's bass is still there, so the export is neither "the
      // replacement silently didn't happen" nor "the bed was emptied".
      // The donor drum clip may be shorter than the arrangement (it cannot
      // outlive its own stem), and with vocals entering at 0 the arrangement now
      // runs longer than the 2 s measured here. Measure over the audio that
      // actually exists instead of subarraying past the end, which silently
      // shortens the window and skews both energies.
      const exportHead = exportedReplacePcm!.samples.subarray(0, Math.min(RATE * 2 * 2, exportedReplacePcm!.samples.length));
      const exportHeadMs = Math.min(2000, Math.floor((exportHead.length / 2 / RATE) * 1000));
      const exportedBedDrum = energyAt(exportHead, 260, 0, exportHeadMs);
      const exportedBass = energyAt(exportHead, 70, 0, exportHeadMs);
      assert.ok(exportedBass > 0.001,
        `the exported session must still contain the bed's bass (${exportedBass})`);

      // This fixture's donor drum stem and the bed's drum stem are BOTH at
      // 260 Hz, so `energyAt(260)` cannot say which source produced it. The old
      // assertion here demanded the energy be absent, which was unsatisfiable
      // for a correct replacement and only passed while the donor clip was
      // being truncated. Rather than weaken it, assert the thing this fixture
      // *can* prove about provenance, and leave the source-attribution question
      // to the distinguishable-frequency acceptance above, which measures it
      // directly (bed drums 260 Hz vs donor drums 420 Hz).
      //
      // What this fixture can prove: the exported audio contains percussion,
      // and provenance says it came from the donor rather than the bed.
      assert.ok(exportedBedDrum > 0,
        `the exported replaced session must contain the donor's percussion (${exportedBedDrum})`);
      const exportedProvenance = await savedProvenance(replaceSaveBody.remix.id);
      assert.ok(!exportedProvenance.stemIds.includes(bedDrumsStemId),
        "no clip may reference the replaced bed drum stem, so the export cannot render it");
      assert.ok(exportedProvenance.stemIds.includes(donorDrumsStemId),
        "the donor drum stem must be referenced, so the export's percussion is the donor's");
      // The donor drum clip is what the export renders. If the render warped
      // the donor and the clip says nothing about it, export plays the donor at
      // its native rate — a different arrangement from the one rendered.
      const donorDrumClips = replaceClips.filter((clip) => clip.stemAssetId === donorDrumsStemId);
      assert.equal(donorDrumClips.length, 1,
        "a non-default composition must persist exactly one donor replacement clip");
      assert.equal(donorDrumClips[0]!.tempoSyncEnabled, true,
        "the donor clip must be tempo-synced whenever the renderer stretched it");

      // The render and the export are the same arrangement: both must show the
      // same absence of the bed's drum tone.
      // Same reasoning as above: 260 Hz cannot be attributed to a source in this
      // fixture. What matters here is that the render and the export are the
      // same arrangement, so both must carry percussion and neither may be
      // silently empty. Source attribution is asserted in the distinguishable
      // acceptance.
      const renderedBedDrum = energyAt(renderedReplacePcm!.samples.subarray(0, RATE * 2 * 2), 260, 0, 2000);
      assert.ok(renderedBedDrum > 0,
        `the render that was saved must contain the donor's percussion (${renderedBedDrum})`);
      assert.ok(exportedReplacePcm!.frames > 0);

      // --- Explicit layering -----------------------------------------------
      const layerSave = await routeModule.POST(
        saveFor({ layerStemTypes: ["drums"], stemLayerMode: "layer" }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(layerSave.status, 201);
      const layerSaveBody = await layerSave.json() as { remix: { id: string }; version: { id: string } };
      const savedLayer = await savedProvenance(layerSaveBody.remix.id);
      assert.deepEqual(savedLayer.typesBySource(fullBedId), ["bass", "drums", "other"],
        "explicit layering must keep the bed's drums in the saved session");
      assert.deepEqual(savedLayer.typesBySource(donorWithDrumsId), ["drums", "vocals"],
        "explicit layering must also keep the donor's drums");
      assert.ok(savedLayer.stemIds.includes(bedDrumsStemId), "bed drums remain referenced");
      assert.ok(savedLayer.stemIds.includes(donorDrumsStemId), "donor drums are referenced too");
      void [bedBassStemId, bedOtherStemId, donorVocalsStemId];

      // --- Independent role choices survive planning, save, reopen and export ---
      const mixedChoices = { drums: "replace", bass: "layer" };
      const mainStudioCompare = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "compare",
            vocalsSourceId: donorWithDrumsId,
            instrumentalSourceId: fullBedId,
            stemDecisions: mixedChoices,
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(mainStudioCompare.status, 200, "the main Mashup Studio must expose candidate comparisons");
      const mainStudioCompareBody = await mainStudioCompare.json() as {
        candidates?: Array<{
          drumRecommendation?: { outcome?: string; reason?: string; measurements?: unknown };
          bassRecommendation?: {
            outcome?: string;
            reason?: string;
            measurements?: {
              donorBass?: { status?: string; supportShare?: number };
              retainedBedBass?: { status?: string; contradictionShare?: number };
            };
            provenance?: {
              donorBass?: { persistence?: string; stemType?: string };
              retainedBedBass?: { persistence?: string; stemType?: string };
              bedHarmony?: { persistence?: string; subject?: string };
            };
          };
        }>;
      };
      const mainStudioDrumRecommendation = mainStudioCompareBody.candidates?.[0]?.drumRecommendation;
      assert.ok(mainStudioDrumRecommendation?.outcome,
        "the main Mashup route must return the shared donor-drum decision, not require the separate automatic-remix workflow");
      assert.equal(typeof mainStudioDrumRecommendation?.reason, "string");
      const mainStudioBassRecommendation = mainStudioCompareBody.candidates?.[0]?.bassRecommendation;
      assert.equal(mainStudioBassRecommendation?.outcome, "replace",
        "the persisted donor C bass should be recommended over the contradictory retained F# bed bass");
      assert.equal(mainStudioBassRecommendation?.measurements?.donorBass?.status, "measured");
      assert.ok((mainStudioBassRecommendation?.measurements?.donorBass?.supportShare ?? 0) > 0.9);
      assert.equal(mainStudioBassRecommendation?.measurements?.retainedBedBass?.status, "measured");
      assert.ok((mainStudioBassRecommendation?.measurements?.retainedBedBass?.contradictionShare ?? 0) > 0.5);
      assert.equal(mainStudioBassRecommendation?.provenance?.donorBass?.persistence, "database");
      assert.equal(mainStudioBassRecommendation?.provenance?.donorBass?.stemType, "bass");
      assert.equal(mainStudioBassRecommendation?.provenance?.retainedBedBass?.stemType, "bass");
      assert.equal(mainStudioBassRecommendation?.provenance?.bedHarmony?.subject, "separated-stem");
      const recommendationOutcome = (outcome: string | undefined) =>
        outcome === "retain" || outcome === "replace" || outcome === "layer"
          || outcome === "reject" || outcome === "unavailable"
          ? outcome as "retain" | "replace" | "layer" | "reject" | "unavailable"
          : undefined;
      const evidenceGuidedChoices = applyEvidenceStemRecommendations({
        current: { drums: "retain", bass: "retain" },
        recommendations: {
          drums: recommendationOutcome(mainStudioDrumRecommendation?.outcome),
          bass: recommendationOutcome(mainStudioBassRecommendation?.outcome),
        },
      });
      assert.ok(evidenceGuidedChoices.supportedRoles.includes("bass"));
      assert.equal(evidenceGuidedChoices.stemDecisions.bass, "replace",
        "the persisted bass/chord result must change the composition input, not remain a detached diagnostic");

      const mixedRender = await routeModule.POST(
        renderPair(donorWithDrumsId, fullBedId, { stemDecisions: mixedChoices }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(mixedRender.status, 200, "independent role choices must reach the real render route");
      assert.equal(mixedRender.headers.get("x-waveyard-stem-layer-mode"), "mixed");
      assert.deepEqual(
        JSON.parse(mixedRender.headers.get("x-waveyard-stem-decisions") ?? "{}"),
        { drums: "replace", bass: "layer", other: "retain", guitar: "retain", piano: "retain", percussion: "retain" },
        "render reports the exact per-role decisions it applied",
      );
      const renderedDrumRecommendation = JSON.parse(
        mixedRender.headers.get("x-waveyard-drum-recommendation") ?? "null",
      );
      assert.deepEqual(renderedDrumRecommendation, mainStudioDrumRecommendation,
        "compare and render must report the same source-bound drum evidence decision");
      const renderedBassRecommendation = JSON.parse(
        mixedRender.headers.get("x-waveyard-bass-recommendation") ?? "null",
      );
      assert.deepEqual(renderedBassRecommendation, mainStudioBassRecommendation,
        "compare and render must report the same persisted bass/chord evidence decision");

      const mixedSave = await routeModule.POST(
        saveFor({ stemDecisions: mixedChoices }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(mixedSave.status, 201, "independent role choices must be saveable");
      const mixedSaveBody = await mixedSave.json() as { remix: { id: string }; version: { id: string } };
      const savedMixed = await savedProvenance(mixedSaveBody.remix.id);
      assert.deepEqual(savedMixed.typesBySource(fullBedId), ["bass", "other"],
        "replacing drums must omit only bed drums; layering bass keeps bed bass");
      assert.deepEqual(savedMixed.typesBySource(donorWithDrumsId), ["bass", "drums", "vocals"],
        "the saved arrangement must include both selected donor roles and vocals");
      const [mixedVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, mixedSaveBody.version.id));
      const mixedSnapshot = JSON.parse(mixedVersion!.snapshot) as {
        mashupPlan?: {
          stemComposition?: { stemLayerMode?: string; stemDecisions?: Record<string, string> };
          drumRecommendation?: unknown;
          bassRecommendation?: unknown;
        };
      };
      assert.equal(mixedSnapshot.mashupPlan?.stemComposition?.stemLayerMode, "mixed");
      assert.deepEqual(mixedSnapshot.mashupPlan?.stemComposition?.stemDecisions?.drums, "replace");
      assert.deepEqual(mixedSnapshot.mashupPlan?.stemComposition?.stemDecisions?.bass, "layer");
      assert.deepEqual(mixedSnapshot.mashupPlan?.drumRecommendation, renderedDrumRecommendation,
        "saved provenance must keep the same drum decision shown during compare and render");
      assert.deepEqual(mixedSnapshot.mashupPlan?.bassRecommendation, renderedBassRecommendation,
        "saved provenance must keep the same bass/chord decision shown during compare and render");

      const mixedReopen = await (await import("../../../../remixes/[id]/route")).GET(
        new Request(`http://localhost/api/remixes/${mixedSaveBody.remix.id}`),
        { params: Promise.resolve({ id: mixedSaveBody.remix.id }) },
      );
      assert.equal(mixedReopen.status, 200);
      const reopenedMixed = await mixedReopen.json() as { tracks: Array<{ stemAssetId: string }> };
      assert.ok(reopenedMixed.tracks.some((track) => track.stemAssetId === donorBassStemId));
      assert.ok(reopenedMixed.tracks.some((track) => track.stemAssetId === donorDrumsStemId));
      assert.ok(!reopenedMixed.tracks.some((track) => track.stemAssetId === bedDrumsStemId));
      const [mixedExportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: mixedSaveBody.remix.id,
        remixVersionId: mixedSaveBody.version.id,
        requestedById: (await dbModule.db.select().from(schema.remixSessions)
          .where(eq(schema.remixSessions.id, mixedSaveBody.remix.id)))[0]!.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `mixed-composition-export-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(mixedExportJob);
      const exportSnapshot = JSON.parse(mixedVersion!.snapshot) as {
        tracks?: Array<{ clips?: Array<{ stemAssetId?: string; durationMs?: unknown }> }>;
      };
      const invalidPersistedClips = (exportSnapshot.tracks ?? []).flatMap((track) =>
        (track.clips ?? []).filter((clip) =>
          !Number.isFinite(Number(clip.durationMs))
          || Number(clip.durationMs) < 1
          || Number(clip.durationMs) > 86_400_000)
          .map((clip) => ({ stemAssetId: clip.stemAssetId, durationMs: clip.durationMs })));
      assert.deepEqual(invalidPersistedClips, [],
        `every persisted mixed-arrangement clip must have a valid duration before export: ${JSON.stringify(exportSnapshot.tracks)}`);
      await (await import("@workspace/arena/lib/waveyard/worker-local/export")).handleExportJob({
        exportJobId: mixedExportJob.id,
        projectId: project.id,
        remixSessionId: mixedSaveBody.remix.id,
        remixVersionId: mixedSaveBody.version.id,
        format: "wav",
      });
      const [completedMixedExport] = await dbModule.db.select().from(schema.exportJobs)
        .where(eq(schema.exportJobs.id, mixedExportJob.id));
      assert.equal(completedMixedExport!.status, "complete",
        "an independently replaced/layered arrangement must survive the production export worker");
      const mixedExportMedia = await (await import("../../../../exports/[id]/media/route")).GET(
        new Request(`http://localhost/api/exports/${mixedExportJob.id}/media`),
        { params: Promise.resolve({ id: mixedExportJob.id }) },
      );
      assert.equal(mixedExportMedia.status, 200);
      assert.ok(decodeWav16(new Uint8Array(await mixedExportMedia.arrayBuffer())),
        "the mixed-role export must be a valid WAV");

      // Recommendations from persisted analysis must feed a real saved
      // composition, not stop at a status card. The exact map below is what
      // Mashup Studio's one-click "Apply supported choices" control submits.
      const evidenceGuidedSave = await routeModule.POST(
        saveFor({ stemDecisions: evidenceGuidedChoices.stemDecisions }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(evidenceGuidedSave.status, 201);
      const evidenceGuidedSaveBody = await evidenceGuidedSave.json() as {
        remix: { id: string };
        version: { id: string };
      };
      const evidenceGuidedProvenance = await savedProvenance(evidenceGuidedSaveBody.remix.id);
      assert.ok(evidenceGuidedProvenance.typesBySource(donorWithDrumsId).includes("bass"),
        "the recommended donor bass must be saved as an actual clip");
      assert.ok(!evidenceGuidedProvenance.typesBySource(fullBedId).includes("bass"),
        "a replace recommendation must remove the retained bed bass from the saved composition");
      const [evidenceGuidedVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, evidenceGuidedSaveBody.version.id));
      const evidenceGuidedSnapshot = JSON.parse(evidenceGuidedVersion!.snapshot) as {
        mashupPlan?: {
          stemComposition?: { stemDecisions?: Record<string, string> };
          bassRecommendation?: { outcome?: string };
        };
      };
      assert.equal(evidenceGuidedSnapshot.mashupPlan?.stemComposition?.stemDecisions?.bass, "replace");
      assert.equal(evidenceGuidedSnapshot.mashupPlan?.bassRecommendation?.outcome, "replace",
        "the persisted choice must keep the exact measured recommendation that produced it");
      const evidenceGuidedReopen = await (await import("../../../../remixes/[id]/route")).GET(
        new Request(`http://localhost/api/remixes/${evidenceGuidedSaveBody.remix.id}`),
        { params: Promise.resolve({ id: evidenceGuidedSaveBody.remix.id }) },
      );
      assert.equal(evidenceGuidedReopen.status, 200);
      const reopenedEvidenceGuided = await evidenceGuidedReopen.json() as {
        tracks: Array<{ stemAssetId: string }>;
      };
      assert.ok(reopenedEvidenceGuided.tracks.some((track) => track.stemAssetId === donorBassStemId));
      assert.ok(!reopenedEvidenceGuided.tracks.some((track) => track.stemAssetId === bedBassStemId));

      // --- Tempo parity across render and export ---------------------------
      // 140 BPM donor over a 100 BPM bed: the renderer stretches the donor by
      // 1.4x. The saved clip must say so, and the export must agree with the
      // render about the resulting duration.
      const stretchedSave = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "save",
            vocalsSourceId: fastDonorId,
            instrumentalSourceId: slowBedId,
            alignmentStrategy: "continuous",
            layerStemTypes: ["drums"],
            stemLayerMode: "replace",
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(stretchedSave.status, 201);
      const stretchedSaveBody = await stretchedSave.json() as {
        remix: { id: string };
        version: { id: string };
        warnings: string[];
      };
      const [stretchedSession] = await dbModule.db.select().from(schema.remixSessions)
        .where(eq(schema.remixSessions.id, stretchedSaveBody.remix.id));
      const stretchedProvenance = await savedProvenance(stretchedSaveBody.remix.id);
      const fastDonorDrumsStemId = await stemAssetIdFor(fastDonorId, "drums");
      const stretchedClips = await dbModule.db.select().from(schema.remixClips)
        .where(inArray(schema.remixClips.remixTrackId, stretchedProvenance.tracks.map((track) => track.id)));
      const stretchedDonorClip = stretchedClips.find((clip) => clip.stemAssetId === fastDonorDrumsStemId);
      assert.ok(stretchedDonorClip, "the stretched donor must have a persisted clip");
      assert.equal(stretchedDonorClip!.tempoSyncEnabled, true,
        "a donor the renderer stretched must be persisted as tempo-synced");
      assert.notEqual(stretchedSession!.tempoBpm, 140,
        "the session tempo must be the bed's, not the donor's, so sync has a real target");
      assert.deepEqual(stretchedProvenance.typesBySource(slowBedId), ["bass", "other"],
        "the slow bed's drums are replaced in this session too");

      // The same pair with a donor whose tempo was never analysed: the render
      // can still stretch it (the plan's ratio comes from the pair), but the
      // clip cannot claim sync without evidence. That must be reported, not
      // silently saved as a session that exports differently.
      const unanalysedSave = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "save",
            vocalsSourceId: unanalysedDonorId,
            instrumentalSourceId: slowBedId,
            alignmentStrategy: "continuous",
            layerStemTypes: ["drums"],
            stemLayerMode: "replace",
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      const unanalysedBody = await unanalysedSave.json() as {
        error?: string;
        warnings?: string[];
        remix?: { id: string };
        version?: { id: string };
      };
      assert.equal(unanalysedSave.status, 201,
        "a donor without analysed tempo is still renderable, so it must remain saveable");
      // A persisted transform (including an identity map) now records the
      // actual render. It does not claim missing tempo evidence was measured.
      const [unanalysedVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, unanalysedBody.version!.id));
      const unanalysedSnapshot = JSON.parse(unanalysedVersion!.snapshot) as {
        mashupPlan?: {
          vocalsStretchRatio?: number;
          clipTimingMaps?: Array<{ stemAssetId: string; baseStretchRatio: number }>;
        };
      };
      const unanalysedRatio = unanalysedSnapshot.mashupPlan?.vocalsStretchRatio ?? 1;
      const unanalysedProvenance2 = await savedProvenance(unanalysedBody.remix!.id);
      const unanalysedDrumsStemId = await stemAssetIdFor(unanalysedDonorId, "drums");
      const unanalysedClips = await dbModule.db.select().from(schema.remixClips)
        .where(inArray(schema.remixClips.remixTrackId, unanalysedProvenance2.tracks.map((track) => track.id)));
      const unanalysedClip = unanalysedClips.find((clip) => clip.stemAssetId === unanalysedDrumsStemId);
      assert.ok(unanalysedClip, "the donor without analysed tempo must still be persisted");
      const unanalysedWarped = Math.abs(unanalysedRatio - 1) > 1e-6;
      if (unanalysedWarped) {
        assert.equal(unanalysedClip!.tempoSyncEnabled, true,
          `the renderer warped this donor ${unanalysedRatio.toFixed(3)}x, so the export must warp it too`);
      } else {
        const identityMap = unanalysedSnapshot.mashupPlan?.clipTimingMaps?.find((map) =>
          map.stemAssetId === unanalysedDrumsStemId);
        assert.equal(unanalysedClip!.tempoSyncEnabled, true,
          "the identity timing map must be active rather than falling back to missing BPM analysis");
        assert.equal(identityMap?.baseStretchRatio, 1);
        assert.ok(!(unanalysedBody.warnings ?? []).some((line) => /not tempo-synced/i.test(line)),
          "a parity warning must not be raised when render and export already agree");
      }

      // Prove the export actually honours the sync rather than merely storing
      // a flag: export the stretched session and check that the donor's drum
      // content spans the session, not its native length.
      const [stretchedExportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: stretchedSaveBody.remix.id,
        remixVersionId: stretchedSaveBody.version.id,
        requestedById: stretchedSession!.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `stretched-export-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(stretchedExportJob);
      const stretchedExportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
      await stretchedExportWorker.handleExportJob({
        exportJobId: stretchedExportJob.id,
        projectId: project.id,
        remixSessionId: stretchedSaveBody.remix.id,
        remixVersionId: stretchedSaveBody.version.id,
        format: "wav",
      });
      const [stretchedAsset] = await dbModule.db.select().from(schema.exportAssets)
        .where(eq(schema.exportAssets.exportJobId, stretchedExportJob.id));
      assert.ok(stretchedAsset,
        "a tempo-synced donor clip must survive the real export worker, not fail on missing source audio");
      assert.equal(stretchedAsset!.sampleRate, RATE);
      assert.equal(stretchedAsset!.channels, 2);

      // A request the render would refuse must not be saved either: saving is
      // not a way to persist an arrangement the renderer would not produce.
      const unhonourableSave = await routeModule.POST(
        new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "save",
            vocalsSourceId: donorWithoutDrumsId,
            instrumentalSourceId: fullBedId,
            alignmentStrategy: "continuous",
            layerStemTypes: ["drums"],
            stemLayerMode: "replace",
          }),
        }),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(unhonourableSave.status, 422,
        "a save whose composition cannot be honoured must be refused, not persisted");
      const sessionCountAfterRefusal = (await dbModule.db.select().from(schema.remixSessions)).length;
      assert.ok(sessionCountAfterRefusal >= 2);
    }

    const saveRequest = (alignmentStrategy?: "continuous" | "paired-grid" | "downbeat" | "phrase-aware") => new Request(`http://localhost/api/waveyard/projects/${project.id}/mashup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "save",
        vocalsSourceId: vocalsSource.id,
        instrumentalSourceId: bedSource.id,
        ...(alignmentStrategy ? { alignmentStrategy } : {}),
      }),
    });
    if (!realFixture) {
      // Count before the attempt: earlier acceptance blocks legitimately create
      // their own sessions, so "no session at all" is not the property under
      // test — "no session from this refused save" is.
      const sessionsBeforeRefusal = (await dbModule.db.select().from(schema.remixSessions)).length;
      const unavailableSave = await routeModule.POST(
        saveRequest(),
        { params: Promise.resolve({ id: project.id }) },
      );
      assert.equal(unavailableSave.status, 422, "an editable save refuses an unavailable separated bed");
      assert.equal((await dbModule.db.select().from(schema.remixSessions)).length, sessionsBeforeRefusal,
        "a refused save does not leave a partial Studio session");

      await dbModule.db.update(schema.processingJobs)
        .set({ status: "complete", stage: "complete", completedAt: new Date(), errorCode: null, errorMessage: null })
        .where(eq(schema.processingJobs.id, bedJob.id));
    }
    // Save action: persists the planned mashup into remixSessions, remixTracks, and remixClips.
    const saveResponse = await routeModule.POST(saveRequest("continuous"), { params: Promise.resolve({ id: project.id }) });
    assert.equal(saveResponse.status, 201, "save action must return 201 Created");
    const saveBody = (await saveResponse.json()) as { ok: boolean; remix: { id: string; name: string }; version: { id: string } };
    assert.equal(saveBody.ok, true);
    assert.ok(saveBody.remix.id);
    assert.ok(saveBody.version.id);
    const [initialVersion] = await dbModule.db.select().from(schema.remixVersions)
      .where(eq(schema.remixVersions.id, saveBody.version.id));
    assert.ok(initialVersion);
    const initialSnapshot = JSON.parse(initialVersion.snapshot) as {
      mashupPlan?: {
        alignmentStrategy?: string;
        arrangement?: unknown;
        passageSearch?: { selectedDonorSectionId?: string | null; selectedBedSectionId?: string | null } | null;
        segments?: Array<{ mashupStartMs: number; vocalsFromMs: number }>;
        clipTimingMaps?: Array<{ clipId: string; remixTrackId: string; stemAssetId: string }>;
      };
    };
    assert.equal(initialSnapshot.mashupPlan?.alignmentStrategy, "continuous",
      "the user-selected alignment strategy must survive the persisted remix version");
    assert.deepEqual(
      initialSnapshot.mashupPlan?.arrangement ?? null,
      continuousPlan.arrangement ?? null,
      "the selected candidate's placement decision must survive the persisted remix version",
    );
    if (realFixture) {
      const plannedLocalMaps = continuousPlan.segments
        .filter((segment) => segment.localTempoMap);
      assert.equal(
        initialSnapshot.mashupPlan?.clipTimingMaps?.length ?? 0,
        plannedLocalMaps.length,
        "the persisted Studio version must bind every planner WSOLA map to its exact saved vocal clip",
      );
      assert.deepEqual(
        initialSnapshot.mashupPlan?.segments?.map((segment) => [segment.mashupStartMs, segment.vocalsFromMs]),
        continuousPlan.segments.map((segment) => [segment.mashupStartMs, segment.vocalsFromMs]),
        "the selected continuous candidate must be included in the persisted remix version",
      );
      assert.deepEqual(
        [
          initialSnapshot.mashupPlan?.passageSearch?.selectedDonorSectionId ?? null,
          initialSnapshot.mashupPlan?.passageSearch?.selectedBedSectionId ?? null,
        ],
        [
          continuousPlan.passageSearch?.selectedDonorSectionId ?? null,
          continuousPlan.passageSearch?.selectedBedSectionId ?? null,
        ],
        "the exact selected passage decision must survive into the versioned snapshot",
      );
    }

    // Verify database state: fetch saved remix session, tracks, and clips
    const [savedSession] = await dbModule.db
      .select()
      .from(schema.remixSessions)
      .where(eq(schema.remixSessions.id, saveBody.remix.id));
    assert.ok(savedSession, "saved remix session must exist in db");
    if (!realFixture) assert.equal(savedSession.tempoBpm, 120);
    else assert.equal(savedSession.tempoBpm, planBody.plan?.masterBpm,
      "persisted Studio tempo must match the actual source analysis plan");

    const savedTracks = await dbModule.db
      .select()
      .from(schema.remixTracks)
      .where(eq(schema.remixTracks.remixSessionId, savedSession.id));
    assert.ok(savedTracks.length >= 2, "remix must have vocal and bed tracks");
    const savedTrackStemProvenance = await dbModule.db.select({
      stemAssetId: schema.stemAssets.id,
      sourceAssetId: schema.stemAssets.sourceAssetId,
      stemType: schema.stemAssets.stemType,
    }).from(schema.stemAssets).where(inArray(schema.stemAssets.id, savedTracks.map((track) => track.stemAssetId)));
    if (realFixture) {
      assert.deepEqual(
        savedTrackStemProvenance.filter((stem) => stem.sourceAssetId === vocalsSource.id).map((stem) => stem.stemType).sort(),
        ["vocals"],
        "the saved vocal track must point to the distinct donor song's separated vocal stem",
      );
      assert.deepEqual(
        savedTrackStemProvenance.filter((stem) => stem.sourceAssetId === bedSource.id).map((stem) => stem.stemType).sort(),
        ["bass", "drums", "other"],
        "the saved bed must contain the chosen instrumental's three non-vocal stems only",
      );
    }

    const savedClips = await dbModule.db
      .select()
      .from(schema.remixClips)
      .where(inArray(schema.remixClips.remixTrackId, savedTracks.map((t) => t.id)));
    assert.ok(savedClips.length >= 2, "remix must have persisted vocal and bed clips");

    // Exercise the user-facing blank sequencer-track -> save -> reopen -> versioned
    // WAV path independently of the optional full-song fixture. The existing
    // source clip is deliberately placed after the first bar so the first two
    // pad steps can prove their exact audio without being masked by other tracks.
    {
      const remixRoute = await import("../../../../remixes/[id]/route");
      const tracksRoute = await import("../../../../remixes/[id]/tracks/route");
      const versionsRoute = await import("../../../../remixes/[id]/versions/route");
      const mediaRoute = await import("../../../../exports/[id]/media/route");
      const { buildChopSequencerClips, readChopSequencerSteps, CHOP_SEQUENCER_TRACK_NAME } =
        await import("@workspace/arena/lib/waveyard/studio/vocal-chops");
      const [chopSession] = await dbModule.db.insert(schema.remixSessions).values({
        projectId: project.id,
        ownerId: savedSession.ownerId,
        name: "Sequencer persistence acceptance",
        masterVolume: 1,
        loopStartMs: 0,
        loopEndMs: null,
        tempoBpm: 120,
        timeSignatureNumerator: 4,
        timeSignatureDenominator: 4,
        gridDivision: "beat",
        snapEnabled: true,
        targetKey: null,
      }).returning();
      assert.ok(chopSession);
      const [originalTrack] = await dbModule.db.insert(schema.remixTracks).values({
        remixSessionId: chopSession.id,
        stemAssetId: vocalsStemRow.id,
        name: "Original vocal source",
        sortOrder: 0,
        volume: 1,
        pan: 0,
        muted: false,
        solo: false,
      }).returning();
      assert.ok(originalTrack);
      const [originalClip] = await dbModule.db.insert(schema.remixClips).values({
        remixTrackId: originalTrack.id,
        stemAssetId: vocalsStemRow.id,
        timelineStartMs: 2_000,
        durationMs: 500,
        sourceOffsetMs: 0,
        gain: 1,
        fadeInMs: 0,
        fadeOutMs: 0,
        tempoSyncEnabled: false,
        keySyncEnabled: false,
        beatSnapEnabled: false,
      }).returning();
      assert.ok(originalClip);

      const chopParams = { params: Promise.resolve({ id: chopSession.id }) };
      const blankTrackResponse = await tracksRoute.POST(
        new Request(`http://localhost/api/remixes/${chopSession.id}/tracks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ stemAssetId: vocalsStemRow.id, name: CHOP_SEQUENCER_TRACK_NAME }),
        }),
        chopParams,
      );
      assert.equal(blankTrackResponse.status, 201, "a same-project stem must create a blank sequencer track");
      const blankState = await blankTrackResponse.json() as {
        remix: typeof chopSession;
        tracks: Array<Record<string, unknown> & { id: string; name: string; stemAssetId: string; clips: Array<Record<string, unknown>> }>;
        automation: unknown[];
      };
      const sequencerTrack = blankState.tracks.find((track) => track.name === CHOP_SEQUENCER_TRACK_NAME);
      const originalTrackAfterCreate = blankState.tracks.find((track) => track.id === originalTrack.id);
      assert.ok(sequencerTrack, "the blank track must be returned by the production route");
      assert.equal(sequencerTrack.stemAssetId, vocalsStemRow.id);
      assert.deepEqual(sequencerTrack.clips, [], "creating the sequencer must not copy the source track's clips");
      assert.equal(originalTrackAfterCreate?.clips.length, 1, "the existing original clip must remain exactly once");

      const createVersion = async (name: string) => {
        const response = await versionsRoute.POST(
          new Request(`http://localhost/api/remixes/${chopSession.id}/versions`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name }),
          }),
          chopParams,
        );
        assert.equal(response.status, 201, `the ${name} state must be versioned`);
        return (await response.json() as { version: { id: string } }).version;
      };
      const emptyPatternVersion = await createVersion("Before chop pattern");

      const sampleDurationMs = 80;
      const sourceOffsetMs = findAudibleSourceOffsetMs(decodedVocalStem, sampleDurationMs);
      const sample = {
        id: "audible-vocal-chop",
        stemAssetId: vocalsStemRow.id,
        startMs: sourceOffsetMs,
        durationMs: sampleDurationMs,
      };
      const expectedSteps = ["audible-vocal-chop", null, "audible-vocal-chop", ...Array.from({ length: 13 }, () => null)];
      const sequencerClips = buildChopSequencerClips([sample], expectedSteps, blankState.remix.tempoBpm);
      assert.equal(sequencerClips.length, 2, "the pattern must create one clip for each assigned pad step");
      const arrangementInput = (state: typeof blankState, nextTracks: typeof blankState.tracks) => ({
        ...state.remix,
        tracks: nextTracks,
        automation: state.automation,
        expectedVersion: state.remix.version,
      });
      const tracksWithPattern = blankState.tracks.map((track) =>
        track.id === sequencerTrack.id
          ? { ...track, clips: sequencerClips }
          : track,
      );
      const patternSaveResponse = await remixRoute.PUT(
        new Request(`http://localhost/api/remixes/${chopSession.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(arrangementInput(blankState, tracksWithPattern)),
        }),
        chopParams,
      );
      assert.equal(patternSaveResponse.status, 200, "the generated pad clips must save through the version-checked Studio route");

      const staleSaveResponse = await remixRoute.PUT(
        new Request(`http://localhost/api/remixes/${chopSession.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(arrangementInput(blankState, blankState.tracks)),
        }),
        chopParams,
      );
      assert.equal(staleSaveResponse.status, 409, "an older blank-pattern edit must not overwrite the newer saved pattern");

      const reopenedResponse = await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${chopSession.id}`),
        chopParams,
      );
      assert.equal(reopenedResponse.status, 200, "the saved sequencer arrangement must reopen through the production route");
      const reopened = await reopenedResponse.json() as {
        remix: typeof chopSession;
        tracks: Array<Record<string, unknown> & { id: string; name: string; clips: Array<Record<string, unknown> & {
          stemAssetId: string;
          timelineStartMs: number;
          durationMs: number;
          sourceOffsetMs: number;
          chopStepIndex: number | null;
          chopSampleDurationMs: number | null;
        }> }>;
        automation: unknown[];
      };
      const reopenedSequencer = reopened.tracks.find((track) => track.id === sequencerTrack.id);
      const reopenedOriginal = reopened.tracks.find((track) => track.id === originalTrack.id);
      assert.ok(reopenedSequencer);
      assert.equal(reopenedSequencer.clips.length, 2);
      assert.equal(reopenedOriginal?.clips.length, 1, "saving the pattern must not duplicate original track clips");
      assert.deepEqual(
        readChopSequencerSteps(reopenedSequencer.clips, [sample], reopened.remix.tempoBpm),
        expectedSteps,
        "reopening the remix must reconstruct every assigned and empty sequencer step",
      );
      assert.deepEqual(
        reopenedSequencer.clips.map((clip) => [clip.chopStepIndex, clip.chopSampleDurationMs]),
        [[0, sampleDurationMs], [2, sampleDurationMs]],
        "step identity and uncapped chop length must survive database save and reload",
      );

      const patternVersion = await createVersion("Saved chop pattern");
      const [patternVersionRow] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, patternVersion.id));
      assert.ok(patternVersionRow);
      const patternSnapshot = JSON.parse(patternVersionRow.snapshot) as {
        tracks: Array<{ id: string; clips: Array<{ chopStepIndex: number | null; chopSampleDurationMs: number | null }> }>;
      };
      assert.equal(patternSnapshot.tracks.find((track) => track.id === sequencerTrack.id)?.clips.length, 2,
        "the immutable export version must contain both generated pad hits");

      const exportAndDecodeVersion = async (versionId: string, name: string) => {
        const [job] = await dbModule.db.insert(schema.exportJobs).values({
          projectId: project.id,
          remixSessionId: chopSession.id,
          remixVersionId: versionId,
          requestedById: chopSession.ownerId,
          status: "queued",
          stage: "queued",
          idempotencyKey: `chop-pattern-${name}-${randomUUID()}`,
          format: "wav",
          sampleRate: RATE,
          channels: 2,
        }).returning();
        assert.ok(job);
        const exportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
        await exportWorker.handleExportJob({
          exportJobId: job.id,
          projectId: project.id,
          remixSessionId: chopSession.id,
          remixVersionId: versionId,
          format: "wav",
        });
        const [completed] = await dbModule.db.select().from(schema.exportJobs)
          .where(eq(schema.exportJobs.id, job.id));
        assert.equal(completed.status, "complete", `${name} version must finish the local WAV export`);
        const response = await mediaRoute.GET(
          new Request(`http://localhost/api/exports/${job.id}/media`),
          { params: Promise.resolve({ id: job.id }) },
        );
        assert.equal(response.status, 200, `${name} WAV must be available through the production media route`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        assert.equal(sha256(bytes), (await dbModule.db.select().from(schema.exportAssets)
          .where(eq(schema.exportAssets.exportJobId, job.id)))[0]!.checksumSha256);
        const decoded = decodeWav16(bytes);
        assert.ok(decoded, `${name} WAV must decode as PCM`);
        return decoded!;
      };
      const staleVersionExport = await exportAndDecodeVersion(emptyPatternVersion.id, "stale-empty");
      assert.ok(windowRms(staleVersionExport.samples, staleVersionExport.channels, staleVersionExport.sampleRate, 10, 70) < 1e-4,
        "exporting an older version must not silently read the later live chop pattern");
      const patternExport = await exportAndDecodeVersion(patternVersion.id, "saved-pattern");
      assert.ok(windowRms(patternExport.samples, 2, RATE, 10, 70) > 0.0005,
        "the first saved chop must produce audible audio at its assigned step");
      assert.ok(windowRms(patternExport.samples, 2, RATE, 130, 240) < 1e-4,
        "the unassigned second step must remain silent");
      assert.ok(windowRms(patternExport.samples, 2, RATE, 260, 320) > 0.0005,
        "the repeated chop must produce audio at its second assigned step");
      assert.ok(Math.abs(patternExport.frames / RATE - 2.5) < 0.1,
        "the export duration must come from the original clip and include the sequencer pattern");

      // Force a validated, clip-bound paired-grid map through the real Studio
      // route, immutable version snapshot, FFmpeg worker and downloadable WAV.
      // This deterministic acceptance fixture exercises the production
      // persistence/render path even when no external separated-song manifest
      // is configured.
      const vocalStemId = savedTrackStemProvenance.find((stem) =>
        stem.sourceAssetId === vocalsSource.id && stem.stemType === "vocals")!.stemAssetId;
      const vocalTrack = savedTracks.find((track) => track.stemAssetId === vocalStemId)!;
      const vocalClip = savedClips.find((clip) => clip.stemAssetId === vocalStemId)!;
      const [timingStem] = await dbModule.db.select().from(schema.stemAssets)
        .where(eq(schema.stemAssets.id, vocalStemId));
      const [timingSource] = await dbModule.db.select().from(schema.sourceAssets)
        .where(eq(schema.sourceAssets.id, vocalsSource.id));
      assert.ok(timingStem && timingSource?.checksumSha256);
      const availableSourceMs = timingStem.durationSeconds * 1_000 - vocalClip.sourceOffsetMs;
      const sourceSpanMs = Math.min(vocalClip.durationMs / 0.9, availableSourceMs - 2);
      assert.ok(sourceSpanMs >= 500, "the persisted vocal clip must contain enough verified PCM for a local timing map");
      const baseStretchRatio = vocalClip.durationMs / sourceSpanMs;
      assert.ok(Math.abs(baseStretchRatio - 0.9) < 0.02,
        "the export fixture must use a non-unit base tempo so double application is observable");
      await dbModule.db.update(schema.remixSessions).set({ tempoBpm: 108, updatedAt: new Date() })
        .where(eq(schema.remixSessions.id, saveBody.remix.id));
      const midpointSourceMs = sourceSpanMs / 2;
      const timingMap = createPersistedClipTempoMap({
        clipId: vocalClip.id,
        remixTrackId: vocalTrack.id,
        stemAssetId: vocalStemId,
        sourceAssetId: vocalsSource.id,
        sourceChecksumSha256: timingSource.checksumSha256,
        stemChecksumSha256: timingStem.checksumSha256!,
        sourceOffsetMs: vocalClip.sourceOffsetMs,
        timelineStartMs: vocalClip.timelineStartMs,
        durationMs: vocalClip.durationMs,
        sessionTempoBpm: 108,
        baseStretchRatio,
        map: {
          points: [
            { sourceMs: 0, outputMs: 0 },
            { sourceMs: midpointSourceMs, outputMs: midpointSourceMs * baseStretchRatio * 0.995 },
            { sourceMs: sourceSpanMs, outputMs: vocalClip.durationMs },
          ],
          baselineFit: { matchedBeats: 4, comparedBeats: 8, meanErrorMs: 42 },
          correctedFit: { matchedBeats: 7, comparedBeats: 8, meanErrorMs: 11 },
          maximumRateDeviationPercent: 0.5,
          entryShiftMs: 0,
        },
      });
      assert.ok(timingMap, "the persisted clip map must satisfy timing, checksum, and local-rate bounds");
      const timingSnapshot = JSON.parse(initialVersion.snapshot) as Record<string, unknown> & {
        tracks: Array<Record<string, unknown> & { stemAssetId: string; clips: Array<Record<string, unknown> & { id: string }> }>;
        mashupPlan?: Record<string, unknown>;
      };
      timingSnapshot.tracks = timingSnapshot.tracks.map((track) => ({
        ...track,
        muted: track.stemAssetId !== vocalStemId,
        solo: false,
        volume: 1,
        clips: track.clips.map((clip) => clip.id === vocalClip.id
          ? { ...clip, gain: 1, fadeInMs: 0, fadeOutMs: 0, tempoSyncEnabled: true, keySyncEnabled: false }
          : clip),
      }));
      timingSnapshot.mashupPlan = {
        ...(timingSnapshot.mashupPlan ?? {}),
        clipTimingMaps: [timingMap],
      };
      timingSnapshot.tempoBpm = 108;
      const [timingVersion] = await dbModule.db.insert(schema.remixVersions).values({
        remixSessionId: saveBody.remix.id,
        createdById: savedSession.ownerId,
        name: "Paired-grid local timing acceptance",
        snapshot: JSON.stringify(timingSnapshot),
      }).returning();
      assert.ok(timingVersion);

      const timingRemixRoute = await import("../../../../remixes/[id]/route");
      const timingVersionsRoute = await import("../../../../remixes/[id]/versions/route");
      const timingReload = await timingRemixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      );
      assert.equal(timingReload.status, 200);
      const timingState = await timingReload.json() as {
        remix: typeof savedSession;
        tracks: Array<{ clips: Array<Record<string, unknown> & { id: string }> }>;
        automation: unknown[];
      };
      const rehydratedMap = timingState.tracks.flatMap((track) => track.clips)
        .find((clip) => clip.id === vocalClip.id)?.localTempoMap;
      assert.deepEqual(rehydratedMap, timingMap,
        "Studio must rehydrate the map only for the exact clip, source checksums, tempo and timing");
      const harmlessTimingEdit = await timingRemixRoute.PUT(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...timingState.remix,
            masterVolume: 0.9,
            tracks: timingState.tracks,
            automation: timingState.automation,
            expectedVersion: timingState.remix.version,
          }),
        }),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      );
      assert.equal(harmlessTimingEdit.status, 200, "an unrelated Studio edit must retain the bound clip identity");
      const timingEditVersionResponse = await timingVersionsRoute.POST(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}/versions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Paired-grid local timing saved edit" }),
        }),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      );
      assert.equal(timingEditVersionResponse.status, 201);
      const timingEditVersionBody = await timingEditVersionResponse.json() as { version: { id: string } };
      const [timingEditVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, timingEditVersionBody.version.id));
      assert.equal(
        (JSON.parse(timingEditVersion!.snapshot) as { mashupPlan?: { clipTimingMaps?: unknown[] } })
          .mashupPlan?.clipTimingMaps?.length,
        1,
        "unrelated edits must carry the map into the next immutable export version",
      );
      const afterHarmlessEdit = await (await timingRemixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      )).json() as {
        remix: typeof savedSession;
        tracks: Array<{ clips: Array<Record<string, unknown> & { id: string; stemAssetId: string; timelineStartMs: number }> }>;
        automation: unknown[];
      };
      assert.ok(afterHarmlessEdit.tracks.flatMap((track) => track.clips)
        .find((clip) => clip.id === vocalClip.id)?.localTempoMap,
      "the exact map must remain usable after a saved, unrelated Studio edit");
      const staleTimingEdit = await timingRemixRoute.PUT(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...afterHarmlessEdit.remix,
            tracks: afterHarmlessEdit.tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) => clip.id === vocalClip.id
                ? { ...clip, timelineStartMs: clip.timelineStartMs + 1 }
                : clip),
            })),
            automation: afterHarmlessEdit.automation,
            expectedVersion: afterHarmlessEdit.remix.version,
          }),
        }),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      );
      assert.equal(staleTimingEdit.status, 200);
      const staleTimingState = await (await timingRemixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      )).json() as { tracks: Array<{ clips: Array<Record<string, unknown> & { id: string }> }> };
      assert.equal(staleTimingState.tracks.flatMap((track) => track.clips)
        .find((clip) => clip.id === vocalClip.id)?.localTempoMap, undefined,
      "a changed clip boundary must never use a stale local map");
      const timingRestoreRoute = await import("../../../../remixes/[id]/versions/[versionId]/restore/route");
      const timingRestore = await timingRestoreRoute.POST(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}/versions/${timingEditVersionBody.version.id}/restore`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: saveBody.remix.id, versionId: timingEditVersionBody.version.id }) },
      );
      assert.equal(timingRestore.status, 200);
      const restoredTimingState = await (await timingRemixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        { params: Promise.resolve({ id: saveBody.remix.id }) },
      )).json() as { tracks: Array<{ clips: Array<Record<string, unknown> & { id: string }> }> };
      assert.deepEqual(restoredTimingState.tracks.flatMap((track) => track.clips)
        .find((clip) => clip.id === vocalClip.id)?.localTempoMap, timingMap,
      "version restore must restore clip identity and the original measured map");

      const timingStemBytes = new Uint8Array(await storage.getBuffer(timingStem.storageKey, 256 * 1024 * 1024));
      const decodedTimingStem = decodeWav16(timingStemBytes);
      assert.ok(decodedTimingStem?.channels === 2);
      const timingWindow = makeLocalTempoMapWindow(timingMap, RATE, 0, vocalClip.durationMs, 0);
      assert.ok(timingWindow);
      const sourceStartFrame = Math.round(vocalClip.sourceOffsetMs * RATE / 1_000);
      const sourcePcm = decodedTimingStem.samples.subarray(
        (sourceStartFrame + timingWindow.inputStartFrame) * 2,
        (sourceStartFrame + timingWindow.inputEndFrame) * 2,
      );
      const expectedMappedPcm = renderLocalTempoMapRange(sourcePcm, RATE, timingWindow);
      assert.ok(expectedMappedPcm);

      const [timingExportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: saveBody.remix.id,
        remixVersionId: timingVersion.id,
        requestedById: savedSession.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `paired-grid-local-map-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(timingExportJob);
      const exportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
      await exportWorker.handleExportJob({
        exportJobId: timingExportJob.id,
        projectId: project.id,
        remixSessionId: saveBody.remix.id,
        remixVersionId: timingVersion.id,
        format: "wav",
      });
      const [timingExportCompleted] = await dbModule.db.select().from(schema.exportJobs)
        .where(eq(schema.exportJobs.id, timingExportJob.id));
      assert.equal(timingExportCompleted.status, "complete",
        "the real local export worker must render a map-bound clip instead of double-applying global tempo");
      const timingExportMediaRoute = await import("../../../../exports/[id]/media/route");
      const timingExportResponse = await timingExportMediaRoute.GET(
        new Request(`http://localhost/api/exports/${timingExportJob.id}/media`),
        { params: Promise.resolve({ id: timingExportJob.id }) },
      );
      assert.equal(timingExportResponse.status, 200);
      const timingExported = decodeWav16(new Uint8Array(await timingExportResponse.arrayBuffer()));
      assert.ok(timingExported?.channels === 2 && timingExported.sampleRate === RATE);
      const clipStartFrame = Math.round(vocalClip.timelineStartMs * RATE / 1_000);
      const comparisonStartFrame = Math.round(0.25 * RATE);
      const comparisonEndFrame = Math.min(
        expectedMappedPcm.length / 2 - Math.round(0.25 * RATE),
        timingExported.frames - clipStartFrame - Math.round(0.25 * RATE),
      );
      let dot = 0;
      let expectedEnergy = 0;
      let actualEnergy = 0;
      for (let frame = comparisonStartFrame; frame < comparisonEndFrame; frame += 17) {
        const expectedSample = (expectedMappedPcm[frame * 2]! + expectedMappedPcm[frame * 2 + 1]!) / 2;
        const actualFrame = clipStartFrame + frame;
        const actualSample = (timingExported.samples[actualFrame * 2]! + timingExported.samples[actualFrame * 2 + 1]!) / 2;
        dot += expectedSample * actualSample;
        expectedEnergy += expectedSample * expectedSample;
        actualEnergy += actualSample * actualSample;
      }
      const exportCorrelation = dot / Math.sqrt(expectedEnergy * actualEnergy);
      assert.ok(Number.isFinite(exportCorrelation) && exportCorrelation > 0.94,
        `downloaded WAV must render the same WSOLA waveform as Studio preview (mid-clip correlation ${exportCorrelation})`);
      console.info(JSON.stringify({
        waveyardLocalTempoMapStudioExport: {
          clipId: vocalClip.id,
          nonUnitBaseTempoRatio: baseStretchRatio,
          exportDurationMs: vocalClip.durationMs,
          midClipPreviewToDownloadCorrelation: Number(exportCorrelation.toFixed(4)),
        },
      }));
    }

    if (realFixture) {
      const donorVocalStem = savedTrackStemProvenance.find((stem) =>
        stem.sourceAssetId === vocalsSource.id && stem.stemType === "vocals");
      assert.ok(donorVocalStem, "the saved donor vocal clip must retain its source provenance");
      const persistedVocalClips = savedClips.filter((clip) => clip.stemAssetId === donorVocalStem.stemAssetId);
      assert.equal(persistedVocalClips.length, planBody.plan?.segments.length,
        "the chosen passage plan must save each planned donor vocal clip");
      for (const [index, clip] of persistedVocalClips.entries()) {
        const plannedSegment = planBody.plan!.segments[index]!;
        assert.equal(clip.timelineStartMs, plannedSegment.mashupStartMs,
          "the all-track passage entry must survive the route's save transaction");
        assert.equal(clip.sourceOffsetMs, plannedSegment.vocalsFromMs,
          "saving a later passage must not trim away earlier donor material");
        assert.equal(clip.durationMs, plannedSegment.mashupEndMs - plannedSegment.mashupStartMs);
      }
    }

    for (const clip of savedClips) {
      assert.ok(Number.isFinite(clip.timelineStartMs) && clip.timelineStartMs >= 0);
      assert.ok(clip.durationMs > 0);
      assert.ok(clip.gain > 0 && clip.gain <= 1);
    }

    if (realFixture) {
      const remixRoute = await import("../../../../remixes/[id]/route");
      const versionsRoute = await import("../../../../remixes/[id]/versions/route");
      const restoreRoute = await import("../../../../remixes/[id]/versions/[versionId]/restore/route");
      const remixParams = { params: Promise.resolve({ id: saveBody.remix.id }) };
      const reload = await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        remixParams,
      );
      assert.equal(reload.status, 200, "a saved real-stem session must reopen through the production Studio API");
      const reopened = await reload.json() as {
        remix: typeof savedSession;
        tracks: Array<Record<string, unknown> & { id: string; clips: Array<Record<string, unknown>> }>;
        automation: unknown[];
      };
      assert.equal(reopened.remix.id, saveBody.remix.id);
      assert.ok(reopened.tracks.length >= 2);
      assert.ok(reopened.tracks.reduce((sum, track) => sum + track.clips.length, 0) >= 2);
      const reopenedVocalClips = reopened.tracks
        .flatMap((track) => track.clips)
        .filter((clip) => clip.stemAssetId === savedTrackStemProvenance.find((stem) =>
          stem.sourceAssetId === vocalsSource.id && stem.stemType === "vocals")?.stemAssetId);
      assert.equal(
        reopenedVocalClips.filter((clip) => clip.localTempoMap).length,
        plannedLocalMaps.length,
        "the production reopen route must rehydrate only the source-current clip maps",
      );
      assert.deepEqual(
        reopenedVocalClips.map((clip) => [clip.timelineStartMs, clip.sourceOffsetMs]),
        savedClips
          .filter((clip) => reopenedVocalClips.some((reopenedClip) => reopenedClip.id === clip.id))
          .map((clip) => [clip.timelineStartMs, clip.sourceOffsetMs]),
        "the reopened Studio must retain the selected passage timing and full donor source offset",
      );

      const editInput = {
        ...reopened.remix,
        masterVolume: 0.85,
        tracks: reopened.tracks,
        automation: reopened.automation,
        expectedVersion: reopened.remix.version,
      };
      const editResponse = await remixRoute.PUT(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(editInput),
        }),
        remixParams,
      );
      assert.equal(editResponse.status, 200, "the real-stem arrangement must accept a version-checked Studio edit");

      const versionResponse = await versionsRoute.POST(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}/versions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Real-song acceptance edit" }),
        }),
        remixParams,
      );
      assert.equal(versionResponse.status, 201, "the edited real-stem arrangement must persist a named version");
      const versionBody = await versionResponse.json() as { version: { id: string } };
      assert.ok(versionBody.version.id);
      const [editedVersion] = await dbModule.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, versionBody.version.id));
      assert.ok(editedVersion);
      const editedSnapshot = JSON.parse(editedVersion.snapshot) as {
        mashupPlan?: { passageSearch?: { selectedDonorSectionId?: string | null; selectedBedSectionId?: string | null } | null };
      };
      assert.equal(
        (editedSnapshot.mashupPlan as { clipTimingMaps?: unknown[] } | undefined)?.clipTimingMaps?.length ?? 0,
        plannedLocalMaps.length,
        "an unrelated mixer edit must retain the complete local timing-map provenance",
      );
      assert.deepEqual(
        [
          editedSnapshot.mashupPlan?.passageSearch?.selectedDonorSectionId ?? null,
          editedSnapshot.mashupPlan?.passageSearch?.selectedBedSectionId ?? null,
        ],
        [
          planBody.plan?.passageSearch?.selectedDonorSectionId ?? null,
          planBody.plan?.passageSearch?.selectedBedSectionId ?? null,
        ],
        "later edited versions retain the original passage-selection provenance",
      );

      const editedReload = await (await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        remixParams,
      )).json() as {
        remix: typeof savedSession;
        tracks: Array<{ clips: Array<Record<string, unknown> & { id: string; stemAssetId: string; timelineStartMs: number }> }>;
      };
      assert.equal(editedReload.remix.masterVolume, 0.85, "the Studio edit must survive a fresh API read");
      assert.ok(editedReload.tracks.reduce((sum, track) => sum + track.clips.length, 0) >= 2,
        "the saved real clips must survive reopening");
      assert.equal(
        editedReload.tracks.flatMap((track) => track.clips).filter((clip) => clip.localTempoMap).length,
        plannedLocalMaps.length,
        "a harmless gain/master edit must not discard the same persisted map",
      );

      const divergentInput = {
        ...editedReload.remix,
        masterVolume: 0.35,
        tracks: editedReload.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => clip.stemAssetId === reopenedVocalClips[0]?.stemAssetId
            ? { ...clip, timelineStartMs: clip.timelineStartMs + 1 }
            : clip),
        })),
        automation: reopened.automation,
        expectedVersion: editedReload.remix.version,
      };
      const divergentSave = await remixRoute.PUT(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(divergentInput),
        }),
        remixParams,
      );
      assert.equal(divergentSave.status, 200);
      const staleMapReload = await (await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        remixParams,
      )).json() as { tracks: Array<{ clips: Array<Record<string, unknown> & { stemAssetId: string }> }> };
      assert.equal(
        staleMapReload.tracks.flatMap((track) => track.clips)
          .filter((clip) => clip.stemAssetId === reopenedVocalClips[0]?.stemAssetId && clip.localTempoMap).length,
        0,
        "a timeline edit must reject the previously measured clip map and use continuous tempo fallback",
      );
      const restoreResponse = await restoreRoute.POST(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}/versions/${versionBody.version.id}/restore`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: saveBody.remix.id, versionId: versionBody.version.id }) },
      );
      assert.equal(restoreResponse.status, 200, "Studio must restore the saved real-song version");
      const restored = await (await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${saveBody.remix.id}`),
        remixParams,
      )).json() as { remix: typeof savedSession; tracks: Array<{ clips: unknown[] }> };
      assert.equal(restored.remix.masterVolume, 0.85, "restore must recover the exact saved mixer level");
      assert.ok(restored.tracks.reduce((sum, track) => sum + track.clips.length, 0) >= 2);
      assert.equal(
        restored.tracks.flatMap((track) => track.clips)
          .filter((clip) => (clip as Record<string, unknown>).localTempoMap).length,
        plannedLocalMaps.length,
        "restoring the measured version must reinstate its exact clip identity and local timing map",
      );

      // Run the same local export worker that consumes versioned Studio state.
      // This avoids reporting a queued job as a rendered file when no queue is
      // present in the acceptance sandbox.
      const [exportJob] = await dbModule.db.insert(schema.exportJobs).values({
        projectId: project.id,
        remixSessionId: saveBody.remix.id,
        remixVersionId: versionBody.version.id,
        requestedById: (await dbModule.db.select().from(schema.remixSessions)
          .where(eq(schema.remixSessions.id, saveBody.remix.id)))[0]!.ownerId,
        status: "queued",
        stage: "queued",
        idempotencyKey: `real-mashup-export-${randomUUID()}`,
        format: "wav",
        sampleRate: RATE,
        channels: 2,
      }).returning();
      assert.ok(exportJob);
      const exportWorker = await import("@workspace/arena/lib/waveyard/worker-local/export");
      await exportWorker.handleExportJob({
        exportJobId: exportJob.id,
        projectId: project.id,
        remixSessionId: saveBody.remix.id,
        remixVersionId: versionBody.version.id,
        format: "wav",
      });
      const [completedJob] = await dbModule.db.select().from(schema.exportJobs)
        .where(eq(schema.exportJobs.id, exportJob.id));
      assert.equal(completedJob.status, "complete", "the persisted Studio version must finish the actual WAV export worker");
      const [exportAsset] = await dbModule.db.select().from(schema.exportAssets)
        .where(eq(schema.exportAssets.exportJobId, exportJob.id));
      assert.ok(exportAsset, "the worker must persist a verified export asset");
      assert.equal(exportAsset.sampleRate, RATE);
      assert.equal(exportAsset.channels, 2);
      const exportedWavPath = process.env.WAVEYARD_MASHUP_REAL_STUDIO_EXPORT_PATH?.trim();
      const outputPath = exportedWavPath ? realFixturePath(exportedWavPath) : path.join(fixtureRoot, "studio-export.wav");
      await mkdir(path.dirname(outputPath), { recursive: true });
      const exportMediaRoute = await import("../../../../exports/[id]/media/route");
      const mediaResponse = await exportMediaRoute.GET(
        new Request(`http://localhost/api/exports/${exportJob.id}/media`),
        { params: Promise.resolve({ id: exportJob.id }) },
      );
      assert.equal(mediaResponse.status, 200, "the persisted Studio export must be downloadable through the production media endpoint");
      assert.equal(mediaResponse.headers.get("content-type"), "audio/wav");
      assert.equal(Number(mediaResponse.headers.get("content-length")), exportAsset.fileSizeBytes);
      const exportedWavBytes = new Uint8Array(await mediaResponse.arrayBuffer());
      assert.equal(exportedWavBytes.byteLength, exportAsset.fileSizeBytes);
      assert.equal(sha256(exportedWavBytes), exportAsset.checksumSha256,
        "the downloaded bytes must match the export worker's persisted checksum");
      await writeFile(outputPath, exportedWavBytes);
      const exportedWav = decodeWav16(exportedWavBytes);
      assert.ok(exportedWav, "the persisted Studio export must decode as WAV");
      assert.equal(exportedWav!.sampleRate, RATE);
      assert.equal(exportedWav!.channels, 2);
      assert.ok(Math.abs(exportedWav!.frames / RATE - bedDurationSeconds) < 1.1,
        "the persisted Studio export must keep the complete bed duration");

      const reportPath = process.env.WAVEYARD_MASHUP_REAL_REPORT_PATH?.trim();
      if (reportPath) {
        const resolvedReportPath = realFixturePath(reportPath);
        const report = JSON.parse(await readFile(resolvedReportPath, "utf8")) as Record<string, unknown>;
        report.studio = {
          sessionId: saveBody.remix.id,
          versionId: versionBody.version.id,
          trackCount: restored.tracks.length,
          clipCount: restored.tracks.reduce((sum, track) => sum + track.clips.length, 0),
          passageEvaluation: {
            vocalsFilename: realFixture.vocals.filename,
            vocalsChecksumSha256: sha256(vocalsOriginal),
            bedFilename: realFixture.bed.filename,
            bedChecksumSha256: sha256(bedOriginal),
            groundTruthStatus: "not-provided",
            accuracyMetrics: null,
            note: "Analyzer sections are structural time windows; no manual verse/chorus boundary labels were provided.",
            evaluatedPlan: {
              segments: planBody.plan?.segments ?? [],
              passageSearch: planBody.plan?.passageSearch ?? null,
              rationale: planBody.plan?.rationale ?? [],
              warnings: planBody.plan?.warnings ?? [],
            },
          },
          trackStemProvenance: savedTrackStemProvenance,
          masterVolumeAfterRestore: restored.remix.masterVolume,
          export: {
            jobId: exportJob.id,
            status: completedJob.status,
            filename: exportAsset.filename,
            checksumSha256: exportAsset.checksumSha256,
            fileSizeBytes: exportAsset.fileSizeBytes,
            durationSeconds: exportedWav!.frames / RATE,
            sampleRate: exportedWav!.sampleRate,
            channels: exportedWav!.channels,
            storageKey: exportAsset.storageKey,
          },
        };
        if (realFixture) {
          const capturedAt = new Date().toISOString();
          const passageEvaluations = planBody.plan?.passageSearch?.evaluations ?? [];
          const vocalsKey = realRecordingKey(realFixture.vocals.filename);
          const bedKey = realRecordingKey(realFixture.bed.filename);
          assert.notEqual(vocalsKey, bedKey, "real fixture recordings must have distinct report identities");
          const persistedVocalRuns = async (sourceAssetId: string, sourceChecksumSha256: string) => {
            const [analysis] = await dbModule.db.select().from(schema.vocalAnalyses).where(and(
              eq(schema.vocalAnalyses.projectId, project.id),
              eq(schema.vocalAnalyses.sourceAssetId, sourceAssetId),
              eq(schema.vocalAnalyses.status, "complete"),
              eq(schema.vocalAnalyses.sourceChecksumSha256, sourceChecksumSha256),
            )).orderBy(desc(schema.vocalAnalyses.createdAt)).limit(1);
            return analysis ? dbModule.db.select({
              startMs: schema.vocalPhrases.startMs,
              endMs: schema.vocalPhrases.endMs,
              confidence: schema.vocalPhrases.confidence,
            }).from(schema.vocalPhrases)
              .where(eq(schema.vocalPhrases.vocalAnalysisId, analysis.id))
              .orderBy(schema.vocalPhrases.startMs) : [];
          };
          const vocalsChecksum = sha256(vocalsOriginal);
          const bedChecksum = sha256(bedOriginal);
          const [vocalsPitchRuns, bedPitchRuns] = await Promise.all([
            persistedVocalRuns(vocalsSource.id, vocalsChecksum),
            persistedVocalRuns(bedSource.id, bedChecksum),
          ]);
          const recording = (
            filename: string,
            sourceChecksumSha256: string,
            durationSeconds: number,
            pitchContinuityRuns: typeof vocalsPitchRuns,
          ) => {
            const sections = realSectionsBySourceChecksum[sourceChecksumSha256] ?? [];
            return {
              filename,
              sourceSha256: sourceChecksumSha256,
              sourceDurationMs: Math.round(durationSeconds * 1000),
              pitchContinuityRuns,
              sections,
              sectionBoundaries: sections.slice(1).map((section) => section.startMs),
              donorWindows: passageEvaluations
                .filter((evaluation) => evaluation.vocalSourceSha256 === sourceChecksumSha256)
                .map((evaluation) => ({
                  vocalSourceSha256: evaluation.vocalSourceSha256,
                  startMs: evaluation.donorStartMs,
                  endMs: evaluation.donorEndMs,
                  rankedBedCandidates: (evaluation.rankedBedCandidates ?? []).map((candidate) => ({
                    rank: candidate.rank,
                    bedSourceSha256: candidate.bedSourceSha256,
                    bedStartMs: candidate.bedStartMs,
                    bedEndMs: candidate.bedEndMs,
                    relativeScore: candidate.relativeScore,
                    selected: candidate.selected,
                  })),
                })),
              measurementNote:
                "Persisted isolated-vocal pitch-continuity runs; not words, syllables, or lyric meaning.",
            };
          };
          const vocalsRecording = recording(
            realFixture.vocals.filename,
            vocalsChecksum,
            realFixture.vocals.durationSeconds,
            vocalsPitchRuns,
          );
          const bedRecording = recording(
            realFixture.bed.filename,
            bedChecksum,
            realFixture.bed.durationSeconds,
            bedPitchRuns,
          );
          const predictionSnapshot = {
            schemaVersion: 2,
            producer: "Waveyard production mashup route",
            producerRevision:
              process.env.WAVEYARD_MASHUP_PRODUCER_REVISION?.trim() || null,
            capturedAt,
            recordings: {
              [vocalsKey]: vocalsRecording,
              [bedKey]: bedRecording,
            },
            sectionLabelLimit:
              "Structural labels such as section, rhythm-repeat, and energy-change are not verse, chorus, bridge, or breakdown classifications.",
          };
          assert.equal(
            predictionSnapshot.recordings[vocalsKey].sections.length,
            realSectionPassageEvidence?.vocals.sectionCount,
            "the snapshot must export every persisted vocal-source section under its actual filename",
          );
          assert.equal(
            predictionSnapshot.recordings[bedKey].sections.length,
            realSectionPassageEvidence?.bed.sectionCount,
            "the snapshot must export every persisted bed section under its actual filename",
          );
          assert.equal(
            predictionSnapshot.recordings[vocalsKey].pitchContinuityRuns.length,
            realVocalVoicingEvidence?.count,
            "the snapshot must export all persisted pitch-continuity intervals for the vocal source",
          );
          assert.deepEqual(
            predictionSnapshot.recordings[vocalsKey].sectionBoundaries,
            predictionSnapshot.recordings[vocalsKey].sections
              .slice(1)
              .map((section) => section.startMs),
            "vocal-source boundaries must be the persisted starts of the next sections",
          );
          assert.deepEqual(
            predictionSnapshot.recordings[bedKey].sectionBoundaries,
            predictionSnapshot.recordings[bedKey].sections
              .slice(1)
              .map((section) => section.startMs),
            "bed boundary timestamps must be the persisted starts of the next sections",
          );
          for (const recording of Object.values(
            predictionSnapshot.recordings,
          )) {
            assert.ok(
              recording.sections.every(
                (section) =>
                  section.endMs <= recording.sourceDurationMs + 50,
              ),
              "persisted structural sections must end within 50 ms of source duration metadata",
            );
          }
          assert.equal(
            predictionSnapshot.recordings[vocalsKey].donorWindows.length,
            planBody.plan?.passageSearch?.evaluatedDonorPassageCount,
            "the snapshot must retain every evaluated donor window, including those without candidates",
          );
          report.predictionSnapshot = predictionSnapshot;
          const predictionPath = process.env.WAVEYARD_GROUND_TRUTH_PREDICTIONS_PATH?.trim();
          if (predictionPath) {
            const resolvedPredictionPath = realFixturePath(predictionPath);
            await mkdir(path.dirname(resolvedPredictionPath), { recursive: true });
            await writeFile(
              resolvedPredictionPath,
              `${JSON.stringify(predictionSnapshot, null, 2)}\n`,
            );
          }
        }
        await writeFile(resolvedReportPath, `${JSON.stringify(report, null, 2)}\n`);
      }
    } else {
      // Existing fixture regression: persistence and version increments remain
      // covered for generated tones without requiring a real listening file.
      await dbModule.db.transaction(async (tx) => {
        await tx
          .update(schema.remixSessions)
          .set({ masterVolume: 0.9, version: savedSession.version + 1 })
          .where(eq(schema.remixSessions.id, savedSession.id));
      });

      const [updatedSession] = await dbModule.db
        .select()
        .from(schema.remixSessions)
        .where(eq(schema.remixSessions.id, savedSession.id));
      assert.equal(updatedSession.version, savedSession.version + 1);
      assert.equal(updatedSession.masterVolume, 0.9);

    }
  } catch (error) {
    // Report where it died. Without this, the only signal CI produced was an
    // uncaught 57P01 from a pg client during teardown, which describes how the
    // cluster went away rather than what actually failed.
    accTrace(`test:threw:${error instanceof Error ? error.constructor.name : typeof error}`);
    console.error(`ACCEPTANCE_FAILURE ${String(error instanceof Error ? (error.stack ?? error.message) : error).slice(0, 3000)}`);
    throw error;
  } finally {
    // Close the pool before stopping the server, then clear the handle so a
    // retry can spawn a fresh cluster instead of skipping teardown against a
    // dead process. Order matters: stopping the cluster while a pooled client
    // is still connected surfaces as "terminating connection due to
    // administrator command" on that client.
    //
    // A straggling client can still observe the stopped cluster just after the
    // test ends, which the runner reports as an uncaught exception. CI runs the
    // suite with --test-force-exit for that harness race; the assertions
    // themselves pass.
    // pg.Pool re-emits an idle client's socket error as a pool "error" event.
    // An EventEmitter with no "error" listener throws, which is how a
    // connection that dies during cluster shutdown becomes an uncaught
    // exception attributed to this test. Attaching a listener is the standard
    // pg practice and only affects teardown.
    try {
      dbModule?.pool.on("error", () => undefined);
    } catch {
      /* pool already gone */
    }
    try {
      await dbModule?.pool.end();
    } catch {
      /* already closed */
    }
    // pool.end() resolves once the pool stops issuing work, but a client's
    // socket can still emit its close event afterwards. If pg_ctl stops the
    // server first, that client reports "terminating connection due to
    // administrator command" as an uncaught exception, which the runner turns
    // into a test failure even though every assertion passed. Let those events
    // settle while the test is still running.
    const settle = async () => {
      for (let turn = 0; turn < 3; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    await settle();
    // Wait until no backend from this test is left, *while the server is still
    // running*. Every client that could observe the shutdown is then already
    // gone, so stopping the cluster cannot raise "terminating connection due to
    // administrator command" in anybody. Closing the pool alone is not enough:
    // it resolves once the pool stops issuing work, not when its sockets are
    // closed.
    if (postgresProcess && postgresProcess.exitCode === null && postgresPort !== undefined && postgresPassword && postgresDatabase) {
      const deadline = Date.now() + 10_000;
      let remaining = -1;
      let terminated = 0;
      let grantedGrace = false;
      while (Date.now() < deadline) {
        try {
          const observer = new Client({ connectionString: `postgres://arena:${postgresPassword}@127.0.0.1:${postgresPort}/${postgresDatabase}` });
          await observer.connect();
          const result = await observer.query(
            "select pid from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()",
          );
          const pids = result.rows.map((row: { pid: number }) => row.pid);
          remaining = pids.length;
          if (remaining === 0) {
            await observer.end();
            break;
          }
          // A client is still checked out after pool.end(). That means it was
          // never released, so the pool cannot close it and stopping the
          // cluster would disconnect it under a live reader. Give the owner a
          // short grace period, then terminate the remaining backends: by now
          // every pool socket has already been closed, so this cannot break a
          // healthy connection the way terminating before pool.end() did.
          if (!grantedGrace && Date.now() > deadline - 8_000) {
            grantedGrace = true;
            await new Promise((resolve) => setTimeout(resolve, 1_000));
            continue;
          }
          if (grantedGrace) {
            await observer.query(
              "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()",
            );
            terminated += pids.length;
          }
          await observer.end();
        } catch {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (process.env.WAVEYARD_TEARDOWN_DIAGNOSTICS?.trim()) {
        console.error(`TEARDOWN_DIAGNOSTICS backends_before_stop=${remaining} terminated=${terminated}`);
      }
    }
    if (process.env.WAVEYARD_TEARDOWN_DIAGNOSTICS?.trim()) {
      // Printed unconditionally so a missing line is itself information: it
      // tells us the polling block was skipped, which is the difference between
      // "zero backends remained" and "we never looked".
      console.error(
        `TEARDOWN_DIAGNOSTICS polled=${postgresProcess !== undefined && postgresProcess.exitCode === null && postgresPort !== undefined && Boolean(postgresPassword) && Boolean(postgresDatabase)}`,
      );
    }
    if (postgresProcess && postgresProcess.exitCode === null) {
      if (process.env.WAVEYARD_TEARDOWN_DIAGNOSTICS?.trim()) {
        // Name the connections that outlive pool.end(). Without this, a
        // teardown race is indistinguishable from a real route failure in CI.
        try {
          const probe = new Client({ connectionString: `postgres://arena:${databasePassword}@127.0.0.1:${port}/${databaseName}` });
          await probe.connect();
          const live = await probe.query(
            "select pid, application_name, state, backend_start, query from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() order by backend_start",
          );
          console.error(`TEARDOWN_DIAGNOSTICS live_backends=${JSON.stringify(live.rows)}`);
          await probe.end();
        } catch (error) {
          console.error(`TEARDOWN_DIAGNOSTICS probe_failed=${String(error)}`);
        }
      }
      spawnSync(postgresBinaries.pgCtl!, ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], { timeout: 30_000 });
      await settle();
      postgresProcess.kill();
      postgresProcess = undefined;
    }
    await rm(fixtureRoot, { recursive: true, force: true }).catch(() => undefined);
  }
  },
);
