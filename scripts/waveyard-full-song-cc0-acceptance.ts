/** Full, checksum-bound public-domain-dedicated recordings, through the actual
 * production Standard worker and DB-backed Studio route. No listening verdict,
 * protected music acquisition, model redistribution or audio artifact upload.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MDX_MODELS } from "../lib/arena/src/lib/waveyard/separation/mdx";
import { getModelFileStatus, seedModelFile } from "../lib/arena/src/lib/waveyard/separation/seed";
import { REAL_AUDIO_CORPUS_DIRECTORY, verifyWaveyardRealAudioCorpusCache } from "./waveyard-real-audio-corpus";
import { nodeNamedTestPassed, readNodeTestSummary, nodeTestRunAccepted } from "./waveyard-node-test-summary";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const work = resolve(root, "generated-artifacts", "waveyard-full-song-cc0");
const evidence = resolve(work, "evidence");
const tsx = resolve(root, "scripts/node_modules/.bin/tsx");
mkdirSync(evidence, { recursive: true });
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const digest = (path: string) => sha(readFileSync(path));
const write = (name: string, value: unknown) =>
  writeFileSync(resolve(evidence, name), JSON.stringify(value, null, 2) + "\n");
const input = {
  title: "Lay down the law", creator: "Stumble Bee", trackId: 212204,
  license: "CC0-1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  sourcePage: "https://freemusicarchive.org/music/stumble-bee/single/lay-down-the-law/",
  fileUrl: "https://files.freemusicarchive.org/storage-freemusicarchive-org/tracks/9BosDiPGclNQnxAuek4EIvST80xdi3waQdD6fGfw.mp3",
  sha256: "e9b8c753a006fbd1557d158b0316ac80324bc01a516f824a1a5ac89f8214a65d",
  bytes: 3501025, durationSeconds: 218.542063,
};
const vocals = resolve(work, "lay-down-the-law.mp3");
const bed = resolve(REAL_AUDIO_CORPUS_DIRECTORY, "dangerous-voyage.mp3");
const alternateBed = resolve(REAL_AUDIO_CORPUS_DIRECTORY, "busking-in-the-sunlight.mp3");
const cpu = { ...process.env, DATABASE_URL: "postgresql://unit:unit@127.0.0.1:1/unit",
  WAVEYARD_ORT_EXECUTION_MODE: "sequential", WAVEYARD_ORT_INTRA_OP_THREADS: "2",
  WAVEYARD_ORT_DEVICE: "cpu", WAVEYARD_REAL_AUDIO_BENCHMARK_CPU_ONLY: "1",
  WAVEYARD_REAL_AUDIO_BENCHMARK_CHILD: "1" } as NodeJS.ProcessEnv;
// Verify production opts out before native init, not an injected launch flag.
delete cpu.ORT_DISABLE_TELEMETRY;
function run(name: string, args: string[], env: NodeJS.ProcessEnv = cpu, timeout = 45 * 60_000) {
  const result = spawnSync(tsx, args, { cwd: root, env, encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024, timeout });
  const output = (result.stdout ?? "") + "\n" + (result.stderr ?? "");
  writeFileSync(resolve(evidence, name + ".log"), output);
  console.log(`${name}: exit=${result.status}, signal=${result.signal}, error=${result.error?.message ?? "none"}`);
  if (result.error) throw result.error;
  return { status: result.status, output };
}
async function grab(url: string, maximum: number) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(120_000) });
  assert(response.ok, `HTTP ${response.status}: ${url}`);
  const reader = response.body?.getReader();
  assert(reader, "No source body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      assert(size <= maximum, "Unexpected source size");
      chunks.push(next.value);
    }
  } finally { await reader.cancel(); }
  assert(size > 0, "Empty source");
  return Buffer.concat(chunks, size);
}
async function main() {
  // Fetch only the authoritative page before accessing any recording. Verify
  // track identity, linked asset, explicit CC0 dedication and genuine vocals.
  const proof = await grab(input.sourcePage, 2_000_000);
  const html = Buffer.from(proof).toString("utf8");
  const entries = Array.from(html.matchAll(/data-track-info='([^']+)'/g),
    match => JSON.parse(match[1]!));
  assert(entries.some(item => item.id === input.trackId && item.title === input.title
    && item.artistName === input.creator && item.fileUrl === input.fileUrl), "Track identity changed");
  assert(html.includes(input.licenseUrl) && html.includes("CC0 1.0 Universal License")
    && html.includes("Todd Olson guitar and vocals") && /Instrumental\s*<\/span>\s*<span[^>]*>\s*No\s*</i.test(html),
    "Recording is not verified as a CC0 vocal performance");
  const master = await grab(input.fileUrl, input.bytes);
  assert.equal(master.length, input.bytes);
  assert.equal(sha(master), input.sha256, "Recording bytes changed");
  writeFileSync(vocals, master);
  const fetchCorpus = run("pinned-corpus", ["scripts/waveyard-real-audio-corpus.ts"]);
  assert.equal(fetchCorpus.status, 0);
  const corpus = verifyWaveyardRealAudioCorpusCache();
  const instrumental = corpus.tracks.find(track=>track.id==="holizna-dangerous-voyage");
  assert(corpus.ok && instrumental?.verified && instrumental.rightsVerified);
  const alternate=corpus.tracks.find(track=>track.id==="holizna-busking-in-the-sunlight");
  assert(alternate?.verified && alternate.rightsVerified);
  write("source-provenance.json", { vocals: { ...input, proofSha256: sha(proof) }, bed: instrumental, alternateBed: alternate });
  if (process.argv.includes("--sources-only")) return;

  const modelDirectory = resolve(work, "model-cache");
  mkdirSync(modelDirectory, { recursive: true });
  for (const spec of MDX_MODELS) {
    const seed = () => seedModelFile(spec,{dir:modelDirectory,permissionReviewed:true,
      signal:AbortSignal.timeout(120_000)});
    let model = await getModelFileStatus(spec, modelDirectory);
    if (!model.verified) {
      try { await seed(); } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/could not be downloaded|HTTP (?:429|5\d\d)|fetch failed|network/.test(message)
          || /digest|checksum|oversized|not the registered|encoded|changed representation/i.test(message)) throw error;
        await new Promise(resolve=>setTimeout(resolve,2000));
        await seed();
      }
      model = await getModelFileStatus(spec, modelDirectory);
    }
    assert(model.verified && model.acquisition?.sha256 === spec.sha256, `Unverified model ${spec.id}`);
  }
  assert(existsSync(resolve(root,"artifacts/api-server/dist/waveyard-separation-worker.mjs")),
    "Production isolated worker was not built");
  const roles = ["vocals","drums","bass","other"] as const;
  const modelIds = ["kim_vocal_2","kuielab_b_drums","kuielab_b_bass","kuielab_b_other"];
  const models = Object.fromEntries(roles.map((role,index)=>{
    const model = MDX_MODELS.find(spec=>spec.id===modelIds[index]);
    assert(model); return [role,{id:model.id,sha256:model.sha256}];
  }));
  const fullCase = "the pinned four-model recipe separates real audio";
  let separationAccepted = true;
  function fullBank(id:string, path:string, checksum:string) {
    const dir=resolve(work,id), reportPath=resolve(evidence,id+"-separation.json");
    const stemDir=resolve(dir,"stems");
    mkdirSync(stemDir,{recursive:true});
    const result=run(id+"-separation",["--test","--test-reporter=tap",
      "--test-name-pattern="+fullCase,
      "lib/arena/src/lib/waveyard/worker-local/separation-real-ort.test.ts"],{
      ...cpu,WAVEYARD_MODELS_DIR:modelDirectory,WAVEYARD_STORAGE_DIR:resolve(dir,"storage"),
      WAVEYARD_REAL_AUDIO_INPUT:path,WAVEYARD_REAL_AUDIO_MAX_SECONDS:"900",
      WAVEYARD_REAL_AUDIO_TIMEOUT_MS:"2700000",WAVEYARD_REAL_AUDIO_AUDITION_DIR:stemDir,
      WAVEYARD_REAL_AUDIO_REPORT:reportPath,
    }, 48*60_000);
    const summary=readNodeTestSummary(result.output);
    const passed=result.status===0 && summary?.failed===0 && summary.cancelled===0
      && summary.todo===0 && nodeNamedTestPassed(result.output,fullCase);
    separationAccepted &&= passed;
    // A final responsiveness failure may leave a valid full physical bank;
    // preserve the failure status but independently exercise the route.
    assert(existsSync(reportPath),`No complete production report for ${id}`);
    const report=JSON.parse(readFileSync(reportPath,"utf8"));
    assert.equal(report.input.sha256,checksum);
    assert.equal(report.input.processedStartSeconds,0);
    assert.equal(report.input.processedDurationSeconds,report.input.durationSeconds);
    assert.equal(report.result.resolvedDevice,"cpu");
    const checks=report.result.objectiveOutputChecks;
    for(const key of ["allFourStemFilesReadablePcm16Stereo44100","allFourStemsMatchExcerptDuration","allSamplesFinite","allSamplesWithinPcmRange"])
      assert.equal(checks[key],true,`${id}: ${key}`);
    const stems=Object.fromEntries(roles.map(role=>[role,resolve(stemDir,role+"-estimate.wav")]));
    write(id+"-bank-identity.json",{sha256:checksum,passed,stemHashes:Object.fromEntries(
      Object.entries(stems).map(([role,p])=>[role,digest(p)])),durationSeconds:report.input.durationSeconds});
    return {path,filename:id+".mp3",durationSeconds:report.input.durationSeconds,
      stems,separation:{engine:"mdx",recipeModel:"stems_4",models,reportPath}};
  }
  const backing=fullBank("dangerous-voyage",bed,instrumental.audioSha256);
  const donor=fullBank("lay-down-the-law",vocals,input.sha256);
  function evaluatePair(label:string, pairBed:ReturnType<typeof fullBank>, pairBedPath:string){
    const prefix=label==="baseline"?"":label+"-";
    const analysisReportPath=resolve(evidence,prefix+"full-source-analysis.json");
    assert.equal(run(prefix+"full-source-analysis",["scripts/waveyard-mashup-analysis.ts",
      analysisReportPath,"0","full",vocals,pairBedPath]).status,0);
    const manifest=resolve(work,prefix+"real-fixture.json");
    writeFileSync(manifest,JSON.stringify({acceptanceProfile:"full-length-cc0",vocals:donor,bed:pairBed,analysisReportPath}));
    const routeReportPath=resolve(evidence,prefix+"route-report.json");
    const route=run(prefix+"real-song-route",["--test","--test-reporter=tap","--test-force-exit",
      "scripts/waveyard-mashup-route-acceptance.test.ts"],{
      ...cpu,WAVEYARD_MASHUP_REAL_FIXTURE_MANIFEST:manifest,
      WAVEYARD_MASHUP_REAL_OUTPUT_PATH:resolve(work,prefix+"preview.wav"),
      WAVEYARD_MASHUP_REAL_REPORT_PATH:routeReportPath,
      WAVEYARD_MASHUP_REAL_STUDIO_EXPORT_PATH:resolve(work,prefix+"export.wav"),
      WAVEYARD_MASHUP_PRODUCER_REVISION:process.env.GITHUB_SHA,
    });
    const routeAccepted=nodeTestRunAccepted(readNodeTestSummary(route.output),route.status,1)
      && nodeNamedTestPassed(route.output,"Waveyard real-song mashup persists, reopens, edits, restores, and exports")
      && existsSync(routeReportPath);
    const routeEvidence=existsSync(routeReportPath)?JSON.parse(readFileSync(routeReportPath,"utf8")):null;
    const pocket=routeEvidence?.nativeAdmission?.body?.wholeVocalPocket;
    return {label,routeAccepted,nativeAccepted:routeEvidence?.nativeAdmission?.status===200,
      nativeAdmissionStatus:routeEvidence?.nativeAdmission?.status??null,
      lifecycleAccepted:routeEvidence?.lifecycleAccepted===true,
      wholeVocalPocket:pocket?{status:pocket.status,reason:pocket.reason,verifiedWindows:pocket.verifiedWindows,attemptedWindows:pocket.attemptedWindows,
        coverage:pocket.coverage,entryFrame:pocket.entryFrame,proposedEntryFrame:pocket.proposedEntryFrame,finalEntryFrame:pocket.finalEntryFrame,
        independentWindowStatus:pocket.windowEvidence?.map((w:any)=>({
          donor:w.donor.independent?.status??null,lead:w.lead.independent?.status??null}))??[]}:null};
  }
  const baseline=evaluatePair("baseline",backing,bed);
  // Checkpoint the original case first. Reuse the exact same production
  // vocal bank in a deliberately different acoustic backing; do not run
  // another donor separation or choose an easier diagnostic excerpt.
  const summary=(additional:unknown)=>({revision:process.env.GITHUB_SHA,separationAccepted,
    ...baseline,additionalPair:additional,listeningParity:"not evaluated",
    scope:"actual full CC0 recording Standard banks and DB-backed routes, including exact measured-tempo mixer edits, no Stem.fm reference"});
  write("acceptance.json",summary(null));
  const secondBacking=fullBank("busking-in-the-sunlight",alternateBed,alternate.audioSha256);
  const second=evaluatePair("acoustic-contrast",secondBacking,alternateBed);
  write("acceptance.json",summary(second));
  assert(separationAccepted && baseline.routeAccepted && second.routeAccepted,
    "Full real-song acceptance is not green across both complete pairings; see retained evidence.");
}
await main();
