// Isolated live duet acceptance. Inputs are audio, never the answer key.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { checksumFile } from "../audio";
import { DESKTOP_ANALYSIS_ENGINE_VERSION } from "../types/analysis-provenance";
import { getStorage } from "../storage";

process.env.NODE_ENV = "test";
process.env.ARENA_DESKTOP_MODE = "0";
delete process.env.DATABASE_URL;
delete process.env.WAVEYARD_STORAGE_DIR;
delete process.env.REDIS_URL;
function findWorkspaceRoot(start) {
  let directory = path.resolve(start);
  while (true) {
    if (existsSync(path.join(directory, "pnpm-workspace.yaml"))) return directory;
    const parent = path.dirname(directory);
    if (parent === directory)
      throw new Error("Could not locate pnpm-workspace.yaml from the Waveyard service test.");
    directory = parent;
  }
}

const repoRoot = findWorkspaceRoot(path.dirname(fileURLToPath(import.meta.url)));
const arenaRoot = path.join(repoRoot, "lib", "arena");

let db;
let schema;
let pool;
let client = null;
let postgresProcess = null;
let root = null;
let dataDir = null;

function embeddedBinary(name) {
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

function freePort() {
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

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "waveyard-library-test-"));
  dataDir = path.join(root, "pgdata");
  const storageDir = path.join(root, "storage");
  mkdirSync(storageDir, { recursive: true });
  const port = await freePort();

  // --- boot the real embedded cluster (mirrors desktop/runtime) ---
  const pwFile = path.join(root, ".pw");
  writeFileSync(pwFile, "arena-test", { mode: 0o600 });
  const init = spawnSync(
    embeddedBinary("initdb"),
    ["-D", dataDir, "-U", "arena", "--pwfile", pwFile, "-E", "UTF8", "--locale", "C", "-A", "scram-sha-256"],
    { encoding: "utf8", timeout: 120_000 },
  );
  rmSync(pwFile, { force: true });
  if (init.status !== 0)
    throw new Error(
      `initdb failed (${init.status}): ${(init.stdout ?? "") + (init.stderr ?? "")}`.slice(0, 2000),
    );

  postgresProcess = spawn(
    embeddedBinary("postgres"),
    [
      "-D",
      dataDir,
      "-p",
      String(port),
      "-h",
      "127.0.0.1",
      "-F",
      // The system PostgreSQL fallback may have no /run/postgresql directory;
      // these tests connect over TCP, so disable its unused Unix socket.
      "-c",
      "unix_socket_directories=",
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );

  // Retry-safe readiness (Windows acceptance fix on 9431870): a pg Client
  // that failed to connect can NEVER be reused, so every attempt builds a
  // fresh one. Contract enforced by pg-readiness.test.ts.
  const { Client } = await import("pg");
  const { waitForPostgresReady } = await import("./pg-readiness");
  await waitForPostgresReady({
    createClient: () =>
      new Client({ connectionString: `postgresql://arena:arena-test@127.0.0.1:${port}/postgres` }),
    useConnectedClient: async (admin) => {
      await admin.query("create database arena_library_test");
    },
  });

  client = new Client({
    connectionString: `postgresql://arena:arena-test@127.0.0.1:${port}/arena_library_test`,
  });
  await client.connect();
  const { migrate } = await import("../../../../../../desktop/database.mjs");
  await migrate(client, path.join(arenaRoot, "desktop-migrations"));
  // --- env BEFORE any app module import (db reads DATABASE_URL at load) ---
  process.env.DATABASE_URL = `postgresql://arena:arena-test@127.0.0.1:${port}/arena_library_test`;
  process.env.WAVEYARD_STORAGE_DIR = path.join(storageDir, "objects");

  db = await import("@workspace/db");
  schema = await import("@workspace/db/waveyardSchema");
  pool = db.pool;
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
    spawnSync(embeddedBinary("pg_ctl"), ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], {
      timeout: 30_000,
    });
  }
  if (postgresProcess !== null && postgresProcess.exitCode === null) {
    postgresProcess.kill();
  }
  if (root !== null) rmSync(root, { recursive: true, force: true });
});

