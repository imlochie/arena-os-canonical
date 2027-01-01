import {test} from "node:test";
import {createHash} from "node:crypto";
import {createSelectedVocalFrequencyPlan} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-rate";
import assert from "node:assert/strict";
import {NATIVE_CHOICES,nativeVocalComparisonScope,nativeVocalComparisonPosition,keepVerifiedQuietAudition,nativeVisualRoutingChoice,nativeSourceAuditionPayload,nativeChoiceFromStemDecisions,nativeChoicesForBanks,nativeAuditionPlanMatchesChoices,planAndRenderNativeAudition,nativeHarmonyNotice,nativeAuditionFitWarning,nativeVocalTimingNotice,nativeWholePocketNotices,verifyNativeAuditionBanks,verifyNativeAuditionPlan,verifyNativeAuditionPreview,getNativeAuditionBanks,getNativeVocalBankAudit,getNativeRhythmBankAudit,getNativeRawBankAudit,canAuditRawBank,nativeRhythmAuditTargets,nativeRhythmAuditSelection,deriveNativePercussionAlternative,independentPercussionWitness,nativeBankOptionLabel,type NativeAuditionBanks} from "./native-source-audition";
import {withNativeVocalRestReview,nativeVocalRestReviewNotice,verifiedInstrumentAlternative,type NativeAuditionPlanReply} from "./native-source-audition";
import {planNativeRoleClock,type NativeRoleClock} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";
import {encodeWav16} from "@workspace/arena/lib/waveyard/mixer/synth";
const wav=(frames=2,rate=44100)=>encodeWav16(new Float32Array(frames*2),rate);
const previewReply=(fingerprint:string,lead:string,frames=2,bytes=wav(frames))=>new Response(bytes as unknown as BodyInit,{headers:{"content-type":"audio/wav","x-waveyard-native-plan":fingerprint,"x-waveyard-native-lead":lead,"x-waveyard-native-frames":String(frames)}});
test("each native audition preset maps exact roles and selected clock without legacy layering",()=>{
 for(const preset of NATIVE_CHOICES.filter(p=>p.id!=="bed-vocal-deep")){
  const p=nativeSourceAuditionPayload("A","B",preset.id,"vocal-space");
  assert.equal(p.nativeLeadSourceId,preset.lead==="vocal"?"A":"B");
  assert.equal(p.alignmentStrategy,"full-length");
  assert.equal(p.nativeGroupBalance,"vocal-space");
  assert.deepEqual(Object.keys(p.stemDecisions).sort(),["bass","drums","other"]);
  for(const role of ["drums","bass","other"] as const)assert.equal(p.stemDecisions[role],preset.fromBed.includes(role)?"retain":"replace");
  if(preset.lead==="bed")assert.equal(p.stemDecisions.bass,"retain");
 }
 assert.equal(nativeSourceAuditionPayload("A","B","vocal-other","source-level").nativeGroupBalance,true);
 assert.equal(nativeSourceAuditionPayload("A","B","vocal-other","unity").nativeGroupBalance,false);
 assert.throws(()=>nativeSourceAuditionPayload("A","A","vocal-other","unity"));
});

test("native audition reports abstention and conflicting zero separately from measured correction",()=>{
 const roles=[{role:"vocals",native:true,pitchSemitones:0},{role:"drums",native:false,pitchSemitones:0},{role:"bass",native:false,pitchSemitones:0},{role:"other",native:true,pitchSemitones:0}];
 const sparse={status:"unavailable",pitchSemitones:0,reason:"Ambiguous evidence",scores:[{pitchSemitones:0,contradictionShare:.86,judgedMs:14367}]};
 assert.equal(nativeHarmonyNotice(roles,sparse)?.title,"Pitch fit unconfirmed");
 assert.match(nativeHarmonyNotice(roles,sparse)!.message,/harmonic conflict/);
 assert.equal(nativeHarmonyNotice(roles,{...sparse,status:"measured"})?.title,"Pitch conflict unresolved");
 assert.equal(nativeHarmonyNotice(roles,undefined)?.warning,true);
 assert.equal(nativeHarmonyNotice(roles,{status:"measured",pitchSemitones:0})?.title,"Original pitch retained");
 const corrected=roles.map(r=>r.role==="bass"?{...r,pitchSemitones:-4}:r);
 assert.equal(nativeHarmonyNotice(corrected,{status:"measured",pitchSemitones:-4})?.warning,false);
 assert.equal(nativeHarmonyNotice(corrected,{status:"measured",pitchSemitones:0})?.warning,true);
 assert.equal(nativeHarmonyNotice(roles.map(r=>r.role==="bass"?{...r,native:true}:r),sparse),null);
});

test("one-click current Studio audition preserves every exact role choice and refuses unsupported picks",()=>{
 for(const preset of NATIVE_CHOICES.filter(p=>p.id!=="bed-vocal-deep")){
  const p=nativeSourceAuditionPayload("A","B",preset.id,"vocal-space");
  assert.equal(nativeChoiceFromStemDecisions(p.stemDecisions as Record<string,"retain"|"replace">,undefined,preset.lead),preset.id);
 }
 assert.equal(nativeChoiceFromStemDecisions({}),"bed-vocal");
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain"}),"bed-vocal-drums");
 assert.equal(nativeChoiceFromStemDecisions({drums:"retain",bass:"replace",other:"retain"}),"vocal-drums-other");
 assert.equal(nativeChoiceFromStemDecisions({drums:"layer"}),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"replace",other:"replace"}),null);
 assert.equal(nativeChoiceFromStemDecisions({guitar:"replace"}),null);
 assert.equal(nativeChoiceFromStemDecisions({piano:"layer"}),null);
 assert.equal(nativeChoiceFromStemDecisions({guitar:"retain",drums:"replace"}),"bed-vocal-drums");
});

test("audition refuses a fingerprinted plan that silently changes role sources or lead",()=>{
 const payload=nativeSourceAuditionPayload("A","B","vocal-drums-other","vocal-space");
 const plan={leadSourceId:"A",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"A"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]};
 assert.equal(nativeAuditionPlanMatchesChoices(plan,payload),true);
 assert.equal(nativeAuditionPlanMatchesChoices({...plan,leadSourceId:"B"},payload),false);
 assert.equal(nativeAuditionPlanMatchesChoices({...plan,roles:plan.roles.map(r=>r.role==="bass"?{...r,sourceId:"B"}:r)},payload),false);
 assert.equal(nativeAuditionPlanMatchesChoices({...plan,roles:plan.roles.slice(0,3)},payload),false);
 assert.equal(nativeAuditionPlanMatchesChoices({...plan,roles:[...plan.roles.slice(0,3),plan.roles[0]!]},payload),false);
});

test("one-click audition renders the same exact fingerprint and does not issue a save",async()=>{
 const payload=nativeSourceAuditionPayload("A","B","vocal-drums-other","vocal-space"),fingerprint="a".repeat(64);
 const plan={leadSourceId:"A",durationFrames:2,roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"A"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]};
 const requests:any[]=[];
 const request:typeof fetch=async(_url,init)=>{
  const body=JSON.parse(init!.body as string);requests.push(body);
  return body.action==="plan"?new Response(JSON.stringify({nativeRolePlan:plan,nativePlanFingerprint:fingerprint}),{status:200}):
   previewReply(fingerprint,"A");
 };
 let planned=false;const out=await planAndRenderNativeAudition({url:"/test",payload,request,signal:new AbortController().signal,onPlan:()=>{planned=true}});
 assert.ok(planned);assert.equal(out.blob.size,52);assert.deepEqual(requests,[{action:"plan",...payload},{action:"render",...payload,nativePlanFingerprint:fingerprint}]);
});
test("one-click audition rejects wrong roles, wrong rendered fingerprint, and cancellation before render",async()=>{
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity"),fingerprint="b".repeat(64);
 const properPlan={leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]};
 let requests=0;
 const wrong:typeof fetch=async()=>{requests++;return new Response(JSON.stringify({nativeRolePlan:{...properPlan,leadSourceId:"A"},nativePlanFingerprint:fingerprint}));};
 await assert.rejects(planAndRenderNativeAudition({url:"/test",payload,request:wrong,signal:new AbortController().signal}),/different stem choices/);assert.equal(requests,1);
 requests=0;
 const request:typeof fetch=async()=>{
  requests++;return requests===1?new Response(JSON.stringify({nativeRolePlan:properPlan,nativePlanFingerprint:fingerprint})):
    new Response(new Uint8Array([0,0]),{headers:{"x-waveyard-native-plan":"c".repeat(64)}});
 };
 await assert.rejects(planAndRenderNativeAudition({url:"/test",payload,request,signal:new AbortController().signal}),/did not match/);assert.equal(requests,2);
 requests=0;const controller=new AbortController();
 await assert.rejects(planAndRenderNativeAudition({url:"/test",payload,request,signal:controller.signal,onPlan:()=>controller.abort()}));assert.equal(requests,1);
});

test("native preview checks exact lead, frames and canonical WAV geometry without accepting partial audio",async()=>{
 const fingerprint="a".repeat(64),plan={nativePlanFingerprint:fingerprint,nativeRolePlan:{leadSourceId:"A",durationFrames:2}} as any;
 const signal=new AbortController().signal;
 assert.equal((await verifyNativeAuditionPreview(previewReply(fingerprint,"A"),plan,signal)).size,52);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"B"),plan,signal),/source clock/);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",3),plan,signal),/source clock/);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",2,wav(2).slice(0,48)),plan,signal),/incomplete/);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",2,wav(3)),plan,signal),/unexpected audio length/);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",2,wav(2,48000)),plan,signal),/unexpected audio format/);
 const malformed=wav();new DataView(malformed.buffer).setUint32(40,4,true);
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",2,malformed),plan,signal),/unexpected audio format/);
 const unknown=wav();unknown[0]=0;
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A",2,unknown),plan,signal),/unexpected audio format/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(verifyNativeAuditionPreview(previewReply(fingerprint,"A"),plan,controller.signal));
});
test("one-click audition never returns a partial WAV as a successful preview",async()=>{
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity"),fingerprint="b".repeat(64);
 const plan={leadSourceId:"B",durationFrames:2,roles:[{role:"vocals",sourceId:"A"},...["bass","drums","other"].map(role=>({role,sourceId:"B"}))]};
 const requests:string[]=[];const request:typeof fetch=async(_url,init)=>{
  const body=JSON.parse(init!.body as string);requests.push(body.action);
  return body.action==="plan"?new Response(JSON.stringify({nativeRolePlan:plan,nativePlanFingerprint:fingerprint})):previewReply(fingerprint,"B",2,wav().slice(0,48));
 };
 await assert.rejects(planAndRenderNativeAudition({url:"/test",payload,request,signal:new AbortController().signal}),/incomplete/);
 assert.deepEqual(requests,["plan","render"]);
});
test("Deep preset explicitly preserves five backing lanes and rejects any missing or moved lane",()=>{
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal-deep","vocal-space");
 assert.equal(payload.nativeDeepBacking,true);assert.equal(payload.nativeGroupBalance,false);
 assert.deepEqual(payload.stemDecisions,{drums:"retain",bass:"retain",other:"retain",guitar:"retain",piano:"retain"});
 const roles=[{role:"vocals",sourceId:"A"},...["drums","bass","other","guitar","piano"].map(role=>({role,sourceId:"B"}))];
 assert(nativeAuditionPlanMatchesChoices({leadSourceId:"B",roles},payload));
 assert(!nativeAuditionPlanMatchesChoices({leadSourceId:"B",roles:roles.slice(0,5)},payload));
 assert(!nativeAuditionPlanMatchesChoices({leadSourceId:"B",roles:roles.map(r=>r.role==="piano"?{...r,sourceId:"A"}:r)},payload));
});

test("Deep vocal gain is explicitly opt-in and never sent for ordinary presets",()=>{
 const ordinary=nativeSourceAuditionPayload("A","B","bed-vocal","deep-vocal");assert(!("nativeDeepVocalBalance" in ordinary));
 const deep=nativeSourceAuditionPayload("A","B","bed-vocal-deep","deep-vocal");assert.equal(deep.nativeDeepVocalBalance,true);assert.equal(deep.nativeGroupBalance,false);
});

