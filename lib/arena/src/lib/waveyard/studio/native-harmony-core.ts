import {HARMONY_CHORD_TEMPLATES,HARMONY_TEMPLATE_MIN_MARGIN,type ChordQuality} from "../types/harmony-analysis";
/** A triad core and an added seventh are different levels of evidence.
 * Rank complete chord templates as before, but compare distinct root/triad
 * families rather than treating supported major and major7 as contradictory.
 * Report the common core only, never infer a seventh or a missing tone. */
export function matchHarmonyCoreChroma(chroma:readonly number[]):{root:number|null;quality:ChordQuality;confidence:number}{
 const unknown={root:null,quality:"unknown" as const,confidence:0};
 if(chroma.length!==12||chroma.some(x=>!Number.isFinite(x)||x<0)||chroma.reduce((a,b)=>a+b,0)<=1e-8)return unknown;
 const peak=Math.max(...chroma),observed=chroma.map(x=>x/peak),norm=Math.hypot(...observed);
 const groups=new Map<string,{root:number;quality:Exclude<ChordQuality,"unknown">;score:number;core:readonly number[]}>();
 for(let root=0;root<12;root++)for(const t of HARMONY_CHORD_TEMPLATES){
  const quality=t.quality==="dominant7"||t.quality==="major7"?"major":t.quality==="minor7"?"minor":t.quality;
  let dot=0,power=0;for(let pitch=0;pitch<12;pitch++){const w=t.intervals.includes((pitch-root+12)%12)?1:.08;dot+=observed[pitch]!*w;power+=w*w;}
  const score=dot/(norm*Math.sqrt(power)),key=root+":"+quality,old=groups.get(key);
  if(!old||score>old.score)groups.set(key,{root,quality,score,core:t.intervals.slice(0,3)});
 }
 const ranked=[...groups.values()].sort((a,b)=>b.score-a.score),best=ranked[0]!,runner=ranked[1]!,margin=Math.max(0,Math.min(1,(best.score-runner.score)/Math.max(best.score,1e-9)));
 // Score alone can name a chord from a loud single note. Require measured
 // support for all its common tones, and at least the established margin
 // between distinct root/triad possibilities.
 if(best.score<.28||margin<HARMONY_TEMPLATE_MIN_MARGIN||best.core.some(p=>observed[(p+best.root)%12]!<.20))return {...unknown,confidence:margin};
 return {root:best.root,quality:best.quality,confidence:margin};
}
