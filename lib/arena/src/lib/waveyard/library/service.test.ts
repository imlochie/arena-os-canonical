/**
 * Listening-layer service tests — REAL integration, real PostgreSQL.
 *
 * These are not contract mocks: the suite boots the actual embedded
 * PostgreSQL cluster (the same @embedded-postgres binaries the desktop
 * runtime ships), applies the canonical desktop-migrations, points DATABASE_URL
 * and the private storage dir at temp locations, then exercises the service
 * exactly as the API routes do — intake through the shared pipeline
 * (ffprobe, checksum, private storage, separation/waveform job rows),
 * tracks, search, play counting, playback state, queue, playlists, stem
 * availability, and the studio/library project separation.
 */

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { and, asc, eq, or } from "drizzle-orm";
import { checksumFile, probeAudio } from "@workspace/arena/lib/waveyard/audio";
import { requireTool } from "@workspace/arena/lib/waveyard/ffmpeg";
import {
  ANALYSIS_PCM_RATE,
  decodeMonoPcm,
  detectVocalPitchFrames,
} from "../worker-local/analysis-engine";
import { DESKTOP_ANALYSIS_ENGINE_VERSION } from "../types/analysis-provenance";
import {
  LOCAL_VOCAL_ANALYSIS_ENGINE,
  LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
  normaliseVocalPitchFrames,
  segmentVocalPhrases,
} from "../types/vocal-analysis";
import { LOCAL_DRUM_ANALYSIS_ENGINE, LOCAL_DRUM_ANALYSIS_ENGINE_VERSION } from "../types/drum-analysis";
import { getStorage } from "../storage";
import { createAudioBackupCsv, createVerifiedAudioBackupZip } from "./audio-backup";
import { restoreVerifiedAudioBackupZip } from "./audio-restore";
import { FOUR_STEM_MODELS } from "../worker-local/pinned-models.test-helper";

// The route handlers under test resolve the desktop/local owner from
// NODE_ENV. Establish the test mode before any route module is imported
// dynamically so the suite does not depend on the runner's ambient env.
process.env.NODE_ENV ??= "test";

function findWorkspaceRoot(start: string): string {
  let directory = path.resolve(start);
  while (true) {
    if (existsSync(path.join(directory, "pnpm-workspace.yaml"))) return directory;
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error("Could not locate pnpm-workspace.yaml from the Waveyard service test.");
    directory = parent;
  }
}

const repoRoot = findWorkspaceRoot(path.dirname(fileURLToPath(import.meta.url)));
const arenaRoot = path.join(repoRoot, "lib", "arena");
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const RECOVERY_OWNER = "33333333-3333-4333-8333-333333333333";
const START_OWNER = "44444444-4444-4444-8444-444444444444";
const RESTORE_OWNER = "55555555-5555-4555-8555-555555555555";
const REPAIR_OWNER = "66666666-6666-4666-8666-666666666666";

type ServiceModule = typeof import("./service");
type SessionServiceModule = typeof import("./session-service");
type DbModule = typeof import("@workspace/db");
type SchemaModule = typeof import("@workspace/db/waveyardSchema");

let service: ServiceModule;
let sessionService: SessionServiceModule;
let db: DbModule;
let schema: SchemaModule;
let pool: import("pg").Pool;
let client: import("pg").Client | null = null;
let postgresProcess: import("node:child_process").ChildProcess | null = null;
let root: string | null = null;
let dataDir: string | null = null;

function embeddedBinary(name: string): string {
  const pkg = process.platform === "win32" ? "windows-x64" : "linux-x64";
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const bundledCandidates = [
    path.join(repoRoot, "node_modules", "@embedded-postgres", pkg, "native", "bin", exe),
    path.join(repoRoot, "desktop", "node_modules", "@embedded-postgres", pkg, "native", "bin", exe),
  ];
  const bundled = bundledCandidates.find(existsSync);
  if (bundled) return bundled;
  const locator = process.platform === "win32" ? "where.exe" : "which";
  const located = spawnSync(locator, [exe], { encoding: "utf8" }).stdout?.trim().split(/\r?\n/)[0];
  return located && existsSync(located) ? located : bundledCandidates[0];
}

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

async function runStudioHandoffBrowserAcceptance(
  sessionId: string,
  directory: string,
  expectedStems: Record<"vocals" | "drums" | "bass" | "other", string> & { originalOther: string },
  expectedTransforms: Array<{
    stemType: "vocals" | "drums" | "bass" | "other";
    stemAssetId: string;
    sourceRate: number;
    pitchShiftSemitones: number;
  }>,
) {
  const apiPort = await freePort();
  const webPort = await freePort();
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const webOrigin = `http://127.0.0.1:${webPort}`;
  const apiLogPath = path.join(directory, "studio-handoff-browser-api.log");
  const webLogPath = path.join(directory, "studio-handoff-browser-web.log");
  const start = (
    args: string[],
    environment: NodeJS.ProcessEnv,
    logPath: string,
  ) => {
    const fd = openSync(logPath, "w");
    try {
      const windowsApi = process.platform === "win32" && args.includes("@workspace/api-server");
      return spawn(windowsApi ? process.execPath : process.platform === "win32" ? "cmd.exe" : "pnpm", windowsApi ? [path.join(repoRoot, "scripts/node_modules/tsx/dist/cli.mjs"), path.join(repoRoot, "artifacts/api-server/src/index.ts")] : process.platform === "win32" ? ["/d", "/s", "/c", "pnpm.cmd", ...args] : args, {
        cwd: repoRoot,
        env: environment,
        detached: process.platform !== "win32",
        stdio: ["ignore", fd, fd],
      });
    } finally {
      closeSync(fd);
    }
  };
  const api = start(
    ["--filter", "@workspace/api-server", "run", "dev"],
    {
      ...process.env,
      NODE_ENV: "development",
      ARENA_DESKTOP_MODE: "1",
      ARENA_WEB_ROOT: repoRoot,
      PORT: String(apiPort),
    },
    apiLogPath,
  );
  const web = start(
    ["--filter", "@workspace/arenaforge", "run", "dev"],
    {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(webPort),
      BASE_PATH: "/",
    },
    webLogPath,
  );
  const stop = async (child: ReturnType<typeof spawn>) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGTERM");
      else if (child.pid) spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch { /* The child may have exited between the status check and signal. */ }
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 5_000))]);
    if (child.exitCode === null && child.signalCode === null) {
      try {
        if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch { /* Already stopped. */ }
    }
  };
  let browser: { close(): Promise<void> } | undefined;
  let browserContext: { unrouteAll(options: {behavior: "wait"}): Promise<void> } | undefined;
  try {
    const waitForHttp = async (url: string, child: ReturnType<typeof spawn>, label: string) => {
      let lastError = "not responding yet";
      for (let attempt = 0; attempt < 120; attempt += 1) {
        assert.equal(child.exitCode, null, `${label} exited before becoming ready.`);
        try {
          const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
          if (response.ok) return;
          lastError = `HTTP ${response.status}`;
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error(`${label} did not become ready (${lastError}).`);
    };
    await Promise.all([
      waitForHttp(`${apiOrigin}/api/healthz`, api, "The isolated Waveyard API"),
      waitForHttp(`${webOrigin}/waveyard/session/${sessionId}`, web, "The isolated Waveyard web app"),
    ]);
    const requireFromApi = createRequire(path.join(repoRoot, "artifacts/api-server/package.json"));
    const { chromium } = requireFromApi("playwright-core");
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH
        ?? (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined),
      headless: true,
      args: process.platform === "win32" ? [] : ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext();
    browserContext = context;
    await context.route(`${webOrigin}/api/**`, async (route: {
      request(): { url(): string };
      fetch(options: { url: string }): Promise<unknown>;
      fulfill(options: { response: unknown }): Promise<void>;
    }) => {
      const requested = new URL(route.request().url());
      const response = await route.fetch({
        url: `${apiOrigin}${requested.pathname}${requested.search}`,
        headers: {
          origin: apiOrigin,
          "sec-fetch-site": "same-origin",
        },
      });
      await route.fulfill({ response });
    });
    const page = await context.newPage();
    const browserErrors: string[] = [];
    const browserRequestFailures: string[] = [];
    page.on("pageerror", (error: Error) => browserErrors.push(error.message));
    page.on("requestfailed", (request: { url(): string; failure(): { errorText?: string } | null }) => {
      browserRequestFailures.push(`${request.url()}: ${request.failure()?.errorText ?? "failed"}`);
    });
    await page.goto(`${webOrigin}/waveyard/session/${sessionId}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every((element) => element.readyState >= 2);
    }, undefined, { timeout: 30_000 });
    await page.evaluate(() => {
      const root = document.documentElement;
      let previous = "";
      const observer = new MutationObserver(() => {
        const current = document.querySelector('[data-testid="session-status"]')?.textContent?.trim() ?? "";
        if (current && current !== previous) {
          root.dataset.handoffStatusHistory = `${root.dataset.handoffStatusHistory ?? ""}\n${current}`;
          previous = current;
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-role="current"] audio')].length === 4
        && [...document.querySelectorAll('[data-role="current"] audio')].every((audio) => !audio.paused),
    undefined, { timeout: 10_000 });
    const beforeHandoff = await page.locator('[data-role="current"] audio').first()
      .evaluate((audio: HTMLAudioElement) => audio.currentTime);
    await page.getByRole("button", { name: "Current only" }).click();
    const handoffResponsePromise = page.waitForResponse((response: {
      url(): string;
      request(): { method(): string; postData(): string | null };
    }) =>
      response.url().endsWith(`/api/library/sessions/${sessionId}/studio-handoff`)
        && response.request().method() === "POST",
    { timeout: 60_000 },
    );
    const handoffButton = page.getByTestId("session-handoff");
    await handoffButton.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-handoff"]')?.textContent
        ?.includes("Creating Studio arrangement"),
    undefined, { timeout: 5_000 }).catch(async (error: unknown) => {
      const [label, status] = await Promise.all([
        handoffButton.innerText(),
        page.getByTestId("session-status").textContent().catch(() => null),
      ]);
      throw new Error(`The browser click did not enter handoff state; label=${label}, status=${status}.`, {
        cause: error,
      });
    });
    const handoffResponse = await handoffResponsePromise.catch(async (error: unknown) => {
      const button = page.getByTestId("session-handoff");
      const [disabled, label, status] = await Promise.all([
        button.isDisabled(),
        button.innerText(),
        page.getByTestId("session-status").textContent().catch(() => null),
      ]);
      const history = await page.locator("html").getAttribute("data-handoff-status-history");
      throw new Error(
        `No Studio handoff request was sent; button disabled=${disabled}, label=${label}, status=${status}, history=${history}, requestFailures=${browserRequestFailures.join("; ")}.`,
        {
        cause: error,
        },
      );
    });
    const handoffBody = await handoffResponse.text();
    const requestBody = JSON.parse(handoffResponse.request().postData() ?? "null") as {
      trackEdits?: Array<{
        sessionTrackId: string;
        fittedTransforms?: Array<{
          stemType: string;
          stemAssetId: string;
          sourceRate: number;
          pitchShiftSemitones: number;
        }>;
      }>;
    };
    const fittedTransforms = requestBody.trackEdits?.[0]?.fittedTransforms ?? [];
    assert.equal(fittedTransforms.length, expectedTransforms.length,
      "the actual player handoff request includes every fitted role");
    for (const expected of expectedTransforms) {
      const actual = fittedTransforms.find((fit) => fit.stemType === expected.stemType);
      assert.ok(actual, `the browser request includes the fitted ${expected.stemType} donor`);
      assert.equal(actual.stemAssetId, expected.stemAssetId);
      assert.equal(actual.pitchShiftSemitones, expected.pitchShiftSemitones);
      assert.ok(Math.abs(actual.sourceRate - expected.sourceRate) < 1e-6,
        `${expected.stemType} sends the resolved player rate (${actual.sourceRate})`);
    }
    assert.equal(handoffResponse.status(), 201, handoffBody);
    const { handoff } = JSON.parse(handoffBody) as {
      handoff: { projectId: string; remixSessionId: string; preservedSwapCount: number };
    };
    assert.equal(handoff.preservedSwapCount, expectedTransforms.length,
      "the real browser click carries both saved fitted donors into the real API handoff");
    const studioLink = page.getByTestId("link-open-studio");
    await studioLink.waitFor({ timeout: 15_000 });
    await studioLink.click();
    await page.getByRole("heading", { name: "Mixer console" }).waitFor({ timeout: 30_000 });
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every((element) => !element.paused);
    }, undefined, { timeout: 10_000 });
    await page.waitForFunction((timeBefore: number) => {
      const audio = document.querySelector('[data-role="current"] audio');
      return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > timeBefore + 0.15;
    }, beforeHandoff, { timeout: 5_000 });

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Mixer console" }).waitFor({ timeout: 30_000 });
    const reopened = await page.evaluate(async (remixId: string) => {
      const response = await fetch(`/api/remixes/${remixId}`);
      if (!response.ok) throw new Error(`Reopened Studio returned HTTP ${response.status}.`);
      return response.json();
    }, handoff.remixSessionId) as {
      tracks: Array<{
        id: string;
        stemAssetId: string;
        volume: number;
        clips: Array<{
          stemAssetId: string;
          timelineStartMs: number;
          sourceOffsetMs: number;
          durationMs: number;
          pitchShiftSemitones: number | null;
          tempoSyncEnabled: boolean;
          sourceRate: number | null;
        }>;
      }>;
    };
    assert.equal(reopened.tracks.length, 6,
      "Studio reopens original and donor clips for vocals and Instruments, plus drums and bass");
    const clips = reopened.tracks.flatMap((track) =>
      track.clips.map((clip) => ({ track, clip })),
    );
    const originalVocal = clips.find(({ clip }) => clip.stemAssetId === expectedStems.vocals
      && clip.timelineStartMs === 0);
    const donorVocal = clips.find(({ clip }) => clip.stemAssetId !== expectedStems.vocals
      && clip.timelineStartMs === 8_000);
    assert.ok(originalVocal);
    assert.equal(originalVocal.clip.sourceOffsetMs, 0);
    assert.equal(originalVocal.clip.durationMs, 8_000);
    assert.ok(donorVocal);
    assert.equal(donorVocal.clip.sourceOffsetMs, 3_000);
    assert.equal(donorVocal.clip.durationMs, 4_000);
    assert.equal(donorVocal.clip.tempoSyncEnabled, true);
    assert.equal(donorVocal.clip.pitchShiftSemitones, -3);
    assert.ok(Math.abs((donorVocal.clip.sourceRate ?? 0) - 1.2) < 1e-9,
      "Studio reopens the vocal's exact resolved player source rate");
    assert.equal(donorVocal.track.volume, 0.6);
    const donorBass = clips.find(({ clip }) => clip.stemAssetId === expectedStems.bass);
    assert.ok(donorBass, "Studio reopens the selected fitted bass asset");
    assert.equal(donorBass.clip.timelineStartMs, 0);
    assert.equal(donorBass.clip.sourceOffsetMs, 2_000);
    assert.equal(donorBass.clip.durationMs, 12_000);
    assert.equal(donorBass.clip.tempoSyncEnabled, true);
    assert.equal(donorBass.clip.pitchShiftSemitones, -3);
    assert.ok(Math.abs((donorBass.clip.sourceRate ?? 0) - 1.024492) < 1e-6,
      `Studio reopens the bass's exact resolved player source rate (${donorBass.clip.sourceRate})`);
    assert.equal(donorBass.track.volume, 0.7);
    const originalInstruments = clips.find(({ clip }) => clip.stemAssetId === expectedStems.originalOther);
    const donorInstruments = clips.find(({ clip }) => clip.stemAssetId === expectedStems.other);
    assert.ok(originalInstruments, "the original Instruments clip remains in Studio");
    assert.equal(originalInstruments.clip.timelineStartMs, 0);
    assert.equal(originalInstruments.clip.durationMs, 9_000);
    assert.equal(originalInstruments.track.volume, 0.55);
    assert.ok(donorInstruments, "Studio reopens the selected Instruments donor");
    assert.equal(donorInstruments.clip.timelineStartMs, 9_000);
    assert.equal(donorInstruments.clip.sourceOffsetMs, 4_000);
    assert.equal(donorInstruments.clip.durationMs, 3_000);
    assert.equal(donorInstruments.clip.pitchShiftSemitones, 2);
    assert.equal(donorInstruments.clip.sourceRate, 0.8);
    assert.equal(donorInstruments.track.volume, 0.55);
    const retainedOtherStems = reopened.tracks
      .filter((track) => ![
        originalVocal.track.id,
        donorVocal.track.id,
        originalInstruments.track.id,
        donorInstruments.track.id,
      ].includes(track.id))
      .map((track) => track.stemAssetId).sort();
    assert.deepEqual(retainedOtherStems, [expectedStems.drums, expectedStems.bass].sort());
    assert.equal(Math.max(...clips.map(({ clip }) => clip.timelineStartMs + clip.durationMs)), 12_000,
      "a donor longer than the lead cannot extend the saved arrangement");
    assert.deepEqual(browserErrors, [], "the browser handoff and Studio reopen raise no page errors");
    return handoff;
  } catch (error) {
    const apiTail = readFileSync(apiLogPath, "utf8").split("\n").slice(-40).join("\n");
    const webTail = readFileSync(webLogPath, "utf8").split("\n").slice(-40).join("\n");
    throw new Error(`Browser handoff acceptance failed.\nAPI log tail:\n${apiTail}\nWeb log tail:\n${webTail}`, { cause: error });
  } finally {
    // Complete intercepted requests before disposing their request context.
    // This prevents teardown from replacing an otherwise valid handoff result.
    await browserContext?.unrouteAll({behavior:"wait"}).catch(() => {});
    await browser?.close().catch(() => {});
    await Promise.all([stop(web), stop(api)]);
  }
}

/** A real, playable WAV: 44.1kHz mono 16-bit sine, so ffprobe reads true
 * duration and the checksum is real content. */
function writeWav(filePath: string, seconds: number, frequency = 220): void {
  const sampleRate = 44100;
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * frequency * (index / sampleRate))), 44 + index * 2);
  }
  writeFileSync(filePath, buffer);
}

function writeWavToneWindow(filePath: string, seconds: number, frequency: number, startMs: number): void {
  const sampleRate = 44100;
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  const firstAudibleSample = Math.floor((startMs / 1_000) * sampleRate);
  for (let index = firstAudibleSample; index < samples; index += 1) {
    buffer.writeInt16LE(Math.round(12_000 * Math.sin(2 * Math.PI * frequency * index / sampleRate)), 44 + index * 2);
  }
  writeFileSync(filePath, buffer);
}

function writeWavToneSegments(
  filePath: string,
  seconds: number,
  segments: Array<{ startMs: number; endMs: number; frequency: number }>,
): void {
  const sampleRate = 44_100;
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples; index += 1) {
    const timeMs = index * 1_000 / sampleRate;
    const segment = segments.find(({ startMs, endMs }) => timeMs >= startMs && timeMs < endMs);
    if (segment) {
      buffer.writeInt16LE(
        Math.round(12_000 * Math.sin(2 * Math.PI * segment.frequency * index / sampleRate)),
        44 + index * 2,
      );
    }
  }
  writeFileSync(filePath, buffer);
}

function pcmWavFrameCount(filePath: string): { sampleRate: number; frames: number } {
  const wav = readFileSync(filePath);
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataBytes = -1;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const chunkName = wav.toString("ascii", offset, offset + 4);
    const chunkBytes = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (chunkName === "fmt ") {
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
      bitsPerSample = wav.readUInt16LE(body + 14);
    } else if (chunkName === "data") {
      dataBytes = chunkBytes;
      break;
    }
    offset = body + chunkBytes + (chunkBytes % 2);
  }
  assert.ok(dataBytes >= 0, "rendered WAV has a data chunk");
  assert.ok(sampleRate > 0 && channels > 0 && bitsPerSample > 0, "rendered WAV has valid PCM metadata");
  const bytesPerFrame = channels * bitsPerSample / 8;
  assert.equal(dataBytes % bytesPerFrame, 0, "rendered WAV has complete PCM frames");
  return { sampleRate, frames: dataBytes / bytesPerFrame };
}

function pcmWavToneMagnitude(filePath: string, frequency: number, startMs: number, endMs: number, channel = 0): number {
  const wav = readFileSync(filePath);
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataBytes = 0;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const chunkName = wav.toString("ascii", offset, offset + 4);
    const chunkBytes = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (chunkName === "fmt ") {
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
      bitsPerSample = wav.readUInt16LE(body + 14);
    } else if (chunkName === "data") {
      dataOffset = body;
      dataBytes = chunkBytes;
      break;
    }
    offset = body + chunkBytes + (chunkBytes % 2);
  }
  assert.ok(dataOffset >= 0, "rendered WAV has a data chunk");
  assert.equal(bitsPerSample, 16, "rendered WAV uses the expected PCM test format");
  assert.ok(channel >= 0 && channel < channels, "the analyzed channel exists");
  const frameBytes = channels * 2;
  const firstFrame = Math.max(0, Math.floor((startMs / 1000) * sampleRate));
  const lastFrame = Math.min(Math.floor(dataBytes / frameBytes), Math.floor((endMs / 1000) * sampleRate));
  const frameCount = lastFrame - firstFrame;
  assert.ok(frameCount > 0, "tone window is inside the rendered audio");
  let real = 0;
  let imaginary = 0;
  let windowSum = 0;
  for (let index = 0; index < frameCount; index += 1) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, frameCount - 1));
    const frame = firstFrame + index;
    const sample = wav.readInt16LE(dataOffset + frame * frameBytes + channel * 2) / 32768;
    const phase = (2 * Math.PI * frequency * frame) / sampleRate;
    real += sample * window * Math.cos(phase);
    imaginary += sample * window * Math.sin(phase);
    windowSum += window;
  }
  return (2 * Math.hypot(real, imaginary)) / windowSum;
}

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "waveyard-library-test-"));
  dataDir = path.join(root, "pgdata");
  const storageDir = path.join(root, "storage");
  mkdirSync(storageDir, { recursive: true });
  const port = await freePort();

  // --- boot the real embedded cluster (mirrors desktop/runtime) ---
  const pwFile = path.join(root, ".pw");
  writeFileSync(pwFile, "arena-test", { mode: 0o600 });
  const init = spawnSync(embeddedBinary("initdb"), [
    "-D", dataDir, "-U", "arena", "--pwfile", pwFile, "-E", "UTF8", "--locale", "C", "-A", "scram-sha-256",
  ], { encoding: "utf8", timeout: 120_000 });
  rmSync(pwFile, { force: true });
  if (init.status !== 0) throw new Error(`initdb failed (${init.status}): ${(init.stdout ?? "") + (init.stderr ?? "")}`.slice(0, 2000));

  postgresProcess = spawn(embeddedBinary("postgres"), [
    "-D", dataDir, "-p", String(port), "-h", "127.0.0.1", "-F",
    // The system PostgreSQL fallback may have no /run/postgresql directory;
    // these tests connect over TCP, so disable its unused Unix socket.
    "-c", "unix_socket_directories=",
  ], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });

  // Retry-safe readiness (Windows acceptance fix on 9431870): a pg Client
  // that failed to connect can NEVER be reused, so every attempt builds a
  // fresh one. Contract enforced by pg-readiness.test.ts.
  const { Client } = await import("pg");
  const { waitForPostgresReady } = await import("./pg-readiness");
  await waitForPostgresReady({
    createClient: () => new Client({ connectionString: `postgresql://arena:arena-test@127.0.0.1:${port}/postgres` }),
    useConnectedClient: async (admin) => {
      await admin.query("create database arena_library_test");
    },
  });

  client = new Client({ connectionString: `postgresql://arena:arena-test@127.0.0.1:${port}/arena_library_test` });
  await client.connect();
  const { migrate } = await import("../../../../../../desktop/database.mjs");
  await migrate(client, path.join(arenaRoot, "desktop-migrations"));
  const appliedMigrations = await client.query("select name from arena_schema_migrations");
  assert.ok(appliedMigrations.rows.length >= 2, "canonical migrations must apply (initial + listening layer)");
  assert.ok(
    appliedMigrations.rows.some((row) => row.name === "0017_library_track_checksum_idempotency.sql"),
    "the upload checksum uniqueness migration must apply",
  );
  assert.ok(
    appliedMigrations.rows.some((row) => row.name === "0018_waveyard_session_queue_link.sql"),
    "queue/session linkage migration must apply",
  );
  assert.ok(
    appliedMigrations.rows.some((row) => row.name === "0019_session_swap_asset_identity.sql"),
    "exact live-swap stem identities must apply",
  );
  assert.ok(
    appliedMigrations.rows.some((row) => row.name === "0021_repair_legacy_library_track_duplicates.sql"),
    "legacy duplicate-track repair must apply",
  );
  assert.ok(
    appliedMigrations.rows.some((row) => row.name === "0023_duplicate_track_metadata_preference.sql"),
    "the forward metadata-preference update must apply after the original duplicate repair",
  );

  // --- env BEFORE any app module import (db reads DATABASE_URL at load) ---
  process.env.DATABASE_URL = `postgresql://arena:arena-test@127.0.0.1:${port}/arena_library_test`;
  process.env.WAVEYARD_STORAGE_DIR = path.join(storageDir, "objects");

  service = await import("./service");
  sessionService = await import("./session-service");
  db = (await import("@workspace/db")) as DbModule;
  schema = (await import("@workspace/db/waveyardSchema")) as SchemaModule;
  pool = (db as unknown as { pool: import("pg").Pool }).pool;
  sessions = await import("./session-service");
  sessionLogic = await import("./session-logic");
});

after(async () => {
  try {
    await pool?.end();
  } catch {
    /* already closed */
  }
  try {
    await client?.end();
  } catch {
    /* already closed */
  }
  if (dataDir !== null) {
    spawnSync(embeddedBinary("pg_ctl"), ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], { timeout: 30_000 });
  }
  if (postgresProcess !== null && postgresProcess.exitCode === null) {
    postgresProcess.kill();
  }
  if (root !== null) rmSync(root, { recursive: true, force: true });
});

// Real temp audio files used across the tests.
let trackA: Awaited<ReturnType<ServiceModule["addTrackFromAudioFile"]>>["track"];
let trackB: Awaited<ReturnType<ServiceModule["addTrackFromAudioFile"]>>["track"];
const sourceIdByTrackId = new Map<string, string>();

function countStoredFiles(dir: string): number {
  let files = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files += countStoredFiles(full);
    else if (entry.isFile()) files += 1;
  }
  return files;
}

test("library intake creates a playable track through the existing pipeline", async () => {
  const filePath = path.join(root!, "aphex.wav");
  writeWav(filePath, 2);
  const result = await service.addTrackFromAudioFile({
    ownerId: OWNER,
    filePath,
    filename: "Aphex Twin - Windowlicker.wav",
    mimeType: "audio/wav",
  });
  trackA = result.track;
  assert.equal(result.created, true);
  assert.ok(result.separationQueued === false, "no queue in this environment — enqueue state must be honest");
  assert.equal(result.track.stemAvailability.status, "rejected", "a rejected queue handoff is visible on the track");
  assert.ok(result.track.stemAvailability.status === "rejected" && result.track.stemAvailability.retryJobId);
  assert.equal(trackA.title, "Windowlicker");
  assert.equal(trackA.artist, "Aphex Twin");
  assert.equal(trackA.durationSeconds, 2);
  // The source really went through storage + the shared pipeline.
  const [trackRow] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, trackA.id)).limit(1);
  sourceIdByTrackId.set(trackA.id, trackRow.sourceAssetId);
  const [source] = await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id, trackRow.sourceAssetId)).limit(1);
  assert.ok(source, "source asset exists");
  assert.equal(source.codec, "pcm_s16le"); // real ffprobe codec for a 16-bit WAV
  assert.equal(source.sampleRate, 44100);
});

test("duplicate audio is idempotent: same checksum returns the same track, no second copy", async () => {
  const filePath = path.join(root!, "aphex-copy.wav");
  writeWav(filePath, 2); // same content parameters → same bytes → same checksum
  const again = await service.addTrackFromAudioFile({
    ownerId: OWNER,
    filePath,
    filename: "Aphex Twin - Windowlicker (copy).wav",
    mimeType: "audio/wav",
  });
  assert.equal(again.created, false);
  assert.equal(again.track.id, trackA.id);
  // ONE source asset, ONE stored object — audio never duplicated.
  const sources = await db.db.select().from(schema.sourceAssets);
  assert.equal(sources.length, 1);
  assert.equal(
    countStoredFiles(process.env.WAVEYARD_STORAGE_DIR!),
    1,
    "exactly one stored audio object",
  );
});

test("a library track with no separation job starts once and reports the active job", async () => {
  const [project] = await db.db
    .insert(schema.projects)
    .values({ ownerId: START_OWNER, title: "Unprocessed track", kind: "library", visibility: "private" })
    .returning({ id: schema.projects.id });
  const [source] = await db.db
    .insert(schema.sourceAssets)
    .values({
      projectId: project.id,
      originalFilename: "Unprocessed.wav",
      mimeType: "audio/wav",
      storageKey: `${project.id}/source/unprocessed.wav`,
      checksumSha256: "4".repeat(64),
      durationSeconds: 30,
      sampleRate: 44100,
      channels: 2,
      codec: "pcm_s16le",
      bitrate: 1411200,
      fileSizeBytes: 5_292_000,
    })
    .returning({ id: schema.sourceAssets.id });
  const [track] = await db.db
    .insert(schema.tracks)
    .values({
      ownerId: START_OWNER,
      sourceChecksumSha256: "4".repeat(64),
      title: "Unprocessed",
      artist: "Test",
      album: "",
      sourceAssetId: source.id,
      projectId: project.id,
      durationSeconds: 30,
    })
    .returning({ id: schema.tracks.id });

  let enqueueCount = 0;
  const enqueue = async (payload: { sourceAssetId: string }) => {
    enqueueCount += 1;
    assert.equal(payload.sourceAssetId, source.id);
  };
  const concurrentStarts = await Promise.all([
    service.startSeparationForTrack(START_OWNER, track.id, { enqueue }),
    service.startSeparationForTrack(START_OWNER, track.id, { enqueue }),
  ]);
  assert.deepEqual(
    concurrentStarts.map((result) => result.outcome).sort(),
    ["already-active", "queued"],
    "simultaneous starts share one active separation job",
  );
  assert.equal(enqueueCount, 1);
  const detail = await service.getTrack(START_OWNER, track.id);
  assert.equal(detail?.stemAvailability.status, "processing");

  const [job] = await db.db
    .select({ id: schema.processingJobs.id })
    .from(schema.processingJobs)
    .where(eq(schema.processingJobs.sourceAssetId, source.id))
    .limit(1);
  assert.ok(job, "starting separation persists a job that the library can query");
  await db.db
    .update(schema.processingJobs)
    .set({
      status: "processing",
      stage: "separating",
      metadata: JSON.stringify({ progress: { done: 2, total: 4, percent: 36, phase: "2/4", kind: "chunk" } }),
    })
    .where(eq(schema.processingJobs.id, job.id));
  const progressDetail = await service.getTrack(START_OWNER, track.id);
  assert.deepEqual(progressDetail?.stemAvailability, {
    status: "processing",
    reason: "Stem separation is running. The full source remains playable.",
    stage: "separating",
    progress: { percent: 36, phase: "pass 2/4 · chunk 2 of 4" },
    cancelJobId: job.id,
  });
  const [listedTrack] = await service.listTracks({ ownerId: START_OWNER, search: "Unprocessed" });
  assert.deepEqual(listedTrack?.stemAvailability, progressDetail?.stemAvailability);

  const duplicate = await service.startSeparationForTrack(START_OWNER, track.id, { enqueue });
  assert.equal(duplicate.outcome, "already-active");
  assert.equal(enqueueCount, 1, "a repeat start must not submit a second worker job");

  await db.db
    .update(schema.processingJobs)
    .set({ status: "complete", stage: "complete", completedAt: new Date() })
    .where(eq(schema.processingJobs.id, job.id));
  await db.db.insert(schema.stemAssets).values(
    ["vocals", "drums", "bass", "other"].map((stemType) => ({
      projectId: project.id,
      sourceAssetId: source.id,
      separationJobId: job.id,
      stemType,
      engine: "demucs",
      model: "htdemucs",
      modelVersion: "test",
      storageKey: `test/direct-start-${stemType}.wav`,
      checksumSha256: `direct-start-${stemType}`,
      durationSeconds: 30,
      sampleRate: 44100,
      channels: 2,
      codec: "wav",
      format: "wav",
      fileSizeBytes: 100,
    })),
  );
  const completed = await service.getTrack(START_OWNER, track.id);
  assert.deepEqual(completed?.stemAvailability, {
    status: "separated",
    stemCount: 4,
    stemTypes: ["bass", "drums", "other", "vocals"],
  });
  assert.equal(completed?.playback.kind, "stems", "completed library playback uses the produced stems");
  const afterCompletion = await service.startSeparationForTrack(START_OWNER, track.id, { enqueue });
  assert.deepEqual(afterCompletion, { outcome: "already-separated", stemCount: 4 });
  assert.equal(enqueueCount, 1, "a completed track does not submit another job");
});

test("concurrent same-file uploads create one source, track, and separation job", async () => {
  const firstPath = path.join(root!, "concurrent-original.wav");
  const retryPath = path.join(root!, "concurrent-retry.wav");
  writeWav(firstPath, 2, 440);
  writeWav(retryPath, 2, 440);

  const results = await Promise.all([
    service.addTrackFromAudioFile({
      ownerId: OTHER,
      filePath: firstPath,
      filename: "Concurrent Original.wav",
      mimeType: "audio/wav",
    }),
    service.addTrackFromAudioFile({
      ownerId: OTHER,
      filePath: retryPath,
      filename: "Concurrent Retry.wav",
      mimeType: "audio/wav",
    }),
  ]);

  assert.equal(results.filter((result) => result.created).length, 1);
  assert.equal(results[0].track.id, results[1].track.id);

  const ownerTracks = await db.db.select().from(schema.tracks).where(eq(schema.tracks.ownerId, OTHER));
  assert.equal(ownerTracks.length, 1);
  assert.ok(ownerTracks[0].sourceChecksumSha256);
  const ownerSources = await db.db
    .select({ id: schema.sourceAssets.id })
    .from(schema.sourceAssets)
    .innerJoin(schema.projects, eq(schema.sourceAssets.projectId, schema.projects.id))
    .where(eq(schema.projects.ownerId, OTHER));
  assert.equal(ownerSources.length, 1);
  assert.equal(ownerTracks[0].sourceAssetId, ownerSources[0].id);
  const separationJobs = await db.db
    .select()
    .from(schema.processingJobs)
    .where(and(
      eq(schema.processingJobs.sourceAssetId, ownerSources[0].id),
      eq(schema.processingJobs.type, "separation"),
    ));
  assert.equal(separationJobs.length, 1);
});

test("retry links a committed source without creating a second separation job", async () => {
  const filePath = path.join(root!, "interrupted-before-track.wav");
  writeWav(filePath, 2, 550);
  const checksum = await checksumFile(filePath);
  const [project] = await db.db
    .insert(schema.projects)
    .values({
      ownerId: RECOVERY_OWNER,
      title: "Interrupted upload",
      description: "Test recovery container",
      kind: "library",
      visibility: "private",
    })
    .returning({ id: schema.projects.id });
  const [source] = await db.db
    .insert(schema.sourceAssets)
    .values({
      projectId: project.id,
      originalFilename: "Interrupted upload.wav",
      mimeType: "audio/wav",
      storageKey: `${project.id}/source/interrupted.wav`,
      checksumSha256: checksum,
      durationSeconds: 2,
      sampleRate: 44100,
      channels: 1,
      codec: "pcm_s16le",
      bitrate: null,
      fileSizeBytes: 176444,
    })
    .returning({ id: schema.sourceAssets.id });
  await db.db.insert(schema.processingJobs).values({
    projectId: project.id,
    sourceAssetId: source.id,
    type: "separation",
    status: "queued",
    idempotencyKey: `separation:${source.id}:test-model`,
    model: "test-model",
    requestedDevice: "cpu",
  });

  const retried = await service.addTrackFromAudioFile({
    ownerId: RECOVERY_OWNER,
    filePath,
    filename: "Recovered Track.wav",
    mimeType: "audio/wav",
  });
  assert.equal(retried.created, true);
  assert.equal(retried.separationQueued, true);

  const recoveredTracks = await db.db
    .select()
    .from(schema.tracks)
    .where(eq(schema.tracks.ownerId, RECOVERY_OWNER));
  assert.equal(recoveredTracks.length, 1);
  assert.equal(recoveredTracks[0].sourceAssetId, source.id);
  assert.equal(recoveredTracks[0].sourceChecksumSha256, checksum);
  const separationJobs = await db.db
    .select()
    .from(schema.processingJobs)
    .where(and(
      eq(schema.processingJobs.sourceAssetId, source.id),
      eq(schema.processingJobs.type, "separation"),
    ));
  assert.equal(separationJobs.length, 1);
});

test("migration 0021 repairs a populated pre-migration library without losing saved order", async (t) => {
  const ownerId = randomUUID();
  const checksum = "f".repeat(64);
  const databaseName = `arena_library_upgrade_${process.pid}_${randomUUID().slice(0, 8)}`;
  const migrationsDir = path.join(root!, `migrations-before-0021-${randomUUID()}`);
  mkdirSync(migrationsDir, { recursive: true });

  const { Client } = await import("pg");
  const { drizzle: drizzlePg } = await import("drizzle-orm/node-postgres");
  const databaseUrl = new URL(process.env.DATABASE_URL!);
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const isolatedUrl = new URL(databaseUrl);
  isolatedUrl.pathname = `/${databaseName}`;
  const adminClient = new Client({ connectionString: adminUrl.toString() });
  let isolatedClient: import("pg").Client | null = null;
  t.after(async () => {
    await isolatedClient?.end().catch(() => {});
    await adminClient.query(`DROP DATABASE IF EXISTS "${databaseName}"`).catch(() => {});
    await adminClient.end().catch(() => {});
    rmSync(migrationsDir, { recursive: true, force: true });
  });

  await adminClient.connect();
  await adminClient.query(`CREATE DATABASE "${databaseName}"`);
  isolatedClient = new Client({ connectionString: isolatedUrl.toString() });
  await isolatedClient.connect();
  const legacyDb = drizzlePg(isolatedClient);
  const { migrate } = await import("../../../../../../desktop/database.mjs");
  const sourceMigrationsDir = path.join(arenaRoot, "desktop-migrations");
  const migration0021 = "0021_repair_legacy_library_track_duplicates.sql";
  for (const file of readdirSync(sourceMigrationsDir).filter(
    (entry) => entry.endsWith(".sql") && entry < migration0021,
  )) {
    copyFileSync(path.join(sourceMigrationsDir, file), path.join(migrationsDir, file));
  }
  await migrate(isolatedClient, migrationsDir);
  const appliedBeforeRepair = await isolatedClient.query(
    "select name from arena_schema_migrations where name = $1",
    [migration0021],
  );
  assert.equal(appliedBeforeRepair.rowCount, 0, "the fixture starts before migration 0021");

  const trackIds: string[] = [];
  for (const [index, title] of ["Original", "Raced upload"].entries()) {
    const [project] = await legacyDb.insert(schema.projects).values({
      ownerId, title: `${title} migration fixture`, kind: "library", visibility: "private",
    }).returning({ id: schema.projects.id });
    const [source] = await legacyDb.insert(schema.sourceAssets).values({
      projectId: project.id, originalFilename: `${title}.wav`, mimeType: "audio/wav",
      storageKey: `${project.id}/source.wav`, checksumSha256: checksum,
      durationSeconds: 12, sampleRate: 44_100, channels: 2, codec: "pcm_s16le",
      bitrate: 1_411_200, fileSizeBytes: 2_116_800,
    }).returning({ id: schema.sourceAssets.id });
    const [track] = await legacyDb.insert(schema.tracks).values({
      ownerId, title, artist: "Legacy Artist", album: "Legacy Album",
      sourceAssetId: source.id, projectId: project.id, durationSeconds: 12,
      createdAt: new Date(Date.UTC(2020 + index, 0, 1)),
    }).returning({ id: schema.tracks.id });
    trackIds.push(track.id);
  }

  const queueIds: string[] = [];
  for (const [position, trackId] of trackIds.entries()) {
    const [item] = await legacyDb.insert(schema.queueItems).values({
      ownerId, trackId, position,
    }).returning({ id: schema.queueItems.id });
    queueIds.push(item.id);
  }
  const [playlist] = await legacyDb.insert(schema.playlists).values({
    ownerId, name: "Pre-migration order",
  }).returning({ id: schema.playlists.id });
  const playlistItemIds: string[] = [];
  for (const [position, trackId] of trackIds.entries()) {
    const [item] = await legacyDb.insert(schema.playlistItems).values({
      playlistId: playlist.id, trackId, position,
    }).returning({ id: schema.playlistItems.id });
    playlistItemIds.push(item.id);
  }
  // This fixture must represent the schema BEFORE migration 0021. The current
  // Drizzle model includes columns added by later migrations (0024), so using
  // it here would fail on a column the legacy database does not have yet and
  // the repair would never be exercised. Insert only the original columns.
  const sessionId = randomUUID();
  await isolatedClient.query(
    "insert into wy_listen_sessions (id, owner_id, name) values ($1, $2, $3)",
    [sessionId, ownerId, "Pre-migration session"],
  );
  const session = { id: sessionId };
  const sessionTrackIds: string[] = [];
  for (const [position, trackId] of trackIds.entries()) {
    const [item] = await legacyDb.insert(schema.listenSessionTracks).values({
      sessionId: session.id, trackId, queueItemId: queueIds[position], position,
      stemMix: JSON.stringify({ vocals: 0.7 }), transition: JSON.stringify({ type: "cut" }),
    }).returning({ id: schema.listenSessionTracks.id });
    sessionTrackIds.push(item.id);
  }
  await legacyDb.update(schema.listenSessions)
    .set({ currentTrackId: sessionTrackIds[1], positionSeconds: 8.25 })
    .where(eq(schema.listenSessions.id, session.id));

  const beforeRepair = await legacyDb.select().from(schema.tracks)
    .where(eq(schema.tracks.ownerId, ownerId));
  assert.equal(beforeRepair.length, 2, "both duplicate legacy tracks exist before the upgrade");
  copyFileSync(
    path.join(sourceMigrationsDir, migration0021),
    path.join(migrationsDir, migration0021),
  );
  await migrate(isolatedClient, migrationsDir);
  const appliedRepair = await isolatedClient.query(
    "select name from arena_schema_migrations where name = $1",
    [migration0021],
  );
  assert.equal(appliedRepair.rowCount, 1, "the populated database records migration 0021 as applied");

  const afterRepair = await legacyDb.select().from(schema.tracks)
    .where(eq(schema.tracks.ownerId, ownerId));
  assert.equal(afterRepair.length, 1, "the listener library opens with one track per owner and checksum");
  assert.equal(afterRepair[0].id, trackIds[0], "the oldest legacy track identity is retained");
  assert.equal(afterRepair[0].sourceChecksumSha256, checksum);

  const repairedQueue = await legacyDb.select().from(schema.queueItems)
    .where(eq(schema.queueItems.ownerId, ownerId))
    .orderBy(asc(schema.queueItems.position));
  assert.deepEqual(
    repairedQueue.map(({ id, trackId, position }) => ({ id, trackId, position })),
    [
      { id: queueIds[0], trackId: trackIds[0], position: 0 },
      { id: queueIds[1], trackId: trackIds[0], position: 1 },
    ],
  );
  const repairedPlaylist = await legacyDb.select().from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, playlist.id))
    .orderBy(asc(schema.playlistItems.position));
  assert.deepEqual(
    repairedPlaylist.map(({ id, trackId, position }) => ({ id, trackId, position })),
    [
      { id: playlistItemIds[0], trackId: trackIds[0], position: 0 },
      { id: playlistItemIds[1], trackId: trackIds[0], position: 1 },
    ],
  );
  const repairedSessionTracks = await legacyDb.select().from(schema.listenSessionTracks)
    .where(eq(schema.listenSessionTracks.sessionId, session.id))
    .orderBy(asc(schema.listenSessionTracks.position));
  assert.deepEqual(
    repairedSessionTracks.map(({ id, trackId, queueItemId, position }) => ({ id, trackId, queueItemId, position })),
    [
      { id: sessionTrackIds[0], trackId: trackIds[0], queueItemId: queueIds[0], position: 0 },
      { id: sessionTrackIds[1], trackId: trackIds[0], queueItemId: queueIds[1], position: 1 },
    ],
  );
  // Read the repaired session through the pre-0024 columns. The current
  // Drizzle model also selects key_match_mode/key_shifts, which this fixture
  // intentionally does not have yet; selecting them would fail before the
  // assertion and hide whether migration 0021 preserved the session state.
  const { rows: repairedSessionRows } = await isolatedClient.query(
    "select id, current_track_id, position_seconds from wy_listen_sessions where id = $1",
    [session.id],
  );
  const repairedSession = repairedSessionRows[0];
  assert.equal(repairedSession.id, session.id);
  assert.equal(repairedSession.current_track_id, sessionTrackIds[1]);
  assert.equal(repairedSession.position_seconds, 8.25);
});

test("legacy duplicate repair backfills identity and preserves every listening reference", async (t) => {
  const checksum = "a".repeat(64);
  const legacyTracks: Array<{ id: string; projectId: string; sourceAssetId: string }> = [];
  for (const [index, title] of ["Original", "Raced upload"].entries()) {
    const [project] = await db.db
      .insert(schema.projects)
      .values({
        ownerId: REPAIR_OWNER,
        title: `${title} library`,
        kind: "library",
        visibility: "private",
      })
      .returning({ id: schema.projects.id });
    const [source] = await db.db
      .insert(schema.sourceAssets)
      .values({
        projectId: project.id,
        originalFilename: `${title}.wav`,
        mimeType: "audio/wav",
        storageKey: `${project.id}/source/${index}.wav`,
        checksumSha256: checksum,
        durationSeconds: 12,
        sampleRate: 44100,
        channels: 2,
        codec: "pcm_s16le",
        bitrate: 1411200,
        fileSizeBytes: 2_116_800,
      })
      .returning({ id: schema.sourceAssets.id });
    const [track] = await db.db
      .insert(schema.tracks)
      .values({
        ownerId: REPAIR_OWNER,
        title: index === 0 ? "Original keeper title" : "Tagged upload title",
        artist: index === 0 ? "Legacy Artist" : "Tagged artist",
        album: index === 0 ? "" : "Tagged album",
        labels: JSON.stringify([`label-${index}`]),
        rating: index + 2,
        playCount: index + 3,
        sourceAssetId: source.id,
        projectId: project.id,
        durationSeconds: 12,
      })
      .returning({ id: schema.tracks.id });
    legacyTracks.push({ id: track.id, projectId: project.id, sourceAssetId: source.id });
  }
  const singletonChecksum = "b".repeat(64);
  const [singletonProject] = await db.db
    .insert(schema.projects)
    .values({
      ownerId: REPAIR_OWNER,
      title: "Legacy singleton library",
      kind: "library",
      visibility: "private",
    })
    .returning({ id: schema.projects.id });
  const [singletonSource] = await db.db
    .insert(schema.sourceAssets)
    .values({
      projectId: singletonProject.id,
      originalFilename: "Legacy singleton.wav",
      mimeType: "audio/wav",
      storageKey: `${singletonProject.id}/source/singleton.wav`,
      checksumSha256: singletonChecksum,
      durationSeconds: 12,
      sampleRate: 44100,
      channels: 2,
      codec: "pcm_s16le",
      bitrate: 1411200,
      fileSizeBytes: 2_116_800,
    })
    .returning({ id: schema.sourceAssets.id });
  const [singletonTrack] = await db.db
    .insert(schema.tracks)
    .values({
      ownerId: REPAIR_OWNER,
      title: "Legacy singleton",
      artist: "Legacy Artist",
      album: "Legacy Album",
      sourceAssetId: singletonSource.id,
      projectId: singletonProject.id,
      durationSeconds: 12,
    })
    .returning({ id: schema.tracks.id });

  const playlist = await service.createPlaylist(REPAIR_OWNER, "Legacy duplicates");
  await service.addTrackToPlaylist({
    ownerId: REPAIR_OWNER, playlistId: playlist.id, trackId: legacyTracks[0].id,
  });
  await service.addTrackToPlaylist({
    ownerId: REPAIR_OWNER, playlistId: playlist.id, trackId: legacyTracks[1].id,
  });

  const queueA = await service.addToQueue({ ownerId: REPAIR_OWNER, trackId: legacyTracks[0].id });
  const queueB = await service.addToQueue({ ownerId: REPAIR_OWNER, trackId: legacyTracks[1].id });
  const session = await sessionService.createSession(REPAIR_OWNER, "Legacy references");
  t.after(() => sessionService.deleteSession(REPAIR_OWNER, session.id));
  let sessionDetail = await sessionService.addTrackToSession({
    ownerId: REPAIR_OWNER,
    sessionId: session.id,
    trackId: legacyTracks[0].id,
    queueItemId: queueA.addedQueueItemId,
  });
  sessionDetail = await sessionService.addTrackToSession({
    ownerId: REPAIR_OWNER,
    sessionId: session.id,
    trackId: legacyTracks[1].id,
    queueItemId: queueB.addedQueueItemId,
  });
  const currentSessionTrackId = sessionDetail.tracks[1].id;
  await sessionService.saveSessionState(REPAIR_OWNER, session.id, currentSessionTrackId, 9.5);
  await service.savePlaybackState(REPAIR_OWNER, { currentTrackId: legacyTracks[1].id, positionSeconds: 9.5 });
  await db.db.insert(schema.listenSessionSwaps).values({
    sessionId: session.id,
    sessionTrackId: sessionDetail.tracks[0].id,
    stemType: "restore-test",
    fromTrackId: legacyTracks[1].id,
    toTrackId: legacyTracks[0].id,
  });

  const originalRows = await db.db
    .select()
    .from(schema.tracks)
    .where(eq(schema.tracks.ownerId, REPAIR_OWNER));
  const keeper = [...originalRows].sort((left, right) =>
    left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id),
  )[0];

  const repair = await service.repairDuplicateLibraryTracks();
  assert.ok(repair.mergedTrackCount >= 1);
  assert.ok(repair.checksumIdentityCount >= 1);

  const remainingTracks = await db.db
    .select()
    .from(schema.tracks)
    .where(eq(schema.tracks.ownerId, REPAIR_OWNER));
  assert.equal(remainingTracks.length, 2);
  const repairedKeeper = remainingTracks.find((track) => track.id === keeper.id)!;
  assert.equal(repairedKeeper.sourceChecksumSha256, checksum);
  assert.equal(repairedKeeper.title, "Tagged upload title", "richer conflicting tags win without changing the keeper ID");
  assert.equal(repairedKeeper.artist, "Tagged artist");
  assert.equal(repairedKeeper.album, "Tagged album", "a blank keeper album is filled from the richer duplicate");
  assert.equal(repairedKeeper.playCount, 7, "play history is combined");
  assert.equal(repairedKeeper.rating, 3, "the strongest saved rating is retained");
  assert.deepEqual(JSON.parse(repairedKeeper.labels!), ["label-0", "label-1"]);
  assert.equal(
    remainingTracks.find((track) => track.id === singletonTrack.id)?.sourceChecksumSha256,
    singletonChecksum,
    "a legacy track without duplicates still receives its checksum identity",
  );

  const repairedQueue = await service.listQueue(REPAIR_OWNER);
  assert.deepEqual(repairedQueue.map((item) => item.id), [queueA.addedQueueItemId, queueB.addedQueueItemId]);
  assert.deepEqual(repairedQueue.map((item) => item.track.id), [keeper.id, keeper.id]);
  const repairedPlaylist = await service.getPlaylist(REPAIR_OWNER, playlist.id);
  assert.equal(repairedPlaylist.items.length, 2);
  assert.deepEqual(repairedPlaylist.items.map((item) => item.track.id), [keeper.id, keeper.id]);

  const repairedSession = await sessionService.getSession(REPAIR_OWNER, session.id);
  assert.deepEqual(repairedSession.tracks.map((item) => item.track.id), [keeper.id, keeper.id]);
  assert.equal(repairedSession.currentSessionTrackId, currentSessionTrackId);
  assert.equal(repairedSession.positionSeconds, 9.5);
  assert.equal((await service.getPlaybackState(REPAIR_OWNER)).currentTrackId, keeper.id);
  const [swap] = await db.db
    .select()
    .from(schema.listenSessionSwaps)
    .where(eq(schema.listenSessionSwaps.sessionId, session.id));
  assert.equal(swap.fromTrackId, keeper.id);
  assert.equal(swap.toTrackId, keeper.id);

  const repeatedRepair = await service.repairDuplicateLibraryTracks();
  assert.equal(repeatedRepair.mergedTrackCount, 0, "repair is safe to run again");
  assert.equal((await db.db.select().from(schema.tracks).where(eq(schema.tracks.ownerId, REPAIR_OWNER))).length, 2);
});

test("duplicate metadata keeps populated keeper values over blanks and resolves matching ties deterministically", async () => {
  const ownerId = randomUUID();
  const groups = [
    {
      checksum: "c".repeat(64),
      rows: [
        { title: "Known song", artist: "Known artist", album: "Known album" },
        { title: "  ", artist: "", album: "\t" },
      ],
      expected: { title: "Known song", artist: "Known artist", album: "Known album" },
    },
    {
      checksum: "d".repeat(64),
      rows: [
        { title: "Same title", artist: "Same artist", album: "Keeper album" },
        { title: "Same title", artist: "Same artist", album: "Conflicting album" },
      ],
      expected: { title: "Same title", artist: "Same artist", album: "Keeper album" },
    },
  ];
  const keepers: Array<{ id: string; checksum: string; expected: { title: string; artist: string; album: string } }> = [];
  for (const group of groups) {
    let keeperId = "";
    for (const [index, metadata] of group.rows.entries()) {
      const [project] = await db.db.insert(schema.projects).values({
        ownerId, title: `Metadata fixture ${group.checksum[0]} ${index}`,
        kind: "library", visibility: "private",
      }).returning({ id: schema.projects.id });
      const [source] = await db.db.insert(schema.sourceAssets).values({
        projectId: project.id, originalFilename: `metadata-${group.checksum[0]}-${index}.wav`,
        mimeType: "audio/wav", storageKey: `${project.id}/source.wav`,
        checksumSha256: group.checksum, durationSeconds: 12, sampleRate: 44_100,
        channels: 2, codec: "pcm_s16le", bitrate: 1_411_200, fileSizeBytes: 2_116_800,
      }).returning({ id: schema.sourceAssets.id });
      const [track] = await db.db.insert(schema.tracks).values({
        ownerId, title: metadata.title, artist: metadata.artist, album: metadata.album,
        sourceAssetId: source.id, projectId: project.id, durationSeconds: 12,
        createdAt: new Date(Date.UTC(2024 + index, 0, 1)),
      }).returning({ id: schema.tracks.id });
      if (index === 0) keeperId = track.id;
    }
    keepers.push({ id: keeperId, checksum: group.checksum, expected: group.expected });
  }

  const repair = await service.repairDuplicateLibraryTracks();
  assert.ok(repair.mergedTrackCount >= groups.length);
  const repaired = await db.db.select().from(schema.tracks)
    .where(eq(schema.tracks.ownerId, ownerId));
  assert.equal(repaired.length, groups.length, "each matching-checksum pair resolves to one stable track");
  for (const keeper of keepers) {
    const row = repaired.find(track => track.id === keeper.id);
    assert.ok(row, "the oldest track identity survives metadata consolidation");
    assert.equal(row.sourceChecksumSha256, keeper.checksum);
    assert.deepEqual(
      { title: row.title, artist: row.artist, album: row.album },
      keeper.expected,
    );
  }
});

test("forward metadata migration repairs duplicates in an already-migrated desktop", async () => {
  const ownerId = randomUUID();
  const checksum = "e".repeat(64);
  const entries = [
    { title: "Old title", artist: "Old artist", album: "" },
    { title: "Tagged title", artist: "Tagged artist", album: "Tagged album" },
  ];
  let keeperId = "";
  for (const [index, metadata] of entries.entries()) {
    const [project] = await db.db.insert(schema.projects).values({
      ownerId, title: `Upgrade metadata fixture ${index}`,
      kind: "library", visibility: "private",
    }).returning({ id: schema.projects.id });
    const [source] = await db.db.insert(schema.sourceAssets).values({
      projectId: project.id, originalFilename: `upgrade-metadata-${index}.wav`,
      mimeType: "audio/wav", storageKey: `${project.id}/source.wav`,
      checksumSha256: checksum, durationSeconds: 12, sampleRate: 44_100,
      channels: 2, codec: "pcm_s16le", bitrate: 1_411_200, fileSizeBytes: 2_116_800,
    }).returning({ id: schema.sourceAssets.id });
    const [track] = await db.db.insert(schema.tracks).values({
      ownerId, ...metadata, sourceAssetId: source.id, projectId: project.id,
      durationSeconds: 12, createdAt: new Date(Date.UTC(2023 + index, 0, 1)),
    }).returning({ id: schema.tracks.id });
    if (index === 0) keeperId = track.id;
  }

  assert.equal(
    (await db.db.select().from(schema.tracks).where(eq(schema.tracks.ownerId, ownerId))).length,
    2,
  );
  await client!.query(
    "delete from arena_schema_migrations where name = $1",
    ["0023_duplicate_track_metadata_preference.sql"],
  );
  const { migrate } = await import("../../../../../../desktop/database.mjs");
  await migrate(client!, path.join(arenaRoot, "desktop-migrations"));

  const repaired = await db.db.select().from(schema.tracks)
    .where(eq(schema.tracks.ownerId, ownerId));
  assert.equal(repaired.length, 1, "the forward migration consolidates existing duplicate rows");
  assert.equal(repaired[0].id, keeperId, "the oldest track ID remains stable");
  assert.deepEqual(
    { title: repaired[0].title, artist: repaired[0].artist, album: repaired[0].album },
    { title: "Tagged title", artist: "Tagged artist", album: "Tagged album" },
  );
});

test("track detail resolves source, stems, analysis, and the studio handoff project", async () => {
  const detail = await service.getTrack(OWNER, trackA.id);
  assert.ok(detail !== null);
  assert.equal(detail.playback.kind, "source");
  assert.deepEqual(detail.playback.assetIds, [detail.source.id]);
  assert.equal(detail.stemAvailability.status, "rejected", "the detail view preserves a rejected separation job");
  const [container] = await db.db.select().from(schema.projects).where(eq(schema.projects.id, detail.studioProjectId)).limit(1);
  assert.ok(container);
  assert.equal(container.kind, "library");
});

test("listing and search operate on real persisted metadata", async () => {
  const filePath = path.join(root!, "boards.wav");
  writeWav(filePath, 3, 330); // different frequency → different checksum
  trackB = (await service.addTrackFromAudioFile({
    ownerId: OWNER,
    filePath,
    filename: "Boards of Canada - Roygbiv.wav",
    mimeType: "audio/wav",
  })).track;
  sourceIdByTrackId.set(trackB.id, (await service.getTrack(OWNER, trackB.id))!.source.id);

  const all = await service.listTracks({ ownerId: OWNER });
  assert.equal(all.length, 2);
  assert.equal(all[0].id, trackB.id, "newest first");
  assert.equal(all[0].sourceAssetId, sourceIdByTrackId.get(trackB.id), "the owner-scoped list exposes the exact original asset for backup");

  for (const [query, expectedId] of [
    ["aphex", trackA.id],
    ["WINDOWLICKER", trackA.id],
    ["boards of canada", trackB.id],
    ["roygbiv", trackB.id],
  ] as const) {
    const found = await service.listTracks({ ownerId: OWNER, search: query });
    assert.equal(found.length, 1, `search "${query}"`);
    assert.equal(found[0].id, expectedId);
  }
  const none = await service.listTracks({ ownerId: OWNER, search: "zzz-no-such-artist" });
  assert.equal(none.length, 0);
});

test("play counting increments once per recorded listen and marks recency", async () => {
  const first = await service.recordPlay(OWNER, trackA.id);
  assert.ok(first !== null);
  assert.equal(first.playCount, 1);
  assert.ok(first.lastPlayedAt !== null);
  const second = await service.recordPlay(OWNER, trackA.id);
  assert.equal(second?.playCount, 2);
  const recent = await service.listRecentlyPlayed(OWNER);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].id, trackA.id);
  // A play that never happened (wrong owner) counts for nobody.
  assert.equal(await service.recordPlay(OTHER, trackA.id), null);
});

test("durable playback state round-trips (stem mix, volume, position)", async () => {
  await service.savePlaybackState(OWNER, {
    currentTrackId: trackA.id,
    positionSeconds: 41.5,
    stemMix: { vocals: 0.8, drums: 0, bass: 1.4, other: 1 },
    masterVolume: 0.65,
    repeatMode: "all",
    shuffle: true,
  });
  const state = await service.getPlaybackState(OWNER);
  assert.equal(state.currentTrackId, trackA.id);
  assert.equal(state.positionSeconds, 41.5);
  assert.deepEqual(state.stemMix, { vocals: 0.8, drums: 0, bass: 1.4, other: 1 });
  assert.equal(state.masterVolume, 0.65);
  assert.equal(state.repeatMode, "all");
  assert.equal(state.shuffle, true);
  // Ownership guard: a foreign track id is never persisted as current.
  const guarded = await service.savePlaybackState(OWNER, {
    currentTrackId: "33333333-3333-4333-8333-333333333333",
  });
  assert.equal(guarded.currentTrackId, null);
});

test("queue: add end/next, move, remove, clear — ordered and owner-scoped", async (t) => {
  const addedA = await service.addToQueue({ ownerId: OWNER, trackId: trackA.id });
  let queue = addedA.queue;
  assert.equal(queue.length, 1);
  queue = (await service.addToQueue({ ownerId: OWNER, trackId: trackB.id })).queue;
  assert.equal(queue.map((item) => item.track.id).join(","), [trackA.id, trackB.id].join(","), "adds stack at the end in order");

  // "next" inserts right after the currently playing track.
  queue = (await service.addToQueue({ ownerId: OWNER, trackId: trackB.id, at: "next", currentTrackId: trackA.id })).queue;
  assert.equal(
    queue.map((item) => item.track.id).join(","),
    [trackA.id, trackB.id, trackB.id].join(","),
  );

  // queue is [A, B₂, B₁]; moving B₁ (queue[2]) to the front → [B₁, A, B₂].
  const moved = await service.moveQueueItem(OWNER, queue[2].id, 0);
  assert.equal(moved.queue.map((item) => item.track.id).join(","), [trackB.id, trackA.id, trackB.id].join(","));

  const session = await sessionService.createSession(OWNER, "Queue provenance test");
  t.after(() => sessionService.deleteSession(OWNER, session.id));
  let sessionDetail = await sessionService.addTrackToSession({
    ownerId: OWNER, sessionId: session.id, trackId: trackB.id, queueItemId: moved.queue[0].id,
  });
  const currentSessionTrackId = sessionDetail.tracks[0].id;
  sessionDetail = await sessionService.addTrackToSession({ ownerId: OWNER, sessionId: session.id, trackId: trackA.id });
  const directSessionTrackIds = [sessionDetail.tracks[1].id];
  sessionDetail = await sessionService.addTrackToSession({
    ownerId: OWNER, sessionId: session.id, trackId: trackA.id, queueItemId: addedA.addedQueueItemId,
  });
  sessionDetail = await sessionService.addTrackToSession({ ownerId: OWNER, sessionId: session.id, trackId: trackB.id });
  directSessionTrackIds.push(sessionDetail.tracks[3].id);
  await sessionService.saveSessionState(OWNER, session.id, currentSessionTrackId, 73.5);

  // Moving the saved A above linked B swaps only the linked positions. The
  // direct A/B additions stay in place and the current track pointer is untouched.
  const reordered = await service.moveQueueItem(OWNER, addedA.addedQueueItemId, 0, session.id);
  assert.deepEqual(reordered.queue.map((item) => item.id), [
    addedA.addedQueueItemId,
    moved.queue[0].id,
    moved.queue[2].id,
  ]);
  assert.deepEqual(reordered.affectedSessionIds, [session.id]);
  sessionDetail = await sessionService.getSession(OWNER, session.id);
  assert.deepEqual(
    sessionDetail.tracks.map((item) => item.track.id),
    [trackA.id, trackA.id, trackB.id, trackB.id],
    "saved links follow the queue while direct entries stay in their session slots",
  );
  assert.deepEqual(
    sessionDetail.tracks.filter((item) => item.queueItemId === null).map((item) => item.id),
    directSessionTrackIds,
    "playlist-only session rows remain distinct and in order",
  );
  assert.equal(sessionDetail.currentSessionTrackId, currentSessionTrackId, "queue moves never reset the current playback row");
  assert.equal(sessionDetail.positionSeconds, 73.5, "queue moves never reset the saved playback position");

  const retainedPlaybackTrackId = sessionDetail.tracks[0].id;
  await sessionService.saveSessionState(OWNER, session.id, retainedPlaybackTrackId, 73.5);
  // removing B₁ leaves [A, B₂].
  const removed = await service.removeQueueItem(OWNER, moved.queue[0].id);
  assert.equal(removed.queue.map((item) => item.track.id).join(","), [trackA.id, trackB.id].join(","));
  assert.deepEqual(removed.queue.map((item) => item.position), [0, 1], "positions resequence without gaps");
  assert.deepEqual(removed.affectedSessionIds, [session.id]);
  sessionDetail = await sessionService.getSession(OWNER, session.id);
  assert.equal(sessionDetail.currentSessionTrackId, retainedPlaybackTrackId, "removing a non-current mix target preserves the playing session row");
  assert.equal(sessionDetail.positionSeconds, 73.5, "removing a non-current mix target preserves playback position");
  assert.deepEqual(
    sessionDetail.tracks.map((item) => item.track.id),
    [trackA.id, trackA.id, trackB.id],
    "removing one repeated queued song keeps the direct session copies and other songs",
  );
  const removedCurrent = await service.removeQueueItem(OWNER, addedA.addedQueueItemId);
  assert.deepEqual(removedCurrent.queue.map((item) => item.track.id), [trackB.id]);
  assert.deepEqual(removedCurrent.affectedSessionIds, [session.id]);
  sessionDetail = await sessionService.getSession(OWNER, session.id);
  assert.equal(sessionDetail.currentSessionTrackId, null, "removing the current linked row clears its server pointer");
  assert.equal(sessionDetail.positionSeconds, 0, "removing the current linked row resets its saved position");
  assert.deepEqual(
    sessionDetail.tracks.map((item) => item.id),
    directSessionTrackIds,
    "removing the current linked row leaves direct playlist entries intact",
  );

  // Another owner's queue is independent.
  writeWav(path.join(root!, "other-owner.wav"), 2, 440); // distinct content
  const otherQueue = await service.addToQueue({ ownerId: OTHER, trackId: (await service.addTrackFromAudioFile({
    ownerId: OTHER,
    filePath: path.join(root!, "other-owner.wav"),
    filename: "Other Owner - Isolated Track.wav",
    mimeType: "audio/wav",
  })).track.id });
  assert.equal(otherQueue.queue.length, 1);
  assert.equal((await service.listQueue(OWNER)).length, 1);

  const cleared = await service.clearQueue(OWNER);
  assert.equal(cleared.queue.length, 0);
  assert.deepEqual(cleared.affectedSessionIds, [], "clearing the remaining unlinked saved row does not affect the session");
  sessionDetail = await sessionService.getSession(OWNER, session.id);
  assert.deepEqual(
    sessionDetail.tracks.map((item) => item.track.id),
    [trackA.id, trackB.id],
    "clearing the saved queue keeps only session-only entries",
  );
  assert.equal(sessionDetail.currentSessionTrackId, null, "clearing later unlinked queue rows keeps the valid empty current pointer");
  assert.equal(sessionDetail.positionSeconds, 0, "clearing later unlinked queue rows keeps the reset position");
  assert.equal((await service.listQueue(OTHER)).length, 1, "clearing one owner never touches another");

  const savedForSession = await service.addToQueue({ ownerId: OWNER, trackId: trackA.id });
  const linkedDetail = await sessionService.addTrackToSession({
    ownerId: OWNER,
    sessionId: session.id,
    trackId: trackA.id,
    queueItemId: savedForSession.addedQueueItemId,
  });
  await sessionService.removeSessionTrack(OWNER, session.id, linkedDetail.tracks.at(-1)!.id);
  assert.equal((await service.listQueue(OWNER)).length, 0, "removing a linked session entry also removes its saved queue row");

  const unrelatedSaved = await service.addToQueue({ ownerId: OWNER, trackId: trackB.id });
  const withDirectAddition = await sessionService.addTrackToSession({ ownerId: OWNER, sessionId: session.id, trackId: trackB.id });
  await sessionService.removeSessionTrack(OWNER, session.id, withDirectAddition.tracks.at(-1)!.id);
  assert.deepEqual(
    (await service.listQueue(OWNER)).map((item) => item.id),
    [unrelatedSaved.addedQueueItemId],
    "removing a session-only duplicate leaves an unlinked saved queue entry untouched",
  );
});

test("playlists: create, add (duplicates allowed), reorder, remove, delete", async () => {
  const playlist = await service.createPlaylist(OWNER, "Late Night");
  assert.equal(playlist.trackCount, 0);

  let detail = await service.addTrackToPlaylist({ ownerId: OWNER, playlistId: playlist.id, trackId: trackA.id });
  assert.equal(detail.items.length, 1);
  // A song twice in one playlist is a legitimate decision.
  detail = await service.addTrackToPlaylist({ ownerId: OWNER, playlistId: playlist.id, trackId: trackA.id });
  assert.equal(detail.items.length, 2);

  detail = await service.movePlaylistItem(OWNER, playlist.id, detail.items[1].id, 0);
  assert.equal(detail.items.map((item) => item.track.id).join(","), [trackA.id, trackA.id].join(","));

  detail = await service.removePlaylistItem(OWNER, playlist.id, detail.items[0].id);
  assert.equal(detail.items.length, 1);
  assert.deepEqual(detail.items.map((item) => item.position), [0]);

  const summaries = await service.listPlaylists(OWNER);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].trackCount, 1);

  const renamed = await service.renamePlaylist(OWNER, playlist.id, "Late Night v2");
  assert.equal(renamed.name, "Late Night v2");

  await service.deletePlaylist(OWNER, playlist.id);
  assert.equal((await service.listPlaylists(OWNER)).length, 0);
  // Deleting a playlist never deletes the music.
  assert.equal((await service.listTracks({ ownerId: OWNER })).length, 2);
});

test("playlist add rolls back the inserted entry when resequencing fails", async () => {
  const playlist = await service.createPlaylist(OWNER, "Atomic add");
  await service.addTrackToPlaylist({ ownerId: OWNER, playlistId: playlist.id, trackId: trackA.id });
  await client!.query(`
    CREATE FUNCTION fail_playlist_resequence() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'synthetic playlist resequence failure';
    END;
    $$ LANGUAGE plpgsql
  `);
  await client!.query(`
    CREATE TRIGGER fail_playlist_resequence_trigger
    BEFORE UPDATE ON wy_playlist_items
    FOR EACH ROW EXECUTE FUNCTION fail_playlist_resequence()
  `);
  try {
    await assert.rejects(
      () => service.addTrackToPlaylist({ ownerId: OWNER, playlistId: playlist.id, trackId: trackB.id }),
      (error) => {
        const wrapped = error as Error & { cause?: unknown };
        assert.match(String(wrapped.cause), /synthetic playlist resequence failure/);
        return true;
      },
    );
  } finally {
    await client!.query("DROP TRIGGER IF EXISTS fail_playlist_resequence_trigger ON wy_playlist_items");
    await client!.query("DROP FUNCTION IF EXISTS fail_playlist_resequence()");
  }
  const detail = await service.getPlaylist(OWNER, playlist.id);
  assert.deepEqual(
    detail.items.map((item) => item.track.id),
    [trackA.id],
    "a failed atomic add must not leave a second track entry behind",
  );
  await service.deletePlaylist(OWNER, playlist.id);
});

test("real stems change availability and what the player loads", async () => {
  const sourceId = sourceIdByTrackId.get(trackA.id)!;
  const stemIds: string[] = [];
  for (const stemType of ["vocals", "drums", "bass", "other"]) {
    const storageKey = `test/${stemType}.wav`;
    await getStorage().putFile(storageKey, path.join(root!, "aphex.wav"), "audio/wav");
    const [stem] = await db.db.insert(schema.stemAssets).values({
      projectId: trackA.studioProjectId,
      sourceAssetId: sourceId,
      separationJobId: (await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId, sourceId)).limit(1))[0].id,
      stemType,
      engine: "demucs",
      model: "htdemucs",
      modelVersion: "test",
      storageKey,
      checksumSha256: `checksum-${stemType}`,
      durationSeconds: 2,
      sampleRate: 44100,
      channels: 1,
      codec: "wav",
      format: "wav",
      fileSizeBytes: 100,
    }).returning();
    stemIds.push(stem.id);
  }
  const [separationJob] = await db.db.select().from(schema.processingJobs)
    .where(eq(schema.processingJobs.sourceAssetId, sourceId)).limit(1);
  const correctionStorageKey = "test/mix-correction.wav";
  await getStorage().putFile(correctionStorageKey, path.join(root!, "aphex.wav"), "audio/wav");
  const [correction] = await db.db.insert(schema.stemAssets).values({
    projectId: trackA.studioProjectId,
    sourceAssetId: sourceId,
    separationJobId: separationJob.id,
    stemType: "mix-correction",
    engine: "waveyard-source-residual",
    model: "source-minus-separated-stems",
    modelVersion: "1",
    storageKey: correctionStorageKey,
    checksumSha256: "checksum-mix-correction",
    durationSeconds: 2,
    sampleRate: 44100,
    channels: 1,
    codec: "wav",
    format: "wav",
    fileSizeBytes: 100,
  }).returning();
  const detail = await service.getTrack(OWNER, trackA.id);
  assert.equal(detail!.stemAvailability.status, "separated");
  assert.equal((detail!.stemAvailability as { stemCount: number }).stemCount, 4);
  assert.deepEqual(
    detail!.stemAvailability.status === "separated" ? detail!.stemAvailability.stemTypes : [],
    ["bass", "drums", "other", "vocals"],
  );
  assert.equal(detail!.stems.find((stem) => stem.stemType === "vocals")?.durationSeconds, 2,
    "track detail exposes the duration stored for the exact separated vocal asset");
  assert.equal(detail!.playback.kind, "stems");
  assert.deepEqual(detail!.playback.assetIds, stemIds);
  assert.equal(detail!.mixCorrectionAssetId, correction.id);
  assert.equal(detail!.stems.length, 4, "the internal correction is not exposed as a fifth user stem");
  const correctionSession = await sessions.createSession(OWNER, "Hidden mix correction");
  try {
    const sessionDetail = await sessions.addTrackToSession({
      ownerId: OWNER,
      sessionId: correctionSession.id,
      trackId: trackA.id,
    });
    const sessionTrack = sessionDetail.tracks[0]!;
    assert.equal(sessionTrack.mixCorrectionAssetId, correction.id);
    assert.equal(sessionTrack.stems.length, 4);
    assert.ok(sessionTrack.playback?.assetIds.includes(correction.id),
      "stem playback loads the hidden correction without surfacing it in the stem bank");
  } finally {
    await sessions.deleteSession(OWNER, correctionSession.id);
  }
  const listed = await service.listTracks({ ownerId: OWNER });
  const listedTrack = listed.find((track) => track.id === trackA.id);
  assert.equal(listedTrack?.stemAvailability.status, "separated");
  assert.deepEqual(
    listedTrack?.stemAvailability.status === "separated" ? listedTrack.stemAvailability.stemTypes : [],
    ["bass", "drums", "other", "vocals"],
  );
  assert.deepEqual(
    await service.startSeparationForTrack(OWNER, trackA.id),
    { outcome: "already-separated", stemCount: 4 },
  );
  await db.db.delete(schema.stemAssets).where(eq(schema.stemAssets.id, correction.id));
  await getStorage().delete(correctionStorageKey);
});

test("library and session play one complete top-level stem bank, not stacked separations", async () => {
  const bankOwner = randomUUID();
  const filePath = path.join(root!, "stem-bank.wav");
  writeWav(filePath, 2, 174);
  const { track } = await service.addTrackFromAudioFile({
    ownerId: bankOwner, filePath, filename: "Bank selection.wav", mimeType: "audio/wav",
  });
  const sourceId = track.sourceAssetId!;
  async function bank(model: string, types: string[], time: number) {
    const stamp = new Date(time);
    const [job] = await db.db.insert(schema.processingJobs).values({
      projectId: track.studioProjectId, sourceAssetId: sourceId, type: "separation",
      status: "complete", stage: "complete", idempotencyKey: "bank:" + randomUUID(),
      model, requestedDevice: "cpu", completedAt: stamp, updatedAt: stamp, createdAt: stamp,
    }).returning();
    return db.db.insert(schema.stemAssets).values(types.map(stemType => ({
      projectId: track.studioProjectId, sourceAssetId: sourceId, separationJobId: job!.id,
      stemType, model, engine: stemType === "mix-correction" ? "waveyard-source-residual" : "test-separated",
      modelVersion: "test", storageKey: "test/" + randomUUID(), checksumSha256: randomUUID(),
      durationSeconds: 2, sampleRate: 44100, channels: 1, codec: "wav", format: "wav", fileSizeBytes: 100,
      createdAt: stamp,
    }))).returning();
  }
  const now = Date.now();
  const primary = ["vocals", "drums", "bass", "other"];
  const mdx = await bank("stems_4", [...primary, "mix-correction"], now - 4000);
  const [sourceRow]=await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id,sourceId)).limit(1);
  assert.ok(sourceRow?.checksumSha256);
  async function measuredDrums(row:typeof mdx[number],bpm:number){
    await db.db.insert(schema.drumAnalyses).values({
      projectId:track.studioProjectId,sourceAssetId:sourceId,stemAssetId:row.id,
      status:"complete",stage:"complete",idempotencyKey:"bank-discovery:"+row.id,
      analysisEngine:LOCAL_DRUM_ANALYSIS_ENGINE,analysisEngineVersion:LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256:sourceRow!.checksumSha256!,stemChecksumSha256:row.checksumSha256,
      bpm,bpmConfidence:.9,beatConfidence:.9,beatGrid:JSON.stringify(Array.from({length:4},(_,i)=>Math.round(i*60000/bpm))),
    });
  }
  const oldDrums=mdx.find(row=>row.stemType==="drums")!;
  await measuredDrums(oldDrums,120);
  await bank("deep_6s", ["vocals", "guitar"], now - 3000);
  const before = (await service.getTrack(bankOwner, track.id))!;
  assert.equal(before.stems.length, 4);
  assert.equal(before.mixCorrectionAssetId, mdx.find(row => row.stemType === "mix-correction")!.id);
  assert.equal((await service.listTracks({ownerId:bankOwner})).find(row=>row.id===track.id)?.analysis?.isolatedDrumTempo?.stemAssetId,oldDrums.id);
  // The existing bank remains usable during a Deep attempt and on refusal.
  // Close out the original intake row in the fixture before requesting a new job.
  await db.db.update(schema.processingJobs).set({ status: "complete" })
    .where(eq(schema.processingJobs.sourceAssetId, sourceId));
  const { DEEP_MODEL_ID } = await import("../separation/modes");
  const unavailable = await service.startSeparationForTrack(bankOwner, track.id, {
    deepStatus: () => ({ prepared: false, reason: "Prepare Deep first." }),
    enqueue: async () => assert.fail("an unavailable engine must not enqueue"),
  }, DEEP_MODEL_ID);
  assert.deepEqual(unavailable, { outcome: "deep-unavailable", reason: "Prepare Deep first." });
  assert.deepEqual(await service.startSeparationForTrack(OTHER, track.id, {
    deepStatus: () => assert.fail("must scope access before checking engine status"),
  }, DEEP_MODEL_ID), { outcome: "not-found" });

  const refused = await service.startSeparationForTrack(bankOwner, track.id, {
    deepStatus: () => ({ prepared: true }),
    enqueue: async () => { throw new Error("Test queue refused Deep"); },
  }, DEEP_MODEL_ID);
  assert.equal(refused.outcome, "not-queued");
  const failed = (await service.getTrack(bankOwner, track.id))!;
  assert.deepEqual(failed.playback, before.playback);
  assert.ok(failed.stemAvailability.status === "separated");
  assert.equal(failed.stemAvailability.refresh?.status, "failed");

  let enqueueCount = 0;
  const start = () => service.startSeparationForTrack(bankOwner, track.id, {
    deepStatus: () => ({ prepared: true }),
    enqueue: async (payload) => {
      assert.equal(payload.model, DEEP_MODEL_ID);
      assert.equal(payload.sourceAssetId, sourceId, "use the original without re-uploading");
      assert.equal(payload.parentStemAssetId, undefined);
      enqueueCount += 1;
    },
  }, DEEP_MODEL_ID);
  const attempts = await Promise.all([start(), start()]);
  assert.deepEqual(attempts.map(result => result.outcome).sort(), ["already-active", "queued"]);
  assert.equal(enqueueCount, 1);
  const queued = attempts.find(result => result.outcome === "queued")!;
  const processing = (await service.getTrack(bankOwner, track.id))!;
  assert.deepEqual(processing.playback, before.playback);
  assert.ok(processing.stemAvailability.status === "separated");
  assert.equal(processing.stemAvailability.refresh?.status, "processing");
  assert.equal(processing.stemAvailability.refresh?.deep, true);
  assert.deepEqual((await service.listTracks({ ownerId: bankOwner })).find(row => row.id === track.id)?.stemAvailability,
    processing.stemAvailability);
  await db.db.update(schema.processingJobs).set({ status: "complete", stage: "complete" })
    .where(eq(schema.processingJobs.id, queued.job.id));
  const deep = await bank("deep_6s", [...primary, "guitar", "piano"], now - 2000);
  await bank("deep_6s", ["other/vocals", "other/bass", "other/guitar"], now - 1000);

  const detail = (await service.getTrack(bankOwner, track.id))!;
  assert.deepEqual(new Set(detail.playback.assetIds), new Set(deep.map(stem => stem.id)));
  assert.deepEqual(detail.stemAvailability, {
    status: "separated", stemCount: 6, stemTypes: ["bass", "drums", "guitar", "other", "piano", "vocals"], deepReady: true,
  });
  assert.equal(detail.mixCorrectionAssetId, null, "the older MDX correction must not carry over");
  const listCurrent=async()=>(await service.listTracks({ownerId:bankOwner})).find(row=>row.id===track.id);
  assert.equal((await listCurrent())?.analysis?.isolatedDrumTempo??null,null,
    "a new playable Deep bank cannot inherit the valid old Standard analysis");
  const newDrums=deep.find(row=>row.stemType==="drums")!;
  await measuredDrums(newDrums,100);
  assert.equal((await listCurrent())?.analysis?.isolatedDrumTempo?.stemAssetId,newDrums.id,
    "both current and old analyses are valid; only the current playback bank may guide discovery");
  assert.equal((await listCurrent())?.analysis?.isolatedDrumTempo?.bpm,100);
  assert.equal((await service.getTrack(bankOwner,track.id))?.analysis?.isolatedDrumTempo?.stemAssetId,newDrums.id);
  assert.deepEqual((await service.listTracks({ ownerId: bankOwner })).find(row => row.id === track.id)?.stemAvailability,
    detail.stemAvailability);
  assert.deepEqual(await service.startSeparationForTrack(bankOwner, track.id),
    { outcome: "already-separated", stemCount: 6 });

  assert.deepEqual(await start(), { outcome: "already-separated", stemCount: 6 });
  assert.equal(enqueueCount, 1);

  const session = await sessions.createSession(bankOwner, "Bank selection");
  try {
    const result = await sessions.addTrackToSession({ ownerId: bankOwner, sessionId: session.id, trackId: track.id });
    assert.equal(result.tracks[0]!.playback?.kind, "stems");
    assert.deepEqual(new Set(result.tracks[0]!.playback?.assetIds), new Set(deep.map(stem => stem.id)));
    assert.equal(result.tracks[0]!.mixCorrectionAssetId, null);
    const earlierDonor = mdx.find(stem => stem.stemType === "bass")!;
    const swapped = await sessions.recordStemSwap({
      ownerId: bankOwner, sessionId: session.id, sessionTrackId: result.tracks[0]!.id,
      stemType: "bass", toTrackId: track.id, toStemAssetId: earlierDonor.id, atSeconds: 0.25,
    });
    assert.equal(swapped.swaps[0]!.toStemAssetId, earlierDonor.id);
    assert.ok(swapped.swaps[0]!.donorTrack?.stems.some(stem => stem.id === earlierDonor.id));
    assert.deepEqual(new Set(swapped.tracks[0]!.playback?.assetIds), new Set(deep.map(stem => stem.id)),
      "an exact alternate donor does not join the default playback bank");
  } finally {
    await sessions.deleteSession(bankOwner, session.id);
  }
  // Native four-source Instruments is a separate, opt-in engine, not a
  // residual from the six-source bank. A prepared six-source bank does not
  // satisfy the request, and an incomplete four-source bank cannot take over.
  const { DEEP_FOUR_MODEL_ID } = await import("../separation/modes");
  await bank(DEEP_FOUR_MODEL_ID, ["vocals", "other"], now + 1000);
  const fourUnavailable = await service.startSeparationForTrack(bankOwner, track.id, {
    deepStatus: model => { assert.equal(model, DEEP_FOUR_MODEL_ID); return { prepared: false, reason: "Four-source checkpoint missing." }; },
    enqueue: async () => assert.fail("do not enqueue without the requested checkpoint"),
  }, DEEP_FOUR_MODEL_ID);
  assert.equal(fourUnavailable.outcome, "deep-unavailable");
  assert.deepEqual((await service.getTrack(bankOwner, track.id))!.playback, detail.playback);
  const fourQueued = await service.startSeparationForTrack(bankOwner, track.id, {
    deepStatus: model => { assert.equal(model, DEEP_FOUR_MODEL_ID); return { prepared: true }; },
    enqueue: async payload => { assert.equal(payload.model, DEEP_FOUR_MODEL_ID); assert.equal(payload.sourceAssetId, sourceId); },
  }, DEEP_FOUR_MODEL_ID);
  assert.equal(fourQueued.outcome, "queued");
  assert.deepEqual((await service.getTrack(bankOwner, track.id))!.playback, detail.playback);
  if (fourQueued.outcome !== "queued") throw new Error("four-source job not queued");
  await db.db.update(schema.processingJobs).set({ status: "complete", stage: "complete" })
    .where(eq(schema.processingJobs.id, fourQueued.job.id));
  const four = await bank(DEEP_FOUR_MODEL_ID, primary, now + 2000);
  const fourDetail = (await service.getTrack(bankOwner, track.id))!;
  assert.deepEqual(new Set(fourDetail.playback.assetIds), new Set(four.map(stem => stem.id)));
  assert.equal(fourDetail.stemAvailability.status, "separated");
  assert.ok(fourDetail.stemAvailability.status === "separated" && fourDetail.stemAvailability.deepFourReady && fourDetail.stemAvailability.alternateDeepSix);
  assert.deepEqual(await service.startSeparationForTrack(bankOwner, track.id, { deepStatus: () => assert.fail("completed alternate must not be rerun") }, DEEP_MODEL_ID), { outcome: "already-separated", stemCount: 6 });
  assert.deepEqual(await service.startSeparationForTrack(bankOwner, track.id, { deepStatus: () => assert.fail("completed model must not be rerun") }, DEEP_FOUR_MODEL_ID), { outcome: "already-separated", stemCount: 4 });
});

test("passthrough bridge = honest source-only playback", async () => {
  const sourceId = sourceIdByTrackId.get(trackB.id)!;
  const [job] = await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId, sourceId)).limit(1);
  await getStorage().putFile("test/passthrough.wav", path.join(root!, "aphex.wav"), "audio/wav");
  const [stem] = await db.db.insert(schema.stemAssets).values({
    projectId: trackB.studioProjectId,
    sourceAssetId: sourceId,
    separationJobId: job.id,
    stemType: "source",
    engine: "passthrough-unseparated",
    model: "none",
    modelVersion: "none",
    storageKey: "test/passthrough.wav",
    checksumSha256: "checksum-passthrough",
    durationSeconds: 3,
    sampleRate: 44100,
    channels: 1,
    codec: "wav",
    format: "wav",
    fileSizeBytes: 100,
  }).returning();
  const detail = await service.getTrack(OWNER, trackB.id);
  assert.equal(detail!.stemAvailability.status, "source-only");
  assert.equal(detail!.playback.kind, "source");
  assert.deepEqual(detail!.playback.assetIds, [stem.id]);
});

test("analysis surfaces tempo and key when the engine completed it", async () => {
  const sourceId = sourceIdByTrackId.get(trackA.id)!;
  const [source] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, sourceId)).limit(1);
  assert.ok(source);
  await db.db.insert(schema.sourceAnalyses).values({
    projectId: trackA.studioProjectId,
    sourceAssetId: sourceId,
    status: "complete",
    stage: "complete",
    analysisEngine: "arena-js-dsp",
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: source.checksumSha256,
    idempotencyKey: `analysis-test:${sourceId}`,
    bpm: 128.5,
    musicalKey: "A minor",
    beatGrid: JSON.stringify([0, 468, 936, 1404, 1872, 2340]),
  });
  const detail = await service.getTrack(OWNER, trackA.id);
  assert.equal(detail!.analysis?.status, "complete");
  assert.equal(detail!.analysis?.bpm, 128.5);
  assert.equal(detail!.analysis?.musicalKey, "A minor");
  const listed = await service.listTracks({ ownerId: OWNER });
  const listedTrack = listed.find((track) => track.id === trackA.id);
  assert.equal(listedTrack?.analysis?.status, "complete");
  assert.equal(listedTrack?.analysis?.bpm, 128.5);
  assert.equal(listedTrack?.analysis?.musicalKey, "A minor");
  assert.equal(listed.find((track) => track.id === trackB.id)?.analysis, null);
});

test("library containers never pollute the studio project list; real projects stay", async () => {
  const [studioProject] = await db.db.insert(schema.projects).values({
    ownerId: OWNER,
    title: "A real studio project",
    kind: null,
  }).returning();
  const studioList = await service.listStudioProjects(OWNER);
  const ids = studioList.map((project) => project.id);
  assert.ok(ids.includes(studioProject.id), "real studio projects remain listed");
  assert.ok(!ids.includes(trackA.studioProjectId), "library containers are hidden from the studio list");
  assert.ok(!ids.includes(trackB.studioProjectId));
  // …but the container remains fully reachable directly (Open in Studio).
  const [container] = await db.db.select().from(schema.projects).where(eq(schema.projects.id, trackA.studioProjectId)).limit(1);
  assert.equal(container.kind, "library");
});

test("ownership isolation: another owner sees none of the library", async () => {
  assert.equal((await service.listTracks({ ownerId: OTHER })).length, 1, "only their own track");
  const otherTracks = await service.listTracks({ ownerId: OTHER });
  const otherTrackId = otherTracks[0].id;
  assert.equal(await service.getTrack(OTHER, trackA.id), null);
  await assert.rejects(
    () => service.addToQueue({ ownerId: OTHER, trackId: trackA.id }),
    service.TrackNotFoundError,
  );
  const otherPlaylist = await service.createPlaylist(OTHER, "Theirs");
  await assert.rejects(
    () => service.addTrackToPlaylist({ ownerId: OTHER, playlistId: otherPlaylist.id, trackId: trackA.id }),
    service.TrackNotFoundError,
  );
  await assert.rejects(
    async () => service.getPlaylist(OTHER, (await service.createPlaylist(OWNER, "Ours")).id),
    service.PlaylistNotFoundError,
  );
  assert.notEqual(otherTrackId, trackA.id);
});

// ============================================================================
// P3 — listening sessions (real integration, same cluster)
// ============================================================================

// Loaded at the END of the database-boot before-hook (see below): these
// modules import @/db, whose pool reads DATABASE_URL once at load — the
// src-loader pre-sets an intentionally-unconnectable placeholder, so the
// boot hook MUST set the real URL before any db-touching module loads.
let sessions: typeof import("./session-service");
let sessionLogic: typeof import("./session-logic");

test("session: create, add tracks (ordered, duplicates allowed), reorder, remove", async () => {
  const created = await sessions.createSession(OWNER, "Evening set");
  assert.equal(created.trackCount, 0);

  let detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  assert.equal(detail.tracks.length, 1);
  assert.equal(detail.tracks[0].track.id, trackA.id);
  assert.deepEqual(detail.tracks[0].transition, { mode: "manual", crossfadeSeconds: 4, keepStems: [] }, "sane default transition");

  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });
  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  assert.equal(detail.tracks.length, 3, "a live set can play a song twice");
  assert.deepEqual(detail.tracks.map((entry) => entry.track.id), [trackA.id, trackB.id, trackA.id]);
  assert.deepEqual(detail.tracks.map((entry) => entry.position), [0, 1, 2]);

  detail = await sessions.moveSessionTrack(OWNER, created.id, detail.tracks[2].id, 0);
  assert.deepEqual(detail.tracks.map((entry) => entry.track.id), [trackA.id, trackA.id, trackB.id]);

  detail = await sessions.removeSessionTrack(OWNER, created.id, detail.tracks[1].id);
  assert.deepEqual(detail.tracks.map((entry) => entry.track.id), [trackA.id, trackB.id]);
  assert.deepEqual(detail.tracks.map((entry) => entry.position), [0, 1], "positions resequence");
  await sessions.deleteSession(OWNER, created.id);
  assert.equal((await sessions.listSessions(OWNER)).length, 0);
});

test("session: playlist-only moves preserve linked slots, duplicate identity and playback", async (t) => {
  const created = await sessions.createSession(OWNER, "Playlist-only moves");
  const firstQueue = await service.addToQueue({ ownerId: OWNER, trackId: trackB.id });
  const secondQueue = await service.addToQueue({ ownerId: OWNER, trackId: trackA.id });
  t.after(async () => {
    await sessions.deleteSession(OWNER, created.id);
    await service.removeQueueItem(OWNER, firstQueue.addedQueueItemId);
    await service.removeQueueItem(OWNER, secondQueue.addedQueueItemId);
  });
  let detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id, queueItemId: firstQueue.addedQueueItemId });
  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id, queueItemId: secondQueue.addedQueueItemId });
  detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });
  const originalIds = detail.tracks.map((entry) => entry.id);
  const queueBefore = await service.listQueue(OWNER);
  await sessions.saveSessionState(OWNER, created.id, originalIds[0], 23.5);

  // Move the second occurrence of A above the first across a linked slot.
  detail = await sessions.moveSessionTrack(OWNER, created.id, originalIds[2], 0, true);
  assert.deepEqual(detail.tracks.map((entry) => entry.id), [originalIds[2], originalIds[1], originalIds[0], originalIds[3], originalIds[4]]);
  assert.deepEqual(detail.tracks.map((entry) => entry.position), [0, 1, 2, 3, 4]);
  assert.equal(detail.currentSessionTrackId, originalIds[0], "duplicate entries are identified by session row, not song");
  assert.equal(detail.positionSeconds, 23.5);
  assert.deepEqual(await service.listQueue(OWNER), queueBefore, "session-only moves never write saved queue rows");

  detail = await sessions.moveSessionTrack(OWNER, created.id, originalIds[2], 2, true);
  assert.deepEqual(detail.tracks.map((entry) => entry.id), originalIds, "moving down restores the exact duplicate order");
  detail = await sessions.moveSessionTrack(OWNER, created.id, originalIds[4], 0, true);
  assert.deepEqual(detail.tracks.map((entry) => entry.id), [originalIds[4], originalIds[1], originalIds[0], originalIds[3], originalIds[2]]);
  assert.equal(detail.currentSessionTrackId, originalIds[0], "moving another song leaves playback selected");
  assert.equal(detail.positionSeconds, 23.5);
  assert.deepEqual(await service.listQueue(OWNER), queueBefore);
  assert.deepEqual((await sessions.getSession(OWNER, created.id))?.tracks.map((entry) => entry.id), detail.tracks.map((entry) => entry.id), "order survives reloading");
  await assert.rejects(sessions.moveSessionTrack(OTHER, created.id, originalIds[4], 0, true), sessions.SessionNotFoundError);
  await assert.rejects(sessions.moveSessionTrack(OWNER, created.id, originalIds[1], 0, true), sessions.SessionTrackNotFoundError);
  await assert.rejects(sessions.moveSessionTrack(OWNER, created.id, randomUUID(), 0, true), sessions.SessionTrackNotFoundError);
});

test("session ordering concurrency: all ordering writers share a transactional lock", async (t) => {
  // The barrier holds the production advisory lock on a separate PostgreSQL
  // connection. Wait for actual database lock contention, not arbitrary sleeps,
  // so a writer that still reads/writes outside the protocol fails this test.
  async function blockedPair<A, B>(owner: string, first: () => Promise<A>, second: () => Promise<B>) {
    const blocker = await pool.connect();
    const pending: Promise<PromiseSettledResult<unknown>>[] = [];
    const start = (work: () => Promise<unknown>) => {
      pending.push(work().then(
        (value) => ({ status: "fulfilled" as const, value }),
        (reason) => ({ status: "rejected" as const, reason }),
      ));
    };
    async function waitForWaiters(count: number) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const result = await blocker.query(
          "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event = 'advisory'",
        );
        if (result.rows[0].n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail(`Expected ${count} ordering writers waiting on the real database lock`);
    }
    try {
      await blocker.query("begin");
      await blocker.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`waveyard-order:${owner}`]);
      start(first);
      await waitForWaiters(1);
      start(second);
      await waitForWaiters(2);
      await blocker.query("commit");
      return await Promise.all(pending);
    } finally {
      await blocker.query("rollback");
      blocker.release();
      await Promise.all(pending);
    }
  }

  async function fixture(owner = randomUUID()) {
    const filePath = path.join(root!, `ordering-${owner}.wav`);
    writeWav(filePath, 0.1);
    const { track } = await service.addTrackFromAudioFile({
      ownerId: owner, filePath, filename: "Ordering test.wav", mimeType: "audio/wav",
      enqueue: async () => {},
    });
    const created = await sessions.createSession(owner, "Concurrent ordering");
    const q1 = await service.addToQueue({ ownerId: owner, trackId: track.id });
    const q2 = await service.addToQueue({ ownerId: owner, trackId: track.id });
    let detail = await sessions.getSession(owner, created.id);
    for (const queueItemId of [undefined, q1.addedQueueItemId, undefined, q2.addedQueueItemId, undefined]) {
      detail = await sessions.addTrackToSession({ ownerId: owner, sessionId: created.id, trackId: track.id, queueItemId });
    }
    const ids = detail.tracks.map((item) => item.id);
    await sessions.saveSessionState(owner, created.id, ids[0], 0.04);
    return {
      owner, sessionId: created.id, ids, trackId: track.id,
      queueIds: (await service.listQueue(owner)).map((item) => item.id),
    };
  }

  const cases = [
    ["playlist then general", "playlist", "general", [4, 2, 1, 0, 3]],
    ["general then playlist", "general", "playlist", [4, 0, 1, 3, 2]],
    ["playlist then queue", "playlist", "queue", [4, 3, 0, 1, 2]],
    ["queue then playlist", "queue", "playlist", [4, 3, 0, 1, 2]],
    ["general then queue", "general", "queue", [0, 2, 3, 1, 4]],
    ["queue then general", "queue", "general", [0, 2, 3, 1, 4]],
  ] as const;
  for (const [name, first, second, expected] of cases) {
    await t.test(name, async () => {
      const f = await fixture();
      const move = (kind: "playlist" | "general" | "queue") => kind === "queue"
        ? service.moveQueueItem(f.owner, f.queueIds[1], 0, f.sessionId)
        : sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[kind === "playlist" ? 4 : 2], kind === "playlist" ? 0 : 1, kind === "playlist");
      const results = await blockedPair(f.owner, () => move(first), () => move(second));
      assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
      const fresh = await sessions.getSession(f.owner, f.sessionId);
      assert.deepEqual(fresh.tracks.map((item) => item.id), expected.map((index) => f.ids[index]));
      assert.deepEqual(fresh.tracks.map((item) => item.position), [0, 1, 2, 3, 4]);
      assert.equal(fresh.currentSessionTrackId, f.ids[0]);
      assert.equal(fresh.positionSeconds, 0.04);
      assert.deepEqual((await service.listQueue(f.owner)).map((item) => item.id),
        first === "queue" || second === "queue" ? [...f.queueIds].reverse() : f.queueIds);
    });
  }

  await t.test("stale playlist/general edits conflict, leave the winner intact, and can retry", async () => {
    for (const firstOnly of [true, false]) {
      const f = await fixture();
      const results = await blockedPair(f.owner,
        () => sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[4], 0, firstOnly, f.ids),
        () => sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[2], 1, !firstOnly, f.ids),
      );
      assert.equal(results[0].status, "fulfilled");
      assert.equal(results[1].status, "rejected");
      if (results[1].status === "rejected") assert.ok(results[1].reason instanceof sessions.OrderingConflictError);
      const fresh = await sessions.getSession(f.owner, f.sessionId);
      assert.deepEqual(fresh.tracks.map((item) => item.id),
        (firstOnly ? [4, 1, 0, 3, 2] : [4, 0, 1, 2, 3]).map((index) => f.ids[index]));
      const retried = await sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[2], 1, !firstOnly, fresh.tracks.map((item) => item.id));
      assert.equal(retried.tracks.length, 5);
    }
  });

  await t.test("stale queue edit rolls back linked-session writes and retries from fresh state", async () => {
    const f = await fixture();
    const results = await blockedPair(f.owner,
      () => service.moveQueueItem(f.owner, f.queueIds[1], 0, f.sessionId, f.queueIds),
      () => service.moveQueueItem(f.owner, f.queueIds[0], 0, f.sessionId, f.queueIds),
    );
    assert.equal(results[0].status, "fulfilled");
    assert.equal(results[1].status, "rejected");
    if (results[1].status === "rejected") assert.ok(results[1].reason instanceof service.OrderingConflictError);
    const fresh = await sessions.getSession(f.owner, f.sessionId);
    assert.deepEqual(fresh.tracks.map((item) => item.id), [0, 3, 2, 1, 4].map((index) => f.ids[index]));
    const queue = await service.listQueue(f.owner);
    await service.moveQueueItem(f.owner, f.queueIds[0], 0, f.sessionId, queue.map((item) => item.id));
    assert.deepEqual((await sessions.getSession(f.owner, f.sessionId)).tracks.map((item) => item.id), f.ids);
    await assert.rejects(service.moveQueueItem(f.owner, f.queueIds[1], 0, randomUUID()), service.QueueSessionNotFoundError);
    assert.deepEqual((await service.listQueue(f.owner)).map((item) => item.id), f.queueIds, "failed session validation rolls back queue positions too");
  });

  await t.test("membership and empty-list writers participate in the same lock", async () => {
    const f = await fixture();
    let results = await blockedPair(f.owner,
      () => sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[4], 0, true),
      () => sessions.addTrackToSession({ ownerId: f.owner, sessionId: f.sessionId, trackId: f.trackId }),
    );
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
    let fresh = await sessions.getSession(f.owner, f.sessionId);
    assert.deepEqual(fresh.tracks.slice(0, 5).map((item) => item.id), [4, 1, 0, 3, 2].map((index) => f.ids[index]));
    results = await blockedPair(f.owner,
      () => service.removeQueueItem(f.owner, f.queueIds[0]),
      () => sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[2], 0, true),
    );
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
    fresh = await sessions.getSession(f.owner, f.sessionId);
    assert.deepEqual(fresh.tracks.map((item) => item.position), [0, 1, 2, 3, 4]);
    assert.equal(fresh.tracks[2].id, f.ids[3], "surviving linked slot stays fixed after deletion compacts the list");
    results = await blockedPair(f.owner,
      () => sessions.removeSessionTrack(f.owner, f.sessionId, f.ids[4]),
      () => service.moveQueueItem(f.owner, f.queueIds[1], 0, f.sessionId),
    );
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
    await service.clearQueue(f.owner);
    results = await blockedPair(f.owner,
      () => service.addToQueue({ ownerId: f.owner, trackId: f.trackId }),
      () => service.addToQueue({ ownerId: f.owner, trackId: f.trackId }),
    );
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
    assert.deepEqual((await service.listQueue(f.owner)).map((item) => item.position), [0, 1]);
    const raw = await pool.query("select position from wy_queue_items where owner_id = $1 order by position", [f.owner]);
    assert.deepEqual(raw.rows.map((row) => row.position), [0, 1], "check stored positions, not the payload's normalized indices");
  });

  await t.test("real reorder routes return 409 with fresh ordering and accept an explicit retry", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";
    try {
      const { LOCAL_OWNER_ID } = await import("../local-context");
      const sessionRoute = await import("../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/tracks/route");
      const queueRoute = await import("../../../../../../artifacts/api-server/src/imported/library/queue/[id]/route");
      const f = await fixture(LOCAL_OWNER_ID);
      const sessionRequest = (expectedOrder: string[]) => new Request(`http://localhost/api/library/sessions/${f.sessionId}/tracks`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionTrackId: f.ids[2], position: 0, sessionOnly: true, expectedOrder }),
      });
      const context = { params: Promise.resolve({ id: f.sessionId }) };
      await sessions.moveSessionTrack(f.owner, f.sessionId, f.ids[4], 0, true);
      const conflict = await sessionRoute.PATCH(sessionRequest(f.ids), context);
      assert.equal(conflict.status, 409);
      const body = await conflict.json();
      assert.match(body.error, /another tab.*Try your move again/);
      const freshIds = body.session.tracks.map((item: { id: string }) => item.id);
      assert.deepEqual(freshIds, [4, 1, 0, 3, 2].map((index) => f.ids[index]));
      assert.equal(body.session.currentSessionTrackId, f.ids[0]);
      const retried = await sessionRoute.PATCH(sessionRequest(freshIds), context);
      assert.equal(retried.status, 200);

      const queueRequest = (expectedOrder: string[]) => new Request(`http://localhost/api/library/queue/${f.queueIds[0]}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ position: 0, sessionId: f.sessionId, expectedOrder }),
      });
      const queueContext = { params: Promise.resolve({ id: f.queueIds[0] }) };
      await service.moveQueueItem(f.owner, f.queueIds[1], 0, f.sessionId);
      const queueConflict = await queueRoute.PATCH(queueRequest(f.queueIds), queueContext);
      assert.equal(queueConflict.status, 409);
      const queueBody = await queueConflict.json();
      assert.match(queueBody.error, /another tab.*Try your move again/);
      assert.deepEqual(queueBody.queue.map((item: { id: string }) => item.id), [...f.queueIds].reverse());
      const queueRetried = await queueRoute.PATCH(queueRequest(queueBody.queue.map((item: { id: string }) => item.id)), queueContext);
      assert.equal(queueRetried.status, 200);
      const invalid = await sessionRoute.PATCH(sessionRequest(["not-an-entry-id"]), context);
      assert.equal(invalid.status, 400);
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });
});

test("session: per-track stem mix and transition persist and round-trip", async () => {
  const created = await sessions.createSession(OWNER, "Mix lab");
  const detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const performance = {
    snap: "beat",
    instantRestore: true,
    recall: { vocals: 0.64 },
    isolatedStem: null,
    beforeIsolation: null,
  };

  const updated = await sessions.updateSessionTrack(OWNER, created.id, detail.tracks[0].id, {
    stemMix: { vocals: 0, drums: 1.4, bass: 0.8 },
    transition: { mode: "bar", crossfadeSeconds: 8, keepStems: ["drums"], performance },
    playbackPreference: "source",
  });
  assert.deepEqual(updated.tracks[0].stemMix, { vocals: 0, drums: 1.4, bass: 0.8 });
  assert.deepEqual(updated.tracks[0].transition, { mode: "bar", crossfadeSeconds: 8, keepStems: ["drums"], performance });
  assert.equal(updated.tracks[0].playbackPreference, "source");
  assert.equal(updated.tracks[0].playback?.kind, "source");

  const reread = await sessions.getSession(OWNER, created.id);
  assert.deepEqual(reread.tracks[0].stemMix, { vocals: 0, drums: 1.4, bass: 0.8 }, "mix survives a fresh read");
  assert.deepEqual(reread.tracks[0].transition, { mode: "bar", crossfadeSeconds: 8, keepStems: ["drums"], performance });
  assert.equal(reread.tracks[0].playbackPreference, "source", "playback choice survives a fresh session read");

  const selectedStems = await sessions.updateSessionTrack(OWNER, created.id, detail.tracks[0].id, {
    playbackPreference: "stems",
  });
  assert.equal(selectedStems.tracks[0].playbackPreference, "stems");
  assert.equal(selectedStems.tracks[0].playback?.kind, "stems");
  assert.deepEqual(
    selectedStems.tracks[0].playback?.assetIds,
    detail.tracks[0].stems.map((stem) => stem.id),
    "a saved stems choice resolves to the real available stem assets",
  );
  const reopened = await sessions.getSession(OWNER, created.id);
  assert.equal(reopened.tracks[0].playbackPreference, "stems");
  assert.equal(reopened.tracks[0].playback?.kind, "stems", "fresh session reads restore the selected playback mode");
  const withDuplicate = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const upcomingId = withDuplicate.tracks[1].id;
  await sessions.updateSessionTrack(OWNER, created.id, upcomingId, { playbackPreference: "source" });
  const prepared = await sessions.getSession(OWNER, created.id);
  assert.equal(prepared.tracks[0].playbackPreference, "stems", "preparing a duplicate song must not change the other session entry");
  assert.equal(prepared.tracks[1].playbackPreference, "source", "upcoming entries can be prepared before loading a deck");
  assert.equal(prepared.currentSessionTrackId, reopened.currentSessionTrackId, "preparation must not move the session play pointer");
  assert.equal(prepared.positionSeconds, reopened.positionSeconds, "preparation must not seek the session");
  await assert.rejects(
    () => sessions.updateSessionTrack(OWNER, created.id, detail.tracks[0].id, { playbackPreference: "invalid" }),
    /playback preference is invalid/i,
    "invalid playback preferences are refused",
  );

  await assert.rejects(
    () => sessions.updateSessionTrack(OWNER, created.id, detail.tracks[0].id, { transition: { mode: "warp", crossfadeSeconds: 1 } }),
    /invalid/i,
    "invalid transition configs are refused",
  );
  await assert.rejects(
    () => sessions.updateSessionTrack(OWNER, created.id, detail.tracks[0].id, {
      transition: {
        mode: "manual",
        crossfadeSeconds: 4,
        performance: { ...performance, recall: { vocals: 4 } },
      },
    }),
    /invalid/i,
    "invalid performance recall is refused",
  );
  await sessions.deleteSession(OWNER, created.id);
});

test("session: concurrent per-stem patches from separate tabs preserve both edits", async () => {
  const created = await sessions.createSession(OWNER, "Parallel stem mix edits");
  const detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const sessionTrackId = detail.tracks[0].id;

  await Promise.all([
    sessions.updateSessionTrack(OWNER, created.id, sessionTrackId, {
      stemMixPatch: { vocals: 0.37 },
    }),
    sessions.updateSessionTrack(OWNER, created.id, sessionTrackId, {
      stemMixPatch: { drums: 0 },
    }),
  ]);

  const reread = await sessions.getSession(OWNER, created.id);
  assert.deepEqual(
    reread.tracks[0].stemMix,
    { vocals: 0.37, drums: 0 },
    "a concurrent mute patch does not discard the other tab's fader update",
  );
  await sessions.deleteSession(OWNER, created.id);
});

test("session: restore state persists and round-trips; foreign session tracks never persist", async () => {
  const created = await sessions.createSession(OWNER, "Restore point");
  const withA = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const sessionTrackId = withA.tracks[0].id;

  const saved = await sessions.saveSessionState(OWNER, created.id, sessionTrackId, 73.5);
  assert.equal(saved.currentSessionTrackId, sessionTrackId);
  assert.equal(saved.positionSeconds, 73.5);

  const reread = await sessions.getSession(OWNER, created.id);
  assert.equal(reread.currentSessionTrackId, sessionTrackId);
  assert.equal(reread.positionSeconds, 73.5);

  const guarded = await sessions.saveSessionState(OWNER, created.id, "33333333-3333-4333-8333-333333333333", 5);
  assert.equal(guarded.currentSessionTrackId, null, "a session-track id from another session is dropped");
  await sessions.deleteSession(OWNER, created.id);
});

test("session: key mode and track shifts survive reload but stale identities are cleared", async () => {
  const created = await sessions.createSession(OWNER, "Saved key match");
  await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const withB = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });
  const [entryA, entryB] = withB.tracks;

  const saved = await sessions.saveSessionState(OWNER, created.id, entryA.id, 73.5, {
    mode: "match",
    shifts: {
      [entryA.id]: { trackId: trackA.id, semitones: 0 },
      [entryB.id]: { trackId: trackB.id, semitones: -3 },
      ["33333333-3333-4333-8333-333333333333"]: { trackId: trackB.id, semitones: 6 },
    },
  });
  assert.equal(saved.keyMatchMode, "match");
  assert.deepEqual(saved.keyShifts, {
    [entryA.id]: { trackId: trackA.id, semitones: 0 },
    [entryB.id]: { trackId: trackB.id, semitones: -3 },
  }, "foreign session-entry shifts cannot be saved");
  assert.equal(saved.currentSessionTrackId, entryA.id);
  assert.equal(saved.positionSeconds, 73.5);

  const reloaded = await sessions.getSession(OWNER, created.id);
  assert.equal(reloaded.keyMatchMode, "match");
  assert.deepEqual(reloaded.keyShifts, saved.keyShifts);
  assert.equal(reloaded.currentSessionTrackId, entryA.id, "saving key settings never changes the current entry");
  assert.equal(reloaded.positionSeconds, 73.5, "saving key settings never seeks the playhead");

  // Simulate a session entry being rebound to another library track. Its old
  // correction must not return if the entry is later loaded or saved again.
  await db.db.update(schema.listenSessionTracks)
    .set({ trackId: trackA.id })
    .where(eq(schema.listenSessionTracks.id, entryB.id));
  const replaced = await sessions.getSession(OWNER, created.id);
  assert.deepEqual(replaced.keyShifts, {
    [entryA.id]: { trackId: trackA.id, semitones: 0 },
  }, "the shift for a replaced source identity is dropped");
  const [persistedSession] = await db.db.select().from(schema.listenSessions)
    .where(eq(schema.listenSessions.id, created.id)).limit(1);
  assert.equal(persistedSession.keyShifts, JSON.stringify(replaced.keyShifts),
    "stale shift data is physically pruned from the saved session");

  const removed = await sessions.removeSessionTrack(OWNER, created.id, entryA.id);
  assert.deepEqual(removed.keyShifts, {}, "removing a session entry clears its shift");
  assert.equal(removed.currentSessionTrackId, null);
  assert.equal(removed.positionSeconds, 0);
  await sessions.deleteSession(OWNER, created.id);
});

test("session: a missing original can be restored without changing stems or session state", async () => {
  const sourceId = sourceIdByTrackId.get(trackA.id)!;
  const [originalSource] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, sourceId)).limit(1);
  const [originalTrack] = await db.db.select().from(schema.tracks)
    .where(eq(schema.tracks.id, trackA.id)).limit(1);
  const [originalAcquisition] = await db.db.select().from(schema.sourceAcquisitions)
    .where(eq(schema.sourceAcquisitions.sourceAssetId, sourceId)).limit(1);
  const [originalAnalysis] = await db.db.select().from(schema.sourceAnalyses)
    .where(eq(schema.sourceAnalyses.sourceAssetId, sourceId)).limit(1);
  assert.ok(originalSource && originalTrack && originalAcquisition && originalAnalysis);
  assert.equal(originalAnalysis.sourceChecksumSha256, originalSource.checksumSha256);
  const originalStems = await db.db.select().from(schema.stemAssets)
    .where(eq(schema.stemAssets.sourceAssetId, sourceId));
  assert.ok(originalStems.length > 0);
  const originalStemIds = originalStems.map((stem) => stem.id).sort();
  const created = await sessions.createSession(OWNER, "Restore original");
  const withTrack = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const sessionTrackId = withTrack.tracks[0].id;
  const selected = await sessions.updateSessionTrack(OWNER, created.id, sessionTrackId, {
    playbackPreference: "stems",
    stemMix: { vocals: 0.42, drums: 0.78 },
    transition: { mode: "bar", crossfadeSeconds: 6, keepStems: ["vocals"] },
  });
  await sessions.saveSessionState(OWNER, created.id, sessionTrackId, 37.5);
  const oldWaveformKey = `test/restore-waveform-${randomUUID()}.json`;
  const [oldWaveformJob] = await db.db.insert(schema.waveformJobs).values({
    projectId: originalSource.projectId,
    sourceAssetId: sourceId,
    status: "complete",
    stage: "complete",
    idempotencyKey: `waveform:restore-existing:${sourceId}`,
  }).returning();
  await getStorage().putBuffer(oldWaveformKey, JSON.stringify({ old: true }));
  await db.db.insert(schema.waveformAssets).values({
    projectId: originalSource.projectId,
    sourceAssetId: sourceId,
    waveformJobId: oldWaveformJob.id,
    storageKey: oldWaveformKey,
    checksumSha256: "old-waveform-checksum",
    metadata: JSON.stringify({ format: "waveyard-peaks-v1" }),
  });
  const replacementPath = path.join(root!, "replacement-original.wav");
  writeWav(replacementPath, 2, 880);
  try {
    await getStorage().delete(originalSource.storageKey);
    const missing = await sessions.getSession(OWNER, created.id);
    assert.equal(missing.tracks[0].sourceAssetId, null, "a missing private file is not presented as an available original");
    assert.equal(missing.tracks[0].playback?.kind, "stems");
    assert.deepEqual(missing.tracks[0].stems.map(({ id }) => id).sort(), originalStemIds);

    const restored = await sessions.restoreSessionTrackOriginalAudio(OWNER, created.id, sessionTrackId, {
      filePath: replacementPath,
      filename: "Authorized replacement.wav",
      mimeType: "audio/wav",
    });
    const entry = restored.tracks[0];
    assert.equal(entry.sourceAssetId, sourceId, "the track keeps its original source identity");
    assert.deepEqual(entry.stems.map(({ id }) => id).sort(), originalStemIds, "the separated stems remain attached");
    assert.equal(entry.playback?.kind, "stems", "restoring a source does not change the chosen session playback mode");
    assert.deepEqual(entry.stemMix, selected.tracks[0].stemMix);
    assert.deepEqual(entry.transition, selected.tracks[0].transition);
    assert.equal(restored.currentSessionTrackId, sessionTrackId);
    assert.equal(restored.positionSeconds, 37.5, "the session cue survives the original restore");
    const [updatedSource] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, sourceId)).limit(1);
    assert.equal(await getStorage().exists(updatedSource.storageKey), true);
    assert.notEqual(updatedSource.checksumSha256, originalSource.checksumSha256);
    const [updatedAnalysis] = await db.db.select().from(schema.sourceAnalyses)
      .where(eq(schema.sourceAnalyses.sourceAssetId, sourceId)).limit(1);
    assert.equal(updatedAnalysis.sourceChecksumSha256, updatedSource.checksumSha256);
    assert.ok(["queued", "preparing", "processing", "complete", "failed"].includes(updatedAnalysis.status));
    if (updatedAnalysis.status !== "complete") {
      assert.equal(updatedAnalysis.bpm, null);
      assert.equal(updatedAnalysis.musicalKey, null);
      assert.equal(updatedAnalysis.beatGrid, null);
    }
    assert.deepEqual(await sessions.sessionTrackAnalysis(OWNER, trackA.id), {
      bpm: null,
      bpmConfidence: null,
      beatConfidence: null,
      downbeatConfidence: null,
      keyConfidence: null,
      musicalKey: null,
      beatGridMs: null,
      downbeatGridMs: null,
      sections: null,
      vocalActivityStartsMs: null,
      vocalActivityIntervals: null,
      voicedPhraseStartsMs: null,
      voicedPhraseIntervals: null,
      isolatedDrumTempo: null,
      isolatedDrumTempoStatus: "unavailable",
    });
    const updatedTrack = await service.getTrack(OWNER, trackA.id);
    assert.equal(updatedTrack?.analysis?.bpm, null);
    assert.equal(updatedTrack?.analysis?.musicalKey, null);
    const oldWaveformAssets = await db.db.select().from(schema.waveformAssets)
      .where(eq(schema.waveformAssets.sourceAssetId, sourceId));
    assert.equal(oldWaveformAssets.some((asset) => asset.storageKey === oldWaveformKey), false);
    assert.equal(await getStorage().exists(oldWaveformKey), false);
    const sourceWaveformJobs = await db.db.select().from(schema.waveformJobs)
      .where(eq(schema.waveformJobs.sourceAssetId, sourceId));
    assert.ok(sourceWaveformJobs.some((job) =>
      job.idempotencyKey.startsWith(`waveform:source:${sourceId}:restore:${updatedSource.checksumSha256}:`),
    ), "replacement bytes receive a distinct waveform job without creating new stems");
  } finally {
    await sessions.deleteSession(OWNER, created.id);
    const [updatedSource] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, sourceId)).limit(1);
    await getStorage().delete(updatedSource.storageKey);
    await getStorage().putFile(originalSource.storageKey, path.join(root!, "aphex.wav"), "audio/wav");
    await db.db.update(schema.sourceAssets).set({
      originalFilename: originalSource.originalFilename,
      mimeType: originalSource.mimeType,
      storageKey: originalSource.storageKey,
      checksumSha256: originalSource.checksumSha256,
      durationSeconds: originalSource.durationSeconds,
      sampleRate: originalSource.sampleRate,
      channels: originalSource.channels,
      codec: originalSource.codec,
      bitrate: originalSource.bitrate,
      fileSizeBytes: originalSource.fileSizeBytes,
    }).where(eq(schema.sourceAssets.id, sourceId));
    await db.db.update(schema.tracks).set({
      sourceChecksumSha256: originalTrack.sourceChecksumSha256,
    }).where(eq(schema.tracks.id, trackA.id));
    await db.db.update(schema.sourceAcquisitions).set({
      method: originalAcquisition.method,
      sourceUrl: originalAcquisition.sourceUrl,
      title: originalAcquisition.title,
      artist: originalAcquisition.artist,
      resolver: originalAcquisition.resolver,
      metadata: originalAcquisition.metadata,
    }).where(eq(schema.sourceAcquisitions.id, originalAcquisition.id));
    await db.db.update(schema.sourceAnalyses).set({
      status: originalAnalysis.status,
      stage: originalAnalysis.stage,
      attempts: originalAnalysis.attempts,
      idempotencyKey: originalAnalysis.idempotencyKey,
      analysisEngine: originalAnalysis.analysisEngine,
      analysisEngineVersion: originalAnalysis.analysisEngineVersion,
      sourceChecksumSha256: originalAnalysis.sourceChecksumSha256,
      bpm: originalAnalysis.bpm,
      bpmConfidence: originalAnalysis.bpmConfidence,
      musicalKey: originalAnalysis.musicalKey,
      keyConfidence: originalAnalysis.keyConfidence,
      beatGrid: originalAnalysis.beatGrid,
      beatConfidence: originalAnalysis.beatConfidence,
      analysisError: originalAnalysis.analysisError,
      errorCode: originalAnalysis.errorCode,
      startedAt: originalAnalysis.startedAt,
      analyzedAt: originalAnalysis.analyzedAt,
      completedAt: originalAnalysis.completedAt,
      updatedAt: originalAnalysis.updatedAt,
    }).where(eq(schema.sourceAnalyses.id, originalAnalysis.id));
    await getStorage().delete(oldWaveformKey).catch(() => undefined);
    await db.db.delete(schema.waveformJobs).where(eq(schema.waveformJobs.id, oldWaveformJob.id));
    const restoredWaveformJobs = await db.db.select().from(schema.waveformJobs)
      .where(eq(schema.waveformJobs.sourceAssetId, sourceId));
    for (const job of restoredWaveformJobs.filter((row) => row.idempotencyKey.startsWith(`waveform:source:${sourceId}:restore:`))) {
      const assets = await db.db.select().from(schema.waveformAssets)
        .where(eq(schema.waveformAssets.waveformJobId, job.id));
      for (const asset of assets) await getStorage().delete(asset.storageKey).catch(() => undefined);
      await db.db.delete(schema.waveformJobs).where(eq(schema.waveformJobs.id, job.id));
    }
  }
});

test("session stem swaps: distinct donors round-trip into Studio; impossible swaps refused honestly", async (t) => {
  let createdSessionId: string | null = null;
  let createdRemixSessionId: string | null = null;
  let alternateDrumStemId: string | null = null;
  let alternateProcessingJobId: string | null = null;
  t.after(async () => {
    if (createdSessionId !== null) await sessions.deleteSession(OWNER, createdSessionId).catch(() => undefined);
    if (createdRemixSessionId !== null) {
      const [remix] = await db.db.select({ projectId: schema.remixSessions.projectId })
        .from(schema.remixSessions).where(eq(schema.remixSessions.id, createdRemixSessionId)).limit(1);
      await db.db.delete(schema.remixSessions).where(eq(schema.remixSessions.id, createdRemixSessionId));
      if (remix) await db.db.delete(schema.projects).where(eq(schema.projects.id, remix.projectId));
    }
    if (alternateDrumStemId !== null) {
      await db.db.delete(schema.stemAssets).where(eq(schema.stemAssets.id, alternateDrumStemId));
    }
    if (alternateProcessingJobId !== null) {
      await db.db.delete(schema.processingJobs).where(eq(schema.processingJobs.id, alternateProcessingJobId));
    }
  });
  // Give track B two real stem types so both can be replaced independently.
  const sourceB = sourceIdByTrackId.get(trackB.id)!;
  const [jobB] = await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId, sourceB)).limit(1);
  for (const stemType of ["drums", "vocals"]) {
    const storageKey = `test/b-${stemType}.wav`;
    await getStorage().putFile(storageKey, path.join(root!, "aphex.wav"), "audio/wav");
    await db.db.insert(schema.stemAssets).values({
      projectId: trackB.studioProjectId,
      sourceAssetId: sourceB,
      separationJobId: jobB.id,
      stemType,
      engine: "demucs",
      model: "htdemucs",
      modelVersion: "test",
      storageKey,
      checksumSha256: `checksum-b-${stemType}`,
      durationSeconds: 2,
      sampleRate: 44100,
      channels: 1,
      codec: "wav",
      format: "wav",
      fileSizeBytes: 100,
    });
  }
  // A second exact asset on the same donor track proves that replacement
  // lineage follows the audible stem identity, not merely a track-level label.
  const sourceA = sourceIdByTrackId.get(trackA.id)!;
  const [jobA] = await db.db.select().from(schema.processingJobs)
    .where(eq(schema.processingJobs.sourceAssetId, sourceA)).limit(1);
  const [alternateJob] = await db.db.insert(schema.processingJobs).values({
    projectId: trackA.studioProjectId,
    sourceAssetId: sourceA,
    type: jobA.type,
    status: "complete",
    priority: jobA.priority,
    attempts: jobA.attempts,
    stage: "complete",
    idempotencyKey: `test:alternate-drum:${randomUUID()}`,
    model: jobA.model,
    requestedDevice: jobA.requestedDevice,
    resolvedDevice: jobA.resolvedDevice,
    metadata: "{}",
    completedAt: new Date(),
  }).returning({ id: schema.processingJobs.id });
  alternateProcessingJobId = alternateJob.id;
  const alternateDrumStorageKey = `test/a-drums-alternate-${randomUUID()}.wav`;
  await getStorage().putFile(alternateDrumStorageKey, path.join(root!, "aphex.wav"), "audio/wav");
  const [alternateDrumStem] = await db.db.insert(schema.stemAssets).values({
    projectId: trackA.studioProjectId,
    sourceAssetId: sourceA,
    separationJobId: alternateJob.id,
    stemType: "drums",
    engine: "demucs",
    model: "htdemucs",
    modelVersion: "test-alternate",
    storageKey: alternateDrumStorageKey,
    checksumSha256: `checksum-a-drums-alternate-${randomUUID()}`,
    durationSeconds: 2,
    sampleRate: 44100,
    channels: 1,
    codec: "wav",
    format: "wav",
    fileSizeBytes: 100,
  }).returning({ id: schema.stemAssets.id });
  alternateDrumStemId = alternateDrumStem.id;
  const originalDonorDrum = (await service.getTrack(OWNER, trackA.id))!.stems
    .find((stem) => stem.stemType === "drums" && stem.id !== alternateDrumStem.id)!;

  const created = await sessions.createSession(OWNER, "Swap set");
  createdSessionId = created.id;
  const detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });
  const sessionTrackB = detail.tracks[0].id;

  const swapped = await sessions.recordStemSwap({
    ownerId: OWNER,
    sessionId: created.id,
    sessionTrackId: sessionTrackB,
    stemType: "drums",
    toTrackId: trackA.id, // A has real drums (inserted earlier)
    toStemAssetId: originalDonorDrum.id,
    atSeconds: 12.5,
  });
  assert.equal(swapped.swaps.length, 1);
  const swap = swapped.swaps[0];
  assert.deepEqual(
    {
      id: swap.id,
      sessionTrackId: swap.sessionTrackId,
      stemType: swap.stemType,
      fromTrackId: swap.fromTrackId,
      toTrackId: swap.toTrackId,
      atSeconds: swap.atSeconds,
    },
    { id: swap.id, sessionTrackId: sessionTrackB, stemType: "drums", fromTrackId: trackB.id, toTrackId: trackA.id, atSeconds: 12.5 },
    "provenance: source track, donor track, stem type, session context",
  );
  assert.equal(
    swap.fromStemAssetId,
    detail.tracks[0].stems.find((stem) => stem.stemType === "drums")?.id,
    "the original stem asset is pinned",
  );
  assert.equal(swap.grooveAnchorTrackId, trackB.id,
    "the first live replacement compares against the current original layer");
  assert.equal(swap.grooveAnchorStemAssetId, swap.fromStemAssetId);
  assert.equal(swap.donorTrack?.id, trackA.id, "restored swap includes the donor track");
  assert.ok(swap.donorTrack?.stems.some((stem) => stem.stemType === "drums"), "restored donor includes the real replacement stem");
  assert.equal(
    swap.toStemAssetId,
    originalDonorDrum.id,
    "the exact donor stem asset is pinned",
  );
  const swappedWithVocals = await sessions.recordStemSwap({
    ownerId: OWNER,
    sessionId: created.id,
    sessionTrackId: sessionTrackB,
    stemType: "vocals",
    toTrackId: trackA.id,
    atSeconds: 1,
    donorEntryOffsetMs: 1_000,
  });
  assert.equal(swappedWithVocals.swaps.length, 2, "distinct stem swaps stay active together");
  const drumSwap = swappedWithVocals.swaps.find((entry) => entry.stemType === "drums");
  const vocalSwap = swappedWithVocals.swaps.find((entry) => entry.stemType === "vocals");
  assert.ok(drumSwap && vocalSwap);
  assert.equal(drumSwap.toTrackId, trackA.id);
  assert.equal(vocalSwap.toTrackId, trackA.id);
  assert.equal(vocalSwap.donorEntryOffsetMs, 1_000, "the chosen donor vocal entry survives the persisted session response");
  assert.notEqual(drumSwap.toStemAssetId, vocalSwap.toStemAssetId,
    "different stem types pin different assets even when they share a donor track");

  const swapHandoff = await sessions.sendSessionToStudio(OWNER, created.id, [sessionTrackB], [
    { sessionTrackId: sessionTrackB, stemMix: { drums: 0.37, vocals: 0.72 } },
  ]);
  createdRemixSessionId = swapHandoff.remixSessionId;
  assert.equal(swapHandoff.preservedSwapCount, 2, "both saved live swaps are reported as carried into Studio");
  const swappedStudioTracks = await db.db.select().from(schema.remixTracks)
    .where(eq(schema.remixTracks.remixSessionId, swapHandoff.remixSessionId));
  assert.equal(swappedStudioTracks.length, 3, "Studio retains the original pre-cue vocal plus both donor stem lanes");
  for (const [stemType, donorSwap] of [["drums", drumSwap], ["vocals", vocalSwap]] as const) {
    const studioTrack = swappedStudioTracks.find((entry) => entry.stemAssetId === donorSwap.toStemAssetId);
    assert.ok(studioTrack, `Studio binds the exact ${stemType} donor audio asset`);
    assert.equal(studioTrack.volume, stemType === "drums" ? 0.37 : 0.72,
      `the latest ${stemType} fader value is carried into Studio`);
    assert.match(studioTrack.name, new RegExp(trackA.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      `the ${stemType} lane identifies the live-swap donor`);
  }
  const vocalStudioTrack = swappedStudioTracks.find((entry) => entry.stemAssetId === vocalSwap.toStemAssetId)!;
  const [vocalStudioClip] = await db.db.select().from(schema.remixClips)
    .where(eq(schema.remixClips.remixTrackId, vocalStudioTrack.id));
  assert.equal(vocalStudioClip.timelineStartMs, 1_000,
    "the donor vocal begins at the saved player time rather than the arrangement start");
  assert.equal(vocalStudioClip.sourceOffsetMs, 1_000,
    "the explicitly chosen donor vocal cue survives the Studio handoff as the exact source offset");
  const originalVocalStemId = detail.tracks[0]!.stems.find((stem) => stem.stemType === "vocals")!.id;
  const originalVocalStudioTrack = swappedStudioTracks.find((entry) => entry.stemAssetId === originalVocalStemId);
  assert.ok(originalVocalStudioTrack, "the original vocal remains available before its replacement cue");
  const [originalVocalStudioClip] = await db.db.select().from(schema.remixClips)
    .where(eq(schema.remixClips.remixTrackId, originalVocalStudioTrack!.id));
  assert.equal(originalVocalStudioClip.durationMs, 1_000);

  // Refusal: B has no real "other" layer to replace.
  await assert.rejects(
    () => sessions.recordStemSwap({ ownerId: OWNER, sessionId: created.id, sessionTrackId: sessionTrackB, stemType: "other", toTrackId: trackA.id, atSeconds: 1 }),
    (error: Error) => error instanceof sessions.StemSwapRefusedError && /current track has no real/i.test(error.message),
  );
  await assert.rejects(
    () => sessions.recordStemSwap({
      ownerId: OWNER,
      sessionId: created.id,
      sessionTrackId: sessionTrackB,
      stemType: "drums",
      toTrackId: trackA.id,
      atSeconds: 1,
      donorEntryOffsetMs: 500,
    }),
    (error: Error) => error instanceof sessions.StemSwapRefusedError && /only be set for a vocal swap/i.test(error.message),
  );
  await assert.rejects(
    () => sessions.recordStemSwap({
      ownerId: OWNER,
      sessionId: created.id,
      sessionTrackId: sessionTrackB,
      stemType: "vocals",
      toTrackId: trackA.id,
      atSeconds: 1,
      donorEntryOffsetMs: Math.round(trackA.durationSeconds * 1000),
    }),
    (error: Error) => error instanceof sessions.StemSwapRefusedError && /outside the donor track/i.test(error.message),
  );
  const replaced = await sessions.recordStemSwap({
    ownerId: OWNER, sessionId: created.id, sessionTrackId: sessionTrackB,
    stemType: "drums", toTrackId: trackA.id, toStemAssetId: alternateDrumStem.id, atSeconds: 18,
  });
  assert.equal(replaced.swaps.length, 2, "one active donor per stem after repeated live selections");
  assert.equal(replaced.swaps.find((entry) => entry.stemType === "drums")?.atSeconds, 18);
  const previousDrums = replaced.swaps.find((entry) => entry.stemType === "drums")!;
  assert.equal(previousDrums.fromTrackId, trackB.id,
    "the original restore baseline remains distinct from the live comparison anchor");
  assert.equal(previousDrums.grooveAnchorTrackId, trackA.id,
    "a later replacement is evaluated against the currently audible donor, not stale original audio");
  assert.equal(previousDrums.toStemAssetId, alternateDrumStem.id,
    "the replacement pins the newly selected exact donor asset");
  assert.equal(previousDrums.grooveAnchorStemAssetId, originalDonorDrum.id,
    "the comparison anchor is the exact previously audible donor stem");
  const failedReplacement = await sessions.recordStemSwap({
    ownerId: OWNER, sessionId: created.id, sessionTrackId: sessionTrackB,
    stemType: "drums", toTrackId: trackB.id, atSeconds: 19,
  });
  const failedSwapId = failedReplacement.swaps.find((entry) => entry.stemType === "drums")!.id;
  const rollback = {
    ownerId: OWNER, sessionId: created.id, sessionTrackId: sessionTrackB,
    stemType: "drums", toTrackId: previousDrums.toTrackId,
    toStemAssetId: previousDrums.toStemAssetId, atSeconds: previousDrums.atSeconds,
    expectedSwapId: failedSwapId,
    grooveAnchorTrackId: previousDrums.grooveAnchorTrackId,
    grooveAnchorStemAssetId: previousDrums.grooveAnchorStemAssetId,
  };
  const recovered = await sessions.recordStemSwap(rollback);
  const recoveredDrums = recovered.swaps.find((entry) => entry.stemType === "drums")!;
  assert.equal(recoveredDrums.toTrackId, previousDrums.toTrackId, "restore the audible donor, not the original stem");
  assert.equal(recoveredDrums.toStemAssetId, previousDrums.toStemAssetId, "restore its exact saved audio asset");
  assert.equal(recoveredDrums.atSeconds, previousDrums.atSeconds);
  assert.equal(recoveredDrums.grooveAnchorTrackId, previousDrums.grooveAnchorTrackId,
    "a guarded failed-swap recovery restores the previous audible comparison context");
  assert.equal(recoveredDrums.grooveAnchorStemAssetId, previousDrums.grooveAnchorStemAssetId);
  assert.deepEqual(recovered.swaps.find((entry) => entry.stemType === "vocals"),
    replaced.swaps.find((entry) => entry.stemType === "vocals"), "restoration leaves the other donor unchanged");
  const repeated = await sessions.recordStemSwap(rollback);
  assert.equal(repeated.swaps.find((entry) => entry.stemType === "drums")!.id, recoveredDrums.id,
    "repeating a recovery after a lost response is idempotent");
  const newSelection = await sessions.recordStemSwap({
    ownerId: OWNER, sessionId: created.id, sessionTrackId: sessionTrackB,
    stemType: "drums", toTrackId: trackB.id, atSeconds: 21,
  });
  const newerDrums = newSelection.swaps.find((entry) => entry.stemType === "drums")!;
  const staleRestore = await sessions.recordStemSwap(rollback);
  assert.equal(staleRestore.swaps.find((entry) => entry.stemType === "drums")!.id, newerDrums.id,
    "a late failed-B restore cannot overwrite a newer selection");
  const staleCancel = await sessions.removeStemSwap(OWNER, created.id, recoveredDrums.id);
  assert.equal(staleCancel.swaps.find((entry) => entry.stemType === "drums")!.id, newerDrums.id,
    "an old cancellation cannot delete a newer donor");
  await assert.rejects(() => sessions.recordStemSwap({ ...rollback, expectedSwapId: newerDrums.id, toStemAssetId: randomUUID() }),
    /exact audio/i, "an unavailable prior asset cannot silently resolve to different audio");
  const restored = await sessions.removeStemSwap(
    OWNER,
    created.id,
    newerDrums.id,
  );
  assert.deepEqual(restored.swaps.map((entry) => entry.stemType), ["vocals"],
    "removing one swap leaves the other stem's donor choice intact");
  await db.db.insert(schema.listenSessionSwaps).values({
    sessionId: created.id,
    sessionTrackId: sessionTrackB,
    stemType: "drums",
    fromTrackId: trackB.id,
    toTrackId: trackA.id,
    atSeconds: 20,
  });
  await assert.rejects(
    () => sessions.sendSessionToStudio(OWNER, created.id, [sessionTrackB]),
    /reapply that live swap/i,
    "legacy swap rows are not guessed from today's donor track contents",
  );
  await sessions.deleteSession(OWNER, created.id);
});

test("Studio handoff persists a confident drum tempo master and complete-bed vocal key correction", async () => {
  const sourceFor = (trackId: string) => sourceIdByTrackId.get(trackId)!;
  const addSourceAnalysis = async (trackId: string, values: {
    bpm: number; bpmConfidence: number; beatConfidence: number;
    musicalKey: string; keyConfidence: number;
  }) => {
    const sourceAssetId = sourceFor(trackId);
    const [source] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, sourceAssetId)).limit(1);
    assert.ok(source);
    const existing = await db.db.select().from(schema.sourceAnalyses)
      .where(eq(schema.sourceAnalyses.sourceAssetId, sourceAssetId)).limit(1);
    const fields = {
      projectId: trackId === trackA.id ? trackA.studioProjectId : trackB.studioProjectId,
      status: "complete",
      stage: "complete",
      analysisEngine: "arena-js-dsp",
      analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: source.checksumSha256,
      idempotencyKey: `session-studio-transform:${sourceAssetId}`,
      bpm: values.bpm,
      bpmConfidence: values.bpmConfidence,
      beatConfidence: values.beatConfidence,
      musicalKey: values.musicalKey,
      keyConfidence: values.keyConfidence,
      beatGrid: JSON.stringify([0, 500, 1_000, 1_500, 2_000]),
    };
    if (existing[0]) {
      await db.db.update(schema.sourceAnalyses).set(fields)
        .where(eq(schema.sourceAnalyses.id, existing[0].id));
    } else {
      await db.db.insert(schema.sourceAnalyses).values({ sourceAssetId, ...fields });
    }
  };
  await addSourceAnalysis(trackA.id, {
    bpm: 120, bpmConfidence: 0.9, beatConfidence: 0.9,
    musicalKey: "C minor", keyConfidence: 0.9,
  });
  await addSourceAnalysis(trackB.id, {
    bpm: 110, bpmConfidence: 0.9, beatConfidence: 0.9,
    musicalKey: "A major", keyConfidence: 0.9,
  });

  const sourceB = sourceFor(trackB.id);
  const [jobB] = await db.db.select().from(schema.processingJobs)
    .where(eq(schema.processingJobs.sourceAssetId, sourceB)).limit(1);
  assert.ok(jobB);
  for (const stemType of ["bass", "other"]) {
    const storageKey = `test/b-transform-${stemType}.wav`;
    await getStorage().putFile(storageKey, path.join(root!, "aphex.wav"), "audio/wav");
    await db.db.insert(schema.stemAssets).values({
      projectId: trackB.studioProjectId,
      sourceAssetId: sourceB,
      separationJobId: jobB.id,
      stemType,
      engine: "demucs",
      model: "htdemucs",
      modelVersion: "test",
      storageKey,
      checksumSha256: `checksum-b-transform-${stemType}`,
      durationSeconds: 2,
      sampleRate: 44100,
      channels: 1,
      codec: "wav",
      format: "wav",
      fileSizeBytes: 100,
    });
  }

  const session = await sessions.createSession(OWNER, "Persisted musical transforms");
  const detail = await sessions.addTrackToSession({
    ownerId: OWNER, sessionId: session.id, trackId: trackB.id,
  });
  const sessionTrackId = detail.tracks[0]!.id;
  await sessions.saveSessionState(OWNER, session.id, sessionTrackId, 0, { mode: "match", shifts: {} });
  for (const stemType of ["drums", "bass", "other"]) {
    await sessions.recordStemSwap({
      ownerId: OWNER,
      sessionId: session.id,
      sessionTrackId,
      stemType,
      toTrackId: trackA.id,
      atSeconds: 0,
    });
  }
  const handoff = await sessions.sendSessionToStudio(OWNER, session.id, [sessionTrackId], [
    { sessionTrackId, stemMix: { drums: 0.01, bass: 0.01, other: 0.01, vocals: 1 } },
  ]);
  assert.equal(handoff.appliedTransforms?.tempoBpm, 120);
  assert.equal(handoff.appliedTransforms?.tempoReference, trackA.title);
  assert.equal(handoff.appliedTransforms?.key, "C minor");
  assert.equal(handoff.appliedTransforms?.keyReference, trackA.title);
  assert.equal(handoff.appliedTransforms?.tempoSyncedClipCount, 1,
    "only the confident 110-BPM vocal needs adapting to the 120-BPM drum master");
  assert.equal(handoff.appliedTransforms?.keySyncedClipCount, 1,
    "only the confident vocal is pitch-corrected against the complete bed");

  const [savedRemix] = await db.db.select().from(schema.remixSessions)
    .where(eq(schema.remixSessions.id, handoff.remixSessionId)).limit(1);
  assert.equal(savedRemix.tempoBpm, 120, "the chosen tempo authority is persisted on the Studio session");
  assert.equal(savedRemix.targetKey, "C minor", "the complete instrumental-bed key is persisted as the target");
  const savedTracks = await db.db.select({
    remixTrackId: schema.remixTracks.id,
    sortOrder: schema.remixTracks.sortOrder,
    volume: schema.remixTracks.volume,
    pan: schema.remixTracks.pan,
    muted: schema.remixTracks.muted,
    solo: schema.remixTracks.solo,
    stemAssetId: schema.remixTracks.stemAssetId,
    stemType: schema.stemAssets.stemType,
    clipId: schema.remixClips.id,
    timelineStartMs: schema.remixClips.timelineStartMs,
    fadeInMs: schema.remixClips.fadeInMs,
    fadeOutMs: schema.remixClips.fadeOutMs,
    gain: schema.remixClips.gain,
    beatSnapEnabled: schema.remixClips.beatSnapEnabled,
    tempoSyncEnabled: schema.remixClips.tempoSyncEnabled,
    keySyncEnabled: schema.remixClips.keySyncEnabled,
    sourceOffsetMs: schema.remixClips.sourceOffsetMs,
    durationMs: schema.remixClips.durationMs,
  }).from(schema.remixTracks)
    .innerJoin(schema.remixClips, eq(schema.remixClips.remixTrackId, schema.remixTracks.id))
    .innerJoin(schema.stemAssets, eq(schema.stemAssets.id, schema.remixTracks.stemAssetId))
    .where(eq(schema.remixTracks.remixSessionId, handoff.remixSessionId));
  const vocal = savedTracks.find((entry) => entry.stemType === "vocals");
  assert.ok(vocal);
  assert.equal(Math.max(...savedTracks.map((entry) => entry.durationMs)), 2_000,
    `the persisted arrangement retains the full-length bed clip: ${JSON.stringify(savedTracks.map(({ stemType, durationMs, volume }) => ({ stemType, durationMs, volume })))}`);
  assert.equal(vocal.tempoSyncEnabled, true);
  assert.equal(vocal.keySyncEnabled, true);
  assert.ok(Math.abs(vocal.durationMs * (120 / 110) - 2_000) <= 1,
    "the tempo-adjusted timeline consumes the complete vocal stem rather than cropping its tail");
  for (const stemType of ["drums", "bass", "other"]) {
    const bedStem = savedTracks.find((entry) => entry.stemType === stemType);
    assert.ok(bedStem);
    assert.equal(bedStem.tempoSyncEnabled, false, `${stemType} already belongs to the selected tempo master`);
    assert.equal(bedStem.keySyncEnabled, false, `${stemType} is never pitch-shifted by vocal key matching`);
  }

  const fixtureChecksum = await checksumFile(path.join(root!, "aphex.wav"));
  for (const trackId of [trackA.id, trackB.id]) {
    const [source] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, trackId)).limit(1);
    const stems = await db.db.select().from(schema.stemAssets)
      .where(eq(schema.stemAssets.sourceAssetId, source.sourceAssetId));
    for (const stem of stems) {
      await db.db.update(schema.stemAssets).set({
        checksumSha256: fixtureChecksum,
        fileSizeBytes: statSync(path.join(root!, "aphex.wav")).size,
      }).where(eq(schema.stemAssets.id, stem.id));
    }
  }
  const snapshot = {
    masterVolume: savedRemix.masterVolume,
    tempoBpm: savedRemix.tempoBpm,
    targetKey: savedRemix.targetKey,
    requiredBedTempoStemIds: [],
    tracks: savedTracks.map((entry) => ({
      id: entry.remixTrackId,
      stemAssetId: entry.stemAssetId,
      sortOrder: entry.sortOrder,
      volume: entry.volume,
      pan: entry.pan,
      muted: entry.muted,
      solo: entry.solo,
      clips: [{
        id: entry.clipId,
        stemAssetId: entry.stemAssetId,
        timelineStartMs: entry.timelineStartMs,
        durationMs: entry.durationMs,
        sourceOffsetMs: entry.sourceOffsetMs,
        gain: entry.gain,
        fadeInMs: entry.fadeInMs,
        fadeOutMs: entry.fadeOutMs,
        fadeShape: "linear",
        tempoSyncEnabled: entry.tempoSyncEnabled,
        keySyncEnabled: entry.keySyncEnabled,
        beatSnapEnabled: entry.beatSnapEnabled,
      }],
    })),
    automation: [],
  };
  const [version] = await db.db.insert(schema.remixVersions).values({
    remixSessionId: handoff.remixSessionId,
    createdById: OWNER,
    name: "Persisted live-swap transform proof",
    snapshot: JSON.stringify(snapshot),
  }).returning();
  const [exportJob] = await db.db.insert(schema.exportJobs).values({
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    requestedById: OWNER,
    idempotencyKey: `live-swap-transform-export:${randomUUID()}`,
    format: "wav",
    sampleRate: 44_100,
    channels: 2,
  }).returning();
  const { handleExportJob } = await import("../worker-local/export");
  await handleExportJob({
    exportJobId: exportJob.id,
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    format: "wav",
  });
  const [completedExport] = await db.db.select().from(schema.exportJobs)
    .where(eq(schema.exportJobs.id, exportJob.id));
  assert.equal(completedExport.status, "complete",
    completedExport.errorMessage ?? "the saved tempo/key transform is rendered by the actual export worker");
  const [exportAsset] = await db.db.select().from(schema.exportAssets)
    .where(eq(schema.exportAssets.exportJobId, exportJob.id));
  assert.ok(exportAsset);
  const exportPath = path.join(root!, "live-swap-transforms.wav");
  await getStorage().getToFile(exportAsset.storageKey, exportPath);
  assert.equal(await checksumFile(exportPath), exportAsset.checksumSha256);
  const exportMetadata = await probeAudio(exportPath);
  assert.equal(exportMetadata.sampleRate, 44_100);
  assert.equal(exportMetadata.channels, 2);
  assert.ok(Math.abs(exportMetadata.durationSeconds - 2) < 0.03,
    `the exported arrangement keeps its full bed length (${exportMetadata.durationSeconds}s)`);
  const shiftedVocalMagnitude = pcmWavToneMagnitude(exportPath, 220 * 2 ** (3 / 12), 350, 1_400, 0);
  const sourceVocalMagnitude = pcmWavToneMagnitude(exportPath, 220, 350, 1_400, 0);
  assert.ok(shiftedVocalMagnitude > sourceVocalMagnitude * 3,
    `exported vocal follows the persisted +3 semitone bed correction (${shiftedVocalMagnitude} vs ${sourceVocalMagnitude})`);
});

test("saved player vocal, bass, and staggered Instruments fits survive Studio handoff and exports", async () => {
  const routeOwner = (await import("../local-context")).LOCAL_OWNER_ID;
  const createdSourceProjectIds: string[] = [];
  let sessionId: string | null = null;
  let studioProjectId: string | null = null;
  let studioRemixSessionId: string | null = null;

  const seedTrack = async (
    name: string,
    sourcePath: string,
    stemFiles: Partial<Record<"vocals" | "drums" | "bass" | "other", string>>,
    bpm = 120,
  ) => {
    const { track } = await service.addTrackFromAudioFile({
      ownerId: routeOwner,
      filePath: sourcePath,
      filename: `${name}.wav`,
      mimeType: "audio/wav",
    });
    createdSourceProjectIds.push(track.studioProjectId);
    const [row] = await db.db.select().from(schema.tracks)
      .where(eq(schema.tracks.id, track.id)).limit(1);
    const [job] = await db.db.select().from(schema.processingJobs)
      .where(eq(schema.processingJobs.sourceAssetId, row.sourceAssetId)).limit(1);
    assert.ok(job);
    const stems = new Map<string, string>();
    for (const [stemType, filePath] of Object.entries(stemFiles)) {
      if (!filePath) continue;
      const storageKey = `saved-player-handoff/${track.id}/${stemType}.wav`;
      await getStorage().putFile(storageKey, filePath, "audio/wav");
      const [stem] = await db.db.insert(schema.stemAssets).values({
        projectId: track.studioProjectId,
        sourceAssetId: row.sourceAssetId,
        separationJobId: job.id,
        stemType,
        engine: "demucs",
        model: "saved-player-handoff-fixture",
        modelVersion: "1",
        storageKey,
        checksumSha256: await checksumFile(filePath),
        durationSeconds: (await probeAudio(filePath)).durationSeconds,
        sampleRate: 44_100,
        channels: 1,
        codec: "wav",
        format: "wav",
        fileSizeBytes: statSync(filePath).size,
      }).returning();
      stems.set(stemType, stem.id);
    }
    const [source] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, row.sourceAssetId)).limit(1);
    await db.db.insert(schema.sourceAnalyses).values({
      projectId: track.studioProjectId,
      sourceAssetId: row.sourceAssetId,
      status: "complete",
      stage: "complete",
      analysisEngine: "arena-js-dsp",
      analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: source.checksumSha256,
      idempotencyKey: `saved-player-handoff:${row.sourceAssetId}`,
      bpm,
      bpmConfidence: 0.95,
      beatConfidence: 0.95,
      musicalKey: name === "Fitted donor" ? "A major"
        : name === "Instruments donor" ? "D major" : "C major",
      keyConfidence: 0.95,
      beatGrid: JSON.stringify(Array.from({ length: 20 }, (_, index) => index * 60_000 / bpm)),
    });
    return { track, stems };
  };

  type TestClip = {
    id: string;
    stemAssetId: string;
    timelineStartMs: number;
    sourceOffsetMs: number;
    durationMs: number;
    gain: number;
    fadeInMs: number;
    fadeOutMs: number;
    fadeShape: string;
    tempoSyncEnabled: boolean;
    keySyncEnabled: boolean;
    pitchShiftSemitones: number | null;
    sourceRate: number | null;
    beatSnapEnabled: boolean;
  };
  type StudioTrack = {
    id: string;
    stemAssetId: string;
    name: string;
    sortOrder: number;
    volume: number;
    pan: number;
    muted: boolean;
    inserts: unknown;
    clips: TestClip[];
  };
  type StudioState = {
    remix: Record<string, unknown> & { version: number; tempoBpm: number };
    tracks: StudioTrack[];
    automation: unknown[];
  };

  try {
    const baseSourcePath = path.join(root!, "saved-player-base-source.wav");
    const donorSourcePath = path.join(root!, "saved-player-donor-source.wav");
    const bassDonorSourcePath = path.join(root!, "saved-player-bass-donor-source.wav");
    const instrumentsDonorSourcePath = path.join(root!, "saved-player-instruments-donor-source.wav");
    writeWav(baseSourcePath, 12, 180);
    writeWav(donorSourcePath, 18, 240);
    writeWav(bassDonorSourcePath, 18, 270);
    writeWav(instrumentsDonorSourcePath, 18, 300);
    const baseVocalPath = path.join(root!, "saved-player-base-vocal.wav");
    const drumsPath = path.join(root!, "saved-player-drums.wav");
    const bassPath = path.join(root!, "saved-player-bass.wav");
    const otherPath = path.join(root!, "saved-player-other.wav");
    const donorVocalPath = path.join(root!, "saved-player-donor-vocal.wav");
    const donorBassPath = path.join(root!, "saved-player-donor-bass.wav");
    const donorInstrumentsPath = path.join(root!, "saved-player-donor-instruments.wav");
    writeWav(baseVocalPath, 12, 311);
    writeWav(drumsPath, 12, 733);
    writeWav(bassPath, 12, 110);
    writeWav(otherPath, 12, 997);
    writeWavToneSegments(donorVocalPath, 18, [
      { startMs: 3_000, endMs: 5_400, frequency: 523 },
      { startMs: 5_400, endMs: 5_600, frequency: 1_300 },
      { startMs: 5_600, endMs: 6_000, frequency: 784 },
      { startMs: 6_000, endMs: 18_000, frequency: 880 },
    ]);
    writeWavToneSegments(donorBassPath, 18, [
      { startMs: 2_000, endMs: 10_000, frequency: 110 },
      { startMs: 10_000, endMs: 12_500, frequency: 220 },
      { startMs: 12_500, endMs: 14_000, frequency: 330 },
      { startMs: 14_000, endMs: 18_000, frequency: 440 },
    ]);
    writeWavToneSegments(donorInstrumentsPath, 18, [
      { startMs: 4_000, endMs: 5_600, frequency: 1_400 },
      { startMs: 5_600, endMs: 6_400, frequency: 1_600 },
      { startMs: 6_400, endMs: 18_000, frequency: 1_800 },
    ]);
    const base = await seedTrack("Fitted lead", baseSourcePath, {
      vocals: baseVocalPath, drums: drumsPath, bass: bassPath, other: otherPath,
    });
    const donor = await seedTrack("Fitted vocal donor", donorSourcePath, { vocals: donorVocalPath }, 100);
    const bassDonor = await seedTrack(
      "Independently fitted bass donor",
      bassDonorSourcePath,
      { bass: donorBassPath },
      120 / 1.024492,
    );
    const instrumentsDonor = await seedTrack(
      "Instruments donor",
      instrumentsDonorSourcePath,
      { other: donorInstrumentsPath },
      150,
    );

    const session = await sessions.createSession(routeOwner, "Saved fitted vocal blend");
    sessionId = session.id;
    const added = await sessions.addTrackToSession({
      ownerId: routeOwner, sessionId, trackId: base.track.id,
    });
    const sessionTrackId = added.tracks[0]!.id;
    await sessions.saveSessionState(routeOwner, session.id, sessionTrackId, 0, {
      mode: "match",
      shifts: {},
    });
    const mixed = await sessions.updateSessionTrack(routeOwner, session.id, sessionTrackId, {
      stemMix: { vocals: 0.6, drums: 0.8, bass: 0.7, other: 0.55 },
    });
    assert.deepEqual(mixed.tracks[0]!.stemMix, {
      vocals: 0.6, drums: 0.8, bass: 0.7, other: 0.55,
    });
    await sessions.recordStemSwap({
      ownerId: routeOwner,
      sessionId: session.id,
      sessionTrackId,
      stemType: "vocals",
      toTrackId: donor.track.id,
      atSeconds: 8,
      donorEntryOffsetMs: 3_000,
      passageShift: -3,
    });
    const savedPlayerState = await sessions.recordStemSwap({
      ownerId: routeOwner,
      sessionId: session.id,
      sessionTrackId,
      stemType: "bass",
      toTrackId: bassDonor.track.id,
      atSeconds: 0,
      donorEntryOffsetMs: 2_000,
      passageShift: -3,
    });
    const instrumentsPlayerState = await sessions.recordStemSwap({
      ownerId: routeOwner,
      sessionId: session.id,
      sessionTrackId,
      stemType: "other",
      toTrackId: instrumentsDonor.track.id,
      atSeconds: 9,
      donorEntryOffsetMs: 4_000,
      passageShift: 2,
    });
    const savedSwap = savedPlayerState.swaps.find((swap) => swap.stemType === "vocals");
    assert.ok(savedSwap);
    assert.equal(savedSwap.atSeconds, 8);
    assert.equal(savedSwap.donorEntryOffsetMs, 3_000);
    assert.equal(savedSwap.passageShift, -3);
    const savedBassSwap = savedPlayerState.swaps.find((swap) => swap.stemType === "bass");
    assert.ok(savedBassSwap);
    assert.equal(savedBassSwap.donorEntryOffsetMs, 2_000);
    assert.equal(savedBassSwap.passageShift, -3);
    const savedInstrumentsSwap = instrumentsPlayerState.swaps.find((swap) => swap.stemType === "other");
    assert.ok(savedInstrumentsSwap);
    assert.equal(savedInstrumentsSwap.atSeconds, 9);
    assert.equal(savedInstrumentsSwap.donorEntryOffsetMs, 4_000);
    assert.equal(savedInstrumentsSwap.passageShift, 2);

    const handoff = await runStudioHandoffBrowserAcceptance(session.id, root!, {
      vocals: base.stems.get("vocals")!,
      drums: base.stems.get("drums")!,
      bass: bassDonor.stems.get("bass")!,
      other: instrumentsDonor.stems.get("other")!,
      originalOther: base.stems.get("other")!,
    }, [
      {
        stemType: "vocals",
        stemAssetId: donor.stems.get("vocals")!,
        sourceRate: 1.2,
        pitchShiftSemitones: -3,
      },
      {
        stemType: "bass",
        stemAssetId: bassDonor.stems.get("bass")!,
        sourceRate: 1.024492,
        pitchShiftSemitones: -3,
      },
      {
        stemType: "other",
        stemAssetId: instrumentsDonor.stems.get("other")!,
        sourceRate: 0.8,
        pitchShiftSemitones: 2,
      },
    ]);
    studioProjectId = handoff.projectId;
    studioRemixSessionId = handoff.remixSessionId;
    assert.equal(handoff.preservedSwapCount, 3);

    const remixRoute = await import(new URL(
      "../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",
      import.meta.url,
    ).href);
    const versionsRoute = await import(new URL(
      "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",
      import.meta.url,
    ).href);
    const remixParams = { params: Promise.resolve({ id: handoff.remixSessionId }) };
    const reopen = async (): Promise<StudioState> => {
      const response = await remixRoute.GET(new Request(
        `http://localhost/api/remixes/${handoff.remixSessionId}`,
      ), remixParams);
      assert.equal(response.status, 200);
      return await response.json() as StudioState;
    };
    const save = async (state: StudioState): Promise<StudioState> => {
      const response = await remixRoute.PUT(new Request(
        `http://localhost/api/remixes/${handoff.remixSessionId}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...state.remix,
            tracks: state.tracks,
            automation: state.automation,
            expectedVersion: state.remix.version,
          }),
        },
      ), remixParams);
      assert.equal(response.status, 200, await response.clone().text());
      return reopen();
    };
    const allClips = (state: StudioState) => state.tracks.flatMap((track) =>
      track.clips.map((clip) => ({ track, clip })),
    );
    const initial = await save(await reopen());
    const initialClips = allClips(initial);
    const originalVocal = initialClips.find(({ clip }) => clip.stemAssetId === base.stems.get("vocals"));
    const donorVocal = initialClips.find(({ clip }) => clip.stemAssetId === donor.stems.get("vocals"));
    const originalInstruments = initialClips.find(({ clip }) =>
      clip.stemAssetId === base.stems.get("other"));
    const donorInstruments = initialClips.find(({ clip }) =>
      clip.stemAssetId === instrumentsDonor.stems.get("other"));
    assert.ok(originalVocal, "the original vocal is retained before its saved entry");
    assert.ok(donorVocal, "the exact selected donor asset is preserved");
    assert.ok(originalInstruments, "the original Instruments stay through their own later handoff");
    assert.ok(donorInstruments, "the exact selected Instruments donor is preserved");
    assert.equal(originalVocal.clip.timelineStartMs, 0);
    assert.equal(originalVocal.clip.sourceOffsetMs, 0);
    assert.equal(originalVocal.clip.durationMs, 8_000);
    assert.equal(donorVocal.clip.timelineStartMs, 8_000);
    assert.equal(donorVocal.clip.sourceOffsetMs, 3_000);
    assert.equal(donorVocal.clip.durationMs, 4_000);
    assert.equal(donorVocal.clip.tempoSyncEnabled, true);
    assert.equal(donorVocal.clip.pitchShiftSemitones, -3);
    assert.ok(Math.abs((donorVocal.clip.sourceRate ?? 0) - 1.2) < 1e-9);
    assert.equal(donorVocal.track.volume, 0.6);
    assert.equal(originalInstruments.clip.timelineStartMs, 0);
    assert.equal(originalInstruments.clip.durationMs, 9_000);
    assert.equal(donorInstruments.clip.timelineStartMs, 9_000);
    assert.equal(donorInstruments.clip.sourceOffsetMs, 4_000);
    assert.equal(donorInstruments.clip.durationMs, 3_000);
    assert.equal(donorInstruments.clip.sourceRate, 0.8);
    assert.equal(donorInstruments.clip.pitchShiftSemitones, 2);
    assert.equal(donorInstruments.track.volume, 0.55);
    assert.equal(initial.remix.tempoBpm, 120);
    const maxSavedEndMs = Math.max(...initialClips.map(({ clip }) =>
      clip.timelineStartMs + clip.durationMs,
    ));
    assert.equal(maxSavedEndMs, 12_000,
      "the fitted donor must not extend the lead's 12-second timeline");
    for (const [stemType, volume] of [["drums", 0.8], ["bass", 0.7]] as const) {
      const stemId = stemType === "bass" ? bassDonor.stems.get("bass")! : base.stems.get(stemType)!;
      const entry = initialClips.find(({ clip }) => clip.stemAssetId === stemId);
      assert.ok(entry, `the original ${stemType} choice remains in Studio`);
      assert.equal(entry.track.volume, volume);
      assert.equal(entry.clip.timelineStartMs, 0);
      assert.equal(entry.clip.durationMs, 12_000);
      if (stemType === "bass") {
        assert.equal(entry.clip.sourceOffsetMs, 2_000);
        assert.equal(entry.clip.pitchShiftSemitones, -3);
        assert.ok(Math.abs((entry.clip.sourceRate ?? 0) - 1.024492) < 1e-6);
      } else assert.equal(entry.clip.sourceOffsetMs, 0);
    }

    const { handleExportJob } = await import("../worker-local/export");
    const saveVersionAndRender = async (state: StudioState, name: string, expectedSeconds: number) => {
      const savedState = await save(state);
      const versionResponse = await versionsRoute.POST(new Request(
        `http://localhost/api/remixes/${handoff.remixSessionId}/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name }),
        },
      ), remixParams);
      assert.equal(versionResponse.status, 201, await versionResponse.clone().text());
      const { version } = await versionResponse.json() as { version: { id: string } };
      const [persistedVersion] = await db.db.select().from(schema.remixVersions)
        .where(eq(schema.remixVersions.id, version.id)).limit(1);
      assert.ok(persistedVersion, "the saved Studio state is reopened from its immutable version");
      const snapshot = JSON.parse(persistedVersion.snapshot);
      const versionClips = snapshot.tracks.flatMap((track: { clips: TestClip[] }) =>
        track.clips.map((clip) => ({ track, clip })),
      );
      const [job] = await db.db.insert(schema.exportJobs).values({
        projectId: handoff.projectId,
        remixSessionId: handoff.remixSessionId,
        remixVersionId: persistedVersion.id,
        requestedById: routeOwner,
        idempotencyKey: `saved-player-vocal-handoff:${randomUUID()}`,
        format: "wav",
        sampleRate: 44_100,
        channels: 2,
      }).returning();
      await handleExportJob({
        exportJobId: job.id,
        projectId: handoff.projectId,
        remixSessionId: handoff.remixSessionId,
        remixVersionId: persistedVersion.id,
        format: "wav",
      });
      const [completed] = await db.db.select().from(schema.exportJobs)
        .where(eq(schema.exportJobs.id, job.id));
      assert.equal(completed.status, "complete", completed.errorMessage ?? "the saved Studio range exports");
      const [exportAsset] = await db.db.select().from(schema.exportAssets)
        .where(eq(schema.exportAssets.exportJobId, job.id));
      assert.ok(exportAsset);
      const outputPath = path.join(root!, `${name.replaceAll(" ", "-")}.wav`);
      await getStorage().getToFile(exportAsset.storageKey, outputPath);
      assert.equal(await checksumFile(outputPath), exportAsset.checksumSha256);
      const audio = await probeAudio(outputPath);
      assert.equal(audio.sampleRate, 44_100);
      assert.equal(audio.channels, 2);
      const pcm = pcmWavFrameCount(outputPath);
      assert.equal(pcm.sampleRate, 44_100);
      assert.equal(pcm.frames, expectedSeconds * pcm.sampleRate,
        `the ${name} WAV has exactly ${expectedSeconds} seconds of PCM frames`);
      return { outputPath, savedState, versionClips };
    };

    const sixSecondSpan: StudioState = {
      ...initial,
      tracks: initial.tracks.map((track) => ({
        ...track,
        clips: track.clips.flatMap((clip) => {
          if (clip.stemAssetId === base.stems.get("vocals")) {
            return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 6_000, durationMs: 2_000 }];
          }
          if (clip.stemAssetId === donor.stems.get("vocals")) {
            return [{ ...clip, timelineStartMs: 2_000, sourceOffsetMs: 3_000, durationMs: 4_000 }];
          }
          if (clip.stemAssetId === bassDonor.stems.get("bass")) {
            return [{
              ...clip,
              timelineStartMs: 0,
              sourceOffsetMs: Math.round(2_000 + 6_000 * 1.024492),
              durationMs: 6_000,
            }];
          }
          if (clip.stemAssetId === base.stems.get("other")) {
            return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 6_000, durationMs: 3_000 }];
          }
          if (clip.stemAssetId === instrumentsDonor.stems.get("other")) {
            return [{ ...clip, timelineStartMs: 3_000, sourceOffsetMs: 4_000, durationMs: 3_000 }];
          }
          return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 6_000, durationMs: 6_000 }];
        }),
      })),
    };
    const sixSeconds = await saveVersionAndRender(sixSecondSpan, "saved vocal range 6 to 12", 6);
    const sixSecondClips = sixSeconds.versionClips;
    const savedOriginal = sixSecondClips.find(({ clip }) => clip.stemAssetId === base.stems.get("vocals"));
    const savedDonor = sixSecondClips.find(({ clip }) => clip.stemAssetId === donor.stems.get("vocals"));
    const savedBassDonor = sixSecondClips.find(({ clip }) => clip.stemAssetId === bassDonor.stems.get("bass"));
    const savedOriginalInstruments = sixSecondClips.find(({ clip }) =>
      clip.stemAssetId === base.stems.get("other"));
    const savedDonorInstruments = sixSecondClips.find(({ clip }) =>
      clip.stemAssetId === instrumentsDonor.stems.get("other"));
    assert.ok(savedOriginal && savedDonor);
    assert.ok(savedBassDonor);
    assert.ok(savedOriginalInstruments && savedDonorInstruments);
    assert.equal(savedOriginal.clip.sourceOffsetMs, 6_000);
    assert.equal(savedOriginal.clip.durationMs, 2_000);
    assert.equal(savedDonor.clip.timelineStartMs, 2_000);
    assert.equal(savedDonor.clip.sourceOffsetMs, 3_000);
    assert.equal(savedDonor.clip.durationMs, 4_000);
    assert.equal(savedDonor.clip.pitchShiftSemitones, -3);
    assert.equal(savedBassDonor.clip.sourceOffsetMs, Math.round(2_000 + 6_000 * 1.024492));
    assert.equal(savedBassDonor.clip.durationMs, 6_000);
    assert.equal(savedBassDonor.clip.pitchShiftSemitones, -3);
    assert.ok(Math.abs((savedBassDonor.clip.sourceRate ?? 0) - 1.024492) < 1e-6);
    assert.equal(savedOriginalInstruments.clip.durationMs, 3_000,
      "the original Instruments remain for lead times 6–9 s before their own handoff");
    assert.equal(savedDonorInstruments.clip.timelineStartMs, 3_000);
    assert.equal(savedDonorInstruments.clip.sourceOffsetMs, 4_000);
    assert.equal(savedDonorInstruments.clip.durationMs, 3_000);
    assert.equal(savedDonorInstruments.clip.pitchShiftSemitones, 2);
    assert.equal(savedDonorInstruments.clip.sourceRate, 0.8);
    const unityAmplitude = (12_000 / 32_768) * Math.SQRT1_2 * Math.SQRT1_2;
    const expectedDonor1 = 523 * 2 ** (-3 / 12);
    const expectedEntryMarker = 1_300 * 2 ** (-3 / 12);
    const expectedDonor2 = 784 * 2 ** (-3 / 12);
    const expectedDonor3 = 880 * 2 ** (-3 / 12);
    const donorTargetAmplitude = unityAmplitude * 0.6;
    for (const channel of [0, 1]) {
      const originalPrefix = pcmWavToneMagnitude(sixSeconds.outputPath, 311, 100, 1_900, channel);
      assert.ok(Math.abs(originalPrefix - donorTargetAmplitude) < donorTargetAmplitude * 0.02,
        `the first two seconds retain the original vocal at its saved 0.6 gain (${originalPrefix})`);
      const donorFirst = pcmWavToneMagnitude(sixSeconds.outputPath, expectedDonor1, 2_200, 3_800, channel);
      const donorFirstUnshifted = pcmWavToneMagnitude(sixSeconds.outputPath, 523, 2_200, 3_800, channel);
      assert.ok(Math.abs(donorFirst - donorTargetAmplitude) < donorTargetAmplitude * 0.15,
        `the donor begins after the original at its saved 0.6 gain (${donorFirst})`);
      assert.ok(donorFirst > donorFirstUnshifted * 3,
        `the exported donor is shifted down three semitones (${donorFirst} vs ${donorFirstUnshifted})`);
      const donorEntry = pcmWavToneMagnitude(sixSeconds.outputPath, expectedEntryMarker, 4_030, 4_130, channel);
      assert.ok(Math.abs(donorEntry - donorTargetAmplitude) < donorTargetAmplitude * 0.25,
        `the distinct donor entry marker begins at lead time 10 s (${donorEntry})`);
      const donorSecond = pcmWavToneMagnitude(sixSeconds.outputPath, expectedDonor2, 4_200, 4_450, channel);
      const donorSecondUnshifted = pcmWavToneMagnitude(sixSeconds.outputPath, 784, 4_200, 4_450, channel);
      assert.ok(Math.abs(donorSecond - donorTargetAmplitude) < donorTargetAmplitude * 0.15,
        `the 5.6 s donor passage remains fitted at its saved gain (${donorSecond})`);
      assert.ok(donorSecond > donorSecondUnshifted * 3,
        `the later donor passage keeps the saved pitch shift (${donorSecond} vs ${donorSecondUnshifted})`);
      const donorThird = pcmWavToneMagnitude(sixSeconds.outputPath, expectedDonor3, 4_700, 5_800, channel);
      assert.ok(Math.abs(donorThird - donorTargetAmplitude) < donorTargetAmplitude * 0.15,
        `the donor continues at the 6 s source marker with the same gain (${donorThird})`);
      assert.ok(pcmWavToneMagnitude(sixSeconds.outputPath, 311, 2_200, 5_800, channel) < 0.001,
        "the original vocal does not continue after its two-second prefix");
      for (const [stemType, frequency, volume] of [
        ["drums", 733, 0.8],
      ] as const) {
        const retained = pcmWavToneMagnitude(sixSeconds.outputPath, frequency, 200, 5_800, channel);
        const expected = unityAmplitude * volume;
        assert.ok(Math.abs(retained - expected) < expected * 0.05,
          `the original ${stemType} choice and ${volume} fader remain audible (${retained} vs ${expected})`);
      }
      assert.equal(savedDonorInstruments.track.volume, 0.55,
        "the Instruments fader remains distinct from its saved fit trim");
      const instrumentsGain = unityAmplitude
        * savedDonorInstruments.track.volume
        * savedDonorInstruments.clip.gain;
      const originalInstrumentsBeforeEntry = pcmWavToneMagnitude(
        sixSeconds.outputPath, 997, 200, 2_800, channel,
      );
      assert.ok(Math.abs(originalInstrumentsBeforeEntry - instrumentsGain) < instrumentsGain * 0.05,
        `the original Instruments remain at the saved fader until lead time 9 s (${originalInstrumentsBeforeEntry})`);
      assert.ok(pcmWavToneMagnitude(sixSeconds.outputPath, 997, 3_200, 5_800, channel) < 0.001,
        "the original Instruments stop exactly at their own 9 s handoff");
      const shiftedInstrumentsFirst = 1_400 * 2 ** (2 / 12);
      const shiftedInstrumentsMarker = 1_600 * 2 ** (2 / 12);
      const shiftedInstrumentsLater = 1_800 * 2 ** (2 / 12);
      const instrumentsBeforeMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, shiftedInstrumentsFirst, 3_200, 4_800, channel,
      );
      const unshiftedInstrumentsBeforeMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, 1_400, 3_200, 4_800, channel,
      );
      assert.ok(Math.abs(instrumentsBeforeMarker - instrumentsGain) < instrumentsGain * 0.3,
        `the Instruments donor begins at its own 9 s entry with the 0.55 fader `
          + `(actual ${instrumentsBeforeMarker}, expected ${instrumentsGain}, clip gain ${savedDonorInstruments.clip.gain})`);
      assert.ok(instrumentsBeforeMarker > unshiftedInstrumentsBeforeMarker * 3,
        "the Instruments donor keeps its +2 semitone fit");
      const instrumentsSourceMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, shiftedInstrumentsMarker, 5_100, 5_800, channel,
      );
      assert.ok(Math.abs(instrumentsSourceMarker - instrumentsGain) < instrumentsGain * 0.15,
        `the later Instruments marker maps from source 5.6 s at the saved 0.8 rate (${instrumentsSourceMarker})`);
      assert.ok(pcmWavToneMagnitude(
        sixSeconds.outputPath, shiftedInstrumentsLater, 5_100, 5_800, channel,
      ) < instrumentsGain * 0.2,
      "the later source marker has not been played early");
      const expectedBassBody = unityAmplitude * 0.7;
      const shiftedBassBeforeMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, 330 * 2 ** (-3 / 12), 5_000, 5_500, channel,
      );
      const unshiftedBassBeforeMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, 330, 5_000, 5_500, channel,
      );
      assert.ok(Math.abs(shiftedBassBeforeMarker - expectedBassBody) < expectedBassBody * 0.15,
        `the fitted bass retains its -3 semitone shift and 0.7 fader before the source marker (${shiftedBassBeforeMarker})`);
      assert.ok(shiftedBassBeforeMarker > unshiftedBassBeforeMarker * 3,
        "the bass pitch shift is applied in the first exported span");
      const shiftedBassAfterMarker = pcmWavToneMagnitude(
        sixSeconds.outputPath, 440 * 2 ** (-3 / 12), 5_740, 5_820, channel,
      );
      const staleNativeBass = pcmWavToneMagnitude(
        sixSeconds.outputPath, 330 * 2 ** (-3 / 12), 5_740, 5_820, channel,
      );
      assert.ok(Math.abs(shiftedBassAfterMarker - expectedBassBody) < expectedBassBody * 0.2,
        `the bass reaches the source's 14 s marker at the fitted 1.024492 rate (${shiftedBassAfterMarker})`);
      assert.ok(shiftedBassAfterMarker > staleNativeBass * 3,
        "the exported bass source clock follows the resolved player rate rather than native speed");
    }

    const twoSecondSpan: StudioState = {
      ...sixSeconds.savedState,
      tracks: sixSeconds.savedState.tracks.map((track) => ({
        ...track,
        clips: track.clips.flatMap((clip) => {
          if (clip.stemAssetId === base.stems.get("vocals")) return [];
          if (clip.stemAssetId === donor.stems.get("vocals")) {
            return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 5_400, durationMs: 2_000 }];
          }
          if (clip.stemAssetId === base.stems.get("other")) return [];
          if (clip.stemAssetId === instrumentsDonor.stems.get("other")) {
            return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 4_800, durationMs: 2_000 }];
          }
          if (clip.stemAssetId === bassDonor.stems.get("bass")) {
            return [{
              ...clip,
              timelineStartMs: 0,
              sourceOffsetMs: Math.round(2_000 + 10_000 * 1.024492),
              durationMs: 2_000,
            }];
          }
          return [{ ...clip, timelineStartMs: 0, sourceOffsetMs: 10_000, durationMs: 2_000 }];
        }),
      })),
    };
    const twoSeconds = await saveVersionAndRender(twoSecondSpan, "saved vocal range 10 to 12", 2);
    const twoSecondDonor = twoSeconds.versionClips.find(({ clip }) =>
      clip.stemAssetId === donor.stems.get("vocals"));
    const twoSecondBass = twoSeconds.versionClips.find(({ clip }) =>
      clip.stemAssetId === bassDonor.stems.get("bass"));
    const twoSecondInstruments = twoSeconds.versionClips.find(({ clip }) =>
      clip.stemAssetId === instrumentsDonor.stems.get("other"));
    assert.ok(twoSecondDonor);
    assert.ok(twoSecondBass);
    assert.ok(twoSecondInstruments);
    assert.equal(twoSecondDonor.clip.timelineStartMs, 0);
    assert.equal(twoSecondDonor.clip.sourceOffsetMs, 5_400,
      "the output beginning at lead time 10 seconds uses the donor's 5.4-second source position");
    assert.equal(twoSecondDonor.clip.pitchShiftSemitones, -3);
    assert.equal(twoSecondBass.clip.sourceOffsetMs, Math.round(2_000 + 10_000 * 1.024492));
    assert.equal(twoSecondBass.clip.pitchShiftSemitones, -3);
    assert.ok(Math.abs((twoSecondBass.clip.sourceRate ?? 0) - 1.024492) < 1e-6);
    assert.equal(twoSecondInstruments.clip.timelineStartMs, 0);
    assert.equal(twoSecondInstruments.clip.sourceOffsetMs, 4_800,
      "the after-both-entries span begins 1 s into the fitted Instruments donor");
    assert.equal(twoSecondInstruments.clip.durationMs, 2_000);
    assert.equal(twoSecondInstruments.clip.pitchShiftSemitones, 2);
    assert.equal(twoSecondInstruments.clip.sourceRate, 0.8);
    for (const channel of [0, 1]) {
      const donorAtStart = pcmWavToneMagnitude(twoSeconds.outputPath, expectedEntryMarker, 30, 130, channel);
      const originalLeak = pcmWavToneMagnitude(twoSeconds.outputPath, 311, 100, 1_800, channel);
      const donorAfterEntry = pcmWavToneMagnitude(twoSeconds.outputPath, expectedDonor2, 200, 450, channel);
      const donorLater = pcmWavToneMagnitude(twoSeconds.outputPath, expectedDonor3, 700, 1_800, channel);
      const donorUnshifted = pcmWavToneMagnitude(twoSeconds.outputPath, 784, 200, 450, channel);
      assert.ok(Math.abs(donorAtStart - donorTargetAmplitude) < donorTargetAmplitude * 0.25,
        `the 10–12 second range starts at the exact 5.4 s source marker (${donorAtStart})`);
      assert.ok(Math.abs(donorAfterEntry - donorTargetAmplitude) < donorTargetAmplitude * 0.15,
        `the donor keeps its saved gain after the entry marker (${donorAfterEntry})`);
      assert.ok(donorAfterEntry > donorUnshifted * 3,
        "the donor pitch shift survives the second save and render");
      assert.ok(Math.abs(donorLater - donorTargetAmplitude) < donorTargetAmplitude * 0.15,
        `the donor continues with consistent gain through the later passage (${donorLater})`);
      assert.ok(originalLeak < 0.001, `the original vocal prefix is absent (${originalLeak})`);
      for (const [stemType, frequency, volume] of [
        ["drums", 733, 0.8],
      ] as const) {
        const retained = pcmWavToneMagnitude(twoSeconds.outputPath, frequency, 100, 1_800, channel);
        const expected = unityAmplitude * volume;
        assert.ok(Math.abs(retained - expected) < expected * 0.05,
          `the ${stemType} lane remains unchanged in the 10–12 second render`);
      }
      const instrumentsGain = unityAmplitude
        * twoSecondInstruments.track.volume
        * twoSecondInstruments.clip.gain;
      const noOriginalInstruments = pcmWavToneMagnitude(twoSeconds.outputPath, 997, 100, 1_800, channel);
      assert.ok(noOriginalInstruments < 0.001,
        `the original Instruments do not leak after their 9 s handoff (${noOriginalInstruments})`);
      const shiftedInstrumentsFirst = 1_400 * 2 ** (2 / 12);
      const shiftedInstrumentsMarker = 1_600 * 2 ** (2 / 12);
      const instrumentsBeforeMarker = pcmWavToneMagnitude(
        twoSeconds.outputPath, shiftedInstrumentsFirst, 100, 800, channel,
      );
      const unshiftedInstruments = pcmWavToneMagnitude(
        twoSeconds.outputPath, 1_400, 100, 800, channel,
      );
      assert.ok(Math.abs(instrumentsBeforeMarker - instrumentsGain) < instrumentsGain * 0.15,
        `the later span starts at donor source 4.8 s with the retained fader (${instrumentsBeforeMarker})`);
      assert.ok(instrumentsBeforeMarker > unshiftedInstruments * 3,
        "the Instruments pitch shift remains after the second save and render");
      const instrumentsMarkerInLaterSpan = pcmWavToneMagnitude(
        twoSeconds.outputPath, shiftedInstrumentsMarker, 1_100, 1_800, channel,
      );
      assert.ok(Math.abs(instrumentsMarkerInLaterSpan - instrumentsGain) < instrumentsGain * 0.3,
        `the source 5.6 s marker appears at the correct point after the later span starts (${instrumentsMarkerInLaterSpan})`);
      const bassBody = unityAmplitude * 0.7;
      const bassAtMappedSource = pcmWavToneMagnitude(
        twoSeconds.outputPath, 440 * 2 ** (-3 / 12), 1_740, 1_820, channel,
      );
      const bassAtNativeSource = pcmWavToneMagnitude(
        twoSeconds.outputPath, 330 * 2 ** (-3 / 12), 1_740, 1_820, channel,
      );
      assert.ok(Math.abs(bassAtMappedSource - bassBody) < bassBody * 0.2,
        `the later export reaches the mapped donor source point with its -3 semitone pitch and 0.7 fader (${bassAtMappedSource})`);
      assert.ok(bassAtMappedSource > bassAtNativeSource * 3,
        "the later WAV preserves the fitted bass source rate rather than native-speed playback");
    }
  } finally {
    if (studioRemixSessionId !== null) {
      await db.db.delete(schema.exportJobs)
        .where(eq(schema.exportJobs.remixSessionId, studioRemixSessionId));
      const studioTracks = await db.db.select({ id: schema.remixTracks.id })
        .from(schema.remixTracks)
        .where(eq(schema.remixTracks.remixSessionId, studioRemixSessionId));
      for (const track of studioTracks) {
        await db.db.delete(schema.remixClips).where(eq(schema.remixClips.remixTrackId, track.id));
      }
      await db.db.delete(schema.remixSessions).where(eq(schema.remixSessions.id, studioRemixSessionId));
    }
    if (studioProjectId !== null) {
      await db.db.delete(schema.projects).where(eq(schema.projects.id, studioProjectId));
    }
    if (sessionId !== null) await sessions.deleteSession(routeOwner, sessionId);
    for (const projectId of createdSourceProjectIds) {
      const sourceStems = await db.db.select({ id: schema.stemAssets.id })
        .from(schema.stemAssets)
        .where(eq(schema.stemAssets.projectId, projectId));
      for (const stem of sourceStems) {
        await db.db.delete(schema.remixClips).where(eq(schema.remixClips.stemAssetId, stem.id));
        await db.db.delete(schema.remixTracks).where(eq(schema.remixTracks.stemAssetId, stem.id));
      }
      await db.db.delete(schema.projects).where(eq(schema.projects.id, projectId));
    }
  }
});

test("Studio reload routes and exports preserve both saved donors and clip edits after blocked library deletion", async (t) => {
  // Real database, private WAV fixtures, service mutations, and production GET
  // handlers. These tones test routing/persistence, not separation quality.
  const routeOwner = (await import("../local-context")).LOCAL_OWNER_ID;
  const seed = async (name: string, frequency: number, types: string[]) => {
    const filePath = path.join(root!, `${name}.wav`);
    writeWav(filePath, 1, frequency);
    const { track } = await service.addTrackFromAudioFile({
      ownerId: routeOwner, filePath, filename: `${name}.wav`, mimeType: "audio/wav",
    });
    const [row] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, track.id));
    const [job] = await db.db.select().from(schema.processingJobs)
      .where(eq(schema.processingJobs.sourceAssetId, row.sourceAssetId));
    const stemIds = new Map<string, string>();
    for (const stemType of types) {
      const storageKey = `route-fixtures/${track.id}/${stemType}.wav`;
      await getStorage().putFile(storageKey, filePath, "audio/wav");
      const [stem] = await db.db.insert(schema.stemAssets).values({
        projectId: track.studioProjectId,
        sourceAssetId: row.sourceAssetId,
        separationJobId: job.id,
        stemType,
        engine: "demucs",
        model: "routing-fixture",
        modelVersion: "test",
        storageKey,
        checksumSha256: createHash("sha256").update(readFileSync(filePath)).digest("hex"),
        durationSeconds: 1,
        sampleRate: 44100,
        channels: 1,
        codec: "wav",
        format: "wav",
        fileSizeBytes: statSync(filePath).size,
      }).returning();
      stemIds.set(stemType, stem.id);
    }
    return { track, sourceId: row.sourceAssetId, stemIds };
  };
  const base = await seed("Studio route base", 311, ["vocals", "drums"]);
  const vocals = await seed("Studio route vocal donor", 523, ["vocals"]);
  const drums = await seed("Studio route drum donor", 733, ["drums"]);
  const clipOnlyDrums = await seed("Studio route clip-only drum donor", 997, ["drums"]);
  assert.notEqual(vocals.sourceId, drums.sourceId);
  assert.notEqual(drums.sourceId, clipOnlyDrums.sourceId);
  for (const [fixture, bpm, musicalKey] of [
    [base, 100, "A minor"],
    [vocals, 100, "A minor"],
    [drums, 110, "C major"],
  ] as const) {
    const [source] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, fixture.sourceId)).limit(1);
    assert.ok(source);
    await db.db.insert(schema.sourceAnalyses).values({
      projectId: fixture.track.studioProjectId,
      sourceAssetId: fixture.sourceId,
      status: "complete",
      stage: "complete",
      analysisEngine: "arena-js-dsp",
      analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: source.checksumSha256,
      idempotencyKey: `studio-route-tempo:${fixture.sourceId}`,
      bpm,
      bpmConfidence: 0.9,
      beatConfidence: 0.9,
      musicalKey,
      keyConfidence: 0.9,
      beatGrid: JSON.stringify([0, 600, 1_200]),
    });
  }
  const session = await sessions.createSession(routeOwner, "Distinct donor route reload");
  const detail = await sessions.addTrackToSession({
    ownerId: routeOwner, sessionId: session.id, trackId: base.track.id,
  });
  const sessionTrackId = detail.tracks[0].id;
  const expected = [
    { type: "vocals", donor: vocals, volume: 0.72 },
    { type: "drums", donor: drums, volume: 0.37 },
  ];
  for (const { type, donor } of expected) {
    await sessions.recordStemSwap({
      ownerId: routeOwner, sessionId: session.id, sessionTrackId,
      stemType: type as "vocals" | "drums", toTrackId: donor.track.id, atSeconds: 0,
    });
  }
  const handoff = await sessions.sendSessionToStudio(routeOwner, session.id, [sessionTrackId], [
    { sessionTrackId, stemMix: { vocals: 0.72, drums: 0.37 } },
  ]);
  assert.equal(handoff.preservedSwapCount, 2);
  assert.equal(handoff.appliedTransforms?.tempoBpm, 110,
    "a confident donor-drum tempo master becomes the persisted Studio target");
  assert.equal(handoff.appliedTransforms?.tempoSyncedClipCount, 1,
    "only the donor vocal whose source tempo differs from the drum master is adapted");
  // Import after the temporary database is configured, without replacing DB,
  // access-control helpers, or any route response with a mock.
  const projectRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/route.ts",
    import.meta.url,
  ).href);
  const remixRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",
    import.meta.url,
  ).href);
  let firstTrackIds: string[] | undefined;
  for (let reload = 0; reload < 2; reload += 1) {
    const projectResponse = await projectRoute.GET(
      new Request(`http://localhost/api/waveyard/projects/${handoff.projectId}`),
      { params: Promise.resolve({ id: handoff.projectId }) },
    );
    const remixResponse = await remixRoute.GET(
      new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`),
      { params: Promise.resolve({ id: handoff.remixSessionId }) },
    );
    assert.equal(projectResponse.status, 200);
    assert.equal(remixResponse.status, 200);
    const project = await projectResponse.json();
    const remix = await remixResponse.json();
    assert.equal(project.sources.length, 0, "handoff links audio rather than copying sources");
    assert.equal(project.studioSources.length, 2, "both different donor sources reach Studio");
    assert.equal(project.stems.length, 2);
    assert.equal(remix.tracks.length, 2);
    assert.equal(remix.stems.length, 2);
    assert.equal(remix.remix.tempoBpm, 110);
    const trackIds = remix.tracks.map((track: { id: string }) => track.id).sort();
    if (firstTrackIds) assert.deepEqual(trackIds, firstTrackIds, "reload keeps saved lane IDs");
    firstTrackIds = trackIds;
    for (const { type, donor, volume } of expected) {
      const stemId = donor.stemIds.get(type)!;
      const projectStem = project.stems.find((stem: { id: string }) => stem.id === stemId);
      const remixStem = remix.stems.find((stem: { id: string }) => stem.id === stemId);
      assert.ok(projectStem && remixStem, `${type} donor appears in both actual route responses`);
      assert.equal(projectStem.sourceAssetId, donor.sourceId);
      assert.equal(projectStem.projectId, donor.track.studioProjectId);
      assert.equal(remixStem.sourceAssetId, donor.sourceId);
      assert.equal(remixStem.stemType, type);
      assert.ok(project.studioSources.some((source: { id: string; linkedFromLibrary: boolean }) =>
        source.id === donor.sourceId && source.linkedFromLibrary));
      const lane = remix.tracks.find((track: { stemAssetId: string }) => track.stemAssetId === stemId);
      assert.ok(lane, `${type} lane keeps its exact donor asset after reload`);
      assert.equal(lane.volume, volume);
      assert.ok(lane.name.includes(donor.track.title));
      assert.equal(lane.clips.length, 1);
      assert.equal(lane.clips[0].stemAssetId, stemId);
      assert.equal(lane.clips[0].remixTrackId, lane.id);
      assert.equal(lane.clips[0].tempoSyncEnabled, type === "vocals",
        `${type} keeps the saved tempo-transform decision after route reload`);
      assert.equal("storageKey" in projectStem, false, "private storage paths stay off the API");
    }
  }
  // Unlike the browser fixture, this round trip uses the real PUT/GET routes
  // against the temporary PostgreSQL database and the actual ownership checks.
  const sourcesBefore = await db.db.select().from(schema.sourceAssets);
  const stemsBefore = await db.db.select().from(schema.stemAssets);
  const remixParams = { params: Promise.resolve({ id: handoff.remixSessionId }) };
  const beforeEdit = await (await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
  )).json();
  await t.test("export/routing evidence: both reloaded donors retain saved levels without original-stem substitution", async () => {
    // Deterministic file-backed tones stand in for already-separated stems.
    // This proves saved audio routing and rendering, NOT model separation quality.
    const versionsRoute = await import(new URL(
      "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts", import.meta.url,
    ).href);
    const response = await versionsRoute.POST(new Request(
      `http://localhost/api/remixes/${handoff.remixSessionId}/versions`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Both saved donors routing proof" }) },
    ), remixParams);
    assert.equal(response.status, 201);
    const { version } = await response.json();
    const [persistedVersion] = await db.db.select().from(schema.remixVersions)
      .where(eq(schema.remixVersions.id, version.id));
    assert.ok(persistedVersion, "export reloads an immutable version from PostgreSQL");
    const snapshot = JSON.parse(persistedVersion.snapshot);
    assert.equal(snapshot.tracks.length, 2);
    assert.equal(snapshot.masterVolume, 1);
    assert.equal(snapshot.tempoBpm, 110, "the immutable export version records the drum-master tempo");
    for (const { type, donor, volume } of expected) {
      const lane = snapshot.tracks.find((track: { stemAssetId: string }) =>
        track.stemAssetId === donor.stemIds.get(type));
      assert.ok(lane, `saved version retains the ${type} donor`);
      assert.equal(lane.volume, volume);
      assert.equal(lane.pan, 0);
      assert.equal(lane.muted, false);
      assert.equal(lane.clips.length, 1);
      assert.equal(lane.clips[0].stemAssetId, donor.stemIds.get(type));
      assert.equal(lane.clips[0].gain, 1);
      assert.equal(lane.clips[0].tempoSyncEnabled, type === "vocals",
        `the export snapshot preserves the exact ${type} timing decision`);
    }
    // Use the real export handler, not a test mixer or a mocked audio loader.
    // Its only audio inputs are the stem IDs re-read from the saved version.
    const [job] = await db.db.insert(schema.exportJobs).values({
      projectId: handoff.projectId,
      remixSessionId: handoff.remixSessionId,
      remixVersionId: persistedVersion.id,
      requestedById: routeOwner,
      idempotencyKey: `both-donors-export:${randomUUID()}`,
      format: "wav",
      sampleRate: 44_100,
      channels: 2,
    }).returning();
    const { handleExportJob } = await import("../worker-local/export");
    await handleExportJob({
      exportJobId: job.id, projectId: handoff.projectId,
      remixSessionId: handoff.remixSessionId, remixVersionId: persistedVersion.id, format: "wav",
    });
    const [completed] = await db.db.select().from(schema.exportJobs)
      .where(eq(schema.exportJobs.id, job.id));
    assert.equal(completed.status, "complete", completed.errorMessage ?? "both donors render successfully");
    const assets = await db.db.select().from(schema.exportAssets)
      .where(eq(schema.exportAssets.exportJobId, job.id));
    assert.equal(assets.length, 1, "the worker persists one real export asset");
    const output = path.join(root!, "both-saved-donors-export.wav");
    await getStorage().getToFile(assets[0].storageKey, output);
    assert.equal(await checksumFile(output), assets[0].checksumSha256);
    const metadata = await probeAudio(output);
    assert.equal(metadata.sampleRate, 44_100);
    assert.equal(metadata.channels, 2);
    assert.ok(Math.abs(metadata.durationSeconds - 1) < 0.02);
    // A mono fixture is expanded to stereo (-3 dB per channel), followed by
    // the exporter's equal-power center pan (-3 dB). No peak normalization.
    const unityAmplitude = (12000 / 32768) * Math.SQRT1_2 * Math.SQRT1_2;
    for (const channel of [0, 1]) {
      for (const { type, frequency, volume } of [
        { type: "vocals", frequency: 523, volume: 0.72 },
        { type: "drums", frequency: 733, volume: 0.37 },
      ]) {
        const measured = pcmWavToneMagnitude(output, frequency, 200, 800, channel);
        const target = unityAmplitude * volume;
        assert.ok(Math.abs(measured - target) < target * 0.02,
          `${type} channel ${channel}: saved level ${volume} yields ${target}, measured ${measured}`);
      }
      const original = pcmWavToneMagnitude(output, 311, 200, 800, channel);
      assert.ok(original < 0.0001, `channel ${channel}: original audio must be absent (${original})`);
      const unselected = pcmWavToneMagnitude(output, 997, 200, 800, channel);
      assert.ok(unselected < 0.0001, `channel ${channel}: unselected clip donor must be absent (${unselected})`);
    }
  });
  const drumsStemId = drums.stemIds.get("drums")!;
  const clipOnlyDrumsStemId = clipOnlyDrums.stemIds.get("drums")!;
  const editedTrackId = beforeEdit.tracks.find((track: { id: string; stemAssetId: string }) =>
    track.stemAssetId === drumsStemId)?.id;
  assert.ok(editedTrackId, "the drum lane exists before editing its clip");
  const input = {
    ...beforeEdit.remix,
    tracks: beforeEdit.tracks.map((track: { id: string; clips: Array<{ id?: string; stemAssetId: string; timelineStartMs: number }> }) =>
      track.id === editedTrackId ? {
        ...track, volume: 0.61,
        clips: track.clips.map(clip => ({
          ...clip,
          // A changed source is a new clip identity; an existing clip ID is
          // deliberately pinned to its original audio asset by the API.
          id: undefined,
          stemAssetId: clipOnlyDrumsStemId,
          timelineStartMs: clip.timelineStartMs + 250,
          beatSnapEnabled: false,
        })),
      } : track),
    automation: beforeEdit.automation,
    expectedVersion: beforeEdit.remix.version,
  };
  const saveResponse = await remixRoute.PUT(new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  }), remixParams);
  const saveBody = await saveResponse.clone().json();
  assert.equal(saveResponse.status, 200,
    `a handed-off arrangement remains editable through the real API: ${JSON.stringify(saveBody)}`);
  const savedBeforeDeletion = await (await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
  )).json();
  const persistedClipRows = await db.db.select().from(schema.remixClips)
    .where(eq(schema.remixClips.remixTrackId, editedTrackId));
  assert.equal(persistedClipRows.length, 1);
  assert.equal(persistedClipRows[0].stemAssetId, clipOnlyDrumsStemId,
    "PostgreSQL stores the clip-only donor on the file-backed clip relation");
  const [olderClient, newerClient] = await Promise.all([
    remixRoute.GET(new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams)
      .then((response: Response) => response.json()),
    remixRoute.GET(new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams)
      .then((response: Response) => response.json()),
  ]);
  assert.equal(olderClient.remix.version, newerClient.remix.version,
    "independent Studio clients begin from the same authoritative version");
  const newerClientInput = {
    ...newerClient.remix,
    masterVolume: 0.67,
    tracks: newerClient.tracks,
    automation: newerClient.automation,
    expectedVersion: newerClient.remix.version,
  };
  const olderClientInput = {
    ...olderClient.remix,
    masterVolume: 0.24,
    tracks: olderClient.tracks,
    automation: olderClient.automation,
    expectedVersion: olderClient.remix.version,
  };
  const newerClientSave = await remixRoute.PUT(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}`,
    { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(newerClientInput) },
  ), remixParams);
  assert.equal(newerClientSave.status, 200, "the first independent client saves its arrangement");
  const staleClientSave = await remixRoute.PUT(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}`,
    { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(olderClientInput) },
  ), remixParams);
  assert.equal(staleClientSave.status, 409, "a stale independent client cannot overwrite the newer save");
  assert.equal((await staleClientSave.json()).code, "REMIX_VERSION_CONFLICT");
  const authoritativeAfterConflict = await (await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
  )).json();
  assert.equal(authoritativeAfterConflict.remix.masterVolume, 0.67,
    "reload selects the newer authoritative arrangement, not the stale snapshot");
  assert.equal(authoritativeAfterConflict.tracks.find((track: { id: string }) =>
    track.id === editedTrackId).clips[0].stemAssetId, clipOnlyDrumsStemId,
  "the winning arrangement retains its selected clip donor");
  for (let reload = 0; reload < 3; reload += 1) {
    const projectAfterEdit = await (await projectRoute.GET(
      new Request(`http://localhost/api/waveyard/projects/${handoff.projectId}`),
      { params: Promise.resolve({ id: handoff.projectId }) },
    )).json();
    const remixAfterEdit = reload === 0
      ? savedBeforeDeletion
      : await (await remixRoute.GET(
        new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
      )).json();
    assert.equal(projectAfterEdit.stems.length, 3, "the project reload includes all lane and clip-only stems");
    assert.equal(projectAfterEdit.studioSources.length, 3, "the project reload includes the clip donor source");
    assert.equal(remixAfterEdit.stems.length, 3, "the remix reload includes a donor used only by a clip");
    const drumLane = remixAfterEdit.tracks.find((lane: { id: string }) => lane.id === editedTrackId);
    assert.ok(drumLane, "the edited lane remains present on every reload");
    assert.equal(drumLane.stemAssetId, drumsStemId, "the lane default stays unchanged on every reload");
    assert.equal(drumLane.clips.length, 1, "the edited clip does not become an empty lane");
    assert.equal(drumLane.clips[0].stemAssetId, clipOnlyDrumsStemId);
    assert.equal(drumLane.clips[0].remixTrackId, drumLane.id, "clip-to-lane identity survives reload");
    const routeStem = remixAfterEdit.stems.find((stem: { id: string }) => stem.id === clipOnlyDrumsStemId);
    assert.ok(routeStem, "the remix response contains the exact clip donor");
    assert.equal(routeStem.sourceAssetId, clipOnlyDrums.sourceId);
    assert.equal(routeStem.stemType, "drums");
    assert.equal(routeStem.fileSizeBytes, statSync(path.join(root!, "Studio route clip-only drum donor.wav")).size);
    assert.ok(projectAfterEdit.stems.some((stem: { id: string; sourceAssetId: string }) =>
      stem.id === clipOnlyDrumsStemId && stem.sourceAssetId === clipOnlyDrums.sourceId),
    "the project response resolves the clip donor to its source");
    assert.ok(projectAfterEdit.studioSources.some((source: { id: string; linkedFromLibrary?: boolean }) =>
      source.id === clipOnlyDrums.sourceId && source.linkedFromLibrary),
    "the clip donor source is available as a linked library source");
  }
  assert.equal((await service.getTrackDeletionProtection(routeOwner, clipOnlyDrums.track.id))?.inUse, true,
    "a clip-only donor remains protected from library deletion");
  const assetsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts", import.meta.url,
  ).href);
  const fileResponse = await assetsRoute.GET(
    new Request(`http://localhost/api/assets/${clipOnlyDrumsStemId}`),
    { params: Promise.resolve({ id: clipOnlyDrumsStemId }) },
  );
  assert.equal(fileResponse.status, 200, "the selected clip donor is file-backed and readable");
  const fileBytes = Buffer.from(await fileResponse.arrayBuffer());
  const clipDonorStem = stemsBefore.find((stem) => stem.id === clipOnlyDrumsStemId)!;
  assert.equal(createHash("sha256").update(fileBytes).digest("hex"), clipDonorStem.checksumSha256,
    "the asset route streams the exact selected donor bytes");
  const tracksBeforeDeletion = await db.db.select().from(schema.tracks);
  const deletionRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/tracks/[id]/route.ts", import.meta.url,
  ).href);
  for (const { donor, type } of [...expected, { donor: clipOnlyDrums, type: "drums" }]) {
    const response = await deletionRoute.DELETE(
      new Request(`http://localhost/api/library/tracks/${donor.track.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: donor.track.id }) },
    );
    assert.equal(response.status, 409, `${type} donor deletion is blocked explicitly`);
    const refusal = await response.json();
    assert.equal(refusal.errorCode, "LIBRARY_AUDIO_IN_USE");
    assert.equal(refusal.audioPreserved, true);
    assert.match(refusal.error, /Open Studio/);
    assert.ok(refusal.studioProjects.some((project: { id: string; name: string }) =>
      project.id === handoff.projectId && project.name.length > 0),
    "the refusal identifies the saved mix that requires this song");
    assert.equal(await service.getTrackDeletionProtection(OTHER, donor.track.id), null,
      "another owner cannot inspect this song's dependencies");
    const stem = stemsBefore.find(row => row.id === donor.stemIds.get(type))!;
    const restored = path.join(root!, `retained-${type}.wav`);
    await getStorage().getToFile(stem.storageKey, restored);
    assert.equal(await checksumFile(restored), stem.checksumSha256, "the exact donor WAV bytes survive");
  }
  const unsupported = await deletionRoute.DELETE(
    new Request(`http://localhost/api/library/tracks/${base.track.id}`, { method: "DELETE" }),
    { params: Promise.resolve({ id: base.track.id }) },
  );
  assert.equal(unsupported.status, 405, "do not invent destructive deletion for an unreferenced song");
  assert.equal((await unsupported.json()).errorCode, "LIBRARY_AUDIO_DELETION_UNAVAILABLE");
  assert.equal(unsupported.headers.get("allow"), "GET, PATCH");
  const missing = await deletionRoute.DELETE(
    new Request("http://localhost/api/library/tracks/missing", { method: "DELETE" }),
    { params: Promise.resolve({ id: randomUUID() }) },
  );
  assert.equal(missing.status, 404);
  assert.deepEqual(await db.db.select().from(schema.tracks), tracksBeforeDeletion,
    "both referenced donors and every unrelated library song remain unchanged");
  const reopened = await (await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
  )).json();
  assert.deepEqual(reopened.tracks, authoritativeAfterConflict.tracks,
    "reload keeps the selected authoritative lanes and clips after the stale write is rejected");
  const projectAfterDeletion = await (await projectRoute.GET(
    new Request(`http://localhost/api/waveyard/projects/${handoff.projectId}`),
    { params: Promise.resolve({ id: handoff.projectId }) },
  )).json();
  assert.deepEqual(new Set(projectAfterDeletion.stems.map((stem: { id: string }) => stem.id)),
    new Set([...expected.map(({ donor, type }) => donor.stemIds.get(type)), clipOnlyDrumsStemId]),
    "the project reload still resolves both lane donors and the clip-only donor");
  const editedTrack = reopened.tracks.find((track: { id: string }) => track.id === editedTrackId);
  assert.equal(editedTrack.volume, 0.61, "track level survives a fresh database-backed read");
  assert.equal(editedTrack.clips[0].timelineStartMs, beforeEdit.tracks[0].clips[0].timelineStartMs + 250,
    "clip position survives a fresh database-backed read");
  assert.equal(editedTrack.stemAssetId, drumsStemId, "the drum lane default remains unchanged");
  assert.equal(editedTrack.clips[0].stemAssetId, clipOnlyDrumsStemId,
    "the saved clip points to its selected donor, not the lane default");
  assert.notEqual(editedTrack.clips[0].stemAssetId, editedTrack.stemAssetId,
    "the persisted clip asset is deliberately distinct from its lane default");
  assert.deepEqual(await db.db.select().from(schema.sourceAssets), sourcesBefore, "Studio edits do not mutate original source rows");
  assert.deepEqual(await db.db.select().from(schema.stemAssets), stemsBefore, "Studio edits do not mutate original stem rows");
  const versionsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts", import.meta.url,
  ).href);
  const versionResponse = await versionsRoute.POST(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}/versions`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Clip-only donor export proof" }) },
  ), remixParams);
  assert.equal(versionResponse.status, 201, "the edited clip can be saved as an exportable version");
  const versionPayload = await versionResponse.json();
  const [savedVersion] = await db.db.select().from(schema.remixVersions)
    .where(eq(schema.remixVersions.id, versionPayload.version.id));
  const versionSnapshot = JSON.parse(savedVersion.snapshot);
  const versionTrack = versionSnapshot.tracks.find((track: { id: string }) => track.id === editedTrackId);
  assert.equal(versionTrack.stemAssetId, drumsStemId);
  assert.equal(versionTrack.clips[0].stemAssetId, clipOnlyDrumsStemId,
    "the immutable export snapshot preserves the clip-specific donor");
  const temporaryDefaultState = {
    ...reopened.remix,
    tracks: reopened.tracks.map((track: { id: string; clips: Array<{ id?: string; stemAssetId: string }> }) =>
      track.id === editedTrackId ? {
        ...track,
        clips: track.clips.map(clip => ({ ...clip, id: undefined, stemAssetId: drumsStemId })),
      } : track),
    automation: reopened.automation,
    expectedVersion: reopened.remix.version,
  };
  const changedAgain = await remixRoute.PUT(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}`,
    { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(temporaryDefaultState) },
  ), remixParams);
  assert.equal(changedAgain.status, 200, "a later clip edit can be saved before restoring a version");
  const restoreRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts", import.meta.url,
  ).href);
  const restoreResponse = await restoreRoute.POST(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}/versions/${savedVersion.id}/restore`,
    { method: "POST" },
  ), { params: Promise.resolve({ id: handoff.remixSessionId, versionId: savedVersion.id }) });
  assert.equal(restoreResponse.status, 200, "saved versions can restore clip-only linked donors");
  const restoredRemix = await (await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), remixParams,
  )).json();
  const restoredDrumLane = restoredRemix.tracks.find((track: { id: string }) => track.id === editedTrackId);
  assert.equal(restoredDrumLane.stemAssetId, drumsStemId);
  assert.equal(restoredDrumLane.clips[0].stemAssetId, clipOnlyDrumsStemId,
    "restoring a saved version keeps its exact clip donor");
  assert.equal(restoredDrumLane.clips[0].remixTrackId, restoredDrumLane.id,
    "restored clips remain attached to their original lane identity");
  const [exportJob] = await db.db.insert(schema.exportJobs).values({
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: savedVersion.id,
    requestedById: routeOwner,
    idempotencyKey: `clip-only-export:${randomUUID()}`,
    format: "wav",
    sampleRate: 44_100,
    channels: 2,
  }).returning();
  const exportWorker = await import(new URL(
    "../../../../../../lib/arena/src/lib/waveyard/worker-local/export.ts", import.meta.url,
  ).href);
  await exportWorker.handleExportJob({
    exportJobId: exportJob.id,
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: savedVersion.id,
    format: "wav",
  });
  const [completedExport] = await db.db.select().from(schema.exportJobs)
    .where(eq(schema.exportJobs.id, exportJob.id));
  assert.equal(completedExport.status, "complete", "the local exporter renders a linked clip-only donor");
  const [exportAsset] = await db.db.select().from(schema.exportAssets)
    .where(eq(schema.exportAssets.exportJobId, exportJob.id));
  assert.ok(exportAsset, "a real file-backed export is created");
  const exportedWav = path.join(root!, "clip-only-donor-export.wav");
  await getStorage().getToFile(exportAsset.storageKey, exportedWav);
  const donorTone = pcmWavToneMagnitude(exportedWav, 997, 400, 900);
  const laneDefaultTone = pcmWavToneMagnitude(exportedWav, 733, 400, 900);
  assert.ok(donorTone > 0.05, `export contains the selected donor tone (magnitude ${donorTone})`);
  assert.ok(donorTone > laneDefaultTone * 8,
    `export reads clip donor audio, not lane-default audio (${donorTone} vs ${laneDefaultTone})`);
  await sessions.deleteSession(routeOwner, session.id);
});

test("session stem swap: a donor without the requested stem is refused", async (t) => {
  const created = await sessions.createSession(OWNER, "Swap refusal");
  const detail = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });
  // Earlier acceptance cases add an "other" layer to donor A. Temporarily
  // remove only that donor role so this remains a true donor-missing case.
  const donorSourceId = sourceIdByTrackId.get(trackA.id)!;
  const donorOtherStems = await db.db.select().from(schema.stemAssets)
    .where(and(eq(schema.stemAssets.sourceAssetId, donorSourceId), eq(schema.stemAssets.stemType, "other")));
  t.after(async () => {
    for (const stem of donorOtherStems) {
      await db.db.update(schema.stemAssets).set({ engine: stem.engine })
        .where(eq(schema.stemAssets.id, stem.id));
    }
    await sessions.deleteSession(OWNER, created.id).catch(() => undefined);
  });
  if (donorOtherStems.length > 0) {
    await db.db.update(schema.stemAssets).set({ engine: "passthrough-unseparated" })
      .where(and(eq(schema.stemAssets.sourceAssetId, donorSourceId), eq(schema.stemAssets.stemType, "other")));
  }
  await assert.rejects(
    () => sessions.recordStemSwap({ ownerId: OWNER, sessionId: created.id, sessionTrackId: detail.tracks[0].id, stemType: "other", toTrackId: trackA.id, atSeconds: 0 }),
    (error: Error) => error instanceof sessions.StemSwapRefusedError && /donor track has no separated/i.test(error.message),
  );
});

test("session: ownership isolation", async () => {
  const created = await sessions.createSession(OWNER, "Private set");
  await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });

  assert.equal((await sessions.listSessions(OTHER)).length, 0, "another owner sees no sessions");
  await assert.rejects(() => sessions.getSession(OTHER, created.id), sessions.SessionNotFoundError);
  await assert.rejects(
    () => sessions.addTrackToSession({ ownerId: OTHER, sessionId: created.id, trackId: trackA.id }),
    sessions.SessionNotFoundError,
  );
  await assert.rejects(() => sessions.deleteSession(OTHER, created.id), sessions.SessionNotFoundError);
  await sessions.deleteSession(OWNER, created.id);
});

test("session: send to Studio derives a remix that REFERENCES existing stems (no copies)", async () => {
  const created = await sessions.createSession(OWNER, "Handoff set");
  const firstSession = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  await sessions.updateSessionTrack(OWNER, created.id, firstSession.tracks[0].id, {
    stemMix: { vocals: 0.42, drums: 0.78 },
    transition: { mode: "manual", crossfadeSeconds: 0.75, keepStems: ["drums"] },
  });
  await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackB.id });

  const sessionBeforeHandoff = await sessions.getSession(OWNER, created.id);
  const sourcesBeforeHandoff = await db.db.select().from(schema.sourceAssets);
  const stemsBeforeHandoff = await db.db.select().from(schema.stemAssets);
  const selectedEntries = sessionBeforeHandoff.tracks.slice(0, 2);
  assert.equal(selectedEntries.length, 2, "the fixture must contain two ready session entries");
  const ownerProjectsBeforeEmptySelection = await db.db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.ownerId, OWNER));
  await assert.rejects(
    () => sessions.sendSessionToStudio(OWNER, created.id, []),
    sessions.StudioHandoffSelectionError,
    "an empty handoff selection is rejected before creating a project",
  );
  assert.equal(
    (await db.db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.ownerId, OWNER))).length,
    ownerProjectsBeforeEmptySelection.length,
    "an empty selection does not create a blank Studio project",
  );
  await assert.rejects(
    () => sessions.sendSessionToStudio(OWNER, created.id, [OTHER]),
    sessions.StudioHandoffSelectionError,
    "session entries from outside this session cannot be included",
  );
  const handoffMixes = selectedEntries.map((entry, index) => ({
    sessionTrackId: entry.id,
    stemMix: Object.fromEntries(entry.stems.map((stem) => [stem.stemType, index === 0 ? 0.23 : 0.64])),
  }));
  const handoff = await sessions.sendSessionToStudio(
    OWNER,
    created.id,
    selectedEntries.map((entry) => entry.id),
    handoffMixes,
  );
  assert.ok(handoff.projectId);
  assert.ok(handoff.remixSessionId);
  let expectedTimelineStartMs = 0;
  const expectedAssets = selectedEntries.flatMap((entry, index) => {
    const separated = entry.stems.filter((stem) => stem.engine !== "passthrough-unseparated");
    const playable = separated.length
      ? separated
      : entry.stems.filter((stem) => stem.engine === "passthrough-unseparated");
    const assets = playable.map((stem) => ({ stemId: stem.id, startMs: expectedTimelineStartMs }));
    const durationMs = Math.max(1, Math.round(entry.track.durationSeconds * 1000));
    const outgoingFadeMs = index < selectedEntries.length - 1
      ? Math.min(Math.round(entry.transition.crossfadeSeconds * 1000), durationMs)
      : 0;
    expectedTimelineStartMs += durationMs - outgoingFadeMs;
    return assets;
  });
  assert.equal(handoff.preservedTransitionCount, 1, "the saved crossfade is carried into Studio");
  assert.equal(handoff.remixTrackCount, expectedAssets.length, "every separated layer is retained; passthrough is used only when separation is absent");

  // The derived project is a STUDIO project (visible in studio listings).
  const studioList = await service.listStudioProjects(OWNER);
  assert.ok(studioList.some((project) => project.id === handoff.projectId));

  // The remix tracks reference the EXISTING stem asset rows — no new audio.
  const remixTrackRows = await db.db.select().from(schema.remixTracks).where(eq(schema.remixTracks.remixSessionId, handoff.remixSessionId));
  assert.equal(remixTrackRows.length, expectedAssets.length);
  assert.deepEqual(
    new Set(remixTrackRows.map((row) => row.stemAssetId)),
    new Set(expectedAssets.map((entry) => entry.stemId)),
    "only the selected session entries contribute remix tracks",
  );
  const expectedVolumeByStemId = new Map(
    selectedEntries.flatMap((entry, index) =>
      entry.stems.map((stem) => [stem.id, index === 0 ? 0.23 : 0.64] as const),
    ),
  );
  for (const row of remixTrackRows) {
    assert.equal(row.volume, expectedVolumeByStemId.get(row.stemAssetId),
      `remix track ${row.id} uses the latest session fader snapshot`);
  }
  const stemIdsBefore = new Set(stemsBeforeHandoff.map((row) => row.id));
  for (const row of remixTrackRows) {
    assert.ok(stemIdsBefore.has(row.stemAssetId), `remix track ${row.id} references a pre-existing stem`);
  }
  const clips = await db.db.select().from(schema.remixClips);
  const handoffClips = clips.filter((clip) => remixTrackRows.some((track) => track.id === clip.remixTrackId));
  assert.equal(handoffClips.length, remixTrackRows.length, "each mixer lane opens as a visible timeline clip");
  const firstEntryStemIds = new Set(selectedEntries[0].stems.map((stem) => stem.id));
  const firstEntryTrackIds = new Set(remixTrackRows
    .filter((track) => firstEntryStemIds.has(track.stemAssetId))
    .map((track) => track.id));
  const firstEntryClips = handoffClips.filter((clip) => firstEntryTrackIds.has(clip.remixTrackId));
  const secondEntryClips = handoffClips.filter((clip) => !firstEntryTrackIds.has(clip.remixTrackId));
  const keptDrumStemId = selectedEntries[0].stems.find((stem) => stem.stemType === "drums")?.id;
  const keptDrumTrackId = remixTrackRows.find((track) => track.stemAssetId === keptDrumStemId)?.id;
  assert.ok(keptDrumTrackId, "the selected first entry includes the retained drum layer");
  assert.ok(firstEntryClips.filter((clip) => clip.remixTrackId !== keptDrumTrackId)
    .every((clip) => clip.fadeOutMs === 750), "outgoing stems fade for the saved crossfade length");
  assert.equal(firstEntryClips.find((clip) => clip.remixTrackId === keptDrumTrackId)?.fadeOutMs, 0,
    "stems configured to stay up are not faded out");
  assert.ok(secondEntryClips.every((clip) => clip.fadeInMs === 750), "incoming stems fade for the saved crossfade length");
  assert.ok(handoffClips.every((clip) => clip.fadeInMs + clip.fadeOutMs <= clip.durationMs),
    "carried fades never exceed the clip's available duration");
  const expectedStartByStemId = new Map(expectedAssets.map((entry) => [entry.stemId, entry.startMs]));
  assert.ok(
    handoffClips.every((clip) => clip.timelineStartMs === expectedStartByStemId.get(clip.stemAssetId)),
    "each selected entry starts after the prior song while its stems stay aligned",
  );
  assert.deepEqual(
    (await db.db.select().from(schema.sourceAssets)).sort((left, right) => left.id.localeCompare(right.id)),
    sourcesBeforeHandoff.sort((left, right) => left.id.localeCompare(right.id)),
    "the original source assets remain unchanged",
  );
  assert.deepEqual(
    (await db.db.select().from(schema.stemAssets)).sort((left, right) => left.id.localeCompare(right.id)),
    stemsBeforeHandoff.sort((left, right) => left.id.localeCompare(right.id)),
    "the original stem assets remain unchanged",
  );
  const singleTrackHandoff = await sessions.sendSessionToStudio(OWNER, created.id, [selectedEntries[1].id]);
  const selectedRealStems = selectedEntries[1].stems.filter((stem) => stem.engine !== "passthrough-unseparated");
  const selectedPlayableStems = selectedRealStems.length > 0
    ? selectedRealStems
    : selectedEntries[1].stems.filter((stem) => stem.engine === "passthrough-unseparated");
  assert.equal(singleTrackHandoff.remixTrackCount, selectedPlayableStems.length,
    "a single selected entry contributes only its own stem lanes");
  const singleTrackRows = await db.db
    .select()
    .from(schema.remixTracks)
    .where(eq(schema.remixTracks.remixSessionId, singleTrackHandoff.remixSessionId));
  assert.deepEqual(
    new Set(singleTrackRows.map((row) => row.stemAssetId)),
    new Set(selectedPlayableStems.map((stem) => stem.id)),
    "unselected session entries contribute no tracks to the derived arrangement",
  );

  await sessions.deleteSession(OWNER, created.id);
});

test("session: partial Studio handoff names audio lost after selection; all-refused creates no project", async () => {
  const created = await sessions.createSession(OWNER, "Changing audio availability");
  const sourceFile = path.join(root!, "handoff-source-that-disappears.wav");
  writeWav(sourceFile, 2, 517);
  const lostSource = await service.addTrackFromAudioFile({
    ownerId: OWNER,
    filePath: sourceFile,
    filename: "Handoff Lost Source.wav",
    mimeType: "audio/wav",
  });
  const [sourceRow] = await db.db
    .select()
    .from(schema.tracks)
    .where(eq(schema.tracks.id, lostSource.track.id))
    .limit(1);
  const [separationJob] = await db.db
    .select()
    .from(schema.processingJobs)
    .where(eq(schema.processingJobs.sourceAssetId, sourceRow.sourceAssetId))
    .limit(1);
  assert.ok(separationJob, "the temporary track has a separation job for its test stems");
  const lostSourceStems = await db.db.insert(schema.stemAssets).values(
    ["vocals", "drums", "bass", "other"].map((stemType) => ({
      projectId: lostSource.track.studioProjectId,
      sourceAssetId: sourceRow.sourceAssetId,
      separationJobId: separationJob.id,
      stemType,
      engine: "test-demucs",
      model: "htdemucs",
      modelVersion: "test",
      storageKey: `test/handoff-lost-source-${stemType}.wav`,
      checksumSha256: `handoff-lost-source-${stemType}`,
      durationSeconds: 2,
      sampleRate: 44100,
      channels: 1,
      codec: "wav",
      format: "wav",
      fileSizeBytes: 100,
    })),
  ).returning();
  const first = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: trackA.id });
  const firstSessionTrackId = first.tracks[0].id;
  const second = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: created.id, trackId: lostSource.track.id });
  const lostSessionTrackId = second.tracks[1].id;
  const selectedBeforeLoss = await sessions.getSession(OWNER, created.id);
  assert.ok(selectedBeforeLoss.tracks.every((entry) => entry.stems.length > 0),
    "both entries are selectable before the second track loses its separated audio");

  try {
    // Model source separation/artifact cleanup completing after the browser
    // selected both entries but before the handoff request resolves them.
    await db.db.delete(schema.stemAssets).where(eq(schema.stemAssets.sourceAssetId, sourceRow.sourceAssetId));
    const partial = await sessions.sendSessionToStudio(
      OWNER,
      created.id,
      [firstSessionTrackId, lostSessionTrackId],
    );
    const availableStems = selectedBeforeLoss.tracks[0].stems;
    assert.equal(partial.remixTrackCount, availableStems.length, "the available entry still opens in Studio");
    assert.deepEqual(partial.refused, [{
      title: lostSource.track.title,
      reason: "No separated stems or full-source audio are available.",
    }], "the refused entry is reported by its track title and reason");
    const partialTracks = await db.db
      .select()
      .from(schema.remixTracks)
      .where(eq(schema.remixTracks.remixSessionId, partial.remixSessionId));
    assert.deepEqual(
      new Set(partialTracks.map((track) => track.stemAssetId)),
      new Set(availableStems.map((stem) => stem.id)),
      "the partial arrangement only references the still-available entry",
    );
    await db.db.delete(schema.projects).where(eq(schema.projects.id, partial.projectId));

    const projectCountBeforeAllRefused = (await db.db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(eq(schema.projects.ownerId, OWNER))).length;
    await assert.rejects(
      () => sessions.sendSessionToStudio(OWNER, created.id, [lostSessionTrackId]),
      (error: unknown) => error instanceof sessions.StemSwapRefusedError
        && error.message.includes(lostSource.track.title)
        && error.message.includes("No Studio project was created")
        && error.message.includes("re-separate"),
      "when every selected entry loses audio, the error names it and explains recovery",
    );
    assert.equal(
      (await db.db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.ownerId, OWNER))).length,
      projectCountBeforeAllRefused,
      "an all-refused handoff creates no empty Studio project",
    );
  } finally {
    await sessions.deleteSession(OWNER, created.id);
    await db.db.delete(schema.projects).where(eq(schema.projects.id, lostSource.track.studioProjectId));
  }
});

test("session: Studio handoff checks selected and live-donor audio files, keeping other tracks", async () => {
  const created = await sessions.createSession(OWNER, "Missing private audio");
  const [trackARow] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, trackA.id)).limit(1);
  const [trackBRow] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, trackB.id)).limit(1);
  const playableTrackAStems = await db.db
    .select()
    .from(schema.stemAssets)
    .where(eq(schema.stemAssets.sourceAssetId, trackARow.sourceAssetId));
  const trackBStems = await db.db
    .select()
    .from(schema.stemAssets)
    .where(eq(schema.stemAssets.sourceAssetId, trackBRow.sourceAssetId));
  const playableTrackBStems = trackBStems.filter((stem) => stem.engine !== "passthrough-unseparated");
  const sourceFixture = path.join(root!, "aphex.wav");
  const storage = getStorage();
  const deletedKeys = new Set<string>();
  const removeAudioObject = async (storageKey: string) => {
    await storage.delete(storageKey);
    deletedKeys.add(storageKey);
  };
  const restoreDeletedAudioObjects = async () => {
    for (const storageKey of deletedKeys) {
      await storage.putFile(storageKey, sourceFixture, "audio/wav");
    }
    deletedKeys.clear();
  };
  const projectsBefore = new Set((await db.db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.ownerId, OWNER))).map((project) => project.id));
  let partialProjectId: string | null = null;

  try {
    assert.ok(playableTrackAStems.length > 0, "the kept selected track has separated stem rows");
    const missingSelectedStem = playableTrackBStems.find((stem) => stem.stemType === "drums");
    const donorDrums = playableTrackAStems.find((stem) => stem.stemType === "drums");
    assert.ok(missingSelectedStem, "the selected track has a drum stem to remove from storage");
    assert.ok(donorDrums, "the donor track has a drum stem to remove from storage");

    const withTrackA = await sessions.addTrackToSession({
      ownerId: OWNER,
      sessionId: created.id,
      trackId: trackA.id,
    });
    const withTrackB = await sessions.addTrackToSession({
      ownerId: OWNER,
      sessionId: created.id,
      trackId: trackB.id,
    });
    const trackASessionId = withTrackA.tracks.find((entry) => entry.track.id === trackA.id)!.id;
    const trackBSessionId = withTrackB.tracks.find((entry) => entry.track.id === trackB.id)!.id;

    await removeAudioObject(missingSelectedStem.storageKey);
    assert.equal(await storage.exists(missingSelectedStem.storageKey), false);
    assert.equal((await db.db.select({ id: schema.stemAssets.id })
      .from(schema.stemAssets)
      .where(eq(schema.stemAssets.id, missingSelectedStem.id))).length, 1,
    "the database stem row remains even though its private object is gone");
    const partial = await sessions.sendSessionToStudio(OWNER, created.id, [trackASessionId, trackBSessionId]);
    partialProjectId = partial.projectId;
    assert.equal(partial.remixTrackCount, playableTrackAStems.length,
      "the playable selected track still opens while the entry with a missing stem is refused");
    const missingSelectedRefusal = partial.refused?.find((item) => item.title === trackB.title);
    assert.ok(missingSelectedRefusal);
    assert.match(missingSelectedRefusal.reason, /drums stem file is missing from private storage/i,
      "the result identifies the track title and exact missing stem");
    const partialTracks = await db.db.select().from(schema.remixTracks)
      .where(eq(schema.remixTracks.remixSessionId, partial.remixSessionId));
    assert.deepEqual(
      new Set(partialTracks.map((entry) => entry.stemAssetId)),
      new Set(playableTrackAStems.map((stem) => stem.id)),
      "Studio lanes reference only existing audio objects from the playable selected track",
    );
    await db.db.delete(schema.projects).where(eq(schema.projects.id, partial.projectId));
    partialProjectId = null;
    await restoreDeletedAudioObjects();

    await sessions.recordStemSwap({
      ownerId: OWNER,
      sessionId: created.id,
      sessionTrackId: trackBSessionId,
      stemType: "drums",
      toTrackId: trackA.id,
      atSeconds: 0,
    });
    await removeAudioObject(donorDrums.storageKey);
    const projectCountBeforeMissingDonor = (await db.db.select({ id: schema.projects.id })
      .from(schema.projects)
      .where(eq(schema.projects.ownerId, OWNER))).length;
    await assert.rejects(
      () => sessions.sendSessionToStudio(OWNER, created.id, [trackBSessionId]),
      (error: unknown) => error instanceof sessions.StemSwapRefusedError
        && error.message.includes(trackB.title)
        && error.message.includes(trackA.title)
        && /drums live-swap audio .* missing from private storage/i.test(error.message)
        && error.message.includes("No Studio project was created"),
      "a missing live-donor object is named and must not create a broken Studio lane",
    );
    assert.equal(
      (await db.db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.ownerId, OWNER))).length,
      projectCountBeforeMissingDonor,
      "a handoff with no usable selected entry does not create a project",
    );
    await restoreDeletedAudioObjects();

    for (const stem of trackBStems) await removeAudioObject(stem.storageKey);
    const projectCountBeforeAllMissing = (await db.db.select({ id: schema.projects.id })
      .from(schema.projects)
      .where(eq(schema.projects.ownerId, OWNER))).length;
    await assert.rejects(
      () => sessions.sendSessionToStudio(OWNER, created.id, [trackBSessionId]),
      (error: unknown) => error instanceof sessions.StemSwapRefusedError
        && error.message.startsWith("No selected session entry can be opened in Studio.")
        && error.message.includes(trackB.title)
        && error.message.includes("vocals")
        && error.message.includes("drums")
        && error.message.includes("No Studio project was created")
        && error.message.includes("Restore or re-separate the named tracks in the Library"),
      "an all-missing selection gives the UI its Library recovery message",
    );
    assert.equal(
      (await db.db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.ownerId, OWNER))).length,
      projectCountBeforeAllMissing,
      "an all-missing selection does not create an empty Studio project",
    );
  } finally {
    await restoreDeletedAudioObjects();
    if (partialProjectId !== null) {
      await db.db.delete(schema.projects).where(eq(schema.projects.id, partialProjectId));
    }
    const projectsAddedByTest = (await db.db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(eq(schema.projects.ownerId, OWNER)))
      .filter((project) => !projectsBefore.has(project.id));
    for (const project of projectsAddedByTest) {
      await db.db.delete(schema.projects).where(eq(schema.projects.id, project.id));
    }
    await sessions.deleteSession(OWNER, created.id);
  }
});

test("session: meeting-point primitives power compatibility (analysis surfaced, not duplicated)", async (t) => {
  // trackA has a complete analysis (128.5 BPM, A minor). Give trackB one too.
  const sourceA = sourceIdByTrackId.get(trackA.id)!;
  const sourceB = sourceIdByTrackId.get(trackB.id)!;
  const [sourceAssetA] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, sourceA)).limit(1);
  assert.ok(sourceAssetA);
  const [sourceAssetB] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, sourceB)).limit(1);
  assert.ok(sourceAssetB);
  const previousSourceAnalyses = await db.db.select().from(schema.sourceAnalyses)
    .where(or(
      eq(schema.sourceAnalyses.sourceAssetId, sourceA),
      eq(schema.sourceAnalyses.sourceAssetId, sourceB),
    ));
  const previousSourceAnalysisA = previousSourceAnalyses.find((row) => row.sourceAssetId === sourceA);
  const previousSourceAnalysisB = previousSourceAnalyses.find((row) => row.sourceAssetId === sourceB);
  t.after(async () => {
    await db.db.delete(schema.sourceAnalyses)
      .where(or(
        eq(schema.sourceAnalyses.sourceAssetId, sourceA),
        eq(schema.sourceAnalyses.sourceAssetId, sourceB),
      ));
    if (previousSourceAnalysisA) await db.db.insert(schema.sourceAnalyses).values(previousSourceAnalysisA);
    if (previousSourceAnalysisB) await db.db.insert(schema.sourceAnalyses).values(previousSourceAnalysisB);
  });
  await db.db.delete(schema.sourceAnalyses)
    .where(or(
      eq(schema.sourceAnalyses.sourceAssetId, sourceA),
      eq(schema.sourceAnalyses.sourceAssetId, sourceB),
    ));
  await db.db.insert(schema.sourceAnalyses).values({
    projectId: trackA.studioProjectId,
    sourceAssetId: sourceA,
    status: "complete",
    stage: "complete",
    analysisEngine: "arena-js-dsp",
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: sourceAssetA.checksumSha256,
    idempotencyKey: `analysis-test-a:${sourceA}`,
    bpm: 128.5,
    bpmConfidence: 0.9,
    musicalKey: "A minor",
    keyConfidence: 0.9,
    beatGrid: JSON.stringify([0, 500, 1_000, 1_500, 2_000]),
    beatConfidence: 0.9,
  });
  const trackBDetail = await service.getTrack(OWNER, trackB.id);
  const donorVocalStem = trackBDetail?.stems.find((stem) => stem.stemType === "vocals");
  const donorDrumStem = trackBDetail?.stems.find((stem) => stem.stemType === "drums");
  assert.ok(donorVocalStem, "the donor's isolated vocal asset is available");
  assert.ok(donorDrumStem, "the donor's isolated drum asset is available");
  const [donorVocalStemRecord] = await db.db.select().from(schema.stemAssets)
    .where(eq(schema.stemAssets.id, donorVocalStem.id)).limit(1);
  assert.ok(donorVocalStemRecord);
  const [donorDrumStemRecord] = await db.db.select().from(schema.stemAssets)
    .where(eq(schema.stemAssets.id, donorDrumStem.id)).limit(1);
  assert.ok(donorDrumStemRecord);
  const [previousDrumTempoAnalysis] = await db.db.select().from(schema.drumAnalyses)
    .where(eq(schema.drumAnalyses.stemAssetId, donorDrumStem.id)).limit(1);
  const drumTempoAnalysisValues = {
    projectId: trackB.studioProjectId,
    sourceAssetId: sourceB,
    stemAssetId: donorDrumStem.id,
    status: "complete",
    stage: "complete",
    idempotencyKey: `session-drum-tempo:${donorDrumStem.id}`,
    analysisEngine: LOCAL_DRUM_ANALYSIS_ENGINE,
    analysisEngineVersion: LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: sourceAssetB.checksumSha256!,
    stemChecksumSha256: donorDrumStemRecord.checksumSha256,
    bpm: 109.957,
    bpmConfidence: 0.737,
    beatGrid: JSON.stringify([0, 545, 1_091, 1_636]),
    beatConfidence: 0.744,
  };
  const [drumTempoAnalysisRow] = previousDrumTempoAnalysis
    ? await db.db.update(schema.drumAnalyses).set(drumTempoAnalysisValues)
      .where(eq(schema.drumAnalyses.id, previousDrumTempoAnalysis.id)).returning()
    : await db.db.insert(schema.drumAnalyses).values(drumTempoAnalysisValues).returning();
  assert.ok(drumTempoAnalysisRow);
  t.after(async () => {
    if (previousDrumTempoAnalysis) {
      await db.db.update(schema.drumAnalyses).set(previousDrumTempoAnalysis)
        .where(eq(schema.drumAnalyses.id, previousDrumTempoAnalysis.id));
    } else {
      await db.db.delete(schema.drumAnalyses).where(eq(schema.drumAnalyses.id, drumTempoAnalysisRow.id));
    }
  });
  await db.db.insert(schema.sourceAnalyses).values({
    projectId: trackB.studioProjectId,
    sourceAssetId: sourceB,
    status: "complete",
    stage: "complete",
    analysisEngine: "arena-js-dsp",
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: sourceAssetB.checksumSha256,
    idempotencyKey: `analysis-test-b:${sourceB}`,
    bpm: 129,
    bpmConfidence: 0.9,
    musicalKey: "C major",
    beatGrid: JSON.stringify([0, 500, 1000, 1500, 2000]),
    beatConfidence: 0.9,
    downbeatGrid: JSON.stringify([0, 2000]),
    downbeatConfidence: 0.9,
  });

  const [vocalAnalysisRow] = await db.db.insert(schema.vocalAnalyses).values({
    projectId: trackB.studioProjectId,
    sourceAssetId: sourceB,
    stemAssetId: donorVocalStem.id,
    status: "complete",
    stage: "complete",
    idempotencyKey: `session-vocal-entry:${randomUUID()}`,
    analysisEngine: LOCAL_VOCAL_ANALYSIS_ENGINE,
    analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: sourceAssetB.checksumSha256!,
    stemChecksumSha256: donorVocalStemRecord.checksumSha256,
  }).returning();
  try {
    await db.db.insert(schema.vocalActivityIntervals).values([
      {
        vocalAnalysisId: vocalAnalysisRow.id,
        intervalIndex: 0,
        startMs: 250,
        endMs: 850,
        confidence: 0.92,
      },
      {
        vocalAnalysisId: vocalAnalysisRow.id,
        intervalIndex: 1,
        startMs: Math.round(trackB.durationSeconds * 1000),
        endMs: Math.round(trackB.durationSeconds * 1000) + 500,
        confidence: 0.99,
      },
    ]);
    await db.db.insert(schema.vocalPhrases).values([
      {
        vocalAnalysisId: vocalAnalysisRow.id,
        phraseIndex: 0,
        startMs: 1_100,
        endMs: 1_900,
        confidence: 0.7,
      },
      {
        vocalAnalysisId: vocalAnalysisRow.id,
        phraseIndex: 1,
        startMs: Math.round(trackB.durationSeconds * 1000) - 100,
        endMs: Math.round(trackB.durationSeconds * 1000) + 100,
        confidence: 0.9,
      },
    ]);

    await db.db.update(schema.vocalAnalyses).set({
      sourceChecksumSha256: "a".repeat(64),
      stemChecksumSha256: "b".repeat(64),
    }).where(eq(schema.vocalAnalyses.id, vocalAnalysisRow.id));
    const staleAnalysis = await sessions.sessionTrackAnalysis(OWNER, trackB.id);
    assert.deepEqual(staleAnalysis?.vocalActivityStartsMs, null,
      "source or stem checksum changes suppress otherwise complete vocal evidence");
    await db.db.update(schema.vocalAnalyses).set({
      sourceChecksumSha256: sourceAssetB.checksumSha256!,
      stemChecksumSha256: donorVocalStemRecord.checksumSha256,
    }).where(eq(schema.vocalAnalyses.id, vocalAnalysisRow.id));

    const analysisA = await sessions.sessionTrackAnalysis(OWNER, trackA.id);
    const analysisB = await sessions.sessionTrackAnalysis(OWNER, trackB.id);
    assert.equal(analysisA?.bpm, 128.5);
    assert.equal(analysisA?.musicalKey, "A minor");
    assert.equal(analysisB?.bpm, 129);
    assert.equal(analysisB?.isolatedDrumTempoStatus, "complete");
    assert.equal(analysisB?.isolatedDrumTempo?.bpm, 109.957,
      "session analysis returns current-checksum isolated drum tempo evidence to live swap decisions");
    assert.equal(analysisB?.isolatedDrumTempo?.beatConfidence, 0.744);
    const libraryTrackB = await service.getTrack(OWNER, trackB.id);
    assert.equal(libraryTrackB?.analysis?.isolatedDrumTempo?.stemAssetId, donorDrumStem.id,
      "track detail carries the same exact stem evidence into donor preparation");
    const librarySummaryB = (await service.listTracks({ ownerId: OWNER }))
      .find((track) => track.id === trackB.id);
    assert.equal(librarySummaryB?.analysis?.isolatedDrumTempo?.bpm, 109.957,
      "library donor candidates use the same persisted isolated-drum tempo, not a separate heuristic");
    await db.db.update(schema.drumAnalyses)
      .set({ sourceChecksumSha256: "f".repeat(64) })
      .where(eq(schema.drumAnalyses.stemAssetId, donorDrumStem.id));
    const staleLibrarySummaryB = (await service.listTracks({ ownerId: OWNER }))
      .find((track) => track.id === trackB.id);
    assert.equal(staleLibrarySummaryB?.analysis?.isolatedDrumTempo, null,
      "a donor with stale source provenance cannot influence picker tempo or preload");
    await db.db.update(schema.drumAnalyses)
      .set({ sourceChecksumSha256: sourceAssetB.checksumSha256 })
      .where(eq(schema.drumAnalyses.stemAssetId, donorDrumStem.id));
    assert.deepEqual(analysisB?.downbeatGridMs, [0, 2000],
      "the session endpoint exposes persisted downbeats only on the current analysis beat grid");
    assert.equal(analysisB?.downbeatConfidence, 0.9);
    await db.db.update(schema.sourceAnalyses).set({ downbeatConfidence: 0.64 })
      .where(eq(schema.sourceAnalyses.sourceAssetId, sourceB));
    const weakDownbeatAnalysis = await sessions.sessionTrackAnalysis(OWNER, trackB.id);
    assert.equal(weakDownbeatAnalysis?.downbeatGridMs, null,
      "persisted candidate positions are suppressed when downbeat confidence falls below the bar-action threshold");
    assert.equal(weakDownbeatAnalysis?.downbeatConfidence, 0.64);
    await db.db.update(schema.sourceAnalyses).set({ downbeatConfidence: 0.9 })
      .where(eq(schema.sourceAnalyses.sourceAssetId, sourceB));
    assert.deepEqual(analysisB?.vocalActivityStartsMs, [{ startMs: 250, confidence: 0.92 }],
      "session analysis exposes only current-checksum vocal activity that ends inside the source and stem");
    assert.deepEqual(analysisB?.vocalActivityIntervals, [{
      startMs: 250, endMs: 850, confidence: 0.92,
    }], "session analysis preserves current-checksum activity duration while rejecting out-of-range intervals");
    assert.deepEqual(analysisB?.voicedPhraseStartsMs, [{ startMs: 1_100, confidence: 0.7 }],
      "pitch-continuity phrase starts remain distinct and source-bounded");
    assert.deepEqual(analysisB?.voicedPhraseIntervals, [{
      startMs: 1_100, endMs: 1_900, confidence: 0.7,
    }], "live matching can use full pitch-continuity extents, not only their starts");

    // Exercise the actual persisted session payload and live-swap offset with
    // exact, current isolated-drum events. The synthetic 300 BPM grid keeps
    // this a bounded timing-contract fixture, not a claim about song quality.
    const drumGrid = Array.from({ length: 9 }, (_, index) => index * 200);
    const drumGridJson = JSON.stringify(drumGrid);
    for (const sourceAssetId of [sourceA, sourceB]) {
      await db.db.update(schema.sourceAnalyses).set({
        bpm: 300,
        bpmConfidence: 0.8,
        beatGrid: drumGridJson,
        beatConfidence: 0.9,
      }).where(eq(schema.sourceAnalyses.sourceAssetId, sourceAssetId));
    }
    await db.db.update(schema.drumAnalyses).set({
      bpm: 300,
      bpmConfidence: 0.95,
      beatGrid: drumGridJson,
      beatConfidence: 0.95,
    }).where(eq(schema.drumAnalyses.id, drumTempoAnalysisRow.id));

    const trackADetail = await service.getTrack(OWNER, trackA.id);
    const recipientDrumStem = trackADetail?.stems.find((stem) => stem.stemType === "drums");
    assert.ok(recipientDrumStem, "the recipient has an exact separated drum stem");
    const [recipientDrumStemRecord] = await db.db.select().from(schema.stemAssets)
      .where(eq(schema.stemAssets.id, recipientDrumStem.id)).limit(1);
    assert.ok(recipientDrumStemRecord);
    const [previousRecipientDrumAnalysis] = await db.db.select().from(schema.drumAnalyses)
      .where(eq(schema.drumAnalyses.stemAssetId, recipientDrumStem.id)).limit(1);
    const recipientDrumValues = {
      projectId: trackA.studioProjectId,
      sourceAssetId: sourceA,
      stemAssetId: recipientDrumStem.id,
      status: "complete",
      stage: "complete",
      idempotencyKey: `session-live-groove:${randomUUID()}`,
      analysisEngine: LOCAL_DRUM_ANALYSIS_ENGINE,
      analysisEngineVersion: LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: sourceAssetA.checksumSha256!,
      stemChecksumSha256: recipientDrumStemRecord.checksumSha256,
      bpm: 300,
      bpmConfidence: 0.95,
      beatGrid: drumGridJson,
      beatConfidence: 0.95,
    };
    const [recipientDrumAnalysisRow] = previousRecipientDrumAnalysis
      ? await db.db.update(schema.drumAnalyses).set(recipientDrumValues)
        .where(eq(schema.drumAnalyses.id, previousRecipientDrumAnalysis.id)).returning()
      : await db.db.insert(schema.drumAnalyses).values(recipientDrumValues).returning();
    assert.ok(recipientDrumAnalysisRow);
    const previousRecipientDrumEvents = await db.db.select().from(schema.drumEvents)
      .where(eq(schema.drumEvents.drumAnalysisId, recipientDrumAnalysisRow.id));
    const previousDonorDrumEvents = await db.db.select().from(schema.drumEvents)
      .where(eq(schema.drumEvents.drumAnalysisId, drumTempoAnalysisRow.id));
    await db.db.delete(schema.drumEvents)
      .where(eq(schema.drumEvents.drumAnalysisId, recipientDrumAnalysisRow.id));
    await db.db.delete(schema.drumEvents)
      .where(eq(schema.drumEvents.drumAnalysisId, drumTempoAnalysisRow.id));
    await db.db.insert(schema.drumEvents).values([
      ...drumGrid.slice(0, -1).map((timestampMs, eventIndex) => ({
        drumAnalysisId: recipientDrumAnalysisRow.id,
        eventIndex,
        timestampMs,
        strength: 1,
        confidence: 0.95,
      })),
      ...drumGrid.slice(0, -1).map((timestampMs, eventIndex) => ({
        drumAnalysisId: drumTempoAnalysisRow.id,
        eventIndex,
        timestampMs: timestampMs + 20,
        strength: 1,
        confidence: 0.95,
      })),
    ]);
    t.after(async () => {
      await db.db.delete(schema.drumEvents)
        .where(eq(schema.drumEvents.drumAnalysisId, recipientDrumAnalysisRow.id));
      await db.db.delete(schema.drumEvents)
        .where(eq(schema.drumEvents.drumAnalysisId, drumTempoAnalysisRow.id));
      if (previousRecipientDrumEvents.length > 0) {
        await db.db.insert(schema.drumEvents).values(previousRecipientDrumEvents);
      }
      if (previousDonorDrumEvents.length > 0) {
        await db.db.insert(schema.drumEvents).values(previousDonorDrumEvents);
      }
      if (previousRecipientDrumAnalysis) {
        await db.db.update(schema.drumAnalyses).set(previousRecipientDrumAnalysis)
          .where(eq(schema.drumAnalyses.id, previousRecipientDrumAnalysis.id));
      } else {
        await db.db.delete(schema.drumAnalyses)
          .where(eq(schema.drumAnalyses.id, recipientDrumAnalysisRow.id));
      }
    });

    const grooveSession = await sessions.createSession(OWNER, "Persisted live groove correction");
    try {
      const withRecipient = await sessions.addTrackToSession({
        ownerId: OWNER, sessionId: grooveSession.id, trackId: trackA.id,
      });
      const liveSwap = await sessions.recordStemSwap({
        ownerId: OWNER,
        sessionId: grooveSession.id,
        sessionTrackId: withRecipient.tracks[0]!.id,
        stemType: "drums",
        toTrackId: trackB.id,
        atSeconds: 0,
      });
      assert.deepEqual({
        recipient: liveSwap.tracks[0]?.analysis?.isolatedDrumTempo?.beatConfidence,
        donor: liveSwap.swaps[0]?.donorTrack?.analysis?.isolatedDrumTempo?.beatConfidence,
      }, { recipient: 0.95, donor: 0.95 });
      assert.equal(liveSwap.swaps[0]?.grooveCorrection?.status, "measured",
        JSON.stringify(liveSwap.swaps[0]?.grooveCorrection));
      assert.equal(liveSwap.swaps[0]?.grooveCorrection?.correctionMs, -20,
        "the returned persisted swap uses exact same-role event evidence to correct its beat-grid phase");
      assert.equal(liveSwap.swaps[0]?.grooveCorrection?.comparedOnsets, 8);
      await db.db.update(schema.drumAnalyses).set({ stemChecksumSha256: "stale-stem-checksum" })
        .where(eq(schema.drumAnalyses.id, drumTempoAnalysisRow.id));
      const staleLiveSwap = await sessions.getSession(OWNER, grooveSession.id);
      assert.equal(staleLiveSwap?.swaps[0]?.grooveCorrection?.status, "unavailable",
        "stale donor stem evidence cannot continue steering a saved live swap");
      assert.match(staleLiveSwap?.swaps[0]?.grooveCorrection?.reason ?? "", /provenance is not current/i);
      await db.db.update(schema.drumAnalyses).set({
        stemChecksumSha256: donorDrumStemRecord.checksumSha256,
      }).where(eq(schema.drumAnalyses.id, drumTempoAnalysisRow.id));
    } finally {
      await sessions.deleteSession(OWNER, grooveSession.id);
    }

    const session = await sessions.createSession(OWNER, "Persisted vocal entry");
    try {
      const withRecipient = await sessions.addTrackToSession({ ownerId: OWNER, sessionId: session.id, trackId: trackA.id });
      const withDonorSwap = await sessions.recordStemSwap({
        ownerId: OWNER,
        sessionId: session.id,
        sessionTrackId: withRecipient.tracks[0].id,
        stemType: "vocals",
        toTrackId: trackB.id,
        atSeconds: 1,
        donorEntryOffsetMs: 1_100,
      });
      assert.deepEqual(withDonorSwap.swaps[0]?.donorTrack?.analysis?.voicedPhraseStartsMs,
        [{ startMs: 1_100, confidence: 0.7 }],
        "the selected donor's measured entry points are available through the persisted session swap response");
      assert.equal(withDonorSwap.swaps[0]?.donorEntryOffsetMs, 1_100);
    } finally {
      await sessions.deleteSession(OWNER, session.id);
    }

    const tempo = sessionLogic.tempoCompatibility(analysisA?.bpm ?? null, analysisB?.bpm ?? null);
    assert.equal(tempo.compatible, true, "128.5 → 129 is close");
    const key = sessionLogic.keyCompatibility(analysisA?.musicalKey ?? null, analysisB?.musicalKey ?? null);
    assert.equal(key.relationship, "relative", "A minor ↔ C major");
    const alignment = sessionLogic.beatAlignedTransitionStart(analysisA?.beatGridMs ?? null, analysisB?.beatGridMs ?? null, 100, "beat");
    assert.equal(alignment.ok, true, "both grids verified → aligned start available");
  } finally {
    await db.db.delete(schema.vocalAnalyses).where(eq(schema.vocalAnalyses.id, vocalAnalysisRow.id));
  }
});

test("track curation: rating and labels persist, normalise, and round-trip", async () => {
  // Rating rounds/clamps into 0..5.
  const rated = await service.updateTrackCuration(OWNER, trackA.id, { rating: 4.6 });
  assert.notEqual(rated, null);
  assert.equal(rated!.rating, 5);
  assert.equal((await service.updateTrackCuration(OWNER, trackA.id, { rating: -3 }))!.rating, 0);
  // Labels normalise: trim, case-insensitive dedupe, order preserved.
  const labelled = await service.updateTrackCuration(OWNER, trackA.id, { labels: ["  Driving ", "driving", "Synthwave"] });
  assert.notEqual(labelled, null);
  assert.deepEqual(labelled!.labels, ["Driving", "Synthwave"]);
  // Bad input is rejected, unknown tracks are null, and nothing silently clamps.
  assert.equal(await service.updateTrackCuration(OWNER, trackA.id, { labels: "nope" as unknown }), null);
  assert.equal(await service.updateTrackCuration(OWNER, "00000000-0000-4000-8000-000000000000", { rating: 3 }), null);
  // Curation surfaces in the track views the player and HOME render.
  await service.updateTrackCuration(OWNER, trackA.id, { rating: 4 });
  const detail = await service.getTrack(OWNER, trackA.id);
  assert.equal(detail!.rating, 4);
  assert.deepEqual(detail!.labels, ["Driving", "Synthwave"]);
  const listing = await service.listTracks({ ownerId: OWNER, search: "" });
  const listed = listing.find((track) => track.id === trackA.id);
  assert.equal(listed!.rating, 4);
  assert.deepEqual(listed!.labels, ["Driving", "Synthwave"]);
});

test("smart collections: CRUD with strict validation, evaluated live over real tracks", async () => {
  await service.updateTrackCuration(OWNER, trackA.id, { rating: 5 });
  await service.updateTrackCuration(OWNER, trackB.id, { rating: 1, labels: [] });
  const created = await service.createSmartCollection(OWNER, {
    name: "Favourites",
    match: "all",
    rules: [{ field: "rating", op: ">=", value: 4 }],
  });
  assert.notEqual(created, null);
  assert.equal(created!.name, "Favourites");
  assert.deepEqual(created!.rules, [{ field: "rating", op: ">=", value: 4 }]);

  // The stored collection evaluates over real track summaries.
  const { evaluateCollection } = await import("./collections");
  const listing = await service.listTracks({ ownerId: OWNER, search: "" });
  const matches = listing.filter((track) =>
    evaluateCollection(
      {
        id: track.id,
        title: track.title,
        artist: track.artist,
        addedAtMs: Date.parse(track.addedAt),
        playCount: track.playCount,
        durationSeconds: track.durationSeconds,
        rating: track.rating,
        labels: track.labels,
      },
      created!,
      Date.now(),
    ),
  );
  assert.ok(matches.some((track) => track.id === trackA.id), "5-star track matches");
  assert.ok(!matches.some((track) => track.id === trackB.id), "1-star track does not");

  // Invalid rules never persist.
  assert.equal(await service.createSmartCollection(OWNER, { name: "Bad", match: "all", rules: [{ field: "nope", op: "is", value: "x" }] }), null);
  assert.equal(await service.createSmartCollection(OWNER, { name: "Bad", match: "xor" as "all", rules: [] }), null);

  // Update, list, delete — and deletes are idempotent-false.
  const updated = await service.updateSmartCollection(OWNER, created!.id, { match: "any", rules: [{ field: "label", op: "is", value: "driving" }] });
  assert.notEqual(updated, null);
  assert.equal(updated!.match, "any");
  const listed = await service.listSmartCollections(OWNER);
  assert.equal(listed.length, 1);
  assert.equal(await service.deleteSmartCollection(OWNER, created!.id), true);
  assert.equal(await service.deleteSmartCollection(OWNER, created!.id), false);
  assert.equal((await service.listSmartCollections(OWNER)).length, 0);
});

test("library intake preserves embedded title, artist, and album tags for audio backups", async () => {
  const plainPath = path.join(root!, "tag-source.wav");
  const taggedPath = path.join(root!, "tagged-library-audio.wav");
  writeWav(plainPath, 2, 330);
  const ffmpeg = await requireTool("ffmpeg");
  const tagged = spawnSync(ffmpeg.path, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    plainPath,
    "-metadata",
    "title=Embedded Title",
    "-metadata",
    "artist=Embedded Artist",
    "-metadata",
    "album=Embedded Album",
    "-c:a",
    "copy",
    "-y",
    taggedPath,
  ], { encoding: "utf8" });
  assert.equal(tagged.status, 0, tagged.stderr);
  const probed = await probeAudio(taggedPath);
  assert.deepEqual(probed.tags, {
    title: "Embedded Title",
    artist: "Embedded Artist",
    album: "Embedded Album",
  });
  const exactAudioChecksum = await checksumFile(taggedPath);
  const imported = await service.addTrackFromAudioFile({
    ownerId: OTHER,
    filePath: taggedPath,
    filename: "01 - Filename Artist - Filename Title.wav",
    mimeType: "audio/wav",
  });
  assert.equal(imported.track.title, "Embedded Title");
  assert.equal(imported.track.artist, "Embedded Artist");
  assert.equal(imported.track.album, "Embedded Album");
  const [storedTrack] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, imported.track.id)).limit(1);
  assert.equal(storedTrack.sourceChecksumSha256, exactAudioChecksum,
    "tag extraction must not transcode or replace the original audio bytes");
});

test("audio backup restore creates a playable local library track and skips the same audio on retry", async () => {
  const fixturePath = path.join(root!, "audio-backup-round-trip.wav");
  writeWav(fixturePath, 2, 440);
  const audioBytes = statSync(fixturePath).size;
  const audioChecksum = await checksumFile(fixturePath);
  const backupTrackId = randomUUID();
  const backupPath = `audio/Restore Artist/Restore Album/${backupTrackId} - Restored Session.wav`;
  const manifestBytes = Buffer.from(createAudioBackupCsv([{
    trackId: backupTrackId,
    title: "Restored Session",
    artist: "Restore Artist",
    album: "Restore Album",
    durationSeconds: 2,
    codec: "pcm_s16le",
    originalFilename: "restored-session.wav",
    archivePath: backupPath,
    fileSizeBytes: audioBytes,
    checksumSha256: audioChecksum,
  }]));
  const archive = await createVerifiedAudioBackupZip([
    {
      name: backupPath,
      bytes: audioBytes,
      sha256: audioChecksum,
      open: async () => createReadStream(fixturePath),
    },
    {
      name: "manifest.csv",
      bytes: manifestBytes.length,
      sha256: createHash("sha256").update(manifestBytes).digest("hex"),
      open: async () => Readable.from([manifestBytes]),
    },
  ]);

  try {
    const restoreOne = async (row: {
      originalFilename: string;
      title: string;
      artist: string;
      album: string;
    }, filePath: string) => service.addTrackFromAudioFile({
      ownerId: RESTORE_OWNER,
      filePath,
      filename: row.originalFilename,
      mimeType: "audio/wav",
      title: row.title,
      artist: row.artist,
      album: row.album,
      prepareSeparation: false,
    });

    const firstRestore = await restoreVerifiedAudioBackupZip(archive.path, restoreOne);
    const firstImport = firstRestore.results[0];
    assert.ok(firstImport, "the verified archive imports one library track");
    assert.equal(firstImport.created, true);
    assert.equal(firstImport.track.title, "Restored Session");
    assert.equal(firstImport.track.artist, "Restore Artist");
    assert.equal(firstImport.track.album, "Restore Album");
    assert.equal(firstImport.track.durationSeconds, 2);

    const [storedTrack] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, firstImport.track.id)).limit(1);
    assert.ok(storedTrack);
    const [storedSource] = await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id, storedTrack.sourceAssetId)).limit(1);
    assert.ok(storedSource);
    const trackDetail = await service.getTrack(RESTORE_OWNER, firstImport.track.id);
    assert.ok(trackDetail);
    assert.equal(trackDetail.playback.kind, "source", "the player resolves the restored track to its original audio");
    assert.deepEqual(trackDetail.playback.assetIds, [storedSource.id]);
    assert.equal(storedSource.checksumSha256, audioChecksum);
    assert.equal(storedSource.sampleRate, 44100);
    assert.equal(storedSource.channels, 1);
    assert.equal(storedSource.fileSizeBytes, audioBytes);

    const storedAudioPath = getStorage().getLocalPath(storedSource.storageKey);
    assert.ok(storedAudioPath, "the restored source uses the app's local audio storage");
    assert.deepEqual(readFileSync(storedAudioPath), readFileSync(fixturePath), "restore preserves the exact original WAV bytes");

    const processingRows = await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId, storedSource.id));
    assert.equal(processingRows.length, 0, "archive restore does not silently enqueue heavy processing");

    const retry = await restoreVerifiedAudioBackupZip(archive.path, restoreOne);
    assert.equal(retry.results[0].created, false, "replaying a partially completed restore is idempotent by content");
    assert.equal((await service.listTracks({ ownerId: RESTORE_OWNER })).length, 1);
  } finally {
    await archive.dispose();
  }
});

test("a converted local track survives library, backup ZIP, session, Studio, and export handoff", async (context) => {
  const routeOwner = (await import("../local-context")).LOCAL_OWNER_ID;
  const conversionsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/conversions/route.ts",
    import.meta.url,
  ).href);
  const tracksRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/tracks/route.ts",
    import.meta.url,
  ).href);
  const backupRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/audio-backup/route.ts",
    import.meta.url,
  ).href);

  const options = await conversionsRoute.GET();
  const formats = (await options.json() as { formats: Array<{ id: string; available: boolean }> }).formats;
  if (!formats.some((format) => format.id === "flac" && format.available)) {
    context.skip("FFmpeg and its FLAC encoder are required for the conversion-route integration test.");
    return;
  }

  const sourcePath = path.join(root!, "converted-audio-backup-source.wav");
  writeWav(sourcePath, 1, 440);
  const originalBytes = readFileSync(sourcePath);
  const originalChecksum = createHash("sha256").update(originalBytes).digest("hex");
  const upload = new FormData();
  upload.append("file", new File([originalBytes], "Backup handoff source.wav", { type: "audio/wav" }));
  upload.append("title", "Converted Backup Handoff");
  upload.append("artist", "Integration Artist");
  upload.append("album", "Integration Album");

  const intakeResponse = await tracksRoute.POST(new Request("http://localhost/api/library/tracks", {
    method: "POST",
    body: upload,
  }));
  assert.equal(intakeResponse.status, 201, await intakeResponse.clone().text());
  const intake = await intakeResponse.json() as { track: { id: string } };
  const originalTrackId = intake.track.id;

  const conversionResponse = await conversionsRoute.POST(new Request("http://localhost/api/library/conversions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      trackId: originalTrackId,
      format: "flac",
      bitrate: 192,
      rightsReviewed: true,
    }),
  }));
  assert.ok([200, 202].includes(conversionResponse.status), await conversionResponse.clone().text());
  const conversion = await conversionResponse.json() as { id: string };

  const { libraryConversionJobs } = await import("@workspace/db/waveyardSchema");
  let completedJob: typeof libraryConversionJobs.$inferSelect | undefined;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    [completedJob] = await db.db.select().from(libraryConversionJobs)
      .where(eq(libraryConversionJobs.id, conversion.id)).limit(1);
    assert.ok(completedJob, "the conversion route persisted a durable job");
    if (completedJob.status === "complete" || completedJob.status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(completedJob?.status, "complete", completedJob?.errorMessage ?? "conversion completes before the integration-test deadline");
  assert.ok(completedJob.convertedTrackId, "the completed job links the converted library track");

  const libraryResponse = await tracksRoute.GET(new Request("http://localhost/api/library/tracks"));
  assert.equal(libraryResponse.status, 200);
  const library = await libraryResponse.json() as { tracks: Array<{ id: string }> };
  assert.ok(library.tracks.some((track) => track.id === completedJob!.convertedTrackId),
    "the converted track is visible through the authenticated library route");
  assert.ok(library.tracks.some((track) => track.id === originalTrackId),
    "the original remains in the library beside its conversion");
  assert.deepEqual(readFileSync(sourcePath), originalBytes, "conversion leaves the generated source file byte-identical");
  assert.equal(await checksumFile(sourcePath), originalChecksum);

  const [originalRow] = await db.db.select().from(schema.tracks)
    .where(eq(schema.tracks.id, originalTrackId)).limit(1);
  assert.ok(originalRow);
  const [originalSource] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, originalRow.sourceAssetId)).limit(1);
  assert.ok(originalSource);
  const storedOriginalPath = getStorage().getLocalPath(originalSource.storageKey);
  assert.ok(storedOriginalPath, "the original remains addressable in private local storage");
  assert.deepEqual(readFileSync(storedOriginalPath), originalBytes, "the original stored asset remains byte-identical");

  const backupResponse = await backupRoute.GET(new Request(
    `http://localhost/api/library/audio-backup?ids=${completedJob.convertedTrackId}`,
  ));
  assert.equal(backupResponse.status, 200, await backupResponse.clone().text());
  assert.match(backupResponse.headers.get("content-type") ?? "", /application\/zip/i);
  const archivePath = path.join(root!, "converted-track-audio-backup.zip");
  writeFileSync(archivePath, Buffer.from(await backupResponse.arrayBuffer()));

  const [convertedRow] = await db.db.select().from(schema.tracks)
    .where(eq(schema.tracks.id, completedJob.convertedTrackId)).limit(1);
  assert.ok(convertedRow);
  const [convertedSource] = await db.db.select().from(schema.sourceAssets)
    .where(eq(schema.sourceAssets.id, convertedRow.sourceAssetId)).limit(1);
  assert.ok(convertedSource);
  const storedConvertedPath = getStorage().getLocalPath(convertedSource.storageKey);
  assert.ok(storedConvertedPath, "the converted audio is in private local storage");
  const convertedBytes = readFileSync(storedConvertedPath);
  const convertedChecksum = createHash("sha256").update(convertedBytes).digest("hex");
  assert.equal(convertedSource.checksumSha256, convertedChecksum);

  const verifiedBackup = await restoreVerifiedAudioBackupZip(archivePath, async (manifest, extractedPath) => ({
    manifest,
    bytes: readFileSync(extractedPath),
  }));
  assert.equal(verifiedBackup.results.length, 1);
  const [backupEntry] = verifiedBackup.results;
  assert.ok(backupEntry);
  assert.equal(backupEntry.manifest.trackId, completedJob.convertedTrackId);
  assert.equal(backupEntry.manifest.codec, "flac");
  assert.equal(backupEntry.manifest.fileSizeBytes, convertedBytes.length);
  assert.equal(backupEntry.manifest.sha256, convertedChecksum, "the manifest records the converted file's SHA-256");
  assert.deepEqual(backupEntry.bytes, convertedBytes, "the downloaded ZIP contains the exact converted file bytes");

  const { LOCAL_OWNER_ID } = await import("@workspace/db/schema");
  const passthroughRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/stems/passthrough/route.ts",
    import.meta.url,
  ).href);
  const sessionsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/sessions/route.ts",
    import.meta.url,
  ).href);
  const sessionRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/route.ts",
    import.meta.url,
  ).href);
  const sessionTracksRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/tracks/route.ts",
    import.meta.url,
  ).href);
  const handoffRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/studio-handoff/route.ts",
    import.meta.url,
  ).href);
  const remixRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",
    import.meta.url,
  ).href);
  const versionsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",
    import.meta.url,
  ).href);
  const exportMediaRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/exports/[id]/media/route.ts",
    import.meta.url,
  ).href);

  // Conversion intentionally does not start expensive separation. Model the
  // explicit full-source fallback after a failed/deferred separation so this
  // test proves the converted bytes reach Studio without claiming they are stems.
  await db.db.insert(schema.processingJobs).values({
    projectId: convertedRow.projectId,
    sourceAssetId: convertedSource.id,
    type: "separation",
    status: "failed",
    stage: "failed",
    idempotencyKey: `conversion-studio-handoff-${randomUUID()}`,
    model: "integration-fixture",
    requestedDevice: "cpu",
    resolvedDevice: "cpu",
    errorMessage: "Separation is deliberately unavailable in this conversion handoff fixture.",
  });
  const passthroughResponse = await passthroughRoute.POST(new Request("http://localhost/api/stems/passthrough", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sourceAssetId: convertedSource.id }),
  }));
  assert.equal(passthroughResponse.status, 201, await passthroughResponse.clone().text());
  const { stem: passthroughStem } = await passthroughResponse.json() as {
    stem: { id: string; stemType: string; engine: string; checksumSha256: string };
  };
  assert.equal(passthroughStem.stemType, "source");
  assert.equal(passthroughStem.engine, "passthrough-unseparated");
  assert.equal(passthroughStem.checksumSha256, convertedChecksum);

  const createdSessionResponse = await sessionsRoute.POST(new Request("http://localhost/api/library/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Converted track Studio handoff" }),
  }));
  assert.equal(createdSessionResponse.status, 201, await createdSessionResponse.clone().text());
  const { session: createdSession } = await createdSessionResponse.json() as { session: { id: string } };
  const sessionParams = { params: Promise.resolve({ id: createdSession.id }) };
  const addedTrackResponse = await sessionTracksRoute.POST(new Request(
    `http://localhost/api/library/sessions/${createdSession.id}/tracks`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trackId: completedJob.convertedTrackId }),
    },
  ), sessionParams);
  assert.equal(addedTrackResponse.status, 201, await addedTrackResponse.clone().text());

  const reopenedSessionResponse = await sessionRoute.GET(
    new Request(`http://localhost/api/library/sessions/${createdSession.id}`),
    sessionParams,
  );
  assert.equal(reopenedSessionResponse.status, 200);
  const { session: reopenedSession } = await reopenedSessionResponse.json() as {
    session: { tracks: Array<{ id: string; track: { id: string } }> };
  };
  assert.equal(reopenedSession.tracks.length, 1, "reopening the saved session restores its converted track");
  assert.equal(reopenedSession.tracks[0].track.id, completedJob.convertedTrackId);

  const handoffResponse = await handoffRoute.POST(new Request(
    `http://localhost/api/library/sessions/${createdSession.id}/studio-handoff`,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  ), sessionParams);
  assert.equal(handoffResponse.status, 201, await handoffResponse.clone().text());
  const { handoff } = await handoffResponse.json() as {
    handoff: { projectId: string; remixSessionId: string; preservedSwapCount: number };
  };
  assert.equal(handoff.preservedSwapCount, 0);

  const remixParams = { params: Promise.resolve({ id: handoff.remixSessionId }) };
  const reopenedRemixResponse = await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`),
    remixParams,
  );
  assert.equal(reopenedRemixResponse.status, 200);
  const reopenedRemix = await reopenedRemixResponse.json() as {
    tracks: Array<{ clips: Array<{ stemAssetId: string }> }>;
  };
  assert.ok(reopenedRemix.tracks.some((track) =>
    track.clips.some((clip) => clip.stemAssetId === passthroughStem.id),
  ), "Studio reopening retains the converted audio's explicit full-source clip");

  const versionResponse = await versionsRoute.POST(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}/versions`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Converted source export check" }),
    },
  ), remixParams);
  assert.equal(versionResponse.status, 201, await versionResponse.clone().text());
  const { version } = await versionResponse.json() as { version: { id: string } };
  const [exportJob] = await db.db.insert(schema.exportJobs).values({
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    requestedById: LOCAL_OWNER_ID,
    idempotencyKey: `converted-studio-export-${randomUUID()}`,
    format: "wav",
    sampleRate: 44_100,
    channels: 2,
  }).returning();
  const { handleExportJob } = await import("../worker-local/export");
  await handleExportJob({
    exportJobId: exportJob.id,
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    format: "wav",
  });
  const [completedExport] = await db.db.select().from(schema.exportJobs)
    .where(eq(schema.exportJobs.id, exportJob.id)).limit(1);
  assert.equal(completedExport.status, "complete",
    completedExport.errorMessage ?? "the persisted converted-source Studio composition renders");
  const exportMediaResponse = await exportMediaRoute.GET(
    new Request(`http://localhost/api/exports/${exportJob.id}/media?download=1`),
    { params: Promise.resolve({ id: exportJob.id }) },
  );
  assert.equal(exportMediaResponse.status, 200);
  const exportPath = path.join(root!, "converted-source-studio-export.wav");
  writeFileSync(exportPath, Buffer.from(await exportMediaResponse.arrayBuffer()));
  const rendered = await probeAudio(exportPath);
  assert.equal(rendered.sampleRate, 44_100);
  assert.equal(rendered.channels, 2);
  assert.ok(Math.abs(rendered.durationSeconds - 1) <= 0.1,
    `the Studio export retains the converted source duration (${rendered.durationSeconds}s)`);
  assert.ok(statSync(exportPath).size > 44, "the downloaded Studio export contains audio frames");
  const decodedExportPath = path.join(root!, "converted-source-studio-export.pcm");
  const ffmpeg = await requireTool("ffmpeg");
  const decodedExport = spawnSync(ffmpeg.path, [
    "-v", "error",
    "-nostdin",
    "-i", exportPath,
    "-map", "0:a:0",
    "-c:a", "pcm_s16le",
    "-f", "s16le",
    decodedExportPath,
  ], { encoding: "utf8", timeout: 30_000 });
  assert.equal(decodedExport.status, 0,
    `the downloaded Studio WAV decodes to PCM: ${(decodedExport.stdout ?? "") + (decodedExport.stderr ?? "")}`);
  const renderedPcm = readFileSync(decodedExportPath);
  assert.equal(renderedPcm.length, rendered.sampleRate * rendered.channels * 2,
    "the full one-second stereo export contains the expected decoded PCM frames");
  let peakSample = 0;
  for (let offset = 0; offset < renderedPcm.length; offset += 2) {
    peakSample = Math.max(peakSample, Math.abs(renderedPcm.readInt16LE(offset)));
  }
  assert.ok(peakSample > 100, "the exported source fallback contains non-silent PCM samples");
});

// Keep this after the shared-fixture checks, which intentionally count the first
// intake's rows. Requires the running preview, Chromium and pinned Kim model:
// WAVEYARD_RUN_REAL_LIBRARY_RETRY=1 pnpm --filter @workspace/scripts exec tsx --test <absolute path to this file>
test("library retry action completes its original job through the real stem worker", {
  skip: process.env.WAVEYARD_RUN_REAL_LIBRARY_RETRY !== "1",
  timeout: 180_000,
}, async t => {
  assert.ok(client && root);
  const { verifyLibraryRetryWithRealWorker } = await import("./retry-worker-acceptance.test-helper");
  const result = await verifyLibraryRetryWithRealWorker({
    database: db.db, client, directory: root, addTrack: service.addTrackFromAudioFile,
  });
  t.diagnostic(`Real library retry: ${result.separation.privateOutputCount} stems on ${result.separation.resolvedDevice} in ${result.performance.elapsedMs} ms; one-second synthetic input, not Windows or separation-quality evidence.`);
});

test("library default four-stem retry reaches real live-mixing controls", {
  skip: process.env.WAVEYARD_RUN_REAL_LIBRARY_RETRY !== "1",
  timeout: 1_260_000,
}, async t => {
  assert.ok(client && root);
  const { verifyLibraryRetryWithRealWorker } = await import("./retry-worker-acceptance.test-helper");
  const realInputs = [
    process.env.WAVEYARD_REAL_LIBRARY_AUDIO_INPUT?.trim(),
    process.env.WAVEYARD_REAL_LIBRARY_INCOMING_AUDIO_INPUT?.trim(),
  ].filter((path): path is string => Boolean(path));
  const result = await verifyLibraryRetryWithRealWorker({
    database: db.db, client, directory: root, addTrack: service.addTrackFromAudioFile,
    recipe: "default-four-stem",
    audioInputPath: process.env.WAVEYARD_REAL_LIBRARY_AUDIO_INPUT?.trim() || undefined,
    incomingAudioInputPath: process.env.WAVEYARD_REAL_LIBRARY_INCOMING_AUDIO_INPUT?.trim() || undefined,
  });
  t.diagnostic(`Default-recipe library retry and transition: ${JSON.stringify(result)}. ${realInputs.length}/2 source files were supplied as real audio; remaining files are four-second synthetic controls. Pinned CPU execution and UI routing do not establish subjective separation quality or Windows performance.`);
});

// Exercises a generated, non-DRM AAC stream in an M4A container through the
// same default four-model CPU path, persisted outputs, and real mixer controls.
// Opt in separately so this does not run two long four-model jobs by default.
test("AAC/M4A library import creates a playable isolated four-stem mix", {
  skip: process.env.WAVEYARD_RUN_REAL_LIBRARY_M4A !== "1",
  timeout: 720_000,
}, async t => {
  assert.ok(client && root);
  const { verifyLibraryRetryWithRealWorker } = await import("./retry-worker-acceptance.test-helper");
  const result = await verifyLibraryRetryWithRealWorker({
    database: db.db,
    client,
    directory: root,
    addTrack: service.addTrackFromAudioFile,
    recipe: "default-four-stem",
    inputFormat: "m4a",
    withIncomingTrack: false,
  });
  assert.match(result.codecImport.container ?? "", /mov,mp4,m4a/i);
  assert.equal(result.codecImport.codec, "aac");
  assert.equal(result.codecImport.mimeType, "audio/mp4");
  assert.equal(result.codecImport.originalFilename, "Fixture - Library AAC acceptance.m4a");
  assert.equal(result.codecImport.sampleRate, 44_100);
  assert.equal(result.codecImport.channels, 2);
  assert.equal(result.codecImport.inputUnchanged, true);
  assert.deepEqual(result.separation.outputStemTypes, ["bass", "drums", "other", "vocals"]);
  assert.equal(result.separation.resolvedDevice, "cpu");
  assert.deepEqual(result.separation.completedModelPasses, FOUR_STEM_MODELS.map(model => model.id));
  assert.equal(result.separation.privateOutputCount, 4);
  assert.deepEqual(result.separation.isolatedStemTypes, ["bass", "drums", "other", "vocals"]);
  assert.equal(result.separation.subjectiveQualityAssessed, false);
  assert.equal(result.performance.windowsPerformanceMeasured, false);
  t.diagnostic(`Codec/import evidence: ${JSON.stringify(result.codecImport)}. FFmpeg generated a disposable non-DRM AAC/M4A; the imported metadata matches ffprobe.`);
  t.diagnostic(`Separation/mixer evidence: ${JSON.stringify(result.separation)}. Four pinned CPU outputs were persisted, served privately, decoded by the live mixer, and each isolation control muted the other three. Subjective separation quality was not assessed.`);
  t.diagnostic(`Performance evidence: ${JSON.stringify(result.performance)}. This Linux CPU duration is not Windows performance evidence.`);
});

// Opt-in real CPU load and HTTP latency measurement, using this suite's private
// PostgreSQL/storage. WAVEYARD_RUN_REAL_API_RESPONSIVENESS=1 enables it.
test("four-model separation keeps real library and session HTTP routes responsive", {
  skip: process.env.WAVEYARD_RUN_REAL_API_RESPONSIVENESS !== "1",
  timeout: 600_000,
}, async t => {
  assert.ok(root);
  const { verifyApiResponsivenessDuringSeparation } = await import("./api-responsiveness.test-helper");
  const result = await verifyApiResponsivenessDuringSeparation({
    database: db.db, directory: root, addTrack: service.addTrackFromAudioFile, port: await freePort(),
  });
  t.diagnostic(`Real routed HTTP responsiveness: ${JSON.stringify(result)}. Two-second synthetic input on Linux CPU; not Windows throughput or subjective audio-quality evidence.`);
});

// End-to-end control check: a prepared, audible session track stays usable
// while a different library track runs all four pinned CPU models.
test("live session controls remain usable during real four-model separation", {
  skip: process.env.WAVEYARD_RUN_REAL_LIVE_CONTROLS !== "1",
  timeout: 600_000,
}, async t => {
  assert.ok(root);
  const { createLiveControlsBrowserDriver } = await import("./live-controls-during-separation.test-helper");
  const { verifyApiResponsivenessDuringSeparation } = await import("./api-responsiveness.test-helper");
  const browserDriver = await createLiveControlsBrowserDriver();
  try {
    const result = await verifyApiResponsivenessDuringSeparation({
      database: db.db, directory: root, addTrack: service.addTrackFromAudioFile, port: await freePort(),
      liveSeparationHooks: {
        onPrepared: browserDriver.onPrepared,
        onVerifiedPhase: browserDriver.onVerifiedPhase,
        onCompleted: browserDriver.onCompleted,
      },
    });
    t.diagnostic(`Real worker/browser controls on Linux CPU: ${JSON.stringify(result)}. The playing track uses prepared test stems; the other track runs the pinned stems_4 worker. Not Windows throughput or separation-quality evidence.`);
  } finally {
    await browserDriver.close();
  }
});

// Reuses the exact already-separated, checksum-pinned September/Queen stems.
// This does not rerun separation; it proves the current session -> Studio ->
// PostgreSQL -> local export path and preserves the low-confidence fallback.
test("a real analyzed September vocal phrase persists through the Queen-bed export", {
  skip: process.env.WAVEYARD_REAL_SESSION_STEM_ACCEPTANCE !== "1",
  timeout: 360_000,
}, async t => {
  assert.ok(root);
  const manifestPath = path.join(repoRoot, "generated-artifacts/waveyard-real-world-acceptance/reversed-queen-bed-september-vocals-manifest.json");
  const analysisPath = path.join(repoRoot, "generated-artifacts/waveyard-real-world-acceptance/full-track-analysis.json");
  const previousReportPath = path.join(repoRoot, "generated-artifacts/waveyard-real-world-acceptance/september-vocals-over-queen-bed-report.json");
  assert.ok(existsSync(manifestPath) && existsSync(analysisPath) && existsSync(previousReportPath),
    "the existing real-stem manifest and analysis reports are required; do not rerun separation to satisfy this test");

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    vocals: {
      path: string;
      filename: string;
      stems: Record<string, string>;
      separation: { engine: string; recipeModel: string; models: Record<string, { id: string; sha256: string }> };
    };
    bed: {
      path: string;
      filename: string;
      stems: Record<string, string>;
      separation: { engine: string; recipeModel: string; models: Record<string, { id: string; sha256: string }> };
    };
  };
  const analysisReport = JSON.parse(readFileSync(analysisPath, "utf8")) as {
    tracks: Array<{
      filename: string;
      sourceChecksumSha256: string;
      analysisEngine: string;
      analysisEngineVersion: string;
      bpm: number | null;
      bpmConfidence: number | null;
      beatConfidence: number | null;
      musicalKey: string | null;
      keyConfidence: number | null;
      excerpt?: { beatGridMs?: number[] };
    }>;
  };
  const priorReport = JSON.parse(readFileSync(previousReportPath, "utf8")) as {
    sources: {
      vocals: { checksumSha256: string };
      bed: { checksumSha256: string };
    };
    stems: Array<{ stemType: string; checksumSha256: string }>;
    plan: {
      arrangement: {
        pairedBeatPhaseFit: { matchedBeats: number; comparedBeats: number; meanErrorMs: number; score: number; toleranceMs: number };
        baselineBeatPhaseFit: { matchedBeats: number; comparedBeats: number; meanErrorMs: number; score: number; toleranceMs: number };
        improvementRatio: number;
        warnings: string[];
      };
    };
  };
  const sourceSpecs = [
    {
      role: "vocals" as const,
      manifestSource: manifest.vocals,
      expectedSourceSha256: priorReport.sources.vocals.checksumSha256,
      stemTypes: ["vocals"],
    },
    {
      role: "bed" as const,
      manifestSource: manifest.bed,
      expectedSourceSha256: priorReport.sources.bed.checksumSha256,
      stemTypes: ["vocals", "drums", "bass", "other"],
    },
  ];
  const expectedStemChecksums = new Map([
    [`vocals:${manifest.vocals.stems.vocals}`, "2d8cb1ed15d1909df0253349c60690604f91ec5ad56dd31ae6ace6d540481a53"],
    [`vocals:${manifest.bed.stems.vocals}`, "633637f01a267f1fe43f2beb8e9efd23a4ed822d26784eb146fe97ce3740a44f"],
    [`drums:${manifest.bed.stems.drums}`, "dd572546aaafa38a05187cd83dd7f35f5badae71fd6c1efc5d912ef20c67fc14"],
    [`bass:${manifest.bed.stems.bass}`, "c872e9da615ce359ed5d08c7e51a3a9b5e617aaf8866b567fc8c01b70fdb5608"],
    [`other:${manifest.bed.stems.other}`, "13c498b7a54cd6689cbd372a16b34603fbd5d40008a22733594d6aad73d8f91c"],
  ]);
  const routeOwner = (await import("../local-context")).LOCAL_OWNER_ID;
  const seededTracks = new Map<string, { id: string; studioProjectId: string; sourceId: string; stemIds: Map<string, string> }>();
  for (const spec of sourceSpecs) {
    const sourcePath = path.join(repoRoot, spec.manifestSource.path);
    assert.ok(existsSync(sourcePath), `existing source file is available: ${spec.manifestSource.filename}`);
    assert.equal(await checksumFile(sourcePath), spec.expectedSourceSha256,
      `${spec.manifestSource.filename} matches its existing acceptance report`);
    const { track } = await service.addTrackFromAudioFile({
      ownerId: routeOwner,
      filePath: sourcePath,
      filename: spec.manifestSource.filename,
      mimeType: "audio/mpeg",
    });
    const [trackRow] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, track.id));
    assert.ok(trackRow);
    const [job] = await db.db.select().from(schema.processingJobs)
      .where(eq(schema.processingJobs.sourceAssetId, trackRow.sourceAssetId));
    assert.ok(job);
    const [source] = await db.db.select().from(schema.sourceAssets)
      .where(eq(schema.sourceAssets.id, trackRow.sourceAssetId));
    assert.ok(source);
    const analysis = analysisReport.tracks.find((entry) =>
      entry.sourceChecksumSha256 === source.checksumSha256,
    );
    assert.ok(analysis, `full-track analysis is checksum-bound to ${spec.manifestSource.filename}`);
    assert.equal(analysis.filename, path.basename(spec.manifestSource.path));
    await db.db.insert(schema.sourceAnalyses).values({
      projectId: track.studioProjectId,
      sourceAssetId: trackRow.sourceAssetId,
      status: "complete",
      stage: "complete",
      analysisEngine: analysis.analysisEngine,
      analysisEngineVersion: analysis.analysisEngineVersion,
      sourceChecksumSha256: source.checksumSha256,
      idempotencyKey: `real-session-stem-acceptance:${trackRow.sourceAssetId}`,
      bpm: analysis.bpm,
      bpmConfidence: analysis.bpmConfidence,
      beatConfidence: analysis.beatConfidence,
      musicalKey: analysis.musicalKey,
      keyConfidence: analysis.keyConfidence,
      beatGrid: analysis.excerpt?.beatGridMs ? JSON.stringify(analysis.excerpt.beatGridMs) : null,
    });
    const stemIds = new Map<string, string>();
    for (const stemType of spec.stemTypes) {
      const relativeStemPath = spec.manifestSource.stems[stemType];
      assert.ok(relativeStemPath, `${spec.role} ${stemType} path is in the existing manifest`);
      const stemPath = path.join(repoRoot, relativeStemPath);
      assert.ok(existsSync(stemPath), `existing separated stem is available: ${relativeStemPath}`);
      const expected = expectedStemChecksums.get(`${stemType}:${relativeStemPath}`);
      assert.ok(expected, `existing checksum is pinned for ${stemType} ${relativeStemPath}`);
      const checksumSha256 = await checksumFile(stemPath);
      assert.equal(checksumSha256, expected, `the existing ${stemType} WAV bytes match the prior acceptance report`);
      const metadata = await probeAudio(stemPath);
      assert.equal(metadata.sampleRate, 44_100);
      assert.equal(metadata.channels, 2);
      const storageKey = `real-session-acceptance/${trackRow.sourceAssetId}/${stemType}.wav`;
      await getStorage().putFile(storageKey, stemPath, "audio/wav");
      const [stem] = await db.db.insert(schema.stemAssets).values({
        projectId: track.studioProjectId,
        sourceAssetId: trackRow.sourceAssetId,
        separationJobId: job.id,
        stemType,
        engine: spec.manifestSource.separation.engine,
        model: spec.manifestSource.separation.models[stemType]!.id,
        modelVersion: spec.manifestSource.separation.models[stemType]!.sha256,
        storageKey,
        checksumSha256,
        durationSeconds: Math.round(metadata.durationSeconds),
        sampleRate: metadata.sampleRate,
        channels: metadata.channels,
        codec: "wav",
        format: "wav",
        fileSizeBytes: statSync(stemPath).size,
      }).returning();
      stemIds.set(stemType, stem.id);
    }
    seededTracks.set(spec.role, {
      id: track.id,
      studioProjectId: track.studioProjectId,
      sourceId: trackRow.sourceAssetId,
      stemIds,
    });
  }

  const vocals = seededTracks.get("vocals")!;
  const bed = seededTracks.get("bed")!;
  const queenAnalysis = analysisReport.tracks.find((entry) =>
    entry.sourceChecksumSha256 === priorReport.sources.bed.checksumSha256,
  )!;
  const septemberAnalysis = analysisReport.tracks.find((entry) =>
    entry.sourceChecksumSha256 === priorReport.sources.vocals.checksumSha256,
  )!;
  assert.equal(queenAnalysis.bpm, 109.957);
  assert.equal(queenAnalysis.bpmConfidence, 0.426);
  assert.equal(queenAnalysis.beatConfidence, 0.642);
  assert.equal(queenAnalysis.musicalKey, "C minor");
  assert.equal(queenAnalysis.keyConfidence, 0.168);
  assert.equal(septemberAnalysis.bpm, 126.048);
  assert.equal(septemberAnalysis.bpmConfidence, 0.697);
  assert.equal(septemberAnalysis.beatConfidence, 0.833);
  assert.deepEqual(priorReport.plan.arrangement.baselineBeatPhaseFit, {
    matchedBeats: 2,
    comparedBeats: 400,
    meanErrorMs: 1_176.795094423283,
    score: 0.004015682898264264,
    toleranceMs: 90,
  });
  const vocalStemPath = path.join(repoRoot, manifest.vocals.stems.vocals);
  const vocalPcm = await decodeMonoPcm(vocalStemPath);
  const vocalDurationMs = Math.floor(vocalPcm.length * 1_000 / ANALYSIS_PCM_RATE);
  const vocalFrames = normaliseVocalPitchFrames(
    detectVocalPitchFrames(vocalPcm),
    vocalDurationMs,
  );
  assert.ok(vocalFrames, "the exact checksum-pinned September vocal WAV produces validated pitch frames");
  const selectedVocalPhrase = segmentVocalPhrases(vocalFrames)
    .find(phrase => phrase.confidence >= 0.8 && phrase.endMs - phrase.startMs >= 1_000);
  assert.ok(selectedVocalPhrase,
    "the existing real September stem has a sustained, measured voiced-run entry for the persisted cue");

  const session = await sessionService.createSession(routeOwner, "Real September vocals over Queen bed");
  const sessionDetail = await sessionService.addTrackToSession({
    ownerId: routeOwner,
    sessionId: session.id,
    trackId: bed.id,
  });
  const sessionTrackId = sessionDetail.tracks[0].id;
  await sessionService.recordStemSwap({
    ownerId: routeOwner,
    sessionId: session.id,
    sessionTrackId,
    stemType: "vocals",
    toTrackId: vocals.id,
    toStemAssetId: vocals.stemIds.get("vocals"),
    atSeconds: 0,
    // Persist a start returned by Waveyard's production detector on the real
    // vocal WAV. This is a voiced-run candidate, not a lyric or section label.
    donorEntryOffsetMs: selectedVocalPhrase.startMs,
  });
  const handoff = await sessionService.sendSessionToStudio(routeOwner, session.id, [sessionTrackId]);
  assert.equal(handoff.preservedSwapCount, 1);
  assert.equal(handoff.appliedTransforms?.tempoBpm, null,
    "Queen's low-confidence BPM cannot authorize tempo changes");
  assert.equal(handoff.appliedTransforms?.key, null,
    "Queen's low-confidence key cannot authorize pitch changes");
  assert.match(handoff.appliedTransforms?.note ?? "", /below the confidence threshold/);
  assert.match(handoff.appliedTransforms?.note ?? "", /neutral 120 BPM grid default is not applied to the audio/);

  const remixRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts", import.meta.url,
  ).href);
  const params = { params: Promise.resolve({ id: handoff.remixSessionId }) };
  const reopenedResponse = await remixRoute.GET(
    new Request(`http://localhost/api/remixes/${handoff.remixSessionId}`), params,
  );
  assert.equal(reopenedResponse.status, 200);
  const reopened = await reopenedResponse.json();
  assert.equal(reopened.remix.tempoBpm, 120,
    "Studio keeps its neutral 120 BPM grid default, but no clip is marked for an audio tempo change");
  assert.equal(reopened.remix.targetKey, null);
  const persistedVocalClip = reopened.tracks
    .flatMap((track: { clips: Array<Record<string, unknown>> }) => track.clips)
    .find((clip: Record<string, unknown>) => clip.stemAssetId === vocals.stemIds.get("vocals"));
  assert.ok(persistedVocalClip);
  assert.equal(persistedVocalClip.sourceOffsetMs, selectedVocalPhrase.startMs,
    "the exact detector-derived vocal phrase start survives session save and Studio reopen");
  assert.equal(persistedVocalClip.tempoSyncEnabled, false);
  assert.equal(persistedVocalClip.keySyncEnabled, false);

  const versionsRoute = await import(new URL(
    "../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts", import.meta.url,
  ).href);
  const versionResponse = await versionsRoute.POST(new Request(
    `http://localhost/api/remixes/${handoff.remixSessionId}/versions`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Real Sep vocals over Queen bed" }) },
  ), params);
  assert.equal(versionResponse.status, 201);
  const { version } = await versionResponse.json();
  const [persistedVersion] = await db.db.select().from(schema.remixVersions)
    .where(eq(schema.remixVersions.id, version.id));
  assert.ok(persistedVersion);
  const [exportJob] = await db.db.insert(schema.exportJobs).values({
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    requestedById: routeOwner,
    idempotencyKey: `real-session-stem-acceptance:${randomUUID()}`,
    format: "wav",
    sampleRate: 44_100,
    channels: 2,
  }).returning();
  const { handleExportJob } = await import("../worker-local/export");
  await handleExportJob({
    exportJobId: exportJob.id,
    projectId: handoff.projectId,
    remixSessionId: handoff.remixSessionId,
    remixVersionId: version.id,
    format: "wav",
  });
  const [completedExport] = await db.db.select().from(schema.exportJobs)
    .where(eq(schema.exportJobs.id, exportJob.id));
  assert.equal(completedExport.status, "complete",
    completedExport.errorMessage ?? "the real saved September/Queen arrangement reaches the production export worker");
  const [exportAsset] = await db.db.select().from(schema.exportAssets)
    .where(eq(schema.exportAssets.exportJobId, exportJob.id));
  assert.ok(exportAsset);
  const exportPath = path.join(root, "real-september-vocals-queen-bed.wav");
  await getStorage().getToFile(exportAsset.storageKey, exportPath);
  assert.equal(await checksumFile(exportPath), exportAsset.checksumSha256);
  const output = await probeAudio(exportPath);
  assert.equal(output.sampleRate, 44_100);
  assert.equal(output.channels, 2);
  assert.ok(Math.abs(output.durationSeconds - 222.67) <= 0.5,
    `the actual Queen bed remains full-length in the export (${output.durationSeconds}s)`);
  t.diagnostic(JSON.stringify({
    inputs: {
      september: { bpm: septemberAnalysis.bpm, bpmConfidence: septemberAnalysis.bpmConfidence, beatConfidence: septemberAnalysis.beatConfidence },
      queen: { bpm: queenAnalysis.bpm, bpmConfidence: queenAnalysis.bpmConfidence, beatConfidence: queenAnalysis.beatConfidence, key: queenAnalysis.musicalKey, keyConfidence: queenAnalysis.keyConfidence },
      stems: Object.fromEntries(expectedStemChecksums),
    },
    priorBaseline: {
      ...priorReport.plan.arrangement.baselineBeatPhaseFit,
      selectedFit: priorReport.plan.arrangement.pairedBeatPhaseFit,
      improvementRatio: priorReport.plan.arrangement.improvementRatio,
      warnings: priorReport.plan.arrangement.warnings,
    },
    decisions: handoff.appliedTransforms,
    selectedVocalPhrase: {
      startMs: selectedVocalPhrase.startMs,
      endMs: selectedVocalPhrase.endMs,
      confidence: selectedVocalPhrase.confidence,
      interpretation: "production pitch-continuity voiced-run candidate; not word alignment or semantic section",
    },
    output: { durationSeconds: output.durationSeconds, sampleRate: output.sampleRate, channels: output.channels, checksumSha256: exportAsset.checksumSha256 },
    qualityLimit: "proves the measured source cue survives real session persistence, Studio reopen and export; does not prove lyric alignment, verse/chorus meaning or human-rated mix quality",
  }));
});

test("restoring a fitted version rebinds the selected timing and mix provenance", async () => {
  // Metadata-only fixture in the service suite's disposable PostgreSQL cluster.
  // No audio is generated, read, rendered, or required for this route contract.
  const { LOCAL_OWNER_ID } = await import("@workspace/db/schema");
  const { createPersistedClipTempoMap } = await import("../studio/local-tempo-map");
  const { buildVersionSnapshot } = await import("../remix-versioning");
  const { parseExportSnapshot } = await import("../worker-local/export");
  const route = await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts", import.meta.url).href);
  const versions = await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts", import.meta.url).href);
  const restore = await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts", import.meta.url).href);
  const [project] = await db.db.insert(schema.projects).values({ownerId:LOCAL_OWNER_ID,title:"Restore timing metadata fixture"}).returning();
  const [source] = await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:"fixture.wav",mimeType:"audio/wav",storageKey:"fixture/"+randomUUID(),checksumSha256:"a".repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:10}).returning();
  const [job] = await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",idempotencyKey:randomUUID(),model:"fixture",requestedDevice:"cpu"}).returning();
  const [stem] = await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:"vocals",engine:"fixture",model:"fixture",modelVersion:"1",storageKey:"fixture/"+randomUUID(),checksumSha256:"b".repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:10}).returning();
  const [remix] = await db.db.insert(schema.remixSessions).values({projectId:project.id,ownerId:LOCAL_OWNER_ID,name:"Restore fixture",tempoBpm:95.703}).returning();
  const [track] = await db.db.insert(schema.remixTracks).values({remixSessionId:remix.id,stemAssetId:stem.id,name:"Vocal"}).returning();
  const [clip] = await db.db.insert(schema.remixClips).values({remixTrackId:track.id,stemAssetId:stem.id,timelineStartMs:544,durationMs:4000,tempoSyncEnabled:true,pitchShiftSemitones:0}).returning();
  const make = (start:number,depth:number) => {
    const fit={matchedBeats:8,comparedBeats:8,meanErrorMs:10};
    const map=createPersistedClipTempoMap({clipId:clip.id,remixTrackId:track.id,stemAssetId:stem.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256!,sourceOffsetMs:0,timelineStartMs:start,durationMs:4000,sessionTempoBpm:remix.tempoBpm,baseStretchRatio:1,map:{
      points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,
    }});
    assert(map);
    return {...buildVersionSnapshot({remix,tracks:[track],clips:[{...clip,timelineStartMs:start}],automation:[]}),mashupPlan:{
      clipTimingMaps:[map],instantMixContract:{version:1,sampleRate:44100,hopFrames:44,durationFrames:440,duckDepth:depth,depthBase64:"AAAAAAAAAAAAAA==",backingTrackIds:[]},
    }};
  };
  const old=make(500,.1),latest=make(544,.2);
  const [v1,v2]=await db.db.insert(schema.remixVersions).values([
    {remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Old fit",snapshot:JSON.stringify(old),createdAt:new Date(Date.now()-4000)},
    {remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"New fit",snapshot:JSON.stringify(latest),createdAt:new Date(Date.now()-2000)},
  ]).returning();
  const params={params:Promise.resolve({id:remix.id})};
  const url="http://localhost/api/remixes/"+remix.id;
  const getCurrent=async()=>{const r=await route.GET(new Request(url),params);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const doRestore=async(id:string)=>{const r=await restore.POST(new Request(url+"/versions/"+id+"/restore",{method:"POST"}),{params:Promise.resolve({id:remix.id,versionId:id})});assert.equal(r.status,200,await r.clone().text());return r.json();};
  let current=await getCurrent();assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,544);
  assert.equal(current.remix.tempoBpm,95.703);
  const beforeMixerMap=current.tracks[0].clips[0].localTempoMap;
  const mixerEdit=await route.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({
    ...current.remix,masterVolume:.85,tracks:current.tracks,automation:current.automation,expectedVersion:current.remix.version})}),params);
  assert.equal(mixerEdit.status,200,await mixerEdit.clone().text());
  current=await getCurrent();
  assert.equal(current.remix.tempoBpm,95.703);
  assert.deepEqual(current.tracks[0].clips[0].localTempoMap,beforeMixerMap,"mixer-only edit must retain fractional measured BPM and ordinary vocal warp");
  const result=await doRestore(v1.id);assert(result.restoredCheckpointId);
  current=await getCurrent();assert.equal(current.tracks[0].clips[0].timelineStartMs,500);
  assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,500);
  assert.equal(current.instantMixContract.duckDepth,.1);
  const saved=await versions.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Resaved restored"})}),params);
  assert.equal(saved.status,201,await saved.clone().text());
  const savedId=(await saved.json()).version.id;
  const [savedRow]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,savedId));
  const parsed=parseExportSnapshot(savedRow.snapshot);
  assert.equal(parsed.tracks[0].clips[0].localTempoMap?.timelineStartMs,500);
  assert.equal(parsed.instantMix?.contract.duckDepth,.1);
  const [untouchedNew]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,v2.id));
  assert.equal(untouchedNew.snapshot,JSON.stringify(latest));
  const [untouchedOld]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,v1.id));
  assert.equal(untouchedOld.snapshot,JSON.stringify(old));
  const again=await doRestore(v1.id);assert.equal(again.restoredCheckpointId,null);
  // Whether save wins the lock, restore wins, or save is stale, no version
  // may mix one revision's clip geometry with another revision's warp.
  const [restoredAgain,racingSave]=await Promise.all([
    doRestore(v2.id),
    versions.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Concurrent save"})}),params),
  ]);
  assert(restoredAgain.restoredCheckpointId);
  assert([201,409].includes(racingSave.status),await racingSave.clone().text());
  current=await getCurrent();
  assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,544);
  assert.equal(current.instantMixContract.duckDepth,.2);
  const all=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.remixSessionId,remix.id));
  for(const savedVersion of all){
    const exportSnapshot=parseExportSnapshot(savedVersion.snapshot);
    const audioClip=exportSnapshot.tracks[0].clips[0];
    assert.equal(audioClip.localTempoMap?.timelineStartMs,audioClip.timelineStartMs);
    assert.equal(exportSnapshot.instantMix?.contract.duckDepth,audioClip.timelineStartMs === 500 ? .1 : .2);
  }
  // A fitted clip must never silently fall back to a different clock after a
  // group action. A concurrent ordinary edit must not share the same revision.
  const batch=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/clips/batch-edit/route.ts",import.meta.url).href);
  const batchEdit=(payload:Record<string,unknown>)=>batch.POST(new Request(url+"/clips/batch-edit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}),params);
  const revision=current.remix.version;
  for(const operation of ["move","nudge","duplicate","delete"]){
    const refused=await batchEdit({expectedVersion:revision,clipIds:[clip.id],operation,timelineDeltaMs:48});
    assert.equal(refused.status,422,await refused.clone().text());
    assert.equal((await refused.json()).code,"FITTED_CLIP_REFINEMENT_REQUIRED");
  }
  current=await getCurrent();
  assert.equal(current.remix.version,revision);
  assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,544);
  assert.equal(current.instantMixContract.duckDepth,.2);
  const [ordinary]=await db.db.insert(schema.remixClips).values({remixTrackId:track.id,stemAssetId:stem.id,timelineStartMs:6000,durationMs:1000,tempoSyncEnabled:false}).returning();
  const stale=await batchEdit({expectedVersion:revision-1,clipIds:[ordinary.id],operation:"move",timelineDeltaMs:48});
  assert.equal(stale.status,409,await stale.clone().text());
  const outcomes=await Promise.all([48,96].map(timelineDeltaMs=>batchEdit({expectedVersion:revision,clipIds:[ordinary.id],operation:"move",timelineDeltaMs})));
  assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
  current=await getCurrent();
  assert.equal(current.remix.version,revision+1);
  assert.equal(current.tracks[0].clips.find((c:{id:string})=>c.id===clip.id).localTempoMap.timelineStartMs,544);
  assert([6048,6096].includes(current.tracks[0].clips.find((c:{id:string})=>c.id===ordinary.id).timelineStartMs));
});

test("approved fitted vocal offset creates a reversible exact-timing draft",async()=>{
  const {LOCAL_OWNER_ID}=await import("@workspace/db/schema");
  const {createPersistedClipTempoMap}=await import("../studio/local-tempo-map");
  const {buildVersionSnapshot}=await import("../remix-versioning");
  const {parseExportSnapshot}=await import("../worker-local/export");
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
  const batch=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/clips/batch-edit/route.ts",import.meta.url).href);
  const restore=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts",import.meta.url).href);
  const [project]=await db.db.insert(schema.projects).values({ownerId:LOCAL_OWNER_ID,title:"Fitted voice draft metadata fixture"}).returning();
  const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:"fixture.wav",mimeType:"audio/wav",storageKey:"fixture/"+randomUUID(),checksumSha256:"a".repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:10}).returning();
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",idempotencyKey:randomUUID(),model:"fixture",requestedDevice:"cpu"}).returning();
  const [voice,bass]=await db.db.insert(schema.stemAssets).values(["vocals","bass"].map((role,i)=>({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"fixture",model:"fixture",modelVersion:"1",storageKey:"fixture/"+randomUUID(),checksumSha256:(i?"c":"b").repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:10}))).returning();
  const [remix]=await db.db.insert(schema.remixSessions).values({projectId:project.id,ownerId:LOCAL_OWNER_ID,name:"Fitted draft",tempoBpm:121.9284}).returning();
  const [track,bed]=await db.db.insert(schema.remixTracks).values([{remixSessionId:remix.id,stemAssetId:voice.id,name:"Vocal",sortOrder:0},{remixSessionId:remix.id,stemAssetId:bass.id,name:"Bass",sortOrder:1}]).returning();
  const [clip,backing]=await db.db.insert(schema.remixClips).values([{remixTrackId:track.id,stemAssetId:voice.id,timelineStartMs:500,durationMs:4000,tempoSyncEnabled:true,pitchShiftSemitones:0},{remixTrackId:bed.id,stemAssetId:bass.id,timelineStartMs:0,durationMs:6000,tempoSyncEnabled:false}]).returning();
  const fit={matchedBeats:8,comparedBeats:8,meanErrorMs:10};
  const map=createPersistedClipTempoMap({clipId:clip.id,remixTrackId:track.id,stemAssetId:voice.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:voice.checksumSha256!,sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:remix.tempoBpm,baseStretchRatio:1,map:{
    points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0
  }});assert(map);
  const original={...buildVersionSnapshot({remix,tracks:[track,bed],clips:[clip,backing],automation:[]}),mashupPlan:{clipTimingMaps:[map]}};
  const [version]=await db.db.insert(schema.remixVersions).values({remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Original fitted draft",snapshot:JSON.stringify(original)}).returning();
  const url="http://localhost/api/remixes/"+remix.id,params={params:Promise.resolve({id:remix.id})};
  const request=(payload:Record<string,unknown>)=>batch.POST(new Request(url+"/clips/batch-edit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({clipIds:[clip.id],expectedVersion:remix.version,timelineDeltaMs:48,...payload})}),params);
  const read=async()=>{const r=await route.GET(new Request(url),params);assert.equal(r.status,200,await r.clone().text());return r.json();};
  let current=await read();assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,500);
  const preview=await request({operation:"refine-preview"});assert.equal(preview.status,200,await preview.clone().text());const proposal=await preview.json();assert.equal(proposal.newStartMs,548);assert.match(proposal.fingerprint,/^[0-9a-f]{64}$/);
  current=await read();assert.equal(current.remix.version,remix.version);assert.equal(current.tracks[0].clips[0].timelineStartMs,500);
  const missing=await request({operation:"refine-apply",fingerprint:proposal.fingerprint});assert.equal(missing.status,409);
  const stale=await request({operation:"refine-apply",fingerprint:"a".repeat(64),approved:true});assert.equal(stale.status,409);
  const outcomes=await Promise.all([request({operation:"refine-apply",fingerprint:proposal.fingerprint,approved:true}),request({operation:"refine-apply",fingerprint:proposal.fingerprint,approved:true})]);
  assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);const applied=await outcomes.find(r=>r.status===200)!.json();
  assert(applied.undoVersionId&&applied.refinedVersionId);current=await read();assert.equal(current.remix.version,remix.version+1);
  assert.equal(current.tracks[0].clips[0].timelineStartMs,548);assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,548);
  assert.deepEqual(current.tracks[0].clips[0].localTempoMap.points,map.points);assert.equal(current.tracks[1].clips[0].timelineStartMs,0);assert.equal(current.tracks[1].clips[0].durationMs,6000);
  const [refined]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,applied.refinedVersionId));
  const parsed=parseExportSnapshot(refined.snapshot);assert.equal(parsed.tracks[0].clips[0].timelineStartMs,548);assert.deepEqual(parsed.tracks[0].clips[0].localTempoMap?.points,map.points);
  const [initial]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,version.id));assert.equal(initial.snapshot,JSON.stringify(original));
  const undone=await restore.POST(new Request(url+"/versions/"+applied.undoVersionId+"/restore",{method:"POST"}),{params:Promise.resolve({id:remix.id,versionId:applied.undoVersionId})});assert.equal(undone.status,200,await undone.clone().text());
  current=await read();assert.equal(current.tracks[0].clips[0].timelineStartMs,500);assert.equal(current.tracks[0].clips[0].localTempoMap.timelineStartMs,500);assert.equal(current.remix.tempoBpm,remix.tempoBpm);
  const [live]=await db.db.select().from(schema.remixSessions).where(eq(schema.remixSessions.id,remix.id));
  const [nextVocal]=await db.db.insert(schema.remixClips).values({remixTrackId:track.id,stemAssetId:voice.id,timelineStartMs:4500,durationMs:500,tempoSyncEnabled:false}).returning();
  const {inArray}=await import("drizzle-orm");
  const nowClips=await db.db.select().from(schema.remixClips).where(inArray(schema.remixClips.remixTrackId,[track.id,bed.id]));
  const latestTime=new Date(Date.now()+10000);
  const overlapSnapshot={...buildVersionSnapshot({remix:live,tracks:[track,bed],clips:nowClips,automation:[]}),mashupPlan:{clipTimingMaps:[map]}};
  await db.db.insert(schema.remixVersions).values({remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Refinement overlap control",snapshot:JSON.stringify(overlapSnapshot),createdAt:latestTime});
  const overlapRefusal=await request({operation:"refine-preview",expectedVersion:live.version});assert.equal(overlapRefusal.status,422);assert.match((await overlapRefusal.json()).error,/overlap/i);
  await db.db.insert(schema.remixVersions).values({remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Refinement active mix control",snapshot:JSON.stringify({...overlapSnapshot,mashupPlan:{...overlapSnapshot.mashupPlan,instantMixContract:{version:1,sampleRate:44100,hopFrames:44,durationFrames:264600,duckDepth:.1,depthBase64:Buffer.alloc(Math.ceil(264600/44)).toString("base64"),backingTrackIds:[bed.id]}}}),createdAt:new Date(latestTime.getTime()+1)});
  const activeMix=await request({operation:"refine-preview",expectedVersion:live.version,timelineDeltaMs:-48});assert.equal(activeMix.status,422);assert.match((await activeMix.json()).error,/envelope/i);
  current=await read();assert.equal(current.remix.version,live.version);assert.equal(current.tracks[0].clips.find((c:{id:string})=>c.id===clip.id).timelineStartMs,500);
  assert.equal(current.tracks[0].clips.find((c:{id:string})=>c.id===nextVocal.id).timelineStartMs,4500);
});


test("approved prepared vocal split preserves exact source windows and restores atomically",async()=>{
 const {LOCAL_OWNER_ID}=await import("@workspace/db/schema");
 const {createPersistedClipTempoMap}=await import("../studio/local-tempo-map");
 const {buildVersionSnapshot}=await import("../remix-versioning");
 const {parseExportSnapshot}=await import("../worker-local/export");
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
 const batch=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/clips/batch-edit/route.ts",import.meta.url).href);
 const ordinaryEdit=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/clips/edit/route.ts",import.meta.url).href);
 const restore=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts",import.meta.url).href);
 const [project]=await db.db.insert(schema.projects).values({ownerId:LOCAL_OWNER_ID,title:"Fitted vocal split metadata fixture"}).returning();
 const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:"fixture.wav",mimeType:"audio/wav",storageKey:"fixture/"+randomUUID(),checksumSha256:"a".repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:10}).returning();
 const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",idempotencyKey:randomUUID(),model:"fixture",requestedDevice:"cpu"}).returning();
 const [voice,bass]=await db.db.insert(schema.stemAssets).values(["vocals","bass"].map((role,i)=>({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"fixture",model:"fixture",modelVersion:"1",storageKey:"fixture/"+randomUUID(),checksumSha256:(i?"c":"b").repeat(64),durationSeconds:6,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:10}))).returning();
 const [remix]=await db.db.insert(schema.remixSessions).values({projectId:project.id,ownerId:LOCAL_OWNER_ID,name:"Fitted cut draft",tempoBpm:121.9284}).returning();
 const [track,bed]=await db.db.insert(schema.remixTracks).values([{remixSessionId:remix.id,stemAssetId:voice.id,name:"Vocal",sortOrder:0},{remixSessionId:remix.id,stemAssetId:bass.id,name:"Bass",sortOrder:1}]).returning();
 const [clip,backing]=await db.db.insert(schema.remixClips).values([{remixTrackId:track.id,stemAssetId:voice.id,timelineStartMs:500,durationMs:4000,tempoSyncEnabled:true,pitchShiftSemitones:0},{remixTrackId:bed.id,stemAssetId:bass.id,timelineStartMs:0,durationMs:6000,tempoSyncEnabled:true,pitchShiftSemitones:0}]).returning();
 const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
 const bind=(c:typeof clip,s:typeof voice,taper:boolean)=>createPersistedClipTempoMap({clipId:c.id,remixTrackId:c.remixTrackId,stemAssetId:s.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:s.checksumSha256!,sourceOffsetMs:0,timelineStartMs:c.timelineStartMs,durationMs:c.durationMs,sessionTempoBpm:remix.tempoBpm,baseStretchRatio:1,map:{points:[{sourceMs:0,outputMs:0},{sourceMs:c.durationMs/2,outputMs:c.durationMs/2},{sourceMs:c.durationMs,outputMs:c.durationMs}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,preparedRole:{sourceFrames:264600,preparedFrames:264600,timelineStartFrame:Math.round(c.timelineStartMs*44.1),clipFrames:Math.round(c.durationMs*44.1),pitchSemitones:0,taper}}});
 const leftMap=bind(clip,voice,true),bedMap=bind(backing,bass,false);assert(leftMap&&bedMap);
 const original={...buildVersionSnapshot({remix,tracks:[track,bed],clips:[clip,backing],automation:[]}),mashupPlan:{clipTimingMaps:[leftMap,bedMap]}};
 const [version]=await db.db.insert(schema.remixVersions).values({remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Original fitted cut draft",snapshot:JSON.stringify(original)}).returning();
 const url="http://localhost/api/remixes/"+remix.id,params={params:Promise.resolve({id:remix.id})};
 const request=(payload:Record<string,unknown>)=>batch.POST(new Request(url+"/clips/batch-edit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({clipIds:[clip.id],expectedVersion:remix.version,splitOffsetMs:1200,...payload})}),params);
 const read=async()=>{const r=await route.GET(new Request(url),params);assert.equal(r.status,200,await r.clone().text());return r.json();};
 assert.equal((await request({operation:"split-preview",splitOffsetMs:5})).status,400);
 assert.equal((await request({operation:"split-preview",clipIds:[backing.id]})).status,422);
 const noAudio=await request({operation:"split-preview",preferQuietCut:true});assert.equal(noAudio.status,422);assert.match((await noAudio.json()).error,/quiet cut/i);
 const preview=await request({operation:"split-preview"});assert.equal(preview.status,200,await preview.clone().text());const proposal=await preview.json();
 assert.equal(proposal.splitTimelineMs,1700);assert.equal(proposal.actualSplitOffsetMs,1200);assert.equal(proposal.preferQuietCut,false);assert.equal(proposal.leftDurationMs,1200);assert.equal(proposal.rightDurationMs,2800);
 let current=await read();assert.equal(current.remix.version,remix.version);assert.equal(current.tracks[0].clips.length,1);
 assert.equal((await request({operation:"split-apply",fingerprint:proposal.fingerprint})).status,409);
 assert.equal((await request({operation:"split-apply",fingerprint:"a".repeat(64),approved:true})).status,409);
 const outcomes=await Promise.all([request({operation:"split-apply",fingerprint:proposal.fingerprint,approved:true}),request({operation:"split-apply",fingerprint:proposal.fingerprint,approved:true})]);
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);const applied=await outcomes.find(r=>r.status===200)!.json();
 current=await read();assert.equal(current.remix.version,remix.version+1);const [left,right]=current.tracks[0].clips.sort((a:{timelineStartMs:number},b:{timelineStartMs:number})=>a.timelineStartMs-b.timelineStartMs);
 assert.equal(left.id,clip.id);assert.equal(right.localTempoMap.preparedRole.draftSlice.startFrame,52920);assert.equal(left.localTempoMap.preparedRole.clipFrames+right.localTempoMap.preparedRole.clipFrames,176400);
 assert.deepEqual(current.tracks[1].clips[0].localTempoMap,bedMap);
 for(const clipId of [left.id,right.id]){
  const unsafe=await ordinaryEdit.POST(new Request(url+"/clips/edit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({clipId,operation:"split",timelineMs:2000,expectedVersion:current.remix.version})}),params);
  assert.equal(unsafe.status,422);assert.equal((await unsafe.json()).code,"FITTED_CLIP_REFINEMENT_REQUIRED");
 }
 const [saved]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,applied.refinedVersionId));const parsed=parseExportSnapshot(saved.snapshot);
 assert.equal(parsed.tracks[0].clips.length,2);assert.equal(parsed.tracks[0].clips.find(c=>c.id===right.id)?.localTempoMap?.preparedRole?.draftSlice?.startFrame,52920);
 const [initial]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.id,version.id));assert.equal(initial.snapshot,JSON.stringify(original));
 const undone=await restore.POST(new Request(url+"/versions/"+applied.undoVersionId+"/restore",{method:"POST"}),{params:Promise.resolve({id:remix.id,versionId:applied.undoVersionId})});
 assert.equal(undone.status,200,await undone.clone().text());current=await read();assert.equal(current.tracks[0].clips.length,1);assert.deepEqual(current.tracks[0].clips[0].localTempoMap,leftMap);
 // Ordinary clip edits are unchanged by the exact-map guard.
 const [ordinary]=await db.db.insert(schema.remixSessions).values({projectId:project.id,ownerId:LOCAL_OWNER_ID,name:"Ordinary clip fixture",tempoBpm:120}).returning();
 const [ordinaryTrack]=await db.db.insert(schema.remixTracks).values({remixSessionId:ordinary.id,stemAssetId:voice.id,name:"Ordinary",sortOrder:0}).returning();
 const [ordinaryClip]=await db.db.insert(schema.remixClips).values({remixTrackId:ordinaryTrack.id,stemAssetId:voice.id,timelineStartMs:0,durationMs:4000,tempoSyncEnabled:false}).returning();
 const ordinaryPost=(expectedVersion:number)=>ordinaryEdit.POST(new Request("http://localhost/api/remixes/"+ordinary.id+"/clips/edit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({clipId:ordinaryClip.id,operation:"split",timelineMs:2000,expectedVersion})}),{params:Promise.resolve({id:ordinary.id})});
 const ordinaryResult=await ordinaryPost(ordinary.version);assert.equal(ordinaryResult.status,200,await ordinaryResult.clone().text());const ordinaryBody=await ordinaryResult.json();assert.equal(ordinaryBody.clips.length,2);assert.equal(ordinaryBody.version,ordinary.version+1);assert.equal((await ordinaryPost(ordinary.version)).status,409);
});

test("source reconstruction survives unchanged Studio handoff and closes on a mixer edit", async () => {
  // Complete synthetic native source, exact same-clock stereo signatures.
  // No real music or model inference; production residual builder, database,
  // handoff route, saved-state route, preview selector and WAV worker.
  const routeOwner = (await import("../local-context")).LOCAL_OWNER_ID;
  const { encodeWav16 } = await import("../mixer/synth");
  const { mixCorrectionHeadroomGain, writeMixCorrectionWav } = await import("../separation/mix-correction");
  const { selectArrangementPreviewTracks } = await import("../arrangement-preview-selection");
  const sr=44100,frames=sr*2,roles=["vocals","drums","bass","other"] as const;
  const frequencies=[1000,180,110,550], original=[.2,.13,.15,.09], kept=[.12,.13,.11,.09];
  const sourcePcm=new Float32Array(frames*2), planar=roles.map(()=>({channels:[new Float32Array(frames),new Float32Array(frames)],sampleCount:frames}));
  for(let i=0;i<frames;i++)for(let c=0;c<2;c++){
    let sum=.06*Math.sin(2*Math.PI*1500*i/sr);
    for(let j=0;j<roles.length;j++){const t=Math.sin(2*Math.PI*frequencies[j]!*i/sr);sum+=original[j]!*t;planar[j]!.channels[c]![i]=kept[j]!*t;}
    sourcePcm[i*2+c]=sum;
  }
  const sourcePath=path.join(root!,"native-residual-source.wav");writeFileSync(sourcePath,encodeWav16(sourcePcm,sr));
  assert.equal(mixCorrectionHeadroomGain(sourcePcm,planar),1);
  const files=new Map<string,string>();
  for(let j=0;j<roles.length;j++){
    const pcm=new Float32Array(frames*2);for(let i=0;i<frames;i++)for(let c=0;c<2;c++)pcm[i*2+c]=planar[j]!.channels[c]![i]!;
    const f=path.join(root!,`native-residual-${roles[j]}.wav`);writeFileSync(f,encodeWav16(pcm,sr));files.set(roles[j]!,f);
  }
  const correctionPath=path.join(root!,"native-residual-correction.wav");await writeMixCorrectionWav(correctionPath,sourcePcm,planar,1);files.set("mix-correction",correctionPath);
  const {track}=await service.addTrackFromAudioFile({ownerId:routeOwner,filePath:sourcePath,filename:"Native correction control.wav",mimeType:"audio/wav"});
  const [row]=await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,track.id)).limit(1);
  const [job]=await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId,row.sourceAssetId)).limit(1);assert.ok(job);
  const ids=new Map<string,string>();
  for(const [stemType,filePath] of files){
    const storageKey=`native-residual-control/${track.id}/${stemType}.wav`;await getStorage().putFile(storageKey,filePath,"audio/wav");
    const [stem]=await db.db.insert(schema.stemAssets).values({projectId:track.studioProjectId,sourceAssetId:row.sourceAssetId,separationJobId:job.id,stemType,
      engine:stemType==="mix-correction"?"waveyard-source-residual":"demucs",model:stemType==="mix-correction"?"source-minus-separated-stems":"native-residual-control",modelVersion:"1",storageKey,checksumSha256:await checksumFile(filePath),durationSeconds:2,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:statSync(filePath).size}).returning();ids.set(stemType,stem.id);
  }
  const session=await sessions.createSession(routeOwner,"Native source reconstruction");
  const detail=await sessions.addTrackToSession({ownerId:routeOwner,sessionId:session.id,trackId:track.id});
  const entry=detail.tracks[0]!;assert.equal(entry.mixCorrectionAssetId,ids.get("mix-correction"));assert.equal(entry.stems.length,4);
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/studio-handoff/route.ts",import.meta.url).href);
  const handoffResponse=await route.POST(new Request(`http://localhost/api/library/sessions/${session.id}/studio-handoff`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({sessionTrackIds:[entry.id]})}),{params:Promise.resolve({id:session.id})});
  assert.equal(handoffResponse.status,201,await handoffResponse.clone().text());let {handoff}=await handoffResponse.json();assert.equal(handoff.remixTrackCount,5,"four editable stems plus one conditional reconstruction lane");
  const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
  const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
  const {handleExportJob}=await import("../worker-local/export");let params={params:Promise.resolve({id:handoff.remixSessionId})},url=`http://localhost/api/remixes/${handoff.remixSessionId}`;
  const read=async()=>{const r=await remixRoute.GET(new Request(url),params);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const render=async(name:string)=>{
    const r=await versionsRoute.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name})}),params);assert.equal(r.status,201,await r.clone().text());const {version}=await r.json();
    const [exportJob]=await db.db.insert(schema.exportJobs).values({projectId:handoff.projectId,remixSessionId:handoff.remixSessionId,remixVersionId:version.id,requestedById:routeOwner,idempotencyKey:`native-residual:${randomUUID()}`,status:"queued",stage:"queued",format:"wav",sampleRate:sr,channels:2}).returning();
    await handleExportJob({exportJobId:exportJob.id,projectId:handoff.projectId,remixSessionId:handoff.remixSessionId,remixVersionId:version.id,format:"wav"});
    const [done]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,exportJob.id));assert.equal(done.status,"complete",done.errorMessage??"real export");
    const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,exportJob.id));assert.ok(asset);
    const file=path.join(root!,`native-residual-${name}-export.wav`);await getStorage().getToFile(asset.storageKey,file);assert.equal(await checksumFile(file),asset.checksumSha256);
    const {decodeWav16}=await import("../mixer/synth");const decoded=decodeWav16(readFileSync(file));assert.equal(decoded?.frames,frames);return file;
  };
  let state=await read();assert.equal(state.tracks.length,5);assert.equal(state.stems.length,5);
  const identity=state.stems.find((a:{id:string})=>a.id===ids.get("mix-correction"));assert.equal(identity.separationJobId,job.id);assert.equal(identity.sourceAssetId,row.sourceAssetId);
  const selected=()=>selectArrangementPreviewTracks(state.tracks,state.stems,state.automation).assetIds;
  assert.ok(selected().includes(ids.get("mix-correction")!));
  const originalFile=await render("unity");
  const measure=(file:string,f:number)=>pcmWavToneMagnitude(file,f,250,1750,0);
  const nativeDrums=measure(originalFile,180);assert.ok(Math.abs(nativeDrums-.13)<.003,`unity stereo level must match WebAudio (${nativeDrums})`);
  assert.ok(Math.abs(measure(originalFile,1000)-.2)<.003);
  assert.ok(Math.abs(measure(originalFile,1500)-.06)<.003);
  assert.ok(Math.abs(measure(originalFile,1000)/nativeDrums-.2/.13)<.015,"full vocal residual is reconstructed");
  assert.ok(Math.abs(measure(originalFile,1500)/nativeDrums-.06/.13)<.015,"unassigned backing correction preserved");
  const edit=async(volume:number)=>{const payload={...state.remix,tracks:state.tracks.map((lane:{stemAssetId:string})=>lane.stemAssetId===ids.get("vocals")?{...lane,volume}:lane),automation:state.automation,expectedVersion:state.remix.version};const r=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}),params);assert.equal(r.status,200,await r.clone().text());state=await read();};
  await edit(.5);assert.ok(!selected().includes(ids.get("mix-correction")!),"same gate suppresses correction before preview decoding");
  const changedFile=await render("edited");assert.ok(Math.abs(measure(changedFile,180)-.13)<.003,"edited WAV must retain browser unity pan level");assert.ok(Math.abs(measure(changedFile,1000)-.06)<.003);assert.ok(measure(changedFile,1500)<.0003,"residual-only marker cannot leak into edited saved WAV");
  assert.ok(Math.abs(measure(changedFile,1000)/measure(changedFile,180)-.06/.13)<.015,"edited vocal holds only its actual saved fader");
  await edit(1);assert.ok(selected().includes(ids.get("mix-correction")!));const restoredFile=await render("restored");assert.ok(Math.abs(measure(restoredFile,1500)-measure(originalFile,1500))<.0003);
  // Deleting the support clip is intentional; the versioned pan contract must
  // not silently turn all four remaining tracks down by 3dB afterwards.
  const deletion={...state.remix,tracks:state.tracks.map((t:{stemAssetId:string;clips:unknown[]})=>t.stemAssetId===ids.get("mix-correction")?{...t,clips:[]}:t),automation:state.automation,expectedVersion:state.remix.version};
  const deleteResponse=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(deletion)}),params);assert.equal(deleteResponse.status,200,await deleteResponse.clone().text());state=await read();assert.equal(state.tracks.length,5);assert.equal(state.tracks.find((t:{stemAssetId:string})=>t.stemAssetId===ids.get("mix-correction")).clips.length,0);
  const withoutSupport=await render("deleted-support");assert.ok(Math.abs(measure(withoutSupport,180)-.13)<.003);assert.ok(Math.abs(measure(withoutSupport,1000)-.12)<.003);assert.ok(measure(withoutSupport,1500)<.0003);
  const changedHandoff=await sessions.sendSessionToStudio(routeOwner,session.id,[entry.id],[{sessionTrackId:entry.id,stemMix:{vocals:.5}}]);assert.equal(changedHandoff.remixTrackCount,4,"non-unity handoff never adds correction to begin with");
  // Real staggered session handoff: original vocal and Other run until
  // different entries. The whole correction may cover only the FIRST prefix.
  const donorPcm=new Float32Array(frames*2);for(let i=0;i<frames;i++)for(let c=0;c<2;c++)donorPcm[i*2+c]=.18*Math.sin(2*Math.PI*2000*i/sr)+.14*Math.sin(2*Math.PI*2200*i/sr);
  const donorPath=path.join(root!,"native-residual-donor.wav");writeFileSync(donorPath,encodeWav16(donorPcm,sr));
  const {track:donorTrack}=await service.addTrackFromAudioFile({ownerId:routeOwner,filePath:donorPath,filename:"Staggered donor control.wav",mimeType:"audio/wav"});
  const [donorRow]=await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,donorTrack.id)).limit(1);
  const [donorJob]=await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId,donorRow.sourceAssetId)).limit(1);assert.ok(donorJob);
  const donorIds=new Map<string,string>();
  for(const [stemType,freq,amp] of [["vocals",2000,.18],["other",2200,.14]] as const){
    const pcm=new Float32Array(frames*2);for(let i=0;i<frames;i++)for(let c=0;c<2;c++)pcm[i*2+c]=amp*Math.sin(2*Math.PI*freq*i/sr);
    const file=path.join(root!,`native-residual-donor-${stemType}.wav`);writeFileSync(file,encodeWav16(pcm,sr));const storageKey=`native-residual-control/${donorTrack.id}/${stemType}.wav`;await getStorage().putFile(storageKey,file,"audio/wav");
    const [stem]=await db.db.insert(schema.stemAssets).values({projectId:donorTrack.studioProjectId,sourceAssetId:donorRow.sourceAssetId,separationJobId:donorJob.id,stemType,engine:"demucs",model:"native-residual-control",modelVersion:"1",storageKey,checksumSha256:await checksumFile(file),durationSeconds:2,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:statSync(file).size}).returning();donorIds.set(stemType,stem.id);
  }
  for(const [stemType,atSeconds] of [["vocals",1],["other",1.5]] as const)await sessions.recordStemSwap({ownerId:routeOwner,sessionId:session.id,sessionTrackId:entry.id,stemType,toTrackId:donorTrack.id,atSeconds,donorEntryOffsetMs:0,passageShift:0});
  const fittedTransforms=[...donorIds].map(([stemType,stemAssetId])=>({stemType,stemAssetId,sourceRate:1,pitchShiftSemitones:0,fittedGain:1}));
  const staggered=await route.POST(new Request(`http://localhost/api/library/sessions/${session.id}/studio-handoff`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({sessionTrackIds:[entry.id],trackEdits:[{sessionTrackId:entry.id,stemMix:{vocals:1,drums:1,bass:1,other:1},fittedTransforms}]})}),{params:Promise.resolve({id:session.id})});
  assert.equal(staggered.status,201,await staggered.clone().text());handoff=(await staggered.json()).handoff;assert.equal(handoff.remixTrackCount,7,"four native lanes, two donor lanes, one source prefix");assert.equal(handoff.preservedSwapCount,2);
  params={params:Promise.resolve({id:handoff.remixSessionId})};url=`http://localhost/api/remixes/${handoff.remixSessionId}`;state=await read();
  assert.ok(selected().includes(ids.get("mix-correction")!));const prefix=state.tracks.find((lane:{stemAssetId:string})=>lane.stemAssetId===ids.get("mix-correction"));assert.equal(prefix.clips[0].durationMs,1000);assert.equal(prefix.clips[0].sourceOffsetMs,0);
  const staggeredWav=await render("staggered");const at=(f:number,lo:number,hi:number)=>pcmWavToneMagnitude(staggeredWav,f,lo,hi,0);
  assert.ok(Math.abs(at(1500,250,750)-.06)<.003);assert.ok(Math.abs(at(1000,250,750)-.2)<.003);assert.ok(Math.abs(at(110,250,750)-.15)<.003);
  assert.ok(at(1500,1100,1400)<.0003&&at(1000,1100,1400)<.0003);assert.ok(Math.abs(at(2000,1100,1400)-.18)<.003);assert.ok(Math.abs(at(550,1100,1400)-.09)<.003);assert.ok(Math.abs(at(110,1100,1400)-.11)<.003);
  assert.ok(at(1500,1600,1900)<.0003&&at(550,1600,1900)<.0003);assert.ok(Math.abs(at(2200,1600,1900)-.14)<.003);assert.ok(Math.abs(at(2000,1600,1900)-.18)<.003);assert.ok(Math.abs(at(180,1600,1900)-.13)<.003);
  // Bad/changed correction geometry cannot leak beyond the first replacement.
  const bad={...state.remix,tracks:state.tracks.map((t:{stemAssetId:string;clips:Array<Record<string,unknown>>})=>t.stemAssetId===ids.get("mix-correction")?{...t,clips:t.clips.map(c=>({...c,durationMs:1500}))}:t),automation:state.automation,expectedVersion:state.remix.version};
  const badResponse=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(bad)}),params);assert.equal(badResponse.status,200,await badResponse.clone().text());state=await read();assert.ok(!selected().includes(ids.get("mix-correction")!));const badWav=await render("extended-support-refused");assert.ok(pcmWavToneMagnitude(badWav,1500,250,1750,0)<.0003);
  await sessions.deleteSession(routeOwner,session.id);
});

test("saved vocal Fit pins the lead clock when a different raw drum donor is saved and exported",async()=>{
  const routeOwner=(await import("../local-context")).LOCAL_OWNER_ID;
  const seed=async(name:string,bpm:number,frequency:number,roles:string[])=>{
    const filePath=path.join(root!,name+".wav");writeWav(filePath,12,frequency);
    const {track}=await service.addTrackFromAudioFile({ownerId:routeOwner,filePath,filename:name+".wav",mimeType:"audio/wav"});
    const [row]=await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,track.id));
    const [source]=await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id,row.sourceAssetId));
    const [job]=await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId,row.sourceAssetId));
    const stems=new Map<string,string>();
    for(const [i,stemType] of roles.entries()){
      const stemFile=path.join(root!,name+"-"+stemType+".wav");writeWav(stemFile,12,frequency+i*43);
      const storageKey="pinned-fit/"+track.id+"/"+stemType+".wav";
      await getStorage().putFile(storageKey,stemFile,"audio/wav");
      const [stem]=await db.db.insert(schema.stemAssets).values({projectId:track.studioProjectId,sourceAssetId:row.sourceAssetId,separationJobId:job.id,stemType,engine:"demucs",model:"pinned-fit-fixture",modelVersion:"1",storageKey,checksumSha256:await checksumFile(stemFile),durationSeconds:12,sampleRate:44100,channels:1,codec:"pcm_s16le",format:"wav",fileSizeBytes:statSync(stemFile).size}).returning();
      stems.set(stemType,stem.id);
    }
    await db.db.insert(schema.sourceAnalyses).values({projectId:track.studioProjectId,sourceAssetId:row.sourceAssetId,status:"complete",stage:"complete",analysisEngine:"arena-js-dsp",analysisEngineVersion:DESKTOP_ANALYSIS_ENGINE_VERSION,sourceChecksumSha256:source.checksumSha256,idempotencyKey:"pinned-fit:"+source.id,bpm,bpmConfidence:.95,beatConfidence:.95,musicalKey:"C major",keyConfidence:.95,beatGrid:JSON.stringify(Array.from({length:20},(_,i)=>i*60000/bpm))});
    return {track,stems};
  };
  const lead=await seed("Pinned-fit lead",120,300,["vocals","drums","bass","other"]);
  const donor=await seed("Pinned-fit voice",114,520,["vocals"]);
  const rhythm=await seed("Pinned-fit rhythm",108,880,["drums"]);
  const session=await sessions.createSession(routeOwner,"Pinned-fit clock");
  const detail=await sessions.addTrackToSession({ownerId:routeOwner,sessionId:session.id,trackId:lead.track.id});
  const sessionTrackId=detail.tracks[0]!.id;
  await sessions.saveSessionState(routeOwner,session.id,sessionTrackId,0,{mode:"match",shifts:{}});
  const swapRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/swaps/route.ts",import.meta.url).href);
  const fitBody={sessionTrackId,stemType:"vocals",toTrackId:donor.track.id,atSeconds:4,donorEntryOffsetMs:2400,passageShift:0,toStemAssetId:donor.stems.get("vocals")!,fittedStretchRatio:.95,fittedGain:.8,selectionOnly:true};
  const select=(body:Record<string,unknown>)=>swapRoute.POST(new Request("http://localhost/api/library/sessions/"+session.id+"/swaps",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({id:session.id})});
  assert.equal((await select({...fitBody,toStemAssetId:null})).status,409,"exact donor asset required for a persisted Fit rate");
  assert.equal((await select({...fitBody,fittedStretchRatio:1.5})).status,400,"rate outside automatic fit range is rejected");
  assert.equal((await select({...fitBody,fittedGain:2.5})).status,400,"trim outside accepted fit range is rejected");
  assert.equal((await select({...fitBody,fittedStretchRatio:null})).status,409,"an unpinned trim cannot be accepted as Fit");

  const selected=await select(fitBody);assert.equal(selected.status,201,await selected.clone().text());
  const selectedPayload=await selected.json() as {selection:{id:string;fittedStretchRatio:number;fittedGain:number}};
  assert.equal(selectedPayload.selection.fittedStretchRatio,.95);
  assert.equal(selectedPayload.selection.fittedGain,.8);
  const voiceState=await sessions.getSession(routeOwner,session.id);
  const savedVoice=voiceState.swaps.find(s=>s.stemType==="vocals")!;
  assert.equal(savedVoice.id,selectedPayload.selection.id);
  assert.equal(savedVoice.fittedStretchRatio,.95);
  assert.equal(savedVoice.fittedGain,.8);
  const sourceRate=120/114;
  const handoff=(resolvedRate=sourceRate,resolvedGain=.8,resolvedPitch=0)=>sessions.sendSessionToStudio(routeOwner,session.id,[sessionTrackId],[{sessionTrackId,stemMix:{vocals:.72,drums:.37,bass:.4,other:.5},fittedTransforms:[{stemType:"vocals",stemAssetId:donor.stems.get("vocals")!,sourceRate:resolvedRate,pitchShiftSemitones:resolvedPitch,fittedGain:resolvedGain}]}]);
  const before=await handoff();
  assert.equal(before.appliedTransforms?.tempoBpm,120);
  await sessions.recordStemSwap({ownerId:routeOwner,sessionId:session.id,sessionTrackId,stemType:"drums",toTrackId:rhythm.track.id,atSeconds:0});
  const cold=await sessions.getSession(routeOwner,session.id);
  assert.deepEqual(cold.swaps.find(s=>s.stemType==="vocals"),savedVoice);
  const [donorSource]=await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,donor.track.id));
  await db.db.update(schema.sourceAnalyses).set({bpm:108}).where(eq(schema.sourceAnalyses.sourceAssetId,donorSource.sourceAssetId));
  const reanalysed=await sessions.getSession(routeOwner,session.id);
  const pin=reanalysed.swaps.find(s=>s.stemType==="vocals")!;
  assert.equal(pin.id,savedVoice.id);assert.equal(pin.fittedStretchRatio,.95);assert.equal(pin.fittedGain,.8);
  assert.equal(pin.donorTrack?.analysis?.bpm,108);
  await assert.rejects(()=>handoff(120/108),/fitted rate no longer matches/);
  await assert.rejects(()=>handoff(sourceRate,1),/fitted level trim no longer matches/);
  await assert.rejects(()=>handoff(sourceRate,.8,1),/fitted pitch no longer matches/);
  const after=await handoff();
  assert.equal(after.appliedTransforms?.tempoBpm,120,"raw drum selection must not retime a saved Fit");
  assert.equal(after.appliedTransforms?.tempoReference,lead.track.title);
  const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
  const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
  const {handleExportJob}=await import("../worker-local/export");
  const reopen=async(h:Awaited<ReturnType<typeof handoff>>)=>{
    const response=await remixRoute.GET(new Request("http://localhost/api/remixes/"+h.remixSessionId),{params:Promise.resolve({id:h.remixSessionId})});
    assert.equal(response.status,200);return await response.json() as {remix:Record<string,unknown>;tracks:Array<{volume:number;clips:Array<{stemAssetId:string;timelineStartMs:number;sourceOffsetMs:number;sourceRate:number|null;pitchShiftSemitones:number|null;durationMs:number;tempoSyncEnabled:boolean;gain:number}>}>;automation:unknown[]};
  };
  const shape=(state:Awaited<ReturnType<typeof reopen>>)=>{const entry=state.tracks.flatMap(t=>t.clips.map(c=>({clip:c,volume:t.volume}))).find(r=>r.clip.stemAssetId===donor.stems.get("vocals"))!;const {clip,volume}=entry;return {id:clip.stemAssetId,at:clip.timelineStartMs,offset:clip.sourceOffsetMs,rate:clip.sourceRate,pitch:clip.pitchShiftSemitones,duration:clip.durationMs,volume,gain:clip.gain};};
  const expected={id:donor.stems.get("vocals")!,at:4000,offset:2400,rate:sourceRate,pitch:0,duration:8000,volume:.72,gain:.8};
  assert.deepEqual(shape(await reopen(before)),expected);
  const state=await reopen(after);assert.deepEqual(shape(state),expected);
  const drums=state.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===rhythm.stems.get("drums"))!;
  assert(drums.tempoSyncEnabled,"new drum donor follows the pinned lead clock");
  const params={params:Promise.resolve({id:after.remixSessionId})};
  const savedResponse=await remixRoute.PUT(new Request("http://localhost/api/remixes/"+after.remixSessionId,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),params);
  assert.equal(savedResponse.status,200,await savedResponse.clone().text());
  assert.deepEqual(shape(await reopen(after)),expected);
  const versionResponse=await versionsRoute.POST(new Request("http://localhost/api/remixes/"+after.remixSessionId+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Pinned Fit after raw drum pick"})}),params);
  assert.equal(versionResponse.status,201,await versionResponse.clone().text());
  const {version}=await versionResponse.json() as {version:{id:string}};
  const [job]=await db.db.insert(schema.exportJobs).values({projectId:after.projectId,remixSessionId:after.remixSessionId,remixVersionId:version.id,requestedById:routeOwner,idempotencyKey:"pinned-fit-export:"+randomUUID(),format:"wav",sampleRate:44100,channels:2}).returning();
  await handleExportJob({exportJobId:job.id,projectId:after.projectId,remixSessionId:after.remixSessionId,remixVersionId:version.id,format:"wav"});
  const [completed]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));
  assert.equal(completed.status,"complete",completed.errorMessage??"pinned fit render completed");
  const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));
  const output=path.join(root!,"pinned-fit-export.wav");await getStorage().getToFile(asset.storageKey,output);
  assert.deepEqual(pcmWavFrameCount(output),{sampleRate:44100,frames:529200});
  for(const channel of [0,1]){
    assert(pcmWavToneMagnitude(output,300,1000,2500,channel)>.03,"native vocal before saved entry");
    const donorLevel=pcmWavToneMagnitude(output,520,5000,10000,channel);
    const expectedLevel=12000/32768*.72*.8*Math.SQRT1_2*Math.SQRT1_2;
    assert(Math.abs(donorLevel-expectedLevel)<expectedLevel*.12,"the exact fitted donor trim remains separate from the .72 fader: "+donorLevel);
    assert(pcmWavToneMagnitude(output,300,5000,10000,channel)<.005,"original vocal does not leak after entry");
    assert(pcmWavToneMagnitude(output,880,1000,2500,channel)>.02,"selected drum donor audible before vocal entry");
    assert(pcmWavToneMagnitude(output,880,5000,10000,channel)>.02,"selected drum donor audible after vocal entry");
  }
  const failed=await select({...fitBody,atSeconds:5,donorEntryOffsetMs:2450,fittedGain:.6});
  assert.equal(failed.status,201,await failed.clone().text());
  const {selection:failedSelection}=await failed.json() as {selection:{id:string}};
  const rollback={...fitBody,expectedSwapId:failedSelection.id,grooveAnchorTrackId:savedVoice.grooveAnchorTrackId,
    grooveAnchorStemAssetId:savedVoice.grooveAnchorStemAssetId};
  const restore=await select(rollback);
  assert.equal(restore.status,201,await restore.clone().text());
  const restored=await sessions.getSession(routeOwner,session.id);
  const restoredVoice=restored.swaps.find(s=>s.stemType==="vocals")!;
  assert.equal(restoredVoice.fittedGain,.8);
  assert.equal(restoredVoice.fittedStretchRatio,.95);
  assert.equal(restoredVoice.donorEntryOffsetMs,2400);
  const stale=await select({...rollback,fittedGain:.7});
  assert.equal(stale.status,201,await stale.clone().text());
  assert.equal((await sessions.getSession(routeOwner,session.id)).swaps.find(s=>s.stemType==="vocals")!.fittedGain,.8);
});

test("native full-length route keeps complete longer vocal and exact short backing repeat on Standard and Deep export",async()=>{
  const routeOwner=(await import("../local-context")).LOCAL_OWNER_ID;
  const {encodeWav16,decodeWav16}=await import("../mixer/synth");
  const sr=44100,leadFrames=Math.round(sr*20.4)+7,donorFrames=Math.round(sr*32.7)+13;
  const [project]=await db.db.insert(schema.projects).values({ownerId:routeOwner,title:"Native loop exact-clock control",kind:"studio"}).returning();
  const seed=async(name:string,n:number,deep:boolean,donor:boolean,beatSeconds=.5)=>{
    const types=["vocals","drums","bass","other",...(deep?["guitar","piano"]:[])],pcm=new Map<string,Float32Array>();
    const raw=new Float32Array(n*2);
    for(const role of types){
      const lane=new Float32Array(n*2);
      for(let i=0;i<n;i++){
        const t=i/sr,p=t%beatSeconds;
        const f=role==="vocals"?(donor?t<20.4?550:730:1010):role==="bass"?(t<5?170:210):role==="other"?330:role==="guitar"?410:470;
        const x=role==="drums"?(p<.07?(.22*Math.exp(-p*65)*Math.sin(2*Math.PI*(donor?113:110)*p)+.08*Math.exp(-p*100)*Math.sin(2*Math.PI*1100*p)):0):.04*Math.sin(2*Math.PI*f*t);
        lane[2*i]=lane[2*i+1]=x;raw[2*i]+=x;raw[2*i+1]+=x;
      }
      pcm.set(role,lane);
    }
    const save=async(role:string,signal:Float32Array)=>{
      const bytes=encodeWav16(signal,sr),filePath=path.join(root!,name+"-"+role+".wav"),storageKey="native-loop/"+project.id+"/"+name+"-"+role+".wav";
      writeFileSync(filePath,bytes);await getStorage().putFile(storageKey,filePath,"audio/wav");
      return {storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};
    };
    const sourceBytes=await save("source",raw);
    const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:name+".wav",mimeType:"audio/wav",...sourceBytes,durationSeconds:Math.round(n/sr),sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
    const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"native-loop:"+source.id,model:deep?"deep_6s":"standard",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
    const stems=new Map<string,string>();
    for(const role of types){
      const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"native-loop-control",modelVersion:"fixture",...await save(role,pcm.get(role)!),durationSeconds:Math.round(n/sr),sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();
      stems.set(role,stem.id);
    }
    return {source,stems};
  };
  const voice=await seed("longer-voice",donorFrames,false,true);
  const fasterVoice=await seed("faster-longer-voice",donorFrames,false,true,.475);
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
  const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
  const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
  const {handleExportJob}=await import("../worker-local/export");
  for(const [deep,voiceBank,expectedRateShift] of [[false,voice,false],[true,fasterVoice,true]] as const){
    const bed=await seed(deep?"short-deep":"short-standard",leadFrames,deep,false);
    const choices=Object.fromEntries([...bed.stems.keys()].filter(r=>r!=="vocals").map(r=>[r,"retain"]));
    const request=(action:string,fingerprint?:string)=>route.POST(new Request("http://localhost/api/waveyard/projects/"+project.id+"/mashup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,vocalsSourceId:voiceBank.source.id,instrumentalSourceId:bed.source.id,nativeLeadSourceId:bed.source.id,alignmentStrategy:"full-length",stemDecisions:choices,...(deep?{nativeDeepBacking:true}:{}),...(fingerprint?{nativePlanFingerprint:fingerprint}:{})})}),{params:Promise.resolve({id:project.id})});
    const planned=await request("plan");assert.equal(planned.status,200,await planned.clone().text());
    const {nativeRolePlan:plan,nativePlanFingerprint:fingerprint}=await planned.json() as {nativeRolePlan:import("../studio/native-lead-role-clock").NativeRoleClockPlan;nativePlanFingerprint:string};
    assert.equal(plan.roles.length,deep?6:4);
    const v=plan.roles.find(r=>r.role==="vocals")!;
    assert.equal(v.preparedSourceFrames,donorFrames);
    assert.equal(v.passes.length,1);assert.equal(v.passes[0]!.sourceDurationFrames,donorFrames);
    assert.equal(Math.abs(v.durationRatio-1)>.01,expectedRateShift,"non-unity role preparation remains explicit");
    assert.equal(v.passes[0]!.timelineStartFrame+v.passes[0]!.durationFrames,plan.durationFrames);
    assert(plan.durationFrames>leadFrames);
    for(const r of plan.roles.filter(r=>r.native)){
      assert.equal(r.preparedSourceFrames,leadFrames);assert.equal(r.durationRatio,1);assert.equal(r.pitchSemitones,0);
      assert.equal(r.passes[0]!.durationFrames,leadFrames);
      assert.equal(r.passes[1]!.sourceOffsetFrame,0);assert.equal(r.passes[1]!.timelineStartFrame,leadFrames);
      assert.equal(r.passes[1]!.timelineStartFrame+r.passes[1]!.durationFrames,plan.durationFrames);
    }
    const preview=await request("render",fingerprint);assert.equal(preview.status,200,await preview.clone().text());
    const previewPcm=decodeWav16(new Uint8Array(await preview.arrayBuffer()))!;
    assert.equal(previewPcm.frames,plan.durationFrames);
    const saved=await request("save",fingerprint);assert.equal(saved.status,201,await saved.clone().text());
    const {remix}=await saved.json() as {remix:{id:string}};
    const params={params:Promise.resolve({id:remix.id})},url="http://localhost/api/remixes/"+remix.id;
    const reopened=await remixRoute.GET(new Request(url),params);assert.equal(reopened.status,200);
    const state=await reopened.json();
    const put=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),params);
    assert.equal(put.status,200,await put.clone().text());
    const versionResponse=await versionsRoute.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Cold saved loop export"})}),params);
    assert.equal(versionResponse.status,201,await versionResponse.clone().text());
    const {version}=await versionResponse.json() as {version:{id:string}};
    const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,requestedById:routeOwner,idempotencyKey:"native-loop-export:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
    await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,format:"wav"});
    const [completed]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));
    assert.equal(completed.status,"complete",completed.errorMessage??"full native loop exported");
    const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));
    const out=path.join(root!,deep?"deep-loop.wav":"standard-loop.wav");await getStorage().getToFile(asset.storageKey,out);
    const exportPcm=decodeWav16(readFileSync(out))!;
    assert.equal(exportPcm.frames,previewPcm.frames);
    let squares=0;for(let i=0;i<exportPcm.samples.length;i++)squares+=(exportPcm.samples[i]!-previewPcm.samples[i]!)**2;
    const rms=Math.sqrt(squares/exportPcm.samples.length)*32768;
    assert(rms<=1,deep+" preview/export RMS sample error "+rms);
    const loopStartMs=leadFrames/44.1;
    assert(pcmWavToneMagnitude(out,170,1000,3000)>.02);
    assert(pcmWavToneMagnitude(out,210,12000,15000)>.02);
    assert(pcmWavToneMagnitude(out,170,loopStartMs+1000,loopStartMs+3000)>.02);
    assert(pcmWavToneMagnitude(out,210,loopStartMs+6000,loopStartMs+8000)>.02);
    assert(pcmWavToneMagnitude(out,730,loopStartMs+1000,loopStartMs+3000)>.02,"later vocal survives beyond complete backing");
    console.log(JSON.stringify({deep,leadFrames,donorFrames,entry:v.entryFrame,preparedFrames:v.preparedOutputFrames,outputFrames:exportPcm.frames,rms}));
  }
});

for (const deep of [false,true]) test("kept alternate lead derives the exact playable clock and retains both staggered takes through Studio ("+(deep?"Deep":"Standard")+")", async () => {
  const owner = (await import("../local-context")).LOCAL_OWNER_ID;
  const roles = ["vocals", "drums", "bass", "other", ...(deep?["guitar","piano"]:[])];
  const {encodeWav16}=await import("../mixer/synth");
  const marker=async(file:string,frames:number,frequency:number)=>{
    const pcm=new Float32Array(frames*2);
    for(let f=0;f<frames;f++)pcm[2*f]=pcm[2*f+1]=.04*Math.sin(2*Math.PI*frequency*f/44100);
    writeFileSync(file,encodeWav16(pcm,44100));
    return await checksumFile(file);
  };
  const seed = async (name: string, seconds: number, bpm: number, frequencies: number[],variable=false) => {
    const file = path.join(root!, name + ".wav");
    writeWav(file, seconds, frequencies[0]! + (deep?7:0));
    const { track } = await service.addTrackFromAudioFile({ ownerId: owner, filePath: file, filename: name + ".wav", mimeType: "audio/wav" });
    const [row] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, track.id));
    const [source] = await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id, row.sourceAssetId));
    const [job] = await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.sourceAssetId, row.sourceAssetId));
    const stems = new Map<string, string>();
    const beatGrid = Array.from({ length: Math.ceil(seconds * bpm / 60) }, (_, i) => Math.round(i * 60000 / bpm)+(variable&&i%2?12:0));
    const activity: import("../types/passage-compatibility").PassageStemActivity[]=[];
    const { PASSAGE_FINGERPRINT_ENGINE, PASSAGE_FINGERPRINT_ENGINE_VERSION } = await import("../types/passage-compatibility");
    for (const [i, stemType] of roles.entries()) {
      const stemFile = path.join(root!, name + "-" + stemType + ".wav");
      if (name.startsWith("Keep-clock B") && stemType === "other") {
        writeWavToneSegments(stemFile, seconds, [
          { startMs: 0, endMs: 13_000, frequency: frequencies[i]! },
          { startMs: 13_000, endMs: seconds * 1000, frequency: 1700 },
        ]);
      } else writeWav(stemFile, seconds, frequencies[i]);
      // Canonical stereo Waveyard assets, with identical channel markers.
      // The fixture does not claim to be an actual model separation.
      const mono=readFileSync(stemFile),frames=(mono.length-44)/2;
      const stereo=Buffer.alloc(44+frames*4);
      mono.copy(stereo,0,0,44);
      stereo.writeUInt32LE(stereo.length-8,4);stereo.writeUInt16LE(2,22);
      stereo.writeUInt32LE(44100*4,28);stereo.writeUInt16LE(4,32);stereo.writeUInt32LE(frames*4,40);
      const factor=name.startsWith("Keep-clock B")?(stemType==="bass"?1.5:stemType==="other"?1.25:1):1;
      for(let f=0;f<frames;f++){
        const value=Math.round(mono.readInt16LE(44+f*2)*factor);
        stereo.writeInt16LE(value,44+f*4);stereo.writeInt16LE(value,46+f*4);
      }
      writeFileSync(stemFile,stereo);
      const storageKey = "keep-clock/" + track.id + "/" + stemType + ".wav";
      await getStorage().putFile(storageKey, stemFile, "audio/wav");
      const [stem] = await db.db.insert(schema.stemAssets).values({
        projectId: track.studioProjectId, sourceAssetId: row.sourceAssetId, separationJobId: job.id,
        stemType, engine: "demucs", model: deep?"deep_6s":"keep-clock-control", modelVersion: "1",
        storageKey, checksumSha256: await checksumFile(stemFile), durationSeconds: seconds,
        sampleRate: 44100, channels: 2, codec: "pcm_s16le", format: "wav", fileSizeBytes: statSync(stemFile).size,
      }).returning();
      stems.set(stemType, stem.id);
      if(stemType==="bass"||stemType==="other"){
        // Measure actual control PCM levels on the supplied beat clock.
        // These deterministic tones are not music or a model inference.
        let allSquares=0,allCount=0;
        const beatTones=beatGrid.slice(0,-1).map((ms,j)=>{
          const lo=Math.round(ms*44.1),hi=Math.min(frames,Math.round(beatGrid[j+1]!*44.1));
          let squares=0;
          for(let f=lo;f<hi;f++){const x=stereo.readInt16LE(44+f*4)/32768;squares+=x*x}
          allSquares+=squares;allCount+=hi-lo;
          const rmsDb=Math.round(10*Math.log10(squares/(hi-lo)));
          const frequency=name.startsWith("Keep-clock B")&&stemType==="other"&&ms>=13000?1700:frequencies[i]!;
          const pc=((Math.round(69+12*Math.log2(frequency/440))%12)+12)%12;
          return [rmsDb,...Array.from({length:12},(_,pitch)=>pitch===pc?255:0)];
        });
        activity.push({stemType,stemAssetId:stem.id,separationJobId:job.id,stemChecksumSha256:stem.checksumSha256,
          sectionRmsDb:10*Math.log10(allSquares/allCount),boundaryChanges:[],beatTones});
      }
    }
    // Hidden support marker is only for checking historical bank identity,
    // not a claimed reconstruction. Non-unity faders keep it inaudible.
    let correctionId:string|null=null;
    if(name.startsWith("Keep-clock A")){
      const residual=path.join(root!,name+"-correction.wav"),storageKey="keep-clock/"+track.id+"/correction.wav";
      const checksumSha256=await marker(residual,seconds*44100,2800);
      await getStorage().putFile(storageKey,residual,"audio/wav");
      const [correction]=await db.db.insert(schema.stemAssets).values({projectId:track.studioProjectId,sourceAssetId:row.sourceAssetId,
        separationJobId:job.id,stemType:"mix-correction",engine:"waveyard-source-residual",model:deep?"deep_6s":"keep-clock-control",
        modelVersion:"1",storageKey,checksumSha256,durationSeconds:seconds,sampleRate:44100,channels:2,
        codec:"pcm_s16le",format:"wav",fileSizeBytes:statSync(residual).size}).returning();
      correctionId=correction.id;
    }
    const [analysis]=await db.db.insert(schema.sourceAnalyses).values({
      projectId: track.studioProjectId, sourceAssetId: row.sourceAssetId, status: "complete", stage: "complete",
      analysisEngine: "arena-js-dsp", analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: source.checksumSha256, idempotencyKey: "keep-clock:" + source.id,
      bpm, bpmConfidence: .95, beatConfidence: .95, musicalKey: "C major", keyConfidence: .95,
      beatGrid: JSON.stringify(beatGrid),
    }).returning();
    const [sectionAnalysis]=await db.db.insert(schema.sourceSectionAnalyses).values({
      projectId:track.studioProjectId,sourceAssetId:source.id,sourceAnalysisId:analysis.id,
      status:"complete",stage:"complete",idempotencyKey:"keep-clock-section:"+source.id,
      analysisEngine:"diagnostic-pcm-levels",analysisEngineVersion:"1",sourceChecksumSha256:source.checksumSha256,
    }).returning();
    const last=beatGrid.length-1,unavailable={status:"unavailable",reason:"not measured by this level-only control"};
    const {attachSectionGridWitness}=await import("../studio/section-clock-provenance");
    // The diagnostic section's level and pitch bins above were measured on
    // exactly this supplied grid. Preserve that identity just as the worker
    // does, rather than treating its source-section endpoints as evidence.
    const fixtureSection = attachSectionGridWitness([{
      id:randomUUID(),sectionIndex:0,startMs:0,endMs:beatGrid[last]!,startBeatIndex:0,
      endBeatIndex:last,startBar:1,endBar:Math.ceil(last/4),label:"section",labelConfidence:.9,structuralConfidence:.9,
      analysisEngine:"diagnostic-pcm-levels",analysisEngineVersion:"1",sourceChecksumSha256:source.checksumSha256,
      passageFingerprint:{schemaVersion:3,engine:PASSAGE_FINGERPRINT_ENGINE,engineVersion:PASSAGE_FINGERPRINT_ENGINE_VERSION,
        sourceChecksumSha256:source.checksumSha256,decodedDurationMs:seconds*1000,startBeatIndex:0,endBeatIndex:last,
        rhythm:unavailable,chroma:unavailable,beatPhase:unavailable,energy:unavailable,downbeatConfidence:unavailable,
        vocalActivity:unavailable,instrumentalDensity:unavailable,
        stemActivity:{status:"measured",method:"actual generated stereo PCM RMS",confidence:1,value:activity}},
    }],{sourceChecksumSha256:source.checksumSha256,sourceAnalysisId:analysis.id,sectionAnalysisId:sectionAnalysis.id,
      durationMs:seconds*1000,confidence:analysis.beatConfidence,authority:{kind:"source"},beatsMs:beatGrid})[0]!;
    await db.db.insert(schema.sourceSections).values({...fixtureSection,projectId:track.studioProjectId,
      sourceAssetId:source.id,sourceAnalysisId:analysis.id,sourceSectionAnalysisId:sectionAnalysis.id});
    return { track, stems, beatGrid, seconds, correctionId };
  };
  const a = await seed("Keep-clock A"+(deep?" Deep":""), 24, 120, [311, 733, 230, 997, 1050, 1160]);
  const b = await seed("Keep-clock B"+(deep?" Deep":""), 30, 108, [523, 880, 330, 1400, 1500, 1900]);
  const original = await sessions.createSession(owner, "Original A");
  const detail = await sessions.addTrackToSession({ ownerId: owner, sessionId: original.id, trackId: a.track.id });
  const aId = detail.tracks[0]!.id;
  await sessions.addTrackToSession({ ownerId: owner, sessionId: original.id, trackId: b.track.id });
  await sessions.saveSessionState(owner, original.id, aId, 2, { mode: "match", shifts: { [aId]: { trackId: a.track.id, semitones: 1 } } });
  const specs = [
    { stemType: "bass" as const, atSeconds: 0, donorEntryOffsetMs: 0, passageShift: -3, fittedGain: .8 },
    { stemType: "vocals" as const, atSeconds: 4, donorEntryOffsetMs: 4444, passageShift: 0, fittedGain: 1 },
    { stemType: "other" as const, atSeconds: 6, donorEntryOffsetMs: 7778, passageShift: 2, fittedGain: .9 },
  ];
  for (const spec of specs) {
    await sessions.saveStemSelection({ ownerId: owner, sessionId: original.id, sessionTrackId: aId,
      ...spec, toTrackId: b.track.id, toStemAssetId: b.stems.get(spec.stemType)!, fittedStretchRatio: spec.stemType === "other" ? null : .9, fittedGain:null });
  }
  const before = await sessions.getSession(owner, original.id);
  const { fittedLevelGain }=await import("./live-passage");
  const hostAnalysis=before.tracks.find(t=>t.id===aId)!.analysis!;
  const guestAnalysis=before.tracks.find(t=>t.track.id===b.track.id)!.analysis!;
  assert.ok(hostAnalysis.sections?.[0]?.passageFingerprint?.stemActivity.status==="measured");
  assert.ok(guestAnalysis.sections?.[0]?.passageFingerprint?.stemActivity.status==="measured");
  assert.deepEqual(hostAnalysis.sectionOrdinalClock?.beatsMs,a.beatGrid);
  assert.deepEqual(guestAnalysis.sectionOrdinalClock?.beatsMs,b.beatGrid);
  // Actual legacy DB round trip: section-wide diagnostics remain visible,
  // but a per-ordinal fit cannot use an unproved grid.
  const guestRow=guestAnalysis.sections![0]!;
  const priorFingerprint=guestRow.passageFingerprint!;
  const legacyFingerprint={...priorFingerprint};delete legacyFingerprint.sectionGridWitness;
  await db.db.update(schema.sourceSections).set({passageFingerprint:legacyFingerprint}).where(eq(schema.sourceSections.id,guestRow.id));
  const legacyReview=(await sessions.getSession(owner,original.id)).tracks.find(t=>t.track.id===b.track.id)!.analysis!;
  assert.equal(legacyReview.sectionOrdinalClock,null);
  const legacyActivity=legacyReview.sections?.[0]?.passageFingerprint?.stemActivity;
  assert.ok(legacyActivity?.status==="measured");
  assert.ok(legacyActivity.value.every(role=>Number.isFinite(role.sectionRmsDb)&&role.beatTones===undefined));
  assert.equal(fittedLevelGain(hostAnalysis,legacyReview,a.beatGrid,"bass",a.stems.get("bass")!,b.stems.get("bass")!,0,0,.9),1);
  await db.db.update(schema.sourceSections).set({passageFingerprint:priorFingerprint}).where(eq(schema.sourceSections.id,guestRow.id));
  for(const spec of specs) spec.fittedGain=fittedLevelGain(hostAnalysis,guestAnalysis,a.beatGrid,spec.stemType,
    a.stems.get(spec.stemType)!,b.stems.get(spec.stemType)!,spec.atSeconds*1000,spec.donorEntryOffsetMs*.9-spec.atSeconds*1000,.9);
  assert(specs[0]!.fittedGain<.8&&specs[2]!.fittedGain<.9,"actual fitted Bass and Other trim must be non-unity");
  assert.equal(specs[1]!.fittedGain,1);
  const { planLeadGroove } = await import("./lead-groove");
  const { readLeadClockWitness, makeLeadClockRoute, resolveLeadClockGrids } = await import("./lead-clock-witness");
  const routes = specs.map(s => makeLeadClockRoute({ role: s.stemType, stretch: .9,
    fromStemAssetId: a.stems.get(s.stemType)!, toStemAssetId: b.stems.get(s.stemType)!,
    donorEntryOffsetMs: s.donorEntryOffsetMs, startMs: s.atSeconds * 1000, durationMs: 30000, fittedGain:s.fittedGain }));
  const witness=readLeadClockWitness({version:1,host:{trackId:a.track.id,stemAssetIds:[...a.stems.values()],mixCorrectionAssetId:a.correctionId,bpm:120,beatGridMs:a.beatGrid},
    guest:{trackId:b.track.id,stemAssetIds:[...b.stems.values()],mixCorrectionAssetId:b.correctionId,bpm:108,beatGridMs:b.beatGrid},routes});
  assert.ok(witness);
  const plan = planLeadGroove(a.beatGrid, b.beatGrid, 2000, .9, routes, .8, 1.2, [120,108]);
  assert.ok(plan.groove, plan.problem);
  const clock = { startMs: 2000, endMs: plan.groove.endMs, rate: plan.groove.rateAt(2000) };
  assert.deepEqual(clock, { startMs: 2000, endMs: 23500, rate: .9 });
  const mixes = { vocals: .42, drums: .32, bass: .4, other: .35, ...(deep?{guitar:.22,piano:.2}:{}) };
  const copyRoute = await import(new URL("../../../../../../artifacts/api-server/src/imported/library/sessions/route.ts", import.meta.url).href);
  const copyBody={name:"Kept B",leadCopy:{sessionId:original.id,itemId:aId,swapIds:before.swaps.map(s=>s.id),
    stemMix:mixes,keyMatchMode:"match",keyShifts:before.keyShifts,transition:{mode:"manual",crossfadeSeconds:0,keepStems:[],
      leadClock:{trackId:b.track.id,start:2,...plan.groove.pin,witness}}}};
  const copyRequest=(body:unknown)=>copyRoute.POST(new Request("http://localhost/api/library/sessions",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)
  }));
  const stalePreview=structuredClone(copyBody);
  stalePreview.leadCopy.transition.leadClock.witness.guest.beatGridMs[3]!+=1;
  const sessionsBefore=await sessions.listSessions(owner);
  assert.equal((await copyRequest(stalePreview)).status,409,"changed measured preview must not be kept");
  const corruptPreview=structuredClone(copyBody);
  corruptPreview.leadCopy.transition.leadClock.witness.routes[0]!.offsetMs+=100;
  assert.equal((await copyRequest(corruptPreview)).status,409,"malformed witness must not be treated as missing");
  const changedTrim=structuredClone(copyBody);
  changedTrim.leadCopy.transition.leadClock.witness.routes.find(r=>r.role==="bass")!.fittedGain=1;
  assert.equal((await copyRequest(changedTrim)).status,409,"an unmeasured replacement for the accepted fit trim must not be saved");
  const changedCorrection=structuredClone(copyBody);
  changedCorrection.leadCopy.transition.leadClock.witness.host.mixCorrectionAssetId=null;
  assert.equal((await copyRequest(changedCorrection)).status,409,"a different hidden bank identity is not the preview that was heard");
  assert.equal((await sessions.listSessions(owner)).length,sessionsBefore.length);
  const copyResponse=await copyRequest(copyBody);
  assert.equal(copyResponse.status, 201, await copyResponse.clone().text());
  const { session: copy } = await copyResponse.json() as { session: { id: string } };
  const sessionRoute = await import(new URL("../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/route.ts", import.meta.url).href);
  const coldResponse = await sessionRoute.GET(new Request("http://localhost/api/library/sessions/" + copy.id), { params: Promise.resolve({ id: copy.id }) });
  assert.equal(coldResponse.status, 200);
  const { session: cold } = await coldResponse.json() as { session: Awaited<ReturnType<typeof sessions.getSession>> };
  assert.notEqual(cold.currentSessionTrackId, aId);
  const copied = cold.tracks.find(t => t.id === cold.currentSessionTrackId)!;
  assert.deepEqual(copied.transition.leadClock, { trackId: b.track.id, start: 2, ...plan.groove.pin, witness });
  assert.deepEqual(copied.stemMix, mixes);
  assert.equal(copied.mixCorrectionAssetId,a.correctionId);
  assert.deepEqual(new Set(copied.stems.map(s=>s.stemType)),new Set(roles));
  assert(copied.stems.every(stem=>stem.pcmGeometry?.frames===24*44100), "the actual canonical bank has exact geometry");
  assert.deepEqual(cold.keyShifts[copied.id], { trackId: a.track.id, semitones: 1 });
  assert.equal(cold.positionSeconds, 2);
  for (const spec of specs) {
    const saved = cold.swaps.find(s => s.stemType === spec.stemType)!;
    assert.equal(saved.toStemAssetId, b.stems.get(spec.stemType));
    assert.equal(saved.fittedStretchRatio, .9);
    assert.equal(saved.fittedGain,spec.fittedGain);
    assert.equal(saved.atSeconds, spec.atSeconds);
    assert.equal(saved.donorEntryOffsetMs, spec.donorEntryOffsetMs);
    assert.equal(saved.passageShift, spec.passageShift);
  }
  const unchanged = await sessions.getSession(owner, original.id);
  assert.equal(unchanged.currentSessionTrackId, aId);
  assert.deepEqual(unchanged.swaps.map(s => s.id), before.swaps.map(s => s.id));
  assert.equal(unchanged.swaps.find(s=>s.stemType==="other")!.fittedStretchRatio,null,"do not invent historical A Fit rate");
  assert.equal(unchanged.swaps.find(s=>s.stemType==="other")!.fittedGain,null,"do not invent historical A Fit trim");
  assert.equal(unchanged.tracks.find(t => t.id === aId)?.transition.leadClock, undefined);
  const handoffRoute = await import(new URL("../../../../../../artifacts/api-server/src/imported/library/sessions/[id]/studio-handoff/route.ts", import.meta.url).href);
  const handoff = (keptClock: typeof clock, selected=specs) => handoffRoute.POST(new Request("http://localhost/api/library/sessions/" + copy.id + "/studio-handoff", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      sessionTrackIds: [copied.id], keptClock, trackEdits: [{ sessionTrackId: copied.id, stemMix: mixes,
        fittedTransforms: selected.map(s => ({ stemType: s.stemType, stemAssetId: b.stems.get(s.stemType)!,
          sourceRate: 1/.9, pitchShiftSemitones: s.passageShift, fittedGain: s.fittedGain })) }],
    }),
  }), { params: Promise.resolve({ id: copy.id }) });
  const projectsBefore = await db.db.select({ id: schema.projects.id }).from(schema.projects);
  for (const stale of [{...clock, rate:.93}, {...clock, endMs:24000}, {...clock, endMs:20000}]) {
    const refusal = await handoff(stale);
    assert.equal(refusal.status, 400, "a stale or arbitrary clock must not create an arrangement: " + await refusal.clone().text());
  }
  assert.equal((await db.db.select({ id: schema.projects.id }).from(schema.projects)).length, projectsBefore.length);
  const accepted = await handoff(clock);
  assert.equal(accepted.status, 201, await accepted.clone().text());
  const { handoff: initially } = await accepted.json() as { handoff: Awaited<ReturnType<typeof sessions.sendSessionToStudio>> };
  assert.equal(initially.appliedTransforms?.tempoBpm, 108, "the Studio tempo must be the audible B clock, not A's source BPM");
  assert.equal(initially.appliedTransforms?.tempoReference, b.track.title);
  // Publish a different complete separation job for the same source on
  // both sides. Keep owns the old visible bank plus exact support identity;
  // the ordinary Library still elects the latest jobs.
  const newBank=async(t:typeof a,baseFrequency:number)=>{
    const [row]=await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,t.track.id));
    const [source]=await db.db.select().from(schema.sourceAssets).where(eq(schema.sourceAssets.id,row.sourceAssetId));
    const [job]=await db.db.insert(schema.processingJobs).values({projectId:t.track.studioProjectId,sourceAssetId:source.id,
      type:"separation",status:"complete",stage:"complete",idempotencyKey:"later-bank:"+source.id,
      model:deep?"deep_6s":"keep-clock-control",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),
      requestedDevice:"cpu",completedAt:new Date()}).returning();
    const laterIds=new Map<string,string>();
    for(const [i,role] of [...roles,"mix-correction"].entries()){
      const file=path.join(root!,t.track.id+"-later-"+role+".wav"),storageKey="later-bank/"+t.track.id+"/"+role+".wav";
      const frames=t.seconds*44100+17,checksumSha256=await marker(file,frames,baseFrequency+i*61);
      await getStorage().putFile(storageKey,file,"audio/wav");
      const [stem]=await db.db.insert(schema.stemAssets).values({projectId:t.track.studioProjectId,sourceAssetId:source.id,
        separationJobId:job.id,stemType:role,engine:role==="mix-correction"?"waveyard-source-residual":"demucs",
        model:deep?"deep_6s":"keep-clock-control",modelVersion:"2",storageKey,checksumSha256,
        durationSeconds:t.seconds,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",
        fileSizeBytes:statSync(file).size,createdAt:new Date(Date.now()+2000)}).returning();
      laterIds.set(role,stem.id);
    }
    return laterIds;
  };
  const newA=await newBank(a,2100),newB=await newBank(b,2500);
  for(const [t,ids] of [[a,newA],[b,newB]] as const){
    const latest=await service.getTrack(owner,t.track.id);
    assert.ok(latest);
    assert.deepEqual(new Set(latest.stems.map(s=>s.id)),new Set(roles.map(r=>ids.get(r))));
    assert.equal(latest.mixCorrectionAssetId,ids.get("mix-correction"));
    assert.equal(latest.durationSeconds,t.seconds+17/44100);
    assert.ok([...t.stems.values()].every(id=>latest.alternateStems?.some(s=>s.id===id)));
  }
  const afterSeparation=await sessions.getSession(owner,copy.id);
  const oldHost=afterSeparation.tracks.find(t=>t.id===copied.id)!;
  const oldGuest=afterSeparation.tracks.find(t=>t.track.id===b.track.id)!;
  assert.deepEqual(new Set(oldHost.stems.map(s=>s.id)),new Set(a.stems.values()));
  assert.deepEqual(new Set(oldGuest.stems.map(s=>s.id)),new Set(b.stems.values()));
  assert.equal(oldHost.mixCorrectionAssetId,a.correctionId);
  assert.equal(oldGuest.mixCorrectionAssetId,null);
  assert.deepEqual(new Set(oldHost.playback?.assetIds),new Set([...a.stems.values(),a.correctionId!]));
  assert.equal(oldHost.track.durationSeconds,a.seconds);
  assert.equal(oldGuest.track.durationSeconds,b.seconds);
  assert.deepEqual(afterSeparation.swaps.map(s=>s.id),cold.swaps.map(s=>s.id));
  const otherChoice=specs.find(s=>s.stemType==="other")!;
  await assert.rejects(()=>sessions.saveStemSelection({ownerId:owner,sessionId:copy.id,sessionTrackId:copied.id,
    ...otherChoice,toTrackId:b.track.id,toStemAssetId:newB.get("other")!,fittedStretchRatio:.9}),
    /exact audio|same|selected|available/i,"a different donor bank must not replace old B's source");
  // A measured but genuinely variable B clock cannot be silently collapsed
  // into the old affine render. The already-created arrangement is immutable.
  const [bRow] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id,b.track.id));
  const variableGrid = b.beatGrid.map((ms,i)=>ms+(i%2?15:0));
  const variablePlan = planLeadGroove(a.beatGrid,variableGrid,2000,.9,routes,.8,1.2,[120,108],plan.groove.pin);
  assert.ok(variablePlan.groove, variablePlan.problem);
  assert.notEqual(variablePlan.groove.rateAt(2000),variablePlan.groove.rateAt(2500));
  await db.db.update(schema.sourceAnalyses).set({bpm:110,beatGrid:JSON.stringify(variableGrid)}).where(eq(schema.sourceAnalyses.sourceAssetId,bRow.sourceAssetId));
  await db.db.update(schema.sourceSectionAnalyses).set({status:"unavailable"}).where(eq(schema.sourceSectionAnalyses.sourceAssetId,bRow.sourceAssetId));
  const refreshed=await sessions.getSession(owner,copy.id);
  const refreshedLead=refreshed.tracks.find(t=>t.id===copied.id)!;
  const refreshedPartner=refreshed.tracks.find(t=>t.track.id===b.track.id)!;
  assert.equal(refreshedPartner.analysis?.bpm,110);
  assert.deepEqual(refreshedPartner.analysis?.beatGridMs,variableGrid);
  assert.deepEqual(refreshedLead.transition.leadClock?.witness,witness);
  assert.equal(refreshedPartner.analysis?.sections,null);
  assert.equal(fittedLevelGain(hostAnalysis,refreshedPartner.analysis!,a.beatGrid,"bass",a.stems.get("bass")!,
    b.stems.get("bass")!,0,0,.9),1,"new level evidence would reset old trim without its witness");
  assert.equal((await handoff(clock,specs.map(s=>({...s,fittedGain:1})))).status,400,"stale rederived trim must not change the kept B mix");
  assert.equal((await handoff(clock,specs.map(s=>s.stemType==="bass"?{...s,passageShift:-2}:s))).status,400,
    "a stale donor transpose cannot alter the accepted Bass");

  const resolved=resolveLeadClockGrids(refreshedLead.transition.leadClock?.witness,
    {trackId:a.track.id,stemAssetIds:refreshedLead.stems.map(s=>s.id),mixCorrectionAssetId:refreshedLead.mixCorrectionAssetId},
    {trackId:b.track.id,stemAssetIds:refreshedPartner.stems.map(s=>s.id),mixCorrectionAssetId:refreshedPartner.mixCorrectionAssetId},null,null);
  assert.deepEqual(resolved,{host:witness.host,guest:witness.guest});
  // The old shared clock was constant and accepted; new analysis must not
  // retime the saved copy or refuse its still-available original evidence.
  const afterAnalysis=await handoff(clock);
  assert.equal(afterAnalysis.status,201,await afterAnalysis.clone().text());
  const {handoff:studio}=await afterAnalysis.json() as {handoff:Awaited<ReturnType<typeof sessions.sendSessionToStudio>>};
  assert.equal(studio.appliedTransforms?.tempoBpm,108);
  assert.equal((await handoff({...clock,rate:110/120})).status,400,"new BPM must not replace accepted B clock");
  assert.equal((await db.db.select({ id: schema.projects.id }).from(schema.projects)).length, projectsBefore.length+2);
  const remixRoute = await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts", import.meta.url).href);
  const versionsRoute = await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts", import.meta.url).href);
  const { handleExportJob } = await import("../worker-local/export");
  const url = "http://localhost/api/remixes/" + studio.remixSessionId;
  const params = { params: Promise.resolve({ id: studio.remixSessionId }) };
  type Clip = { stemAssetId:string; timelineStartMs:number; sourceOffsetMs:number; sourceRate:number; pitchShiftSemitones:number|null; durationMs:number; gain:number };
  type State = { remix:Record<string,unknown>; tracks:Array<{ stemAssetId:string; volume:number; clips:Clip[] }>; automation:unknown[] };
  const read=async()=>{const response=await remixRoute.GET(new Request(url),params);assert.equal(response.status,200);return await response.json() as State};
  const state=await read();
  assert.equal(state.remix.tempoBpm,108);
  assert.ok(state.tracks.every(t=>![...newA.values(),...newB.values()].includes(t.stemAssetId)));
  assert.ok(state.tracks.every(t=>t.stemAssetId!==a.correctionId),"do not enable a transformed residual without its eligibility contract");
  const clip=(id:string)=>state.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===id)!;
  const lane=(id:string)=>state.tracks.find(t=>t.stemAssetId===id)!;
  for (const spec of specs) {
    const id=b.stems.get(spec.stemType)!;
    const donor=clip(id);
    const start=Math.max(clock.startMs,spec.atSeconds*1000);
    assert.equal(donor.timelineStartMs,Math.round((start-clock.startMs)/clock.rate));
    assert.equal(donor.sourceOffsetMs,Math.round(spec.donorEntryOffsetMs+(start-spec.atSeconds*1000)/.9));
    assert.ok(Math.abs(donor.sourceRate-1)<1e-9);
    assert.equal(donor.pitchShiftSemitones,spec.passageShift);
    assert.ok(Math.abs(donor.gain-spec.fittedGain)<1e-6);
    assert.equal(lane(id).volume,mixes[spec.stemType]);
    if(spec.atSeconds>2){
      const prefix=clip(a.stems.get(spec.stemType)!);
      assert.equal(prefix.sourceOffsetMs,2000);
      assert.equal(prefix.durationMs,donor.timelineStartMs);
      assert.equal(prefix.sourceRate,.9);
      assert.equal(prefix.pitchShiftSemitones,1);
    }
  }
  const drums=clip(a.stems.get("drums")!);
  assert.equal(drums.sourceRate,.9);assert.equal(drums.sourceOffsetMs,2000);assert.equal(drums.pitchShiftSemitones,1);
  assert.equal(drums.durationMs,Math.round((clock.endMs-clock.startMs)/clock.rate));
  assert.ok(!clip(b.stems.get("drums")!));
  if(deep) for(const role of ["guitar","piano"] as const){
    const native=clip(a.stems.get(role)!);
    assert.equal(native.sourceRate,.9);assert.equal(native.sourceOffsetMs,2000);
    assert.equal(native.durationMs,drums.durationMs);assert.equal(native.pitchShiftSemitones,1);
    assert.equal(lane(a.stems.get(role)!).volume,mixes[role]);
    assert.ok(!clip(b.stems.get(role)!));
  }
  const render = async(startMs:number,endMs:number,name:string) => {
    const cropped=state.tracks.map(t=>({...t,clips:t.clips.flatMap(c=>{
      const lo=Math.max(startMs,c.timelineStartMs),hi=Math.min(endMs,c.timelineStartMs+c.durationMs);
      return hi<=lo?[]:[{...c,timelineStartMs:lo-startMs,sourceOffsetMs:Math.round(c.sourceOffsetMs+(lo-c.timelineStartMs)*c.sourceRate),durationMs:hi-lo}];
    })}));
    const current=await read();
    const saved=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...current.remix,tracks:cropped,automation:current.automation,expectedVersion:current.remix.version})}),params);
    assert.equal(saved.status,200,await saved.clone().text());
    const reopened=await read();
    assert.equal(reopened.remix.tempoBpm,108);
    const versionResponse=await versionsRoute.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name})}),params);
    assert.equal(versionResponse.status,201,await versionResponse.clone().text());
    const {version}=await versionResponse.json() as {version:{id:string}};
    const [job]=await db.db.insert(schema.exportJobs).values({projectId:studio.projectId,remixSessionId:studio.remixSessionId,remixVersionId:version.id,requestedById:owner,idempotencyKey:"kept-b:"+randomUUID(),format:"wav",sampleRate:44100,channels:2}).returning();
    await handleExportJob({exportJobId:job.id,projectId:studio.projectId,remixSessionId:studio.remixSessionId,remixVersionId:version.id,format:"wav"});
    const [completed]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));
    assert.equal(completed.status,"complete",completed.errorMessage??name);
    const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));
    const output=path.join(root!,name+(deep?"-deep":"-standard")+".wav");await getStorage().getToFile(asset.storageKey,output);
    assert.deepEqual(pcmWavFrameCount(output),{sampleRate:44100,frames:Math.round((endMs-startMs)*44.1)});
    return {output,reopened};
  };
  const across=await render(1000,7000,"kept-b-across-both");
  const later=await render(10000,12000,"kept-b-after-both");
  const laterVoice=later.reopened.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===b.stems.get("vocals"))!;
  const laterOther=later.reopened.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===b.stems.get("other"))!;
  assert.equal(laterVoice.sourceOffsetMs,12222);
  assert.equal(laterOther.sourceOffsetMs,13334);
  for(const channel of [0,1]){
    const mag=(file:string,f:number,lo:number,hi:number)=>pcmWavToneMagnitude(file,f,lo,hi,channel);
    assert.ok(mag(across.output,311*2**(1/12),100,900)>.04,"original vocal before its own entry");
    assert.ok(mag(across.output,523,1600,3000)>.04,"exact donor vocal follows B timing");
    assert.ok(mag(across.output,311*2**(1/12),1600,3000)<.005,"original vocal stops");
    assert.ok(mag(across.output,997*2**(1/12),1500,3000)>.04,"original Instruments remain until independent entry");
    assert.ok(mag(across.output,997*2**(1/12),4000,5600)<.005,"original Instruments stop at their entry");
    assert.ok(mag(across.output,1400*2**(2/12),4000,5600)>.04,"fitted Instruments keep pitch and source before marker");
    assert.ok(mag(later.output,1700*2**(2/12),200,1800)>.04,"later crop begins on the mapped source marker");
    assert.ok(mag(later.output,1400*2**(2/12),200,1800)<.01,"older Instruments marker not replayed");
    assert.ok(mag(later.output,330*2**(-3/12),200,1800)>.04,"bass trim and pitch survive later crop");
    assert.ok(mag(later.output,733*2**(1/12),200,1800)>.04,"native drums retained on B clock");
    if(deep){
      assert.ok(mag(later.output,1050*2**(1/12),200,1800)>.02,"named original guitar survives the Other swap");
      assert.ok(mag(later.output,1160*2**(1/12),200,1800)>.02,"named original piano survives the Other swap");
      assert.ok(mag(later.output,1500,200,1800)<.005&&mag(later.output,1900,200,1800)<.005,"unselected donor guitar and piano stay out");
    }
    assert.ok(mag(later.output,311*2**(1/12),200,1800)<.005&&mag(later.output,997*2**(1/12),200,1800)<.005,"no original prefixes after both entries");
  }
  // An explicit restore removes only the chosen donor. The old Bass
  // clock anchor must not be re-elected from the remaining vocal/Other.
  const bassSwap=refreshed.swaps.find(s=>s.stemType==="bass")!;
  await sessions.removeStemSwap(owner,copy.id,bassSwap.id);
  const restored=await sessions.getSession(owner,copy.id);
  assert.deepEqual(restored.tracks.find(t=>t.id===copied.id)!.transition.leadClock?.witness,witness);
  const restoreResponse=await handoff(clock,specs.filter(s=>s.stemType!=="bass"));
  assert.equal(restoreResponse.status,201,await restoreResponse.clone().text());
  const {handoff:restoredStudio}=await restoreResponse.json() as {handoff:Awaited<ReturnType<typeof sessions.sendSessionToStudio>>};
  assert.equal(restoredStudio.appliedTransforms?.tempoBpm,108);
  const restoredResponse=await remixRoute.GET(new Request("http://localhost/api/remixes/"+restoredStudio.remixSessionId),{params:Promise.resolve({id:restoredStudio.remixSessionId})});
  assert.equal(restoredResponse.status,200);
  const restoredState=await restoredResponse.json() as State;
  const restoredBass=restoredState.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===a.stems.get("bass"))!;
  assert.equal(restoredBass.sourceRate,.9);assert.equal(restoredBass.sourceOffsetMs,2000);
  assert.ok(!restoredState.tracks.some(t=>t.stemAssetId===b.stems.get("bass")));
  // A deliberate new Fit of the same Other take may accept a different
  // level after analysis changes; it must not re-level the retained vocal.
  const otherSpec=specs.find(s=>s.stemType==="other")!;
  await sessions.saveStemSelection({ownerId:owner,sessionId:copy.id,sessionTrackId:copied.id,
    ...otherSpec,toTrackId:b.track.id,toStemAssetId:b.stems.get("other")!,fittedStretchRatio:.9,fittedGain:1});
  assert.equal((await handoff(clock,specs.filter(s=>s.stemType!=="bass"))).status,400,"the explicit refit supersedes only its prior trim");
  const refreshedSpecs=specs.filter(s=>s.stemType!=="bass").map(s=>s.stemType==="other"?{...s,fittedGain:1}:s);
  const refitResponse=await handoff(clock,refreshedSpecs);
  assert.equal(refitResponse.status,201,await refitResponse.clone().text());
  const {handoff:refitStudio}=await refitResponse.json() as {handoff:Awaited<ReturnType<typeof sessions.sendSessionToStudio>>};
  assert.equal(refitStudio.appliedTransforms?.tempoBpm,108);
  const refitState=await (await remixRoute.GET(new Request("http://localhost/api/remixes/"+refitStudio.remixSessionId),
    {params:Promise.resolve({id:refitStudio.remixSessionId})})).json() as State;
  const refitOther=refitState.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===b.stems.get("other"))!;
  assert.equal(refitOther.gain,1);assert.equal(refitOther.timelineStartMs,clip(b.stems.get("other")!).timelineStartMs);
  const refitVoice=refitState.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===b.stems.get("vocals"))!;
  assert.equal(refitVoice.gain,clip(b.stems.get("vocals")!).gain);assert.equal(refitVoice.sourceOffsetMs,4444);
  // Key-mode Preserve is a deliberate creative override, not a request to
  // alter the clock or level. Reject the stale previous transpose but accept
  // the same selected donor at its native pitch.
  await sessions.saveSessionState(owner,copy.id,copied.id,2,{mode:"preserve",shifts:{}});
  assert.equal((await handoff(clock,refreshedSpecs)).status,400);
  const preserveSpecs=refreshedSpecs.map(s=>({...s,passageShift:0}));
  const preserveResponse=await handoff(clock,preserveSpecs);
  assert.equal(preserveResponse.status,201,await preserveResponse.clone().text());
  const {handoff:preserveStudio}=await preserveResponse.json() as {handoff:Awaited<ReturnType<typeof sessions.sendSessionToStudio>>};
  assert.equal(preserveStudio.appliedTransforms?.tempoBpm,108);
  const preserveState=await (await remixRoute.GET(new Request("http://localhost/api/remixes/"+preserveStudio.remixSessionId),
    {params:Promise.resolve({id:preserveStudio.remixSessionId})})).json() as State;
  const preserveOther=preserveState.tracks.flatMap(t=>t.clips).find(c=>c.stemAssetId===b.stems.get("other"))!;
  assert.equal(preserveOther.pitchShiftSemitones,0);assert.equal(preserveOther.gain,refitOther.gain);
  assert.equal(preserveOther.timelineStartMs,refitOther.timelineStartMs);
  // An old B row genuinely lacked the accepted grid. Do not retroactively
  // assign it the new evidence; the legacy variable-clock refusal remains.
  const legacy=structuredClone(restored.tracks.find(t=>t.id===copied.id)!.transition);
  delete legacy.leadClock!.witness;
  await db.db.update(schema.listenSessionTracks).set({transition:JSON.stringify(legacy)}).where(eq(schema.listenSessionTracks.id,copied.id));
  assert.equal((await handoff(clock,preserveSpecs)).status,400);
  // A missing historical asset cannot be replaced with today's bank.
  await db.db.update(schema.listenSessionTracks).set({transition:JSON.stringify(restored.tracks.find(t=>t.id===copied.id)!.transition)}).where(eq(schema.listenSessionTracks.id,copied.id));
  const [missingStem]=await db.db.select().from(schema.stemAssets).where(eq(schema.stemAssets.id,a.stems.get("drums")!));
  await getStorage().delete(missingStem.storageKey);
  const unavailable=await sessions.getSession(owner,copy.id);
  const unavailableHost=unavailable.tracks.find(t=>t.id===copied.id)!;
  assert.equal(unavailableHost.playback,null);assert.equal(unavailableHost.stems.length,0);
  const futureLibrary=await service.getTrack(owner,a.track.id);
  assert.equal(futureLibrary!.stems.find(s=>s.stemType==="drums")!.id,newA.get("drums"));
  assert.equal((await handoff(clock,preserveSpecs)).status,400);

  if(!deep){
    // A separate exact Standard bank, with no hidden residual support.
    // Deliberately different beat intervals make the accepted B clock
    // non-affine. All audio here is diagnostic PCM, not a song or demix.
    const va=await seed("Variable-clock A",20,120,[301,733,230,997]);
    const vb=await seed("Variable-clock B",26,108,[523,880,330,1400],true);
    const session=await sessions.createSession(owner,"Variable kept lead diagnostic");
    const first=await sessions.addTrackToSession({ownerId:owner,sessionId:session.id,trackId:va.track.id});
    const entryId=first.tracks[0]!.id;
    await sessions.addTrackToSession({ownerId:owner,sessionId:session.id,trackId:vb.track.id});
    await sessions.saveSessionState(owner,session.id,entryId,2,{mode:"match",shifts:{}});
    const picks=[{stemType:"bass" as const,atSeconds:0,donorEntryOffsetMs:0,passageShift:2},
      {stemType:"vocals" as const,atSeconds:4,donorEntryOffsetMs:4444,passageShift:0}];
    for(const spec of picks)await sessions.saveStemSelection({ownerId:owner,sessionId:session.id,sessionTrackId:entryId,
      ...spec,toTrackId:vb.track.id,toStemAssetId:vb.stems.get(spec.stemType)!,fittedStretchRatio:.9,fittedGain:1});
    const before=await sessions.getSession(owner,session.id);
    const routes=picks.map(spec=>makeLeadClockRoute({role:spec.stemType,stretch:.9,fromStemAssetId:va.stems.get(spec.stemType)!,
      toStemAssetId:vb.stems.get(spec.stemType)!,startMs:spec.atSeconds*1000,donorEntryOffsetMs:spec.donorEntryOffsetMs,durationMs:26000,fittedGain:1}));
    const proof=readLeadClockWitness({version:1,host:{trackId:va.track.id,stemAssetIds:[...va.stems.values()],mixCorrectionAssetId:null,bpm:120,beatGridMs:va.beatGrid},
      guest:{trackId:vb.track.id,stemAssetIds:[...vb.stems.values()],mixCorrectionAssetId:null,bpm:108,beatGridMs:vb.beatGrid},routes});
    assert.ok(proof);
    const plan=planLeadGroove(va.beatGrid,vb.beatGrid,2000,.9,routes,.8,1.2,[120,108]);
    assert.ok(plan.groove,plan.problem);
    const {captureKeptLeadGeometry}=await import("./kept-lead-geometry");
    const geometry=captureKeptLeadGeometry(plan.groove,2000,va.beatGrid);assert.ok(geometry);
    const gain={vocals:.42,drums:.32,bass:.4,other:.35};
    const copy=await copyRequest({name:"Kept variable",leadCopy:{sessionId:session.id,itemId:entryId,swapIds:before.swaps.map(s=>s.id),
      stemMix:gain,keyMatchMode:"match",keyShifts:{},transition:{mode:"manual",crossfadeSeconds:0,keepStems:[],
      leadClock:{trackId:vb.track.id,start:2,...plan.groove.pin,witness:proof}}}});
    assert.equal(copy.status,201,await copy.clone().text());
    const copyId=(await copy.json()).session.id as string;
    const cold=await sessions.getSession(owner,copyId),keptEntry=cold.tracks.find(t=>t.id===cold.currentSessionTrackId)!;
    const send=(clock:unknown)=>handoffRoute.POST(new Request("http://localhost/api/library/sessions/"+copyId+"/studio-handoff",{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({sessionTrackIds:[keptEntry.id],keptClock:clock,
        trackEdits:[{sessionTrackId:keptEntry.id,stemMix:gain,fittedTransforms:picks.map(s=>({stemType:s.stemType,stemAssetId:vb.stems.get(s.stemType),
          sourceRate:1/.9,pitchShiftSemitones:s.passageShift,fittedGain:1}))}]})}),{params:Promise.resolve({id:copyId})});
    const requestClock={startMs:geometry.startMs,endMs:geometry.endMs,geometry};
    const tampered=structuredClone(requestClock);(tampered.geometry.points[2] as {outputMs:number}).outputMs+=1;
    assert.equal((await send(tampered)).status,400);
    const result=await send(requestClock);assert.equal(result.status,201,await result.clone().text());
    const studio=(await result.json()).handoff as Awaited<ReturnType<typeof sessions.sendSessionToStudio>>;
    const url="http://localhost/api/remixes/"+studio.remixSessionId,params={params:Promise.resolve({id:studio.remixSessionId})};
    const read=async()=>{const response=await remixRoute.GET(new Request(url),params);assert.equal(response.status,200,await response.clone().text());return await response.json() as any;};
    const initial=await read(),all=initial.tracks.flatMap((t:any)=>t.clips);
    assert.equal(all.length,5);assert.ok(all.every((c:any)=>c.localTempoMap?.preparedRole?.keptReplay&&c.sourceRate===null));
    const donorVoice=all.find((c:any)=>c.stemAssetId===vb.stems.get("vocals")),hostVoice=all.find((c:any)=>c.stemAssetId===va.stems.get("vocals"));
    assert.ok(donorVoice&&hostVoice);assert.equal(donorVoice.sourceOffsetMs,4444);
    assert.equal(hostVoice.localTempoMap.preparedRole.timelineStartFrame+hostVoice.localTempoMap.preparedRole.clipFrames,
      donorVoice.localTempoMap.preparedRole.timelineStartFrame);
    assert.equal(all.find((c:any)=>c.stemAssetId===vb.stems.get("bass")).pitchShiftSemitones,2);
    const [initialVersion]=await db.db.select().from(schema.remixVersions).where(eq(schema.remixVersions.remixSessionId,studio.remixSessionId));
    assert.ok(initialVersion);
    // Mixer edits keep the exact shared clock and do not refit other roles.
    const adjusted={...initial,tracks:initial.tracks.map((t:any,i:number)=>i===0?{...t,volume:.2}:t)};
    const edit=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({
      ...adjusted.remix,tracks:adjusted.tracks,automation:adjusted.automation,expectedVersion:initial.remix.version})}),params);
    assert.equal(edit.status,200,await edit.clone().text());
    const edited=await read();
    assert.deepEqual(edited.tracks.map((t:any)=>t.clips.map((c:any)=>c.localTempoMap)),initial.tracks.map((t:any)=>t.clips.map((c:any)=>c.localTempoMap)));
    const versionResponse=await versionsRoute.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Variable lead mixer edit"})}),params);
    assert.equal(versionResponse.status,201,await versionResponse.clone().text());
    const version=(await versionResponse.json()).version;
    const restoreRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts",import.meta.url).href);
    for(const id of [initialVersion.id,version.id]){
      const restored=await restoreRoute.POST(new Request(url+"/versions/"+id+"/restore",{method:"POST"}),{params:Promise.resolve({id:studio.remixSessionId,versionId:id})});
      assert.equal(restored.status,200,await restored.clone().text());
    }
    const state=await read();
    const assetRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts",import.meta.url).href);
    const {preparedRangeSourceBinding}=await import("../studio/prepared-range-binding");
    const {decodeWav16}=await import("../mixer/synth");
    const outputFrames=Math.round(geometry.points.at(-1)!.outputMs*44.1);
    const mix=new Float32Array(outputFrames*2);
    for(const track of state.tracks){
      for(const c of track.clips){
        const map=c.localTempoMap,p=map.preparedRole,binding=preparedRangeSourceBinding(map);
        assert.ok(binding);
        for(let from=0;from<p.clipFrames;from+=44100*10){
          const to=Math.min(p.clipFrames,from+44100*10);
          const response=await assetRoute.GET(new Request("http://localhost/api/assets/"+c.stemAssetId+"?nativeClip="+c.id+"&fromFrame="+from+"&toFrame="+to+"&preparedBinding="+encodeURIComponent(binding)),{params:Promise.resolve({id:c.stemAssetId})});
          assert.equal(response.status,200,response.status===200?"":await response.clone().text());
          const values=new Float32Array(await response.arrayBuffer());assert.equal(values.length,(to-from)*2);
          for(let i=0;i<values.length;i++)mix[(p.timelineStartFrame+from)*2+i]+=values[i]!*track.volume*c.gain;
        }
      }
    }
    const [job]=await db.db.insert(schema.exportJobs).values({projectId:studio.projectId,remixSessionId:studio.remixSessionId,remixVersionId:version.id,
      requestedById:owner,idempotencyKey:"variable-kept:"+randomUUID(),format:"wav",sampleRate:44100,channels:2}).returning();
    await handleExportJob({exportJobId:job.id,projectId:studio.projectId,remixSessionId:studio.remixSessionId,remixVersionId:version.id,format:"wav"});
    const [completed]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));
    assert.equal(completed.status,"complete",completed.errorMessage??"exact variable lead export");
    const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));
    const output=path.join(root!,"variable-kept-full.wav");await getStorage().getToFile(asset.storageKey,output);
    const pcm=decodeWav16(readFileSync(output));assert.ok(pcm);
    assert.equal(pcm.frames,outputFrames);
    let squares=0;for(let i=0;i<mix.length;i++)squares+=(mix[i]!-pcm.samples[i]!)**2;
    assert.ok(Math.sqrt(squares/mix.length)*32768<=2,"actual prepared Studio ranges and exact export agree");
  }
});

test("protected spectral native Bass and Instruments use the same audible clock in preview, cold Studio and WAV export",async()=>{
 const owner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {encodeWav16,decodeWav16}=await import("../mixer/synth");
 const {PROTECTED_SPECTRAL_CLOCK_MODE,validateNativeProtectedSpectralPlan}=await import("../studio/protected-spectral-clock-geometry");
 const {preparedRangeSourceBinding}=await import("../studio/prepared-range-binding");
 const {renderNativeRoleTrack}=await import("../studio/native-lead-role-render");
 const sr=44100,donorFrames=sr*48,leadFrames=sr*96;
 const [project]=await db.db.insert(schema.projects).values({ownerId:owner,title:"Protected spectral clock diagnostic",kind:"studio"}).returning();
 const marks:number[]=[];let at=.5,index=0;while(at<47.5){marks.push(Math.round(at*sr));at+=[.43,.63,.51,.36,.48,.72,.53][index++%7]!;}
 const types=["vocals","drums","bass","other"] as const;
 const seed=async(label:string,n:number,isDonor:boolean)=>{
  const raw=new Float32Array(n*2),pcm=new Map<string,Float32Array>();
  const period=isDonor?.5:.565;
  for(const role of types){
   const lane=new Float32Array(n*2),frequency=role==="vocals"?(isDonor?440:220):role==="bass"?(isDonor?97:170):role==="other"?(isDonor?327:330):110;
   for(let i=0;i<n;i++){
    const time=i/sr,p=time%period,tone=role==="drums"?(p<.07?.22*Math.exp(-p*65)*Math.sin(2*Math.PI*frequency*p)+.08*Math.exp(-p*100)*Math.sin(2*Math.PI*1100*p):0):(isDonor&&(role==="bass"||role==="other")?.19:.07)*Math.sin(2*Math.PI*frequency*time);
    lane[2*i+1]=tone;if(!isDonor||role==="vocals"||role==="drums")lane[2*i]=tone;
   }
   if(isDonor&&(role==="bass"||role==="other")){
    let random=0x987654;for(const start of marks)for(let i=0;i<441;i++){random=(Math.imul(1664525,random)+1013904223)>>>0;lane[(start+i)*2]=.04*Math.sin(Math.PI*i/441)*(random/0x80000000-1);}
   }
   for(let i=0;i<raw.length;i++)raw[i]!+=lane[i]!;pcm.set(role,lane);
  }
  const stored=async(role:string,signal:Float32Array)=>{const bytes=encodeWav16(signal,sr),filePath=path.join(root!,label+"-"+role+".wav"),storageKey=`protected-spectral/${project.id}/${label}-${role}.wav`;writeFileSync(filePath,bytes);await getStorage().putFile(storageKey,filePath,"audio/wav");return {storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};};
  const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:label+".wav",mimeType:"audio/wav",...await stored("source",raw),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"protected-spectral:"+source.id,model:"standard",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
  const stems=new Map<string,typeof schema.stemAssets.$inferSelect>();
  for(const role of types){const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"diagnostic",modelVersion:"fixture",...await stored(role,pcm.get(role)!),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();stems.set(role,stem);}
  return {source,stems};
 };
 const lead=await seed("spectral-lead",leadFrames,false),donor=await seed("spectral-donor",donorFrames,true);
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
 const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
 const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
 const assetRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts",import.meta.url).href);
 const {handleExportJob}=await import("../worker-local/export");
 const url="http://localhost/api/waveyard/projects/"+project.id+"/mashup",choices={drums:"replace",bass:"retain",other:"retain"};
 const request=(action:string,fingerprint?:string)=>route.POST(new Request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,vocalsSourceId:lead.source.id,instrumentalSourceId:donor.source.id,nativeLeadSourceId:lead.source.id,alignmentStrategy:"full-length",stemDecisions:choices,...(fingerprint?{nativePlanFingerprint:fingerprint}:{})})}),{params:Promise.resolve({id:project.id})});
 const planned=await request("plan");assert.equal(planned.status,200,await planned.clone().text());
 const {nativeRolePlan:plan,nativePlanFingerprint:fingerprint}=await planned.json() as {nativeRolePlan:import("../studio/native-lead-role-clock").NativeRoleClockPlan;nativePlanFingerprint:string};
 console.log(JSON.stringify({ratio:plan.roles.find(r=>r.role==="bass")?.durationRatio,proof:plan.nativeMelodicGroupClock?.spectralClockRender?.version,paired:plan.nativeMelodicGroupClock?.actualPairedAttacks,roles:plan.roles.map(x=>[x.role,x.renderMode,x.entryFrame])}));
 assert(validateNativeProtectedSpectralPlan(plan),"the actual native planner must bind both donor roles to the measured new renderer");
 const preview=await request("render",fingerprint);assert.equal(preview.status,200,await preview.clone().text());const previewPcm=decodeWav16(new Uint8Array(await preview.arrayBuffer()))!;assert.equal(previewPcm.frames,plan.durationFrames);
 const saved=await request("save",fingerprint);assert.equal(saved.status,201,await saved.clone().text());const {remix}=await saved.json();
 const remixUrl="http://localhost/api/remixes/"+remix.id,params={params:Promise.resolve({id:remix.id})};
 const reopened=await remixRoute.GET(new Request(remixUrl),params);assert.equal(reopened.status,200);const state=await reopened.json();
 for(const role of ["bass","other"] as const){
  const p=plan.roles.find(r=>r.role===role)!,stem=donor.stems.get(role)!,lane=state.tracks.find((t:{stemAssetId:string})=>t.stemAssetId===stem.id),clip=lane.clips[0];
  assert.equal(clip.localTempoMap.preparedRole.renderMode,PROTECTED_SPECTRAL_CLOCK_MODE);
  const binding=preparedRangeSourceBinding(clip.localTempoMap);assert(binding);
  const from=sr*6,to=from+sr;const asset=await assetRoute.GET(new Request(`http://localhost/api/assets/${stem.id}?nativeClip=${clip.id}&fromFrame=${from}&toFrame=${to}&preparedBinding=${encodeURIComponent(binding)}&expectedVersion=${state.remix.version}`),{params:Promise.resolve({id:stem.id})});
  assert.equal(asset.status,200,await asset.clone().text());const actual=new Float32Array(await asset.arrayBuffer());
  const bytes=await getStorage().getBuffer(stem.storageKey,stem.fileSizeBytes+1024),decoded=decodeWav16(new Uint8Array(bytes))!;
  const expected=renderNativeRoleTrack(p,{role,sourceId:donor.source.id,sourceChecksumSha256:donor.source.checksumSha256,stemChecksumSha256:stem.checksumSha256!,sampleRate:44100,pcm:decoded.samples},plan.durationFrames);
  assert.deepEqual(actual,expected.slice((p.entryFrame+from)*2,(p.entryFrame+to)*2));
 }
 const put=await remixRoute.PUT(new Request(remixUrl,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),params);assert.equal(put.status,200,await put.clone().text());
 const versionResponse=await versionsRoute.POST(new Request(remixUrl+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Protected spectral cold version"})}),params);assert.equal(versionResponse.status,201,await versionResponse.clone().text());const {version}=await versionResponse.json();
 const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,requestedById:owner,idempotencyKey:"protected-spectral-export:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
 await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,format:"wav"});
 const [done]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));assert.equal(done.status,"complete",done.errorMessage??"export");const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));const f=path.join(root!,"protected-spectral-export.wav");await getStorage().getToFile(asset.storageKey,f);const exported=decodeWav16(readFileSync(f))!;assert.equal(exported.frames,previewPcm.frames);
 let squares=0;for(let i=0;i<exported.samples.length;i++)squares+=(exported.samples[i]!-previewPcm.samples[i]!)**2;
 const rms=Math.sqrt(squares/exported.samples.length)*32768;assert(rms<=1,"prepared spectral preview/export RMS sample error "+rms);console.log(JSON.stringify({frames:exported.frames,rms}));
});

test("protected native vocal intensity clock survives actual native plan, Studio and WAV export",async()=>{
 const owner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {encodeWav16,decodeWav16}=await import("../mixer/synth");
 const {VOCAL_INTENSITY_CLOCK_MODE,validateNativeVocalIntensityPlan}=await import("../studio/native-vocal-intensity-geometry");
 const {makeVocalIntensityDiagnostic}=await import("../studio/native-vocal-intensity-fixture");
 const {preparedRangeSourceBinding}=await import("../studio/prepared-range-binding");
 const {renderNativeRoleTrack}=await import("../studio/native-lead-role-render");
 const sr=44100,donorFrames=sr*96,leadFrames=sr*108;
 const [project]=await db.db.insert(schema.projects).values({ownerId:owner,title:"Native vocal intensity diagnostic",kind:"studio"}).returning();
 const types=["vocals","drums","bass","other"] as const;
 const seed=async(label:string,n:number,isDonor:boolean)=>{
  const raw=new Float32Array(n*2),pcm=new Map<string,Float32Array>(),period=isDonor?.5:.57;
  for(const role of types){
   const lane=role==="vocals"&&isDonor?makeVocalIntensityDiagnostic(7,n):new Float32Array(n*2);
   if(role!=="vocals"||!isDonor)for(let i=0;i<n;i++){
    const t=i/sr,p=t%period,frequency=role==="bass"?73:role==="other"?321:role==="vocals"?211:110;
    const value=role==="drums"?(p<.07?.26*Math.exp(-p*65)*Math.sin(2*Math.PI*frequency*p)+.12*Math.exp(-p*100)*Math.sin(2*Math.PI*1100*p):0):.023*Math.sin(2*Math.PI*frequency*t);
    lane[i*2]=lane[i*2+1]=value;
   }
   for(let i=0;i<raw.length;i++)raw[i]!+=lane[i]!;pcm.set(role,lane);
  }
  const stored=async(role:string,signal:Float32Array)=>{const bytes=encodeWav16(signal,sr),filePath=path.join(root!,label+"-"+role+".wav"),storageKey=`native-intensity/${project.id}/${label}-${role}.wav`;writeFileSync(filePath,bytes);await getStorage().putFile(storageKey,filePath,"audio/wav");return {storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};};
  const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:label+".wav",mimeType:"audio/wav",...await stored("source",raw),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"native-intensity:"+source.id,model:"standard",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
  const stems=new Map<string,typeof schema.stemAssets.$inferSelect>();
  for(const role of types){const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"diagnostic",modelVersion:"fixture",...await stored(role,pcm.get(role)!),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();stems.set(role,stem);}
  return {source,stems};
 };
 const lead=await seed("intensity-lead",leadFrames,false),donor=await seed("intensity-donor",donorFrames,true);
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
 const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
 const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
 const assetRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts",import.meta.url).href);
 const {handleExportJob}=await import("../worker-local/export");
 const url="http://localhost/api/waveyard/projects/"+project.id+"/mashup",choices={drums:"retain",bass:"retain",other:"retain"};
 const request=(action:string,fingerprint?:string)=>route.POST(new Request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,vocalsSourceId:donor.source.id,instrumentalSourceId:lead.source.id,nativeLeadSourceId:lead.source.id,alignmentStrategy:"full-length",stemDecisions:choices,...(fingerprint?{nativePlanFingerprint:fingerprint}:{})})}),{params:Promise.resolve({id:project.id})});
 const planned=await request("plan");assert.equal(planned.status,200,await planned.clone().text());
 const {nativeRolePlan:plan,nativePlanFingerprint:fingerprint}=await planned.json() as {nativeRolePlan:import("../studio/native-lead-role-clock").NativeRoleClockPlan;nativePlanFingerprint:string};
 console.log(JSON.stringify({ratio:plan.roles.find(r=>r.role==="vocals")?.durationRatio,proof:plan.nativeVocalIntensity,roles:plan.roles.map(x=>[x.role,x.renderMode,x.pitchSemitones,x.entryFrame,x.passes.length]),durationFrames:plan.durationFrames}));
 assert(validateNativeVocalIntensityPlan(plan),"actual independently measured native planner must qualify the new vocal renderer");
 const preview=await request("render",fingerprint);assert.equal(preview.status,200,await preview.clone().text());const previewPcm=decodeWav16(new Uint8Array(await preview.arrayBuffer()))!;assert.equal(previewPcm.frames,plan.durationFrames);
 const saved=await request("save",fingerprint);assert.equal(saved.status,201,await saved.clone().text());const {remix}=await saved.json();
 const remixUrl="http://localhost/api/remixes/"+remix.id,params={params:Promise.resolve({id:remix.id})};
 const reopened=await remixRoute.GET(new Request(remixUrl),params);assert.equal(reopened.status,200);const state=await reopened.json();
 const p=plan.roles.find(r=>r.role==="vocals")!,stem=donor.stems.get("vocals")!,lane=state.tracks.find((t:{stemAssetId:string})=>t.stemAssetId===stem.id),clip=lane.clips[0];
 assert.equal(clip.localTempoMap.preparedRole.renderMode,VOCAL_INTENSITY_CLOCK_MODE);
 const binding=preparedRangeSourceBinding(clip.localTempoMap);assert(binding);
 const bytes=await getStorage().getBuffer(stem.storageKey,stem.fileSizeBytes+1024),decoded=decodeWav16(new Uint8Array(bytes))!;
 const expected=renderNativeRoleTrack(p,{role:"vocals",sourceId:donor.source.id,sourceChecksumSha256:donor.source.checksumSha256,stemChecksumSha256:stem.checksumSha256!,sampleRate:44100,pcm:decoded.samples},plan.durationFrames);
 for(const from of [sr*6,sr*80]){const to=from+sr,asset=await assetRoute.GET(new Request(`http://localhost/api/assets/${stem.id}?nativeClip=${clip.id}&fromFrame=${from}&toFrame=${to}&preparedBinding=${encodeURIComponent(binding)}&expectedVersion=${state.remix.version}`),{params:Promise.resolve({id:stem.id})});
 assert.equal(asset.status,200,await asset.clone().text());assert.deepEqual(new Float32Array(await asset.arrayBuffer()),expected.slice((p.entryFrame+from)*2,(p.entryFrame+to)*2));}
 const put=await remixRoute.PUT(new Request(remixUrl,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),params);assert.equal(put.status,200,await put.clone().text());
 const versionResponse=await versionsRoute.POST(new Request(remixUrl+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Native vocal intensity cold version"})}),params);assert.equal(versionResponse.status,201,await versionResponse.clone().text());const {version}=await versionResponse.json();
 const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,requestedById:owner,idempotencyKey:"native-intensity-export:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
 await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,format:"wav"});
 const [done]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));assert.equal(done.status,"complete",done.errorMessage??"export");const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));const f=path.join(root!,"native-intensity-export.wav");await getStorage().getToFile(asset.storageKey,f);const exported=decodeWav16(readFileSync(f))!;assert.equal(exported.frames,previewPcm.frames);
 let squares=0;for(let i=0;i<exported.samples.length;i++)squares+=(exported.samples[i]!-previewPcm.samples[i]!)**2;
 const rms=Math.sqrt(squares/exported.samples.length)*32768;assert(rms<=1,"prepared vocal intensity preview/export RMS sample error "+rms);console.log(JSON.stringify({frames:exported.frames,rms}));
});

test("verified native local vocal pocket survives actual native plan, Studio and WAV export",async()=>{
 const owner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {encodeWav16,decodeWav16}=await import("../mixer/synth");
 const {validateNativeLocalVocalPlan}=await import("../studio/native-local-vocal-geometry");
 const {makeLocalVocalDiagnostic}=await import("../studio/native-local-vocal-fixture");
 const {preparedRangeSourceBinding}=await import("../studio/prepared-range-binding");
 const {renderNativeRoleTrack}=await import("../studio/native-lead-role-render");
 const sr=44100,donorFrames=sr*60,leadFrames=sr*60;
 const [project]=await db.db.insert(schema.projects).values({ownerId:owner,title:"Native local vocal diagnostic",kind:"studio"}).returning();
 const types=["vocals","drums","bass","other"] as const;
 const seed=async(label:string,n:number,isDonor:boolean)=>{
  const raw=new Float32Array(n*2),pcm=new Map<string,Float32Array>(),diagnostic=makeLocalVocalDiagnostic(50,n);
  for(const role of types){
   const lane=role==="vocals"&&isDonor?diagnostic.vocal:role==="drums"?(isDonor?diagnostic.donorDrum:diagnostic.leadDrum):new Float32Array(n*2);
   // Low native unpitched activity supplies no speculative chord mapping.
   if(role==="bass"||role==="other"){
    let rng=role==="bass"?12345:76543;
    for(let i=0;i<n;i++){rng=Math.imul(rng,1664525)+1013904223|0;const x=.004*((rng>>>0)/2**31-1);lane[i*2]=lane[i*2+1]=x;}
   }
   for(let i=0;i<raw.length;i++)raw[i]!+=lane[i]!;pcm.set(role,lane);
  }
  const stored=async(role:string,signal:Float32Array)=>{const bytes=encodeWav16(signal,sr),filePath=path.join(root!,label+"-"+role+".wav"),storageKey=`local-vocal-pocket/${project.id}/${label}-${role}.wav`;writeFileSync(filePath,bytes);await getStorage().putFile(storageKey,filePath,"audio/wav");return {storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};};
  const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:label+".wav",mimeType:"audio/wav",...await stored("source",raw),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"local-vocal-pocket:"+source.id,model:"standard",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
  const stems=new Map<string,typeof schema.stemAssets.$inferSelect>();
  for(const role of types){const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"diagnostic",modelVersion:"fixture",...await stored(role,pcm.get(role)!),durationSeconds:n/sr,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();stems.set(role,stem);}
  return {source,stems};
 };
 const lead=await seed("local-pocket-lead",leadFrames,false),donor=await seed("local-pocket-donor",donorFrames,true);
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
 const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
 const versionsRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
 const assetRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts",import.meta.url).href);
 const {handleExportJob}=await import("../worker-local/export");
 const url="http://localhost/api/waveyard/projects/"+project.id+"/mashup",choices={drums:"retain",bass:"retain",other:"retain"};
 const request=(action:string,fingerprint?:string)=>route.POST(new Request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,vocalsSourceId:donor.source.id,instrumentalSourceId:lead.source.id,nativeLeadSourceId:lead.source.id,alignmentStrategy:"full-length",stemDecisions:choices,...(fingerprint?{nativePlanFingerprint:fingerprint}:{})})}),{params:Promise.resolve({id:project.id})});
 const planned=await request("plan");assert.equal(planned.status,200,await planned.clone().text());
 const {nativeRolePlan:plan,nativePlanFingerprint:fingerprint}=await planned.json() as {nativeRolePlan:import("../studio/native-lead-role-clock").NativeRoleClockPlan;nativePlanFingerprint:string};
 console.log(JSON.stringify({ratio:plan.roles.find(r=>r.role==="vocals")?.durationRatio,proof:plan.nativeLocalVocal,roles:plan.roles.map(x=>[x.role,x.renderMode,x.pitchSemitones,x.entryFrame,x.passes.length]),durationFrames:plan.durationFrames}));
 assert(validateNativeLocalVocalPlan(plan),"actual independently measured native planner must qualify the quiet local vocal placement");
 const preview=await request("render",fingerprint);assert.equal(preview.status,200,await preview.clone().text());const previewPcm=decodeWav16(new Uint8Array(await preview.arrayBuffer()))!;assert.equal(previewPcm.frames,plan.durationFrames);
 const saved=await request("save",fingerprint);assert.equal(saved.status,201,await saved.clone().text());const {remix}=await saved.json();
 const remixUrl="http://localhost/api/remixes/"+remix.id,params={params:Promise.resolve({id:remix.id})};
 const reopened=await remixRoute.GET(new Request(remixUrl),params);assert.equal(reopened.status,200);const state=await reopened.json();
 const p=plan.roles.find(r=>r.role==="vocals")!,stem=donor.stems.get("vocals")!,lane=state.tracks.find((t:{stemAssetId:string})=>t.stemAssetId===stem.id),clip=lane.clips[0];
 assert.deepEqual(clip.localTempoMap.preparedRole.quietPhraseRotation,p.quietPhraseRotation);
 const binding=preparedRangeSourceBinding(clip.localTempoMap);assert(binding);
 const bytes=await getStorage().getBuffer(stem.storageKey,stem.fileSizeBytes+1024),decoded=decodeWav16(new Uint8Array(bytes))!;
 const expected=renderNativeRoleTrack(p,{role:"vocals",sourceId:donor.source.id,sourceChecksumSha256:donor.source.checksumSha256,stemChecksumSha256:stem.checksumSha256!,sampleRate:44100,pcm:decoded.samples},plan.durationFrames);
 for(const from of [sr*6,sr*22,sr*45]){const to=from+sr,asset=await assetRoute.GET(new Request(`http://localhost/api/assets/${stem.id}?nativeClip=${clip.id}&fromFrame=${from}&toFrame=${to}&preparedBinding=${encodeURIComponent(binding)}&expectedVersion=${state.remix.version}`),{params:Promise.resolve({id:stem.id})});
 assert.equal(asset.status,200,await asset.clone().text());assert.deepEqual(new Float32Array(await asset.arrayBuffer()),expected.slice((p.entryFrame+from)*2,(p.entryFrame+to)*2));}
 const put=await remixRoute.PUT(new Request(remixUrl,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...state.remix,tracks:state.tracks,automation:state.automation,expectedVersion:state.remix.version})}),params);assert.equal(put.status,200,await put.clone().text());
 const versionResponse=await versionsRoute.POST(new Request(remixUrl+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Native local vocal pocket cold version"})}),params);assert.equal(versionResponse.status,201,await versionResponse.clone().text());const {version}=await versionResponse.json();
 const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,requestedById:owner,idempotencyKey:"local-vocal-pocket-export:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
 await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:remix.id,remixVersionId:version.id,format:"wav"});
 const [done]=await db.db.select().from(schema.exportJobs).where(eq(schema.exportJobs.id,job.id));assert.equal(done.status,"complete",done.errorMessage??"export");const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));const f=path.join(root!,"local-vocal-pocket-export.wav");await getStorage().getToFile(asset.storageKey,f);const exported=decodeWav16(readFileSync(f))!;assert.equal(exported.frames,previewPcm.frames);
 let squares=0;for(let i=0;i<exported.samples.length;i++)squares+=(exported.samples[i]!-previewPcm.samples[i]!)**2;
 const rms=Math.sqrt(squares/exported.samples.length)*32768;assert(rms<=1,"prepared local vocal pocket preview/export RMS sample error "+rms);console.log(JSON.stringify({frames:exported.frames,rms}));
});

test("backing bank comparison measures exact Standard and complete Deep banks without changing projects",async()=>{
 const routeOwner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {encodeWav16}=await import("../mixer/synth");
 const sr=44100,frames=sr*24,sourcePcm=new Float32Array(frames*2);
 const roles=["vocals","drums","bass","other","guitar","piano"] as const;
 const lanes=new Map(roles.map((r,i)=>[r,new Float32Array(frames*2)]));
 for(let f=0;f<frames;f++){
  const t=f/sr;let sum=0;
  for(const [i,r] of roles.entries()){
   const x=(r==="bass"?.25:.004)*Math.sin(2*Math.PI*(r==="bass"?75:390+83*i)*t);const lane=lanes.get(r)!;lane[2*f]=lane[2*f+1]=x;sum+=x;
  }
  sourcePcm[2*f]=sourcePcm[2*f+1]=sum;
 }
 const [project]=await db.db.insert(schema.projects).values({ownerId:routeOwner,title:"Complete source bank comparison",kind:"studio"}).returning();
 const put=async(name:string,pcm:Float32Array)=>{
  const bytes=encodeWav16(pcm,sr),file=path.join(root!,"bank-audit-"+name+"-"+project.id+".wav"),storageKey="native-bank-audit/"+project.id+"/"+name+".wav";
  writeFileSync(file,bytes);await getStorage().putFile(storageKey,file,"audio/wav");
  return {storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};
 };
 const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:"diagnostic.wav",mimeType:"audio/wav",...await put("original",sourcePcm),durationSeconds:24,sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
 const makeBank=async(deep:boolean)=>{
  const model=deep?"deep_6s":"stems_4";
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"rhythm-bank-audit:"+model+":"+source.id,model,metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256,...(!deep?{outputCount:4,stems:roles.slice(0,4),mixCorrection:{available:true,hidden:true,gain:1}}:{})}),requestedDevice:"cpu",completedAt:new Date()}).returning();
  for(const r of deep?roles:roles.slice(0,4)){
   const pcm=lanes.get(r)!.slice();
   if(!deep&&r==="bass")for(let n=0;n<pcm.length;n++)pcm[n]*=.65;
   if(!deep&&r==="other")for(let n=0;n<pcm.length;n++)pcm[n]+=lanes.get("piano")![n]!+lanes.get("guitar")![n]!;
   await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:r,engine:deep?"demucs":"mdx",model,modelVersion:"fixture",...await put(model+"-"+r,pcm),durationSeconds:24,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"});
  }
  if(!deep){
   const correction=Float32Array.from(lanes.get("bass")!,x=>x*.35);
   await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:"mix-correction",
    engine:"waveyard-source-residual",model:"source-minus-separated-stems",modelVersion:"1",...await put("hidden-correction",correction),
    durationSeconds:24,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"});
  }
  return job;
 };
 const standard=await makeBank(false),deep=await makeBank(true);
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
 const call=(body:unknown)=>route.POST(new Request("http://localhost/api/waveyard/projects/"+project.id+"/mashup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({id:project.id})});
 const listed=await call({action:"native-banks",vocalsSourceId:randomUUID(),instrumentalSourceId:source.id});assert.equal(listed.status,200,await listed.clone().text());
 const {bedOptions}=await listed.json();const a=bedOptions.find((o:any)=>o.jobId===standard.id),b=bedOptions.find((o:any)=>o.jobId===deep.id);
 assert.equal(a.kind,"four");assert.equal(b.kind,"deep");assert.notEqual(a.fingerprint,b.fingerprint);
 const request={action:"native-rhythm-bank-audit",sourceAssetId:source.id,auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]};
 const wrong=await call({...request,auditBankFingerprints:[b.fingerprint,a.fingerprint]});assert.equal(wrong.status,409);
 const reply=await call(request);assert.equal(reply.status,200,await reply.clone().text());const {report}=await reply.json();
 assert.equal(report.status,"alternate-recovers-source");assert.equal(report.recommendedJobId,deep.id);assert.equal(report.sourceChecksumSha256,source.checksumSha256);
 assert(report.banks[0].budget.halves.every((h:any)=>h.combinedDeltaDb< -3));
 assert(report.banks[1].budget.halves.every((h:any)=>Math.abs(h.combinedDeltaDb)<.02));
 const raw=report.banks.map((row:any)=>row.reconstruction);
 for(let i=0;i<raw.length;i++){
  const r=raw[i],option=[a,b][i];assert.equal(r.version,"raw-primary-bank-reconstruction-v1");assert.equal(r.sourceChecksumSha256,source.checksumSha256);
  assert.equal(r.bankFingerprint,option.fingerprint);assert.equal(r.model,option.model);assert.equal(r.frames,frames);
  assert.equal(r.roleQuality,"not-established");assert.equal(r.roles.length,i===0?4:6);assert(!r.roles.some((x:any)=>x.role==="mix-correction"));
  assert.deepEqual(r.quarters.map((q:any)=>[q.startFrame,q.endFrame]),Array.from({length:4},(_,i)=>[frames*i/4,frames*(i+1)/4]));
  assert.equal(r.full.exactSum,false);assert(r.full.signedCorrelation>.95);
 }
 assert(raw[0].full.snrDb>8&&raw[0].full.snrDb<10,"hidden residual must not hide raw Standard reconstruction loss");
 assert(raw[1].full.snrDb>65,"complete Deep fixture preserves raw sum within expected quantization");

 assert.equal((await db.db.select().from(schema.remixSessions).where(eq(schema.remixSessions.projectId,project.id))).length,0);
 assert.equal((await db.db.select().from(schema.processingJobs).where(eq(schema.processingJobs.projectId,project.id))).length,2);
});

/** A real-model replay is opt-in and uses only owner-provided or rights-verified
 * complete files already on the test host. Never acquire or upload recordings
 * from this contract. A musical admission refusal is recorded, not bypassed. */
test("real complete Standard and Deep banks compare when available and retain a six-lane listening audition",
 {skip:!process.env.WAVEYARD_REAL_DEEP_AUDITION_MANIFEST},async()=>{
 const manifest=JSON.parse(readFileSync(process.env.WAVEYARD_REAL_DEEP_AUDITION_MANIFEST!,"utf8")) as {
  reportPath:string;playOnce?:boolean;expectedOrdinaryPhysicalRatio?:number;bed:{path:string;sha256:string;frames:number;standard?:Bank;deep:Bank};
  voice:{path:string;sha256:string;frames:number;standard?:Bank;deep?:Bank};
 };
 type Bank={engine:"mdx"|"demucs";model:string;roles:{role:string;path:string;sha256:string;modelId:string;modelVersion:string}[]};
 const owner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {decodeWav16}=await import("../mixer/synth");
 const {decodeSourceToStereoPcm}=await import("../measure/pcm");
 const sr=44100;
 const report:Record<string,any>={scope:"real complete local source banks",lifecycleAccepted:false};
 const checkpoint=()=>writeFileSync(manifest.reportPath,JSON.stringify(report,null,2)+"\n");
 const [project]=await db.db.insert(schema.projects).values({ownerId:owner,title:"Real complete separation audition",kind:"studio"}).returning();
 async function seedSource(name:string,s:{path:string;sha256:string;frames:number}){
  assert.match(s.sha256,/^[a-f0-9]{64}$/);assert.equal(await checksumFile(s.path),s.sha256);
  const pcm=await decodeSourceToStereoPcm(s.path,{},{},{requireSampleRate:sr});assert.equal(pcm.pcm.length/2,s.frames);
  const storageKey="real-deep-audition/"+project.id+"/"+name+".mp3";await getStorage().putFile(storageKey,s.path,"audio/mpeg");
  const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:name+".mp3",mimeType:"audio/mpeg",storageKey,checksumSha256:s.sha256,fileSizeBytes:statSync(s.path).size,durationSeconds:Math.round(s.frames/sr),sampleRate:sr,channels:2,codec:"mp3"}).returning();
  return source;
 }
 async function seedBank(source:Awaited<ReturnType<typeof seedSource>>,name:string,frames:number,bank:Bank){
  const expected=bank.model==="deep_6s"?["bass","drums","guitar","other","piano","vocals"]:["bass","drums","other","vocals"];
  assert.deepEqual(bank.roles.map(r=>r.role).sort(),expected);
  const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"real-deep-audition:"+name+":"+source.id,model:bank.model,metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
  const stems=new Map<string,{id:string;sha256:string}>();
  for(const r of bank.roles){
   assert.match(r.sha256,/^[a-f0-9]{64}$/);assert.equal(await checksumFile(r.path),r.sha256);
   const bytes=readFileSync(r.path),pcm=decodeWav16(bytes);assert(pcm&&pcm.frames===frames&&pcm.sampleRate===sr&&pcm.channels===2);
   const storageKey="real-deep-audition/"+project.id+"/"+name+"-"+r.role+".wav";await getStorage().putFile(storageKey,r.path,"audio/wav");
   const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:r.role,engine:bank.engine,model:r.modelId,modelVersion:r.modelVersion,storageKey,checksumSha256:r.sha256,fileSizeBytes:bytes.length,durationSeconds:Math.round(frames/sr),sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();
   stems.set(r.role,{id:stem.id,sha256:r.sha256});
  }
  return {job,stems};
 }
 const bed=await seedSource("native-backing",manifest.bed),voice=await seedSource("incoming-vocal",manifest.voice);
 const voiceBank=manifest.voice.standard??manifest.voice.deep;assert(voiceBank,"An exact complete vocal source bank is required.");
 const standard=manifest.bed.standard?await seedBank(bed,"standard-bed",manifest.bed.frames,manifest.bed.standard):null,
  deep=await seedBank(bed,"deep-bed",manifest.bed.frames,manifest.bed.deep),
  vocals=await seedBank(voice,"selected-vocal",manifest.voice.frames,voiceBank);
 report.bankKinds={bed:manifest.bed.deep.model,voice:voiceBank.model,standardAuditAvailable:!!standard};
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/mashup/route.ts",import.meta.url).href);
 const call=(body:unknown)=>route.POST(new Request("http://localhost/api/waveyard/projects/"+project.id+"/mashup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({id:project.id})});
 const selections={vocalsSourceId:voice.id,instrumentalSourceId:bed.id,nativeVocalBankJobId:vocals.job.id,nativeBedBankJobId:deep.job.id};
 if(process.env.WAVEYARD_COMPARE_ORDINARY==="1"){
  assert(Number.isFinite(manifest.expectedOrdinaryPhysicalRatio)&&manifest.expectedOrdinaryPhysicalRatio!>=.75&&manifest.expectedOrdinaryPhysicalRatio!<=1.33,"opt-in comparison requires a measured expected frequency-only ratio");
  assert(!standard,"one exact bank per source is required to compare the actual ordinary UI selection with native");
  const ordinaryPayload={vocalsSourceId:voice.id,instrumentalSourceId:bed.id,alignmentStrategy:"full-length",stemDecisions:{drums:"retain",bass:"retain",other:"retain",guitar:"retain",piano:"retain"}};
  const initial=await call({action:"plan",...ordinaryPayload});report.ordinaryInitial={status:initial.status,body:await initial.json()};await checkpoint();
  const {handleVocalAnalysisJob,handleStemHarmonyAnalysisJob}=await import("../worker-local/stem-analysis");
  const vt=await import("../types/vocal-analysis"),ht=await import("../types/stem-harmony-analysis"),at=await import("../types/analysis-provenance");
  const {handleSectionAnalysisJob}=await import("../worker-local/sections");
  for(const [s,bank] of [[bed,deep],[voice,vocals]] as const){
   const a=bank.stems.get("vocals")!;
   const [job]=await db.db.insert(schema.vocalAnalyses).values({projectId:project.id,sourceAssetId:s.id,stemAssetId:a.id,status:"queued",stage:"queued",idempotencyKey:vt.vocalAnalysisIdempotencyKey(a.id,vt.LOCAL_VOCAL_ANALYSIS_ENGINE,vt.LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION),sourceChecksumSha256:s.checksumSha256,stemChecksumSha256:a.sha256,analysisEngine:vt.LOCAL_VOCAL_ANALYSIS_ENGINE,analysisEngineVersion:vt.LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION}).returning();
   await handleVocalAnalysisJob({vocalAnalysisId:job.id,projectId:project.id,sourceAssetId:s.id,stemAssetId:a.id,analysisEngine:job.analysisEngine,analysisEngineVersion:job.analysisEngineVersion});
  }
  const other=deep.stems.get("other")!, [hj]=await db.db.insert(schema.stemHarmonyAnalyses).values({projectId:project.id,sourceAssetId:bed.id,stemAssetId:other.id,status:"queued",stage:"queued",idempotencyKey:ht.stemHarmonyAnalysisIdempotencyKey(other.id),sourceChecksumSha256:bed.checksumSha256,stemChecksumSha256:other.sha256,analysisEngine:ht.LOCAL_STEM_HARMONY_ANALYSIS_ENGINE,analysisEngineVersion:ht.LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION}).returning();
  await handleStemHarmonyAnalysisJob({stemHarmonyAnalysisId:hj.id,projectId:project.id,sourceAssetId:bed.id,stemAssetId:other.id,analysisEngine:hj.analysisEngine,analysisEngineVersion:hj.analysisEngineVersion});
  report.sections={};
  const {loadSourceProfile}=await import("../studio/mashup-sources");
  for(const [name,s,bank] of [["bed",bed,deep],["voice",voice,vocals]] as const){
   const [a]=await db.db.select().from(schema.sourceAnalyses).where(and(eq(schema.sourceAnalyses.sourceAssetId,s.id),eq(schema.sourceAnalyses.status,"complete")));
   if(!a?.beatGrid){report.sections[name]={status:"missing-source-analysis"};continue;}
   let [sj]=await db.db.select().from(schema.sourceSectionAnalyses).where(eq(schema.sourceSectionAnalyses.sourceAssetId,s.id));
   if(!sj){[sj]=await db.db.insert(schema.sourceSectionAnalyses).values({projectId:project.id,sourceAssetId:s.id,sourceAnalysisId:a.id,status:"queued",stage:"queued",idempotencyKey:"ordinary-diagnostic:"+s.id,analysisEngine:at.DESKTOP_SECTION_ENGINE,analysisEngineVersion:at.DESKTOP_SECTION_ENGINE_VERSION,sourceChecksumSha256:s.checksumSha256}).returning();}
   assert.equal(sj.sourceAnalysisId,a.id);
   await handleSectionAnalysisJob({sourceSectionAnalysisId:sj.id,projectId:project.id,sourceAssetId:s.id,sourceAnalysisId:a.id,analysisEngine:sj.analysisEngine,analysisEngineVersion:sj.analysisEngineVersion});
   const [job]=await db.db.select().from(schema.sourceSectionAnalyses).where(eq(schema.sourceSectionAnalyses.id,sj.id));
   const rows=await db.db.select().from(schema.sourceSections).where(eq(schema.sourceSections.sourceSectionAnalysisId,sj.id));
   const profile=await loadSourceProfile(project.id,s.id,name==="bed"?"instrumental":"vocals",db.db,{separationJobId:bank.job.id});
   report.sections[name]={status:job?.status,expectedRows:rows.length,actualRowCount:profile?.sections.length,evidenceStatus:profile?.evidence?.features.sections.status,catalogMs:s.durationSeconds*1000,profileMs:profile?.durationMs,actualLastEndMs:Math.max(0,...rows.map(x=>x.endMs)),retainedLastEndMs:Math.max(0,...(profile?.sections??[]).map(x=>x.endMs))};
  }
  await checkpoint();
  const rr=await call({action:"plan",...ordinaryPayload});const ordinary=await rr.json();report.ordinary={status:rr.status,body:ordinary};await checkpoint();
  assert.equal(rr.status,200);assert(ordinary.plan.ordinaryDeepPhysicalRate,"independent physical frequency must reach ordinary Full Length");
  assert.equal(ordinary.plan.ordinaryDeepPhysicalRate.phase,"unverified");
  assert(Math.abs(ordinary.plan.vocalsStretchRatio-manifest.expectedOrdinaryPhysicalRatio!)<.01);
  assert.equal(ordinary.plan.segments[0].vocalsFromMs,0);
  assert.equal(ordinary.plan.segments[0].vocalsToMs,Math.round(manifest.voice.frames/44.1));
  assert.equal(ordinary.plan.segments[0].localTempoMap,undefined,"never use the rejected grid");
  assert.equal(ordinary.plan.bedStretchRatio,undefined);
  if(process.env.WAVEYARD_EXPECT_SPARSE_REPEAT==="1")assert(ordinary.plan.warnings.some((w:string)=>w.startsWith("Backing repeat context:")));
  const compared=await call({action:"compare",...ordinaryPayload});assert.equal(compared.status,200);
  const comparison=await compared.json(),candidate=comparison.candidates.find((c:any)=>c.id==="full-length");
  assert.deepEqual(candidate.plan,ordinary.plan);report.ordinaryComparisonMatches=true;await checkpoint();
  for(const section of Object.values(report.sections) as any[]){assert.equal(section.expectedRows,section.actualRowCount);assert.equal(section.evidenceStatus,"measured");}

  {
   const previewResponse=await call({action:"render",...ordinaryPayload});
   report.ordinary.renderStatus=previewResponse.status;
   assert.equal(previewResponse.status,200,previewResponse.status===200?"":await previewResponse.text());
   {
    const fp=previewResponse.headers.get("x-waveyard-ordinary-preview"),preview=decodeWav16(new Uint8Array(await previewResponse.arrayBuffer()));assert(preview);
    report.ordinary.previewFrames=preview.frames;report.ordinary.previewFingerprint=fp;await checkpoint();
    assert.match(fp??"",/^[a-f0-9]{64}$/);{
     const saved=await call({action:"save",...ordinaryPayload,expectedOrdinaryPreviewFingerprint:fp});const kept=await saved.json();report.ordinary.saveStatus=saved.status;await checkpoint();
     assert.equal(saved.status,201,JSON.stringify(kept));{
      assert.equal(kept.ordinaryPreviewFingerprint,fp);
      const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
      const reopen=await remixRoute.GET(new Request("http://localhost/api/remixes/"+kept.remix.id),{params:Promise.resolve({id:kept.remix.id})});assert.equal(reopen.status,200);const state=await reopen.json();
      assert.equal(state.tracks.length,6);
      assert.deepEqual(new Set(state.tracks.flatMap((t:any)=>t.clips.map((c:any)=>c.stemAssetId))),new Set([vocals.stems.get("vocals")!.id,...[...deep.stems.entries()].filter(([role])=>role!=="vocals").map(([,stem])=>stem.id)]));
      report.ordinary.savedRoleCount=state.tracks.length;report.ordinary.savedStemIDs=state.tracks.flatMap((t:any)=>t.clips.map((c:any)=>c.stemAssetId));
      const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,requestedById:owner,idempotencyKey:"ordinary-deep:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
      const {handleExportJob}=await import("../worker-local/export");await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,format:"wav"});
      const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));assert(asset);
      const local=path.join(root!,"real-ordinary-deep-export.wav");await getStorage().getToFile(asset.storageKey,local);const output=decodeWav16(readFileSync(local));assert(output&&output.frames===preview.frames);let diff=0;
      if(output.frames===preview.frames){for(let i=0;i<preview.samples.length;i++)diff+=Math.abs(preview.samples[i]!-output.samples[i]!);diff=diff/preview.samples.length*32768;}
      assert(diff<=2);report.ordinary.export={frames:output.frames,meanSampleLevelDelta:diff};
     }
    }
   }
  }
  await checkpoint();
 }
 const listed=await call({action:"native-banks",...selections});assert.equal(listed.status,200,await listed.clone().text());const banks=await listed.json();
 const b=banks.bedOptions.find((o:any)=>o.jobId===deep.job.id);assert(b);
 if(standard){
  const a=banks.bedOptions.find((o:any)=>o.jobId===standard.job.id);assert(a);
  const auditResponse=await call({action:"native-rhythm-bank-audit",sourceAssetId:bed.id,auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]});
  assert.equal(auditResponse.status,200,await auditResponse.clone().text());report.audit=(await auditResponse.json()).report;
 }else report.audit={status:"unavailable",reason:"No Standard alternative supplied; Deep-only lifecycle is independent evidence."};
 await checkpoint();
 const payload={...selections,nativeBankFingerprint:banks.nativeBankFingerprint,nativeLeadSourceId:bed.id,alignmentStrategy:"full-length",nativeDeepBacking:true,...(manifest.playOnce?{nativeVocalPlayOnce:true}:{}),stemDecisions:{drums:"retain",bass:"retain",other:"retain",guitar:"retain",piano:"retain"}};
 const reply=await call({action:"plan",...payload}),proposed=await reply.json();report.admission={status:reply.status,body:proposed};await checkpoint();
 if(reply.status===422){assert.equal(typeof proposed.error,"string");console.log("Real Deep route withheld:",proposed.error);return;}
 assert.equal(reply.status,200,JSON.stringify(proposed));assert.match(proposed.nativePlanFingerprint,/^[a-f0-9]{64}$/);
 const plan=proposed.nativeRolePlan;assert.equal(plan.roles.length,6);assert.equal(plan.leadSourceId,bed.id);
 if(process.env.WAVEYARD_COMPARE_ORDINARY==="1"){assert(plan.nativeDeepPhysicalRate);assert(Math.abs(plan.nativeDeepPhysicalRate.durationRatio-report.ordinary.body.plan.vocalsStretchRatio)<.001);report.ordinaryNativeFrequencyMatches=true;await checkpoint();}
 if(manifest.playOnce){assert.equal(plan.nativeVocalPlayOnce,true);assert.equal(plan.roles.find((r:any)=>r.role==="vocals").passes.length,1);assert.equal(plan.durationFrames,manifest.bed.frames);}
 if(plan.nativeDeepPhysicalRate){
  assert.equal(plan.nativeDeepPhysicalRate.phase,"unverified");
  assert(proposed.warnings.some((w:string)=>w.includes("Vocal entry phase, meter and phrase placement remain unverified")));
  if(plan.roles.some((r:any)=>r.native&&r.passes.length>1))assert(proposed.warnings.some((w:string)=>w.includes("musical backing repeat seam remains unverified")));
  if(process.env.WAVEYARD_EXPECT_SPARSE_REPEAT==="1")assert(proposed.warnings.some((w:string)=>w.startsWith("Backing repeat context:")));
 }
 const intended=new Set<string>();
 for(const r of plan.roles){
  const native=r.role!=="vocals",asset=(native?deep:vocals).stems.get(r.role)!;assert(asset);
  assert.equal(r.sourceId,native?bed.id:voice.id);assert.equal(r.stemChecksumSha256,asset.sha256);assert.equal(r.native,native);
  assert.equal(r.preparedSourceFrames,native?manifest.bed.frames:manifest.voice.frames);
  assert.equal(r.passes[0].sourceOffsetFrame,0);assert.equal(r.passes[0].durationFrames,r.preparedOutputFrames);
  if(native){assert.equal(r.entryFrame,0);assert.equal(r.pitchSemitones,0);assert.equal(r.durationRatio,1);}
  intended.add(asset.id);
 }
 const bound={...payload,nativePlanFingerprint:proposed.nativePlanFingerprint};
 const render=await call({action:"render",...bound});assert.equal(render.status,200,render.status===200?"":await render.text());
 assert.equal(render.headers.get("x-waveyard-native-plan"),proposed.nativePlanFingerprint);
 const previewBytes=new Uint8Array(await render.arrayBuffer()),preview=decodeWav16(previewBytes);assert(preview&&preview.frames===plan.durationFrames);
 const saved=await call({action:"save",...bound});assert.equal(saved.status,201,await saved.clone().text());const kept=await saved.json();
 const remixRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/route.ts",import.meta.url).href);
 const versionRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/route.ts",import.meta.url).href);
 const restoreRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/remixes/[id]/versions/[versionId]/restore/route.ts",import.meta.url).href);
 const params={params:Promise.resolve({id:kept.remix.id})},url="http://localhost/api/remixes/"+kept.remix.id;
 const reopen=async()=>{const res=await remixRoute.GET(new Request(url),params);assert.equal(res.status,200);return res.json();};
 const original=await reopen();assert.equal(original.tracks.length,6);
 const clipShape=(state:any)=>state.tracks.flatMap((t:any)=>t.clips.map((c:any)=>[c.stemAssetId,c.timelineStartMs,c.durationMs,c.localTempoMap]));
 assert.deepEqual(new Set(original.tracks.flatMap((t:any)=>t.clips.map((c:any)=>c.stemAssetId))),intended);
 assert(original.tracks.every((t:any)=>t.clips.every((c:any)=>c.localTempoMap?.preparedRole)));
 const put=await remixRoute.PUT(new Request(url,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({...original.remix,tracks:original.tracks.map((t:any,i:number)=>i===0?{...t,volume:t.volume*.85}:t),automation:original.automation,expectedVersion:original.remix.version})}),params);assert.equal(put.status,200,await put.clone().text());
 const edited=await reopen();assert.deepEqual(clipShape(edited),clipShape(original));assert.notEqual(edited.tracks[0].volume,original.tracks[0].volume);
 const version=await versionRoute.POST(new Request(url+"/versions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Real independent fader edit"})}),params);assert.equal(version.status,201);
 const restore=await restoreRoute.POST(new Request(url+"/versions/"+kept.version.id+"/restore",{method:"POST"}),{params:Promise.resolve({id:kept.remix.id,versionId:kept.version.id})});assert.equal(restore.status,200,await restore.clone().text());
 const restored=await reopen();assert.deepEqual(clipShape(restored),clipShape(original));assert.deepEqual(restored.tracks.map((t:any)=>t.volume),original.tracks.map((t:any)=>t.volume));
 const [job]=await db.db.insert(schema.exportJobs).values({projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,requestedById:owner,idempotencyKey:"real-deep:"+randomUUID(),format:"wav",sampleRate:sr,channels:2}).returning();
 const {handleExportJob}=await import("../worker-local/export");await handleExportJob({exportJobId:job.id,projectId:project.id,remixSessionId:kept.remix.id,remixVersionId:kept.version.id,format:"wav"});
 const [asset]=await db.db.select().from(schema.exportAssets).where(eq(schema.exportAssets.exportJobId,job.id));assert(asset);
 const local=path.join(root!,"real-deep-export.wav");await getStorage().getToFile(asset.storageKey,local);const output=decodeWav16(readFileSync(local));assert(output&&output.frames===preview.frames);
 let diff=0;for(let n=0;n<preview.samples.length;n++)diff+=Math.abs(preview.samples[n]!-output.samples[n]!);
 const delta=diff/preview.samples.length*32768;assert(delta<=2);
 report.lifecycleAccepted=true;report.export={frames:output.frames,sourceFrames:[manifest.bed.frames,manifest.voice.frames],meanSampleLevelDelta:delta,clips:clipShape(original).length};await checkpoint();
});

test("discovery vocal-role coverage remains bound to the exact selected bank",async()=>{
  const {encodeWav16}=await import("../mixer/synth");
  const {decodeSourceToStereoPcm}=await import("../measure/pcm");
  const {measureNativeVocalRoleCoverageWav}=await import("../studio/native-vocal-role-coverage");
  const ownerId=randomUUID(),originalPath=path.join(root!,"coverage-original.wav"),stemPath=path.join(root!,"coverage-vocal.wav");
  writeWav(originalPath,60,183);const {track}=await service.addTrackFromAudioFile({ownerId,filePath:originalPath,filename:"Coverage fixture.wav",mimeType:"audio/wav",prepareSeparation:false});
  const sourceId=track.sourceAssetId!,sourceChecksumSha256=await checksumFile(originalPath),{pcm}=await decodeSourceToStereoPcm(originalPath,{},{},{requireSampleRate:44100});
  const v=new Float32Array(pcm.length).fill(.0003);v.fill(.1,0,4*44100*2);const wav=encodeWav16(v,44100);writeFileSync(stemPath,wav);const stemChecksumSha256=await checksumFile(stemPath);
  const coverage=measureNativeVocalRoleCoverageWav(pcm,sourceChecksumSha256,{role:"vocals",sourceId,sourceChecksumSha256,stemChecksumSha256,sampleRate:44100},wav);assert.ok(coverage);
  const now=Date.now();
  async function bank(model:string,engine:string,roles:string[],time:number,metadata:string){
    const stamp=new Date(time);const [job]=await db.db.insert(schema.processingJobs).values({projectId:track.studioProjectId,sourceAssetId:sourceId,type:"separation",status:"complete",stage:"complete",idempotencyKey:"vocal-coverage:"+randomUUID(),model,requestedDevice:"cpu",metadata,completedAt:stamp,updatedAt:stamp,createdAt:stamp}).returning();
    const values=[];for(const role of roles){const storageKey=`projects/${track.studioProjectId}/stem/${randomUUID()}.wav`;await getStorage().putFile(storageKey,stemPath,"audio/wav");values.push({projectId:track.studioProjectId,sourceAssetId:sourceId,separationJobId:job!.id,stemType:role,engine,model:model==="stems_4"?(role==="vocals"?"kim_vocal_2":`kuielab_b_${role}`):model,modelVersion:"test",storageKey,checksumSha256:stemChecksumSha256,durationSeconds:60,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:wav.length,createdAt:stamp});}
    return db.db.insert(schema.stemAssets).values(values).returning();
  }
  const mdx=await bank("stems_4","mdx",["vocals","drums","bass","other"],now-1000,JSON.stringify({engine:"mdx",model:"stems_4",sourceChecksumSha256,vocalRoleCoverage:coverage}));
  const oldVocal=mdx.find(s=>s.stemType==="vocals")!;
  const list=async()=>(await service.listTracks({ownerId})).find(t=>t.id===track.id);
  assert.equal((await list())?.analysis?.vocalRoleCoverage?.stemAssetId,oldVocal.id);assert.equal((await list())?.analysis?.vocalRoleCoverage?.status,"sparse");
  assert.equal((await service.getTrack(ownerId,track.id))?.analysis?.vocalRoleCoverage?.stemAssetId,oldVocal.id);
  const deep=await bank("deep_6s","demucs",["vocals","drums","bass","other","guitar","piano"],now,JSON.stringify({engine:"demucs",model:"deep_6s",sourceChecksumSha256,vocalRoleCoverage:coverage}));
  assert.equal((await list())?.analysis?.vocalRoleCoverage??null,null,"a newer exact Deep bank must not inherit the valid historical Standard coverage");
  const current=await service.getTrack(ownerId,track.id);assert.equal(current?.analysis?.vocalRoleCoverage??null,null);assert.ok(current?.playback.assetIds.includes(deep[0]!.id));
  assert.equal((await sessionService.sessionTrackAnalysis(ownerId,track.id))?.vocalRoleCoverage??null,null);
  const old=await service.getTrack(ownerId,track.id,{trackId:track.id,stemAssetIds:mdx.map(s=>s.id),mixCorrectionAssetId:null});assert.equal(old?.analysis?.vocalRoleCoverage?.stemAssetId,oldVocal.id,"explicit historical bank retains only its own proof");
});

test("discovery drum texture remains bound to the exact selected Standard or Deep4 bank",async()=>{
 const {encodeWav16}=await import("../mixer/synth");
 const {measureSelectedDrumTextureProfileWav}=await import("../studio/selected-drum-texture-profile");
 const ownerId=randomUUID(),originalPath=path.join(root!,"texture-original.wav");
 const sr=44100,seconds=48,frames=sr*seconds;writeWav(originalPath,seconds,183);
 const {track}=await service.addTrackFromAudioFile({ownerId,filePath:originalPath,filename:"Generated drum texture fixture.wav",mimeType:"audio/wav",prepareSeparation:false});
 const sourceId=track.sourceAssetId!,sourceChecksumSha256=await checksumFile(originalPath),now=Date.now();
 async function bank(bankModel:"stems_4"|"deep_4s",engine:"mdx"|"demucs",period:number,time:number,withProfile:boolean){
  const stamp=new Date(time),[job]=await db.db.insert(schema.processingJobs).values({projectId:track.studioProjectId,sourceAssetId:sourceId,type:"separation",status:"complete",stage:"complete",idempotencyKey:"drum-texture:"+randomUUID(),model:bankModel,requestedDevice:"cpu",completedAt:stamp,updatedAt:stamp,createdAt:stamp}).returning();
  const pcm=new Float32Array(frames*2);
  for(let f=0;f<frames;f++){
   const t=f/sr,phase=t%period,env=phase<.09?Math.exp(-phase*45):0;
   const sample=env*(.25*Math.sin(2*Math.PI*95*t)+.12*Math.sin(2*Math.PI*880*t)+.1*Math.sin(2*Math.PI*4500*t));
   pcm[f*2]=sample;pcm[f*2+1]=sample;
  }
  const wav=encodeWav16(pcm,sr),file=path.join(root!,"texture-"+randomUUID()+".wav");writeFileSync(file,wav);
  const stemChecksumSha256=await checksumFile(file),model=bankModel==="stems_4"?"kuielab_b_drums":"deep_4s",modelVersion="generated-fixture";
  const profile=measureSelectedDrumTextureProfileWav({role:"drums",sourceId,sourceChecksumSha256,stemChecksumSha256,separationJobId:job!.id,engine,bankModel,model,modelVersion,sampleRate:44100,channels:2,frames},wav);
  assert.ok(profile,"generated actual drum events produce a measured profile");
  const roles=["vocals","drums","bass","other"];
  const metadata={engine,model:bankModel,sourceChecksumSha256,outputCount:4,stems:roles,...(withProfile?{drumTextureProfile:profile}:{})};
  await db.db.update(schema.processingJobs).set({metadata:JSON.stringify(metadata)}).where(eq(schema.processingJobs.id,job!.id));
  const values=[];for(const role of roles){const storageKey=`projects/${track.studioProjectId}/stem/${randomUUID()}.wav`;await getStorage().putFile(storageKey,file,"audio/wav");values.push({projectId:track.studioProjectId,sourceAssetId:sourceId,separationJobId:job!.id,stemType:role,engine,model:bankModel==="stems_4"?(role==="vocals"?"kim_vocal_2":`kuielab_b_${role}`):bankModel,modelVersion,storageKey,checksumSha256:stemChecksumSha256,durationSeconds:seconds,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:wav.length,createdAt:stamp});}
  const stems=await db.db.insert(schema.stemAssets).values(values).returning();
  return {job:job!,stems,drum:stems.find(s=>s.stemType==="drums")!,profile,metadata};
 }
 const standard=await bank("stems_4","mdx",.5,now-1000,true);
 const list=async()=>(await service.listTracks({ownerId})).find(t=>t.id===track.id);
 assert.equal((await list())?.analysis?.drumTextureProfile?.stemAssetId,standard.drum.id);
 assert.equal((await list())?.analysis?.drumTextureTargetStemId,standard.drum.id);
 assert.equal((await service.getTrack(ownerId,track.id))?.analysis?.drumTextureProfile?.stemAssetId,standard.drum.id);
 assert.equal((await sessionService.sessionTrackAnalysis(ownerId,track.id))?.drumTextureProfile?.stemAssetId,standard.drum.id);
 const deep=await bank("deep_4s","demucs",.9,now,false);
 assert.equal((await list())?.analysis?.drumTextureProfile??null,null,"new unmeasured Deep4 must not inherit Standard evidence");
 assert.equal((await list())?.analysis?.drumTextureTargetStemId,deep.drum.id,"only the current exact eligible bank is offered for explicit analysis");
 assert.equal((await service.getTrack(ownerId,track.id))?.analysis?.drumTextureProfile??null,null);
 assert.equal((await sessionService.sessionTrackAnalysis(ownerId,track.id))?.drumTextureProfile??null,null);
 const old=await service.getTrack(ownerId,track.id,{trackId:track.id,stemAssetIds:standard.stems.map(s=>s.id),mixCorrectionAssetId:null});
 assert.equal(old?.analysis?.drumTextureProfile?.stemAssetId,standard.drum.id,"explicit historical Standard bank retains its own receipt");
 await db.db.update(schema.processingJobs).set({metadata:JSON.stringify({...deep.metadata,drumTextureProfile:deep.profile})}).where(eq(schema.processingJobs.id,deep.job.id));
 assert.equal((await list())?.analysis?.drumTextureProfile?.stemAssetId,deep.drum.id);
 assert.equal((await sessionService.sessionTrackAnalysis(ownerId,track.id))?.drumTextureProfile?.stemAssetId,deep.drum.id);
 assert.notEqual(deep.profile.full.low.eventsPerSecond,standard.profile.full.low.eventsPerSecond,"different generated pulse rates discriminate source texture");
 await db.db.update(schema.processingJobs).set({metadata:JSON.stringify({...deep.metadata,drumTextureProfile:standard.profile})}).where(eq(schema.processingJobs.id,deep.job.id));
 assert.equal((await list())?.analysis?.drumTextureProfile??null,null,"wrong job or bank receipt is unknown");
 assert.equal((await service.getTrack(ownerId,track.id))?.analysis?.drumTextureProfile??null,null);
});

test("native ordinary recovery serves exact authorized local PCM ranges and refuses stale or changed bytes",async()=>{
 const owner=(await import("../local-context")).LOCAL_OWNER_ID;
 const {encodeWav16}=await import("../mixer/synth");
 const {recoveryBindingKey}=await import("../native-poisoned-bank-recovery");
 const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/assets/[id]/route.ts",import.meta.url).href);
 const sr=44100,frames=sr*2,roles=["vocals","drums","bass","other","guitar","piano"] as const;
 const [project]=await db.db.insert(schema.projects).values({ownerId:owner,title:"Ordinary recovery range diagnostic",kind:"studio"}).returning();
 const sum=new Float32Array(frames*2);
 const make=(j:number)=>Float32Array.from({length:frames*2},(_,i)=>.04*Math.sin(2*Math.PI*(83+j*67)*Math.floor(i/2)/sr)*(i%2?-1:1));
 const native=roles.map((_,i)=>make(i));for(const lane of native)for(let i=0;i<sum.length;i++)sum[i]!+=lane[i]!;
 const stored=async(role:string,pcm:Float32Array)=>{const bytes=encodeWav16(pcm,sr),file=path.join(root!,"recovery-"+randomUUID()+".wav"),storageKey="native-recovery/"+project.id+"/"+role+".wav";writeFileSync(file,bytes);await getStorage().putFile(storageKey,file,"audio/wav");return {bytes,storageKey,checksumSha256:createHash("sha256").update(bytes).digest("hex"),fileSizeBytes:bytes.length};};
 const raw=await stored("source",sum);
 const [source]=await db.db.insert(schema.sourceAssets).values({projectId:project.id,originalFilename:"Recovery diagnostic.wav",mimeType:"audio/wav",storageKey:raw.storageKey,checksumSha256:raw.checksumSha256,fileSizeBytes:raw.fileSizeBytes,durationSeconds:2,sampleRate:sr,channels:2,codec:"pcm_s16le"}).returning();
 const [job]=await db.db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:"native-recovery:"+randomUUID(),model:"deep_6s",metadata:JSON.stringify({sourceChecksumSha256:source.checksumSha256}),requestedDevice:"cpu",completedAt:new Date()}).returning();
 for(const [i,role] of roles.entries()){
  const f=await stored(role,native[i]!);
  const [stem]=await db.db.insert(schema.stemAssets).values({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"diagnostic",modelVersion:"1",storageKey:f.storageKey,checksumSha256:f.checksumSha256,fileSizeBytes:f.fileSizeBytes,durationSeconds:2,sampleRate:sr,channels:2,codec:"pcm_s16le",format:"wav"}).returning();
  const binding={id:stem.id,sourceAssetId:source.id,separationJobId:job.id,role,checksumSha256:f.checksumSha256,frames},from=44+sr*4,to=from+399;
  const request=(b:object,range:string)=>route.GET(new Request("http://localhost/api/assets/"+stem.id+"?nativeRecovery="+encodeURIComponent(JSON.stringify(b)),{headers:{Range:range}}),{params:Promise.resolve({id:stem.id})});
  const r=await request(binding,`bytes=${from}-${to}`);assert.equal(r.status,206,await r.clone().text());
  assert.equal(r.headers.get("X-Waveyard-Native-Recovery"),recoveryBindingKey(binding));
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),f.bytes.slice(from,to+1));
  assert.equal((await request({...binding,checksumSha256:"f".repeat(64)},`bytes=${from}-${to}`)).status,409);
  assert.equal((await request({...binding,role:role==="vocals"?"bass":"vocals"},`bytes=${from}-${to}`)).status,409);
  assert.equal((await request(binding,"bytes=0-99999999")).status,422);
  const local=getStorage().getLocalPath(f.storageKey);assert(local);
  const changed=Uint8Array.from(f.bytes);changed[from]=changed[from]!^1;writeFileSync(local,changed);
  assert.equal((await request(binding,`bytes=${from}-${to}`)).status,422);
  writeFileSync(local,f.bytes);
  const retry=await request(binding,`bytes=${from}-${to}`);assert.equal(retry.status,206);assert.deepEqual(new Uint8Array(await retry.arrayBuffer()),f.bytes.slice(from,to+1));
 }
});