const bankFixture=(kind:"four"|"deep")=>({vocal:{sourceId:"A",kind:"four" as const,roles:["vocals","drums","bass","other"],fingerprint:"a".repeat(64)},bed:{sourceId:"B",kind,roles:kind==="deep"?["vocals","drums","bass","other","guitar","piano"]:["vocals","drums","bass","other"],fingerprint:"b".repeat(64)},nativeBankFingerprint:"c".repeat(64)});
test("Current Deep picks use the bank identity rather than default decision keys",()=>{
 const banks=verifyNativeAuditionBanks(bankFixture("deep"),"A","B");
 assert.equal(nativeChoiceFromStemDecisions({drums:"retain",bass:"retain"},banks),"bed-vocal-deep");
 assert.equal(nativeChoiceFromStemDecisions({guitar:"replace"},banks),null);
 assert.equal(nativeChoiceFromStemDecisions({bass:"replace"},banks),null);
 assert.equal(nativeChoiceFromStemDecisions({piano:"layer"},banks),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"retain",bass:"retain"},bankFixture("four")),"bed-vocal");
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace"},bankFixture("four")),"bed-vocal-drums");
 assert.equal(nativeChoiceFromStemDecisions({}, {...banks,vocal:{...banks.vocal,kind:"unsupported",fingerprint:null},nativeBankFingerprint:null}),null);
 assert.throws(()=>verifyNativeAuditionBanks({...banks,bed:{...banks.bed,roles:banks.bed.roles.slice(0,5)}},"A","B"));
 assert.throws(()=>verifyNativeAuditionBanks(banks,"B","A"));
});
test("A current-choice audition binds actual bank identity and refuses a changed bank",async()=>{
 const banks=bankFixture("deep"),seen:any[]=[];
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity",banks.nativeBankFingerprint);
 const plan={leadSourceId:"B",durationFrames:2,roles:[{role:"vocals",sourceId:"A"},...["drums","bass","other","guitar","piano"].map(role=>({role,sourceId:"B"}))]};
 const signal=new AbortController().signal;
 const request:typeof fetch=async(_url,init)=>{const body=JSON.parse(init!.body as string);seen.push(body);
  if(body.action==="native-banks")return new Response(JSON.stringify(banks));
  if(body.action==="plan")return new Response(JSON.stringify({nativeRolePlan:plan,nativePlanFingerprint:"d".repeat(64),nativeBankFingerprint:banks.nativeBankFingerprint}));
  return previewReply("d".repeat(64),"B");
 };
 assert.deepEqual(await getNativeAuditionBanks("/test","A","B",request,signal),banks);
 await planAndRenderNativeAudition({url:"/test",payload,request,signal});
 assert.deepEqual(seen.map(r=>r.action),["native-banks","plan","render"]);
 assert.equal(seen[1].nativeBankFingerprint,banks.nativeBankFingerprint);assert.equal(seen[2].nativeBankFingerprint,banks.nativeBankFingerprint);
 let count=0;const changed:typeof fetch=async()=>{count++;return new Response(JSON.stringify({nativeRolePlan:plan,nativePlanFingerprint:"d".repeat(64),nativeBankFingerprint:"f".repeat(64)}));};
 await assert.rejects(planAndRenderNativeAudition({url:"/test",payload,request:changed,signal}),/different separation bank/);assert.equal(count,1);
});
test("a Deep donor may supply only explicitly selected Bass to a verified four-role lead",()=>{
 const banks=verifyNativeAuditionBanks(bankFixture("deep"),"A","B");
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"replace"},banks),"vocal-bass");
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"replace",guitar:"layer"},banks),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"replace",guitar:"retain"},banks),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"retain"},banks),null);
});

test("report an unverified instrument conflict instead of implying original pitch fits",()=>{
 const roles=[{role:"vocals",native:true,pitchSemitones:0},{role:"other",native:false,pitchSemitones:0}];
 const base={pitchSemitones:0,bass:{first:.13,second:.09,mean:.11,firstMs:38000,secondMs:28000},vocal:{first:.32,second:.31}};
 const alternative={pitchSemitones:-3,bass:{...base.bass,first:.44,second:.45,mean:.445},vocal:{first:.35,second:.34}};
 const h={status:"unavailable",pitchSemitones:0,scores:[base,alternative]};
 assert.match(nativeHarmonyNotice(roles,h)!.message,/harmonic conflict/);
 assert.equal(nativeHarmonyNotice(roles,{...h,status:"measured"})?.title,"Pitch conflict unresolved");
 assert.doesNotMatch(nativeHarmonyNotice(roles,{...h,scores:[{...base,bass:{...base.bass,firstMs:1000}},alternative]})!.message,/harmonic conflict/);
 assert.doesNotMatch(nativeHarmonyNotice(roles,{...h,scores:[base,{...alternative,vocal:{first:.10,second:.34}}]})!.message,/harmonic conflict/);
 assert.equal(nativeHarmonyNotice([roles[0]!,{...roles[1]!,pitchSemitones:-3}],{...h,status:"measured",pitchSemitones:-3})?.warning,false);
});
test("automatic and original bass preparation choices preserve role intent and require matching proof",()=>{
 const auto=nativeSourceAuditionPayload("A","B","vocal-drums-bass","vocal-space"),legacy=nativeSourceAuditionPayload("A","B","vocal-drums-bass","vocal-space",undefined,"legacy");
 assert.equal(auto.nativeBassRenderMode,undefined);assert.equal(legacy.nativeBassRenderMode,"legacy");
 assert.deepEqual(legacy.stemDecisions,auto.stemDecisions);assert.equal(nativeSourceAuditionPayload("A","B","vocal-drums","vocal-space",undefined,"legacy").nativeBassRenderMode,undefined);
 const roles=[{role:"vocals",sourceId:"A"},{role:"drums",sourceId:"B"},{role:"bass",sourceId:"B",renderMode:"fused-bass-v1"},{role:"other",sourceId:"A"}];
 const body:any={nativePlanFingerprint:"d".repeat(64),nativeRolePlan:{leadSourceId:"A",roles,nativeFusedBass:{version:"fused-bass-v1"}}};
 assert.equal(verifyNativeAuditionPlan(body,auto),body);assert.throws(()=>verifyNativeAuditionPlan(body,legacy),/unexpected bass preparation/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...body.nativeRolePlan,nativeFusedBass:undefined}},auto),/unverified/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...body.nativeRolePlan,nativeFusedBass:undefined,nativeStructuredBassPreparation:{version:"structured-fused-bass-v1"}}},auto),/unverified structured rhythm/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...body.nativeRolePlan,roles:roles.map(r=>r.role==="drums"?{...r,renderMode:"fused-bass-v1"}:r)}},auto),/unverified/);
});

test("coherent Bass + Instruments is an explicit exact choice, but an unverified response is refused",()=>{
 const payload=nativeSourceAuditionPayload("A","B","vocal-bass-other","unity");
 assert.deepEqual(payload.stemDecisions,{drums:"replace",bass:"retain",other:"retain"});
 assert.equal(nativeChoiceFromStemDecisions(payload.stemDecisions as Record<string,"retain"|"replace">),"bed-vocal-drums");
 assert.equal(nativeChoiceFromStemDecisions(payload.stemDecisions as Record<string,"retain"|"replace">,undefined,"vocal"),"vocal-bass-other");
 const plan={leadSourceId:"A",roles:[{role:"vocals",sourceId:"A"},{role:"drums",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"other",sourceId:"B"}]};
 assert(nativeAuditionPlanMatchesChoices(plan,payload));
 assert.throws(()=>verifyNativeAuditionPlan({nativeRolePlan:plan as any,nativePlanFingerprint:"a".repeat(64)},payload),/paired Bass and Instruments clock/);
});
test("paired harmonic correction is only presented as verified when both actual lanes agree",()=>{
 const roles=[{role:"vocals",native:true,pitchSemitones:0},{role:"drums",native:true,pitchSemitones:0},{role:"bass",native:false,pitchSemitones:2},{role:"other",native:false,pitchSemitones:2}];
 const proof={kind:"coherent-melodic-group",status:"measured",pitchSemitones:2,renderChecks:{bass:{verified:true},other:{verified:true}}};
 assert.equal(nativeHarmonyNotice(roles,proof)?.title,"Measured shared pitch adjustment");
 assert.equal(nativeHarmonyNotice(roles,{...proof,renderChecks:{...proof.renderChecks,other:{verified:false}}})?.warning,true);
 assert.equal(nativeHarmonyNotice(roles.map(r=>r.role==="other"?{...r,pitchSemitones:1}:r),proof)?.warning,true);
 assert.equal(nativeHarmonyNotice(roles.map(r=>({...r,pitchSemitones:0})),{...proof,status:"unavailable",pitchSemitones:0})?.warning,true);
});

test("source-envelope Bass requires the exact melodic role choices and matching proof",()=>{
 const payload=nativeSourceAuditionPayload("A","B","vocal-bass-other","unity");
 const roles=[{role:"vocals",sourceId:"A"},{role:"drums",sourceId:"A"},{role:"bass",sourceId:"B",renderMode:"bass-source-envelope-v1"},{role:"other",sourceId:"B"}];
 const body:any={nativeRolePlan:{leadSourceId:"A",roles,nativeMelodicGroupClock:{bassRenderMode:"bass-source-envelope-v1"}},nativePlanFingerprint:"a".repeat(64)};
 assert.equal(verifyNativeAuditionPlan(body,payload),body);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...body.nativeRolePlan,nativeMelodicGroupClock:{}}},payload),/unverified/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...body.nativeRolePlan,roles:roles.map(r=>r.role==="other"?{...r,renderMode:"bass-source-envelope-v1"}:r)}},payload),/unverified/);
});

test("selecting an older complete native bank binds its exact job and never silently falls forward",async()=>{
 const latest="11111111-1111-4111-8111-111111111111",older="22222222-2222-4222-8222-222222222222";
 const selection={nativeBedBankJobId:older},base=bankFixture("four");
 const banks={...base,bed:{...base.bed,jobId:older},bedOptions:[{...base.bed,jobId:latest,model:"stems_4"},{...base.bed,jobId:older,model:"deep_4s"}]};
 const seen:any[]=[];
 const request:typeof fetch=async(_url,init)=>{seen.push(JSON.parse(init!.body as string));return new Response(JSON.stringify(banks));};
 assert.deepEqual(await getNativeAuditionBanks("/test","A","B",request,new AbortController().signal,selection),banks);
 assert.equal(seen[0].nativeBedBankJobId,older);
 assert.throws(()=>verifyNativeAuditionBanks({...banks,bed:{...banks.bed,jobId:latest}},"A","B",selection));
 assert.throws(()=>verifyNativeAuditionBanks({...banks,bedOptions:[{...banks.bedOptions[0]!,sourceId:"A"}]},"A","B",selection));
 assert.throws(()=>nativeSourceAuditionPayload("A","B","vocal-other","unity",undefined,"auto",selection));
 const payload=nativeSourceAuditionPayload("A","B","vocal-other","unity",banks.nativeBankFingerprint,"auto",selection);
 assert.equal(payload.nativeBedBankJobId,older);
 assert.equal(payload.nativeBankFingerprint,banks.nativeBankFingerprint);
});


test("vocal bank audit binds both exact source identities and rejects stale replies",async()=>{
 const base=bankFixture("four").vocal,a={...base,sourceId:"A",jobId:"11111111-1111-4111-8111-111111111111",model:"stems_4",fingerprint:"a".repeat(64)},b={...a,jobId:"22222222-2222-4222-8222-222222222222",model:"deep_4s",fingerprint:"b".repeat(64)};
 const report={version:"vocal-bank-disagreement-v1",sourceId:"A",sourceChecksumSha256:"c".repeat(64),jobIds:[a.jobId,b.jobId],status:"role-disagreement",reason:"Ambiguous role assignment",spans:[{startFrame:44100,endFrame:44100*6,strongerVocalJobId:a.jobId,otherAssignmentJobId:b.jobId,medianVocalDifferenceDb:20}]};
 const seen:any[]=[];const fetcher=(value:unknown):typeof fetch=>async(_url,init)=>{seen.push(JSON.parse(init!.body as string));return new Response(JSON.stringify(value));};
 const value={fingerprints:[a.fingerprint,b.fingerprint],report};
 assert.deepEqual(await getNativeVocalBankAudit("/test","A",a,b,fetcher(value),new AbortController().signal),report);assert.deepEqual(seen[0],{action:"native-vocal-bank-audit",sourceAssetId:"A",auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]});
 await assert.rejects(getNativeVocalBankAudit("/test","A",a,{...b,sourceId:"B"},fetcher(value),new AbortController().signal));
 await assert.rejects(getNativeVocalBankAudit("/test","A",a,b,fetcher({...value,fingerprints:[b.fingerprint,a.fingerprint]}),new AbortController().signal));
 await assert.rejects(getNativeVocalBankAudit("/test","A",a,b,fetcher({...value,report:{...report,jobIds:[b.jobId,a.jobId]}}),new AbortController().signal));
});

