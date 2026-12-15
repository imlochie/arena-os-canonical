/**
 * Waveyard real-Chromium Web Audio stress suite.
 * Exercises the live running app at http://localhost:80 under:
 *   1. Rapid Swap Storm (15 swaps/restores with Beat Snap ON + slow network)
 *   2. Multi-Stem + Pitch-Lock + Speed Sweeps + Rapid Seeks
 *   3. Real Full-Length (3.5-min / 37–38 MB) Separated Song Stem Swap
 *
 * Run:
 *   CHROMIUM_PATH=/repl/tools/bin/chromium node scripts/waveyard-live-stress.mjs
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(new URL("../artifacts/api-server/package.json", import.meta.url));
const { chromium } = require("playwright-core");
const realFullSongOnly = process.argv.includes("--real-full-song-only");
const mixCorrectionOnly = process.argv.includes("--mix-correction-only");
const mixCorrectionMemoryOnly = process.argv.includes("--mix-correction-memory-only");
const nativeStreamOnly = process.argv.includes("--native-stream-only");

const types = ["vocals", "drums", "bass", "other"];
const sessionId = "00000000-0000-4000-8000-000000000077";

function wav(seconds, frequency, amplitude = 2000 / 32767) {
  const sr = 22050;
  const n = sr * seconds;
  const data = Buffer.alloc(44 + n * 2);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sr, 24);
  data.writeUInt32LE(sr * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    data.writeInt16LE(Math.round(32767 * amplitude * Math.sin((i * frequency * Math.PI * 2) / sr)), 44 + i * 2);
  }
  return data;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

function browserProcessMemory(rootPid) {
  if (!rootPid) return null;
  const processes = new Map();
  for (const entry of readdirSync("/proc", { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
    const pid = Number(entry.name);
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      processes.set(pid, Number(fields[1]));
    } catch {}
  }
  const tree = new Set([rootPid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [pid, parentPid] of processes) {
      if (!tree.has(pid) && tree.has(parentPid)) {
        tree.add(pid);
        changed = true;
      }
    }
  }
  let rssKiB = 0;
  let pssKiB = 0;
  let sampledProcesses = 0;
  for (const pid of tree) {
    try {
      const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
      const rss = /^Rss:\s+(\d+)\s+kB$/m.exec(rollup);
      const pss = /^Pss:\s+(\d+)\s+kB$/m.exec(rollup);
      if (!rss || !pss) continue;
      rssKiB += Number(rss[1]);
      pssKiB += Number(pss[1]);
      sampledProcesses += 1;
    } catch {}
  }
  return {
    processCount: sampledProcesses,
    rssMiB: +(rssKiB / 1024).toFixed(2),
    pssMiB: +(pssKiB / 1024).toFixed(2),
  };
}

function startBrowserMemorySampler(rootPid, intervalMs = 50) {
  const samples = [];
  const sample = () => {
    const memory = browserProcessMemory(rootPid);
    if (memory) samples.push({ atMs: Date.now(), ...memory });
  };
  sample();
  const timer = setInterval(sample, intervalMs);
  return {
    samples,
    stop() {
      clearInterval(timer);
      sample();
      return {
        sampleCount: samples.length,
        peakRssMiB: samples.length ? Math.max(...samples.map((item) => item.rssMiB)) : null,
        peakPssMiB: samples.length ? Math.max(...samples.map((item) => item.pssMiB)) : null,
        first: samples[0] ?? null,
        last: samples.at(-1) ?? null,
        minimumSampledProcessCount: samples.length
          ? Math.min(...samples.map((item) => item.processCount))
          : 0,
        maximumSampledProcessCount: samples.length
          ? Math.max(...samples.map((item) => item.processCount))
          : 0,
      };
    },
  };
}

async function createStressSession({
  assets,
  assetFilePaths,
  tracks,
  sessionTracks = tracks,
  assetDelayMs = 0,
  assetChunkDelayMs = 0,
  captureProcessMemory = false,
  deferNavigation = false,
}) {
  let fileServer = null;
  let fileServerPort = null;
  const bytesServedByAsset = new Map();
  const assetRequests = new Map();
  const recordServedBytes = (id, count) => {
    bytesServedByAsset.set(id, (bytesServedByAsset.get(id) ?? 0) + count);
  };
  if (assetFilePaths && assetFilePaths.size > 0) {
    fileServer = createServer((req, res) => {
      const id = decodeURIComponent((req.url ?? "/").replace(/^\//, "").split("?")[0]);
      const filePath = assetFilePaths.get(id);
      if (!filePath || !existsSync(filePath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const stat = statSync(filePath);
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      const requests = assetRequests.get(id) ?? [];
      requests.push({ range: req.headers.range ?? null, start, end, bytes: end - start + 1 });
      assetRequests.set(id, requests);
      res.writeHead(range ? 206 : 200, {
        "Content-Type": "audio/wav",
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${stat.size}` } : {}),
      });
      const stream = createReadStream(filePath, { start, end, highWaterMark: 64 * 1024 });
      if (assetChunkDelayMs > 0 && id.startsWith("b-")) {
        void (async () => {
          try {
            for await (const chunk of stream) {
              if (res.destroyed) break;
              if (!res.write(chunk)) await new Promise((resolve) => res.once("drain", resolve));
              recordServedBytes(id, chunk.length);
              await new Promise((resolve) => setTimeout(resolve, assetChunkDelayMs));
            }
            if (!res.destroyed) res.end();
          } catch (error) {
            if (!res.destroyed) res.destroy(error);
          }
        })();
      } else {
        stream.on("data", (chunk) => recordServedBytes(id, chunk.length));
        stream.pipe(res);
      }
    });
    await new Promise((resolve) => fileServer.listen(0, "127.0.0.1", resolve));
    fileServerPort = fileServer.address().port;
  }
  const chromiumExecutable = process.env.CHROMIUM_PATH
    ?? (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);
  const launchOptions = {
    ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
    args: [
      "--no-sandbox",
      "--autoplay-policy=no-user-gesture-required",
      "--enable-precise-memory-info",
    ],
  };
  const browserServer = captureProcessMemory ? await chromium.launchServer(launchOptions) : null;
  const browser = browserServer
    ? await chromium.connect(browserServer.wsEndpoint())
    : await chromium.launch(launchOptions);
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error?.message ?? error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await context.addInitScript(() => {
    window.__stressProbe = {
      buffers: [],
      worklets: [],
      workletLoads: 0,
      workletSeeks: 0,
      workletRates: 0,
      workletSchedules: 0,
      decodedCount: 0,
      contexts: [],
      liveStemTimings: [],
      mediaSources: [],
    };
    window.addEventListener("waveyard:live-stem-timing", (event) => {
      window.__stressProbe.liveStemTimings.push(event.detail);
    });
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(...args) {
        super(...args);
        window.__stressProbe.contexts.push(this);
      }
      async decodeAudioData(...args) {
        const result = await super.decodeAudioData(...args);
        window.__stressProbe.decodedCount += 1;
        return result;
      }
      createBufferSource() {
        const node = super.createBufferSource();
        const origStart = node.start.bind(node);
        const origStop = node.stop.bind(node);
        const origConnect = node.connect.bind(node);
        node.connect = (target, ...args) => {
          node.__inputNode = target;
          return origConnect(target, ...args);
        };
        node.start = (when, offset, ...args) => {
          node.__started = true;
          node.__scheduledWhen = when;
          node.__contextTimeAtCall = this.currentTime;
          node.__offset = offset;
          return origStart(when, offset, ...args);
        };
        node.stop = (...args) => {
          node.__stopped = true;
          return origStop(...args);
        };
        window.__stressProbe.buffers.push(node);
        return node;
      }
      createGain() {
        const node = super.createGain();
        const origConnect = node.connect.bind(node);
        node.connect = (target, ...args) => {
          node.__nextNode = target;
          return origConnect(target, ...args);
        };
        return node;
      }
      createMediaElementSource(media) {
        const node = super.createMediaElementSource(media);
        const origConnect = node.connect.bind(node);
        node.connect = (target, ...args) => {
          node.__media = media;
          node.__inputNode ??= target;
          return origConnect(target, ...args);
        };
        window.__stressProbe.mediaSources.push(node);
        return node;
      }
    };
    if (window.AudioWorkletNode) {
      const NativeWorklet = window.AudioWorkletNode;
      window.AudioWorkletNode = class extends NativeWorklet {
        constructor(...args) {
          super(...args);
          this.__name = args[1];
          const origPost = this.port.postMessage.bind(this.port);
          this.port.postMessage = (message, ...rest) => {
            if (message?.type === "load") window.__stressProbe.workletLoads += 1;
            if (message?.type === "seek") window.__stressProbe.workletSeeks += 1;
            if (message?.type === "rate") window.__stressProbe.workletRates += 1;
            if (message?.type === "schedule") window.__stressProbe.workletSchedules += 1;
            if (message?.type === "dispose") this.__disposed = true;
            return origPost(message, ...rest);
          };
          if (args[1] !== "waveyard-output-peak") {
            window.__stressProbe.worklets.push(this);
          }
        }
      };
    }
  });

  const session = {
    id: sessionId,
    name: "Stress Test Session",
    currentSessionTrackId: sessionTracks[0].id,
    positionSeconds: 0,
    keyMatchMode: "off",
    keyShifts: {},
    tracks: sessionTracks,
    swaps: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  let swapSeq = 0;

  const libraryRows = tracks.map((item, idx) => ({
    id: item.track.id,
    title: item.track.title,
    artist: item.track.artist,
    album: "",
    durationSeconds: item.track.durationSeconds,
    playCount: 0,
    rating: 0,
    labels: [],
    lastPlayedAt: null,
    addedAt: new Date().toISOString(),
    stemAvailability: { status: "separated", stemCount: 4, stemTypes: types },
    studioProjectId: `stress-proj-${idx}`,
  }));

  await context.route("**/api/assets/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    if (assetDelayMs > 0 && !id.startsWith("a-")) {
      await new Promise((r) => setTimeout(r, assetDelayMs));
    }
    if (fileServerPort && assetFilePaths?.has(id)) {
      return route.continue({ url: `http://127.0.0.1:${fileServerPort}/${encodeURIComponent(id)}` });
    }
    const body = assets?.get(id);
    if (!body) return route.fulfill({ status: 404 });
    const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: "audio/wav",
      body: body.subarray(start, end + 1),
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        "Cache-Control": "no-store",
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${body.length}` } : {}),
      },
    });
  });

  await context.route("**/api/library/tracks", (route) =>
    route.fulfill({ json: { tracks: libraryRows } }),
  );
  await context.route(/\/api\/library\/tracks\/([^/?]+)(?:\?.*)?$/, (route) => {
    const match = route.request().url().match(/\/api\/library\/tracks\/([^/?]+)/);
    const id = match?.[1];
    const donor = tracks.find((t) => t.id === id);
    return route.fulfill({
      json: {
        track: {
          id,
          stems: donor?.stems ?? [],
          analysis: donor?.analysis ?? null,
        },
      },
    });
  });
  await context.route("**/api/library/playlists", (route) => route.fulfill({ json: { playlists: [] } }));
  await context.route("**/api/library/queue", (route) => route.fulfill({ json: { queue: [] } }));
  await context.route(`**/api/library/sessions/${sessionId}**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.postDataJSON();
    if (url.pathname.endsWith("/swaps") && req.method() === "POST") {
      session.swaps = session.swaps.filter(
        (s) => !(s.sessionTrackId === body.sessionTrackId && s.stemType === body.stemType),
      );
      session.swaps.push({
        ...body,
        id: `swap-${++swapSeq}`,
        toStemAssetId: body.toStemAssetId ?? `${body.toTrackId}-${body.stemType}`,
        fromTrackId: tracks[0].id,
        donorTrack: (() => {
          const donor = tracks.find((item) => item.track.id === body.toTrackId);
          return donor ? { ...donor.track, stems: donor.stems, analysis: donor.analysis } : null;
        })(),
        createdAt: new Date().toISOString(),
      });
      return route.fulfill({ json: { session } });
    }
    if (url.pathname.includes("/swaps") && req.method() === "DELETE") {
      const swapId = url.searchParams.get("swapId");
      session.swaps = session.swaps.filter((s) => s.id !== swapId);
      return route.fulfill({ json: { session } });
    }
    return route.fulfill({ json: { session } });
  });

  const expectedAudioCount = sessionTracks[0]?.playback?.assetIds?.length ?? sessionTracks[0]?.stems?.length ?? 0;
  const snapshot = () =>
    page.evaluate((expectedCount) => {
      const mem = performance.memory;
      const activeBuffers = window.__stressProbe.buffers.filter((b) => b.__started && !b.__stopped).length;
      const totalBuffers = window.__stressProbe.buffers.length;
      const activeWorklets = window.__stressProbe.worklets.filter((w) => !w.__disposed).length;
      const audios = [...document.querySelectorAll('[data-role="current"] audio')];
      return {
        usedHeapMiB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(2) : null,
        totalHeapMiB: mem ? +(mem.totalJSHeapSize / 1048576).toFixed(2) : null,
        activeBuffers,
        totalBuffers,
        activeWorklets,
        workletLoads: window.__stressProbe.workletLoads,
        workletSeeks: window.__stressProbe.workletSeeks,
        workletRates: window.__stressProbe.workletRates,
        workletSchedules: window.__stressProbe.workletSchedules,
        decodedCount: window.__stressProbe.decodedCount,
        playing: audios.length === expectedCount && audios.every((a) => !a.paused),
        clock: audios[0]?.currentTime ?? 0,
      };
    }, expectedAudioCount);

  const deck = page.locator('[data-role="current"]');
  const initialize = async () => {
    await page.goto(`http://localhost:80/waveyard/session/${sessionId}`);
    await page.waitForFunction((expectedCount) => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === expectedCount && audio.every((a) => a.readyState === 4);
    }, expectedAudioCount, { timeout: 45_000 });

    await page.getByTestId("session-play").click();
    await page.waitForFunction((expectedCount) => {
      const audio = [...document.querySelectorAll('[data-role="current"] audio')];
      return audio.length === expectedCount && audio.every((a) => !a.paused && a.currentTime > 0.05);
    }, expectedAudioCount, { timeout: 15_000 });
  };
  if (!deferNavigation) await initialize();

  const chooseDonor = async (stemType, donorId) => {
    const t0 = Date.now();
    const candidate = deck.getByTestId(`live-swap-candidate-${stemType}-${donorId}`);
    if (!(await candidate.isVisible())) {
      await deck.getByTestId(`open-live-swap-${stemType}`).click();
      await candidate.waitFor({ state: "visible", timeout: 10_000 });
    }
    const saved = page.waitForResponse(
      (r) => r.url().endsWith("/swaps") && r.request().method() === "POST",
      { timeout: 20_000 },
    );
    await candidate.click();
    await saved;
    return Date.now() - t0;
  };

  const restoreOriginal = async (stemType) => {
    const t0 = Date.now();
    const orig = deck.getByTestId(`restore-live-swap-${stemType}`);
    await orig.waitFor({ state: "visible", timeout: 10_000 });
    const del = page.waitForResponse(
      (r) => r.url().includes("/swaps") && r.request().method() === "DELETE",
      { timeout: 20_000 },
    );
    await orig.click();
    await del;
    return Date.now() - t0;
  };

  const seekTo = async (seconds) => {
    const scrubber = deck.locator('input[type="range"]').first();
    await scrubber.evaluate((input, val) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(val));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, seconds);
  };

  const close = async () => {
    await browser.close();
    if (browserServer) await browserServer.close();
    if (fileServer) await new Promise((resolve) => fileServer.close(resolve));
  };

  return {
    browser,
    browserPid: browserServer?.process().pid ?? null,
    bytesServedByAsset,
    assetRequests,
    close,
    page,
    deck,
    snapshot,
    initialize,
    chooseDonor,
    restoreOriginal,
    seekTo,
    pageErrors,
    consoleErrors,
  };
}

