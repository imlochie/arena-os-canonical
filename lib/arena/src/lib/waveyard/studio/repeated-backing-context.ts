/** Measured source context for a complete backing that repeats from its own
 * start. A correct transport can still reuse a sparse original intro beneath
 * a dense late vocal. Never add bass, change the accepted clock, or assume a
 * silent lane should have been playing. Only report independently observed
 * active original material versus the exact planned repeated prefix. */
const RATE=44100;
type Input={bass:Float32Array;drums:Float32Array;vocal:Float32Array;repeatStartFrame:number;repeatFrames:number;vocalEntryFrame:number;vocalDurationRatio:number};
export type RepeatedBackingContext={repeatAtSeconds:number;repeatSeconds:number;quietBassSeconds:number;quietBassWithVocalAndDrumsSeconds:number;originalBassActiveSeconds:number;quietRhythmWithVocalSeconds?:number;originalDrumsActiveSeconds?:number};
const db=(p:number)=>10*Math.log10(Math.max(p,1e-20));
function level(pcm:Float32Array,start:number,end:number):number{
 if(start<0||end>pcm.length/2||end<=start)return NaN;
 let sum=0;for(let i=start*2;i<end*2;i++){const x=pcm[i]!;if(!Number.isFinite(x))return NaN;sum+=x*x;}
 return db(sum/(2*(end-start)));
}
export function measureRepeatedBackingContext(x:Input):RepeatedBackingContext|null{
 const {bass,drums,vocal,repeatStartFrame:start,repeatFrames:n,vocalEntryFrame:entry,vocalDurationRatio:ratio}=x,bedFrames=bass.length/2;
 if(![bedFrames,drums.length/2,vocal.length/2,start,n,entry].every(Number.isSafeInteger)||drums.length!==bass.length||bedFrames<30*RATE||bedFrames>900*RATE||vocal.length/2>900*RATE||
  start!==bedFrames||n<8*RATE||n>bedFrames||entry<0||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||
  start+n>entry+Math.round(vocal.length/2*ratio)+RATE*.002)return null;
 // Source activity only: one second windows, combined stereo energy (not a
 // downmix, which may cancel). The original must actually contain sustained
 // bass somewhere else. Very quiet separator bleed is not a bass performance.
 const bassLevels:number[]=[];for(let p=0;p+RATE<=bedFrames;p+=RATE)bassLevels.push(level(bass,p,p+RATE));
 if(bassLevels.some(v=>!Number.isFinite(v)))return null;
 const active=bassLevels.filter(v=>v>=-38).length;
 if(active<Math.max(8,bassLevels.length*.15))return null;
 let quiet=0,overlap=0,quietRhythm=0,measured=0;
 for(let p=0;p<n;p+=RATE){const end=Math.min(n,p+RATE),span=(end-p)/RATE;
  if(span<.5)continue;
  const a=Math.max(0,Math.round((start+p-entry)/ratio)),b=Math.min(vocal.length/2,Math.round((start+end-entry)/ratio));
  if(a>=b||b-a<span*RATE/ratio*.95)return null;
  const bassDb=level(bass,p,end),drumDb=level(drums,p,end),vocalDb=level(vocal,a,b);
  if(![bassDb,drumDb,vocalDb].every(Number.isFinite))return null;
  measured+=span;
  if(bassDb<=-55){quiet+=span;if(vocalDb>=-42){if(drumDb>=-40)overlap+=span;else if(drumDb<=-55)quietRhythm+=span;}}
 }
 // The range and aligned activity need substantial support: brief deliberate
 // breaks/syncopation or quiet singers do not merit a warning.
 if(measured<n/RATE-.5||quiet<measured*.8)return null;
 const minimum=Math.max(6,measured*.35);
 const base={repeatAtSeconds:start/RATE,repeatSeconds:measured,quietBassSeconds:quiet,quietBassWithVocalAndDrumsSeconds:overlap,originalBassActiveSeconds:active};
 if(overlap>=minimum)return base;
 if(quietRhythm<minimum)return null;
 // When both rhythm roles drop out, the old active-drums diagnostic
 // cannot describe the repeat. Verify that the original actually has
 // sustained drums elsewhere, so a naturally sparse song never triggers.
 const drumLevels:number[]=[];for(let p=0;p+RATE<=bedFrames;p+=RATE)drumLevels.push(level(drums,p,p+RATE));
 if(drumLevels.some(v=>!Number.isFinite(v)))return null;
 const drumActive=drumLevels.filter(v=>v>=-40).length;
 if(drumActive<Math.max(8,drumLevels.length*.15))return null;
 return {...base,quietRhythmWithVocalSeconds:quietRhythm,originalDrumsActiveSeconds:drumActive};
}
export function repeatedBackingContextWarning(x:RepeatedBackingContext):string{
 if(x.quietRhythmWithVocalSeconds!==undefined)return `Backing repeat context: at ${x.repeatAtSeconds.toFixed(1)}s the original intro returns. Both selected Bass and Drums are below -55 dBFS for ${x.quietRhythmWithVocalSeconds.toFixed(1)}s with mapped vocal activity. Both rhythm roles are active elsewhere in the same original. Audition this change in groove; the complete source repeat is preserved.`;
 return `Backing repeat context: at ${x.repeatAtSeconds.toFixed(1)}s the original intro returns. Its selected Bass is below -55 dBFS for ${x.quietBassSeconds.toFixed(1)}s of the inspected ${x.repeatSeconds.toFixed(1)}s repeat, including ${x.quietBassWithVocalAndDrumsSeconds.toFixed(1)}s with mapped vocal and drum activity. The original bass is active elsewhere. Audition this change in groove; the complete source repeat is preserved.`;
}
