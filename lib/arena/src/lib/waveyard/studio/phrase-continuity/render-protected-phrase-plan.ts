import type {FitResult} from "./phrase-clock-fit";
import {compilePhraseRenderMap,type PreparedMap} from "./phrase-render-map";
import {timeStretchProtectedPhrases} from "../../elastic";
/** Pure render adapter; the caller owns absolute placement, saved source
 * identity, pitch preparation and export. No mutation of source or backing.
 * An explicit fit refusal remains a refusal, not a silent uniform stretch. */
export function renderProtectedPhrasePlan(source:Float32Array,sampleRate:number,fit:FitResult):{pcm:Float32Array;map:PreparedMap}|null {
  if(source.length%2!==0)return null;
  const map=compilePhraseRenderMap(fit,sampleRate,source.length/2);
  if(!map)return null;
  const selected=source.subarray(map.sourceStartFrame*2,map.sourceEndFrame*2);
  const pcm=map.points.every(p=>p.inputFrame===p.outputFrame)?Float32Array.from(selected):timeStretchProtectedPhrases(selected,map.ratio,sampleRate,map.points);
  if(pcm.length!==2*(map.targetEndFrame-map.targetStartFrame)||pcm.some(v=>!Number.isFinite(v)))
    throw new Error("Protected phrase render did not preserve exact target geometry.");
  return {pcm,map};
}