test("visual stem routing never changes the lead or unrelated stem decisions",()=>{
 for(const p of NATIVE_CHOICES.filter(p=>p.id!=="bed-vocal-deep")){
  for(const role of ["bass","drums","other"] as const){
   const result=nativeVisualRoutingChoice(p.id,{role});
   if(result){const q=NATIVE_CHOICES.find(x=>x.id===result)!; assert.equal(q.lead,p.lead);for(const r of ["bass","drums","other"] as const)assert.equal(q.fromBed.includes(r),r===role?!p.fromBed.includes(r):p.fromBed.includes(r));}
  }
  for(const lead of ["vocal","bed"] as const){const result=nativeVisualRoutingChoice(p.id,{lead});if(result){const q=NATIVE_CHOICES.find(x=>x.id===result)!;assert.equal(q.lead,lead);assert.deepEqual([...q.fromBed].sort(),[...p.fromBed].sort());}}
 }
 assert.equal(nativeVisualRoutingChoice("bed-vocal",{role:"other"}),null);
 assert.equal(nativeVisualRoutingChoice("bed-vocal-drums",{lead:"vocal"}),"vocal-bass-other");
 assert.equal(nativeVisualRoutingChoice("vocal-bass-other",{lead:"bed"}),"bed-vocal-drums");
 assert.equal(nativeVisualRoutingChoice("vocal-bass",{role:"other"}),"vocal-bass-other");
 assert.equal(nativeVisualRoutingChoice("bed-vocal-deep",{role:"bass"}),null);
});

test("vocal phrase timing notice distinguishes uniform geometry from measured local beat fit",()=>{
 const pass=(matchedBeats:number,comparedBeats:number)=>({tempoMap:{correctedFit:{matchedBeats,comparedBeats}}});
 assert.equal(nativeVocalTimingNotice([{role:"vocals",native:true,passes:[pass(0,1)]}]),null);
 assert.equal(nativeVocalTimingNotice([{role:"drums",native:false,passes:[pass(0,1)]}]),null);
 const one=nativeVocalTimingNotice([{role:"vocals",native:false,passes:[pass(0,1),pass(30,32)]}]);
 assert.equal(one?.title,"Vocal phrase timing unconfirmed");assert.match(one!.message,/One vocal pass lacks measured local beat alignment/);
 const both=nativeVocalTimingNotice([{role:"vocals",native:false,passes:[pass(0,1),pass(0,1)]}]);
 assert.match(both!.message,/2 vocal passes lack/);
 assert.equal(nativeVocalTimingNotice([{role:"vocals",native:false,passes:[pass(45,50),pass(12,14)]}]),null);
 assert.ok(nativeVocalTimingNotice([{role:"vocals",native:false,passes:[{tempoMap:null}]}]));
});

test("bank capability menu only allows exact backend-supported presets and keeps explicit lead",()=>{
 const four=bankFixture("four"),deep=bankFixture("deep");
 assert.equal(nativeChoicesForBanks(four).length,8);
 assert.ok(!nativeChoicesForBanks(four).includes("bed-vocal-deep"));
 assert.deepEqual(nativeChoicesForBanks(deep),["bed-vocal-deep","vocal-bass"]);
 const both={...deep,vocal:{...deep.bed,sourceId:"A"}};
 assert.deepEqual(nativeChoicesForBanks(both),["bed-vocal-deep"]);
 assert.deepEqual(nativeChoicesForBanks({...both,bed:four.bed}),[]);
 assert.deepEqual(nativeChoicesForBanks({...deep,nativeBankFingerprint:null}),[]);
 assert.deepEqual(nativeChoicesForBanks({...deep,bed:{...deep.bed,roles:["vocals","drums","bass","other","guitar"]}}),[]);
 assert.equal(nativeChoiceFromStemDecisions({},deep,"vocal"),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"replace"},deep,"bed"),null);
 assert.equal(nativeChoiceFromStemDecisions({drums:"replace",bass:"retain",other:"replace"},deep,"vocal"),"vocal-bass");
 assert.equal(nativeChoiceFromStemDecisions({unknown:"retain"},deep),null);
});
test("V2 Bass evidence never authorizes another render version or role",()=>{
 const payload=nativeSourceAuditionPayload("A","B","vocal-bass-other","unity");
 const roles=[{role:"vocals",sourceId:"A"},{role:"drums",sourceId:"A"},{role:"bass",sourceId:"B",renderMode:"bass-source-envelope-v2"},{role:"other",sourceId:"B"}];
 const plan:any={leadSourceId:"A",roles,nativeMelodicGroupClock:{bassRenderMode:"bass-source-envelope-v2"}};
 const body:any={nativeRolePlan:plan,nativePlanFingerprint:"a".repeat(64)};
 assert.equal(verifyNativeAuditionPlan(body,payload),body);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...plan,nativeMelodicGroupClock:{bassRenderMode:"bass-source-envelope-v1"}}},payload),/unverified/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...plan,roles:roles.map(r=>r.role==="other"?{...r,renderMode:"bass-source-envelope-v2"}:r)}},payload),/unverified/);
});

test("instrumental outro is an explicit backing-only audition choice and a stale repeat response is rejected",()=>{
 const p=nativeSourceAuditionPayload("A","B","bed-vocal","unity",undefined,"auto",{},true);
 assert.equal(p.nativeVocalPlayOnce,true);
 assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal","unity").nativeVocalPlayOnce,undefined);
 assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal-drums","unity",undefined,"auto",{},true).nativeVocalPlayOnce,undefined);
 const response={nativePlanFingerprint:"a".repeat(64),nativeRolePlan:{leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"other",sourceId:"B"},{role:"drums",sourceId:"B"}]}};
 assert.throws(()=>verifyNativeAuditionPlan(response as any,p),/different complete vocal ending/);
});

test("whole-song pocket notices surface actual coverage and first-pass limits without claiming verification",()=>{
 const uncertain="Whole-song vocal pocket: independent local rhythmic evidence covers only 0% of the performance or lacks sufficient articulation matches. Treat the automatic entry as unverified.";
 const limited="Vocal pocket evidence covers the first complete performance only; the final repeated prefix still needs independent musical verification.";
 const frequency="The verified original and isolated drum pulse frequencies support a 1.231x vocal duration instead of the uncorroborated 0.833x bank estimate. Vocal entry phase, meter and phrase placement remain unverified; the five native backing lanes are unchanged.";
 const seam="The complete original backing repeats to retain the whole vocal. The musical backing repeat seam remains unverified; audition the restart before keeping.";
 const sparse="Backing repeat context: at 199.5s the original intro returns.";
 const long="Long-song vocal pocket: independently checked local clock coverage 0%. Vocal articulation and placement correction were not verified; the original arrangement is unchanged.";
 const rate="Independently observed local rhythm at the accepted vocal rate differs from the native backing (-3.8 to -2.8 BPM across 15 local anchors). This is a physical rate observation, not a verified vocal phase or permission to change the arrangement.";
 const outro="Native tonal outro: only repeated Bass and Instruments fade over four beat periods.";
 const budget="Source bank low-end loss: the native song loses 4.7 / 3.5 dB across its two original halves before fitting. Compare a complete alternate separation before judging this arrangement.";
 assert.deepEqual(nativeWholePocketNotices([uncertain,limited,uncertain,null,"Vocal ending: cut",frequency,seam,sparse,long,rate,long,outro,outro,budget,budget]),[uncertain,limited,frequency,seam,sparse,long,rate,outro,budget]);
 assert.deepEqual(nativeWholePocketNotices(undefined),[]);
 assert.deepEqual(nativeWholePocketNotices(["Native-source-clock Studio save is experimental."]),[]);
});

test("playable vocal plan warns visibly about unverified whole pocket, harmony and audible repeat cut",()=>{
 const roles=[{role:"vocals",native:false,pitchSemitones:0,passes:[{},{}]}];
 const reply:any={nativeRolePlan:{roles},harmony:{status:"unavailable",pitchSemitones:0},
  warnings:["Whole-song vocal pocket: independent local rhythmic evidence covers only 0% of the performance or lacks sufficient articulation matches. Treat the automatic entry as unverified.",
   "Vocal ending: the final partial repeat cuts audible vocal-stem material. The complete first vocal and backing are preserved; check the ending in Studio before keeping."]};
 const warning=nativeAuditionFitWarning(reply);
 assert.equal(warning?.title,"Musical fit needs listening");
 assert.match(warning!.message,/Vocal timing is not fully verified/);
 assert.match(warning!.message,/Pitch or harmonic fit is not fully verified/);
 assert.match(warning!.message,/final vocal repeat cuts audible material/);
 assert.match(warning!.message,/can audition/);
 const measured={nativeRolePlan:{roles:[{...roles[0],passes:[{tempoMap:{correctedFit:{matchedBeats:12,comparedBeats:12}}}]}]},harmony:{status:"measured",pitchSemitones:0},warnings:[]};
 assert.equal(nativeAuditionFitWarning(measured as any),null);
 const structural={...measured,nativeRolePlan:{...measured.nativeRolePlan,nativeStructuralVocalOutro:{version:"structural-vocal-outro-v2"}},warnings:[]};
 const endingWarning=nativeAuditionFitWarning(structural as any);
 assert.match(endingWarning!.message,/Vocal timing is not fully verified/);
 assert.doesNotMatch(endingWarning!.message,/cuts audible material/);
 assert.match(nativeAuditionFitWarning({...measured,warnings:reply.warnings} as any)!.message,/final vocal repeat cuts audible material/);
});

test("measured opening is opt-in and only available with a complete vocal once on the exact backing",()=>{
 const request=(choice:any,once:boolean,opening:boolean)=>nativeSourceAuditionPayload("A","B",choice,"unity",undefined,"auto",{},once,opening);
 assert.equal(request("bed-vocal",true,true).nativeVocalGrooveOpening,true);
 assert.equal(request("bed-vocal",true,false).nativeVocalGrooveOpening,undefined);
 assert.equal(request("bed-vocal",false,true).nativeVocalGrooveOpening,undefined);
 assert.equal(request("bed-vocal-deep",true,true).nativeVocalGrooveOpening,undefined);
});

test("vocal arrangement comparison retains only same-bank and same-mix exact backing choices",()=>{
 const fp="f".repeat(64),base=nativeSourceAuditionPayload("A","B","bed-vocal","vocal-space",fp);
 const scope=nativeVocalComparisonScope(base);assert.ok(scope);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal","vocal-space",fp,"auto",{},true)),scope);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal","vocal-space",fp,"auto",{},true,true)),scope);
 assert.notEqual(nativeVocalComparisonScope({...base,nativeBankFingerprint:"a".repeat(64)}),scope);
 assert.notEqual(nativeVocalComparisonScope({...base,nativeVocalBankJobId:"another"}),scope);
 assert.notEqual(nativeVocalComparisonScope({...base,nativeGroupBalance:false}),scope);
 assert.notEqual(nativeVocalComparisonScope({...base,vocalsSourceId:"other"}),scope);
 assert.equal(nativeVocalComparisonScope({...base,nativeBankFingerprint:undefined}),null);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal-drums","vocal-space",fp)),null);
 const deep=nativeSourceAuditionPayload("A","B","bed-vocal-deep","vocal-space",fp);
 const deepScope=nativeVocalComparisonScope(deep);assert.ok(deepScope);assert.notEqual(deepScope,scope);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity",fp,"auto",{},true)),deepScope);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal-deep","deep-vocal",fp)),null);
 assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity",fp,"auto",{},true).nativeVocalPlayOnce,true);
 assert.equal(nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","vocal-drums-bass","vocal-space",fp)),null);
});
test("A/B comparison uses the identical timestamp or refuses a different passage",()=>{
 assert.equal(nativeVocalComparisonPosition(47.125,100),47.125);
 assert.equal(nativeVocalComparisonPosition(0,100),0);
 for(const time of [100,101,NaN,Infinity,-1])assert.equal(nativeVocalComparisonPosition(time,100),null);
 assert.equal(nativeVocalComparisonPosition(0,NaN),null);
 assert.equal(nativeVocalComparisonPosition(0,0),null);
});

