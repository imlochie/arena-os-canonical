import assert from "node:assert/strict";
import test from "node:test";
import { planLeadGroove, constantLeadSpan } from "./lead-groove";
import { captureKeptLeadGeometry, projectKeptRoleGeometry } from "./kept-lead-geometry";

const host = Array.from({ length: 112 }, (_, i) => i * 450);
const guest = host.map((_, i) => i * 500 + (i % 2 ? 15 : 0));
const cue = 7200;
const routes = [
  { role: "vocals", stretch: .9, offsetMs: 3600, startMs: 9000, durationMs: 56000 },
  { role: "drums", stretch: .9, offsetMs: 18000, startMs: 7200, durationMs: 56000 },
  { role: "bass", stretch: .9, offsetMs: 7200, startMs: 7200, durationMs: 56000 },
];
const groove = planLeadGroove(host, guest, cue, .9, routes, .8, 1.2).groove!;

test("retain every verified local clock vertex instead of fitting a constant rate", () => {
  assert.equal(constantLeadSpan(groove, cue, host), null);
  const geometry = captureKeptLeadGeometry(groove, cue, host);
  assert.ok(geometry);
  assert.equal(geometry.points[0]!.outputMs, 0);
  assert.equal(geometry.points[1]!.outputMs, 515);
  assert.equal(geometry.points[2]!.outputMs - geometry.points[1]!.outputMs, 485);
  for (const p of geometry.points) assert.equal(p.outputMs, groove.leadAt(p.hostMs) - groove.leadAt(cue));
  const reopened = planLeadGroove(host, guest, cue, .9, routes, .8, 1.2, undefined, groove.pin).groove!;
  assert.deepEqual(captureKeptLeadGeometry(reopened, cue, host), geometry);
});

test("independent role entrances and different source clocks share exact output frames", () => {
  const geometry = captureKeptLeadGeometry(groove, cue, host)!;
  const frames = 56 * 44100;
  const bed = projectKeptRoleGeometry(geometry, {hostStartMs:0,hostDurationMs: 56000,sourceOffsetMs:0,sourceRate:1,sourceFrames:frames})!;
  const vocal = projectKeptRoleGeometry(geometry, {hostStartMs:9000,hostDurationMs: 42000,sourceOffsetMs:14000,sourceRate:1/.9,sourceFrames:frames})!;
  const drum = projectKeptRoleGeometry(geometry, {hostStartMs:7200,hostDurationMs: 42000,sourceOffsetMs:28000,sourceRate:1/.9,sourceFrames:frames})!;
  assert.ok(bed && vocal && drum);
  assert.equal(bed.timelineStartFrame,0);
  assert.equal(vocal.timelineStartFrame, Math.round((groove.leadAt(9000)-groove.leadAt(cue))*44.1));
  assert.equal(vocal.points[0]!.sourceFrame,14000*44.1);
  assert.equal(drum.points[0]!.sourceFrame,28000*44.1);
  const bedOutputs=new Set(bed.points.map(p=>p.outputFrame));
  assert.ok(vocal.points.every(p=>bedOutputs.has(p.outputFrame)));
  assert.ok(drum.points.every(p=>bedOutputs.has(p.outputFrame)));
  const end=bed.points.at(-1)!.outputFrame;
  assert.equal(vocal.timelineStartFrame+vocal.clipFrames,end);
  assert.equal(drum.timelineStartFrame+drum.clipFrames,end);
});

test("off-beat staggered role cuts retain their exact source and output frame endpoints", () => {
  const geometry=captureKeptLeadGeometry(groove,cue,host)!;
  const start=7341.125,end=11234.95, rate=1.07,offset=2119.4;
  const result=projectKeptRoleGeometry(geometry,{hostStartMs:start,hostDurationMs:end-start,sourceOffsetMs:offset,sourceRate:rate,sourceFrames:9999999});
  assert.ok(result);
  assert.equal(result.points[0]!.sourceFrame,Math.round(offset*44.1));
  assert.equal(result.points.at(-1)!.sourceFrame,Math.round((offset+(end-start)*rate)*44.1));
  assert.equal(result.timelineStartFrame,Math.round((groove.leadAt(start)-groove.leadAt(cue))*44.1));
  assert.equal(result.timelineStartFrame+result.clipFrames,Math.round((groove.leadAt(end)-groove.leadAt(cue))*44.1));
});

test("refuse non-invertible clocks, nonlinear hidden vertices, truncated and out-of-span audio", () => {
  assert.equal(captureKeptLeadGeometry(groove,cue,[...host,NaN]),null);
  assert.equal(captureKeptLeadGeometry({...groove,mixAt:()=>NaN},cue,host),null);
  assert.equal(captureKeptLeadGeometry({...groove,leadAt:ms=>groove.leadAt(ms)+(ms%450===225?1:0)},cue,host),null);
  const geometry=captureKeptLeadGeometry(groove,cue,host)!;
  assert.equal(projectKeptRoleGeometry(geometry,{hostStartMs:0,hostDurationMs:56000,sourceOffsetMs:0,sourceRate:1,sourceFrames:100}),null);
  assert.equal(projectKeptRoleGeometry(geometry,{hostStartMs:0,hostDurationMs:100,sourceOffsetMs:0,sourceRate:1,sourceFrames:1000000}),null);
});

test("a single existing shared overlap program preserves the relationship of already placed lanes on a non-affine clock", async () => {
  const {keptSharedFrameMap}=await import("./kept-lead-geometry");
  const {makeSharedStretchSchedule,replaySharedStretch}=await import("../elastic");
  const geometry=captureKeptLeadGeometry(groove,cue,host)!;
  // Low-rate nonmusical test signals: coincident impulse-like envelopes and
  // differing aperiodic content. No song/melody or listening-quality claim.
  const sr=8000, frameMap=keptSharedFrameMap(geometry,sr)!;
  const a=new Float32Array(frameMap.hostFrames*2), b=new Float32Array(a.length);
  for(let i=0;i<frameMap.hostFrames;i++){
    const pulse=(i%3600)<240?1:0.1;
    const x=.1*Math.sin(i*.031+i*i*1e-8)*pulse;
    const y=.08*Math.sin(i*.071+i*i*2e-8)*pulse;
    a[2*i]=x;a[2*i+1]=x*.8;
    b[2*i]=y;b[2*i+1]=y*.7;
  }
  const ratio=frameMap.outputFrames/frameMap.hostFrames;
  const schedule=makeSharedStretchSchedule([a,b],ratio,sr,frameMap.points);
  assert.ok(schedule);
  const saved=JSON.parse(JSON.stringify(schedule));
  const A=replaySharedStretch(a,saved),B=replaySharedStretch(b,saved);
  assert.equal(A.length,frameMap.outputFrames*2);
  assert.equal(B.length,A.length);
  const summed=replaySharedStretch(Float32Array.from(a,(v,i)=>v+b[i]!),saved);
  let max=0;
  for(let i=0;i<A.length;i++) max=Math.max(max,Math.abs(A[i]!+B[i]!-summed[i]!));
  assert.ok(max<1e-6,"independent similarity choices cannot preserve this exact linear relation");
  assert.deepEqual(saved.points,frameMap.points);
});
