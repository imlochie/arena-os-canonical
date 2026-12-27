import test from "node:test";import assert from "node:assert/strict";
import {fitNativeCoherentRhythmGroup} from "./native-coherent-rhythm-group";
const h="a".repeat(64),j="b".repeat(64),l={sourceId:"lead",sourceChecksumSha256:h,stemChecksums:{vocals:h,drums:h,bass:h,other:h},frames:1000,sampleRate:44100 as const,bpm:90,confidence:1,beatGridMs:[0,666]},d={...l,sourceId:"donor",sourceChecksumSha256:j,stemChecksums:{drums:j,bass:j}};
const role=(role:"vocals"|"drums"|"bass"|"other",native:boolean)=>({sourceId:native?"lead":"donor",sourceChecksumSha256:native?h:j,stemChecksumSha256:native?h:j,role,sampleRate:44100 as const,pcm:new Float32Array(2000)});
const input={clocks:[l,d],roleSourceIds:{vocals:"lead",other:"lead",drums:"donor",bass:"donor"},leadSourceId:"lead",verifiedLeadOriginal:new Float32Array(2000),originalLeadDrums:role("drums",true),originalLeadBass:role("bass",true),selected:[role("vocals",true),role("other",true),role("drums",false),role("bass",false)]};
test("group clock cannot admit a short or silent source",()=>assert.equal(fitNativeCoherentRhythmGroup(input),null));
test("clock proof refuses wrong original anchor identity",()=>assert.equal(fitNativeCoherentRhythmGroup({...input,originalLeadBass:role("bass",false)}),null));
test("clock proof refuses mixed donor bass/drum group",()=>assert.equal(fitNativeCoherentRhythmGroup({...input,roleSourceIds:{...input.roleSourceIds,bass:"lead"}}),null));
test("clock proof refuses length mismatches",()=>assert.equal(fitNativeCoherentRhythmGroup({...input,verifiedLeadOriginal:new Float32Array(1998)}),null));

test("refusal reports the failed evidence gate without altering the result",()=>{const reasons:string[]=[];assert.equal(fitNativeCoherentRhythmGroup(input,r=>reasons.push(r)),null);assert.equal(reasons.length,1);assert.match(reasons[0]!,/isolated drum pulses/);const invalid:string[]=[];assert.equal(fitNativeCoherentRhythmGroup({...input,originalLeadBass:role("bass",false)},r=>invalid.push(r)),null);assert.match(invalid[0]!,/complete selected rhythm sources/);});