import {verifiedVocalOutroRecommendation} from "./native-source-audition";
test("the outro recommendation must bind to an exact full source geometry, not a stale cue",()=>{
 const F=4*44100,V=3*44100,P=F-V;
 const pass=(start:number,frames:number,tempoMap:unknown)=>({timelineStartFrame:start,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
 const tempo=(n:number)=>({points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]});
 const voice={role:"vocals",native:false,sourceId:"A",preparedSourceFrames:V,preparedOutputFrames:V,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,V,tempo(V)),pass(V,P,tempo(P))]};
 const roles=[voice,...["bass","drums","other"].map(role=>({role,native:true,sourceId:"B",preparedSourceFrames:F,preparedOutputFrames:F,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,F,null)]}))];
 const result:any={nativeRolePlan:{leadSourceId:"B",durationFrames:F,roles},recommendedVocalOutro:{kind:"audible-cut-in-partial-repeat",sourceCutFrame:P,outroFrames:P}};
 assert.deepEqual(verifiedVocalOutroRecommendation(result),result.recommendedVocalOutro);
 assert.equal(verifiedVocalOutroRecommendation({...result,recommendedVocalOutro:{...result.recommendedVocalOutro,outroFrames:P+1}}),null);
 assert.equal(verifiedVocalOutroRecommendation({...result,nativeRolePlan:{...result.nativeRolePlan,roles:roles.map(r=>r.role==="bass"?{...r,native:false}:r)}}),null);
 assert.equal(verifiedVocalOutroRecommendation({...result,recommendedVocalOutro:undefined}),null);
});


test("backing bank audit binds both banks and refuses an invented alternate recommendation",async()=>{
 const a={...bankFixture("four").bed,jobId:"11111111-1111-4111-8111-111111111111",model:"stems_4",fingerprint:"a".repeat(64)},b={...bankFixture("deep").bed,jobId:"22222222-2222-4222-8222-222222222222",model:"deep_6s",fingerprint:"b".repeat(64)};
 const sourceChecksumSha256="c".repeat(64),base={version:"original-low-budget-v1",sourceId:"B",sourceChecksumSha256,reason:"measured"};
 const halves=(delta:number)=>[168,170].map(activeWindows=>({activeWindows,deficitShare:delta< -2?.9:.02,combinedDeltaDb:delta,rhythmDeltaDb:-5}));
 const report={version:"rhythm-bank-comparison-v1",sourceId:"B",sourceChecksumSha256,banks:[{jobId:a.jobId,budget:{...base,bank:"four",status:"measured-loss",halves:halves(-2.8)}},{jobId:b.jobId,budget:{...base,bank:"deep",status:"no-consistent-loss",halves:halves(-.35)}}],status:"alternate-recovers-source",recommendedJobId:b.jobId};
 const calls:any[]=[],fetcher=(value:unknown):typeof fetch=>async(_url,init)=>{calls.push(JSON.parse(init!.body as string));return new Response(JSON.stringify(value));};
 const value={fingerprints:[a.fingerprint,b.fingerprint],report};
 assert.equal((await getNativeRhythmBankAudit("/test","B",a,b,fetcher(value),new AbortController().signal)).recommendedJobId,b.jobId);
 assert.deepEqual(calls[0],{action:"native-rhythm-bank-audit",sourceAssetId:"B",auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]});
 await assert.rejects(getNativeRhythmBankAudit("/test","B",a,b,fetcher({...value,fingerprints:[b.fingerprint,a.fingerprint]}),new AbortController().signal));
 await assert.rejects(getNativeRhythmBankAudit("/test","B",a,b,fetcher({...value,report:{...report,recommendedJobId:a.jobId}}),new AbortController().signal));
 await assert.rejects(getNativeRhythmBankAudit("/test","B",a,b,fetcher({...value,report:{...report,banks:[report.banks[0],{...report.banks[1],budget:{...report.banks[1].budget,halves:halves(3)}}]}}),new AbortController().signal));
});

test("either song can compare its complete bank and select the exact independent alternate without resetting the stem choice",()=>{
 const bank=bankFixture("four"),a={...bank.vocal,jobId:"11111111-1111-4111-8111-111111111111",model:"stems_4"},b={...bank.bed,jobId:"22222222-2222-4222-8222-222222222222",model:"stems_4"};
 const alternate={...a,jobId:"33333333-3333-4333-8333-333333333333",model:"deep_4s",fingerprint:"d".repeat(64)};
 const deepSix={...bankFixture("deep").bed,sourceId:"A",jobId:"44444444-4444-4444-8444-444444444444",model:"deep_6s",fingerprint:"e".repeat(64)};
 const donorAlternate={...b,jobId:"55555555-5555-4555-8555-555555555555",model:"deep_4s",fingerprint:"f".repeat(64)};
 const current={...bank,vocal:a,bed:b},options={vocal:[deepSix,a,alternate],bed:[b,donorAlternate]};
 const targets=nativeRhythmAuditTargets(current,options,"vocal-drums");assert.equal(targets.length,2);
 assert.equal(targets[0]?.alternate.jobId,alternate.jobId);assert.equal(targets[1]?.alternate.jobId,donorAlternate.jobId);
 const sourceChecksumSha256="9".repeat(64),base={version:"original-low-budget-v1",sourceId:"A",sourceChecksumSha256,reason:"measured",bank:"four"};
 const halves=(delta:number)=>[168,170].map(activeWindows=>({activeWindows,deficitShare:.95,combinedDeltaDb:delta,rhythmDeltaDb:-5}));
 const report:any={version:"rhythm-bank-comparison-v1",sourceId:"A",sourceChecksumSha256,banks:[{jobId:a.jobId,budget:{...base,status:"measured-loss",halves:halves(-4.7)}},{jobId:alternate.jobId,budget:{...base,status:"no-consistent-loss",halves:halves(-.05)}}],status:"alternate-recovers-source",recommendedJobId:alternate.jobId};
 assert.deepEqual(nativeRhythmAuditSelection(current,targets[0]!,"vocal-drums",report),{nativeVocalBankJobId:alternate.jobId,nativeBedBankJobId:b.jobId});
 // A compatible recommendation cannot pin an untouched source whose exact
 // job is absent, even when its role layout and fingerprint are otherwise valid.
 assert.equal(nativeRhythmAuditSelection({...current,bed:{...b,jobId:undefined}},targets[0]!,"vocal-drums",report),null);
 assert.equal(nativeRhythmAuditSelection({...current,vocal:{...a,fingerprint:"0".repeat(64)}},targets[0]!,"vocal-drums",report),null);
 assert.equal(nativeRhythmAuditSelection(current,targets[1]!,"vocal-drums",report),null);
 assert.equal(nativeRhythmAuditSelection(current,targets[0]!,"vocal-drums",{...report,banks:[report.banks[0],{...report.banks[1],budget:{...report.banks[1].budget,halves:halves(4)}}]}),null);
 const incompatible=nativeRhythmAuditTargets(current,{vocal:[a,deepSix],bed:[] },"vocal-drums")[0]!;
 assert.equal(incompatible.alternate.jobId,deepSix.jobId);
 const deepReport={...report,recommendedJobId:deepSix.jobId,banks:[report.banks[0],{...report.banks[1],jobId:deepSix.jobId,budget:{...report.banks[1].budget,bank:"deep"}}]};
 assert.equal(nativeRhythmAuditSelection(current,incompatible,"vocal-drums",deepReport),null);
});

test("Deep audition refuses a forged rate-only marker without matching selected role geometry",()=>{
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity","f".repeat(64));
 const plan={nativeDeepBacking:true,leadSourceId:"B",durationFrames:44100,roles:[{role:"vocals",sourceId:"A"},...["bass","drums","other","guitar","piano"].map(role=>({role,sourceId:"B"}))],nativeDeepPhysicalRate:{version:"deep-physical-rate-v1",phase:"unverified",durationRatio:.8,previousRatio:1.083}};
 assert.throws(()=>verifyNativeAuditionPlan({nativeRolePlan:plan,nativePlanFingerprint:"a".repeat(64),nativeBankFingerprint:"f".repeat(64)},payload),/measured Deep vocal rate/);
});

test("manual whole-vocal cue is explicit, bank-bound and rejected if returned entry differs",()=>{
 const fp="f".repeat(64),p=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true,false,125);
 assert.equal(p.nativeManualVocalEntryMs,125);
 assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp).nativeManualVocalEntryMs,undefined);
 assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true,false,0).nativeManualVocalEntryMs,0);
 assert.equal(nativeVocalComparisonScope(p),nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true)));
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",undefined,"auto",{},true,false,125),/verified Standard/);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity",fp,"auto",{},true,false,125),/verified Standard/);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true,true,125),/verified Standard/);
 for(const value of [-1,15001,1.5,NaN])assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true,false,value));
 const reply={nativeBankFingerprint:fp,nativePlanFingerprint:"a".repeat(64),nativeRolePlan:{leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"other",sourceId:"B"},{role:"drums",sourceId:"B"}]}};
 assert.throws(()=>verifyNativeAuditionPlan(reply as any,p),/different manual vocal cue/);
 assert.throws(()=>verifyNativeAuditionPlan({...reply,nativeRolePlan:{...reply.nativeRolePlan,nativeManualVocalCue:{entryMs:125,entryFrame:0}}} as any,p),/different manual vocal cue/);
});

import {verifiedBackingRepeatCueRecommendation} from "./native-source-audition";
import {chooseNativeBackingRepeatCue} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue-geometry";
import type {NativeRoleClockPlan} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";
test("backing repeat cue is explicit and uses the same source comparison scope; deny forged offset or lost backing role",()=>{
 const fp="f".repeat(64),p=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,12000);
 assert.equal(p.nativeBackingRepeatStartMs,12000);assert.equal(nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp).nativeBackingRepeatStartMs,undefined);
 assert.equal(nativeVocalComparisonScope(p),nativeVocalComparisonScope(nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp)));
 for(const choice of ["bed-vocal-deep","vocal-drums-bass"] as const)assert.throws(()=>nativeSourceAuditionPayload("A","B",choice,"unity",fp,"auto",{},false,false,null,12000));
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},true,false,null,12000));
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,125,12000));
 for(const x of [0,-1,1.5,900001,NaN])assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,x));
 const n=32*44100,V=42*44100,P=V-n,pass=(timelineStartFrame:number,durationFrames:number,tempoMap:unknown)=>({timelineStartFrame,durationFrames,sourceOffsetFrame:0,sourceDurationFrames:durationFrames,tempoMap});
 const voice={role:"vocals",native:false,sourceId:"A",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:V,preparedOutputFrames:V,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,V,{points:[{sourceMs:0,outputMs:0},{sourceMs:V/44.1,outputMs:V/44.1}]})]};
 const roles=[voice,...["drums","bass","other"].map((role,i)=>({role,native:true,sourceId:"B",sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,n,null),pass(n,P,null)]}))];
 const base={leadSourceId:"B",durationFrames:V,masterBpm:120,clockRefinement:{durationRatio:1},roles} as NativeRoleClockPlan,alternate=chooseNativeBackingRepeatCue(base,12000)!;assert(alternate);
 const body={nativeRolePlan:alternate,nativePlanFingerprint:"a".repeat(64),nativeBankFingerprint:fp};assert.equal(verifyNativeAuditionPlan(body,p),body);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:base},p),/different backing repeat cue/);
 assert.throws(()=>verifyNativeAuditionPlan({...body,nativeRolePlan:{...alternate,roles:alternate.roles.map(r=>r.role==="drums"?{...r,nativeRepeatStartFrame:1}:r)}},p),/different backing repeat cue/);
 const activity={sourceStartFrame:12000*44.1,inspectedSeconds:10,originalBasslessVocalDrumSeconds:10,candidateBassDrumVocalSeconds:8,candidateFullBackingVocalSeconds:7};
 const suggestion={version:"backing-expansion-audition-v1" as const,sourceStartMs:12000,sourceStartFrame:12000*44.1,repeatStartFrame:n,repeatFrames:P,bassRiseDb:30,otherRiseDb:25,activity};
 const original={...body,nativeRolePlan:base,recommendedBackingRepeatCue:suggestion};assert.deepEqual(verifiedBackingRepeatCueRecommendation(original),suggestion);
 assert.equal(verifiedBackingRepeatCueRecommendation({...original,recommendedBackingRepeatCue:{...suggestion,sourceStartFrame:1}}),null);
 assert.equal(verifiedBackingRepeatCueRecommendation({...original,recommendedBackingRepeatCue:{...suggestion,activity:{...activity,candidateBassDrumVocalSeconds:2}}}),null);
 const rhythm={...suggestion,version:"backing-rhythm-body-audition-v1" as const,otherRiseDb:-.2,activity:{...activity,originalBasslessVocalDrumSeconds:0,candidateBassDrumVocalSeconds:0,candidateFullBackingVocalSeconds:0,originalQuietRhythmVocalSeconds:10,candidateRestoredRhythmVocalSeconds:8,candidateFullRhythmBodyVocalSeconds:8}};
 const coarse={...base,clockRefinement:undefined};
 assert.deepEqual(verifiedBackingRepeatCueRecommendation({...original,nativeRolePlan:coarse,recommendedBackingRepeatCue:rhythm}),rhythm);
 assert.equal(verifiedBackingRepeatCueRecommendation({...original,nativeRolePlan:coarse,recommendedBackingRepeatCue:{...rhythm,activity:{...rhythm.activity,candidateFullRhythmBodyVocalSeconds:2}}}),null);

});

