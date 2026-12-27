/** Conservative local clock evidence. Numeric pulse observations only;
 * does not render, infer missing notes or approve an arrangement. A stable
 * performance, uncertain windows or an ordinal disagreement abstain. */
export type VariablePulseView={bpm:number;strength:number;runnerStrength:number;phaseDegrees:number};
export type VariablePulseWindow={midMs:number;raw:readonly VariablePulseView[];drums:readonly VariablePulseView[]};
export type VariablePulseAnchor={midMs:number;bpm:number;drumPhase:number;rawPhase:number;drumCycle:number;rawCycle:number};
const wrap=(x:number)=>x-Math.round(x);
const valid=(x:VariablePulseView)=>[x.bpm,x.strength,x.runnerStrength,x.phaseDegrees].every(Number.isFinite)&&x.bpm>=50&&x.bpm<=220&&x.strength>=.1&&x.runnerStrength>0&&x.strength>=x.runnerStrength*1.15;
function view(v:readonly VariablePulseView[]){
 const usable=v.filter(valid);if(usable.length<2)return null;
 const bpm=usable.map(a=>a.bpm).sort((a,b)=>a-b),mid=(bpm[0]!+bpm.at(-1)!)/2;
 if(bpm.at(-1)!-bpm[0]!>.25)return null;
 const phase=usable[0]!.phaseDegrees/360;
 if(usable.some(a=>Math.abs(wrap(a.phaseDegrees/360-phase))>.12))return null;
 return {bpm:mid,phase:wrap(phase+usable.reduce((s,a)=>s+wrap(a.phaseDegrees/360-phase),0)/usable.length)};
}
export function unwrapVariablePulse(windows:readonly VariablePulseWindow[],durationMs:number):VariablePulseAnchor[]|null{
 if(!Number.isFinite(durationMs)||durationMs<90000||durationMs>360000||windows.length<8)return null;
 const anchors:VariablePulseAnchor[]=[];
 for(const w of windows){
  if(!Number.isFinite(w.midMs)||w.midMs<=0||w.midMs>=durationMs)return null;
  const a=view(w.raw),b=view(w.drums);if(!a||!b||Math.abs(a.bpm-b.bpm)>.25)continue;
  const bpm=(a.bpm+b.bpm)/2,last=anchors.at(-1);
  if(!last){anchors.push({midMs:w.midMs,bpm,drumPhase:b.phase,rawPhase:a.phase,drumCycle:b.phase,rawCycle:a.phase});continue;}
  const delta=w.midMs-last.midMs;if(delta<6000||delta>24000)return null;
  // Full BPM but phases are measured at twice that pulse frequency.
  const expected=(last.bpm+bpm)*delta/60000;
  const drumCycle=b.phase+Math.round(last.drumCycle+expected-b.phase),rawCycle=a.phase+Math.round(last.rawCycle+expected-a.phase);
  if(Math.abs((drumCycle-last.drumCycle)-(rawCycle-last.rawCycle))>.15||Math.abs(drumCycle-last.drumCycle-expected)>.35||drumCycle<=last.drumCycle||rawCycle<=last.rawCycle)return null;
  anchors.push({midMs:w.midMs,bpm,drumPhase:b.phase,rawPhase:a.phase,drumCycle,rawCycle});
 }
 if(anchors.length<8||anchors[0]!.midMs>24000||durationMs-anchors.at(-1)!.midMs>24000)return null;
 const bpms=anchors.map(a=>a.bpm),range=Math.max(...bpms)-Math.min(...bpms);
 if(range<1.5||range>10)return null;
 // Require corroborated change across several distinct windows rather than a
 // single outlier masquerading as expressive tempo.
 const n=Math.floor(bpms.length/3),a=bpms.slice(0,n).reduce((s,v)=>s+v,0)/n,b=bpms.slice(-n).reduce((s,v)=>s+v,0)/n;
 if(Math.abs(b-a)<1.2)return null;
 return anchors;
}