import { createRequire } from "node:module";
const input = path.join(repoRoot, "generated-artifacts/waveyard-duet");
const out = path.join(input, Date.now().toString());
mkdirSync(out, { recursive: true });
console.log(out);
test("automatic live duet", async () => {
  const sessions = await import("./session-service");
  const port = await freePort(),
    base = "http://127.0.0.1:" + port,
    app = path.join(repoRoot, "artifacts/arenaforge");
  process.env.PORT = String(port);
  process.env.BASE_PATH = "/";
  process.env.LOG_LEVEL = "warn";
  const apiFile = path.join(repoRoot, "artifacts/api-server/src/app.ts");
  const resolved = createRequire(apiFile).resolve("@workspace/arena/lib/waveyard/worker-local/sections");
  assert.equal(
    realpathSync(resolved),
    realpathSync(path.join(arenaRoot, "src/lib/waveyard/worker-local/sections.ts")),
  );
  const build = {
    head: spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).stdout.trim(),
    hashes: {},
  };
  const record = (file) => {
    build.hashes[path.relative(repoRoot, file)] = createHash("sha256")
      .update(readFileSync(file))
      .digest("hex");
  };
  [
    apiFile,
    resolved,
    path.join(path.dirname(resolved), "section-rhythm.ts"),
    path.join(arenaRoot, "src/lib/waveyard/library/session-service.ts"),
  ].forEach(record);
  const api = (await import(pathToFileURL(apiFile).href)).default;
  const server = api.listen(port, "127.0.0.1");
  let vite, browser;
  try {
    const req = createRequire(path.join(app, "package.json"));
    const { createServer: startVite } = await import(pathToFileURL(req.resolve("vite")).href);
    vite = await startVite({
      root: app,
      server: {
        host: "127.0.0.1",
        port,
        middlewareMode: true,
        hmr: false,
        fs: { allow: [repoRoot, path.resolve(req.resolve("vite/package.json"), "../../../..")] },
      },
    });
    api.use(vite.middlewares);
    const ownerId = (await import("../local-context")).LOCAL_OWNER_ID;
    const { provisionDesktopVocalAnalysis, handleSourceAnalysisJob } =
      await import("../worker-local/analysis");
    const { handleVocalAnalysisJob } = await import("../worker-local/stem-analysis");
    const { handleSectionAnalysisJob } = await import("../worker-local/sections");
    const { getLocalJobBroker } = await import("../worker-local/broker");
    const { SOURCE_SECTION_ANALYSIS_QUEUE } = await import("../queue");
    const broker = getLocalJobBroker();
    broker.register(SOURCE_SECTION_ANALYSIS_QUEUE, handleSectionAnalysisJob);
    const list = [];
    const files = ["Paper Lanterns", "River Glass"];
    for (const [i, file] of files.entries()) {
      const side = i ? "B" : "A",
        filename = file + ".wav",
        filePath = path.join(input, side, filename);
      process.env.ARENA_DESKTOP_MODE = "0";
      const form = new FormData();
      form.append("file", new File([readFileSync(filePath)], filename, { type: "audio/wav" }));

      const res = await fetch(base + "/api/library/tracks", {
        method: "POST",
        headers: { origin: base },
        body: form,
      });
      console.log("upload", side, res.status);
      if (res.status !== 201) throw Error(res.status + " " + (await res.text()));
      const { track } = await res.json();
      process.env.ARENA_DESKTOP_MODE = "1";
      const [row] = await db.db.select().from(schema.tracks).where(eq(schema.tracks.id, track.id));
      const [source] = await db.db
        .select()
        .from(schema.sourceAssets)
        .where(eq(schema.sourceAssets.id, row.sourceAssetId));

      assert.equal(source.checksumSha256, await checksumFile(filePath));
      // Substitute clean, authored stems at the separation boundary only.
      const [job] = await db.db
        .update(schema.processingJobs)
        .set({
          status: "complete",
          stage: "complete",
          completedAt: new Date(),
          metadata: JSON.stringify({ sourceChecksumSha256: source.checksumSha256 }),
        })
        .where(eq(schema.processingJobs.sourceAssetId, source.id))
        .returning();
      for (const [j, stemType] of ["vocals", "drums", "bass", "other", "mix-correction"].entries()) {
        const wav = path.join(
            j === 4 ? out : path.join(input, side),
            j === 4 ? side + "-mix-correction.wav" : stemType + ".wav",
          ),
          storageKey = "lab/" + side + "/" + stemType + ".wav";
        if (j === 4) {
          // Source WAVs and four stems are frame-aligned canonical PCM16.
          const residual = readFileSync(filePath);
          for (const name of ["drums", "bass", "other", "vocals"]) {
            const stem = readFileSync(path.join(input, side, name + ".wav"));
            assert.equal(stem.length, residual.length);
            for (let k = 44; k < stem.length; k += 2)
              residual.writeUInt16LE((residual.readInt16LE(k) - stem.readInt16LE(k)) & 65535, k);
          }
          assert.ok(residual.subarray(44).every((v) => !v));
          writeFileSync(wav, residual);
        }
        await getStorage().putFile(storageKey, wav, "audio/wav");
        const [stem] = await db.db
          .insert(schema.stemAssets)
          .values({
            projectId: source.projectId,
            sourceAssetId: source.id,
            separationJobId: job.id,
            stemType,
            engine: j === 4 ? "waveyard-source-residual" : "original-multitrack",
            model: j === 4 ? "source-minus-separated-stems" : "clean-stems",
            modelVersion: "1",
            storageKey,
            checksumSha256: await checksumFile(wav),
            durationSeconds: source.durationSeconds,
            sampleRate: 44100,
            channels: 2,
            codec: "pcm_s16le",
            format: "wav",
            fileSizeBytes: statSync(wav).size,
          })
          .returning();
        if (j === 0)
          await provisionDesktopVocalAnalysis(source, stem, {
            enqueue: async (p) => handleVocalAnalysisJob({ ...p }),
          });
      }
      const { DESKTOP_ANALYSIS_ENGINE } = await import("../types/analysis-provenance");
      const [sa] = await db.db
        .insert(schema.sourceAnalyses)
        .values({
          projectId: source.projectId,
          sourceAssetId: source.id,
          status: "queued",
          stage: "queued",
          analysisEngine: DESKTOP_ANALYSIS_ENGINE,
          analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
          sourceChecksumSha256: source.checksumSha256,
          idempotencyKey: "test-" + side,
        })
        .returning();
      await handleSourceAnalysisJob({ ...sa, sourceAnalysisId: sa.id });
      await broker.drain(60000);
      const a = await sessions.sessionTrackAnalysis(ownerId, track.id);
      console.log(
        side,
        a?.bpm,
        a?.beatConfidence,
        a?.voicedPhraseStartsMs?.length,
        a?.sections?.map((s) => [
          s.startMs,
          s.endMs,
          s.structuralConfidence,
          s.passageFingerprint?.rollingWindows?.value?.length,
        ]),
      );
      const rows = await db.db
        .select()
        .from(schema.sourceSections)
        .where(eq(schema.sourceSections.sourceAssetId, source.id));
      console.log(
        "db",
        source.durationSeconds,
        rows.map((x) => [x.startMs, x.endMs, x.startBeatIndex, x.endBeatIndex]),
      );
      writeFileSync(path.join(out, side + "-sections.json"), JSON.stringify(rows));

      writeFileSync(path.join(out, side + "-measured.json"), JSON.stringify(a));
      list.push(track);
    }

    const { chromium } = createRequire(path.join(repoRoot, "artifacts/api-server/package.json"))(
      "playwright-core",
    );
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      args: ["--autoplay-policy=no-user-gesture-required"],
    });
    const mode = "live",
      cfg = JSON.parse(readFileSync(path.join(input, "controls.json"), "utf8").replace(/^\uFEFF/, ""));
    const { start, choose, restore, finish } = cfg;
    const [a, b] = list;
    const { id } = await sessions.createSession(ownerId, "Vocal comparison " + mode);
    const {
      tracks: [lead],
    } = await sessions.addTrackToSession({ ownerId, sessionId: id, trackId: a.id });
    await sessions.addTrackToSession({ ownerId, sessionId: id, trackId: b.id });
    await sessions.updateSessionTrack(ownerId, id, lead.id, { playbackPreference: "stems" });
    const saved = await sessions.saveSessionState(ownerId, id, lead.id, start);
    console.log(
      "mode",
      mode,
      saved.tracks.map((t) => !!t.mixCorrectionAssetId),
      saved.tracks[0].analysis.voicedPhraseStartsMs?.length,
    );
    // Record a diagnostic prediction only. The page gets no candidate, offset or expected data.
    const { matchUpcomingVocalEntry } = await import("./session-logic");
    const prediction = matchUpcomingVocalEntry(
      saved.tracks[0].analysis,
      saved.tracks[1].analysis,
      choose * 1000,
      saved.tracks[1].track.durationSeconds * 1000,
    );
    console.log("analysis only", prediction);
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.setDefaultTimeout(22000);
    const changes = [];
    page.on("pageerror", (err) => console.log("page", err.message));

    const loaded = new Set();
    await page.route("**/*", (r) => (new URL(r.request().url()).origin === base ? r.continue() : r.abort()));
    page.on("response", (res) => {
      const url = new URL(res.url()),
        q = res.request();
      if (res.status() >= 400)
        res
          .text()
          .then((t) => console.log(res.status(), url.pathname, t.slice(0, 160)))
          .catch(() => {});
      if (url.pathname.endsWith("/swaps")) {
        changes.push({ method: q.method(), body: q.postDataJSON(), status: res.status() });
        console.log(changes.at(-1));
      }
      if (res.ok() && /SessionExperience\.tsx|session-logic\.ts/.test(url.pathname)) loaded.add(url.pathname);
    });
    await page.addInitScript({ content: "window.__name=(f)=>f" });
    await page.addInitScript(() => {
      // Parallel, passive connections. The production graph still drives the output.
      const w = window;
      w.obs = { events: [], donors: [], samples: [], timings: [] };
      w.mm = [];
      w.bb = [];
      w.master = [];
      const old = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (this instanceof MediaElementAudioSourceNode && target instanceof GainNode)
          w.mm.push([this.mediaElement, target]);
        if (this instanceof AudioBufferSourceNode) {
          w.bb.push([this, target]);
          if (w.capture && target instanceof GainNode) old.call(target, w.capture, 0, 1);
        }
        if (target === this.context.destination) {
          if (!w.dest) w.dest = this.context.createMediaStreamDestination();
          w.master.push(this);
          old.call(this, w.dest);
        }
        return old.call(this, target, ...args);
      };
      const play = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const a = document.querySelector("[data-role=current] audio");
        w.obs.donors.push({
          time: a?.currentTime,
          offset: args[1],
          duration: this.buffer?.duration,
          when: args[0],
          context: this.context.currentTime,
        });
        return play.apply(this, args);
      };
      window.addEventListener("waveyard:live-stem-timing", (e) => w.obs.timings.push(e.detail));
      for (const k of ["pause", "waiting", "seeking", "ended", "playing"])
        document.addEventListener(
          k,
          (e) => {
            if (e.target?.closest?.("[data-role=current]")) w.obs.events.push([k, e.target.currentTime]);
          },
          true,
        );
      w.clock = () => document.querySelector("[data-role=current] audio")?.currentTime;
      w.rec = async (voiceId) => {
        const ctx = w.dest.context;
        const u = URL.createObjectURL(
          new Blob(
            [
              `class Capture extends AudioWorkletProcessor{
 constructor(){super();this.buf=new Float32Array(8192*5);this.n=0}
 process(inputs){
  const [mix,voice,orig,bed]=inputs;
  for(let i=0;i<128;i++){
   this.buf[this.n++]=mix[0]?.[i]??0;this.buf[this.n++]=mix[1]?.[i]??0;
   for(let ref of [voice,orig,bed])this.buf[this.n++]=((ref[0]?.[i]??0)+(ref[1]?.[i]??ref[0]?.[i]??0))*.5
  }
  if(this.n===this.buf.length){this.port.postMessage({end:currentFrame+128,data:this.buf},[this.buf.buffer]);this.buf=new Float32Array(8192*5);this.n=0}
  return true
 }
}
registerProcessor('capture-live',Capture);`,
            ],
            { type: "text/javascript" },
          ),
        );
        await ctx.audioWorklet.addModule(u);
        const cap = (w.capture = new AudioWorkletNode(ctx, "capture-live", {
          numberOfInputs: 4,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        }));
        for (const n of w.master) old.call(n, cap, 0, 0);
        for (const [a, node] of w.mm.filter(([a]) => a.closest("[data-role=current]")))
          old.call(node, cap, 0, a.src.endsWith(voiceId) ? 2 : 3);
        w.chunks = [];
        w.obs.rate = ctx.sampleRate;
        w.obs.began = w.clock();
        w.obs.frames = [];
        cap.port.onmessage = (e) => {
          w.chunks.push(e.data.data);
          w.obs.frames.push(e.data.end);
        };
        old.call(cap, ctx.destination);
        w.finish = () => {
          cap.port.onmessage = null;
          clearInterval(w.sampleTimer);
          const bytes = new Uint8Array(w.chunks.length * 8192 * 5 * 4);
          let at = 0;
          for (const arr of w.chunks) {
            bytes.set(new Uint8Array(arr.buffer), at);
            at += arr.byteLength;
          }
          let s = "";
          for (let i = 0; i < bytes.length; i += 8192)
            s += String.fromCharCode(...bytes.subarray(i, i + 8192));
          return btoa(s);
        };

        w.sampleTimer = setInterval(() => {
          const orig = w.mm.filter(([a]) => a.closest("[data-role=current]"));
          w.obs.samples.push([
            performance.now(),
            orig.map(([a, g]) => [a.currentTime, g.gain.value, a.paused]),
            w.bb.map(([a, g]) => g.gain?.value),
          ]);
        }, 25);
      };
    });
    await page.goto(base + "/waveyard/session/" + id);
    const cur = page.locator("[data-role=current]");
    try {
      await cur.getByTestId("open-live-swap-vocals").click();
      await page.getByTestId("session-play").click();
      await page.waitForFunction((t) => window.dest && window.clock() > t + 0.04, start);
      await page.evaluate((id) => window.rec(id), lead.stems.find((s) => s.stemType === "vocals").id);
      await page.waitForFunction((t) => window.clock() >= t, choose);
      await cur.getByTestId("live-swap-candidate-vocals-" + b.id).click();
      await page.waitForFunction(
        () =>
          window.obs.timings.length || document.querySelector('[data-testid="staged-donor-entry-slider"]'),
      );
      await page.waitForTimeout(650);
      if (!changes.length) console.log("fallback", mode);
      await page.waitForFunction((t) => window.clock() >= t, restore);
      if (changes.length && !(await cur.getByTestId("restore-live-swap-vocals").isVisible()))
        await cur.getByTestId("open-live-swap-vocals").click();
      if (changes.length) await cur.getByTestId("restore-live-swap-vocals").click();
      await page.waitForFunction((t) => window.clock() >= t, finish);
      const audio = await page.evaluate(() => window.finish());
      writeFileSync(path.join(out, mode + ".pcm"), Buffer.from(audio, "base64"));
      const obs = await page.evaluate(() => ({
        ...window.obs,
        ids: window.mm.filter(([a]) => a.closest("[data-role=current]")).map(([a]) => a.src.split("/").pop()),
      }));
      const final = await sessions.getSession(ownerId, id);
      writeFileSync(
        path.join(out, mode + ".json"),
        JSON.stringify({ prediction, obs, changes, cfg, stems: lead.stems, remaining: final.swaps.length }),
      );
      console.log(
        mode,
        obs.rate,
        obs.frames.length,
        obs.donors,
        obs.timings[0]?.beatOffsetSeconds,
        final.swaps.length,
      );
      assert.equal(final.swaps.length, 0);
    } catch (e) {
      console.log((await page.locator("body").innerText()).slice(-1400));
      throw e;
    }

    console.log("served", loaded);
    for (const url of loaded) {
      const mod = await vite.moduleGraph.getModuleByUrl(url);
      record(mod.file);
      assert.ok(mod?.file?.startsWith(repoRoot.replaceAll("\\", "/") + "/"), mod?.file);
    }
    assert.ok(
      [...loaded].some((u) => u.endsWith("SessionExperience.tsx")) &&
        [...loaded].some((u) => u.endsWith("session-logic.ts")),
    );
    writeFileSync(path.join(out, "build.json"), JSON.stringify(build, null, 2));
    assert.equal(changes.length, 2, "expected swap + restore");
    assert.equal(changes[0].body.toTrackId, b.id);
    assert.equal(changes[0].body.stemType, "vocals");
  } finally {
    await browser?.close();
    await vite?.close();
    server.closeAllConnections();
    server.close();
  }
  const verified = spawnSync(
    process.env.PYTHON || "python",
    [path.join(repoRoot, "scripts/waveyard-duet/verify.py"), out],
    { encoding: "utf8", timeout: 60000, windowsHide: true },
  );
  console.log(verified.stdout);
  assert.equal(verified.status, 0, verified.stderr || String(verified.error));
});