test("automatic ending is a bank-bound creative choice, not permission to drop an unverified vocal",()=>{
 const fp="a".repeat(64),sr=44100,n=32*sr,tail=10*sr,total=n+tail;
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true);
 assert.equal(payload.nativeAutoVocalEnding,true);assert.equal(payload.nativeVocalPlayOnce,undefined);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,1,null,true));
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal-deep","unity",fp,"auto",{},false,false,null,null,true));
 const p=(frames:number,at=0,tempoMap:any=null)=>({timelineStartFrame:at,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
 const vt={points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]};
 const voice={role:"vocals",sourceId:"A",native:false,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,vocalPlayOnce:true,passes:[p(n,0,vt)]};
 const roles=[voice,...["drums","bass","other"].map((role,i)=>({role,sourceId:"B",native:true,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:total,preparedOutputFrames:total,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[p(total)]}))];
 const plan={leadSourceId:"B",masterBpm:120,durationFrames:total,nativeVocalPlayOnce:true,roles};
 const q={rmsDb:-60,peakDb:-48},a={rmsDb:-15,peakDb:-10};
 const proof={version:"automatic-vocal-outro-v1",vocalEndFrame:n,outroFrames:tail,sourceCutFrame:tail,preparedCutFrame:tail,sourceEnd:q,preparedEnd:q,preparedCutBefore:a,preparedCutAfter:a,inspectedFrames:tail,activeBackingFrames:tail};
 const reply={nativeRolePlan:plan,nativePlanFingerprint:fp,nativeBankFingerprint:fp,automaticVocalOutro:proof};
 assert.doesNotThrow(()=>verifyNativeAuditionPlan(reply as any,payload));
 assert.throws(()=>verifyNativeAuditionPlan({...reply,automaticVocalOutro:undefined} as any,payload),/different complete vocal ending/);
 assert.throws(()=>verifyNativeAuditionPlan({...reply,automaticVocalOutro:{...proof,activeBackingFrames:1}} as any,payload),/unverified automatic vocal outro/);
 const repeat=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp);
 assert.throws(()=>verifyNativeAuditionPlan(reply as any,repeat),/unverified automatic vocal outro/);
});

test("breakdown audition is bound to the automatic arrangement and exact measured whole-vocal shift",async()=>{
 const {verifiedBreakdownOpeningRecommendation}=await import("./native-source-audition");
 const {breakdownOpeningCandidateFromProof}=await import("@workspace/arena/lib/waveyard/studio/native-vocal-breakdown-opening-geometry");
 const fp="a".repeat(64),sr=44100,n=60*sr,tail=20*sr,total=n+tail;
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true,true);
 assert.equal(payload.nativeVocalBreakdownOpening,true);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,true));
 const p=(frames:number,at=0,tempoMap:any=null)=>({timelineStartFrame:at,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
 const vt={points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]};
 const voice={role:"vocals",sourceId:"A",native:false,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,vocalPlayOnce:true,passes:[p(n,0,vt)]};
 const roles=[voice,...["drums","bass","other"].map((role,i)=>({role,sourceId:"B",native:true,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:total,preparedOutputFrames:total,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[p(total)]}))];
 const clock={periodMs:500,bpm:120,rawBpm:120,coverage:1,interceptMs:0,residualRmsMs:0,quarterBpms:[120,120,120,120]};
 const base={leadSourceId:"B",masterBpm:120,durationFrames:total,nativeVocalPlayOnce:true,roles,clockRefinement:{durationRatio:1,lead:clock,donor:clock,estimatedDriftMs:0}};
 const a=Array.from({length:4},()=>({active:60,full:12,rhythm:24,sparse:6})),b=a.map(x=>({...x,full:20,rhythm:34,sparse:3}));
 const proof={version:"native-vocal-breakdown-opening-v1" as const,sourceId:"A",stemChecksumSha256:"2".repeat(64),leadSourceId:"B",backingStemChecksums:["4","5","6"].map(x=>x.repeat(64)),priorEntryFrame:0,entryFrame:10*sr,activityOnsetFrame:5*sr,openingFrame:15*sr,baseline:a,candidate:b};
 const quiet={rmsDb:-60,peakDb:-48},active={rmsDb:-15,peakDb:-10};
 const ending={version:"automatic-vocal-outro-v1",vocalEndFrame:n,outroFrames:tail,sourceCutFrame:tail,preparedCutFrame:tail,sourceEnd:quiet,preparedEnd:quiet,preparedCutBefore:active,preparedCutAfter:active,inspectedFrames:tail,activeBackingFrames:tail};
 const suggested={nativeRolePlan:base,nativePlanFingerprint:fp,nativeBankFingerprint:fp,automaticVocalOutro:ending,recommendedBreakdownOpening:proof};
 assert.deepEqual(verifiedBreakdownOpeningRecommendation(suggested as any),proof);
 assert.equal(verifiedBreakdownOpeningRecommendation({...suggested,recommendedBreakdownOpening:{...proof,entryFrame:11*sr}} as any),null);
 const next=breakdownOpeningCandidateFromProof(base as any,proof);assert(next);
 const bound={nativeRolePlan:next,nativePlanFingerprint:fp,nativeBankFingerprint:fp};
 assert.doesNotThrow(()=>verifyNativeAuditionPlan(bound,payload));
 assert.throws(()=>verifyNativeAuditionPlan({...bound,nativeRolePlan:base} as any,payload),/different measured backing breakdown/);
 assert.throws(()=>verifyNativeAuditionPlan(bound,nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true)),/different measured backing breakdown/);
});

test("native direction comparison uses exact selected banks, full-song automatic endings, and saves only the chosen rendered direction",async()=>{
 const {compareNativeVocalDirections,keepNativeDirectionReceipt}=await import("./native-source-audition");
 const banks=bankFixture("four"),a={...banks.vocal,jobId:"11111111-1111-4111-8111-111111111111"},b={...banks.bed,jobId:"22222222-2222-4222-8222-222222222222"};
 const initial={vocal:a,bed:b,nativeBankFingerprint:"c".repeat(64)};
 const reverse={vocal:b,bed:a,nativeBankFingerprint:"d".repeat(64)};
 const seen:any[]=[],request:typeof fetch=async(_url,init)=>{
  const body=JSON.parse(init!.body as string);seen.push(body);
  const reversed=body.vocalsSourceId==="B",bank=reversed?reverse:initial,fp=(reversed?"e":"f").repeat(64),lead=body.instrumentalSourceId;
  if(body.action==="native-banks")return Response.json(bank);
  if(body.action==="plan")return Response.json({nativeBankFingerprint:bank.nativeBankFingerprint,nativePlanFingerprint:fp,nativeRolePlan:{leadSourceId:lead,masterBpm:100,durationFrames:3,roles:[{role:"vocals",sourceId:body.vocalsSourceId},{role:"drums",sourceId:lead},{role:"bass",sourceId:lead},{role:"other",sourceId:lead}]}});
  if(body.action==="render")return previewReply(fp,lead,3);
  if(body.action==="save")return Response.json({ok:true,nativePlanFingerprint:body.nativePlanFingerprint});
  throw Error("Unexpected request");
 };
 const result=await compareNativeVocalDirections({url:"/test",vocalId:"A",bedId:"B",banks:initial,balance:"vocal-space",request,signal:new AbortController().signal});
 assert.deepEqual(result.map(x=>[x.direction,x.receipt?.payload.vocalsSourceId,x.receipt?.payload.instrumentalSourceId,x.receipt?.blob.size]),[["forward","A","B",56],["reverse","B","A",56]]);
 assert.deepEqual(seen.map(x=>x.action),["native-banks","plan","render","native-banks","plan","render"]);
 assert.equal(seen[1].nativeVocalBankJobId,a.jobId);assert.equal(seen[1].nativeBedBankJobId,b.jobId);
 assert.equal(seen[4].nativeVocalBankJobId,b.jobId);assert.equal(seen[4].nativeBedBankJobId,a.jobId);assert.equal(seen[4].nativeAutoVocalEnding,true);
 assert.equal(seen[4].nativeBankFingerprint,reverse.nativeBankFingerprint);assert.deepEqual(seen[4].stemDecisions,{drums:"retain",bass:"retain",other:"retain"});
 await keepNativeDirectionReceipt({url:"/test",receipt:result[1]!.receipt!,request,signal:new AbortController().signal});
 assert.equal(seen.length,7);assert.equal(seen[6].action,"save");assert.equal(seen[6].nativePlanFingerprint,"e".repeat(64));assert.equal(seen[6].vocalsSourceId,"B");
 const stale:typeof fetch=async()=>Response.json({ok:false,error:"The source or plan changed."},{status:409});
 await assert.rejects(keepNativeDirectionReceipt({url:"/test",receipt:result[1]!.receipt!,request:stale,signal:new AbortController().signal}),/source or plan changed/);
});

test("native direction comparison refuses changed reverse bank and never invents a second full-song preview",async()=>{
 const {compareNativeVocalDirections}=await import("./native-source-audition");
 const banks=bankFixture("four"),seen:any[]=[],request:typeof fetch=async(_url,init)=>{
  const body=JSON.parse(init!.body as string);seen.push(body);
  if(body.action==="native-banks")return Response.json(body.vocalsSourceId==="A"?banks:{vocal:{...banks.bed,fingerprint:"0".repeat(64)},bed:banks.vocal,nativeBankFingerprint:"1".repeat(64)});
  if(body.action==="plan")return Response.json({nativeBankFingerprint:banks.nativeBankFingerprint,nativePlanFingerprint:"d".repeat(64),nativeRolePlan:{leadSourceId:"B",masterBpm:100,durationFrames:2,roles:[{role:"vocals",sourceId:"A"},{role:"drums",sourceId:"B"},{role:"bass",sourceId:"B"},{role:"other",sourceId:"B"}]}});
  if(body.action==="render")return previewReply("d".repeat(64),"B");
  throw Error("Unexpected request");
 };
 const rows=await compareNativeVocalDirections({url:"/test",vocalId:"A",bedId:"B",banks,balance:"unity",request,signal:new AbortController().signal});
 assert.ok(rows[0]?.receipt);assert.equal(rows[1]?.receipt,null);assert.match(rows[1]?.error??"",/bank changed/);
 assert.deepEqual(seen.map(x=>x.action),["native-banks","plan","render","native-banks"]);
 const abort=new AbortController();seen.length=0;await assert.rejects(compareNativeVocalDirections({url:"/test",vocalId:"A",bedId:"B",banks,balance:"unity",request,signal:abort.signal,onOutcome:()=>abort.abort()}));
 assert.deepEqual(seen.map(x=>x.action),["native-banks","plan","render"]);
});


