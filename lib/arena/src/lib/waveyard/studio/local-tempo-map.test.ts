import test from "node:test";
import assert from "node:assert/strict";
import { pitchShift,timeStretch } from "../elastic";

import {
  clipTempoMapMatches,
  donorClipTempoMap,
  completeInstantVocalTempoMap,
  createPersistedClipTempoMap,
  makeLocalTempoMapWindow,
  parsePersistedClipTempoMap,
  parseLocalTempoMap,
  renderLocalTempoMapRange,
  reconcileRoundedUniformSourceEnd,
  renderLocalTempoMapWhole,
  type LocalTempoMap,
} from "./local-tempo-map";

const map: LocalTempoMap = {
  points: [
    { sourceMs: 0, outputMs: 0 },
    { sourceMs: 1_000, outputMs: 1_005 },
    { sourceMs: 2_000, outputMs: 2_020 },
    { sourceMs: 3_000, outputMs: 3_025 },
    { sourceMs: 4_000, outputMs: 4_040 },
  ],
  baselineFit: { matchedBeats: 12, comparedBeats: 16, meanErrorMs: 46 },
  correctedFit: { matchedBeats: 15, comparedBeats: 16, meanErrorMs: 12 },
  maximumRateDeviationPercent: 1.5,
  entryShiftMs: 0,
};

test("complete Instant measured vocal preserves fractional WSOLA endpoint and original source span", () => {
  const measured:LocalTempoMap={...map,points:[...map.points.slice(0,-2),{sourceMs:3000,outputMs:3026},{sourceMs:4000,outputMs:4040.365}]};
  const exact=completeInstantVocalTempoMap(4000,4000,4040,1,measured);
  assert.ok(exact);assert.deepEqual(exact.points,measured.points);
  assert.equal(exact.points.at(-1)!.sourceMs,4000);
  const truncated=donorClipTempoMap(4000,4040,1,measured)!;
  assert.notEqual(truncated.points.at(-1)!.sourceMs,4000);
  assert.equal(completeInstantVocalTempoMap(4000,4000,4038,1,measured),null);
  assert.equal(completeInstantVocalTempoMap(3999,4000,4040,1,measured),null);
  const declared=completeInstantVocalTempoMap(4000,4000,4040,1.01);
  assert.equal(declared?.uniformStretchRatio,1.01);
});

test("a cropped repeated donor map uses the exact source endpoint after output-frame rounding", () => {
  const sourceMs=13806.15715231096,outputMs=11454,ratio=outputMs/sourceMs;
  const repeat=donorClipTempoMap(sourceMs,outputMs,ratio)!;
  const window=makeLocalTempoMapWindow(repeat,44100,0,outputMs,0);
  assert.ok(window);
  assert.equal(window.inputEndFrame,608852);
  assert.equal(window.renderMap.at(-1)!.inputFrame,608852);
  assert.equal(window.renderMap.at(-1)!.outputFrame,505121);
  // The old output-to-input round trip incorrectly selected 608851.
  const source=new Float32Array(608852*2);
  for(let i=0;i<608852;i++)source[i*2]=source[i*2+1]=.15*Math.sin(i*.12);
  const actual=renderLocalTempoMapRange(source,44100,window);
  assert.ok(actual);
  const expected=timeStretch(source,505121/608852,44100,window.renderMap);
  assert.deepEqual(actual,expected);
});

function persistedMap() {
  return createPersistedClipTempoMap({
    clipId: "11111111-1111-4111-8111-111111111111",
    remixTrackId: "22222222-2222-4222-8222-222222222222",
    stemAssetId: "33333333-3333-4333-8333-333333333333",
    sourceAssetId: "44444444-4444-4444-8444-444444444444",
    sourceChecksumSha256: "a".repeat(64),
    stemChecksumSha256: "b".repeat(64),
    sourceOffsetMs: 2_000,
    timelineStartMs: 500,
    durationMs: 4_040,
    sessionTempoBpm: 120,
    baseStretchRatio: 1,
    map,
  });
}

