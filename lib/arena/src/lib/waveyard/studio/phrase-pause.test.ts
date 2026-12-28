import test from "node:test";
import assert from "node:assert/strict";
import { extendMeasuredPhrasePause } from "./phrase-pause";
import type { MashupSegment } from "./mashup";
const s:MashupSegment={mashupStartMs:1000,mashupEndMs:10400,vocalsFromMs:1000,vocalsToMs:11000,crossfadeMs:250,rationale:"baseline",stemType:"vocals",sourceRole:"vocals",localTempoMap:{points:[{sourceMs:0,outputMs:0},{sourceMs:4000,outputMs:3760},{sourceMs:10000,outputMs:9400}],baselineFit:{matchedBeats:16,comparedBeats:17,meanErrorMs:20},correctedFit:{matchedBeats:17,comparedBeats:17,meanErrorMs:10},maximumRateDeviationPercent:4,entryShiftMs:0}};
const args={segment:s,pause:{startMs:5200,endMs:5500,relativeLevelDb:-30},extraMs:45,leadDurationMs:14000,independentVocal:true};
test("fills a measured quiet gap without truncating, stretching, or moving earlier source",()=>{const before=structuredClone(s),e=extendMeasuredPhrasePause(args);assert.ok(e);assert.deepEqual(s,before);const [a,b]=e.segments;assert.equal(a.mashupStartMs,s.mashupStartMs);assert.equal(a.vocalsFromMs,s.vocalsFromMs);assert.equal(a.vocalsToMs,b.vocalsFromMs);assert.equal(b.vocalsToMs,s.vocalsToMs);assert.equal(b.mashupStartMs-a.mashupEndMs,45);assert.equal(b.mashupEndMs,s.mashupEndMs+45);assert.ok(Math.abs(e.mappedNaturalPauseMs-282)<.001);for(const z of [a,b]) for(let i=1;i<z.localTempoMap!.points.length;i++){const x=z.localTempoMap!.points[i-1]!,y=z.localTempoMap!.points[i]!;assert.ok(Math.abs((y.outputMs-x.outputMs)/(y.sourceMs-x.sourceMs)-.94)<1e-9)}assert.equal(a.localTempoMap!.correctedFit.matchedBeats,0);});
test("does not edit an active or uncertain gap, attached donor, or exhausted lead",()=>{assert.equal(extendMeasuredPhrasePause({...args,pause:{...args.pause,relativeLevelDb:-12}}),null);assert.equal(extendMeasuredPhrasePause({...args,pause:{...args.pause,endMs:5250}}),null);assert.equal(extendMeasuredPhrasePause({...args,independentVocal:false}),null);assert.equal(extendMeasuredPhrasePause({...args,leadDurationMs:10400}),null);assert.equal(extendMeasuredPhrasePause({...args,extraMs:300}),null);});

test("a verified explicit quiet cut can reproduce the reference audition",()=>{const e=extendMeasuredPhrasePause({...args,preferredSourceCutMs:5320});assert.ok(e);assert.equal(e.sourceCutMs,5320);assert.equal(extendMeasuredPhrasePause({...args,preferredSourceCutMs:5201}),null);});

test("split preserves both original outer fades and produces a valid affine map for the later clip",()=>{
 const e=extendMeasuredPhrasePause({...args,preferredSourceCutMs:5300});assert.ok(e);
 assert.equal(e.segments[0].fadeInMs,250);assert.equal(e.segments[0].fadeOutMs,12);
 assert.equal(e.segments[1].fadeInMs,12);assert.equal(e.segments[1].fadeOutMs,250);
 assert.equal(e.segments[1].localTempoMap!.points.length,3);
 assert.equal(extendMeasuredPhrasePause({...args,segment:{...s,localTempoMap:{...s.localTempoMap!,uniformStretchRatio:.94}}}),null);
});