test("direction evidence distinguishes source delivery rate, complete backing repeat, and unverified musical fit",async()=>{
 const {nativeDirectionDecisionEvidence}=await import("./native-source-audition");
 const role=(role:string,native:boolean,durationRatio:number,passes:any[])=>({role,native,sourceId:native?"B":"A",durationRatio,pitchSemitones:0,passes});
 const pass=(timelineStartFrame:number,sourceOffsetFrame=0)=>({timelineStartFrame,sourceOffsetFrame});
 const backing=["drums","bass","other"].map(r=>role(r,true,1,[pass(0),pass(44100*183)]));
 const plan={nativeRolePlan:{leadSourceId:"B",roles:[role("vocals",false,1.25,[pass(0)]),...backing]},warnings:["Whole-song vocal pocket: no strict evidence.","Backing repeat context: original intro returns.","Vocal ending: clipped repeat not verified."," unrelated warning"]};
 const slow=nativeDirectionDecisionEvidence(plan as any);
 assert.equal(slow.rate,"Vocal delivery 20% slower than the source");assert.equal(slow.vocalRepeat,null);
 assert.deepEqual(slow.backingRepeat,{timelineFrame:44100*183,sourceFrame:0});assert.equal(slow.harmony?.warning,true);assert.ok(slow.timing);assert.equal(slow.warnings.length,3);
 const fast=nativeDirectionDecisionEvidence({...plan,nativeRolePlan:{...plan.nativeRolePlan,roles:[role("vocals",false,.8,[pass(0),pass(44100*146)]),...backing.map(r=>({...r,passes:[pass(0)]}))]}} as any);
 assert.equal(fast.rate,"Vocal delivery 25% faster than the source");assert.equal(fast.vocalRepeat,44100*146);assert.equal(fast.backingRepeat,null);
 const split=nativeDirectionDecisionEvidence({...plan,nativeRolePlan:{...plan.nativeRolePlan,roles:[role("vocals",false,1,[pass(0)]),...backing.map((r,i)=>i===0?{...r,passes:[pass(0),pass(44100*183,44100)]}:r)]}} as any);
 assert.equal(split.rate,"Original vocal speed");assert.equal(split.backingRepeat,null);
});

test("opposite direction suggestion uses only source-bound vocal presence; sparse or mixed evidence never chooses a musical winner",async()=>{
 const {strongerVocalDirection,nativeVocalCoverageNotice}=await import("./native-source-audition");
 const role=(id:string)=>({role:"vocals",sourceId:id,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:60*44100});
 const reply=(id:string,represented:number)=>({nativeRolePlan:{roles:[role(id)]},vocalRoleCoverage:{version:"native-vocal-role-coverage-v1",sourceId:id,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),sourceFrames:60*44100,windowFrames:882,quarters:Array.from({length:4},()=>({windows:750,originalActive:750,represented}))}} as any);
 const rows=(a:any,b:any)=>[{direction:"forward",receipt:{plan:a},error:null},{direction:"reverse",receipt:{plan:b},error:null}] as any;
 assert.equal(strongerVocalDirection(rows(reply("A",550),reply("B",50))),"forward");assert.equal(strongerVocalDirection(rows(reply("A",50),reply("B",550))),"reverse");assert.equal(strongerVocalDirection(rows(reply("A",350),reply("B",50))),null);
 const stale=reply("B",550);stale.vocalRoleCoverage.stemChecksumSha256="3".repeat(64);assert.equal(nativeVocalCoverageNotice(stale),null);assert.equal(strongerVocalDirection(rows(reply("A",50),stale)),null);
 assert.equal(strongerVocalDirection(rows(reply("A",600),reply("B",550))),null);
});

test("a low-activity terminal quarter flags only a complete vocal's late backing repeat, not a silent tail or trim decision",async()=>{
 const {nativeDirectionDecisionEvidence}=await import("./native-source-audition");
 const R=44100,S=219*R,F=Math.round(S*1.111),bedFrames=199*R;
 const pass=(timelineStartFrame:number,sourceDurationFrames:number,durationFrames:number)=>({timelineStartFrame,sourceOffsetFrame:0,sourceDurationFrames,durationFrames});
 const voice={role:"vocals",native:false,sourceId:"A",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),entryFrame:0,preparedSourceFrames:S,preparedOutputFrames:F,durationRatio:1.111,pitchSemitones:0,passes:[pass(0,S,F)]};
 const backing=["drums","bass","other"].map(role=>({role,native:true,sourceId:"B",durationRatio:1,pitchSemitones:0,preparedSourceFrames:bedFrames,preparedOutputFrames:bedFrames,passes:[pass(0,bedFrames,bedFrames),pass(bedFrames,F-bedFrames,F-bedFrames)]}));
 const n=Math.floor(S/882),quarters=Array.from({length:4},(_,i)=>{const windows=Math.ceil((i+1)*n/4)-Math.ceil(i*n/4);return {windows,originalActive:windows,represented:Math.floor(windows*[.42,.53,.225,.0024][i]!) }});
 const original={nativeRolePlan:{leadSourceId:"B",durationFrames:F,roles:[voice,...backing]},vocalRoleCoverage:{version:"native-vocal-role-coverage-v1",sourceId:"A",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),sourceFrames:S,windowFrames:882,quarters}};
 const call=(x:any)=>nativeDirectionDecisionEvidence(x).tail;
 const tail=call(original);assert.ok(tail);assert.equal(tail.repeatFrame,bedFrames);assert.equal(tail.extensionFrames,F-bedFrames);assert.ok(tail.lastQuarterFraction<.003);
 const stale=structuredClone(original);stale.vocalRoleCoverage.stemChecksumSha256="3".repeat(64);assert.equal(call(stale),null);
 const lively=structuredClone(original);lively.vocalRoleCoverage.quarters[3]!.represented=300;assert.equal(call(lively),null);
 const early=structuredClone(original);for(const b of early.nativeRolePlan.roles.slice(1))b.passes[1]!.timelineStartFrame=80*R;assert.equal(call(early),null);
 const shorter=structuredClone(original);shorter.nativeRolePlan.roles[0]!.passes[0]!.sourceDurationFrames=S-1;assert.equal(call(shorter),null);
 const noRepeat=structuredClone(original);for(const b of noRepeat.nativeRolePlan.roles.slice(1))b.passes=b.passes.slice(0,1);assert.equal(call(noRepeat),null);
 const shortRepeat=structuredClone(original);shortRepeat.nativeRolePlan.roles[3]!.passes[1]!.durationFrames--;assert.equal(call(shortRepeat),null);
});

test("rendered rest cue binds exact selected vocal and cannot leak from a stale preview",()=>{
 const frames=45*44100;
 const clock=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),drums:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:44100,bpm:120,confidence:.95,beatGridMs:Array.from({length:90},(_,i)=>i*500)});
 const r=planNativeRoleClock({leadSourceId:"B",roleSourceIds:{vocals:"A",bass:"B",drums:"B",other:"B"},clocks:[clock("A"),clock("B")],extendForCompleteDonor:true});assert(r.ok);
 const plan={nativeRolePlan:r.plan,nativePlanFingerprint:"a".repeat(64)},v=r.plan.roles.find(x=>x.role==="vocals")!;
 const q={version:"native-vocal-rest-review-v1",stemChecksumSha256:v.stemChecksumSha256,measured:3,boundaryVerified:1,quietCoreOnly:1,coreUnverified:1,cueFrame:v.entryFrame+4*44100,cueKind:"core"};
 const reply=(review:unknown,fp=plan.nativePlanFingerprint)=>new Response(null,{headers:{"x-waveyard-native-plan":fp,"x-waveyard-vocal-rest-review":JSON.stringify(review)}});
 const result=withNativeVocalRestReview(reply(q),plan);
 assert.equal(nativeVocalRestReviewNotice(result)?.cueFrame,q.cueFrame);
 assert.match(nativeVocalRestReviewNotice(result)!.message,/quiet interior/);
 for(const bad of [{...q,stemChecksumSha256:"f".repeat(64)},{...q,cueFrame:r.plan.durationFrames},{...q,coreUnverified:2}])assert.equal(nativeVocalRestReviewNotice(withNativeVocalRestReview(reply(bad),result)),null);
 assert.equal(nativeVocalRestReviewNotice(withNativeVocalRestReview(reply(q,"b".repeat(64)),result)),null);
 assert.equal(nativeVocalRestReviewNotice(withNativeVocalRestReview(new Response(null),result)),null);
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity");
 assert.equal(verifyNativeAuditionPlan({...plan,vocalRestReview:q as any},payload).vocalRestReview,undefined);
});

test("instrument alternative must bind the exact incoming role and plan, never silently change choices",()=>{
 const frames=44100*40,clock=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),drums:(id==="A"?"3":"5").repeat(64),other:(id==="A"?"4":"6").repeat(64)},frames,sampleRate:44100,bpm:120,confidence:.95,beatGridMs:Array.from({length:80},(_,i)=>i*500)});
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",bass:"A",drums:"B",other:"B"},clocks:[clock("A"),clock("B")],extendForCompleteDonor:true});assert(r.ok);
 const measure=(first:number,second:number)=>({first,second,firstMs:12000,secondMs:12000,mean:(first+second)/2});
 const fp="f".repeat(64),rec={version:"native-instrument-alternative-v1" as const,kind:"retain-original-instruments" as const,originalInstrumentChecksumSha256:"4".repeat(64),incomingInstrumentChecksumSha256:"6".repeat(64),leadSourceId:"A",donorSourceId:"B",commonFrames:frames,nativePlanFingerprint:fp,
 incoming:{bass:measure(.1,.16),vocal:measure(.4,.3),activeMs:30000},retained:{bass:measure(.23,.29),vocal:measure(.39,.39),activeMs:30000}};
 const response:NativeAuditionPlanReply={nativeRolePlan:r.plan,nativePlanFingerprint:fp,recommendedInstrumentAlternative:rec};
 const before=JSON.stringify(r.plan);
 assert.equal(verifiedInstrumentAlternative(response),rec);assert.equal(JSON.stringify(r.plan),before);
 assert.equal(verifiedInstrumentAlternative({...response,nativePlanFingerprint:"e".repeat(64)}),null);
 assert.equal(verifiedInstrumentAlternative({...response,recommendedInstrumentAlternative:{...rec,incomingInstrumentChecksumSha256:"5".repeat(64)}}),null);
 assert.equal(verifiedInstrumentAlternative({...response,recommendedInstrumentAlternative:{...rec,retained:{...rec.retained,vocal:measure(.31,.39)}}}),null);
 const explicit=nativeSourceAuditionPayload("A","B","vocal-drums","unity");
 assert.equal(explicit.stemDecisions.other,"replace");assert.equal(explicit.stemDecisions.drums,"retain");
});

test("frequency-only audition requires an explicit unity-level Standard choice; no default opt-in",async()=>{
 const bank="b".repeat(64);
 const ordinary=nativeSourceAuditionPayload("A","B","bed-vocal","unity",bank);
 assert.equal(ordinary.nativeSelectedVocalFrequencyAudition,undefined);
 const requested=nativeSourceAuditionPayload("A","B","bed-vocal","unity",bank,"auto",{},false,false,null,null,false,false,true);
 assert.equal(requested.nativeSelectedVocalFrequencyAudition,true);
 assert.equal(requested.nativeGroupBalance,false);
 assert.equal(nativeVocalComparisonScope(requested),null);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","vocal-space",bank,"auto",{},false,false,null,null,false,false,true),/frequency audition/);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",bank,"auto",{},true,false,null,null,false,false,true),/frequency audition/);
 const invalid={nativeRolePlan:{leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]},nativePlanFingerprint:"a".repeat(64),nativeBankFingerprint:bank};
 assert.throws(()=>verifyNativeAuditionPlan(invalid as any,requested),/frequency-only plan/);
 assert.throws(()=>verifyNativeAuditionPlan({...invalid,nativeRolePlan:{...invalid.nativeRolePlan,nativeSelectedVocalFrequency:{phase:"unverified"}}} as any,ordinary),/frequency-only plan/);
});

