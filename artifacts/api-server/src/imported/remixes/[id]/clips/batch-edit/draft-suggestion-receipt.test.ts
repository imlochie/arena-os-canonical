import test from "node:test";
import assert from "node:assert/strict";
import {issueDraftSuggestionReceipt,checkDraftSuggestionReceipt} from "./draft-suggestion-receipt";
test("only exact fresh server-issued cleanup can be attributed",()=>{
 const scope="a".repeat(64),now=100000,token=issueDraftSuggestionReceipt(scope,10,60,now)!;
 assert.deepEqual(checkDraftSuggestionReceipt(token,scope,70,now),{kind:"explicitly-approved-rhythmic-cleanup-v1",roughDeltaMs:10,correctionMs:60,suggestedDeltaMs:70});
 assert.equal(checkDraftSuggestionReceipt(token,"b".repeat(64),70,now),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,71,now),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,70,now+1800001),null);
 assert.equal(checkDraftSuggestionReceipt(token,scope,70,now-1),null);
 assert.equal(checkDraftSuggestionReceipt("forged."+token.split(".")[1],scope,70,now),null);
 assert.equal(checkDraftSuggestionReceipt(undefined,scope,70,now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,10,151,now),null);
 assert.equal(issueDraftSuggestionReceipt(scope,4999,10,now),null);
});
