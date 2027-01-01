import {test} from "node:test";
import assert from "node:assert/strict";
import {capturePickerChoiceLease,type PickerChoiceAuthority} from "./picker-choice-authority";
test("picker lease does not revive after preparation, cue change, or physical deck replacement",()=>{
 const instance={},initial={instance,play:2,lane:5,closed:false,recovering:false};
 let state:PickerChoiceAuthority|null=initial;
 const read=()=>state,first=capturePickerChoiceLease(read);
 assert(first);assert(first());state=null;assert(!first());assert.equal(capturePickerChoiceLease(read),null);
 state={...initial,play:3};assert(!first());
 const resumed=capturePickerChoiceLease(read);assert(resumed);assert(resumed());
 state={...state,lane:6};assert(!resumed());
 const sought=capturePickerChoiceLease(read);assert(sought);state={...state,instance:{}};assert(!sought());
 state={...initial,recovering:true};assert.equal(capturePickerChoiceLease(read),null);assert(!first());
 state={...initial,closed:true};assert.equal(capturePickerChoiceLease(read),null);assert(!first());
});
