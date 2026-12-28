import test from "node:test";
import assert from "node:assert/strict";
import {issueDraftSuggestionReceipt,checkDraftSuggestionReceipt,type DraftSuggestionEvidence} from "./draft-suggestion-receipt";

const row={n:10,eligible:10,beforeMeanMs:60,afterMeanMs:5,beforeP90Ms:65,afterP90Ms:9};
const rows=()=>Array.from({length:4},()=>({...row}));
const evidence:DraftSuggestionEvidence={leadWitness:"local-original-and-drums-heldout",donorWitness:"local-original-and-drums-heldout",proof:{beats:rows(),sourceAttacks:rows(),preparedAttacks:rows()}};
test("only exact fresh server-issued cleanup and its full evidence can be attributed",()=>{
 const scope="a".repeat(64),now=100000,token=issueDraftSuggestionReceipt(scope,10,60,evidence,now)!;
 assert.deepEqual(checkDraftSuggestionReceipt(token,scope,70,now),{kind:"explicitly-approved-rhythmic-cleanup-v2",roughDeltaMs:10,correctionMs:60,suggestedDeltaMs:70,evidenceScope:scope,evidence});
 assert.equal(checkDraftSuggestionReceipt(token,"b".repeat(64),70,now),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,71,now),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,70,now+1800001),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,70,now-1),null);
 assert.equal(checkDraftSuggestionReceipt("forged."+token.split(".")[1],scope,70,now),null);
 assert.equal(checkDraftSuggestionReceipt(undefined,scope,70,now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,10,151,evidence,now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,4999,10,evidence,now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,30,-30,evidence,now),null);
 const [payload,mac]=token.split(".");
 const forged=JSON.parse(Buffer.from(payload!,"base64url").toString());
 forged.evidence.proof.preparedAttacks[0].afterMeanMs=0;
 assert.equal(checkDraftSuggestionReceipt(Buffer.from(JSON.stringify(forged)).toString("base64url")+"."+mac,scope,70,now),null);
});
test("bounded evidence keeps global and local decisions distinct and rejects malformed summaries",()=>{
 const scope="c".repeat(64),now=100000;
 const global:DraftSuggestionEvidence={...evidence,leadWitness:"raw-spectral",donorWitness:"independent-grid-and-three-two-drum"};
 const token=issueDraftSuggestionReceipt(scope,90,-40,global,now)!;
 assert.deepEqual(checkDraftSuggestionReceipt(token,scope,50,now)?.evidence,global);
 assert.equal(issueDraftSuggestionReceipt(scope,90,-40,{...evidence,leadWitness:"raw-spectral"},now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,90,-40,{...evidence,proof:{...evidence.proof,beats:[row,row]}},now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,90,-40,{...evidence,proof:{...evidence.proof,beats:rows().map(r=>({...r,afterP90Ms:Infinity}))}},now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,90,-40,{...evidence,proof:{...evidence.proof,beats:rows().map(r=>({...r,eligible:1}))}},now),null);
});
