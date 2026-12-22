import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "../artifacts/api-server/node_modules/drizzle-orm/index.js";
import { db, pool } from "../lib/db/src/index.ts";
import {
  processingJobs,
  projects,
  sourceAnalyses,
  sourceAssets,
  stemAssets,
  vocalAnalyses,
  vocalPhrases,
} from "../lib/db/src/schema/waveyardSchema.ts";
import { getStorage } from "../lib/arena/src/lib/waveyard/storage.ts";
import { createPersistedClipTempoMap } from "../lib/arena/src/lib/waveyard/studio/local-tempo-map.ts";

const apiBase = process.env.API_BASE_URL ?? "http://127.0.0.1:8081";
const webBase = process.env.TEST_BASE_URL ?? "http://127.0.0.1:5178";
const require = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { chromium } = require("playwright-core") as typeof import("playwright-core");
const chromiumPath = process.env.CHROMIUM_PATH ?? "/repl/tools/bin/chromium";
const sampleRate = 44_100;
const durationSeconds = 12;
const projectTitle = `Synthetic phrase edit ${randomUUID().slice(0, 8)}`;
let projectId: string | null = null;
const tempDir = await mkdtemp(join(tmpdir(), "waveyard-phrase-e2e-"));
let browser: import("playwright-core").Browser | null = null;