test("local WSOLA map is strictly bounded and source/clip-bound", () => {
  const saved = persistedMap();
  assert.ok(saved);
  assert.deepEqual(parsePersistedClipTempoMap(JSON.parse(JSON.stringify(saved))), saved);
  const identity = {
    clipId: saved.clipId,
    remixTrackId: saved.remixTrackId,
    stemAssetId: saved.stemAssetId,
    sourceAssetId: saved.sourceAssetId,
    sourceChecksumSha256: saved.sourceChecksumSha256,
    stemChecksumSha256: saved.stemChecksumSha256,
    sourceOffsetMs: saved.sourceOffsetMs,
    timelineStartMs: saved.timelineStartMs,
    durationMs: saved.durationMs,
    sessionTempoBpm: saved.sessionTempoBpm,
    stemDurationMs: 10_000,
  };
  assert.equal(clipTempoMapMatches(saved, identity), true);
  assert.equal(clipTempoMapMatches(saved, { ...identity, sourceChecksumSha256: "c".repeat(64) }), false);
  assert.equal(clipTempoMapMatches(saved, { ...identity, timelineStartMs: 501 }), false);
  assert.equal(clipTempoMapMatches(saved, { ...identity, stemDurationMs: 5_998 }), false);
  assert.equal(clipTempoMapMatches(saved, { ...identity, stemDurationMs: 5_650, stemDurationIsRounded: true }), true);
  assert.equal(clipTempoMapMatches(saved, { ...identity, stemDurationMs: 5_499, stemDurationIsRounded: true }), false);
  assert.equal(clipTempoMapMatches(saved, { ...identity, stemDurationMs: 5_650, stemDurationIsRounded: true, stemChecksumSha256: "c".repeat(64) }), false);

  assert.equal(parsePersistedClipTempoMap({
    ...saved,
    points: [...saved.points.slice(0, 2), { sourceMs: 1_000, outputMs: 900 }, ...saved.points.slice(3)],
  }), null, "non-monotonic points must be rejected");
  assert.equal(parsePersistedClipTempoMap({ ...saved, baseStretchRatio: 0.5 }), null,
    "rates outside the measured ±1.5% envelope must be rejected");
  assert.equal(parsePersistedClipTempoMap({ ...saved, stemChecksumSha256: "not-a-checksum" }), null);
});

test("uniform whole vocal reproduces the preview WSOLA, not a rounded anchored approximation",()=>{
  const rate=44100,sourceMs=3217,ratio=.8413887279649094;
  const frames=Math.round(sourceMs*rate/1000);
  const source=new Float32Array(frames*2);
  for(let i=0;i<frames;i++){
    // Irregular periodicity and sharp syllable-like attacks exercise overlap decisions.
    const t=i/rate;const signal=.2*Math.sin(t*2*Math.PI*(180+8*Math.sin(t*6)))*
      (0.3+0.7*Math.sin(t*13)**2)+(i%5791<40?.4:0);
    source[i*2]=signal;source[i*2+1]=signal*.8;
  }
  const nominalMs=sourceMs*ratio;
  const uniform=donorClipTempoMap(sourceMs,nominalMs,ratio);
  assert.ok(uniform);uniform.uniformStretchRatio=ratio;
  const saved=createPersistedClipTempoMap({...persistedMap()!,durationMs:Math.round(nominalMs),baseStretchRatio:ratio,map:uniform});
  assert.ok(saved);
  assert.equal(parsePersistedClipTempoMap({...saved,uniformStretchRatio:ratio+.001}),null);
  assert.equal(parsePersistedClipTempoMap({...saved,points:[saved.points[0]!,{...saved.points[1]!,outputMs:saved.points[1]!.outputMs+1},saved.points[2]!],maximumRateDeviationPercent:1}),null);
  const w=makeLocalTempoMapWindow(saved,rate,0,saved.points.at(-1)!.outputMs,0);assert.ok(w);
  assert.equal(w.uniformStretchRatio,ratio);
  const actual=renderLocalTempoMapRange(source.subarray(0,w.inputEndFrame*2),rate,w);
  const reference=timeStretch(source,ratio,rate);
  assert.ok(actual);assert.deepEqual(actual.subarray(0,Math.min(actual.length,reference.length)),reference.subarray(0,Math.min(actual.length,reference.length)));
  const partial=makeLocalTempoMapWindow(saved,rate,100,500,100);assert.ok(partial);
  assert.equal(partial.uniformStretchRatio,undefined);
});

function pulseSource(sampleRate: number) {
  const frames = 4 * sampleRate;
  const samples = new Float32Array(frames * 2);
  for (const milliseconds of [500, 1_500, 2_500, 3_500]) {
    const frame = Math.round(milliseconds * sampleRate / 1_000);
    for (let offset = 0; offset < 2; offset += 1) {
      samples[(frame + offset) * 2] = 0.9;
      samples[(frame + offset) * 2 + 1] = 0.9;
    }
  }
  return samples;
}

