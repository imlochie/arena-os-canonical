import {findRepeatedLyricPhrases,type TimedLyricSegment} from "../transcription/lyric-recurrence";
import type {TimedVocalPhrase} from "../transcription/timed-notes";
import type {SourceSection} from "../types/source-sections";

type Identity={sourceChecksumSha256:string;stemChecksumSha256:string};
type LocalTranscriptEvidence=Identity&{segments:readonly TimedLyricSegment[];origin?:"local-asr"|"user-subtitle"};
type AcousticEvidence=Identity&{phrases:readonly TimedVocalPhrase[]};
type Structure=Pick<SourceSection,"sectionIndex"|"startMs"|"endMs"|"label"|"labelConfidence"|"structuralConfidence"|"sourceChecksumSha256">;
type Span={startMs:number;endMs:number};
export type VocalTimedContext=Span&{
 index:number;timingResolution:"acoustic"|"word-corroborated"|"segment-context";
 transcriptSpan:Span|null;pauseAfterMs:number|null;hookCandidateIds:number[];coarseRepeatCandidateIds:number[];
 sectionIndex:number|null;form:"recurring-hook-candidate"|"vocal-phrase-unverified-form";
};
export type VocalFormContext={
 status:"measured"|"unverified";
 transcriptStatus:"verified-local"|"user-supplied-unverified"|"unavailable";
 phrases:VocalTimedContext[];
};
const valid=(s:Span,d:number)=>Number.isFinite(s.startMs)&&Number.isFinite(s.endMs)&&s.startMs>=0&&s.endMs>s.startMs&&s.endMs<=d;
const match=(a:Identity,b:Identity)=>/^[a-f0-9]{64}$/i.test(a.sourceChecksumSha256)&&/^[a-f0-9]{64}$/i.test(a.stemChecksumSha256)&&a.sourceChecksumSha256===b.sourceChecksumSha256&&a.stemChecksumSha256===b.stemChecksumSha256;
const overlap=(a:Span,b:Span)=>Math.max(0,Math.min(a.endMs,b.endMs)-Math.max(a.startMs,b.startMs));
const repeatedStructure=(s:Structure)=>s.structuralConfidence>=.75&&s.labelConfidence>=.92&&/^pattern-repeat-|^vocal-pattern-repeat-/.test(s.label);
/** Checksum-bound local evidence only. The arranger receives time ranges and
 * anonymous recurrence IDs, never lyric strings or inferred semantic labels.
 * No cue movement: keep acoustic gaps and source performance unchanged. */
