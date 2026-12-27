import type {PulseQuarter} from "./native-coherent-pulse";
/** A physical subdivision origin is not a musical bar/phrase origin.
 * This evidence may reject a timing candidate, but never licenses a
 * placement, a stem edit, looping, or a full arrangement on its own. */
export type PhysicalPhaseObservations = {
 bpm:number;
 drums:readonly PulseQuarter[];
 raw:readonly PulseQuarter[];
 bands:Readonly<Record<"low"|"middle"|"upper",readonly PulseQuarter[]>>;
};
const wrap=(x:number)=>((x+.5)%1+1)%1-.5;
const phase=(q:PulseQuarter)=>-q.phaseDegrees/360;
const phaseMean=(q:readonly PulseQuarter[])=>Math.atan2(q.reduce((s,x)=>s+Math.sin(2*Math.PI*phase(x)),0),q.reduce((s,x)=>s+Math.cos(2*Math.PI*phase(x)),0))/(2*Math.PI);
const valid=(q:readonly PulseQuarter[])=>q.length===4&&q.every(x=>Number.isFinite(x.strength)&&x.strength>=.1&&x.strength<=1&&Number.isFinite(x.phaseDegrees)&&Math.abs(x.phaseDegrees)<=180);
const stable=(q:readonly PulseQuarter[])=>valid(q)&&q.every(x=>Math.abs(wrap(phase(x)-phaseMean(q.slice(0,2))))<=.1);
export function provePhysicalPhaseOrigin(input:PhysicalPhaseObservations){
 const {bpm,drums,raw,bands}=input;
 if(!Number.isFinite(bpm)||bpm<40||bpm>480||!stable(drums)||!stable(raw))return null;
 const agrees=(q:readonly PulseQuarter[])=>stable(q)&&q.every((x,i)=>Math.abs(wrap(phase(x)-phase(drums[i]!)))<=.1);
 if(!agrees(raw))return null;
 const supportiveBands=(["low","middle","upper"] as const).filter(k=>agrees(bands[k]));
 if(!supportiveBands.length)return null;
 const periodMs=60000/bpm,originCycles=phaseMean(drums.slice(0,2));
 const maxHeldOutMs=Math.max(...drums.slice(2).map(q=>Math.abs(wrap(phase(q)-originCycles))*periodMs));
 return {bpm,periodMs,originCycles,supportiveBands,maxHeldOutMs};
}
export function proveCommonPhysicalPhase(input:{lead:PhysicalPhaseObservations;donor:PhysicalPhaseObservations;ordinaryRatio:number}){
 const lead=provePhysicalPhaseOrigin(input.lead),donor=provePhysicalPhaseOrigin(input.donor);
 if(!lead||!donor||!Number.isFinite(input.ordinaryRatio)||input.ordinaryRatio<=0)return null;
 const ratio=lead.periodMs/donor.periodMs;
 if(Math.abs(Math.log(ratio))>Math.log(1.04)||Math.abs(Math.log(input.ordinaryRatio))-Math.abs(Math.log(ratio))<.16)return null;
 const entryResidueMs=((lead.originCycles-donor.originCycles)%1+1)%1*lead.periodMs;
 return {lead,donor,ratio,entryResidueMs,absoluteEntry:"unverified" as const};
}
export function physicalEntryErrorMs(proof:NonNullable<ReturnType<typeof proveCommonPhysicalPhase>>,entryMs:number){
 if(!Number.isFinite(entryMs)||entryMs<0)return null;
 return Math.abs(wrap((entryMs-proof.entryResidueMs)/proof.lead.periodMs))*proof.lead.periodMs;
}
