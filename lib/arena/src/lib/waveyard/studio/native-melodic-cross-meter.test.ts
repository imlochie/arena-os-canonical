import assert from "node:assert/strict";
import test from "node:test";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureNativeMelodicCrossMeter} from "./native-melodic-cross-meter";

const RATE=44100,SECONDS=48,frames=RATE*SECONDS;
const clock=(id:string,bpm:number,source:string,checks:NativeRoleClock["stemChecksums"]):NativeRoleClock=>({sourceId:id,bpm,sourceChecksumSha256:source,stemChecksums:checks,frames,sampleRate:44100,confidence:1,beatGridMs:Array.from({length:Math.floor(SECONDS*bpm/60)},(_,i)=>i*60000/bpm)});
const lead=clock("lead",90,"1".repeat(64),{drums:"2".repeat(64)});
const donor=clock("donor",133.5,"3".repeat(64),{bass:"4".repeat(64),other:"5".repeat(64)});
const pulse=(period:number,freqs:number[],amplitude=.4,latePeriod=period)=>{
 const pcm=new Float32Array(frames*2);
 for(let i=0;i<frames;i++){const t=i/RATE,u=t<SECONDS/2?t%period:(t-SECONDS/2)%latePeriod;
  if(u>=.28)continue;
  const env=Math.sin(Math.PI*Math.min(1,u/.035)/2)*Math.exp(-4*u);
  const v=freqs.reduce((s,f)=>s+Math.sin(2*Math.PI*f*u),0)*env*amplitude/freqs.length;pcm[i*2]=pcm[i*2+1]=v;
 }
 return pcm;
};
const role=(c:NativeRoleClock,name:"drums"|"bass"|"other",pcm:Float32Array):NativeRolePcm=>({sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksums[name]!,role:name,sampleRate:44100,pcm});
const good={
 lead,donor,leadDrums:role(lead,"drums",pulse(2*60/lead.bpm,[75,290])),
 donorBass:role(donor,"bass",pulse(3*60/donor.bpm,[90,320])),
 donorOther:role(donor,"other",pulse(3*60/donor.bpm,[900,3100]))
};
test("independent active bands can corroborate a near-unity 2:3 melodic grouping",()=>{
 const a=measureNativeMelodicCrossMeter(good);assert(a);
 assert.equal(a.crossPulse.leadBeats,2);assert.equal(a.crossPulse.donorBeats,3);
 assert.equal(a.crossPulse.durationRatio,2*donor.bpm/(3*lead.bpm));
 assert.equal(a.sourceChecksums.other,good.donorOther.stemChecksumSha256);
 assert(a.roles.bass.every(b=>b.length===4&&b.every(q=>q.recurrence>=.15)));
});
test("reject missing energy in a required independent band and disagreement in a held-out quarter",()=>{
 const quiet=role(donor,"other",pulse(3*60/donor.bpm,[900,3100],.0004));
 assert.equal(measureNativeMelodicCrossMeter({...good,donorOther:quiet}),null);
 const inconsistent=role(donor,"other",pulse(3*60/donor.bpm,[900,3100],.4,1.04));
 assert.equal(measureNativeMelodicCrossMeter({...good,donorOther:inconsistent}),null);
});
test("do not reinterpret ordinary in-domain, wrong source or duplicate stems",()=>{
 assert.equal(measureNativeMelodicCrossMeter({...good,donor:{...donor,bpm:90}}),null);
 assert.equal(measureNativeMelodicCrossMeter({...good,donorOther:{...good.donorOther,sourceChecksumSha256:"6".repeat(64)}}),null);
 assert.equal(measureNativeMelodicCrossMeter({...good,donorOther:{...good.donorOther,pcm:good.donorBass.pcm}}),null);
});

test("the inverse 3:2 grouping uses the same fixed role-band criteria",()=>{
 const l={...lead,bpm:133.5},d={...donor,bpm:90};
 const a=measureNativeMelodicCrossMeter({lead:l,donor:d,
  leadDrums:role(l,"drums",pulse(3*60/l.bpm,[80,300])),
  donorBass:role(d,"bass",pulse(2*60/d.bpm,[100,330])),
  donorOther:role(d,"other",pulse(2*60/d.bpm,[1200,3600]))});
 assert(a);assert.equal(a.crossPulse.leadBeats,3);assert.equal(a.crossPulse.donorBeats,2);
 assert.equal(a.crossPulse.durationRatio,3*d.bpm/(2*l.bpm));
});
