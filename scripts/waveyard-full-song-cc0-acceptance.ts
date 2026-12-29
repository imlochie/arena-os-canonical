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
const profile=process.env.WAVEYARD_CC0_ACCEPTANCE_PROFILE??"baseline";
assert(profile==="baseline"||profile==="genre-contrast"||profile==="instrument-contrast","Unknown acceptance profile");
const work = resolve(root, "generated-artifacts", "waveyard-full-song-cc0");
const evidence = resolve(work, "evidence");
const tsx = resolve(root, "scripts/node_modules/.bin/tsx");
mkdirSync(evidence, { recursive: true });
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const digest = (path: string) => sha(readFileSync(path));
const write = (name: string, value: unknown) =>
  writeFileSync(resolve(evidence, name), JSON.stringify(value, null, 2) + "\n");
type PinnedCc0Track={id:string;title:string;creator:string;trackId:number;license:string;licenseUrl:string;sourcePage:string;fileUrl:string;sha256:string;bytes:number;durationSeconds:number;evidenceMarker:string;intendedRole:"vocal"|"backing"};
type PairSpec={label:string;donorId:string;bedId:string};
const input:PinnedCc0Track = {
  id:"lay-down-the-law",evidenceMarker:"Todd Olson guitar and vocals",intendedRole:"vocal",
  title: "Lay down the law", creator: "Stumble Bee", trackId: 212204,
  license: "CC0-1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  sourcePage: "https://freemusicarchive.org/music/stumble-bee/single/lay-down-the-law/",
  fileUrl: "https://files.freemusicarchive.org/storage-freemusicarchive-org/tracks/9BosDiPGclNQnxAuek4EIvST80xdi3waQdD6fGfw.mp3",
  sha256: "e9b8c753a006fbd1557d158b0316ac80324bc01a516f824a1a5ac89f8214a65d",
  bytes: 3501025, durationSeconds: 218.542063,
};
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
/** Recheck the *track-specific* dedication before requesting its exact
 * pinned original. The FMA page, source URL and checksum all must agree.
 * A genre label alone cannot establish a vocal performance or rights. */
