/** A source-clock candidate for the musical planner. This does not find a
 * meter or a downbeat: it keeps the caller's independently established
 * physical beat level and checks whether the recording supports a stable
 * phase without following arbitrary isolated attacks. */
export type Band = "low"|"mid"|"high";
export type Event = {timeMs:number;strength:number};
export type View = {sourceSha256:string;assetSha256:string;evidenceId:string;durationMs:number;bands:Record<Band,readonly Event[]>};
export type PhysicalTempo={sourceSha256:string;durationMs:number;periodMs:number;evidenceId:string;verifiedBySourceMeasurement:true};
type Phase={phaseMs:number;strength:number;count:number};
type Window={startMs:number;endMs:number};
export type PhaseWitness={view:"mix"|"drums";band:Band;phaseMs:number;concentration:number;events:number};
export type ClockResult={status:"stable-beat-phase"|"abstain";reason:string;periodMs:number|null;phaseMs:number|null;gridMs:number[];training:PhaseWitness[];holdout:{window:Window;mixBands:number;drumBands:number;sharedBands:number}[];eligibleForBarPlacement:false};
const SHA=/^[0-9a-f]{64}$/;
const BANDS:Band[]=["low","mid","high"];
const mod=(x:number,p:number)=>((x%p)+p)%p;
const wrap=(x:number,p:number)=>mod(x+p/2,p)-p/2;
const distance=(a:number,b:number,p:number)=>Math.abs(wrap(a-b,p));
function validView(v:View,p:PhysicalTempo){
 return v.sourceSha256===p.sourceSha256&&SHA.test(v.assetSha256)&&v.evidenceId.length>0&&
  Number.isFinite(v.durationMs)&&Math.abs(v.durationMs-p.durationMs)<.01&&
  BANDS.every(b=>v.bands[b].every((e,i,a)=>Number.isFinite(e.timeMs)&&e.timeMs>=0&&e.timeMs<=v.durationMs&&
    Number.isFinite(e.strength)&&e.strength>=0&&e.strength<=1&&(!i||e.timeMs>a[i-1]!.timeMs)));
}
function phase(events:readonly Event[],period:number,window:Window):Phase {
 let real=0,imag=0,mass=0,count=0;
 for(const e of events){if(e.timeMs<window.startMs||e.timeMs>=window.endMs||e.strength<=0)continue;
   const angle=2*Math.PI*mod(e.timeMs,period)/period;
   // Strength is already bounded 0..1. Preserve relative accent strength;
   // explicit per-quarter support and independent views protect against a fill.
   const w=e.strength;real+=w*Math.cos(angle);imag+=w*Math.sin(angle);mass+=w;count++;
 }
 return {phaseMs:mod(Math.atan2(imag,real)*period/(2*Math.PI),period),strength:mass?Math.hypot(real,imag)/mass:0,count};
}
const avgPhase=(phases:number[],period:number)=>mod(Math.atan2(phases.reduce((x,p)=>x+Math.sin(2*Math.PI*p/period),0),phases.reduce((x,p)=>x+Math.cos(2*Math.PI*p/period),0))*period/(2*Math.PI),period);
function qualify(p:Phase,window:Window,period:number){
 // Need repeated events, not a single isolated transient or silent section.
 return p.count>=Math.max(24, Math.floor((window.endMs-window.startMs)/period*.35))&&p.strength>=.10;
}
export function buildSteadySourceClock(tempo:PhysicalTempo,mix:View,drums:View):ClockResult {
 const res:ClockResult={status:"abstain",reason:"unverified physical clock or source identity",periodMs:null,phaseMs:null,gridMs:[],training:[],holdout:[],eligibleForBarPlacement:false};
 if(!SHA.test(tempo.sourceSha256)||tempo.verifiedBySourceMeasurement!==true||!tempo.evidenceId||
  !Number.isFinite(tempo.periodMs)||tempo.periodMs<200||tempo.periodMs>1500||
  !Number.isFinite(tempo.durationMs)||tempo.durationMs<tempo.periodMs*64||
  !validView(mix,tempo)||!validView(drums,tempo)||mix.assetSha256!==tempo.sourceSha256||
  mix.assetSha256===drums.assetSha256||new Set([tempo.evidenceId,mix.evidenceId,drums.evidenceId]).size!==3)return res;
 const p=tempo.periodMs,d=tempo.durationMs;res.periodMs=p;
 const windows=Array.from({length:4},(_,i)=>({startMs:d*i/4,endMs:d*(i+1)/4}));
 const trainingWindow={startMs:0,endMs:d/2},training:PhaseWitness[]=[];
 for(const [label,v] of [["mix",mix],["drums",drums]] as const)for(const band of BANDS){
   const both=phase(v.bands[band],p,trainingWindow);
   const q0=phase(v.bands[band],p,windows[0]!),q1=phase(v.bands[band],p,windows[1]!);
   if(qualify(q0,windows[0]!,p)&&qualify(q1,windows[1]!,p)&&
      distance(q0.phaseMs,q1.phaseMs,p)<=.13*p&&
      distance(q0.phaseMs,both.phaseMs,p)<=.1*p&&distance(q1.phaseMs,both.phaseMs,p)<=.1*p)
     training.push({view:label,band,phaseMs:both.phaseMs,concentration:both.strength,events:both.count});
 }
 res.training=training;
 // A pair of independently measured views must agree on a single phase
 // cluster. Do not average opposite-phase or half-time families.
 const clusters=training.map(seed=>training.filter(x=>distance(x.phaseMs,seed.phaseMs,p)<=.10*p))
   .filter(c=>c.filter(x=>x.view==="mix").length>=2&&c.filter(x=>x.view==="drums").length>=2&&BANDS.some(b=>c.some(x=>x.view==="mix"&&x.band===b)&&c.some(x=>x.view==="drums"&&x.band===b)));
 clusters.sort((a,b)=>b.length-a.length);
 if(!clusters.length){res.reason="no common training beat-phase cluster";return res;}
 const selected=clusters[0]!,origin=avgPhase(selected.map(x=>x.phaseMs),p);
 if(clusters.slice(1).some(x=>x.length===selected.length&&distance(avgPhase(x.map(y=>y.phaseMs),p),origin,p)>.10*p)){
   res.reason="competing beat-phase clusters";return res;
 }
 if(selected.some(x=>distance(x.phaseMs,origin,p)>.09*p)){
   res.reason="training phase disagreement";return res;
 }
 // Freeze the training origin. Holdout results cannot retune it.
 for(const window of windows.slice(2)){
   const good=selected.filter(s=>{
     const v=s.view==="mix"?mix:drums;const q=phase(v.bands[s.band],p,window);
     return qualify(q,window,p)&&distance(q.phaseMs,s.phaseMs,p)<=.12*p&&distance(q.phaseMs,origin,p)<=.12*p;
   });
   const mixBands=good.filter(x=>x.view==="mix").length,drumBands=good.filter(x=>x.view==="drums").length;
   const sharedBands=BANDS.filter(b=>good.some(x=>x.view==="mix"&&x.band===b)&&good.some(x=>x.view==="drums"&&x.band===b)).length;
   res.holdout.push({window,mixBands,drumBands,sharedBands});
 }
 if(res.holdout.some(x=>x.mixBands<2||x.drumBands<2||x.sharedBands<1)){
   res.reason="held-out phase not independently corroborated";return res;
 }
 res.status="stable-beat-phase";res.reason="two training and two held-out quarters corroborate one constant phase";res.phaseMs=origin;
 // Calculate every ordinal from one origin, not successive rounded phases.
 // These are a phase-clock prediction; not a declaration that each beat
 // contains an onset, not a bar/downbeat and not a lyric-fit decision.
 for(let ordinal=0;;ordinal++){const ms=origin+ordinal*p;if(ms>d)break;res.gridMs.push(ms);}
 return res;
}
