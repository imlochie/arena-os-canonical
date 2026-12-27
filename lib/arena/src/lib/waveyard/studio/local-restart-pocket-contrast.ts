type Pulse={strength:number;phaseDegrees:number};
type Role="bass"|"other";
type Window={nativeOriginal:Pulse;nativeDrums:Pulse;projectedDonor:Record<Role,Pulse>};
const wrap=(v:number)=>((v+180)%360+360)%360-180;
const valid=(p:Pulse)=>Number.isFinite(p.strength)&&p.strength>=.1&&p.strength<=1&&Number.isFinite(p.phaseDegrees);
export type LocalRestartPocketContrast={
 nativeRepeat:"preserved"|"changed"|"unverified";
 nativeOriginalChangeMs:number|null;nativeDrumChangeMs:number|null;
 perRole:Record<Role,{initialRelativeMs:number|null;returnRelativeMs:number|null;changeMs:number|null}>;
 donorPocket:"similar"|"coherent-change"|"different-role-change"|"unverified";
};
/** Distinguish a source's own local rhythmic character from a new donor
 * contrast at a repeat. Onset-envelope phase is not a beat or a note onset.
 * It may change as instrumentation changes. Report-only: no shift, no
 * acceptance override and no claim about a rendered donor. */
export function compareLocalRestartPocket(input:{bpm:number;first:Window;returned:Window}):LocalRestartPocketContrast|null{
 const {bpm,first,returned}=input;
 if(!Number.isFinite(bpm)||bpm<40||bpm>240)return null;
 const delta=(a:Pulse,b:Pulse)=>valid(a)&&valid(b)?wrap(a.phaseDegrees-b.phaseDegrees)/360*60000/bpm:null;
 const nativeOriginalChangeMs=delta(returned.nativeOriginal,first.nativeOriginal),nativeDrumChangeMs=delta(returned.nativeDrums,first.nativeDrums);
 const nativeRepeat=nativeOriginalChangeMs===null||nativeDrumChangeMs===null?"unverified":
   Math.abs(nativeOriginalChangeMs)<=10&&Math.abs(nativeDrumChangeMs)<=10?"preserved":"changed";
 const role=(r:Role)=>{
  const initialRelativeMs=delta(first.projectedDonor[r],first.nativeDrums),returnRelativeMs=delta(returned.projectedDonor[r],returned.nativeDrums);
  const changeMs=initialRelativeMs===null||returnRelativeMs===null?null:wrap((returnRelativeMs-initialRelativeMs)*bpm/60000*360)/360*60000/bpm;
  return {initialRelativeMs,returnRelativeMs,changeMs};
 };
 const perRole={bass:role("bass"),other:role("other")};
 const a=perRole.bass.changeMs,b=perRole.other.changeMs;
 const donorPocket=nativeRepeat!=="preserved"||a===null||b===null?"unverified":
   Math.max(Math.abs(a),Math.abs(b))<=35?"similar":
   Math.abs(a)>=35&&Math.abs(b)>=35&&Math.sign(a)===Math.sign(b)&&Math.abs(a-b)<=20?"coherent-change":"different-role-change";
 return {nativeRepeat,nativeOriginalChangeMs,nativeDrumChangeMs,perRole,donorPocket};
}