test("quiet-tail alternative requires an explicit frequency-only request and separate witness",()=>{
 const fp="b".repeat(64);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,false,false,true),/requires the explicit frequency audition/);
 const plain=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,false,true);
 const quiet=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,false,true,true);
 assert.equal(plain.nativeSelectedVocalQuietArrangementAudition,undefined);
 assert.equal(quiet.nativeSelectedVocalQuietArrangementAudition,true);assert.equal(quiet.nativeGroupBalance,false);assert.equal(nativeVocalComparisonScope(quiet),null);
 const invalid={nativeRolePlan:{leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]},nativePlanFingerprint:"a".repeat(64),nativeBankFingerprint:fp};
 assert.throws(()=>verifyNativeAuditionPlan(invalid as any,quiet),/quiet arrangement/);
 assert.throws(()=>verifyNativeAuditionPlan({...invalid,nativeSelectedVocalQuietArrangement:{phase:"drum-anchor-hypothesis-not-musical-verification"}} as any,plain),/quiet arrangement/);
});


test("vocal outro requires the separate quiet preview and cannot enter normal comparison",()=>{
 const fp="b".repeat(64);
 assert.throws(()=>nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,false,true,false,true),/requires the explicit quiet arrangement/);
 const outro=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,false,false,true,true,true);
 assert.equal(outro.nativeSelectedVocalOutroAudition,true);assert.equal(nativeVocalComparisonScope(outro),null);
 const invalid={nativeRolePlan:{leadSourceId:"B",roles:[{role:"vocals",sourceId:"A"},{role:"bass",sourceId:"B"},{role:"drums",sourceId:"B"},{role:"other",sourceId:"B"}]},nativePlanFingerprint:"a".repeat(64),nativeBankFingerprint:fp};
 assert.throws(()=>verifyNativeAuditionPlan(invalid as any,outro),/vocal outro/);
});


test("explicit quiet Keep requires a verified WAV receipt and the exact selected ending",async()=>{
const h=(x:string)=>x.repeat(64);
const clock=(sourceId:string,sourceChecksumSha256:string,bpm:number,frames:number,stemChecksums:NativeRoleClock["stemChecksums"]):NativeRoleClock=>({sourceId,sourceChecksumSha256,bpm,frames,stemChecksums,sampleRate:44100,confidence:1,beatGridMs:Array.from({length:120},(_,i)=>i*60000/bpm),bpmCandidates:[bpm,bpm/2,bpm*2]});
const lead=clock("A",h("a"),123,44100*240,{drums:h("b"),bass:h("c"),other:h("d")}),donor=clock("B",h("e"),83.35,44100*100,{vocals:h("f")});
const pulse=(bpm:number,train:number)=>({bpm,train,maxPhaseDegrees:20,quarterStrengths:[.2,.2,.2,.12]});
const band={alternate:pulse(124,.35),nominal:pulse(83.35,.07),double:pulse(166.7,.09),runnerStrength:.21};
const evidence={phase:"unverified" as const,durationRatio:124/123,originalRatio:2*83.35/123,leadBpm:123,selectedVocalBpm:124,sourceEvidence:{vocalStartMs:1000,vocalEndMs:90000,retainedEnergyShare:.999,activeSeconds:80,thresholdDb:-32},leadPulse:{drums:pulse(123,.4),bass:pulse(123.04,.3)},voiceBands:{all:band,middle:band,upper:band},sources:{leadSourceId:"A",leadSourceChecksumSha256:h("a"),leadDrumChecksumSha256:h("b"),leadBassChecksumSha256:h("c"),leadOtherChecksumSha256:h("d"),donorSourceId:"B",donorSourceChecksumSha256:h("e"),donorVocalChecksumSha256:h("f")}};
const plan=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(plan);
const fingerprint=createHash("sha256").update(JSON.stringify(plan)).digest("hex"),bankFingerprint=h("1");
const v=plan.roles.find(r=>r.role==="vocals")!,end=v.preparedOutputFrames,from=end-100000,to=end-1000,removed=50000,outputFrames=to-from-removed;
const quiet={phase:"drum-anchor-hypothesis-not-musical-verification" as const,trimFrames:11000,durationFrames:plan.durationFrames,cycleFrames:end-removed,compactSpans:[{from,to,outputFrames}],drumTrainingMs:[210,220,215,210,220,215],heldout:["all","middle","upper"].map(band=>({quarter:3,band,beforeMs:220,afterMs:25,bassAfterMs:200})),quiet:{inputCapacityFrames:to-from,ratio:outputFrames/(to-from),leadingEnergyShare:1e-7}};
const quietFingerprint=createHash("sha256").update(JSON.stringify({frequencyPlan:plan,quietArrangement:quiet})).digest("hex");
const outro={status:"word-release-audition-unverified" as const,cutFrame:(quiet.durationFrames+quiet.trimFrames)%quiet.cycleFrames,extensionFrames:61740,echoFrames:Math.round(44100*60/plan.masterBpm)*4,previewFrames:0,sourceRmsDb:-24,preparedRmsDb:-24,beforeCut:{rmsDb:-12,peakDb:-5},afterCut:{rmsDb:-13,peakDb:-4}};outro.previewFrames=plan.durationFrames+outro.extensionFrames+outro.echoFrames;
const outroFingerprint=createHash("sha256").update(JSON.stringify({frequencyPlan:plan,quietArrangement:quiet,outro})).digest("hex");

 const payload=nativeSourceAuditionPayload("B","A","bed-vocal","unity",bankFingerprint,"auto",{},false,false,null,null,false,false,true,true,true);
 const reply={nativeRolePlan:plan,nativeSelectedVocalQuietArrangement:quiet,nativeSelectedVocalOutro:outro,nativePlanFingerprint:outroFingerprint,nativeBankFingerprint:bankFingerprint};
 const bytes=wav(outro.previewFrames),digest=createHash("sha256").update(bytes).digest("hex");
 let claimed:string|null=digest;const calls:any[]=[];
 const request:typeof fetch=async(_url,init)=>{
  const body=JSON.parse(init!.body as string);calls.push(body);
  if(body.action==="plan")return Response.json(reply);
  if(body.action==="render"){assert.equal(body.nativePlanFingerprint,outroFingerprint);const r=previewReply(outroFingerprint,"A",outro.previewFrames,bytes);if(claimed!==null)r.headers.set("x-waveyard-quiet-preview-sha256",claimed);return r;}
  assert.equal(body.action,"save");assert.equal(body.nativeQuietPreviewWavSha256,digest);assert.equal(body.nativePlanFingerprint,outroFingerprint);assert.equal(body.nativeSelectedVocalOutroAudition,true);
  return Response.json({ok:true,nativePlanFingerprint:outroFingerprint,previewWavSha256:digest},{status:201});
 };
 const input={url:"/test",payload,request,signal:new AbortController().signal};
 const selected=await planAndRenderNativeAudition(input);assert.equal(selected.quietPreviewSha256,digest);assert.deepEqual(calls.map(c=>c.action),["plan","render"]);
 await keepVerifiedQuietAudition({...input,plan:selected.plan,quietPreviewSha256:digest});
 assert.deepEqual(calls.map(c=>c.action),["plan","render","save"]);
 await assert.rejects(keepVerifiedQuietAudition({...input,plan:selected.plan,quietPreviewSha256:"bad"}),/verified quiet arrangement/);
 assert.equal(calls.length,3);
 claimed=null;const without=await planAndRenderNativeAudition(input);assert.equal(without.quietPreviewSha256,undefined);
 claimed=h("9");await assert.rejects(planAndRenderNativeAudition(input),/preview bytes do not match/);
 assert.equal(calls.filter(c=>c.action==="save").length,1);
});

test("percussion repair requires independent four-role witnesses and returns an explicit alternative only",async()=>{
 const a={...bankFixture("four").bed,jobId:"11111111-1111-4111-8111-111111111111",model:"stems_4",fingerprint:"a".repeat(64)},b={...bankFixture("four").bed,jobId:"22222222-2222-4222-8222-222222222222",model:"deep_4s",fingerprint:"b".repeat(64)};
 const bank={...a,jobId:"33333333-3333-4333-8333-333333333333",model:"corroborated-percussion-v1",fingerprint:"d".repeat(64)};
 const report={version:"corroborated-percussion-v1",sourceId:"B",sourceChecksumSha256:"c".repeat(64),baseJobId:a.jobId,witnessJobId:b.jobId,baseFingerprint:a.fingerprint,witnessFingerprint:b.fingerprint,reason:"measured",status:"corroborated",events:[{at:2,projectionBeforeDb:-5,projectionAfterDb:-11}],integerBankSumExact:true};
 const calls:any[]=[],fetcher=(value:unknown):typeof fetch=>async(_url,init)=>{calls.push(JSON.parse(init!.body as string));return new Response(JSON.stringify(value));};
 const get=(value:unknown)=>deriveNativePercussionAlternative("/test","B",a,b,fetcher(value),new AbortController().signal);
 assert.equal(independentPercussionWitness(a,[bank,a,b]),b);
 assert.equal(independentPercussionWitness(bank,[a,b]),undefined);
 assert.equal(nativeBankOptionLabel(bank),"Corroborated percussion - four stems");
 assert.equal((await get({report,bank})).bank?.jobId,bank.jobId);
 assert.deepEqual(calls[0],{action:"native-percussion-bank-repair",sourceAssetId:"B",auditBankJobIds:[a.jobId,b.jobId],auditBankFingerprints:[a.fingerprint,b.fingerprint]});
 await assert.rejects(get({report:{...report,baseFingerprint:b.fingerprint},bank}));
 await assert.rejects(get({report,bank:a}));
 await assert.rejects(get({report:{...report,integerBankSumExact:false},bank}));
 await assert.rejects(get({report:{...report,status:"no-corroborated-transfer"},bank}));
 assert.equal((await get({report:{...report,status:"no-corroborated-transfer",events:[]},bank:null})).bank,null);
});

test("automatic multi-pass ending must preserve every complete performance and match the response proof",()=>{
 const fp="a".repeat(64),sr=44100,n=32*sr,tail=10*sr,count=3,total=n*count+tail;
 const auto=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true);
 const p=(frames:number,at=0,tempoMap:any=null)=>({timelineStartFrame:at,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap});
 const vt={points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]};
 const voice={role:"vocals",sourceId:"A",native:false,sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,vocalCompletePassesOutro:count,passes:Array.from({length:count},(_,i)=>p(n,i*n,vt))};
 const roles=[voice,...["drums","bass","other"].map((role,i)=>({role,sourceId:"B",native:true,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:total,preparedOutputFrames:total,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[p(total)]}))];
 const q={rmsDb:-60,peakDb:-48},a={rmsDb:-15,peakDb:-10};
 const proof={version:"automatic-vocal-complete-passes-v2",completePasses:count,vocalEndFrame:n*count,outroFrames:tail,sourceCutFrame:tail,preparedCutFrame:tail,sourceEnd:q,preparedEnd:q,preparedCutBefore:a,preparedCutAfter:a,inspectedFrames:tail,activeBackingFrames:tail};
 const plan={leadSourceId:"B",masterBpm:120,durationFrames:total,nativeCompleteVocalOutro:proof,roles};
 const reply={nativeRolePlan:plan,nativePlanFingerprint:fp,nativeBankFingerprint:fp,automaticVocalOutro:proof};
 assert.doesNotThrow(()=>verifyNativeAuditionPlan(reply as any,auto));
 assert.throws(()=>verifyNativeAuditionPlan({...reply,automaticVocalOutro:undefined} as any,auto),/unverified complete vocal passes/);
 assert.throws(()=>verifyNativeAuditionPlan({...reply,automaticVocalOutro:{...proof,completePasses:2}} as any,auto),/unverified automatic vocal outro/);
 const bad={...plan,roles:[{...voice,passes:voice.passes.slice(0,-1)},...roles.slice(1)]};
 assert.throws(()=>verifyNativeAuditionPlan({...reply,nativeRolePlan:bad} as any,auto),/unverified automatic vocal outro/);
 const repeat=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp);
 assert.throws(()=>verifyNativeAuditionPlan(reply as any,repeat),/unverified automatic vocal outro/);
});

