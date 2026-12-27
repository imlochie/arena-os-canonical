"use client";
import {NATIVE_CHOICES,nativeVisualRoutingChoice,type NativeRoleChoice} from "./native-source-audition";

const names={vocals:"Vocals",drums:"Drums",bass:"Bass",other:"Instruments"} as const;
type Role=keyof typeof names;
const letters=(value:string)=>value.replace(/\.[^.]+$/,"").split(/[\s_-]+/).filter(Boolean).slice(0,2).map(t=>t[0]?.toUpperCase()).join("")||"W";
const positions:Role[]=["vocals","bass","other","drums"];
const icon=(role:Role)=>role==="vocals"?"♩":role==="drums"?"◉":role==="bass"?"≋":"♬";

/** Presentation only: the existing fingerprinted planner and render actions
 * stay in NativeSourceAudition. All source/lead changes return exact supported
 * preset IDs; unsupported picks are visibly locked, not silently approximated. */
export function NativeRoutingPlayer({choice,vocalName,bedName,disabled,onChoice,onAudition}:{choice:NativeRoleChoice;vocalName:string;bedName:string;disabled:boolean;onChoice:(c:NativeRoleChoice)=>void;onAudition:()=>void}){
 const current=NATIVE_CHOICES.find(p=>p.id===choice)!;
 const lead=(side:"vocal"|"bed")=>nativeVisualRoutingChoice(choice,{lead:side});
 const toggle=(role:Role)=>role==="vocals"?null:nativeVisualRoutingChoice(choice,{role});
 return <div className="wy-reference-routing" data-testid="native-visual-routing">
  <header><span>Waveyard</span><strong>Instant Mashup</strong><span>Full tracks</span></header>
  <div className="wy-reference-stage">
   <button className="wy-reference-track wy-reference-a" type="button" aria-label="Use vocal source lead clock" aria-pressed={current.lead==="vocal"} disabled={disabled||!lead("vocal")} onClick={()=>{const next=lead("vocal");if(next&&next!==choice)onChoice(next);}}>
    <span className="wy-reference-art" aria-hidden="true">{letters(vocalName)}</span><span><b>{vocalName}</b><small>{current.lead==="vocal"?"Lead clock":"Source A"}</small></span>
   </button>
   <div className="wy-reference-pads" aria-label="Exact stem choices">
    {positions.map(role=>{const fromBed=role!=="vocals"&&current.fromBed.includes(role),next=toggle(role),source=fromBed?bedName:vocalName;
      return <div className={"wy-reference-pad wy-reference-"+role} key={role}>
       <span className="wy-reference-role-icon" aria-hidden="true">{icon(role)}</span>
       <button type="button" className={"wy-reference-disc "+(fromBed?"from-b":"from-a")} aria-label={names[role]+" from "+source+(next?"; change source":"; confirmed selection")} data-testid={"native-visual-role-"+role} data-source={fromBed?"bed":"vocal"} disabled={disabled||!next} onClick={()=>next&&onChoice(next)} title={next?"Choose the other source without altering the remaining stems":"This source change is not supported by the current verified arrangement mode"}>
        <span aria-hidden="true">{letters(source)}</span><strong>{names[role]}</strong><small>{source}</small>
       </button>
      </div>;
    })}
    <button type="button" className="wy-reference-audition" aria-label="Fit and audition selected stems" data-testid="native-visual-audition" disabled={disabled} onClick={onAudition}><span aria-hidden="true">▶</span><small>Fit &amp; Preview</small></button>
   </div>
   <button className="wy-reference-track wy-reference-b" type="button" aria-label="Use backing source lead clock" aria-pressed={current.lead==="bed"} disabled={disabled||!lead("bed")} onClick={()=>{const next=lead("bed");if(next&&next!==choice)onChoice(next);}}>
    <span className="wy-reference-art" aria-hidden="true">{letters(bedName)}</span><span><b>{bedName}</b><small>{current.lead==="bed"?"Lead clock":"Source B"}</small></span>
   </button>
  </div>
  <p>Tap a stem to choose its source. Unavailable choices stay locked; choose a supported arrangement below. Fit and Preview prepares the full blend without saving it.</p>
 </div>;
}
