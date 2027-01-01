// Test orchestration only. Run controls on a proven native baseline and keep
// later browser evidence visible even when an earlier case fails.
export const SESSION_CONTROLS_CASES=Object.freeze([
  ["firefox",null],["firefox","--inject-recovery-peer-clock-jump"],
  ["firefox","--inject-startup-drift"],["firefox","--inject-preflight-drift"],["firefox","--poisoned-six-role"],["firefox","--inject-stale-bank-clock"],["firefox","--inject-persistent-stale-bank-clock"],["firefox","--inject-ambiguous-bank-clock"],["firefox","--inject-no-authority-staircase"],["firefox","--inject-intermittent-spread"],
  ["firefox","--native-fault-recovery"],["firefox","--native-fault-six"],["firefox","--native-fault-refusal"],["firefox","--native-fault-cancel"],["firefox","--native-fault-unverified"],["firefox","--native-fault-donor"],["firefox","--native-fault-picker"],
  ["webkit","--transition-clock-only"],
  ["webkit","--exact-initial-bank"],["webkit","--exact-initial-six"],
  ["chromium","--discovery-bank-only"],
  ["chromium","--library-fit-check-only"],
  ["webkit","--protected-vocal-timing-only"],
  ["webkit","--paused-next-cue-only"],
].map(Object.freeze));
export const LIVE_STEM_TIMING_CASES=Object.freeze([["chromium",null],["webkit",null],["firefox",null]].map(Object.freeze));

const errorText=error=>error instanceof Error?error.message:String(error);
export function runBrowserAcceptanceMatrix({cases,spawnCase,requireBrowserEngines,optionalSkipExit,onCaseStart=()=>{},onCaseResult=()=>{}}){
 if(![0,3].includes(optionalSkipExit))throw Error("Invalid optional skip exit policy");
 const results=[];
 for(const [engine,control] of cases){
  onCaseStart({engine,control});
  let result;
  try{result=spawnCase({engine,control});}
  catch(error){result={error:error??new Error("Browser child threw without an error")};}
  result??={error:new Error("Browser child returned no result")};
  const status=Number.isInteger(result.status)&&result.status>=0&&result.status<=255?result.status:null;
  const hasError=result.error!==null&&result.error!==undefined;
  const error=hasError?(errorText(result.error)||"Browser child error"):null;
  const signal=result.signal??null;
  // A signal/error cannot be an optional skip even if a status is present.
  const skipped=!hasError&&signal===null&&status===3&&!requireBrowserEngines;
  const passed=!hasError&&signal===null&&status===0;
  const outcome=skipped?"skipped":passed?"passed":"failed";
  const exitCode=outcome==="failed"?(status!==null&&status!==0?status:1):status;
  const record={engine,control,outcome,status,signal,error,exitCode};
  results.push(record);
  onCaseResult(record,result);
 }
 const failed=results.filter(r=>r.outcome==="failed"),skipped=results.filter(r=>r.outcome==="skipped");
 return {outcome:failed.length?"failed":skipped.length?"partial":"passed",
  exitCode:failed[0]?.exitCode??(skipped.length?optionalSkipExit:0),
  passed:results.filter(r=>r.outcome==="passed").length,failed:failed.length,skipped:skipped.length,cases:results};
}
