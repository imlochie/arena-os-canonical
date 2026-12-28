import {test} from "node:test";
import assert from "node:assert/strict";
import {compareDrumBandClock,drumBandClockPreserved,measureDrumBandClock} from "./drum-band-clock-evidence";
import {type DrumTextureEvent} from "./drum-texture-context";
import {timeStretch,timeStretchDrumAttacks} from "../elastic";
const hit=(at:number,band:"low"|"high",level=-25):DrumTextureEvent=>({
 timestampMs:at,strength:1,bands:[band],energyShares:band==="low"?[1,0,0,0]:[0,0,0,1],
 bandEnergyDb:band==="low"?[level,-100,-100,-100]:[-100,-100,-100,level],
 highDecayDb100ms:null,texture:band==="low"?"low-impact":"high-attack",
});
test("does not trade quieter high attacks, level, or a dense run for better low timing",()=>{
 const source=Array.from({length:4},(_,q)=>[
  ...Array.from({length:12},(_,i)=>hit(1000+q*12000+i*800,"low")),
  ...Array.from({length:5},(_,i)=>hit(11000+q*12000+i*75,"high")),
 ]).flat().sort((a,b)=>a.timestampMs-b.timestampMs);
 const ratio=1.1,base=source.map(x=>({...x,timestampMs:x.timestampMs*ratio+5}));
 const improved=source.map(x=>({...x,timestampMs:x.timestampMs*ratio}));
 const report=(candidate:DrumTextureEvent[])=>compareDrumBandClock(source,base,candidate,48000,ratio);
 const good=report(improved);
 assert(good);assert(drumBandClockPreserved([good,good]));
 const drop=report(improved.filter(x=>x.bands[0]==="low"||x.timestampMs<ratio*11075||x.timestampMs>ratio*11225));
 assert(drop);assert(!drumBandClockPreserved([good,drop]));
 const attenuated=report(improved.map(x=>x.bands[0]==="high"?{...x,bandEnergyDb:[-100,-100,-100,-45]}:x));
 assert(attenuated);assert(!drumBandClockPreserved([good,attenuated]));
 const uneven=report(improved.map((x,i)=>x.bands[0]==="high"&&i%2?{...x,timestampMs:x.timestampMs+20}:x).sort((a,b)=>a.timestampMs-b.timestampMs));
 assert(uneven);assert(!drumBandClockPreserved([good,uneven]));
 assert(!drumBandClockPreserved([null,good]));
});
const SR=44100,N=SR*48;
/** Generic non-musical acoustic markers with stereo-incoherent high
 * attacks. No song, pitch sequence, or recognizable performance. */
function impulses(seed:number){
 const pcm=new Float32Array(N*2);let rng=seed;
 const noise=()=>((rng=Math.imul(rng,1664525)+1013904223|0)>>>0)/2**31-1;
 function add(t:number,kind:number,amp:number){
  const start=Math.round(t*SR),length=Math.round((kind===0?.07:kind===1?.04:.023)*SR);
  for(let i=0;i<length&&start+i<N;i++){
   const s=i/SR,env=Math.min(1,s/.0015)*Math.exp(-s*(kind===0?52:kind===1?80:140));
   const x=kind===0?Math.sin(2*Math.PI*(83*s-22*s*s))+.06*noise():kind===1?.3*Math.sin(2*Math.PI*890*s)+.7*noise():.6*Math.sin(2*Math.PI*6900*s)+.3*Math.sin(2*Math.PI*5100*s)+.2*noise();
   pcm[2*(start+i)]+=amp*env*x;pcm[2*(start+i)+1]+=amp*env*x*(kind===2?-.64:.9);
  }
 }
 for(let a=.3,i=0;a<47.5;a+=.5,i++){
  add(a,0,.30);add(a+.235+(i%3)*.012,1,.17);add(a+.105,2,.065);add(a+.35,2,.08);
  if(i%12===9)for(let k=0;k<4;k++)add(a+.05+k*.077,2,.1);
 }
 return pcm;
}
test("actual stereo prepared PCM catches weaker rapid-band damage overlooked by aggregate peaks",()=>{
 const source=impulses(13),ratio=.88,old=timeStretch(source,ratio,SR),candidate=timeStretchDrumAttacks(source,ratio,SR);
 const same=measureDrumBandClock(source,old,old,ratio);
 assert(same&&drumBandClockPreserved(same));
 const measured=measureDrumBandClock(source,old,candidate,ratio);
 assert(measured);assert(!drumBandClockPreserved(measured));
 const losses=measured.flatMap(x=>x!.bandRows.filter(r=>r.band==="high")).flatMap(x=>x.quarters).reduce((n,r)=>n+r.lostPreviouslyMatched,0);
 assert(losses>0,"independent high-band loss must actually be measured");
 console.log("measured previously matched stereo high-band losses:",losses);
});

import {guardTrain,interleave,GUARD_FS} from "../elastic-drum-attack-fixtures";
import {measureDrumAttackPreparation,drumAttackProofAccepted} from "./native-drum-attack-proof";
function backgroundControl(level:number){
 const p=interleave(guardTrain(1)),q=new Float32Array(SR*3*2);
 for(let i=0;i<q.length/2;i++){
  const at=i*GUARD_FS/SR,a=Math.floor(at),b=Math.min(p.length/2-1,a+1),f=at-a;
  for(let ch=0;ch<2;ch++)q[2*i+ch]=p[2*a+ch]!*(1-f)+p[2*b+ch]!*f;
 }
 const src=new Float32Array(N*2);for(let i=0;i<16;i++)src.set(q,i*q.length);
 for(let i=0;i<N;i++){const v=level*Math.sin(i*2*Math.PI*137/SR);src[2*i]+=v;src[2*i+1]+=v;}
 return src;
}
test("a candidate that actually passes the old whole-source aggregate screen must also preserve its independent bands",()=>{
 const src=backgroundControl(.02);
 let invoked=false;
 const proof=measureDrumAttackPreparation(src,.93,(s,b,a,r)=>{
  invoked=true;
  const report=measureDrumBandClock(s,b,a,r);
  assert(report);
  const failed=report.flatMap(x=>x!.bandRows.flatMap(band=>band.quarters.filter(row=>row.lostPreviouslyMatched>0).map(row=>({band:band.band,lost:row.lostPreviouslyMatched}))));
  console.log("old aggregate approved, independent band losses:",JSON.stringify(failed));
  assert(!drumBandClockPreserved(report));
  return drumBandClockPreserved(report);
 });
 assert(invoked,"the existing aggregate proof must actually pass before the extra guard runs");
 assert.equal(proof,null);
});

test("a different complete source can still qualify for actual attack preparation with the band guard",()=>{
 const source=backgroundControl(.035);let invoked=false;
 const proof=measureDrumAttackPreparation(source,.93,(s,b,a,r)=>{
  invoked=true;return drumBandClockPreserved(measureDrumBandClock(s,b,a,r));
 });
 assert(invoked);assert(drumAttackProofAccepted(proof));
});
