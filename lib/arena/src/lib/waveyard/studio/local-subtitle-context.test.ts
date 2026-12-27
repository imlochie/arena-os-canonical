import test from "node:test";import assert from "node:assert/strict";
import {parseLocalSubtitleContext} from "./local-subtitle-context";
test("user-provided SRT preserves exact ranges with no manufactured word times",()=>{
 const r=parseLocalSubtitleContext("1\n00:00:01,275 --> 00:00:02,625\nalpha beta gamma\n\n2\n00:00:04,100 --> 00:00:05,725\nplaceholder cue",6000);
 assert(r.ok);assert.deepEqual(r.segments.map(({start,end,words})=>({start,end,words})),[{start:1.275,end:2.625,words:undefined},{start:4.1,end:5.725,words:undefined}]);
});
test("VTT cue identifiers and styling remain coarse",()=>{
 const r=parseLocalSubtitleContext("WEBVTT\n\nx\n00:01.000 --> 00:02.000 align:start\n<c>example text</c>",3000);
 assert(r.ok);assert.equal(r.segments[0]?.text,"example text");assert.equal(r.segments[0]?.words,undefined);
});
test("malformed times, overlap and wrong source duration refuse import",()=>{
 assert(!parseLocalSubtitleContext("1\n00:00:zz,000 --> 00:00:02,000\nexample",3000).ok);
 assert(!parseLocalSubtitleContext("1\n00:00:01,000 --> 00:00:03,000\nfirst\n\n2\n00:00:02,000 --> 00:00:04,000\nsecond",5000).ok);
 assert(!parseLocalSubtitleContext("1\n00:00:01,000 --> 00:00:08,000\nexample",3000).ok);
});
