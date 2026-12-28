
import type {NativeRolePlacement} from "./native-lead-role-clock";
import type {qualifyDraftPhaseClock} from "./draft-prepared-phase";
import {matchPreparedVocalAttacks} from "./native-vocal-loop-timing";
type Clock=NonNullable<ReturnType<typeof qualifyDraftPhaseClock>>;
const SR=44100,ms=(f:number)=>f/44.1,frame=(m:number)=>Math.round(m*44.1);
const wrap=(v:number,p:number)=>((v+p/2)%p+p)%p-p/2;
const median=(values:readonly number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]!;
const p90=(values:readonly number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length*.9)]!;
const validFrames=(...values:number[])=>values.every(v=>Number.isSafeInteger(v)&&v>=0);
const sha=(v:string)=>/^[a-f0-9]{64}$/i.test(v);
function nearest(g:readonly number[],t:number):number|null{
 if(t<g[0]!||t>g.at(-1)!)return null;
 let a=0,b=g.length-1;while(b-a>1){const k=(a+b)>>>1;if(g[k]!<=t)a=k;else b=k;}
 return t-(Math.abs(g[a]!-t)<=Math.abs(g[b]!-t)?g[a]!:g[b]!);
}
function ordered(g:readonly number[],limit:number){return g.length>=8&&g.length<=20000&&g.every((v,i)=>Number.isFinite(v)&&v>=0&&v<limit&&(!i||v>g[i-1]!));}
import {proveQuietPhraseRotation} from "./native-quiet-phrase-rotation";
export {proveQuietPhraseRotation,applyQuietPhraseRotation,type QuietPhraseRotation} from "./native-quiet-phrase-rotation";
type Event={sourceMs:number;preparedMs:number};
type Score={eligible:number;n:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
type HalfScores=[Score,Score];
/** Learn a possible local phase shift from alternating source beat anchors,
 * not from vocal accents. Withheld beats AND separately observed original
 * vocal accents AND the actual prepared attacks must improve in both halves.
 * This preserves source-relative syncopation; it is not vowel/word snapping.
 * One complete uniform donor pass only; no changes to a backing repeat. */
export function proposeQuietLocalVocalPhase(input:{lead:PhaseClock;donor:PhaseClock;vocal:NativeRolePlacement;backing:NativeRolePlacement;backingPassIndex:number;timelineFrames:number;startFrame:number;endFrame:number;source:Float32Array;prepared:Float32Array;sourceIdentity:{sourceChecksumSha256:string;stemChecksumSha256:string;sampleRate:44100};voicedAttacksMs:readonly number[];preparedAttacksMs:readonly number[]}){
 const {lead,donor,vocal:v,backing,backingPassIndex:bi,timelineFrames,startFrame:a,endFrame:b,source,prepared,voicedAttacksMs,preparedAttacksMs}=input;
 const p=backing.passes[bi],pass=v.passes[0],ratio=v.durationRatio,period=lead.fit.periodMs;
 if(!p||!pass||!sha(v.stemChecksumSha256)||v.role!=="vocals"||v.native||backing.role!=="drums"||!backing.native||v.passes.length!==1||v.pitchSemitones!==0||v.warpPoints?.length||v.renderMode!==undefined||
    input.sourceIdentity.sourceChecksumSha256!==v.sourceChecksumSha256||input.sourceIdentity.stemChecksumSha256!==v.stemChecksumSha256||input.sourceIdentity.sampleRate!==44100||v.sourceChecksumSha256!==donor.sourceChecksumSha256||backing.sourceChecksumSha256!==lead.sourceChecksumSha256||backing.stemChecksumSha256!==lead.drumChecksumSha256||
    v.preparedSourceFrames!==donor.frames||backing.preparedSourceFrames!==lead.frames||source.length!==donor.frames*2||
    prepared.length!==v.preparedOutputFrames*2||v.preparedOutputFrames!==Math.round(donor.frames*ratio)||
    !validFrames(a,b,bi,timelineFrames,v.entryFrame,p.timelineStartFrame,p.durationFrames,p.sourceOffsetFrame)||b-a<8*SR||b-a>45*SR||
    pass.timelineStartFrame!==v.entryFrame||pass.durationFrames!==v.preparedOutputFrames||pass.sourceOffsetFrame!==0||pass.sourceDurationFrames!==donor.frames||
    p.sourceDurationFrames!==p.durationFrames||p.sourceOffsetFrame+p.durationFrames>lead.frames||p.tempoMap!==null||
    !Number.isFinite(ratio)||ratio<.75||ratio>1.33||!Number.isFinite(period)||period<250||period>1500||Math.abs(donor.fit.periodMs*ratio/period-1)>.015||
    !ordered(lead.grid,ms(lead.frames))||!ordered(donor.grid,ms(donor.frames))||!ordered(voicedAttacksMs,ms(donor.frames))||!ordered(preparedAttacksMs,ms(v.preparedOutputFrames)))return null;
 const t0=v.entryFrame+a,t1=v.entryFrame+b;
 if(t0<p.timelineStartFrame||t1>p.timelineStartFrame+p.durationFrames||t1>timelineFrames)return null;
 const offset=ms(v.entryFrame-p.timelineStartFrame+p.sourceOffsetFrame),from=ms(a)/ratio,to=ms(b)/ratio,mid=(from+to)/2;
 const error=(e:Event,d:number)=>{const old=nearest(donor.grid,e.sourceMs),next=nearest(lead.grid,offset+e.preparedMs+d);return old===null||next===null?null:wrap(next-old*ratio,period);};
 const anchors=donor.grid.map((t,i)=>({sourceMs:t,preparedMs:t*ratio,i})).filter(e=>e.sourceMs>=from&&e.sourceMs<to);
 const training=anchors.filter(e=>e.i%2===0),heldout=anchors.filter(e=>e.i%2!==0);
 const trainHalves=[training.filter(e=>e.sourceMs<mid),training.filter(e=>e.sourceMs>=mid)].map(xs=>xs.map(e=>error(e,0)).filter((x):x is number=>x!==null));
 if(trainHalves.some(xs=>xs.length<3))return null;
 const aMed=median(trainHalves[0]!),bMed=median(trainHalves[1]!);
 if(Math.sign(aMed)!==Math.sign(bMed)||Math.abs(aMed-bMed)>15)return null;
 const deltaFrames=frame(-median(trainHalves.flat())),delta=ms(deltaFrames);
 if(Math.abs(delta)<15||Math.abs(delta)>120||Math.abs(delta)>.22*period||t0+deltaFrames<p.timelineStartFrame||t1+deltaFrames>p.timelineStartFrame+p.durationFrames)return null;
 const measure=(events:readonly Event[],eligible:readonly number[],min:number,coverage:number):HalfScores|null=>{
  const results:Score[]=[];for(let half=0;half<2;half++){
   const inHalf=(t:number)=>half===0?t>=from&&t<mid:t>=mid&&t<to;
   const n=eligible.filter(inHalf).length,rows=events.filter(e=>inHalf(e.sourceMs)).flatMap(e=>{const old=error(e,0),next=error(e,delta);return old===null||next===null?[]:[{old:Math.abs(old),next:Math.abs(next)}];});
   if(rows.length<min||rows.length<n*coverage)return null;
   const x=rows.map(r=>r.old),y=rows.map(r=>r.next),mean=(v:number[])=>v.reduce((s,z)=>s+z,0)/v.length;
   const r={eligible:n,n:rows.length,beforeMeanMs:mean(x),afterMeanMs:mean(y),beforeP90Ms:p90(x),afterP90Ms:p90(y)};
   if(r.beforeMeanMs-r.afterMeanMs<15||r.beforeP90Ms-r.afterP90Ms<10||r.afterMeanMs>28||r.afterP90Ms>55)return null;results.push(r);
  }return results as HalfScores;
 };
 const beats=measure(heldout,heldout.map(e=>e.sourceMs),3,.95);
 const voices=voicedAttacksMs.filter(t=>t>=from&&t<to),sourceAttacks=measure(voices.map(t=>({sourceMs:t,preparedMs:t*ratio})),voices,5,.95);
 const matches=matchPreparedVocalAttacks(voicedAttacksMs,preparedAttacksMs,ratio);
 const preparedAttacks=measure(voices.flatMap(t=>{const at=matches.get(t);return at===undefined||at<ms(a)||at>=ms(b)?[]:[{sourceMs:t,preparedMs:at}];}),voices,5,.70);
 if(!beats||!sourceAttacks||!preparedAttacks)return null;
 const rotation=proveQuietPhraseRotation({source,prepared,ratio,startFrame:a,endFrame:b,deltaFrames});
 if(!rotation)return null;
 return {rotation,training:{events:trainHalves[0]!.length+trainHalves[1]!.length,halfMedianMs:[aMed,bMed]},heldoutBeats:beats,sourceAttacks,preparedAttacks};
}

import {measureDraftLocalClockSupport} from "./draft-local-clock-support";
import type {SelectedAttack} from "./native-grid-phase";
type PhaseClock=Pick<Clock,"sourceChecksumSha256"|"drumChecksumSha256"|"frames"|"grid">&{fit:Pick<Clock["fit"],"periodMs">};
/** Alternative to a stationary whole-song clock. A local grid is accepted
 * only after independent original-mix and isolated-drum attacks verify it
 * over four fixed quarters, including withheld quarters. Return only the
 * measured range; do not make unsupported song regions look qualified. */
export function qualifyLocalVocalPhraseClock(input:{sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;grid:readonly number[];confidence:number;rawAttacks:readonly SelectedAttack[];drumAttacks:readonly SelectedAttack[];startMs:number;endMs:number}){
 const {sourceChecksumSha256,drumChecksumSha256,frames,grid,confidence,rawAttacks,drumAttacks,startMs,endMs}=input;
 if(!sha(sourceChecksumSha256)||!sha(drumChecksumSha256)||sourceChecksumSha256===drumChecksumSha256||!Number.isSafeInteger(frames)||frames<SR*45||frames>SR*540||
    !Number.isFinite(confidence)||confidence<.7||confidence>1||!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs>ms(frames)||endMs-startMs<16000||endMs-startMs>45000||
    !ordered(grid,ms(frames)))return null;
 const raw=measureDraftLocalClockSupport({grid,attacks:rawAttacks,startMs,endMs}),drum=measureDraftLocalClockSupport({grid,attacks:drumAttacks,startMs,endMs});
 if(!raw?.verified||!drum?.verified||Math.abs(raw.phaseOffsetMs-drum.phaseOffsetMs)>10||Math.abs(raw.periodMs/drum.periodMs-1)>.005)return null;
 const offset=(raw.phaseOffsetMs+drum.phaseOffsetMs)/2,projected=grid.map(t=>t+offset).filter(t=>t>=startMs&&t<=endMs&&t>=0&&t<ms(frames));
 if(projected.length<16)return null;
 return {sourceChecksumSha256,drumChecksumSha256,frames,grid:projected,fit:{periodMs:(raw.periodMs+drum.periodMs)/2},witness:"local-original-and-drums-heldout" as const,range:{startMs,endMs},raw,drum};
}
