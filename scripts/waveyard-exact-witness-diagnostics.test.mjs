import assert from "node:assert/strict";
import {test} from "node:test";
import {describeExactWitnessMismatch} from "./waveyard-exact-witness-diagnostics.mjs";

const marker=(frame,lane)=>Math.round(2000*Math.sin(2*Math.PI*((400+lane*80)*frame/44100+125*(frame/44100)**2)));
const plane=(frame,lane,offset=0)=>Float32Array.from({length:2048},(_,i)=>{const q=marker(frame+offset+i,lane);return q<0?q/32768:q/32767;});
test("diagnosis identifies same-coordinate exact PCM",()=>{
  const frame=90000,report=describeExactWitnessMismatch([plane(frame,0),plane(frame,1)],frame,marker,0);
  assert.deepEqual(report.roles.map(x=>x.diagnosticBestOffset),[0,0]);
  assert.ok(report.roles.every(x=>x.peakError<1e-8&&x.diagnosticBestPeakError<1e-8));
});
test("diagnosis distinguishes source-frame slip and differing lane origins",()=>{
  const frame=90000,report=describeExactWitnessMismatch([plane(frame,0,1),plane(frame,1,57)],frame,marker,0);
  assert.deepEqual(report.roles.map(x=>x.diagnosticBestOffset),[1,57]);
  assert.ok(report.roles.every(x=>x.peakError>1e-5&&x.diagnosticBestPeakError<1e-8));
});
test("silence cannot become exact PCM from a wider diagnostic search",()=>{
  const report=describeExactWitnessMismatch([new Float32Array(2048)],90000,marker,0);
  assert.equal(report.roles[0].zeros,2048);assert.equal(report.roles[0].rms,0);
  assert.ok(report.roles[0].diagnosticBestPeakError>1e-5);
});
test("a skipped worklet quantum is named without rewriting the expected origin",()=>{
  const report=describeExactWitnessMismatch([plane(90000,0)],90000,marker,0,[{first:1000,frames:128},{first:1256,frames:128}]);
  assert.deepEqual(report.blockGaps,[{block:1,expectedFrame:1128,actualFrame:1256,gap:128}]);
});
