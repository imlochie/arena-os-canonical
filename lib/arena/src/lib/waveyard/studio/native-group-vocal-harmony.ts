/** Corroborate a proposed bass transpose against the retained singer's
 * actual relationship to the original bass. No reference audio or inferred
 * note through silence; the candidate must already be the named chord and
 * spectral winner, and be supported by every quarter of the native singer. */
type Bass={startMs:number;endMs:number;midiNote:number;confidence:number};
type Voice={timestampMs:number;nearestMidiNote:number|null;confidence:number;voiced:boolean};
type Quarter={overlapMs:number;samePitchClass:number;voicedFrames:number;vocalIntervalSimilarity:number;distinctVoicePitches:number};
const pc=(n:number)=>(n%12+12)%12;
const overlap=(a:number,b:number,c:number,d:number)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const dot=(a:number[],b:number[])=>a.reduce((s,x,i)=>s+x*b[i]!,0)/(Math.hypot(...a)*Math.hypot(...b)||1);
type NativeGroupRelationshipInput={
 candidate:number;nativeDurationMs:number;durationRatio:number;entryMs:number;
 nativeBass:readonly Bass[];donorBass:readonly Bass[];nativeVocal:readonly Voice[];
};
/** Measure the retained singer/original bass relationship separately. A
 * supportive result here is evidence, never an overall pitch authorization. */
export function measureNativeGroupVocalRelationship(input:NativeGroupRelationshipInput){
 const {candidate,nativeDurationMs:d,durationRatio:r,entryMs:e}=input;
 if(!Number.isInteger(candidate)||candidate===0||Math.abs(candidate)>4||
 !Number.isFinite(d)||d<45000||!Number.isFinite(r)||r<.75||r>1.33||!Number.isFinite(e)||e<0)return null;
 const valid=(n:Bass)=>Number.isFinite(n.startMs)&&Number.isFinite(n.endMs)&&n.startMs>=0&&n.endMs>n.startMs&&Number.isInteger(n.midiNote)&&n.confidence>=.6&&n.confidence<=1;
 const native=input.nativeBass.filter(valid),donor=input.donorBass.filter(valid).map(n=>({...n,startMs:e+n.startMs*r,endMs:e+n.endMs*r}));
 const voice=input.nativeVocal.filter(v=>v.voiced&&v.confidence>=.75&&v.confidence<=1&&Number.isFinite(v.timestampMs)&&v.timestampMs>=0&&v.timestampMs<d&&Number.isInteger(v.nearestMidiNote));
 if(native.length<24||donor.length<24||voice.length<200)return null;
 const scores=[];
 for(let shift=-4;shift<=4;shift++){
  const quarters:Quarter[]=[];
  for(let q=0;q<4;q++){
   const a=q*d/4,b=(q+1)*d/4;let weight=0,same=0;const base=Array<number>(12).fill(0),fit=Array<number>(12).fill(0),pitches=new Set<number>();let count=0;
   for(const n of donor)for(const m of native){const w=overlap(Math.max(a,n.startMs),Math.min(b,n.endMs),m.startMs,m.endMs)*Math.min(n.confidence,m.confidence);if(w>0){weight+=w;if(pc(n.midiNote+shift-m.midiNote)===0)same+=w;}}
   for(const v of voice){const t=v.timestampMs;if(t<a||t>=b)continue;const n=donor.find(n=>n.startMs<=t&&t<n.endMs),m=native.find(m=>m.startMs<=t&&t<m.endMs);if(!n||!m)continue;
    const note=v.nearestMidiNote!;base[pc(note-m.midiNote)]!++;fit[pc(note-n.midiNote-shift)]!++;pitches.add(pc(note));count++;}
   quarters.push({overlapMs:weight,samePitchClass:same/(weight||1),voicedFrames:count,vocalIntervalSimilarity:dot(base,fit),distinctVoicePitches:pitches.size});
  }
  scores.push({pitch:shift,quarters,mean:quarters.reduce((s,q)=>s+q.vocalIntervalSimilarity,0)/4,min:Math.min(...quarters.map(q=>q.vocalIntervalSimilarity))});
 }
 const best=scores.find(s=>s.pitch===candidate)!,zero=scores.find(s=>s.pitch===0)!,others=scores.filter(s=>s.pitch!==candidate).sort((a,b)=>b.mean-a.mean);
 // A short original bass rest contributes no evidence. Every quarter must
 // have actual overlap and a significant improvement over zero.
 const accepted=best.quarters.every((q,i)=>q.overlapMs>=3000&&q.voicedFrames>=50&&q.distinctVoicePitches>=2&&q.vocalIntervalSimilarity>=.8&&
   q.vocalIntervalSimilarity-zero.quarters[i]!.vocalIntervalSimilarity>=.2&&q.samePitchClass-zero.quarters[i]!.samePitchClass>=.10)&&
  best.mean-others[0]!.mean>=.06&&best.min>=.80;
 return {accepted,candidate,quarters:best.quarters,zero:zero.quarters,runner:others[0],mean:best.mean,scores};
}

/** Approval still requires the named and spectral winners to agree. */
export function corroborateNativeGroupVocal(input:NativeGroupRelationshipInput&{namedWinner:number;spectralWinner:number}){
 if(input.candidate!==input.namedWinner||input.candidate!==input.spectralWinner)return null;
 return measureNativeGroupVocalRelationship(input);
}