function buildSyntheticFixtures() {
  const assets = new Map();
  const tracks = ["a", "b", "c", "d"].map((id, idx) => {
    const duration = id === "a" ? 90 : 12;
    const stems = types.map((stemType, sIdx) => {
      const key = `${id}-${stemType}`;
      assets.set(key, wav(duration, 120 + idx * 80 + sIdx * 35));
      return { id: key, stemType, engine: "stress-fixture" };
    });
    return {
      id,
      position: idx,
      sourceAssetId: null,
      track: { id, title: `Stress ${id.toUpperCase()}`, artist: "Fixture", durationSeconds: duration },
      stems,
      playback: { kind: "stems", assetIds: stems.map((s) => s.id) },
      stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
      transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
      analysis: {
        bpm: 120,
        bpmConfidence: 0.92,
        beatConfidence: 0.92,
        beatGridMs: Array.from({ length: duration * 2 }, (_, b) => b * 500),
        downbeatConfidence: 0.9,
        downbeatGridMs: Array.from({ length: Math.floor(duration / 2) }, (_, bar) => bar * 2000),
        musicalKey: "A minor",
        keyConfidence: 0.85,
      },
    };
  });
  return { assets, tracks };
}

const results = { timestamp: new Date().toISOString(), scenarios: {} };