function syntheticWav(frequency: number, vocal = false) {
  const frameCount = sampleRate * durationSeconds;
  const pcm = Buffer.alloc(frameCount * 2 * 2);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const time = frame / sampleRate;
    const active = !vocal || (time >= 2.5 && time < 3.5) || (time >= 6.5 && time < 8);
    const envelope = vocal && !active ? 0 : 0.35;
    const sample = Math.round(Math.sin(2 * Math.PI * frequency * time) * envelope * 32_767);
    pcm.writeInt16LE(sample, frame * 4);
    pcm.writeInt16LE(sample, frame * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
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
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function json(path: string, init?: RequestInit) {
  const response = await fetch(`${apiBase}${path}`, init);
  const body = await response.json().catch(() => ({}));
  assert(response.ok, `${init?.method ?? "GET"} ${path}: ${response.status} ${JSON.stringify(body)}`);
  return body as Record<string, any>;
}

function clipFingerprint(track: Record<string, any>) {
  return {
    id: track.id,
    name: track.name,
    stemAssetId: track.stemAssetId,
    volume: track.volume,
    pan: track.pan,
    muted: track.muted,
    solo: track.solo,
    phaseInverted: track.phaseInverted,
    clips: track.clips.map((clip: Record<string, any>) => ({
      id: clip.id,
      stemAssetId: clip.stemAssetId,
      timelineStartMs: clip.timelineStartMs,
      durationMs: clip.durationMs,
      sourceOffsetMs: clip.sourceOffsetMs,
      gain: clip.gain,
      fadeInMs: clip.fadeInMs,
      fadeOutMs: clip.fadeOutMs,
      tempoSyncEnabled: clip.tempoSyncEnabled,
      keySyncEnabled: clip.keySyncEnabled,
      pitchShiftSemitones: clip.pitchShiftSemitones,
      sourceRate: clip.sourceRate,
    })),
  };
}

function outputAtSource(points: Array<{ sourceMs: number; outputMs: number }>, sourceMs: number) {
  for (let index = 1; index < points.length; index += 1) {
    const left = points[index - 1]!;
    const right = points[index]!;
    if (sourceMs <= right.sourceMs) {
      const portion = (sourceMs - left.sourceMs) / (right.sourceMs - left.sourceMs);
      return left.outputMs + portion * (right.outputMs - left.outputMs);
    }
  }
  return points.at(-1)!.outputMs;
}

async function seedSyntheticProject() {
  const { project } = await json("/api/waveyard/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: projectTitle, description: "Generated local-only variable-tempo phrase fixture." }),
  });
  projectId = project.id;
  const sourceId = randomUUID();
  const sourceBytes = syntheticWav(160);
  const sourceChecksumSha256 = createHash("sha256").update(sourceBytes).digest("hex");
  const storage = getStorage();
  const sourcePath = join(tempDir, "synthetic-lead.wav");
  await writeFile(sourcePath, sourceBytes);
  const sourceKey = `projects/${projectId}/source/${sourceId}.wav`;
  await storage.putFile(sourceKey, sourcePath, "audio/wav");
  await db.insert(sourceAssets).values({
    id: sourceId,
    projectId,
    originalFilename: "Synthetic variable-tempo lead.wav",
    mimeType: "audio/wav",
    storageKey: sourceKey,
    checksumSha256: sourceChecksumSha256,
    durationSeconds,
    sampleRate,
    channels: 2,
    codec: "pcm_s16le",
    bitrate: sampleRate * 32,
    fileSizeBytes: sourceBytes.length,
  });
  const beats = [0, 500, 1_010, 1_510, 2_030, 2_520, 3_020, 3_520, 4_020, 4_520, 5_030, 5_530, 6_040, 6_540, 7_050, 7_550, 8_060, 8_560, 9_070, 9_570, 10_080, 10_580, 11_090, 11_590];
  const downbeats = [0, 2_030, 4_020, 6_040, 8_060, 10_080];
  await db.insert(sourceAnalyses).values({
    projectId,
    sourceAssetId: sourceId,
    status: "complete",
    stage: "complete",
    idempotencyKey: `phrase-e2e-source-${sourceId}`,
    analysisEngine: "synthetic-fixture",
    analysisEngineVersion: "1",
    sourceChecksumSha256,
    bpm: 120,
    bpmConfidence: 0.95,
    musicalKey: "C major",
    keyConfidence: 0.95,
    beatGrid: JSON.stringify(beats),
    beatConfidence: 0.95,
    downbeatGrid: JSON.stringify(downbeats),
    downbeatConfidence: 0.9,
    analyzedAt: new Date(),
    completedAt: new Date(),
  });
  const [job] = await db.insert(processingJobs).values({
    projectId,
    sourceAssetId: sourceId,
    type: "separation",
    status: "complete",
    stage: "complete",
    idempotencyKey: `phrase-e2e-separation-${sourceId}`,
    model: "synthetic-fixture",
    requestedDevice: "cpu",
    resolvedDevice: "cpu",
    metadata: "{}",
    completedAt: new Date(),
  }).returning();
  const stemFixtures = [
    { stemType: "vocals", frequency: 750, vocal: true },
    { stemType: "drums", frequency: 110, vocal: false },
    { stemType: "bass", frequency: 220, vocal: false },
    { stemType: "instruments", frequency: 330, vocal: false },
  ];
  for (const fixture of stemFixtures) {
    const id = randomUUID();
    const bytes = syntheticWav(fixture.frequency, fixture.vocal);
    const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
    const path = join(tempDir, `${fixture.stemType}.wav`);
    await writeFile(path, bytes);
    const storageKey = `projects/${projectId}/stem/${id}.wav`;
    await storage.putFile(storageKey, path, "audio/wav");
    await db.insert(stemAssets).values({
      id,
      projectId,
      sourceAssetId: sourceId,
      separationJobId: job!.id,
      stemType: fixture.stemType,
      engine: "synthetic-fixture",
      model: "synthetic-fixture",
      modelVersion: "1",
      storageKey,
      checksumSha256,
      durationSeconds,
      sampleRate,
      channels: 2,
      codec: "pcm_s16le",
      format: "wav",
      fileSizeBytes: bytes.length,
    });
    if (fixture.stemType === "vocals") {
      const [analysis] = await db.insert(vocalAnalyses).values({
        projectId,
        sourceAssetId: sourceId,
        stemAssetId: id,
        status: "complete",
        stage: "complete",
        idempotencyKey: `phrase-e2e-vocal-${id}`,
        analysisEngine: "synthetic-fixture",
        analysisEngineVersion: "1",
        sourceChecksumSha256,
        stemChecksumSha256: checksumSha256,
        analyzedAt: new Date(),
        completedAt: new Date(),
      }).returning();
      await db.insert(vocalPhrases).values([
        { vocalAnalysisId: analysis!.id, phraseIndex: 0, startMs: 2_500, endMs: 3_500, confidence: 0.96 },
        { vocalAnalysisId: analysis!.id, phraseIndex: 1, startMs: 6_500, endMs: 8_000, confidence: 0.91 },
      ]);
    }
  }

  const { remix } = await json(`/api/waveyard/projects/${projectId}/remixes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Synthetic phrase fit" }),
  });
  const stateBody = await json(`/api/remixes/${remix.id}`);
  const sourceStem = stateBody.stems.find((stem: any) => stem.stemType === "vocals");
  const vocalTrack = stateBody.tracks.find((track: any) => track.stemAssetId === sourceStem.id);
  const tracks = stateBody.tracks.map((track: any) => ({
    ...track,
    clips: track.clips.map((clip: any) => track.id === vocalTrack.id ? {
      ...clip,
      timelineStartMs: 1_500,
      durationMs: 10_000,
      sourceOffsetMs: 0,
      gain: 0.6,
      tempoSyncEnabled: true,
      keySyncEnabled: false,
      pitchShiftSemitones: -3,
      sourceRate: null,
      localTempoMap: undefined,
    } : clip),
  }));
  await json(`/api/remixes/${remix.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: stateBody.remix.name,
      masterVolume: stateBody.remix.masterVolume,
      loopStartMs: stateBody.remix.loopStartMs,
      loopEndMs: stateBody.remix.loopEndMs,
      tempoBpm: 120,
      timeSignatureNumerator: 4,
      timeSignatureDenominator: 4,
      gridDivision: "beat",
      snapEnabled: true,
      targetKey: null,
      tracks,
      automation: stateBody.automation,
      expectedVersion: stateBody.remix.version,
    }),
  });
  const current = await json(`/api/remixes/${remix.id}`);
  const savedVocalTrack = current.tracks.find((track: any) => track.stemAssetId === sourceStem.id);
  const savedVocalClip = savedVocalTrack.clips[0];
  const map = createPersistedClipTempoMap({
    clipId: savedVocalClip.id,
    remixTrackId: savedVocalTrack.id,
    stemAssetId: sourceStem.id,
    sourceAssetId: sourceId,
    sourceChecksumSha256,
    stemChecksumSha256: sourceStem.checksumSha256,
    sourceOffsetMs: 0,
    timelineStartMs: 1_500,
    durationMs: 10_000,
    sessionTempoBpm: 120,
    baseStretchRatio: 1,
    map: {
      points: [
        { sourceMs: 0, outputMs: 0 },
        { sourceMs: 2_500, outputMs: 2_490 },
        { sourceMs: 5_000, outputMs: 5_020 },
        { sourceMs: 7_500, outputMs: 7_510 },
        { sourceMs: 10_000, outputMs: 10_000 },
      ],
      baselineFit: { matchedBeats: 18, comparedBeats: 22, meanErrorMs: 48 },
      correctedFit: { matchedBeats: 21, comparedBeats: 22, meanErrorMs: 9 },
      maximumRateDeviationPercent: 1.5,
      entryShiftMs: 0,
    },
  });
  assert.ok(map, "The synthetic fitted vocal map must satisfy the production map validator.");
  await json(`/api/remixes/${remix.id}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Synthetic fitted phrase baseline", clipTimingMaps: [map] }),
  });
  const baseline = await json(`/api/remixes/${remix.id}`);
  return {
    projectId,
    remixId: remix.id,
    vocalStemId: sourceStem.id,
    secondPhraseTimelineMs: 1_500 + outputAtSource(map.points, 6_500),
    backingTracks: baseline.tracks
      .filter((track: Record<string, any>) => track.stemAssetId !== sourceStem.id)
      .map(clipFingerprint),
  };
}

function toneBandEnergy(pcm: Buffer, sampleRateHz: number, startSeconds: number, duration: number, frequency: number) {
  const startFrame = Math.floor(startSeconds * sampleRateHz);
  const frameCount = Math.floor(duration * sampleRateHz);
  let real = 0;
  let imaginary = 0;
  for (let index = 0; index < frameCount; index += 1) {
    const frame = startFrame + index;
    const sample = pcm.readInt16LE(frame * 4) / 32_768;
    const angle = 2 * Math.PI * frequency * index / sampleRateHz;
    real += sample * Math.cos(angle);
    imaginary += sample * Math.sin(angle);
  }
  return Math.hypot(real, imaginary) / frameCount;
}

try {
  const fixture = await seedSyntheticProject();
  const context = await chromium.launchPersistentContext(join(tempDir, "browser-profile"), {
    executablePath: chromiumPath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  browser = context.browser();
  await context.addInitScript(() => {
    localStorage.setItem("af_local_mode", "1");
    localStorage.setItem("af_ephemeral", "0");
  });
  const page = await context.newPage();
  const browserErrors: string[] = [];
  const audioRequests = new Set<string>();
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("request", (request) => {
    if (request.url().includes("/api/assets/")) audioRequests.add(request.url());
  });
  await page.goto(`${webBase}/waveyard/projects/${fixture.projectId}?view=studio`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2_000);
  const originalVocalClip = page.getByRole("group", { name: "Synthetic variable-tempo lead.wav — Vocals clip lane" })
    .getByRole("group", { name: "Synthetic variable-tempo lead.wav — Vocals clip 1", exact: true });
  try {
    await originalVocalClip.waitFor({ timeout: 20_000 });
  } catch (error) {
    await page.screenshot({ path: "/tmp/waveyard-phrase-e2e-failed.png", fullPage: true }).catch(() => undefined);
    console.error("Studio browser state:", page.url(), (await page.locator("body").innerText()).slice(0, 8_000));
    throw error;
  }
  await originalVocalClip.click();
  await page.getByRole("group", { name: "Vocal phrase editing" }).waitFor();
  await page.getByLabel("Lead beat grid").selectOption({ label: "Synthetic variable-tempo lead.wav — Drums" });
  await page.getByLabel("Selected vocal phrase").selectOption({ index: 1 });
  const gapInput = page.getByLabel("Breathing gap milliseconds");
  const originalGap = Number(await gapInput.inputValue());
  await gapInput.fill(String(originalGap + 100));
  const gapNudge = Number(await page.getByLabel("Phrase nudge milliseconds").inputValue());
  assert(gapNudge >= 95 && gapNudge <= 105, `The gap edit should move only its following phrase, got ${gapNudge} ms.`);
  await page.getByRole("button", { name: "Restore before" }).click();
  assert.equal(Number(await page.getByLabel("Phrase nudge milliseconds").inputValue()), 0);
  await page.getByLabel("Selected vocal phrase").selectOption({ index: 0 });
  const millisecondNudge = page.getByLabel("Phrase nudge milliseconds");
  await millisecondNudge.fill("25");
  assert.equal(Number(await millisecondNudge.inputValue()), 25);
  await page.getByRole("button", { name: "Restore before" }).click();
  await page.getByRole("button", { name: "+ 1 bar" }).click();
  const barNudge = Number(await millisecondNudge.inputValue());
  assert(barNudge > 1_900 && barNudge < 2_100, `The bar nudge should follow measured downbeats, got ${barNudge} ms.`);
  await page.getByRole("button", { name: "Restore before" }).click();
  await page.getByRole("button", { name: "+ 1 beat" }).click();
  const nudge = Number(await millisecondNudge.inputValue());
  assert(nudge > 400 && nudge < 600, `Expected a source-measured variable beat nudge, got ${nudge} ms.`);
  await page.getByRole("button", { name: "Audition before" }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: /Audition after/ }).click();
  await page.waitForTimeout(500);
  assert(audioRequests.size >= 4, "The browser audition should request the four actual synthetic stem assets.");
  await page.getByRole("button", { name: "Restore before" }).click();
  assert.equal(Number(await page.getByLabel("Phrase nudge milliseconds").inputValue()), 0);
  await page.getByRole("button", { name: "+ 1 beat" }).click();
  assert.equal(Number(await page.getByLabel("Phrase nudge milliseconds").inputValue()), nudge);
  const savePhraseButton = page.getByRole("button", { name: "Save phrase move" });
  assert.equal(await savePhraseButton.isEnabled(), true, "The phrase preview must be valid before saving.");
  await savePhraseButton.click();
  try {
    await page.locator(".save-state.saved").waitFor({ timeout: 10_000 });
  } catch (error) {
    console.error("Phrase save state:", await page.locator(".phrase-editor").innerText().catch(() => "(editor missing)"));
    console.error("Studio save state:", await page.locator(".save-state").innerText().catch(() => "(missing)"));
    await page.screenshot({ path: "/tmp/waveyard-phrase-save-failed.png", fullPage: true }).catch(() => undefined);
    throw error;
  }
  await page.getByLabel("Phrase nudge milliseconds").waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  const movedVocalPhrase = page.getByRole("group", { name: "Synthetic variable-tempo lead.wav — Vocals clip lane" })
    .getByRole("group", { name: "Synthetic variable-tempo lead.wav — Vocals clip 2", exact: true });
  await movedVocalPhrase.waitFor({ timeout: 20_000 });
  await movedVocalPhrase.focus();
  const editorText = await page.locator(".phrase-editor").innerText();
  assert.match(editorText, /saved piecewise timing map · -3 st · 0\.60×/);
  assert.match(editorText, /4520–/);
  const reopened = await json(`/api/remixes/${fixture.remixId}`);
  assert.deepEqual(
    reopened.tracks.filter((track: Record<string, any>) => track.stemAssetId !== fixture.vocalStemId).map(clipFingerprint),
    fixture.backingTracks,
    "Drums, bass and Instruments must retain their original choices and transforms.",
  );
  const voiceTrack = reopened.tracks.find((track: Record<string, any>) => track.stemAssetId === fixture.vocalStemId);
  const secondPhraseClip = voiceTrack.clips.find((clip: Record<string, any>) =>
    clip.sourceOffsetMs <= 6_500 && clip.localTempoMap
    && clip.sourceOffsetMs + clip.localTempoMap.points.at(-1).sourceMs >= 6_500,
  );
  assert.ok(secondPhraseClip, "The unrelated second vocal phrase must remain represented by a valid source-mapped clip.");
  const secondPhraseSourceLocal = 6_500 - secondPhraseClip.sourceOffsetMs;
  const secondPhraseTimelineMs = secondPhraseClip.timelineStartMs
    + outputAtSource(secondPhraseClip.localTempoMap.points, secondPhraseSourceLocal);
  assert(Math.abs(secondPhraseTimelineMs - fixture.secondPhraseTimelineMs) < 3, "The unrelated later phrase must not shift.");
  await page.getByRole("button", { name: "Export saved version as WAV" }).click();
  const audio = page.getByLabel("Rendered Studio phrase-edit WAV");
  await audio.waitFor({ timeout: 120_000 });
  const mediaUrl = await audio.getAttribute("src");
  assert.ok(mediaUrl);
  const wavResponse = await fetch(new URL(mediaUrl, webBase));
  assert.equal(wavResponse.status, 200);
  const wav = Buffer.from(await wavResponse.arrayBuffer());
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  let chunkOffset = 12;
  let exportedSampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataBytes = 0;
  while (chunkOffset + 8 <= wav.length) {
    const chunkName = wav.toString("ascii", chunkOffset, chunkOffset + 4);
    const chunkSize = wav.readUInt32LE(chunkOffset + 4);
    if (chunkName === "fmt ") {
      channels = wav.readUInt16LE(chunkOffset + 10);
      exportedSampleRate = wav.readUInt32LE(chunkOffset + 12);
      bitsPerSample = wav.readUInt16LE(chunkOffset + 22);
    } else if (chunkName === "data") {
      dataOffset = chunkOffset + 8;
      dataBytes = chunkSize;
      break;
    }
    chunkOffset += 8 + chunkSize + (chunkSize % 2);
  }
  assert.equal(exportedSampleRate, 44_100);
  assert.equal(channels, 2);
  assert.equal(bitsPerSample, 16);
  const frames = dataBytes / (channels * bitsPerSample / 8);
  assert.equal(frames, 44_100 * durationSeconds, "Export must retain the exact 12-second lead duration.");
  const pcm = wav.subarray(dataOffset, dataOffset + dataBytes);
  const oldEntryEnergy = toneBandEnergy(pcm, 44_100, 4.1, 0.2, 630.9);
  const movedEntryEnergy = toneBandEnergy(pcm, 44_100, 4.65, 0.2, 630.9);
  const unshiftedPitchEnergy = toneBandEnergy(pcm, 44_100, 4.65, 0.2, 750);
  assert(movedEntryEnergy > oldEntryEnergy * 3, "The exported vocal marker should follow the moved phrase, not stay at its old entry.");
  assert(movedEntryEnergy > unshiftedPitchEnergy * 3, "The saved −3 semitone pitch transform must remain in the exported WAV.");
  assert.deepEqual(browserErrors, [], "The actual Studio page must complete this workflow without browser errors.");
  console.log(JSON.stringify({
    result: "PASS",
    browser: "Chromium",
    test: "select vocal phrase -> measured beat nudge -> before/after audition -> save -> cold reload -> WAV export",
    nudgeMs: nudge,
    audioAssetsAuditioned: audioRequests.size,
    exportedFrames: frames,
    sampleRate: 44_100,
    oldEntryEnergy,
    movedEntryEnergy,
    unshiftedPitchEnergy,
    qualityClaim: "synthetic timing/round-trip evidence only; not musical listening quality",
  }, null, 2));
  await context.close();
} finally {
  await browser?.close().catch(() => undefined);
  if (projectId) {
    const storage = getStorage();
    const objects = await storage.listObjects(`projects/${projectId}`).catch(() => []);
    await Promise.all(objects.map((object) => storage.delete(object.key).catch(() => undefined)));
    await db.delete(projects).where(eq(projects.id, projectId)).catch(() => undefined);
  }
  await rm(tempDir, { recursive: true, force: true });
  await pool.end().catch(() => undefined);
}
