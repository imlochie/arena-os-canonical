import test from "node:test";import assert from "node:assert/strict";
import {buildVocalFormContext} from "./vocal-form-context";
const id={sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64)};
const acoustic={...id,phrases:[{startMs:1000,endMs:2500,confidence:.9},{startMs:14000,endMs:15500,confidence:.9}]};
const seg=(s:number)=>({start:s,end:s+1.5,text:"alpha beta gamma",words:[{text:"alpha",start:s,end:s+.5},{text:"beta",start:s+.5,end:s+1},{text:"gamma",start:s+1,end:s+1.5}]});
const transcript={...id,segments:[seg(1),seg(14)]};
const input={identity:id,durationMs:20000,acoustic,transcript,sections:[]};
test("transcript must be checksum-matched and cannot change native source pauses",()=>{
 const x=buildVocalFormContext({...input,transcript:{...transcript,stemChecksumSha256:"c".repeat(64)}});
 assert.equal(x.transcriptStatus,"unavailable");assert.equal(x.phrases[0]?.pauseAfterMs,11500);assert.equal(x.phrases[0]?.timingResolution,"acoustic");
 assert.equal(buildVocalFormContext({...input,acoustic:{...acoustic,stemChecksumSha256:"c".repeat(64)}}).status,"unverified");
});
test("word timestamps corroborate, not replace, acoustic phrase; repeating words alone do not prove chorus",()=>{
 const x=buildVocalFormContext(input);
 assert.equal(x.phrases[0]?.timingResolution,"word-corroborated");assert.deepEqual(x.phrases.map(p=>p.hookCandidateIds),[[],[]]);
 assert(!JSON.stringify(x).includes("alpha"));
});
test("only repeated text with distinct repeated audio sections and acoustic support becomes hook candidate",()=>{
 const section=(sectionIndex:number,startMs:number,endMs:number)=>({sectionIndex,startMs,endMs,label:"pattern-repeat-a",labelConfidence:.94,structuralConfidence:.9,sourceChecksumSha256:id.sourceChecksumSha256});
 const sections=[section(0,500,3500),section(1,13000,16000)];
 const x=buildVocalFormContext({...input,sections});
 assert(x.phrases.every(p=>p.form==="recurring-hook-candidate"));assert(!JSON.stringify(x).includes("alpha"));
 const coarse=buildVocalFormContext({...input,sections,transcript:{...id,segments:transcript.segments.map(({words,...s})=>s)}});
 assert(coarse.phrases.every(p=>p.timingResolution==="segment-context"&&p.form==="vocal-phrase-unverified-form"));
});

test("supplied caption repeat remains coarse even with repeated backing and matched vocal",()=>{
 const section=(sectionIndex:number,startMs:number,endMs:number)=>({sectionIndex,startMs,endMs,label:"pattern-repeat-a",labelConfidence:.94,structuralConfidence:.9,sourceChecksumSha256:id.sourceChecksumSha256});
 const subtitle={...transcript,origin:"user-subtitle" as const};
 const r=buildVocalFormContext({...input,transcript:subtitle,sections:[section(0,500,3500),section(1,13000,16000)]});
 assert.equal(r.transcriptStatus,"user-supplied-unverified");
 assert(r.phrases.every(p=>p.timingResolution==="segment-context"&&p.form==="vocal-phrase-unverified-form"&&p.hookCandidateIds.length===0&&p.coarseRepeatCandidateIds.length===1));
 assert(!JSON.stringify(r).includes("alpha"));
 const mismatch=buildVocalFormContext({...input,transcript:{...subtitle,stemChecksumSha256:"d".repeat(64)}});
 assert.equal(mismatch.transcriptStatus,"unavailable");assert(mismatch.phrases.every(p=>!p.coarseRepeatCandidateIds.length));
});