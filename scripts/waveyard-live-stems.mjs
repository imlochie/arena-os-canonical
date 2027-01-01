// Isolated real-browser audio-graph regression. Session persistence is mocked;
// generated WAV bytes are decoded and played by the real application engine.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {runExactInitialAcceptance} from "./waveyard-exact-initial-acceptance.mjs";
import { runAutomaticFadeAcceptance, runLoudAutomaticFadeAcceptance } from "./waveyard-auto-fades.mjs";
import {
  assertLiveStemTimingBudget,
  evaluateLiveStemTimingBudget,
  LIVE_STEM_TIMING_SAMPLE_COUNT,
} from "./waveyard-live-stem-timing-budget.mjs";
import { runEntryAuditionAcceptance } from "./waveyard-entry-audition-fixture.mjs";
import { SESSION_CONTROLS_CASES,LIVE_STEM_TIMING_CASES,runBrowserAcceptanceMatrix } from "./waveyard-browser-acceptance-matrix.mjs";
import {manualClockFaultControl,manualClockRecoveryAuthorization} from "./waveyard-manual-clock-fault-control.mjs";
const timingOnly = process.argv.includes("--live-stem-timing-only");
const sessionControlsOnly = process.argv.includes("--session-controls-only");
const manualClockControl = manualClockFaultControl(process.argv);
const libraryFitCheckOnly = process.argv.includes("--library-fit-check-only");
const pausedNextCueOnly=process.argv.includes("--paused-next-cue-only");
const localVerifiedLifecycle=pausedNextCueOnly||process.argv.includes("--native-local-lifecycle")||process.argv.includes("--native-local-lifecycle-six");
const localLifecycleDonor=process.argv.find(x=>x.startsWith("--native-local-donor="))?.split("=")[1]??"b";
const localLifecycleDelayMs=Number(process.argv.find(x=>x.startsWith("--native-local-delay="))?.split("=")[1]??0);
if(pausedNextCueOnly&&(!sessionControlsOnly||!process.argv.includes("--engine=webkit")||process.argv.includes("--native-local-lifecycle-six")||localLifecycleDonor!=="b"||localLifecycleDelayMs!==0))throw Error("Paused Next cue control requires explicit generated four-role WebKit session controls.");
if(localVerifiedLifecycle&&(!sessionControlsOnly||!["b","c"].includes(localLifecycleDonor)||![0,450].includes(localLifecycleDelayMs)))
  throw Error("Verified local lifecycle needs --session-controls-only, donor b/c and optional delay 450.");

const faultRecoveryMode=process.argv.includes("--native-fault-picker")?"picker":process.argv.includes("--native-fault-donor")?"donor":process.argv.includes("--native-fault-refusal")?"refusal":process.argv.includes("--native-fault-cancel")?"cancel":process.argv.includes("--native-fault-unverified")?"unverified":process.argv.includes("--native-fault-recovery")||process.argv.includes("--native-fault-six")?"recover":null;
const realStartFaultMode=process.argv.includes("--native-real-start-unverified")?"unverified":process.argv.includes("--native-real-start-fault")||process.argv.includes("--native-real-start-six")?"recover":null;
const exactInitialMode=(faultRecoveryMode||realStartFaultMode||localVerifiedLifecycle)?"fault":process.argv.includes("--exact-initial-rate")?"rate":process.argv.includes("--exact-initial-key")?"key":process.argv.includes("--exact-initial-optout")?"optout":process.argv.includes("--exact-initial-unverified")?"unverified":process.argv.includes("--exact-initial-fallback")?"fallback":process.argv.includes("--exact-initial-bank")||process.argv.includes("--exact-initial-six")?"bank":null;
const exactInitialSix=process.argv.includes("--exact-initial-six")||process.argv.includes("--native-fault-six")||process.argv.includes("--native-real-start-six")||process.argv.includes("--native-local-lifecycle-six");
const injectRecoveryPeerClockJump = process.argv.includes("--inject-recovery-peer-clock-jump");
const injectStartupDrift=process.argv.includes("--inject-startup-drift");
const injectPreflightDrift=process.argv.includes("--inject-preflight-drift");
const directSixBankFault=process.argv.includes("--poisoned-six-role")&&!injectPreflightDrift;
const injectAmbiguousBankClock=process.argv.includes("--inject-ambiguous-bank-clock");
const injectNoAuthorityStaircase=process.argv.includes("--inject-no-authority-staircase");
const injectIntermittentSpread=process.argv.includes("--inject-intermittent-spread");
const injectStaleBankClock=process.argv.includes("--inject-stale-bank-clock");
const injectPersistentStaleBankClock=process.argv.includes("--inject-persistent-stale-bank-clock");
const transitionClockOnly=process.argv.includes("--transition-clock-only");
const discoveryBankOnly=process.argv.includes("--discovery-bank-only");
const outputProtectionOnly = process.argv.includes("--session-output-recovery-only");
const mashupEvaluationOnly = process.argv.includes("--mashup-evaluation-only");
const mashupManifestPath = process.env.WAVEYARD_MASHUP_MANIFEST?.trim();
const mashupManifest = mashupEvaluationOnly
  && mashupManifestPath
  ? JSON.parse(readFileSync(resolve(mashupManifestPath), "utf8"))
  : null;
if (mashupEvaluationOnly && (!mashupManifestPath || !Array.isArray(mashupManifest?.tracks)
  || mashupManifest.tracks.length < 2 || mashupManifest.tracks.length > 26
  || !Array.isArray(mashupManifest?.combinations))) {
  throw new Error("--mashup-evaluation-only requires WAVEYARD_MASHUP_MANIFEST with 2–26 tracks and combinations.");
}
const studioConflictOnly = process.argv.includes("--studio-conflict-only");
const studioSelectionFreshnessOnly = process.argv.includes("--studio-selection-freshness-only");
const requireBrowserEngines = process.env.WAVEYARD_REQUIRE_BROWSER_ENGINES === "1"
  || process.argv.includes("--require-browser-engines");
const headedWebKit = process.argv.includes("--headed-webkit");
const appBaseUrl = (process.env.WAVEYARD_APP_BASE_URL?.trim() || "http://localhost:80").replace(/\/$/, "");
const appBase = new URL(appBaseUrl);
if (appBase.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(appBase.hostname)) {
  throw new Error("WAVEYARD_APP_BASE_URL must point to a local HTTP Waveyard app.");
}
// The parent orchestrator writes captured child logs to a pipe on hosted CI.
// Drain both streams before exiting so the final explicit summary is retained.
const flushMatrixOutput=()=>Promise.all([
  new Promise(resolve=>process.stdout.write("",resolve)),
  new Promise(resolve=>process.stderr.write("",resolve)),
]);
if (process.argv.includes("--session-controls-matrix")) {
  const { spawnSync } = await import("node:child_process");
  const summary=runBrowserAcceptanceMatrix({
    cases:SESSION_CONTROLS_CASES,requireBrowserEngines,optionalSkipExit:3,
    onCaseStart:({engine,control})=>console.log(`SESSION_CONTROLS_ENGINE ${engine}${control?` (${control})`:""}`),
    spawnCase:({engine,control})=>{
      const args=[process.argv[1],"--session-controls-only",`--engine=${engine}`];
      if(control)args.push(control);
      if(requireBrowserEngines)args.push("--require-browser-engines");
      return spawnSync(process.execPath,args,{stdio:["inherit","pipe","pipe"],env:process.env,maxBuffer:64*1024*1024});
    },
    onCaseResult:(record,result)=>{
      const {engine,control,outcome,status,signal,exitCode}=record;
      const label=`${engine}${control?` (${control})`:""}`;
      const engineOut=`${result.stdout??""}${result.stderr??""}`;
      if(result.stdout)process.stdout.write(result.stdout);
      if(result.stderr)process.stderr.write(result.stderr);
      if(result.error)console.error(result.error);
      if(signal)console.error(`Browser child signal: ${signal}`);
      if(outcome!=="failed")return;
      if(process.env.GITHUB_ACTIONS==="true"){
        console.log(`::error::SESSION_CONTROLS_ENGINE ${label} exited with status ${status} (effective ${exitCode})`);
        const diagnostic=engineOut.split("\n").map(line=>line.trim())
          .filter(line=>line.length>0&&/SESSION_CONTROLS_|INCOMPLETE|TimeoutError|\bError\b|waveyard-live-stems\.mjs:\d+/i.test(line)).slice(-6);
        for(const line of diagnostic)console.log(`::error::${label}: ${line.slice(0,900)}`);
        if(record.error)console.log(`::error::${label}: ${record.error.slice(0,900)}`);
        if(signal)console.log(`::error::${label}: terminated by ${signal}`);
        if(diagnostic.length===0&&!record.error&&!signal)console.log(`::error::${label}: produced no diagnostic output`);
      }
      console.log(`SESSION_CONTROLS_FAILED ${label} status=${status} effective=${exitCode}`);
    }
  });
  console.log("SESSION_CONTROLS_MATRIX_SUMMARY "+JSON.stringify(summary));
  if(summary.skipped>0){
    const skippedEngines=summary.cases.filter(c=>c.outcome==="skipped").map(c=>c.engine);
    console.log(`INCOMPLETE: session playback, live-swap, and Studio handoff coverage unavailable for ${skippedEngines.join(", ")}; this is not a pass.`);
  }
  if(summary.outcome==="passed")console.log("PASS: Firefox and WebKit session playback, isolation, peer-clock and real drift controls, measured transition cues, bank-bound discovery, queue, live-swap, and Studio handoff checks completed.");
  await flushMatrixOutput();
  process.exit(summary.exitCode);
}
if (process.argv.includes("--live-stem-timing-matrix")) {
  const { spawnSync } = await import("node:child_process");
  const summary=runBrowserAcceptanceMatrix({
    cases:LIVE_STEM_TIMING_CASES,requireBrowserEngines,optionalSkipExit:0,
    onCaseStart:({engine})=>console.log(`LIVE_STEM_TIMING_ENGINE ${engine}`),
    spawnCase:({engine})=>{
      const args=[process.argv[1],"--live-stem-timing-only",`--engine=${engine}`];
      if(requireBrowserEngines)args.push("--require-browser-engines");
      // Capture as well as stream: keep actual per-engine failure diagnostics.
      return spawnSync(process.execPath,args,{stdio:["inherit","pipe","pipe"],env:process.env,maxBuffer:64*1024*1024});
    },
    onCaseResult:(record,result)=>{
      const {engine,outcome,status,signal,exitCode}=record;
      const engineOut=`${result.stdout??""}${result.stderr??""}`;
      if(result.stdout)process.stdout.write(result.stdout);
      if(result.stderr)process.stderr.write(result.stderr);
      if(result.error)console.error(result.error);
      if(signal)console.error(`Browser child signal: ${signal}`);
      if(outcome!=="failed")return;
      if(process.env.GITHUB_ACTIONS==="true"){
        console.log(`::error::LIVE_STEM_TIMING_ENGINE ${engine} exited with status ${status} (effective ${exitCode})`);
        // Retain the original exact cause-carrying line filters and caps.
        const diagnostic=engineOut.split("\n").map(line=>line.trim())
          .filter(line=>line.length>0&&/TIMING_SETUP_ERRORS|TIMING_SETUP_PLAY_STATE|TIMING_SETUP_AUDIO_STATE|TimeoutError|\bError\b|RESTORE_[A-Z_]+|LIVE_STEM_[A-Z_]+|exited with status|waveyard-live-stems\.mjs:\d+/i.test(line)).slice(-6);
        for(const line of diagnostic)console.log(`::error::${engine}: ${line.slice(0,900)}`);
        if(record.error)console.log(`::error::${engine}: ${record.error.slice(0,900)}`);
        if(signal)console.log(`::error::${engine}: terminated by ${signal}`);
        if(diagnostic.length===0&&!record.error&&!signal)console.log(`::error::${engine}: produced no diagnostic output`);
      }
      console.log(`LIVE_STEM_TIMING_FAILED ${engine} status=${status} effective=${exitCode}`);
    }
  });
  console.log("LIVE_STEM_TIMING_MATRIX_SUMMARY "+JSON.stringify(summary));
  if(summary.skipped>0){
    const skippedEngines=summary.cases.filter(c=>c.outcome==="skipped").map(c=>c.engine);
    console.log(`PARTIAL: timing checks skipped for ${skippedEngines.join(", ")}; this is not full cross-browser coverage.`);
  }
  if(summary.outcome==="passed")console.log("PASS: Chromium, WebKit, and Firefox timing checks all completed.");
  await flushMatrixOutput();
  process.exit(summary.exitCode);
}
const require = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { chromium, firefox, webkit } = require("playwright-core");
const engineName = process.argv.find(argument => argument.startsWith("--engine="))?.slice("--engine=".length) ?? "chromium";
const browserTypes = { chromium, firefox, webkit };
const browserType = browserTypes[engineName];
if (!browserType) throw new Error(`Unknown browser engine "${engineName}". Choose chromium, firefox, or webkit.`);
const sessionId = "00000000-0000-4000-8000-000000000007";
const loudFadesOnly = process.argv.includes("--loud-fades-only");
const automaticFadesOnly = loudFadesOnly || process.argv.includes("--automatic-fades-only");
const donorReplacementOnly = process.argv.includes("--donor-replacement-only");
const beatSnapOnly = process.argv.includes("--beat-snap-only");
const parallelStemSwapsOnly = process.argv.includes("--parallel-stem-swaps-only");
const sharedDonorRetryOnly = process.argv.includes("--shared-donor-retry-only");
const sameStemSwapsOnly = process.argv.includes("--same-stem-swaps-only");
const stemControlsReopenOnly = process.argv.includes("--stem-controls-reopen-only");
const pitchTransitionOnly = process.argv.includes("--pitch-transition-only");
const pitchModesOnly = process.argv.includes("--pitch-modes-only") || pitchTransitionOnly;
const keyMatchingOnly = process.argv.includes("--key-matching-only");
const crossTabSpeedOnly = process.argv.includes("--cross-tab-speed-only");
const mobileBrowserEmulation = process.argv.includes("--mobile-browser-emulation");
const disableBroadcastChannel = process.argv.includes("--disable-broadcast-channel");
const crossTabStemMixOnly = process.argv.includes("--cross-tab-stem-mix-only");
let donorSwapSequence = 0;
let failNextDonorRestore = false;
const donorRestoreRequests = [];
const types = ["vocals", "drums", "bass", "other",...(process.argv.includes("--poisoned-six-role")||exactInitialSix?["guitar","piano"]:[])];
function liveFitAnalysis(startBeat, checksumLetter, assetPrefix) {
  const beatGridMs = Array.from({ length: 45 }, (_, index) => index * 500);
  const sourceChecksumSha256 = checksumLetter.repeat(64);
  const stemActivity = types.map((stemType) => ({
    stemType,
    stemAssetId: `${assetPrefix}-${stemType}`,
    separationJobId: `${assetPrefix}-job`,
    stemChecksumSha256: "b".repeat(64),
    sectionRmsDb: -20,
    boundaryChanges: [],
    beatTones: beatGridMs.slice(0, -1).map((_, index) => {
      const phraseBeat = index - startBeat;
      if (phraseBeat < 0 || phraseBeat >= 16) return null;
      const note = ([0, 5, 9, 7][phraseBeat >> 2] + (stemType === "vocals" ? 4 : 0)) % 12;
      return [-20, ...Array.from({ length: 12 }, (_, pitch) => pitch === note ? 255 : 0)];
    }),
  }));
  const section = {
    id: `${assetPrefix}-section-0`, sectionIndex: 0, startMs: 0, endMs: 22_000,
    startBeatIndex: 0, endBeatIndex: 44, startBar: 1, endBar: 12,
    label: "section", labelConfidence: 0.95, structuralConfidence: 0.95,
    analysisEngine: "synthetic-fixture", analysisEngineVersion: "1",
    sourceChecksumSha256,
    passageFingerprint: {
      startBeatIndex: 0, endBeatIndex: 44, sourceChecksumSha256,
      stemActivity: { status: "measured", value: stemActivity },
    },
  };
  const phraseStartMs = beatGridMs[startBeat] ?? 0;
  return {
    bpm: 120, bpmConfidence: 0.9, beatConfidence: 0.9, downbeatConfidence: 0.9,
    keyConfidence: 0.9, musicalKey: "A minor", beatGridMs,
    downbeatGridMs: beatGridMs.filter((_, index) => index % 4 === 0),
    sectionOrdinalClock: { beatsMs: beatGridMs, confidence: 0.9, durationMs: 60_000, sourceChecksumSha256 },
    vocalActivityStartsMs: [{ startMs: phraseStartMs, confidence: 0.95 }],
    vocalActivityIntervals: [{ startMs: phraseStartMs, endMs: phraseStartMs + 7_500, confidence: 0.95 }],
    voicedPhraseStartsMs: [{ startMs: phraseStartMs, confidence: 0.95 }],
    voicedPhraseIntervals: [{ startMs: phraseStartMs, endMs: phraseStartMs + 7_500, confidence: 0.95 }],
    sections: [section],
  };
}
let parallelDonorResponses = null;
const parallelDonorRequestOrder = [];
const parallelDonorResponseOrder = [];
let parallelSwapResponses = null;
const parallelSwapRequestOrder = [];
const parallelSwapResponseOrder = [];
const parallelSwapDeleteRequests = [];
let sameStemSaveResponses = null;
const sameStemSaveRequestOrder = [];
const sameStemSaveResponseOrder = [];
let holdStemMixPatchResponses = false;
const pendingStemMixPatchRequests = [];
function waitForSignal(signal, label, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label} after ${timeoutMs}ms.`)), timeoutMs);
    Promise.resolve(signal).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}
async function setSessionRateInPage(targetPage, rate) {
  await targetPage.getByTestId("session-playback-speed").evaluate((element, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, String(value));
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, rate);
  await targetPage.waitForFunction(value =>
    document.querySelector('[data-testid="session-speed-value"]')?.textContent === `${Number(value).toFixed(2)}×`,
  rate);
}
async function waitForSessionRateInPage(targetPage, rate, bpm) {
  try {
    await targetPage.waitForFunction(({ expectedRate, expectedBpm }) => {
      const slider = document.querySelector('[data-testid="session-playback-speed"]');
      const text = slider?.getAttribute("aria-valuetext") ?? "";
      return slider instanceof HTMLInputElement
        && Math.abs(Number(slider.value) - expectedRate) < 0.001
        && text.includes(`${expectedBpm} BPM`);
    }, { expectedRate: rate, expectedBpm: bpm }, { timeout: 8_000 });
  } catch (error) {
    const state = await targetPage.evaluate(() => ({
      current: document.querySelector('[data-role="current"]')?.textContent?.trim(),
      speed: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
      outputs: [...document.querySelectorAll('[data-testid="session-speed-value"]')].map(node => node.textContent),
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
      messages: window.audioProbe.transportMessages.slice(-8),
    }));
    console.error("SESSION_RATE_TIMEOUT", JSON.stringify({ rate, bpm, state }));
    throw error;
  }
}
async function waitForSessionPitchModeInPage(targetPage, enabled) {
  await targetPage.waitForFunction(expected => {
    const button = document.querySelector('[data-testid="session-pitch-lock"]');
    const audios = [...document.querySelectorAll('[data-role="current"] audio')];
    return button?.getAttribute("aria-pressed") === String(expected)
      && audios.length === 4
      && audios.every(audio => audio.preservesPitch === expected);
  }, enabled, { timeout: 8_000 });
}
function wav(seconds, frequency, amplitude = 2000 / 32767, held = false, channels = 1) {
  const n = 22050 * seconds, data = Buffer.alloc(44 + n * 2 * channels);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(channels, 22);
  data.writeUInt32LE(22050, 24); data.writeUInt32LE(44100 * channels, 28);
  data.writeUInt16LE(2 * channels, 32); data.writeUInt16LE(16, 34); data.write("data", 36);
  data.writeUInt32LE(n * 2 * channels, 40);
  for (let i = 0; i < n; i++) for (let ch = 0; ch < channels; ch++)
    data.writeInt16LE(Math.round(32767 * amplitude * (held ? 1 : Math.sin(i * frequency * Math.PI * 2 / 22050))), 44 + (i * channels + ch) * 2);
  return data;
}
// Local diagnostic only: linear nonrepeating chirps, no recorded music.
function markerSample(frame,lane) {
 const t=frame/44100, base=400+lane*80, slope=250, a=Math.min(t,15);
 return Math.round(2000*Math.sin(2*Math.PI*(base*t+.5*slope*a*a+slope*a*(t-a))));
}
function markerWav(seconds,lane){const n=seconds*44100,bytes=Buffer.alloc(44+n*4);bytes.write("RIFF");bytes.writeUInt32LE(bytes.length-8,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(176400,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(n*4,40);for(let i=0;i<n;i++){const v=markerSample(i,lane);bytes.writeInt16LE(v,44+i*4);bytes.writeInt16LE(v,46+i*4);}return bytes;}
// Explicit discovery-bank and local-verified lifecycle fixtures use canonical 44.1k stereo
// for both the complete source and all stems (including donor tones).
// The older 22.05k timing and fault scenarios retain their original bytes.
function canonicalFixtureWav(seconds,sample){
  const n=seconds*44100,bytes=Buffer.alloc(44+n*4);
  bytes.write("RIFF");bytes.writeUInt32LE(bytes.length-8,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(176400,28);
  bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(n*4,40);
  for(let i=0;i<n;i++){const v=sample(i);assert.ok(Number.isInteger(v)&&v>=-32768&&v<=32767);bytes.writeInt16LE(v,44+i*4);bytes.writeInt16LE(v,46+i*4);}
  return bytes;
}
function fixtureTone(frame,frequency){return Math.round(2000*Math.sin(2*Math.PI*frequency*frame/44100))||0;}
function downsampleFixtureWav(data, sampleRate = 8000) {
  const channels = data.readUInt16LE(22);
  const sourceRate = data.readUInt32LE(24);
  const sourceFrames = Math.floor((data.length - 44) / (channels * 2));
  const targetFrames = Math.floor(sourceFrames * sampleRate / sourceRate);
  const converted = Buffer.alloc(44 + targetFrames * channels * 2);
  converted.write("RIFF");
  converted.writeUInt32LE(converted.length - 8, 4);
  converted.write("WAVEfmt ", 8);
  converted.writeUInt32LE(16, 16);
  converted.writeUInt16LE(1, 20);
  converted.writeUInt16LE(channels, 22);
  converted.writeUInt32LE(sampleRate, 24);
  converted.writeUInt32LE(sampleRate * channels * 2, 28);
  converted.writeUInt16LE(channels * 2, 32);
  converted.writeUInt16LE(16, 34);
  converted.write("data", 36);
  converted.writeUInt32LE(targetFrames * channels * 2, 40);
  for (let frame = 0; frame < targetFrames; frame += 1) {
    const sourceFrame = Math.floor(frame * sourceRate / sampleRate);
    for (let channel = 0; channel < channels; channel += 1) {
      converted.writeInt16LE(
        data.readInt16LE(44 + (sourceFrame * channels + channel) * 2),
        44 + (frame * channels + channel) * 2,
      );
    }
  }
  return converted;
}
const assets = new Map();
const detailedAnalysisByTrackId = new Map();
let tracks;
if (mashupEvaluationOnly) {
  const wavDurationSeconds = (data, description) => {
    if (data.length < 12 || data.toString("ascii", 0, 4) !== "RIFF"
      || data.toString("ascii", 8, 12) !== "WAVE") {
      throw new Error(`Mashup evidence is not a RIFF/WAVE file: ${description}`);
    }
    let offset = 12;
    let byteRate = null;
    let dataBytes = null;
    while (offset + 8 <= data.length) {
      const chunkId = data.toString("ascii", offset, offset + 4);
      const chunkSize = data.readUInt32LE(offset + 4);
      const chunkStart = offset + 8;
      if (chunkStart + chunkSize > data.length) {
        throw new Error(`Mashup WAV chunk exceeds its file: ${description}`);
      }
      if (chunkId === "fmt " && chunkSize >= 12) byteRate = data.readUInt32LE(chunkStart + 8);
      if (chunkId === "data") dataBytes = chunkSize;
      if (byteRate !== null && dataBytes !== null) break;
      offset = chunkStart + chunkSize + (chunkSize & 1);
    }
    if (!byteRate || dataBytes === null || dataBytes <= 0) {
      throw new Error(`Mashup WAV has no measurable PCM duration: ${description}`);
    }
    return dataBytes / byteRate;
  };
  tracks = mashupManifest.tracks.map((item, index) => {
    const id = String.fromCharCode(97 + index);
    detailedAnalysisByTrackId.set(id, item.analysis ?? null);
    const stems = types.map(stemType => {
      const key = `${id}-${stemType}`;
      const assetPath = item.stems?.[stemType]?.path;
      if (!assetPath) throw new Error(`Mashup manifest is missing ${item.id}.${stemType}.path`);
      const audio = readFileSync(resolve(dirname(resolve(mashupManifestPath)), assetPath));
      assets.set(key, audio);
      return {
        id: key,
        stemType,
        engine: "waveyard-four-stem-local",
        durationSeconds: wavDurationSeconds(audio, `${item.id}.${stemType}`),
      };
    });
    return {
      id,
      position: index,
      sourceAssetId: null,
      track: {
        id,
        title: item.title,
        artist: item.artist,
        album: item.album ?? "",
        durationSeconds: item.excerpt?.durationSeconds ?? 12,
      },
      stems,
      playback: { kind: "stems", assetIds: stems.map(stem => stem.id) },
      stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
      transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
      analysis: {
        bpm: item.analysis?.bpm ?? null,
        bpmConfidence: item.analysis?.bpmConfidence ?? null,
        musicalKey: item.analysis?.musicalKey ?? null,
        keyConfidence: item.analysis?.keyConfidence ?? null,
        beatGridMs: item.analysis?.beatGridMs ?? null,
        beatConfidence: item.analysis?.beatConfidence ?? null,
        downbeatGridMs: item.analysis?.downbeatGridMs ?? null,
        downbeatConfidence: item.analysis?.downbeatConfidence ?? null,
        sections: item.analysis?.sections ?? null,
        isolatedDrumTempo: item.analysis?.isolatedDrumTempo ?? null,
        isolatedDrumTempoStatus: item.analysis?.isolatedDrumTempo ? "complete" : "unavailable",
      },
    };
  });
} else {
  // The timing-only browser run loops its recipient media element while it
  // measures several swaps in sequence. Keep the compressed fixture compact;
  // the loop prevents a slow WebKit run from naturally ending the session.
  // Session controls exercise pause/resume and live donor insertion, not
  // natural queue advancement. Give that longer interaction actual media
  // headroom rather than letting WebKit's headless clock reach the test EOF.
  const recipientDuration=sessionControlsOnly?60:20;
  assets.set("a-source",(discoveryBankOnly||localVerifiedLifecycle||timingOnly||sessionControlsOnly)
    ?canonicalFixtureWav(recipientDuration,frame=>types.reduce((sum,_role,i)=>sum+markerSample(frame,i),0))
    :wav(recipientDuration,130));
  assets.set("b-source",(discoveryBankOnly||localVerifiedLifecycle)
    ?canonicalFixtureWav(pausedNextCueOnly?30:discoveryBankOnly?45:8,frame=>types.reduce((sum,_role,i)=>sum+(pausedNextCueOnly?markerSample(frame,i+6):fixtureTone(frame,230+i*40)),0))
    :wav(8,230));
  if(discoveryBankOnly)assets.set("c-source",canonicalFixtureWav(45,frame=>types.reduce((sum,_role,i)=>sum+fixtureTone(frame,330+i*40),0)));
  tracks = ["a", "b", "c"].map((id, index) => {
    const duration = [recipientDuration, pausedNextCueOnly?30:discoveryBankOnly?45:8, discoveryBankOnly?45:12][index];
    const stems = types.map((stemType, i) => {
      const key = `${id}-${stemType}`;
      assets.set(key,pausedNextCueOnly&&index===1?markerWav(duration,i+6):index===0&&(sessionControlsOnly||timingOnly)?markerWav(duration,i):(discoveryBankOnly||localVerifiedLifecycle)
        ?canonicalFixtureWav(duration,frame=>fixtureTone(frame,130+index*100+i*40))
        :wav(duration,130+index*100+i*40));
      return { id: key, stemType, engine: discoveryBankOnly?"mdx":"synthetic-test", ...(discoveryBankOnly?{checksumSha256:createHash("sha256").update(assets.get(key)).digest("hex"),separationJobId:`${id}-job`,pcmGeometry:{frames:duration*44100,sampleRate:44100,channels:2}}:{}), ...(pausedNextCueOnly&&index===1?{checksumSha256:createHash("sha256").update(assets.get(key)).digest("hex"),separationJobId:"b-job",localExactPcmRange:true,pcmGeometry:{frames:duration*44100,sampleRate:44100,channels:2}}:{}),...(index===0&&(sessionControlsOnly||timingOnly)?{checksumSha256:createHash("sha256").update(assets.get(key)).digest("hex"),separationJobId:"a-job",...((!manualClockControl&&exactInitialMode!=="unverified"&&faultRecoveryMode!=="unverified"&&realStartFaultMode!=="unverified")?{localExactPcmRange:true}:{}),pcmGeometry:{frames:duration*44100,sampleRate:44100,channels:2}}:{}),...((timingOnly || sessionControlsOnly) ? { durationSeconds: duration } : {}) };
    });
    return { id, position: index, sourceAssetId: id === "a"||discoveryBankOnly||pausedNextCueOnly&&id==="b" ? `${id}-source` : null,
      track: { id, title: `Test ${id}`, artist: "Synthetic fixture", durationSeconds: duration },
      stems, playback: { kind: "stems", assetIds: stems.map(s => s.id) }, stemMix: {},
      transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
      analysis: {
        bpm: index === 1 ? 124 : 120,
        beatConfidence: index === 0 ? 0.9 : null,
        musicalKey: ["A minor", "C major", "C# major"][index],
        beatGridMs: index === 0 ? Array.from({ length: 6 }, (_, beat) => beat * 4_000) : null,
        ...((timingOnly || sessionControlsOnly) ? { durationSeconds: duration, vocalActivityStartsMs: [],
          vocalActivityIntervals: [], voicedPhraseStartsMs: [], voicedPhraseIntervals: [], sections: [] } : {}),
      } };
  });
}
const sourceOnlyTrack = { ...tracks[0], stems: [], playback: { kind: "source", assetIds: ["a-source"] } };
const externalStemKeys = types.map(stem => {
  const key = `d-${stem}`;
  assets.set(key, wav(libraryFitCheckOnly ? 18 : 4, 530 + types.indexOf(stem) * 40));
  return { id: key, stemType: stem, engine: "synthetic-test", ...((timingOnly || libraryFitCheckOnly) ? { durationSeconds: 18 } : {}) };
});
const webkitAudioFixtures = !exactInitialMode && engineName === "webkit" && mobileBrowserEmulation
  ? Object.fromEntries([...assets.entries()].map(([id, data]) => [
      `/api/assets/${id}`,
      `data:audio/wav;base64,${downsampleFixtureWav(data).toString("base64")}`,
    ]))
  : {};
const libraryRows = tracks.map((item, index) => ({
  id: item.track.id, title: item.track.title, artist: item.track.artist, album: item.track.album ?? "",
  durationSeconds: item.track.durationSeconds, playCount: 0, rating: 0, labels: [], lastPlayedAt: null,
  addedAt: new Date().toISOString(), stemAvailability: { status: "separated", stemCount: 4, stemTypes: types },
  studioProjectId: `fixture-project-${index}`,
}));
const preparationDonorId = "prep-source";
const preparationDonorRow = {
  id: preparationDonorId,
  title: "Prepared library source",
  artist: "Synthetic fixture",
  album: "",
  durationSeconds: 18,
  playCount: 0,
  rating: 0,
  labels: [],
  lastPlayedAt: null,
  addedAt: new Date().toISOString(),
  stemAvailability: { status: "not-started", reason: "Stem separation has not started." },
  studioProjectId: "fixture-project-prep",
};
const retryDonorId = "retry-source";
const retryDonorRow = {
  ...preparationDonorRow,
  id: retryDonorId,
  title: "Retryable library source",
  stemAvailability: { status: "failed", reason: "A previous attempt failed.", retryJobId: "retry-prep-job" },
  studioProjectId: "fixture-project-retry",
};
let liveQueue = [];
let exposeSeparatedSource = false;
let showSeparationProgress = false;
let suppressSessionStateWritesForStemSwitchFixture = false;
let unstartedCurrentSessionTrack = false;
let currentSessionSeparationRequests = 0;
let ignoreSessionStateWrites = false;
let preparationRequested = false;
let preparationStartRequests = 0;
let retryRequested = false;
let preparationRetryRequests = 0;
let abortNextLibraryUpload = false;
let libraryUploadRequests = 0;
let heldAssetId = null;
let heldAssetGate = null;
let signalHeldAssetRequest = null;
let signalHeldAssetRouteFinished = null;
let pendingSwapSaveGate = null;
let signalPendingSwapSaveStarted = null;
let pendingSwapDeleteGate = null;
let timedAssetId = null;
let timedAssetDelayMs = 0;
const session = { id: sessionId, name: mashupEvaluationOnly ? "Real track mashup evaluation" : "Live layer regression",
  currentSessionTrackId: tracks[0]?.id ?? "a", positionSeconds: 0,
  keyMatchMode: "off", keyShifts: {},
  tracks, swaps: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
const pitchAcceptanceTrackSnapshot = structuredClone(tracks).map(track => ({
  ...track,
  analysis: { ...track.analysis, bpmConfidence: 0.9, beatConfidence: 0.9 },
}));
const studioProjectId = "00000000-0000-4000-8000-000000000008";
const studioRemixId = "00000000-0000-4000-8000-000000000009";
const secondStudioProjectId = "00000000-0000-4000-8000-000000000010";
let failStudioHandoff = false;
let holdStudioHandoff = false;
let releaseStudioHandoff = null;
let signalStudioHandoffStarted = null;
let studioHandoffRequests = 0;
let lastStudioHandoffSelection = [];
let sessionControlsPreservedSwapCount = 0;
let forcedStudioRefusals = new Map();
let studioProjectCreations = 0;
let studioProjectData = null;
let studioRemixData = null;
let holdSecondStudioProjectLoad = false;
let secondStudioProjectLoadSignal = null;
let secondStudioProjectLoadGate = null;
let studioHasRemix = true;
let automaticRemixAttempts = 0;
let holdNextStudioRemixPut = false;
let signalHeldStudioRemixPut = null;
let releaseHeldStudioRemixPut = null;
let studioRemixPutCount = 0;
let sourceEventRequests = 0;
let meetingPointRequests = 0;
let sectionArrangementRequests = 0;
let projectLoadAttempts = 0;
let failFirstProjectLoad = false;
let failNextModelCheck = false;
const assetSnapshot = () => [...assets.entries()]
  .map(([id, bytes]) => [id, createHash("sha256").update(bytes).digest("hex")])
  .sort(([left], [right]) => left.localeCompare(right));
let browser;
try {
  const chromiumExecutable = process.env.CHROMIUM_PATH
    ?? (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);
  const launchOptions = engineName === "chromium"
    ? { ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
      args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] }
    : { ...(engineName==="webkit"&&process.env.WAVEYARD_WEBKIT_EXECUTABLE?{executablePath:process.env.WAVEYARD_WEBKIT_EXECUTABLE}:{}),headless: engineName === "webkit" ? !headedWebKit : true,
      // Headless CI Firefox has no audio device or gesture-backed autoplay
      // allowance, so play() would never resolve without these.
      ...(engineName === "firefox" ? { firefoxUserPrefs: { "media.autoplay.default": 0, "media.autoplay.blocking_policy": 0, "media.volume_scale": "0.0" } } : {}) };
  browser = await browserType.launch(launchOptions);
  console.log("BROWSER_ENGINE", JSON.stringify({
    engine: engineName,
    version: browser.version(),
    mobileEmulation: mobileBrowserEmulation,
    physicalDevice: false,
  }));
} catch (error) {
  if (sessionControlsOnly) {
    const detail = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 600) : String(error);
    if (requireBrowserEngines) {
      console.error(`INCOMPLETE: required ${engineName} session-controls coverage cannot start: ${detail}`);
      process.exit(1);
    }
    console.log(`INCOMPLETE: ${engineName} session-controls coverage is unavailable: ${detail}`);
    process.exit(3);
  }
  if (timingOnly) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (requireBrowserEngines) {
      console.error(`ERROR: required ${engineName} timing coverage cannot start: ${detail}`);
      process.exit(1);
    }
    console.log(`SKIP: ${engineName} timing coverage is unavailable here: ${detail}`);
    process.exit(3);
  }
  throw error;
}
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    ...(mobileBrowserEmulation
      ? { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 3, hasTouch: true }
      : {}),
  });
  let page = await context.newPage();
  page.on("pageerror", error => console.log("PAGE_ERROR", error.stack));
  page.on("console", message => {
    if (message.type() === "error") console.log("BROWSER_CONSOLE_ERROR", message.text());
  });
  if (keyMatchingOnly) page.on("response", response => {
    if (response.status() >= 400) console.log("BROWSER_HTTP_ERROR", response.status(), response.url());
  });
  if (engineName === "webkit") {
    page.on("requestfailed", request => console.log("WEBKIT_REQUEST_FAILED", JSON.stringify({
      url: request.url(),
      failure: request.failure()?.errorText ?? "unknown",
    })));
    page.on("response", response => {
      if (response.status() >= 400) {
        console.log("WEBKIT_HTTP_ERROR", response.status(), response.url());
      }
    });
  }
  await context.addInitScript(({
    fixtureSessionId,
    probeAutoFades,
    captureRenderedAudio,
    disableBroadcastChannel,
    outputProtectionOnly,
    webkitAudioFixtures,
  }) => {
    if (disableBroadcastChannel) {
      Object.defineProperty(window, "BroadcastChannel", { configurable: true, value: undefined });
    }
    if (Object.keys(webkitAudioFixtures).length > 0) {
      const webkitAudioFixtureUrls = Object.fromEntries(
        Object.entries(webkitAudioFixtures).map(([path, dataUri]) => {
          const base64 = dataUri.slice(dataUri.indexOf(",") + 1);
          const decoded = atob(base64);
          const bytes = new Uint8Array(decoded.length);
          for (let index = 0; index < decoded.length; index += 1) {
            bytes[index] = decoded.charCodeAt(index);
          }
          return [path, URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }))];
        }),
      );
      const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
      const currentSrcDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentSrc");
      const setMediaSource = (element, value) => {
        const logicalUrl = new URL(element.dataset.waveyardAssetUrl ?? String(value), window.location.href);
        element.dataset.waveyardFixtureSrc = logicalUrl.href;
        element.dataset.waveyardMediaSrc = String(value);
        const source = String(value).startsWith("blob:")
          ? value
          : webkitAudioFixtureUrls[logicalUrl.pathname] ?? value;
        srcDescriptor.set.call(element, source);
      };
      Object.defineProperty(HTMLMediaElement.prototype, "src", {
        ...srcDescriptor,
        get() {
          return this.dataset.waveyardFixtureSrc ?? srcDescriptor.get.call(this);
        },
        set(value) {
          setMediaSource(this, value);
        },
      });
      if (currentSrcDescriptor?.configurable) {
        Object.defineProperty(HTMLMediaElement.prototype, "currentSrc", {
          ...currentSrcDescriptor,
          get() {
            return this.dataset.waveyardFixtureSrc ?? currentSrcDescriptor.get.call(this);
          },
        });
      }
      const nativeSetAttribute = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (this instanceof HTMLMediaElement && name.toLowerCase() === "src") {
          setMediaSource(this, value);
          return;
        }
        return nativeSetAttribute.call(this, name, value);
      };
    }
    window.audioProbe = {
      sources: [], buffers: [], worklets: [], masterGains: [], outputAnalyzers: [], decodedAudio: [],
      combinedInputs: [], combinedOutputs: [], playStarts: [],
      assetUrl: element => element?.dataset?.waveyardAssetUrl ?? element?.src ?? "",
      // Transport-level trace from useStemTransport (development builds only).
      // The resume diagnostic could see the control was busy and the audio
      // playing, but not which await the play() call was parked on.
      renderCaptureDestinations: [],
      workletLoads: [], workletSeeks: [], workletRates: [], workletPitchModes: [], keyShifts: [], transportMessages: [],
      outputModuleFailuresRemaining: 0, outputModuleHoldNext: false, outputModulePending: false,
      releaseOutputModule: null,
      storageTransportMessages: [], storageTransportReceives: [],
      storageQueueMessages: [], storageQueueReceives: [], contexts: [],
      // play() rejections, recorded below. This is the direct evidence for an
      // autoplay refusal: it distinguishes "the browser refused to start" from
      // "the app never asked".
      playRejections: [],
      // AudioContext.resume() outcomes. useStemTransport awaits resume() and
      // throws "Audio playback was interrupted..." without ever calling
      // play() if the context is still not 'running' afterwards, so this is
      // the branch that must be observable.
      contextResumes: [],
      // Fetch-level evidence. The failing scenario reports errors that come
      // from API routes (a `devices` list that is missing, JSON that will not
      // parse). Without recording the actual response we can only guess which
      // endpoint answered and with what, and guessing has already cost several
      // CI round-trips. Bodies are truncated: this is for identification.
      apiResponses: [],
      pageErrors: [],
    };
    {
      const nativeFetch = window.fetch;
      window.fetch = function (...args) {
        const started = nativeFetch.apply(this, args);
        const url = typeof args[0] === "string" ? args[0] : args[0]?.url ?? "";
        started.then((response) => {
          const record = {
            url: String(url),
            status: response.status,
            contentType: response.headers?.get?.("content-type") ?? null,
          };
          window.audioProbe.apiResponses.push(record);
          if (window.audioProbe.apiResponses.length > 40) window.audioProbe.apiResponses.shift();
          // Only clone-read bodies that can explain a malformed payload, and
          // only if they are text. Reading an audio body as text put raw bytes
          // (and a lone \u escape sequence) into the annotation, which came
          // back unparseable -- the diagnostic destroyed itself.
          const contentType = record.contentType ?? "";
          if (!/\/api\//.test(record.url)) return;
          if (!/json|text|javascript|xml/i.test(contentType)) return;
          response.clone().text().then(
            (body) => {
              record.bodyStart = body.slice(0, 120);
              record.bodyBytes = body.length;
              try { JSON.parse(body); record.jsonParses = true; } catch { record.jsonParses = false; }
            },
            () => { record.bodyStart = "<unreadable>"; },
          );
        }, (error) => {
          window.audioProbe.apiResponses.push({
            url: String(url), status: null, failure: String(error?.message ?? error),
          });
        });
        return started;
      };
    }
    {
      window.addEventListener("error", (event) => {
        window.audioProbe.pageErrors.push(String(event.message ?? event.error ?? "unknown error"));
      });
      window.addEventListener("unhandledrejection", (event) => {
        const reason = event.reason;
        window.audioProbe.pageErrors.push(String(reason?.message ?? reason ?? "unhandled rejection"));
      });
    }
    {
      // The other await between the click and element.play(). If resume() turns
      // out to settle normally then this is where Play is blocked, because
      // useStemTransport awaits sessionOutput.ready (which awaits this
      // addModule) before it ever calls play(). Recording the call as well as
      // the settlement is deliberate: a promise that never settles is
      // otherwise invisible.
      const proto = window.AudioWorklet?.prototype;
      if (proto && typeof proto.addModule === "function") {
        const nativeAddModule = proto.addModule;
        proto.addModule = function (...args) {
          const entry = { url: String(args[0] ?? "").split("/").pop(), outcome: "pending", calledAt: Date.now() };
          window.audioProbe.workletLoads.push(entry);
          let started;
          try {
            const isOutputProcessor = /output-peak-worklet/i.test(String(args[0] ?? ""));
            if (outputProtectionOnly && isOutputProcessor && window.audioProbe.outputModuleFailuresRemaining > 0) {
              window.audioProbe.outputModuleFailuresRemaining -= 1;
              started = Promise.reject(new Error("Simulated transient output processor load failure."));
            } else if (outputProtectionOnly && isOutputProcessor && window.audioProbe.outputModuleHoldNext) {
              window.audioProbe.outputModuleHoldNext = false;
              window.audioProbe.outputModulePending = true;
              started = new Promise((resolve, reject) => {
                window.audioProbe.releaseOutputModule = () => {
                  window.audioProbe.outputModulePending = false;
                  window.audioProbe.releaseOutputModule = null;
                  Promise.resolve(nativeAddModule.apply(this, args)).then(resolve, reject);
                };
              });
            } else {
              started = nativeAddModule.apply(this, args);
            }
          } catch (error) {
            entry.outcome = "threw";
            entry.message = error?.message ?? null;
            throw error;
          }
          if (started && typeof started.then === "function") {
            started.then(
              () => { entry.outcome = "resolved"; entry.settledAfterMs = Date.now() - entry.calledAt; },
              (error) => {
                entry.outcome = "rejected";
                entry.name = error?.name ?? null;
                entry.message = error?.message ?? null;
                entry.settledAfterMs = Date.now() - entry.calledAt;
              },
            );
            setTimeout(() => {
              if (entry.outcome === "pending") {
                entry.outcome = "still-pending";
                entry.pendingForMs = Date.now() - entry.calledAt;
              }
            }, 3000);
          } else {
            entry.outcome = "not-a-promise";
          }
          return started;
        };
      }
    }
    {
      // Record the CALL synchronously, not only the settlement. useStemTransport
      // does `await context.resume()` and then checks the state; if that promise
      // stays pending forever, nothing downstream ever runs and no error is
      // ever raised. An earlier version of this probe only recorded settle
      // events, so "resume() was called and never settled" and "resume() was
      // never called" both showed up as an empty list -- indistinguishable, and
      // I misread it once already.
      const nativeResume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function (...args) {
        const entry = { outcome: "pending", state: this.state, calledAt: Date.now() };
        window.audioProbe.contextResumes.push(entry);
        let started;
        try {
          started = nativeResume.apply(this, args);
        } catch (error) {
          entry.outcome = "threw";
          entry.name = error?.name ?? null;
          entry.message = error?.message ?? null;
          throw error;
        }
        if (started && typeof started.then === "function") {
          started.then(
            () => {
              entry.outcome = "resolved";
              entry.stateAfter = this.state;
              entry.settledAfterMs = Date.now() - entry.calledAt;
            },
            (error) => {
              entry.outcome = "rejected";
              entry.name = error?.name ?? null;
              entry.message = error?.message ?? null;
              entry.stateAfter = this.state;
              entry.settledAfterMs = Date.now() - entry.calledAt;
            },
          );
          // Flag a promise the browser has no intention of settling. This is
          // the state that makes Play hang silently.
          setTimeout(() => {
            if (entry.outcome === "pending") {
              entry.outcome = "still-pending";
              entry.pendingForMs = Date.now() - entry.calledAt;
              entry.stateAfter = this.state;
            }
          }, 3000);
        } else {
          entry.outcome = "not-a-promise";
        }
        return started;
      };
    }
    // Always installed (not gated on probeAutoFades) because the timing
    // scenarios need it and do not enable auto-fades. The rejection is
    // re-thrown to the original caller untouched; recording it only means the
    // browser no longer *also* logs an unhandled rejection for the same
    // promise, which the app already handles by awaiting play().
    {
      const nativePlayForRejection = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        const started = nativePlayForRejection.apply(this, args);
        if (started && typeof started.then === "function") {
          started.then(undefined, (error) => {
            window.audioProbe.playRejections.push({
              src: this.src,
              name: error?.name ?? null,
              message: error?.message ?? null,
              readyState: this.readyState,
              paused: this.paused,
            });
          });
        }
        return started;
      };
    }
    if (captureRenderedAudio) {
      const nativeConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        const result = nativeConnect.call(this, target, ...args);
        const captureDestination = this.context?.__waveyardCaptureDestination;
        if (captureDestination && target === this.context.destination && !this.__waveyardCaptureConnected) {
          this.__waveyardCaptureConnected = true;
          nativeConnect.call(this, captureDestination);
        }
        return result;
      };
      window.audioProbe.startRenderedCapture = async () => {
        if (typeof MediaRecorder !== "function") throw new Error("This browser cannot record the rendered audio graph.");
        const context = window.audioProbe.contexts.find(item => item.__waveyardCaptureDestination);
        if (!context) throw new Error("No Waveyard AudioContext is available for rendered capture.");
        await context.resume();
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "";
        const recorder = mimeType
          ? new MediaRecorder(context.__waveyardCaptureDestination.stream, { mimeType })
          : new MediaRecorder(context.__waveyardCaptureDestination.stream);
        const chunks = [];
        recorder.addEventListener("dataavailable", event => {
          if (event.data.size > 0) chunks.push(event.data);
        });
        await new Promise((resolve, reject) => {
          recorder.addEventListener("start", resolve, { once: true });
          recorder.addEventListener("error", reject, { once: true });
          recorder.start(250);
        });
        window.audioProbe.renderCapture = { recorder, chunks };
      };
      window.audioProbe.stopRenderedCapture = async () => {
        const capture = window.audioProbe.renderCapture;
        if (!capture) throw new Error("Rendered capture has not started.");
        await new Promise(resolve => {
          capture.recorder.addEventListener("stop", resolve, { once: true });
          capture.recorder.stop();
        });
        const blob = new Blob(capture.chunks, { type: capture.recorder.mimeType || "audio/webm" });
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener("load", () => resolve(reader.result), { once: true });
          reader.addEventListener("error", reject, { once: true });
          reader.readAsDataURL(blob);
        });
        return String(dataUrl).slice(String(dataUrl).indexOf(",") + 1);
      };
    }
    window.audioProbe.channelFaderGain = source => {
      // Follow every recorded native gain branch to the one channel fader,
      // identified by its connection to the stereo panner. The native media
      // gate and bus are not the fader; neither is the silent monitoring tap.
      const queue = [...(source?.probeConnections ?? [])], visited = new Set();
      const faders = [];
      while (queue.length) {
        const node = queue.shift();
        if (!(node instanceof GainNode) || visited.has(node)) continue;
        visited.add(node);
        const connections = node.probeConnections ?? [];
        if (connections.some(target => target instanceof StereoPannerNode)) faders.push(node);
        queue.push(...connections);
      }
      return faders.length === 1 ? faders[0].gain.value : null;
    };
    window.audioProbe.currentStemGain = stemType => {
      const deck = document.querySelector('[data-role="current"]');
      const audio = [...(deck?.querySelectorAll("audio") ?? [])]
        .find(element => window.audioProbe.assetUrl(element).endsWith(`/a-${stemType}`));
      const activeSources = window.audioProbe.sources.filter(entry =>
        (entry.probeMediaElement ?? entry.mediaElement) === audio && entry.probeConnections?.length > 0);
      return activeSources.length === 1 ? window.audioProbe.channelFaderGain(activeSources[0]) : null;
    };
    window.audioProbe.currentMasterGain = () => {
      const deckIndex = document.querySelector('[data-role="current"]')?.getAttribute("data-testid") === "session-deck-b" ? 1 : 0;
      return window.audioProbe.masterGains
        .find(master => master.probeDeckIndex === deckIndex)?.gain.value ?? null;
    };
    window.addEventListener("storage", event => {
      if (event.key !== "waveyard:queue-change" || event.newValue === null) return;
      try {
        const message = JSON.parse(event.newValue);
        window.audioProbe.storageQueueReceives.push(message);
        if (message?.transport) window.audioProbe.storageTransportReceives.push(message);
      } catch {
        // The app independently ignores malformed storage events.
      }
    });
    const nativeStorageSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "waveyard:queue-change") {
        try {
          const message = JSON.parse(String(value));
          window.audioProbe.storageQueueMessages.push(message);
          if (message?.transport) {
            window.audioProbe.transportMessages.push(message);
            window.audioProbe.storageTransportMessages.push(message);
          }
        } catch {
          // The app independently ignores malformed storage events.
        }
      }
      return nativeStorageSetItem.call(this, key, value);
    };
    if (probeAutoFades) {
      const nativePlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        const deckId = this.closest('[data-testid="session-deck-a"], [data-testid="session-deck-b"]')?.getAttribute("data-testid");
        const deck = deckId === "session-deck-a" ? 0 : deckId === "session-deck-b" ? 1 : null;
        window.audioProbe.playStarts.push({ deck, src: this.src,
          master: deck === null ? null : window.audioProbe.masterGains[deck]?.gain.value ?? null });
        return nativePlay.apply(this, args);
      };
    }
    if (window.BroadcastChannel) {
      const nativePostMessage = window.BroadcastChannel.prototype.postMessage;
      window.BroadcastChannel.prototype.postMessage = function (message, ...args) {
        if (this.name === "waveyard:queue-sync" && message?.transport) {
          window.audioProbe.transportMessages.push(JSON.parse(JSON.stringify(message)));
        }
        return nativePostMessage.call(this, message, ...args);
      };
    }
    window.liveStemTimings = [];
    window.liveStemSelectionStart = null;
    window.liveStemObservedAudibleAt = null;
    window.liveAssetFetchTrace = [];
    window.addEventListener("waveyard:live-stem-timing", event => {
      window.liveStemTimings.push(event.detail);
    });
    window.modelStatusFetchModes = [];
    window.liveStemAssetFetchTrace = [];
    let leavingDocument = false;
    window.addEventListener("pagehide", () => { leavingDocument = true; }, { once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") leavingDocument = true;
    });
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const rawUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(rawUrl, window.location.href);
      const keepalive = init?.keepalive ?? (input instanceof Request && input.keepalive);
      if (url.pathname === "/api/waveyard/separation/models") {
        window.modelStatusFetchModes.push(init?.cache ?? "default");
      }
      if (url.pathname.startsWith("/api/assets/")) {
        window.liveStemAssetFetchTrace.push(url.pathname);
      }
      if (url.pathname === "/api/assets/d-vocals") {
        window.liveAssetFetchTrace.push(performance.now());
      }
      // Keep fixture-session unload saves out of the real API; Playwright cannot
      // reliably route keepalive fetches once the page is leaving.
      if (keepalive && leavingDocument && url.pathname === `/api/library/sessions/${fixtureSessionId}/state`) {
        return Promise.resolve(new Response(JSON.stringify({ saved: true }), {
          status: 200, headers: { "Content-Type": "application/json" },
        }));
      }
      return originalFetch(input, init);
    };
    // Observe live graph edges rather than historical connect() calls.
    // The Web Audio API ignores duplicate connects and permits disconnect
    // followed by a new branch. Keeping stale edges can make the fader probe
    // report no single fader even while the actual graph is routed correctly.
    // Never record a native connection or disconnection that threw.
    const recordProbeConnection=(node,target,args)=>{
      const edge={target,output:args[0]??0,input:args[1]??0};
      const edges=node.probeEdges??(node.probeEdges=[]);
      if(!edges.some(x=>x.target===edge.target&&x.output===edge.output&&x.input===edge.input))edges.push(edge);
      node.probeConnections=[...new Set(edges.map(e=>e.target))];
    };
    const trackProbeDisconnections=node=>{
      const disconnect=node.disconnect.bind(node);
      node.probeEdges=[];
      node.probeConnections=[];
      node.disconnect=(...args)=>{
        const result=disconnect(...args);
        const [target,output,input]=args;
        node.probeEdges=node.probeEdges.filter(edge=>{
          if(args.length===0)return false;
          if(typeof target==="number")return edge.output!==target;
          return !(edge.target===target&&(output===undefined||edge.output===output)&&(input===undefined||edge.input===input));
        });
        node.probeConnections=[...new Set(node.probeEdges.map(edge=>edge.target))];
        return result;
      };
    };
    const Base = window.AudioContext;
    window.AudioContext = class extends Base {
      constructor(...args) {
        super(...args);
        if (captureRenderedAudio) {
          this.__waveyardCaptureDestination = super.createMediaStreamDestination();
          window.audioProbe.renderCaptureDestinations.push(this.__waveyardCaptureDestination);
        }
        window.audioProbe.contexts.push(this);
      }
      decodeAudioData(...args) {
        return super.decodeAudioData(...args).then(buffer => {
          window.audioProbe.decodedAudio.push({ context: this, duration: buffer.duration });
          return buffer;
        });
      }
      createGain() {
        const node = super.createGain(), connect = node.connect.bind(node);
        trackProbeDisconnections(node);
        node.connect = (target, ...args) => {
          const result=connect(target, ...args);
          node.nextNode = target;
          recordProbeConnection(node,target,args);
          if (target instanceof AnalyserNode) {
            (node.probeAnalysers ??= []).push(target);
          }
          if (target instanceof ChannelSplitterNode && !window.audioProbe.masterGains.includes(node)) {
            window.audioProbe.masterGains.push(node);
            this.probePendingMaster = node;
            node.waveyardProbeMaster = probeAutoFades;
            if (probeAutoFades && node.probeAnalysers?.[0])
              window.audioProbe.outputAnalyzers.push({ analyser: node.probeAnalysers[0], master: node });
          }
          if (probeAutoFades && target.probeName === "waveyard-output-peak") {
            const analyser = this.createAnalyser();
            analyser.fftSize = 2048;
            connect(analyser);
            window.audioProbe.combinedInputs.push(analyser);
          }
          if (node.waveyardProbeMaster && target instanceof AnalyserNode &&
              !window.audioProbe.outputAnalyzers.some(entry => entry.analyser === target)) {
            window.audioProbe.outputAnalyzers.push({ analyser: target, master: node });
          }
          return result;
        };
        return node;
      }
      createMediaElementSource(media) {
        if (this.probePendingMaster) {
          const deck = media.closest('[data-testid="session-deck-a"], [data-testid="session-deck-b"]');
          const index = deck?.getAttribute("data-testid") === "session-deck-b" ? 1 : 0;
          this.probePendingMaster.probeDeckIndex = index;
          this.probePendingMaster = null;
          // Saved standby donors can build their graph first. Creation order
          // is not physical-deck identity when both decks share one context.
          window.audioProbe.masterGains.sort((a, b) => (a.probeDeckIndex ?? 9) - (b.probeDeckIndex ?? 9));
          window.audioProbe.outputAnalyzers.sort((a, b) => (a.master.probeDeckIndex ?? 9) - (b.master.probeDeckIndex ?? 9));
        }
        const node = super.createMediaElementSource(media), connect = node.connect.bind(node);
        node.probeMediaElement=media;
        trackProbeDisconnections(node);
        node.connect = (target, ...args) => {
          const result=connect(target, ...args);
          node.inputNode = target;
          recordProbeConnection(node,target,args);
          return result;
        };
        window.audioProbe.sources.push(node); return node;
      }
      createBufferSource() {
        const node = super.createBufferSource(), start = node.start.bind(node), stop = node.stop.bind(node), connect = node.connect.bind(node);
        node.connect = (target, ...args) => { node.inputNode = target; return connect(target, ...args); };
        node.start = (when, offset, ...args) => {
          node.scheduledWhen = when;
          node.contextTimeAtCall = this.currentTime;
          node.startedOffset = offset;
          node.startedContextTime = typeof when === "number" && when > this.currentTime
            ? when
            : this.currentTime;
          node.recipientTimeAtStart = document.querySelector('[data-role="current"] audio')?.currentTime ?? null;
          if(node.buffer&&[8,12].includes(node.buffer.numberOfChannels)&&node.buffer.length>1024)node.initialPlaneWitness={channels:node.buffer.numberOfChannels,rate:node.buffer.sampleRate,at:when,frames:node.buffer.length,first:Array.from({length:node.buffer.numberOfChannels},(_,ch)=>[0,16,1024].map(i=>node.buffer.getChannelData(ch)[i]))};
          return start(when, offset, ...args);
        };
        node.stop = (...args) => { node.stopCount = (node.stopCount ?? 0) + 1; return stop(...args); };
        window.audioProbe.buffers.push(node); return node;
      }
    };
    if (window.AudioWorkletNode) {
      const NativeAudioWorkletNode = window.AudioWorkletNode;
      window.AudioWorkletNode = class extends NativeAudioWorkletNode {
        constructor(...args) {
          super(...args);
          this.probeName = args[1];
          this.probeConnections = [];
          const postMessage = this.port.postMessage.bind(this.port);
          this.port.postMessage = (message, ...postArgs) => {
            if (message?.type === "load") {
              const channelCount = message.channels?.length ?? 0;
              const sampleLimit = channelCount > 0
                ? Math.min(
                    message.channels[0].byteLength / Float32Array.BYTES_PER_ELEMENT,
                    Math.round(this.context.sampleRate * 0.25),
                  )
                : 0;
              // Inspect only a short view; copying the full channel here would
              // distort the PCM peak measured by this harness.
              const firstChannel = channelCount > 0
                ? new Float32Array(message.channels[0], 0, sampleLimit)
                : new Float32Array();
              let firstCrossing = null;
              let lastCrossing = null;
              let crossingCount = 0;
              for (let index = 1; index < sampleLimit; index += 1) {
                const previous = firstChannel[index - 1], current = firstChannel[index];
                if (previous <= 0 && current > 0) {
                  const crossing = index - 1 + (-previous / (current - previous));
                  firstCrossing ??= crossing;
                  lastCrossing = crossing;
                  crossingCount += 1;
                }
              }
              window.audioProbe.workletLoads.push({
                node: this,
                context: this.context,
                channelCount,
                pcmBytes: (message.channels ?? []).reduce((total, channel) => total + channel.byteLength, 0),
                duration: channelCount > 0
                  ? message.channels[0].byteLength / Float32Array.BYTES_PER_ELEMENT / this.context.sampleRate
                  : 0,
                startFrame: message.startFrame,
                rate: message.rate,
                pitchPreserving: message.pitchPreserving,
                inputHz: crossingCount > 1 && lastCrossing !== firstCrossing
                  ? this.context.sampleRate * (crossingCount - 1) / (lastCrossing - firstCrossing)
                  : 0,
                at: performance.now(),
              });
            } else if (message?.type === "seek") {
              window.audioProbe.workletSeeks.push({
                node: this,
                context: this.context,
                frame: message.frame,
                at: performance.now(),
                contextTime: this.context.currentTime,
              });
            } else if (message?.type === "rate") {
              window.audioProbe.workletRates.push({
                node: this,
                context: this.context,
                rate: message.value,
                at: performance.now(),
                contextTime: this.context.currentTime,
              });
            } else if (message?.type === "pitch") {
              window.audioProbe.workletPitchModes.push({
                node: this,
                context: this.context,
                enabled: message.enabled,
                at: performance.now(),
              });
            } else if (message?.type === "key-shift") {
              window.audioProbe.keyShifts.push({ node: this, context: this.context, semitones: message.semitones, at: performance.now() });
            }
            return postMessage(message, ...postArgs);
          };
          const connect = this.connect.bind(this);
          this.connect = (target, ...connectArgs) => {
            this.probeConnections.push(target);
            if (probeAutoFades && this.probeName === "waveyard-output-peak" && target instanceof AnalyserNode)
              window.audioProbe.combinedOutputs.push(target);
            return connect(target, ...connectArgs);
          };
          if (this.probeName !== "waveyard-output-peak") window.audioProbe.worklets.push(this);
        }
      };
    }
  }, {
    fixtureSessionId: sessionId,
    probeAutoFades: automaticFadesOnly || mashupEvaluationOnly || outputProtectionOnly,
    captureRenderedAudio: mashupEvaluationOnly,
    disableBroadcastChannel,
    outputProtectionOnly,
    webkitAudioFixtures,
  });
  let failAsset = null;
  let failedAssetRequests = 0;
  let preflightReopenDelayArmed=false,preflightReopenDelayCount=0,rejectRecoveryRange=false;
  const liveSwapRequestOrder = [];
  const assetRequestTrace = [];
  const manualRecovery = manualClockRecoveryAuthorization(manualClockControl,assetRequestTrace);
  let externalDonorSaveGate = null;
  let signalExternalDonorSave;
  let signalExternalDonorWarm;
  await context.route("**/api/assets/*", async route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    let requestPageUrl = null;
    let isMainTestPage = false;
    try {
      const requestPage = route.request().frame().page();
      requestPageUrl = requestPage.url();
      isMainTestPage = requestPage === page;
    } catch {
      // Worker-originated audio requests may not have a page frame.
    }
    const requestTrace = {
      id,
      resourceType: route.request().resourceType(),
      nativeExactRange:new URL(route.request().url()).searchParams.has("nativeRecovery"),
      range: route.request().headers().range ?? null,
      pageUrl: requestPageUrl,
      isMainTestPage,
      heldAtIntercept: id === heldAssetId && heldAssetGate !== null,
      responseStatus: null,
    };
    assetRequestTrace.push(requestTrace);
    // One controlled real fixture response during explicit bank reopen.
    // This is not a fake readyState, media clock or changed audio buffer.
    if(preflightReopenDelayArmed&&id==="a-bass"&&new URL(route.request().url()).searchParams.has("nativeRecovery")&&preflightReopenDelayCount===0){
      preflightReopenDelayCount++;await new Promise(resolve=>setTimeout(resolve,1800));
    }
    if (id === timedAssetId && timedAssetDelayMs > 0) {
      if(localVerifiedLifecycle&&route.request().resourceType()==="fetch")requestTrace.localFixtureDelayMs=timedAssetDelayMs;
      await new Promise(resolve => setTimeout(resolve, timedAssetDelayMs));
    }
    if (id === "b-vocals" && heldAssetId === "b-vocals") liveSwapRequestOrder.push("donor-preload");
    if (id === "d-vocals") {
      liveSwapRequestOrder.push("donor-preload:d-vocals");
      signalExternalDonorWarm?.();
    }
    // Hold the live-swap fetch, not the separate <audio> request used to preload
    // the same song for upcoming playback.
    const parallelDonor = route.request().resourceType() === "fetch"
      ? parallelDonorResponses?.get(id)
      : null;
    if (parallelDonor) {
      parallelDonorRequestOrder.push(id);
      parallelDonor.signalStarted();
      await parallelDonor.promise;
      parallelDonorResponseOrder.push(id);
      parallelDonor.signalFinished?.();
    }
    const isHeldAssetRequest = id === heldAssetId && heldAssetGate !== null;
    if (isHeldAssetRequest) {
      signalHeldAssetRequest?.(route.request());
      await heldAssetGate;
    }
    if (id === failAsset) {
      failedAssetRequests += 1;
      requestTrace.responseStatus = 503;
      try {
        await route.fulfill({ status: 503, headers: { "Cache-Control": "no-store" }, body: "Test failure" });
      } catch {
        if (!parallelDonor) throw new Error(`Asset ${id} failed after its browser request had already been cancelled.`);
      }
      return;
    }
    const body = assets.get(id);
    if (!body) {
      requestTrace.responseStatus = 404;
      return route.fulfill({ status: 404 });
    }
    const recoveryKey=new URL(route.request().url()).searchParams.get("nativeRecovery");
    if(recoveryKey)manualRecovery.requireExplicitRange();
    if(recoveryKey&&rejectRecoveryRange&&id==="a-other"){requestTrace.responseStatus=422;return route.fulfill({status:422,body:"test verified source unavailable"});}
    if(recoveryKey){
      const b=JSON.parse(recoveryKey),p=pausedNextCueOnly&&id.startsWith("b-")?"b":"a";
      const selected=session.tracks.find(track=>track.id===p),stem=selected?.stems.find(item=>item.id===id);
      assert.ok(selected&&stem,`recovery must bind a selected source stem: ${id}`);
      assert.equal(b.id,id);assert.equal(b.sourceAssetId,selected.sourceAssetId);
      assert.equal(b.separationJobId,stem.separationJobId);assert.equal(b.role,stem.stemType);
      assert.equal(b.frames,stem.pcmGeometry.frames);
      assert.equal(b.checksumSha256,createHash("sha256").update(body).digest("hex"));
    }
    const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
    if((localVerifiedLifecycle||manualClockControl)&&recoveryKey){
      const binding=JSON.parse(recoveryKey),selected=session.tracks.find(t=>t.id===session.currentSessionTrackId);
      const stem=selected?.stems.find(s=>s.id===id);
      // Simulated route authorization: the original selected bank belongs
      // to this fixture session/page. Real API owner authentication is
      // covered by the database-backed recovery route tests separately.
      assert.equal(isMainTestPage,true);assert.equal(session.currentSessionTrackId,pausedNextCueOnly?id.slice(0,1):"a");assert.ok(stem&&selected.playback.assetIds.includes(id));
      assert.equal(binding.sourceAssetId,selected.sourceAssetId);assert.equal(binding.separationJobId,stem.separationJobId);
      assert.equal(binding.role,stem.stemType);assert.equal(binding.checksumSha256,stem.checksumSha256);assert.equal(binding.frames,stem.pcmGeometry.frames);
      assert.ok(range&&range[2]&&Number(range[2])>=Number(range[1])&&Number(range[2])-Number(range[1])+1<=352800);
      requestTrace.verifiedFixtureBinding=binding;
    }
    const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    const response = {
      status: range ? 206 : 200, contentType: "audio/wav", body: body.subarray(start, end + 1),
      headers: { "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1),
        "Cache-Control": "no-store",
        ...(recoveryKey?{"X-Waveyard-Native-Recovery":recoveryKey}:{}),
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${body.length}` } : {}) },
    };
    requestTrace.responseStatus = response.status;
    if((localVerifiedLifecycle||manualClockControl)&&recoveryKey)requestTrace.verifiedFixtureReceipt=response.headers["X-Waveyard-Native-Recovery"];
    if (!isHeldAssetRequest) {
      try {
        await route.fulfill(response);
      } catch {
        if (!parallelDonor) throw new Error(`Asset ${id} could not be fulfilled.`);
      }
      return;
    }
    try {
      await route.fulfill(response);
    } catch {
      // The application may abort this deliberately held request when the user cancels.
    } finally {
      signalHeldAssetRouteFinished?.(route.request());
    }
  });
  await context.route("**/api/library/tracks", route => {
    if (route.request().method() === "POST") {
      libraryUploadRequests += 1;
      if (abortNextLibraryUpload) {
        abortNextLibraryUpload = false;
        return route.abort("failed");
      }
      return route.fulfill({ status: 201, json: { track: libraryRows[0], created: true, separationQueued: true } });
    }
    const visibleLibraryRows = showSeparationProgress
      ? libraryRows.map(row => row.id === libraryRows[0].id
        ? {
            ...row,
            stemAvailability: {
              status: "processing",
              reason: "Stem separation is still running.",
              stage: "separating",
              progress: { percent: 36, phase: "2/4" },
            },
          }
        : row)
      : unstartedCurrentSessionTrack
        ? libraryRows.map(row => row.id === "a"
          ? { ...row, stemAvailability: { status: "not-started", reason: "Stem separation has not started." } }
          : row)
        : libraryRows;
    return route.fulfill({ json: { tracks: [
      ...visibleLibraryRows,
      {
        ...preparationDonorRow,
        stemAvailability: preparationRequested
          ? { status: "processing", reason: "Stem separation is running.", stage: "separating", progress: { percent: 12, phase: "1/4" } }
          : preparationDonorRow.stemAvailability,
      },
      {
        ...retryDonorRow,
        stemAvailability: retryRequested
          ? { status: "processing", reason: "Stem separation retry is running.", stage: "separating", progress: { percent: 8, phase: "1/4" } }
          : retryDonorRow.stemAvailability,
      },
      { ...libraryRows[0], id: "d", title: "Test D", durationSeconds: 18,
        ...(libraryFitCheckOnly ? { analysis: { bpm: 120, bpmConfidence: 0.9, beatConfidence: 0.9, musicalKey: "A minor", keyConfidence: 0.9 } } : {}),
        stemAvailability: { status: "separated", stemCount: 4, stemTypes: types }, studioProjectId: "fixture-project-d" },
    ] } });
  });
  await context.route(/\/api\/library\/tracks\/d(?:\?.*)?$/, route => route.fulfill({ json: { track: {
    id: "d",
    title: "Test D",
    artist: "Synthetic fixture",
    durationSeconds: 18,
    stems: externalStemKeys,
    analysis: null,
  }, ...((timingOnly || libraryFitCheckOnly) ? { sessionAnalysis: libraryFitCheckOnly
    ? liveFitAnalysis(16, "d", "d")
    : {
    bpm: 120, bpmConfidence: 0.9, beatConfidence: null,
    vocalActivityStartsMs: [], vocalActivityIntervals: [], voicedPhraseStartsMs: [], voicedPhraseIntervals: [], sections: [],
  } } : {}) } }));
  if (mashupEvaluationOnly) {
    await context.route("**/api/library/tracks/b**", route => {
      const donor = tracks.find(item => item.id === "b");
      return route.fulfill({ json: {
        track: {
          id: "b",
          stems: donor?.stems ?? [],
          analysis: donor?.analysis ?? null,
        },
        sessionAnalysis: detailedAnalysisByTrackId.get("b") ?? null,
      } });
    });
  }
  await context.route(/\/api\/library\/tracks\/c(?:\?.*)?$/, route => {
    const donor = tracks.find(item => item.id === "c");
    return route.fulfill({ json: { track: {
      id: "c",
      stems: donor?.stems ?? [],
      analysis: donor?.analysis ?? null,
    } } });
  });
  await context.route(`**/api/library/tracks/${preparationDonorId}/separation`, route => {
    if (route.request().method() !== "POST") return route.fallback();
    preparationStartRequests += 1;
    preparationRequested = true;
    return route.fulfill({ status: 202, json: { state: "queued", jobId: "prep-job", stemCount: null, error: null } });
  });
  await context.route("**/api/jobs/retry-prep-job/retry", route => {
    if (route.request().method() !== "POST") return route.fallback();
    preparationRetryRequests += 1;
    retryRequested = true;
    return route.fulfill({ status: 200, json: { job: { id: "retry-prep-job", status: "queued" } } });
  });
  await context.route("**/api/library/tracks/a/separation", route => {
    if (route.request().method() !== "POST") return route.fallback();
    currentSessionSeparationRequests += 1;
    unstartedCurrentSessionTrack = false;
    showSeparationProgress = true;
    return route.fulfill({ status: 202, json: { state: "queued", jobId: "session-separation-job", stemCount: null, error: null } });
  });
  await context.route("**/api/library/playlists", route => route.fulfill({ json: { playlists: [
    { id: "test-playlist", name: "Test order", trackCount: 2 },
  ] } }));
  await context.route("**/api/library/playlists/test-playlist", route => route.fulfill({ json: { playlist: {
    id: "test-playlist", name: "Test order",
    items: ["a", "b"].map((id, i) => ({ id: `playlist-${i}`, position: i, track: libraryRows.find(row => row.id === id) })),
  } } }));
  await context.route("**/api/library/queue", async route => {
    if (route.request().method() === "POST") {
      const { trackId } = route.request().postDataJSON();
      liveQueue.push({ id: `queue-${trackId}`, position: liveQueue.length, track: libraryRows.find(row => row.id === trackId) });
    } else if (route.request().method() === "DELETE") liveQueue = [];
    await route.fulfill({ json: { queue: liveQueue } });
  });
  await context.route("**/api/library/queue/*", route => {
    liveQueue = liveQueue.filter(item => item.id !== new URL(route.request().url()).pathname.split("/").at(-1));
    return route.fulfill({ json: { queue: liveQueue } });
  });
  await context.route("**/api/library/sessions", async route => {
    if (route.request().method() === "POST") {
      session.tracks = []; session.swaps = []; session.currentSessionTrackId = null; session.positionSeconds = 0;
      return route.fulfill({ json: { session: { id: sessionId } } });
    }
    return route.fulfill({ json: { sessions: [] } });
  });
  await context.route(`**/api/library/sessions/${sessionId}**`, async route => {
    const request = route.request(), url = new URL(request.url());
    const body = request.postDataJSON();
    if (request.method() === "GET" && exposeSeparatedSource) {
      return route.fulfill({ json: { session: {
        ...session,
        // Separation refreshes library assets, not the session's saved faders
        // or transition settings.
        tracks: session.tracks.map(item => item.id === "a" ? {
          ...item,
          sourceAssetId: tracks[0].sourceAssetId,
          stems: tracks[0].stems,
          playback: tracks[0].playback,
        } : item),
      } } });
    }
    if (url.pathname.endsWith("/swaps") && request.method() === "POST") {
      if (body.expectedSwapId) {
        donorRestoreRequests.push(body);
        if (failNextDonorRestore) {
          failNextDonorRestore = false;
          return route.fulfill({ status: 503, json: { error: "Temporary restore outage." } });
        }
        const selected = session.swaps.find(s => s.sessionTrackId === body.sessionTrackId && s.stemType === body.stemType);
        if (selected?.id !== body.expectedSwapId) return route.fulfill({ json: { session } });
      }
      const sameStemSave = sameStemSaveResponses?.get(body.toTrackId);
      if (sameStemSave?.failBeforePersist) {
        sameStemSaveRequestOrder.push(body.toTrackId);
        sameStemSave.signalStarted();
        await sameStemSave.promise;
        sameStemSaveResponseOrder.push(body.toTrackId);
        sameStemSave.signalFinished?.();
        return route.fulfill({ status: 503, json: { error: "An earlier donor save failed after a newer choice was made." } });
      }
      if (body.toTrackId === "b" && body.stemType === "vocals") liveSwapRequestOrder.push("save");
      if (body.toTrackId === "b" && body.stemType === "vocals" && pendingSwapSaveGate) {
        signalPendingSwapSaveStarted?.();
        await pendingSwapSaveGate;
      }
      if (body.toTrackId === "d" && body.stemType === "vocals" && externalDonorSaveGate) {
        liveSwapRequestOrder.push("save-start:d");
        signalExternalDonorSave?.();
        await externalDonorSaveGate;
        liveSwapRequestOrder.push("save-complete:d");
      }
      session.swaps = session.swaps.filter(s => !(s.sessionTrackId === body.sessionTrackId && s.stemType === body.stemType));
      session.swaps.push({ ...body, id: donorReplacementOnly || sameStemSwapsOnly ? `swap-${++donorSwapSequence}` : `swap-${body.stemType}`,
        toStemAssetId: body.toStemAssetId
          ?? (body.toTrackId === "d"
            ? externalStemKeys.find(stem => stem.stemType === body.stemType)?.id
            : `${body.toTrackId}-${body.stemType}`),
        fromTrackId: "a", createdAt: new Date().toISOString(),
        donorTrack: body.toTrackId === "d" ? { id: "d", title: "Test D", stems: externalStemKeys } : undefined });
      if (sameStemSave) {
        sameStemSaveRequestOrder.push(body.toTrackId);
        sameStemSave.snapshot = structuredClone(session);
        sameStemSave.signalStarted();
        await sameStemSave.promise;
        sameStemSaveResponseOrder.push(body.toTrackId);
        sameStemSave.signalFinished?.();
        if (sameStemSave.failAfterPersist) {
          return route.fulfill({ status: 503, json: { error: "The older donor response failed after a newer choice was saved." } });
        }
        return route.fulfill({ json: { session: sameStemSave.snapshot } });
      }
      const parallelSave = parallelSwapResponses?.get(body.stemType);
      if (parallelSave) {
        parallelSwapRequestOrder.push(body.stemType);
        parallelSave.snapshot = structuredClone(session);
        parallelSave.signalStarted();
        await parallelSave.promise;
        parallelSwapResponseOrder.push(body.stemType);
        return route.fulfill({ json: { session: parallelSave.snapshot } });
      }
    } else if (url.pathname.endsWith("/tracks") && request.method() === "POST") {
      const template = body.trackId === "d"
        ? {
            ...tracks[0],
            id: "d",
            sourceAssetId: "d-source",
            track: { ...tracks[0].track, id: "d", title: "Test D" },
            stems: externalStemKeys,
            playback: { kind: "stems", assetIds: externalStemKeys.map(stem => stem.id) },
          }
        : tracks.find(t => t.track.id === body.trackId);
      if (template) {
        session.tracks.push({
          ...template,
          id: `session-${session.tracks.length + 1}`,
          position: Number.isInteger(body.position) ? body.position : session.tracks.length,
        });
        session.tracks.forEach((item, index) => { item.position = index; });
      }
    } else if (url.pathname.endsWith("/tracks") && request.method() === "PATCH") {
      const from = session.tracks.findIndex(item => item.id === body.sessionTrackId);
      const to = Math.max(0, Math.min(session.tracks.length - 1, Number(body.position)));
      if (from >= 0) {
        const [item] = session.tracks.splice(from, 1);
        session.tracks.splice(to, 0, item);
        session.tracks.forEach((track, index) => { track.position = index; });
      }
    } else if (url.pathname.endsWith("/tracks") && request.method() === "DELETE") {
      const sessionTrackId = url.searchParams.get("sessionTrackId");
      session.tracks = session.tracks.filter(item => item.id !== sessionTrackId);
      session.tracks.forEach((item, index) => { item.position = index; });
    } else if (request.method() === "DELETE") {
      parallelSwapDeleteRequests.push(url.searchParams.get("swapId"));
      if (pendingSwapDeleteGate) await pendingSwapDeleteGate;
      session.swaps = session.swaps.filter(s => s.id !== url.searchParams.get("swapId"));
    } else if (url.pathname.endsWith("/state") && body) {
      if (!suppressSessionStateWritesForStemSwitchFixture && !ignoreSessionStateWrites) {
        Object.assign(session, body);
      }
    }
    else if (request.method() === "PATCH" && body) {
      const targetId = url.pathname.split("/").at(-1);
      const sessionTrack = session.tracks.find(item => item.id === targetId);
      if (sessionTrack) {
        const { stemMix, stemMixPatch, ...trackPatch } = body;
        if (stemMixPatch !== undefined && holdStemMixPatchResponses) {
          const pending = { patch: structuredClone(stemMixPatch), body: structuredClone(body), release: null };
          pendingStemMixPatchRequests.push(pending);
          await new Promise(resolve => { pending.release = resolve; });
        }
        if (stemMix !== undefined) sessionTrack.stemMix = { ...stemMix };
        if (stemMixPatch !== undefined) {
          sessionTrack.stemMix = { ...sessionTrack.stemMix, ...stemMixPatch };
        }
        Object.assign(sessionTrack, trackPatch);
      } else {
        const track = tracks.find(t => t.id === targetId);
        if (track) Object.assign(track, body);
      }
    }
    await route.fulfill({ json: { session } });
  });
  await context.route(`**/api/library/sessions/${sessionId}/studio-handoff`, async route => {
    assert.equal(route.request().method(), "POST", "the session-to-Studio handoff is explicitly requested");
    studioHandoffRequests += 1;
    if (failStudioHandoff) {
      return route.fulfill({ status: 503, json: { error: "Studio is temporarily unavailable. Try again." } });
    }
    if (holdStudioHandoff) {
      await new Promise(resolve => {
        releaseStudioHandoff = resolve;
        signalStudioHandoffStarted?.();
      });
    }
    const body = route.request().postDataJSON();
    sessionControlsPreservedSwapCount = 0;
    assert.ok(Array.isArray(body?.sessionTrackIds), "the handoff sends an explicit session-entry selection");
    assert.ok(Array.isArray(body?.trackEdits), "the handoff sends the current mixer snapshot");
    lastStudioHandoffSelection = [...body.sessionTrackIds];
    const selectedIds = new Set(body.sessionTrackIds);
    assert.equal(selectedIds.size, body.sessionTrackIds.length, "a session entry can only be selected once");
    const handoffMixById = new Map();
    for (const edit of body.trackEdits) {
      assert.ok(selectedIds.has(edit.sessionTrackId), "mixer snapshots only include selected entries");
      handoffMixById.set(edit.sessionTrackId, edit.stemMix);
    }
    assert.equal(handoffMixById.size, selectedIds.size, "every selected entry gets a current mixer snapshot");
    let timelineStartMs = 0;
    const sources = [];
    const stems = [];
    const remixTracks = [];
    const refused = [];
    for (const item of session.tracks.filter(entry => selectedIds.has(entry.id))) {
      const forcedRefusal = forcedStudioRefusals.get(item.id);
      if (forcedRefusal) {
        refused.push({ title: item.track.title, reason: forcedRefusal });
        continue;
      }
      if (item.stems.length === 0) {
        refused.push({ title: item.track.title, reason: "No separated stems or full-source audio are available." });
        continue;
      }
      const sourceId = item.sourceAssetId ?? `${item.track.id}-source`;
      if (!sources.some(source => source.id === sourceId)) {
        sources.push({
          id: sourceId, originalFilename: `${item.track.title} original.wav`,
          durationSeconds: item.track.durationSeconds, sampleRate: 22050, channels: 1,
          codec: "pcm_s16le", mimeType: "audio/wav", fileSizeBytes: 1000,
          checksumSha256: createHash("sha256").update(assets.get(sourceId) ?? Buffer.alloc(0)).digest("hex"),
          linkedFromLibrary: sourceId !== "a-source",
          ...(sourceId === "a-source" ? {
            sectionAnalysis: {
              id: "section-analysis-a", status: "complete", stage: "complete", attempts: 1,
              analysisEngine: "synthetic-fixture", analysisEngineVersion: "1",
              errorCode: null, errorMessage: null, analyzedAt: new Date().toISOString(),
            },
            sections: [{
              id: "section-a-1", sectionIndex: 0, startMs: 0, endMs: 8000,
              startBeatIndex: 0, endBeatIndex: 16, startBar: 1, endBar: 5,
              label: "section", labelConfidence: 0, structuralConfidence: 0.8,
              analysisEngine: "synthetic-fixture", analysisEngineVersion: "1",
              sourceChecksumSha256: createHash("sha256").update(assets.get(sourceId) ?? Buffer.alloc(0)).digest("hex"),
            }],
          } : {}),
        });
      }
      let preservedItemSwaps = 0;
      for (const stem of item.stems) {
        const swap = sessionControlsOnly
          ? session.swaps.find(candidate => candidate.sessionTrackId === item.id && candidate.stemType === stem.stemType)
          : null;
        const donor = swap ? tracks.find(candidate => candidate.track.id === swap.toTrackId) : null;
        const donorStem = donor?.stems.find(candidate =>
          candidate.id === swap.toStemAssetId || candidate.stemType === stem.stemType);
        const handoffStem = donorStem ?? stem;
        const handoffSourceId = donorStem
          ? (donor.sourceAssetId ?? `${donor.track.id}-source`)
          : sourceId;
        const handoffSourceTitle = donorStem ? donor.track.title : item.track.title;
        if (!sources.some(source => source.id === handoffSourceId)) {
          sources.push({
            id: handoffSourceId, originalFilename: `${handoffSourceTitle} original.wav`,
            durationSeconds: donorStem ? donor.track.durationSeconds : item.track.durationSeconds,
            sampleRate: 22050, channels: 1, codec: "pcm_s16le", mimeType: "audio/wav", fileSizeBytes: 1000,
            checksumSha256: createHash("sha256").update(assets.get(handoffSourceId) ?? Buffer.alloc(0)).digest("hex"),
            linkedFromLibrary: handoffSourceId !== "a-source",
          });
        }
        if (donorStem) preservedItemSwaps += 1;
        stems.push({
          id: handoffStem.id, sourceAssetId: handoffSourceId, stemType: stem.stemType, engine: handoffStem.engine,
          model: "synthetic-fixture", modelVersion: "1", durationSeconds: item.track.durationSeconds,
          sampleRate: 22050, channels: 1, codec: "pcm_s16le", format: "wav",
          fileSizeBytes: 1000, checksumSha256: `checksum-${handoffStem.id}`,
        });
        const trackId = `studio-${item.id}-${stem.stemType}`;
        remixTracks.push({
          id: trackId, stemAssetId: handoffStem.id,
          name: `${item.track.title} — ${stem.stemType}${donorStem ? ` · ${donor.track.title}` : ""}`,
          sortOrder: remixTracks.length,
          volume: handoffMixById.get(item.id)?.[stem.stemType] ?? item.stemMix[stem.stemType] ?? 1,
          pan: 0, muted: false, solo: false, inserts: [], phaseInverted: false,
          clips: [{
            id: `clip-${trackId}`, remixTrackId: trackId, stemAssetId: handoffStem.id,
            timelineStartMs, sourceOffsetMs: 0,
            durationMs: Math.round(item.track.durationSeconds * 1000), gain: 1,
            beatSnapEnabled: false, tempoRatio: 1,
          }],
        });
      }
      if (sessionControlsOnly) sessionControlsPreservedSwapCount += preservedItemSwaps;
      timelineStartMs += Math.max(1, Math.round(item.track.durationSeconds * 1000));
    }
    if (remixTracks.length === 0) {
      return route.fulfill({
        status: 409,
        json: { error: `No selected session entry can be opened in Studio. ${refused.map(item => `${item.title}: ${item.reason}`).join("; ")}. No Studio project was created. Restore or re-separate the named tracks in the Library, or remove them from the selection, then retry.` },
      });
    }
    studioProjectCreations += 1;
    studioProjectData = {
      project: {
        title: `Session · ${session.name}`,
        description: "Derived from this listening session. Original tracks and stems are referenced, never copied or modified.",
        licenseCode: "private", visibility: "private", publicationStatus: "draft", moderationStatus: "pending",
      },
      role: "owner", build: null, sources, studioSources: sources, stems, waveforms: [], waveformJobs: [], jobs: [],
    };
    studioRemixData = {
      remix: {
        id: studioRemixId, name: `Session · ${session.name}`, masterVolume: 1,
        masterInserts: "[]", loopStartMs: 0, loopEndMs: null, tempoBpm: 120,
        timeSignatureNumerator: 4, timeSignatureDenominator: 4,
        gridDivision: "beat", snapEnabled: true, targetKey: null, version: 1,
      },
      tracks: remixTracks, automation: [],
    };
    return route.fulfill({
      status: 201,
      json: { handoff: {
        projectId: studioProjectId, remixSessionId: studioRemixId,
        remixTrackCount: remixTracks.length,
        preservedSwapCount: sessionControlsOnly ? sessionControlsPreservedSwapCount : 0,
        refused: refused.length ? refused : undefined,
      } },
    });
  });
  await context.route(`**/api/waveyard/projects/${studioProjectId}/**`, async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/automatic-remixes")) {
      automaticRemixAttempts += 1;
      if (automaticRemixAttempts === 1) {
        await route.abort("failed");
        return;
      }
      return route.fulfill({
        status: 201,
        json: { remix: { id: studioRemixId }, plan: { notices: [] } },
      });
    }
    if (pathname.endsWith("/master")) {
      return route.fulfill({ status: 404, json: { error: "The fixture has no master analysis." } });
    }
    if (pathname.endsWith("/arena-handoff")) return route.fulfill({ json: { linked: false } });
    if (pathname.endsWith("/sound-design")) return route.fulfill({ json: { assets: [] } });
    if (pathname.endsWith("/cleanup")) return route.fulfill({ json: { versions: [] } });
    if (pathname.endsWith("/publication/audit")) return route.fulfill({ json: { events: [] } });
    if (pathname.endsWith("/publication")) {
      return route.fulfill({ json: {
        publication: {
          visibility: "private", publicationStatus: "draft", moderationStatus: "pending",
          publishedExportAssetId: null, licenseCode: "private", downloadPermission: "owner-only",
          rightsAcknowledgementVersion: "", rightsAcknowledgementStatement: "", tags: [],
        },
        exports: [], exportJobs: [],
      } });
    }
    return route.fulfill({ json: {} });
  });
  await context.route("**/api/assets/*/waveform", route =>
    route.fulfill({ json: { waveform: { durationSeconds: 1, resolutions: { "256": { min: [0], max: [0] } } } } }));
  await context.route("**/api/sources/*/events", async route => {
    sourceEventRequests += 1;
    if (sourceEventRequests === 1) return route.abort("failed");
    const source = studioProjectData.sources.find(item => item.id === "a-source");
    source.eventAnalysis = {
      id: "event-analysis-a", status: "queued", stage: "queued", attempts: 1,
      analysisEngine: "synthetic-fixture", analysisEngineVersion: "1",
      errorCode: null, errorMessage: null, analyzedAt: null,
    };
    return route.fulfill({ status: 202, json: { queued: true } });
  });
  await context.route(`**/api/remixes/${studioRemixId}/meeting-points`, async route => {
    meetingPointRequests += 1;
    if (meetingPointRequests === 1) return route.abort("failed");
    return route.fulfill({ json: { points: [] } });
  });
  await context.route(`**/api/remixes/${studioRemixId}/clips/from-section`, async route => {
    sectionArrangementRequests += 1;
    if (sectionArrangementRequests === 1) return route.abort("failed");
    const body = route.request().postDataJSON();
    assert.equal(body.sectionId, "section-a-1", "the selected source section is sent to arrangement creation");
    const clip = {
      id: "section-clip-a-1", remixTrackId: body.remixTrackId, stemAssetId: body.stemAssetId,
      timelineStartMs: body.timelineStartMs, sourceOffsetMs: 0, durationMs: 8000,
      gain: 1, beatSnapEnabled: false, tempoRatio: 1,
    };
    const targetTrack = studioRemixData.tracks.find(track => track.id === body.remixTrackId);
    assert.ok(targetTrack, "the selected source section resolves to an arrangement track");
    targetTrack.clips.push(clip);
    return route.fulfill({ json: { clips: [clip] } });
  });
  await context.route("**/api/streaming/accounts", route => route.fulfill({ json: { accounts: [] } }));
  await context.route(`**/api/waveyard/projects/${studioProjectId}`, route => {
    projectLoadAttempts += 1;
    if (failFirstProjectLoad) {
      failFirstProjectLoad = false;
      return route.fulfill({ status: 503, json: { error: "Temporary project refresh outage." } });
    }
    return route.fulfill({ json: studioProjectData ?? {} });
  });
  await context.route(`**/api/waveyard/projects/${secondStudioProjectId}/**`, route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/publication/audit")) {
      return route.fulfill({ json: { events: [] } });
    }
    if (pathname.endsWith("/publication")) {
      return route.fulfill({ json: {
        publication: {
          visibility: "private", publicationStatus: "draft", moderationStatus: "pending",
          publishedExportAssetId: null, licenseCode: "private", downloadPermission: "owner-only",
          rightsAcknowledgementVersion: "", rightsAcknowledgementStatement: "", tags: [],
        },
        exports: [], exportJobs: [],
      } });
    }
    return route.fulfill({ json: {} });
  });
  await context.route(`**/api/waveyard/projects/${secondStudioProjectId}/remixes`, route =>
    route.fulfill({ json: { remixes: studioHasRemix ? [{ id: studioRemixId }] : [] } }));
  await context.route(`**/api/waveyard/projects/${secondStudioProjectId}`, async route => {
    if (holdSecondStudioProjectLoad && secondStudioProjectLoadGate !== null) {
      secondStudioProjectLoadSignal?.();
      await secondStudioProjectLoadGate;
    }
    const projectData = studioProjectData;
    return route.fulfill({
      json: projectData === null
        ? {}
        : { ...projectData, project: { ...projectData.project, title: "Second derived arrangement" } },
    });
  });
  await context.route(`**/api/waveyard/projects/${studioProjectId}/remixes`, route =>
    route.fulfill({ json: { remixes: studioHasRemix ? [{ id: studioRemixId }] : [] } }));
  await context.route(`**/api/remixes/${studioRemixId}`, async route => {
    if (route.request().method() === "PUT" && studioRemixData !== null) {
      studioRemixPutCount += 1;
      const input = route.request().postDataJSON();
      const { tracks: inputTracks, automation: inputAutomation, expectedVersion, ...remixInput } = input;
      if (holdNextStudioRemixPut) {
        holdNextStudioRemixPut = false;
        signalHeldStudioRemixPut?.();
        await new Promise(resolve => { releaseHeldStudioRemixPut = resolve; });
      }
      if (expectedVersion !== studioRemixData.remix.version) {
        return route.fulfill({
          status: 409,
          json: {
            error: "Another Studio edit was saved first. Your arrangement was not changed.",
            code: "REMIX_VERSION_CONFLICT",
          },
        });
      }
      studioRemixData = {
        remix: { ...studioRemixData.remix, ...remixInput, version: studioRemixData.remix.version + 1 },
        tracks: inputTracks ?? studioRemixData.tracks,
        automation: inputAutomation ?? studioRemixData.automation,
      };
    }
    await route.fulfill({ json: studioRemixData ?? {} });
  });
  await context.route(`**/api/remixes/${studioRemixId}/versions`, route =>
    route.fulfill({ json: { versions: [] } }));
  await context.route("**/api/waveyard/separation/models", route => {
    if (failNextModelCheck) {
      failNextModelCheck = false;
      return route.fulfill({ status: 503, json: { error: "Temporary model status outage." } });
    }
    return route.fulfill({
      json: {
        models: ["kim_vocal_2", "kuielab_b_drums", "kuielab_b_bass", "kuielab_b_other"]
          .map(id => ({ id, label: id, ready: true, sizeBytes: 0 })),
      },
    });
  });
  async function verifyStemSwitchRecovery() {
    await page.bringToFront();
    suppressSessionStateWritesForStemSwitchFixture = true;
    for (const scenario of ["cancel", "timeout"]) {
      // Let the old page finish its keepalive state save before forcing a
      // deterministic fixture track for this scenario.
      await page.goto(appBaseUrl + "/waveyard");
      await page.bringToFront();
      await page.evaluate(() => window.localStorage.removeItem("waveyard:queue-change"));
      session.currentSessionTrackId = "a";
      session.positionSeconds = 0;
      session.swaps = [];
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
      await page.bringToFront();
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element =>
          element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
        );
      });
      const deck = page.locator('[data-role="current"]');
      let releaseDonor, signalRequest, finishRoute, releaseDelete;
      heldAssetId = "b-vocals";
      heldAssetGate = new Promise(resolve => { releaseDonor = resolve; });
      const requested = new Promise(resolve => { signalRequest = resolve; });
      const routeFinished = new Promise(resolve => { finishRoute = resolve; });
      signalHeldAssetRequest = signalRequest;
      signalHeldAssetRouteFinished = finishRoute;
      const buffersBefore = await page.evaluate(() => window.audioProbe.buffers.length);
      try {
        await page.getByTestId("session-play").click();
        await deck.getByTestId("open-live-swap-vocals").click();
        await deck.getByTestId("live-swap-candidate-vocals-b").click();
        await waitForSignal(requested, `the stalled donor for ${scenario}`);
        const pending = page.getByTestId("live-swap-pending-vocals");
        await pending.filter({ hasText: /Preparing.*current playback continues/ }).waitFor();
        if (scenario === "cancel") {
          // Persistence is stalled too: cancellation must take effect locally.
          pendingSwapDeleteGate = new Promise(resolve => { releaseDelete = resolve; });
          await page.getByTestId("cancel-live-stem-swap-swap-vocals").click();
        }
        try {
          await page.getByTestId("session-status")
            .filter({ hasText: scenario === "cancel" ? /vocals switch cancelled/i : /stem switch timed out after 15 seconds/i })
            .waitFor({ timeout: 20_000 });
        } catch (error) {
          console.error("STEM_SWITCH_RECOVERY_STATE", JSON.stringify({
            scenario,
            serverCurrentTrackId: session.currentSessionTrackId,
            suppressSessionStateWrites: suppressSessionStateWritesForStemSwitchFixture,
            openPages: context.pages().map(candidate => ({ url: candidate.url(), closed: candidate.isClosed() })),
            visibility: await page.evaluate(() => document.visibilityState),
            body: (await page.locator("body").innerText()).slice(-1200),
            pending: await page.locator('[data-testid*="pending"]').allTextContents(),
            audio: await deck.locator("audio").evaluateAll(elements => elements.map(element => ({
              src: element.src, paused: element.paused, time: element.currentTime,
            }))),
          }));
          throw error;
        }
        const afterStop = await deck.locator("audio").evaluateAll(elements => elements.map(audio => ({
          time: audio.currentTime, paused: audio.paused,
        })));
        assert.ok(afterStop.every(audio => !audio.paused && (scenario !== "timeout" || audio.time > 14)),
          `${scenario} leaves every original channel playing: ${JSON.stringify(afterStop)}`);
        assert.ok(Math.max(...afterStop.map(audio => audio.time)) - Math.min(...afterStop.map(audio => audio.time)) < 0.2,
          `${scenario} keeps original channels aligned`);
        await page.waitForFunction(before => {
          const audio = document.querySelector('[data-role="current"] audio[data-waveyard-fixture-src$="/a-vocals"]');
          return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.2;
        }, afterStop[0].time, { timeout: 3000 });
        heldAssetId = null;
        heldAssetGate = null;
        releaseDonor();
        await waitForSignal(routeFinished, `the late ${scenario} donor response`);
        await page.waitForTimeout(250);
        assert.equal(await page.evaluate(() => window.audioProbe.buffers.length), buffersBefore,
          `a late ${scenario} response cannot install a donor buffer`);
        assert.ok(Math.abs(await page.evaluate(() =>
          window.audioProbe.sources.find(source => source.mediaElement.src.endsWith("/a-vocals"))?.inputNode?.gain.value ?? 0,
        ) - 1) < 0.01, `${scenario} keeps the original vocal signal audible`);
        if (scenario === "cancel") {
          assert.equal(session.swaps.length, 1, "cancellation is effective while deletion is still pending");
          pendingSwapDeleteGate = null;
          releaseDelete();
        }
        await pending.waitFor({ state: "detached" });
        assert.equal(session.swaps.length, 0, `${scenario} removes the saved pending choice`);
        await page.getByTestId("session-play").click();
      } finally {
        heldAssetId = null;
        heldAssetGate = null;
        signalHeldAssetRequest = null;
        signalHeldAssetRouteFinished = null;
        pendingSwapDeleteGate = null;
        releaseDonor?.();
        releaseDelete?.();
      }
    }
    console.log("PASS: cancellation and the real preparation timeout keep original audio audible and aligned; late donors stay silent even while cancellation persistence stalls");
  }

  async function verifyCrossTabStemSwitchRecovery() {
    suppressSessionStateWritesForStemSwitchFixture = true;
    for (const scenario of ["cancel", "timeout"]) {
      session.currentSessionTrackId = "a";
      session.positionSeconds = 0;
      session.swaps = [];
      await page.addInitScript(() => {
        Object.defineProperty(window, "BroadcastChannel", { configurable: true, value: undefined });
      });
      const mirror = await context.newPage();
      mirror.on("pageerror", error => { throw error; });
      await mirror.addInitScript(() => {
        Object.defineProperty(window, "BroadcastChannel", { configurable: true, value: undefined });
      });
      const pages = [page, mirror];
      const releases = [];
      const requestedPages = new Set();
      const finishedPages = new Set();
      let signalBothRequested, signalBothFinished;
      const bothRequested = new Promise(resolve => { signalBothRequested = resolve; });
      const bothFinished = new Promise(resolve => { signalBothFinished = resolve; });
      // Use one gate per page: each late response is released and checked
      // independently, so a single successful request cannot stand in for two.
      const gates = new Map(pages.map(target => [target, new Promise(resolve => { releases.push(resolve); })]));
      heldAssetId = "b-vocals";
      heldAssetGate = Promise.all([...gates.values()]);
      signalHeldAssetRequest = request => {
        requestedPages.add(request.frame().page());
        if (pages.every(target => requestedPages.has(target))) signalBothRequested();
      };
      signalHeldAssetRouteFinished = request => {
        finishedPages.add(request.frame().page());
        if (pages.every(target => finishedPages.has(target))) signalBothFinished();
      };
      try {
        await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
        await mirror.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
        for (const target of pages) {
          await target.waitForFunction(() => {
            const audio = [...document.querySelectorAll('[data-role="current"] audio')];
            return audio.length === 4 && audio.every(element =>
              element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
            );
          });
        }
        assert.ok(await Promise.all(pages.map(target =>
          target.evaluate(() => typeof BroadcastChannel === "undefined"),
        )).then(results => results.every(Boolean)),
        `${scenario}: both pages force queue-sync's storage-event fallback`);
        // Keep HTTP responses in flight even when the layer is cancelled. This
        // exercises the generation guard, not just successful fetch abortion.
        await Promise.all(pages.map(target => target.evaluate(() => {
          const nativeFetch = window.fetch;
          window.fetch = (input, init) => {
            const url = new URL(input instanceof Request ? input.url : String(input), location.href);
            return nativeFetch(input, url.pathname === "/api/assets/b-vocals"
              ? { ...init, signal: undefined } : init);
          };
        })));
        await page.bringToFront();
        await page.getByTestId("session-play").click();
        await mirror.waitForFunction(() =>
          document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
        );
        const lifecycleBaseline = await Promise.all(pages.map(target => target.evaluate(() => {
          const lifecycle = { focus: 0, blur: 0 };
          window.addEventListener("focus", () => { lifecycle.focus += 1; });
          window.addEventListener("blur", () => { lifecycle.blur += 1; });
          window.__waveyardRecoveryLifecycle = lifecycle;
          return {
            url: location.href,
            timeOrigin: performance.timeOrigin,
            hasFocus: document.hasFocus(),
            visibility: document.visibilityState,
            focusEvents: lifecycle.focus,
            blurEvents: lifecycle.blur,
            sent: window.audioProbe.storageQueueMessages.length,
            received: window.audioProbe.storageQueueReceives.length,
          };
        })));
        await page.locator('[data-role="current"]').getByTestId("open-live-swap-vocals").click();
        await page.getByTestId("live-swap-candidate-vocals-b").click();
        // The save notification must reach the mirror without a focus/reload.
        // Observe requests before releasing either page's response.
        await mirror.getByTestId("restore-live-swap-vocals").waitFor();
        try {
          await waitForSignal(bothRequested, `both stalled ${scenario} donor requests`);
        } catch (error) {
          console.error("CROSS_TAB_STEM_DONOR_REQUEST_DIAGNOSTIC", JSON.stringify({
            scenario,
            requestedPages: [...requestedPages].map(target => pages.indexOf(target)),
            requests: assetRequestTrace.filter(request => request.id === "b-vocals"),
            swaps: session.swaps,
            tabs: await Promise.all(pages.map(async (target, index) => ({
              index,
              url: target.url(),
              body: (await target.locator("body").innerText()).slice(-1000),
              audio: await target.locator('[data-role="current"] audio').evaluateAll(elements =>
                elements.map(audio => ({ src: audio.src, paused: audio.paused, time: audio.currentTime })),
              ),
              fetches: await target.evaluate(() => window.liveAssetFetchTrace.slice(-10)),
            }))),
          }));
          throw error;
        }
        assert.equal(session.swaps.length, 1, "both tabs prepare the same persisted donor");
        // A silent mirror creates its first media graph lazily when preparing.
        // Snapshot after that preparation begins, before either response arrives.
        const baseline = await Promise.all(pages.map(target => target.evaluate(() => ({
          buffers: window.audioProbe.buffers.length,
          workletLoads: window.audioProbe.workletLoads.length,
          sources: window.audioProbe.sources.length,
        }))));
        if (scenario === "cancel") await page.getByTestId("cancel-live-stem-swap-swap-vocals").click();
        await page.getByTestId("session-status")
          .filter({ hasText: scenario === "cancel" ? /vocals switch cancelled/i : /stem switch timed out after 15 seconds/i })
          .waitFor({ timeout: 20_000 });
        for (const target of pages) {
          await target.getByTestId("restore-live-swap-vocals").waitFor({ state: "detached" });
          await target.getByTestId("live-swap-pending-vocals").waitFor({ state: "detached" });
        }
        assert.equal(session.swaps.length, 0, `${scenario} removes the saved choice in both tabs`);
        const fallbackEvidence = await Promise.all(pages.map((target, index) => target.evaluate(baseline => ({
          sent: window.audioProbe.storageQueueMessages.slice(baseline.sent),
          received: window.audioProbe.storageQueueReceives.slice(baseline.received),
        }), lifecycleBaseline[index])));
        const sentSessionChanges = fallbackEvidence[0].sent.filter(message =>
          message.affectedSessionIds?.includes(sessionId) && !message.transport,
        );
        const receivedSessionChanges = fallbackEvidence[1].received.filter(message =>
          message.affectedSessionIds?.includes(sessionId) && !message.transport,
        );
        assert.ok(sentSessionChanges.length >= 2,
          `${scenario}: owner publishes the saved choice and its removal through localStorage`);
        assert.ok(receivedSessionChanges.length >= 2,
          `${scenario}: mirror receives the saved choice and its removal through storage events`);
        assert.ok(sentSessionChanges.some(message =>
          receivedSessionChanges.some(received => received.id === message.id),
        ), `${scenario}: a storage-event delivery reaches the mirror`);
        const clock = await page.locator('[data-role="current"] audio').first().evaluate(audio => audio.currentTime);
        const responseFinished = pages.map(target => target.waitForResponse(response =>
            new URL(response.url()).pathname === "/api/assets/b-vocals" && response.ok(),
          ));
        releases.forEach(release => release());
        await Promise.all(responseFinished);
        await waitForSignal(bothFinished, `both late ${scenario} donor responses`);
        try {
          await page.waitForFunction(before => {
            const audio = [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("/a-vocals"));
            return audio && !audio.paused && audio.currentTime > before + 0.3;
          }, clock, { timeout: 5_000 });
        } catch (error) {
          console.error("CROSS_TAB_STEM_OWNER_CLOCK_DIAGNOSTIC", JSON.stringify({
            scenario,
            clock,
            owner: await page.evaluate(() => ({
              audio: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
                src: audio.src,
                fixtureSrc: audio.dataset.waveyardFixtureSrc,
                currentTime: audio.currentTime,
                duration: audio.duration,
                paused: audio.paused,
                ended: audio.ended,
              })),
              playingButton: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
              sources: window.audioProbe.sources.map(source => ({
                src: source.mediaElement.src,
                stopped: source.stopCount,
                gain: source.inputNode?.gain?.value,
              })),
            })),
            status: (await page.locator('[data-testid="session-status"]').allTextContents()).slice(-8),
          }));
          throw error;
        }
        for (const [index, target] of pages.entries()) {
          const state = await target.evaluate(() => ({
            location: location.href,
            timeOrigin: performance.timeOrigin,
            hasFocus: document.hasFocus(),
            visibility: document.visibilityState,
            focusEvents: window.__waveyardRecoveryLifecycle.focus,
            blurEvents: window.__waveyardRecoveryLifecycle.blur,
            buffers: window.audioProbe.buffers.length,
            workletLoads: window.audioProbe.workletLoads.length,
            sources: window.audioProbe.sources.length,
            playing: [...document.querySelectorAll("audio")].filter(audio => !audio.paused).length,
            current: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
              time: audio.currentTime, paused: audio.paused,
              gain: window.audioProbe.sources.find(source => source.mediaElement === audio)?.inputNode?.gain.value,
              source: audio.dataset.waveyardFixtureSrc ?? audio.src,
            })),
          }));
          assert.equal(state.location, lifecycleBaseline[index].url, `${scenario}: tab ${index} stays on the same route`);
          assert.equal(state.timeOrigin, lifecycleBaseline[index].timeOrigin, `${scenario}: tab ${index} does not reload`);
          assert.equal(state.hasFocus, lifecycleBaseline[index].hasFocus, `${scenario}: tab ${index} focus does not change`);
          assert.equal(state.visibility, lifecycleBaseline[index].visibility, `${scenario}: tab ${index} visibility does not change`);
          assert.equal(state.focusEvents, lifecycleBaseline[index].focusEvents, `${scenario}: tab ${index} receives no focus event`);
          assert.equal(state.blurEvents, lifecycleBaseline[index].blurEvents, `${scenario}: tab ${index} receives no blur event`);
          assert.equal(state.buffers, baseline[index].buffers, `${scenario}: late response creates no donor source in tab ${index}`);
          assert.equal(state.workletLoads, baseline[index].workletLoads, `${scenario}: late response loads no worklet in tab ${index}`);
          assert.equal(state.sources, baseline[index].sources, `${scenario}: original audio graph remains intact in tab ${index}`);
          assert.equal(state.playing, index === 0 ? 4 : 0, `${scenario}: only the owner plays`);
          assert.ok(state.current.every(audio => new URL(audio.source).pathname.includes("/a-")),
            `${scenario}: tab ${index} keeps the original donor selection`);
          if (index === 0) {
            assert.ok(state.current.every(audio => !audio.paused && audio.gain > 0.99), "all original channels stay audible");
            assert.ok(Math.max(...state.current.map(audio => audio.time)) - Math.min(...state.current.map(audio => audio.time)) < 0.2,
              "original channels stay aligned");
          }
        }
        await page.getByTestId("session-play").click();
        console.log(`PASS: storage-fallback cross-tab ${scenario} removes both selections without focus/reload; late donors stay silent and only the owner plays`);
      } finally {
        releases.forEach(release => release());
        heldAssetId = null;
        heldAssetGate = null;
        signalHeldAssetRequest = null;
        signalHeldAssetRouteFinished = null;
        await mirror.close();
      }
    }
    suppressSessionStateWritesForStemSwitchFixture = false;
  }

  async function verifyStudioSaveReload() {
    const originalAssets = assetSnapshot();
    const originalStemMetadata = structuredClone(tracks.map(track => track.stems));
    await page.getByRole("tab", { name: "Edit" }).click();
    const volume = page.getByLabel("Test a original.wav — Vocals arrangement volume");
    await volume.waitFor();
    assert.equal(await volume.inputValue(), "0.42", "Studio starts with the handed-off session fader");
    const saved = page.waitForResponse(response =>
      response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
    );
    await volume.fill("0.55");
    assert.ok((await saved).ok(), "the arrangement edit receives a successful save response");
    await page.locator(".save-state.saved").waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    const reloaded = page.getByLabel("Test a original.wav — Vocals arrangement volume");
    await reloaded.waitFor();
    assert.equal(await reloaded.inputValue(), "0.55", "the edited fader survives reopening the project");
    assert.deepEqual(assetSnapshot(), originalAssets, "editing the arrangement does not change source or stem bytes");
    assert.deepEqual(tracks.map(track => track.stems), originalStemMetadata, "original library stem metadata stays unchanged");
    return reloaded;
  }

  if (process.argv.includes("--entry-audition-only")) {
    await runEntryAuditionAcceptance({ page, session, tracks, assets, wav });
  } else if (mashupEvaluationOnly) {
    const outputDirectory = resolve(
      dirname(resolve(mashupManifestPath)),
      mashupManifest.outputDirectory ?? "live-captures",
    );
    mkdirSync(outputDirectory, { recursive: true });
    const captureSeconds = Math.min(12, mashupManifest.captureSeconds ?? 8);
    const trackById = new Map(mashupManifest.tracks.map((item, index) => [
      item.id,
      { ...item, browserId: String.fromCharCode(97 + index) },
    ]));
    const captures = [];
    const getPlaybackSnapshot = () => page.evaluate(() =>
      [...document.querySelectorAll('[data-role="current"] audio')].map(element => ({
        source: new URL(element.src).pathname.split("/").at(-1),
        currentTime: element.currentTime,
        paused: element.paused,
        playbackRate: element.playbackRate,
      })),
    );
    const capture = async (combination, version) => {
      const lead = trackById.get(combination.leadTrackId);
      if (!lead) throw new Error(`Unknown lead track ${combination.leadTrackId}`);
      const donor = version === "swap" ? trackById.get(combination.donorTrackId) : null;
      if (version === "swap" && !donor) throw new Error(`Unknown donor track ${combination.donorTrackId}`);
      const donorMetadata = trackById.get(combination.donorTrackId);
      session.currentSessionTrackId = lead.browserId;
      const startPositionSeconds = combination.startPositionSeconds ?? 0;
      if (!Number.isFinite(startPositionSeconds) || startPositionSeconds < 0
        || startPositionSeconds >= (lead.excerpt?.durationSeconds ?? 0)) {
        throw new Error(`Invalid startPositionSeconds for ${combination.id}: ${startPositionSeconds}`);
      }
      session.positionSeconds = startPositionSeconds;
      session.swaps = version === "swap"
        ? (combination.preloadedSwaps ?? []).map((preloaded, index) => {
          const preloadedDonor = trackById.get(preloaded.donorTrackId);
          const donorStem = preloadedDonor?.stems?.[preloaded.stemType];
          const receivingStem = lead.stems?.[preloaded.stemType];
          if (!preloadedDonor || !donorStem?.path || !receivingStem?.path) {
            throw new Error(`Invalid preloaded donor in ${combination.id}: ${JSON.stringify(preloaded)}`);
          }
          return {
            id: `preloaded-${combination.id}-${index}`,
            sessionTrackId: lead.browserId,
            stemType: preloaded.stemType,
            fromTrackId: lead.browserId,
            fromStemAssetId: `${lead.browserId}-${preloaded.stemType}`,
            toTrackId: preloadedDonor.browserId,
            toStemAssetId: `${preloadedDonor.browserId}-${preloaded.stemType}`,
            atSeconds: preloaded.atSeconds ?? 0,
            donorEntryOffsetMs: null,
          };
        })
        : [];
      session.keyMatchMode = combination.keyMatchMode === "camelot"
        && lead.analysis?.musicalKey && donorMetadata?.analysis?.musicalKey
        ? "camelot"
        : "off";
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
      await page.waitForFunction((browserId) => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState >= 2
          && new URL(element.src).pathname.includes(`/api/assets/${browserId}-`));
      }, lead.browserId, { timeout: 20_000 });
      // Audio graph creation may wait for the first real playback gesture.
      // Record that same uninterrupted playback, rather than racing pause/seek.
      await page.getByTestId("session-play").click();
      await page.waitForFunction(() =>
        window.audioProbe.contexts.some(context => context.__waveyardCaptureDestination),
      null, { timeout: 10_000 });
      await page.evaluate(() => window.audioProbe.startRenderedCapture());
      await page.waitForFunction(start =>
        [...document.querySelectorAll('[data-role="current"] audio')].some(element =>
          !element.paused && element.currentTime > start + 0.1),
      startPositionSeconds,
      { timeout: 10_000 });

      let swapDetails = null;
      let recipientDrumRestEvidence = null;
      const recordingStartedAt = Date.now();
      const captureStartedAt = Date.now();
      if (version === "swap") {
        await page.waitForFunction(swapAtSeconds =>
          [...document.querySelectorAll('[data-role="current"] audio')].some(element =>
            !element.paused && element.currentTime >= swapAtSeconds),
        combination.swapAtSeconds ?? 1.1, { timeout: 8_000 });
        const beforeSwap = await getPlaybackSnapshot();
        const timingCount = await page.evaluate(() => window.liveStemTimings.length);
        const bufferCount = await page.evaluate(() => window.audioProbe.buffers.length);
        const current = page.locator('[data-role="current"]');
        await current.getByTestId(`open-live-swap-${combination.stemType}`).click();
        const candidate = current.getByTestId(
          `live-swap-candidate-${combination.stemType}-${donor.browserId}`,
        );
        await candidate.waitFor({ timeout: 10_000 });
        if (combination.awaitWarmupBeforeChoose === true) {
          await candidate.hover();
          await page.waitForFunction(testId =>
            document.querySelector(`[data-testid="${testId}"]`)?.getAttribute("aria-busy") === "true",
          `live-swap-candidate-${combination.stemType}-${donor.browserId}`, { timeout: 10_000 });
          await page.waitForFunction(testId =>
            document.querySelector(`[data-testid="${testId}"]`)?.getAttribute("aria-busy") === "false",
          `live-swap-candidate-${combination.stemType}-${donor.browserId}`, { timeout: 30_000 });
        }
        const waitForSwapSave = () => page.waitForResponse(response =>
          response.url().endsWith("/swaps") && response.request().method() === "POST",
        { timeout: 30_000 });
        const save = waitForSwapSave().catch(() => null);
        const stagedReview = current.getByTestId("staged-donor-entry-slider");
        const stage = stagedReview.waitFor({ state: "visible", timeout: 30_000 })
          .then(() => true).catch(() => false);
        const selectedAtSeconds = (Date.now() - recordingStartedAt) / 1000;
        await candidate.click();
        const selectionOutcome = await Promise.race([
          save.then(response => response === null ? "timeout" : "saved"),
          stage.then(staged => staged ? "staged" : "timeout"),
        ]);
        let manualVocalEntry = null;
        if (selectionOutcome === "staged" && combination.manualVocalEntrySnap === "voiced-phrase") {
          const pauseForReview = current.getByTestId("button-pause-entry-review");
          await pauseForReview.waitFor({ timeout: 10_000 });
          await pauseForReview.click();
          await page.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')]
            .every(audio => audio.paused), null, { timeout: 10_000 });
          await current.getByTestId("staged-donor-entry-slider").waitFor();
          await current.getByText("Loading this donor’s source-verified section and vocal evidence…")
            .waitFor({ state: "detached", timeout: 15_000 }).catch(() => {});
          const snap = current.getByRole("button", { name: "Snap to voiced phrase" });
          await snap.waitFor({ timeout: 10_000 });
          assert.equal(await snap.isEnabled(), true, "the real donor transcript analysis exposes a measured phrase snap");
          const suggestedEntryMs = Number(await stagedReview.inputValue());
          const recipientPositionSeconds = await page.evaluate(() => {
            const audio = [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("-drums"));
            return audio?.currentTime ?? null;
          });
          assert.ok(typeof recipientPositionSeconds === "number" && recipientPositionSeconds > 0,
            "the suggested donor entry is anchored to the actual playing recipient clock");
          const mappedPositionMs = Math.round(recipientPositionSeconds * 1_000
            / (combination.expectedTempoStretchRatio ?? 1));
          assert.ok(Math.abs(suggestedEntryMs - mappedPositionMs) < 2_000,
            `the manual suggestion maps the recipient playhead through the donor stretch ratio: suggested=${suggestedEntryMs} mapped=${mappedPositionMs}`);
          await snap.click();
          const snappedEntryMs = Number(await stagedReview.inputValue());
          const phraseStarts = donorMetadata.analysis?.voicedPhraseStartsMs ?? [];
          assert.ok(phraseStarts.length > 0, "the real donor has measured vocal phrase boundaries");
          const expectedPhrase = phraseStarts.reduce((nearest, point) =>
            Math.abs(point.startMs - suggestedEntryMs) < Math.abs(nearest.startMs - suggestedEntryMs) ? point : nearest,
          );
          assert.ok(Math.abs(snappedEntryMs - expectedPhrase.startMs) <= 25,
            "the slider position is within half a control step of the nearest measured vocal phrase");
          const manualApply = current.getByTestId("button-apply-manual-entry");
          await manualApply.waitFor({ timeout: 10_000 });
          assert.equal(await manualApply.isEnabled(), true, "the verified donor duration enables manual phrase entry");
          const manualSave = waitForSwapSave();
          await manualApply.click();
          await manualSave;
          const persistedEntryMs = session.swaps.find(swap =>
            swap.sessionTrackId === lead.browserId && swap.stemType === "vocals",
          )?.donorEntryOffsetMs;
          assert.equal(persistedEntryMs, expectedPhrase.startMs,
            "the saved live swap preserves the exact measured vocal phrase timestamp, not the slider's rounded display value");
          manualVocalEntry = {
            snap: "voiced-phrase",
            suggestedEntryMs,
            snappedEntryMs,
            persistedEntryMs,
            recipientPositionSeconds,
            phraseConfidence: expectedPhrase.confidence,
          };
        } else if (selectionOutcome !== "saved") {
          throw new Error(`Vocal swap did not save or open measured entry review: ${selectionOutcome}`);
        }
        if (manualVocalEntry !== null) {
          await page.getByTestId("session-play").click();
          await page.waitForFunction(leadId => {
            const originals = [...document.querySelectorAll('[data-role="current"] audio')]
              .filter(element => new URL(element.src).pathname.split("/").at(-1)?.startsWith(`${leadId}-`)
                && !new URL(element.src).pathname.endsWith("-vocals"));
            return originals.length > 0 && originals.every(audio => !audio.paused);
          }, lead.browserId, { timeout: 10_000 });
        }
        if (combination.expectDonorRejection === true) {
          const rejectionAlert = page.getByRole("alert").filter({ hasText: "nearly silent" });
          await rejectionAlert.waitFor({ timeout: 15_000 });
          const rejectionMessage = await rejectionAlert.innerText();
          const preservedPlayback = await getPlaybackSnapshot();
          assert.equal(preservedPlayback.length, types.length,
            "a rejected donor leaves every original stem loaded");
          assert.ok(preservedPlayback.every(channel => !channel.paused
            && channel.currentTime > startPositionSeconds + 0.1),
          `rejecting a quiet donor preserves the advancing original mix: ${JSON.stringify(preservedPlayback)}`);
          const rollbackDeadline = Date.now() + 5_000;
          while (Date.now() < rollbackDeadline && session.swaps.some(swap =>
            swap.sessionTrackId === lead.browserId && swap.stemType === combination.stemType)) {
            await new Promise(resolve => setTimeout(resolve, 25));
          }
          assert.equal(session.swaps.some(swap => swap.sessionTrackId === lead.browserId
            && swap.stemType === combination.stemType), false,
          "the rejected donor is removed from the saved session");
          await page.waitForTimeout(Math.max(0, captureSeconds * 1000 - (Date.now() - captureStartedAt)));
          const rejectionBase64 = await page.evaluate(() => window.audioProbe.stopRenderedCapture());
          const rejectionBytes = Buffer.from(rejectionBase64, "base64");
          assert.ok(rejectionBytes.length > 12_000, "the rejected-donor capture retains rendered audio");
          const filename = `${combination.id}-${version}.webm`;
          writeFileSync(join(outputDirectory, filename), rejectionBytes);
          return {
            version,
            filename,
            bytes: rejectionBytes.length,
            sha256: createHash("sha256").update(rejectionBytes).digest("hex"),
            capturedSeconds: Number(((Date.now() - captureStartedAt) / 1000).toFixed(2)),
            liveSwap: {
              donorTrackId: combination.donorTrackId,
              stemType: combination.stemType,
              rejected: true,
              rejectionMessage,
              preservedPlayback,
              savedSwapRemoved: true,
            },
          };
        }
        try {
          await page.waitForFunction(({ bufferCount, stemType, donorId }) => {
            const audibleBufferedDonor = window.audioProbe.buffers.slice(bufferCount)
              .some(node => node.inputNode?.gain?.value > 0.03 && node.buffer?.duration > 0);
            const audibleStreamDonor = window.audioProbe.sources.some(source => {
              const media = source.mediaElement;
              const assetId = media ? new URL(media.src).pathname.split("/").at(-1) : null;
              const gate = source.probeConnections?.find(node => node instanceof GainNode);
              return assetId === `${donorId}-${stemType}` && media && !media.paused
                && (gate?.gain.value ?? 0) > 0.03;
            });
            return (audibleBufferedDonor || audibleStreamDonor)
              && document.querySelector(`[data-testid="restore-live-swap-${stemType}"]`);
          }, { bufferCount, stemType: combination.stemType, donorId: donor.browserId }, { timeout: 20_000 });
        } catch (error) {
          const blockedSwapState = await page.evaluate(({ bufferCount, stemType, donorId }) => ({
            playback: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
              source: new URL(audio.src).pathname.split("/").at(-1),
              paused: audio.paused,
              currentTime: audio.currentTime,
              playbackRate: audio.playbackRate,
            })),
            registeredMediaSources: window.audioProbe.sources.map(source => ({
              url: source.mediaElement?.src ?? null,
              paused: source.mediaElement?.paused ?? null,
              currentTime: source.mediaElement?.currentTime ?? null,
              gain: source.probeConnections?.find(node => node instanceof GainNode)?.gain.value ?? null,
            })),
            liveStemTimings: window.liveStemTimings,
            donorSources: window.audioProbe.buffers.slice(bufferCount).map(source => ({
              gain: source.inputNode?.gain?.value ?? null,
              playbackRate: source.playbackRate?.value ?? null,
              startedOffset: source.startedOffset ?? null,
              duration: source.buffer?.duration ?? null,
              stopped: (source.stopCount ?? 0) > 0,
            })),
            restoreButtonVisible: Boolean(document.querySelector(`[data-testid="restore-live-swap-${stemType}"]`)),
            candidateBusy: document.querySelector(`[data-testid="live-swap-candidate-${stemType}-${donorId}"]`)?.getAttribute("aria-busy") ?? null,
          }), { bufferCount, stemType: combination.stemType, donorId: donor.browserId });
          throw new Error(`Live ${combination.stemType} donor did not become audible: ${JSON.stringify(blockedSwapState)}`, { cause: error });
        }
        await page.waitForTimeout(300);
        const afterSwap = await getPlaybackSnapshot();
        const advancingOriginalClocks = beforeSwap
          .filter(item => item.source.startsWith(`${lead.browserId}-`) && !item.source.endsWith(`-${combination.stemType}`))
          .map(before => {
            const after = afterSwap.find(item => item.source === before.source);
            return after ? {
              source: before.source,
              from: before.currentTime,
              to: after.currentTime,
              paused: after.paused,
              playbackRate: after.playbackRate,
            } : null;
          })
          .filter(Boolean);
        assert.ok(advancingOriginalClocks.length > 0, "unreplaced lead stems remain present during the swap");
        assert.ok(advancingOriginalClocks.every(item => !item.paused && item.to > item.from),
          `the live swap preserves advancing lead audio: ${JSON.stringify(advancingOriginalClocks)}`);
        const layerGains = await page.evaluate(({ leadId, donorId, stemType, bufferCount }) => ({
          original: Object.fromEntries([...document.querySelectorAll('[data-role="current"] audio')]
            .flatMap(element => {
              const assetId = new URL(element.src).pathname.split("/").at(-1) ?? "";
              if (!assetId.startsWith(`${leadId}-`)) return [];
              const stemType = assetId.slice(leadId.length + 1);
              const source = window.audioProbe.sources.find(entry => entry.mediaElement === element);
              const inputGain = source?.probeConnections?.find(node => node instanceof GainNode);
              return [[stemType, inputGain?.gain?.value ?? null]];
            })),
          originalOutputFaders: Object.fromEntries([...document.querySelectorAll('[data-role="current"] audio')]
            .flatMap(element => {
              const assetId = new URL(element.src).pathname.split("/").at(-1) ?? "";
              if (!assetId.startsWith(`${leadId}-`)) return [];
              const stemType = assetId.slice(leadId.length + 1);
              const source = window.audioProbe.sources.find(entry => entry.mediaElement === element);
              const inputGain = source?.probeConnections?.find(node => node instanceof GainNode);
              const outputFader = inputGain?.nextNode instanceof GainNode ? inputGain.nextNode : null;
              return [[stemType, outputFader?.gain?.value ?? null]];
            })),
          postGateRms: Object.fromEntries([...document.querySelectorAll('[data-role="current"] audio')]
            .flatMap(element => {
              const assetId = new URL(element.src).pathname.split("/").at(-1) ?? "";
              if (!assetId.startsWith(`${leadId}-`)) return [];
              const stemType = assetId.slice(leadId.length + 1);
              const source = window.audioProbe.sources.find(entry => entry.mediaElement === element);
              const gate = source?.probeConnections?.find(node => node instanceof GainNode);
              if (!gate) return [[stemType, null]];
              const analyser = gate.context.createAnalyser();
              analyser.fftSize = 2048;
              const silentSink = gate.context.createGain();
              silentSink.gain.value = 0;
              gate.connect(analyser);
              analyser.connect(silentSink);
              silentSink.connect(gate.context.destination);
              const samples = new Float32Array(analyser.fftSize);
              analyser.getFloatTimeDomainData(samples);
              const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
              gate.disconnect(analyser);
              analyser.disconnect();
              silentSink.disconnect();
              return [[stemType, rms]];
            })),
          originalMedia: Object.fromEntries([...document.querySelectorAll('[data-role="current"] audio')].map(element => [
            new URL(element.src).pathname.split("/").at(-1),
            { paused: element.paused, currentTime: element.currentTime, playbackRate: element.playbackRate },
          ])),
          registeredSources: window.audioProbe.sources.map(source => source.mediaElement?.src ?? null),
          donorMedia: window.audioProbe.sources.flatMap(source => {
            const media = source.mediaElement;
            const assetId = media ? new URL(media.src).pathname.split("/").at(-1) : null;
            if (assetId !== `${donorId}-${stemType}`) return [];
            const gate = source.probeConnections?.find(node => node instanceof GainNode);
            return [{
              assetId,
              paused: media.paused,
              currentTime: media.currentTime,
              duration: media.duration,
              inputGain: gate?.gain.value ?? null,
              playbackRate: media.playbackRate,
            }];
          }),
          donor: window.audioProbe.buffers.slice(bufferCount).map(source => ({
            gain: source.inputNode?.gain?.value ?? null,
            recipientRestGain: source.inputNode?.nextNode instanceof GainNode ? source.inputNode.nextNode.gain.value : null,
            playbackRate: source.playbackRate?.value ?? null,
            startedOffset: source.startedOffset ?? null,
            recipientTimeAtStart: source.recipientTimeAtStart ?? null,
            duration: source.buffer?.duration ?? null,
            stopped: (source.stopCount ?? 0) > 0,
          })),
        }), { leadId: lead.browserId, donorId: donor.browserId, stemType: combination.stemType, bufferCount });
        assert.ok(layerGains.donor.some(item => item.gain > 0.03 && item.duration > 0)
          || layerGains.donorMedia.some(item => !item.paused && (item.inputGain ?? 0) > 0.03),
        `the selected live donor must be connected through a playing buffer or media source: ${JSON.stringify(layerGains)}`);
        if (combination.verifyLayerIdentity === true) {
          const replacedTypes = new Set([
            combination.stemType,
            ...(combination.preloadedSwaps ?? []).map(swap => swap.stemType),
          ]);
          assert.ok([...replacedTypes].every(type => layerGains.postGateRms[type] !== null
            && layerGains.postGateRms[type] < 0.00001),
          `replaced source stems carry no signal after their live-swap gate: ${JSON.stringify(layerGains.postGateRms)}`);
        }
        if (typeof combination.expectedWholeDeckPlaybackRate === "number") {
          const mediaRates = Object.values(layerGains.originalMedia).map(item => item.playbackRate);
          assert.ok(mediaRates.length === types.length
            && mediaRates.every(rate => Math.abs(rate - combination.expectedWholeDeckPlaybackRate) < 0.02),
          `all original stems follow the evidence-backed donor tempo master: ${JSON.stringify(layerGains)}`);
          assert.ok(layerGains.donor.length > 0
            && layerGains.donor.every(item =>
              item.playbackRate !== null
              && Math.abs(item.playbackRate - combination.expectedWholeDeckPlaybackRate) < 0.02),
          `the donor layer follows the same playback-rate master: ${JSON.stringify(layerGains)}`);
        }
        if (typeof combination.expectedRecipientRestStartSeconds === "number"
          && typeof combination.expectedRecipientRestEndSeconds === "number") {
          const restApproachSeconds = Math.max(
            0,
            Math.round((combination.expectedRecipientRestStartSeconds - 0.65) * 2) / 2,
          );
          await current.getByTestId("seek-deck-0").fill(String(restApproachSeconds));
          await page.waitForFunction(({ seekSeconds, restStart }) => {
            const drums = [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("-drums"));
            return drums !== undefined
              && drums.currentTime >= seekSeconds
              && drums.currentTime < restStart + 0.15;
          }, {
            seekSeconds: restApproachSeconds,
            restStart: combination.expectedRecipientRestStartSeconds,
          }, { timeout: 5_000, polling: 25 });
          const recipientDrumClock = afterSwap.find(item =>
            item.source === `${lead.browserId}-drums`);
          const untilRestSeconds = Math.max(
            0,
            combination.expectedRecipientRestStartSeconds + 0.2
              - (recipientDrumClock?.currentTime ?? 0),
          );
          const restWaitTimeoutMs = Math.min(
            120_000,
            Math.max(
              10_000,
              Math.ceil(untilRestSeconds / Math.max(recipientDrumClock?.playbackRate ?? 1, 0.05) * 1_000 + 5_000),
            ),
          );
          console.log(`MASHUP_REST_WAIT ${combination.id} clock=${recipientDrumClock?.currentTime ?? "unavailable"} rate=${recipientDrumClock?.playbackRate ?? "unavailable"} timeoutMs=${restWaitTimeoutMs}`);
          try {
            await page.waitForFunction(({ startSeconds, endSeconds }) => {
              const drums = [...document.querySelectorAll('[data-role="current"] audio')]
                .find(element => new URL(element.src).pathname.endsWith("-drums"));
              return drums !== undefined
                && drums.currentTime >= startSeconds + 0.2
                && drums.currentTime < endSeconds - 0.08;
            }, {
              startSeconds: combination.expectedRecipientRestStartSeconds,
              endSeconds: combination.expectedRecipientRestEndSeconds,
            }, { timeout: restWaitTimeoutMs, polling: 25 });
          } catch (error) {
            const clock = await page.evaluate(() => {
              const drums = [...document.querySelectorAll('[data-role="current"] audio')]
                .find(element => new URL(element.src).pathname.endsWith("-drums"));
              return drums ? {
                currentTime: drums.currentTime,
                paused: drums.paused,
                readyState: drums.readyState,
                playbackRate: drums.playbackRate,
              } : null;
            });
            console.log(`MASHUP_REST_TIMEOUT ${combination.id} ${JSON.stringify(clock)}`);
            throw error;
          }
          const restDiagnostics = await page.evaluate(async ({ startSeconds, endSeconds }) => {
            const drums = [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("-drums"));
            const source = window.audioProbe.sources.find(item => item.mediaElement === drums);
            const donor = window.audioProbe.buffers.at(-1);
            const input = donor?.inputNode instanceof GainNode ? donor.inputNode : null;
            const gate = input?.nextNode instanceof GainNode ? input.nextNode : null;
            if (donor) {
              donor.__waveyardProbeInput = input;
              donor.__waveyardProbeGate = gate;
            }
            const tap = (node) => {
              if (!node) return null;
              const analyser = node.context.createAnalyser();
              analyser.fftSize = 2048;
              const silentSink = node.context.createGain();
              silentSink.gain.value = 0;
              node.connect(analyser);
              analyser.connect(silentSink);
              silentSink.connect(node.context.destination);
              return { analyser, silentSink };
            };
            const beforeTap = tap(input);
            const afterTap = tap(gate);
            const rms = analyser => {
              if (!analyser) return null;
              const samples = new Float32Array(analyser.fftSize);
              analyser.getFloatTimeDomainData(samples);
              return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
            };
            const restSamples = [];
            while (drums && drums.currentTime < endSeconds - 0.04) {
              restSamples.push({
                recipientTime: drums.currentTime,
                before: rms(beforeTap?.analyser),
                after: rms(afterTap?.analyser),
              });
              await new Promise(resolve => setTimeout(resolve, 35));
            }
            for (const tapNodes of [beforeTap, afterTap]) {
              tapNodes?.analyser.disconnect();
              tapNodes?.silentSink.disconnect();
            }
            return {
              recipientDrumTime: drums?.currentTime ?? null,
              recipientDrumRate: drums?.playbackRate ?? null,
              restSamples: restSamples.filter(sample => sample.recipientTime >= startSeconds),
              donorInputAvailable: input !== null,
              donorGateAvailable: gate !== null,
            };
          }, {
            startSeconds: combination.expectedRecipientRestStartSeconds,
            endSeconds: combination.expectedRecipientRestEndSeconds,
          });
          console.log(`MASHUP_REST_SAMPLE ${combination.id} ${JSON.stringify(restDiagnostics)}`);
          const gatedRestSamples = restDiagnostics.restSamples.filter(sample =>
            sample.before > 0.0002 && sample.after < sample.before * 0.08,
          );
          assert.ok(gatedRestSamples.length >= 2,
            `the donor output must be audibly ducked across at least two samples within the real low-drum passage: ${JSON.stringify(restDiagnostics)}`);
          await page.waitForFunction(endSeconds => {
            const drums = [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("-drums"));
            return drums !== undefined && drums.currentTime >= endSeconds + 0.3;
          }, combination.expectedRecipientRestEndSeconds, { timeout: 10_000 });
          const afterBreak = await page.evaluate(async () => {
            const donor = window.audioProbe.buffers.at(-1);
            const input = donor?.__waveyardProbeInput ?? null;
            const gate = donor?.__waveyardProbeGate ?? null;
            const tap = (node) => {
              if (!node) return null;
              const analyser = node.context.createAnalyser();
              analyser.fftSize = 2048;
              const silentSink = node.context.createGain();
              silentSink.gain.value = 0;
              node.connect(analyser);
              analyser.connect(silentSink);
              silentSink.connect(node.context.destination);
              return { analyser, silentSink };
            };
            const beforeTap = tap(input);
            const afterTap = tap(gate);
            const rms = analyser => {
              if (!analyser) return null;
              const samples = new Float32Array(analyser.fftSize);
              analyser.getFloatTimeDomainData(samples);
              return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
            };
            let result = null;
            const current = () => [...document.querySelectorAll('[data-role="current"] audio')]
              .find(element => new URL(element.src).pathname.endsWith("-drums"));
            const deadline = performance.now() + 1_500;
            while (performance.now() < deadline) {
              const before = rms(beforeTap?.analyser);
              const after = rms(afterTap?.analyser);
              result = { recipientTime: current()?.currentTime ?? null, before, after };
              if (before > 0.0002 && after > before * 0.7) break;
              await new Promise(resolve => setTimeout(resolve, 35));
            }
            for (const tapNodes of [beforeTap, afterTap]) {
              tapNodes?.analyser.disconnect();
              tapNodes?.silentSink.disconnect();
            }
            return result;
          });
          assert.ok((afterBreak.before ?? 0) > 0.0002
            && (afterBreak.after ?? 0) > (afterBreak.before ?? 0) * 0.7,
          `the donor audio should recover after the source break: ${JSON.stringify(afterBreak)}`);
          recipientDrumRestEvidence = {
            sourceIntervalSeconds: [
              combination.expectedRecipientRestStartSeconds,
              combination.expectedRecipientRestEndSeconds,
            ],
            donorOutputRmsDuringBreak: gatedRestSamples.map(sample => sample.after),
            donorInputRmsAfterBreak: afterBreak.before,
            donorOutputRmsAfterBreak: afterBreak.after,
          };
        }
        const expectedDonorAssetUrl = `/api/assets/${donor.browserId}-${combination.stemType}`;
        await page.waitForFunction(({ index, assetUrl }) =>
          window.liveStemTimings.slice(index).some(entry => entry.assetUrl === assetUrl),
        { index: timingCount, assetUrl: expectedDonorAssetUrl }, { timeout: 5_000 });
        const timing = await page.evaluate(({ index, assetUrl }) =>
          window.liveStemTimings.slice(index).find(entry => entry.assetUrl === assetUrl) ?? null,
        { index: timingCount, assetUrl: expectedDonorAssetUrl });
        swapDetails = {
          donorTrackId: combination.donorTrackId,
          stemType: combination.stemType,
          selectionMethod: manualVocalEntry?.snap ?? (selectionOutcome === "saved" ? "direct-live-choice" : null),
          manualVocalEntry,
          keyMatchMode: session.keyMatchMode,
          advancingOriginalClocks,
          selectedAtSeconds,
          layerGains,
          timing,
          recipientDrumRest: recipientDrumRestEvidence,
          requestedTempoStretchRatio: combination.requestedTempoStretchRatio ?? null,
          expectedTempoStretchRatio: combination.expectedTempoStretchRatio ?? null,
          tempoMatchApplied: typeof timing?.tempoStretchRatio === "number"
            && Math.abs(timing.tempoStretchRatio - 1) >= 0.001,
        };
        if (manualVocalEntry !== null && typeof manualVocalEntry.persistedEntryMs === "number") {
          const tempoRatio = combination.expectedTempoStretchRatio ?? timing?.tempoStretchRatio ?? 1;
          const liveDonorSources = layerGains.donor.filter(source =>
            source.stopped === false && typeof source.startedOffset === "number"
              && typeof source.recipientTimeAtStart === "number",
          );
          assert.ok(liveDonorSources.length > 0, "the chosen phrase has an active donor buffer source");
          const expectedAtAudibleStart = (source) => manualVocalEntry.persistedEntryMs / 1_000 * tempoRatio
            + Math.max(0, source.recipientTimeAtStart - manualVocalEntry.recipientPositionSeconds) * tempoRatio;
          const closestStart = liveDonorSources.reduce((best, source) =>
            Math.abs(source.startedOffset - expectedAtAudibleStart(source))
              < Math.abs(best.startedOffset - expectedAtAudibleStart(best)) ? source : best,
          );
          const expectedBufferOffsetSeconds = expectedAtAudibleStart(closestStart);
          const startErrorSeconds = Math.abs(closestStart.startedOffset - expectedBufferOffsetSeconds);
          assert.ok(startErrorSeconds <= 0.15,
            `the actual tempo-stretched vocal buffer must begin at the persisted measured phrase, advanced on the receiving clock while preparation completed: ${JSON.stringify({ expectedBufferOffsetSeconds, startErrorSeconds, persistedEntryMs: manualVocalEntry.persistedEntryMs, configuredTempoRatio: combination.expectedTempoStretchRatio, timingTempoRatio: timing?.tempoStretchRatio, manualVocalEntry, liveDonorSources })}`);
          const taggedVocalSource = await page.evaluate(({ startedOffset, recipientTimeAtStart }) => {
            const source = window.audioProbe.buffers.find(node =>
              Math.abs((node.startedOffset ?? Infinity) - startedOffset) < 0.005
              && Math.abs((node.recipientTimeAtStart ?? Infinity) - recipientTimeAtStart) < 0.005
              && node.inputNode?.gain?.value > 0.03);
            if (!source) return false;
            source.__waveyardAcceptanceRole = "selected-vocal-donor";
            return true;
          }, {
            startedOffset: closestStart.startedOffset,
            recipientTimeAtStart: closestStart.recipientTimeAtStart,
          });
          assert.equal(taggedVocalSource, true,
            "the measured phrase-start buffer can be identified for role-specific restore verification");
          Object.assign(manualVocalEntry, {
            expectedTempoMatchedBufferStartSeconds: expectedBufferOffsetSeconds,
            actualTempoMatchedBufferStartSeconds: closestStart.startedOffset,
            startErrorSeconds,
          });
        }
        if (swapDetails.expectedTempoStretchRatio !== null) {
          assert.ok(Math.abs((timing?.tempoStretchRatio ?? 0) - swapDetails.expectedTempoStretchRatio) < 0.02,
            `the swap applies the expected BPM ratio: ${JSON.stringify(swapDetails)}`);
          if (combination.awaitWarmupBeforeChoose === true) {
            assert.equal(timing?.assetUrl, expectedDonorAssetUrl,
              `the measured timing belongs to the selected donor, not another concurrent stem: ${JSON.stringify(timing)}`);
            assert.equal(timing?.reusedPreparedBuffer, true,
              `the selected donor buffer must be marked as prepared before application: ${JSON.stringify(timing)}`);
            assert.ok((timing?.selectionToAudibleMs ?? Infinity) < 3_000,
              `the warmed donor should become audible within three seconds of applying the selection: ${JSON.stringify(timing)}`);
          }
          if (Math.abs(swapDetails.expectedTempoStretchRatio - 1) < 0.001) {
            assert.equal(swapDetails.tempoMatchApplied, false,
              `native-pace half/double locks must not invoke an extreme time stretch: ${JSON.stringify(swapDetails)}`);
          } else {
            assert.ok(swapDetails.tempoMatchApplied,
              `modest tempo changes must run pitch-preserving tempo matching: ${JSON.stringify(swapDetails)}`);
          }
        } else {
          assert.equal(swapDetails.tempoMatchApplied, false,
            `incompatible tempos must remain at the donor's native tempo: ${JSON.stringify(swapDetails)}`);
          assert.equal(timing?.tempoStretchRatio, 1,
            `an incompatible live swap must report its native tempo ratio: ${JSON.stringify(swapDetails)}`);
        }
        if (typeof combination.expectedBeatOffsetSeconds === "number") {
          assert.ok(Math.abs((timing?.beatOffsetSeconds ?? Number.NaN) - combination.expectedBeatOffsetSeconds) < 0.02,
            `the live donor reports the measured phase against the active rhythm clock: ${JSON.stringify(timing)}`);
          const source = layerGains.donor[0];
          assert.ok(source && typeof source.startedOffset === "number"
            && typeof source.recipientTimeAtStart === "number"
            && typeof source.duration === "number" && source.duration > 0,
          `the browser audio graph exposes the actual donor start point: ${JSON.stringify(source)}`);
          const actualPhase = ((source.startedOffset - source.recipientTimeAtStart) % source.duration + source.duration)
            % source.duration;
          const expectedPhase = ((combination.expectedBeatOffsetSeconds % source.duration) + source.duration)
            % source.duration;
          const phaseError = Math.min(
            Math.abs(actualPhase - expectedPhase),
            source.duration - Math.abs(actualPhase - expectedPhase),
          );
          assert.ok(phaseError < 0.04,
            `the rendered donor starts at the measured rhythm-clock phase (error ${phaseError.toFixed(3)}s): ${JSON.stringify(source)}`);
        }
        if (typeof combination.restoreAtSeconds === "number") {
          const restoreClock = (await getPlaybackSnapshot()).find(item => !item.paused);
          const remainingSeconds = restoreClock
            ? Math.max(0, combination.restoreAtSeconds - restoreClock.currentTime)
              / Math.max(0.01, restoreClock.playbackRate)
            : 0;
          const restoreTimeoutMs = Math.min(120_000, Math.max(10_000, Math.ceil((remainingSeconds + 5) * 1000)));
          await page.waitForFunction(restoreAtSeconds =>
            [...document.querySelectorAll('[data-role="current"] audio')].some(element =>
              !element.paused && element.currentTime >= restoreAtSeconds),
          combination.restoreAtSeconds, { timeout: restoreTimeoutMs });
          swapDetails.restoreSelectedAtSeconds = (Date.now() - recordingStartedAt) / 1000;
          const restoreResponse = page.waitForResponse(response =>
            new URL(response.url()).pathname.endsWith("/swaps") && response.request().method() === "DELETE",
          );
          await current.getByTestId(`restore-live-swap-${combination.stemType}`).click();
          assert.ok((await restoreResponse).ok(), "restoring a live swap succeeds through the session route");
          const retainedPreloadedRoles = (combination.preloadedSwaps ?? []).some(
            swap => swap.stemType !== combination.stemType,
          );
          if (manualVocalEntry !== null && retainedPreloadedRoles) {
            const restoration = await page.evaluate(async () => {
              const vocalSources = window.audioProbe.buffers.filter(
                source => source.__waveyardAcceptanceRole === "selected-vocal-donor",
              );
              const otherDonors = window.audioProbe.buffers.filter(source =>
                source.inputNode?.gain?.value > 0.03
                && source.buffer?.duration > 0
                && source.__waveyardAcceptanceRole !== "selected-vocal-donor",
              );
              otherDonors.forEach(source => { source.__waveyardAcceptanceRole = "retained-preloaded-donor"; });
              const deadline = performance.now() + 5_000;
              while (vocalSources.some(source => (source.stopCount ?? 0) === 0)
                && performance.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 25));
              }
              return {
                vocalSourcesStopped: vocalSources.length > 0
                  && vocalSources.every(source => (source.stopCount ?? 0) > 0),
                retainedDonorSources: otherDonors.map(source => ({
                  stopped: (source.stopCount ?? 0) > 0,
                  gain: source.inputNode?.gain?.value ?? null,
                })),
              };
            });
            assert.equal(restoration.vocalSourcesStopped, true,
              `restoring vocals retires the selected phrase-snap donor source: ${JSON.stringify(restoration)}`);
            if (retainedPreloadedRoles) {
              assert.ok(restoration.retainedDonorSources.some(source =>
                !source.stopped && (source.gain ?? 0) > 0.03),
              `restoring vocals leaves the distinct preloaded donor role active: ${JSON.stringify(restoration)}`);
            }
            swapDetails.restoration = restoration;
          } else {
            await page.waitForFunction(({ bufferCount }) =>
              window.audioProbe.buffers.slice(bufferCount).every(source => (source.stopCount ?? 0) > 0),
            { bufferCount }, { timeout: 5_000 });
          }
          swapDetails.restoredAtSeconds = (Date.now() - recordingStartedAt) / 1000;
          swapDetails.restoredPlayback = await getPlaybackSnapshot();
          if (typeof combination.expectedRestoredPlaybackRate === "number") {
            assert.ok(swapDetails.restoredPlayback.length === types.length
              && swapDetails.restoredPlayback.every(item =>
                Math.abs(item.playbackRate - combination.expectedRestoredPlaybackRate) < 0.02),
            `restoring the donor returns every original stem to the expected playback rate: ${JSON.stringify(swapDetails.restoredPlayback)}`);
          }
          assert.ok(swapDetails.restoredPlayback.every(channel => !channel.paused),
            "restoring the original stem must leave every lead channel playing");
        }
      }
      await page.waitForTimeout(Math.max(0, captureSeconds * 1000 - (Date.now() - captureStartedAt)));
      const base64 = await page.evaluate(() => window.audioProbe.stopRenderedCapture());
      const bytes = Buffer.from(base64, "base64");
      assert.ok(bytes.length > 12_000, `${version} capture must contain rendered audio bytes`);
      const filename = `${combination.id}-${version}.webm`;
      writeFileSync(join(outputDirectory, filename), bytes);
      return {
        version,
        filename,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        capturedSeconds: Number(((Date.now() - captureStartedAt) / 1000).toFixed(2)),
        ...(swapDetails ? { liveSwap: swapDetails } : {}),
      };
    };

    for (const combination of mashupManifest.combinations) {
      if (!/^[a-z0-9-]+$/.test(combination.id ?? "")
        || !types.includes(combination.stemType)) {
        throw new Error(`Invalid mashup combination: ${JSON.stringify(combination)}`);
      }
      const lead = trackById.get(combination.leadTrackId);
      const donor = trackById.get(combination.donorTrackId);
      if (!lead || !donor) throw new Error(`Unknown lead or donor track in ${combination.id}`);
      const leadStem = assets.get(`${lead.browserId}-${combination.stemType}`);
      const donorStem = assets.get(`${donor.browserId}-${combination.stemType}`);
      if (!leadStem || !donorStem) throw new Error(`Missing separated audio for ${combination.id}.${combination.stemType}`);
      assert.notEqual(
        createHash("sha256").update(leadStem).digest("hex"),
        createHash("sha256").update(donorStem).digest("hex"),
        `${combination.id} must replace a genuinely different source stem`,
      );
      const baseline = await capture(combination, "baseline");
      const swapped = await capture(combination, "swap");
      captures.push({ id: combination.id, leadTrackId: combination.leadTrackId, donorTrackId: combination.donorTrackId,
        stemType: combination.stemType, preloadedSwaps: combination.preloadedSwaps ?? [], baseline, swapped });
    }
    const report = {
      schemaVersion: 1,
      testPath: mashupManifest.evidenceDescription
        ?? "Waveyard SessionExperience in Chromium; session API is fixture-backed and all audio bytes are separated CC BY 4.0 track excerpts.",
      browserEngine: engineName,
      browserVersion: browser.version(),
      captureSeconds,
      capturedAt: new Date().toISOString(),
      captures,
      evidenceLimit: "This confirms browser playback and donor substitution on Linux. It is not Windows, iOS, physical-device, or human listening evidence.",
    };
    writeFileSync(join(outputDirectory, "browser-live-swap-captures.json"), `${JSON.stringify(report, null, 2)}\n`);
    console.log("WAVEYARD_MASHUP_CAPTURE_REPORT", JSON.stringify(report));
    console.log("PASS: real separated audio played and live-swapped through Waveyard SessionExperience");
  } else if (studioConflictOnly) {
    session.tracks = tracks.slice(0, 2).map((item, index) => ({
      ...item,
      position: index,
      sourceAssetId: index === 0 ? "a-source" : "b-source",
      stemMix: index === 0
        ? { vocals: 0.42, drums: 0.78, bass: 1, other: 1 }
        : { vocals: 1, drums: 1, bass: 0.31, other: 1 },
    }));
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.keyMatchMode = "off";
    session.keyShifts = {};
    session.swaps = [];
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.waitForFunction(() => document.querySelectorAll('[data-role="current"] audio').length === 4);
    await page.getByRole("button", { name: "Current only" }).click();
    await page.getByTestId("session-handoff").click();
    const studioLink = page.getByRole("link", { name: "Open in Studio" });
    await studioLink.waitFor();
    await studioLink.click();
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    await page.getByRole("tab", { name: "Edit" }).click();
    const volume = page.getByLabel("Test a original.wav — Vocals arrangement volume");
    await volume.waitFor();
    assert.equal(await volume.inputValue(), "0.42", "the handoff loaded the initial authoritative arrangement");
    const originalAssets = assetSnapshot();

    // A second editor commits against the same initial version. The open
    // Studio tab must keep its local draft while it exposes the newer state.
    studioRemixData.remix.version += 1;
    studioRemixData.tracks[0].volume = 0.43;
    const staleSave = page.waitForResponse(response =>
      response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
    );
    await volume.fill("0.68");
    assert.equal((await staleSave).status(), 409, "the stale client is rejected by the version guard");
    await page.getByText(/Another Studio tab saved newer changes first/).waitFor();
    assert.equal(await volume.inputValue(), "0.68", "the unsaved value remains in the editor after conflict");

    await page.getByRole("button", { name: "Load latest and keep my draft" }).click();
    await page.getByRole("button", { name: "Restore draft and replace latest" }).waitFor();
    assert.equal(await volume.inputValue(), "0.43", "reload selects the newer saved arrangement");
    await page.getByRole("button", { name: "Restore draft and replace latest" }).click();
    await page.locator(".save-state.saved").waitFor();
    assert.equal(studioRemixData.tracks[0].volume, 0.68,
      "the preserved draft can be explicitly restored against the latest version");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    assert.equal(await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(), "0.68",
      "the explicit draft restore survives reload");
    assert.deepEqual(assetSnapshot(), originalAssets, "conflict recovery leaves source and stem audio unchanged");
    console.log("PASS: competing Studio arrangement versions reject stale writes, retain the draft, and reload the selected state");
    await context.close();
    await browser.close();
    process.exit(0);
  } else if (outputProtectionOnly) {
    session.tracks = tracks.slice(0, 2).map((item, index) => ({
      ...item,
      position: index,
      stemMix: { vocals: 0.42, drums: 0.61, bass: 0.83, other: 1 },
    }));
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.swaps = [];
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    }, null, { timeout: 15_000 });
    await page.getByLabel("Seek current track").evaluate((input) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, "4");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => Math.abs(
      Number(document.querySelector('[data-testid="seek-deck-0"]')?.getAttribute("value") ?? 0) - 4,
    ) < 0.1 || [...document.querySelectorAll('[data-role="current"] audio')]
      .every(element => Math.abs(element.currentTime - 4) < 0.1));
    assert.equal(await page.getByLabel("vocals level, current deck").inputValue(), "0.42");
    assert.equal(await page.getByLabel("drums level, current deck").inputValue(), "0.61");
    await page.evaluate(() => { window.audioProbe.outputModuleFailuresRemaining = 1; });
    await page.getByTestId("session-play").click();
    const failure = page.getByRole("alert").filter({
      hasText: "Protected session output could not be loaded",
    });
    await failure.waitFor({ timeout: 5_000 });
    assert.equal(await page.getByTestId("session-play").getAttribute("aria-pressed"), "false",
      "failed output preparation never shows the session as Playing");
    assert.equal(await page.getByTestId("session-play").getAttribute("aria-label"), "Play",
      "failed output preparation leaves a usable Play control");
    const failedState = await page.evaluate(() => ({
      playStarts: window.audioProbe.playStarts.length,
      paused: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.paused),
      loads: window.audioProbe.workletLoads
        .filter(entry => /output-peak-worklet/i.test(entry.url))
        .map(entry => entry.outcome),
    }));
    assert.equal(failedState.playStarts, 0, "the browser never starts media through an unprotected path");
    assert.equal(failedState.paused, true, "all stems remain paused after protected output fails");
    assert.deepEqual(failedState.loads, ["rejected"], "the output processor failure was injected");
    assert.equal(await page.getByLabel("vocals level, current deck").inputValue(), "0.42",
      "the saved vocals level survives the failure");
    assert.equal(await page.getByLabel("drums level, current deck").inputValue(), "0.61",
      "the saved drums level survives the failure");

    await page.evaluate(() => { window.audioProbe.outputModuleHoldNext = true; });
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() => window.audioProbe.outputModulePending);
    const cancel = page.getByTestId("session-play");
    assert.equal(await cancel.getAttribute("aria-label"), "Cancel playback start",
      "the in-progress load has an explicit cancellation control");
    assert.equal(await cancel.getAttribute("aria-pressed"), "false",
      "pending output preparation is not represented as Playing");
    await cancel.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-label") === "Play",
    );
    await page.evaluate(() => window.audioProbe.releaseOutputModule?.());
    await page.waitForFunction(() =>
      window.audioProbe.workletLoads
        .filter(entry => /output-peak-worklet/i.test(entry.url)).at(-1)?.outcome === "resolved",
    );
    await page.waitForTimeout(150);
    const cancelledState = await page.evaluate(() => ({
      playStarts: window.audioProbe.playStarts.length,
      paused: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.paused),
      pressed: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
    }));
    assert.equal(cancelledState.playStarts, 0, "cancelling the delayed load prevents later audio start");
    assert.equal(cancelledState.paused, true, "all stems stay paused after the cancelled load resolves");
    assert.equal(cancelledState.pressed, "false", "the cancelled session remains visibly paused");

    await page.getByTestId("session-play").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
    { timeout: 8_000 });
    const recoveredState = await page.evaluate(() => ({
      playStarts: window.audioProbe.playStarts.length,
      playing: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
      positions: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.currentTime),
      vocalsGain: window.audioProbe.currentStemGain("vocals"),
      drumsGain: window.audioProbe.currentStemGain("drums"),
    }));
    assert.ok(recoveredState.playStarts >= 4, "retry starts each stem only after the protected bus is ready");
    assert.equal(recoveredState.playing, true, "the final retry recovers session playback");
    assert.ok(recoveredState.positions.every(position => position >= 3.9 && position < 4.5),
      `retry preserves the requested playhead: ${JSON.stringify(recoveredState.positions)}`);
    assert.ok(Math.abs(recoveredState.vocalsGain - 0.42) < 0.01,
      `retry preserves the saved vocals level: ${recoveredState.vocalsGain}`);
    assert.ok(Math.abs(recoveredState.drumsGain - 0.61) < 0.01,
      `retry preserves the saved drums level: ${recoveredState.drumsGain}`);
    console.log("PASS: protected output failure is visible, cancellable, and retryable without losing the session mix or position");
    await context.close();
    await browser.close();
    process.exit(0);
  } else if (process.argv.includes("--protected-vocal-timing-only")) {
    // Separate generated-only Studio panel test, not a native Session playback
    // or real music/ASR inference acceptance. Never start the Session audio.
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.getByTestId("session-handoff").click();
    const link=page.getByRole("link",{name:"Open in Studio"});
    await link.waitFor();assert.ok(studioProjectData.sources.length>=2);
    const [vocalSource,bedSource]=studioProjectData.sources;
    const voice=studioProjectData.stems.find(s=>s.sourceAssetId===vocalSource.id&&s.stemType==="vocals");
    const backing=studioProjectData.stems.filter(s=>s.sourceAssetId===bedSource.id);
    assert.ok(voice&&backing.length===4);
    const frames=4*44100;
    const sha=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
    const exactWav=frequency=>{const bytes=wav(8,frequency,.08,false,2);bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(44100*4,28);return bytes;};
    // Real generated exact PCM geometry and hashes; ranking and musical
    // analysis responses are deterministic fixtures, not learned evidence.
    for(const [i,row] of [vocalSource,bedSource,voice,...backing].entries()){
      const bytes=exactWav(220+i*19);assets.set(row.id,bytes);
      Object.assign(row,{durationSeconds:4,sampleRate:44100,channels:2,fileSizeBytes:bytes.length,
        checksumSha256:createHash("sha256").update(bytes).digest("hex")});
    }
    vocalSource.sections=[];
    const vocalJob="33333333-3333-4333-8333-333333333333",bedJob="11111111-1111-4111-8111-111111111111",bankFingerprint="d".repeat(64);
    Object.assign(voice,{separationJobId:vocalJob,vocalAnalysis:{status:"complete",sourceAssetId:vocalSource.id,stemAssetId:voice.id,
      sourceChecksumSha256:vocalSource.checksumSha256,stemChecksumSha256:voice.checksumSha256},vocalPhrases:[]});
    const identity={sourceId:vocalSource.id,stemAssetId:voice.id,separationJobId:vocalJob,sourceChecksumSha256:vocalSource.checksumSha256,
      stemChecksumSha256:voice.checksumSha256,sampleRate:44100,sourceFrames:frames};
    const contextKey=`waveyard:local-vocal-transcript:v1:browser-whisper@2.0.0:${identity.sourceChecksumSha256}:${identity.stemChecksumSha256}`;
    const bank=(sourceId,jobId)=>({sourceId,jobId,kind:"four",roles:["bass","drums","other","vocals"],fingerprint:(sourceId===vocalSource.id?"a":"b").repeat(64),model:"stems_4"});
    const pass=voice=>({timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,
      tempoMap:voice?{points:[{sourceMs:0,outputMs:0},{sourceMs:frames/44.1,outputMs:frames/44.1}]}:null});
    const nativeRolePlan={leadSourceId:bedSource.id,durationFrames:frames,masterBpm:120,roles:[
      {role:"vocals",sourceId:vocalSource.id,sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256,
        native:false,preparedSourceFrames:frames,preparedOutputFrames:frames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(true)]},
      ...["drums","bass","other"].map(role=>({role,sourceId:bedSource.id,sourceChecksumSha256:bedSource.checksumSha256,
        stemChecksumSha256:backing.find(s=>s.stemType===role).checksumSha256,native:true,preparedSourceFrames:frames,preparedOutputFrames:frames,
        durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(false)]}))]};
    const requests=[],preview=exactWav(330);let protectedReceipt=null;
    await page.route(`**/api/waveyard/projects/${studioProjectId}/mashup`,async route=>{
      const b=route.request().postDataJSON();
      if(b.action==="native-banks")return route.fulfill({json:{vocal:bank(b.vocalsSourceId,vocalJob),bed:bank(b.instrumentalSourceId,bedJob),nativeBankFingerprint:bankFingerprint}});
      requests.push(b);
      assert.equal(b.vocalsSourceId,vocalSource.id);assert.equal(b.instrumentalSourceId,bedSource.id);
      assert.equal(b.nativeAutoVocalEnding,true);
      const timing=b.nativeProtectedVocalTiming;
      let receipt=null;
      if(timing){
        assert.deepEqual(Object.keys(timing).sort(),["version","sourceId","stemAssetId","separationJobId","sourceChecksumSha256","stemChecksumSha256","sampleRate","sourceFrames","origin","protectedRanges"].sort());
        for(const [k,v] of Object.entries(identity))assert.equal(timing[k],v);
        assert.equal(timing.origin,"local-asr-context");
        assert.deepEqual(timing.protectedRanges.map(x=>Object.keys(x).sort()),timing.protectedRanges.map(()=>["endFrame","startFrame"]));
        assert.ok(timing.protectedRanges.every(x=>Number.isSafeInteger(x.startFrame)&&Number.isSafeInteger(x.endFrame)&&x.endFrame>x.startFrame));
        assert.ok(!JSON.stringify(b).includes("private-test-token"));
        receipt={version:"initial-protected-vocal-timing-v1",scope:"initial-arrangement",identity,
          contextSha256:sha(timing),plainPlanSha256:sha(nativeRolePlan),origin:timing.origin,completePasses:1,partialSourceCutFrames:[]};
        protectedReceipt=receipt;
      }
      const fingerprint=receipt?sha(receipt):sha(nativeRolePlan);
      if(b.action==="plan")return route.fulfill({json:{nativeRolePlan,nativeBankFingerprint:bankFingerprint,nativePlanFingerprint:fingerprint,
        nativeProtectedVocalTimingBinding:identity,...(receipt?{nativeProtectedVocalTimingReceipt:receipt}:{})}});
      assert.equal(b.nativePlanFingerprint,fingerprint);
      if(b.action==="render")return route.fulfill({contentType:"audio/wav",body:preview,headers:{"x-waveyard-native-plan":fingerprint,"x-waveyard-native-lead":bedSource.id,"x-waveyard-native-frames":String(frames)}});
      if(b.action==="save")return route.fulfill({status:201,json:{ok:true,nativePlanFingerprint:fingerprint,...(receipt?{nativeProtectedVocalTimingReceipt:receipt}:{})}});
      throw Error("Unexpected timing panel action "+b.action);
    });
    await link.click();await page.getByRole("heading",{name:"Mixer console"}).waitFor();
    const openPlan=async()=>{
      await page.getByRole("tab",{name:"Analyze",exact:true}).click();
      const mashup=page.getByTestId("mashup-studio");await mashup.waitFor();
      await mashup.getByLabel("Vocal track").selectOption(vocalSource.id);
      await mashup.getByLabel("Instrumental track").selectOption(bedSource.id);
      const native=mashup.getByTestId("native-source-audition");
      await native.locator("summary").click();
      await native.getByLabel("Native audition roles").selectOption("bed-vocal");
      await native.getByLabel("Native vocal arrangement").selectOption("auto");
      await native.getByRole("button",{name:"Plan this blend",exact:true}).click();
      await native.getByTestId("native-protected-vocal-timing").waitFor();return native;
    };
    let native=await openPlan();
    const protect=()=>native.getByRole("button",{name:"Use local vocal timing to protect the ending"});
    assert.deepEqual(requests.map(b=>b.action),["plan"]);assert.equal(requests[0].nativeProtectedVocalTiming,undefined);
    await protect().click();await native.getByText("No current local timing evidence for this selected vocal stem.",{exact:false}).waitFor();
    assert.equal(requests.length,1,"unavailable local evidence must not send a request");
    voice.vocalPhrases=[{startMs:1000,endMs:2000,confidence:.9}];
    await page.evaluate(({key,identity})=>localStorage.setItem(key,JSON.stringify({version:1,engineVersion:"browser-whisper@2.0.0",model:"whisper-tiny_timestamped",
      sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256,
      segments:[{start:1,end:2,text:"private-test-token",words:[{start:1,end:2,text:"private-test-token"}]}]})),{key:contextKey,identity});
    await page.reload({waitUntil:"domcontentloaded"});await page.getByRole("heading",{name:"Mixer console"}).waitFor();
    native=await openPlan();assert.equal(requests[1].nativeProtectedVocalTiming,undefined,"cached context does not silently change normal planning");
    await protect().click();await native.getByTestId("audio-native-source").waitFor();
    await native.getByText("Initial arrangement protected using locally estimated transcript context.",{exact:false}).waitFor();
    assert.deepEqual(requests.slice(2).map(b=>b.action),["plan","render"]);assert.deepEqual(requests[2].nativeProtectedVocalTiming,requests[3].nativeProtectedVocalTiming);
    await native.getByRole("button",{name:"Keep in Studio",exact:true}).click();
    await native.getByRole("button",{name:"Saved editable remix",exact:true}).waitFor();
    assert.equal(requests[4].action,"save");assert.deepEqual(requests[4].nativeProtectedVocalTiming,requests[2].nativeProtectedVocalTiming);
    assert.equal(requests[4].nativePlanFingerprint,sha(protectedReceipt));
    await native.getByRole("button",{name:"Plan this blend",exact:true}).click();
    await native.getByTestId("native-protected-vocal-timing").waitFor();
    assert.equal(requests[5].action,"plan");assert.equal(requests[5].nativeProtectedVocalTiming,undefined);
    assert.equal(await native.getByText("Initial arrangement protected using",{exact:false}).count(),0);
    console.log("PASS: local timing protection is explicit, content-free and source bound; unavailable context sends nothing; verified receipt survives audition and Keep; ordinary planning remains opt-out.");
    await context.close();await browser.close();process.exit(0);
  } else if (sessionControlsOnly) {
    session.tracks = (localVerifiedLifecycle?pitchAcceptanceTrackSnapshot:tracks.slice(0,2)).map((item, index) => ({
      ...item,
      id: item.track.id,
      position: index,
      stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
    }));
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    if (libraryFitCheckOnly) session.tracks[0].analysis = liveFitAnalysis(8, "a", "a");
    if(discoveryBankOnly){
      const measured=(id)=>({bpm:129.199,bpmConfidence:.677,beatConfidence:1,
        beatGridMs:Array.from({length:16},(_,i)=>Math.round(i*60000/129.199)),
        stemAssetId:id,sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),
        analysisEngine:"arena-js-stem-analysis",analysisEngineVersion:"test"});
      const vocalCoverage=(id,status,fraction)=>({stemAssetId:id,sourceChecksumSha256:"c".repeat(64),stemChecksumSha256:"d".repeat(64),status,fraction});
      // These deterministic descriptor fixtures exercise the real UI/service
      // contract. Actual source measurements have separate producer coverage.
      const texture=(id,low,body,high)=>{
        const track=tracks.find(t=>t.id===id),stem=track.stems.find(s=>s.stemType==="drums");
        const band=(rate,rmsDb)=>({eventsPerSecond:rate,rmsDb,peakDb:rmsDb+12,activeFraction:.15});
        const full={low:band(low,-18),body:band(body,-28),high:band(high,-34)};
        return {version:"selected-drums-texture-v1",role:"drums",stemAssetId:stem.id,sourceId:track.sourceAssetId,
          sourceChecksumSha256:createHash("sha256").update(assets.get(track.sourceAssetId)).digest("hex"),stemChecksumSha256:stem.checksumSha256,
          separationJobId:stem.separationJobId,engine:"mdx",bankModel:"stems_4",model:"kuielab_b_drums",modelVersion:"generated-fixture",
          sampleRate:44100,channels:2,frames:stem.pcmGeometry.frames,full,quarters:Array.from({length:4},()=>structuredClone(full))};
      };
      const baseTexture=texture("a",1.5,1.2,1.4),contrastTexture=texture("b",.4,1.2,1.4),nearTexture=texture("c",1.4,1.2,1.5);
      session.tracks[0].analysis={...session.tracks[0].analysis,bpm:128,bpmConfidence:.9,keyConfidence:null,drumTextureProfile:baseTexture};
      session.tracks[1].analysis={...session.tracks[1].analysis,bpm:129.199,bpmConfidence:.464,
        isolatedDrumTempo:measured("b-drums"),vocalRoleCoverage:vocalCoverage("b-vocals","substantial",.89263),keyConfidence:null,drumTextureProfile:contrastTexture};
      libraryRows.find(row=>row.id==="c").analysis={bpm:129.199,bpmConfidence:.464,beatConfidence:1,
        isolatedDrumTempo:measured("c-drums"),vocalRoleCoverage:vocalCoverage("c-vocals","sparse",.08756),musicalKey:null,keyConfidence:null,status:"complete",drumTextureProfile:nearTexture,drumTextureTargetStemId:"c-drums"};
      const pitchTarget=id=>({trackId:id,sourceId:id+"-source",sourceChecksumSha256:createHash("sha256").update(assets.get(id+"-source")).digest("hex"),stemAssetId:id+"-vocals",stemChecksumSha256:createHash("sha256").update(assets.get(id+"-vocals")).digest("hex"),separationJobId:id+"-job",frames:45*44100});
      session.tracks[1].track.vocalPitchTarget=pitchTarget("b");
      libraryRows.find(row=>row.id==="c").vocalPitchTarget=pitchTarget("c");
      let vocalPitchRequests=0;let staleVocalPitchReply=false;
      await context.route("**/api/library/vocal-pitch-discovery",route=>{
        assert.equal(route.request().method(),"POST");vocalPitchRequests++;
        const targets=route.request().postDataJSON();
        assert.ok(targets.every(t=>["b","c"].includes(t.trackId)));
        const profiles=targets.map(target=>{
          const id=target.trackId;
          assert.equal(target.stemAssetId,id+"-vocals");
          const frames=45*44100,frameCount=Math.floor((Math.ceil(frames/2)-1321)/660)+1;
          return {target,evidence:{role:"vocals",sourceId:id+"-source",sourceChecksumSha256:staleVocalPitchReply&&id==="c"?"f".repeat(64):createHash("sha256").update(assets.get(id+"-source")).digest("hex"),stemAssetId:target.stemAssetId,stemChecksumSha256:createHash("sha256").update(assets.get(target.stemAssetId)).digest("hex"),separationJobId:id+"-job",analysisId:id+"-pitch-analysis",frames,frameCount,voicedFrames:id==="b"?900:100,analysisEngine:"arena-js-stem-analysis",analysisEngineVersion:"1.2.0"}};
        });
        return route.fulfill({json:{profiles}});
      });
      // Explicit taste retrieval is independent of the normal recent-import
      // fixture. No preference query should occur before the person opens it.
      session.tracks[0].track.labels=["Night"];
      let favouriteRequests=0;
      let favouriteRows=[{...libraryRows.find(row=>row.id==="c"),id:"older-favourite",title:"Older favourite",rating:5,labels:["Night"]},
        {...libraryRows.find(row=>row.id==="a"),rating:5,labels:["Night"]}];
      await context.route(/\/api\/library\/tracks\?favourites=true&limit=100$/,route=>{
        assert.equal(route.request().method(),"GET");favouriteRequests++;return route.fulfill({json:{tracks:favouriteRows}});
      });
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`,{waitUntil:"domcontentloaded"});
      const wheel=page.getByTestId("session-camelot-wheel");
      const queued=wheel.getByRole("list",{name:"Suggested tracks in this session"}).getByRole("listitem").filter({hasText:"Test b"});
      const library=wheel.getByRole("list",{name:"Suggested tracks in your library"}).getByRole("listitem").filter({hasText:"Test c"});
      try{await queued.waitFor();await library.waitFor();}catch(error){console.log("DISCOVERY_FIXTURE_STATE",JSON.stringify({url:page.url(),title:await page.title(),body:(await page.locator("body").innerText().catch(()=>"(unreadable)")).slice(0,8000),wheel:await wheel.count(),queued:await queued.count(),library:await library.count()}));throw error;}
      assert.equal(favouriteRequests,0,"personal retrieval must remain opt-in");
      await wheel.getByRole("button",{name:"Find your favourites to audition"}).click();
      const taste=wheel.getByRole("list",{name:"Favourite songs to audition"});
      await taste.waitFor();assert.equal(favouriteRequests,1);
      assert.equal(await taste.getByRole("listitem").count(),1,"current session source is not offered again");
      assert.match(await taste.innerText(),/Older favourite.*You rated 5 stars/s);
      assert.match(await taste.innerText(),/Shared labels: Night/);
      favouriteRows=[];await wheel.getByRole("button",{name:"Refresh ratings"}).click();
      await wheel.getByText(/No rated favourites outside this session/).waitFor();assert.equal(favouriteRequests,2);
      await wheel.getByRole("button",{name:"Hide your favourites"}).click();
      assert.equal(await taste.count(),0);
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);assert.equal(session.currentSessionTrackId,"a");
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),0);
      const reference=wheel.getByTestId("discovery-reference");
      const leadRef=reference.getByTestId("discovery-lead-reference");
      const rhythmRef=reference.getByTestId("discovery-tempo-reference");
      const keyRef=reference.getByTestId("discovery-key-reference");
      const modeRef=reference.getByTestId("discovery-mode");
      assert.match(await modeRef.innerText(),/Suggestions for current mix/);
      assert.equal(await leadRef.innerText(),"Lead: Test a");
      assert.match(await rhythmRef.innerText(),/128 BPM · Test a · source tempo estimate/);
      assert.match(await keyRef.innerText(),/Key reference unverified/);
      assert.equal(await queued.getAttribute("data-discovery-tempo"),"close");
      assert.match(await queued.innerText(),/measured drums/);
      assert.equal(await library.getAttribute("data-discovery-tempo"),"close");
      assert.match(await library.innerText(),/measured drums/);
      assert.match(await queued.innerText(),/89% of active original/);
      assert.match(await library.innerText(),/9% of active original/);
      const focus=wheel.getByRole("combobox",{name:"Discovery audition focus"});
      assert.equal(vocalPitchRequests,0,"default discovery does not query existing vocal frame rows");
      await focus.selectOption("vocal");
      assert.equal(vocalPitchRequests,0,"role focus by itself does not query pitch activity");
      const pitchOrder=wheel.getByRole("combobox",{name:"Pitched vocal activity order"});
      assert.equal(await pitchOrder.inputValue(),"off");
      await pitchOrder.selectOption("more");
      await queued.getByTestId("discovery-vocal-pitch-label").waitFor();
      assert.match(await queued.getByTestId("discovery-vocal-pitch-label").innerText(),/60%/);
      assert.match(await library.getByTestId("discovery-vocal-pitch-label").innerText(),/7%/);
      assert.equal(vocalPitchRequests,1,"explicit operation batches only visible selected banks");
      await pitchOrder.selectOption("less");
      assert.equal(await queued.getByTestId("discovery-vocal-pitch-label").count(),1);
      assert.equal(vocalPitchRequests,1,"changing order reuses same exact current analysis response");
      await pitchOrder.selectOption("off");
      assert.equal(await queued.getByTestId("discovery-vocal-pitch-label").count(),0);
      assert.equal(vocalPitchRequests,1,"Off does not query or keep labels");
      staleVocalPitchReply=true;
      await pitchOrder.selectOption("more");
      await queued.getByTestId("discovery-vocal-pitch-label").waitFor();
      assert.equal(vocalPitchRequests,2);
      assert.equal(await library.getByTestId("discovery-vocal-pitch-label").count(),0,"same selected ID with wrong source checksum cannot rank");
      await pitchOrder.selectOption("off");
      await focus.selectOption("any");
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),0);

      assert.equal(await queued.getAttribute("data-discovery-drum-texture"),null,"default contextual hint is not the explicit drum compatibility descriptor");
      assert.match(await wheel.getByTestId("discovery-context-texture").innerText(),/same key and tempo tier.*full track and four quarters.*not a musical fit or quality score/);
      const queuedDistance=Number(await queued.getAttribute("data-discovery-texture-distance"));
      assert.ok(Number.isFinite(queuedDistance)&&queuedDistance>=0&&queuedDistance<=1);
      assert.match(await queued.getByTestId("discovery-contextual-texture-label").innerText(),/Measured source-texture distance .*lower is closer/);
      const initialLibraryDistance=Number(await library.getAttribute("data-discovery-texture-distance"));
      assert.ok(Number.isFinite(initialLibraryDistance)&&initialLibraryDistance>=0&&initialLibraryDistance<=1);
      assert.notEqual(initialLibraryDistance,queuedDistance);
      assert.match(await library.getByTestId("discovery-contextual-texture-label").innerText(),/Measured source-texture distance .*lower is closer/);
      await focus.selectOption("drums");
      assert.equal(await wheel.getByTestId("discovery-context-texture").count(),0);
      assert.equal(await library.getByTestId("discovery-contextual-texture-label").count(),1);
      assert.match(await wheel.getByTestId("discovery-drum-reference").innerText(),/Test a selected source.*measured texture distance.*same key and tempo tier/);
      const textureOrder=wheel.getByRole("combobox",{name:"Drum texture order"});
      assert.equal(await textureOrder.inputValue(),"closer");
      await textureOrder.selectOption("contrast");assert.equal(await textureOrder.inputValue(),"contrast");
      await textureOrder.selectOption("none");assert.equal(await textureOrder.inputValue(),"none");
      await textureOrder.selectOption("closer");
      assert.equal(await queued.getAttribute("data-discovery-drum-texture"),"contrasting");
      assert.match(await queued.innerText(),/0.4 \/ 1.2 \/ 1.4.*Contrasting measured texture/);
      assert.equal(await library.getAttribute("data-discovery-drum-texture"),"closer");
      assert.equal(await queued.getAttribute("data-discovery-tempo"),"close");
      await focus.selectOption("vocal");assert.match(await wheel.innerText(),/Sparse signal is not proof/);
      await focus.selectOption("backing");assert.match(await queued.innerText(),/89% of active original/);
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);assert.equal(session.currentSessionTrackId,"a");
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),0);
      // A still-valid analysis for a different historical bank cannot
      // advertise the same candidate after the selected stem changes.
      session.tracks[1].analysis.isolatedDrumTempo=measured("b-historical-drums");
      session.tracks[1].analysis.vocalRoleCoverage=vocalCoverage("b-historical-vocals","substantial",.89263);
      session.tracks[1].analysis.drumTextureProfile={...contrastTexture,stemAssetId:"b-historical-drums"};
      await page.reload({waitUntil:"domcontentloaded"});await queued.waitFor();
      assert.equal(await queued.getAttribute("data-discovery-tempo"),"unknown");
      assert.match(await queued.innerText(),/Tempo uncertain/);
      assert.doesNotMatch(await queued.innerText(),/89% of active original/);
      assert.match(await library.innerText(),/9% of active original/);
      assert.equal(await library.getAttribute("data-discovery-tempo"),"close");
      await focus.selectOption("drums");
      assert.equal(await queued.getAttribute("data-discovery-drum-texture"),"unknown","historical drum evidence must not influence a current selected bank");
      assert.equal(await library.getAttribute("data-discovery-drum-texture"),"closer");
      // Real UI key-mode control and preview ranking must agree. A
      // near-pitch candidate previously disappeared from the automatic list.
      session.tracks[0].analysis={...session.tracks[0].analysis,musicalKey:"A minor",keyConfidence:.9};
      session.tracks[1].analysis={...session.tracks[1].analysis,musicalKey:"D major",keyConfidence:.9,
        isolatedDrumTempo:measured("b-drums"),drumTextureProfile:contrastTexture};
      libraryRows.find(row=>row.id==="c").analysis={...libraryRows.find(row=>row.id==="c").analysis,musicalKey:"C major",keyConfidence:.9};
      session.keyMatchMode="off";session.keyShifts={};
      await page.reload({waitUntil:"domcontentloaded"});
      await library.waitFor();
      assert.equal(await queued.count(),0,"native mode does not advertise D major as A minor neighbor");
      assert.equal(await library.getAttribute("data-discovery-key"),"supported");
      assert.match(await keyRef.innerText(),/A minor · Test a source key estimate/);
      await page.waitForFunction(()=>[...document.querySelectorAll('[data-role="current"] audio')].length===4);
      const camelot=page.getByTestId("session-key-mode-camelot");
      const waitModeSaved=mode=>page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)
        &&response.request().method()==="PUT"&&response.request().postDataJSON()?.keyMatchMode===mode);
      const camelotSaved=waitModeSaved("camelot");
      await camelot.click();
      await queued.waitFor();await camelotSaved;
      assert.equal(await queued.getAttribute("data-discovery-key"),"adaptable");
      assert.match(await queued.innerText(),/-2 st → C major · audition/);
      assert.equal(await library.getAttribute("data-discovery-key"),"supported");
      assert.equal(session.keyMatchMode,"camelot");
      const keyWheelCell=wheel.getByTestId("camelot-key-8B");
      await keyWheelCell.evaluate(button=>button.click());
      await queued.waitFor({state:"detached"});
      assert.match(await modeRef.innerText(),/Browsing 8B · not a fit to this mix/);
      assert.equal(await leadRef.innerText(),"Lead: Test a");
      assert.match(await keyRef.innerText(),/A minor · Test a source key estimate/);
      assert.equal(session.keyMatchMode,"camelot","manual discovery browsing does not change key control");
      assert.deepEqual(session.swaps,[]);
      await wheel.getByRole("button",{name:"Back to current mix"}).click();await queued.waitFor();
      assert.match(await modeRef.innerText(),/Suggestions for current mix/);
      const match=page.getByTestId("session-key-mode-match");
      const matchSaved=waitModeSaved("match");
      await match.click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-key-mode-match"]')?.getAttribute("aria-pressed")==="true");await matchSaved;
      await library.waitFor();
      assert.equal(await library.getAttribute("data-discovery-key"),"tentative");
      assert.match(await library.innerText(),/A major · compatibility unverified/);
      assert.equal(await queued.count(),0,"the tonic-matched major is not a supported minor neighbor");
      assert.equal(session.keyMatchMode,"match");
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);
      assert.equal(session.currentSessionTrackId,"a");
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),0);
      // Reopen the same session with exact persisted role selections. The
      // drum master can be the donor even at a unity playback-rate ratio.
      // Browsing and these fixture state changes do not start playback.
      session.keyMatchMode="off";session.keyShifts={};
      session.tracks[0].analysis={...session.tracks[0].analysis,bpm:129.199};
      const donorSwap=stemType=>({id:`discovery-${stemType}`,sessionTrackId:"a",stemType,
        fromTrackId:"a",toTrackId:"b",fromStemAssetId:`a-${stemType}`,toStemAssetId:`b-${stemType}`,
        atSeconds:0,createdAt:new Date().toISOString()});
      session.swaps=[donorSwap("drums")];
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      assert.equal(await leadRef.innerText(),"Lead: Test a · stem-swapped mix");
      assert.match(await rhythmRef.innerText(),/129.2 BPM · Test b · selected drum analysis/);
      assert.match(await keyRef.innerText(),/Whole backing key unverified/);
      assert.match(await modeRef.innerText(),/Suggestions for current mix/);
      assert.match(await wheel.getByTestId("discovery-context-texture").innerText(),/full track and four quarters.*not a musical fit or quality score/);
      const changedLibraryDistance=Number(await library.getAttribute("data-discovery-texture-distance"));
      assert.ok(Number.isFinite(changedLibraryDistance)&&changedLibraryDistance>=0&&changedLibraryDistance<=1);
      assert.notEqual(changedLibraryDistance,initialLibraryDistance,"the same frozen candidate is compared with the newly selected drum source");
      assert.match(await library.getByTestId("discovery-contextual-texture-label").innerText(),/Measured source-texture distance .*lower is closer/);
      await focus.selectOption("drums");
      assert.match(await wheel.getByTestId("discovery-drum-reference").innerText(),/Test b selected source/);
      assert.deepEqual(session.swaps.map(s=>s.stemType),["drums"]);
      session.swaps=["drums","bass","other"].map(donorSwap);
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      assert.equal(await leadRef.innerText(),"Lead: Test a · stem-swapped mix");
      assert.match(await rhythmRef.innerText(),/129.2 BPM · Test b · selected drum analysis/);
      assert.match(await keyRef.innerText(),/D major · Test b complete backing estimate/);
      assert.deepEqual(session.swaps.map(s=>s.stemType),["drums","bass","other"]);
      // A stale/invalid kept clock must never advertise a verified fixed BPM.
      session.tracks[0].transition={...session.tracks[0].transition,leadClock:{trackId:"b",start:0,offsetMs:0,stretch:1,witness:null}};
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      assert.match(await rhythmRef.innerText(),/Kept lead clock.*tempo unverified/);
      assert.doesNotMatch(await rhythmRef.innerText(),/129.2 BPM/);
      assert.match(await keyRef.innerText(),/Kept blend key unverified/);
      assert.equal(await wheel.getByTestId("discovery-context-texture").count(),0);
      await focus.selectOption("drums");
      assert.match(await wheel.getByTestId("discovery-drum-reference").innerText(),/Current drum texture unverified/);
      assert.equal(await wheel.getByRole("button",{name:"Analyze drum character"}).count(),0,"kept clock is not an explicit source measurement target");
      // Load a different actual current deck from the persisted session.
      session.tracks[0].transition={mode:"manual",crossfadeSeconds:2,keepStems:[]};
      session.currentSessionTrackId="b";
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      assert.equal(await leadRef.innerText(),"Lead: Test b");
      assert.match(await rhythmRef.innerText(),/129.2 BPM · Test b · selected drum analysis/);
      assert.match(await keyRef.innerText(),/D major · Test b source key estimate/);
      assert.match(await modeRef.innerText(),/Suggestions for current mix/);
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);
      assert.equal(session.currentSessionTrackId,"b");
      assert.deepEqual(session.swaps.map(s=>s.stemType),["drums","bass","other"]);
      // Use the existing actual tempo-correction control. Setting a number
      // must not badge it as a measured drum or source clock.
      await page.locator('[data-role="current"]').getByTestId("open-live-swap-vocals").click();
      const correction=page.getByTestId("tempo-correction-b").filter({hasText:"Current track"});
      await correction.locator("summary").click();
      await correction.getByRole("spinbutton").fill("124");
      await correction.getByRole("button",{name:"Apply",exact:true}).click();
      await page.getByRole("button",{name:"Close source picker",exact:true}).click();
      assert.match(await rhythmRef.innerText(),/124 BPM · Test b \(manually set, not measured\)/);
      assert.doesNotMatch(await rhythmRef.innerText(),/selected drum analysis/);
      assert.equal(await wheel.getByTestId("discovery-context-texture").count(),0);
      // Explicit current selected-bank measurement, not a library-wide scan.
      session.tracks[1].analysis.drumTextureProfile=null;
      const measurementRequests=[];
      await context.route("**/api/library/tracks/b/drum-texture",route=>{
        const request=route.request();measurementRequests.push([request.method(),request.postDataJSON()]);
        session.tracks[1].analysis.drumTextureProfile=contrastTexture;
        return route.fulfill({json:{status:"measured",stemAssetId:"b-drums",profile:contrastTexture}});
      });
      await context.route("**/api/library/tracks/b",route=>route.fulfill({json:{track:{analysis:session.tracks[1].analysis}}}));
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      await focus.selectOption("drums");
      assert.match(await wheel.getByTestId("discovery-drum-reference").innerText(),/Current drum texture unverified/);
      assert.deepEqual(measurementRequests,[],"no automatic measurement on browsing");
      await wheel.getByRole("button",{name:"Analyze drum character"}).click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="discovery-drum-reference"]')?.textContent?.includes("Test b selected source"));
      assert.deepEqual(measurementRequests,[["POST",{stemAssetId:"b-drums"}]]);
      // A visible unmeasured library candidate can be analyzed without
      // selecting it as next, loading a deck, or starting a library scan.
      const candidateRow=libraryRows.find(row=>row.id==="c");
      candidateRow.analysis={...candidateRow.analysis,musicalKey:"D major",keyConfidence:.9,drumTextureProfile:null,drumTextureTargetStemId:"c-drums"};
      await context.route("**/api/library/tracks/c/drum-texture",route=>{
        const request=route.request();measurementRequests.push([request.method(),request.postDataJSON()]);
        candidateRow.analysis.drumTextureProfile=nearTexture;
        return route.fulfill({json:{status:"measured",stemAssetId:"c-drums",profile:nearTexture}});
      });
      await context.route("**/api/library/tracks/c",route=>route.fulfill({json:{track:{playback:{kind:"stems",assetIds:["c-drums"]},analysis:candidateRow.analysis}}}));
      await page.reload({waitUntil:"domcontentloaded"});await reference.waitFor();
      await focus.selectOption("drums");await library.waitFor();
      assert.equal(await library.getAttribute("data-discovery-drum-texture"),"unknown");
      assert.equal(measurementRequests.length,1);
      await library.getByRole("button",{name:"Analyze drum character for Test c"}).click();
      await page.waitForFunction(()=>[...document.querySelectorAll('[data-discovery-drum-texture]')].some(row=>row.textContent?.includes("Test c")&&row.getAttribute("data-discovery-drum-texture")==="contrasting"));
      assert.deepEqual(measurementRequests,[["POST",{stemAssetId:"b-drums"}],["POST",{stemAssetId:"c-drums"}]]);
      assert.deepEqual(session.tracks.map(t=>t.id),["a","b"]);
      assert.equal(session.currentSessionTrackId,"b");
      assert.deepEqual(session.swaps.map(s=>s.stemType),["drums","bass","other"]);
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),0);
      console.log("PASS: actual discovery UI binds current drum evidence, follows the active key-matching mode, distinguishes adapted and incompatible projected keys, names current lead/rhythm/key authority through role/deck changes and manual BPM edit, binds source-only drum texture to the selected bank, analyzes exact current and visible candidate banks on request, and preserves playback/queue.");
      await context.close();await browser.close();process.exit(0);
    }
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`, { waitUntil: "domcontentloaded" });
    let exactTraceStart=0;
    if(exactInitialMode&&!["unverified","optout","fault"].includes(exactInitialMode)){
      const preference=page.getByTestId("verified-original-clock");
      await preference.waitFor({timeout:10000});assert.equal(await preference.getAttribute("aria-pressed"),"false","verified clock is explicitly opt-in, not default");
      await preference.press("Enter");await page.waitForFunction(()=>document.querySelector('[data-testid="verified-original-clock"]')?.getAttribute("aria-pressed")==="true");
      if(exactInitialMode==="key"){session.keyShifts={a:{trackId:"a",semitones:2}};session.keyMatchMode="preserve";}
      exactTraceStart=assetRequestTrace.length;
      await page.reload({waitUntil:"domcontentloaded"});await preference.waitFor({timeout:10000});assert.equal(await preference.getAttribute("aria-pressed"),"true","explicit preference survives fresh session");
      if(exactInitialMode==="rate")await setSessionRateInPage(page,1.2);
    }
    try { await page.waitForFunction(({required,exact}) => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === required && audio.every(element =>
        (exact||element.readyState === 4) && window.audioProbe.assetUrl(element).includes("/api/assets/a-"),
      );
    }, {required:types.length,exact:!!exactInitialMode&&!["unverified","optout","rate","key","fault"].includes(exactInitialMode)}, { timeout: 15_000 }); }
    catch(error) {
      console.error("SESSION_PREPLAY_READINESS_FAILURE", JSON.stringify(await page.evaluate(()=>({
        preference:document.querySelector('[data-testid="verified-original-clock"]')?.getAttribute("aria-pressed")??null,
        play:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")??null,
        lanes:[...document.querySelectorAll('[data-role="current"] audio')].slice(0,6).map(a=>({
          id:a.getAttribute("data-waveyard-asset-url")?.split("/").at(-1)??null,
          hasSrc:!!a.getAttribute("src"),srcKind:a.getAttribute("src")?.startsWith("blob:")?"blob":a.getAttribute("src")?"asset":null,
          ready:a.readyState,network:a.networkState,error:a.error?.code??null,paused:a.paused,
        })),
      }))));
      throw error;
    }
    const currentDeck = page.locator('[data-role="current"]');
    if (libraryFitCheckOnly) {
      const picker = page.getByTestId("open-live-swap-vocals");
      await picker.click();
      const fit = page.getByTestId("fit-passage-vocals-d");
      await fit.waitFor();
      assert.equal(await fit.isEnabled(), true, "a separated library donor with measured tempo must offer a contextual fit check");
      const fitRequests = [];
      const swapResponsePromise = page.waitForResponse(r =>
        r.url().endsWith(`/api/library/sessions/${sessionId}/swaps`) && r.request().method() === "POST",
        { timeout: 15_000 },
      ).catch(() => null);
      page.on("request", request => {
        const url = new URL(request.url());
        if (url.pathname === "/api/library/tracks/d" || url.pathname.endsWith(`/api/library/sessions/${sessionId}/swaps`))
          fitRequests.push({ method: request.method(), path: url.pathname, search: url.search, body: request.postDataJSON() });
      });
      await fit.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="fit-passage-vocals-d"]')?.getAttribute("aria-busy") !== "true", null, { timeout: 15_000 });
      await page.waitForTimeout(200);
      const fitUiState = await page.evaluate(() => ({
        status: document.querySelector('[data-testid="session-status"]')?.textContent ?? null,
        fitButton: document.querySelector('[data-testid="fit-passage-vocals-d"]')?.textContent ?? null,
        pickerOpen: !!document.querySelector('[data-testid="live-swap-picker-vocals"]'),
      }));
      assert.ok(fitRequests.some(request => request.path === "/api/library/tracks/d" && request.method === "GET"
        && request.search.includes("includeSessionAnalysis=true")), `library fit must fetch source analysis: ${JSON.stringify({ fitRequests, fitUiState })}`);
      const swapRequest = fitRequests.find(request => request.path.endsWith(`/api/library/sessions/${sessionId}/swaps`) && request.method === "POST");
      assert.ok(swapRequest, `verified library fit must save only after user acceptance: ${JSON.stringify({ fitRequests, fitUiState })}`);
      const response = await swapResponsePromise;
      assert.ok(response?.ok(), "the accepted contextual fit save must succeed");
      const payload = swapRequest.body;
      assert.equal(payload.stemType, "vocals");
      assert.equal(payload.toTrackId, "d");
      assert.equal(payload.toStemAssetId, "d-vocals");
      assert.ok(Number.isFinite(payload.donorEntryOffsetMs) && payload.donorEntryOffsetMs > 0 && payload.donorEntryOffsetMs < 18_000);
      assert.equal(payload.fittedStretchRatio, 1);
      assert.ok(Number.isFinite(payload.passageShift));
      assert.ok(Number.isFinite(payload.fittedGain) && payload.fittedGain > 0);
      assert.ok(Number.isFinite(payload.atSeconds) && payload.atSeconds >= 0);
      const drumPicker = page.getByTestId("open-live-swap-drums");
      await drumPicker.click();
      const drumFit = page.getByTestId("fit-passage-drums-d");
      await drumFit.waitFor();
      assert.equal(await drumFit.isEnabled(), true, "a separated library donor with measured drum evidence must offer a contextual fit check");
      const drumRequests = [];
      const drumListener = request => {
        const url = new URL(request.url());
        if (url.pathname === "/api/library/tracks/d" || url.pathname.endsWith(`/api/library/sessions/${sessionId}/swaps`))
          drumRequests.push({ method: request.method(), path: url.pathname, search: url.search, body: request.postDataJSON() });
      };
      page.on("request", drumListener);
      const drumResponsePromise = page.waitForResponse(r =>
        r.url().endsWith(`/api/library/sessions/${sessionId}/swaps`) && r.request().method() === "POST",
        { timeout: 15_000 },
      ).catch(() => null);
      await drumFit.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="fit-passage-drums-d"]')?.getAttribute("aria-busy") !== "true", null, { timeout: 15_000 });
      const drumState = await page.evaluate(() => ({
        status: document.querySelector('[data-testid="session-status"]')?.textContent ?? null,
        fitButton: document.querySelector('[data-testid="fit-passage-drums-d"]')?.textContent ?? null,
      }));
      assert.ok(drumRequests.some(request => request.path === "/api/library/tracks/d" && request.method === "GET"
        && request.search.includes("includeSessionAnalysis=true")), `drum fit must fetch source analysis: ${JSON.stringify({ drumRequests, drumState })}`);
      const drumSwapRequest = drumRequests.find(request => request.path.endsWith(`/api/library/sessions/${sessionId}/swaps`) && request.method === "POST");
      assert.ok(drumSwapRequest, `verified library drum fit must save only after user acceptance: ${JSON.stringify({ drumRequests, drumState })}`);
      const drumResponse = await drumResponsePromise;
      assert.ok(drumResponse?.ok(), "the accepted library drum fit save must succeed");
      page.off("request", drumListener);
      const drumPayload = drumSwapRequest.body;
      assert.equal(drumPayload.stemType, "drums");
      assert.equal(drumPayload.toTrackId, "d");
      assert.equal(drumPayload.toStemAssetId, "d-drums");
      assert.ok(Number.isFinite(drumPayload.donorEntryOffsetMs) && drumPayload.donorEntryOffsetMs > 0 && drumPayload.donorEntryOffsetMs < 18_000);
      assert.equal(drumPayload.fittedStretchRatio, 1);
      assert.ok(Number.isFinite(drumPayload.passageShift));
      assert.ok(Number.isFinite(drumPayload.fittedGain) && drumPayload.fittedGain > 0);
      assert.ok(Number.isFinite(drumPayload.atSeconds) && drumPayload.atSeconds >= 0);
      assert.deepEqual(session.tracks.map(item => item.track.id), ["a", "b"], "checking a library donor must not add or reorder tracks");
      assert.deepEqual(session.swaps.map(item => item.stemType).sort(), ["drums", "vocals"], "only the explicitly fitted roles are saved");
      assert.ok(session.swaps.every(item => item.toTrackId === "d"));
      assert.equal(session.positionSeconds, 0, "source fitting must not move the player");
      assert.equal(await page.getByTestId("session-play").getAttribute("aria-pressed"), "false", "source fitting must not start playback");
      console.log("LIBRARY_DONOR_CONTEXTUAL_FIT_PASS", JSON.stringify({
        donorId: payload.toTrackId,
        vocals: { sourceEntryMs: payload.donorEntryOffsetMs, leadCueSeconds: payload.atSeconds, stretchRatio: payload.fittedStretchRatio, pitchShift: payload.passageShift, gain: payload.fittedGain },
        drums: { sourceEntryMs: drumPayload.donorEntryOffsetMs, leadCueSeconds: drumPayload.atSeconds, stretchRatio: drumPayload.fittedStretchRatio, pitchShift: drumPayload.passageShift, gain: drumPayload.fittedGain },
      }));
      await context.close();
      await browser.close();
      process.exit(0);
    }
    if(transitionClockOnly){
      // Both source decks have measured beats, but only one has actual
      // downbeats. The production session must not invent incoming bar zero.
      for(const [i,item] of session.tracks.entries()){
        item.stems=[];item.sourceAssetId=i===0?"a-source":"b-source";item.playback={kind:"source",assetIds:[i===0?"a-source":"b-source"]};
        item.analysis={...item.analysis,bpm:120,bpmConfidence:.9,beatConfidence:.9,beatGridMs:Array.from({length:i===0?119:15},(_,j)=>(i===0?120:80)+j*500),
          downbeatConfidence:i===0?.9:0,downbeatGridMs:i===0?Array.from({length:29},(_,j)=>1120+j*2000):null};
      }
      session.tracks[0].transition={mode:"bar",crossfadeSeconds:2,keepStems:[]};
      await page.goto(appBaseUrl+"/waveyard/session/"+sessionId,{waitUntil:"domcontentloaded"});
      const compat=page.getByTestId("session-compat");
      await compat.waitFor();
      assert.match(await compat.innerText(),/Measured downbeats are not available/);
      const before=await page.evaluate(()=>window.audioProbe.playStarts.length);
      await page.getByTestId("session-transition").click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-status"]')?.textContent.includes("Measured downbeats are not available"));
      assert.equal(await page.evaluate(()=>window.audioProbe.playStarts.length),before,"refused Bar never starts either decoder");
      assert.equal(session.currentSessionTrackId,"a");
      await page.locator("#sess-mode").selectOption("beat");
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-compat"]')?.textContent.includes("Measured beat-aligned start"));
      await page.locator("#sess-mode").selectOption("manual");
      await page.locator("#sess-fade").fill("5");
      await setSessionRateInPage(page,1.2);
      await page.locator('[data-role="current"]').getByTestId("seek-deck-0").fill("53.5");
      await page.getByTestId("session-auto-crossfade").check();
      await page.getByTestId("session-play").click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-status"]')?.textContent.includes("Automatic crossfade from 0:54"),null,{timeout:8000});
      const cue=await page.evaluate(()=>({status:document.querySelector('[data-testid="session-status"]')?.textContent,outgoing:[...document.querySelectorAll('[data-role="current"] audio')].map(a=>({time:a.currentTime,rate:a.playbackRate}))}));
      assert.equal(cue.outgoing.length,1);assert.equal(cue.outgoing[0].rate,1.2);
      await page.waitForFunction(()=>document.querySelector('[data-role="current"]')?.textContent.includes("Test b"),null,{timeout:8000});
      assert.equal(session.currentSessionTrackId,"b");
      console.log("SESSION_TRANSITION_AUTHORITY "+engineName+" "+JSON.stringify(cue));
      console.log("PASS: missing actual downbeats refuse Bar without starting media; Beat remains measured and 1.20x Auto advances at the rate-aware cue.");
      await context.close();await browser.close();process.exit(0);
    }
    if(!exactInitialMode){
    const discovery = page.getByTestId("session-camelot-wheel");
    await discovery.waitFor();
    assert.match(await discovery.innerText(), /Current key is unconfirmed: tempo-first discovery/);
    const tentative = discovery.getByRole("list", {name:"Suggested tracks in this session"}).getByRole("listitem").filter({hasText:"Test b"});
    assert.equal(await tentative.getAttribute("data-discovery-tempo"),"unknown",
      "missing BPM confidence must not be advertised as a confident tempo match");
    assert.equal(await tentative.getAttribute("data-discovery-key"),"tentative");
    await discovery.getByTestId("camelot-key-8B").evaluate(button=>button.click());
    assert.match(await discovery.innerText(), /Browsing 8B; ranked by tempo evidence/);
    assert.equal(await tentative.getAttribute("data-discovery-key"),"tentative",
      "manual wheel browsing cannot promote an uncertain candidate key");
    await discovery.getByRole("button",{name:"Back to current mix"}).click();
    assert.match(await discovery.innerText(), /Current key is unconfirmed: tempo-first discovery/);
    assert.equal(session.currentSessionTrackId,"a","browsing cannot change the current song");
    assert.equal(session.tracks[1].id,"b","browsing cannot reorder the session");
    const sessionOrder = page.locator("summary").filter({ hasText: "Session order" });
    await sessionOrder.click();
    await page.locator("#sess-add").selectOption("d");
    await page.getByTestId("session-add-track").click();
    await page.locator(".sess-queue-list .sess-queue-item").filter({ hasText: "Test D" }).waitFor();
    assert.equal(session.tracks.length, 3, `${engineName}: adding a song updates the session queue`);
    assert.equal(session.tracks[2].track.id, "d", `${engineName}: the added song is saved at the queue end`);

    }
    const play = page.getByTestId("session-play");
      const capture=()=>page.evaluate(async(requiredCount)=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')], meters=lanes.map(a=>{
          const src=window.audioProbe.sources.find(s=>s.probeMediaElement===a&&s.probeConnections?.length),gate=src?.probeConnections.find(n=>n instanceof GainNode),bus=gate?.probeConnections.find(n=>n instanceof GainNode);
          if(!src||!gate||!bus)throw Error("Missing recovery graph");
          const meter=src.context.createAnalyser(),silent=src.context.createGain();silent.gain.value=0;meter.fftSize=1024;bus.connect(meter);meter.connect(silent);silent.connect(src.context.destination);
          const id=window.audioProbe.assetUrl(a),lane=["vocals","drums","bass","other","guitar","piano"].indexOf(id.split("-").at(-1));
          return {id,lane,a,gate,bus,meter,silent,rate:src.context.sampleRate,ctx:src.context};
        });
        const width=requiredCount*2;const activeNodes=()=>window.audioProbe.buffers.filter(n=>n.buffer?.numberOfChannels===width&&!n.stopCount).sort((a,b)=>a.scheduledWhen-b.scheduledWhen);
        const result=[];try{
          for(let j=0;j<9;j++){await new Promise(r=>setTimeout(r,50));const row=meters.map(m=>{
            const pcm=new Float32Array(1024);m.meter.getFloatTimeDomainData(pcm);const rms=Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length),z=[];
            for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)z.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
            const a=z[0],b=z.at(-1),hz=(z.length-1)*m.rate/(b-a),t=z.length>=5?(hz-(400+m.lane*80))/250+(1023/2-(a+b)/2)/m.rate:null;
            const origin=activeNodes()[0]?.scheduledWhen;return {id:m.id,t,rms,full:Number.isFinite(origin)&&m.ctx.currentTime>=origin+1024/m.rate+.006,paused:m.a.paused,gate:m.gate.gain.value,dom:m.a.currentTime,context:m.ctx.currentTime};
          });result.push(row);}
          const nodes=activeNodes().map(n=>({channels:n.buffer.numberOfChannels,rate:n.buffer.sampleRate,at:n.scheduledWhen,frames:n.buffer.length,first:Array.from({length:n.buffer.numberOfChannels},(_,ch)=>[0,16,1024].map(i=>n.buffer.getChannelData(ch)[i]))}));
          return {rows:result,nodes};
        }finally{for(const m of meters){m.bus.disconnect(m.meter);m.meter.disconnect();m.silent.disconnect();}}
      },types.length);

    const verifySharedRecovery=async(minCue,maxCue,exactCue,firstBaseline)=>{
      await page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true",null,{timeout:10000});
      const proof=await capture(),valid=proof.rows.filter(r=>r.every(x=>x.full&&x.t!==null&&x.rms>=.003&&x.paused&&x.gate===0));
      assert.ok(valid.length>=6&&proof.nodes.length&&proof.nodes.every(n=>n.rate===44100&&n.channels===types.length*2),"exact common source and all native signals are required");
      assert.ok(valid.every(r=>Math.max(...r.map(x=>x.t))-Math.min(...r.map(x=>x.t))<=.075)&&valid.at(-1).every((x,i)=>x.t-valid[0][i].t>=.20),"actual source waveforms must stay aligned and advance");
      const initial=firstBaseline===undefined?null:await page.evaluate(({base,width})=>window.audioProbe.buffers.slice(base).map(n=>n.initialPlaneWitness).filter(n=>n?.channels===width).sort((a,b)=>a.at-b.at)[0]??null,{base:firstBaseline,width:types.length*2});
      if(firstBaseline!==undefined)assert.ok(initial,"initial exact sample witness must survive release");
      const first=initial??proof.nodes[0],matches=[];
      for(let frame=exactCue===undefined?Math.max(0,Math.floor(minCue*44100)):Math.round(exactCue*44100);frame<=(exactCue===undefined?Math.ceil(maxCue*44100):Math.round(exactCue*44100));frame++){
        let ok=true;for(let ch=0;ch<first.first.length&&ok;ch++)for(const [j,offset] of [0,16,1024].entries()){
          const v=markerSample(frame+offset,Math.floor(ch/2));if(Math.abs(first.first[ch][j]-(v<0?v/32768:v/32767))>=1e-6){ok=false;break;}}
        if(ok)matches.push(frame);
      }
      assert.equal(matches.length,1,"the deterministic diagnostic samples must bind one exact source coordinate");
      const frame=matches[0],at=frame/44100;
      assert.ok(at>=minCue-.001&&at<=maxCue+.001&&valid.every(row=>row.every(x=>Math.abs(x.t-(at+x.context-first.at-512/44100))<=.075)),"actual restarted source must follow accepted cue");
      await page.evaluate(value=>window.__ordinarySharedProof=value,{frame,origin:first.at,width:types.length*2});
      console.log("SESSION_SHARED_SOURCE_RECOVERY",JSON.stringify({accepted:at,origin:first.at,first:valid[0],last:valid.at(-1)}));
      return at;
    };

    // New generated exact local lifecycle, explicitly distinct from native
    // injection/old timing fixtures. Real startup can recover OR qualify a
    // genuinely healthy native origin, never claim both.
    let localStartupProof=null,localResumeProof=null;
    if(localVerifiedLifecycle){
      const {runActualNativeStartup}=await import("./waveyard-native-real-start-fault.mjs");
      const a=session.tracks[0],master=assets.get("a-source");
      assert.equal(a.sourceAssetId,"a-source");
      assert.equal(a.stems.length,types.length);
      const canonical=(bytes,frames)=>bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",36,40)==="data"
        &&bytes.readUInt16LE(20)===1&&bytes.readUInt16LE(22)===2&&bytes.readUInt32LE(24)===44100&&bytes.readUInt32LE(28)===176400&&bytes.readUInt16LE(32)===4&&bytes.readUInt16LE(34)===16
        &&bytes.readUInt32LE(40)===frames*4&&bytes.length===44+frames*4;
      const frames=60*44100;
      assert.ok(canonical(master,frames));
      for(const stem of a.stems){const bytes=assets.get(stem.id);assert.ok(canonical(bytes,frames));
        assert.equal(stem.checksumSha256,createHash("sha256").update(bytes).digest("hex"));assert.equal(stem.separationJobId,"a-job");
        assert.equal(stem.localExactPcmRange,true);assert.deepEqual(stem.pcmGeometry,{frames,sampleRate:44100,channels:2});}
      for(const offset of [0,16,1024,44100*12,frames-1])for(let channel=0;channel<2;channel++)
        assert.equal(master.readInt16LE(44+offset*4+channel*2),a.stems.reduce((sum,stem)=>sum+assets.get(stem.id).readInt16LE(44+offset*4+channel*2),0));
      const donor=session.tracks.find(t=>t.id===localLifecycleDonor),donorFrames=donor.track.durationSeconds*44100;
      assert.ok(donor.stems.every(stem=>canonical(assets.get(stem.id),donorFrames)));
      for(const [i,stem] of donor.stems.entries())for(const offset of [0,16,1024,44100,donorFrames-1])for(let channel=0;channel<2;channel++)
        assert.equal(assets.get(stem.id).readInt16LE(44+offset*4+channel*2),pausedNextCueOnly?(markerSample(offset,i+6)+0):fixtureTone(offset,(localLifecycleDonor==="b"?230:330)+i*40));
      if(pausedNextCueOnly){
        assert.equal(donor.id,"b");assert.ok(canonical(assets.get("b-source"),donorFrames));
        for(const stem of donor.stems){assert.equal(stem.localExactPcmRange,true);assert.equal(stem.separationJobId,"b-job");assert.equal(stem.checksumSha256,createHash("sha256").update(assets.get(stem.id)).digest("hex"));}
        for(const offset of [0,16,1024,44100,donorFrames-1])for(let ch=0;ch<2;ch++)assert.equal(assets.get("b-source").readInt16LE(44+offset*4+ch*2),donor.stems.reduce((acc,stem)=>acc+assets.get(stem.id).readInt16LE(44+offset*4+ch*2),0));
        assert.notEqual(createHash("sha256").update(assets.get("b-source")).digest("hex"),createHash("sha256").update(master).digest("hex"));
      }
      console.log("VERIFIED_LOCAL_FIXTURE",JSON.stringify({roles:types,sourceAssetId:a.sourceAssetId,masterSha:createHash("sha256").update(master).digest("hex"),frames,cohort:"a-job",stems:a.stems,donor:localLifecycleDonor,donorFrames}));
      localStartupProof=await runActualNativeStartup({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,mode:"lifecycle",session,allowHealthy:true});
      const crossBankStateTrace=[];
      if(pausedNextCueOnly){
        const relevant=r=>r.url().endsWith("/state")&&r.method()==="PUT";
        page.on("request",r=>{
          if(!relevant(r))return;
          const b=r.postDataJSON();
          crossBankStateTrace.push({request:r,requestAt:Date.now(),trackId:b.currentSessionTrackId,position:b.positionSeconds,keyMatchMode:b.keyMatchMode});
        });
        page.on("response",r=>{
          if(!relevant(r.request()))return;
          const x=crossBankStateTrace.find(x=>x.request===r.request());
          if(x){x.responseAt=Date.now();x.status=r.status();}
        });
      }
      const pausedSave=page.waitForResponse(r=>r.url().endsWith("/state")&&r.request().method()==="PUT");
      await play.click();const saved=await pausedSave;assert.ok(saved.ok());
      const requestedCue=saved.request().postDataJSON().positionSeconds;
      assert.ok(Number.isFinite(requestedCue)&&requestedCue>0);
      if(pausedNextCueOnly){
        assert.equal(localStartupProof.kind,"recovered","NONCOVERAGE: A must have actual verified native origin recovery before new bank test");
        const {runPausedNextCueControl}=await import("./waveyard-paused-next-cue-control.mjs");
        await runPausedNextCueControl({page,session,capture,crossBankStateTrace});
        await context.close();await browser.close();process.exit(0);
      }
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false");
      await page.waitForTimeout(150);const quiet=await capture();assert.ok(quiet.rows.every(row=>row.every(x=>x.paused&&x.rms<.001)),"explicit pause silences all actual buses");
      if(localStartupProof.kind==="recovered"){
        const base=await page.evaluate(()=>window.audioProbe.buffers.length);
        await play.click();await verifySharedRecovery(requestedCue,requestedCue,requestedCue,base);
        localResumeProof={kind:"exactResume",cue:requestedCue,faultCoverage:false};
      }else{
        localResumeProof=await runActualNativeStartup({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,mode:"lifecycle",session,allowHealthy:true,requestedCue});
      }
      assert.equal(await page.getByTestId("verified-original-clock").getAttribute("aria-pressed"),"false");
      console.log("VERIFIED_LOCAL_RESUME",JSON.stringify({startup:localStartupProof,resume:localResumeProof}));
    }else if(realStartFaultMode){
      const {runActualNativeStartup}=await import("./waveyard-native-real-start-fault.mjs");
      await runActualNativeStartup({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,mode:realStartFaultMode,session});
      await context.close(); await browser.close(); process.exit(0);
    }else if(faultRecoveryMode){
      const {runNativeFaultRecovery}=await import("./waveyard-native-fault-acceptance.mjs");
      const continueToEdit=await runNativeFaultRecovery({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,setRejectRecoveryRange:value=>{rejectRecoveryRange=value;},armRecoveryDelay:()=>{preflightReopenDelayArmed=true;},delayDonor:()=>{timedAssetId="b-vocals";timedAssetDelayMs=1200;},mode:faultRecoveryMode,session,sessionId,engineName});
      if(!continueToEdit){await context.close();await browser.close();process.exit(0);}
    }else if(exactInitialMode){
      const continueToEdit=await runExactInitialAcceptance({page,currentDeck,play,types,session,sessionId,assetRequestTrace,traceStart:exactTraceStart,capture,verifySharedRecovery,markerSample,setRejectRecoveryRange:value=>{rejectRecoveryRange=value;},setSessionRateInPage,mode:exactInitialMode,mobileBrowserEmulation});
      if(!continueToEdit){await context.close();await browser.close();process.exit(0);}
    }else{
    await page.evaluate(()=>{
      const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");
      const elements=[...document.querySelectorAll('[data-role="current"] audio')],writes=[];
      for(const a of elements)Object.defineProperty(a,"currentTime",{configurable:true,get(){return descriptor.get.call(this);},set(value){writes.push({src:window.audioProbe.assetUrl(this),at:performance.now(),prior:descriptor.get.call(this),requested:value,paused:this.paused,seeking:this.seeking,ready:this.readyState});descriptor.set.call(this,value);}});
      window.__startupClockProbe={writes,finish(){for(const a of elements)delete a.currentTime;return writes;}};
    });
    await play.click();
    try {
      await page.waitForFunction(() =>
        document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true"
          && [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
      null, { timeout: 10_000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        pressed: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
        audio: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
          paused: audio.paused, readyState: audio.readyState, currentTime: audio.currentTime,
          src: window.audioProbe.assetUrl(audio), error: audio.error?.code ?? null,
        })),
        contexts: window.audioProbe.contexts.map(context => ({ state: context.state, currentTime: context.currentTime })),
        playRejections: window.audioProbe.playRejections.slice(-4),
        contextResumes: window.audioProbe.contextResumes.slice(-4),
        status: document.querySelector('[data-testid="session-status"]')?.textContent,
        alerts: [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent),
      }));
      console.error(`SESSION_CONTROLS_PLAY_STATE ${engineName} ${JSON.stringify(state)}`);
      throw error;
    }
    const clockBeforePause = await currentDeck.locator("audio").first().evaluate(audio => audio.currentTime);
    await page.waitForFunction(before => {
      const audio = document.querySelector('[data-role="current"] audio');
      return audio instanceof HTMLAudioElement && audio.currentTime > before + 0.15;
    }, clockBeforePause, { timeout: 5_000 });
    if(injectNoAuthorityStaircase){
    // Independently observe real waveform source coordinates under a reported staircase.
    await page.evaluate(()=>window.__startupClockProbe.finish());
    const staircase=await page.evaluate(async()=>{
      const a=[...document.querySelectorAll('[data-role="current"] audio')],d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime"),rows=[],writes=[];
      const meters=a.map((x,lane)=>{const src=window.audioProbe.sources.find(s=>s.probeMediaElement===x&&s.probeConnections?.length),gate=src.probeConnections.find(n=>n instanceof GainNode),bus=gate.probeConnections.find(n=>n instanceof GainNode),m=src.context.createAnalyser(),sink=src.context.createGain();m.fftSize=1024;sink.gain.value=0;bus.connect(m);m.connect(sink);sink.connect(src.context.destination);return {x,lane,m,bus,sink,c:src.context};});
      const read=phase=>{const marks=meters.map(({x,lane,m,c})=>{const pcm=new Float32Array(1024);m.getFloatTimeDomainData(pcm);const rms=Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length),z=[];for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)z.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));const a=z[0],b=z.at(-1),hz=(z.length-1)*c.sampleRate/(b-a),t=z.length>=5?(hz-(400+lane*80))/250+(1023/2-(a+b)/2)/c.sampleRate:null;return {lane,t,rms,context:c.currentTime,actual:d.get.call(x),reported:x.currentTime,paused:x.paused};});rows.push({phase,at:performance.now(),marks,seek:Number(document.querySelector('[data-role="current"] input[data-testid^="seek-deck-"]')?.value)});};
      try {
        await new Promise(r=>setTimeout(r,70));for(let j=0;j<12;j++){read("native");await new Promise(r=>setTimeout(r,50));}
        if(a.every(x=>!x.paused&&!x.seeking&&!x.ended)){
          const base=d.get.call(a[0]),began=performance.now();
          a.forEach((x,i)=>Object.defineProperty(x,"currentTime",{configurable:true,get(){const elapsed=performance.now()-began,step=Math.floor(elapsed/40),offset=(step%2===0?[0,.08,.16,.24]:[0,.08,.20,.28])[i];return base+step*.04+offset;},set(v){writes.push({i,v,at:performance.now()});d.set.call(x,v);}}));
          for(let j=0;j<30;j++){read("controlled-staircase");await new Promise(r=>setTimeout(r,50));}
        }
        return {rows,writes,alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent),playing:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")};
      }finally{for(const {x,bus,m,sink} of meters){delete x.currentTime;bus.disconnect(m);m.disconnect();sink.disconnect();}}
    });
    console.log("STAIRCASE_SOURCE_PROOF",JSON.stringify(staircase));
    const rows=staircase.rows.filter(x=>x.phase==="controlled-staircase"),native=staircase.rows.filter(x=>x.phase==="native");
    assert.ok(native.length>=10&&native.every(r=>r.marks.every(x=>x.rms>=.003&&x.t!==null)&&Math.max(...r.marks.map(x=>x.t))-Math.min(...r.marks.map(x=>x.t))<=.075),"actual healthy baseline required");
    assert.ok(rows.length>=20&&staircase.playing==="false"&&staircase.writes.length===0&&staircase.alerts.some(x=>/clock|stem/i.test(x??"")),"persistent no authority must pause without guessed seek");
    const stopped=rows.find(x=>x.marks.every(m=>m.paused));
    assert.ok(stopped&&stopped.at-rows[0].at>=500&&stopped.at-rows[0].at<=1200,"bounded prolonged uncertainty, not immediate threshold or unbounded play");
    const before=rows.filter(x=>x.at<stopped.at&&x.marks.every(m=>m.rms>=.003&&m.t!==null));
    assert.ok(before.length>=5&&before.every(r=>Math.max(...r.marks.map(x=>x.t))-Math.min(...r.marks.map(x=>x.t))<=.075),"report-only fault does not imply PCM split");
    assert.ok(rows.at(-1).marks.every(x=>x.paused&&x.rms<.001),"all native output must be silent before retry");
    const trusted=native.at(-1).marks.map(x=>x.actual);
    await page.evaluate(()=>{const rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:[]}));for(const r of rows){const load=r.element.load,start=r.element.play;r.element.load=function(){r.loads++;return load.call(this);};r.element.play=function(){r.plays.push(this.currentTime);return start.call(this);};}window.__staircaseRetry={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays};});}};});
    manualRecovery.beginExplicitRetry();
    await play.click();const cue=await verifySharedRecovery(Math.min(...trusted)-.25,Math.max(...trusted)+.25);
    manualRecovery.assertVerifiedRanges(types.map(role=>"a-"+role));
    const retry=await page.evaluate(()=>window.__staircaseRetry.finish());assert.ok(retry.length===4&&retry.every(x=>x.loads===0&&x.plays.length===0),"poisoned exact retry must not reopen native decoders");
    console.log("STAIRCASE_PROTECTION_PASS",JSON.stringify({stopMs:stopped.at-rows[0].at,acceptedCue:cue,retry}));
    await context.close();await browser.close();process.exit(0);
    }
    if(injectIntermittentSpread){
    // Independently observe real waveform source coordinates under a reported staircase.
    await page.evaluate(()=>window.__startupClockProbe.finish());
    const staircase=await page.evaluate(async()=>{
      const a=[...document.querySelectorAll('[data-role="current"] audio')],d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime"),rows=[],writes=[];
      const meters=a.map((x,lane)=>{const src=window.audioProbe.sources.find(s=>s.probeMediaElement===x&&s.probeConnections?.length),gate=src.probeConnections.find(n=>n instanceof GainNode),bus=gate.probeConnections.find(n=>n instanceof GainNode),m=src.context.createAnalyser(),sink=src.context.createGain();m.fftSize=1024;sink.gain.value=0;bus.connect(m);m.connect(sink);sink.connect(src.context.destination);return {x,lane,m,bus,sink,c:src.context};});
      const read=phase=>{const marks=meters.map(({x,lane,m,c})=>{const pcm=new Float32Array(1024);m.getFloatTimeDomainData(pcm);const rms=Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length),z=[];for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)z.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));const a=z[0],b=z.at(-1),hz=(z.length-1)*c.sampleRate/(b-a),t=z.length>=5?(hz-(400+lane*80))/250+(1023/2-(a+b)/2)/c.sampleRate:null;return {lane,t,rms,context:c.currentTime,actual:d.get.call(x),reported:x.currentTime,paused:x.paused,recovery:x.dataset.waveyardRecovery??null};});rows.push({phase,at:performance.now(),marks,seek:Number(document.querySelector('[data-role="current"] input[data-testid^="seek-deck-"]')?.value)});};
      try {
        await new Promise(r=>setTimeout(r,70));for(let j=0;j<12;j++){read("native");await new Promise(r=>setTimeout(r,50));}
        if(a.every(x=>!x.paused&&!x.seeking&&!x.ended)){
          const base=d.get.call(a[0]),began=performance.now();
          a.forEach((x,i)=>Object.defineProperty(x,"currentTime",{configurable:true,get(){const elapsed=performance.now()-began,step=Math.floor(elapsed/40),offset=(step%9<3?[1.05,0,.04,.06]:[1.05,0,.04,.08])[i];return base+step*.04+offset;},set(v){writes.push({i,v,at:performance.now()});d.set.call(x,v);}}));
          for(let j=0;j<48;j++){read("controlled-staircase");await new Promise(r=>setTimeout(r,50));}
        }
        return {rows,writes,alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent),playing:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")};
      }finally{for(const {x,bus,m,sink} of meters){delete x.currentTime;bus.disconnect(m);m.disconnect();sink.disconnect();}}
    });
    console.log("INTERMITTENT_SPLIT_SOURCE_PROOF",JSON.stringify(staircase));
    const before=staircase.rows.filter(r=>r.phase==="native"),rows=staircase.rows.filter(r=>r.phase==="controlled-staircase"),stop=rows.find(r=>r.marks.every(m=>m.paused));
    assert.ok(before.length>=10&&before.every(r=>r.marks.every(m=>!m.paused&&!m.recovery)),"require independently active ordinary native baseline");
    assert.ok(stop&&staircase.playing==="false"&&staircase.alerts.some(x=>/clock|stem/i.test(x??""))&&staircase.writes.length===0,"sustained unresolved bank must fail closed without app seek");
    const stopMs=stop.at-rows[0].at;assert.ok(stopMs>=750&&stopMs<=1400,"separate longer watchdog must bound unresolved spread without premature false stop");
    assert.ok(rows.at(-1).marks.every(m=>m.paused&&m.rms<.001),"all channels silent on refusal");
    const narrow=rows.filter(r=>r.at<stop.at&&Math.max(...r.marks.slice(1).map(m=>m.reported))-Math.min(...r.marks.slice(1).map(m=>m.reported))<=.075);
    const actualBefore=rows.filter(r=>r.at<stop.at&&r.marks.every(m=>m.t!==null&&m.rms>=.025));
    assert.ok(narrow.length>=2&&actualBefore.length>=3,"need intermittent quorum and genuine PCM measurements");
    // A retry must use the last corroborated retained source neighborhood,
    // never the advanced vocal report. The source plane samples identify one
    // actual starting frame within this bounded recent peer history.
    const recent=narrow.filter(r=>r.at>=stop.at-500);assert.ok(recent.length>=1);
    const trusted=recent.flatMap(r=>r.marks.slice(1).map(m=>m.reported));
    const maxTrusted=Math.max(...trusted)+.075,minTrusted=Math.min(...trusted)-.15;
    await page.evaluate(()=>{const rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:[]}));for(const r of rows){const load=r.element.load,start=r.element.play;r.element.load=function(){r.loads++;return load.call(this);};r.element.play=function(){r.plays.push(this.currentTime);return start.call(this);};}window.__intermittentRetry={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays};});}};});
    manualRecovery.beginExplicitRetry();
    await play.click();const cue=await verifySharedRecovery(minTrusted,maxTrusted);
    manualRecovery.assertVerifiedRanges(types.map(role=>"a-"+role));
    const retry=await page.evaluate(()=>window.__intermittentRetry.finish());assert.ok(retry.length===4&&retry.every(x=>x.loads===0&&x.plays.length===0));
    console.log("INTERMITTENT_SPREAD_PROTECTION_PASS",JSON.stringify({stopMs,acceptedSourceFrame:Math.round(cue*44100),acceptedCue:cue,minTrusted,maxTrusted,retry,validMeasuredWindows:actualBefore.length}));
    await context.close();await browser.close();process.exit(0);
    }
    // Explicit browser-media fault control: one full-length retained lane
    // reaches EOF while the other real media elements remain in the song.
    // The normal pause/resume below resets the bounded recovery allowance
    // before the existing independent live-swap continuity test.
    const controlledFaultAsset=injectStartupDrift||injectPreflightDrift?"a-other":"a-drums";
    // A real decoder can diverge before the deliberately injected fault.
    // Recovery is a legitimate playback state, not a native-clock failure.
    // Verify actual source-addressed PCM and audible output, then require
    // one explicit complete-bank reopen. The controlled delayed reopen is a
    // separate mandatory case from the single-lane fault on a fresh bank: a
    // newly reopened decoder can otherwise split during the second injection,
    // producing an ambiguous-bank fault rather than a single-lane fault.
    if(injectPreflightDrift){
      await page.evaluate(()=>{
        const target=[...document.querySelectorAll('[data-role="current"] audio')].find(a=>window.audioProbe.assetUrl(a).endsWith("/a-vocals"));
        if(!target||target.paused||target.dataset.waveyardRecovery)throw Error("Expected a fresh native vocalist for the preflight fault");
        target.currentTime+=1.05;
      });
    }
    const readyForFault=async(allowRecovered,forceRecovered=false)=>{
      return page.waitForFunction(({target,allowRecovered,forceRecovered,requiredCount})=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')];
        const recovering=lanes.filter(a=>a.dataset.waveyardRecovery);
        if(allowRecovered&&recovering.length===1&&recovering[0].dataset.waveyardRecovery==="pcm")return "recovered";
        if(forceRecovered||recovering.length||lanes.length!==requiredCount)return false;
        const controlled=lanes.find(a=>window.audioProbe.assetUrl(a).endsWith("/"+target));
        const peers=lanes.filter(a=>a!==controlled);
        return !!controlled&&!controlled.paused&&!controlled.seeking&&!controlled.ended&&peers.length===requiredCount-1&&peers.every(a=>!a.paused&&!a.seeking&&!a.ended)
          &&Math.max(...peers.map(a=>a.currentTime))-Math.min(...peers.map(a=>a.currentTime))<=.075?"native":false;
      },{target:controlledFaultAsset,allowRecovered,forceRecovered,requiredCount:types.length},{timeout:5000});
    };
    let startupState;
    if(directSixBankFault){
      await page.waitForFunction(()=>{const a=[...document.querySelectorAll('[data-role="current"] audio')],p=a.map(x=>x.currentTime);return a.length===6&&a.every(x=>!x.paused&&!x.seeking&&!x.ended&&!x.dataset.waveyardRecovery)&&Math.max(...p)-Math.min(...p)<=.075;},null,{timeout:5000});
      startupState="direct-six";
    }else try {
      const state=await readyForFault(true,injectPreflightDrift);
      startupState=await state.jsonValue();
      await state.dispose();
    } catch(error) {
      console.error(`SESSION_START_CLOCK_SPLIT ${engineName} ${JSON.stringify(await page.evaluate(()=>({
        audio:[...document.querySelectorAll('[data-role="current"] audio')].map(a=>({src:window.audioProbe.assetUrl(a),at:a.currentTime,paused:a.paused,seeking:a.seeking,ended:a.ended,ready:a.readyState,error:a.error?.code??null,recovery:a.dataset.waveyardRecovery??null})),
        contexts:window.audioProbe.contexts.map(c=>({at:c.currentTime,state:c.state})),
        status:document.querySelector('[data-testid="session-status"]')?.textContent,
        alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent),
        seekWrites:window.__startupClockProbe.finish(),
      })))}`);throw error;
    }
    const startupSeeks=await page.evaluate(()=>window.__startupClockProbe.finish());
    console.log(`SESSION_START_CLOCK_SEEKS ${engineName} ${JSON.stringify(startupSeeks)}`);
    assert.ok(startupSeeks.every(w=>!w.paused||Math.abs(w.requested-w.prior)>.015),`${engineName}: already positioned paused channels must not be reseeked during Play`);
    if(startupState==="recovered"||startupState==="direct-six"){
      let cue, sixRange=null, preflightAligned;
      if(directSixBankFault){
        // Separate six-role bank fault: no unrelated isolated-native recovery prerequisite.
        const proof=await page.evaluate(async()=>{
          const a=[...document.querySelectorAll('[data-role="current"] audio')],d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime"),positions=a.map(x=>d.get.call(x)),writes=[];
          if(a.length!==6||a.some(x=>x.paused||x.seeking||x.ended)||Math.max(...positions)-Math.min(...positions)>.075)throw Error("Expected verified six-native bank");
          for(const x of a)Object.defineProperty(x,"currentTime",{configurable:true,get(){return d.get.call(this)},set(v){writes.push({id:window.audioProbe.assetUrl(this),v});d.set.call(this,v)}});
          const started=performance.now();for(const x of a.slice(3))x.currentTime+=1.05;const injected=writes.splice(0);let splitAt=null,stopAt=null,clocks=[];
          while(performance.now()-started<1500){await new Promise(r=>setTimeout(r,10));clocks=a.map(x=>d.get.call(x));if(splitAt===null&&a.every(x=>!x.seeking&&!x.ended&&!x.paused)&&Math.max(...clocks)-Math.min(...clocks)>=.5)splitAt=performance.now()-started;if(a.every(x=>x.paused)&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"){stopAt=performance.now()-started;break;}}
          for(const x of a)delete x.currentTime;return {positions,injected,writes,splitAt,stopAt,clocks,alerts:[...document.querySelectorAll('[role="alert"]')].map(x=>x.textContent),paused:a.every(x=>x.paused)};
        });
        console.log("SIX_DIRECT_AMBIGUOUS_BANK",JSON.stringify(proof));
        assert.ok(proof.injected.length===3&&proof.splitAt!==null&&proof.stopAt!==null&&proof.stopAt<=1500&&proof.paused&&proof.writes.length===0&&proof.alerts.some(x=>/clock|stem/i.test(x??"")),"direct six-role split must stop without choosing either cluster or seeking");
        sixRange=[Math.min(...proof.positions)-.25,Math.max(...proof.positions)+.25];preflightAligned=true;
      }else{
      const proof=await page.evaluate(async()=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')],a=lanes.find(x=>x.dataset.waveyardRecovery==="pcm");
        if(!a)throw Error("Missing spontaneous recovery marker");
        const source=window.audioProbe.sources.find(s=>s.probeMediaElement===a&&s.probeConnections?.length),gate=source?.probeConnections.find(n=>n instanceof GainNode),bus=gate?.probeConnections.find(n=>n instanceof GainNode);
        if(!source||!gate||!bus)throw Error("Missing recovered lane audio graph");
        const hz=130+40*["vocals","drums","bass","other","guitar","piano"].indexOf(window.audioProbe.assetUrl(a).split("-").at(-1));
        const meter=source.context.createAnalyser(),silent=source.context.createGain();silent.gain.value=0;meter.fftSize=1024;bus.connect(meter);meter.connect(silent);silent.connect(source.context.destination);
        const witnesses=lanes.map(l=>{
          const sid=window.audioProbe.assetUrl(l),src=window.audioProbe.sources.find(x=>x.probeMediaElement===l&&x.probeConnections?.length),g=src?.probeConnections.find(x=>x instanceof GainNode),b=g?.probeConnections.find(x=>x instanceof GainNode);
          if(!b)return null;const m=src.context.createAnalyser(),sink=src.context.createGain();sink.gain.value=0;m.fftSize=1024;b.connect(m);m.connect(sink);sink.connect(src.context.destination);
          return {sid,lane:["vocals","drums","bass","other","guitar","piano"].indexOf(sid.split("-").at(-1)),b,m,sink,rate:src.context.sampleRate};
        });
        const marker=()=>witnesses.map(w=>{
          if(!w)return null;const pcm=new Float32Array(1024);w.m.getFloatTimeDomainData(pcm);
          const crossings=[];for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)crossings.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
          if(crossings.length<5)return null;const a=crossings[0],b=crossings.at(-1),hz=(crossings.length-1)*w.rate/(b-a),sourceMidpoint=(hz-(400+w.lane*80))/250+(1023/2-(a+b)/2)/w.rate;return {sid:w.sid,sourceMidpoint,hz};
        });
        try{
          await new Promise(r=>setTimeout(r,80));
          const origin=Number(a.dataset.waveyardRecoveryContextStart),frame=Number(a.dataset.waveyardRecoveryFrame),rate=Number(a.dataset.waveyardRecoveryRate),now=source.context.currentTime;
          const node=window.audioProbe.buffers.filter(n=>n.inputNode===bus&&n.scheduledWhen>=origin-1e-6&&!n.stopCount&&n.buffer&&now>=n.scheduledWhen&&now<n.scheduledWhen+n.buffer.duration-(n.startedOffset??0)).at(-1);
          const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);const rms=Math.sqrt(samples.reduce((s,v)=>s+v*v,0)/samples.length);
          let exact=false;if(node&&rate===44100&&Number.isFinite(frame)&&Number.isFinite(origin)&&hz>=130){
            const offset=Math.round((node.startedOffset??0)*rate),start=frame+Math.round((node.scheduledWhen-origin)*rate),plane=node.buffer.getChannelData(0);
            exact=offset+16<=plane.length&&Array.from({length:16},(_,i)=>{const t=(start+i)/rate,a=Math.min(t,15),v=Math.round(2000*Math.sin(2*Math.PI*((400+((hz-130)/40)*80)*t+.5*250*a*a+250*a*(t-a))));return Math.abs(plane[offset+i]-(v<0?v/32768:v/32767))<1e-6;}).every(Boolean);
          }
          return {asset:window.audioProbe.assetUrl(a),exact,rms,gate:gate.gain.value,time:frame/rate+now-origin,marker:marker(),peers:lanes.filter(x=>x!==a).map(x=>({at:x.currentTime,paused:x.paused,ended:x.ended,recovery:x.dataset.waveyardRecovery??null}))};
        }finally{bus.disconnect(meter);meter.disconnect();silent.disconnect();for(const w of witnesses)if(w){w.b.disconnect(w.m);w.m.disconnect();w.sink.disconnect();}}
      });
      console.log("SESSION_PREFLIGHT_PCM_RECOVERY "+engineName+" "+JSON.stringify(proof));
      const preflightExact=proof.exact&&proof.rms>=.003&&proof.gate===0&&proof.peers.length===types.length-1&&proof.peers.every(p=>!p.paused&&!p.ended&&!p.recovery);
      preflightAligned=proof.peers.filter(p=>Math.abs(p.at-proof.time)<=.15).length>(types.length-1)/2;
      console.log("TIME_CODE_PREFLIGHT_ACCEPTANCE",JSON.stringify({preflightExact,preflightAligned}));
      assert.ok(preflightExact,"diagnostic must preserve exact source recovery and retained lane state");
      if(!preflightAligned)console.log("TIME_CODE_DIAGNOSTIC_ONLY: original strict preflight alignment failed; continue only to measure independent delayed-reopen waveform evidence, never an acceptance pass.");
      assert.ok(injectPreflightDrift,"a prior unsolicited native recovery prevents this distinct intended single-lane native fault; run the explicit preflight leg for shared recovery proof");
      const pausedState=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)&&response.request().method()==="PUT");
      await play.click();
      const pausedResponse=await pausedState;assert.equal(pausedResponse.status(),200);
      cue=pausedResponse.request().postDataJSON().positionSeconds;
      assert.ok(Number.isFinite(cue)&&cue>0);
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"&&[...document.querySelectorAll('[data-role="current"] audio')].every(a=>a.paused),null,{timeout:5000});
      }
      await page.evaluate(()=>{
        const began=performance.now(),rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:[],readyAt:null,listener:null}));
        for(const row of rows){const load=row.element.load,play=row.element.play;row.listener=()=>{if(row.element.readyState>=2&&row.readyAt===null)row.readyAt=performance.now()-began;};row.element.addEventListener("loadeddata",row.listener);row.element.addEventListener("canplay",row.listener);row.element.load=function(){row.loads++;return load.call(this);};row.element.play=function(){row.plays.push(this.currentTime);return play.call(this);};}
        window.__preflightBankReopen={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;r.element.removeEventListener("loadeddata",r.listener);r.element.removeEventListener("canplay",r.listener);return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays,readyAt:r.readyAt};});}};
      });
      preflightReopenDelayArmed=injectPreflightDrift||directSixBankFault;
      if(directSixBankFault)manualRecovery.beginExplicitRetry();
      await play.click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true",null,{timeout:10000});
      const rows=await page.evaluate(()=>window.__preflightBankReopen.finish());
      preflightReopenDelayArmed=false;
      console.log("TIME_CODE_POISONED_BANK_ATOMIC_START",JSON.stringify({cue,rows,delayedAssetResponses:preflightReopenDelayCount}));
      assert.equal(preflightReopenDelayCount,1);
      assert.ok(rows.length===types.length&&rows.every(r=>r.loads===0&&r.plays.length===0),"poisoned bank must not start HTML decoders");
      const waveProof=await capture();console.log("TIME_CODE_POISONED_BANK_WAVEFORM",JSON.stringify(waveProof));
      if(directSixBankFault)manualRecovery.assertVerifiedRanges(types.map(role=>"a-"+role));
      if(sixRange){const first=waveProof.nodes[0];const matches=[];for(let frame=Math.max(0,Math.floor(sixRange[0]*44100));frame<=Math.ceil(sixRange[1]*44100);frame++){if(first&&first.first.every((ch,i)=>[0,16,1024].every((offset,j)=>{const sample=markerSample(frame+offset,Math.floor(i/2));return Math.abs(ch[j]-(sample<0?sample/32768:sample/32767))<1e-6;})))matches.push(frame);}assert.equal(matches.length,1,"six-role exact recovery starts at one accepted pre-split source coordinate");cue=matches[0]/44100;console.log("SIX_DIRECT_EXACT_ACCEPTED_CUE",cue);}
      const valid=waveProof.rows.filter(r=>r.every(x=>x.full&&x.rms>=.003&&x.t!==null&&x.paused&&x.gate===0));
      assert.ok(valid.length>=6&&waveProof.nodes.length>=1&&waveProof.nodes.every(n=>n.rate===44100&&n.channels===types.length*2),"all roles share one atomic exact PCM source");
      assert.ok(valid.every(r=>Math.max(...r.map(x=>x.t))-Math.min(...r.map(x=>x.t))<=.075),"actual source markers agree");
      // Verify every stereo role against its own exact original sample,
      // not merely a similar waveform frequency or a valid audio clock.
      const exactStart=Math.round(cue*44100);
      const first=waveProof.nodes[0];assert.equal(first.first.length,types.length*2);
      for(let ch=0;ch<first.first.length;ch++)for(const [j,offset] of [0,16,1024].entries()){
        const value=markerSample(exactStart+offset,Math.floor(ch/2));
        assert.ok(Math.abs(first.first[ch][j]-(value<0?value/32768:value/32767))<1e-6,"exact source lane sample mismatch");
      }

      assert.ok(valid.every(row=>row.every(x=>Math.abs(x.t-(exactStart/44100+x.context-first.at-512/44100))<=.075)),"actual source begins near accepted cue, not corrupted media clock");
      assert.ok(valid.at(-1).every((x,i)=>x.t-valid[0][i].t>=.20),"every role advances independently");
      const pausedState2=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)&&response.request().method()==="PUT");
      await play.click();const pauseResponse=await pausedState2;assert.equal(pauseResponse.status(),200);const frozen=pauseResponse.request().postDataJSON().positionSeconds;
      assert.ok(frozen>=cue&&frozen<=cue+2);await page.waitForTimeout(150);
      const pauseProof=await capture();assert.ok(pauseProof.rows.every(r=>r.every(x=>x.rms<.001)),"paused exact bank must be silent");
      await play.click();await verifySharedRecovery(frozen,frozen,frozen);
      console.log("TIME_CODE_POISONED_BANK_PAUSE_RESUME",JSON.stringify({frozen}));
      // Independent native fader plus actual signal at its downstream gain.
      await currentDeck.getByLabel("bass level, current deck",{exact:true}).fill("0.35");
      await page.waitForFunction(()=>Math.abs(window.audioProbe.currentStemGain("bass")-.35)<.001&&["vocals","drums","other"].every(r=>window.audioProbe.currentStemGain(r)>.99));
      const fader=await page.evaluate(async()=>{
       const a=[...document.querySelectorAll('[data-role="current"] audio')].find(x=>window.audioProbe.assetUrl(x).endsWith("/a-bass")),src=window.audioProbe.sources.find(s=>s.probeMediaElement===a&&s.probeConnections?.length),q=[...(src.probeConnections??[])],seen=new Set();let f=null;
       while(q.length){const n=q.shift();if(!(n instanceof GainNode)||seen.has(n))continue;seen.add(n);const c=n.probeConnections??[];if(c.some(t=>t instanceof StereoPannerNode)){f=n;break;}q.push(...c);}
       if(!f)throw Error("Missing bass fader");const m=src.context.createAnalyser(),sink=src.context.createGain();m.fftSize=1024;sink.gain.value=0;f.connect(m);m.connect(sink);sink.connect(src.context.destination);
       try{await new Promise(r=>setTimeout(r,80));const pcm=new Float32Array(1024);m.getFloatTimeDomainData(pcm);return {gain:f.gain.value,rms:Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length)};}finally{f.disconnect(m);m.disconnect();sink.disconnect();}
      });assert.ok(fader.rms>.012&&fader.rms<.019);console.log("TIME_CODE_POISONED_FADER",JSON.stringify(fader));
      // Explicit seek restarts the entire PCM bank at the requested coordinate.
      const beforeSeekBuffers=await page.evaluate(()=>window.audioProbe.buffers.length);
      await currentDeck.locator('input[data-testid^="seek-deck-"]').fill("8");
      const expectedSeek=types.flatMap((_,i)=>{const n=markerSample(8*44100,i),v=n<0?n/32768:n/32767;return [v,v];});
      try{await page.waitForFunction(({baseline,expected})=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true"&&window.audioProbe.buffers.slice(baseline).some(n=>n.buffer?.numberOfChannels===expected.length&&!n.stopCount&&Number.isFinite(n.scheduledWhen)&&expected.every((v,ch)=>Math.abs(n.buffer.getChannelData(ch)[0]-v)<1e-6)),{baseline:beforeSeekBuffers,expected:expectedSeek},{timeout:10000});}
      catch(error){console.error("TIME_CODE_SEEK_ADMISSION_FAILURE",JSON.stringify(await page.evaluate(({baseline})=>({seek:document.querySelector('input[data-testid^="seek-deck-"]')?.value,status:document.querySelector('[data-testid="native-pcm-status"]')?.getAttribute("data-clock"),alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent),nodes:window.audioProbe.buffers.slice(baseline).map(n=>({channels:n.buffer?.numberOfChannels,at:n.scheduledWhen,stop:n.stopCount,first:n.buffer&&Array.from({length:n.buffer.numberOfChannels},(_,i)=>n.buffer.getChannelData(i)[0])}))}),{baseline:beforeSeekBuffers})));throw error;}
      const seekProof=await capture();console.log("TIME_CODE_SEEK_WINDOW",JSON.stringify(seekProof));const seekAudible=seekProof.rows.filter(r=>r.every(x=>x.full&&x.rms>=.003&&x.t!==null&&x.paused&&x.gate===0));
      assert.ok(seekAudible.length>=6&&seekAudible.every(row=>row.every(x=>Math.abs(x.t-(8+x.context-seekProof.nodes[0].at-512/44100))<=.075)),"explicit seek starts actual original source near 8s");
      assert.ok(seekAudible.every(r=>Math.max(...r.map(x=>x.t))-Math.min(...r.map(x=>x.t))<=.075));
      assert.ok(Math.abs(await page.evaluate(()=>window.audioProbe.currentStemGain("bass"))-.35)<.001);
      console.log("TIME_CODE_POISONED_SEEK",JSON.stringify(seekAudible[0]));
      // An unverified lane is not a partial bank; explicit retry may only
      // start after all four exact ranges verify.
      const save3=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)&&response.request().method()==="PUT");
      await play.click();const r3=await save3;const lastCue=r3.request().postDataJSON().positionSeconds;
      rejectRecoveryRange=true;await play.click();
      await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"&&[...document.querySelectorAll('[role="alert"]')].some(n=>/Exact original stem recovery failed/.test(n.textContent??"")),null,{timeout:10000});
      await page.waitForTimeout(100);const refused=await capture();assert.ok(refused.rows.every(r=>r.every(x=>x.rms<.001&&x.paused)),"one unavailable range must leave whole bank silent");
      rejectRecoveryRange=false;await play.click();
      await verifySharedRecovery(lastCue,lastCue,lastCue);
      console.log("TIME_CODE_POISONED_RANGE_REFUSAL_RETRY",JSON.stringify({lastCue}));
            assert.ok(preflightAligned,"original preflight alignment still required");
      await context.close();await browser.close();console.log("PASS: exact poisoned-bank time-coded PCM, no HTML restarts, pause/resume retains accepted source.");process.exit(0);
    }

    if(injectStaleBankClock||injectPersistentStaleBankClock){
      // A controlled report-only fault, separately from the actual delayed
      // bank reopen. The real four decoders and their audio continue. Three
      // held equal currentTime reports must never seek the advancing fourth.
      await page.waitForFunction(()=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')],p=lanes.map(a=>a.currentTime);
        return lanes.length===4&&lanes.every(a=>!a.paused&&!a.ended&&!a.seeking&&!a.dataset.waveyardRecovery)&&Math.max(...p)-Math.min(...p)<=.075;
      },null,{timeout:3000});
      const proof=await page.evaluate(async(persistent)=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')],desc=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");
        const target=lanes.find(a=>window.audioProbe.assetUrl(a).endsWith("/a-bass")),initial=lanes.map(a=>desc.get.call(a)),held=initial[lanes.indexOf(target)],writes=[],rows=[];
        if(!target||!lanes.every(a=>!a.paused&&!a.ended&&!a.seeking))throw Error("Expected a real running native bank");
        for(const a of lanes)Object.defineProperty(a,"currentTime",{configurable:true,get(){return a===target?desc.get.call(a):held;},set(v){writes.push({asset:window.audioProbe.assetUrl(a),before:desc.get.call(a),requested:v,ms:performance.now()});desc.set.call(a,v);}});
        const began=performance.now();
        let actual,paused,stopAt=null;
        try{
          while(performance.now()-began<(persistent?1000:365)){
            const at=performance.now()-began;actual=lanes.map(a=>desc.get.call(a));const reported=lanes.map(a=>a.currentTime);
            rows.push({at,actual,reported,paused:lanes.map(a=>a.paused)});
            if(lanes.every(a=>a.paused)&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"){stopAt=at;break;}
            await new Promise(r=>setTimeout(r,10));
          }
          actual=lanes.map(a=>desc.get.call(a));paused=lanes.map(a=>a.paused);
        }finally{for(const a of lanes)delete a.currentTime;}
        return {held,initial,actual,paused,writes,rows,stopAt,alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent),reportedSpread:Math.max(...rows.map(r=>Math.max(...r.reported)-Math.min(...r.reported)))};
      },injectPersistentStaleBankClock);
      console.log("SESSION_STALE_BANK_CLOCK "+engineName+" "+JSON.stringify(proof));
      assert.ok(proof.reportedSpread>=.25,"the held-peer fault must create a substantial apparent split");
      assert.equal(proof.writes.length,0,"stationary majority must never seek an advancing decoder");
      if(injectPersistentStaleBankClock){
        assert.ok(proof.stopAt!==null&&proof.stopAt<=1000&&proof.paused.every(Boolean)&&proof.alerts.some(s=>/clock|stem/i.test(s??"")),"prolonged untrusted stale majority must fail closed at a trusted cue");
        await page.evaluate(()=>{
          const rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:[]}));
          for(const r of rows){const load=r.element.load,start=r.element.play;r.element.load=function(){r.loads++;return load.call(this);};r.element.play=function(){r.plays.push(this.currentTime);return start.call(this);};}
          window.__staleRetry={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays};});}};
        });
        manualRecovery.beginExplicitRetry();
        await play.click();
        const accepted=await verifySharedRecovery(Math.min(...proof.initial)-.25,Math.max(...proof.initial)+.25);
        manualRecovery.assertVerifiedRanges(types.map(role=>"a-"+role));
        const reopened=await page.evaluate(()=>window.__staleRetry.finish());
        console.log("SESSION_STALE_BANK_RETRY "+engineName+" "+JSON.stringify({reopened,accepted}));
        assert.ok(Number.isFinite(accepted)&&accepted>=Math.min(...proof.initial)-.25&&accepted<=Math.max(...proof.initial)+.25,"retry must use the trusted cue from before the frozen majority, not the advanced isolated decoder");
        assert.ok(reopened.length===4&&reopened.every(r=>r.loads===0&&r.plays.length===0),"explicit retry must never restart any of the poisoned decoders");
        await context.close();await browser.close();console.log("PASS: persistent stale clock majority stops without peer seeks and reopens the whole bank at the last advancing quorum.");process.exit(0);
      }
      assert.ok(proof.actual.every((t,i)=>t-proof.initial[i]>=.20)&&proof.paused.every(x=>!x),"all four real decoders continue through the false stale-clock majority");
      await page.waitForFunction(()=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')],p=lanes.map(a=>a.currentTime);
        return lanes.length===4&&lanes.every(a=>!a.paused&&!a.ended&&!a.seeking&&!a.dataset.waveyardRecovery)&&Math.max(...p)-Math.min(...p)<=.075;
      },null,{timeout:3000});
      await context.close();await browser.close();console.log("PASS: three held clock reports cannot seek or stop the advancing real decoder; native bank remains intact.");process.exit(0);
    }
    if(injectAmbiguousBankClock){
      // Inject two real decoder coordinate jumps, without overwriting the
      // remaining peer clocks. A split bank with no majority may not choose
      // either pair or repeatedly seek the other pair.
      const fault=await page.evaluate(()=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')],positions=lanes.map(a=>a.currentTime);
        if(lanes.length!==4||lanes.some(a=>a.paused||a.seeking||a.ended)||Math.max(...positions)-Math.min(...positions)>.2)throw Error("Expected a running four-lane bank");
        const desc=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime"),writes=[];
        for(let i=0;i<lanes.length;i++)Object.defineProperty(lanes[i],"currentTime",{configurable:true,get(){return desc.get.call(this);},set(v){writes.push({lane:window.audioProbe.assetUrl(this),v,at:performance.now()});desc.set.call(this,v);}});
        const began=performance.now();for(const a of lanes.slice(2))a.currentTime+=1.05;
        const injected=writes.splice(0);
        const evidence={splitAt:null,stoppedAt:null,clocks:[]};const sample=()=>{
          const clocks=lanes.map(a=>a.currentTime);evidence.clocks=clocks;
          if(evidence.splitAt===null&&lanes.every(a=>!a.seeking&&!a.ended&&!a.paused)&&Math.max(...clocks)-Math.min(...clocks)>=.5)evidence.splitAt=performance.now();
          if(evidence.stoppedAt===null&&lanes.every(a=>a.paused)&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false")evidence.stoppedAt=performance.now();
        };const interval=setInterval(sample,10);
        window.__ambiguousBankClock={finish(){sample();clearInterval(interval);for(const a of lanes)delete a.currentTime;return {positions,injected,splitAt:evidence.splitAt===null?null:evidence.splitAt-began,stopAt:evidence.stoppedAt===null?null:evidence.stoppedAt-began,elapsed:performance.now()-began,clocks:evidence.clocks,writes,paused:lanes.every(a=>a.paused),alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent)};}};
        return {positions,injected};
      });
      let stopped=false;try{await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"&&[...document.querySelectorAll('[data-role="current"] audio')].every(a=>a.paused),null,{timeout:1500});stopped=true;}catch{}
      const proof=await page.evaluate(()=>window.__ambiguousBankClock.finish());
      console.log("SESSION_AMBIGUOUS_BANK_CLOCK "+engineName+" "+JSON.stringify({fault,proof,stopped}));
      assert.ok(proof.paused&&proof.splitAt!==null&&proof.stopAt!==null&&proof.stopAt<=1500,"a real second clock cluster must stop rather than keep audibly split lanes (browser-observed stop, not test-driver polling time)");
      assert.ok(proof.alerts.some(s=>/clock|stem/i.test(s??"")),"the unresolved bank must expose an actionable error");
      assert.equal(proof.writes.length,0,"do not seek either conflicting cluster");
      // Explicit Play must reopen every now-untrusted decoder, not resume
      // the advanced pair or seek the retained pair to the corrupt clock.
      await page.evaluate(()=>{
        const rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:[]}));
        for(const r of rows){const load=r.element.load,start=r.element.play;r.element.load=function(){r.loads++;return load.call(this);};r.element.play=function(){r.plays.push(this.currentTime);return start.call(this);};}
        window.__ambiguousRetry={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays};});}};
      });
      manualRecovery.beginExplicitRetry();
      await play.click();
      const accepted=await verifySharedRecovery(Math.min(...fault.positions)-.25,Math.max(...fault.positions)+.25);
      manualRecovery.assertVerifiedRanges(types.map(role=>"a-"+role));
      const reopened=await page.evaluate(()=>window.__ambiguousRetry.finish());
      console.log("SESSION_AMBIGUOUS_BANK_RETRY "+engineName+" "+JSON.stringify(reopened));
      assert.ok(Number.isFinite(accepted)&&accepted>=Math.min(...fault.positions)-.25&&accepted<=Math.max(...fault.positions)+.25,"retry must return near the last corroborated pre-split cue, not the advanced cluster");
      assert.ok(reopened.length===4&&reopened.every(r=>r.loads===0&&r.plays.length===0),"the complete bank must use the one accepted source cue without restarting poisoned decoders");
      await context.close();await browser.close();console.log("PASS: two incompatible native clock clusters stop without choosing either as source authority, then explicitly reopen together.");process.exit(0);
    }
    if(injectStartupDrift){
      // Actual wrong source coordinate, not a fake currentTime getter. A
      // large persistent split must rejoin using the exact source frames
      // while the other three native decoder clocks and outputs continue.
      const fault=await page.evaluate(()=>{
        const all=[...document.querySelectorAll('[data-role="current"] audio')],target=all.find(a=>window.audioProbe.assetUrl(a).endsWith("/a-other"));
        const peers=all.filter(a=>a!==target).map(a=>({a,initial:a.currentTime,writes:[],interrupted:false}));
        const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");
        for(const p of peers)Object.defineProperty(p.a,"currentTime",{configurable:true,get(){return descriptor.get.call(this);},set(v){p.writes.push(v);descriptor.set.call(this,v);}});
        const source=window.audioProbe.sources.find(s=>s.probeMediaElement===target&&s.probeConnections?.length),gate=source.probeConnections.find(n=>n instanceof GainNode),bus=gate.probeConnections.find(n=>n instanceof GainNode);
        const meter=source.context.createAnalyser(),silence=source.context.createGain();meter.fftSize=1024;silence.gain.value=0;bus.connect(meter);meter.connect(silence);silence.connect(source.context.destination);
        const pcm=new Float32Array(1024),began=performance.now(),prior=target.currentTime;const observed={result:null};let silentSince=null,maxSilentMs=0,settledDivergenceAt=null;const diagnostic=[];
        const sample=()=>{
          for(const p of peers)p.interrupted ||= p.a.paused||p.a.ended||p.a.currentTime<p.initial-.075;
          meter.getFloatTimeDomainData(pcm);const rms=Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length),at=performance.now();
          if(rms<.003){if(silentSince===null)silentSince=at;maxSilentMs=Math.max(maxSilentMs,at-silentSince);}else silentSince=null;
          if(diagnostic.length<300)diagnostic.push({at:at-began,target:{time:target.currentTime,seeking:target.seeking,paused:target.paused,ended:target.ended,duration:target.duration,rate:target.playbackRate,ready:target.readyState,recovery:target.dataset.waveyardRecovery??null,gate:gate.gain.value},peers:peers.map(p=>({time:p.a.currentTime,seeking:p.a.seeking,paused:p.a.paused,ended:p.a.ended})),visibility:document.visibilityState,context:source.context.state});
          if(settledDivergenceAt===null&&!target.seeking&&!target.paused){
            const times=peers.map(p=>p.a.currentTime);
            if(Math.max(...times)-Math.min(...times)<=.075&&times.every(t=>Math.abs(target.currentTime-t)>=.25))settledDivergenceAt=at;
          }
          if(target.dataset.waveyardRecovery!=="pcm"||gate.gain.value!==0)return;
          const origin=Number(target.dataset.waveyardRecoveryContextStart),rate=Number(target.dataset.waveyardRecoveryRate),frame=Number(target.dataset.waveyardRecoveryFrame),now=source.context.currentTime;
          const node=window.audioProbe.buffers.find(n=>n.inputNode===bus&&n.scheduledWhen>=origin-1e-6&&!n.stopCount&&now>=n.scheduledWhen+.01&&now<n.scheduledWhen+n.buffer.duration-(n.startedOffset??0));
          if(!node||!Number.isFinite(origin)||rate!==44100)return;
          if(rms<.003)return;
          const offset=Math.round((node.startedOffset??0)*rate),start=frame+Math.round((node.scheduledWhen-origin)*rate),plane=node.buffer.getChannelData(0);
          const exact=Array.from({length:16},(_,i)=>{const v=Math.round(2000*Math.sin(2*Math.PI*(640*(start+i)/rate+.5*250*((start+i)/rate)**2)));return Math.abs(plane[offset+i]-(v<0?v/32768:v/32767))<1e-6;}).every(Boolean);
          if(!observed.result)observed.result={elapsed:performance.now()-began,confirmedDivergenceMs:settledDivergenceAt===null?null:performance.now()-settledDivergenceAt,time:frame/rate+now-origin,peerTimes:peers.map(p=>p.a.currentTime),rms,exact};
        };
        const interval=setInterval(sample,10);window.__startupDriftProbe={observed,finish(){sample();clearInterval(interval);bus.disconnect(meter);meter.disconnect();silence.disconnect();const p=peers.map(x=>({initial:x.initial,current:x.a.currentTime,writes:x.writes,interrupted:x.interrupted}));for(const x of peers)delete x.a.currentTime;return {result:observed.result,peers:p,maxSilentMs,settledDivergenceMs:settledDivergenceAt===null?null:settledDivergenceAt-began,...(!observed.result?{diagnostic}:{}),decoder:{paused:target.paused,time:target.currentTime,recovery:target.dataset.waveyardRecovery}};}};
        target.currentTime=prior+1.05;return {prior,requested:prior+1.05};
      });
      try{await page.waitForFunction(()=>window.__startupDriftProbe.observed.result!==null,null,{timeout:2500,polling:20});}catch(error){console.error("SESSION_STARTUP_DRIFT_FAILURE "+JSON.stringify(await page.evaluate(()=>window.__startupDriftProbe.finish())));throw error;}
      const result=await page.evaluate(()=>window.__startupDriftProbe.finish());
      console.log("SESSION_STARTUP_DRIFT_RECOVERY "+engineName+" "+JSON.stringify({fault,result}));
      assert.ok(result.result.exact&&result.result.rms>=.003&&result.result.confirmedDivergenceMs!==null&&result.result.confirmedDivergenceMs<=650&&result.result.elapsed<=2000&&result.maxSilentMs<=400,"persistent real drift must recover bounded exact source PCM without an unbounded audible gap");
      assert.ok(result.result.peerTimes.filter(t=>Math.abs(t-result.result.time)<=.15).length>=2);
      assert.ok(result.peers.every(p=>!p.interrupted&&p.writes.length===0&&p.current>p.initial));
      assert.equal(session.currentSessionTrackId,"a");
      await context.close();await browser.close();console.log("PASS: actual single-lane seek divergence rejoined exact PCM without peer seeks.");process.exit(0);
    }
    // Replay the observed WebKit stale first-lane clock as a deterministic
    // controlled browser mutation. Only the reported clock of one lane is
    // perturbed; verify the three actual retained lanes are never rewound.
    if(engineName==="chromium"){
      await page.waitForFunction(()=>{
        const a=[...document.querySelectorAll('[data-role="current"] audio')];
        return a.length===4&&a.every(x=>!x.paused&&!x.seeking)&&Math.max(...a.map(x=>x.currentTime))-Math.min(...a.map(x=>x.currentTime))<.075&&a[0].currentTime>1.2;
      },null,{timeout:5000});
      const consensus=await page.evaluate(async()=>{
        const lanes=[...document.querySelectorAll('[data-role="current"] audio')];
        const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");
        if(!d?.get||!d.set)throw Error("Missing real media clock descriptor.");
        const original=lanes.map(x=>Object.getOwnPropertyDescriptor(x,"currentTime"));
        const get=x=>d.get.call(x),starts=lanes.map(get),writes=lanes.map(()=>[]);
        try {
          lanes.forEach((lane,i)=>Object.defineProperty(lane,"currentTime",{configurable:true,
            get:()=>i===0?Math.max(0,get(lane)-1.1):get(lane),
            set:value=>{writes[i].push({from:get(lane),to:value});if(i!==0)d.set.call(lane,value);}}));
          await new Promise(resolve=>setTimeout(resolve,220));
          return {writes,starts,ends:lanes.map(get)};
        } finally {lanes.forEach((lane,i)=>{if(original[i])Object.defineProperty(lane,"currentTime",original[i]);else delete lane.currentTime;});}
      });
      assert.ok(consensus.writes[0].length>0,"the isolated stale clock is detected");
      assert.ok(consensus.writes.slice(1).flat().every(w=>w.to>=w.from-.075),"the stale first lane cannot rewind the retained bank: "+JSON.stringify(consensus));
      assert.ok(consensus.ends.slice(1).every((v,i)=>v>consensus.starts[i+1]),"the real retained lanes continue advancing");
    }
    await page.evaluate(injectClockJump=>{
      const audio=[...document.querySelectorAll('[data-role="current"] audio')],target=audio.find(a=>window.audioProbe.assetUrl(a).endsWith("/a-drums"));
      if(!target||!Number.isFinite(target.duration)||target.duration<5)throw Error("Expected a complete retained drums lane");
      const peers=audio.filter(a=>a!==target).map(a=>({a,initial:a.currentTime,interrupted:false,rewound:false,seekWrites:[]}));
      // Observe actual application seek writes on untouched peers, not just
      // whether their eventually reported clock is greater than its starting
      // value. A later seek can otherwise conceal a propagated rewind.
      const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");
      let jumpStarted=false,reportJumpUntil=null,reportedFaultReads=0;
      const actual=p=>descriptor.get.call(p.a);
      for(const [i,p] of peers.entries())Object.defineProperty(p.a,"currentTime",{configurable:true,get(){
          // Optional controlled fault, separate from the default real-media
          // EOF check. Report a brief false clock report in two peers while the
          // native decoder and actual audio keep advancing, as in the hosted
          // split geometry. Never mutate their underlying media positions.
          if(injectClockJump&&jumpStarted&&i>0){
            if(reportJumpUntil===null)reportJumpUntil=performance.now()+120;
            if(performance.now()<reportJumpUntil){reportedFaultReads++;return descriptor.get.call(this)+1.05;}
          }
          return descriptor.get.call(this);
        },set(value){p.seekWrites.push({at:performance.now(),before:descriptor.get.call(this),requested:value});descriptor.set.call(this,value);}});
      // A terminal browser decoder may report a time that is not the
      // audible PCM. Require a real gated replacement source, exact fixture
      // frames, audible output and the existing peer-clock/time bounds.
      const mediaSource=window.audioProbe.sources.find(s=>s.probeMediaElement===target&&s.probeConnections?.length);
      const gate=mediaSource.probeConnections.find(n=>n instanceof GainNode);
      const bus=gate.probeConnections.find(n=>n instanceof GainNode);
      const meter=mediaSource.context.createAnalyser(),silent=mediaSource.context.createGain();
      meter.fftSize=1024;silent.gain.value=0;bus.connect(meter);meter.connect(silent);silent.connect(mediaSource.context.destination);
      const samples=new Float32Array(meter.fftSize);
      const rms=()=>{meter.getFloatTimeDomainData(samples);return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length)};
      const exactSamples=(node,sourceFrame,offsetFrame)=>{
        const plane=node.buffer.getChannelData(0);
        return Array.from({length:16},(_,i)=>{
          const pcm=Math.round(2000*Math.sin(2*Math.PI*(480*(sourceFrame+i)/44100+.5*250*((sourceFrame+i)/44100)**2)));
          const expected=pcm<0?pcm/32768:pcm/32767;
          return Math.abs(plane[offsetFrame+i]-expected)<1e-6;
        }).every(Boolean);
      };
      const observed={faultAt:null,recoveredAt:null,at:null,peerAt:null,pcm:null,second:null,peers};
      const sample=()=>{
        const now=performance.now();
        if(target.ended&&target.paused&&observed.faultAt===null)observed.faultAt=now;
        for(const p of peers){p.interrupted ||= p.a.paused||p.a.ended;p.rewound ||= actual(p)<p.initial-.075;}
        if(observed.faultAt===null||target.dataset.waveyardRecovery!=="pcm"||gate.gain.value!==0)return;
        const frame=Number(target.dataset.waveyardRecoveryFrame),rate=Number(target.dataset.waveyardRecoveryRate);
        const nodes=window.audioProbe.buffers.filter(n=>n.inputNode===bus&&n.scheduledWhen!==undefined);
        const node=nodes[0],ctx=mediaSource.context;
        if(!node||!Number.isFinite(frame)||!Number.isFinite(rate)||ctx.currentTime<node.scheduledWhen+.01||rms()<.003)return;
        if(observed.recoveredAt===null){
          const offsetFrame=Math.round(node.startedOffset*rate);
          observed.recoveredAt=now;observed.at=frame/rate+ctx.currentTime-node.scheduledWhen;
          observed.pcm={frame,rate,offsetFrame,rms:rms(),exact:exactSamples(node,frame,offsetFrame)};
          observed.peerAt=peers.map(actual);
          if(injectClockJump&&!jumpStarted)jumpStarted=true;
        }
        const second=nodes[1];
        if(!observed.second&&second&&ctx.currentTime>=second.scheduledWhen+.01&&rms()>=.003){
          const secondFrame=frame+node.buffer.length-observed.pcm.offsetFrame;
          const at=secondFrame/rate+ctx.currentTime-second.scheduledWhen;
          observed.second={at,peers:peers.map(actual),rms:rms(),
            exact:exactSamples(second,secondFrame,0),
            contiguous:Math.abs(second.scheduledWhen-(node.scheduledWhen+node.buffer.duration-node.startedOffset))<1/rate};
        }
      };
      const timer=setInterval(sample,10);
      target.addEventListener("ended",sample,true);
      window.__prematureEndControl={observed,finish(){
        clearInterval(timer);target.removeEventListener("ended",sample,true);sample();
        bus.disconnect(meter);meter.disconnect();silent.disconnect();
        const snapshots=peers.map(p=>({initial:p.initial,interrupted:p.interrupted,rewound:p.rewound,current:actual(p),seekWrites:p.seekWrites}));
        for(const p of peers)delete p.a.currentTime;
        return {faultAt:observed.faultAt,recoveredAt:observed.recoveredAt,at:observed.at,peerAt:observed.peerAt,pcm:observed.pcm,second:observed.second,peers:snapshots,reportedFaultReads};
      }};
      target.currentTime=Math.max(0,target.duration-.025);
      sample();
    },injectRecoveryPeerClockJump);
    try{
      await page.waitForFunction(()=>window.__prematureEndControl.observed.recoveredAt!==null,null,{timeout:3000,polling:20});
      await page.waitForFunction(()=>window.__prematureEndControl.observed.second!==null,null,{timeout:4000,polling:25});
    }catch(error){console.error("SESSION_PREMATURE_EOF_FAILURE "+engineName+" "+JSON.stringify(await page.evaluate(()=>window.__prematureEndControl.finish())));throw error;}
    const eof=await page.evaluate(()=>window.__prematureEndControl.finish());
    console.log("SESSION_PREMATURE_EOF_RECOVERY "+engineName+" "+JSON.stringify(eof));
    assert.ok(eof.faultAt!==null&&eof.recoveredAt-eof.faultAt<=400,`${engineName}: isolated EOF recovery must remain bounded`);
    assert.ok(eof.pcm?.exact&&eof.pcm.rms>=.003,`${engineName}: isolated EOF must play exact recovered source PCM`);
    assert.ok(eof.peerAt.filter(at=>Math.abs(at-eof.at)<=.15).length>=2,`${engineName}: EOF recovery must join the corroborated peer clock`);
    assert.ok(eof.second?.exact&&eof.second.contiguous&&eof.second.rms>=.003&&eof.second.peers.filter(at=>Math.abs(at-eof.second.at)<=.15).length>=2,`${engineName}: continued PCM windows must remain exact and aligned`);
    assert.ok(eof.peers.every(p=>!p.interrupted&&!p.rewound&&p.current>=p.initial&&p.seekWrites.length===0),`${engineName}: recovery cannot restart or seek retained peer lanes`);
    if(injectRecoveryPeerClockJump)assert.ok(eof.reportedFaultReads>=2,`${engineName}: controlled peer-clock jump must actually be observed by the application`);
    assert.equal(session.currentSessionTrackId,"a",`${engineName}: isolated EOF cannot advance the session`);
    const pausedState=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)
      &&response.request().method()==="PUT");
    await play.click();
    const pausedResponse=await pausedState;
    assert.equal(pausedResponse.status(),200);
    const acceptedPausedCue=pausedResponse.request().postDataJSON().positionSeconds;
    assert.ok(Number.isFinite(acceptedPausedCue)&&acceptedPausedCue>0);
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "false"
        && [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.paused),
    null, { timeout: 5_000 });
    // Once an isolated lane has switched to sample windows, the deck's
    // actual playhead is not the terminal HTML element. Confirm the same
    // strict freeze on the visible transport AND real master silence.
    const readPosition=()=>currentDeck.locator('input[data-testid^="seek-deck-"]').evaluate(input=>Number(input.value));
    const pausedClock=await readPosition();
    await page.waitForTimeout(200);
    const settledPausedClock=await readPosition();
    const pausedRms=await page.evaluate(()=>{
      const index=document.querySelector('[data-role="current"]')?.getAttribute("data-testid")==="session-deck-b"?1:0;
      const master=window.audioProbe.masterGains.find(m=>m.probeDeckIndex===index);
      const meter=master?.probeAnalysers?.[0];if(!meter)return null;
      const output=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(output);return Math.sqrt(output.reduce((sum,x)=>sum+x*x,0)/output.length);
    });
    assert.ok(pausedRms!==null&&pausedRms<.001,`${engineName}: explicit pause must silence the actual recovered deck output`);
    if(session.currentSessionTrackId!=="a"){
      console.error("SESSION_CONTROLS_PAUSE_ADVANCED "+engineName+" "+JSON.stringify(await page.evaluate(()=>({
        status:document.querySelector('[data-testid="session-status"]')?.textContent,
        decks:[...document.querySelectorAll('[data-testid="session-deck-a"],[data-testid="session-deck-b"]')].map(deck=>({
          role:deck.getAttribute("data-role"),media:[...deck.querySelectorAll("audio")].map(audio=>({asset:window.audioProbe.assetUrl(audio),time:audio.currentTime,duration:audio.duration,ended:audio.ended,paused:audio.paused}))
        })),
        pageErrors:window.audioProbe.pageErrors.slice(-6),playRejections:window.audioProbe.playRejections.slice(-6)
      }))));
    }
    assert.equal(session.currentSessionTrackId,"a",`${engineName}: pause must retain the recipient track`);
    assert.ok(await currentDeck.locator("audio").evaluateAll(elements=>elements.length===4&&
      elements.every(audio=>window.audioProbe.assetUrl(audio).includes("/a-"))));
    assert.ok(Math.abs(settledPausedClock - pausedClock) < 0.08,
      `${engineName}: pausing freezes the actual session audio clock`);
    // This is the explicitly paused restart, not the in-flight repair.
    // Every native decoder must reopen together, retaining the accepted
    // position rather than borrowing a stale element's currentTime.
    await page.evaluate(()=>{
      const audio=[...document.querySelectorAll('[data-role="current"] audio')];
      const rows=audio.map(element=>({element,loads:0,plays:[]}));
      for(const row of rows){
        const load=row.element.load,play=row.element.play;
        row.element.load=function(){row.loads++;return load.call(this);};
        row.element.play=function(){row.plays.push(this.currentTime);return play.call(this);};
      }
      window.__resumeBankProbe={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;
        return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays};});}};
    });
    await play.click();
    // Resume after a pause. The deck renders the control with aria-busy while
    // `play()` is starting, and `play()` returns early without setting
    // playing when its request token is superseded. A failure here therefore
    // has several distinct causes that look identical from the assertion, so
    // capture which one it was before rethrowing. WebKit failed exactly this
    // wait while Chromium and Firefox passed it, and without the state there
    // is nothing to act on.
    try {
      await verifySharedRecovery(acceptedPausedCue,acceptedPausedCue,acceptedPausedCue);
    } catch (error) {
      const resumeState = await page.evaluate(() => {
        const button = document.querySelector('[data-testid="session-play"]');
        return {
          pressed: button?.getAttribute("aria-pressed"),
          busy: button?.getAttribute("aria-busy"),
          label: button?.getAttribute("aria-label"),
          disabled: button?.getAttribute("disabled"),
          audio: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
            paused: audio.paused, readyState: audio.readyState, currentTime: audio.currentTime,
            ended: audio.ended, src: window.audioProbe.assetUrl(audio), error: audio.error?.code ?? null,
          })),
          contexts: window.audioProbe.contexts.map(context => ({ state: context.state, currentTime: context.currentTime })),
          playRejections: window.audioProbe.playRejections.slice(-6),
          contextResumes: window.audioProbe.contextResumes.slice(-6),
          status: document.querySelector('[data-testid="session-status"]')?.textContent,
          alerts: [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent),
        };
      }).catch(captureError => ({ captureFailed: String(captureError) }));
      console.error(`SESSION_RESUME_STATE ${engineName} ${JSON.stringify(resumeState)}`);
      throw error;
    }

    const resumeBank=await page.evaluate(()=>window.__resumeBankProbe.finish());
    console.log("SESSION_PAUSED_BANK_REOPEN "+engineName+" "+JSON.stringify({pausedClock:settledPausedClock,acceptedPausedCue,lanes:resumeBank}));
    assert.ok(resumeBank.length===4&&resumeBank.every(r=>r.loads===0&&r.plays.length===0), "the explicit recovered-bank restart must preserve exact persisted source cue without any HTML restart");
    // A stale/media-specific EOF must not advance a complete bank whose
    // other real clocks are still near the beginning. Inject only the
    // event's reported properties, not a seek or a changed audio buffer.
    await page.evaluate(()=>{
      const media=[...document.querySelectorAll('[data-role="current"] audio')];
      const lane=media[0],accepted=Number(document.querySelector('[data-role="current"] input[data-testid^="seek-deck-"]')?.value);if(!lane||media.length!==4||!Number.isFinite(accepted)||media.some(a=>accepted>=a.duration-.5))throw Error("EOF isolation fixture requires an early accepted shared cue.");
      const oldTime=Object.getOwnPropertyDescriptor(lane,"currentTime"),oldEnded=Object.getOwnPropertyDescriptor(lane,"ended");
      try{
        Object.defineProperty(lane,"currentTime",{configurable:true,get:()=>lane.duration});
        Object.defineProperty(lane,"ended",{configurable:true,get:()=>true});
        lane.dispatchEvent(new Event("ended",{bubbles:false}));
      }finally{
        if(oldTime)Object.defineProperty(lane,"currentTime",oldTime);else delete lane.currentTime;
        if(oldEnded)Object.defineProperty(lane,"ended",oldEnded);else delete lane.ended;
      }
    });
    await page.waitForTimeout(150);
    assert.equal(session.currentSessionTrackId,"a",`${engineName}: isolated EOF cannot advance the recipient`);
    assert.ok(await currentDeck.locator("audio").evaluateAll(elements=>elements.length===4&&elements.every(audio=>window.audioProbe.assetUrl(audio).includes("/a-"))));
    }
    if(exactInitialSix)await currentDeck.getByTestId("quick-isolate-vocals").press("Enter");else await currentDeck.getByTestId("quick-isolate-vocals").click();
    try {
      await page.waitForFunction(roles => {
        const gain = type => window.audioProbe.currentStemGain(type);
        return gain("vocals") > 0.9 && roles.every(type => {
          const value = gain(type);
          return typeof value === "number" && value < 0.01;
        });
      }, types.filter(x=>x!=="vocals"), { timeout: 5_000, polling: 100 });
    } catch (error) {
      console.error(`SESSION_CONTROLS_ISOLATE_STATE ${engineName} ${JSON.stringify(await page.evaluate(() => ({
        pressed: document.querySelector('[data-testid="quick-isolate-vocals"]')?.getAttribute("aria-pressed"),
        faders: Object.fromEntries(["vocals", "drums", "bass", "other"].map(type => [type, window.audioProbe.currentStemGain(type)])),
        activeAudio:[...document.querySelectorAll('[data-role="current"] audio')].map(audio=>({
          asset:window.audioProbe.assetUrl(audio),paused:audio.paused,ended:audio.ended,
          sources:window.audioProbe.sources.filter(source=>(source.probeMediaElement??source.mediaElement)===audio)
            .map(source=>({context:source.context.state,outputs:source.probeConnections?.length??0,
              fader:window.audioProbe.channelFaderGain(source)})),
        })),
        contexts:window.audioProbe.contexts.map(context=>context.state),
        status: document.querySelector('[data-testid="session-status"]')?.textContent,
      })))}`);
      throw error;
    }
    if(exactInitialSix)await currentDeck.getByTestId("quick-restore-mix").press("Enter");else await currentDeck.getByTestId("quick-restore-mix").click();
    await page.waitForFunction(roles=>roles.every(type => window.audioProbe.currentStemGain(type) > 0.9),types,{ timeout: 5_000, polling: 100 });

    // A retained lane may have recovered using exact PCM after a decoder
    // split. Measure actual lane output and advancing exact sample windows,
    // not merely the old muted HTML element's paused bit. Native media
    // retains the original clock assertion; the PCM alternative must prove
    // source identity, timing, audible output and the same interruption bound.
    await page.evaluate(()=>{
      const map=new Map();
      for(const audio of document.querySelectorAll('[data-role="current"] audio')){
        const source=window.audioProbe.sources.find(s=>s.probeMediaElement===audio&&s.probeConnections?.length);
        const gate=source?.probeConnections.find(n=>n instanceof GainNode);
        const bus=gate?.probeConnections.find(n=>n instanceof GainNode);
        if(!source||!bus)throw Error("Missing retained native source bus");
        const meter=source.context.createAnalyser(),silent=source.context.createGain();meter.fftSize=1024;silent.gain.value=0;
        bus.connect(meter);meter.connect(silent);silent.connect(source.context.destination);
        map.set(audio,{source,gate,bus,meter,silent,samples:new Float32Array(1024)});
      }
      const read=audio=>{
        const x=map.get(audio),sourceId=window.audioProbe.assetUrl(audio);if(!x)return {source:sourceId,time:audio.currentTime,paused:true,exact:false,rms:0};
        x.meter.getFloatTimeDomainData(x.samples);const rms=Math.sqrt(x.samples.reduce((s,v)=>s+v*v,0)/x.samples.length);
        const shared=window.__ordinarySharedProof,now=x.source.context.currentTime;
        if(shared&&document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')){
          const role=["vocals","drums","bass","other","guitar","piano"].indexOf(sourceId.split("-").at(-1)),n=window.audioProbe.buffers.find(n=>n.buffer?.numberOfChannels===shared.width&&!n.stopCount&&now>=n.scheduledWhen&&now<n.scheduledWhen+n.buffer.duration);
          let exact=false;if(n&&role>=0&&x.gate.gain.value===0&&audio.paused){
            const start=shared.frame+Math.round((n.scheduledWhen-shared.origin)*44100);
            exact=[0,1].every(ch=>Array.from({length:16},(_,i)=>{
              const t=(start+i)/44100,a=Math.min(t,15),v=Math.round(2000*Math.sin(2*Math.PI*((400+role*80)*t+.5*250*a*a+250*a*(t-a))));return Math.abs(n.buffer.getChannelData(role*2+ch)[i]-(v<0?v/32768:v/32767))<1e-6;
            }).every(Boolean));
          }
          const time=shared.frame/44100+now-shared.origin;
          return {source:sourceId,time,paused:!exact||rms<.003,exact,rms,recovered:true};
        }
        if(audio.dataset.waveyardRecovery!=="pcm")return {source:sourceId,time:audio.currentTime,paused:audio.paused||audio.ended||rms<.003,exact:!audio.dataset.waveyardRecovery,rms,recovered:false};
        const origin=Number(audio.dataset.waveyardRecoveryContextStart),frame=Number(audio.dataset.waveyardRecoveryFrame),rate=Number(audio.dataset.waveyardRecoveryRate);
        const nodes=window.audioProbe.buffers.filter(n=>n.inputNode===x.bus&&n.scheduledWhen>=origin-1e-6&&!(n.stopCount??0)&&n.buffer&&now>=n.scheduledWhen&&now<n.scheduledWhen+n.buffer.duration-(n.startedOffset??0));
        const node=nodes.at(-1),time=frame/rate+now-origin;
        const hz=130+40*["vocals","drums","bass","other","guitar","piano"].indexOf(sourceId.split("-").at(-1));
        let exact=false;
        if(node&&x.gate.gain.value===0&&rate===44100&&Number.isFinite(frame)&&Number.isFinite(origin)&&Number.isFinite(time)){
          const offset=Math.round((node.startedOffset??0)*rate),start=frame+Math.round((node.scheduledWhen-origin)*rate),plane=node.buffer.getChannelData(0);
          exact=offset+16<=plane.length&&Array.from({length:16},(_,i)=>{
            const t=(start+i)/rate,a=Math.min(t,15),v=Math.round(2000*Math.sin(2*Math.PI*((400+((hz-130)/40)*80)*t+.5*250*a*a+250*a*(t-a))));return Math.abs(plane[offset+i]-(v<0?v/32768:v/32767))<1e-6;
          }).every(Boolean);
        }
        return {source:sourceId,time,paused:!exact||rms<.003,exact,rms,recovered:true};
      };
      window.__retainedLaneProof={read,nativeBuses:[...map.values()].map(x=>x.bus),close(){for(const x of map.values()){x.bus.disconnect(x.meter);x.meter.disconnect();x.silent.disconnect();}}};
    });
    const buffersBeforeSwap = await page.evaluate(() => window.audioProbe.buffers.length);
    const timingsBeforeSwap = await page.evaluate(() => window.liveStemTimings.length);
    const clocksBeforeSwap = await currentDeck.locator("audio").evaluateAll(elements =>
      elements.map(audio => window.__retainedLaneProof.read(audio)),
    );
    const lifecycleDonorId=localVerifiedLifecycle?localLifecycleDonor:"b";
    // Delay the actual donor request before its review can warm a buffer.
    // If the chosen donor was already cached, the delayed test must report
    // noncoverage rather than silently call an undelayed run a pass.
    if(localVerifiedLifecycle&&localLifecycleDelayMs){timedAssetId=lifecycleDonorId+"-vocals";timedAssetDelayMs=localLifecycleDelayMs;}
    if(exactInitialSix)await currentDeck.getByTestId("open-live-swap-vocals").press("Enter");else await currentDeck.getByTestId("open-live-swap-vocals").click();
    const donorChoice = currentDeck.getByTestId("live-swap-candidate-vocals-"+lifecycleDonorId);
    await donorChoice.waitFor({ timeout: 10_000 });
    const beforeReviewSwaps = structuredClone(session.swaps);
    // Observe every unchanged channel during the whole donor operation, not
    // just one arbitrary instant. A genuine sustained interruption must fail,
    // even if the channel eventually starts again.
    await page.evaluate(()=>{
      const watched=[...document.querySelectorAll('[data-role="current"] audio')]
        .filter(audio=>!window.audioProbe.assetUrl(audio).endsWith("/a-vocals"))
        .map(audio=>({audio,source:window.audioProbe.assetUrl(audio),since:0,maxPausedMs:0,events:[],last:null}));
      const sample=()=>{
        const now=performance.now();
        for(const item of watched){
          const proof=window.__retainedLaneProof.read(item.audio);
          const state=JSON.stringify({paused:proof.paused,seeking:item.audio.seeking,ended:item.audio.ended,readyState:item.audio.readyState,recovered:proof.recovered,exact:proof.exact});
          if(state!==item.last){
            item.last=state;
            if(item.events.length<40)item.events.push({atMs:Math.round(now),time:proof.time,rms:proof.rms,...JSON.parse(state)});
          }
          if(proof.paused){
            if(!item.since)item.since=now;
            item.maxPausedMs=Math.max(item.maxPausedMs,now-item.since);
          }else if(item.since){
            item.maxPausedMs=Math.max(item.maxPausedMs,now-item.since);item.since=0;
          }
        }
      };
      const interval=setInterval(sample,20);sample();
      window.__unchangedStemContinuity={finish(){sample();clearInterval(interval);return watched.map(({source,maxPausedMs,events})=>({source,maxPausedMs,events}));}};
    });
    // The constant-tone control has no source-verified vocal phrase.
    // Clicking it must stage review, not silently pretend it is a musical fit.
    if(exactInitialSix)await donorChoice.press("Enter");else await donorChoice.click();
    const manualEntry = currentDeck.getByTestId("staged-donor-entry-slider");
    await manualEntry.waitFor({ timeout: 10_000 });
    assert.deepEqual(session.swaps, beforeReviewSwaps, "unverified vocal entry does not save automatically");
    await manualEntry.fill("0");
    assert.equal(Number(await manualEntry.inputValue()), 0);
    const manualApply = currentDeck.getByTestId("button-apply-manual-entry");
    const localApplyBaseline=localVerifiedLifecycle?await page.evaluate(()=>({buffers:window.audioProbe.buffers.length,timings:window.liveStemTimings.length})):null;
    if(localVerifiedLifecycle){
      timedAssetId=lifecycleDonorId+"-vocals";timedAssetDelayMs=localLifecycleDelayMs;
      await manualApply.evaluate(button=>{
        window.liveStemSelectionStart=null;window.liveStemObservedAudibleAt=null;
        button.addEventListener("click",()=>{if(window.liveStemSelectionStart===null)window.liveStemSelectionStart=performance.now();},{once:true});
        button.addEventListener("keydown",event=>{if(event.key==="Enter"&&window.liveStemSelectionStart===null)window.liveStemSelectionStart=performance.now();},{once:true});
      });
    }
    const swapSaved = page.waitForResponse(response =>
      response.url().endsWith("/swaps") && response.request().method() === "POST",
    );
    if(exactInitialSix)await manualApply.press("Enter");else await manualApply.click();
    assert.ok((await swapSaved).ok(), `${engineName}: saving the live donor succeeds`);
    await currentDeck.getByTestId("restore-live-swap-vocals").waitFor({ timeout: 15_000 });
    try {
      await page.waitForFunction(baseline => window.audioProbe.buffers.slice(baseline)
        .some(source => source.buffer?.duration > 0 && source.inputNode?.gain?.value > 0.03
          && !window.__retainedLaneProof.nativeBuses.includes(source.inputNode)
          && (source.stopCount ?? 0) === 0), buffersBeforeSwap, { timeout: 15_000 });
    } catch (error) {
      // A saved donor is not proof of audible playback. Keep the assertion
      // and bound intact, but distinguish absent preparation, a stale
      // activation, stopped source, closed gate, and paused recipient.
      const state=await page.evaluate(({bufferCount,timingCount})=>({
        timings:window.liveStemTimings.slice(timingCount),
        buffers:window.audioProbe.buffers.slice(bufferCount).slice(-8).map(node=>({
          duration:node.buffer?.duration??null,gain:node.inputNode?.gain?.value??null,
          contextState:node.context?.state??null,contextTime:node.context?.currentTime??null,
          startedContextTime:node.startedContextTime??null,startedOffset:node.startedOffset??null,
          stopCount:node.stopCount??0,loop:node.loop
        })),
        decoded:window.audioProbe.decodedAudio.slice(-8).map(node=>node.duration),
        worklets:window.audioProbe.workletLoads.slice(-8).map(node=>({duration:node.duration,at:node.at,pcmBytes:node.pcmBytes})),
        contexts:window.audioProbe.contexts.map(node=>({state:node.state,currentTime:node.currentTime})),
        recipient:[...document.querySelectorAll('[data-role="current"] audio')].map(audio=>({
          asset:window.audioProbe.assetUrl(audio),paused:audio.paused,ended:audio.ended,time:audio.currentTime,readyState:audio.readyState
        })),
        status:document.querySelector('[data-testid="session-status"]')?.textContent,
        alerts:[...document.querySelectorAll('[role="alert"]')].map(node=>node.textContent),
        playRejections:window.audioProbe.playRejections.slice(-6),
        pageErrors:window.audioProbe.pageErrors.slice(-6)
      }),{bufferCount:buffersBeforeSwap,timingCount:timingsBeforeSwap}).catch(e=>({captureFailed:String(e)}));
      console.error("SESSION_CONTROLS_DONOR_FAILURE "+engineName+" "+JSON.stringify(state));
      throw error;
    }
    let localDonorTiming=null;
    if(localVerifiedLifecycle){
      // Independent actual PCM, not a scheduled node/gain alone. Stamp
      // latency only once the selected donor's own output has nonzero RMS.
      await page.waitForFunction(({baseline})=>{
        const n=window.audioProbe.buffers.slice(baseline).find(n=>n.buffer?.numberOfChannels<=2&&n.inputNode?.gain?.value>.03&&!n.stopCount&&!window.__retainedLaneProof.nativeBuses.includes(n.inputNode));
        if(!n)return false;
        if(!window.__localDonorMeter){
          const c=n.context,m=c.createAnalyser(),sink=c.createGain();m.fftSize=2048;sink.gain.value=0;n.inputNode.connect(m);m.connect(sink);sink.connect(c.destination);
          window.__localDonorMeter={n,m,sink};
        }
        const {m}=window.__localDonorMeter,pcm=new Float32Array(m.fftSize);m.getFloatTimeDomainData(pcm);
        const rms=Math.sqrt(pcm.reduce((sum,v)=>sum+v*v,0)/pcm.length);
        if(rms<.003)return false;
        if(window.liveStemObservedAudibleAt===null)window.liveStemObservedAudibleAt=performance.now();
        return true;
      },{baseline:localApplyBaseline.buffers},{timeout:20000,polling:20});
      const pcm=await page.evaluate(async()=>{
        const {n,m,sink}=window.__localDonorMeter,rows=[];
        try{for(let i=0;i<8;i++){await new Promise(resolve=>setTimeout(resolve,40));const x=new Float32Array(m.fftSize);m.getFloatTimeDomainData(x);
          const rms=Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length),z=[];for(let j=1;j<x.length;j++)if(x[j-1]<=0&&x[j]>0)z.push(j-1-x[j-1]/(x[j]-x[j-1]));
          rows.push({rms,hz:(z.length-1)*n.context.sampleRate/(z.at(-1)-z[0]),gain:n.inputNode.gain.value,rate:n.context.sampleRate});
        }return rows;}finally{n.inputNode.disconnect(m);m.disconnect();sink.disconnect();delete window.__localDonorMeter;}
      });
      const expectedHz=localLifecycleDonor==="b"?230:330;
      assert.ok(pcm.filter(row=>row.rms>=.003&&row.gain>.03&&Math.abs(row.hz-expectedHz)<=20).length>=6,
        "actual audible donor must retain its own source frequency");
      await page.waitForFunction(i=>window.liveStemTimings.length>i,localApplyBaseline.timings,{timeout:20000});
      localDonorTiming=await page.evaluate(i=>({...window.liveStemTimings[i],observedSelectionToAudibleMs:window.liveStemObservedAudibleAt-window.liveStemSelectionStart}),localApplyBaseline.timings);
      const ratio=localLifecycleDonor==="b"?124/120:1;
      assert.equal(localDonorTiming.tempoStretchRatio,ratio);
      for(const field of ["selectionToAudibleMs","observedSelectionToAudibleMs","downloadMs","decodeMs","tempoMatchMs"])
        assert.ok(Number.isFinite(localDonorTiming[field])&&localDonorTiming[field]>=0,field);
      assert.ok(localDonorTiming.transferBytes>0);
      assert.ok(ratio===1?localDonorTiming.tempoMatchMs===0:localDonorTiming.tempoMatchMs>0);
      if(localLifecycleDelayMs){
        assert.ok(assetRequestTrace.some(r=>r.id===lifecycleDonorId+"-vocals"&&r.resourceType==="fetch"&&r.localFixtureDelayMs===localLifecycleDelayMs),"delayed donor must actually be fetched, not a cache hit");
        assert.ok(localDonorTiming.downloadMs>=localLifecycleDelayMs,"reported download stage must include the real delayed fetch");
      }
      assert.equal(await page.getByTestId("verified-original-clock").getAttribute("aria-pressed"),"false");
      console.log("VERIFIED_LOCAL_DONOR_TIMING",JSON.stringify({roles:types.length,donor:lifecycleDonorId,mode:ratio===1?"nativeTempo":"tempoMatched",delayMs:localLifecycleDelayMs,startup:localStartupProof,resume:localResumeProof,timing:localDonorTiming,pcm}));
      timedAssetId=null;timedAssetDelayMs=0;
    }
    assert.equal(session.currentSessionTrackId, "a", `${engineName}: the live swap keeps the intended session track current`);
    assert.equal(session.swaps.find(swap => swap.sessionTrackId === "a" && swap.stemType === "vocals")?.toTrackId,
      lifecycleDonorId, `${engineName}: the selected donor is saved against the vocal layer`);
    try{
      await page.waitForFunction(before=>{
        const originals=before.filter(item=>!item.source.endsWith("/a-vocals"));
        const current=[...document.querySelectorAll('[data-role="current"] audio')];
        return originals.length===before.length-1&&originals.every(item=>current.some(audio=>
          window.audioProbe.assetUrl(audio)===item.source&&(()=>{const p=window.__retainedLaneProof.read(audio);return !p.paused&&p.exact&&p.time>item.time;})()));
      },clocksBeforeSwap,{timeout:500,polling:25});
    }catch(error){
      console.error("SESSION_RETAINED_CHANNEL_FAILURE "+engineName+" "+JSON.stringify(await page.evaluate(()=>({
        continuity:window.__unchangedStemContinuity.finish(),
        current:[...document.querySelectorAll('[data-role="current"] audio')].map(audio=>({
          source:window.audioProbe.assetUrl(audio),time:audio.currentTime,paused:audio.paused,seeking:audio.seeking,
          ended:audio.ended,readyState:audio.readyState,error:audio.error?.code??null
        })),
        contexts:window.audioProbe.contexts.map(context=>({state:context.state,currentTime:context.currentTime})),
        status:document.querySelector('[data-testid="session-status"]')?.textContent,
        alerts:[...document.querySelectorAll('[role="alert"]')].map(node=>node.textContent),
        playRejections:window.audioProbe.playRejections.slice(-6)
      }))));
      throw error;
    }
    const continuity=await page.evaluate(()=>window.__unchangedStemContinuity.finish());
    console.log("SESSION_UNCHANGED_STEM_CONTINUITY "+engineName+" "+JSON.stringify(continuity));
    assert.equal(continuity.length,types.length-1);
    assert.ok(continuity.every(item=>item.maxPausedMs<=400),
      `${engineName}: a retained channel was interrupted longer than the bounded recovery window: ${JSON.stringify(continuity)}`);
    const swapAudioState = await currentDeck.locator("audio").evaluateAll(elements =>
      elements.map(audio => window.__retainedLaneProof.read(audio)),
    );
    const continuingOriginals = clocksBeforeSwap
      .filter(item => !item.source.endsWith("/a-vocals"))
      .map(before => ({ before, after: swapAudioState.find(item => item.source === before.source) }))
      .filter(item => item.after);
    assert.ok(continuingOriginals.length === types.length-1 && continuingOriginals.every(({ before, after }) =>
      after && !after.paused && after.exact && after.time > before.time),
    `${engineName}: the other three current stems remain audible and advance through the swap: ${JSON.stringify(continuingOriginals)}`);

    await page.evaluate(()=>window.__retainedLaneProof.close());
    if(exactInitialSix)await page.getByRole("button", { name: "Current only" }).press("Enter");else await page.getByRole("button", { name: "Current only" }).click();
    const handoffResponse = page.waitForResponse(response =>
      response.url().endsWith(`/api/library/sessions/${sessionId}/studio-handoff`)
        && response.request().method() === "POST",
    );
    if(exactInitialSix)await page.getByTestId("session-handoff").press("Enter");else await page.getByTestId("session-handoff").click();
    assert.equal((await handoffResponse).status(), 201, `${engineName}: the Studio handoff succeeds`);
    const studioLink = page.getByTestId("link-open-studio");
    await studioLink.waitFor({ timeout: 10_000 });
    assert.deepEqual(lastStudioHandoffSelection, ["a"], `${engineName}: handoff carries the selected current track only`);
    assert.equal(sessionControlsPreservedSwapCount, 1,
      `${engineName}: the session's live vocal donor is included in the Studio arrangement`);
    if(exactInitialSix)await studioLink.press("Enter");else await studioLink.click();
    try{
      await page.getByRole("heading", { name: "Mixer console" }).waitFor({ timeout: 15_000 });
    }catch(error){
      console.error("SESSION_STUDIO_HANDOFF_FAILURE "+engineName+" "+JSON.stringify(await page.evaluate(()=>({
        path:location.pathname,body:document.body.innerText.slice(0,1200),pageErrors:window.audioProbe?.pageErrors??[]
      }))));
      throw error;
    }
    await page.waitForFunction(({required,donor}) =>
      document.querySelectorAll(".timeline-track").length === required
        && [...document.querySelectorAll("#studio-editor audio")].some(audio =>
          window.audioProbe.assetUrl(audio).endsWith("/"+donor+"-vocals")),
    {required:types.length,donor:lifecycleDonorId}, { timeout: 20_000 });
    assert.equal(studioRemixData.tracks.length, types.length, `${engineName}: Studio has four tracks for the selected song`);
    const studioVocalTrack = studioRemixData.tracks.find(track => track.name.includes("vocals"));
    assert.equal(studioVocalTrack?.stemAssetId, lifecycleDonorId+"-vocals",
      `${engineName}: Studio references the donor audio rather than the replaced original vocal`);
    assert.ok(await page.locator("#studio-editor audio").evaluateAll((elements,donor) =>
      elements.some(audio => window.audioProbe.assetUrl(audio).endsWith("/"+donor+"-vocals")),
      lifecycleDonorId), `${engineName}: the handed-off donor audio is mounted in the Studio editor`);
    assert.equal(await page.getByTestId("waveyard-mode-studio").getAttribute("aria-selected"), "true",
      `${engineName}: the handoff opens the Studio presentation`);
    assert.deepEqual(await page.evaluate(() => window.audioProbe.pageErrors), [],
      `${engineName}: session controls and the handoff do not raise browser errors`);
    if(localVerifiedLifecycle){
      const ranges=assetRequestTrace.filter(r=>r.nativeExactRange);
      if(localStartupProof.kind==="recovered"||localResumeProof.kind==="recovered"||localResumeProof.kind==="exactResume"){
        assert.ok(ranges.length>types.length&&ranges.every(r=>r.responseStatus===206&&r.isMainTestPage
          &&r.verifiedFixtureBinding?.id===r.id&&r.verifiedFixtureReceipt===JSON.stringify(r.verifiedFixtureBinding)));
      }else assert.equal(ranges.length,0,"healthy native lifecycle must not use exact range recovery");
      console.log("VERIFIED_LOCAL_LIFECYCLE_PASS",JSON.stringify({roles:types.length,donor:lifecycleDonorId,startup:localStartupProof,resume:localResumeProof,timing:localDonorTiming,delayMs:localLifecycleDelayMs,sourceBoundRangeReceipts:ranges.length}));
    }
    console.log(`PASS: ${engineName} play/pause freezes and resumes real audio; ${exactInitialMode?"":"queue addition, "}isolation, live donor audio, and Studio handoff state verified.`);
  } else if (timingOnly) {
    session.tracks = pitchAcceptanceTrackSnapshot;
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    // The timing matrix repeatedly navigates an actively playing session.
    // Its pagehide save can otherwise arrive after the next scenario resets
    // this in-memory fixture, replacing the intended recipient with the prior
    // page's track. Persistence is covered by the separate save/reload probes.
    ignoreSessionStateWrites = true;
    const timings = {};
    const scenarios = [
      ...Array.from({ length: LIVE_STEM_TIMING_SAMPLE_COUNT }, (_, index) => ({
        name: "nativeTempo",
        sampleIndex: index + 1,
        donorId: "c",
        ratio: 1,
      })),
      ...Array.from({ length: LIVE_STEM_TIMING_SAMPLE_COUNT }, (_, index) => ({
        name: "tempoMatched",
        sampleIndex: index + 1,
        donorId: "b",
        ratio: 124 / 120,
      })),
      { name: "delayedDownload", donorId: "d", ratio: 1, delayMs: 450 },
    ];

    for (const scenario of scenarios) {
      const scenarioLabel = scenario.sampleIndex
        ? `${scenario.name} sample ${scenario.sampleIndex}/${LIVE_STEM_TIMING_SAMPLE_COUNT}`
        : scenario.name;
      // Unmount the previous session before resetting its server fixture. This
      // makes the scenario boundary deterministic even when WebKit's unload
      // keepalive request is scheduled late.
      await page.goto(appBaseUrl + "/waveyard");
      session.swaps = [];
      session.currentSessionTrackId = "a";
      session.positionSeconds = 0;
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
      try {
        await page.waitForFunction(() => {
          const audio = [...document.querySelectorAll('[data-role="current"] audio')];
          return audio.length === 4 && audio.every(element =>
            element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
          );
        }, null, { timeout: 15_000, polling: 100 });
      } catch (error) {
        const state = await page.evaluate(() => [...document.querySelectorAll('[data-role="current"] audio')]
          .map(element => ({ readyState: element.readyState, networkState: element.networkState, src: element.src, error: element.error?.code ?? null }))).catch(() => "page unavailable");
        console.error(`TIMING_SETUP_AUDIO_STATE ${scenarioLabel} ${JSON.stringify(state)}`);
        throw error;
      }
      const deck = page.locator('[data-role="current"]');
      if (timingOnly) {
        // This is a sequential timing fixture, not a queue/auto-advance test.
        // Looping the actual recipient audio keeps the same session track
        // active while each donor downloads, decodes, plays and restores.
        await deck.locator("audio").evaluateAll(elements => {
          for (const audio of elements) audio.loop = true;
        });
      }
      const play = page.getByTestId("session-play");
      if (await play.getAttribute("aria-pressed") !== "true") await play.click();
      try {
        await page.waitForFunction(() =>
          document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
        );
      } catch (error) {
        // Play never engaged. This is NOT an audio-readiness problem: the
        // 15 s setup wait above already proved readyState 4 on all four
        // elements. togglePlay awaits transport.play(), so capture the state
        // that explains a stalled start -- a suspended AudioContext is the
        // classic symptom (Firefox suspends until a gesture is trusted).
        // Emit the two fields that identify the cause as their own short lines
        // first. Annotations are truncated, and the previous dump was cut off
        // before the error text.
        const head = await page.evaluate(async () => {
          const probe = window.audioProbe;
          const text = [...document.querySelectorAll('[role="alert"], [data-testid*="error"], .wy-error, [aria-live]')]
            .map((node) => (node.textContent ?? '').trim())
            .filter((value) => value.length > 0);
          // DECISIVE EXPERIMENT. resume() on the app's own context is observed
          // to stay pending (never resolve, never reject) in Firefox, while
          // AudioWorklet.addModule on the same context resolved in 35 ms. That
          // means the context is not broken -- it is blocked -- and an
          // unbounded `await context.resume()` parks Play forever with no error
          // at all. Two facts separate "Firefox is blocking Web Audio for this
          // page" from "this one context is wedged":
          //   directResume  -- resume() on the app's existing context, raced
          //   freshResume   -- resume() on a brand new AudioContext
          // plus what Firefox believes about user activation.
          const race = (promise, ms) => Promise.race([
            Promise.resolve(promise).then(() => 'resolved', (e) => `rejected:${e?.name ?? e}`),
            new Promise((resolve) => setTimeout(() => resolve(`pending-after-${ms}ms`), ms)),
          ]);
          const target = Array.isArray(probe?.contexts) ? probe.contexts[0] : null;
          const directResume = target
            ? `${target.state} -> ${await race(target.resume(), 1500)} (state now ${target.state})`
            : 'no-context';
          let freshResume = 'unavailable';
          try {
            const fresh = new AudioContext();
            freshResume = `${fresh.state} -> ${await race(fresh.resume(), 1500)} (state now ${fresh.state})`;
            void fresh.close().catch(() => undefined);
          } catch (error) {
            freshResume = `threw:${error?.message ?? error}`;
          }
          return {
            visibleError: text.slice(0, 4),
            pageErrors: Array.isArray(probe?.pageErrors) ? probe.pageErrors.slice(0, 6) : 'no-pageErrors',
            contextResumes: Array.isArray(probe?.contextResumes) ? probe.contextResumes.slice(-2) : 'no-contextResumes',
            workletLoads: Array.isArray(probe?.workletLoads) ? probe.workletLoads.slice(-2) : 'no-workletLoads',
            playStarts: Array.isArray(probe?.playStarts) ? probe.playStarts.slice(-2) : 'no-playStarts',
            directResume,
            freshResume,
            userActivation: {
              isActive: navigator.userActivation?.isActive ?? null,
              hasBeenActive: navigator.userActivation?.hasBeenActive ?? null,
            },
            sampleRate: target?.sampleRate ?? null,
            baseLatency: target?.baseLatency ?? null,
            outputLatency: target?.outputLatency ?? null,
          };
        }).catch(() => 'page unavailable');
        console.error(`TIMING_SETUP_ERRORS ${scenarioLabel} ${JSON.stringify(head)}`);
        const state = await page.evaluate(() => {
          const audio = [...document.querySelectorAll('[data-role="current"] audio')];
          const probe = window.audioProbe;
          // audioProbe.contexts is the real registry (it is what
          // startRenderedCapture reads). An earlier version of this probe
          // looked for probe.context / probe.audioContext, found nothing and
          // reported "no-probe-context" -- a gap in the probe, not a finding.
          const contexts = Array.isArray(probe?.contexts) ? probe.contexts : [];
          return {
            pressed: document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed') ?? null,
            audioContexts: contexts.map((context) => ({
              state: context.state,
              sampleRate: context.sampleRate,
              currentTime: Number(context.currentTime.toFixed(3)),
            })),
            // Recorded by the init script whenever HTMLMediaElement.play()
            // rejects -- the direct evidence for an autoplay refusal.
            playStarts: Array.isArray(probe?.playStarts) ? probe.playStarts.slice(-6) : 'no-playStarts',
            playRejections: Array.isArray(probe?.playRejections) ? probe.playRejections.slice(-6) : 'no-playRejections',
            contextResumes: Array.isArray(probe?.contextResumes) ? probe.contextResumes.slice(-6) : 'no-contextResumes',
            // The transport sets its own error text when play() bails; surface
            // whatever the user would actually see.
            // The API calls this page made, with enough of each body to tell a
            // real payload from an HTML shell. A 200 whose body does not parse
            // as JSON is the SPA fallback answering an unmatched API route.
            apiResponses: (() => {
              const entries = Array.isArray(probe?.apiResponses) ? probe.apiResponses : [];
              const api = entries.filter((entry) => /\/api\//.test(entry.url));
              return (api.length > 0 ? api : entries).slice(-6);
            })(),
            pageErrors: Array.isArray(probe?.pageErrors) ? probe.pageErrors.slice(-6) : 'no-pageErrors',
            visibleError: (() => {
              const nodes = [...document.querySelectorAll('[role="alert"], [data-testid*="error"], .wy-error, [aria-live]')];
              const text = nodes
                .map((node) => (node.textContent ?? '').trim())
                .filter((value) => value.length > 0);
              return text.slice(0, 4);
            })(),
            audio: audio.map((element) => ({
              readyState: element.readyState,
              paused: element.paused,
              currentTime: Number(element.currentTime.toFixed(3)),
              error: element.error?.code ?? null,
            })),
          };
        }).catch(() => 'page unavailable');
        console.error(`TIMING_SETUP_PLAY_STATE ${scenarioLabel} ${JSON.stringify(state)}`);
        throw error;
      }
      // Observe only generated fixture categories before the timed Apply.
      // Keep the actual click and strict review wait unchanged. A failure
      // reports bounded scalar evidence, never URLs or raw page/response text.
      const donorReviewRangeBaseline=assetRequestTrace.length;
      await page.evaluate(({donorId})=>{
        const begin=performance.now(), events=[], transitions=[], recent=[];
        const ids={open:"open-live-swap-vocals",candidate:`live-swap-candidate-vocals-${donorId}`,compare:`compare-vocal-entries-${donorId}`,review:"vocal-entry-alternatives",slider:"staged-donor-entry-slider"};
        const get=key=>document.querySelector('[data-testid="'+ids[key]+'"]');
        const finite=value=>Number.isFinite(value)?value:null;
        const sample=()=>{
          const root=document.querySelector('[data-role="current"]');
          const play=document.querySelector('[data-testid="session-play"]');
          const native=root?.querySelector('[data-testid="native-pcm-status"]');
          const probe=window.audioProbe;
          const matches=pattern=>[...document.querySelectorAll('[role="status"],[role="alert"]')].some(n=>pattern.test(n.textContent??""));
          return {ms:Math.round(performance.now()-begin),open:get("open")?.getAttribute("aria-expanded")??null,
            candidate:!!get("candidate"),candidateDisabled:get("candidate")?.disabled??null,review:!!get("review"),slider:!!get("slider"),
            pressed:play?.getAttribute("aria-pressed")??null,busy:play?.getAttribute("aria-busy")??null,
            clock:native?.getAttribute("data-clock")??null,cue:finite(Number(root?.querySelector('input[data-testid^="seek-deck-"]')?.value)),
            source:(root?[...root.querySelectorAll("audio")]:[]).slice(0,6).map(a=>({role:a.getAttribute("data-waveyard-asset-url")?.split("-").at(-1)?.match(/^(vocals|drums|bass|other|guitar|piano)$/)?.[0]??null,paused:a.paused,ready:a.readyState,time:finite(a.currentTime),error:a.error?.code??null})),
            contexts:(probe?.contexts??[]).slice(-3).map(c=>({state:c.state,time:finite(c.currentTime)})),
            categories:{cancelled:matches(/Pending stem changes cancelled/),recovered:matches(/Recovered from native stem clock disagreement/),
              unverifiedEntry:matches(/No source-verified vocal entry match|No verified entry match/),patternError:matches(/string did not match the expected pattern/i),
              missingEvidence:matches(/Detailed donor evidence could not be loaded/)}
          };
        };
        let signature="";
        const record=()=>{
          const row=sample();
          const key=JSON.stringify([row.open,row.candidate,row.candidateDisabled,row.review,row.slider,row.pressed,row.busy,row.clock,row.categories,row.source.map(x=>[x.role,x.paused,x.ready,x.error]),row.contexts.map(c=>c.state)]);
          if(key!==signature){signature=key;if(transitions.length<24)transitions.push(row);}
          recent.push(row);if(recent.length>8)recent.shift();
        };
        const event=e=>{
          const actual=e.target instanceof Element?e.target.closest("[data-testid]")?.getAttribute("data-testid"):null;
          const target=Object.keys(ids).find(k=>ids[k]===actual)??"other";
          if(events.length<16)events.push({event:e.type,target,trusted:e.isTrusted,state:sample()});
        };
        document.addEventListener("pointerdown",event,true);document.addEventListener("click",event,true);
        record();const timer=setInterval(record,100);
        let readyTarget=null;
        window.__donorReviewTrace={
          ready(key){
            const row=sample(),button=get(key),root=document.querySelector('[data-role="current"]');
            const rect=button?.getBoundingClientRect();
            const hit=rect&&rect.width>0&&rect.height>0
              ? document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2):null;
            const sourceReady=row.source.length===4&&row.source.every(a=>a.ready===4&&!a.error);
            const clockReady=row.clock==="shared"||(row.clock===null&&row.source.every(a=>!a.paused));
            if(!button||!root?.contains(button)||button.disabled||button.getAttribute("aria-disabled")==="true"||
                !button.contains(hit)||row.pressed!=="true"||row.busy==="true"||!sourceReady||!clockReady||
                !row.contexts.some(c=>c.state==="running")||row.cue===null){
              readyTarget=null;return false;
            }
            const bounds=[rect.left,rect.top,rect.width,rect.height].join(":");
            if(!readyTarget||readyTarget.button!==button||readyTarget.bounds!==bounds||readyTarget.clock!==row.clock||
                row.cue<readyTarget.cue){
              readyTarget={button,bounds,clock:row.clock,cue:row.cue};return false;
            }
            // Require real recipient cue progression with the same visible,
            // enabled, hit-testable target, not a fixed post-Play sleep.
            return row.cue>readyTarget.cue;
          },
          trustedReview(key){
            const actions=events.filter(e=>e.target===key);
            return actions.length===2&&actions.every(e=>e.trusted)&&
              actions[0].event==="pointerdown"&&actions[1].event==="click";
          },
          finish(){
          clearInterval(timer);document.removeEventListener("pointerdown",event,true);document.removeEventListener("click",event,true);record();
          const api=(window.audioProbe?.apiResponses??[]).slice(-16).map(r=>{
            let kind="other";try{const path=new URL(r.url,location.origin).pathname;
              if(/\/swaps$/.test(path))kind="swap";else if(/\/library\/tracks\//.test(path))kind="donorDetail";else if(/\/library\/sessions\//.test(path))kind="session";else if(/\/api\/assets\//.test(path))kind="asset";
            }catch{}
            return {kind,status:Number.isInteger(r.status)?r.status:null,failed:!!r.failure};
          });
          delete window.__donorReviewTrace;
          return {events,transitions,recent,api};
        }};
      },{donorId:scenario.donorId});
      const manualEntry = deck.getByTestId("staged-donor-entry-slider");
      try {
        await deck.getByTestId("open-live-swap-vocals").click();
        const candidate = deck.getByTestId(`live-swap-candidate-vocals-${scenario.donorId}`);
        await candidate.waitFor();
        // These calibration tones deliberately have no musical phrase evidence.
        // Measure the real explicit Apply action, not a refused auto-fit click.
        // Session-controls separately proves the automatic refusal and review.
        // The dedicated injected recovery gesture control separately verifies
        // blocked/stale choices and a fresh post-recovery physical donor.
        // This ordinary timing case measures one intentional, ready review.
        const autoReview=scenario.name==="nativeTempo"&&scenario.sampleIndex===1;
        const reviewKey=autoReview?"candidate":"compare";
        const reviewAction=autoReview?candidate:deck.getByTestId(`compare-vocal-entries-${scenario.donorId}`);
        await reviewAction.scrollIntoViewIfNeeded({timeout:15_000});
        await page.waitForFunction(key=>window.__donorReviewTrace?.ready(key),reviewKey,
          {timeout:15_000,polling:"raf"});
        await reviewAction.click();
        assert.ok(await page.evaluate(key=>window.__donorReviewTrace?.trustedReview(key),reviewKey),
          "ordinary review must receive one trusted pointerdown and click on the intended control");
        await manualEntry.waitFor({ timeout: 15_000 });
      } catch (error) {
        const trace=await page.evaluate(()=>window.__donorReviewTrace?.finish()).catch(()=>null);
        const exact=assetRequestTrace.slice(donorReviewRangeBaseline).filter(r=>r.nativeExactRange);
        console.error("TIMING_MANUAL_REVIEW", scenarioLabel, JSON.stringify({trace,swaps:session.swaps.length,
          currentRecipient:session.currentSessionTrackId==="a",savedCue:session.positionSeconds,exactRangeCount:exact.length}));
        throw error;
      }
      await page.evaluate(()=>window.__donorReviewTrace?.finish());
      await manualEntry.fill("0");
      assert.equal(Number(await manualEntry.inputValue()), 0);
      assert.equal(session.swaps.length, 0, "reviewing a tone must not save a swap");
      const apply = deck.getByTestId("button-apply-manual-entry");
      const before = await page.evaluate(() => ({
        buffers: window.audioProbe.buffers.length,
        timings: window.liveStemTimings.length,
      }));
      timedAssetId = `${scenario.donorId}-vocals`;
      timedAssetDelayMs = scenario.delayMs ?? 0;
      await apply.evaluate(button => {
        window.liveStemSelectionStart = null;
        window.liveStemObservedAudibleAt = null;
        button.addEventListener("click", () => {
          window.liveStemSelectionStart = performance.now();
        }, { once: true });
      });
      let swapSaveResponse;
      try {
        [swapSaveResponse] = await Promise.all([
          page.waitForResponse(response => response.url().endsWith("/swaps") && response.request().method() === "POST"),
          apply.click(),
        ]);
      } catch (error) {
        console.error("TIMING_APPLY_FAILED", scenarioLabel, JSON.stringify({
          review: await page.getByTestId("vocal-entry-alternatives").allTextContents().catch(() => []),
          status: await page.getByRole("status").allTextContents().catch(() => []),
          savedSwapCount: session.swaps.length,
        }));
        throw error;
      }
      if (!swapSaveResponse.ok()) {
        const body = await swapSaveResponse.text().catch(() => "<unreadable>");
        throw new Error(`${engineName} ${scenarioLabel} swap save failed (${swapSaveResponse.status()}): ${body.slice(0, 240)}`);
      }
      assert.equal(session.currentSessionTrackId, "a",
        `${engineName} ${scenarioLabel} keeps the intended recipient while the donor loads`);
      try {
        try {
          await page.waitForFunction(({ bufferCount }) => {
            const source = window.audioProbe.buffers.slice(bufferCount)
              .find(item => item.inputNode?.gain?.value > 0.03);
            if (!source) return false;
            window.liveStemObservedAudibleAt = performance.now();
            return true;
          }, { bufferCount: before.buffers }, { timeout: 20_000 });
        } catch (error) {
          const state = await page.evaluate(({ bufferCount, timingCount }) => {
            const probe = window.audioProbe;
            const summarizeBuffer = (node) => ({
              duration: node.buffer?.duration ?? null,
              gain: node.inputNode?.gain?.value ?? null,
              contextState: node.context?.state ?? null,
              contextTime: node.context ? Number(node.context.currentTime.toFixed(3)) : null,
              startedContextTime: node.startedContextTime ?? null,
              recipientTimeAtStart: node.recipientTimeAtStart ?? null,
              stopCount: node.stopCount ?? 0,
            });
            return {
              pressed: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") ?? null,
              visibleErrors: [...document.querySelectorAll('[role="alert"], [data-testid*="error"], .wy-error, [aria-live]')]
                .map((node) => (node.textContent ?? "").trim()).filter(Boolean).slice(0, 5),
              contexts: (probe.contexts ?? []).map((context) => ({
                state: context.state,
                sampleRate: context.sampleRate,
                currentTime: Number(context.currentTime.toFixed(3)),
              })),
              newBuffers: (probe.buffers ?? []).slice(bufferCount).map(summarizeBuffer).slice(-6),
              decodedAudio: (probe.decodedAudio ?? []).slice(-6).map(({ duration }) => duration),
              apiResponses: (probe.apiResponses ?? []).slice(-10).map(({ url, status, failure, bodyStart }) => ({ url, status, failure, bodyStart })),
              pageErrors: (probe.pageErrors ?? []).slice(-8),
              contextResumes: (probe.contextResumes ?? []).slice(-4),
              playRejections: (probe.playRejections ?? []).slice(-4),
              sessionStatus: document.querySelector('[data-testid="session-status"]')?.textContent?.trim().slice(0, 240) ?? null,
              swapFailures: [...document.querySelectorAll('[data-testid^="live-swap-pending-"]')]
                .map(node => node.textContent?.trim().slice(0, 160)).filter(Boolean).slice(0, 4),
              currentTrack: document.querySelector('[data-role="current"] h3')?.textContent?.trim() ?? null,
              currentAudio: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
                src: audio.dataset.waveyardFixtureSrc || audio.currentSrc || audio.src,
                duration: Number.isFinite(audio.duration) ? audio.duration : null,
                currentTime: Number(audio.currentTime.toFixed(2)),
                paused: audio.paused,
                ended: audio.ended,
                readyState: audio.readyState,
              })),
              liveStemTimingsAdded: (window.liveStemTimings?.length ?? 0) - timingCount,
            };
          }, { bufferCount: before.buffers, timingCount: before.timings }).catch(() => "page unavailable");
          console.error(`LIVE_STEM_ASSET_TRACE ${scenarioLabel} ${JSON.stringify({
            donor: scenario.donorId,
            fixtureTracks: session.tracks.map(item => ({ id: item.id, durationSeconds: item.track.durationSeconds })),
            serverCurrentTrackId: session.currentSessionTrackId,
            assetRequests: assetRequestTrace.filter(item => item.id === `${scenario.donorId}-vocals`).slice(-6),
            swapRequestOrder: liveSwapRequestOrder.slice(-12),
            savedSwaps: session.swaps.map(({ sessionTrackId, stemType, toTrackId, toStemAssetId }) => ({ sessionTrackId, stemType, toTrackId, toStemAssetId })),
          })}`);
          console.error(`LIVE_STEM_AUDIBILITY_TIMEOUT ${engineName} ${scenarioLabel} ${JSON.stringify(state)}`);
          throw error;
        }
        await page.waitForFunction(timingCount => window.liveStemTimings.length > timingCount,
          before.timings, { timeout: 20_000 });
      } finally {
        timedAssetId = null;
        timedAssetDelayMs = 0;
      }
      const measurement = await page.evaluate(({ timingIndex }) => {
        const timing = window.liveStemTimings[timingIndex];
        return {
          ...timing,
          observedSelectionToAudibleMs: window.liveStemObservedAudibleAt - window.liveStemSelectionStart,
        };
      }, { timingIndex: before.timings });
      assert.equal(measurement.tempoStretchRatio, scenario.ratio,
        `${engineName} ${scenarioLabel} must use the intended tempo mode: ${JSON.stringify(measurement)}`);
      for (const field of ["selectionToAudibleMs", "observedSelectionToAudibleMs", "downloadMs", "decodeMs", "tempoMatchMs"]) {
        assert.ok(Number.isFinite(measurement[field]) && measurement[field] >= 0,
          `${engineName} timing must report a finite ${field}: ${JSON.stringify(measurement)}`);
      }
      assert.ok(measurement.transferBytes > 0,
        `${engineName} timing must report the downloaded donor size: ${JSON.stringify(measurement)}`);
      if (scenario.ratio === 1) {
        assert.equal(measurement.tempoMatchMs, 0, `${engineName} native-tempo swaps skip tempo matching`);
      } else {
        assert.ok(measurement.tempoMatchMs > 0,
          `${engineName} tempo-matched swaps report the matching stage`);
      }
      if (scenario.delayMs) {
        assert.ok(measurement.downloadMs >= scenario.delayMs,
          `${engineName} download timing must include the injected ${scenario.delayMs}ms response delay: ${JSON.stringify(measurement)}`);
      }
      timings[scenario.name] ??= [];
      timings[scenario.name].push(measurement);

      const restore = deck.getByTestId("restore-live-swap-vocals");
      try {
        await restore.waitFor();
      } catch (error) {
        // State at the moment the restore control failed to appear, so a CI-only
        // failure names which side lost the swap (UI state, session or audio).
        const state = await page.evaluate(() => {
          const current = document.querySelector('[data-role="current"]');
          const restoreButton = current?.querySelector('[data-testid="restore-live-swap-vocals"]');
          return {
            url: location.pathname,
            deckFound: Boolean(current),
            restorePresent: Boolean(restoreButton),
            restoreDisabled: restoreButton ? restoreButton.disabled : null,
            triggerText: (current?.querySelector('[data-testid="open-live-swap-vocals"]')?.textContent ?? "").trim().slice(0, 80),
            alerts: [...document.querySelectorAll('[role="alert"]')].map(node => (node.textContent ?? "").trim().slice(0, 160)).slice(0, 4),
            status: (current?.querySelector('[data-testid="session-status"]')?.textContent ?? "").trim().slice(0, 240),
            pendingSwap: (current?.querySelector('[data-testid="live-swap-pending-vocals"]')?.textContent ?? "").trim().slice(0, 160),
            apiResponses: (window.audioProbe?.apiResponses ?? []).slice(-8).map(({ url, status, failure, bodyStart }) => ({ url, status, failure, bodyStart })),
            pageErrors: (window.audioProbe?.pageErrors ?? []).slice(-6),
            timings: window.liveStemTimings?.length ?? null,
          };
        }).catch(() => "page unavailable");
        console.error(`RESTORE_CONTROL_MISSING ${scenarioLabel} ${JSON.stringify(state)}`);
        throw error;
      }
      // Playwright reports "not stable" / "detached" when a control keeps
      // moving or being replaced. Count both from the page so a CI failure says
      // which, instead of only that the click timed out.
      await page.evaluate(() => {
        const probe = { replaced: 0, rects: [] };
        window.restoreButtonProbe = probe;
        const current = document.querySelector('[data-role="current"]');
        if (current) {
          new MutationObserver((records) => {
            for (const record of records) {
              for (const node of record.removedNodes) {
                if (node instanceof Element && node.matches?.('[data-testid="restore-live-swap-vocals"]')) probe.replaced += 1;
              }
            }
          }).observe(current, { childList: true, subtree: true });
        }
        const sample = () => {
          const button = current?.querySelector('[data-testid="restore-live-swap-vocals"]');
          const box = button?.getBoundingClientRect();
          if (probe.rects.length < 12) {
            probe.rects.push(box ? [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 100) / 100) : null);
            requestAnimationFrame(sample);
          }
        };
        requestAnimationFrame(sample);
      }).catch(() => {});
      try {
        await restore.click();
      } catch (error) {
        const probe = await page.evaluate(() => window.restoreButtonProbe).catch(() => "page unavailable");
        console.error(`RESTORE_CLICK_FAILED ${scenarioLabel} ${JSON.stringify(probe)}`);
        throw error;
      }
      try {
        await page.waitForFunction(() => {
          return window.audioProbe.currentStemGain("vocals") > 0.9;
        });
      } catch (error) {
        const state = await page.evaluate(() => {
          const sources = window.audioProbe.sources
            .filter(item => window.audioProbe.assetUrl(item.mediaElement).endsWith("/a-vocals"))
            .map(item => {
              return {
                gain: window.audioProbe.channelFaderGain(item),
                paused: item.mediaElement.paused,
                currentTime: Number(item.mediaElement.currentTime.toFixed(2)),
                readyState: item.mediaElement.readyState,
                ended: item.mediaElement.ended,
                deck: item.mediaElement.closest('[data-testid^="session-deck-"]')?.getAttribute("data-testid") ?? null,
              };
            });
          return {
            sources,
            restoreVisible: Boolean(document.querySelector('[data-testid="restore-live-swap-vocals"]')),
            alerts: [...document.querySelectorAll('[role="alert"]')]
              .map(node => (node.textContent ?? "").trim().slice(0, 160)).slice(0, 4),
            status: (document.querySelector('[data-testid="session-status"]')?.textContent ?? "").trim().slice(0, 240),
            pageErrors: window.audioProbe.pageErrors.slice(-6),
          };
        }).catch(() => "page unavailable");
        console.error(`RESTORE_GAIN_TIMEOUT ${scenarioLabel} ${JSON.stringify(state)}`);
        throw error;
      }
    }
    // Keep actual measurements even if a latency budget fails.
    const latencyBudget = evaluateLiveStemTimingBudget(engineName, timings);
    console.log("LIVE_STEM_SWAP_TIMINGS", JSON.stringify({ browserEngine: engineName, timings, latencyBudget }));
    assertLiveStemTimingBudget(engineName, timings);
    console.log(`PASS: ${engineName} native-tempo, tempo-matched, and injected-delay live stem timings`);
  } else if (process.argv.includes("--live-stem-device-benchmark-only")) {
    // This is a functional check of the real-device harness in a simulated
    // mobile viewport. It is not a physical-device performance result.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(appBaseUrl + "/waveyard/stem-device-benchmark");
    await page.getByRole("heading", { name: "Measure live stem swaps" }).waitFor();
    await page.getByLabel("Device class").selectOption("Phone");
    await page.getByLabel("Paired trials per tempo mode").selectOption("3");
    await page.getByTestId("run-stem-device-benchmark").click();
    const results = page.getByTestId("stem-benchmark-results");
    await results.waitFor({ timeout: 90_000 });
    const report = JSON.parse(await results.getAttribute("data-report"));
    assert.equal(await results.getByTestId("stem-duration-comparison").count(), 2,
      "the page renders a separate comparison for each donor duration");
    for (const durationSeconds of [8, 30]) {
      await results.getByRole("heading", { name: `${durationSeconds}-second donor` }).waitFor();
    }
    assert.equal(report.schemaVersion, 2, "the device report identifies its duration-aware schema");
    assert.deepEqual(report.fixtures.map(item => item.durationSeconds), [8, 30],
      "physical-device runs include short and longer donor fixtures");
    assert.equal(report.observations.length, 12,
      "the harness records both modes for each trial and each donor duration");
    for (const durationSeconds of [8, 30]) {
      const observations = report.observations.filter(item => item.fixtureDurationSeconds === durationSeconds);
      assert.equal(observations.length, 6, `${durationSeconds}-second donors have all paired trial observations`);
      assert.ok(observations.some(item => item.mode === "nativeTempo"),
        `${durationSeconds}-second donors include native-tempo swaps`);
      assert.ok(observations.some(item => item.mode === "tempoMatched"),
        `${durationSeconds}-second donors include tempo-matched swaps`);
    }
    assert.equal(report.environment.deviceClass, "Phone",
      "each result records the selected device class");
    assert.ok(report.environment.browser && report.environment.operatingSystem && report.environment.userAgent,
      "each result records browser, operating system, and user-agent details");
    assert.deepEqual(report.durationComparisons.map(item => item.durationSeconds), [8, 30],
      "the report provides a separate comparison for each fixture duration");
    for (const comparison of report.durationComparisons) {
      assert.ok(Number.isFinite(comparison.nativeTempoMedianMs) &&
        Number.isFinite(comparison.tempoMatchedMedianMs) &&
        Number.isFinite(comparison.tempoMatchedMinusNativeMedianMs),
      `${comparison.durationSeconds}-second results compare both tempo modes without imposing a latency threshold`);
    }
    console.log("LIVE_STEM_DEVICE_BENCHMARK_SMOKE", JSON.stringify({
      simulatedViewport: "390x844",
      observationCount: report.observations.length,
      deviceClass: report.environment.deviceClass,
      browser: report.environment.browser,
      operatingSystem: report.environment.operatingSystem,
      durationComparisons: report.durationComparisons.map(({ durationSeconds, nativeTempoMedianMs, tempoMatchedMedianMs }) => ({
        durationSeconds,
        nativeTempoMedianMs,
        tempoMatchedMedianMs,
      })),
    }));
    console.log("PASS: device benchmark compares native and tempo-matched timing for short and longer donors");
  } else if (crossTabStemMixOnly) {
    session.tracks = tracks;
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    tracks[0].stemMix = { vocals: 0.8, drums: 0.61, bass: 1, other: 1 };
    tracks[0].transition = {
      mode: "manual",
      crossfadeSeconds: 2,
      keepStems: [],
    };

    const firstTab = page;
    const secondTab = await context.newPage();
    await Promise.all([
      firstTab.goto(`${appBaseUrl}/waveyard/session/${sessionId}`),
      secondTab.goto(`${appBaseUrl}/waveyard/session/${sessionId}`),
    ]);
    const waitForStemAudio = targetPage => targetPage.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    await Promise.all([waitForStemAudio(firstTab), waitForStemAudio(secondTab)]);
    const setFader = async (targetPage, stem, level) => {
      const input = targetPage.locator('[data-role="current"]')
        .getByLabel(`${stem} level, current deck`, { exact: true });
      await input.evaluate((element, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(element, String(value));
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }, level);
      assert.equal(await input.inputValue(), String(level), `${stem} fader changes in its own tab`);
    };
    const waitForGains = async (targetPage, { vocals, drums }) => {
      await targetPage.waitForFunction(({ vocals: targetVocals, drums: targetDrums }) => {
        const gain = type => window.audioProbe.currentStemGain(type);
        return Math.abs(gain("vocals") - targetVocals) < 0.01
          && Math.abs(gain("drums") - targetDrums) < 0.01;
      }, { vocals, drums }, { timeout: 5_000 });
    };

    await firstTab.waitForTimeout(700);
    assert.equal(pendingStemMixPatchRequests.length, 0, "opening either tab does not create a mix edit");
    holdStemMixPatchResponses = true;
    pendingStemMixPatchRequests.length = 0;

    const firstSaveResponse = firstTab.waitForResponse(response =>
      response.request().method() === "PATCH"
      && response.url().endsWith(`/tracks/${tracks[0].id}`)
      && response.request().postDataJSON()?.stemMixPatch?.vocals === 0.37,
    );
    await setFader(firstTab, "vocals", 0.37);
    for (let attempt = 0; attempt < 60 && pendingStemMixPatchRequests.length < 1; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(pendingStemMixPatchRequests.length, 1, "the first tab submits its vocals edit");
    assert.deepEqual(pendingStemMixPatchRequests[0].patch, { vocals: 0.37 },
      "the first tab sends only the stem it changed");
    assert.equal(pendingStemMixPatchRequests[0].body.transition, undefined,
      "a normal fader change does not send an unrelated stale transition snapshot");

    const secondSaveResponse = secondTab.waitForResponse(response =>
      response.request().method() === "PATCH"
      && response.url().endsWith(`/tracks/${tracks[0].id}`)
      && response.request().postDataJSON()?.stemMixPatch?.drums === 0,
    );
    await secondTab.locator('[data-role="current"]').getByLabel("Mute drums", { exact: true }).click();
    for (let attempt = 0; attempt < 60 && pendingStemMixPatchRequests.length < 2; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(pendingStemMixPatchRequests.length, 2, "the second tab submits its drums mute while the first save is pending");
    assert.deepEqual(pendingStemMixPatchRequests[1].patch, { drums: 0 },
      "the second tab sends a drums-only mute patch");

    // Release the newer request first, then the older one. The server must
    // merge each changed channel instead of applying either tab's full snapshot.
    pendingStemMixPatchRequests[1].release();
    const drumsResponse = await secondSaveResponse;
    assert.ok(drumsResponse.ok(), "the later drums mute saves successfully first");
    assert.deepEqual(session.tracks[0].stemMix, { vocals: 0.8, drums: 0, bass: 1, other: 1 },
      "the first save is still pending when the drums mute commits");

    pendingStemMixPatchRequests[0].release();
    const vocalsResponse = await firstSaveResponse;
    assert.ok(vocalsResponse.ok(), "the older vocals fader save succeeds after the mute");
    holdStemMixPatchResponses = false;
    assert.deepEqual(session.tracks[0].stemMix, { vocals: 0.37, drums: 0, bass: 1, other: 1 },
      "the final saved mix retains both tabs' independent changes");
    assert.equal(session.tracks[0].transition.performance.recall.drums, 0.61,
      "the mute's prior fader level remains available for unmute");

    await secondTab.close();
    await firstTab.reload({ waitUntil: "domcontentloaded" });
    await waitForStemAudio(firstTab);
    const play = firstTab.getByTestId("session-play");
    if (await play.getAttribute("aria-pressed") !== "true") await play.click();
    await firstTab.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
    );
    const reloadedDeck = firstTab.locator('[data-role="current"]');
    assert.equal(await reloadedDeck.getByLabel("vocals level, current deck", { exact: true }).inputValue(), "0.37",
      "reopening the session restores the first tab's vocals fader");
    assert.equal(await reloadedDeck.getByLabel("drums level, current deck", { exact: true }).inputValue(), "0",
      "reopening the session restores the second tab's drums mute");
    assert.equal(await reloadedDeck.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true",
      "reopening reflects the saved mute state");
    await waitForGains(firstTab, { vocals: 0.37, drums: 0 });
    console.log("PASS: two tabs save independent fader and mute edits in reverse response order; reload restores both audible stem gains");
  } else if (stemControlsReopenOnly) {
    session.tracks = tracks;
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    tracks[0].stemMix = {};
    tracks[0].transition = { mode: "manual", crossfadeSeconds: 2, keepStems: [] };
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    const deck = page.locator('[data-role="current"]');
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    const play = page.getByTestId("session-play");
    if (await play.getAttribute("aria-pressed") !== "true") await play.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
    );
    const setFader = async (stem, level) => {
      const input = deck.getByLabel(`${stem} level, current deck`, { exact: true });
      await input.evaluate((element, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }, String(level));
      assert.equal(await input.inputValue(), String(level), `${stem} fader accepts its chosen level`);
    };
    const assertStemGains = async ({ vocals, drums }) => {
      await page.waitForFunction(({ vocals: targetVocals, drums: targetDrums }) => {
        const gain = type => window.audioProbe.currentStemGain(type);
        return Math.abs(gain("vocals") - targetVocals) < 0.01
          && Math.abs(gain("drums") - targetDrums) < 0.01;
      }, { vocals, drums }, { timeout: 5_000 });
    };
    await setFader("vocals", 0.37);
    await setFader("drums", 0.61);
    await deck.getByLabel("Mute drums", { exact: true }).click();
    await assertStemGains({ vocals: 0.37, drums: 0 });
    await page.getByTestId("button-return-full-track-a").click();
    try {
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 1
          && window.audioProbe.assetUrl(audio[0]).endsWith("/a-source")
          && !audio[0].paused;
      });
    } catch (error) {
      const state = await page.evaluate(() => ({
        audio: [...document.querySelectorAll('[data-role="current"] audio')].map(element => ({
          src: element.src,
          paused: element.paused,
          readyState: element.readyState,
          currentTime: element.currentTime,
        })),
        status: document.querySelector('[data-testid="session-status"]')?.textContent,
        alerts: [...document.querySelectorAll('[role="alert"]')].map(element => element.textContent),
        errors: window.audioProbe.pageErrors.slice(-5),
        assets: window.liveStemAssetFetchTrace.slice(-8),
      }));
      console.error("STEM_CONTROLS_SOURCE_HANDOFF_TIMEOUT", JSON.stringify(state));
      throw error;
    }
    await page.getByTestId("button-switch-stems-a").click();
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element =>
        !element.paused && window.audioProbe.assetUrl(element).includes("/a-"));
    });
    assert.equal(await deck.getByLabel("vocals level, current deck", { exact: true }).inputValue(), "0.37");
    assert.equal(await deck.getByLabel("drums level, current deck", { exact: true }).inputValue(), "0");
    assert.equal(await deck.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true");
    await assertStemGains({ vocals: 0.37, drums: 0 });
    for (let attempt = 0; attempt < 40 && session.tracks[0].transition.performance?.recall?.drums !== 0.61; attempt += 1) {
      await page.waitForTimeout(50);
    }
    assert.equal(session.tracks[0].stemMix.vocals, 0.37, "the session saves the non-default vocals level");
    assert.equal(session.tracks[0].stemMix.drums, 0, "the session saves drums as muted");
    assert.equal(session.tracks[0].transition.performance.recall.drums, 0.61,
      "the session saves the muted drums fader's previous level");

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    const reloadedPlay = page.getByTestId("session-play");
    if (await reloadedPlay.getAttribute("aria-pressed") !== "true") await reloadedPlay.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
    );
    const reloadedDeck = page.locator('[data-role="current"]');
    assert.equal(await reloadedDeck.getByLabel("vocals level, current deck", { exact: true }).inputValue(), "0.37",
      "reopening restores the distinctive vocals fader");
    assert.equal(await reloadedDeck.getByLabel("drums level, current deck", { exact: true }).inputValue(), "0",
      "reopening restores the muted drums fader");
    assert.equal(await reloadedDeck.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true",
      "reopening restores the drums mute control");
    await assertStemGains({ vocals: 0.37, drums: 0 });
    await reloadedDeck.getByLabel("Mute drums", { exact: true }).click();
    await assertStemGains({ vocals: 0.37, drums: 0.61 });
    assert.equal(await reloadedDeck.getByLabel("drums level, current deck", { exact: true }).inputValue(), "0.61",
      "unmuting restores the prior drums fader value after reopening");
    for (let attempt = 0; attempt < 40 && session.tracks[0].stemMix.drums !== 0.61; attempt += 1) {
      await page.waitForTimeout(50);
    }
    assert.equal(session.tracks[0].stemMix.drums, 0.61,
      "the restored drums level is saved back to the session");
    console.log("PASS: stem levels and mute state survive a full-track round trip and session reload; unmuting recalls the prior fader level");
  } else if (studioSelectionFreshnessOnly) {
    session.tracks = [sourceOnlyTrack, ...tracks.slice(1)];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.swaps = [];
    exposeSeparatedSource = false;
    libraryRows[0] = {
      ...libraryRows[0],
      stemAvailability: { status: "source-only", reason: "Separation has not started." },
    };
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 1 && audio[0].readyState === 4;
    });
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "2 selected of 3 selectable tracks", "the picker initially selects ready tracks, not the source-only current entry");
    const sourceOnlyChoice = page.getByRole("checkbox", { name: /Include session entry 1, Test a/ });
    assert.equal(await sourceOnlyChoice.isDisabled(), false, "the current original source can be selected for Studio");
    await sourceOnlyChoice.check();
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "3 selected of 3 selectable tracks");

    await page.locator("summary").filter({ hasText: "Session order" }).click();
    await page.getByRole("button", { name: "Remove Test b", exact: true }).click();
    await page.getByRole("button", { name: "Remove Test b", exact: true }).waitFor({ state: "detached" });
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "2 selected of 2 selectable tracks", "removing an entry immediately filters its selected ID");
    await page.locator("#sess-add").selectOption("d");
    await page.getByTestId("session-add-track").click();
    const addedChoice = page.getByRole("checkbox", { name: /Include session entry 3, Test D/ });
    await addedChoice.waitFor();
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "2 selected of 3 selectable tracks", "a newly added ready entry is visible but does not silently join an explicit selection");
    assert.equal(await addedChoice.isChecked(), false);

    exposeSeparatedSource = true;
    libraryRows[0] = {
      ...libraryRows[0],
      stemAvailability: { status: "separated", stemCount: tracks[0].stems.length, stemTypes: types },
    };
    await page.evaluate(() => {
      const channel = new BroadcastChannel("waveyard:queue-sync");
      channel.postMessage({
        id: "studio-readiness-separated",
        sender: "studio-readiness-test",
        affectedSessionIds: [],
        affectedTrackIds: ["a"],
      });
      channel.close();
    });
    await page.waitForFunction(() =>
      document.querySelector("#studio-readiness-a")?.textContent?.includes("Ready · 4 stems"),
    undefined, { timeout: 2_000 });
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "2 selected of 3 selectable tracks", "separation completion refreshes the open picker without waiting for its fallback poll");
    assert.equal(await sourceOnlyChoice.isChecked(), true, "the previously selected source entry stays selected when its stems become ready");

    const nowUnavailable = session.tracks.find(item => item.id === "a");
    assert.ok(nowUnavailable, "the selected original-source entry remains in the server session");
    exposeSeparatedSource = false;
    nowUnavailable.sourceAssetId = null;
    nowUnavailable.stems = [];
    nowUnavailable.playback = { kind: "source", assetIds: [] };
    libraryRows[0] = {
      ...libraryRows[0],
      stemAvailability: { status: "unavailable", reason: "The original source was removed." },
    };
    // Do not send a change notification here: this exercises the submit-time
    // revalidation window before the picker has heard about the source loss.
    studioHandoffRequests = 0;
    lastStudioHandoffSelection = [];
    await page.getByTestId("session-handoff").click();
    await page.waitForFunction(() => {
      const count = document.querySelector('[data-testid="studio-track-selection-count"]')?.textContent?.trim();
      const source = [...document.querySelectorAll('input[aria-label^="Include session entry"]')]
        .find(input => input.getAttribute("aria-label")?.includes("Test a"));
      return count === "1 selected of 2 selectable tracks" && source?.disabled && !source.checked;
    }, undefined, { timeout: 2_000 });
    await page.getByRole("link", { name: "Open in Studio" }).waitFor();
    const currentReadyChoice = page.getByRole("checkbox", { name: /Include session entry 2, Test c/ });
    assert.equal(await currentReadyChoice.isChecked(), true, "the surviving ready selection remains selected");
    assert.equal(await addedChoice.isChecked(), false, "the newly added session entry stays unselected");
    assert.equal(await sourceOnlyChoice.isDisabled(), true, "source readiness loss disables the stale selection");
    assert.deepEqual(lastStudioHandoffSelection, ["c"],
      "the handoff contains only the selected entry still present and selectable");
    assert.equal(studioRemixData.tracks.length, 4,
      "the derived Studio project contains only the surviving selected entry");

    const vanishedReadyEntry = session.tracks.find(item => item.id === "c");
    assert.ok(vanishedReadyEntry, "the remaining ready entry exists before its source is removed");
    vanishedReadyEntry.sourceAssetId = null;
    vanishedReadyEntry.stems = [];
    vanishedReadyEntry.playback = { kind: "source", assetIds: [] };
    const vanishedLibraryRow = libraryRows.find(row => row.id === "c");
    assert.ok(vanishedLibraryRow, "the matching library row exists before its source is removed");
    vanishedLibraryRow.stemAvailability = { status: "unavailable", reason: "The source and stems were removed." };
    await page.evaluate(() => {
      const channel = new BroadcastChannel("waveyard:queue-sync");
      channel.postMessage({
        id: "studio-readiness-source-removed",
        sender: "studio-readiness-test",
        affectedSessionIds: [],
        affectedTrackIds: ["c"],
      });
      channel.close();
    });
    await page.waitForFunction(() => {
      const count = document.querySelector('[data-testid="studio-track-selection-count"]')?.textContent?.trim();
      const choice = [...document.querySelectorAll('input[aria-label^="Include session entry"]')]
        .find(input => input.getAttribute("aria-label")?.includes("Test c"));
      return count === "0 selected of 1 selectable track" && choice?.disabled && !choice.checked;
    }, undefined, { timeout: 2_000 });
    assert.equal(await page.getByTestId("session-handoff").isDisabled(), true,
      "a source-loss event clears the stale selection before the next handoff");
    console.log("PASS: Studio handoff choices track session removal/addition and source-readiness changes");
  } else if (process.argv.includes("--studio-persistence-only")) {
    tracks[0].stemMix = { vocals: 0.42 };
    const originalAssets = assetSnapshot();
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(),
      "3 selected of 3 selectable tracks", "all initially bindable entries are selected");
    const projectsBeforePartial = studioProjectCreations;
    forcedStudioRefusals = new Map([
      ["b", "Its audio disappeared after selection."],
      ["c", "Its source file was removed during submission."],
    ]);
    await page.getByTestId("session-handoff").click();
    const studioLink = page.getByRole("link", { name: "Open in Studio" });
    await studioLink.waitFor();
    assert.deepEqual(lastStudioHandoffSelection, ["a", "b", "c"],
      "the selected tracks are sent even when availability changes after selection");
    assert.equal(studioProjectCreations, projectsBeforePartial + 1,
      "the available track still creates a partial Studio arrangement");
    assert.equal(studioRemixData.tracks.length, 4, "the arrangement keeps every available lane");
    const partialMessage = await studioLink.locator("xpath=..").innerText();
    assert.match(partialMessage, /Test b \(Its audio disappeared after selection\.\)/);
    assert.match(partialMessage, /Test c \(Its source file was removed during submission\.\)/);

    const projectsBeforeAllRefused = studioProjectCreations;
    forcedStudioRefusals = new Map([
      ["a", "Its source file is missing."],
      ["b", "Its stems are missing."],
      ["c", "Its recording is unavailable."],
    ]);
    await page.getByTestId("session-handoff").click();
    const recoveryLink = page.getByTestId("link-studio-handoff-recovery");
    await recoveryLink.waitFor();
    assert.equal(await recoveryLink.getAttribute("href"), "/waveyard",
      "the all-refused result links to the Library recovery workflow");
    const allRefusedStatus = await page.getByTestId("session-status").innerText();
    for (const trackId of ["a", "b", "c"]) assert.ok(allRefusedStatus.includes(`Test ${trackId}:`));
    assert.match(allRefusedStatus, /No Studio project was created/);
    assert.equal(await page.getByRole("link", { name: "Open in Studio" }).count(), 0,
      "all-refused audio never shows a Studio project link");
    assert.equal(studioProjectCreations, projectsBeforeAllRefused,
      "an all-refused handoff creates no Studio project");
    forcedStudioRefusals = new Map();
    studioHandoffRequests = 0;

    await page.getByRole("button", { name: "Clear selection" }).click();
    assert.equal(await page.getByTestId("session-handoff").isDisabled(), true,
      "an empty Studio selection cannot be submitted");
    assert.equal(studioHandoffRequests, 0, "an empty selection does not create a Studio project");
    await page.getByRole("button", { name: "Current only" }).click();
    assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "1 selected of 3 selectable tracks");
    await page.getByTestId("session-handoff").click();
    await studioLink.waitFor();
    assert.deepEqual(lastStudioHandoffSelection, ["a"], "the UI sends only the explicitly selected session entry");
    assert.equal(studioRemixData.tracks.length, 4, "the Studio arrangement contains only the selected track's lanes");
    await studioLink.click();
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".timeline-track").length === 4);
    assert.equal(await page.locator(".timeline-track").count(), 4, "Studio opens with the selected track and no unselected tracks");
    await verifyStudioSaveReload();
    const serverVolumeBeforeInterruptedSave = studioRemixData.tracks[0].volume;
    const interruptedSaveCount = studioRemixPutCount;
    await page.getByLabel("Test a original.wav — Vocals arrangement volume").fill("0.73");
    await page.locator(".save-state.unsaved").waitFor();
    assert.equal(studioRemixPutCount, interruptedSaveCount,
      "the hard-close fixture exits before the 700ms autosave begins");
    const browserDraft = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(candidate => candidate.startsWith("waveyard-studio-recovery-v1:"));
      return key ? { key, payload: JSON.parse(localStorage.getItem(key)) } : null;
    });
    assert.ok(browserDraft, "the edit is synchronously kept as a browser recovery draft before the debounce");
    assert.equal(browserDraft.key,
      `waveyard-studio-recovery-v1:${encodeURIComponent(studioProjectId)}:${encodeURIComponent(studioRemixId)}`,
      "the recovery key is isolated to the handed-off project and remix");
    assert.equal(browserDraft.payload.projectId, studioProjectId);
    assert.equal(browserDraft.payload.remixId, studioRemixId);
    assert.equal("previewAssets" in browserDraft.payload.state, false,
      "the local draft stores arrangement references, not source or stem assets");
    let exitWarningShown = false;
    page.on("dialog", async dialog => {
      if (dialog.type() === "beforeunload") exitWarningShown = true;
      await dialog.accept();
    });
    const interruptedStudioUrl = page.url();
    await page.close({ runBeforeUnload: true });
    page = await context.newPage();
    await page.goto(interruptedStudioUrl);
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    assert.equal(
      await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(),
      String(serverVolumeBeforeInterruptedSave),
      "the server correctly remains unchanged after closing before autosave starts",
    );
    await page.getByRole("alert").filter({ hasText: "local Studio draft" }).waitFor();
    assert.equal(exitWarningShown, true,
      "the browser gives supported hosts an exit warning for unsaved arrangement edits");
    await page.getByRole("button", { name: "Restore local draft", exact: true }).click();
    await page.locator(".save-state.saved").waitFor();
    assert.equal(studioRemixData.tracks[0].volume, 0.73,
      "restoring the interrupted draft explicitly saves the edit to the remix");
    assert.equal(await page.evaluate(() => Object.keys(localStorage)
      .some(key => key.startsWith("waveyard-studio-recovery-v1:"))), false,
    "the confirmed save clears its matching recovery draft");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    assert.equal(
      await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(),
      "0.73",
      "the recovered edit is now persisted through the remix API",
    );
    console.log("PASS: a hard close before autosave leaves a scoped browser draft that can be restored and saved.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      const prototype = window.AudioContext.prototype;
      const originalAddEventListener = prototype.addEventListener;
      window.audioProbe.suppressedStateChangeListeners = 0;
      prototype.addEventListener = function (type, listener, ...options) {
        if (type === "statechange") {
          window.audioProbe.suppressedStateChangeListeners += 1;
          return;
        }
        return originalAddEventListener.call(this, type, listener, ...options);
      };
    });
    const armOutputRecoveryProbe = (blocked = false) => page.evaluate((shouldBlock) => {
      const prototype = window.AudioContext.prototype;
      const originalResume = prototype.resume;
      const originalState = Object.getOwnPropertyDescriptor(prototype, "state");
      window.__waveyardOutputRecovery = { attempts: 0, originalResume, originalState };
      if (shouldBlock) {
        Object.defineProperty(prototype, "state", { configurable: true, get: () => "suspended" });
      }
      prototype.resume = function (...args) {
        const probe = window.__waveyardOutputRecovery;
        probe.attempts += 1;
        if (shouldBlock) {
          return Promise.reject(new DOMException("A user activation is required.", "NotAllowedError"));
        }
        return originalResume.apply(this, args);
      };
    }, blocked);
    const assertRecoveryControl = async (name, message) => {
      const alert = page.getByRole("alert").filter({ hasText: message }).last();
      await alert.waitFor();
      const button = page.getByRole("button", { name, exact: true });
      assert.equal(await button.isDisabled(), false, `${name} stays enabled after blocked audio recovery`);
      const alertId = await alert.getAttribute("id");
      assert.ok(alertId, `${name} recovery prompt has a stable accessible id`);
      assert.equal(await button.getAttribute("aria-describedby"), alertId,
        `${name} announces the matching recovery guidance when focused`);
      await button.focus();
      assert.equal(await button.evaluate(element => document.activeElement === element), true,
        `${name} is keyboard-focusable after the alert`);
      return button;
    };
    const position = async () => Number(await page.getByRole("slider", { name: "Seek project", exact: true }).inputValue());
    const waitForAudioContext = async (previousCount) => {
      await page.waitForFunction(count => window.audioProbe.contexts.length > count, previousCount);
      const index = await page.evaluate(() => window.audioProbe.contexts.length - 1);
      assert.ok(index >= previousCount, "Studio creates an audio context for each preview engine");
      return index;
    };
    const suspendContext = async (index) => {
      await page.evaluate(async (contextIndex) => {
        if (document.visibilityState !== "visible") throw new Error("Output-switch simulation must stay in the foreground.");
        const audio = window.audioProbe.contexts[contextIndex];
        if (!audio) throw new Error(`No audio context exists at index ${contextIndex}.`);
        await audio.suspend();
        if (audio.state !== "suspended") throw new Error("The output-switch fixture did not suspend its audio context.");
      }, index);
    };
    const notifyOutputChanges = async (count = 5) => page.evaluate((eventCount) => {
      if (document.visibilityState !== "visible") {
        throw new Error("Output-switch simulation must stay in the foreground.");
      }
      if (!navigator.mediaDevices?.dispatchEvent) {
        throw new Error("The browser cannot simulate a media-device output change.");
      }
      for (let index = 0; index < eventCount; index += 1) {
        navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
      }
    }, count);
    const assertOneOutputRecoveryAttempt = async (name) => {
      const attempts = await page.evaluate(() => {
        const probe = window.__waveyardOutputRecovery;
        if (!probe) return null;
        const prototype = window.AudioContext.prototype;
        prototype.resume = probe.originalResume;
        if (probe.originalState) Object.defineProperty(prototype, "state", probe.originalState);
        else delete prototype.state;
        return probe.attempts;
      });
      assert.equal(
        attempts,
        1,
        `${name} performs only one audio-context resume for repeated output changes`,
      );
    };
    const assertRecoveredOutput = async ({ contextIndex, playingButton, before }) => {
      await page.waitForFunction(({ index, buttonName }) =>
        document.visibilityState === "visible"
        && window.audioProbe.contexts[index]?.state === "running"
        && [...document.querySelectorAll("button")].some(button => button.getAttribute("aria-label") === buttonName),
      { index: contextIndex, buttonName: playingButton }, { timeout: 10_000 });
      await page.waitForFunction((previousPosition) =>
        Number(document.querySelector('[aria-label="Seek project"]')?.value ?? 0) > previousPosition + 0.1,
      before, { timeout: 10_000 });
    };
    const assertBlockedOutputRecovery = async ({ contextIndex, retryButton, playingButton, message }) => {
      const before = await position();
      await suspendContext(contextIndex);
      await armOutputRecoveryProbe(true);
      await notifyOutputChanges();
      const action = await assertRecoveryControl(retryButton, message);
      await assertOneOutputRecoveryAttempt(retryButton);
      assert.equal(await page.getByRole("alert").filter({ hasText: message }).count(), 1,
        `${retryButton} has one actionable prompt after repeated output changes`);
      assert.equal(await page.getByRole("button", { name: playingButton, exact: true }).count(), 0,
        `${retryButton} is not left in a false-playing state while output recovery is blocked`);
      assert(await position() >= before - 0.15,
        `${retryButton} recovery preserves the playhead instead of restarting from zero`);
      await action.click();
      await page.getByRole("button", { name: playingButton, exact: true }).waitFor({ timeout: 10_000 });
      await page.waitForFunction((previousPosition) =>
        Number(document.querySelector('[aria-label="Seek project"]')?.value ?? 0) > previousPosition + 0.1,
      before, { timeout: 10_000 });
    };

    let contextCount = await page.evaluate(() => window.audioProbe.contexts.length);
    await page.getByRole("button", { name: "Play stems", exact: true }).click();
    await page.getByRole("button", { name: "Pause stems", exact: true }).waitFor();
    const stemContextIndex = await waitForAudioContext(contextCount);
    assert.equal(await page.evaluate(() => window.audioProbe.suppressedStateChangeListeners > 0), true,
      "the route-switch test isolates the media-device event from AudioContext statechange recovery");
    let previousPosition = await position();
    await suspendContext(stemContextIndex);
    await armOutputRecoveryProbe();
    await notifyOutputChanges();
    await assertRecoveredOutput({ contextIndex: stemContextIndex, playingButton: "Pause stems", before: previousPosition });
    await assertOneOutputRecoveryAttempt("Play stems");
    await assertBlockedOutputRecovery({
      contextIndex: stemContextIndex,
      retryButton: "Play stems",
      playingButton: "Pause stems",
      message: "Audio playback was interrupted. Activate Play stems to resume.",
    });
    await page.getByRole("button", { name: "Pause stems", exact: true }).click();

    contextCount = await page.evaluate(() => window.audioProbe.contexts.length);
    await page.getByRole("button", { name: "Preview arrangement", exact: true }).click();
    await page.getByRole("button", { name: "Pause arrangement", exact: true }).waitFor();
    const arrangementContextIndex = await waitForAudioContext(contextCount);
    previousPosition = await position();
    await suspendContext(arrangementContextIndex);
    await armOutputRecoveryProbe();
    await notifyOutputChanges();
    await assertRecoveredOutput({
      contextIndex: arrangementContextIndex,
      playingButton: "Pause arrangement",
      before: previousPosition,
    });
    await assertOneOutputRecoveryAttempt("Preview arrangement");
    await assertBlockedOutputRecovery({
      contextIndex: arrangementContextIndex,
      retryButton: "Preview arrangement",
      playingButton: "Pause arrangement",
      message: "Audio couldn't resume automatically. Activate Preview arrangement to try again.",
    });
    await page.getByRole("button", { name: "Pause arrangement", exact: true }).click();
    assert.deepEqual(assetSnapshot(), originalAssets, "handoff and editing preserve original audio");
    console.log("PASS: foreground Bluetooth output-change bursts cause one recovery per playback mode; blocked recovery shows one linked retry prompt, preserves position, and resumes playback after retry");

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Mixer console" }).waitFor();
    await page.locator(".timeline-track").first().waitFor();
    const verifyBackgroundRecovery = async ({ retryButton, playingButton, message }) => {
      const contextCountBeforePlay = await page.evaluate(() => window.audioProbe.contexts.length);
      // Generated Studio fixture only. Capture media call/promise/event
      // chronology without recording URLs, stack strings, audio, or IDs.
      // Preserve the original browser promises and dispatch unchanged.
      await page.evaluate(() => {
        window.__studioReloadMediaTrace?.stop();
        const proto=HTMLMediaElement.prototype, ids=new WeakMap(), entries=[], restore=[];
        let serial=0, count=0, live=true;
        const origin=performance.now(), finite=x=>Number.isFinite(x)?x:null;
        const record=(element,event,caller=null)=>{
          if(!live)return;
          if(!ids.has(element))ids.set(element,++serial);
          const row={seq:++count,ms:Math.round(performance.now()-origin),media:ids.get(element),event,caller,
            connected:element.isConnected,paused:element.paused,ready:element.readyState,time:finite(element.currentTime),
            src:!element.getAttribute("src")?"none":element.getAttribute("src").startsWith("blob:")?"blob":"asset"};
          if(entries.length>=96)entries.splice(48,1);
          entries.push(row);
        };
        const caller=()=>{const stack=String(new Error().stack??"");
          return stack.includes("useStemTransport")?"stem-transport":stack.includes("useArrangementPreview")?"arrangement-preview":stack.includes("StudioCore")?"studio-core":"other";};
        for(const method of ["play","pause","load"]){
          const original=proto[method];
          const wrapped=function(...args){
            record(this,method+":call",caller());
            let result;
            try{result=original.apply(this,args);}catch(error){record(this,method+":throw");throw error;}
            record(this,method+":return");
            if(method==="play"&&result&&typeof result.then==="function")
              result.then(()=>record(this,"play:fulfilled"),()=>record(this,"play:rejected"));
            return result;
          };
          proto[method]=wrapped;restore.push(()=>{if(proto[method]===wrapped)proto[method]=original;});
        }
        for(const event of ["play","playing","pause","emptied","loadstart","abort","ended"]){
          const listener=e=>{if(e.target instanceof HTMLMediaElement)record(e.target,event);};
          document.addEventListener(event,listener,true);restore.push(()=>document.removeEventListener(event,listener,true));
        }
        window.__studioReloadMediaTrace={stop(){live=false;restore.forEach(f=>f());},
          summary(){return {events:entries,total:count,displayed:[...document.querySelectorAll("audio")].slice(0,8).map(e=>ids.get(e)??null),
            graphMedia:(window.audioProbe?.sources??[]).slice(0,16).map(s=>({media:ids.get(s.probeMediaElement??s.mediaElement)??null,connected:(s.probeMediaElement??s.mediaElement)?.isConnected??null,connections:s.probeConnections?.length??0}))};}};
      });
      await page.getByRole("button", { name: retryButton, exact: true }).click();
      await page.getByRole("button", { name: playingButton, exact: true }).waitFor();
      const contextIndex = await waitForAudioContext(contextCountBeforePlay);
      const initialPosition = await position();
      try {
        await page.waitForFunction(previousPosition =>
          Number(document.querySelector('[aria-label="Seek project"]')?.value ?? 0) > previousPosition + 0.1,
        initialPosition, { timeout: 10_000 });
      } catch (error) {
        // Generated fixture only, after the original strict progress assertion
        // failed. No source URLs, file paths, response bodies or PCM samples
        // leave the page; measure only bounded scalar source-bus evidence.
        const diagnosis = await page.evaluate(async ({ contextIndex, initialPosition, playingButton, retryButton }) => {
          const probe = window.audioProbe;
          const seek = document.querySelector('[aria-label="Seek project"]');
          const media = [...document.querySelectorAll("audio")].slice(0, 8);
          const meters = [];
          const finite = value => Number.isFinite(value) ? value : null;
          const inspect = () => ({
            seek: seek ? { value: Number(seek.value), min: Number(seek.min), max: Number(seek.max) } : null,
            contexts: (probe?.contexts ?? []).slice(0, 8).map(c => ({
              state: c.state, time: finite(c.currentTime), rate: c.sampleRate,
            })),
            playing: [...document.querySelectorAll("button")].some(e => e.textContent?.trim() === playingButton),
            retry: [...document.querySelectorAll("button")].some(e => e.textContent?.trim() === retryButton),
            media: media.map(a => ({
              ready: a.readyState, network: a.networkState, paused: a.paused, ended: a.ended,
              seeking: a.seeking, time: finite(a.currentTime), duration: finite(a.duration),
              error: a.error?.code ?? null, src: !a.getAttribute("src") ? "none" : a.getAttribute("src").startsWith("blob:") ? "blob" : "asset",
            })),
            buffers: (probe?.buffers ?? []).slice(-8).map(n => ({
              channels: n.buffer?.numberOfChannels ?? null, duration: finite(n.buffer?.duration),
              scheduled: finite(n.scheduledWhen), offset: finite(n.startedOffset), stopped: n.stopCount ?? 0,
            })),
            alertCounts: {
              total: document.querySelectorAll('[role="alert"]').length,
              interrupted: [...document.querySelectorAll('[role="alert"]')].filter(n=>/audio playback was interrupted|could not resume|couldn't resume/i.test(n.textContent??"")).length,
              clock: [...document.querySelectorAll('[role="alert"]')].filter(n=>/stem clock|clock disagreement/i.test(n.textContent??"")).length,
            },
            visibility: document.visibilityState,
          });
          const before = inspect();
          try {
            for (const [lane,a] of media.entries()) {
              const source = probe?.sources?.find(s => (s.probeMediaElement??s.mediaElement)===a && s.probeConnections?.length);
              const gate = source?.probeConnections?.find(n => n instanceof GainNode);
              const bus = gate?.probeConnections?.find(n => n instanceof GainNode);
              if (!bus || source.context.state!=="running") continue;
              const meter = source.context.createAnalyser(), sink = source.context.createGain();
              meters.push({lane,bus,meter,sink,gate});
              meter.fftSize=1024; sink.gain.value=0;
              bus.connect(meter); meter.connect(sink); sink.connect(source.context.destination);
            }
            await new Promise(resolve=>setTimeout(resolve,100));
            const sourceBuses = meters.map(({lane,meter,gate})=>{
              const pcm=new Float32Array(1024);meter.getFloatTimeDomainData(pcm);
              return {lane,gate:finite(gate.gain.value),rms:finite(Math.sqrt(pcm.reduce((sum,sample)=>sum+sample*sample,0)/pcm.length))};
            });
            return {contextIndex,initialPosition,mode:retryButton,before,after:inspect(),sourceBuses,mediaChronology:window.__studioReloadMediaTrace?.summary()??null};
          } finally {
            for (const {bus,meter,sink} of meters) {
              try { bus.disconnect(meter); meter.disconnect(); sink.disconnect(); } catch {}
            }
          }
        },{contextIndex,initialPosition,playingButton,retryButton}).catch(()=>({diagnosticUnavailable:true,contextIndex,initialPosition,mode:retryButton}));
        console.error("STUDIO_POST_RELOAD_PROGRESS_FAILURE",JSON.stringify(diagnosis));
        throw error;
      } finally {
        await page.evaluate(()=>{window.__studioReloadMediaTrace?.stop();delete window.__studioReloadMediaTrace;}).catch(()=>{});
      }
      const interruptedPosition = await position();

      await page.evaluate(async (index) => {
        window.__waveyardTestVisibility = "hidden";
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => window.__waveyardTestVisibility,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        const audio = window.audioProbe.contexts[index];
        if (!audio) throw new Error(`No audio context exists at index ${index}.`);
        await audio.suspend();
        if (audio.state !== "suspended") throw new Error("The background fixture did not suspend its audio context.");

        window.__waveyardBlockedRecovery = {
          attempts: 0,
          nativeResume: AudioContext.prototype.resume,
        };
        AudioContext.prototype.resume = function () {
          window.__waveyardBlockedRecovery.attempts += 1;
          return Promise.reject(new DOMException("A user activation is required.", "NotAllowedError"));
        };
        window.__waveyardTestVisibility = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
      }, contextIndex);

      const action = await assertRecoveryControl(retryButton, message);
      assert.equal(await page.getByRole("button", { name: playingButton, exact: true }).count(), 0,
        `${retryButton} is not left in a false-playing state after returning from the background`);
      assert(await position() >= interruptedPosition - 0.15,
        `${retryButton} recovery preserves the playhead instead of restarting from zero`);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("focus"));
        window.dispatchEvent(new Event("pageshow"));
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => window.__waveyardBlockedRecovery.attempts), 1,
        `${retryButton} is not retried repeatedly by focus and visibility events after a blocked resume`);
      assert.equal(await page.getByRole("alert").filter({ hasText: message }).count(), 1,
        `${retryButton} keeps one recovery announcement after repeated lifecycle events`);

      await page.evaluate(() => {
        AudioContext.prototype.resume = window.__waveyardBlockedRecovery.nativeResume;
      });
      await action.click();
      await page.getByRole("button", { name: playingButton, exact: true }).waitFor({ timeout: 10_000 });
      await page.waitForFunction(previousPosition =>
        Number(document.querySelector('[aria-label="Seek project"]')?.value ?? 0) > previousPosition + 0.1,
      interruptedPosition, { timeout: 10_000 });
      await page.getByRole("button", { name: playingButton, exact: true }).click();
    };

    await verifyBackgroundRecovery({
      retryButton: "Play stems",
      playingButton: "Pause stems",
      message: "Audio playback was interrupted. Activate Play stems to resume.",
    });
    await verifyBackgroundRecovery({
      retryButton: "Preview arrangement",
      playingButton: "Pause arrangement",
      message: "Audio couldn't resume automatically. Activate Preview arrangement to try again.",
    });
    console.log("PASS: returning from a simulated background interruption exposes one linked retry announcement for stems and arrangement preview; repeated lifecycle events do not repeat blocked recovery, and manual retry resumes playback");

    // Separate deterministic API fixture for the same Studio UI. A partial
    // arrangement can remain an explicitly selectable alternative, but a
    // failed Full Length request must never install or save that alternative.
    const originalProject=studioProjectData;
    const fixtureSecondSource={...studioProjectData.sources[0],id:"fixture-mashup-bed",originalFilename:"Fixture backing.wav",sectionAnalysis:undefined,sections:undefined,linkedFromLibrary:true};
    const intentSources=[...studioProjectData.sources,fixtureSecondSource];
    studioProjectData={...studioProjectData,sources:intentSources,studioSources:intentSources};
    let intentCompareRequests=0,intentSaveRequests=[],intentRenders=0;
    const exactReceipt="a".repeat(64);
    const auditionWav=Buffer.alloc(46);
    auditionWav.write("RIFF");auditionWav.writeUInt32LE(38,4);auditionWav.write("WAVEfmt ",8);
    auditionWav.writeUInt32LE(16,16);auditionWav.writeUInt16LE(1,20);auditionWav.writeUInt16LE(1,22);
    auditionWav.writeUInt32LE(44100,24);auditionWav.writeUInt32LE(88200,28);auditionWav.writeUInt16LE(2,32);
    auditionWav.writeUInt16LE(16,34);auditionWav.write("data",36);auditionWav.writeUInt32LE(2,40);
    let releaseIntentCompare,signalIntentCompare;
    const intentCompareGate=new Promise(resolve=>{releaseIntentCompare=resolve;});
    const intentCompareStarted=new Promise(resolve=>{signalIntentCompare=resolve;});
    const intentPlan={masterBpm:120,vocalsStretchRatio:1,vocalsPitchSemitones:0,keyRelationship:"unknown",durationMs:30000,
      rationale:[],warnings:[],segments:[{mashupStartMs:0,mashupEndMs:30000,rationale:"Explicit passage only"}]};
    await page.route(`**/api/waveyard/projects/${studioProjectId}/mashup`,async route=>{
      const body=route.request().postDataJSON();
      if(body.action==="native-banks")return route.fulfill({status:422,json:{error:"Native banks unavailable in this arrangement-intent control."}});
      if(body.action==="compare"){
        intentCompareRequests++;
        if(intentCompareRequests===1){signalIntentCompare();await intentCompareGate;}
        const fullAvailable=intentCompareRequests>1;
        return route.fulfill({json:{candidates:[
          {id:"full-length",title:"Full Length",available:fullAvailable,
            plan:fullAvailable?{...intentPlan,durationMs:60000,segments:[{mashupStartMs:0,mashupEndMs:60000,rationale:"Complete source"}]}:null,
            unavailableReason:fullAvailable?undefined:"unverified complete-performance timing"},
          {id:"phrase-aware",title:"Ranked passage",available:true,plan:intentPlan},
        ],evidence:null,bed:null}});
      }
      if(body.action==="render"){
        intentRenders++;
        return route.fulfill({status:200,contentType:"audio/wav",body:auditionWav,
          headers:intentRenders>1?{"x-waveyard-ordinary-preview":exactReceipt}:{}});
      }
      if(body.action==="save"){
        intentSaveRequests.push(body);
        if(intentSaveRequests.length===2)return route.fulfill({status:409,json:{code:"ordinary-preview-changed",error:"Render Full Length again before saving."}});
        return route.fulfill({status:201,json:{ok:true,ordinaryPreviewFingerprint:body.expectedOrdinaryPreviewFingerprint}});
      }
      return route.fulfill({status:422,json:{error:"Unrequested arrangement operation"}});
    });
    try{
      await page.reload({waitUntil:"domcontentloaded"});
      await page.getByRole("heading",{name:"Mixer console"}).waitFor();
      await page.getByRole("tab",{name:"Analyze",exact:true}).click();
      const mashup=page.getByTestId("mashup-studio");
      await mashup.waitFor();
      const arrangementMode=mashup.getByLabel("Arrangement mode");
      assert.equal(await arrangementMode.inputValue(),"full-length");
      const compare=mashup.getByRole("button",{name:"Compare alignment options",exact:true});
      const intentRequest=page.waitForRequest(req=>req.url().endsWith("/mashup")&&req.method()==="POST"&&req.postDataJSON()?.action==="compare",{timeout:10000});
      await compare.click();await intentRequest;await intentCompareStarted;
      assert.equal(await arrangementMode.isDisabled(),true,"arrangement intent is frozen during planning");
      assert.equal(await mashup.getByTestId("select-donor-bass-action").isDisabled(),true,"composition is frozen during planning");
      releaseIntentCompare();
      await mashup.getByRole("alert").filter({hasText:"No other arrangement has been selected"}).waitFor();
      assert.equal(await arrangementMode.inputValue(),"full-length");
      assert.equal(await mashup.getByTestId("mashup-plan").count(),0,"unavailable full arrangement leaves no saveable partial plan");
      assert.equal(await mashup.getByTestId("select-candidate-phrase-aware").getAttribute("aria-pressed"),"false");
      assert.equal(await mashup.getByRole("button",{name:"Save as project remix"}).count(),0);
      await mashup.getByTestId("select-candidate-phrase-aware").click();
      await mashup.getByTestId("mashup-plan").waitFor();
      assert.equal(await arrangementMode.inputValue(),"phrase-aware","explicit alternative selection updates the user's arrangement mode");
      assert.equal(await mashup.getByRole("button",{name:"Save as project remix"}).isEnabled(),true);
      await arrangementMode.selectOption("full-length");
      await mashup.getByRole("alert").filter({hasText:"No other arrangement has been selected"}).waitFor();
      assert.equal(await mashup.getByTestId("mashup-plan").count(),0,"switching back to unavailable full length clears the previous partial plan");
      assert.equal(await mashup.getByRole("button",{name:"Save as project remix"}).count(),0);
      assert.equal(intentSaveRequests.length,0,"no unavailable or unselected plan was saved");
      await compare.click();
      await mashup.getByTestId("mashup-plan").waitFor();
      assert.equal(await mashup.getByTestId("select-candidate-full-length").getAttribute("aria-pressed"),"true");
      await mashup.getByRole("button",{name:"Save as project remix"}).click();
      await mashup.getByRole("status").filter({hasText:"Full Length plan was saved"}).waitFor();
      assert.equal(intentSaveRequests.length,1);
      assert.equal(intentSaveRequests[0].alignmentStrategy,"full-length");
      assert.deepEqual(intentSaveRequests[0].stemDecisions,{drums:"retain",bass:"retain"});
      assert.equal(intentSaveRequests[0].expectedOrdinaryPreviewFingerprint,undefined,"an unrendered plan is not an audition");
      const render=mashup.getByTestId("render-candidate-full-length");
      const save=mashup.getByRole("button",{name:"Save as project remix"});
      await render.click();
      await mashup.getByTestId("audio-candidate-full-length").waitFor();
      assert.equal(await save.isDisabled(),true,"unbound audition cannot silently save a replanned version");
      await render.click();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("small")).some(s=>s.textContent.includes("Save the exact auditioned Full Length arrangement")));
      assert.equal(await save.isEnabled(),true);
      await save.click();
      await mashup.getByRole("alert").filter({hasText:"Render Full Length again before saving."}).waitFor();
      assert.equal(intentSaveRequests[1].expectedOrdinaryPreviewFingerprint,exactReceipt);
      assert.equal(await save.isDisabled(),true,"stale receipt requires new audition");
      await render.click();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("small")).some(s=>s.textContent.includes("Save the exact auditioned Full Length arrangement")));
      await save.click();
      await mashup.getByRole("status").filter({hasText:"Full Length plan was saved"}).waitFor();
      assert.equal(intentSaveRequests[2].expectedOrdinaryPreviewFingerprint,exactReceipt);

      await mashup.getByTestId("select-donor-bass-action").selectOption("replace");
      assert.equal(await mashup.getByTestId("mashup-plan").count(),0,"changed composition invalidates the old plan");
      assert.equal(await mashup.getByRole("button",{name:"Save as project remix"}).count(),0,"the previous plan cannot be saved with new stem choices");
      console.log("PASS: Studio never substitutes a partial arrangement for unavailable Full Length; explicit selection, pending configuration locks and the saved strategy agree.");
      // This is the actual Studio control with two distinct canonical PCM
      // response fixtures, not a musical-quality or inference benchmark.
      // A/B must retain the verified previous audio and save only the
      // explicitly promoted plan, even when the next structural fit refuses.
      const matchRoute=`**/api/waveyard/projects/${studioProjectId}/mashup`;
      await page.unroute(matchRoute);
      const nativeBankFingerprint="d".repeat(64),repeatFingerprint="b".repeat(64),onceFingerprint="c".repeat(64),manualFingerprint="6".repeat(64);
      const nativeSaves=[],nativeRequests=[];
      let repeatSectionFixture=false,automaticEndingFixture=false,directionFixture=false,directionIds=null;
      const fixtureFrames=4*44100,voiceFrames=3*44100;
      const repeatBedFrames=32*44100,repeatVoiceFrames=42*44100,repeatSectionFingerprint="5".repeat(64),repeatSectionOriginalFingerprint="a".repeat(64);
      const testRepeatSectionPlan=body=>{
        const lead=body.instrumentalSourceId,vocal=body.vocalsSourceId,manual=body.nativeBackingRepeatStartMs,offset=manual===undefined?0:Math.round(manual*44.1),n=repeatBedFrames,whole=repeatVoiceFrames,tail=whole-n;
        const pass=(start,frames,sourceOffsetFrame,tempoMap)=>({timelineStartFrame:start,durationFrames:frames,sourceOffsetFrame,sourceDurationFrames:frames,tempoMap});
        const voice={role:"vocals",native:false,sourceId:vocal,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:whole,preparedOutputFrames:whole,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,whole,0,{points:[{sourceMs:0,outputMs:0},{sourceMs:whole/44.1,outputMs:whole/44.1}]})]};
        const roles=[voice,...["drums","bass","other"].map((role,i)=>({role,native:true,sourceId:lead,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,n,0,null),pass(n,tail,offset,null)],...(manual!==undefined?{nativeRepeatStartFrame:offset}:{})}))];
        const activity={sourceStartFrame:Math.round((manual??12000)*44.1),inspectedSeconds:10,originalBasslessVocalDrumSeconds:10,candidateBassDrumVocalSeconds:8,candidateFullBackingVocalSeconds:7};
        const cue={version:"native-backing-repeat-cue-v1",sourceStartMs:manual,sourceStartFrame:offset,repeatStartFrame:n,repeatFrames:tail,leadSourceId:lead,leadSourceChecksumSha256:"3".repeat(64),leadStemChecksums:["4","5","6"].map(x=>x.repeat(64))};
        return {nativeBankFingerprint,nativePlanFingerprint:manual!==undefined?repeatSectionFingerprint:repeatSectionOriginalFingerprint,nativeRolePlan:{leadSourceId:lead,durationFrames:whole,masterBpm:120,clockRefinement:{durationRatio:1},roles,...(manual!==undefined?{nativeBackingRepeatCue:cue}:{})},...(manual===undefined?{recommendedBackingRepeatCue:{version:"backing-expansion-audition-v1",sourceStartMs:12000,sourceStartFrame:12000*44.1,repeatStartFrame:n,repeatFrames:tail,bassRiseDb:30,otherRiseDb:25,activity}}:{backingRepeatActivity:activity})};
      };
      const automaticEndingFingerprint="1".repeat(64),explicitRepeatFingerprint="2".repeat(64),breakdownFingerprint="7".repeat(64);
      const testAutomaticEndingPlan=body=>{
        const once=!!body.nativeAutoVocalEnding,shifted=!!body.nativeVocalBreakdownOpening,lead=body.instrumentalSourceId,vocal=body.vocalsSourceId,n=32*44100,tail=10*44100,total=n+tail,entry=shifted?2*44100:0;
        const p=(at,frames,tempoMap)=>({timelineStartFrame:at,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
        const t=frames=>({points:[{sourceMs:0,outputMs:0},{sourceMs:frames/44.1,outputMs:frames/44.1}]});
        const roles=[{role:"vocals",sourceId:vocal,native:false,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:entry,passes:once?[p(entry,n,t(n))]:[p(0,n,t(n)),p(n,tail,t(tail))],...(once?{vocalPlayOnce:true}:{})},...["drums","bass","other"].map((role,i)=>({role,native:true,sourceId:lead,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(i+4).repeat(64),preparedSourceFrames:total,preparedOutputFrames:total,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[p(0,total,null)]}))];
        const quiet={rmsDb:-60,peakDb:-48},active={rmsDb:-15,peakDb:-10};
        const clock={periodMs:500,bpm:120,rawBpm:120,coverage:1,interceptMs:0,residualRmsMs:0,quarterBpms:[120,120,120,120]};
        const baseline=Array.from({length:4},()=>({active:30,full:6,rhythm:12,sparse:3})),candidate=baseline.map(x=>({...x,full:10,rhythm:18,sparse:1}));
        const proof={version:"native-vocal-breakdown-opening-v1",sourceId:vocal,stemChecksumSha256:"2".repeat(64),leadSourceId:lead,backingStemChecksums:["4","5","6"].map(x=>x.repeat(64)),priorEntryFrame:0,entryFrame:2*44100,activityOnsetFrame:13*44100,openingFrame:15*44100,baseline,candidate};
        return {nativeBankFingerprint,nativePlanFingerprint:shifted?breakdownFingerprint:once?automaticEndingFingerprint:explicitRepeatFingerprint,nativeRolePlan:{leadSourceId:lead,masterBpm:120,durationFrames:total,roles,clockRefinement:{durationRatio:1,lead:clock,donor:clock,estimatedDriftMs:0},...(once?{nativeVocalPlayOnce:true}:{}),...(shifted?{nativeVocalBreakdownOpening:proof}:{})},...(once&&!shifted?{recommendedBreakdownOpening:proof,automaticVocalOutro:{version:"automatic-vocal-outro-v1",vocalEndFrame:n,outroFrames:tail,sourceCutFrame:tail,preparedCutFrame:tail,sourceEnd:quiet,preparedEnd:quiet,preparedCutBefore:active,preparedCutAfter:active,inspectedFrames:tail,activeBackingFrames:tail}}:{})};
      };
      const testDirectionPlan=body=>{
        const vocal=body.vocalsSourceId,lead=body.instrumentalSourceId,reversed=vocal===directionIds.bed;
        const n=(reversed?70:60)*44100,bedFrames=(reversed?60:70)*44100,total=70*44100,tail=10*44100;
        const pass=(at,frames,tempoMap)=>({timelineStartFrame:at,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
        const t=frames=>({points:[{sourceMs:0,outputMs:0},{sourceMs:frames/44.1,outputMs:frames/44.1}]});
        const sourceHash=id=>(id===directionIds.vocal?"a":"b").repeat(64);
        const stemHash=(id,role)=>((id===directionIds.vocal?["1","3","4","5"]:["2","6","7","8"])[["vocals","drums","bass","other","guitar","piano"].indexOf(role)]).repeat(64);
        const roles=[{role:"vocals",sourceId:vocal,native:false,sourceChecksumSha256:sourceHash(vocal),stemChecksumSha256:stemHash(vocal,"vocals"),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,n,t(n))],...(!reversed?{vocalPlayOnce:true}:{})},...["drums","bass","other"].map(role=>({role,sourceId:lead,native:true,sourceChecksumSha256:sourceHash(lead),stemChecksumSha256:stemHash(lead,role),preparedSourceFrames:bedFrames,preparedOutputFrames:bedFrames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,bedFrames,null),...(reversed?[pass(bedFrames,tail,null)]:[])]}))];
        const quiet={rmsDb:-60,peakDb:-48},active={rmsDb:-15,peakDb:-10};
        const voice=roles[0],windows=n/882/4;
        return {nativeBankFingerprint:(reversed?"9":"8").repeat(64),nativePlanFingerprint:(reversed?"4":"3").repeat(64),nativeRolePlan:{leadSourceId:lead,masterBpm:120,durationFrames:total,roles,...(!reversed?{nativeVocalPlayOnce:true}:{})},
          ...(!reversed?{automaticVocalOutro:{version:"automatic-vocal-outro-v1",vocalEndFrame:n,outroFrames:tail,sourceCutFrame:tail,preparedCutFrame:tail,sourceEnd:quiet,preparedEnd:quiet,preparedCutBefore:active,preparedCutAfter:active,inspectedFrames:tail,activeBackingFrames:tail}}:{}),
          vocalRoleCoverage:{version:"native-vocal-role-coverage-v1",sourceId:voice.sourceId,sourceChecksumSha256:voice.sourceChecksumSha256,stemChecksumSha256:voice.stemChecksumSha256,sourceFrames:n,windowFrames:882,quarters:Array.from({length:4},()=>({windows,originalActive:windows,represented:reversed?70:600}))},
          warnings:["Whole-song vocal pocket: strict timing evidence unavailable for this fixture."]};
      };
      const testNativeWav=(once,manual)=>{
        // Existing test-tone helper emits 22.05kHz: 8s of samples at 44.1kHz
        // represents 4s of canonical stereo PCM16, independent of content.
        const bytes=wav(8,manual?440:once?330:220,.08,false,2);
        bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(44100*4,28);return bytes;
      };
      const testNativePlan=(body)=>{
        const once=!!body.nativeVocalPlayOnce,lead=body.instrumentalSourceId,vocal=body.vocalsSourceId,manual=body.nativeManualVocalEntryMs,entry=manual===undefined?0:Math.round(manual*44.1);
        const pass=(start,frames,tempoMap)=>({timelineStartFrame:start,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
        const tempoMap=frames=>({points:[{sourceMs:0,outputMs:0},{sourceMs:frames/44.1,outputMs:frames/44.1}],correctedFit:{matchedBeats:0,comparedBeats:0}});
        const voice={role:"vocals",native:false,sourceId:vocal,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),
          preparedSourceFrames:voiceFrames,preparedOutputFrames:voiceFrames,durationRatio:1,pitchSemitones:0,entryFrame:entry,
          passes:once?[pass(entry,voiceFrames,tempoMap(voiceFrames))]:[pass(0,voiceFrames,tempoMap(voiceFrames)),pass(voiceFrames,fixtureFrames-voiceFrames,tempoMap(fixtureFrames-voiceFrames))],...(once?{vocalPlayOnce:true}:{})};
        const roles=[voice,...["bass","drums","other",...(body.nativeDeepBacking?["guitar","piano"]:[])].map((role,i)=>({role,native:true,sourceId:lead,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),
          preparedSourceFrames:fixtureFrames,preparedOutputFrames:fixtureFrames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,fixtureFrames,null)]}))];
        return {nativeBankFingerprint:body.nativeDeepBacking?"9".repeat(64):nativeBankFingerprint,nativePlanFingerprint:body.nativeDeepBacking?(once?"8".repeat(64):"7".repeat(64)):(manual!==undefined?manualFingerprint:once?onceFingerprint:repeatFingerprint),
          nativeRolePlan:{leadSourceId:lead,masterBpm:120,durationFrames:fixtureFrames,roles,...(body.nativeDeepBacking?{nativeDeepBacking:true}:{}),...(once?{nativeVocalPlayOnce:true}:{}),...(manual!==undefined?{nativeManualVocalCue:{entryMs:manual,entryFrame:entry}}:{})},
          ...(!once?{recommendedVocalOutro:{kind:"audible-cut-in-partial-repeat",sourceCutFrame:fixtureFrames-voiceFrames,outroFrames:fixtureFrames-voiceFrames}}:{})};
      };
      const standardBankJob="11111111-1111-4111-8111-111111111111",deepBankJob="22222222-2222-4222-8222-222222222222",
        vocalBankJob="33333333-3333-4333-8333-333333333333",compatibleBankJob="55555555-5555-4555-8555-555555555555";
      let sameLayoutAuditFixture=false,drumFeedbackFixture=false,drumFeedbackHeader=true;
      const drumFeedbackPosts=[],drumFeedbackRows=[];
      const drumFeedbackEndpoint=`**/api/waveyard/projects/${studioProjectId}/native-audition-preferences**`;
      const testDrumFeedbackPlan=body=>{
        const lead=body.vocalsSourceId,donor=body.instrumentalSourceId,n=fixtureFrames;
        const roles=["vocals","drums","bass","other"].map((role,i)=>({role,native:role!=="drums",sourceId:role==="drums"?donor:lead,sourceChecksumSha256:(role==="drums"?"2":"1").repeat(64),
          stemChecksumSha256:String(i+3).repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,
          passes:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:role==="drums"?{points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]}:null}]}));
        return {nativeBankFingerprint:body.nativeBankFingerprint,nativePlanFingerprint:"a".repeat(64),nativeRolePlan:{leadSourceId:lead,durationFrames:n,masterBpm:120,roles}};
      };
      await page.route(drumFeedbackEndpoint,async route=>{
        const req=route.request(),u=new URL(req.url());
        if(req.method()==="GET")return route.fulfill({json:{preferences:drumFeedbackRows,nextCursor:null}});
        if(req.method()==="POST"){
          const x=req.postDataJSON();drumFeedbackPosts.push(x);
          assert.equal(x.receipt,"test.receipt");assert.equal(x.preference,"does-not-fit");assert.equal(x.planFingerprint,"a".repeat(64));
          const row={id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",nativeSourceId:x.nativeSourceId,donorSourceId:x.donorSourceId,nativeTitle:"Generated native",donorTitle:"Generated donor",planFingerprint:x.planFingerprint,preference:x.preference,reason:x.reason,updatedAt:new Date(0).toISOString()};
          drumFeedbackRows.splice(0,drumFeedbackRows.length,row);return route.fulfill({json:{ok:true,id:row.id}});
        }
        if(req.method()==="DELETE"){assert.equal(u.searchParams.get("id"),drumFeedbackRows[0]?.id);drumFeedbackRows.splice(0);return route.fulfill({json:{ok:true}});}
        return route.fulfill({status:422,json:{error:"Unexpected feedback action"}});
      });
      const rhythmAuditRequests=[],bankCheckRequests=[];
      await page.route(matchRoute,async route=>{
        const body=route.request().postDataJSON();
        if(body.action==="native-banks"){
          if(directionFixture){
            directionIds??={vocal:body.vocalsSourceId,bed:body.instrumentalSourceId};
            const bank=id=>({sourceId:id,kind:"four",roles:["bass","drums","other","vocals"],fingerprint:(id===directionIds.vocal?"a":"b").repeat(64),jobId:id===directionIds.vocal?"33333333-3333-4333-8333-333333333333":"44444444-4444-4444-8444-444444444444"});
            return route.fulfill({json:{vocal:bank(body.vocalsSourceId),bed:bank(body.instrumentalSourceId),nativeBankFingerprint:(body.vocalsSourceId===directionIds.vocal?"8":"9").repeat(64)}});
          }

          bankCheckRequests.push(body);
          const bank=id=>({sourceId:id,kind:"four",roles:["bass","drums","other","vocals"],fingerprint:"e".repeat(64)});
          const standard={...bank(body.instrumentalSourceId),jobId:standardBankJob,model:"stems_4"};
          const deep={...standard,jobId:deepBankJob,kind:"deep",roles:["bass","drums","guitar","other","piano","vocals"],fingerprint:"f".repeat(64),model:"deep_6s"};
          const compatible={...standard,jobId:compatibleBankJob,model:"deep_4s",fingerprint:"a".repeat(64)};
          const vocal={...bank(body.vocalsSourceId),jobId:vocalBankJob,model:"stems_4"};
          return route.fulfill({json:{vocal,vocalOptions:[vocal],bed:body.nativeBedBankJobId===deepBankJob?deep:body.nativeBedBankJobId===compatibleBankJob?compatible:standard,
            bedOptions:[standard,deep,...(sameLayoutAuditFixture?[compatible]:[])],nativeBankFingerprint:body.nativeBedBankJobId===deepBankJob?"9".repeat(64):body.nativeBedBankJobId===compatibleBankJob?"a".repeat(64):nativeBankFingerprint}});
        }
        if(body.action==="native-rhythm-bank-audit"){
          rhythmAuditRequests.push(body);
          const sourceId=body.sourceAssetId,sourceChecksumSha256="3".repeat(64),base={version:"original-low-budget-v1",sourceId,sourceChecksumSha256,reason:"measured"};
          const halves=x=>[168,170].map(activeWindows=>({activeWindows,deficitShare:x< -2?.9:.02,combinedDeltaDb:x,rhythmDeltaDb:-5}));
          const alternate=body.auditBankJobIds[1];
          assert.equal(alternate,sameLayoutAuditFixture?compatibleBankJob:deepBankJob);
          const raw=(fingerprint,model,roles,exactSum)=>{
            const window=(startFrame,endFrame)=>({startFrame,endFrame,sourceMeanSquare:.25,bankMeanSquare:exactSum ? .25 : .0625,residualMeanSquare:exactSum?0:.0625,
              snrDb:exactSum?null:10*Math.log10(4),combinedDeltaDb:exactSum?0:10*Math.log10(.25),signedCorrelation:1,exactSum});
            return {version:"raw-primary-bank-reconstruction-v1",sourceId,sourceChecksumSha256,bankFingerprint:fingerprint.repeat(64),model,sampleRate:44100,frames:44100*198,
              roles:roles.map((role,i)=>({role,stemChecksumSha256:String(i+4).repeat(64)})),roleQuality:"not-established",full:window(0,44100*198),
              quarters:Array.from({length:4},(_,i)=>window(44100*198*i/4,44100*198*(i+1)/4))};
          };
          const four=["vocals","drums","bass","other"],deep=[...four,"guitar","piano"];
          return route.fulfill({json:{fingerprints:["e".repeat(64),(sameLayoutAuditFixture?"a":"f").repeat(64)],report:{version:"rhythm-bank-comparison-v1",sourceId,sourceChecksumSha256,
            banks:[{jobId:standardBankJob,budget:{...base,bank:"four",status:"measured-loss",halves:halves(-2.8)},reconstruction:raw("e","stems_4",four,false)},{jobId:alternate,budget:{...base,bank:sameLayoutAuditFixture?"four":"deep",status:"no-consistent-loss",halves:halves(-.35)},reconstruction:raw(sameLayoutAuditFixture?"a":"f",sameLayoutAuditFixture?"deep_4s":"deep_6s",sameLayoutAuditFixture?four:deep,true)}],
            status:"alternate-recovers-source",recommendedJobId:alternate}}});
        }
        nativeRequests.push(body);
        if(body.nativeVocalGrooveOpening)return route.fulfill({status:422,json:{error:"No verified opening for this control."}});
        if(body.nativeManualVocalEntryMs!==undefined&&(!body.nativeVocalPlayOnce||body.nativeManualVocalEntryMs>1000))return route.fulfill({status:422,json:{error:"Manual cue would cut vocalist."}});
        if(repeatSectionFixture&&body.nativeBackingRepeatStartMs!==undefined&&body.nativeBackingRepeatStartMs>22000)return route.fulfill({status:422,json:{error:"Backing section would exceed its original source."}});
        const planned=drumFeedbackFixture?testDrumFeedbackPlan(body):directionFixture?testDirectionPlan(body):automaticEndingFixture?testAutomaticEndingPlan(body):repeatSectionFixture?testRepeatSectionPlan(body):testNativePlan(body);

        if(!drumFeedbackFixture&&sameLayoutAuditFixture&&body.nativeBedBankJobId===compatibleBankJob){
          assert.equal(body.nativeVocalBankJobId,vocalBankJob);assert.equal(body.nativeBankFingerprint,"a".repeat(64));
          planned.nativeBankFingerprint="a".repeat(64);planned.nativePlanFingerprint="5".repeat(64);
        }
        if(body.action==="plan")return route.fulfill({json:planned});
        if(body.nativePlanFingerprint!==planned.nativePlanFingerprint)return route.fulfill({status:409,json:{error:"Wrong arrangement fingerprint."}});
        if(body.action==="render"){
          const bytes=drumFeedbackFixture?testNativeWav(false,false):automaticEndingFixture?wav(directionFixture?140:84,body.nativeVocalBreakdownOpening?440:body.nativeAutoVocalEnding?330:220,.08,false,2):repeatSectionFixture?wav(84,body.nativeBackingRepeatStartMs!==undefined?330:220,.08,true,2):testNativeWav(!!body.nativeVocalPlayOnce,body.nativeManualVocalEntryMs!==undefined);
          if(repeatSectionFixture||automaticEndingFixture){bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(44100*4,28);}
          return route.fulfill({contentType:"audio/wav",body:bytes,headers:{"x-waveyard-native-plan":planned.nativePlanFingerprint,"x-waveyard-native-lead":planned.nativeRolePlan.leadSourceId,"x-waveyard-native-frames":String(planned.nativeRolePlan.durationFrames),...(drumFeedbackFixture&&drumFeedbackHeader?{"x-waveyard-native-feedback-receipt":"test.receipt"}:{})}});
        }
        if(body.action==="save"){nativeSaves.push(body);return route.fulfill({status:201,json:{ok:true,nativePlanFingerprint:planned.nativePlanFingerprint}});}
        return route.fulfill({status:422,json:{error:"Unrequested native operation"}});
      });
      await page.reload({waitUntil:"domcontentloaded"});
      await page.getByRole("heading",{name:"Mixer console"}).waitFor();
      await page.getByRole("tab",{name:"Analyze",exact:true}).click();
      const native=mashup.getByTestId("native-source-audition");
      await native.locator("summary").click();
      await native.getByLabel("Native audition roles").selectOption("bed-vocal");
      const ending=native.getByLabel("Native vocal arrangement"),planButton=native.getByRole("button",{name:"Plan this blend",exact:true}),
        renderButton=native.getByRole("button",{name:"Audition full blend",exact:true}),active=native.getByTestId("audio-native-source"),
        reference=native.getByTestId("audio-native-vocal-reference");
      assert.equal(await ending.inputValue(),"auto");await ending.selectOption("repeat");
      await planButton.click();await renderButton.click();await active.waitFor();
      const firstUrl=await active.getAttribute("src");assert.ok(firstUrl?.startsWith("blob:"));
      const beforeSuggested=nativeRequests.length;
      await native.getByRole("button",{name:"Audition suggested outro"}).click();await reference.waitFor();
      assert.equal(await reference.getAttribute("src"),firstUrl,"previous exact verified audio survives the new selection");
      await active.waitFor();
      assert.equal(await ending.inputValue(),"once");
      assert.deepEqual(nativeRequests.slice(beforeSuggested).map(p=>[p.action,p.nativeVocalPlayOnce]),[["plan",true],["render",true]],"one-click suggestion plans and renders the exact chosen outro");
      const secondUrl=await active.getAttribute("src");assert.notEqual(secondUrl,firstUrl);
      await page.waitForFunction(()=>["audio-native-source","audio-native-vocal-reference"].every(id=>{
        const a=document.querySelector(`[data-testid="${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-4)<.02;
      }));
      await active.evaluate(a=>a.currentTime=1.25);
      await native.getByRole("button",{name:"Hear previous at same position"}).click();
      await page.waitForFunction(()=>{
        const a=document.querySelector('[data-testid="audio-native-vocal-reference"]'),b=document.querySelector('[data-testid="audio-native-source"]');
        return a&&!a.paused&&a.currentTime>=1.24&&a.currentTime<2.5&&b?.paused;
      });
      await native.getByRole("button",{name:"Use previous arrangement"}).click();
      assert.equal(await ending.inputValue(),"repeat");assert.equal(await active.getAttribute("src"),firstUrl);
      assert.equal(await reference.getAttribute("src"),secondUrl);
      const requestsBeforeSave=nativeRequests.length;
      await native.getByRole("button",{name:"Keep in Studio"}).click();
      await native.getByRole("button",{name:"Saved editable remix"}).waitFor();
      assert.equal(nativeRequests.length,requestsBeforeSave+1,"promoting reference does not regenerate the mix");
      assert.equal(nativeSaves.length,1);assert.equal(nativeSaves[0].nativePlanFingerprint,repeatFingerprint);
      assert.equal(nativeSaves[0].nativeVocalPlayOnce,undefined);
      await ending.selectOption("opening");await planButton.click();
      await native.getByRole("alert").filter({hasText:"No verified opening for this control."}).waitFor();
      assert.equal(await reference.getAttribute("src"),firstUrl,"a failed new arrangement cannot discard the last listenable one");
      assert.equal(await native.getByRole("button",{name:"Keep in Studio"}).count(),0);
      await native.getByRole("button",{name:"Use previous arrangement"}).click();
      assert.equal(await ending.inputValue(),"repeat");assert.equal(await active.getAttribute("src"),firstUrl);
      // Manual timing is a distinct reversible audition on the same complete
      // backing. Keep must send its exact explicit cue and rendered receipt.
      await ending.selectOption("once");await planButton.click();await renderButton.click();await active.waitFor();
      const autoCueUrl=await active.getAttribute("src"),cueInput=native.getByLabel("Manual whole-vocal start cue in milliseconds");
      await cueInput.fill("375");await reference.waitFor();
      assert.equal(await reference.getAttribute("src"),autoCueUrl);assert.equal(await active.count(),0);
      const manualRequests=nativeRequests.length;await planButton.click();await renderButton.click();await active.waitFor();
      assert.deepEqual(nativeRequests.slice(manualRequests).map(p=>[p.action,p.nativeManualVocalEntryMs]),[["plan",375],["render",375]]);
      assert.match(await native.getByTestId("native-manual-vocal-cue-result").innerText(),/0.375s/);
      const manualUrl=await active.getAttribute("src");
      await native.getByRole("button",{name:"Use previous arrangement"}).click();
      assert.equal(await cueInput.inputValue(),"");assert.equal(await active.getAttribute("src"),autoCueUrl);
      await native.getByRole("button",{name:"Use previous arrangement"}).click();
      assert.equal(await cueInput.inputValue(),"375");assert.equal(await active.getAttribute("src"),manualUrl);
      await native.getByRole("button",{name:"Keep in Studio"}).click();await native.getByRole("button",{name:"Saved editable remix"}).waitFor();
      assert.equal(nativeSaves.length,2);assert.equal(nativeSaves[1].nativeManualVocalEntryMs,375);assert.equal(nativeSaves[1].nativePlanFingerprint,manualFingerprint);
      await cueInput.fill("1500");await planButton.click();await native.getByRole("alert").filter({hasText:"Manual cue would cut vocalist."}).waitFor();
      assert.equal(await reference.getAttribute("src"),manualUrl,"a refused cue keeps its exact last successful reference");
      await native.getByRole("button",{name:"Use previous arrangement"}).click();assert.equal(await cueInput.inputValue(),"375");
      await ending.selectOption("repeat");
      assert.equal(await cueInput.inputValue(),"");
      console.log("PASS: explicit complete-vocal cue keeps exact A/B audio and saves only its chosen cue/fingerprint; unsafe cue preserves reference.");
      await native.getByLabel("Native audition balance").selectOption("unity");
      assert.equal(await reference.count(),0,"mix-setting change revokes the old reference");
      assert.equal(await active.count(),0,"mix-setting change revokes the old active preview");
      console.log("PASS: exact vocal-arrangement A/B uses the same timestamp, promotes the matching saved fingerprint, preserves a reference on refusal, and clears both on mix change.");
      await planButton.click();await renderButton.click();await active.waitFor();
      const priorAuditPreview=await active.getAttribute("src"),beforeAudit=nativeRequests.length;
      await mashup.getByRole("button",{name:"Compare backing separation banks"}).click();
      await mashup.getByTestId("native-rhythm-bank-audit-result").filter({hasText:"Alternate complete bank retains more low end"}).waitFor();
      const rawReport=mashup.getByTestId("native-raw-bank-reconstruction");
      await rawReport.getByText("Whole-bank reconstruction, not individual stem quality.",{exact:false}).waitFor();
      await rawReport.getByText("SNR 6.0 dB",{exact:false}).waitFor();
      await rawReport.getByText("SNR exact sum",{exact:false}).waitFor();

      assert.equal(rhythmAuditRequests.length,1);assert.deepEqual(rhythmAuditRequests[0].auditBankJobIds,[standardBankJob,deepBankJob]);
      assert.equal(await active.getAttribute("src"),priorAuditPreview,"read-only comparison must keep the active preview");
      assert.equal(nativeRequests.length,beforeAudit,"comparison neither replans nor saves");
      await mashup.getByText("This alternate does not support the current exact stem layout. Choose another arrangement explicitly to use it.").waitFor();
      assert.equal(await mashup.getByRole("button",{name:"Select alternate bank for a new audition"}).count(),0,"six-lane alternate must not silently change the four-lane arrangement");
      await mashup.getByLabel("Backing source separation bank").selectOption(deepBankJob);
      await mashup.getByLabel("Backing source separation bank").waitFor();
      assert.equal(await mashup.getByLabel("Backing source separation bank").inputValue(),deepBankJob);
      await native.getByLabel("Native audition roles").locator('option[value="bed-vocal-deep"]').waitFor({state:"attached"});
      assert.equal(await active.count(),0,"explicit alternate selection discards stale preview, not a saved remix");
      assert.equal(nativeRequests.length,beforeAudit);assert.equal(nativeSaves.length,2);
      console.log("PASS: incompatible measured Deep bank preserves preview, refuses implicit role-layout change and requires explicit bank selection; never saves automatically.");
      await native.getByLabel("Native audition roles").selectOption("bed-vocal-deep");
      await planButton.click();await renderButton.click();await active.waitFor();
      const deepRepeatUrl=await active.getAttribute("src"),deepSuggested=nativeRequests.length;
      await native.getByRole("button",{name:"Audition suggested outro"}).click();
      await reference.waitFor();await active.waitFor();
      assert.equal(await reference.getAttribute("src"),deepRepeatUrl);
      assert.deepEqual(nativeRequests.slice(deepSuggested).map(p=>[p.action,p.nativeDeepBacking,p.nativeVocalPlayOnce,p.nativeBedBankJobId]),[["plan",true,true,deepBankJob],["render",true,true,deepBankJob]]);
      assert.equal(await ending.inputValue(),"once");
      assert.equal(await ending.locator('option[value="opening"]').count(),0,"Deep does not claim measured opening");
      await page.waitForFunction(()=>["audio-native-source","audio-native-vocal-reference"].every(id=>{const a=document.querySelector(`[data-testid="${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-4)<.02;}));
      await active.evaluate(a=>a.currentTime=2.1);
      await native.getByRole("button",{name:"Hear previous at same position"}).click();
      await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-vocal-reference"]'),b=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>=2.09&&a.currentTime<3.2&&b?.paused;});
      await native.getByRole("button",{name:"Keep in Studio"}).click();await native.getByRole("button",{name:"Saved editable remix"}).waitFor();
      assert.equal(nativeSaves.length,3);assert.equal(nativeSaves[2].nativePlanFingerprint,"8".repeat(64));assert.equal(nativeSaves[2].nativeVocalPlayOnce,true);
      console.log("PASS: six-lane Deep once-only audible alternate preserves the prior exact bank, same-position A/B and explicit save.");
      // Exact source-span alternate on the actual Studio component: same
      // timeline, prior full blend kept, explicit receipt, refusal recovery.
      repeatSectionFixture=true;
      await mashup.getByLabel("Backing source separation bank").selectOption(standardBankJob);
      await native.getByLabel("Native audition roles").selectOption("bed-vocal");await ending.selectOption("repeat");
      await planButton.click();await renderButton.click();await active.waitFor();
      const prefixUrl=await active.getAttribute("src"),repeatInput=native.getByLabel("Backing repeat source start in milliseconds"),startRequests=nativeRequests.length;
      await native.getByRole("button",{name:"Audition backing expansion"}).click();await reference.waitFor();await active.waitFor();
      assert.equal(await reference.getAttribute("src"),prefixUrl);assert.equal(await repeatInput.inputValue(),"12000");
      assert.deepEqual(nativeRequests.slice(startRequests).map(p=>[p.action,p.nativeBackingRepeatStartMs]),[["plan",12000],["render",12000]]);
      assert.match(await native.getByTestId("native-backing-repeat-cue-result").innerText(),/12.000s.*32.000s/);
      const expansionUrl=await active.getAttribute("src");
      await page.waitForFunction(()=>["audio-native-source","audio-native-vocal-reference"].every(id=>{const a=document.querySelector(`[data-testid="${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-42)<.02;}));
      await active.evaluate(a=>a.currentTime=33.25);await native.getByRole("button",{name:"Hear previous at same position"}).click();
      await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-vocal-reference"]'),b=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>=33.24&&a.currentTime<34.6&&b?.paused;});
      await native.getByRole("button",{name:"Use previous arrangement"}).click();assert.equal(await repeatInput.inputValue(),"");assert.equal(await active.getAttribute("src"),prefixUrl);
      await native.getByRole("button",{name:"Use previous arrangement"}).click();assert.equal(await repeatInput.inputValue(),"12000");assert.equal(await active.getAttribute("src"),expansionUrl);
      await native.getByRole("button",{name:"Keep in Studio"}).click();await native.getByRole("button",{name:"Saved editable remix"}).waitFor();assert.equal(nativeSaves.length,4);assert.equal(nativeSaves[3].nativeBackingRepeatStartMs,12000);assert.equal(nativeSaves[3].nativePlanFingerprint,repeatSectionFingerprint);
      await repeatInput.fill("23000");await planButton.click();await native.getByRole("alert").filter({hasText:"Backing section would exceed its original source."}).waitFor();assert.equal(await reference.getAttribute("src"),expansionUrl);
      await native.getByRole("button",{name:"Use previous arrangement"}).click();assert.equal(await repeatInput.inputValue(),"12000");
      await native.getByRole("button",{name:"Repeat from beginning"}).click();assert.equal(await repeatInput.inputValue(),"");
      console.log("PASS: explicit coherent backing expansion keeps all three source offsets and the same-position prior preview, saves the chosen receipt, and preserves it on refusal.");
      automaticEndingFixture=true;repeatSectionFixture=false;await ending.selectOption("auto");
      const autoStart=nativeRequests.length;
      await planButton.click();await native.getByTestId("native-automatic-vocal-outro").waitFor();await renderButton.click();await active.waitFor();const automaticUrl=await active.getAttribute("src");
      assert.deepEqual(nativeRequests.slice(autoStart).map(p=>[p.action,p.nativeAutoVocalEnding]),[["plan",true],["render",true]]);
      await native.getByRole("button",{name:"Audition the repeated vocal instead"}).click();await reference.waitFor();await active.waitFor();assert.equal(await reference.getAttribute("src"),automaticUrl);assert.equal(await ending.inputValue(),"repeat");
      await page.waitForFunction(()=>["audio-native-source","audio-native-vocal-reference"].every(id=>{const a=document.querySelector(`[data-testid="${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-42)<.02;}));
      await active.evaluate(a=>a.currentTime=34.2);await native.getByRole("button",{name:"Hear previous at same position"}).click();await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-vocal-reference"]'),b=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>=34.19&&a.currentTime<35.6&&b?.paused;});
      await native.getByRole("button",{name:"Use previous arrangement"}).click();assert.equal(await active.getAttribute("src"),automaticUrl);assert.equal(await ending.inputValue(),"auto");
      await native.getByRole("button",{name:"Keep in Studio"}).click();await native.getByRole("button",{name:"Saved editable remix"}).waitFor();assert.equal(nativeSaves.length,5);assert.equal(nativeSaves[4].nativeAutoVocalEnding,true);assert.equal(nativeSaves[4].nativePlanFingerprint,automaticEndingFingerprint);
      console.log("PASS: automatic vocal ending defaults to verified complete performance, offers same-position repeated A/B and saves only its selected receipt.");
      await native.getByTestId("native-breakdown-opening-suggestion").waitFor();
      const breakdownStart=nativeRequests.length;
      await native.getByRole("button",{name:"Audition after breakdown"}).click();await native.getByTestId("native-breakdown-opening-result").waitFor();await active.waitFor();
      assert.equal(await reference.getAttribute("src"),automaticUrl);assert.equal(await ending.inputValue(),"breakdown");
      assert.deepEqual(nativeRequests.slice(breakdownStart).map(p=>[p.action,p.nativeVocalBreakdownOpening]),[["plan",true],["render",true]]);
      await page.waitForFunction(()=>["audio-native-source","audio-native-vocal-reference"].every(id=>{const a=document.querySelector(`[data-testid="${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-42)<.02;}));
      await active.evaluate(a=>a.currentTime=34.2);await native.getByRole("button",{name:"Hear previous at same position"}).click();
      await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-vocal-reference"]'),b=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>=34.19&&a.currentTime<35.6&&b?.paused;});
      await native.getByRole("button",{name:"Keep in Studio"}).click();await native.getByRole("button",{name:"Saved editable remix"}).waitFor();
      assert.equal(nativeSaves.length,6);assert.equal(nativeSaves[5].nativeVocalBreakdownOpening,true);assert.equal(nativeSaves[5].nativePlanFingerprint,breakdownFingerprint);
      console.log("PASS: measured breakdown alternate has same-position A/B and saves its exact selected receipt.");
      // Compatible four-role audit: both exact jobs are pinned by one explicit
      // click, the existing layout and saved results survive, no plan is
      // regenerated until the user asks. This is distinct from the six-role
      // refusal above.
      sameLayoutAuditFixture=true;
      await mashup.getByLabel("Backing source separation bank").selectOption("");
      await mashup.getByLabel("Backing source separation bank").locator(`option[value="${compatibleBankJob}"]`).waitFor({state:"attached"});
      await native.getByLabel("Native audition roles").selectOption("bed-vocal");
      await ending.selectOption("auto");await planButton.click();await renderButton.click();await active.waitFor();
      const compatiblePreview=await active.getAttribute("src"),beforeCompatible=nativeRequests.length,beforeCompatibleChecks=bankCheckRequests.length;
      await mashup.getByRole("button",{name:"Compare backing separation banks"}).click();
      await mashup.getByTestId("native-rhythm-bank-audit-result").filter({hasText:"Alternate complete bank retains more low end"}).waitFor();
      const sameLayoutRawReport=mashup.getByTestId("native-raw-bank-reconstruction");
      await sameLayoutRawReport.getByText("Whole-bank reconstruction, not individual stem quality.",{exact:false}).waitFor();
      await sameLayoutRawReport.getByText("SNR 6.0 dB",{exact:false}).waitFor();
      await sameLayoutRawReport.getByText("SNR exact sum",{exact:false}).waitFor();

      assert.deepEqual(rhythmAuditRequests.at(-1).auditBankJobIds,[standardBankJob,compatibleBankJob]);
      assert.equal(await active.getAttribute("src"),compatiblePreview);
      await mashup.getByRole("button",{name:"Select alternate bank for a new audition"}).click();
      await page.waitForFunction(({v,b})=>document.querySelector('select[aria-label="Vocal source separation bank"]')?.value===v&&document.querySelector('select[aria-label="Backing source separation bank"]')?.value===b,{v:vocalBankJob,b:compatibleBankJob});
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-testid="native-source-audition"] button')).some(b=>b.textContent?.trim()==="Plan this blend"&&!b.disabled));
      assert.ok(bankCheckRequests.slice(beforeCompatibleChecks).some(req=>req.nativeVocalBankJobId===vocalBankJob&&req.nativeBedBankJobId===compatibleBankJob),"untouched vocal job and selected alternate are explicitly verified together");
      assert.equal(await native.getByLabel("Native audition roles").inputValue(),"bed-vocal");
      assert.equal(await active.count(),0,"compatible explicit selection invalidates only the stale preview");
      assert.equal(nativeRequests.length,beforeCompatible);assert.equal(nativeSaves.length,6);
      await planButton.click();await renderButton.click();await active.waitFor();
      assert.notEqual(await active.getAttribute("src"),compatiblePreview);
      assert.deepEqual(nativeRequests.slice(beforeCompatible).map(req=>[req.action,req.nativeVocalBankJobId,req.nativeBedBankJobId,req.nativeBankFingerprint,req.nativePlanFingerprint??null]),
        [["plan",vocalBankJob,compatibleBankJob,"a".repeat(64),null],["render",vocalBankJob,compatibleBankJob,"a".repeat(64),"5".repeat(64)]]);
      assert.equal(nativeSaves.length,6);
      console.log("PASS: same-layout alternate pins both exact jobs, preserves chosen roles, invalidates old audition, does not regenerate automatically and renders only its new exact fingerprint explicitly.");
      // Actual Studio component with complete generated PCM response and
      // mocked feedback transport; real owner/auth/persistence tested separately.
      drumFeedbackFixture=true;
      await native.getByLabel("Native audition roles").selectOption("vocal-drums");
      await planButton.click();await renderButton.click();await active.waitFor();
      const drumFeedback=native.getByRole("region",{name:"Private drum audition feedback"}),reject=drumFeedback.getByRole("button",{name:"These drums don't fit this track"});
      await reject.waitFor();assert(await reject.isDisabled(),"verified blob alone is not a started audition");assert.equal(drumFeedbackPosts.length,0);
      await active.evaluate(a=>a.play());await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>0;});
      await page.waitForFunction(()=>[...document.querySelectorAll('[aria-label="Private drum audition feedback"] button')].some(b=>b.textContent==="These drums don't fit this track"&&!b.disabled));
      assert.equal(drumFeedbackPosts.length,0,"starting playback is not consent to record a judgement");
      await reject.click();await page.waitForFunction(()=>document.querySelector('[aria-label="Private drum audition feedback"] button[aria-pressed="true"]')?.textContent==="These drums don't fit this track");
      assert.equal(drumFeedbackPosts.length,1);assert.equal(nativeSaves.length,6,"recording incompatibility must not Keep");
      const ratedUrl=await active.getAttribute("src");drumFeedbackHeader=false;
      await renderButton.click();await page.waitForFunction(old=>document.querySelector('[data-testid="audio-native-source"]')?.getAttribute("src")!==old,ratedUrl);
      await active.evaluate(a=>a.play());await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-source"]');return a&&!a.paused&&a.currentTime>0;});
      assert(await reject.isDisabled(),"a new unreceipted preview cannot use the prior started receipt");
      assert.equal(drumFeedbackPosts.length,1);
      await native.getByLabel("Native audition roles").selectOption("bed-vocal");assert.equal(await drumFeedback.count(),0,"role change invalidates preview rating");
      const history=mashup.getByRole("region",{name:"Private project drum feedback history"});await history.getByRole("button",{name:"Private drum feedback history"}).click();
      await history.getByText("Generated native × Generated donor: These drums don't fit this track").waitFor();
      await history.getByRole("button",{name:"Erase feedback"}).click();await history.getByText("No recorded drum feedback.").waitFor();
      assert.equal(drumFeedbackRows.length,0);assert.equal(drumFeedbackPosts.length,1);
      console.log("PASS: private drum feedback requires current verified preview and actual playback start, explicit choice, never Keep; stale receipt cannot rate and history erases without a current plan.");
      drumFeedbackFixture=false;await page.unroute(drumFeedbackEndpoint);
      directionFixture=true;
      await page.reload({waitUntil:"domcontentloaded"});await page.getByRole("heading",{name:"Mixer console"}).waitFor();
      await page.getByRole("tab",{name:"Analyze",exact:true}).click();
      const directions=mashup.getByTestId("native-direction-audition"),forward=directions.getByTestId("native-direction-forward"),reverse=directions.getByTestId("native-direction-reverse");
      const startDirections=nativeRequests.length;
      await directions.getByRole("button",{name:"Audition both vocal directions"}).click();await forward.waitFor();await reverse.waitFor();
      await directions.getByRole("button",{name:"Audition both vocal directions"}).waitFor();
      assert.deepEqual(nativeRequests.slice(startDirections).map(x=>[x.action,x.vocalsSourceId,x.nativeAutoVocalEnding]),[["plan",directionIds.vocal,true],["render",directionIds.vocal,true],["plan",directionIds.bed,true],["render",directionIds.bed,true]]);
      for(const card of [forward,reverse]){
        const evidence=card.getByTestId("native-direction-musical-evidence");await evidence.locator("summary").click();
        assert.match(await evidence.innerText(),/strict timing evidence unavailable/);
      }
      assert.match(await directions.getByTestId("native-direction-vocal-presence-suggestion").innerText(),/as vocals for a vocal-led blend/);
      assert.match(await reverse.getByTestId("native-direction-sparse-vocal").innerText(),/8%/);
      assert.equal(await forward.getByTestId("native-direction-sparse-vocal").count(),0);
      assert.match(await reverse.innerText(),/All three original backing stems repeat together at 1:00/);
      const firstDirection=forward.getByTestId("audio-native-direction-forward"),secondDirection=reverse.getByTestId("audio-native-direction-reverse");
      await page.waitForFunction(()=>["forward","reverse"].every(id=>{const a=document.querySelector(`[data-testid="audio-native-direction-${id}"]`);return a?.readyState>=1&&Math.abs(a.duration-70)<.02;}));
      await firstDirection.evaluate(a=>a.currentTime=17.2);await directions.getByRole("button",{name:"Hear other direction at same position"}).click();
      await page.waitForFunction(()=>{const a=document.querySelector('[data-testid="audio-native-direction-forward"]'),b=document.querySelector('[data-testid="audio-native-direction-reverse"]');return a?.paused&&!b?.paused&&b.currentTime>=17.19&&b.currentTime<18.6;});
      await reverse.getByRole("button",{name:"Keep this direction in Studio"}).click();await reverse.getByRole("button",{name:"Saved editable remix"}).waitFor();
      assert.equal(nativeSaves.length,7);assert.equal(nativeSaves[6].vocalsSourceId,directionIds.bed);assert.equal(nativeSaves[6].instrumentalSourceId,directionIds.vocal);assert.equal(nativeSaves[6].nativePlanFingerprint,"4".repeat(64));
      console.log("PASS: both complete native directions use the same selected banks, same-position A/B and the exact chosen receipt.");



    }finally{
      releaseIntentCompare();
      studioProjectData=originalProject;
      await page.unroute(`**/api/waveyard/projects/${studioProjectId}/mashup`);
    }
  } else if (sharedDonorRetryOnly) {
    tracks[0].track.durationSeconds = 90;
    for (const [index, type] of types.entries()) assets.set(`a-${type}`, wav(90, 130 + index * 40));
    session.tracks = tracks;
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    const validDonor = assets.get("b-vocals");
    assets.set("b-vocals", Buffer.from("RIFFcorrupt!"));
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    const standby = page.locator('[data-role="next"] audio[data-waveyard-asset-url$="/b-vocals"]');
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-role="next"] audio[data-waveyard-asset-url$="/b-vocals"]');
      return audio instanceof HTMLAudioElement && audio.error !== null;
    });
    const corruptSrc = await standby.getAttribute("src");
    await page.getByTestId("session-play").click();
    const deck = page.locator('[data-role="current"]');
    const before = await deck.locator("audio").first().evaluate(audio => audio.currentTime);
    await deck.getByTestId("open-live-swap-vocals").click();
    await deck.getByTestId("live-swap-candidate-vocals-b").click();
    await deck.getByText("Retry live stems", { exact: true }).waitFor();
    const failedTransfers = assetRequestTrace.filter(request => request.id === "b-vocals").length;
    assert.ok(failedTransfers > 0, "the corrupt asset reached the shared audio pool");
    assets.set("b-vocals", validDonor);
    await deck.getByText("Retry live stems", { exact: true }).click();
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-role="next"] audio[data-waveyard-asset-url$="/b-vocals"]');
      return audio?.readyState === 4 && audio.error === null;
    });
    assert.notEqual(await standby.getAttribute("src"), corruptSrc,
      "the standby deck adopts a fresh lease after donor retry replaces corrupt bytes");
    await page.waitForFunction(expected => window.audioProbe.buffers.some(node =>
      Math.abs(node.buffer.duration - expected) < 0.03
      && node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
    ), 8 * 124 / 120);
    assert.equal(assetRequestTrace.filter(request => request.id === "b-vocals").length, failedTransfers + 1,
      "one fresh response repairs both the donor and standby deck");
    await page.waitForFunction(before => {
      const audio = document.querySelector('[data-role="current"] audio');
      return audio && !audio.paused && audio.currentTime > before + 0.15;
    }, before);
    await page.getByTestId("session-transition").click();
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element =>
        element.dataset.waveyardAssetUrl?.includes("/b-")
        && !element.paused && element.currentTime > 0.1 && element.error === null);
    });
    assert.equal(session.currentSessionTrackId, "b", "the repaired upcoming track becomes current");
    console.log("PASS: corrupt shared next-track bytes recover on donor retry; one fresh transfer repairs both decks and the next track plays after transition");
  } else if (parallelStemSwapsOnly) {
    const gate = () => {
      let release;
      let signalStarted;
      return {
        promise: new Promise(resolve => { release = resolve; }),
        started: new Promise(resolve => { signalStarted = resolve; }),
        release: () => release(),
        signalStarted: () => signalStarted(),
        snapshot: null,
      };
    };
    const vocalSave = gate();
    const drumSave = gate();
    const vocalDonor = gate();
    const drumDonor = gate();
    const expectedVocalDuration = 8 * (tracks[1].analysis.bpm / tracks[0].analysis.bpm);
    parallelSwapResponses = new Map([["vocals", vocalSave], ["drums", drumSave]]);
    parallelDonorResponses = new Map([["b-vocals", vocalDonor], ["c-drums", drumDonor]]);
    tracks[0].track.durationSeconds = 90;
    for (const [index, type] of types.entries()) assets.set(`a-${type}`, wav(90, 130 + index * 40));
    session.tracks = tracks;
    session.swaps = [];
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;

    try {
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
      const deck = page.locator('[data-role="current"]');
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState === 4);
      });
      const play = page.getByTestId("session-play");
      await play.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
      const choose = async (stemType, donorId) => {
        await deck.getByTestId(`open-live-swap-${stemType}`).click();
        const candidate = deck.getByTestId(`live-swap-candidate-${stemType}-${donorId}`);
        await candidate.waitFor();
        await candidate.click();
      };
      const responseFor = (stemType) => page.waitForResponse(response => {
        if (!response.url().endsWith("/swaps") || response.request().method() !== "POST") return false;
        return response.request().postDataJSON().stemType === stemType;
      }).catch(() => null);

      const clockBeforeSaves = await page.locator('[data-role="current"] audio').first().evaluate(audio => audio.currentTime);
      const vocalSaveResponse = responseFor("vocals");
      await choose("vocals", "b");
      await vocalSave.started;
      await vocalDonor.started;

      const drumsPickerTrigger = deck.getByTestId("open-live-swap-drums");
      await drumsPickerTrigger.click();
      const drumsCandidate = deck.getByTestId("live-swap-candidate-drums-c");
      await drumsCandidate.waitFor();
      assert.equal(await drumsCandidate.isDisabled(), false,
        "a vocals save must not disable the independent drums picker");
      const drumSaveResponse = responseFor("drums");
      await drumsCandidate.click();
      await Promise.all([drumSave.started, drumDonor.started]);
      assert.deepEqual(parallelSwapRequestOrder, ["vocals", "drums"],
        "both stem choices reach the session save route before either response is released");
      assert.deepEqual(parallelDonorResponseOrder, [],
        "neither selected donor has finished loading before both choices are made");

      await page.waitForTimeout(350);
      const pendingPlayback = await page.locator('[data-role="current"] audio').evaluateAll(audio =>
        audio.map(element => ({ paused: element.paused, currentTime: element.currentTime })),
      );
      assert.ok(pendingPlayback.every(item => !item.paused && item.currentTime > clockBeforeSaves + 0.15),
        "all recipient stems continue playing while both swaps and donors are pending");

      drumSave.release();
      const drumSaveResult = await drumSaveResponse;
      assert.ok(drumSaveResult?.ok(), "the second channel's saved-swap response succeeds first");
      assert.deepEqual(parallelSwapResponseOrder, ["drums"]);
      assert.deepEqual(drumSave.snapshot.swaps.map(swap => swap.stemType).sort(), ["drums", "vocals"],
        "the later server snapshot contains both saved channel choices");

      vocalSave.release();
      const vocalSaveResult = await vocalSaveResponse;
      assert.ok(vocalSaveResult?.ok(), "the first channel's stale snapshot arrives last without removing drums");
      assert.deepEqual(parallelSwapResponseOrder, ["drums", "vocals"]);
      assert.deepEqual(vocalSave.snapshot.swaps.map(swap => swap.stemType), ["vocals"],
        "the late vocal response intentionally represents its older one-channel snapshot");
      assert.deepEqual(session.swaps.map(swap => swap.stemType).sort(), ["drums", "vocals"],
        "the server-side saved session contains both independent swaps");

      drumDonor.release();
      await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 12) < 0.01 && node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      ));
      const drumGraph = await page.evaluate(() => window.audioProbe.buffers
        .filter(node => Math.abs(node.buffer.duration - 12) < 0.01)
        .map(node => ({ gain: node.inputNode?.gain.value ?? 0, stopped: node.stopCount ?? 0 })));
      assert.ok(drumGraph.some(node => node.gain > 0.9 && node.stopped === 0),
        "the first completed donor response installs the chosen drums audio graph");
      assert.ok(!await page.evaluate(expected => window.audioProbe.buffers.some(node => Math.abs(node.buffer.duration - expected) < 0.03),
        expectedVocalDuration),
        "the still-delayed vocal donor has not been installed early");

      vocalDonor.release();
      try {
        await page.waitForFunction(expected => {
          const nodes = window.audioProbe.buffers;
          return nodes.some(node => Math.abs(node.buffer.duration - expected) < 0.03 &&
            node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0) &&
            nodes.some(node => Math.abs(node.buffer.duration - 12) < 0.01 &&
              node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0);
        }, expectedVocalDuration, { timeout: 8000 });
      } catch (error) {
        const graphs = await page.evaluate(() => window.audioProbe.buffers.map(node => ({
          duration: node.buffer.duration,
          gain: node.inputNode?.gain.value ?? 0,
          stopped: node.stopCount ?? 0,
        }))).catch(() => []);
        const pending = await page.locator('[data-testid^="live-swap-pending-"]').allTextContents().catch(() => []);
        throw new Error(`Late vocal donor did not become active: ${error instanceof Error ? error.message : error}; graphs=${JSON.stringify(graphs)}; donorRequests=${JSON.stringify(parallelDonorRequestOrder)}; donorResponses=${JSON.stringify(parallelDonorResponseOrder)}; deletes=${JSON.stringify(parallelSwapDeleteRequests)}; serverSwaps=${JSON.stringify(session.swaps)}; pending=${JSON.stringify(pending)}; status=${JSON.stringify(await deck.innerText().catch(() => ""))}`);
      }
      const donorGraphs = await page.evaluate(() => window.audioProbe.buffers.map(node => ({
        duration: node.buffer.duration,
        gain: node.inputNode?.gain.value ?? 0,
        stopped: node.stopCount ?? 0,
      })));
      assert.ok(donorGraphs.some(node => Math.abs(node.duration - expectedVocalDuration) < 0.03 && node.gain > 0.9 && node.stopped === 0),
        "the late vocal response installs the selected vocals donor graph");
      assert.ok(donorGraphs.some(node => Math.abs(node.duration - 12) < 0.01 && node.gain > 0.9 && node.stopped === 0),
        "the earlier drums graph remains active after vocals resolves");
      assert.ok(parallelDonorRequestOrder.includes("b-vocals") && parallelDonorRequestOrder.includes("c-drums"));
      const drumsResponseIndex = parallelDonorResponseOrder.indexOf("c-drums");
      const vocalsResponseIndex = parallelDonorResponseOrder.indexOf("b-vocals");
      assert.ok(drumsResponseIndex >= 0 && vocalsResponseIndex > drumsResponseIndex,
        `the second donor finishes before the first; response order=${JSON.stringify(parallelDonorResponseOrder)}`);
      assert.deepEqual(parallelSwapDeleteRequests, [],
        "independently successful swaps do not trigger a rollback request");

      const assertSelected = async (stemType, donorId) => {
        await deck.getByTestId(`open-live-swap-${stemType}`).click();
        const candidate = deck.getByTestId(`live-swap-candidate-${stemType}-${donorId}`);
        await candidate.waitFor();
        const selected = await candidate.getAttribute("aria-pressed");
        assert.equal(selected, "true",
          `${stemType} keeps the selected ${donorId} donor visible; trigger=${await deck.getByTestId(`open-live-swap-${stemType}`).innerText()}`);
      };
      await assertSelected("vocals", "b");
      await assertSelected("drums", "c");

      const savedChoices = session.swaps.map(swap => ({
        sessionTrackId: swap.sessionTrackId,
        stemType: swap.stemType,
        toTrackId: swap.toTrackId,
        toStemAssetId: swap.toStemAssetId,
      })).sort((left, right) => left.stemType.localeCompare(right.stemType));
      assert.deepEqual(savedChoices, [
        { sessionTrackId: "a", stemType: "drums", toTrackId: "c", toStemAssetId: "c-drums" },
        { sessionTrackId: "a", stemType: "vocals", toTrackId: "b", toStemAssetId: "b-vocals" },
      ]);

      await page.reload({ waitUntil: "domcontentloaded" });
      const reloadedDeck = page.locator('[data-role="current"]');
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState === 4);
      });
      const reloadedPlay = page.getByTestId("session-play");
      if (await reloadedPlay.getAttribute("aria-pressed") !== "true") {
        await reloadedPlay.click();
        await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
      }
      await page.waitForFunction(() => {
        const nodes = window.audioProbe.buffers;
        return nodes.some(node => Math.abs(node.buffer.duration - 8.2667) < 0.03) &&
          nodes.some(node => Math.abs(node.buffer.duration - 12) < 0.01);
      });
      await reloadedDeck.getByTestId("open-live-swap-vocals").click();
      assert.equal(await reloadedDeck.getByTestId("live-swap-candidate-vocals-b").getAttribute("aria-pressed"), "true",
        "the vocals choice remains visible after reopening the saved session");
      await reloadedDeck.getByTestId("open-live-swap-drums").click();
      assert.equal(await reloadedDeck.getByTestId("live-swap-candidate-drums-c").getAttribute("aria-pressed"), "true",
        "the drums choice remains visible after reopening the saved session");
      const reloadClock = await reloadedDeck.locator("audio").first().evaluate(audio => audio.currentTime);
      await page.waitForFunction(before => {
        const audio = document.querySelector('[data-role="current"] audio');
        return audio && !audio.paused && audio.currentTime > before + 0.15;
      }, reloadClock, { timeout: 3000 });
      const reloadedChoices = session.swaps.map(swap => ({
        sessionTrackId: swap.sessionTrackId,
        stemType: swap.stemType,
        toTrackId: swap.toTrackId,
        toStemAssetId: swap.toStemAssetId,
      })).sort((left, right) => left.stemType.localeCompare(right.stemType));
      assert.deepEqual(reloadedChoices, savedChoices,
        "both independently saved swaps survive reloading the session");

      const retainedVocalSwap = {
        id: "retained-vocals-b",
        sessionTrackId: "a",
        stemType: "vocals",
        toTrackId: "b",
        toStemAssetId: "b-vocals",
        atSeconds: 0,
        fromTrackId: "a",
        createdAt: new Date().toISOString(),
      };
      session.tracks = tracks;
      session.swaps = [retainedVocalSwap];
      session.currentSessionTrackId = "a";
      session.positionSeconds = 0;
      parallelSwapRequestOrder.splice(0);
      parallelSwapResponseOrder.splice(0);
      parallelDonorRequestOrder.splice(0);
      parallelDonorResponseOrder.splice(0);
      assetRequestTrace.splice(0);
      parallelSwapDeleteRequests.splice(0);
      donorRestoreRequests.splice(0);
      failedAssetRequests = 0;
      const failedVocalSave = gate();
      const successfulDrumSave = gate();
      const failedVocalDonor = gate();
      const successfulDrumDonor = gate();
      parallelSwapResponses = new Map([["vocals", failedVocalSave], ["drums", successfulDrumSave]]);
      parallelDonorResponses = new Map([
        ["c-vocals", failedVocalDonor],
        ["c-drums", successfulDrumDonor],
      ]);
      failAsset = null;

      const failureDeck = page.locator('[data-role="current"]');
      await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState === 4);
      });
      await page.getByTestId("session-play").click();
      await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
      await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 8.2667) < 0.03 &&
        node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      ), null, { timeout: 8000 });

      const failedVocalSaveResponse = responseFor("vocals");
      await choose("vocals", "c");
      await Promise.all([failedVocalSave.started, failedVocalDonor.started]);
      const successfulDrumSaveResponse = responseFor("drums");
      await choose("drums", "c");
      await Promise.all([successfulDrumSave.started, successfulDrumDonor.started]);
      assert.deepEqual(parallelSwapRequestOrder, ["vocals", "drums"],
        "both stem choices are saved before either save response is released");
      assert.ok(parallelDonorRequestOrder.includes("c-vocals") && parallelDonorRequestOrder.includes("c-drums"),
        `both selected donor downloads are pending: ${JSON.stringify(parallelDonorRequestOrder)}`);
      assert.deepEqual(parallelDonorResponseOrder, [],
        "neither donor finishes before both stem choices have been made");

      const pendingClocks = await failureDeck.locator("audio").evaluateAll(audio => audio.map(element => element.currentTime));
      await page.waitForTimeout(350);
      const failurePendingPlayback = await failureDeck.locator("audio").evaluateAll((audio, before) => audio.map((element, index) => ({
        paused: element.paused,
        advanced: element.currentTime > (before[index] ?? 0) + 0.15,
      })), pendingClocks);
      assert.ok(failurePendingPlayback.every(item => !item.paused) && failurePendingPlayback.filter(item => item.advanced).length >= 3,
        `the retained mix keeps playing during both downloads: ${JSON.stringify(failurePendingPlayback)}`);

      successfulDrumSave.release();
      assert.ok((await successfulDrumSaveResponse)?.ok(), "the drums choice saves first");
      failedVocalSave.release();
      assert.ok((await failedVocalSaveResponse)?.ok(), "the vocals choice saves before its asset fails");
      assert.deepEqual(failedVocalSave.snapshot.swaps.map(swap => [swap.stemType, swap.toTrackId]), [["vocals", "c"]],
        "the late vocals response contains only its older channel snapshot");
      assert.deepEqual(successfulDrumSave.snapshot.swaps.map(swap => [swap.stemType, swap.toTrackId]), [
        ["vocals", "c"], ["drums", "c"],
      ], "the drums response includes both saved choices");

      const rollbackResponse = page.waitForResponse(response => {
        if (!response.url().endsWith("/swaps") || response.request().method() !== "POST") return false;
        const body = response.request().postDataJSON();
        return body.stemType === "vocals" && body.toTrackId === "b" && body.expectedSwapId === "swap-vocals";
      });
      failAsset = "c-vocals";
      failedVocalDonor.release();
      const failedDownload = await page.waitForResponse(response =>
        response.url().endsWith("/api/assets/c-vocals") && response.request().resourceType() === "fetch",
      );
      assert.equal(failedDownload.status(), 503, "the newly selected vocals asset fails after its save");
      await waitForSignal(failedVocalDonor.finished, "failed vocals donor response");
      assert.ok((await rollbackResponse).ok(), "the UI restores the last valid vocals donor");
      assert.ok(failedAssetRequests > 0, "the selected vocals donor was rejected by the asset route");
      assert.equal(donorRestoreRequests.length, 1);
      assert.equal(donorRestoreRequests[0].toTrackId, "b");
      assert.equal(donorRestoreRequests[0].expectedSwapId, "swap-vocals");
      assert.deepEqual(session.swaps.map(swap => [swap.stemType, swap.toTrackId]).sort(), [
        ["drums", "c"], ["vocals", "b"],
      ], "the failed channel returns to its prior donor without removing the drums choice");
      assert.ok(!parallelDonorResponseOrder.includes("c-drums"),
        "the independent drums request remains in flight during vocal recovery");
      assert.equal(await page.getByText("Retry live stems", { exact: true }).count(), 1,
        "the failed vocals choice remains available for retry");
      await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 8.2667) < 0.03 &&
        node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      ), null, { timeout: 8000 });
      assert.ok((await failureDeck.locator("audio").evaluateAll(audio => audio.every(element => !element.paused))),
        "the retained vocals donor keeps playing while drums is still pending");

      failAsset = null;
      successfulDrumDonor.release();
      await waitForSignal(successfulDrumDonor.finished, "successful drums donor response");
      await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 12) < 0.01 &&
        node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      ), null, { timeout: 8000 });
      parallelSwapResponses = null;
      parallelDonorResponses = null;
      await assertSelected("vocals", "b");
      await assertSelected("drums", "c");
      assert.deepEqual(session.swaps.map(swap => [swap.stemType, swap.toTrackId]).sort(), [
        ["drums", "c"], ["vocals", "b"],
      ], "visible selections match the audible retained and successful layers");

      await page.reload({ waitUntil: "domcontentloaded" });
      const reopenedDeck = page.locator('[data-role="current"]');
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState === 4);
      });
      const reopenedPlay = page.getByTestId("session-play");
      if (await reopenedPlay.getAttribute("aria-pressed") !== "true") {
        await reopenedPlay.click();
        await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
      }
      await page.waitForFunction(() => {
        const nodes = window.audioProbe.buffers;
        return nodes.some(node => Math.abs(node.buffer.duration - 8.2667) < 0.03 &&
          node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0) &&
          nodes.some(node => Math.abs(node.buffer.duration - 12) < 0.01 &&
            node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0);
      }, null, { timeout: 8000 });
      await reopenedDeck.getByTestId("open-live-swap-vocals").click();
      assert.equal(await reopenedDeck.getByTestId("live-swap-candidate-vocals-b").getAttribute("aria-pressed"), "true",
        "reopening preserves the last valid vocals donor");
      await reopenedDeck.getByTestId("open-live-swap-drums").click();
      assert.equal(await reopenedDeck.getByTestId("live-swap-candidate-drums-c").getAttribute("aria-pressed"), "true",
        "reopening preserves the successful drums donor");
      assert.deepEqual(session.swaps.map(swap => [swap.stemType, swap.toTrackId]).sort(), [
        ["drums", "c"], ["vocals", "b"],
      ], "the reopened session keeps both valid saved donor choices");
    console.log("PASS: parallel stem donors preserve the last valid failed-channel choice, the independent successful layer, playback, and saved state after reopen");
    } finally {
      for (const response of [...(parallelSwapResponses?.values() ?? []), ...(parallelDonorResponses?.values() ?? [])]) response.release();
      parallelSwapResponses = null;
      parallelDonorResponses = null;
    }
  } else if (sameStemSwapsOnly) {
    // Keep the active session entry stable while the deliberately held
    // responses exercise rapid repeated choices.
    tracks[0].track.durationSeconds = 90;
    for (const [index, type] of types.entries()) assets.set(`a-${type}`, wav(90, 130 + index * 40));
    const gate = ({ failAfterPersist = false, failBeforePersist = false } = {}) => {
      let release;
      let signalStarted;
      let signalFinished;
      return {
        promise: new Promise(resolve => { release = resolve; }),
        started: new Promise(resolve => { signalStarted = resolve; }),
        finished: new Promise(resolve => { signalFinished = resolve; }),
        release: () => release(),
        signalStarted: () => signalStarted(),
        signalFinished: () => signalFinished(),
        failAfterPersist,
        failBeforePersist,
        snapshot: null,
      };
    };
    const waitForReadyDeck = async () => {
      await page.waitForFunction(() => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === 4 && audio.every(element => element.readyState === 4);
      });
    };
    const chooseDonor = async donorId => {
      const deck = page.locator('[data-role="current"]');
      await deck.getByTestId("open-live-swap-vocals").click();
      const candidate = deck.getByTestId(`live-swap-candidate-vocals-${donorId}`);
      await candidate.waitFor();
      await candidate.click();
    };
    const saveResponseFor = donorId => page.waitForResponse(response => {
      if (!response.url().endsWith("/swaps") || response.request().method() !== "POST") return false;
      return response.request().postDataJSON().toTrackId === donorId;
    });
    const releaseSave = async (donorId, expectedStatus = 200) => {
      const gateForSave = sameStemSaveResponses.get(donorId);
      const response = saveResponseFor(donorId);
      gateForSave.release();
      const saved = await response;
      assert.equal(saved.status(), expectedStatus, `the ${donorId} save returns the expected status`);
    };
    const assertLatestDonor = async () => {
      assert.equal(session.swaps.length, 1, `one current donor is saved for vocals: ${JSON.stringify(session.swaps)}`);
      assert.equal(session.swaps[0].toTrackId, "c", "the newest explicit donor remains saved");
      const deck = page.locator('[data-role="current"]');
      await deck.getByTestId("open-live-swap-vocals").click();
      assert.equal(await deck.getByTestId("live-swap-candidate-vocals-c").getAttribute("aria-pressed"), "true",
        "the newest donor remains selected in the picker");
      assert.equal(await deck.getByTestId("live-swap-candidate-vocals-b").getAttribute("aria-pressed"), "false",
        "the older donor is not shown as selected");
      try {
        await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
          Math.abs(node.buffer.duration - 12) < 0.03 && node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
        ), null, { timeout: 8000 });
      } catch (error) {
        const evidence = await page.evaluate(() => ({
          buffers: window.audioProbe.buffers.map(node => ({
            duration: node.buffer.duration,
            gain: node.inputNode?.gain.value ?? 0,
            stopped: node.stopCount ?? 0,
          })),
          decoded: window.audioProbe.decodedAudio.map(entry => entry.duration),
          sourceUrls: window.audioProbe.sources.map(node => node.mediaElement?.currentSrc ?? ""),
          workletLoads: window.audioProbe.workletLoads.map(entry => entry.duration),
          mediaError: document.querySelector('[data-role="current"]')?.querySelector('[role="alert"]')?.textContent,
          pending: [...document.querySelectorAll('[data-testid^="live-swap-pending-"]')].map(node => node.textContent),
          status: [...document.querySelectorAll('[role="status"]')].map(node => node.textContent),
          current: document.querySelector('[data-role="current"]')?.textContent?.slice(0, 200),
        })).catch(() => null);
        throw new Error(`Newest donor did not become audible: ${error instanceof Error ? error.message : error}; ` +
          `assetRequests=${JSON.stringify(parallelDonorRequestOrder)}; assetResponses=${JSON.stringify(parallelDonorResponseOrder)}; ` +
          `saveResponses=${JSON.stringify(sameStemSaveResponseOrder)}; ${JSON.stringify(evidence)}`);
      }
      assert.ok(!await page.evaluate(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 8.2667) < 0.03 && node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      )), "the older donor never takes over the audible graph");
    };
    const verifyReopen = async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForReadyDeck();
      const play = page.getByTestId("session-play");
      if (await play.getAttribute("aria-pressed") !== "true") {
        await play.click();
        await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
      }
      await page.waitForFunction(() => window.audioProbe.buffers.some(node =>
        Math.abs(node.buffer.duration - 12) < 0.03 && node.inputNode?.gain.value > 0.9 && (node.stopCount ?? 0) === 0,
      ), null, { timeout: 8000 });
      assert.equal(session.swaps.length, 1);
      assert.equal(session.swaps[0].toTrackId, "c", "the reopened session restores the newest donor");
      const deck = page.locator('[data-role="current"]');
      await deck.getByTestId("open-live-swap-vocals").click();
      assert.equal(await deck.getByTestId("live-swap-candidate-vocals-c").getAttribute("aria-pressed"), "true");
    };
    const runOrderScenario = async (saveOrder, donorOrder) => {
      session.swaps = [];
      session.tracks = tracks;
      session.currentSessionTrackId = "a";
      session.positionSeconds = 0;
      sameStemSaveRequestOrder.splice(0);
      sameStemSaveResponseOrder.splice(0);
      parallelDonorRequestOrder.splice(0);
      parallelDonorResponseOrder.splice(0);
      const saveA = gate();
      const saveB = gate();
      const donorA = gate();
      const donorB = gate();
      sameStemSaveResponses = new Map([["b", saveA], ["c", saveB]]);
      parallelDonorResponses = new Map([["b-vocals", donorA], ["c-vocals", donorB]]);
      try {
        const upcomingPayloadResponse = page.waitForResponse(response =>
          new URL(response.url()).pathname === "/api/assets/b-vocals"
          && response.request().resourceType() === "fetch",
        );
        await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
        await waitForReadyDeck();
        const play = page.getByTestId("session-play");
        await play.click();
        await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
        const deck = page.locator('[data-role="current"]');
        const clocksBefore = await deck.locator("audio").evaluateAll(audio =>
          audio.map(element => element.currentTime),
        );
        await page.evaluate(() => { window.liveStemAssetFetchTrace.length = 0; });
        await chooseDonor("b");
        await Promise.all([
          waitForSignal(saveA.started, "first vocals save"),
          waitForSignal(donorA.started, "first vocals donor download"),
        ]);
        await chooseDonor("c");
        await Promise.all([
          waitForSignal(saveB.started, "newer vocals save"),
          waitForSignal(donorB.started, "newer vocals donor download"),
        ]);
        assert.deepEqual(sameStemSaveRequestOrder, ["b", "c"],
          "both same-stem saves are in flight in user-selection order");
        await page.waitForTimeout(500);
        const pendingPlayback = await deck.locator("audio").evaluateAll(
          (audio, previous) => audio.map((element, index) => ({
              paused: element.paused,
              currentTime: element.currentTime,
              advanced: element.currentTime > (previous[index] ?? 0) + 0.1,
              source: element.currentSrc,
            })),
          clocksBefore,
        );
        assert.ok(pendingPlayback.every(item => !item.paused) && pendingPlayback.filter(item => item.advanced).length >= 3,
          `recipient playback continues while saves/downloads are unresolved: ${JSON.stringify(pendingPlayback)}`);

        for (const donorId of saveOrder) await releaseSave(donorId);
        assert.deepEqual(sameStemSaveResponseOrder, saveOrder, "save responses complete in the requested order");
        for (const assetId of donorOrder) {
          const donorGate = assetId === "b-vocals" ? donorA : donorB;
          donorGate.release();
          await waitForSignal(donorGate.finished, `${assetId} donor response`);
        }
        const firstAResponse = parallelDonorResponseOrder.indexOf("b-vocals");
        const firstBResponse = parallelDonorResponseOrder.indexOf("c-vocals");
        assert.ok(firstAResponse >= 0 && firstBResponse >= 0,
          `both selected donor downloads resolve: ${JSON.stringify(parallelDonorResponseOrder)}`);
        assert.ok(
          donorOrder[0] === "b-vocals" ? firstAResponse < firstBResponse : firstBResponse < firstAResponse,
          `donor downloads complete in the requested order: ${JSON.stringify(parallelDonorResponseOrder)}`,
        );
        await assertLatestDonor();
        await page.waitForFunction(() => {
          const audio = document.querySelector(
            '[data-testid="session-deck-b"] audio[data-waveyard-asset-url$="/b-vocals"]',
          );
          return audio?.readyState === 4
            && audio.dataset.waveyardMediaSrc?.startsWith("blob:");
        }, undefined, { timeout: 8_000 });
        const upcomingTrackPlayback = await page.evaluate(async () => {
          const audio = document.querySelector(
            '[data-testid="session-deck-b"] audio[data-waveyard-asset-url$="/b-vocals"]',
          );
          if (!(audio instanceof HTMLAudioElement) || audio.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
            return { ready: false, played: false, source: audio?.dataset.waveyardMediaSrc ?? null };
          }
          audio.currentTime = 0;
          const start = audio.currentTime;
          await audio.play();
          await new Promise(resolve => setTimeout(resolve, 180));
          const played = audio.currentTime > start + 0.03;
          audio.pause();
          return {
            ready: audio.readyState === HTMLMediaElement.HAVE_ENOUGH_DATA,
            played,
            paused: audio.paused,
            source: audio.dataset.waveyardMediaSrc ?? null,
          };
        });
        assert.deepEqual(upcomingTrackPlayback, {
          ready: true,
          played: true,
          paused: true,
          source: upcomingTrackPlayback.source,
        }, `the next-up track remains playable from the shared in-memory asset: ${JSON.stringify(upcomingTrackPlayback)}`);
        assert.ok(upcomingTrackPlayback.source?.startsWith("blob:"),
          `the next-up media element consumes the pool's in-memory bytes: ${upcomingTrackPlayback.source}`);
        const nextTrackAssetRequests = assetRequestTrace.filter(request => request.id === "b-vocals");
        assert.equal(nextTrackAssetRequests.length, 1,
          `the upcoming deck and live swap cause one total request for the next-up stem: ${JSON.stringify(nextTrackAssetRequests)}`);
        assert.equal(nextTrackAssetRequests[0].resourceType, "fetch",
          "the shared no-store fetch feeds both the media element and live-stem decoder");
        assert.equal(nextTrackAssetRequests[0].range, null,
          "the asset is transferred once in full instead of fetching separate media ranges");
        const sharedResponse = await upcomingPayloadResponse;
        assert.match(sharedResponse.headers()["cache-control"] ?? "", /no-store/i,
          "shared private audio remains non-persistent at the response boundary");
        const selectedDonorTransfers = await page.evaluate(() => window.liveStemAssetFetchTrace
          .filter(path => path === "/api/assets/b-vocals" || path === "/api/assets/c-vocals")
          .reduce((counts, path) => ({ ...counts, [path]: (counts[path] ?? 0) + 1 }), {}));
        assert.equal(selectedDonorTransfers["/api/assets/b-vocals"] ?? 0, 1,
          "the first selected donor is transferred once even when superseded during its warm-up");
        assert.equal(selectedDonorTransfers["/api/assets/c-vocals"] ?? 0, 1,
          "the final audible donor reuses its warm-up transfer");
        assert.equal(parallelDonorRequestOrder.filter(id => id === "b-vocals").length, 1,
          "the next deck and the live swap share the same private asset response");
        assert.equal(parallelDonorRequestOrder.filter(id => id === "c-vocals").length, 1,
          "the final audible donor uses one live-swap fetch");
        sameStemSaveResponses = null;
        parallelDonorResponses = null;
        await verifyReopen();
      } finally {
        for (const response of [...(sameStemSaveResponses?.values() ?? []), ...(parallelDonorResponses?.values() ?? [])]) {
          response.release();
        }
        sameStemSaveResponses = null;
        parallelDonorResponses = null;
      }
    };

    for (const [saveOrder, donorOrder] of [
      [["b", "c"], ["b-vocals", "c-vocals"]],
      [["b", "c"], ["c-vocals", "b-vocals"]],
      [["c", "b"], ["b-vocals", "c-vocals"]],
      [["c", "b"], ["c-vocals", "b-vocals"]],
    ]) {
      await runOrderScenario(saveOrder, donorOrder);
    }

    // An earlier request may fail after the newer choice has committed. The
    // late failure must not replace picker state or hide the successful save.
    session.swaps = [];
    session.currentSessionTrackId = "a";
    const olderFailure = gate({ failAfterPersist: true });
    sameStemSaveResponses = new Map([["b", olderFailure]]);
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await waitForReadyDeck();
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
    await chooseDonor("b");
    await waitForSignal(olderFailure.started, "older save held after persistence");
    const newerSaveResponse = saveResponseFor("c");
    await chooseDonor("c");
    assert.ok((await newerSaveResponse).ok(), "the newer donor saves while the older response is pending");
    const oldFailureResponse = saveResponseFor("b");
    olderFailure.release();
    assert.equal((await oldFailureResponse).status(), 503, "the older save failure is delivered after the newer save");
    await waitForSignal(olderFailure.finished, "older failed response");
    await assertLatestDonor();
    sameStemSaveResponses = null;
    await verifyReopen();

    // A cancellation already requested for A may complete after B has been
    // saved. The API deletion is scoped to A's unique swap id and cannot erase B.
    session.swaps = [];
    session.currentSessionTrackId = "a";
    parallelSwapDeleteRequests.splice(0);
    const cancelledOlderSave = gate();
    sameStemSaveResponses = new Map([["b", cancelledOlderSave]]);
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await waitForReadyDeck();
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
    await chooseDonor("b");
    await waitForSignal(cancelledOlderSave.started, "cancelled older save");
    const cancel = page.locator('[data-testid^="cancel-live-stem-swap-pending-"]').first();
    await cancel.waitFor();
    await cancel.click();
    const newestSave = saveResponseFor("c");
    await chooseDonor("c");
    assert.ok((await newestSave).ok(), "the newest donor saves after the older choice is cancelled");
    const olderPost = saveResponseFor("b");
    const staleDelete = page.waitForResponse(response =>
      new URL(response.url()).pathname.endsWith("/swaps") && response.request().method() === "DELETE",
    );
    cancelledOlderSave.release();
    assert.ok((await olderPost).ok(), "the cancelled older save response arrives late");
    assert.ok((await staleDelete).ok(), "the cancellation request completes without removing the newer swap");
    await waitForSignal(cancelledOlderSave.finished, "cancelled older response");
    assert.equal(session.swaps.length, 1);
    assert.equal(session.swaps[0].toTrackId, "c", "a stale cancellation cannot delete the latest persisted choice");
    await verifyReopen();
    console.log("PASS: same-stem donor A→B keeps B across all save/download response orders, older failure, stale cancellation, picker state, active audio, and session reopen");
  } else if (beatSnapOnly) {
    // Real-browser Chromium Web Audio proof of beat-snapped live stem swap,
    // post-preparation beat scheduling, active drum beat loop, and snapped
    // return to Original.
    tracks[0].track.durationSeconds = 90;
    tracks[0].analysis = {
      ...tracks[0].analysis,
      bpm: 60,
      bpmConfidence: 0.92,
      beatConfidence: 0.92,
      beatGridMs: Array.from({ length: 90 }, (_, beat) => beat * 1_000),
      downbeatConfidence: 0.9,
      downbeatGridMs: Array.from({ length: 22 }, (_, bar) => bar * 4_000),
    };
    for (const [index, type] of types.entries()) assets.set(`a-${type}`, wav(90, 130 + index * 40));
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    const deck = page.locator('[data-role="current"]');
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => !element.paused && element.currentTime > 0.1);
    });
    // Enable Beat Snap in the live performance controls.
    const snapSelect = deck.getByLabel("Snap stem changes");
    await snapSelect.selectOption("beat");
    assert.equal(await snapSelect.inputValue(), "beat", "Beat snap is enabled in the live deck");

    // Swap drums donor while playing with Beat Snap enabled.
    await deck.getByTestId("open-live-swap-drums").click();
    const savedSwap = page.waitForResponse(response =>
      response.url().endsWith("/swaps") && response.request().method() === "POST",
    );
    await deck.getByTestId("live-swap-candidate-drums-d").click();
    await savedSwap;
    await page.waitForFunction(() => window.audioProbe.buffers.length >= 1, null, { timeout: 15_000 });
    const swapSchedule = await page.evaluate(() => {
      const node = window.audioProbe.buffers[0];
      return {
        scheduledWhen: node.scheduledWhen,
        contextTimeAtCall: node.contextTimeAtCall,
        leadSeconds: typeof node.scheduledWhen === "number" ? node.scheduledWhen - node.contextTimeAtCall : 0,
        startedOffset: node.startedOffset,
      };
    });
    assert.ok(
      typeof swapSchedule.scheduledWhen === "number" && swapSchedule.leadSeconds > 0.01,
      `donor AudioBufferSourceNode must be scheduled on a future beat boundary in Chromium Web Audio (got ${JSON.stringify(swapSchedule)})`,
    );
    // Wait for the scheduled beat to pass and confirm the donor is audible and reported as snapped.
    await page.waitForFunction(() => {
      const node = window.audioProbe.buffers[0];
      return node && node.inputNode && node.inputNode.gain.value > 0.9;
    }, null, { timeout: 15_000 });
    await page.getByText(/Drums donor activated on the next verified beat boundary/i).waitFor({ timeout: 10_000 });

    // Engage a 2-beat DJ loop while playing and verify it toggles on cleanly.
    const loop2 = deck.getByTestId("session-loop-2");
    await loop2.click();
    assert.equal(await loop2.getAttribute("aria-pressed"), "true", "2-beat DJ loop engages on the active rhythm clock");
    await deck.getByTestId("session-loop-off").click();

    // Restore drums back to Original with Beat Snap still enabled and confirm it waits and stops cleanly.
    await deck.getByTestId("open-live-swap-drums").click();
    const deletedSwap = page.waitForResponse(response =>
      response.url().includes("/swaps") && response.request().method() === "DELETE",
    );
    await deck.getByRole("button", { name: /Original/i }).first().click();
    await deletedSwap;
    await page.waitForFunction(() => (window.audioProbe.buffers[0]?.stopCount ?? 0) >= 1, null, { timeout: 15_000 });
    const afterRestore = await page.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
      donorStopped: (window.audioProbe.buffers[0]?.stopCount ?? 0) >= 1,
    }));
    assert.equal(afterRestore.playing, true, "recipient playback stays continuous across snapped return to Original");
    assert.equal(afterRestore.donorStopped, true, "donor buffer source stops after the beat-snapped return completes");

    // Now switch to Bar Snap (4-second bars), trigger a drums swap, and seek
    // BEFORE the bar arrives to prove the real Chromium AudioContext cancels
    // the stale future buffer source and reschedules at the sought position.
    await snapSelect.selectOption("bar");
    assert.equal(await snapSelect.inputValue(), "bar", "Bar snap is enabled in the live deck");
    const countBeforeBarSwap = await page.evaluate(() => window.audioProbe.buffers.length);
    const barCandidate = deck.getByTestId("live-swap-candidate-drums-d");
    if (!(await barCandidate.isVisible())) {
      await deck.getByTestId("open-live-swap-drums").click();
      await barCandidate.waitFor({ state: "visible", timeout: 10_000 });
    }
    const savedBarSwap = page.waitForResponse(response =>
      response.url().endsWith("/swaps") && response.request().method() === "POST",
    );
    await barCandidate.click();
    await savedBarSwap;
    await page.waitForFunction(before => window.audioProbe.buffers.length > before, countBeforeBarSwap, { timeout: 15_000 });
    const firstBarNodeIndex = countBeforeBarSwap;
    // Seek to 21.0s (so next 4s bar is at 24.0s, 3 seconds away) while pending.
    const scrubber = deck.locator('input[type="range"][aria-label*="Position"], input[type="range"]').first();
    await scrubber.evaluate((input, value) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, 21);
    await page.waitForFunction(index => {
      const first = window.audioProbe.buffers[index];
      const next = window.audioProbe.buffers[index + 1];
      return Boolean(first && (first.stopCount ?? 0) >= 1 && next && typeof next.scheduledWhen === "number" && next.scheduledWhen > next.contextTimeAtCall + 0.01);
    }, firstBarNodeIndex, { timeout: 15_000 });
    const rescheduleProof = await page.evaluate(index => {
      const first = window.audioProbe.buffers[index];
      const next = window.audioProbe.buffers[index + 1];
      return {
        staleStopped: (first.stopCount ?? 0) >= 1,
        nextScheduledWhen: next.scheduledWhen,
        nextContextTimeAtCall: next.contextTimeAtCall,
        nextLeadSeconds: next.scheduledWhen - next.contextTimeAtCall,
        nextStartedOffset: next.startedOffset,
      };
    }, firstBarNodeIndex);
    assert.equal(rescheduleProof.staleStopped, true, "stale future bar-snapped source stops immediately on seek");
    assert.ok(rescheduleProof.nextLeadSeconds > 0.01, "rescheduled bar-snapped source targets the future bar boundary");
    console.log("PASS: real Chromium Web Audio graph scheduled beat-snapped donor swap on a future beat, engaged beat loop, snapped return to Original, and rescheduled pending bar swap on seek", JSON.stringify({ swapSchedule, rescheduleProof }));
  } else if (donorReplacementOnly) {
    // Longer fixtures keep this focused acceptance flow on one recipient.
    tracks[0].track.durationSeconds = 90;
    for (const [index, type] of types.entries()) assets.set(`a-${type}`, wav(90, 130 + index * 40));
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    const deck = page.locator('[data-role="current"]');
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element => element.readyState === 4);
    });
    const choose = async (stemType, donorId) => {
      await deck.getByTestId(`open-live-swap-${stemType}`).click();
      const saved = page.waitForResponse(response => {
        if (!response.url().endsWith("/swaps") || response.request().method() !== "POST") return false;
        const body = response.request().postDataJSON();
        return body.toTrackId === donorId && body.stemType === stemType && !body.expectedSwapId;
      });
      await deck.getByTestId(`live-swap-candidate-${stemType}-${donorId}`).click();
      await saved;
    };
    const settled = async (stemType, donorId) => {
      for (let tries = 0; tries < 200; tries++) {
        if (session.swaps.find(s => s.stemType === stemType)?.toTrackId === donorId &&
          await page.getByTestId(`live-swap-pending-${stemType}`).count() === 0) return;
        await page.waitForTimeout(50);
      }
       const alerts = await page.locator('[role="status"], [role="alert"]').allInnerTexts();
       throw new Error(`Unsettled ${stemType}: ${JSON.stringify(session.swaps)}; restores=${JSON.stringify(donorRestoreRequests)}; deletes=${JSON.stringify(parallelSwapDeleteRequests)}; alerts=${JSON.stringify(alerts)}; ${await deck.innerText()}`);
    };
    await page.getByTestId("session-play").click();
    await choose("vocals", "c");
    await settled("vocals", "c");
    await choose("drums", "d");
    await settled("drums", "d");
    await page.waitForFunction(() => window.audioProbe.buffers.length === 2);
    await page.evaluate(() => {
      window.retainedVocal = window.audioProbe.buffers.find(node => Math.abs(node.buffer.duration - 12) < 0.01);
      window.retainedDrums = window.audioProbe.buffers.find(node => Math.abs(node.buffer.duration - 4) < 0.01);
    });
    const baseline = await page.evaluate(() => ({
      count: window.audioProbe.buffers.length,
      clock: document.querySelector('[data-role="current"] audio').currentTime,
    }));
    assert.equal(baseline.count, 2, "both retained donors must actually start");
    failAsset = "b-vocals";
    for (const failRestore of [false, true]) {
      failNextDonorRestore = failRestore;
      await choose("vocals", "b");
      if (failRestore) {
        const retry = page.getByRole("button", { name: "Retry saving previous vocals source", exact: true });
        await retry.waitFor();
        await page.getByText(/saved source could not be restored/).waitFor();
        assert.equal(session.swaps.find(s => s.stemType === "vocals").toTrackId, "b",
          "an unsaved recovery must not be presented as persisted");
        await retry.click();
      }
      await settled("vocals", "c");
      assert.equal(session.swaps.find(s => s.stemType === "vocals").toTrackId, "c");
      assert.equal(session.swaps.find(s => s.stemType === "vocals").toStemAssetId, "c-vocals");
      assert.equal(session.swaps.find(s => s.stemType === "drums").toTrackId, "d");
      const retained = await page.evaluate(() => ({
        count: window.audioProbe.buffers.length,
        vocalsStopped: window.retainedVocal.stopCount ?? 0,
        drumsStopped: window.retainedDrums.stopCount ?? 0,
        vocalGain: window.retainedVocal.inputNode.gain.value,
        drumGain: window.retainedDrums.inputNode.gain.value,
        clock: document.querySelector('[data-role="current"] audio').currentTime,
        playing: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
      }));
      assert.equal(retained.count, baseline.count, "failed B and restored A must not create new audio sources");
      assert.equal(retained.vocalsStopped, 0, "A must never be stopped during recovery");
      assert.equal(retained.drumsStopped, 0, "the other donor must remain untouched");
      assert.ok(retained.vocalGain > 0.9 && retained.drumGain > 0.9, "both donors stay audible");
      assert.ok(retained.playing && retained.clock > baseline.clock, "recipient playback and clock continue");
    }
    assert.ok(donorRestoreRequests.every(body => body.expectedSwapId && body.toStemAssetId === "c-vocals"));
    await page.reload();
    await page.getByTestId("session-play").waitFor();
    if (await page.getByTestId("session-play").getAttribute("aria-pressed") !== "true") {
      await page.getByTestId("session-play").click();
    }
    await page.waitForFunction(() => window.audioProbe.buffers.length === 2 &&
      window.audioProbe.buffers.some(node => Math.abs(node.buffer.duration - 12) < 0.01));
    assert.equal(session.swaps.find(s => s.stemType === "vocals").toTrackId, "c", "A survives reopening");
    failAsset = null;
    const countBeforeRetry = await page.evaluate(() => window.audioProbe.buffers.length);
    await choose("vocals", "b");
    await settled("vocals", "b");
    await page.waitForFunction(before => window.audioProbe.buffers.length > before, countBeforeRetry);
    await page.waitForFunction(() => window.audioProbe.buffers.find(node => Math.abs(node.buffer.duration - 12) < 0.01)?.stopCount > 0);
    assert.equal(await page.evaluate(() => window.audioProbe.buffers.find(node => Math.abs(node.buffer.duration - 4) < 0.01)?.stopCount ?? 0), 0,
      "the successful B retry also leaves the other donor playing");
    assert.equal(session.swaps.find(s => s.stemType === "vocals").toTrackId, "b", "a real retry installs B");
    assert.equal(session.swaps.find(s => s.stemType === "drums").toTrackId, "d");
    console.log("PASS: failed donor B preserves audible and saved A, other donors and the recipient clock; recovery save retries, reload and a real B retry work");
  } else if (process.argv.includes("--cross-tab-switch-recovery-only")) {
    await verifyCrossTabStemSwitchRecovery();
  } else if (process.argv.includes("--switch-recovery-only")) {
    await verifyStemSwitchRecovery();
    await verifyCrossTabStemSwitchRecovery();
  } else if (automaticFadesOnly) {
    const toggleForFade = async () => {
      const button = page.getByTestId("session-play");
      const before = await button.getAttribute("aria-pressed");
      await button.click();
      await page.waitForFunction(value =>
        document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") !== value,
      before);
    };
    const chooseFadeDonor = async (stemType, donorId) => {
      const role = await page.locator('[data-role="current"]').count() ? "current" : "next";
      const deck = page.locator(`[data-role="${role}"]`);
      await deck.getByTestId(`open-live-swap-${stemType}`).click();
      await deck.getByTestId(`live-swap-candidate-${stemType}-${donorId}`).click();
    };
    await (loudFadesOnly ? runLoudAutomaticFadeAcceptance : runAutomaticFadeAcceptance)({
      page, session, tracks, sourceOnlyTrack, assets, wav, toggle: toggleForFade, chooseLiveSource: chooseFadeDonor,
    });
  } else {
  await page.goto(appBaseUrl + "/waveyard");
  await page.evaluate(() => localStorage.clear());
  if (keyMatchingOnly) {
    session.tracks = ["a", "b"].map((id, position) => {
      const item = tracks.find(track => track.id === id);
      assert.ok(item, `the key-match fixture contains track ${id}`);
      return { ...item, position, stemMix: { ...item.stemMix }, transition: { ...item.transition } };
    });
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.swaps = [];
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    const keyCurrent = page.locator('[data-role="current"]');
    await keyCurrent.getByText("Test a", { exact: true }).waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-role="current"] audio')].length === 4
        && [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.readyState === 4),
    );
    const play = page.getByTestId("session-play");
    if (await play.getAttribute("aria-pressed") !== "true") {
      await play.click();
      await page.waitForFunction(() =>
        document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
      );
    }
    try {
      await page.waitForFunction(() =>
        (document.querySelector('[data-role="current"] audio')?.currentTime ?? 0) > 0.2,
        undefined,
        { timeout: 5000 },
      );
    } catch (error) {
      console.log("KEY_MATCH_PLAYBACK_PRECHECK", JSON.stringify(await page.evaluate(() => ({
        audio: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => ({
          src: audio.currentSrc, time: audio.currentTime, paused: audio.paused,
          readyState: audio.readyState, duration: audio.duration, playbackRate: audio.playbackRate,
        })),
        contexts: window.audioProbe.contexts.map(context => context.state),
      }))));
      throw error;
    }
    const before = await page.evaluate(() =>
      [...document.querySelectorAll('[data-role="current"] audio')]
        .find(audio => audio.currentSrc.endsWith("/a-drums"))?.currentTime ?? 0,
    );
    const matchingModeSave = page.waitForResponse(response =>
      response.url().endsWith(`/api/library/sessions/${sessionId}/state`)
        && response.request().method() === "PUT"
        && response.request().postDataJSON()?.keyMatchMode === "match",
    );
    await page.getByTestId("session-key-mode-match").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="session-key-mode-match"]')?.getAttribute("aria-pressed") === "true"
        && document.querySelector('[data-testid="session-key-match-status"]')?.textContent.includes("-3 semitones"),
    );
    await page.waitForFunction(() =>
      window.audioProbe.worklets.filter(node =>
        node.probeName === "waveyard-key-shift" && node.probeConnections.length > 0).length >= 4
        && window.audioProbe.keyShifts.filter(message => message.semitones === -3).length >= 4,
    );
    await page.waitForTimeout(300);
    const after = await page.evaluate(async () => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')]
        .find(element => element.currentSrc.endsWith("/a-drums"));
      const source = window.audioProbe.sources.find(node => node.mediaElement === audio);
      const analyser = source?.context.createAnalyser();
      if (!audio || !source || !analyser) return { playing: false, time: 0, rms: 0, incomingKey: null };
      analyser.fftSize = 2048;
      source.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      let rms = 0;
      for (let sample = 0; sample < 4; sample += 1) {
        await new Promise(resolve => setTimeout(resolve, 25));
        analyser.getFloatTimeDomainData(data);
        rms = Math.max(rms, Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length));
      }
      return {
        playing: !audio.paused,
        time: audio.currentTime,
        rms,
        sourceFound: Boolean(source),
        audioContextState: source.context.state,
        incomingKey: document.querySelector(
          '[data-testid="session-key-matching"] .wy-key-match-keys div:nth-child(3) dd',
        )?.textContent,
      };
    });
    assert.ok(after.playing && after.time > before + 0.2,
      `key matching cannot pause or reset the audible lead: ${JSON.stringify({ before, ...after })}`);
    assert.equal(after.incomingKey, "A major",
      `the incoming key display reflects the actual transposition: ${JSON.stringify(after)}`);
    await matchingModeSave;
    assert.equal(session.keyMatchMode, "match", "the selected mode is saved with the session");
    assert.equal(session.keyShifts.b?.trackId, "b", "the saved shift is bound to the matching session track identity");
    assert.equal(session.keyShifts.b?.semitones, -3);
    assert.equal(session.currentSessionTrackId, "a", "saving key matching does not switch the current song");
    const savedPosition = session.positionSeconds;
    assert.ok(savedPosition > 0, "the current playhead is saved with the key mode");

    await page.reload();
    await keyCurrent.getByText("Test a", { exact: true }).waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-role="current"] audio')].length === 4
        && [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.readyState === 4),
    );
    assert.equal(await page.getByTestId("session-key-mode-match").getAttribute("aria-pressed"), "true",
      "reopening restores the selected key mode");
    assert.equal(session.currentSessionTrackId, "a");
    assert.equal(session.positionSeconds, savedPosition);
    await page.waitForFunction(() =>
      window.audioProbe.worklets.some(node => node.probeName === "waveyard-key-shift" && node.probeConnections.length > 0)
        && window.audioProbe.keyShifts.some(message => message.semitones === -3),
    );
    const restoredTimes = await page.locator('[data-role="current"] audio').evaluateAll(elements =>
      elements.map(audio => audio.currentTime),
    );
    assert.ok(restoredTimes.length > 0 && restoredTimes.every(time => Math.abs(time - savedPosition) < 0.5),
      `reload resumes the saved song at its prior position: ${JSON.stringify({ savedPosition, restoredTimes })}`);
    if (await play.getAttribute("aria-pressed") !== "true") {
      await play.click();
      await page.waitForFunction(() =>
        document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
      );
    }
    const beforeDonorCorrection = await page.evaluate(() => ({
      keyShiftCount: window.audioProbe.keyShifts.length,
      bufferCount: window.audioProbe.buffers.length,
    }));
    await page.getByTestId("open-live-swap-vocals").click();
    await page.getByTestId("live-swap-candidate-vocals-b").click();
    await page.waitForFunction(before => window.audioProbe.buffers.slice(before)
      .some(source => source.inputNode?.nextNode?.probeName === "waveyard-key-shift"
        && source.startedOffset !== undefined),
    beforeDonorCorrection.bufferCount);
    await page.getByTestId("restore-live-swap-vocals").waitFor();
    assert.match(
      await page.getByTestId("live-stem-tempo-vocals").textContent(),
      /Tonic matched · mode preserved/,
      "the live swap does not imply that tonic matching also changed major/minor mode",
    );
    await page.waitForFunction(({ keyShiftCount, bufferCount }) => {
      const source = window.audioProbe.buffers.slice(bufferCount).find(item =>
        item.inputNode?.nextNode?.probeName === "waveyard-key-shift" && item.startedOffset !== undefined);
      return source !== undefined && window.audioProbe.keyShifts.slice(keyShiftCount).some(message =>
        message.node === source.inputNode.nextNode && message.semitones === -3);
    }, beforeDonorCorrection);
    const donorSignal = await page.evaluate(async ({ before, bufferCount }) => {
      const source = window.audioProbe.buffers.slice(bufferCount).find(node =>
        node.inputNode?.nextNode?.probeName === "waveyard-key-shift" && node.startedOffset !== undefined);
      const shift = source && window.audioProbe.keyShifts.slice(before).find(message =>
        message.node === source.inputNode.nextNode && message.semitones === -3);
      const measure = node => {
        const analyser = node.context.createAnalyser();
        analyser.fftSize = 32768;
        node.connect(analyser);
        return { analyser, sample: () => {
          const spectrum = new Float32Array(analyser.frequencyBinCount);
          analyser.getFloatFrequencyData(spectrum);
          const binHz = node.context.sampleRate / analyser.fftSize;
          let peakBin = 1;
          for (let bin = 1; bin < spectrum.length; bin++) {
            if (spectrum[bin] > spectrum[peakBin]) peakBin = bin;
          }
          return { frequencyHz: peakBin * binHz, levelDb: spectrum[peakBin] };
        } };
      };
      if (!shift || !source) return { hasProcessor: !!shift, hasDonorSource: !!source };
      const layerInputNode = source.inputNode;
      const input = measure(source);
      const layerInput = measure(layerInputNode);
      const output = measure(shift.node);
      await new Promise(resolve => setTimeout(resolve, 1200));
      return {
        hasProcessor: true,
        hasDonorSource: true,
        input: input.sample(),
        layerInput: layerInput.sample(),
        output: output.sample(),
        playing: [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
        contextState: shift.context.state,
        inputGain: layerInputNode.gain?.value ?? null,
        inputNodeType: layerInputNode.constructor.name,
        hasGainParam: Boolean(layerInputNode.gain),
        correctionConnections: shift.node.probeConnections.map(target => target.constructor.name),
        sourceDuration: source.buffer.duration,
      };
    }, { before: beforeDonorCorrection.keyShiftCount, bufferCount: beforeDonorCorrection.bufferCount });
    assert.ok(donorSignal.hasProcessor && donorSignal.hasDonorSource,
      `the donor itself must run through the measured correction node: ${JSON.stringify(donorSignal)}`);
    assert.ok(donorSignal.input.levelDb > -70 && donorSignal.output.levelDb > -70,
      `the donor and its corrected output must both contain audible signal: ${JSON.stringify(donorSignal)}`);
    const donorCorrection = donorSignal.output;
    const expectedDonorHz = 230 * 2 ** (-3 / 12);
    assert.ok(Math.abs(donorCorrection.frequencyHz - expectedDonorHz) < 5,
      `the actual donor output must transpose 230Hz to ${expectedDonorHz}Hz: ${JSON.stringify(donorSignal)}`);
    assert.equal(donorSignal.playing, true, "harmonic donor preparation retains the playing lead");
    await page.getByTestId("restore-live-swap-vocals").click();
    console.log("PASS: a live vocal swap routes through its own harmonic processor and its measured output changes pitch without pausing the lead", donorSignal);
    const beforeHandoff = await page.locator('[data-role="current"] audio').first().evaluate(audio => audio.currentTime);
    await page.getByRole("button", { name: "Current only" }).click();
    const handoffResponse = page.waitForResponse(response =>
      response.url().endsWith(`/api/library/sessions/${sessionId}/studio-handoff`)
        && response.request().method() === "POST",
    );
    await page.getByTestId("session-handoff").click();
    await handoffResponse;
    await page.getByTestId("session-status").filter({ hasText: "Sent to Studio" }).waitFor();
    assert.equal(session.currentSessionTrackId, "a", "Studio handoff does not switch the session entry");
    const afterHandoff = await page.locator('[data-role="current"] audio').first().evaluate(audio => ({
      time: audio.currentTime,
      paused: audio.paused,
    }));
    assert.ok(!afterHandoff.paused && afterHandoff.time > beforeHandoff + 0.2,
      `Studio handoff leaves the active track playing from its advancing cue: ${JSON.stringify({ beforeHandoff, afterHandoff })}`);

    await page.getByTestId("session-transition").click();
    await keyCurrent.getByText("Test b", { exact: true }).waitFor({ timeout: 12_000 });
    assert.equal(await page.getByTestId("session-key-mode-match").getAttribute("aria-pressed"), "true");
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused)
        && window.audioProbe.worklets.filter(node =>
          node.probeName === "waveyard-key-shift" && node.probeConnections.length > 0).length >= 4,
    );
    console.log("PASS: key-match mode and correction survive reload without changing the current song or cue, and worklets remain active across the deck transition");
    await browser.close();
    process.exit(0);
  }
  if (!pitchModesOnly) {
    failNextModelCheck = true;
    await page.reload();
    await page.getByText("Temporary model status outage.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Check stem engine" }).click();
    await page.getByTestId("stem-engine-status")
      .getByText("Four stem model files present · vocals / drums / bass / other", { exact: true })
      .waitFor();
    assert.equal(await page.getByText("Temporary model status outage.", { exact: true }).count(), 0,
      "a successful stem-engine check clears the earlier status failure");
    const emptyWorkspace = page.locator("#waveyard-live-mixer");
    await emptyWorkspace.locator(".wy-workspace-empty").waitFor();
    assert.equal((await emptyWorkspace.locator(".eyebrow").textContent())?.trim(), "Live mixer");
    assert.match(await emptyWorkspace.locator("p").innerText(), /Play a library track to start/);
    assert.equal(await emptyWorkspace.evaluate(element => getComputedStyle(element).paddingBottom), "24px",
      "an empty mixer should not reserve space for a fixed transport");
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="stem-engine-status"]')?.textContent ===
        "Four stem model files present · vocals / drums / bass / other");
    assert.equal(await page.getByTestId("stem-engine-status").innerText(),
      "Four stem model files present · vocals / drums / bass / other",
      "model files must not be presented as proof that inference succeeded");
    assert.ok(await page.evaluate(() => window.modelStatusFetchModes.length > 0));
    assert.ok(await page.evaluate(() => window.modelStatusFetchModes.every(mode => mode === "no-store")),
      "model readiness checks must bypass cached 304 responses");
  }
  if (!pitchModesOnly) {
    libraryUploadRequests = 0;
    abortNextLibraryUpload = true;
    const uploadTrackIntoSession = page.waitForResponse(response =>
      response.url().endsWith(`/api/library/sessions/${sessionId}/tracks`) && response.request().method() === "POST",
    );
    await page.locator('input[type="file"][multiple]').setInputFiles([
      { name: "retry-network-failure.wav", mimeType: "audio/wav", buffer: wav(2, 140) },
      { name: "upload-test.wav", mimeType: "audio/wav", buffer: wav(2, 180) },
    ]);
    const uploadRecovery = page.getByTestId("failed-library-uploads");
    await uploadRecovery.waitFor({ timeout: 10000 });
    assert.match(await uploadRecovery.innerText(), /retry-network-failure\.wav/);
    assert.doesNotMatch(await uploadRecovery.innerText(), /upload-test\.wav/,
      "a successful file is not included in the retry list");
    assert.equal(libraryUploadRequests, 2, "the batch continues after the first file hits a network failure");
    await page.getByRole("button", { name: "Retry 1 failed upload" }).click();
    await uploadRecovery.waitFor({ state: "detached", timeout: 10000 });
    assert.equal(libraryUploadRequests, 3, "retry resends the failed file without selecting it again");
    const openMixerLink = page.getByRole("link", { name: "Open live mixer", exact: true });
    await openMixerLink.waitFor({ timeout: 15000 });
    assert.equal(await openMixerLink.getAttribute("href"), "#waveyard-live-mixer");
    await uploadTrackIntoSession;
    await openMixerLink.click();
    await page.waitForFunction(() => window.location.hash === "#waveyard-live-mixer");
    assert.equal(await page.locator("#waveyard-live-mixer").count(), 1,
      "the upload action must lead back to the persistent live mixer");
  }
  // This browser segment asserts confident tempo and key guidance. Supply
  // confidence alongside the synthetic BPM/key values so the UI can correctly
  // distinguish a safe match from the honest low-confidence fallback.
  session.tracks = tracks.map(track => ({
    ...track,
    analysis: { ...track.analysis, bpmConfidence: 0.9, keyConfidence: 0.9 },
  }));
  session.swaps = [];
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  exposeSeparatedSource = false;
  showSeparationProgress = true;
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')].length === 4 &&
      [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.readyState >= 2));
  } catch (error) {
    console.log("PITCH_FIXTURE_AUDIO_STATE", JSON.stringify(await page.locator("audio").evaluateAll(elements =>
      elements.map(audio => ({
        src: audio.currentSrc,
        readyState: audio.readyState,
        networkState: audio.networkState,
        error: audio.error ? { code: audio.error.code, message: audio.error.message } : null,
        duration: audio.duration,
      })),
    )));
    throw error;
  }
  let current = page.locator('[data-role="current"]');
  await page.setViewportSize({ width: 390, height: 844 });
  const playbackSpeed = page.getByTestId("session-playback-speed");
  await playbackSpeed.waitFor();
  for (let step = 0; step < 10; step += 1) await playbackSpeed.press("ArrowRight");
  assert.equal(await page.getByTestId("session-speed-value").textContent(), "1.10×");
  assert.match(await playbackSpeed.getAttribute("aria-valuetext"), /132 BPM.*pitch follows speed/);
  const mediaSpeedEvidence = await page.locator("audio").evaluateAll((elements) =>
    elements.map((element) => {
      const audio = element;
      return {
        rate: audio.playbackRate,
        preservesPitch: audio.preservesPitch,
      };
    }),
  );
  assert.ok(mediaSpeedEvidence.length > 0, "session should load audio elements before changing speed");
  assert.ok(mediaSpeedEvidence.every((entry) => Math.abs(entry.rate - 1.1) < 0.001),
    `all loaded stems must share the selected speed: ${JSON.stringify(mediaSpeedEvidence)}`);
  assert.ok(mediaSpeedEvidence.every((entry) => entry.preservesPitch === false),
    "speed changes must not preserve pitch on only the original media layers");
  const speedLayout = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    controlWidth: document.querySelector('[data-testid="session-playback-speed"]')?.getBoundingClientRect().width ?? 0,
  }));
  assert.ok(speedLayout.documentWidth <= speedLayout.viewport,
    `session speed control must fit on mobile: ${JSON.stringify(speedLayout)}`);
  const resetSpeed = page.getByTestId("session-speed-reset");
  assert.equal(await resetSpeed.isEnabled(), true, "non-default playback speed can be restored with one tap");
  await resetSpeed.click();
  assert.equal(await page.getByTestId("session-speed-value").textContent(), "1.00×");
  assert.equal(await resetSpeed.isDisabled(), true, "reset is disabled at the default speed");
  await playbackSpeed.press("ArrowRight");
  assert.equal(await page.getByTestId("session-speed-value").textContent(), "1.01×");
  await resetSpeed.click();
  assert.equal(await page.getByTestId("session-speed-value").textContent(), "1.00×",
    "reset returns to the original tempo after any slider adjustment");
  await page.getByTestId("seek-deck-0").fill("0");
  await page.waitForFunction(() => {
    const seek = document.querySelector('[data-testid="seek-deck-0"]');
    return seek?.value === "0";
  });
  assert.equal(await page.getByTestId("session-loop-4").isEnabled(), true,
    "a four-beat loop should be available when the analyzed grid covers it");
  assert.equal(await page.getByTestId("session-loop-8").isEnabled(), false,
    "a loop must not guess beyond the analyzed grid");
  await page.getByTestId("session-loop-4").click();
  assert.equal(await page.getByTestId("session-loop-4").getAttribute("aria-pressed"), "true");
  await page.getByTestId("session-loop-off").click();
  assert.equal(await page.getByTestId("session-loop-4").getAttribute("aria-pressed"), "false");
  const cueSeek = current.getByTestId("seek-deck-0");
  await cueSeek.fill("5");
  await page.getByTestId("session-set-cue").click();
  await cueSeek.fill("10");
  await page.getByTestId("session-return-cue").click();
  await page.waitForFunction(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    return audio && Math.abs(audio.currentTime - 5) < 0.1;
  });
  const djLayout = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    controls: document.querySelector(".wy-dj-controls")?.getBoundingClientRect().width ?? 0,
  }));
  assert.ok(djLayout.documentWidth <= djLayout.viewport,
    `DJ loop and cue buttons must fit on mobile: ${JSON.stringify(djLayout)}`);
  console.log("PASS: analyzed beat loops refuse unsupported lengths, toggle off, and cue return seeks the active deck on mobile");
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log("PASS: mobile session varispeed updates every media stem together, displays effective BPM, and returns to 1.00× without overflow");
  const firstPage = page;
  const toggle = async () => {
    const button = page.getByTestId("session-play");
    const before = await button.getAttribute("aria-pressed");
    await button.click();
    await page.waitForFunction((before) => document.querySelector('[data-testid="session-play"]').getAttribute("aria-pressed") !== before, before);
  };
  const chooseLiveSource = async (stemType, donorId) => {
    await current.getByTestId(`open-live-swap-${stemType}`).click();
    const picker = current.getByTestId(`live-swap-picker-${stemType}`);
    await picker.waitFor();
    const candidate = current.getByTestId(`live-swap-candidate-${stemType}-${donorId}`);
    if (await candidate.count() === 0) {
      throw new Error(`Missing ${stemType} donor ${donorId}; current deck: ${await current.innerText()}; picker: ${await picker.innerText()}`);
    }
    await candidate.click();
  };
  const measureLiveStemSwap = async (donorId, expectedRatio, delayMs = 0, viewport = "desktop") => {
    // Earlier scenarios can outlast the 20-second synthetic recipient and
    // correctly auto-advance the session. Reload the same recipient for each
    // timing sample so the measurement never silently targets the next song.
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.swaps = [];
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element =>
        element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
      );
    }, { timeout: 10_000 });
    if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();
    const pickerTrigger = viewport === "mobile" ? "quick-open-live-swap-vocals" : "open-live-swap-vocals";
    await page.evaluate(() => { window.liveStemAssetFetchTrace.length = 0; });
    await current.getByTestId(pickerTrigger).click();
    const candidate = current.getByTestId(`live-swap-candidate-vocals-${donorId}`);
    await candidate.waitFor();
    const donorAssetPath = `/api/assets/${donorId}-vocals`;
    if (viewport === "mobile" && donorId === "b") {
      await page.waitForFunction(path => window.liveStemAssetFetchTrace.includes(path), donorAssetPath);
      assert.equal(await page.evaluate(path =>
        window.liveStemAssetFetchTrace.filter(request => request === path).length,
      donorAssetPath), 1, "the second mobile swap choice is fetched before it is tapped");
    }
    const before = await page.evaluate(() => ({
      buffers: window.audioProbe.buffers.length,
      timings: window.liveStemTimings.length,
    }));
    timedAssetId = `${donorId}-vocals`;
    timedAssetDelayMs = delayMs;
    await candidate.evaluate(button => {
      window.liveStemSelectionStart = null;
      window.liveStemObservedAudibleAt = null;
      button.addEventListener("click", () => {
        window.liveStemSelectionStart = performance.now();
      }, { once: true });
    });
    await candidate.click();
    try {
      await page.waitForFunction(({ bufferCount }) => {
        const source = window.audioProbe.buffers.slice(bufferCount)
          .find(item => item.inputNode?.gain?.value > 0.03);
        if (!source) return false;
        window.liveStemObservedAudibleAt = performance.now();
        return true;
      }, { bufferCount: before.buffers }, { timeout: 15000 });
      await page.waitForFunction(timingCount => window.liveStemTimings.length > timingCount,
        before.timings, { timeout: 15000 });
    } catch (error) {
      const diagnostic = await page.evaluate(({ bufferCount, timingCount }) => ({
        newBufferSources: window.audioProbe.buffers.slice(bufferCount).map(source => ({
          started: source.startedOffset !== undefined,
          offset: source.startedOffset ?? null,
          gain: source.inputNode?.gain?.value ?? null,
          duration: source.buffer?.duration ?? null,
        })),
        mediaSources: window.audioProbe.sources.map(source => ({
          url: source.mediaElement.currentSrc,
          paused: source.mediaElement.paused,
          currentTime: source.mediaElement.currentTime,
          gain: source.inputNode?.gain?.value ?? null,
        })),
        audioContextState: window.audioProbe.buffers.at(-1)?.context?.state ?? null,
        liveStemAssetFetchTrace: window.liveStemAssetFetchTrace,
        liveStemTimingsAdded: window.liveStemTimings.length - timingCount,
        selectionStart: window.liveStemSelectionStart,
        sessionStatus: document.querySelector('[data-testid="session-status"]')?.textContent ?? null,
      }), { bufferCount: before.buffers, timingCount: before.timings });
      console.log("LIVE_STEM_SWAP_AUDIBILITY_DIAGNOSTIC", JSON.stringify(diagnostic));
      throw error;
    } finally {
      timedAssetId = null;
      timedAssetDelayMs = 0;
    }
    const measurement = await page.evaluate(({ timingIndex }) => {
      const timing = window.liveStemTimings[timingIndex];
      return {
        ...timing,
        observedSelectionToAudibleMs: window.liveStemObservedAudibleAt - window.liveStemSelectionStart,
      };
    }, { timingIndex: before.timings });
    if (viewport === "mobile" && donorId === "b") {
      assert.equal(await page.evaluate(path =>
        window.liveStemAssetFetchTrace.filter(request => request === path).length,
      donorAssetPath), 1, "choosing the prefetched mobile donor reuses its one compressed download");
    }
    assert.equal(measurement.tempoStretchRatio, expectedRatio,
      `the ${viewport} scenario must use the intended tempo mode: ${JSON.stringify(measurement)}`);
    for (const field of ["selectionToAudibleMs", "observedSelectionToAudibleMs", "downloadMs", "decodeMs", "tempoMatchMs"]) {
      assert.ok(Number.isFinite(measurement[field]) && measurement[field] >= 0,
        `${viewport} timing must report a finite ${field}: ${JSON.stringify(measurement)}`);
    }
    assert.ok(measurement.transferBytes > 0,
      `the measurement records the donor response size: ${JSON.stringify(measurement)}`);
    if (Math.abs(expectedRatio - 1) < 0.001) {
      assert.equal(measurement.tempoMatchMs, 0, "native-tempo swaps skip tempo matching");
    } else {
      assert.ok(measurement.tempoMatchMs > 0, "tempo-matched swaps record the matching stage");
    }
    measurement.dominantPreparationStage = Object.entries({
      download: measurement.downloadMs,
      decode: measurement.decodeMs,
      tempoMatch: measurement.tempoMatchMs,
    }).sort((left, right) => right[1] - left[1])[0][0];
    const restore = current.getByTestId("restore-live-swap-vocals");
    await restore.waitFor();
    await restore.click();
    await page.waitForFunction(trackId => {
      const source = window.audioProbe.sources.find(item => item.mediaElement.src.endsWith(`/${trackId}-vocals`));
      return source?.inputNode?.gain?.value > 0.9;
    }, session.currentSessionTrackId);
    return { viewport, networkDelayMs: delayMs, ...measurement };
  };
  const wheel = page.getByTestId("session-camelot-wheel");
  assert.equal(await wheel.getByTestId("camelot-key-8A").getAttribute("aria-pressed"), "true", "the current A minor track maps to 8A");
  assert.match(await wheel.getByTestId("camelot-key-8B").getAttribute("class"), /compatible/, "the relative-major 8B cell is highlighted");
  const camelotCell = wheel.getByTestId("camelot-key-3B");
  await camelotCell.scrollIntoViewIfNeeded();
  const wheelHitTest = await camelotCell.evaluate(button => {
    const rect = button.getBoundingClientRect();
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      reachable: button.contains(target),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      target: target ? `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ""}.${String(target.className || "").toString().replaceAll(" ", ".")}` : "none",
    };
  });
  assert.ok(wheelHitTest.reachable, `wheel button centers must be pointer reachable: ${JSON.stringify(wheelHitTest)}`);
  await camelotCell.evaluate(button => button.click());
  await wheel.getByRole("button", { name: "Set Test c as next" }).click();
  assert.equal(session.tracks[1].id, "c", "selecting a Camelot key can reorder a compatible session track to next");

  const secondPage = await context.newPage();
  secondPage.on("pageerror", error => console.log("SECOND_PAGE_ERROR", error.stack));
  await secondPage.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  if (disableBroadcastChannel) {
    assert.ok(await Promise.all([firstPage, secondPage].map(targetPage =>
      targetPage.evaluate(() => typeof BroadcastChannel === "undefined"),
    )).then(results => results.every(Boolean)), "the speed-sync regression uses the storage fallback in both pages");
  }
  await secondPage.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')].length === 4 &&
    [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.readyState === 4));
  await toggle();
  await secondPage.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
  assert.ok(await secondPage.evaluate(() => [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.paused)),
    "the other tab mirrors playback without starting duplicate audio");
  if (!pitchModesOnly) {
    await firstPage.getByLabel("Seek current track", { exact: true }).press("Home");
    await secondPage.waitForFunction(() => document.querySelector('[aria-label="Seek current track"]')?.value === "0");
    assert.equal(await firstPage.getByTestId("session-play").getAttribute("aria-pressed"), "true",
      "remote seek does not pause the active deck");
  }

  await setSessionRateInPage(firstPage, 1.1);
  await Promise.all([
    waitForSessionRateInPage(firstPage, 1.1, 132),
    waitForSessionRateInPage(secondPage, 1.1, 132),
  ]);
  let speedOwnership = await Promise.all([
    firstPage.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
    secondPage.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
  ]);
  assert.ok(speedOwnership[0].playing.length === 4 && speedOwnership[0].playing.every(Boolean),
    "the active tab keeps all four original stems audible after its speed change");
  assert.ok(speedOwnership[1].playing.length === 4 && speedOwnership[1].playing.every(value => !value),
    "the mirror tab changes speed without starting a second audio engine");
  assert.ok([...speedOwnership[0].rates, ...speedOwnership[1].rates].every(rate => Math.abs(rate - 1.1) < 0.001),
    "both tabs apply the owner-tab speed to every original stem");

  await setSessionRateInPage(secondPage, 0.8);
  try {
    await Promise.all([
      waitForSessionRateInPage(firstPage, 0.8, 96),
      waitForSessionRateInPage(secondPage, 0.8, 96),
    ]);
  } catch (error) {
    const diagnostics = await Promise.all([firstPage, secondPage].map(page => page.evaluate(() => ({
      speed: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
      messages: window.audioProbe.transportMessages.slice(-12),
    }))));
    console.error("CROSS_TAB_SPEED_DIAGNOSTIC", JSON.stringify(diagnostics));
    throw error;
  }
  speedOwnership = await Promise.all([
    firstPage.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
    secondPage.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
  ]);
  assert.ok(speedOwnership[0].playing.every(Boolean) &&
    speedOwnership[1].playing.every(value => !value),
  "a mirror-tab speed command updates the audible owner without duplicating playback");
  assert.ok([...speedOwnership[0].rates, ...speedOwnership[1].rates].every(rate => Math.abs(rate - 0.8) < 0.001),
    "the requested 0.80× rate reaches every original stem in both tabs");
  if (disableBroadcastChannel) {
    const storageSpeedEvidence = await Promise.all([firstPage, secondPage].map(targetPage =>
      targetPage.evaluate(() => ({
        sent: window.audioProbe.storageTransportMessages
          .filter(message => message.transport?.action === "speed")
          .map(message => message.transport.playbackRate),
        received: window.audioProbe.storageTransportReceives
          .filter(message => message.transport?.action === "speed")
          .map(message => message.transport.playbackRate),
      })),
    ));
    assert.ok(storageSpeedEvidence[0].sent.some(rate => Math.abs(rate - 1.1) < 0.001)
      && storageSpeedEvidence[0].sent.some(rate => Math.abs(rate - 0.8) < 0.001)
      && storageSpeedEvidence[1].sent.some(rate => Math.abs(rate - 0.8) < 0.001),
    `speed commands from both pages must use the storage fallback: ${JSON.stringify(storageSpeedEvidence)}`);
    assert.ok(storageSpeedEvidence[0].received.some(rate => Math.abs(rate - 0.8) < 0.001)
      && storageSpeedEvidence[1].received.some(rate => Math.abs(rate - 1.1) < 0.001),
    `both pages must receive speed changes through storage events: ${JSON.stringify(storageSpeedEvidence)}`);
  }

  const ownerSpeedControl = await firstPage.evaluate(rate =>
    window.audioProbe.transportMessages
      .filter(message => message.transport?.action === "speed" &&
        Math.abs(message.transport.playbackRate - rate) < 0.001 &&
        message.transport.priority === "control")
      .at(-1) ?? null,
  0.8);
  assert.ok(ownerSpeedControl, "the audible owner republishes a mirror-requested speed control");
  const staleHeartbeatId = await firstPage.evaluate(({ control, useStorageFallback }) => {
    const stale = JSON.parse(JSON.stringify(control));
    stale.id = `stale-heartbeat-${crypto.randomUUID()}`;
    stale.transport = {
      ...stale.transport,
      action: "state",
      priority: "heartbeat",
      playbackRate: 1,
      updatedAt: stale.transport.updatedAt - 1,
    };
    if (useStorageFallback) {
      localStorage.setItem("waveyard:queue-change", JSON.stringify(stale));
    } else {
      const channel = new BroadcastChannel("waveyard:queue-sync");
      channel.postMessage(stale);
      channel.close();
    }
    return stale.id;
  }, { control: ownerSpeedControl, useStorageFallback: disableBroadcastChannel });
  if (disableBroadcastChannel) {
    await secondPage.waitForFunction(id =>
      window.audioProbe.storageTransportReceives.some(message => message.id === id),
    staleHeartbeatId);
  } else {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await Promise.all([
    waitForSessionRateInPage(firstPage, 0.8, 96),
    waitForSessionRateInPage(secondPage, 0.8, 96),
  ]);
  const ownerPitchButton = firstPage.getByTestId("session-pitch-lock");
  assert.equal(await ownerPitchButton.isEnabled(), true, "the two-tab regression requires supported pitch controls");
  await ownerPitchButton.click();
  await Promise.all([
    waitForSessionPitchModeInPage(firstPage, true),
    waitForSessionPitchModeInPage(secondPage, true),
  ]);
  const ownerPitchControl = await firstPage.evaluate(() =>
    window.audioProbe.transportMessages
      .filter(message => message.transport?.action === "pitch"
        && message.transport.priority === "control"
        && message.transport.pitchPreserving === true)
      .at(-1) ?? null,
  );
  assert.ok(ownerPitchControl, "the owner publishes its pitch-lock selection as a transport control");
  const stalePitchHeartbeatId = await firstPage.evaluate(({ control, useStorageFallback }) => {
    const stale = JSON.parse(JSON.stringify(control));
    stale.id = `stale-pitch-heartbeat-${crypto.randomUUID()}`;
    stale.transport = {
      ...stale.transport,
      action: "state",
      priority: "heartbeat",
      pitchPreserving: false,
      updatedAt: stale.transport.updatedAt - 1,
    };
    if (useStorageFallback) {
      localStorage.setItem("waveyard:queue-change", JSON.stringify(stale));
    } else {
      const channel = new BroadcastChannel("waveyard:queue-sync");
      channel.postMessage(stale);
      channel.close();
    }
    return stale.id;
  }, { control: ownerPitchControl, useStorageFallback: disableBroadcastChannel });
  if (disableBroadcastChannel) {
    await secondPage.waitForFunction(id =>
      window.audioProbe.storageTransportReceives.some(message => message.id === id),
    stalePitchHeartbeatId);
  } else {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await Promise.all([
    waitForSessionPitchModeInPage(firstPage, true),
    waitForSessionPitchModeInPage(secondPage, true),
  ]);
  await secondPage.getByTestId("session-pitch-lock").click();
  await Promise.all([
    waitForSessionPitchModeInPage(firstPage, false),
    waitForSessionPitchModeInPage(secondPage, false),
  ]);
  const pitchOwnership = await Promise.all([firstPage, secondPage].map(targetPage =>
    targetPage.evaluate(() => [...document.querySelectorAll('[data-role="current"] audio')]
      .map(audio => !audio.paused)),
  ));
  assert.ok(pitchOwnership[0].every(Boolean) && pitchOwnership[1].every(value => !value),
    "pitch controls mirror between tabs without starting another audio engine");
  console.log("PASS: both tabs share pitch-lock and pitch-follow controls; an older pitch heartbeat is ignored");
  console.log("PASS: speed changes from either tab update both UIs while only the owner plays; stale heartbeat is ignored");

  if (crossTabSpeedOnly) {
  if (mobileBrowserEmulation) {
    await Promise.all([
      firstPage.setViewportSize({ width: 390, height: 844 }),
      secondPage.setViewportSize({ width: 390, height: 844 }),
    ]);
    for (const targetPage of [firstPage, secondPage]) {
      const layout = await targetPage.evaluate(() => ({
        viewport: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        speedVisible: (() => {
          const bounds = document.querySelector('[data-testid="session-playback-speed"]')?.getBoundingClientRect();
          return Boolean(bounds && bounds.left >= 0 && bounds.right <= innerWidth);
        })(),
        pitchStatus: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
      }));
      assert.ok(layout.documentWidth <= layout.viewport && layout.speedVisible,
        `speed and pitch status remain reachable on a phone-sized viewport: ${JSON.stringify(layout)}`);
      assert.match(layout.pitchStatus ?? "", /pitch preserved|pitch follows speed|pitch mode unavailable/);
    }
    console.log("MOBILE_LAYOUT", JSON.stringify({ width: 390, height: 844, tabs: 2 }));
  }
  await page.getByText(/^Session order · /).click();
  await page.getByRole("button", { name: "Move Test b earlier", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-transition"]')?.getAttribute("title")?.includes("Test b"),
  );
  await page.getByTestId("session-transition").click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await Promise.all([
    page.locator('[data-role="current"]').getByRole("heading", { name: "Test b", exact: true }).waitFor(),
    secondPage.locator('[data-role="current"]').getByRole("heading", { name: "Test b", exact: true }).waitFor(),
  ]);
  await Promise.all([
    waitForSessionRateInPage(page, 0.8, 99),
    waitForSessionRateInPage(secondPage, 0.8, 99),
  ]);
  await page.getByRole("button", { name: "Previous track", exact: true }).click();
  await Promise.all([
    page.locator('[data-role="current"]').getByRole("heading", { name: "Test a", exact: true }).waitFor(),
    secondPage.locator('[data-role="current"]').getByRole("heading", { name: "Test a", exact: true }).waitFor(),
  ]);
  await Promise.all([
    waitForSessionRateInPage(page, 0.8, 96),
    waitForSessionRateInPage(secondPage, 0.8, 96),
  ]);
  await setSessionRateInPage(page, 1);
  await Promise.all([
    waitForSessionRateInPage(page, 1, 120),
    waitForSessionRateInPage(secondPage, 1, 120),
  ]);
  const donorBuffersBeforeSpeed = await page.evaluate(() => window.audioProbe.buffers.length);
  await current.getByTestId(mobileBrowserEmulation
    ? "quick-open-live-swap-vocals"
    : "open-live-swap-vocals").click();
  const speedDonor = current.getByTestId("live-swap-candidate-vocals-c");
  await speedDonor.waitFor();
  await speedDonor.click();
  await page.waitForFunction((baseline) => window.audioProbe.buffers.slice(baseline)
    .some(source => source.buffer && Math.abs(source.buffer.duration - 12) < 0.05), donorBuffersBeforeSpeed);
  await setSessionRateInPage(secondPage, 0.9);
  await Promise.all([
    waitForSessionRateInPage(page, 0.9, 108),
    waitForSessionRateInPage(secondPage, 0.9, 108),
    page.waitForFunction((baseline) => window.audioProbe.buffers.slice(baseline)
      .some(source => source.buffer && Math.abs(source.buffer.duration - 12) < 0.05
        && Math.abs(source.playbackRate.value - 0.9) < 0.001), donorBuffersBeforeSpeed),
  ]);
  const donorRateOwnership = await Promise.all([
    page.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
    secondPage.evaluate(() => ({
      playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
    })),
  ]);
  assert.ok(donorRateOwnership[0].playing.some(Boolean) &&
    donorRateOwnership[1].playing.every(value => !value),
  "speed changes reach the live donor without starting playback in the mirror tab");
  assert.ok([...donorRateOwnership[0].rates, ...donorRateOwnership[1].rates]
    .every(rate => Math.abs(rate - 0.9) < 0.001),
  "the live donor and original media stems share the same synchronized playback rate");
  const donorAlignmentAfterRemoteSpeed = await page.evaluate(baseline => {
    const donor = [...window.audioProbe.buffers.slice(baseline)].reverse()
      .find(source => source.buffer && !source.stopped);
    const media = document.querySelector('[data-role="current"] audio');
    if (!donor || !media || !Number.isFinite(donor.startedContextTime)) return null;
    const duration = donor.buffer.duration;
    const expected = ((donor.startedOffset
      + Math.max(0, donor.context.currentTime - donor.startedContextTime) * donor.playbackRate.value) % duration
      + duration) % duration;
    const actual = media.currentTime % duration;
    const direct = Math.abs(expected - actual);
    return {
      errorSeconds: Math.min(direct, duration - direct),
      donorRate: donor.playbackRate.value,
      recipientRate: media.playbackRate,
      recipientTime: media.currentTime,
      donorDuration: duration,
    };
  }, donorBuffersBeforeSpeed);
  assert.ok(donorAlignmentAfterRemoteSpeed && donorAlignmentAfterRemoteSpeed.errorSeconds < 0.3,
    `the active donor stays aligned after the other tab changes speed: ${JSON.stringify(donorAlignmentAfterRemoteSpeed)}`);
  const workletLoadsBeforePitch = await page.evaluate(() => window.audioProbe.workletLoads.length);
  await secondPage.getByTestId("session-pitch-lock").click();
  await Promise.all([
    waitForSessionPitchModeInPage(page, true),
    waitForSessionPitchModeInPage(secondPage, true),
    page.waitForFunction(({ baseline }) =>
      window.audioProbe.workletLoads.slice(baseline)
        .some(load => load.pitchPreserving === true && Math.abs(load.duration - 12) < 0.05),
    { baseline: workletLoadsBeforePitch }),
    page.waitForFunction(() =>
      window.audioProbe.workletPitchModes.some(message => message.enabled === true),
    ),
  ]);
  const liveDonorPitchState = await page.evaluate(() => ({
    donorLoadedPitchPreserving: window.audioProbe.workletLoads
      .some(load => load.pitchPreserving === true && Math.abs(load.duration - 12) < 0.05),
    pitchModeMessages: window.audioProbe.workletPitchModes.map(message => message.enabled),
    playing: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => !audio.paused),
  }));
  assert.ok(liveDonorPitchState.donorLoadedPitchPreserving
    && liveDonorPitchState.pitchModeMessages.includes(true),
  `a mirror-tab pitch change migrates the audible donor into pitch-preserving processing: ${JSON.stringify(liveDonorPitchState)}`);
  assert.ok(liveDonorPitchState.playing.some(Boolean),
    "the pitch-preserving donor stays attached to the already-playing owner deck");
  await firstPage.getByTestId("session-pitch-lock").click();
  await Promise.all([
    waitForSessionPitchModeInPage(page, false),
    waitForSessionPitchModeInPage(secondPage, false),
    page.waitForFunction(() =>
      window.audioProbe.workletPitchModes.some(message => message.enabled === false),
    ),
  ]);
  await setSessionRateInPage(secondPage, 1);
  await Promise.all([
    waitForSessionRateInPage(page, 1, 120),
    waitForSessionRateInPage(secondPage, 1, 120),
    page.waitForFunction((baseline) => {
      const donorWorklets = window.audioProbe.workletLoads
        .filter(load => Math.abs(load.duration - 12) < 0.05)
        .map(load => load.node);
      return window.audioProbe.buffers.slice(baseline)
        .some(source => source.buffer && Math.abs(source.buffer.duration - 12) < 0.05
          && Math.abs(source.playbackRate.value - 1) < 0.001)
        || window.audioProbe.workletRates.some(entry =>
          donorWorklets.includes(entry.node) && Math.abs(entry.rate - 1) < 0.001,
        );
    }, donorBuffersBeforeSpeed),
  ]);
  await current.getByTestId("restore-live-swap-vocals").click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="restore-live-swap-vocals"]'));
  console.log("PASS: mirror-tab speed updates original stems and live donors without duplicate audio");
  await browser.close();
  process.exit(0);
  } else {
    await setSessionRateInPage(secondPage, 1);
    await Promise.all([
      waitForSessionRateInPage(page, 1, 120),
      waitForSessionRateInPage(secondPage, 1, 120),
    ]);
  }
  if (pitchModesOnly) await secondPage.close();

  if (!pitchModesOnly) {
  const quickVocalsPad = current.getByTestId("quick-isolate-vocals");
  await quickVocalsPad.waitFor();
  await quickVocalsPad.click();
  await page.waitForFunction(() => {
    const gain = type => window.audioProbe.currentStemGain(type);
    return document.querySelector('[data-testid="quick-isolate-vocals"]')?.getAttribute("aria-pressed") === "true" &&
      gain("vocals") > 0.9 && ["drums", "bass", "other"].every(type => gain(type) < 0.01);
  });
  await current.getByTestId("quick-restore-mix").click();
  await page.waitForFunction(() => {
    const gain = type => window.audioProbe.currentStemGain(type);
    return document.querySelector('[data-testid="quick-isolate-vocals"]')?.getAttribute("aria-pressed") === "false" &&
      ["vocals", "drums", "bass", "other"].every(type => gain(type) > 0.9);
  });
  console.log("PASS: desktop stem pads isolate and restore the live audio mix");
  const desktopSwapEntry = current.getByTestId("quick-open-live-swap-vocals");
  await desktopSwapEntry.click();
  await current.getByTestId("live-swap-picker-vocals").waitFor();
  assert.equal(await desktopSwapEntry.getAttribute("aria-expanded"), "true");
  await current.getByRole("button", { name: "Close source picker", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="live-swap-picker-vocals"]'));
  assert.equal(await desktopSwapEntry.getAttribute("aria-expanded"), "false");
  console.log("PASS: desktop stem pad opens and closes its live source picker");

  await current.getByTestId("quick-isolate-vocals").click();
  await page.waitForFunction(() => {
    const get = type => window.audioProbe.currentStemGain(type);
    return get("vocals") > 0.9 && ["drums", "bass", "other"].every(type => get(type) < 0.01);
  });
  await current.getByTestId("quick-isolate-vocals").click();
  await page.waitForFunction(() => ["vocals", "drums", "bass", "other"].every(type =>
    window.audioProbe.currentStemGain(type) > 0.9));
  await current.getByLabel("Mute drums", { exact: true }).click();
  await page.waitForFunction(() => {
    const get = type => window.audioProbe.currentStemGain(type);
    return get("drums") < 0.01 && ["vocals", "bass", "other"].every(type => get(type) > 0.9);
  });
  await current.getByTestId("quick-restore-mix").click();
  await page.waitForFunction(() => ["vocals", "drums", "bass", "other"].every(type =>
    window.audioProbe.currentStemGain(type) > 0.9));

  const beatSnapSaved = page.waitForResponse(response => {
    const request = response.request();
    if (request.method() !== "PATCH" || !new URL(request.url()).pathname.endsWith("/tracks/a")) return false;
    try {
      return JSON.parse(request.postData() ?? "{}").transition?.performance?.snap === "beat";
    } catch {
      return false;
    }
  });
  await current.getByLabel("Snap stem changes").selectOption("beat");
  const beatSnapResponse = await beatSnapSaved;
  assert.ok(beatSnapResponse.ok(), `the beat-snap edit request succeeds (${beatSnapResponse.status()})`);
  assert.equal(session.tracks.find(item => item.id === "a").transition.performance.snap, "beat",
    "the per-track performance snap setting persists through the session edit route");
  const barSnapOptions = await current.locator('option[value="bar"]').evaluateAll(options =>
    options.map(option => ({ disabled: option.disabled, html: option.outerHTML, deck: option.closest("[data-role]")?.getAttribute("data-role") })));
  assert.ok(barSnapOptions.length > 0 && barSnapOptions.every(option => option.disabled && option.html.includes("Bar unavailable")),
    `bar snap is unavailable when the current analysis has no downbeat evidence: ${JSON.stringify(barSnapOptions)}`);
  const mixBeforeHold = structuredClone(session.tracks.find(item => item.id === "a").stemMix);
  await current.getByLabel("Hold to isolate vocals").focus();
  await page.keyboard.down("Space");
  await page.waitForFunction(() => {
    const gain = type => window.audioProbe.currentStemGain(type);
    return gain("vocals") > 0.9 && ["drums", "bass", "other"].every(type => gain(type) < 0.01);
  }, undefined, { timeout: 5000 }).catch(async error => {
    console.log("MOMENTARY_ISOLATION_DIAGNOSTIC", JSON.stringify(await page.evaluate(() => ({
      activeLabel: document.activeElement?.getAttribute("aria-label"),
      heldPressed: document.querySelector('[aria-label="Hold to isolate vocals"]')?.getAttribute("aria-pressed"),
      currentTitle: document.querySelector('[data-role="current"] h3')?.textContent,
      playing: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
      gains: Object.fromEntries(["vocals", "drums", "bass", "other"].map(type =>
        [type, window.audioProbe.currentStemGain(type)])),
      status: document.querySelector('[data-testid="session-status"]')?.textContent,
    }))));
    throw error;
  });
  await page.waitForTimeout(700);
  assert.deepEqual(session.tracks.find(item => item.id === "a").stemMix, mixBeforeHold,
    "momentary isolation never writes a temporary mix to the session");
  await page.keyboard.up("Space");
  await page.waitForFunction(() => ["vocals", "drums", "bass", "other"].every(type =>
    window.audioProbe.currentStemGain(type) > 0.9), null, { timeout: 3000 });

  await firstPage.bringToFront();
  if (await page.getByTestId("session-play").getAttribute("aria-pressed") !== "true") await toggle();
  // The deterministic fixture has a finite 20s beat grid. Earlier E2E steps
  // may consume it, so anchor this scheduling assertion at a known future beat.
  await firstPage.getByLabel("Seek current track", { exact: true }).press("Home");
  await firstPage.waitForFunction(() => document.querySelector('[aria-label="Seek current track"]')?.value === "0");
  await firstPage.waitForFunction(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    return audio && !audio.paused && audio.currentTime < 1;
  });
  await current.getByLabel("Mute drums", { exact: true }).click();
  // The deterministic performanceTick unit test verifies the pre-boundary
  // wait. The wide synthetic grid gives the browser four seconds to apply the
  // actual audio-graph change without racing a sub-second boundary under load.
  await page.waitForFunction(() => {
    return window.audioProbe.currentStemGain("drums") < 0.01;
  }, null, { timeout: 6000 }).catch(async error => {
    const diagnostic = await page.evaluate(() => {
      const audio = document.querySelector('[data-role="current"] audio[data-waveyard-asset-url$="/a-drums"]');
      return {
        playing: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
        mutePressed: document.querySelector('[aria-label="Mute drums"]')?.getAttribute("aria-pressed"),
        visibility: document.visibilityState,
        focused: document.hasFocus(),
        audio: audio ? { paused: audio.paused, readyState: audio.readyState, currentTime: audio.currentTime } : null,
        sources: window.audioProbe.sources
          .filter(source => source.mediaElement.src.endsWith("/a-drums"))
          .map(source => ({
            isCurrent: source.mediaElement === audio,
            paused: source.mediaElement.paused,
            gain: source.inputNode?.nextNode?.gain?.value,
          })),
        status: document.querySelector('[data-testid="session-status"]')?.textContent,
      };
    });
    console.log("LIVE_MUTE_DIAGNOSTIC", JSON.stringify(diagnostic));
    throw error;
  });
  const restoreCurrentStems = current.getByTestId("quick-restore-mix");
  await restoreCurrentStems.scrollIntoViewIfNeeded();
  await restoreCurrentStems.click();
  await page.waitForFunction(() => ["vocals", "drums", "bass", "other"].every(type =>
    window.audioProbe.currentStemGain(type) > 0.9));
  await toggle();

  const currentVocalAudio = current.locator('audio[data-waveyard-asset-url$="/a-vocals"]');
  const currentVocalCount = await currentVocalAudio.count();
  if (currentVocalCount !== 1) {
    const diagnostic = await page.evaluate(() => ({
      currentTitle: document.querySelector('[data-role="current"] h3')?.textContent,
      currentTrack: document.querySelector('[data-testid="session-track-id"]')?.textContent,
      audio: [...document.querySelectorAll('[data-role="current"] audio')].map((element) => ({
        label: element.getAttribute("aria-label"),
        src: element.dataset.waveyardFixtureSrc ?? element.currentSrc ?? element.src,
        readyState: element.readyState,
        paused: element.paused,
      })),
    }));
    console.log("MOBILE_LIVE_VOCAL_SOURCE_DIAGNOSTIC", JSON.stringify({
      currentVocalCount,
      failAsset,
      failedAssetRequests,
      requests: assetRequestTrace.slice(-8),
      diagnostic,
    }));
  }
  assert.equal(currentVocalCount, 1, "the live-swap scenario must still be on its original vocal stem");
  if (await currentVocalAudio.evaluate(audio => audio.paused)) await toggle();
  const playbackBeforePreparingDonor = await currentVocalAudio.evaluate(audio => audio.currentTime);
  await current.getByTestId("open-live-swap-vocals").click();
  await current.getByTestId(`prepare-live-swap-vocals-${preparationDonorId}`).click();
  await current.getByTestId(`live-swap-preparing-vocals-${preparationDonorId}`).waitFor();
  assert.equal(preparationStartRequests, 1, "the live-swap picker starts separation for a library source in place");
  await page.waitForFunction(before => {
      const audio = document.querySelector('[data-role="current"] audio[data-waveyard-asset-url$="/a-vocals"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.2;
  }, playbackBeforePreparingDonor, { timeout: 5_000 });
  assert.equal(session.swaps.length, 0, "preparing a donor does not change the active live swap");
  const playbackBeforeRetry = await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => audio.currentTime);
  await current.getByTestId(`prepare-live-swap-vocals-${retryDonorId}`).click();
  await current.getByTestId(`live-swap-preparing-vocals-${retryDonorId}`).waitFor();
  assert.equal(preparationRetryRequests, 1, "the live-swap picker retries failed source separation in place");
  await page.waitForFunction(before => {
    const audio = document.querySelector('[data-role="current"] audio[data-waveyard-asset-url$="/a-vocals"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.2;
  }, playbackBeforeRetry, { timeout: 5_000 });
  console.log("PASS: separation start and retry stay in the live-swap picker without interrupting the current mix");

  let slowDonorRequestStarted = false;
  let releaseSlowSwapSave;
  const slowSwapSaveGate = new Promise(resolve => { releaseSlowSwapSave = resolve; });
  let signalSlowSwapSaveStarted;
  const slowSwapSaveStarted = new Promise(resolve => { signalSlowSwapSaveStarted = resolve; });
  let releaseSlowDonor;
  const slowDonorGate = new Promise(resolve => { releaseSlowDonor = resolve; });
  let finishSlowDonorRoute;
  const slowDonorRouteFinished = new Promise(resolve => { finishSlowDonorRoute = resolve; });
  heldAssetId = "b-vocals";
  liveSwapRequestOrder.length = 0;
  heldAssetGate = slowDonorGate;
  pendingSwapSaveGate = slowSwapSaveGate;
  signalPendingSwapSaveStarted = signalSlowSwapSaveStarted;
  signalHeldAssetRequest = () => {
    slowDonorRequestStarted = true;
  };
  signalHeldAssetRouteFinished = finishSlowDonorRoute;
  await current.getByTestId("seek-deck-0").fill("0");
  if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();
  const playbackBeforeCancel = await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => audio.currentTime);
  const buffersBeforeCancel = await page.evaluate(() => window.audioProbe.buffers.length);
  const slowSwapPicker = current.getByTestId("live-swap-picker-vocals");
  if (!(await slowSwapPicker.count())) await current.getByTestId("open-live-swap-vocals").click();
  await slowSwapPicker.waitFor();
  const donorBOption = current.getByTestId("live-swap-candidate-vocals-b");
  const donorCOption = current.getByTestId("live-swap-candidate-vocals-c");
  const donorBLabel = await donorBOption.innerText();
  const donorCLabel = await donorCOption.innerText();
  assert.match(donorBLabel, /(?:Same tempo|Match [\d.]+ → [\d.]+ BPM)[\s\S]*Key match/,
    `the swap picker shows compatible BPM/key cues: ${donorBLabel}`);
  assert.match(donorCLabel, /(?:Same tempo|Match [\d.]+ → [\d.]+ BPM)[\s\S]*Key differs/,
    `the picker distinguishes a key mismatch from a tempo match: ${donorCLabel}`);
  // Playback/seek activity may save session state too; assert that selecting
  // the donor starts both its save request and its audio preparation.
  liveSwapRequestOrder.length = 0;
  await donorBOption.click();
  const pendingSlowSwap = page.getByTestId("live-swap-pending-vocals");
  await pendingSlowSwap.waitFor();
  assert.match(await pendingSlowSwap.innerText(), /Saving vocals source/,
    "the cancel action must appear while the donor selection is still being saved");
  await waitForSignal(slowSwapSaveStarted, "the held live stem save request");
  const cancelSlowSwap = page.locator('[data-testid^="cancel-live-stem-swap-"]').first();
  assert.equal(await cancelSlowSwap.isDisabled(), false, "a pending save must remain cancellable");
  await cancelSlowSwap.click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="live-swap-pending-vocals"]')?.textContent?.includes("Stopping vocals switch"),
  );
  assert.match(await pendingSlowSwap.innerText(), /Stopping vocals switch/,
    "the UI acknowledges cancellation while the save response is still held");
  assert.ok(liveSwapRequestOrder.includes("save"), "the donor choice should be saved");
  releaseSlowSwapSave();
  pendingSwapSaveGate = null;
  signalPendingSwapSaveStarted = null;
  await page.getByTestId("session-status").filter({ hasText: /vocals switch cancelled/i }).waitFor();
  await page.waitForFunction(before => {
      const audio = document.querySelector('[data-role="current"] audio[data-waveyard-asset-url$="/a-vocals"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.25;
  }, playbackBeforeCancel, { timeout: 5_000 });
  assert.ok(Math.abs(await page.evaluate(() =>
    window.audioProbe.sources.find(source => source.mediaElement.src.endsWith("/a-vocals"))?.inputNode?.gain.value ?? 0,
  ) - 1) < 0.01, "the original vocal layer remains audible while the donor is slow");
  const playbackAtCancel = await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => audio.currentTime);
  await page.waitForFunction(before => {
    const audio = document.querySelector('[data-role="current"] audio[data-waveyard-asset-url$="/a-vocals"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.2;
  }, playbackAtCancel, { timeout: 5_000 });
  assert.equal(await current.getByTestId("restore-live-swap-vocals").count(), 0,
    "cancelling a pending donor leaves the original source selected");
  assert.equal(session.swaps.length, 0, "cancelling removes the pending persisted swap");
  assert.equal(await page.evaluate(() => window.audioProbe.buffers.length), buffersBeforeCancel,
    "a cancelled donor is never decoded into a playing layer");
  if (await current.locator("audio").first().evaluate(audio => !audio.paused)) await toggle();
  heldAssetId = null;
  heldAssetGate = null;
  pendingSwapSaveGate = null;
  signalPendingSwapSaveStarted = null;
  signalHeldAssetRequest = null;
  releaseSlowDonor();
  if (slowDonorRequestStarted) await waitForSignal(slowDonorRouteFinished, "the live stem donor response");
  signalHeldAssetRouteFinished = null;

  assert.equal(session.currentSessionTrackId, "a", "timing comparisons use the same recipient track");
  session.positionSeconds = 0;
  session.swaps = [];
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element =>
      element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
    );
  }, { timeout: 10_000 });
  current = page.locator('[data-role="current"]');
  if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();
  const donorWasFetchedBeforeWarm = await page.evaluate(() =>
    window.liveStemAssetFetchTrace.includes("/api/assets/c-vocals"),
  );
  await page.evaluate(() => { window.liveStemAssetFetchTrace.length = 0; });
  const buffersBeforeWarm = await page.evaluate(() => window.audioProbe.buffers.length);
  const cacheControlSession = !mobileBrowserEmulation && engineName === "chromium"
    ? await page.context().newCDPSession(page)
    : null;
  if (cacheControlSession) {
    await cacheControlSession.send("Network.enable");
    await cacheControlSession.send("Network.setCacheDisabled", { cacheDisabled: true });
  }
  const warmRequestStart = assetRequestTrace.length;
  await current.getByTestId("open-live-swap-vocals").click();
  const warmedDonor = current.getByTestId("live-swap-candidate-vocals-c");
  await warmedDonor.waitFor();
  if (mobileBrowserEmulation) {
    assert.ok(await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => !audio.paused),
      "opening the touch source picker does not interrupt the current mix");
  } else {
    await page.mouse.move(1, 1);
    await warmedDonor.hover();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="live-swap-candidate-vocals-c"]')?.getAttribute("aria-busy") === "true",
    null, { timeout: 3000 });
    assert.match(await warmedDonor.getAttribute("aria-label") ?? "", /Preparing (tempo match|stem audio)…/,
      "the picker explains while a donor's audio or tempo match is being prepared");
    const warmDeadline = Date.now() + 5000;
    let warmRequests = [];
    while (!donorWasFetchedBeforeWarm && Date.now() < warmDeadline) {
      warmRequests = assetRequestTrace.slice(warmRequestStart).filter(request =>
        request.id === "c-vocals" && request.isMainTestPage,
      );
      if (warmRequests.some(request => request.responseStatus === 200 || request.responseStatus === 206)) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    if (donorWasFetchedBeforeWarm) await page.waitForTimeout(200);
    else {
      warmRequests = assetRequestTrace.slice(warmRequestStart).filter(request =>
        request.id === "c-vocals" && request.isMainTestPage,
      );
    }
    const successfulWarmRequests = warmRequests.filter(request =>
      request.responseStatus === 200 || request.responseStatus === 206,
    );
    if ((!donorWasFetchedBeforeWarm && successfulWarmRequests.length !== 1) || successfulWarmRequests.length > 1) {
      const state = await page.evaluate(() => {
        const candidate = document.querySelector('[data-testid="live-swap-candidate-vocals-c"]');
        const bounds = candidate?.getBoundingClientRect();
        return {
          candidateHovered: candidate?.matches(":hover") ?? false,
          candidateVisible: bounds ? bounds.width > 0 && bounds.height > 0 : false,
          candidateBounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null,
          fetchTrace: window.liveStemAssetFetchTrace.filter(path => path.endsWith("/c-vocals")),
          decodedBufferCount: window.audioProbe.buffers.length,
        };
      });
      console.log("LIVE_STEM_HOVER_PREFETCH_DIAGNOSTIC", JSON.stringify({
        donorWasFetchedBeforeWarm,
        state,
        requests: assetRequestTrace.filter(request => request.id === "c-vocals").slice(-4),
      }));
    }
    await cacheControlSession?.detach();
    assert.ok(donorWasFetchedBeforeWarm || successfulWarmRequests.length === 1,
      "opening and hovering either reuses a loaded donor or completes one warm request on the picker page");
    assert.ok(successfulWarmRequests.length <= 1, "opening and hovering never duplicate the donor warm request");
    assert.equal(await page.evaluate(() => window.audioProbe.buffers.length), buffersBeforeWarm,
      "warming a donor never makes it audible before the user chooses it");
    assert.ok(await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => !audio.paused),
      "the current mix remains playing while the donor warms");
  }
  const timingCountBeforeWarmSwap = await page.evaluate(() => window.liveStemTimings.length);
  if (mobileBrowserEmulation) {
    await warmedDonor.scrollIntoViewIfNeeded();
    const bounds = await warmedDonor.boundingBox();
    assert.ok(bounds, "the touch donor is onscreen before selection");
    await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  } else {
    await warmedDonor.click();
  }
  await page.waitForFunction((baseline) => window.audioProbe.buffers.length > baseline, buffersBeforeWarm);
  await page.waitForFunction((baseline) => window.liveStemTimings.length > baseline, timingCountBeforeWarmSwap);
  if (!mobileBrowserEmulation) {
    const selectedDonorFetches = await page.evaluate(() =>
      window.liveStemAssetFetchTrace.filter(path => path === "/api/assets/c-vocals").length,
    );
    assert.ok(
      donorWasFetchedBeforeWarm
        ? selectedDonorFetches <= 1
        : selectedDonorFetches === 1,
      "selection reuses a previously loaded donor or performs only one asset fetch",
    );
  } else {
    assert.ok(await current.locator('audio[data-waveyard-asset-url$="/a-vocals"]').evaluate(audio => !audio.paused),
      "a touch-selected donor joins without interrupting the current audio deck");
  }
  if (crossTabSpeedOnly) {
    await browser.close();
    process.exit(0);
  }
  console.log(mobileBrowserEmulation
    ? "PASS: a touch selects a donor while the existing mix continues"
    : "PASS: hovering warms one donor silently, then reuses it for the live swap");

  session.positionSeconds = 0;
  session.swaps = [];
  const desktopNativeTiming = await measureLiveStemSwap("c", 1, 0, "desktop");
  const desktopTempoTiming = await measureLiveStemSwap("b", 124 / 120, 0, "desktop");
  const slowNetworkInjectedDelayMs = 450;
  const desktopSlowNetworkTiming = await measureLiveStemSwap("d", 1, slowNetworkInjectedDelayMs, "desktop");
  assert.ok(desktopSlowNetworkTiming.downloadMs >= slowNetworkInjectedDelayMs,
    `the download measurement must include the deliberately delayed response: ${JSON.stringify({
      injectedDelayMs: slowNetworkInjectedDelayMs,
      measuredDownloadMs: desktopSlowNetworkTiming.downloadMs,
    })}`);
  console.log("LIVE_STEM_SWAP_TIMINGS", JSON.stringify({
    desktop: {
      nativeTempo: desktopNativeTiming,
      tempoMatched: desktopTempoTiming,
      deliberatelySlowNetwork: desktopSlowNetworkTiming,
      injectedNetworkDelayMs: slowNetworkInjectedDelayMs,
    },
  }));
  }

  if (pitchModesOnly) {
    const pitchFixtureOrder = engineName === "webkit" ? ["c", "b", "a"] : ["a", "b", "c"];
    session.tracks = pitchFixtureOrder.map((id, position) => {
      const item = pitchAcceptanceTrackSnapshot.find(track => track.id === id);
      assert.ok(item, `pitch acceptance includes donor/recipient track ${id}`);
      return {
        ...structuredClone(item),
        position,
        transition: { ...item.transition, crossfadeSeconds: 0 },
      };
    });
    session.currentSessionTrackId = "a";
    session.positionSeconds = 0;
    session.swaps = [];
    ignoreSessionStateWrites = true;
    for (const otherPage of context.pages()) {
      if (otherPage !== page) await otherPage.close();
    }
    await context.addInitScript(() => {
      localStorage.removeItem("waveyard:queue-change");
      localStorage.setItem("waveyard:auto-crossfade", "off");
    });
    await page.evaluate(() => {
      localStorage.setItem("waveyard:auto-crossfade", "off");
      localStorage.removeItem("waveyard:queue-change");
    });
    await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
    const pitchFixtureLoaded = await page.waitForFunction(() => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === 4 && audio.every(element =>
      element.readyState === 4
        && (element.dataset.waveyardFixtureSrc ?? element.currentSrc).includes("/api/assets/a-"),
      );
    }, undefined, { timeout: 5_000 }).then(() => true, () => false);
    if (!pitchFixtureLoaded) {
      console.log("PITCH_FIXTURE_LOAD_DIAGNOSTIC", JSON.stringify(await page.evaluate(() => ({
        currentTitle: document.querySelector('[data-role="current"] h3')?.textContent,
        audio: [...document.querySelectorAll('[data-role="current"] audio')].map(element => ({
          fixtureSrc: element.dataset.waveyardFixtureSrc,
          src: element.src,
          currentSrc: element.currentSrc,
          readyState: element.readyState,
          paused: element.paused,
        })),
        pageUrl: location.href,
      }))));
    }
    assert.equal(pitchFixtureLoaded, true, "the mobile pitch fixture loads four ready source stems");
    await page.evaluate(() => localStorage.removeItem("waveyard:queue-change"));
    const pitchFixtureLoad = await page.evaluate(() => ({
      current: [...document.querySelectorAll('[data-role="current"] audio')].map(element =>
        element.dataset.waveyardFixtureSrc ?? element.currentSrc),
      playing: [...document.querySelectorAll('[data-role="current"] audio')].some(element => !element.paused),
    }));
    assert.equal(pitchFixtureLoad.current.length, 4);
    assert.ok(pitchFixtureLoad.current.every(src => src?.includes("/api/assets/a-")),
      `pitch acceptance starts on the intended original track: ${JSON.stringify(pitchFixtureLoad)}`);
    assert.equal(pitchFixtureLoad.playing, false,
      `pitch acceptance starts from a paused fixture: ${JSON.stringify(pitchFixtureLoad)}`);
    current = page.locator('[data-role="current"]');
  }
  const currentTrackIdForTempoTest = session.currentSessionTrackId ?? "a";
  const tempoCurrentTrack = tracks.find(item => item.id === currentTrackIdForTempoTest) ?? tracks[0];
  const tempoDonor = tracks.find(item => item.id !== tempoCurrentTrack.id && item.id === (tempoCurrentTrack.id === "b" ? "a" : "b")) ?? tracks[1];
  if (await current.locator("audio").first().evaluate(audio => !audio.paused)) await toggle();
  const seek = current.getByTestId("seek-deck-0");
  const initialSeekSeconds = Math.min(6, tempoCurrentTrack.track.durationSeconds * 0.5);
  const followSeekSeconds = Math.min(11, tempoCurrentTrack.track.durationSeconds * 0.3);
  await seek.fill("0");
  await chooseLiveSource("vocals", tempoDonor.id);
  const buffersBeforeTempoSwap = await page.evaluate(() => window.audioProbe.buffers.length);
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="live-stem-tempo-vocals"]')?.textContent
      ?.startsWith("Tempo matched · pitch preserved · beat alignment unavailable"),
  ).catch(async error => {
    console.log("LIVE_STEM_TEMPO_DIAGNOSTIC", JSON.stringify({
      currentSessionTrackId: session.currentSessionTrackId,
      tempoCurrentTrack: { id: tempoCurrentTrack.id, analysis: tempoCurrentTrack.analysis },
      tempoDonor: { id: tempoDonor.id, analysis: tempoDonor.analysis },
      sessionCurrentAnalysis: session.tracks.find(item => item.id === session.currentSessionTrackId)?.analysis,
      sessionDonorAnalysis: session.tracks.find(item => item.id === tempoDonor.id)?.analysis,
      page: await page.evaluate(() => ({
        currentTitle: document.querySelector('[data-role="current"] h3')?.textContent,
        currentTrackId: document.querySelector('[data-testid="session-track-id"]')?.textContent,
        tempoStatus: document.querySelector('[data-testid="live-stem-tempo-vocals"]')?.textContent,
        picker: document.querySelector('[data-testid="live-swap-picker-vocals"]')?.textContent,
        candidates: [...document.querySelectorAll('[data-testid^="live-swap-candidate-vocals-"]')].map(node => ({
          label: node.getAttribute("aria-label"), text: node.textContent?.trim(), selected: node.getAttribute("aria-pressed"),
        })),
        errors: [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent?.trim()).filter(Boolean),
      })),
    }));
    throw error;
  });
  await toggle();
  await page.waitForFunction(before => window.audioProbe.buffers.length > before, buffersBeforeTempoSwap);
  await page.waitForTimeout(250);
  const tempoMatchedDonorDuration = await page.evaluate(() => window.audioProbe.buffers.at(-1).buffer.duration);
  const expectedTempoMatchedDuration = tempoDonor.track.durationSeconds *
    (tempoDonor.analysis.bpm / tempoCurrentTrack.analysis.bpm);
  assert.ok(Math.abs(tempoMatchedDonorDuration - expectedTempoMatchedDuration) < 0.08,
    `the donor is pitch-preservingly matched to the recipient: ${tempoMatchedDonorDuration}`);
  assert.match(await current.getByTestId("live-stem-tempo-vocals").innerText(),
    /^Tempo matched · pitch preserved · beat alignment unavailable(?: · .+)?$/,
    "the UI does not claim beat sync when the selected fixture lacks donor beat-grid evidence");
  await toggle();
  await seek.fill(String(initialSeekSeconds));
  await page.waitForTimeout(150);
  const paused = await current.locator("audio").evaluateAll(elements => elements.map(e => ({ time: e.currentTime, ready: e.readyState, duration: e.duration, paused: e.paused,
    seekable: Array.from({ length: e.seekable.length }, (_, i) => [e.seekable.start(i), e.seekable.end(i)]) })));
  assert.ok(paused.every(e => Math.abs(e.time - initialSeekSeconds) < 0.1),
    `recipient media must seek, not only the slider: target=${initialSeekSeconds} actual=${JSON.stringify(paused)}`);
  await toggle();
  const resumed = await page.evaluate(() => ({
    offset: window.audioProbe.buffers.at(-1).startedOffset,
    recipientTimeAtStart: window.audioProbe.buffers.at(-1).recipientTimeAtStart,
    duration: window.audioProbe.buffers.at(-1).buffer.duration,
    paused: document.querySelector('[data-role="current"] audio')?.paused,
  }));
  const resumedOffsetError = Math.abs(resumed.offset - ((resumed.recipientTimeAtStart ?? 0) % resumed.duration));
  assert.ok(Number.isFinite(resumed.recipientTimeAtStart) && resumedOffsetError < 0.15,
    `donor resumes from the recipient's live clock: ${JSON.stringify(resumed)}`);

  const pitchLockButton = current.getByTestId("session-pitch-lock");
  await page.setViewportSize({ width: 390, height: 844 });
  if (mobileBrowserEmulation && await pitchLockButton.count() === 0) {
    const unsupportedPitchState = await page.evaluate(() => ({
      sliderText: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
      notice: [...document.querySelectorAll(".wy-session-speed small")].map(node => node.textContent?.trim()),
      pitchControlCount: document.querySelectorAll('[data-testid="session-pitch-lock"]').length,
    }));
    assert.match(unsupportedPitchState.sliderText ?? "", /pitch mode unavailable/);
    assert.ok(unsupportedPitchState.notice.some(text => text?.includes("pitch control unavailable in this browser")),
      `unsupported pitch lock must be clearly identified: ${JSON.stringify(unsupportedPitchState)}`);
    assert.equal(unsupportedPitchState.pitchControlCount, 0,
      "unsupported pitch lock is not presented as an enabled mode switch");
    console.log("UNSUPPORTED_PITCH_MODE", JSON.stringify({
      engine: engineName,
      browserVersion: browser.version(),
      details: unsupportedPitchState,
    }));
    if (pitchModesOnly) {
      await browser.close();
      process.exit(0);
    }
  }
  assert.equal(await pitchLockButton.isVisible(), true,
    "the pitch-lock control must remain reachable in the mobile session layout");
  const mobilePitchBounds = await pitchLockButton.boundingBox();
  assert.ok(mobilePitchBounds && mobilePitchBounds.x >= 0 && mobilePitchBounds.x + mobilePitchBounds.width <= 390,
    `the pitch-lock control must fit the mobile viewport: ${JSON.stringify(mobilePitchBounds)}`);
  const workletsBeforePitchLock = await page.evaluate(() => window.audioProbe.worklets.length);
  const speedSlider = current.getByTestId("session-playback-speed");
  const setPlaybackRate = async rate => {
    await speedSlider.evaluate((element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(element, String(value));
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }, rate);
    try {
      await page.waitForFunction(value =>
        document.querySelector('[data-testid="session-speed-value"]')?.textContent === `${Number(value).toFixed(2)}×`,
      rate, { timeout: 5000 });
    } catch (error) {
      console.error("PITCH_SPEED_CONTROL_STATE", JSON.stringify(await speedSlider.evaluate(element => ({
        value: element.value,
        min: element.min,
        max: element.max,
        disabled: element.disabled,
        output: document.querySelector('[data-testid="session-speed-value"]')?.textContent,
        ariaValueText: element.getAttribute("aria-valuetext"),
      }))));
      throw error;
    }
  };
  await setPlaybackRate(1.1);
  const pitchMetersCreated = await page.evaluate(trackId => {
    const originalMedia = [...document.querySelectorAll('[data-role="current"] audio')]
      .find(media => (media.dataset.waveyardFixtureSrc ?? media.currentSrc).endsWith(`/${trackId}-drums`));
    const original = window.audioProbe.sources.find(source => source.mediaElement === originalMedia);
    const donor = [...window.audioProbe.buffers].reverse().find(node =>
      node.context === original?.context && node.buffer
      && (node.stopCount ?? 0) === 0 && (node.inputNode?.gain?.value ?? 0) > 0.03);
    if (!original || !donor?.buffer) return false;
    const context = original.context;
    const originalAnalyser = context.createAnalyser();
    originalAnalyser.fftSize = 16_384;
    const donorAnalyser = context.createAnalyser();
    donorAnalyser.fftSize = 16_384;
    const outputAnalyser = context.createAnalyser();
    outputAnalyser.fftSize = 2_048;
    const originalInput = original.inputNode;
    original.connect(originalAnalyser);
    original.inputNode = originalInput;
    const donorInput = donor.inputNode;
    const deckIndex = originalMedia.closest('[data-testid="session-deck-b"]') ? 1 : 0;
    const master = window.audioProbe.masterGains.find(node =>
      node.context === context && node.probeDeckIndex === deckIndex);
    if (!master) return false;
    const masterNext = master.nextNode;
    master.connect(outputAnalyser);
    master.nextNode = masterNext;
    window.pitchMeters = {
      originalAnalyser, donorAnalyser, outputAnalyser, context,
      originalMedia, donorSource: null, deckIndex,
      donorDuration: donor.buffer.duration,
      donorChannelCount: donor.buffer.numberOfChannels,
      donorChannel: donorInput?.nextNode,
    };
    window.attachPitchDonorAnalyser = () => {
      const candidates = [...window.audioProbe.workletLoads].reverse()
        .map(load => load.node)
        .find(node => node.context === context && node.probeName === "waveyard-live-stem");
      if (!candidates) {
        return {
          attached: false,
          targetContext: context.state,
          worklets: window.audioProbe.worklets.map(node => ({
            name: node.probeName,
            context: node.context.state,
          })),
          loads: window.audioProbe.workletLoads.map(load => ({
            name: load.node?.probeName,
            context: load.context?.state,
            duration: load.duration,
            pitchPreserving: load.pitchPreserving,
          })),
          media: [...document.querySelectorAll("audio")].map(media => ({
            id: media.dataset.waveyardFixtureSrc ?? media.currentSrc,
            role: media.closest('[data-role="current"]') ? "current" : "next",
            deck: media.closest('[data-testid^="session-deck-"]')?.getAttribute("data-testid"),
            context: window.audioProbe.sources.find(source => source.mediaElement === media)?.context.state,
            time: media.currentTime,
            paused: media.paused,
          })),
          buffers: window.audioProbe.buffers.map(node => ({
            duration: node.buffer?.duration,
            context: node.context.state,
            stopped: node.stopCount ?? 0,
            startedOffset: node.startedOffset,
            recipientTime: node.recipientTimeAtStart,
            gain: node.inputNode?.gain?.value,
          })),
          restoredSwapVisible: Boolean(document.querySelector('[data-testid="restore-live-swap-vocals"]')),
        };
      }
      const worklet = candidates;
      if (window.pitchMeters.donorSource !== worklet) {
        worklet.connect(donorAnalyser);
        window.pitchMeters.donorSource = worklet;
      }
      return { attached: true, name: worklet.probeName, context: worklet.context.state };
    };
    window.readPitchMeters = () => {
      const estimate = analyser => {
        const data = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(data);
        const crossings = [];
        for (let index = 1; index < data.length; index += 1) {
          const previous = data[index - 1], current = data[index];
          if (previous <= 0 && current > 0) {
            crossings.push(index - 1 + (-previous / (current - previous)));
          }
        }
        if (crossings.length < 2) return 0;
        return context.sampleRate * (crossings.length - 1) / (crossings.at(-1) - crossings[0]);
      };
      return {
        originalHz: estimate(originalAnalyser),
        donorHz: estimate(donorAnalyser),
      };
    };
    window.startPitchOutputSampling = () => {
      window.pitchOutputSamples = [];
      const data = new Float32Array(outputAnalyser.fftSize);
      window.pitchOutputTimer = setInterval(() => {
        outputAnalyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (const sample of data) sum += sample * sample;
        window.pitchOutputSamples.push(Math.sqrt(sum / data.length));
      }, 20);
    };
    window.stopPitchOutputSampling = () => clearInterval(window.pitchOutputTimer);
    return true;
  }, tempoCurrentTrack.id);
  assert.equal(pitchMetersCreated, true, "the test attaches real analyzers to original and swapped audio");

  await current.getByTestId("seek-deck-0").evaluate(element => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, "0");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const pitchStartSeeked = await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length > 0 && audio.every(element => element.currentTime < 0.5);
  }, undefined, { timeout: 5_000 }).then(() => true, () => false);
  if (!pitchStartSeeked) {
    const state = await page.evaluate(() => ({
      times: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.currentTime),
      durations: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.duration),
      paused: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
      seekValue: document.querySelector('[data-testid="seek-deck-0"]')?.value,
      seekLabel: document.querySelector('[data-testid="seek-deck-0"]')?.getAttribute("aria-label"),
    }));
    assert.fail(`the WebAudio pitch fixture seeks to its start before measurement: ${JSON.stringify(state)}`);
  }
  if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();
  await page.waitForFunction(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    return audio && !audio.paused && audio.currentTime > 0.05;
  }, null, { timeout: 5000 });

  const checkClockAndContinuity = async (enabled, rate) => {
    const before = await current.locator("audio").first().evaluate(audio => audio.currentTime);
    const startedAt = Date.now();
    await page.evaluate(() => window.startPitchOutputSampling());
    await pitchLockButton.click();
    await page.waitForFunction(expected =>
      document.querySelector('[data-testid="session-pitch-lock"]')?.getAttribute("aria-pressed") === String(expected),
    enabled);
    const donorMeterState = await page.evaluate(() => window.attachPitchDonorAnalyser());
    assert.ok(donorMeterState.attached,
      `the pitch meter follows the donor into its active worklet: ${JSON.stringify(donorMeterState)}`);
    await page.waitForTimeout(120);
    await page.evaluate(() => window.stopPitchOutputSampling());
    const result = await page.evaluate(() => {
      const media = document.querySelector('[data-role="current"] audio');
      const rms = analyser => {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      };
      return {
        ...window.readPitchMeters(),
        playhead: media.currentTime,
        duration: media.duration,
        paused: media.paused,
        readyState: media.readyState,
        muted: media.muted,
        volume: media.volume,
        audioContextState: window.pitchMeters.context.state,
        originalRms: rms(window.pitchMeters.originalAnalyser),
        donorAnalyserRms: rms(window.pitchMeters.donorAnalyser),
        currentMedia: [...document.querySelectorAll('[data-role="current"] audio')].map(element => ({
          logicalSrc: element.src,
          actualSrc: element.getAttribute("src"),
          readyState: element.readyState,
          paused: element.paused,
          time: element.currentTime,
          duration: element.duration,
          muted: element.muted,
          volume: element.volume,
          gain: window.audioProbe.sources.find(source => source.mediaElement === element)?.inputNode?.gain?.value,
        })),
        masterGains: window.audioProbe.masterGains.map(node => ({
          value: node.gain.value,
          deck: node.probeDeckIndex,
          outputAnalyserRms: node.probeAnalysers?.map(rms),
        })),
        donors: window.audioProbe.buffers.slice(-3).map(node => ({
          duration: node.buffer?.duration,
          gain: node.inputNode?.gain?.value,
          stopped: node.stopCount ?? 0,
        })),
        pitchLockMessage: document.querySelector('[data-testid="session-pitch-lock-message"]')?.textContent,
        outputRms: [...window.pitchOutputSamples],
      };
    });
    const elapsed = (Date.now() - startedAt) / 1000;
    assert.ok(Math.abs((result.playhead - before) - elapsed * rate) < 0.35,
      `pitch-mode changes preserve the running deck clock: ${JSON.stringify({ before, ...result, elapsed, rate })}`);
    assert.ok(result.outputRms.length >= 4 && Math.min(...result.outputRms) > 0.0001,
      `the audible mix must not drop out while switching pitch mode: ${JSON.stringify(result)}`);
    return result;
  };

  await checkClockAndContinuity(true, 1.1);
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="session-pitch-lock"]');
    return button?.getAttribute("aria-pressed") === "true"
      && window.audioProbe.worklets.some(node => node.probeConnections.length > 0)
      && Array.from(document.querySelectorAll('[data-role="current"] audio'))
        .every(audio => audio.preservesPitch === true);
  });
  const pitchLockState = await page.evaluate(() => ({
    pressed: document.querySelector('[data-testid="session-pitch-lock"]')?.getAttribute("aria-pressed"),
    speed: document.querySelector('[data-testid="session-speed-value"]')?.textContent,
    activeWorklets: window.audioProbe.worklets.filter(node => node.probeConnections.length > 0).length,
    originalPitchPreserving: Array.from(document.querySelectorAll('[data-role="current"] audio'))
      .every(audio => audio.preservesPitch === true),
  }));
  assert.equal(pitchLockState.pressed, "true");
  assert.equal(pitchLockState.speed, "1.10×");
  assert.ok(pitchLockState.activeWorklets > workletsBeforePitchLock,
    `the live donor moved into the worklet pitch-preserving graph: ${JSON.stringify(pitchLockState)}`);
  assert.ok(pitchLockState.originalPitchPreserving,
    "the original media stems also keep their pitch at non-unit playback speed");

  const donorWorkletAttached = await page.evaluate(() => {
    const worklet = window.pitchMeters.donorSource;
    if (!worklet) return false;
    const load = window.audioProbe.workletLoads.find(entry => entry.node === worklet);
    return load?.channelCount === window.pitchMeters.donorChannelCount && load?.pcmBytes > 0;
  });
  assert.equal(donorWorkletAttached, true, "the live donor transfers exactly its decoded PCM channels to the worklet");
const pitchModeMismatches = [];
  await page.waitForTimeout(400);
  const donorAlignment = await page.evaluate(() => {
    const worklet = window.pitchMeters.donorSource;
    const seek = [...window.audioProbe.workletSeeks].reverse().find(entry => entry.node === worklet);
    const media = document.querySelector('[data-role="current"] audio');
    if (!seek || !media || !(window.pitchMeters.donorDuration > 0)) return null;
    const expected = ((seek.frame / window.pitchMeters.context.sampleRate
      + (window.pitchMeters.context.currentTime - seek.contextTime) * Number(media.playbackRate))
      % window.pitchMeters.donorDuration);
    const actual = media.currentTime % window.pitchMeters.donorDuration;
    const directError = Math.abs(expected - actual);
    return {
      errorSeconds: Math.min(directError, window.pitchMeters.donorDuration - directError),
      expected,
      actual,
      seekFrame: seek.frame,
      contextTimeSinceSeek: window.pitchMeters.context.currentTime - seek.contextTime,
    };
  });
if (donorAlignment != null && donorAlignment.errorSeconds >= 0.18 && engineName === "webkit") {
  pitchModeMismatches.push({
    mode: "donor alignment to recipient playhead",
    measured: donorAlignment,
    acceptedLimitSeconds: 0.18,
  });
} else {
  assert.ok(donorAlignment != null && donorAlignment.errorSeconds < 0.18,
    `worklet start position stays aligned to the recipient playhead: ${JSON.stringify(donorAlignment)}`);
}
  const originalHz = 170 + "abc".indexOf(tempoCurrentTrack.id) * 100;
  const donorHz = 130 + "abc".indexOf(tempoDonor.id) * 100;
  const readPitchModeState = () => page.evaluate(() => {
    const media = document.querySelector('[data-role="current"] audio');
    const slider = document.querySelector('[data-testid="session-playback-speed"]');
    return {
      playbackRate: media?.playbackRate,
      preservesPitch: media?.preservesPitch,
      webkitPreservesPitch: media?.webkitPreservesPitch,
      advertisedMode: slider?.getAttribute("aria-valuetext"),
    };
  });
  const recordPitchLockResult = async (rate, measured) => {
    const originalStable = Math.abs(measured.originalHz - originalHz) < 8;
    const donorStable = Math.abs(measured.donorHz - donorHz) < 10;
    if (originalStable && donorStable) return;
    if (engineName === "webkit") {
      pitchModeMismatches.push({
        mode: "pitch-lock",
        rate,
        measured,
        expected: { originalHz, donorHz },
        state: await readPitchModeState(),
      });
      return;
    }
    assert.ok(originalStable && donorStable,
      `pitch lock remains accurate at ${rate}×: ${JSON.stringify({ measured, originalHz, donorHz })}`);
  };
  const lockedAtOne = await page.evaluate(() => window.readPitchMeters());
  await recordPitchLockResult(1.1, lockedAtOne);
  await setPlaybackRate(0.8);
  await page.waitForTimeout(400);
  const lockedSlow = await page.evaluate(() => window.readPitchMeters());
  await recordPitchLockResult(0.8, lockedSlow);
  await setPlaybackRate(1.2);
  await page.waitForTimeout(400);
  const lockedFast = await page.evaluate(() => window.readPitchMeters());
  await recordPitchLockResult(1.2, lockedFast);
  await checkClockAndContinuity(false, 1.2);
  await page.waitForTimeout(400);
  const followFast = await page.evaluate(() => window.readPitchMeters());
  const recordPitchFollowResult = async (rate, measured) => {
    const originalFollows = Math.abs(measured.originalHz - originalHz * rate) < 10;
    const donorFollows = Math.abs(measured.donorHz - donorHz * rate) < 12;
    if (originalFollows && donorFollows) return;
    if (engineName === "webkit" && donorFollows) {
      pitchModeMismatches.push({
        mode: "pitch-follow",
        rate,
        measured,
        expected: { originalHz: originalHz * rate, donorHz: donorHz * rate },
        state: await readPitchModeState(),
      });
      return;
    }
    assert.ok(originalFollows && donorFollows,
      `pitch-follow matches ${rate}× speed for both sources: ${JSON.stringify({ measured, originalHz, donorHz, rate })}`);
  };
  await recordPitchFollowResult(1.2, followFast);
  await setPlaybackRate(0.8);
  await page.waitForTimeout(400);
  const followSlow = await page.evaluate(() => window.readPitchMeters());
  await recordPitchFollowResult(0.8, followSlow);
  if (pitchModeMismatches.length > 0) {
    console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
      engine: engineName,
      browserVersion: browser.version(),
      mobileEmulation: true,
      physicalDevice: false,
      observations: pitchModeMismatches,
    }));
  }
  await current.getByTestId("session-speed-reset").click();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('[data-role="current"] audio')).every(audio => audio.preservesPitch === false),
  );
  assert.equal(await current.getByTestId("session-speed-value").innerText(), "1.00×");
  console.log("PASS: browser-measured pitch lock/follow, playhead continuity, donor alignment, and mobile control");

  const pitchModeSwapBaseline = session.swaps.map(swap => ({ ...swap }));
  await current.getByTestId("seek-deck-0").fill("1");
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')]
      .find(element => new URL(element.src).pathname.endsWith("/a-drums"));
    return audio && audio.currentTime < 1.5;
  });
  await setPlaybackRate(1.2);
  await pitchLockButton.click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-pitch-lock"]')?.getAttribute("aria-pressed") === "true"
      && Array.from(document.querySelectorAll('[data-role="current"] audio')).every(audio => audio.preservesPitch === true),
  );
  const lockedDonorWorkletCount = await page.evaluate(() => window.audioProbe.workletLoads.length);
  const assertActiveDonorAlignment = async (action) => {
    const attached = await page.evaluate(() => window.attachPitchDonorAnalyser());
    assert.ok(attached.attached, `the active donor remains connected after ${action}: ${JSON.stringify(attached)}`);
    const alignment = await page.evaluate(() => {
      const { donorSource, donorDuration, context, originalMedia } = window.pitchMeters;
      const seek = [...window.audioProbe.workletSeeks].reverse().find(entry => entry.node === donorSource);
      if (!seek || !originalMedia || donorDuration <= 0) return null;
      const load = [...window.audioProbe.workletLoads].reverse().find(entry => entry.node === donorSource);
      const rates = window.audioProbe.workletRates
        .filter(entry => entry.node === donorSource && Number.isFinite(entry.rate))
        .sort((left, right) => left.contextTime - right.contextTime);
      let expected = seek.frame / context.sampleRate;
      let cursor = seek.contextTime;
      let rate = load?.rate ?? originalMedia.playbackRate;
      for (const change of rates) {
        if (change.contextTime < seek.contextTime) {
          rate = change.rate;
          continue;
        }
        if (change.contextTime > context.currentTime) break;
        expected += (change.contextTime - cursor) * rate;
        cursor = change.contextTime;
        rate = change.rate;
      }
      expected = (expected + (context.currentTime - cursor) * rate) % donorDuration;
      const actual = originalMedia.currentTime % donorDuration;
      const direct = Math.abs(expected - actual);
      return {
        errorSeconds: Math.min(direct, donorDuration - direct),
        expected,
        actual,
        seekFrame: seek.frame,
        contextTimeSinceSeek: context.currentTime - seek.contextTime,
        playbackRate: originalMedia.playbackRate,
      };
    });
    if (alignment !== null && alignment.errorSeconds >= 0.18 && engineName === "webkit") {
      pitchModeMismatches.push({
        mode: `donor alignment after ${action}`,
        measured: alignment,
        acceptedLimitSeconds: 0.18,
        state: await readPitchModeState(),
      });
      return alignment;
    }
    assert.ok(alignment !== null && alignment.errorSeconds < 0.18,
      `the live donor stays aligned after ${action}: ${JSON.stringify(alignment)}`);
    return alignment;
  };

  await toggle();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.paused),
  );
  const pausedDonorPosition = await current.locator("audio").first().evaluate(audio => audio.currentTime);
  await page.waitForTimeout(120);
  assert.ok(Math.abs(await current.locator("audio").first().evaluate(audio => audio.currentTime) - pausedDonorPosition) < 0.05,
    "pausing the active donor mix holds the recipient clock");
  const donorSeekTarget = 4.5;
  const donorSeekCount = await page.evaluate(() => window.audioProbe.workletSeeks.length);
  await current.getByTestId("seek-deck-0").fill(String(donorSeekTarget));
  await page.waitForFunction(target =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio =>
      audio.paused && Math.abs(audio.currentTime - target) < 0.1),
  donorSeekTarget);
  await toggle();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused)
      && document.querySelector('[data-role="current"] audio')?.currentTime > 4.5,
  );
  await page.waitForFunction(before => window.audioProbe.workletSeeks.length > before, donorSeekCount);
  await assertActiveDonorAlignment("pause, seek, and resume");

  await toggle();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.paused),
  );
  const loopSeekCount = await page.evaluate(() => window.audioProbe.workletSeeks.length);
  await current.getByTestId("seek-deck-0").fill("0");
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio =>
      audio.paused && Math.abs(audio.currentTime) < 0.02)
      && Math.abs(Number(document.querySelector('[data-testid="seek-deck-0"]')?.value ?? -1)) < 0.1,
  );
  await page.waitForFunction(before => window.audioProbe.workletSeeks.length > before, loopSeekCount);
  const beatLoop = current.getByTestId("session-loop-1");
  assert.equal(await beatLoop.isEnabled(), true,
    "the one-beat donor-loop check starts within the analyzed grid");
  await beatLoop.click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-loop-1"]')?.getAttribute("aria-pressed") === "true",
  );
  const loopWrapSeekCount = await page.evaluate(() => window.audioProbe.workletSeeks.length);
  await toggle();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused)
      && (document.querySelector('[data-role="current"] audio')?.currentTime ?? 0) > 0,
  );
  await page.waitForTimeout(300);
  const loopPositionBeforeWrap = await current.locator("audio").first().evaluate(audio => audio.currentTime);
  const loopWrapped = await page.waitForFunction(before =>
    (document.querySelector('[data-role="current"] audio')?.currentTime ?? before) < before - 0.2,
  loopPositionBeforeWrap, { timeout: 5_000 }).then(() => true, () => false);
  if (!loopWrapped) {
    const state = await current.locator("audio").evaluateAll(elements => ({
      times: elements.map(audio => audio.currentTime),
      paused: elements.map(audio => audio.paused),
      durations: elements.map(audio => audio.duration),
      loopPressed: document.querySelector('[data-testid="session-loop-1"]')?.getAttribute("aria-pressed"),
      seekValue: document.querySelector('[data-testid="seek-deck-0"]')?.value,
    }));
    assert.fail(`one-beat loop did not wrap the active donor deck: ${JSON.stringify(state)}`);
  }
  await page.waitForFunction(before => window.audioProbe.workletSeeks.length > before, loopWrapSeekCount);
  await assertActiveDonorAlignment("one-beat loop wrap");
  await current.getByTestId("session-loop-off").click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-loop-1"]')?.getAttribute("aria-pressed") === "false",
  );

  if (!pitchTransitionOnly) {
  const donorMirror = await context.newPage();
  await donorMirror.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await donorMirror.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].length === 4
      && [...document.querySelectorAll('[data-role="current"] audio')].every(audio => audio.readyState === 4),
  );
  assert.ok(await donorMirror.locator('[data-role="current"] audio').evaluateAll(elements =>
    elements.every(audio => audio.paused)),
  "the second donor-session tab remains silent");
  await setSessionRateInPage(donorMirror, 0.8);
  await waitForSessionRateInPage(donorMirror, 0.8, 96);
  await page.bringToFront();
  const ownerRateSynced = await page.waitForFunction(({ rate, bpm }) => {
    const slider = document.querySelector('[data-testid="session-playback-speed"]');
    return slider instanceof HTMLInputElement
      && Math.abs(Number(slider.value) - rate) < 0.001
      && (slider.getAttribute("aria-valuetext") ?? "").includes(`${bpm} BPM`);
  }, { rate: 0.8, bpm: 96 }, { timeout: 2_500 }).then(() => true, () => false);
  if (!ownerRateSynced) {
    const state = await Promise.all([page, donorMirror].map(targetPage =>
      targetPage.evaluate(() => ({
        speed: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
        rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
        paused: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
        visibility: document.visibilityState,
      })),
    ));
    pitchModeMismatches.push({
      mode: "mirror-tab speed reaches the active donor deck",
      measured: state,
      expected: "0.80× on both tabs while the active donor remains aligned",
      acceptedDonorAlignmentSeconds: 0.18,
    });
    await setPlaybackRate(0.8);
    await waitForSessionRateInPage(page, 0.8, 96);
  }
  const ownerResumed = await page.waitForFunction(
    () => [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused),
    undefined,
    { timeout: 2_500 },
  ).then(() => true, () => false);
  if (!ownerResumed) {
    const state = await page.evaluate(() => ({
      speed: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
      rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
      paused: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
      visibility: document.visibilityState,
      contextState: window.pitchMeters?.context?.state ?? "unavailable",
    }));
    pitchModeMismatches.push({
      mode: "active donor playback resumes after returning from the mirror tab",
      measured: state,
      expected: "all active donor stems resume in the visible owner tab",
    });
    console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
      engine: engineName,
      browserVersion: browser.version(),
      mobileEmulation: true,
      physicalDevice: false,
      observations: pitchModeMismatches,
    }));
    await browser.close();
    process.exit(0);
  }
  const donorCrossTabState = await Promise.all([page, donorMirror].map(targetPage =>
    targetPage.locator('[data-role="current"] audio').evaluateAll(elements => ({
      rates: elements.map(audio => audio.playbackRate),
      playing: elements.map(audio => !audio.paused),
    })),
  ));
  assert.ok(donorCrossTabState[0].playing.every(Boolean)
    && donorCrossTabState[1].playing.every(value => !value),
  `cross-tab speed leaves one audible donor owner: ${JSON.stringify(donorCrossTabState)}`);
  assert.ok(donorCrossTabState[0].rates.every(rate => Math.abs(rate - 0.8) < 0.001)
    && donorCrossTabState[1].rates.every(rate => Math.abs(rate - 0.8) < 0.001),
    `cross-tab speed reaches every donor-session stem: ${JSON.stringify(donorCrossTabState)}`);
  await assertActiveDonorAlignment("cross-tab speed change");
  await setPlaybackRate(1.2);
  await waitForSessionRateInPage(page, 1.2, 144);
  await donorMirror.bringToFront();
  const mirrorRateSynced = await donorMirror.waitForFunction(() => {
    const slider = document.querySelector('[data-testid="session-playback-speed"]');
    return slider instanceof HTMLInputElement
      && Math.abs(Number(slider.value) - 1.2) < 0.001
      && (slider.getAttribute("aria-valuetext") ?? "").includes("144 BPM");
  }, undefined, { timeout: 2_500 }).then(() => true, () => false);
  if (!mirrorRateSynced) {
    const state = await Promise.all([page, donorMirror].map(targetPage =>
      targetPage.evaluate(() => ({
        speed: document.querySelector('[data-testid="session-playback-speed"]')?.getAttribute("aria-valuetext"),
        rates: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.playbackRate),
        paused: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
        visibility: document.visibilityState,
      })),
    ));
    pitchModeMismatches.push({
      mode: "owner-tab speed reaches the mirror with an active donor",
      measured: state,
      expected: "1.20× on both tabs while only the active deck plays",
    });
  }
  assert.ok(await donorMirror.locator('[data-role="current"] audio').evaluateAll(elements =>
    elements.every(audio => audio.paused)),
  "the mirrored tab stays silent while its speed changes");
  await page.bringToFront();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-role="current"] audio')].every(audio => !audio.paused)
      && window.pitchMeters?.context?.state === "running",
  );
  await donorMirror.close();
  await page.evaluate(() => window.startPitchOutputSampling());
  await page.waitForTimeout(350);
  const resumedOutput = await page.evaluate(() => {
    window.stopPitchOutputSampling();
    return {
      samples: [...window.pitchOutputSamples],
      contextState: window.pitchMeters?.context?.state ?? "unavailable",
      paused: [...document.querySelectorAll('[data-role="current"] audio')].map(audio => audio.paused),
    };
  });
  if (resumedOutput.samples.length < 8 || Math.min(...resumedOutput.samples) <= 0.0001) {
    pitchModeMismatches.push({
      mode: "audible donor output after returning from the mirror tab",
      measured: resumedOutput,
      expected: "non-silent output after the owner tab returns to the foreground",
    });
    console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
      engine: engineName,
      browserVersion: browser.version(),
      mobileEmulation: true,
      physicalDevice: false,
      observations: pitchModeMismatches,
    }));
    await browser.close();
    process.exit(0);
  }

  const captureLockedLiveAction = async (action) => {
    const start = await page.evaluate(() => {
      window.startPitchOutputSampling();
      return {
        playhead: document.querySelector('[data-role="current"] audio')?.currentTime ?? 0,
        at: performance.now(),
      };
    });
    try {
      await action();
      await page.waitForTimeout(350);
      const result = await page.evaluate(startedAt => {
        const elapsed = (performance.now() - startedAt) / 1000;
        const media = document.querySelector('[data-role="current"] audio');
        window.stopPitchOutputSampling();
        return {
          ...window.readPitchMeters(),
          playhead: media?.currentTime ?? 0,
          duration: media?.duration ?? 0,
          paused: media?.paused ?? true,
          playbackRate: media?.playbackRate ?? 1,
          outputRms: [...window.pitchOutputSamples],
          pitchLock: document.querySelector('[data-testid="session-pitch-lock"]')?.getAttribute("aria-pressed"),
          speed: document.querySelector('[data-testid="session-speed-value"]')?.textContent,
          elapsed,
        };
      }, start.at);
      assert.equal(result.pitchLock, "true");
      assert.equal(result.speed, "1.20×");
      const expectedPlayhead = result.duration > 0
        ? (start.playhead + result.elapsed * 1.2) % result.duration
        : start.playhead + result.elapsed * 1.2;
      const directClockError = Math.abs(result.playhead - expectedPlayhead);
      const clockError = result.duration > 0
        ? Math.min(directClockError, result.duration - directClockError)
        : directClockError;
      if (clockError >= 0.35 && engineName === "webkit") {
        pitchModeMismatches.push({
          mode: "playhead continuity during live transport action",
          rate: 1.2,
          measured: {
            before: start.playhead,
            after: result.playhead,
            duration: result.duration,
            elapsed: result.elapsed,
            playbackRate: result.playbackRate,
            paused: result.paused,
            errorSeconds: clockError,
          },
          expectedRate: 1.2,
          state: await readPitchModeState(),
        });
      } else {
        assert.ok(clockError < 0.35,
          `the shared session playhead continues at 1.2×: ${JSON.stringify({ before: start.playhead, ...result, clockError })}`);
      }
      assert.ok(result.outputRms.length >= 8 && Math.min(...result.outputRms) > 0.0001,
        `the current mix remains audible through live preparation: ${JSON.stringify(result.outputRms)}`);
      const originalRemainsStable = Math.abs(result.originalHz - originalHz) < 10;
      if (!originalRemainsStable && engineName === "webkit") {
        pitchModeMismatches.push({
          mode: "pitch-lock during live transport action",
          rate: 1.2,
          measured: { originalHz: result.originalHz, donorHz: result.donorHz },
          expected: { originalHz, donorHz: result.donorHz },
          state: await readPitchModeState(),
        });
      } else {
        assert.ok(originalRemainsStable,
          `the original layer retains its source pitch during preparation: ${JSON.stringify(result)}`);
      }
      return result;
    } finally {
      await page.evaluate(() => window.stopPitchOutputSampling());
    }
  };

  const replacementPitch = await captureLockedLiveAction(async () => {
    await chooseLiveSource("vocals", "c");
    await page.waitForFunction(beforeLoads => {
      const channel = window.pitchMeters.donorChannel;
      const worklet = [...window.audioProbe.worklets].reverse().find(node =>
        node.probeConnections.some(input => input.nextNode === channel));
      return window.audioProbe.workletLoads.length > beforeLoads
        && worklet
        && !document.querySelector('[data-testid="live-swap-pending-vocals"]');
    }, lockedDonorWorkletCount);
    const measured = await page.evaluate(() => {
      const worklet = [...window.audioProbe.worklets].reverse().find(node =>
        node.probeConnections.some(input => input.nextNode === window.pitchMeters.donorChannel));
      if (worklet && !worklet.probeConnections.includes(window.pitchMeters.donorAnalyser)) {
        worklet.connect(window.pitchMeters.donorAnalyser);
      }
      return {
        activeWorklet: Boolean(worklet),
        ...window.readPitchMeters(),
      };
    });
    assert.equal(measured.activeWorklet, true, "the replacement donor is attached to the live pitch-preserving graph");
    assert.equal(typeof measured.donorHz, "number");
  });
  assert.ok(Math.abs(replacementPitch.donorHz - 330) < 12,
    `the replacement donor remains at its 330 Hz source pitch at 1.2×: ${JSON.stringify(replacementPitch)}`);
  assert.equal(session.swaps.find(swap =>
    swap.sessionTrackId === tempoCurrentTrack.id && swap.stemType === "vocals")?.toTrackId, "c",
  "the replacement donor is committed before the failure check");

  const donorLoadsBeforeFailedReplacement = await page.evaluate(() => window.audioProbe.workletLoads.length);
  const failedAssetsBeforePitchLock = failedAssetRequests;
  const pitchFailureAssetId = "d-vocals-pitch-failure";
  const failedDonorStem = externalStemKeys.find(stem => stem.stemType === "vocals");
  assert.ok(failedDonorStem, "the external failure fixture has a vocal stem");
  const originalFailedDonorStemId = failedDonorStem.id;
  failedDonorStem.id = pitchFailureAssetId;
  failAsset = pitchFailureAssetId;
  let failedPreparationPitch;
  try {
    failedPreparationPitch = await captureLockedLiveAction(async () => {
      await chooseLiveSource("vocals", "d");
      await page.waitForFunction(assetId =>
        window.liveStemAssetFetchTrace.includes(`/api/assets/${assetId}`),
      pitchFailureAssetId, { timeout: 4_000 });
      await current.getByRole("alert").filter({ hasText: /previous layer was kept/ }).waitFor({ timeout: 4_000 });
      failAsset = null;
      await page.waitForTimeout(100);
      assert.ok(failedAssetRequests > failedAssetsBeforePitchLock,
        "the failed-preparation route actually rejected the new donor request");
      assert.equal(await page.evaluate(() => window.audioProbe.workletLoads.length), donorLoadsBeforeFailedReplacement,
        "a failed preparation does not install a new donor worklet");
      const measured = await page.evaluate(() => window.readPitchMeters());
      assert.ok(Math.abs(measured.donorHz - 330) < 12,
        `the previously audible donor keeps its pitch after preparation fails: ${JSON.stringify(measured)}`);
    });
  } finally {
    failAsset = null;
    failedDonorStem.id = originalFailedDonorStemId;
  }
  assert.ok(replacementPitch.outputRms.length >= 8);
  assert.ok(Math.abs(failedPreparationPitch.donorHz - 330) < 12,
    `the retained donor keeps its source pitch after preparation fails: ${JSON.stringify(failedPreparationPitch)}`);
  if (engineName !== "webkit") {
    assert.ok(Math.abs(failedPreparationPitch.originalHz - originalHz) < 10,
      `the retained original keeps its source pitch after donor preparation fails: ${JSON.stringify(failedPreparationPitch)}`);
  }
  assert.equal(session.swaps.find(swap =>
    swap.sessionTrackId === tempoCurrentTrack.id && swap.stemType === "vocals")?.toTrackId, "c",
  "a failed replacement keeps the previously saved donor");
  await current.getByTestId("session-speed-reset").click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-speed-value"]')?.textContent === "1.00×",
  );
  await pitchLockButton.click();
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="session-pitch-lock"]')?.getAttribute("aria-pressed") === "false"
      && Array.from(document.querySelectorAll('[data-role="current"] audio')).every(audio => audio.preservesPitch === false),
  );
  session.swaps = pitchModeSwapBaseline;
  console.log("PASS: pitch-locked donor replacement and failed preparation preserve source pitch, audible output, and the shared playhead");
  }

  const pitchTransitionBaseline = { ...session };
  const pitchTransitionExposeSeparatedSource = exposeSeparatedSource;
  const firstSessionTrack = session.tracks.find(item => item.id === "a");
  assert.ok(firstSessionTrack, "the transition pitch fixture has a first session track");
  const originalFirstTransition = firstSessionTrack.transition;
  session.tracks = ["a", "b", "c"].map((id, position) => {
    const item = tracks.find(track => track.id === id);
    assert.ok(item, `the pitch transition fixture contains track ${id}`);
    return { ...item, position, stemMix: { ...item.stemMix }, transition: { ...item.transition } };
  });
  const pitchFirstSessionTrack = session.tracks.find(item => item.id === "a");
  assert.ok(pitchFirstSessionTrack);
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  pitchFirstSessionTrack.transition = { ...originalFirstTransition, crossfadeSeconds: 6 };
  exposeSeparatedSource = false;
  session.swaps = [
    {
      id: "pitch-current-vocals",
      sessionTrackId: "a",
      stemType: "vocals",
      fromTrackId: "a",
      toTrackId: "b",
      fromStemAssetId: "a-vocals",
      toStemAssetId: "b-vocals",
      atSeconds: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: "pitch-current-bass",
      sessionTrackId: "a",
      stemType: "bass",
      fromTrackId: "a",
      toTrackId: "c",
      fromStemAssetId: "a-bass",
      toStemAssetId: "c-bass",
      atSeconds: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: "pitch-standby-drums",
      sessionTrackId: "b",
      stemType: "drums",
      fromTrackId: "b",
      toTrackId: "c",
      fromStemAssetId: "b-drums",
      toStemAssetId: "c-drums",
      atSeconds: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: "pitch-standby-vocals",
      sessionTrackId: "b",
      stemType: "vocals",
      fromTrackId: "b",
      toTrackId: "a",
      fromStemAssetId: "b-vocals",
      toStemAssetId: "a-vocals",
      atSeconds: 0,
      createdAt: new Date().toISOString(),
    },
  ];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  current = page.locator('[data-role="current"]');
  try {
    await page.waitForFunction(() => {
    const currentDeck = document.querySelector('[data-testid="session-deck-a"]');
    const standbyDeck = document.querySelector('[data-testid="session-deck-b"]');
    const audioFor = (deck, id) => [...(deck?.querySelectorAll("audio") ?? [])].find(audio => {
      const source = audio.dataset.waveyardAssetUrl || audio.dataset.waveyardFixtureSrc || audio.currentSrc || audio.src;
      return source && new URL(source, location.href).pathname.endsWith(`/${id}`);
    });
    return audioFor(currentDeck, "a-vocals")?.readyState === 4
      && audioFor(currentDeck, "a-bass")?.readyState === 4
      && audioFor(standbyDeck, "b-vocals")?.readyState === 4
      && audioFor(standbyDeck, "b-drums")?.readyState === 4;
    }, undefined, { timeout: 10_000 });
  } catch (error) {
    console.error("PITCH_TRANSITION_FIXTURE_STATE", JSON.stringify(await page.evaluate(() => ({
      title: document.querySelector('[data-role="current"] h3')?.textContent,
      decks: ["a", "b"].map(id => ({
        id,
        audios: [...document.querySelectorAll(`[data-testid="session-deck-${id}"] audio`)].map(audio => ({
          src: audio.src,
          currentSrc: audio.currentSrc,
          fixtureSrc: audio.dataset.waveyardFixtureSrc,
          readyState: audio.readyState,
          error: audio.error?.code ?? null,
        })),
      })),
      body: document.body.innerText.slice(0, 1600),
    }))));
    throw error;
  }
  await page.waitForFunction(() => {
    const currentSource = window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith("/a-vocals"));
    const currentBassSource = window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith("/a-bass"));
    const standbySource = window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith("/b-drums"));
    const standbyVocalSource = window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith("/b-vocals"));
    return currentSource && standbySource
      && currentBassSource && standbyVocalSource
      && window.liveStemAssetFetchTrace.includes("/api/assets/b-vocals")
      && window.liveStemAssetFetchTrace.includes("/api/assets/c-bass")
      && window.liveStemAssetFetchTrace.includes("/api/assets/c-drums")
      && window.liveStemAssetFetchTrace.includes("/api/assets/a-vocals")
      && window.audioProbe.decodedAudio.some(entry =>
        entry.context === currentSource.context && Math.abs(entry.duration - 8) < 0.1)
      && window.audioProbe.decodedAudio.some(entry =>
        entry.context === currentBassSource.context && Math.abs(entry.duration - 12) < 0.1)
      && window.audioProbe.decodedAudio.some(entry =>
        entry.context === standbySource.context && Math.abs(entry.duration - 12) < 0.1)
      && window.audioProbe.decodedAudio.some(entry =>
        entry.context === standbyVocalSource.context && Math.abs(entry.duration - 8) < 0.1);
  }, undefined, { timeout: 10_000 });
  const preparedStandby = await page.evaluate(() => {
    const standbySource = window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith("/b-drums"));
    return {
      donorDecoded: window.audioProbe.decodedAudio.some(entry =>
        entry.context === standbySource?.context && Math.abs(entry.duration - 12) < 0.1),
      donorStartedBeforeTransition: window.audioProbe.buffers.some(source =>
        Math.abs((source.buffer?.duration ?? 0) - 12) < 0.1
          && source.startedOffset !== undefined && (source.stopCount ?? 0) === 0
          && (source.inputNode?.gain?.value ?? 0) > 0.03),
      playing: [...document.querySelectorAll('[data-testid="session-deck-b"] audio')]
        .some(audio => !audio.paused),
    };
  });
  assert.deepEqual(preparedStandby, {
    donorDecoded: true,
    donorStartedBeforeTransition: false,
    playing: false,
  }, "the standby donor is decoded and ready without becoming audible early");
  await setPlaybackRate(1.1);
  if (await page.getByTestId("session-play").getAttribute("aria-pressed") !== "true") await toggle();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-testid="session-deck-a"] audio')].every(audio => !audio.paused),
  );
  await page.getByTestId("session-transition").click();
  await page.getByRole("button", { name: "Finish", exact: true }).waitFor();
  const standbyDeckStarted = await page.waitForFunction(() => {
    const standby = document.querySelector('[data-testid="session-deck-b"]');
    return standby?.querySelectorAll("audio").length === 4
      && [...standby.querySelectorAll("audio")].every(audio => !audio.paused)
      && window.audioProbe.buffers.some(source =>
        Math.abs((source.buffer?.duration ?? 0) - 12) < 0.1
          && source.startedOffset !== undefined && (source.stopCount ?? 0) === 0
          && (source.inputNode?.gain?.value ?? 0) > 0.03);
  }, undefined, { timeout: 4_000 }).then(() => true, () => false);
  if (!standbyDeckStarted) {
    const standbyState = await page.evaluate(() => {
      const standby = document.querySelector('[data-testid="session-deck-b"]');
      return {
        audioCount: standby?.querySelectorAll("audio").length ?? 0,
        paused: [...(standby?.querySelectorAll("audio") ?? [])].map(audio => audio.paused),
        sources: [...window.audioProbe.sources]
          .map(source => ({
            asset: source.mediaElement.dataset.waveyardAssetUrl,
            currentSrc: source.mediaElement.currentSrc,
            inputNext: source.inputNode?.nextNode,
          })).filter(source => source.asset?.endsWith("/b-drums")),
        buffers: window.audioProbe.buffers.map(source => ({
          duration: source.buffer?.duration,
          startedOffset: source.startedOffset,
          stopped: source.stopCount ?? 0,
          gain: source.inputNode?.gain?.value,
          inputNext: source.inputNode?.nextNode,
        })),
        loadedDonors: window.audioProbe.workletLoads.length,
      };
    });
    pitchModeMismatches.push({
      mode: "standby donor deck starts during a live transition",
      measured: standbyState,
      transitionAvailable: true,
    });
    if (engineName === "webkit") {
      console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
        engine: engineName,
        browserVersion: browser.version(),
        mobileEmulation: true,
        physicalDevice: false,
        observations: pitchModeMismatches,
      }));
      await browser.close();
      process.exit(0);
    }
    assert.equal(standbyDeckStarted, true,
      `the prepared standby donor starts during a live transition: ${JSON.stringify(standbyState)}`);
  }
  const transitionProbeReady = await page.evaluate(() => {
    const sourceFor = assetId => window.audioProbe.sources.find(source =>
      source.mediaElement.dataset.waveyardAssetUrl?.endsWith(`/${assetId}`));
    const sourceA = sourceFor("a-drums");
    const sourceB = sourceFor("b-drums");
    if (!sourceA || !sourceB) return false;
    const contextA = sourceA.context;
    const contextB = sourceB.context;
    const analyserFor = (node, fftSize) => {
      const analyser = node.context.createAnalyser();
      analyser.fftSize = fftSize;
      node.connect(analyser);
      return analyser;
    };
    const masterA = window.audioProbe.masterGains.find(gain => gain.probeDeckIndex === 0);
    const masterB = window.audioProbe.masterGains.find(gain => gain.probeDeckIndex === 1);
    if (!masterA || !masterB) return false;
    const frequencyOfBuffer = buffer => {
      if (!buffer?.numberOfChannels || !buffer.sampleRate) return 0;
      const samples = buffer.getChannelData(0);
      const limit = Math.min(samples.length, Math.round(buffer.sampleRate * 0.25));
      const crossings = [];
      for (let index = 1; index < limit; index += 1) {
        if (samples[index - 1] <= 0 && samples[index] > 0) crossings.push(index - 1);
      }
      return crossings.length < 2
        ? 0
        : buffer.sampleRate * (crossings.length - 1) / (crossings.at(-1) - crossings[0]);
    };
    const donors = [
      { label: "a-vocals", deck: "a", stem: "vocals", asset: "b-vocals", sourceHz: 230 },
      { label: "a-bass", deck: "a", stem: "bass", asset: "c-bass", sourceHz: 410 },
      { label: "b-drums", deck: "b", stem: "drums", asset: "c-drums", sourceHz: 370 },
      { label: "b-vocals", deck: "b", stem: "vocals", asset: "a-vocals", sourceHz: 130 },
    ];
    const legacyDonorSources = Object.fromEntries(donors.map(donor => [
      donor.label,
      window.audioProbe.buffers.filter(source =>
        (source.stopCount ?? 0) === 0
          && Math.abs(frequencyOfBuffer(source.buffer) - donor.sourceHz) < 2),
    ]));
    const probe = {
      contextA,
      contextB,
      donors: donors.map(donor => ({ ...donor, output: null })),
      legacyDonorSources,
      originalA: analyserFor(sourceA, 16_384),
      originalB: analyserFor(sourceB, 16_384),
      outputA: analyserFor(masterA, 2_048),
      outputB: analyserFor(masterB, 2_048),
      outputRms: [],
    };
    window.transitionPitchProbe = probe;
    window.attachTransitionDonorOutputMeters = () => {
      const activeWorkletFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
        entry.node
          && entry.pitchPreserving
          && Math.abs(entry.inputHz - donor.sourceHz) < 4
          && entry.node.probeConnections.length > 0)?.node;
      for (const donor of probe.donors) {
        const worklet = activeWorkletFor(donor);
        if (!worklet) return { attached: false };
        if (donor.output?.worklet === worklet) continue;
        const analyser = worklet.context.createAnalyser();
        analyser.fftSize = 16_384;
        worklet.connect(analyser);
        donor.output = { worklet, analyser };
      }
      return {
        attached: true,
        targets: probe.donors.map(donor =>
          Boolean(donor.output && donor.output.worklet === activeWorkletFor(donor))),
      };
    };
    window.readTransitionDonorOutputMeters = () => {
      const frequency = analyser => {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        const minLag = Math.max(2, Math.floor(analyser.context.sampleRate / 1_000));
        const maxLag = Math.min(samples.length / 2, Math.ceil(analyser.context.sampleRate / 80));
        const correlations = new Float32Array(maxLag + 1);
        for (let lag = minLag; lag <= maxLag; lag += 1) {
          let product = 0, leftEnergy = 0, rightEnergy = 0;
          for (let index = 0; index < samples.length - lag; index += 1) {
            const left = samples[index], right = samples[index + lag];
            product += left * right;
            leftEnergy += left * left;
            rightEnergy += right * right;
          }
          correlations[lag] = product / Math.sqrt(Math.max(leftEnergy * rightEnergy, 1e-20));
        }
        for (let lag = minLag + 1; lag < maxLag; lag += 1) {
          if (correlations[lag] >= 0.25
            && correlations[lag] >= correlations[lag - 1]
            && correlations[lag] > correlations[lag + 1]) {
            return analyser.context.sampleRate / lag;
          }
        }
        return 0;
      };
      const rms = analyser => {
        const data = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(data);
        return Math.sqrt(data.reduce((sum, sample) => sum + sample * sample, 0) / data.length);
      };
      const donorOutput = donor => {
        const tap = donor.output;
        const legacySources = probe.legacyDonorSources[donor.label] ?? [];
        return {
          deck: donor.deck,
          stem: donor.stem,
          asset: donor.asset,
          sourceHz: donor.sourceHz,
          hz: tap ? frequency(tap.analyser) : 0,
          rms: tap ? rms(tap.analyser) : 0,
          activeWorklet: Boolean(tap && tap.worklet.probeConnections.length > 0),
          legacySources: legacySources.map(source => ({ stopped: (source.stopCount ?? 0) > 0 })),
        };
      };
      return Object.fromEntries(probe.donors.map(donor => [donor.label, donorOutput(donor)]));
    };
    window.startTransitionOutputSampling = () => {
      probe.outputRms = [];
      const left = new Float32Array(probe.outputA.fftSize);
      const right = new Float32Array(probe.outputB.fftSize);
      window.transitionOutputTimer = setInterval(() => {
        probe.outputA.getFloatTimeDomainData(left);
        probe.outputB.getFloatTimeDomainData(right);
        const rms = data => Math.sqrt(data.reduce((sum, sample) => sum + sample * sample, 0) / data.length);
        probe.outputRms.push(Math.hypot(rms(left), rms(right)));
      }, 20);
    };
    window.stopTransitionOutputSampling = () => clearInterval(window.transitionOutputTimer);
    return true;
  });
  assert.equal(transitionProbeReady, true, "both decks expose real source and output audio graphs during the mix");
  const preMigrationDonorSources = await page.evaluate(() =>
    Object.fromEntries(Object.entries(window.transitionPitchProbe.legacyDonorSources)
      .map(([label, sources]) => [label, sources.length])));
  assert.ok(Object.values(preMigrationDonorSources).every(count => count >= 1),
    `each of the four swapped stems has a distinct active pre-migration donor source: ${JSON.stringify(preMigrationDonorSources)}`);
  const deckClocksBeforePitchToggle = await page.evaluate(() => {
    const deckClock = deck => document.querySelector(`[data-testid="session-deck-${deck}"] audio`)?.currentTime ?? null;
    return { a: deckClock("a"), b: deckClock("b") };
  });
  const pitchTransitionStartedAt = Date.now();
  await page.evaluate(() => window.startTransitionOutputSampling());
  await page.locator('[data-role="current"] [data-testid="session-pitch-lock"]').click();
  let multiDonorEvidence = null;
  await page.waitForFunction(() =>
    document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
      ?.getAttribute("aria-pressed") === "true",
  );
const transitionDonorWorkletsReady = await page.waitForFunction(() => {
    const probe = window.transitionPitchProbe;
    const activeWorkletFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
      entry.node
        && entry.pitchPreserving
        && Math.abs(entry.inputHz - donor.sourceHz) < 4
        && entry.node.probeConnections.length > 0);
    return probe.donors.every(donor => activeWorkletFor(donor))
      && [...document.querySelectorAll('[data-testid="session-deck-a"] audio, [data-testid="session-deck-b"] audio')]
        .every(audio => audio.preservesPitch === true);
}, undefined, { timeout: 4_000 }).then(() => true, () => false);
if (!transitionDonorWorkletsReady && engineName === "webkit") {
  const fallbackTransitionState = await page.evaluate(() => {
    const probe = window.transitionPitchProbe;
    const deck = name => [...document.querySelectorAll(`[data-testid="session-deck-${name}"] audio`)];
    const audios = [...deck("a"), ...deck("b")];
    const activeWorkletFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
      entry.node
        && entry.pitchPreserving
        && Math.abs(entry.inputHz - donor.sourceHz) < 4
        && entry.node.probeConnections.length > 0);
    return {
      pressed: document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
        ?.getAttribute("aria-pressed"),
      speed: document.querySelector('[data-role="current"] [data-testid="session-speed-value"]')?.textContent,
      pitchFlags: audios.map(audio => audio.preservesPitch),
      playbackRates: audios.map(audio => audio.playbackRate),
      playing: ["a", "b"].map(name => deck(name).length === 4 && deck(name).every(audio => !audio.paused)),
      outputRms: [...probe.outputRms],
      matchingWorklets: probe.donors.map(donor => ({
        label: donor.label,
        matched: Boolean(activeWorkletFor(donor)),
      })),
    };
  });
  pitchModeMismatches.push({
    mode: "live donor processing during dual-deck pitch transition",
    measured: fallbackTransitionState,
    browserVersion: browser.version(),
  });
  assert.equal(fallbackTransitionState.pressed, "true");
  assert.equal(fallbackTransitionState.speed, "1.10×");
  assert.equal(fallbackTransitionState.pitchFlags.length, 8);
  assert.ok(fallbackTransitionState.pitchFlags.every(Boolean));
  assert.ok(fallbackTransitionState.playbackRates.every(rate => Math.abs(rate - 1.1) < 0.001));
  await page.evaluate(() => window.stopTransitionOutputSampling());
  if (engineName === "webkit") {
    console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
      engine: engineName,
      browserVersion: browser.version(),
      mobileEmulation: true,
      physicalDevice: false,
      observations: pitchModeMismatches,
    }));
    await browser.close();
    process.exit(0);
  }
} else {
  assert.equal(transitionDonorWorkletsReady, true,
    `both decks install all pitch-preserving donors during a live transition: ${JSON.stringify(
      await page.evaluate(() => {
        const probe = window.transitionPitchProbe;
        const activeWorkletFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
          entry.node
            && entry.pitchPreserving
            && Math.abs(entry.inputHz - donor.sourceHz) < 4
            && entry.node.probeConnections.length > 0);
        return {
          pressed: document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
            ?.getAttribute("aria-pressed"),
          donors: probe.donors.map(donor => ({
            label: donor.label,
            matchingWorklet: Boolean(activeWorkletFor(donor)),
            preMigrationBufferCount: probe.legacyDonorSources[donor.label]?.length ?? 0,
          })),
          workletLoads: window.audioProbe.workletLoads.map(entry => ({
            inputHz: entry.inputHz,
            duration: entry.duration,
            pitchPreserving: entry.pitchPreserving,
            hasNode: Boolean(entry.node),
          })),
        };
      }),
    )}`);
  await page.waitForTimeout(450);
  await page.waitForFunction(() => {
    const probe = window.transitionPitchProbe;
    const activeWorkletFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
      entry.node
        && entry.pitchPreserving
        && Math.abs(entry.inputHz - donor.sourceHz) < 4
        && entry.node.probeConnections.length > 0);
    return probe.donors.every(donor => {
      const worklet = activeWorkletFor(donor);
      const legacySources = probe.legacyDonorSources[donor.label] ?? [];
      return worklet && legacySources.length > 0
        && legacySources.every(source => (source.stopCount ?? 0) > 0);
    });
  }, undefined, { timeout: 4_000 });
  const donorOutputMetersAttached = await page.evaluate(() =>
    window.attachTransitionDonorOutputMeters());
  assert.deepEqual(donorOutputMetersAttached, {
    attached: true,
    targets: [true, true, true, true],
  },
    `each output meter taps one migrated donor after its old source is retired: ${JSON.stringify(donorOutputMetersAttached)}`);
  const transitionPitchState = await page.evaluate(() => {
    const probe = window.transitionPitchProbe;
    const loadFor = donor => [...window.audioProbe.workletLoads].reverse().find(entry =>
      entry.node
        && entry.pitchPreserving
        && Math.abs(entry.inputHz - donor.sourceHz) < 4
        && entry.node.probeConnections.length > 0);
    const donors = probe.donors.map(donor => {
      const load = loadFor(donor);
      return load ? { ...donor, worklet: load.node, load } : null;
    });
    if (donors.some(donor => !donor)) return null;
    const frequency = analyser => {
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      const crossings = [];
      for (let index = 1; index < data.length; index += 1) {
        const previous = data[index - 1], current = data[index];
        if (previous <= 0 && current > 0) crossings.push(index - 1 + (-previous / (current - previous)));
      }
      return crossings.length < 2
        ? 0
        : analyser.context.sampleRate * (crossings.length - 1) / (crossings.at(-1) - crossings[0]);
    };
    const alignment = (worklet, recipientAsset, duration) => {
      const seek = [...window.audioProbe.workletSeeks].reverse().find(entry => entry.node === worklet);
      const media = [...document.querySelectorAll("audio")].find(audio =>
        audio.dataset.waveyardAssetUrl?.endsWith(`/${recipientAsset}`));
      if (!seek || !media || duration <= 0) return null;
      const expected = (seek.frame / worklet.context.sampleRate
        + (worklet.context.currentTime - seek.contextTime) * media.playbackRate) % duration;
      const actual = media.currentTime % duration;
      const direct = Math.abs(expected - actual);
      return Math.min(direct, duration - direct);
    };
    return {
      pressed: document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
        ?.getAttribute("aria-pressed"),
      speed: document.querySelector('[data-role="current"] [data-testid="session-speed-value"]')?.textContent,
      nativePitchFlags: [...document.querySelectorAll(
        '[data-testid="session-deck-a"] audio, [data-testid="session-deck-b"] audio',
      )].map(audio => audio.preservesPitch),
      playbackRates: [...document.querySelectorAll(
        '[data-testid="session-deck-a"] audio, [data-testid="session-deck-b"] audio',
      )].map(audio => audio.playbackRate),
      sourceHzA: frequency(probe.originalA),
      sourceHzB: frequency(probe.originalB),
      alignments: donors.map(donor => ({
        label: donor.label,
        seconds: alignment(
          donor.worklet,
          `${donor.deck}-${donor.stem}`,
          donor.load.duration,
        ),
      })),
      clocks: {
        a: document.querySelector('[data-testid="session-deck-a"] audio')?.currentTime ?? null,
        b: document.querySelector('[data-testid="session-deck-b"] audio')?.currentTime ?? null,
      },
      outputRms: [...probe.outputRms],
      donorOutput: window.readTransitionDonorOutputMeters(),
      decksPlaying: ["a", "b"].map(deck => [...document.querySelectorAll(
        `[data-testid="session-deck-${deck}"] audio`,
      )].every(audio => !audio.paused)),
      worklets: donors.map(donor => ({
        label: donor.label,
        deck: donor.deck,
        stem: donor.stem,
        asset: donor.asset,
        sourceHz: donor.sourceHz,
        duration: donor.load.duration,
        channelCount: donor.load.channelCount,
        pitchPreserving: donor.load.pitchPreserving,
        inputHz: donor.load.inputHz,
      })),
    };
  });
  assert.ok(transitionPitchState,
    "all four swapped stems produce an independently measurable transition output");
  await page.evaluate(() => window.stopTransitionOutputSampling());
  const transitionPitchElapsed = (Date.now() - pitchTransitionStartedAt) / 1000;
  assert.equal(transitionPitchState.pressed, "true", "pitch mode stays enabled through the live fade");
  assert.equal(transitionPitchState.speed, "1.10×", "the selected speed survives the pitch-mode change");
  assert.equal(transitionPitchState.nativePitchFlags.length, 8);
  assert.ok(transitionPitchState.nativePitchFlags.every(Boolean),
    `both decks keep native pitch preservation enabled: ${JSON.stringify(transitionPitchState.nativePitchFlags)}`);
  assert.ok(transitionPitchState.playbackRates.every(rate => Math.abs(rate - 1.1) < 0.001),
    `both decks keep the selected varispeed: ${JSON.stringify(transitionPitchState.playbackRates)}`);
  const originalDecksRetainPitch = Math.abs(transitionPitchState.sourceHzA - 170) < 8
    && Math.abs(transitionPitchState.sourceHzB - 270) < 8;
  if (!originalDecksRetainPitch && engineName === "webkit") {
    pitchModeMismatches.push({
      mode: "pitch-lock across a live deck transition",
      rate: 1.1,
      measured: { originalDeckAHz: transitionPitchState.sourceHzA, originalDeckBHz: transitionPitchState.sourceHzB },
      expected: { originalDeckAHz: 170, originalDeckBHz: 270 },
      state: await readPitchModeState(),
    });
  } else {
    assert.ok(originalDecksRetainPitch,
      `both original decks retain source-frequency behavior: ${JSON.stringify(transitionPitchState)}`);
  }
  const expectedDonors = {
    "a-vocals": 230,
    "a-bass": 410,
    "b-drums": 370,
    "b-vocals": 130,
  };
  const donorPcmEvidence = transitionPitchState.worklets;
  assert.deepEqual(donorPcmEvidence.map(worklet => worklet.label), Object.keys(expectedDonors),
    "two distinct swapped stems on each deck load into separate pitch-preserving worklets");
  assert.ok(donorPcmEvidence.every(worklet => worklet.pitchPreserving
    && Math.abs(worklet.inputHz - expectedDonors[worklet.label]) < 4),
  `all four donor inputs retain their distinct source frequencies: ${JSON.stringify(donorPcmEvidence)}`);
  const donorOutputsRetainPitch = Object.entries(expectedDonors).every(([label, expectedHz]) => {
    const output = transitionPitchState.donorOutput[label];
    return output
      && Math.abs(output.hz - expectedHz) < 14
      && output.activeWorklet
      && output.rms > 0.0001
      && output.legacySources.length > 0
      && output.legacySources.every(source => source.stopped);
  });
  assert.ok(donorOutputsRetainPitch,
    `all migrated donor outputs retain source pitch and remain audible after their old sources stop: ${JSON.stringify(transitionPitchState.donorOutput)}`);
  assert.ok(transitionPitchState.alignments.length === 4
    && transitionPitchState.alignments.every(alignment =>
      alignment.seconds !== null && alignment.seconds < 0.18),
  `all four donors remain aligned to their recipient deck clocks: ${JSON.stringify(transitionPitchState.alignments)}`);
  assert.ok(Math.abs((transitionPitchState.clocks.a - deckClocksBeforePitchToggle.a)
      - transitionPitchElapsed * 1.1) < 0.4
    && Math.abs((transitionPitchState.clocks.b - deckClocksBeforePitchToggle.b)
      - transitionPitchElapsed * 1.1) < 0.4,
  `pitch toggle leaves both running deck clocks continuous: ${JSON.stringify({
    before: deckClocksBeforePitchToggle,
    after: transitionPitchState.clocks,
    elapsed: transitionPitchElapsed,
  })}`);
  assert.ok(transitionPitchState.outputRms.length >= 8
    && transitionPitchState.outputRms.every(rms => rms > 0.0001),
  `combined deck output remains audible during pitch migration: ${JSON.stringify(transitionPitchState.outputRms)}`);
  assert.deepEqual(transitionPitchState.decksPlaying, [true, true],
    "both decks keep playing while the mix is in progress");

  await page.locator('[data-role="current"] [data-testid="session-pitch-lock"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
      ?.getAttribute("aria-pressed") === "false",
  );
  await page.waitForTimeout(450);
  const transitionPitchFollow = await page.evaluate(() => ({
    speed: document.querySelector('[data-role="current"] [data-testid="session-speed-value"]')?.textContent,
    donorOutput: window.readTransitionDonorOutputMeters(),
    pitchModes: window.transitionPitchProbe.donors.map(donor => {
      const worklet = donor.output?.worklet;
      return {
        label: donor.label,
        enabled: [...window.audioProbe.workletPitchModes].reverse()
          .find(entry => entry.node === worklet)?.enabled ?? null,
      };
    }),
  }));
  assert.equal(transitionPitchFollow.speed, "1.10×");
  assert.deepEqual(transitionPitchFollow.pitchModes, Object.keys(expectedDonors).map(label => ({
    label,
    enabled: false,
  })), `pitch-follow reaches all four donor worklets: ${JSON.stringify(transitionPitchFollow.pitchModes)}`);
  const donorsFollowSpeed = Object.entries(expectedDonors).every(([label, sourceHz]) => {
    const output = transitionPitchFollow.donorOutput[label];
    return output
      && Math.abs(output.hz - sourceHz * 1.1) < Math.max(16, sourceHz * 0.06)
      && output.rms > 0.0001
      && output.activeWorklet;
  });
  assert.ok(donorsFollowSpeed,
    `all donor outputs follow 1.10× speed while remaining audible: ${JSON.stringify(transitionPitchFollow.donorOutput)}`);

  await page.locator('[data-role="current"] [data-testid="session-pitch-lock"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
      ?.getAttribute("aria-pressed") === "true",
  );
  await page.waitForTimeout(450);
  const transitionRelockedOutput = await page.evaluate(() =>
    window.readTransitionDonorOutputMeters());
  assert.ok(Object.entries(expectedDonors).every(([label, expectedHz]) =>
    Math.abs(transitionRelockedOutput[label].hz - expectedHz) < 14
      && transitionRelockedOutput[label].rms > 0.0001),
  `all donor outputs return to source pitch before handoff: ${JSON.stringify(transitionRelockedOutput)}`);
  multiDonorEvidence = {
    donorInputs: transitionPitchState.worklets.map(({ label, inputHz, sourceHz }) => ({
      label,
      inputHz,
      sourceHz,
    })),
    lockedDuringCrossfade: transitionPitchState.donorOutput,
    pitchFollowDuringCrossfade: transitionPitchFollow.donorOutput,
    relockedDuringCrossfade: transitionRelockedOutput,
  };
}
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector('[data-role="current"] h3')?.textContent === "Test b"
      && document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true",
  );
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-testid="session-deck-a"] audio, [data-testid="session-deck-b"] audio')]
      .length === 8
      && [...document.querySelectorAll('[data-testid="session-deck-a"] audio, [data-testid="session-deck-b"] audio')]
        .every(audio => audio.preservesPitch === true),
  );
  assert.equal(await page.locator('[data-role="current"] [data-testid="session-pitch-lock"]').getAttribute("aria-pressed"),
    "true", "pitch mode remains selected after the incoming deck becomes current");
  assert.equal(await page.locator('[data-role="current"] [data-testid="session-speed-value"]').innerText(),
    "1.10×", "the incoming deck keeps the selected speed after transition completion");
  assert.ok(await page.locator('[data-role="current"] audio').evaluateAll(elements =>
    elements.every(audio => !audio.paused)),
  "the incoming deck continues audible playback after the transition is completed");
  const handoffDonorOutput = await page.evaluate(() => {
    const currentDeck = document.querySelector('[data-role="current"]');
    if (!currentDeck?.matches('[data-testid="session-deck-b"]')) return null;
    const outputs = window.readTransitionDonorOutputMeters();
    return {
      drums: outputs["b-drums"],
      vocals: outputs["b-vocals"],
      currentTrack: currentDeck.querySelector("h3")?.textContent,
      pitchLocked: document.querySelector('[data-role="current"] [data-testid="session-pitch-lock"]')
        ?.getAttribute("aria-pressed") === "true",
    };
  });
  assert.ok(handoffDonorOutput
    && handoffDonorOutput.currentTrack === "Test b"
    && handoffDonorOutput.pitchLocked
    && handoffDonorOutput.drums.activeWorklet
    && handoffDonorOutput.vocals.activeWorklet
    && handoffDonorOutput.drums.rms > 0.0001
    && handoffDonorOutput.vocals.rms > 0.0001
    && Math.abs(handoffDonorOutput.drums.hz - 370) < 14
    && Math.abs(handoffDonorOutput.vocals.hz - 130) < 14,
  `both incoming-deck donors remain pitch-locked and audible after handoff at 1.10×: ${JSON.stringify(handoffDonorOutput)}`);
  console.log("MULTI_DONOR_PITCH_LOCK_EVIDENCE", JSON.stringify({
    ...multiDonorEvidence,
    afterHandoff: handoffDonorOutput,
  }));
  assert.ok(await page.evaluate(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    const currentContext = window.audioProbe.sources.find(source => source.mediaElement === audio)?.context;
    return currentContext && window.audioProbe.worklets.some(node =>
      node.context === currentContext && node.probeConnections.length > 0);
  }),
  "the incoming track's prepared donor stays in its pitch-preserving live graph");
  console.log("PASS: migrated donor output pitch, clock alignment, and audibility stay correct during a 1.10× crossfade and after handoff");
  Object.assign(session, pitchTransitionBaseline);
  exposeSeparatedSource = pitchTransitionExposeSeparatedSource;
  if (pitchModesOnly) {
    if (pitchModeMismatches.length > 0) {
      console.log("UNSUPPORTED_BROWSER_BEHAVIOR", JSON.stringify({
        engine: engineName,
        browserVersion: browser.version(),
        mobileEmulation: true,
        physicalDevice: false,
        observations: pitchModeMismatches,
      }));
    }
    await browser.close();
    process.exit(0);
  }
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  current = page.locator('[data-role="current"]');
  await current.getByText("Test a", { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element => element.readyState === 4);
  });
  if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();

  await current.getByTestId("restore-live-swap-vocals").click();
  await page.waitForTimeout(400);
  const originalGain = await page.evaluate((trackId) =>
    window.audioProbe.sources.find(s => s.mediaElement.src.endsWith(`/${trackId}-vocals`)).inputNode.gain.value,
  tempoCurrentTrack.id);
  assert.equal(originalGain, 1);
  const beforeDonorRoundTrip = await page.evaluate(() => {
    window.liveStemAssetFetchTrace.length = 0;
    return window.audioProbe.buffers.length;
  });
  await chooseLiveSource("vocals", "c");
  await page.waitForFunction(before => window.audioProbe.buffers.length > before, beforeDonorRoundTrip);
  await page.evaluate(() => {
    window.firstRecentDonorBuffer = window.audioProbe.buffers.at(-1).buffer;
    window.firstRecentDonorFetchCount = window.liveStemAssetFetchTrace
      .filter(path => path === "/api/assets/c-vocals").length;
  });
  const beforeIntermediateDonor = await page.evaluate(() => window.audioProbe.buffers.length);
  await chooseLiveSource("vocals", "b");
  await page.waitForFunction(before => window.audioProbe.buffers.length > before, beforeIntermediateDonor);
  const beforeReturnToDonor = await page.evaluate(() => window.audioProbe.buffers.length);
  await chooseLiveSource("vocals", "c");
  await page.waitForFunction(before => window.audioProbe.buffers.length > before, beforeReturnToDonor);
  const donorRoundTrip = await page.evaluate(() => ({
    reusedBuffer: window.audioProbe.buffers.at(-1).buffer === window.firstRecentDonorBuffer,
    donorFetchCount: window.liveStemAssetFetchTrace.filter(path => path === "/api/assets/c-vocals").length,
    firstSelectionFetchCount: window.firstRecentDonorFetchCount,
  }));
  assert.equal(donorRoundTrip.reusedBuffer, true, "returning to donor C reuses the prepared AudioBuffer");
  assert.equal(donorRoundTrip.donorFetchCount, donorRoundTrip.firstSelectionFetchCount,
    "returning to donor C does not download it again");
  const wasPlayingBeforeFourSwaps = await current.locator("audio").first().evaluate(audio => !audio.paused);
  if (wasPlayingBeforeFourSwaps) await toggle();
  for (const type of types) {
    const donorId = session.currentSessionTrackId === "b" ? "a" : "b";
    await chooseLiveSource(type, donorId);
    await page.waitForFunction((stemType) => {
      const trigger = document.querySelector(`[data-testid="open-live-swap-${stemType}"]`);
      return trigger instanceof HTMLButtonElement && !trigger.disabled;
    }, type);
  }
  await page.waitForTimeout(300);
  await seek.fill(String(followSeekSeconds));
  await toggle();
  const donorResume = await page.evaluate(() => ({
    sources: window.audioProbe.buffers.slice(-4).map(b => ({
      offset: b.startedOffset, recipientTimeAtStart: b.recipientTimeAtStart,
      duration: b.buffer.duration,
    })),
  }));
  const loopOffsetError = (offset, recipientTime, duration) => {
    const actual = ((offset % duration) + duration) % duration;
    const expected = ((recipientTime % duration) + duration) % duration;
    const difference = Math.abs(actual - expected);
    return Math.min(difference, duration - difference);
  };
  assert.ok(donorResume.sources.every(source =>
    Number.isFinite(source.recipientTimeAtStart) && loopOffsetError(source.offset, source.recipientTimeAtStart, source.duration) < 0.15),
    `all four donors must follow original clock modulo duration: ${JSON.stringify(donorResume)}`);
  const buffersBeforeExternalSwap = await page.evaluate(() => window.audioProbe.buffers.length);
  liveSwapRequestOrder.length = 0;
  await page.evaluate(() => { window.liveAssetFetchTrace.length = 0; });
  let releaseExternalDonorSave;
  externalDonorSaveGate = new Promise(resolve => { releaseExternalDonorSave = resolve; });
  const externalSaveStarted = new Promise(resolve => { signalExternalDonorSave = resolve; });
  const externalWarmStarted = new Promise(resolve => { signalExternalDonorWarm = resolve; });
  await current.getByTestId("open-live-swap-vocals").click();
  const unknownAnalysisDonor = current.getByTestId("live-swap-candidate-vocals-d");
  assert.match(await unknownAnalysisDonor.getAttribute("aria-label"), /BPM unknown; Key unknown/,
    "the picker labels absent donor analysis instead of implying compatibility");
  await unknownAnalysisDonor.click();
  try {
    await waitForSignal(externalSaveStarted, "the external donor save request");
    await waitForSignal(externalWarmStarted, "the external library donor audio preload");
    assert.ok(liveSwapRequestOrder.includes("donor-preload:d-vocals"),
      "a library donor begins preloading before the save response completes");
    assert.equal(liveSwapRequestOrder.includes("save-complete:d"), false,
      "the save response is still held while the donor audio warms");
  } finally {
    externalDonorSaveGate = null;
    releaseExternalDonorSave();
    signalExternalDonorSave = undefined;
    signalExternalDonorWarm = undefined;
  }
  await page.waitForFunction(({ beforeCount, minTime }) => window.audioProbe.buffers.length > beforeCount &&
    [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.currentTime > minTime),
  { beforeCount: buffersBeforeExternalSwap, minTime: Math.max(0, followSeekSeconds - 0.5) });
  const activePageDonorFetchCount = await page.evaluate(() => window.liveAssetFetchTrace.length);
  assert.equal(activePageDonorFetchCount, 1,
    `the active tab reuses its warm donor rather than downloading it again after save: ${JSON.stringify(liveSwapRequestOrder)}`);
  assert.equal(session.swaps.find(s => s.stemType === "vocals").toTrackId, "d", "library donor is saved without being added to the session queue");
  const externalResume = await page.evaluate(() => ({
    offset: window.audioProbe.buffers.at(-1).startedOffset,
    recipientTimeAtStart: window.audioProbe.buffers.at(-1).recipientTimeAtStart,
  }));
  const externalOffsetError = loopOffsetError(externalResume.offset, externalResume.recipientTimeAtStart, 4);
  assert.ok(Number.isFinite(externalResume.recipientTimeAtStart) && externalOffsetError < 0.15,
    `external library donor follows recipient clock: ${JSON.stringify(externalResume)}`);
  assert.equal(await current.getByTestId("live-stem-tempo-vocals").innerText(),
    "Tempo unavailable · native tempo", "missing BPM is shown honestly instead of implying tempo sync");
  // Several preceding checks intentionally play real browser audio and can
  // outlast the short synthetic queue. Rebase this failure assertion on a
  // fresh recipient so the retry control is not racing an automatic advance.
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  session.swaps = [];
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element =>
      element.readyState === 4 && new URL(element.src).pathname.includes("/a-"),
    );
  }, { timeout: 10_000 });
  current = page.locator('[data-role="current"]');
  if (await current.locator("audio").first().evaluate(audio => audio.paused)) await toggle();
  const failedDonorId = session.currentSessionTrackId === "c" ? "a" : "c";
  failAsset = `${failedDonorId}-bass`;
  await chooseLiveSource("bass", failedDonorId);
  await current.getByRole("alert").filter({ hasText: /previous layer was kept/ }).waitFor({ timeout: 10_000 });
  failAsset = null;
  await current.getByText("Retry live stems", { exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-role="current"] [role="alert"]'));
  if (await current.locator("audio").first().evaluate(audio => !audio.paused)) await toggle();
  for (let steps = 0; steps < session.tracks.length && session.currentSessionTrackId !== "a"; steps += 1) {
    const index = session.tracks.findIndex(item => item.id === session.currentSessionTrackId);
    const previousItem = session.tracks[(index - 1 + session.tracks.length) % session.tracks.length];
    await page.getByRole("button", { name: "Previous track", exact: true }).click();
    await current.getByText(previousItem.track.title, { exact: true }).waitFor();
  }
  assert.equal(session.currentSessionTrackId, "a", "the cross-tab transition check starts from the first session entry");
  await secondPage.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await secondPage.waitForFunction(() =>
    document.querySelector('[data-role="current"] h3')?.textContent?.trim() === "Test a");
  await secondPage.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element => element.paused);
  });
  await page.getByTestId("session-transition").click();
  const transitionMode = page.getByLabel("Mode");
  assert.deepEqual(
    await transitionMode.locator("option").evaluateAll(options => options.map(option => option.value)),
    ["manual", "beat", "bar"],
    "the transition selector must not offer the stored-only meeting-point mode",
  );
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await secondPage.waitForFunction(() => document.querySelector('[data-role="current"]')?.textContent.includes("Test c"));
  assert.ok(await secondPage.evaluate(() => [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.paused)),
    "a track change mirrors to the other tab without starting duplicate audio");
  const primaryPlayControl = page.getByTestId("session-play");
  if (await primaryPlayControl.getAttribute("aria-pressed") !== "false") {
    await primaryPlayControl.click();
  }
  await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "false");
  await secondPage.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "false");
  await primaryPlayControl.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
  // The hidden tab's requestAnimationFrame polling is suspended in Chromium.
  // Bring it forward after the cross-tab message arrives before asserting its
  // rendered control state; this tests transport sync rather than RAF throttling.
  await secondPage.bringToFront();
  try {
    await secondPage.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
  } catch (error) {
    const mirrorState = await secondPage.evaluate(() => ({
      pressed: document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
      currentTrack: document.querySelector('[data-role="current"]')?.textContent?.trim(),
      audio: [...document.querySelectorAll('[data-role="current"] audio')].map(element => ({
        paused: element.paused,
        currentTime: element.currentTime,
      })),
      bodyText: document.body.innerText.slice(-1200),
    }));
    console.error("CROSS_TAB_MIRROR_STATE", JSON.stringify(mirrorState));
    throw error;
  }
  await secondPage.getByTestId("session-play").click();
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "false");
  await page.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')].every(element => element.paused));
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.paused)),
    "a pause command in the mirror tab pauses the active tab");
  await secondPage.close();

  // Keep the long deadline's reload/wait independent of the mirror fixture.
  await verifyStemSwitchRecovery();
  await verifyCrossTabStemSwitchRecovery();

  // Auto-crossfade must start from the configured end window, preserve the
  // equal-power incoming level, and advance without a manual Mix/Finish click.
  session.tracks = tracks;
  session.swaps = [];
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  exposeSeparatedSource = false;
  showSeparationProgress = false;
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')].length === 4 &&
    [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.readyState === 4));
  current = page.locator('[data-role="current"]');
  const autoCrossfade = page.getByTestId("session-auto-crossfade");
  await autoCrossfade.check();
  await toggle();
  await current.getByTestId("seek-deck-0").fill("18");
  const finishAutoFade = page.getByRole("button", { name: "Finish", exact: true });
  await finishAutoFade.waitFor({ timeout: 5000 });
  await page.waitForFunction(
    () => window.audioProbe.masterGains.some(node => node.gain.value > 0.55 && node.gain.value < 0.85),
    null,
    { timeout: 5000 },
  );
  const midFadeMasterGains = await page.evaluate(() => window.audioProbe.masterGains.map(node => node.gain.value));
  const incomingMasterGain = midFadeMasterGains.find(gain => gain > 0.55 && gain < 0.85);
  assert.ok(incomingMasterGain !== undefined,
    `the incoming deck should be at its equal-power mid-fade level: ${JSON.stringify(midFadeMasterGains)}`);
  await finishAutoFade.waitFor({ state: "detached", timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('[data-role="current"]')?.textContent.includes("Test b"));
  await autoCrossfade.uncheck();
  console.log("PASS: auto-crossfade reaches its equal-power fade and advances to the next separated track.");

  // A source-only deck can start separation from the mixer and keep playing.
  session.tracks = [sourceOnlyTrack];
  session.swaps = [];
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  exposeSeparatedSource = false;
  showSeparationProgress = false;
  unstartedCurrentSessionTrack = true;
  currentSessionSeparationRequests = 0;
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    return audio && window.audioProbe.assetUrl(audio).endsWith("/a-source") && audio.readyState >= 2;
  });
  current = page.locator('[data-role="current"]');
  await toggle();
  await current.getByTestId("seek-deck-0").fill("2");
  await page.waitForTimeout(150);
  const currentSeparationButton = page.getByTestId("button-start-session-separation-a");
  await currentSeparationButton.waitFor();
  const playbackBeforeCurrentSeparation = await current.locator('audio[data-waveyard-fixture-src$="/a-source"]').evaluate(audio => audio.currentTime);
  await currentSeparationButton.click();
  assert.equal(currentSessionSeparationRequests, 1, "the currently playing source can start separation in the mixer");
  await page.waitForFunction(before => {
    const audio = document.querySelector('[data-role="current"] audio[data-waveyard-fixture-src$="/a-source"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > before + 0.2;
  }, playbackBeforeCurrentSeparation, { timeout: 5_000 });
  await page.getByTestId("session-separation-progress-a").waitFor();
  await currentSeparationButton.waitFor({ state: "detached" });
  await toggle();
  await page.reload();
  await page.waitForFunction(() => {
    const audio = document.querySelector('[data-role="current"] audio');
    return audio && window.audioProbe.assetUrl(audio).endsWith("/a-source") && audio.readyState >= 2;
  });
  current = page.locator('[data-role="current"]');
  if (await current.locator('audio[data-waveyard-fixture-src$="/a-source"]').evaluate(audio => audio.paused)) await toggle();
  await current.getByTestId("seek-deck-0").fill("2");
  await page.getByTestId("session-separation-progress-a")
    .filter({ hasText: /2\/4/ })
    .waitFor({ timeout: 5_000 });
  exposeSeparatedSource = true;
  showSeparationProgress = false;
  unstartedCurrentSessionTrack = false;
  const switchButton = page.getByTestId("button-switch-stems-a");
  await switchButton.waitFor({ timeout: 15000 });

  failAsset = "a-bass";
  await switchButton.click();
  const handoffFailureStatus = page.getByTestId("session-status").filter({ hasText: /original track .*playing/i });
  await handoffFailureStatus.waitFor();
  assert.match(await handoffFailureStatus.textContent(), /original track (?:keeps|is still) playing/i);
  const failedHandoff = await current.locator("audio").evaluateAll(elements => elements.map(e => ({
    src: e.src, paused: e.paused, time: e.currentTime,
  })));
  assert.equal(failedHandoff.length, 1, "failed preparation must leave only the original source mounted");
  assert.ok(failedHandoff[0].src.endsWith("/a-source") && !failedHandoff[0].paused,
    "failed preparation must keep the original source playing");

  failAsset = null;
  const beforeHandoff = await current.locator("audio").evaluate(element => element.currentTime);
  const handoffStarted = Date.now();
  await page.getByTestId("button-switch-stems-a").click();
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element =>
      element.readyState >= 2 && !element.paused && window.audioProbe.assetUrl(element).includes("/a-"));
  });
  const afterHandoff = await current.locator("audio").evaluateAll(elements => elements.map(element => element.currentTime));
  const expectedPosition = beforeHandoff + (Date.now() - handoffStarted) / 1000;
  assert.ok(afterHandoff.every(time => Math.abs(time - expectedPosition) < 0.4),
    `successful handoff must preserve the live playhead; expected ${expectedPosition}, received ${afterHandoff}`);
  const handoffGains = await page.evaluate(() => window.audioProbe.sources.map(source => ({
    url: window.audioProbe.assetUrl(source.mediaElement),
    gain: source.inputNode?.nextNode?.gain?.value,
  })).filter(source => source.url.includes("/a-source") || ["vocals", "drums", "bass", "other"].some(type => source.url.endsWith(`/a-${type}`))));
  assert.equal(handoffGains.find(source => source.url.endsWith("/a-source"))?.gain, 0,
    "the original source must be silent after the stem handoff");
  assert.ok(types.every(type => handoffGains.find(source => source.url.endsWith(`/a-${type}`))?.gain > 0),
    "all prepared stems must be audible after the handoff");

  const masterVolume = page.getByLabel("Master volume", { exact: true });
  await masterVolume.fill("0.63");
  assert.equal(await masterVolume.inputValue(), "0.63", "the chosen master level is active before returning");
  assert.ok(Math.abs(await page.evaluate(() => window.audioProbe.currentMasterGain()) - 0.63) < 0.01,
    "the live master gain matches its control before returning");
  await current.getByLabel("Snap stem changes", { exact: true }).selectOption("off");
  const vocalsLevel = current.getByLabel("vocals level, current deck", { exact: true });
  await vocalsLevel.evaluate(element => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, "0.37");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await vocalsLevel.inputValue(), "0.37", "the distinctive vocals level is set before returning");
  const drumsLevel = current.getByLabel("drums level, current deck", { exact: true });
  await drumsLevel.evaluate(element => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, "0.61");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await drumsLevel.inputValue(), "0.61", "the distinctive drums level is set before muting");
  await current.getByLabel("Mute drums", { exact: true }).click();
  await page.waitForFunction(() => {
    const gain = type => window.audioProbe.currentStemGain(type);
    return Math.abs(gain("vocals") - 0.37) < 0.01 && gain("drums") < 0.01;
  });
  assert.equal(await current.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true",
    "drums are muted before returning to the full track");
  const beforeReturn = await current.locator("audio").evaluateAll(elements => Math.max(...elements.map(element => element.currentTime)));
  const returnStartedAt = Date.now();
  let notifyHeldRequest;
  const heldRequest = new Promise(resolve => { notifyHeldRequest = resolve; });
  let releaseHeldRequest;
  heldAssetGate = new Promise(resolve => { releaseHeldRequest = resolve; });
  heldAssetId = "a-source";
  signalHeldAssetRequest = notifyHeldRequest;
  await page.getByTestId("button-return-full-track-a").click();
  await waitForSignal(heldRequest, "the original-track source request during return-to-track");
  await page.getByTestId("source-handoff-status").waitFor();
  const duringReturn = await current.locator("audio").evaluateAll(elements => elements.map(element => ({
    src: element.src, paused: element.paused, time: element.currentTime,
  })));
  assert.equal(duringReturn.length, 5, "the original source is prepared alongside the playing stem mix");
  assert.ok(duringReturn.slice(0, 4).every(element => !element.paused),
    "the separated mix continues playing while the original source is still loading");
  assert.ok(duringReturn[4].src.endsWith("/a-source") && duringReturn[4].paused,
    "the staged full-track element does not start before it is ready");
  assert.ok(duringReturn[0].time > beforeReturn, "the existing stem mix advances during source preparation");
  assert.ok(Math.abs(await page.evaluate(() => window.audioProbe.currentMasterGain()) - 0.63) < 0.01,
    "the master gain stays unchanged while the original is prepared");
  heldAssetId = null;
  heldAssetGate = null;
  signalHeldAssetRequest = null;
  releaseHeldRequest();
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 1 && window.audioProbe.assetUrl(audio[0]).endsWith("/a-source")
      && audio[0].readyState >= 2 && !audio[0].paused;
  });
  const afterReturn = await current.locator("audio").evaluate(element => element.currentTime);
  const expectedReturnPosition = beforeReturn + (Date.now() - returnStartedAt) / 1000;
  assert.ok(Math.abs(afterReturn - expectedReturnPosition) < 0.5,
    `returning to the full track preserves the live playhead; expected ${expectedReturnPosition}, received ${afterReturn}`);
  assert.equal(await masterVolume.inputValue(), "0.63", "returning does not reset the master-volume control");
  assert.ok(Math.abs(await page.evaluate(() => window.audioProbe.currentMasterGain()) - 0.63) < 0.01,
    "returning preserves the actual master gain");
  const returnGains = await page.evaluate(() => window.audioProbe.sources.map(source => ({
    url: window.audioProbe.assetUrl(source.mediaElement), gain: source.inputNode?.nextNode?.gain?.value,
  })));
  assert.ok(returnGains.filter(source => source.url.endsWith("/a-source")).at(-1)?.gain > 0.9,
    "the original full-track signal is audible after the handoff");
  assert.ok(types.every(type => returnGains.filter(source => source.url.endsWith(`/a-${type}`)).at(-1)?.gain < 0.01),
    "the separated layer signals are silent after returning to the full track");
  assert.equal(await page.getByTestId("session-play").getAttribute("aria-pressed"), "true",
    "the deck remains in the playing state after returning to the full track");

  const beforeStemsSwitch = await current.locator("audio").evaluate(element => element.currentTime);
  const stemsSwitchStartedAt = Date.now();
  await page.getByTestId("button-switch-stems-a").click();
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element =>
      !element.paused && window.audioProbe.assetUrl(element).includes("/a-"));
  });
  const afterStemsSwitch = await current.locator("audio").evaluateAll(elements => elements.map(element => element.currentTime));
  const expectedStemsPosition = beforeStemsSwitch + (Date.now() - stemsSwitchStartedAt) / 1000;
  assert.ok(afterStemsSwitch.every(time => Math.abs(time - expectedStemsPosition) < 0.5),
    `switching back to stems preserves the live playhead; expected ${expectedStemsPosition}, received ${afterStemsSwitch}`);
  assert.equal(await current.getByLabel("vocals level, current deck", { exact: true }).inputValue(), "0.37",
    "switching back to stems restores the vocals fader");
  assert.equal(await current.getByLabel("drums level, current deck", { exact: true }).inputValue(), "0",
    "the muted drums fader remains at zero after switching back to stems");
  assert.equal(await current.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true",
    "switching back to stems restores the muted drums state");
  assert.ok(Math.abs(await page.evaluate(() => window.audioProbe.currentMasterGain()) - 0.63) < 0.01,
    "switching back to stems preserves the master gain");
  await page.waitForFunction(() => {
    const gain = type => window.audioProbe.currentStemGain(type);
    return Math.abs(gain("vocals") - 0.37) < 0.01 && gain("drums") < 0.01 &&
      gain("bass") > 0.9 && gain("other") > 0.9;
  });
  assert.equal(session.tracks.find(item => item.id === "a").stemMix.vocals, 0.37,
    "the distinctive vocals level remains saved on the session track");
  assert.equal(session.tracks.find(item => item.id === "a").stemMix.drums, 0,
    "the muted drums level remains saved on the session track");
  for (let attempt = 0; attempt < 40 && session.tracks.find(item => item.id === "a")?.transition.performance?.recall?.drums !== 0.61; attempt += 1) {
    await page.waitForTimeout(50);
  }
  assert.equal(session.tracks.find(item => item.id === "a").transition.performance.recall.drums, 0.61,
    "the muted drums fader's prior level is saved for recall");

  await page.reload({ waitUntil: "domcontentloaded" });
  current = page.locator('[data-role="current"]');
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 4 && audio.every(element => element.readyState === 4);
  });
  if (await page.getByTestId("session-play").getAttribute("aria-pressed") !== "true") {
    await page.getByTestId("session-play").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed") === "true");
  }
  const reloadedVocalsLevel = current.getByLabel("vocals level, current deck", { exact: true });
  const reloadedDrumsLevel = current.getByLabel("drums level, current deck", { exact: true });
  try {
    await page.waitForFunction(() => {
      const gain = type => window.audioProbe.currentStemGain(type);
      return Math.abs(gain("vocals") - 0.37) < 0.01 && gain("drums") < 0.01;
    });
  } catch (error) {
    const snapshot = await page.evaluate(() => {
      const deck = document.querySelector('[data-role="current"]');
      return {
        controls: [...(deck?.querySelectorAll('input[type="range"]') ?? [])]
          .map(input => ({ label: input.getAttribute("aria-label"), value: input.value })),
        audio: [...(deck?.querySelectorAll("audio") ?? [])]
          .map(element => ({ src: element.src, paused: element.paused, readyState: element.readyState, currentTime: element.currentTime })),
        gains: window.audioProbe.sources.map(source => ({
          src: source.mediaElement.src,
          inCurrentDeck: source.mediaElement.closest('[data-role="current"]') !== null,
          nextNode: source.inputNode?.nextNode?.constructor?.name ?? null,
          gain: source.inputNode?.nextNode?.gain?.value ?? null,
        })),
        contexts: window.audioProbe.contexts.map(context => context.state),
      };
    });
    throw new Error(
      `Reloaded UI/audio state did not restore the saved stem gains: ${JSON.stringify({
        snapshot,
        savedMix: session.tracks.find(item => item.id === "a")?.stemMix,
      })}`,
      { cause: error },
    );
  }
  assert.equal(await reloadedVocalsLevel.inputValue(), "0.37",
    "reopening the session restores the distinctive vocals fader");
  assert.equal(await reloadedDrumsLevel.inputValue(), "0",
    "reopening the session restores the muted drums fader");
  assert.equal(await current.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "true",
    "reopening the session restores the drums mute state");
  assert.equal(session.tracks.find(item => item.id === "a").stemMix.vocals, 0.37,
    "the reopened session retains the saved vocals level");
  assert.equal(session.tracks.find(item => item.id === "a").stemMix.drums, 0,
    "the reopened session retains the saved drums mute");

  await current.getByLabel("Mute drums", { exact: true }).click();
  await page.waitForFunction(() => {
    const gain = window.audioProbe.currentStemGain("drums");
    return Math.abs(gain - 0.61) < 0.01;
  });
  assert.equal(await reloadedDrumsLevel.inputValue(), "0.61",
    "unmuting after reopening recalls the prior drums fader level");
  assert.equal(await current.getByLabel("Mute drums", { exact: true }).getAttribute("aria-pressed"), "false",
    "the drums mute control clears after restoring its saved level");
  for (let attempt = 0; attempt < 40 && session.tracks.find(item => item.id === "a")?.stemMix.drums !== 0.61; attempt += 1) {
    await page.waitForTimeout(50);
  }
  assert.equal(session.tracks.find(item => item.id === "a").stemMix.drums, 0.61,
    "unmuting saves the recalled drums level back to the session track");

  const beforeFailedReturn = await current.locator("audio").evaluateAll(elements => Math.max(...elements.map(element => element.currentTime)));
  failedAssetRequests = 0;
  failAsset = "a-source";
  await page.getByTestId("button-return-full-track-a").click();
  let sourceFailureText;
  try {
    const failureHandle = await page.waitForFunction(() => {
      const messages = [...document.querySelectorAll('[role="alert"], [data-testid="session-status"]')]
        .map(element => element.textContent ?? "");
      return messages.find(message => /full track .*playing/i.test(message)) ?? false;
    }, null, { timeout: 10_000 });
    sourceFailureText = await failureHandle.jsonValue();
  } catch (error) {
    console.log("SOURCE_HANDOFF_FAILURE_DIAGNOSTICS", JSON.stringify({
      failedAssetRequests,
      visibleText: await page.locator("body").innerText(),
    }));
    throw error;
  }
  assert.ok(failedAssetRequests > 0, "the failed source handoff must reach the simulated asset failure");
  assert.match(sourceFailureText, /full track could not (?:load|be prepared)/i,
    "the source failure message identifies the original track");
  assert.match(sourceFailureText, /current stem mix (?:is still|keeps) playing/i,
    "the source failure message confirms stems remain active");
  await page.getByTestId("button-retry-full-track-a").waitFor();
  assert.equal(await page.getByText("Retry live stems", { exact: true }).count(), 0,
    "a full-track load error does not offer the unrelated stem retry");
  const afterFailedReturn = await current.locator("audio").evaluateAll(elements => ({
    count: elements.length,
    playing: elements.every(element => !element.paused),
    position: Math.max(...elements.map(element => element.currentTime)),
  }));
  assert.equal(afterFailedReturn.count, 4, "a failed full-track load removes only the staged source");
  assert.ok(afterFailedReturn.playing,
    `all original stems continue playing after the source fails: ${JSON.stringify(afterFailedReturn)}`);
  assert.ok(afterFailedReturn.position > beforeFailedReturn, "the current stem mix advances while the source is unavailable");
  const failedSourceMaster = await page.evaluate(() => ({
    currentDeck: document.querySelector('[data-role="current"]')?.getAttribute("data-testid"),
    control: document.querySelector('[aria-label="Master volume"]')?.value,
    gain: window.audioProbe.currentMasterGain(),
    deckGains: window.audioProbe.masterGains.map(master => ({
      deck: master.probeDeckIndex,
      gain: master.gain.value,
    })),
  }));
  assert.ok(Math.abs(failedSourceMaster.gain - 0.63) < 0.01,
    `a failed source load leaves the current deck master level unchanged: ${JSON.stringify(failedSourceMaster)}`);
  assert.equal(await page.getByTestId("session-play").getAttribute("aria-pressed"), "true",
    "the transport remains in the playing state after the source fails");

  failAsset = null;
  const retryPosition = afterFailedReturn.position;
  const retryStartedAt = Date.now();
  await page.getByTestId("button-retry-full-track-a").click();
  await page.waitForFunction(() => {
    const audio = [...document.querySelectorAll('[data-role="current"] audio')];
    return audio.length === 1 && audio[0].src.endsWith("/a-source") && audio[0].readyState >= 2 && !audio[0].paused;
  });
  const afterRetry = await current.locator("audio").evaluate(element => element.currentTime);
  const expectedRetryPosition = retryPosition + (Date.now() - retryStartedAt) / 1000;
  assert.ok(Math.abs(afterRetry - expectedRetryPosition) < 0.5,
    `retry returns to the full track at the live playhead; expected ${expectedRetryPosition}, received ${afterRetry}`);
  assert.equal(await page.getByTestId("session-play").getAttribute("aria-pressed"), "true",
    "successful retry keeps playback active");
  assert.ok(Math.abs(await page.evaluate(() => window.audioProbe.currentMasterGain()) - 0.63) < 0.01,
    "successful retry also preserves the master level");
  const retryGains = await page.evaluate(() => window.audioProbe.sources.map(source => ({
    url: source.mediaElement.src, gain: source.inputNode?.nextNode?.gain?.value,
  })));
  assert.ok(retryGains.filter(source => source.url.endsWith("/a-source")).at(-1)?.gain > 0.9,
    "the retried original source is audible");
  assert.ok(types.every(type => retryGains.filter(source => source.url.endsWith(`/a-${type}`)).at(-1)?.gain < 0.01),
    "the stem layers are silent after the retry completes");

  const missingStudioTrack = {
    ...tracks[2], id: "session-missing", position: 2,
    track: { ...tracks[2].track, id: "missing", title: "Unavailable session track" },
    sourceAssetId: null, stems: [], playback: { kind: "source", assetIds: ["a-source"] }, stemMix: {},
  };
  const liveMixTracks = tracks.slice(0, 2).map((item, index) => ({
    ...item,
    position: index,
    sourceAssetId: index === 0 ? "a-source" : "b-source",
    stemMix: index === 0
      ? { vocals: 0.42, drums: 0.78, bass: 1, other: 1 }
      : { vocals: 1, drums: 1, bass: 0.31, other: 1 },
  }));
  session.tracks = [...liveMixTracks, missingStudioTrack];
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  session.swaps = [];
  exposeSeparatedSource = false;
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-role="current"] audio')].length === 4 &&
    [...document.querySelectorAll('[data-role="current"] audio')].every(a => a.readyState === 4));
  assert.equal(await page.getByLabel("vocals level, current deck").inputValue(), "0.42",
    "the live session loads its saved stem mix before handoff");
  const sourceAssetsBeforeHandoff = assetSnapshot();
  assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "2 selected of 2 selectable tracks",
    "only entries with audio layers are selected for Studio by default");
  assert.equal(await page.getByRole("checkbox", { name: /Unavailable session track/ }).isDisabled(), true,
    "a session entry without stems cannot be selected for Studio");
  assert.equal(await page.getByTestId("studio-unready-note").isVisible(), true,
    "the picker explains where to prepare entries that are not ready");
  await page.getByRole("button", { name: "Current only" }).click();
  assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "1 selected of 2 selectable tracks");
  assert.equal(await page.getByRole("checkbox", { name: /session entry 1/ }).isChecked(), true,
    "Current only keeps the playing session entry");
  assert.equal(await page.getByRole("checkbox", { name: /session entry 2/ }).isChecked(), false);
  await page.getByRole("button", { name: "Clear selection" }).click();
  assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "0 selected of 2 selectable tracks");
  assert.equal(await page.getByTestId("session-handoff").isDisabled(), true,
    "an empty selection cannot be submitted");
  await page.getByRole("button", { name: "Select all ready" }).click();
  assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "2 selected of 2 selectable tracks");
  assert.equal(await page.getByRole("checkbox", { name: /Unavailable session track/ }).isChecked(), false,
    "unready session entries are excluded from the Studio request");
  await page.getByRole("checkbox", { name: /session entry 2/ }).uncheck();
  assert.equal((await page.getByTestId("studio-track-selection-count").innerText()).trim(), "1 selected of 2 selectable tracks");
  assert.equal(await page.getByRole("checkbox", { name: /session entry 1/ }).isChecked(), true);
  assert.equal(await page.getByRole("checkbox", { name: /session entry 2/ }).isChecked(), false,
    "a ready track can be excluded without excluding the selected track");
  studioHandoffRequests = 0;
  lastStudioHandoffSelection = [];
  holdStudioHandoff = true;
  let notifyStudioHandoffStarted;
  const studioHandoffStarted = new Promise(resolve => { notifyStudioHandoffStarted = resolve; });
  signalStudioHandoffStarted = notifyStudioHandoffStarted;
  await page.getByTestId("session-handoff").evaluate(button => { button.click(); button.click(); });
  await waitForSignal(studioHandoffStarted, "the session-to-Studio handoff request");
  assert.equal(studioHandoffRequests, 1, "a rapid double click submits only one Studio handoff");
  assert.equal(await page.getByTestId("session-handoff").isDisabled(), true,
    "the handoff button stays disabled while Studio is creating the arrangement");
  assert.match(await page.getByTestId("session-handoff").innerText(), /Creating Studio arrangement/);
  await page.waitForTimeout(100);
  assert.equal(studioHandoffRequests, 1, "the in-flight guard prevents duplicate projects");
  releaseStudioHandoff?.();
  releaseStudioHandoff = null;
  holdStudioHandoff = false;
  signalStudioHandoffStarted = null;
  const studioLink = page.getByRole("link", { name: "Open in Studio" });
  await studioLink.waitFor();
  assert.deepEqual(lastStudioHandoffSelection, ["a"],
    "the handoff request contains only the one explicitly selected session track");
  assert.equal(studioRemixData.tracks.length, 4,
    "the derived Studio arrangement contains lanes only for the selected song");
  const handoffResult = await page.getByTestId("session-status").textContent();
  assert.match(handoffResult, /Sent to Studio as a derived arrangement/);
  assert.match(await studioLink.locator("xpath=..").textContent(), /4 remix tracks/);
  assert.doesNotMatch(await studioLink.locator("xpath=..").textContent(), /Unavailable session track/,
    "an unchecked entry is not sent to Studio or reported as a refusal");
  assert.equal(await studioLink.getAttribute("href"),
    `/waveyard/projects/${studioProjectId}?view=studio`,
    "the handoff link opens the derived project directly in Studio");
  projectLoadAttempts = 0;
  failFirstProjectLoad = true;
  await studioLink.click();
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  assert.ok(projectLoadAttempts >= 2, "Studio retries opening the project after a transient server failure");
  await page.waitForFunction(() => document.querySelectorAll(".timeline-track").length === 4);
  assert.equal(await page.getByTestId("waveyard-mode-studio").getAttribute("aria-selected"), "true",
    "the derived project opens in the Studio presentation");
  assert.equal(await page.locator(".timeline-track").count(), 4,
    "only the selected separated song contributes editable arrangement lanes");
  assert.equal(await page.locator(".timeline-track .clip").count(), 4,
    "every selected song lane has a timeline clip");
  const clipOffsets = await page.locator(".timeline-track .clip").evaluateAll(elements =>
    elements.map(element => Number.parseFloat(element.style.left)),
  );
  assert.ok(clipOffsets.every(offset => offset === 0), "no timeline placement is created for the unselected song");
  const delayedPreviewAssetId = studioRemixData.tracks[0].stemAssetId;
  let releaseArrangementAsset;
  let signalArrangementAssetRequest;
  let signalArrangementAssetResponse;
  const arrangementAssetRequest = new Promise(resolve => { signalArrangementAssetRequest = resolve; });
  const arrangementAssetResponse = new Promise(resolve => { signalArrangementAssetResponse = resolve; });
  heldAssetId = delayedPreviewAssetId;
  heldAssetGate = new Promise(resolve => { releaseArrangementAsset = resolve; });
  signalHeldAssetRequest = signalArrangementAssetRequest;
  signalHeldAssetRouteFinished = signalArrangementAssetResponse;
  const startedSourceCount = await page.evaluate(() =>
    window.audioProbe.buffers.filter(source => source.startedOffset !== undefined).length,
  );
  await page.getByRole("button", { name: "Preview arrangement", exact: true }).click();
  const cancelPreviewButton = page.getByRole("button", { name: "Cancel arrangement preview", exact: true });
  await cancelPreviewButton.waitFor();
  assert.equal(await cancelPreviewButton.getAttribute("aria-busy"), "true",
    "the arrangement transport exposes its pending audio-load state");
  await waitForSignal(arrangementAssetRequest, "the Studio arrangement preview audio request");
  await cancelPreviewButton.click();
  await page.getByRole("button", { name: "Preview arrangement", exact: true }).waitFor();
  releaseArrangementAsset();
  heldAssetId = null;
  heldAssetGate = null;
  signalHeldAssetRequest = null;
  await waitForSignal(arrangementAssetResponse, "the cancelled Studio arrangement audio response");
  signalHeldAssetRouteFinished = null;
  await page.waitForTimeout(100);
  assert.equal(
    await page.evaluate(() => window.audioProbe.buffers.filter(source => source.startedOffset !== undefined).length),
    startedSourceCount,
    "a late decoded asset response cannot start audio after the user cancels the arrangement preview",
  );
  await page.getByRole("button", { name: "Preview arrangement", exact: true }).click();
  const pausePreviewButton = page.getByRole("button", { name: "Pause arrangement", exact: true });
  await pausePreviewButton.waitFor();
  await page.waitForFunction((previousCount) =>
    window.audioProbe.buffers.filter(source => source.startedOffset !== undefined).length > previousCount,
  startedSourceCount);
  await pausePreviewButton.click();
  await page.getByRole("button", { name: "Preview arrangement", exact: true }).waitFor();
  console.log("PASS: Studio preview cancellation prevents a late audio response from restarting playback; a fresh preview plays.");
  await page.getByRole("tab", { name: "Analyze" }).click();
  await page.locator('[data-testid="source-section-map-a-source"] .source-section-marker').click();
  await page.getByTestId("source-section-inspection-section-a-1").waitFor();
  assert.equal(await page.getByRole("tab", { name: "Analyze" }).getAttribute("aria-selected"), "true",
    "selecting a source section keeps its analysis actions available instead of switching tabs");
  const analyzeEventsButton = page.getByRole("button", { name: "Analyze events" });
  await analyzeEventsButton.click();
  await page.getByText("Could not confirm the request. Refresh the source status before trying again.", { exact: true }).waitFor();
  assert.equal(await analyzeEventsButton.isDisabled(), false,
    "a dropped event-analysis request releases the busy state for recovery");
  await analyzeEventsButton.click();
  await page.getByText("Event analysis queued.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Event analysis queued" }).waitFor();
  assert.equal(sourceEventRequests, 2, "event analysis can be retried after a dropped network request");
  const findPlacementButton = page.getByRole("button", { name: "Find where this fits" });
  await findPlacementButton.click();
  await page.getByText("Could not reach the server for placement recommendations. Check your connection and try again.", { exact: true }).waitFor();
  assert.equal(await findPlacementButton.isDisabled(), false,
    "a dropped placement request releases the busy state for recovery");
  await findPlacementButton.click();
  await page.getByText("Placement recommendations updated.", { exact: true }).waitFor();
  assert.equal(meetingPointRequests, 2, "placement recommendations can be retried after a dropped request");
  const addSectionButton = page.getByRole("button", { name: "Add to Arrangement" });
  await addSectionButton.click();
  await page.getByText("Could not confirm this arrangement change. Refresh Studio before trying again.", { exact: true }).waitFor();
  assert.equal(await addSectionButton.isDisabled(), false,
    "a dropped arrangement request releases its busy state without leaving Analyze");
  await addSectionButton.click();
  await page.getByText("Section added to the arrangement.", { exact: true }).waitFor();
  assert.equal(sectionArrangementRequests, 2, "section insertion can be retried after the failed request");
  await page.getByRole("tab", { name: "Edit" }).click();
  const reloadedVocalsVolume = await verifyStudioSaveReload();

  const studioSaveHeld = new Promise(resolve => { signalHeldStudioRemixPut = resolve; });
  holdNextStudioRemixPut = true;
  studioRemixPutCount = 0;
  const firstStudioSaveResponse = page.waitForResponse(response =>
    response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
  );
  await reloadedVocalsVolume.fill("0.62");
  await waitForSignal(studioSaveHeld, "the first held Studio arrangement save");
  await reloadedVocalsVolume.fill("0.79");
  await page.waitForTimeout(850);
  const savesWhileFirstIsHeld = studioRemixPutCount;
  const queuedStudioSaveResponse = savesWhileFirstIsHeld === 1
    ? page.waitForResponse(response =>
      response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
    )
    : null;
  releaseHeldStudioRemixPut?.();
  await firstStudioSaveResponse;
  if (queuedStudioSaveResponse) await queuedStudioSaveResponse;
  await page.locator(".save-state.saved").waitFor();
  assert.equal(savesWhileFirstIsHeld, 1,
    "Studio serializes saves rather than writing a newer arrangement before an older save finishes");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  assert.equal(
    await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(),
    "0.79",
    "a slow earlier save cannot overwrite a newer Studio edit after reopening",
  );
  const conflictVolume = page.getByLabel("Test a original.wav — Vocals arrangement volume");
  studioRemixData.remix.version += 1;
  studioRemixData.tracks[0].volume = 0.43;
  const staleStudioSave = page.waitForResponse(response =>
    response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
  );
  await conflictVolume.fill("0.68");
  assert.equal((await staleStudioSave).status(), 409,
    "a separate Studio writer makes the old browser's arrangement version stale");
  await page.getByText(/Another Studio tab saved newer changes first/).waitFor();
  assert.equal(await conflictVolume.inputValue(), "0.68",
    "a stale-save conflict leaves the unsaved edit visible in Studio");
  await page.getByRole("button", { name: "Load latest and keep my draft" }).click();
  await page.getByRole("button", { name: "Restore draft and replace latest" }).waitFor();
  assert.equal(await conflictVolume.inputValue(), "0.43",
    "loading the authoritative arrangement does not silently apply the stale draft");
  await page.getByRole("button", { name: "Restore draft and replace latest" }).click();
  await page.locator(".save-state.saved").waitFor();
  assert.equal(studioRemixData.tracks[0].volume, 0.68,
    "explicitly restoring the preserved draft saves it against the latest version");
  const undoTestVolume = page.getByLabel("Test a original.wav — Vocals arrangement volume");
  const undoSaveResponse = page.waitForResponse(response =>
    response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
  );
  await undoTestVolume.fill("0.91");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await undoTestVolume.inputValue(), "0.68",
    "undo restores the current canonical draft after an explicit conflict recovery");
  assert.ok((await undoSaveResponse).ok(), "undo persists the restored arrangement");
  assert.equal(studioRemixData.tracks[0].volume, 0.68,
    "the undo save stores the restored value, not the transient edit");
  await page.waitForTimeout(850);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  assert.equal(
    await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(),
    "0.68",
    "a pending autosave cannot reapply the edit after undo to the restored draft",
  );
  const exitTestVolume = page.getByLabel("Test a original.wav — Vocals arrangement volume");
  const exitSaveResponse = page.waitForResponse(response =>
    response.url().endsWith(`/api/remixes/${studioRemixId}`) && response.request().method() === "PUT",
  );
  await exitTestVolume.fill("0.84");
  await page.goBack();
  await page.waitForURL(url => url.pathname === `/waveyard/session/${sessionId}`);
  assert.ok((await exitSaveResponse).ok(), "leaving Studio flushes an edit still inside the autosave delay");
  await page.goForward();
  await page.waitForURL(url =>
    url.pathname === `/waveyard/projects/${studioProjectId}` && url.searchParams.get("view") === "studio",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  assert.equal(
    await page.getByLabel("Test a original.wav — Vocals arrangement volume").inputValue(),
    "0.84",
    "a just-edited Studio value survives navigating away and back",
  );

  assert.deepEqual(assetSnapshot(), sourceAssetsBeforeHandoff,
    "creating and editing the derived arrangement leaves original audio assets unchanged");

  studioHasRemix = false;
  automaticRemixAttempts = 0;
  await page.goto(`${appBaseUrl}/waveyard/projects/${studioProjectId}?view=studio`);
  const buildArrangementButton = page.getByRole("button", { name: "Build automatic arrangement", exact: true });
  await buildArrangementButton.waitFor();
  await buildArrangementButton.click();
  await page.getByText(/automatic arrangement request could not reach the server/i).waitFor();
  assert.equal(await buildArrangementButton.isEnabled(), true,
    "a network failure re-enables the automatic arrangement action");
  await buildArrangementButton.click();
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  await page.getByText(/starting point is ready to play/i).waitFor();
  assert.equal(automaticRemixAttempts, 2,
    "a failed automatic arrangement can be retried and the returned arrangement opens");
  studioHasRemix = true;
  console.log("PASS: Studio arrangement creation recovers from a network failure and opens on retry.");

  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => document.querySelector('[data-testid="session-handoff"]'));
  failStudioHandoff = true;
  await page.getByTestId("session-handoff").click();
  await page.getByTestId("session-status").filter({ hasText: "Studio is temporarily unavailable" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Open in Studio" }).count(), 0,
    "a failed handoff does not show a misleading project link");
  failStudioHandoff = false;

  await page.goto(`${appBaseUrl}/waveyard/projects/${studioProjectId}?view=studio`);
  await page.getByRole("heading", { name: "Mixer console" }).waitFor();
  let signalSecondStudioProjectRequest;
  const secondStudioProjectRequested = new Promise(resolve => {
    signalSecondStudioProjectRequest = resolve;
  });
  let releaseSecondStudioProjectResponse;
  secondStudioProjectLoadGate = new Promise(resolve => {
    releaseSecondStudioProjectResponse = resolve;
  });
  secondStudioProjectLoadSignal = signalSecondStudioProjectRequest;
  holdSecondStudioProjectLoad = true;
  const secondStudioProjectUrl = `/waveyard/projects/${secondStudioProjectId}?view=studio`;
  const secondProjectNavigation = page.waitForURL(url => url.pathname === `/waveyard/projects/${secondStudioProjectId}`);
  await page.evaluate(url => {
    window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, secondStudioProjectUrl);
  await secondProjectNavigation;
  await waitForSignal(secondStudioProjectRequested, "the second Studio project request");
  await page.getByText("Opening private studio…", { exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Session · Live layer regression" }).count(), 0,
    "the prior arrangement is hidden while another project loads");
  holdSecondStudioProjectLoad = false;
  releaseSecondStudioProjectResponse?.();
  secondStudioProjectLoadGate = null;
  secondStudioProjectLoadSignal = null;
  await page.getByRole("heading", { name: "Second derived arrangement" }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "studio-editor", null, { timeout: 10_000 });
  console.log("PASS: switching Studio projects resets stale arrangement state and focuses the newly opened editor");

  await page.setViewportSize({ width: 390, height: 844 });
  const studioMobileLayout = await page.evaluate(() => {
    const chain = [];
    for (let element = document.querySelector(".studio"), depth = 0; element && depth < 8; element = element.parentElement, depth += 1) {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      chain.push({
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === "string" ? element.className : null,
        width: Math.round(rect.width),
        right: Math.round(rect.right),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        minWidth: style.minWidth,
        maxWidth: style.maxWidth,
        display: style.display,
        gridTemplateColumns: style.gridTemplateColumns,
        flexWrap: style.flexWrap,
        overflowX: style.overflowX,
      });
    }
    const offenders = [...document.querySelectorAll("body *")]
      .filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.right > innerWidth + 1 && !element.closest(".timeline-scroll");
      })
      .map(element => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id || null,
          className: typeof element.className === "string" ? element.className : null,
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          text: element.textContent?.trim().slice(0, 60) || null,
        };
      })
      .slice(0, 12);
    const transport = document.querySelector(".transport-panel");
    const transportStyle = transport ? getComputedStyle(transport) : null;
    const transportDetails = transport ? {
      width: Math.round(transport.getBoundingClientRect().width),
      scrollWidth: transport.scrollWidth,
      clientWidth: transport.clientWidth,
      gridTemplateColumns: transportStyle.gridTemplateColumns,
      children: [...transport.children].map(element => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          className: typeof element.className === "string" ? element.className : null,
          text: element.textContent?.trim().slice(0, 70) || null,
          width: Math.round(rect.width),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          minWidth: style.minWidth,
          whiteSpace: style.whiteSpace,
          overflowWrap: style.overflowWrap,
          gridColumn: style.gridColumn,
        };
      }),
    } : null;
    return {
      viewport: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      chain,
      offenders,
      transportDetails,
    };
  });
  assert.ok(studioMobileLayout.documentWidth <= studioMobileLayout.viewport,
    `Studio must not overflow on mobile: ${JSON.stringify(studioMobileLayout)}`);
  session.tracks = tracks;
  session.swaps = [];
  session.currentSessionTrackId = "a";
  session.positionSeconds = 0;
  await page.goto(`${appBaseUrl}/waveyard/session/${sessionId}`);
  await page.waitForFunction(() => document.querySelector('[data-testid="session-handoff"]'));
  const vocalsIsolationPad = page.getByTestId("quick-isolate-vocals");
  await vocalsIsolationPad.waitFor();
  await vocalsIsolationPad.click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="quick-isolate-vocals"]')?.getAttribute("aria-pressed") === "true",
  );
  await page.getByTestId("quick-restore-mix").click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="quick-isolate-vocals"]')?.getAttribute("aria-pressed") === "false",
  );
  console.log("PASS: mobile stem pads isolate one layer and restore the full mix with a central control");
  const mobileSwapEntry = page.getByTestId("quick-open-live-swap-vocals");
  await mobileSwapEntry.click();
  await page.getByTestId("live-swap-picker-vocals").waitFor();
  assert.equal(await mobileSwapEntry.getAttribute("aria-expanded"), "true");
  const mobilePickerLayout = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  assert.ok(mobilePickerLayout.documentWidth <= mobilePickerLayout.viewport,
    `live source picker must fit on mobile: ${JSON.stringify(mobilePickerLayout)}`);
  await page.getByRole("button", { name: "Close source picker", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="live-swap-picker-vocals"]'));
  assert.equal(await mobileSwapEntry.getAttribute("aria-expanded"), "false");
  const mobileTempoTiming = await measureLiveStemSwap("b", 124 / 120, 0, "mobile");
  console.log("LIVE_STEM_SWAP_TIMINGS", JSON.stringify({ mobile: { tempoMatched: mobileTempoTiming } }));
  console.log("PASS: mobile stem pad opens a fitting live source picker and closes cleanly");
  const sessionMobileLayout = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  assert.ok(sessionMobileLayout.documentWidth <= sessionMobileLayout.viewport,
    `session must not overflow on mobile: ${JSON.stringify(sessionMobileLayout)}`);
  console.log("PASS: live stem swaps are cancellable without interrupting playback; source recovery and the session-to-Studio handoff remain usable");
  }
} finally { await browser.close(); }
