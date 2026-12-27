type Plan=Record<string,unknown>;
type ParsedPlan={valid:boolean;plan:Plan|null};
function readPlan(raw:string|null):ParsedPlan{
 if(raw===null)return {valid:true,plan:null};
 try{
  const s=JSON.parse(raw);
  if(!s||typeof s!=="object"||Array.isArray(s))return {valid:false,plan:null};
  const plan=s.mashupPlan;
  return plan===undefined||plan===null?{valid:true,plan:null}:
   typeof plan==="object"&&!Array.isArray(plan)?{valid:true,plan}:{valid:false,plan:null};
 }catch{return {valid:false,plan:null};}
}
function stable(value:unknown):string{
 if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";
 if(value!==null&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stable((value as Record<string,unknown>)[k])).join(",")+"}";
 return JSON.stringify(value);
}
/** GET, subsequent version saves and meeting points read the latest plan.
 * A restore may need an immutable new checkpoint, not an overwrite of an
 * earlier snapshot. Preserve the selected plan exactly; never inherit a
 * newer plan if the selected version had none. Does not validate audio. */
export function restoredMashupProvenance(selectedRaw:string,latestRaw:string|null):{appendCheckpoint:boolean;plan:Plan|null}|null{
 const selected=readPlan(selectedRaw),latest=readPlan(latestRaw);
 if(!selected.valid)return null;
 return {appendCheckpoint:!latest.valid||stable(selected.plan)!==stable(latest.plan),plan:selected.plan};
}
export function bindRestoredMashupProvenance<T extends object>(liveSnapshot:T,plan:Plan|null):T&{mashupPlan?:Plan}{
 return plan===null?liveSnapshot:{...liveSnapshot,mashupPlan:plan};
}
