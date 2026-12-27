import {weightedPulseEnvelopeSet,measureCoherentPulse,pulseWrap} from "./native-coherent-pulse";
import {measureAliasTimelinePulse} from "./native-meter-alias";
import {unwrapVariablePulse,type VariablePulseAnchor,type VariablePulseWindow} from "./variable-pulse-evidence";
import type {TimeStretchMapPoint} from "../elastic";
const SR=44100,FR=44.1,span=(pcm:Float32Array)=>pcm.length/2/FR;
const circular=(x:number)=>x-Math.round(x);
type Bands=ReturnType<typeof weightedPulseEnvelopeSet>;
const BANDS=["all","middle","upper"] as const;
import {validVariableClockPoints,interpolateVariableClock,percentile,type VariableClockGeometry,type ClockWindow,type VariableClockRenderProof,type VariableClockHoldout} from "./variable-drum-geometry";
export {variableClockRenderAccepted} from "./variable-drum-geometry";
export function intervalLevel(pcm:Float32Array,start:number,end:number){const lo=Math.max(0,Math.round(start*FR))*2,hi=Math.min(pcm.length,Math.round(end*FR)*2);let s=0,p=0;for(let j=lo;j<hi;j++){const x=pcm[j]!;s+=x*x;p=Math.max(p,Math.abs(x));}return {rmsDb:20*Math.log10(Math.max(1e-9,Math.sqrt(s/Math.max(1,hi-lo)))),peakDb:20*Math.log10(Math.max(1e-9,p))};}
export function variableClockWindows(durationMs:number){
 const training:ClockWindow[]=[],holdout:ClockWindow[]=[];
 for(let lo=16000;lo+12000<durationMs;lo+=16000)training.push({lo,hi:lo+12000,mid:lo+6000});
 for(let i=1;i<training.length;i++){const mid=(training[i-1]!.mid+training[i]!.mid)/2;holdout.push({lo:mid-1500,hi:mid+1500,mid});}
 for(let lo=2000;lo<16000;lo+=4000)holdout.push({lo:lo+300,hi:lo+1700,mid:lo+1000});
 const end=training.at(-1)?.hi??durationMs;
 if(durationMs-end>=5000)holdout.push({lo:end+1000,hi:durationMs-3000,mid:(end+durationMs-2000)/2});
 return {training,holdout:holdout.sort((a,b)=>a.mid-b.mid)};
}
function tempoView(env:Bands,nominal:number,w:ClockWindow){return BANDS.map(band=>{
 const rows=[];for(let b=nominal*2*.95;b<=nominal*2*1.05;b+=.1){const p=measureAliasTimelinePulse(env[band],[0],b,w.lo,w.hi);rows.push({b,...p});}
 rows.sort((a,b)=>b.strength-a.strength);const peak=rows[0]!,runner=rows.find(x=>Math.abs(x.b-peak.b)>2.5);
 return {bpm:peak.b/2,strength:peak.strength,runnerStrength:runner?.strength??0,phaseDegrees:pulseWrap(peak.phaseDegrees+360*peak.b*w.mid/60000)};
 });}