if (!realFullSongOnly && !mixCorrectionOnly && !mixCorrectionMemoryOnly && !nativeStreamOnly) {
// === SCENARIO 1: Rapid Swap Storm (Beat Snap ON + 180ms slow network) ===
console.log("=== Scenario 1: Rapid Swap Storm (15 swaps/restores, Beat Snap ON, 180ms network) ===");
{
  const { assets, tracks } = buildSyntheticFixtures();
  const s = await createStressSession({ assets, tracks, assetDelayMs: 180 });
  try {
    const before = await s.snapshot();
    await s.deck.getByLabel("Snap stem changes").selectOption("beat");
    const latencies = [];
    const sequence = [
      ["drums", "b"], ["drums", "c"], ["bass", "b"], ["other", "d"],
      ["drums", "d"], ["bass", "c"], ["drums", "b"], ["other", "b"],
      ["bass", "d"], ["drums", "c"], ["other", "c"], ["bass", "b"],
    ];
    for (const [stem, donor] of sequence) {
      latencies.push(await s.chooseDonor(stem, donor));
      await s.page.waitForTimeout(180);
    }
    // Wait for beats to land
    await s.page.waitForTimeout(900);
    const peak = await s.snapshot();
    // Restore all 3 stems back to Original with Beat Snap ON
    for (const stem of ["drums", "bass", "other"]) {
      latencies.push(await s.restoreOriginal(stem));
      await s.page.waitForTimeout(120);
    }
    await s.page.waitForTimeout(900);
    const after = await s.snapshot();

    assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
    assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
    assert.equal(after.playing, true, "Playback must stay running after 15 rapid swaps/restores");
    assert.equal(after.activeBuffers, 0, `Expected 0 leaked active buffer sources after restoring all stems, got ${after.activeBuffers}`);
    assert.ok(peak.activeBuffers <= 3, `Expected <=3 active donors at peak, got ${peak.activeBuffers}`);

    results.scenarios.rapidSwapStorm = {
      operations: latencies.length,
      p50Ms: +percentile(latencies, 0.5).toFixed(1),
      p95Ms: +percentile(latencies, 0.95).toFixed(1),
      maxMs: Math.max(...latencies),
      before,
      peak,
      after,
    };
    console.log("PASS Scenario 1:", JSON.stringify(results.scenarios.rapidSwapStorm));
  } finally {
    await s.browser.close();
  }
}

// === SCENARIO 2: Multi-Stem + Pitch-Lock + Speed Sweeps + Rapid Seeks ===
console.log("\n=== Scenario 2: Multi-Stem + Pitch-Lock + Speed Sweeps + Rapid Seeks ===");
{
  const { assets, tracks } = buildSyntheticFixtures();
  const s = await createStressSession({ assets, tracks, assetDelayMs: 40 });
  try {
    const before = await s.snapshot();
    await s.deck.getByLabel("Snap stem changes").selectOption("beat");
    await s.chooseDonor("drums", "b");
    await s.chooseDonor("bass", "c");
    await s.chooseDonor("other", "d");
    await s.page.waitForTimeout(900);

    // Enable Pitch Lock while 3 donors are playing!
    const pitchBtn = s.page.getByTestId("session-pitch-lock");
    await pitchBtn.click();
    await s.page.waitForFunction(() => window.__stressProbe.workletLoads >= 3, null, { timeout: 15_000 });

    // Sweep playback speed & fire rapid seeks
    const speedSlider = s.page.getByTestId("session-playback-speed");
    for (const rate of [0.9, 1.15, 0.85, 1.0]) {
      await speedSlider.evaluate((el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, String(val));
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }, rate);
      await s.page.waitForTimeout(120);
    }
    for (const pos of [15, 42, 8, 63, 25, 50]) {
      await s.seekTo(pos);
      await s.page.waitForTimeout(110);
    }
    const mid = await s.snapshot();

    for (const stem of ["drums", "bass", "other"]) {
      await s.restoreOriginal(stem);
    }
    await s.page.waitForTimeout(900);
    const after = await s.snapshot();

    assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
    assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
    assert.equal(after.playing, true, "Playback must survive pitch-lock + speed sweeps + 6 rapid seeks");
    assert.equal(after.activeWorklets, 0, `Expected 0 leaked worklets after restoring all stems, got ${after.activeWorklets}`);
    assert.equal(after.activeBuffers, 0, `Expected 0 leaked buffers after restoring all stems, got ${after.activeBuffers}`);

    results.scenarios.pitchLockSpeedSeekThrash = { before, mid, after };
    console.log("PASS Scenario 2:", JSON.stringify(results.scenarios.pitchLockSpeedSeekThrash));
  } finally {
    await s.browser.close();
  }
}
}

