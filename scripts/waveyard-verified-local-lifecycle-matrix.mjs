// Opt-in slow generated-only timing matrix on the canonical verified local
// fixture. Do not confuse it with legacy 22.05k native timing coverage.
// Run with the same local Vite app and Playwright configuration as the
// individual controls. Each subprocess runs the complete product lifecycle.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {evaluateLiveStemTimingBudget,LIVE_STEM_TIMING_SAMPLE_COUNT} from "./waveyard-live-stem-timing-budget.mjs";

const flag=prefix=>process.argv.find(x=>x.startsWith(prefix))?.slice(prefix.length);
const engine=flag("--engine=")??"webkit",roles=Number(flag("--roles=")??4);
if(!["webkit","chromium","firefox"].includes(engine)||![4,6].includes(roles))throw Error("Expected --engine=webkit|chromium|firefox and --roles=4|6.");
const lifecycle=roles===6?"--native-local-lifecycle-six":"--native-local-lifecycle";
const runner=fileURLToPath(new URL("./waveyard-live-stems.mjs",import.meta.url));
const scenarios=Array.from({length:LIVE_STEM_TIMING_SAMPLE_COUNT},(_,index)=>[
  {sample:index+1,mode:"nativeTempo",donor:"c",delayMs:0},
  {sample:index+1,mode:"tempoMatched",donor:"b",delayMs:0},
]).flat();
if(process.argv.includes("--delayed"))scenarios.push({mode:"delayedDownload",donor:"c",delayMs:450});
const attempts=[],groups=new Map();
for(const scenario of scenarios){
  const args=[runner,"--session-controls-only","--require-browser-engines","--engine="+engine,lifecycle,"--native-local-donor="+scenario.donor,"--native-local-delay="+scenario.delayMs];
  const result=spawnSync(process.execPath,args,{env:process.env,encoding:"utf8",maxBuffer:64*1024*1024});
  const out=(result.stdout??"")+(result.stderr??"");
  const lines=out.split("\n").filter(line=>line.startsWith("VERIFIED_LOCAL_LIFECYCLE_PASS "));
  let report=null;try{if(lines.length===1)report=JSON.parse(lines[0].slice("VERIFIED_LOCAL_LIFECYCLE_PASS ".length));}catch{}
  const valid=result.status===0&&report?.roles===roles&&report.donor===scenario.donor&&report.delayMs===scenario.delayMs
    &&Number.isFinite(report.timing?.observedSelectionToAudibleMs)
    &&["recovered","healthyNative"].includes(report.startup?.kind)&&["exactResume","recovered","healthyNative"].includes(report.resume?.kind);
  const attempt={...scenario,status:result.status,passed:valid,report,...(!valid?{diagnostic:out.split("\n").filter(x=>x.trim()).slice(-12).map(x=>x.slice(0,1200)),error:result.error?.message??null}:{})};
  attempts.push(attempt);console.log("LOCAL_VERIFIED_TIMING_ATTEMPT",JSON.stringify(attempt));
  if(valid&&scenario.delayMs===0){
    // A healthy native opening does not become recovery coverage. Never
    // pool different startup/resume paths to meet an existing latency median.
    const key=report.startup.kind+"/"+report.resume.kind;
    const group=groups.get(key)??{nativeTempo:[],tempoMatched:[]};
    group[scenario.mode].push(report.timing);groups.set(key,group);
  }
}
const budgets=[...groups].map(([path,measurements])=>({path,report:evaluateLiveStemTimingBudget(engine,measurements)}));
const passed=attempts.every(a=>a.passed)&&budgets.length===1&&budgets[0].report.passed;
console.log("VERIFIED_LOCAL_TIMING_MATRIX",JSON.stringify({engine,roles,attempts,budgets,passed,legacyNativeTimingCoverage:false}));
if(!passed)process.exitCode=1;
