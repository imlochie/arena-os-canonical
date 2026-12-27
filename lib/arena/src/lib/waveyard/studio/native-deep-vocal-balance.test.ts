import {test} from "node:test";
import assert from "node:assert/strict";
import {corroboratedDeepVocalDeficit,deepVocalHeadroomCurve,protectQuietVocalRests} from "./native-deep-vocal-balance";
import {nativeVolumeEvaluator} from "./native-volume-curve";
import {truePeakDb} from "../mixer/meters";
const original=[{n:80,wideDb:-2,midDb:5},{n:80,wideDb:-3,midDb:4}];
const buried=[{n:80,wideDb:-12,midDb:-5},{n:80,wideDb:-11,midDb:-4}];
const source={halves:[{n:80,strong:70,correlation:.9,projectionDb:.1,vocalToBackingDb:-3},{n:80,strong:70,correlation:.9,projectionDb:0,vocalToBackingDb:-4}]};
test("Deep vocal deficit requires both audible halves, source projection and two bands",()=>{
 assert(corroboratedDeepVocalDeficit(original,buried,source));
 assert(!corroboratedDeepVocalDeficit(original,[buried[0]!,{...buried[1]!,wideDb:-4}],source));
 assert(!corroboratedDeepVocalDeficit(original,[buried[0]!,{...buried[1]!,midDb:2}],source));
 assert(!corroboratedDeepVocalDeficit(original,buried,{halves:[source.halves[0]!,{...source.halves[1]!,projectionDb:5}]}));
 assert(!corroboratedDeepVocalDeficit(original,buried,{halves:[source.halves[0]!,{...source.halves[1]!,strong:5}]}));
 assert(!corroboratedDeepVocalDeficit(original,buried,{halves:[source.halves[0]!,{...source.halves[1]!,vocalToBackingDb:-10}]}));
});
test("Peak-safe smooth boost leaves original backing bytes untouched and avoids the peak",()=>{
 const frames=8*44100,backing=new Float32Array(frames*2).fill(.3),voice=new Float32Array(frames*2).fill(.1);
 // Non-musical isolated test excursion, intentionally no generated music.
 for(let i=3*44100*2;i<3*44100*2+32;i++)backing[i]=.8;
 const before=backing.slice(),base=new Float32Array(backing.length);for(let i=0;i<base.length;i++)base[i]=backing[i]!+voice[i]!;
 const masterGain=Math.floor(Math.min(1,.95/10**(truePeakDb(base,44100)/20))*1e6)/1e6;
 const points=deepVocalHeadroomCurve(backing,voice,masterGain);assert(points);
 const ev=nativeVolumeEvaluator(points,1);
 assert(ev(7000)>1.25);assert(ev(3000)<ev(7000));assert(points.some(p=>p.value>1.25));
 assert.deepEqual(backing,before);
 for(let i=0;i<base.length;i+=2){const g=ev(i/2/44.1);assert(g>=1&&g<=10**(3/20));base[i]=backing[i]!+voice[i]!*g;base[i+1]=backing[i+1]!+voice[i+1]!*g;}
 assert(10**(truePeakDb(base,44100)/20)*masterGain<=.9500001);
});

test("Quiet rest protection keeps unity through the exact gap with smooth bounded gain edges",()=>{
 const base=[{timelineMs:0,value:1.41},{timelineMs:1000,value:1.41},{timelineMs:2000,value:1.12},{timelineMs:3000,value:1.41},{timelineMs:4000,value:1.41}];
 const points=protectQuietVocalRests(base,[{fromMs:1400,toMs:2600}],4000);
 const original=nativeVolumeEvaluator(base,1),ev=nativeVolumeEvaluator(points,1);
 for(let t=0;t<=4000;t++){assert(ev(t)>=1&&ev(t)<=original(t)+1e-12);if(t>=1400&&t<=2600)assert.equal(ev(t),1);}
 assert.equal(ev(0),original(0));assert.equal(ev(4000),original(4000));assert(ev(1250)>1);
});
