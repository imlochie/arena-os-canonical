const SR=44100,frame=(m:number)=>Math.round(m*44.1);
const validFrames=(...values:number[])=>values.every(v=>Number.isSafeInteger(v)&&v>=0);
function quiet(pcm:Float32Array,a:number,b:number){
 if(!validFrames(a,b)||a<0||b<=a||b>pcm.length/2||pcm.length%2)return false;
 // Every consecutive 10ms block (including the last partial block) must
 // remain below both limits. Never average a word across the quiet span.
 for(let at=a;at<b;at+=441){const end=Math.min(b,at+441);let sum=0,peak=0;for(let i=at*2;i<end*2;i++){const x=pcm[i]!;if(!Number.isFinite(x))return false;sum+=x*x;peak=Math.max(peak,Math.abs(x));}
  if(10*Math.log10(Math.max(1e-20,sum/((end-at)*2)))> -45||20*Math.log10(Math.max(1e-10,peak))> -35)return false;
 }return true;
}
export type QuietPhraseRotation={startFrame:number;endFrame:number;deltaFrames:number;changedStartFrame:number;changedEndFrame:number};
/** A frame permutation, not a new stretch or destructive cut. Moving a
 * phrase transfers an equal quantity of independently quiet neighbouring
 * samples from one boundary to the other, keeping the complete source
 * extent and all sample values. Verify both source and prepared seams.
 * The original source remains the source of truth. */
export function proveQuietPhraseRotation(input:{source:Float32Array;prepared:Float32Array;ratio:number;startFrame:number;endFrame:number;deltaFrames:number}):QuietPhraseRotation|null{
 const {source,prepared,ratio,startFrame:a,endFrame:b,deltaFrames:d}=input,guard=529;
 if(!Number.isFinite(ratio)||ratio<.75||ratio>1.33||!validFrames(a,b)||!Number.isSafeInteger(d)||Math.abs(d)<frame(15)||Math.abs(d)>frame(120)||
    b-a<8*SR||b-a>45*SR||source.length%2||prepared.length%2||prepared.length/2!==Math.round(source.length/2*ratio))return null;
 const lo=Math.min(a,a+d),hi=Math.max(b,b+d);
 // For a positive shift the post-phrase gap is transferred to its front;
 // for a negative shift the pre-phrase gap is transferred to its tail.
 const ranges=d>0?[[a-guard,a+guard],[b-guard,b+d+guard]]:[[a+d-guard,a+guard],[b-guard,b+guard]];
 if(lo<guard||hi+guard>prepared.length/2)return null;
 // Source coordinates are projected conservatively outward. A small map
 // error must not turn an active original consonant into "quiet".
 if(!ranges.every(([l,r])=>quiet(prepared,l!,r!)&&quiet(source,Math.floor(l!/ratio)-guard,Math.ceil(r!/ratio)+guard)))return null;
 return {startFrame:a,endFrame:b,deltaFrames:d,changedStartFrame:lo,changedEndFrame:hi};
}
export function applyQuietPhraseRotation(prepared:Float32Array,proof:QuietPhraseRotation):Float32Array|null{
 const {startFrame:a,endFrame:b,deltaFrames:d,changedStartFrame:lo,changedEndFrame:hi}=proof,guard=529;
 if(!validFrames(a,b,lo,hi)||!Number.isSafeInteger(d)||Math.abs(d)<frame(15)||Math.abs(d)>frame(120)||b-a<8*SR||b-a>45*SR||
    lo!==Math.min(a,a+d)||hi!==Math.max(b,b+d)||lo<guard||hi+guard>prepared.length/2||prepared.length%2)return null;
 const ranges=d>0?[[a-guard,a+guard],[b-guard,b+d+guard]]:[[a+d-guard,a+guard],[b-guard,b+guard]];
 if(!ranges.every(([l,r])=>quiet(prepared,l!,r!)))return null;
 const out=prepared.slice();
 if(d>0){out.set(prepared.subarray(b*2,(b+d)*2),a*2);out.set(prepared.subarray(a*2,b*2),(a+d)*2);}
 else{out.set(prepared.subarray(a*2,b*2),(a+d)*2);out.set(prepared.subarray((a+d)*2,a*2),(b+d)*2);}
 return out;
}

/** Validate persisted geometry without trusting client-supplied changed ranges. */
export function parseQuietPhraseRotation(value:unknown,frames:number):QuietPhraseRotation|null{
 if(!value||typeof value!=="object"||Array.isArray(value)||!Number.isSafeInteger(frames))return null;
 const p=value as QuietPhraseRotation,{startFrame:a,endFrame:b,deltaFrames:d,changedStartFrame:lo,changedEndFrame:hi}=p,guard=529;
 if(!validFrames(a,b,lo,hi)||!Number.isSafeInteger(d)||Math.abs(d)<frame(15)||Math.abs(d)>frame(120)||b-a<8*SR||b-a>45*SR||
 lo!==Math.min(a,a+d)||hi!==Math.max(b,b+d)||lo<guard||hi+guard>frames)return null;
 return {startFrame:a,endFrame:b,deltaFrames:d,changedStartFrame:lo,changedEndFrame:hi};
}
/** Re-prove exact source and prepared silence, and check every newly adjacent
 * sample on both channels. Quiet RMS alone does not establish a click-free seam. */
export function reconstructQuietPhraseRotation(source:Float32Array,prepared:Float32Array,ratio:number,value:unknown):Float32Array|null{
 const p=parseQuietPhraseRotation(value,prepared.length/2);if(!p)return null;
 const {startFrame:a,endFrame:b,deltaFrames:d}=p;
 if(!proveQuietPhraseRotation({source,prepared,ratio,startFrame:a,endFrame:b,deltaFrames:d}))return null;
 const joins=d>0?[[a,b],[b+d,a],[b,b+d]]:[[a+d,a],[b,a+d],[a,b]];
 if(joins.some(([x,y])=>[0,1].some(c=>Math.abs(prepared[(x!-1)*2+c]!-prepared[y!*2+c]!)>.0002)))return null;
 return applyQuietPhraseRotation(prepared,p);
}