export function buildVocalFormContext(input:{identity:Identity;durationMs:number;acoustic:AcousticEvidence;transcript?:LocalTranscriptEvidence;sections:readonly Structure[]}):VocalFormContext{
 const d=input.durationMs,identity=input.identity;
 if(!Number.isFinite(d)||d<=0||!match(identity,input.acoustic))return {status:"unverified",transcriptStatus:"unavailable",phrases:[]};
 const validAcoustic=input.acoustic.phrases.filter(p=>valid(p,d)&&p.confidence>=.6&&p.confidence<=1).sort((a,b)=>a.startMs-b.startMs);
 if(!validAcoustic.length||validAcoustic.some((p,i)=>i>0&&p.startMs<validAcoustic[i-1]!.endMs))return {status:"unverified",transcriptStatus:"unavailable",phrases:[]};
 const tx=input.transcript&&match(identity,input.transcript)?input.transcript.segments.filter(s=>valid({startMs:s.start*1000,endMs:s.end*1000},d)):null;
 const sections=input.sections.filter(s=>s.sourceChecksumSha256===identity.sourceChecksumSha256&&valid(s,d)&&s.structuralConfidence>=.75);
 const sectionFor=(p:Span)=>sections.find(s=>overlap(s,p)>=(p.endMs-p.startMs)*.8);
 const userSubtitle=input.transcript?.origin==="user-subtitle";
 const localWords=(userSubtitle?[]:tx??[]).flatMap(s=>(s.words??[]).filter(w=>w.start>=s.start-.5&&w.end<=s.end+.5)).map(w=>({startMs:w.start*1000,endMs:w.end*1000})).filter(s=>valid(s,d));
 const spans=(tx??[]).map(s=>({startMs:s.start*1000,endMs:s.end*1000}));
 // Same recurrent text alone is not a chorus. Require two distinct passages
 // with corroborating repeated audio structure and matching local word timing.
 const hooks=(tx&&!userSubtitle?findRepeatedLyricPhrases(tx):[]).flatMap((h,index)=>{
  if(h.timingResolution!=="word")return [];
  const occurrences=h.occurrences.map(o=>({startMs:o.start*1000,endMs:o.end*1000})).filter(s=>valid(s,d));
  const supported=occurrences.flatMap(o=>{
   const section=sectionFor(o);
   const voice=validAcoustic.some(p=>overlap(p,o)>=.7*(o.endMs-o.startMs));
   return section&&repeatedStructure(section)&&voice?[{o,section}]:[];
  });
  const confirmed=supported.filter(s=>supported.some(other=>other.section.sectionIndex!==s.section.sectionIndex&&other.section.label===s.section.label));
  return confirmed.length>=2?[{id:index,occurrences:confirmed.map(c=>c.o)}]:[];
 });
 // Coarse subtitle cue repetition uses the entire user-supplied range,
 // never interpolated word times. Require independent repeated sections
 // and actual voice overlap before attaching anonymous context.
 const groups=new Map<string,Array<{span:Span;section:Structure}>>();
 for(const segment of tx??[]){
  const normalized=segment.text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
  if(normalized.split(" ").length<3||(!userSubtitle&&segment.words?.length))continue;
  const span={startMs:segment.start*1000,endMs:segment.end*1000},section=sectionFor(span);
  if(!section||!repeatedStructure(section)||!validAcoustic.some(p=>overlap(p,span)>=.7*(span.endMs-span.startMs)))continue;
  const group=groups.get(normalized)??[];group.push({span,section});groups.set(normalized,group);
 }
 const coarseRepeats=[...groups.values()].flatMap((group,id)=>{
  const supported=group.filter(x=>group.some(y=>x.section.sectionIndex!==y.section.sectionIndex&&x.section.label===y.section.label&&Math.abs(x.span.startMs-y.span.startMs)>=8000));
  return supported.length>=2?[{id,spans:supported.map(x=>x.span)}]:[];
 });
 return {status:"measured",transcriptStatus:tx?.length?(userSubtitle?"user-supplied-unverified":"verified-local"):"unavailable",phrases:validAcoustic.map((p,index)=>{
  const words=localWords.filter(w=>overlap(p,w)>0);
  const wordSpan=words.length?{startMs:Math.min(...words.map(w=>w.startMs)),endMs:Math.max(...words.map(w=>w.endMs))}:null;
  // Segment timestamps deliberately remain coarse. Word timestamps must
  // agree with the acoustic range rather than serve as independent precision.
  const corroborated=wordSpan!==null&&Math.abs(wordSpan.startMs-p.startMs)<=120&&Math.abs(wordSpan.endMs-p.endMs)<=120;
  const candidates=spans.filter(s=>overlap(p,s)>=(p.endMs-p.startMs)*.6);
  const transcriptSpan=corroborated?wordSpan:candidates.length===1?candidates[0]!:null;
  const ids=hooks.filter(h=>h.occurrences.some(o=>overlap(p,o)>=.7*(o.endMs-o.startMs))).map(h=>h.id);
  const section=sectionFor(p),next=validAcoustic[index+1];
  return {index,startMs:p.startMs,endMs:p.endMs,timingResolution:corroborated?"word-corroborated":transcriptSpan?"segment-context":"acoustic",
   transcriptSpan,pauseAfterMs:next?next.startMs-p.endMs:null,hookCandidateIds:ids,sectionIndex:section?.sectionIndex??null,
   coarseRepeatCandidateIds:coarseRepeats.filter(h=>h.spans.some(s=>overlap(p,s)>=.7*(s.endMs-s.startMs))).map(h=>h.id),
   form:ids.length?"recurring-hook-candidate":"vocal-phrase-unverified-form"};
 })};
}