function renderWindow(
  source: Float32Array,
  sampleRate: number,
  startMs: number,
  durationMs: number,
) {
  const window = makeLocalTempoMapWindow(map, sampleRate, startMs, durationMs, 100);
  assert.ok(window);
  const input = source.subarray(window.inputStartFrame * 2, window.inputEndFrame * 2);
  const rendered = renderLocalTempoMapRange(input, sampleRate, window);
  assert.ok(rendered);
  return rendered;
}

function localOutputMsForSource(sourceMs: number) {
  for (let index = 1; index < map.points.length; index += 1) {
    const left = map.points[index - 1]!;
    const right = map.points[index]!;
    if (sourceMs > right.sourceMs) continue;
    const fraction = (sourceMs - left.sourceMs) / (right.sourceMs - left.sourceMs);
    return left.outputMs + fraction * (right.outputMs - left.outputMs);
  }
  return map.points.at(-1)!.outputMs;
}

function peakNear(samples: Float32Array, sampleRate: number, expectedMs: number) {
  const center = Math.round(expectedMs * sampleRate / 1_000);
  const radius = Math.round(sampleRate * 0.035);
  let peakFrame = center;
  let peak = -1;
  for (let frame = Math.max(0, center - radius); frame < Math.min(samples.length / 2, center + radius); frame += 1) {
    const magnitude = Math.max(Math.abs(samples[frame * 2]!), Math.abs(samples[frame * 2 + 1]!));
    if (magnitude > peak) {
      peak = magnitude;
      peakFrame = frame;
    }
  }
  return peakFrame * 1_000 / sampleRate;
}

test("bounded Studio preview windows preserve mapped transient timing from the full-clip WSOLA render", () => {
  const sampleRate = 8_000;
  const source = pulseSource(sampleRate);
  const full = renderLocalTempoMapWhole(source, sampleRate, map);
  assert.ok(full);
  const splitAtMs = 2_020;
  const left = renderWindow(source, sampleRate, 0, splitAtMs);
  const right = renderWindow(source, sampleRate, splitAtMs, 4_040 - splitAtMs);
  const windowed = new Float32Array(left.length + right.length);
  windowed.set(left);
  windowed.set(right, left.length);
  assert.equal(windowed.length, full.length);

  let maximumWholeTimingErrorMs = 0;
  let maximumChunkDifferenceMs = 0;
  for (const sourceMs of [500, 1_500, 2_500, 3_500]) {
    const expectedMs = localOutputMsForSource(sourceMs);
    const wholeMs = peakNear(full, sampleRate, expectedMs);
    const chunkedMs = peakNear(windowed, sampleRate, expectedMs);
    maximumWholeTimingErrorMs = Math.max(maximumWholeTimingErrorMs, Math.abs(wholeMs - expectedMs));
    maximumChunkDifferenceMs = Math.max(maximumChunkDifferenceMs, Math.abs(chunkedMs - wholeMs));
    assert.ok(Math.abs(wholeMs - expectedMs) <= 25,
      `full WSOLA transient at ${wholeMs.toFixed(1)} ms should follow map target ${expectedMs.toFixed(1)} ms`);
    assert.ok(Math.abs(chunkedMs - wholeMs) <= 15,
      `chunked preview at ${chunkedMs.toFixed(1)} ms should agree with full render at ${wholeMs.toFixed(1)} ms`);
  }
  console.info(JSON.stringify({
    waveyardLocalTempoMapTiming: {
      pulseCount: 4,
      maxFullRenderTimingErrorMs: Number(maximumWholeTimingErrorMs.toFixed(1)),
      maxChunkVsFullDifferenceMs: Number(maximumChunkDifferenceMs.toFixed(1)),
      chunkBoundaryMs: splitAtMs,
    },
  }));
});

test("measured full track map can persist up to four percent without changing the legacy bound", () => {
  const widened={...map,points:[{sourceMs:0,outputMs:0},{sourceMs:1000,outputMs:1030},{sourceMs:2000,outputMs:2060}],maximumRateDeviationPercent:4};
  assert.equal(parseLocalTempoMap(widened,1),null);
  const verified={...widened,rateMode:"measured-full-track" as const};
  assert.deepEqual(parseLocalTempoMap(verified,1),verified);
  assert.equal(parseLocalTempoMap({...verified,points:[{sourceMs:0,outputMs:0},{sourceMs:1000,outputMs:1050},{sourceMs:2000,outputMs:2100}]},1),null);
});