function denseView(env:Bands,mid:number,bpm:number,half:number){
 const ps=BANDS.map(b=>measureAliasTimelinePulse(env[b],[0],bpm*2,mid-half,mid+half)).filter(p=>p.strength>=.18).map(p=>circular(p.phaseDegrees/360+bpm*2*mid/60000));
 if(ps.length<2||ps.some(x=>Math.abs(circular(x-ps[0]!))>.12))return null;
 return circular(ps[0]!+ps.reduce((s,x)=>s+circular(x-ps[0]!),0)/ps.length);
}
export function densePulseAnchors(raw:Bands,drums:Bands,coarse:readonly VariablePulseAnchor[],training:readonly ClockWindow[],donorPcm:Float32Array){
 if(coarse.length<8)return null;
 function bpmAt(mid:number){const c=coarse;if(mid<=c[0]!.midMs)return c[0]!.bpm;if(mid>=c.at(-1)!.midMs)return c.at(-1)!.bpm;const i=c.findIndex(x=>x.midMs>=mid),a=c[i-1]!,b=c[i]!;return a.bpm+(b.bpm-a.bpm)*(mid-a.midMs)/(b.midMs-a.midMs);}
 const intro=Array.from({length:4},(_,i)=>({mid:1000+4000*i,half:1000})).filter(w=>intervalLevel(donorPcm,w.mid-w.half,w.mid+w.half).rmsDb>=-45);
 const windows=[...intro,...training.flatMap(w=>[-4000,0,4000].map(d=>({mid:w.mid+d,half:2000})))];
 const anchors:VariablePulseAnchor[]=[];
 for(const w of windows){const bpm=bpmAt(w.mid),d=denseView(drums,w.mid,bpm,w.half),r=denseView(raw,w.mid,bpm,w.half);
  if(d===null||r===null||Math.abs(circular(d-r))>.15)continue;
  const last=anchors.at(-1);if(!last){anchors.push({midMs:w.mid,bpm,drumPhase:d,rawPhase:r,drumCycle:d,rawCycle:r});continue;}
  const delta=w.mid-last.midMs,expected=(bpm+last.bpm)*delta/60000,dc=d+Math.round(last.drumCycle+expected-d),rc=r+Math.round(last.rawCycle+expected-r);
  if(delta<=0||delta>12000||dc<=last.drumCycle||rc<=last.rawCycle||Math.abs((dc-last.drumCycle)-(rc-last.rawCycle))>.18||Math.abs(dc-last.drumCycle-expected)>.4)return null;
  anchors.push({midMs:w.mid,bpm,drumPhase:d,rawPhase:r,drumCycle:dc,rawCycle:rc});
 }
 if(anchors.length<24||anchors.length<.9*windows.length||anchors[0]!.midMs>24000||span(donorPcm)-anchors.at(-1)!.midMs>24000)return null;
 // An audible intro may not be skipped to acquire a convenient anchor.
 for(let lo=0;lo+2000<anchors[0]!.midMs-2000;lo+=2000)if(intervalLevel(donorPcm,lo,lo+2000).rmsDb>=-45)return null;
 return anchors;
}
export type VariableClockInput={leadOriginal:Float32Array;leadDrums:Float32Array;donorOriginal:Float32Array;donorDrums:Float32Array;leadNominalBpm:number;donorNominalBpm:number};
export function detectVariableDrumClock(input:VariableClockInput,onReject?:(reason:string,detail?:unknown)=>void):VariableClockGeometry|null{
 const refuse=(reason:string,detail?:unknown)=>{onReject?.(reason,detail);return null;};
 const {leadOriginal,leadDrums,donorOriginal,donorDrums,leadNominalBpm,donorNominalBpm}=input;
 const lf=leadDrums.length/2,df=donorDrums.length/2;
 if(!Number.isSafeInteger(lf)||!Number.isSafeInteger(df)||df<90*SR||lf<=df||lf>360*SR||leadOriginal.length!==leadDrums.length||donorOriginal.length!==donorDrums.length||![leadNominalBpm,donorNominalBpm].every(x=>Number.isFinite(x)&&x>=60&&x<=170)||donorNominalBpm/leadNominalBpm<.95||donorNominalBpm/leadNominalBpm>1.09)return refuse("outside complete drum clock scope");
 const de=weightedPulseEnvelopeSet(donorDrums),raw=weightedPulseEnvelopeSet(donorOriginal),sourceSpan=span(donorDrums),{training,holdout}=variableClockWindows(sourceSpan);
 const observations:VariablePulseWindow[]=training.map(w=>({midMs:w.mid,raw:tempoView(raw,donorNominalBpm,w),drums:tempoView(de,donorNominalBpm,w)}));
 const coarse=unwrapVariablePulse(observations,sourceSpan);if(!coarse)return refuse("variable source consensus absent");
 const dense=densePulseAnchors(raw,de,coarse,training,donorDrums);if(!dense)return refuse("dense ordinal proof absent");
 const le=weightedPulseEnvelopeSet(leadDrums),lr=weightedPulseEnvelopeSet(leadOriginal);
 const ln=measureCoherentPulse({...le.all,coarseBpm:leadNominalBpm}),ld=measureCoherentPulse({...le.all,coarseBpm:leadNominalBpm*2}),lo=measureCoherentPulse({...lr.all,coarseBpm:leadNominalBpm*2});
 if(!ln?.stable||!ld?.stable||!lo?.stable||Math.max(ln.bpm,ld.bpm/2,lo.bpm/2)-Math.min(ln.bpm,ld.bpm/2,lo.bpm/2)>.1)return refuse("native lead clock not stable",{ln,ld,lo});
 const leadBpm=(ln.bpm+ld.bpm/2+lo.bpm/2)/3,period=60000/leadBpm,subPeriod=period/2;
 // The first coarse anchor determines full-beat ordinal. Earlier verified
 // dense phases extend backwards into the actual first active performance.
 const first=dense.find(x=>x.midMs===coarse[0]!.midMs),end=dense.at(-1)!;if(!first)return refuse("first coarse phase not corroborated");
 const leadDouble=measureAliasTimelinePulse(le.all,[0],2*leadBpm,8000,40000),leadFull=measureAliasTimelinePulse(le.all,[0],leadBpm,8000,40000),donorFull=measureAliasTimelinePulse(de.all,[0],first.bpm,first.midMs-8000,first.midMs+8000);
 if(Math.min(leadFull.strength,leadDouble.strength,donorFull.strength)<.15)return refuse("full pulse ordinal evidence weak");
 const targetPhase=first.drumPhase-leadDouble.phaseDegrees/360,near=first.midMs*first.bpm/leadBpm,sub=(Math.round(near/subPeriod-targetPhase)+targetPhase)*subPeriod,sourcePhase=pulseWrap(donorFull.phaseDegrees+360*first.bpm*first.midMs/60000);
 const candidates=[sub-subPeriod,sub,sub+subPeriod].map(ms=>({ms,error:Math.abs(pulseWrap(leadFull.phaseDegrees+360*leadBpm*ms/60000-sourcePhase))})).sort((a,b)=>a.error-b.error);
 const best=candidates[0]!,sameClass=candidates.filter(x=>Math.abs(Math.abs(x.ms-best.ms)-period)<1e-6||x===best).sort((a,b)=>Math.abs(a.ms-near)-Math.abs(b.ms-near)),otherClass=candidates.find(x=>!sameClass.includes(x));
 if(best.error>45||!otherClass||otherClass.error-best.error<30||sameClass.length>1&&Math.abs(Math.abs(sameClass[0]!.ms-near)-Math.abs(sameClass[1]!.ms-near))<.1*period)return refuse("full beat ordinal ambiguous",{candidates,near});
 const base=sameClass[0]!.ms,at=(x:VariablePulseAnchor)=>base+(x.drumCycle-first.drumCycle)*subPeriod;
 const frames=Math.round((at(end)+(sourceSpan-end.midMs)*end.bpm/leadBpm)*FR),points=[{inputFrame:0,outputFrame:0},...dense.map(x=>({inputFrame:Math.round(x.midMs*FR),outputFrame:Math.round(at(x)*FR)})),{inputFrame:df,outputFrame:frames}];
 if(!validVariableClockPoints(points,df,frames)||frames>=lf||lf>frames*2)return refuse("map extent or repeat refused",{frames,lf,points});
 const restartFrame=Math.round(Math.ceil(frames/(period*FR))*period*FR),gapFrames=restartFrame-frames;
 if(!Number.isSafeInteger(gapFrames)||gapFrames<0||gapFrames>17640||lf-restartFrame<SR*25||lf-restartFrame>frames)return refuse("repeat length or gap refused",{lf,frames,gapFrames,restartFrame});
 const head=intervalLevel(donorDrums,0,100),tail=intervalLevel(donorDrums,sourceSpan-100,sourceSpan);
 if(head.rmsDb>-48||head.peakDb>-35||tail.rmsDb>-48||tail.peakDb>-35)return refuse("restart edges not quiet",{head,tail});
 return {points,ratio:frames/df,frames,restartFrame,gapFrames,leadBpm,training,holdout,coarse,dense};
}
import {timeStretch,timeStretchDrumAttacks,timeStretchMappedDrumAttacks} from "../elastic";
const mapMs=(p:VariableClockGeometry,ms:number)=>interpolateVariableClock(p.points,ms*FR)!/FR;
export function measureVariableClockRender(input:VariableClockInput,p:VariableClockGeometry,baselineRatio:number,baselineAttackMode:boolean,leadOther:Float32Array):VariableClockRenderProof|null{
 const {leadDrums,donorDrums}=input,leadSpan=span(leadDrums),sourceSpan=span(donorDrums);
 if(leadOther.length!==leadDrums.length||!validVariableClockPoints(p.points,donorDrums.length/2,p.frames)||!Number.isFinite(baselineRatio)||baselineRatio<=0)return null;
 const baseline=baselineAttackMode?timeStretchDrumAttacks(donorDrums,baselineRatio,SR):timeStretch(donorDrums,baselineRatio,SR),candidate=timeStretchMappedDrumAttacks(donorDrums,p.ratio,SR,p.points);
 if(candidate.length!==p.frames*2||!baseline.every(Number.isFinite)||!candidate.every(Number.isFinite))return null;
 const be=weightedPulseEnvelopeSet(baseline),ce=weightedPulseEnvelopeSet(candidate),le=weightedPulseEnvelopeSet(leadDrums),oe=weightedPulseEnvelopeSet(leadOther),re=weightedPulseEnvelopeSet(input.leadOriginal),rows:VariableClockHoldout[]=[];
 const bRestart=span(baseline),cRestart=p.restartFrame/FR,period=60000/p.leadBpm;
 let quietWindows=0,quietViolations=0,rejectedActiveWindows=0,sourceActiveWindows=0;
 for(const w of p.holdout){
  const sl=intervalLevel(donorDrums,w.lo,w.hi),bl=intervalLevel(baseline,w.lo*baselineRatio,w.hi*baselineRatio),cl=intervalLevel(candidate,mapMs(p,w.lo),mapMs(p,w.hi));
  if(sl.rmsDb<-45&&sl.peakDb<-30){quietWindows++;if(cl.rmsDb>Math.max(-43,bl.rmsDb+2)||cl.peakDb>Math.max(-28,bl.peakDb+3))quietViolations++;continue;}
  if(sl.rmsDb<-45)continue;
  for(const pass of [0,1]){
   const bLo=w.lo*baselineRatio+(pass?bRestart:0),bHi=w.hi*baselineRatio+(pass?bRestart:0),cLo=mapMs(p,w.lo)+(pass?cRestart:0),cHi=mapMs(p,w.hi)+(pass?cRestart:0);
   if(pass===0&&w.mid>=16000&&w.mid<40000)continue; // the lead phase training interval
   if(bHi>leadSpan-1000||cHi>leadSpan-1000)continue;
   sourceActiveWindows++;let coverage=0;
   for(const band of BANDS)for(const div of [1,2]){
    const bpm=p.leadBpm*div,lb=measureAliasTimelinePulse(le[band],[0],bpm,bLo,bHi),lc=measureAliasTimelinePulse(le[band],[0],bpm,cLo,cHi),ob=measureAliasTimelinePulse(oe[band],[0],bpm,bLo,bHi),oc=measureAliasTimelinePulse(oe[band],[0],bpm,cLo,cHi),b=measureAliasTimelinePulse(be[band],[0,bRestart],bpm,bLo,bHi),c=measureAliasTimelinePulse(ce[band],[0,cRestart],bpm,cLo,cHi);
    if(Math.min(lb.strength,lc.strength,b.strength,c.strength)<.1)continue;
    coverage++;const eb=pulseWrap(b.phaseDegrees-lb.phaseDegrees),ec=pulseWrap(c.phaseDegrees-lc.phaseDegrees);
    const raw=div===2?measureAliasTimelinePulse(re[band],[0],bpm,cLo,cHi):null;
    rows.push({sourceMidMs:w.mid,pass,band,div,baselineMs:Math.abs(eb)/360*period/div,candidateMs:Math.abs(ec)/360*period/div,baselineStrength:b.strength,candidateStrength:c.strength,nativeStrength:Math.min(lb.strength,lc.strength),nativeOtherPhaseDegrees:pulseWrap(lc.phaseDegrees-oc.phaseDegrees),candidateOtherPhaseDegrees:pulseWrap(c.phaseDegrees-oc.phaseDegrees),otherStrength:oc.strength,rawDoubleErrorMs:raw&&raw.strength>=.15?Math.abs(pulseWrap(c.phaseDegrees-raw.phaseDegrees))/360*period/div:null});
   }
   if(coverage<4)rejectedActiveWindows++;
  }
 }
 // Source-selected 2 ms isolated attacks: metrics must not censor failures
 // based on what the candidate produced. Score in each transform's own map.
 const CELL=88,env=(pcm:Float32Array)=>{const o=new Float32Array(Math.floor(pcm.length/2/CELL));for(let i=0;i<o.length;i++){let v=0;for(let j=i*CELL*2;j<(i+1)*CELL*2;j++)v=Math.max(v,Math.abs(pcm[j]!));o[i]=v;}return o;};
 const se=env(donorDrums),b=env(baseline),c=env(candidate);
 const peak=(a:Float32Array,lo:number,hi:number)=>{let ix=Math.max(0,lo),v=0;for(let i=ix;i<=Math.min(a.length-1,hi);i++)if(a[i]!>v){ix=i;v=a[i]!;}return {ix,v};};
 const attacks:{i:number;v:number}[]=[];for(let i=30;i<se.length-30;i++){const v=se[i]!;if(v<.036||v<1.03*se[i-1]!||v<se[i+1]!||peak(se,i-10,i+10).ix!==i)continue;const prior=peak(se,i-9,i-3).v,runner=Math.max(peak(se,i-12,i-3).v,peak(se,i+3,i+12).v);if(v<1.8*prior||v<1.28*runner)continue;if(attacks.length&&i-attacks.at(-1)!.i<45){if(v>attacks.at(-1)!.v)attacks[attacks.length-1]={i,v};}else attacks.push({i,v});}
 const attackQuarters=Array.from({length:4},(_,q)=>{const xs=attacks.filter(a=>a.i*CELL>=donorDrums.length/2*q/4&&a.i*CELL<donorDrums.length/2*(q+1)/4),bp:number[]=[],cp:number[]=[],bt:number[]=[],ct:number[]=[];for(const a of xs){const bm=Math.round(a.i*baselineRatio),cm=Math.round(interpolateVariableClock(p.points,a.i*CELL)!/CELL),bv=peak(b,bm-13,bm+13),cv=peak(c,cm-13,cm+13);bp.push(20*Math.log10(Math.max(1e-9,bv.v/a.v)));cp.push(20*Math.log10(Math.max(1e-9,cv.v/a.v)));bt.push(Math.abs(bv.ix-bm)*CELL/SR*1000);ct.push(Math.abs(cv.ix-cm)*CELL/SR*1000);}
 return {n:xs.length,baselineP10:percentile(bp,.1),candidateP10:percentile(cp,.1),baselineP90Ms:percentile(bt,.9),candidateP90Ms:percentile(ct,.9),baselineLost:bp.filter(x=>x<-6).length,candidateLost:cp.filter(x=>x<-6).length,baselineOver:bp.filter(x=>x>4).length,candidateOver:cp.filter(x=>x>4).length};});
 const correlation=(pcm:Float32Array,lo:number,hi:number)=>{let l=0,r=0,c=0;for(let j=Math.max(0,Math.round(lo*FR));j<Math.min(pcm.length/2,Math.round(hi*FR));j++){const a=pcm[j*2]!,b=pcm[j*2+1]!;l+=a*a;r+=b*b;c+=a*b;}return c/Math.max(1e-12,Math.sqrt(l*r));};
 const activeDelta:number[]=[],stereo:number[]=[];for(let i=100;i+100<sourceSpan-100;i+=100){const s=intervalLevel(donorDrums,i,i+100),before=intervalLevel(baseline,i*baselineRatio,(i+100)*baselineRatio),after=intervalLevel(candidate,mapMs(p,i),mapMs(p,i+100));if(s.rmsDb<-46&&s.peakDb<-30){quietWindows++;if(after.rmsDb>Math.max(-43,before.rmsDb+2)||after.peakDb>Math.max(-28,before.peakDb+3))quietViolations++;continue;}if(s.rmsDb<-37)continue;if(before.rmsDb>-44){activeDelta.push(Math.abs(before.rmsDb-after.rmsDb));stereo.push(Math.abs(correlation(baseline,i*baselineRatio,(i+100)*baselineRatio)-correlation(candidate,mapMs(p,i),mapMs(p,i+100))));}}
 return {rows,quietWindows,quietViolations,rejectedActiveWindows,sourceActiveWindows,activeLevelDeltaP90Db:percentile(activeDelta,.9),stereoDeltaP90:percentile(stereo,.9),attackQuarters};
}