if (mixCorrectionOnly) {
  console.log("=== Scenario: Hidden correction follows session isolation and fader state ===");
  const { assets, tracks } = buildSyntheticFixtures();
  const correctionId = "a-mix-correction";
  assets.set(correctionId, wav(90, 900, 1000 / 32767));
  tracks[0].mixCorrectionAssetId = correctionId;
  tracks[0].playback.assetIds.push(correctionId);
  const s = await createStressSession({ assets, tracks });
  try {
    await s.page.waitForFunction(() => {
      const audios = [...document.querySelectorAll('[data-role="current"] audio')];
      return audios.length === 5 && audios.every((audio) => audio.readyState === 4);
    }, null, { timeout: 30_000 });
    const correction = s.deck.locator('audio[data-waveyard-asset-url$="/a-mix-correction"]');
    const correctionGain = () => s.page.evaluate(() => {
      const mediaSource = window.__stressProbe.mediaSources.find((source) =>
        source.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
      return mediaSource?.__inputNode?.__nextNode?.gain?.value ?? null;
    });
    assert.equal(await correction.getAttribute("aria-hidden"), "true");
    assert.equal(await correction.evaluate((audio) => audio.tabIndex), -1);
    await s.page.waitForFunction(() => {
      const source = window.__stressProbe.mediaSources.find((node) =>
        node.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
      return source?.__inputNode?.__nextNode?.gain?.value === 1;
    }, null, { timeout: 5_000 });

    await s.deck.getByTestId("quick-isolate-vocals").click();
    await s.page.waitForFunction(
      () => {
        const source = window.__stressProbe.mediaSources.find((node) =>
          node.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
        return source?.__inputNode?.__nextNode?.gain?.value === 0;
      },
      null,
      { timeout: 5_000 },
    );
    const isolatedGain = await correctionGain();
    await s.deck.getByTestId("quick-isolate-vocals").click();
    await s.page.waitForFunction(
      () => {
        const source = window.__stressProbe.mediaSources.find((node) =>
          node.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
        return source?.__inputNode?.__nextNode?.gain?.value === 1;
      },
      null,
      { timeout: 5_000 },
    );

    const vocalLevel = s.deck.getByLabel("vocals level, current deck");
    await vocalLevel.evaluate((input) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "0.7");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await s.page.waitForFunction(
      () => {
        const source = window.__stressProbe.mediaSources.find((node) =>
          node.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
        return source?.__inputNode?.__nextNode?.gain?.value === 0;
      },
      null,
      { timeout: 5_000 },
    );
    const adjustedFaderGain = await correctionGain();
    await s.deck.getByRole("button", { name: "Restore all current stems" }).click();
    await s.page.waitForFunction(
      () => {
        const source = window.__stressProbe.mediaSources.find((node) =>
          node.__media?.dataset.waveyardAssetUrl?.endsWith("/a-mix-correction"));
        return source?.__inputNode?.__nextNode?.gain?.value === 1;
      },
      null,
      { timeout: 5_000 },
    );
    const restoredGain = await correctionGain();
    assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
    assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
    results.scenarios.mixCorrectionIsolationAndFader = {
      hiddenFromAccessibilityTree: await correction.getAttribute("aria-hidden") === "true",
      initialGain: 1,
      isolatedGain,
      adjustedFaderGain,
      restoredGain,
    };
    console.log("PASS Scenario:", JSON.stringify(results.scenarios.mixCorrectionIsolationAndFader));
  } finally {
    await s.close();
  }
}

if (mixCorrectionMemoryOnly) {
  console.log("=== Scenario: Real full-length browser memory, four stems vs hidden correction ===");
  const stemDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/another-one-stems");
  const stemPaths = new Map(types.map((stem) => [`a-${stem}`, path.join(stemDir, `${stem}-estimate.wav`)]));
  const correctionPath = path.join(stemDir, "mix-correction-memory-fixture.wav");
  for (const requiredPath of [...stemPaths.values(), correctionPath]) {
    assert.ok(existsSync(requiredPath), `Missing memory fixture: ${requiredPath}`);
  }

  const runArm = async (withCorrection, repetition) => {
    const assetFilePaths = new Map(stemPaths);
    const playbackAssetIds = types.map((stem) => `a-${stem}`);
    const track = {
      id: "a",
      position: 0,
      sourceAssetId: null,
      track: { id: "a", title: "Another One Bites the Dust", artist: "Queen", durationSeconds: 222.67 },
      stems: types.map((stemType) => ({ id: `a-${stemType}`, stemType, engine: "waveyard-four-stem-local" })),
      playback: { kind: "stems", assetIds: playbackAssetIds },
      stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
      transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
      analysis: {
        bpm: 110, bpmConfidence: 0.92, beatConfidence: 0.92,
        beatGridMs: Array.from({ length: 446 }, (_, beat) => beat * 500),
        downbeatConfidence: 0.9,
        downbeatGridMs: Array.from({ length: 112 }, (_, bar) => bar * 2000),
        musicalKey: "C minor", keyConfidence: 0.85,
      },
    };
    if (withCorrection) {
      assetFilePaths.set("a-mix-correction", correctionPath);
      track.mixCorrectionAssetId = "a-mix-correction";
      track.playback.assetIds.push("a-mix-correction");
    }
    const s = await createStressSession({
      assets: new Map(),
      assetFilePaths,
      tracks: [track],
      captureProcessMemory: true,
      deferNavigation: true,
    });
    const sampler = startBrowserMemorySampler(s.browserPid);
    try {
      assert.ok(s.browserPid, "Chromium process PID must be available for RSS/PSS sampling.");
      const beforeLoad = browserProcessMemory(s.browserPid);
      assert.ok(beforeLoad?.processCount > 0, "Chromium process tree must be measurable.");
      await s.initialize();
      const expectedCount = withCorrection ? 5 : 4;
      const audioReady = await s.snapshot();
      await s.page.waitForFunction((count) => {
        const audio = [...document.querySelectorAll('[data-role="current"] audio')];
        return audio.length === count
          && audio.every((item) => item.readyState === 4 && !item.paused && item.currentTime > 0.05);
      }, expectedCount, { timeout: 15_000 });
      await s.page.waitForTimeout(10_000);
      const duringPlayback = await s.snapshot();
      const mediaDetails = await s.page.evaluate(() =>
        [...document.querySelectorAll('[data-role="current"] audio')].map((item) => ({
          id: item.dataset.waveyardAssetUrl?.split("/").at(-1) ?? null,
          durationSeconds: Number.isFinite(item.duration) ? +item.duration.toFixed(3) : null,
          readyState: item.readyState,
          currentTimeSeconds: +item.currentTime.toFixed(2),
          paused: item.paused,
        })),
      );
      assert.equal(mediaDetails.length, expectedCount, "Each arm loads its expected full-length audio assets.");
      assert.ok(mediaDetails.every((item) => item.readyState === 4 && (item.durationSeconds ?? 0) > 220),
        `All audio assets must have full-length metadata: ${JSON.stringify(mediaDetails)}`);
      assert.ok(mediaDetails.every((item) => item.currentTimeSeconds >= 8 && !item.paused),
        `Every layer must continue playing through the steady-state sample: ${JSON.stringify(mediaDetails)}`);
      const fileBytesServed = Object.fromEntries(s.bytesServedByAsset);
      assert.ok([...assetFilePaths.keys()].every((id) => (fileBytesServed[id] ?? 0) > 0),
        `Every requested full-length file must be served: ${JSON.stringify(fileBytesServed)}`);
      assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
      assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
      const processMemory = sampler.stop();
      return {
        repetition,
        beforeLoad,
        correctionLoaded: withCorrection,
        audioElements: expectedCount,
        mediaDetails,
        fileBytesServed,
        correctionHidden: withCorrection
          ? await s.page.locator('audio[data-waveyard-asset-url$="/a-mix-correction"]').getAttribute("aria-hidden") === "true"
          : null,
        readySnapshot: audioReady,
        playingSnapshot: duringPlayback,
        browserProcessMemory: processMemory,
        pageErrors: s.pageErrors,
        consoleErrors: s.consoleErrors,
      };
    } finally {
      await s.close();
    }
  };

  const measurements = [];
  for (let repetition = 1; repetition <= 2; repetition += 1) {
    const order = repetition % 2 === 1 ? [false, true] : [true, false];
    for (const withCorrection of order) {
      measurements.push(await runArm(withCorrection, repetition));
    }
  }
  const arms = {
    fourStems: measurements.filter((measurement) => !measurement.correctionLoaded),
    fourStemsPlusCorrection: measurements.filter((measurement) => measurement.correctionLoaded),
  };
  const median = (values) => {
    const sorted = values.slice().sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return +(sorted.length % 2
      ? sorted[middle]
      : ((sorted[middle - 1] + sorted[middle]) / 2)).toFixed(2);
  };
  const summary = Object.fromEntries(Object.entries(arms).map(([name, armMeasurements]) => [
    name,
    {
      repetitions: armMeasurements.length,
      medianPeakProcessRssMiB: median(armMeasurements.map((measurement) => measurement.browserProcessMemory.peakRssMiB)),
      medianPeakProcessPssMiB: median(armMeasurements.map((measurement) => measurement.browserProcessMemory.peakPssMiB)),
      medianPeakJsHeapMiB: median(armMeasurements.map((measurement) => measurement.playingSnapshot.usedHeapMiB)),
      processMemorySamples: armMeasurements.map((measurement) => measurement.browserProcessMemory),
    },
  ]));
  const hashFile = (filePath) => createHash("sha256").update(readFileSync(filePath)).digest("hex");
  results.scenarios.realFullLengthCorrectionMemory = {
    browser: "Chromium from CHROMIUM_PATH or /repl/tools/bin/chromium; process tree measured through launchServer PID",
    source: "222.67-second, 44.1 kHz stereo PCM16 Waveyard-separated Queen stems",
    correctionFixture: {
      method: "Source minus the four matched Waveyard stems, resampled to 44.1 kHz; memory fixture only, not a new quality claim.",
      sha256: hashFile(correctionPath),
      bytes: statSync(correctionPath).size,
    },
    inputs: Object.fromEntries([...stemPaths].map(([id, filePath]) => [id, {
      bytes: statSync(filePath).size,
      sha256: hashFile(filePath),
    }])),
    methodology: "Two paired repetitions in alternating arm order; fresh Chromium process per run; sample starts before navigation and samples process-tree RSS/PSS every 50 ms. JS heap is reported separately. Audio loaded from uncached local file responses and played for 10 seconds.",
    summary,
    measurements,
    processTreeDeltaMiB: {
      exploratoryMedianPeakRssMiB: +(
        summary.fourStemsPlusCorrection.medianPeakProcessRssMiB
        - summary.fourStems.medianPeakProcessRssMiB
      ).toFixed(2),
      exploratoryMedianPeakPssMiB: +(
        summary.fourStemsPlusCorrection.medianPeakProcessPssMiB
        - summary.fourStems.medianPeakProcessPssMiB
      ).toFixed(2),
    },
    interpretationLimit: "Two repetitions are exploratory, not a statistically robust memory estimate. HTML audio readyState and file-server byte counts do not prove the browser retains every decoded PCM sample; PSS is the primary process metric, RSS is secondary, and neither is physical RAM for all system processes.",
  };
  console.log("PASS Real full-length correction memory comparison:", JSON.stringify(results.scenarios.realFullLengthCorrectionMemory));
}

if (!mixCorrectionOnly && !mixCorrectionMemoryOnly && !nativeStreamOnly) {
// === SCENARIO 3: Real 3.5-Minute (37–38 MB) Separated Song Stems in Chromium ===
console.log("\n=== Scenario 3: Real 3.5-Min (37–38 MB) Separated Song Stem Swap in Chromium ===");
{
  const ewfDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/earth-wind-fire-stems");
  const queenDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/another-one-stems");
  if (existsSync(path.join(ewfDir, "drums-estimate.wav")) && existsSync(path.join(queenDir, "drums-estimate.wav"))) {
    const assetFilePaths = new Map();
    for (const stem of types) {
      assetFilePaths.set(`a-${stem}`, path.join(ewfDir, `${stem}-estimate.wav`));
      assetFilePaths.set(`b-${stem}`, path.join(queenDir, `${stem}-estimate.wav`));
    }
    const mkTrack = (id, title, bpm, duration) => ({
      id,
      position: id === "a" ? 0 : 1,
      sourceAssetId: null,
      track: { id, title, artist: "Real Separated Stems", durationSeconds: duration },
      stems: types.map((stemType) => ({ id: `${id}-${stemType}`, stemType, engine: "waveyard-four-stem-local" })),
      playback: { kind: "stems", assetIds: types.map((stemType) => `${id}-${stemType}`) },
      stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
      transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
      analysis: {
        bpm,
        bpmConfidence: 0.92,
        beatConfidence: 0.92,
        beatGridMs: Array.from({ length: Math.floor(duration * 2) }, (_, b) => b * 500),
        downbeatConfidence: 0.9,
        downbeatGridMs: Array.from({ length: Math.floor(duration / 2) }, (_, bar) => bar * 2000),
        musicalKey: "A major",
        keyConfidence: 0.85,
      },
    });
    const tracks = [
      mkTrack("a", "Real Song A (215s)", 126, 215),
      mkTrack("b", "Real Song B (216s)", 110, 216),
    ];
    const s = await createStressSession({ assets: new Map(), assetFilePaths, tracks, assetDelayMs: 0 });
    try {
      const before = await s.snapshot();
      await s.deck.getByLabel("Snap stem changes").selectOption("beat");
      const candidate = s.deck.getByTestId("live-swap-candidate-drums-b");
      await s.deck.getByTestId("open-live-swap-drums").click();
      await candidate.waitFor({ state: "visible", timeout: 10_000 });
      const saved = s.page.waitForResponse(
        (response) => response.url().endsWith("/swaps") && response.request().method() === "POST",
        { timeout: 20_000 },
      );
      const tSwapStart = Date.now();
      await candidate.click();
      await saved;
      await s.page.waitForFunction(
        () => window.__stressProbe.buffers.some((b) => b.__started && b.__inputNode && b.__inputNode.gain.value > 0.9),
        null,
        { timeout: 30_000 },
      );
      const realFullSongSwapToAudibleMs = Date.now() - tSwapStart;
      await s.page.waitForFunction(
        () => window.__stressProbe.liveStemTimings.some((item) => item.assetUrl.includes("/b-drums")),
        null,
        { timeout: 5_000 },
      );
      const liveTimingEvents = await s.page.evaluate(() => window.__stressProbe.liveStemTimings);
      const liveTiming = liveTimingEvents.findLast((item) => item.assetUrl.includes("/b-drums")) ?? null;
      assert.ok(liveTiming, `The real-song live swap reports its download, decode, and tempo-match stages: ${JSON.stringify(liveTimingEvents)}`);
      for (const field of ["selectionToAudibleMs", "downloadMs", "decodeMs", "tempoMatchMs", "transferBytes"]) {
        assert.ok(Number.isFinite(liveTiming[field]) && liveTiming[field] >= 0,
          `The real-song swap reports a finite ${field}: ${JSON.stringify(liveTiming)}`);
      }
      const during = await s.snapshot();

      // Seek 2 minutes into the 3.5-minute song
      await s.seekTo(120);
      await s.page.waitForTimeout(300);
      const afterSeek = await s.snapshot();

      await s.restoreOriginal("drums");
      await s.page.waitForTimeout(900);
      const afterRestore = await s.snapshot();
      console.log("REAL_FULL_SONG_MEASUREMENTS", JSON.stringify({
        realFullSongSwapToAudibleMs,
        liveTiming,
        before,
        during,
        afterSeek,
        afterRestore,
      }));

      assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
      assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
      assert.equal(afterRestore.playing, true, "Real 3.5-minute song must stay playing through swap, 120s seek, and restore");
      assert.equal(afterRestore.activeBuffers, 0, `Expected 0 leaked buffers after restoring real 3.5-min donor, got ${afterRestore.activeBuffers}`);

      results.scenarios.realFullLengthSongSwap = {
        realFullSongSwapToAudibleMs,
        liveTiming,
        before,
        during,
        afterSeek,
        afterRestore,
      };
      console.log("PASS Scenario 3:", JSON.stringify(results.scenarios.realFullLengthSongSwap));
    } finally {
      await s.close();
    }
  } else {
    console.log("SKIP Scenario 3: real stems not present");
  }
}
}

if (nativeStreamOnly) {
  console.log("=== Scenario: Real full-length native-tempo PCM16 live stream ===");
  const stemDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/another-one-stems");
  const assetFilePaths = new Map();
  for (const stem of types) {
    const filePath = path.join(stemDir, `${stem}-estimate.wav`);
    assert.ok(existsSync(filePath), `Missing real PCM16 fixture: ${filePath}`);
    assetFilePaths.set(`a-${stem}`, filePath);
    // Use a second session track identity for the same source recording. This
    // isolates stream mechanics from musical mismatch and WSOLA processing.
    assetFilePaths.set(`b-${stem}`, filePath);
  }
  const mkTrack = (id, title) => ({
    id,
    position: id === "a" ? 0 : 1,
    sourceAssetId: null,
    track: { id, title, artist: "Queen", durationSeconds: 222.67 },
    stems: types.map((stemType) => ({ id: `${id}-${stemType}`, stemType, engine: "waveyard-four-stem-local" })),
    playback: { kind: "stems", assetIds: types.map((stemType) => `${id}-${stemType}`) },
    stemMix: { vocals: 1, drums: 1, bass: 1, other: 1 },
    transition: { mode: "manual", crossfadeSeconds: 2, keepStems: [] },
    analysis: {
      bpm: 110,
      bpmConfidence: 0.92,
      beatConfidence: 0.92,
      beatGridMs: Array.from({ length: 450 }, (_, beat) => beat * (60_000 / 110)),
      downbeatConfidence: 0.9,
      downbeatGridMs: Array.from({ length: 112 }, (_, bar) => bar * (240_000 / 110)),
      musicalKey: "A major",
      keyConfidence: 0.85,
    },
  });
  const tracks = [mkTrack("a", "Another One Bites the Dust A"), mkTrack("b", "Another One Bites the Dust B")];
  const assetChunkDelayMs = 40;
  const s = await createStressSession({
    assetFilePaths,
    tracks,
    sessionTracks: [tracks[0]],
    assetDelayMs: 0,
    assetChunkDelayMs,
  });
  try {
    const before = await s.snapshot();
    const bytesBeforeSelection = s.bytesServedByAsset.get("b-drums") ?? 0;
    await s.deck.getByLabel("Snap stem changes").selectOption("off");
    const candidate = s.deck.getByTestId("live-swap-candidate-drums-b");
    await s.deck.getByTestId("open-live-swap-drums").click();
    await candidate.waitFor({ state: "visible", timeout: 10_000 });
    const saved = s.page.waitForResponse(
      (response) => response.url().endsWith("/swaps") && response.request().method() === "POST",
      { timeout: 20_000 },
    );
    const candidateClickAt = Date.now();
    await candidate.click();
    await saved;
    const bytesAfterSelectionSave = s.bytesServedByAsset.get("b-drums") ?? 0;
    await s.page.waitForFunction(
      () => window.__stressProbe.liveStemTimings.some((item) => item.assetUrl.includes("/b-drums")),
      null,
      { timeout: 10_000 },
    );
    const liveTimingEvents = await s.page.evaluate(() => window.__stressProbe.liveStemTimings);
    const liveTiming = liveTimingEvents.findLast((item) => item.assetUrl.includes("/b-drums")) ?? null;
    assert.ok(liveTiming, `The native-tempo real-donor swap reports timing: ${JSON.stringify(liveTimingEvents)}`);
    assert.equal(liveTiming.source, "stream", `Expected media streaming, got ${JSON.stringify(liveTiming)}`);
    assert.equal(liveTiming.downloadMs, null);
    assert.equal(liveTiming.decodeMs, null);
    assert.equal(liveTiming.tempoMatchMs, null);
    const streamState = await s.page.evaluate(() => {
      const source = window.__stressProbe.mediaSources.find((item) =>
        item.__media?.src.includes("/b-drums"));
      return {
        sourceConnected: Boolean(source?.__inputNode),
        paused: source?.__media?.paused ?? null,
        currentTime: source?.__media?.currentTime ?? null,
        decodedCount: window.__stressProbe.decodedCount,
      };
    });
    const bytesServedAtAudible = Object.fromEntries(s.bytesServedByAsset);
    const donorPath = assetFilePaths.get("b-drums");
    const donorBytes = bytesServedAtAudible["b-drums"] ?? 0;
    const donorFileBytes = statSync(donorPath).size;
    assert.ok(streamState.sourceConnected, "The donor is routed through a WebAudio media source");
    assert.equal(streamState.paused, false, "The donor media element is playing");
    assert.ok(Number.isFinite(streamState.currentTime) && streamState.currentTime > 0);
    assert.equal(streamState.decodedCount, before.decodedCount, "The streaming donor is not decoded into an AudioBuffer");
    assert.ok(
      donorBytes < donorFileBytes,
      `The donor should begin before the throttled WAV finishes (${donorBytes}/${donorFileBytes} bytes)`,
    );
    const candidateClickToAudibleMs = Date.now() - candidateClickAt;

    await s.seekTo(60);
    await s.page.waitForTimeout(300);
    const afterSeek = await s.page.evaluate(() => {
      const source = window.__stressProbe.mediaSources.find((item) =>
        item.__media?.src.includes("/b-drums"));
      return { currentTime: source?.__media?.currentTime ?? null, paused: source?.__media?.paused ?? null };
    });
    assert.equal(afterSeek.paused, false, "The streamed donor remains audible after a session seek");
    assert.ok(Number.isFinite(afterSeek.currentTime) && afterSeek.currentTime > 0);
    await s.restoreOriginal("drums");
    await s.page.waitForTimeout(900);
    const afterRestore = await s.snapshot();
    assert.equal(s.pageErrors.length, 0, `Page errors: ${s.pageErrors.join("; ")}`);
    assert.equal(s.consoleErrors.length, 0, `Console errors: ${s.consoleErrors.join("; ")}`);
    assert.equal(afterRestore.playing, true);
    const report = {
      candidateClickToAudibleMs,
      liveTiming,
      streamState,
      bytesBeforeSelection,
      bytesAfterSelectionSave,
      bytesServedAtAudible: donorBytes,
      requestsAtAudible: s.assetRequests.get("b-drums") ?? [],
      donorFileBytes,
      bytesWerePartialAtAudible: donorBytes < donorFileBytes,
      transferThrottle: `${assetChunkDelayMs}ms per 64 KiB chunk for donor media`,
      before,
      afterSeek,
      afterRestore,
    };
    results.scenarios.realFullLengthNativeTempoStream = report;
    console.log("PASS Native stream scenario:", JSON.stringify(report));
  } finally {
    await s.close();
  }
}

const outDir = path.join(workspaceRoot, "generated-artifacts/waveyard-stress");
mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "browser-stress-report.json");
writeFileSync(outPath, JSON.stringify(results, null, 2));
console.log("\nALL BROWSER STRESS SCENARIOS PASSED! Wrote", outPath);
