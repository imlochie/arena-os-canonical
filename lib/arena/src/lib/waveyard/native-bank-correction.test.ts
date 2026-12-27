import assert from "node:assert/strict";
import { test } from "node:test";
import { NativeBankCorrectionRouter, nativeCorrectionBankFor, nativeCorrectionBankMap, type NativeCorrectionParam } from "./native-bank-correction";

type Event = {time:number;value:number;ramp:boolean};
function param() {
  const events: Event[] = [];
  let last = 0;
  const at = (t:number) => {
    let value = 0, priorTime=0;
    for (const e of events) {
      if(e.time > t) return e.ramp ? value+(e.value-value)*(t-priorTime)/(e.time-priorTime) : value;
      value=e.value;priorTime=e.time;
    }
    return value;
  };
  const p = {
    events, at, get value(){return last;}, set value(v:number){last=v;},
    cancelScheduledValues(t:number){const i=events.findIndex(e=>e.time>=t);if(i>=0)events.splice(i);},
    cancelAndHoldAtTime(t:number){const v=at(t);this.cancelScheduledValues(t);events.push({time:t,value:v,ramp:false});},
    setValueAtTime(v:number,t:number){events.push({time:t,value:v,ramp:false});last=v;return this;},
    linearRampToValueAtTime(v:number,t:number){events.push({time:t,value:v,ramp:true});last=v;return this;}
  };
  return p as unknown as typeof p & NativeCorrectionParam;
}
const ids=["v","d","b","o"];
function fixture() {
  const router=new NativeBankCorrectionRouter(), nodes=ids.map(()=>({})), gates=ids.map(()=>param());
  ids.forEach((id,i)=>router.registerNative(id,nodes[i]!,0));
  router.registerCorrection("correction",ids,gates,0);
  const at=(t:number)=>gates.reduce((gain,p)=>gain*p.at(t),1);
  return {router,nodes,gates,at};
}
const close=(n:number,target:number)=>assert.ok(Math.abs(n-target)<1e-7,`${n} != ${target}`);
test("one correction: no early dip, fades with first native removal, stays closed until last native restore",()=>{
  const f=fixture();
  f.router.rampNative("v",f.nodes[0]!,0,10,10.04,1);
  f.router.rampNative("o",f.nodes[3]!,0,12,12.04,1);
  close(f.at(9.9),1);close(f.at(10.02),.5);close(f.at(10.04),0);
  f.router.rampNative("v",f.nodes[0]!,1,14,14.04,13);
  f.router.rampNative("o",f.nodes[3]!,1,16,16.04,13);
  close(f.at(15),0);close(f.at(16.04),0);close(f.at(16.06),.5);close(f.at(16.08),1);
});
test("cancel a future removal restores the original untouched bank, partial native cancellation never reopens",()=>{
  const f=fixture();
  f.router.rampNative("v",f.nodes[0]!,0,10,10.04,1);
  f.router.cancelNative("v",f.nodes[0]!,8);
  close(f.at(10.05),1);
  f.router.rampNative("v",f.nodes[0]!,0,12,12.04,11);
  f.router.cancelNative("v",f.nodes[0]!,12.02);
  close(f.at(12.04),0);close(f.at(13),0);
  f.router.rampNative("v",f.nodes[0]!,1,14,14.04,14);
  close(f.at(14.04),0);close(f.at(14.08),1);
});
test("duplicate removal does not prolong original fade; seek snaps role and cancels stale future",()=>{
  const f=fixture();
  f.router.rampNative("v",f.nodes[0]!,0,5,5.04,1);
  f.router.rampNative("v",f.nodes[0]!,0,5.02,5.06,5.02);
  close(f.at(5.04),0);
  f.router.cancelNative("v",f.nodes[0]!,6,1);
  f.router.rampNative("v",f.nodes[0]!,0,10,10.04,6);
  f.router.cancelNative("v",f.nodes[0]!,7,0);
  close(f.at(7),0);close(f.at(11),0);
  f.router.cancelNative("v",f.nodes[0]!,12,1);
  close(f.at(12),1);
});
test("role graph replacement invalidates obsolete graph callbacks and independent cohort",()=>{
  const f=fixture();
  const newNode={};
  f.router.rampNative("v",f.nodes[0]!,0,2,2.04,1);
  f.router.removeNative("v",f.nodes[0]!,3);close(f.at(3),0);
  f.router.registerNative("v",newNode,4);close(f.at(4),1);
  f.router.rampNative("v",f.nodes[0]!,0,5,5.04,4);close(f.at(6),1);
  const other=ids.map(()=>param());
  f.router.registerCorrection("foreign",["v2","d2","b2","o2"],other,4);
  assert.ok(other.every(p=>p.at(9)===0));
  f.router.unregisterCorrection("correction",7);close(f.at(7),0);
});
test("late correction graph joins existing schedules and malformed membership fails closed",()=>{
  const f=fixture(),late=ids.map(()=>param());
  f.router.rampNative("v",f.nodes[0]!,0,3,3.04,1);
  f.router.registerCorrection("late",ids,late,2);
  close(late[0]!.at(2),1);close(late[0]!.at(3.02),.5);close(late[0]!.at(3.04),0);
  f.router.registerCorrection("bad",["v","v","b","o"],late,4);
  assert.ok(late.every(p=>p.at(4)===0));
});

test("descriptor binds exact complete four or six roles, rejects mixed, duplicate, missing and conflicting membership",()=>{
  const make=(roles:string[])=>({mixCorrectionAssetId:"c",stems:roles.map(stemType=>({id:stemType,stemType})),playback:{kind:"stems",assetIds:[...roles,"c"]}});
  for(const roles of [["vocals","drums","bass","other"],["vocals","drums","bass","other","guitar","piano"]]){
    const track=make(roles),[bank]=nativeCorrectionBankFor(track);
    assert.deepEqual(bank?.nativeIds,[...roles].sort());
    assert.deepEqual(nativeCorrectionBankFor({...track,playback:{kind:"stems",assetIds:[...roles.slice(1),"c","foreign"]}})[0]?.nativeIds,[]);
    assert.deepEqual(nativeCorrectionBankFor({...track,playback:{kind:"source",assetIds:["c"]}})[0]?.nativeIds,[]);
    assert.deepEqual(nativeCorrectionBankMap([bank!,{correctionId:"c",nativeIds:["unknown"]},bank!]).get("c"),[]);
    assert.deepEqual(nativeCorrectionBankMap([bank!,bank!]).get("c"),[...roles].sort());
  }
  assert.deepEqual(nativeCorrectionBankFor(make(["vocals","drums","bass","bass"]))[0]?.nativeIds,[]);
  const router=new NativeBankCorrectionRouter(),six=["v","d","b","o","g","p"],nodes=six.map(()=>({})),gates=six.map(()=>param());
  six.forEach((id,i)=>router.registerNative(id,nodes[i]!,0));router.registerCorrection("deep",six,gates,0);
  assert.ok(gates.every(p=>p.at(1)===1));router.rampNative("g",nodes[4]!,0,2,2.04,1);
  close(gates[4]!.at(2.04),0);assert.ok(gates.filter((_,i)=>i!==4).every(p=>p.at(3)===1));
});
