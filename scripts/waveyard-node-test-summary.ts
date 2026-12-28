/** Node's default reporter is context/version dependent (TAP in hosted CI,
 * spec locally). Parse exactly one complete summary, not incidental text
 * within subtests. Missing counts, failures, skips and cancellations do not
 * establish executable acceptance. */
export function readNodeTestSummary(output: string) {
  const counts = new Map<string, number>();
  const matches = output.matchAll(/^(?:#|ℹ) (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm);
  for (const match of matches) {
    const key = match[1]!, value = Number(match[2]);
    if (counts.has(key) || !Number.isSafeInteger(value)) return null;
    counts.set(key, value);
  }
  const tests=counts.get("tests"),passed=counts.get("pass"),failed=counts.get("fail");
  if (tests === undefined || passed === undefined || failed === undefined
    || ["cancelled","skipped","todo"].some(key => !counts.has(key))) return null;
  return {tests,passed,failed,cancelled:counts.get("cancelled")!,skipped:counts.get("skipped")!,todo:counts.get("todo")!};
}
export function nodeTestRunAccepted(summary:ReturnType<typeof readNodeTestSummary>,exitCode:number|null,minimumTests:number) {
  return exitCode===0&&summary!==null&&summary.tests>=minimumTests&&summary.passed===summary.tests&&
    summary.failed===0&&summary.cancelled===0&&summary.skipped===0&&summary.todo===0;
}

/** A name-filtered run may skip unrelated cases, but the precise required
 * case must itself be reported as passed (never a skip/todo). */
export function nodeNamedTestPassed(output:string,name:string){
  const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const tap=new RegExp(String.raw`^ok \d+ - ${escaped}\s*$`,"m");
  const spec=new RegExp(String.raw`^✔ ${escaped}(?: \([^\n]*ms\))?\s*$`,"m");
  return tap.test(output)||spec.test(output);
}