async function acquireFmaTrack(spec:PinnedCc0Track){
  assert(spec.license==="CC0-1.0"&&spec.licenseUrl==="https://creativecommons.org/publicdomain/zero/1.0/");
  assert(/^https:\/\/freemusicarchive\.org\/music\//.test(spec.sourcePage));
  assert(/^https:\/\/files\.freemusicarchive\.org\/storage-freemusicarchive-org\//.test(spec.fileUrl));
  assert(/^[a-f0-9]{64}$/.test(spec.sha256)&&Number.isSafeInteger(spec.bytes)&&spec.bytes>0&&spec.bytes<=25_000_000);
  const proof=await grab(spec.sourcePage,2_000_000);
  const html=Buffer.from(proof).toString("utf8");
  const entries=Array.from(html.matchAll(/data-track-info='([^']+)'/g),match=>JSON.parse(match[1]!));
  assert(entries.some(item=>item.id===spec.trackId&&item.title===spec.title&&item.artistName===spec.creator&&item.fileUrl===spec.fileUrl),"Track identity changed");
  const visible=html.replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&nbsp;/g," ").replace(/\s+/g," ");
  assert(html.includes(spec.licenseUrl)&&visible.includes(spec.title+" by "+spec.creator+" is licensed under a CC0 1.0 Universal License")
    &&visible.includes(spec.evidenceMarker)&&(spec.intendedRole!=="vocal"||/Instrumental\s*<\/span>\s*<span[^>]*>\s*No\s*</i.test(html)),
    "Recording is not verified as the requested CC0 track");
  const master=await grab(spec.fileUrl,spec.bytes);
  assert.equal(master.length,spec.bytes);assert.equal(sha(master),spec.sha256,"Recording bytes changed");
  const path=resolve(work,spec.id+".mp3");writeFileSync(path,master);
  return {...spec,path,proofSha256:sha(proof)};
}
async function main() {
  type Acquired={id:string;path:string;sha256:string};
  let acquired:Acquired[],pairs:PairSpec[];
  if(profile==="genre-contrast"||profile==="instrument-contrast"){
    const genre=JSON.parse(readFileSync(resolve(root,"scripts/fixtures/waveyard-real-audio/genre-contrast-cc0.json"),"utf8")) as {tracks:PinnedCc0Track[];pairs:PairSpec[];profile:string};
    assert.equal(genre.profile,"genre-contrast");assert.equal(genre.tracks.length,3);
    const slow=genre.tracks.find(t=>t.id==="loyalty-freak-slow-pogo");
    assert(slow,"The existing pinned CC0 instrumental recording is required.");
    const tracks=profile==="instrument-contrast"?[input,slow]:genre.tracks;
    const verified=await Promise.all(tracks.map(acquireFmaTrack));
    acquired=verified;
    // Independent exact real-role investigation found a source-space +4
    // proposal which did not retain vocal support after actual preparation.
    // Re-run both orientations with the complete production Standard banks.
    // Do not require that a different co-normalized bank proposes +4.
    pairs=profile==="instrument-contrast"?[
      {label:"instrument-pitch-contrast",donorId:input.id,bedId:slow.id},
      {label:"instrument-pitch-reverse",donorId:slow.id,bedId:input.id},
      {label:"instrument-arrangement-contrast",donorId:input.id,bedId:slow.id},
      {label:"instrument-arrangement-reverse",donorId:slow.id,bedId:input.id}
    ]:genre.pairs;
    write("source-provenance.json",{profile,tracks:verified,pairs});
  }else{
    const voice=await acquireFmaTrack(input);
    const fetchCorpus=run("pinned-corpus",["scripts/waveyard-real-audio-corpus.ts"]);
    assert.equal(fetchCorpus.status,0);
    const corpus=verifyWaveyardRealAudioCorpusCache();
    const instrumental=corpus.tracks.find(track=>track.id==="holizna-dangerous-voyage");
    assert(corpus.ok&&instrumental?.verified&&instrumental.rightsVerified);
    const alternate=corpus.tracks.find(track=>track.id==="holizna-busking-in-the-sunlight");
    assert(alternate?.verified&&alternate.rightsVerified);
    acquired=[{id:"dangerous-voyage",path:bed,sha256:instrumental.audioSha256},voice,
      {id:"busking-in-the-sunlight",path:alternateBed,sha256:alternate.audioSha256}];
    pairs=[{label:"baseline",donorId:voice.id,bedId:"dangerous-voyage"},{label:"acoustic-contrast",donorId:voice.id,bedId:"busking-in-the-sunlight"}];
    write("source-provenance.json",{vocals:{...input,proofSha256:voice.proofSha256},bed:instrumental,alternateBed:alternate});
  }
  assert.equal(new Set(acquired.map(t=>t.id)).size,acquired.length);
  assert(pairs.length>=2&&pairs.every(p=>p.bedId!==p.donorId&&acquired.some(t=>t.id===p.bedId)&&acquired.some(t=>t.id===p.donorId)));
  if(process.argv.includes("--sources-only"))return;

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
    if(profile==="genre-contrast"){
      const pulse=run(id+"-source-pulse",["scripts/waveyard-cc0-source-pulse-report.ts",
        path,stems.drums!,checksum,digest(stems.drums!),resolve(evidence,id+"-source-pulse.json")],cpu,5*60_000);
      assert.equal(pulse.status,0,"Source pulse evidence runner failed");
    }
    return {path,filename:id+".mp3",durationSeconds:report.input.durationSeconds,
      stems,separation:{engine:"mdx",recipeModel:"stems_4",models,reportPath}};
  }
  const banks=new Map<string,ReturnType<typeof fullBank>>();
  const bankFor=(id:string)=>{
    let bank=banks.get(id);if(!bank){
      const source=acquired.find(t=>t.id===id);assert(source);
      bank=fullBank(id,source.path,source.sha256);banks.set(id,bank);
    }
    return bank;
  };
  function evaluatePair(label:string, pairBed:ReturnType<typeof fullBank>, donor:ReturnType<typeof fullBank>){
    const prefix=label==="baseline"?"":label+"-";
    const analysisReportPath=resolve(evidence,prefix+"full-source-analysis.json");
    assert.equal(run(prefix+"full-source-analysis",["scripts/waveyard-mashup-analysis.ts",
      analysisReportPath,"0","full",donor.path,pairBed.path]).status,0);
    const manifest=resolve(work,prefix+"real-fixture.json");
    const roleComparison=({"hiphop-beat":"drums","postpunk-beat":"bass-other","hiphop-postpunk":"drums-bass","postpunk-hiphop":"other","instrument-pitch-contrast":"other","instrument-pitch-reverse":"other","instrument-arrangement-contrast":"drums-other","instrument-arrangement-reverse":"drums-other"} as Record<string,string>)[label];
    writeFileSync(manifest,JSON.stringify({acceptanceProfile:"full-length-cc0",vocals:donor,bed:pairBed,analysisReportPath,...(roleComparison?{roleComparison}:{})}));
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
      recommendedVocalOutro:routeEvidence?.nativeAdmission?.body?.recommendedVocalOutro??null,
      backingRepeatCue:routeEvidence?.backingRepeatCue?{status:routeEvidence.backingRepeatCue.status,lifecycleAccepted:routeEvidence.backingRepeatCue.lifecycleAccepted===true,
        sourceStartFrame:routeEvidence.backingRepeatCue.sourceStartFrame??null,repeatStartFrame:routeEvidence.backingRepeatCue.repeatStartFrame??null,rangeChecks:routeEvidence.backingRepeatCue.rangeChecks??null,
        activity:routeEvidence.backingRepeatCue.activity??null,suggestionVerified:routeEvidence.backingRepeatCue.suggestionVerified??false,meanSampleLevelDelta:routeEvidence.backingRepeatCue.meanSampleLevelDelta??null}:null,
      manualVocalCue:routeEvidence?.manualVocalCue?{status:routeEvidence.manualVocalCue.status,lifecycleAccepted:routeEvidence.manualVocalCue.lifecycleAccepted===true,
        cueFrame:routeEvidence.manualVocalCue.cueFrame??null,previewFrames:routeEvidence.manualVocalCue.previewFrames??null,exportFrames:routeEvidence.manualVocalCue.exportFrames??null,
        meanSampleLevelDelta:routeEvidence.manualVocalCue.meanSampleLevelDelta??null}:null,
      breakdownOpening:routeEvidence?.breakdownOpening??null,
      automaticVocalOutro:routeEvidence?.automaticVocalOutro?{status:routeEvidence.automaticVocalOutro.status,selected:routeEvidence.automaticVocalOutro.selected,lifecycleAccepted:routeEvidence.automaticVocalOutro.lifecycleAccepted===true,proof:routeEvidence.automaticVocalOutro.proof??null,differenceRmsDb:routeEvidence.automaticVocalOutro.differenceRmsDb??null}:null,
      instrumentalOutro:routeEvidence?.instrumentalOutro?{status:routeEvidence.instrumentalOutro.status,lifecycleAccepted:routeEvidence.instrumentalOutro.lifecycleAccepted===true,
        outroFrames:routeEvidence.instrumentalOutro.outroFrames??null}:null,
      grooveOpening:routeEvidence?.grooveOpening?{status:routeEvidence.grooveOpening.status,lifecycleAccepted:routeEvidence.grooveOpening.lifecycleAccepted===true,
        evidence:routeEvidence.grooveOpening.body?.grooveOpeningEvidence??null}:null,
      roleComparison:routeEvidence?.roleComparison?{choice:routeEvidence.roleComparison.choice,status:routeEvidence.roleComparison.status,
        reason:routeEvidence.roleComparison.reason??null,lifecycleAccepted:routeEvidence.roleComparison.lifecycleAccepted===true,
        recommendedInstrumentAlternative:routeEvidence.roleComparison.recommendedInstrumentAlternative??routeEvidence.roleComparison.body?.recommendedInstrumentAlternative??null,
        instrumentRenderReview:routeEvidence.roleComparison.harmony?.renderedInstrumentPitchReview??routeEvidence.roleComparison.body?.harmony?.renderedInstrumentPitchReview??null,
        instrumentPitch:routeEvidence.roleComparison.selectedRoles?.find((r:any)=>r.role==="other")?.pitchSemitones??routeEvidence.roleComparison.body?.nativeRolePlan?.roles?.find((r:any)=>r.role==="other")?.pitchSemitones??null}:null,
      wholeVocalPocket:pocket?{status:pocket.status,reason:pocket.reason,verifiedWindows:pocket.verifiedWindows,attemptedWindows:pocket.attemptedWindows,
        coverage:pocket.coverage,entryFrame:pocket.entryFrame,proposedEntryFrame:pocket.proposedEntryFrame,finalEntryFrame:pocket.finalEntryFrame,
        independentWindowStatus:pocket.windowEvidence?.map((w:any)=>({
          donor:w.donor.independent?.status??null,lead:w.lead.independent?.status??null}))??[]}:null};
  }
  const results:Array<ReturnType<typeof evaluatePair>>=[];
  for(const p of pairs){
    const result=evaluatePair(p.label,bankFor(p.bedId),bankFor(p.donorId));
    results.push(result);
    // Keep each completed pairing even if a later real route fails. Physical
    // bank provenance is reused, not inferred again for every combination.
    write("acceptance.json",{revision:process.env.GITHUB_SHA,profile,separationAccepted,
      ...(profile==="baseline"?{...results[0],additionalPair:results[1]??null}:{}),
      pairs:results,listeningParity:"not evaluated",scope:"complete CC0 recordings, actual Standard banks and DB-backed routes, no Stem.fm reference"});
  }
  if(profile==="genre-contrast")assert(results.filter(p=>p.label==="hiphop-beat"||p.label==="hiphop-postpunk").length===2&&
    results.filter(p=>p.label==="hiphop-beat"||p.label==="hiphop-postpunk").every(p=>p.manualVocalCue?.lifecycleAccepted===true),
    "Both whole-vocal manual cue lifecycle controls must pass; see retained evidence.");
  if(profile==="genre-contrast")assert(results.find(p=>p.label==="hiphop-beat")?.backingRepeatCue?.lifecycleAccepted===true,"Alternate backing repeat source-range/Studio/export acceptance must pass.");
  if(profile==="genre-contrast")assert(results.some(p=>p.automaticVocalOutro?.selected===true&&p.automaticVocalOutro.lifecycleAccepted===true),"At least one actual genre-contrast arrangement must demonstrate the automatic ending through full render, save, cold reopen and export.");
  if(profile==="instrument-contrast"){
    const pitched=results.filter(p=>p.label.startsWith("instrument-pitch-"));
    assert(pitched.length===2&&pitched.every(p=>p.roleComparison?.choice==="other"&&p.roleComparison.status===200&&p.roleComparison.lifecycleAccepted===true&&
      (p.roleComparison.instrumentPitch===0||p.roleComparison.instrumentRenderReview?.status==="accepted")),
      "Both complete production Instruments directions must render/reopen/export; a nonzero pitch requires actual rendered fit evidence.");
    const arrangement=results.filter(p=>p.label.startsWith("instrument-arrangement-"));
    assert(arrangement.length===2&&arrangement.every(p=>p.roleComparison?.choice==="drums-other"&&(p.roleComparison.status===422||p.roleComparison.status===200&&p.roleComparison.lifecycleAccepted===true)),
      "Both complete drums/Instruments decisions must be tested; a real admission or an explicit refusal is required.");
  }
  assert(separationAccepted&&results.length===pairs.length&&results.every(p=>p.routeAccepted),
    "Full real-song acceptance is not green across all complete pairings; see retained evidence.");
}
await main();