test("explicit pitch on the complete mapped clip matches preview WSOLA/sinc without changing length",()=>{
  const rate=22050;
  const samples=new Float32Array(4*rate*2);
  for(let i=0;i<samples.length/2;i++){
    const x=.15*Math.sin(2*Math.PI*330*i/rate)*(1+.4*Math.sin(2*Math.PI*2*i/rate));
    samples[i*2]=samples[i*2+1]=x;
  }
  const window=makeLocalTempoMapWindow(map,rate,0,4040,0);
  assert.ok(window);
  const unpitched=renderLocalTempoMapRange(samples,rate,window);
  assert.ok(unpitched);
  const pitched=renderLocalTempoMapRange(samples,rate,window,-1);
  assert.ok(pitched);
  assert.equal(pitched.length,unpitched.length);
  assert.deepEqual(pitched,pitchShift(unpitched,-1,rate));
  assert.notDeepEqual(pitched,unpitched);
});


test("rounded complete uniform source endpoint preserves decoded audio instead of refusing export",()=>{
  const rate=44100, frames=rate*2-18, actual=new Float32Array(frames*2);
  for(let i=0;i<actual.length;i++) actual[i]=Math.sin(i*.07)*.19;
  const nominal=donorClipTempoMap(2000,2000,1)!; nominal.uniformStretchRatio=1;
  const window=makeLocalTempoMapWindow(nominal,rate,0,2000,0)!;
  assert.equal(window.inputEndFrame,rate*2);
  const reconciled=reconcileRoundedUniformSourceEnd(window,frames,rate);
  assert.ok(reconciled);
  assert.equal(reconciled.cropEndFrame,frames);
  assert.deepEqual(renderLocalTempoMapRange(actual,rate,reconciled),actual);
  assert.equal(reconcileRoundedUniformSourceEnd(window,rate*2-46,rate),null);
  assert.equal(reconcileRoundedUniformSourceEnd({...window,uniformStretchRatio:undefined},frames,rate),null);
});

test("prepared repeat maps reconstruct identical pitched source prefixes after JSON roundtrip",()=>{
 const rate=44100,sourceFrames=rate+17,ratio=.913,pitch=-1,preparedFrames=Math.round(sourceFrames*ratio);
 const source=new Float32Array(sourceFrames*2);for(let i=0;i<source.length;i++)source[i]=Math.sin(i*.05)*.3;
 const create=(timelineStartFrame:number,clipFrames:number)=>{
  const timelineStartMs=Math.round(timelineStartFrame/44.1);
  const durationMs=Math.round((timelineStartFrame+clipFrames)/44.1)-timelineStartMs;
  const map=donorClipTempoMap(clipFrames/44.1/ratio,clipFrames/44.1,ratio)!;
  return createPersistedClipTempoMap({clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",
   sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs,durationMs,
   sessionTempoBpm:120,baseStretchRatio:ratio,map:{...map,uniformStretchRatio:ratio,
   preparedRole:{sourceFrames,preparedFrames,timelineStartFrame,clipFrames,pitchSemitones:pitch,taper:true}}});
 };
 const full=create(155,preparedFrames),short=create(155+preparedFrames,preparedFrames-7001);
 assert.ok(full&&short);
 const restore=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(short)))!;
 assert.deepEqual(restore,short);
 const first=makeLocalTempoMapWindow(full,rate,0,preparedFrames/44.1,0)!;
 const second=makeLocalTempoMapWindow(restore,rate,0,restore.preparedRole!.clipFrames/44.1,0)!;
 assert.equal(second.inputEndFrame,sourceFrames);
 const a=renderLocalTempoMapRange(source,rate,first,pitch)!;
 const b=renderLocalTempoMapRange(source,rate,second,pitch)!;
 assert.equal(b.length,(preparedFrames-7001)*2);
 assert.deepEqual(a.slice(0,b.length-706),b.slice(0,b.length-706));
 assert.equal(renderLocalTempoMapRange(source,rate,second,0),null);
 assert.equal(parsePersistedClipTempoMap({...restore,preparedRole:{...restore.preparedRole,sourceFrames:sourceFrames-200}}),null);
 assert.equal(parsePersistedClipTempoMap({...restore,timelineStartMs:restore.timelineStartMs+1}),null);
});
