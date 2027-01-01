// A new picker action owns only the exact transport instance/cue generation
// at acceptance. A completed recovery cannot restore an older lease. This
// does not cancel previously accepted pending swaps.
export type PickerChoiceAuthority={instance:object|null;play:number;lane:number;closed:boolean;recovering:boolean};
export function capturePickerChoiceLease(read:()=>PickerChoiceAuthority|null):(()=>boolean)|null{
 const initial=read();
 if(!initial||initial.closed||initial.recovering||!initial.instance)return null;
 return ()=>{const actual=read();return !!actual&&!actual.closed&&!actual.recovering&&actual.instance===initial.instance&&actual.play===initial.play&&actual.lane===initial.lane;};
}