test("measured drum lead-in is explicit, stays on the same selected bank/roles and cannot be smuggled into ordinary audio",()=>{
 const h=(s:string)=>s.repeat(64);
 const n=45*44100,clock=(id:string,sha:string,drum:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:h(sha),stemChecksums:{drums:h(drum),bass:h("3"),other:h("4"),vocals:h("5")},sampleRate:44100,frames:n,bpm:120,confidence:.9,beatGridMs:Array.from({length:90},(_,i)=>i*500)});
 const a=clock("A","a","1"),b=clock("B","b","2"),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"B",bass:"A",other:"A"},clocks:[a,b]});assert(p.ok);
 const ordinary=nativeSourceAuditionPayload("A","B","vocal-drums","vocal-space",h("c"));
 const explicit=nativeSourceAuditionPayload("A","B","vocal-drums","vocal-space",h("c"),"auto",{},false,false,null,null,false,false,false,false,false,true);
 assert.deepEqual(explicit,{...ordinary,nativeDrumLeadIn:true});assert.throws(()=>nativeSourceAuditionPayload("A","B","vocal-drums-bass","vocal-space",h("c"),"auto",{},false,false,null,null,false,false,false,false,false,true));
 const d=p.plan.roles.find(r=>r.role==="drums")!,lane={role:"drums" as const,nativeSourceId:"A",nativeSourceChecksumSha256:a.sourceChecksumSha256,nativeStemChecksumSha256:a.stemChecksums.drums!,sourceFrames:n,donorSourceId:"B",donorSourceChecksumSha256:b.sourceChecksumSha256,donorStemChecksumSha256:b.stemChecksums.drums!,donorEntryFrame:d.entryFrame,donorRatio:d.durationRatio,donorPitch:0,cutoffMs:20000,cutoffFrames:20*44100,fadeMs:250,maxQuietRmsDb:-53,maxShortPeakDb:-40,nativeActiveShare:.9,firstSustainedMs:20000,firstConfidentNoteMs:null,firstProtectedTransientMs:20000};
 const proof={version:"native-rhythm-intro-v1" as const,lanes:[lane]},base={nativeRolePlan:p.plan,nativePlanFingerprint:h("d"),nativeBankFingerprint:h("c")};
 assert.doesNotThrow(()=>verifyNativeAuditionPlan({...base,recommendedDrumLeadIn:proof},ordinary));
 const supported={...base,nativeRolePlan:{...p.plan,nativeDrumLeadIn:proof}};
 assert.throws(()=>verifyNativeAuditionPlan(supported,ordinary),/drum lead-in/);
 assert.throws(()=>verifyNativeAuditionPlan(base,explicit),/drum lead-in/);
 assert.doesNotThrow(()=>verifyNativeAuditionPlan(supported,explicit));
 assert.throws(()=>verifyNativeAuditionPlan({...base,recommendedDrumLeadIn:{...proof,lanes:[{...lane,nativeSourceId:"B"}]}},ordinary),/suggested drum lead-in/);
});

test("upper-waveform alternate is read-only until an explicit exact two-job selection, with forged evidence rejected",async()=>{
 const bank=bankFixture("four"),a={...bank.vocal,jobId:"11111111-1111-4111-8111-111111111111",model:"stems_4"},b={...bank.bed,jobId:"22222222-2222-4222-8222-222222222222",model:"stems_4"},alt={...b,jobId:"33333333-3333-4333-8333-333333333333",model:"deep_4s",fingerprint:"d".repeat(64)};
 const sourceChecksumSha256="e".repeat(64),base={version:"original-low-budget-v1",sourceId:"B",sourceChecksumSha256,bank:"four",status:"no-consistent-loss",reason:"measured",halves:[0,1].map(()=>({activeWindows:90,deficitShare:.5,combinedDeltaDb:-.5,rhythmDeltaDb:-2}))};
 const high=(level:number,corr:number)=>({version:"complete-bank-upper-spectrum-v1",sourceId:"B",sourceChecksumSha256,frames:120*44100,halves:[0,1].map(()=>({activeWindows:90,combinedDeltaDb:level,medianDeltaDb:level,deficitShare:.8,correlation:corr,gainAlignedResidualDb:10*Math.log10(1-corr*corr)}))});
 const report:any={version:"rhythm-bank-comparison-v1",sourceId:"B",sourceChecksumSha256,banks:[{jobId:b.jobId,budget:base,high:high(-2.7,.84)},{jobId:alt.jobId,budget:base,high:high(-2.1,.998)}],status:"alternate-preserves-upper-waveform",recommendedJobId:alt.jobId};
 const current={...bank,vocal:a,bed:b},target=nativeRhythmAuditTargets(current,{vocal:[a],bed:[b,alt]},"vocal-drums")[0]!;
 const fetcher=(r:any):typeof fetch=>async()=>new Response(JSON.stringify({fingerprints:[b.fingerprint,alt.fingerprint],report:r}));
 const checked=await getNativeRhythmBankAudit("/test","B",b,alt,fetcher(report),new AbortController().signal);
 assert.equal(current.bed.jobId,b.jobId);
 assert.deepEqual(nativeRhythmAuditSelection(current,target,"vocal-drums",checked),{nativeVocalBankJobId:a.jobId,nativeBedBankJobId:alt.jobId});
 const forged=structuredClone(report);forged.banks[1].high.halves[1].gainAlignedResidualDb=-100;
 await assert.rejects(getNativeRhythmBankAudit("/test","B",b,alt,fetcher(forged),new AbortController().signal));
 assert.equal(nativeRhythmAuditSelection(current,target,"vocal-drums",forged),null);
});

import {verifyProtectedVocalTimingReply} from "./native-source-audition";
import {makeInitialProtectedVocalTimingReceipt} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-plan";
test("explicit local timing protection binds plan digest and cannot reuse stale context or comparison",async()=>{
 const fp="a".repeat(64),n=441000,sha=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
 const id={sourceId:"A",stemAssetId:"v1",separationJobId:"job",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),sampleRate:44100 as const,sourceFrames:n};
 const context={version:"protected-vocal-timing-v1" as const,...id,origin:"acoustic-continuity-context" as const,protectedRanges:[{startFrame:100,endFrame:200}]};
 const payload=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true,false,false,false,false,false,context);
 const normal=nativeSourceAuditionPayload("A","B","bed-vocal","unity",fp,"auto",{},false,false,null,null,true);
 assert.equal(normal.nativeProtectedVocalTiming,undefined);assert.equal(nativeVocalComparisonScope(payload),null);
 assert.deepEqual(payload.nativeProtectedVocalTiming,context);
 const pass=(at:number,voice:boolean)=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:voice?{points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]}:null});
 const roles=[{role:"vocals",sourceId:"A",sourceChecksumSha256:id.sourceChecksumSha256,stemChecksumSha256:id.stemChecksumSha256,native:false,preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,true)]},...["drums","bass","other"].map((role,i)=>({role,sourceId:"B",native:true,sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(4+i).repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,false)]}))];
 const nativeRolePlan={leadSourceId:"B",durationFrames:n,masterBpm:120,roles};
 const receipt=makeInitialProtectedVocalTimingReceipt(nativeRolePlan,id,context,sha(context),sha(nativeRolePlan))!;
 assert.ok(receipt);
 const reply={nativeRolePlan,nativeBankFingerprint:fp,nativePlanFingerprint:sha(receipt),nativeProtectedVocalTimingBinding:id,nativeProtectedVocalTimingReceipt:receipt} as any;
 assert.equal(await verifyProtectedVocalTimingReply(verifyNativeAuditionPlan(reply,payload),payload),reply);
 assert.throws(()=>verifyNativeAuditionPlan(reply,normal),/context changed/);
 assert.throws(()=>verifyNativeAuditionPlan({...reply,nativeProtectedVocalTimingReceipt:undefined},payload),/context changed/);
 await assert.rejects(()=>verifyProtectedVocalTimingReply({...reply,nativePlanFingerprint:fp},payload),/did not preserve/);
 await assert.rejects(()=>verifyProtectedVocalTimingReply(reply,{...payload,nativeProtectedVocalTiming:{...context,protectedRanges:[{startFrame:100,endFrame:201}]} }),/did not preserve/);
});

import {localProtectedVocalContext} from "./LocalVocalTranscript";
test("explicit current local transcript cache produces only protected ranges; stale source falls back only to bound acoustic continuity",()=>{
 const id={sourceId:"A",stemAssetId:"v1",separationJobId:"job",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),sampleRate:44100 as const,sourceFrames:441000};
 const source={id:"A",checksumSha256:id.sourceChecksumSha256,durationSeconds:10,sections:[]} as any;
 const stem={id:"v1",sourceAssetId:"A",stemType:"vocals",checksumSha256:id.stemChecksumSha256,
  vocalAnalysis:{status:"complete",sourceAssetId:"A",stemAssetId:"v1",sourceChecksumSha256:id.sourceChecksumSha256,stemChecksumSha256:id.stemChecksumSha256},
  vocalPhrases:[{startMs:1000,endMs:2000,confidence:.9}]} as any;
 const cache={version:1,engineVersion:"browser-whisper@2.0.0",model:"whisper-tiny_timestamped",
  sourceChecksumSha256:id.sourceChecksumSha256,stemChecksumSha256:id.stemChecksumSha256,
  segments:[{start:1,end:2,text:"example private words",words:[{start:1,end:1.5,text:"private"},{start:1.5,end:2,text:"words"}]}]};
 const key="waveyard:local-vocal-transcript:v1:browser-whisper@2.0.0:"+id.sourceChecksumSha256+":"+id.stemChecksumSha256;
 const read=(k:string)=>k===key?JSON.stringify(cache):null;
 const result=localProtectedVocalContext(source,stem,id,read)!;assert.ok(result);assert.equal(result.origin,"local-asr-context");
 assert.ok(!JSON.stringify(result).includes("private"));assert.ok(result.protectedRanges.length);
 const fallback=localProtectedVocalContext(source,stem,id,k=>k===key?JSON.stringify({...cache,stemChecksumSha256:"0".repeat(64)}):null);
 assert.equal(fallback?.origin,"acoustic-continuity-context");
 assert.equal(localProtectedVocalContext(source,{...stem,vocalAnalysis:{...stem.vocalAnalysis,stemChecksumSha256:"0".repeat(64)}},id,read),null);
});


test("single stock bank raw audit binds exact current source, job and long geometry without ranking or changing the existing mix",async()=>{
 const a={...bankFixture("four").bed,jobId:"11111111-1111-4111-8111-111111111111",model:"deep_4s",fingerprint:"a".repeat(64),sourceChecksumSha256:"c".repeat(64)};
 const frames=44100*385,window=(startFrame:number,endFrame:number)=>({startFrame,endFrame,sourceMeanSquare:.25,bankMeanSquare:.25,residualMeanSquare:0,snrDb:null,combinedDeltaDb:0,signedCorrelation:1,exactSum:true});
 const reconstruction={version:"raw-primary-bank-reconstruction-v1",sourceId:a.sourceId,sourceChecksumSha256:a.sourceChecksumSha256,bankFingerprint:a.fingerprint,model:a.model,sampleRate:44100,frames,roles:a.roles.map(role=>({role,stemChecksumSha256:"b".repeat(64)})),full:window(0,frames),quarters:[0,1,2,3].map(q=>window(Math.floor(frames*q/4),Math.floor(frames*(q+1)/4))),roleQuality:"not-established"};
 const value={jobId:a.jobId,fingerprint:a.fingerprint,captureScope:"verified-stored-audio-snapshot-v1",reconstruction,rawBankPeak:.9,overRangeSamples:0};
 const calls:any[]=[],fetcher=(v:unknown):typeof fetch=>async(_url,init)=>{calls.push(JSON.parse(init!.body as string));return new Response(JSON.stringify(v));};
 const signal=new AbortController().signal;
 assert.equal(canAuditRawBank(a),true);assert.equal(canAuditRawBank({...a,model:"corroborated-percussion-v1"}),false);assert.equal(canAuditRawBank({...a,sourceChecksumSha256:undefined}),false);
 assert.equal((await getNativeRawBankAudit("/test",a,fetcher(value),signal)).reconstruction.frames,frames);
 assert.deepEqual(calls[0],{action:"native-raw-bank-audit",sourceAssetId:a.sourceId,rawBankJobId:a.jobId,rawBankFingerprint:a.fingerprint,rawBankSourceChecksumSha256:a.sourceChecksumSha256});
 await assert.rejects(getNativeRawBankAudit("/test",{...a,sourceChecksumSha256:"d".repeat(64)},fetcher(value),signal));
 await assert.rejects(getNativeRawBankAudit("/test",a,fetcher({...value,rawBankPeak:1.2}),signal));
 await assert.rejects(getNativeRawBankAudit("/test",a,fetcher({...value,reconstruction:{...reconstruction,frames:frames+1}}),signal));
});
