import test from "node:test";
import assert from "node:assert/strict";
import { verifyDraftBank, matchesCompleteDraftBacking, draftBankReceiptScope, type DraftBankJob, type DraftBankStem } from "./draft-bank-evidence";
import { issueDraftSuggestionReceipt, checkDraftSuggestionReceipt } from "./draft-suggestion-receipt";
const projectId="fixture-project";
const four=["vocals","drums","bass","other"],six=[...four,"guitar","piano"];
function fixture(model:string,id:string) {
  const roles = model==="deep_6s" ? six : four;
  const job:DraftBankJob={id:"job-"+id,projectId,sourceAssetId:"source-"+id,status:"complete",model,type:"separation"};
  const stems:DraftBankStem[]=roles.map((stemType,i)=>({id:id+"-"+stemType,projectId,sourceAssetId:job.sourceAssetId,separationJobId:job.id,stemType,engine:model.startsWith("deep_")?"demucs":"mdx",model:model.startsWith("deep_")?model:"mdx-"+stemType,modelVersion:"fixture-model",checksumSha256:(i+1).toString(16).repeat(64),sampleRate:44100,channels:2,format:"wav"}));
  return {job,stems};
}
function verify(f:ReturnType<typeof fixture>) { return verifyDraftBank(f.job,f.stems,projectId,f.job.sourceAssetId); }
test("verified Standard and both Deep bank layouts keep all backing roles, independent of donor model",()=>{
  for(const lm of ["stems_4","deep_4s","deep_6s"])for(const dm of ["stems_4","deep_4s","deep_6s"]){
    const l=fixture(lm,"lead"),d=fixture(dm,"donor");
    const lead=verify(l),donor=verify(d);assert(lead&&donor);
    assert.equal(lead.backing.length,lm==="deep_6s"?5:3);
    assert.equal(donor.drum.id,"donor-drums");assert.equal(donor.vocal.id,"donor-vocals");
    assert(matchesCompleteDraftBacking(lead,l.stems.filter(s=>s.stemType!=="vocals").reverse()));
  }
});
test("a partial six-source bank or a missing selected guitar/piano never qualifies as four-role",()=>{
  const f=fixture("deep_6s","lead");
  const full=verify(f);assert(full);
  for(const role of six){
    assert.equal(verify({...f,stems:f.stems.filter(s=>s.stemType!==role)}),null);
    if(role!=="vocals")assert.equal(matchesCompleteDraftBacking(full,full.backing.filter(s=>s.stemType!==role)),false);
  }
  assert.equal(verify({...f,stems:[...f.stems,f.stems[0]!]}),null);
  assert.equal(matchesCompleteDraftBacking(full,[...full.backing.slice(0,4),full.backing[0]!]),false);
  assert.equal(matchesCompleteDraftBacking(full,full.backing.map(s=>s.stemType==="piano"?{...s,id:"wrong-piano"}:s)),false);
});
test("wrong model, version, project, format or incomplete job fails closed",()=>{
  const f=fixture("deep_6s","lead");
  for(const mutation of [{model:"deep_4s"},{engine:"mdx"},{modelVersion:"other"},{sourceAssetId:"another"},{projectId:"another"},{sampleRate:48000},{format:"mp3"},{checksumSha256:"no"}]){
    assert.equal(verify({...f,stems:f.stems.map((s,i)=>i===1?{...s,...mutation}:s)}),null);
  }
  assert.equal(verify({...f,job:{...f.job,status:"processing"}}),null);
  assert.equal(verify({...f,job:{...f.job,model:"deep_4s"}}),null);
});
test("hidden Standard correction is not a musical backing role",()=>{
  const f=fixture("stems_4","lead");
  const hidden={...f.stems[0]!,id:"hidden",stemType:"mix-correction",engine:"waveyard-source-residual"};
  const bank=verify({...f,stems:[...f.stems,hidden]});assert(bank);assert.equal(bank.backing.length,3);
  assert.equal(matchesCompleteDraftBacking(bank,[...bank.backing,hidden]),false);
});
test("receipt includes unselected donor drums and bank job status, not just current clip identities",()=>{
  const a=fixture("deep_6s","a"),b=fixture("deep_4s","b");
  const jobs=[a.job,b.job],stems=[...a.stems,...b.stems],base="a".repeat(64),now=1000;
  const rows=Array.from({length:4},()=>({n:10,eligible:10,beforeMeanMs:35,afterMeanMs:5,beforeP90Ms:40,afterP90Ms:8}));
  const scope=draftBankReceiptScope(base,jobs,stems),token=issueDraftSuggestionReceipt(scope,80,-30,{leadWitness:"raw-spectral",donorWitness:"raw-spectral",proof:{beats:rows,sourceAttacks:rows,preparedAttacks:rows}},now)!;
  assert(checkDraftSuggestionReceipt(token,draftBankReceiptScope(base,[...jobs].reverse(),[...stems].reverse()),50,now));
  for(const altered of [stems.filter(s=>s.id!=="b-drums"),stems.map(s=>s.id==="b-drums"?{...s,checksumSha256:"f".repeat(64)}:s),stems.map(s=>s.id==="a-piano"?{...s,modelVersion:"changed"}:s)])
    assert.equal(checkDraftSuggestionReceipt(token,draftBankReceiptScope(base,jobs,altered),50,now),null);
  assert.equal(checkDraftSuggestionReceipt(token,draftBankReceiptScope(base,[{...a.job,status:"queued"},b.job],stems),50,now),null);
});
