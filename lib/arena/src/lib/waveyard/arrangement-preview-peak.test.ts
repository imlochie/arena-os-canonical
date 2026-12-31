import assert from "node:assert/strict";
import {test} from "node:test";
import {arrangementAudiblePositionMs,arrangementPeakDelayMs,createArrangementPeakOutput,ensureArrangementPeakWorklet} from "./arrangement-preview-peak";

test("marked arrangement reaches its endpoint only after the shared limiter delay at the actual context rate",()=>{
  for(const rate of [44100,48000,96000]){
    const delay=arrangementPeakDelayMs(rate);
    assert.equal(delay,(Math.ceil(rate*.005)+12)*1000/rate);
    assert.equal(arrangementAudiblePositionMs(120,delay/2,delay,300),120);
    assert.ok(Math.abs(arrangementAudiblePositionMs(120,180,delay,300)-(300-delay))<1e-9);
    assert.equal(arrangementAudiblePositionMs(120,180+delay+.001,delay,300),300);
    assert.equal(arrangementAudiblePositionMs(120,900,delay,300),300);
  }
  assert.equal(arrangementAudiblePositionMs(120,250,0),370,"legacy clock uncapped");
});

test("protected graph module loads once per context, retries failure, and each schedule creates a new stereo limiter",async()=>{
  const original=globalThis.AudioWorkletNode;
  class Node {
    connections: unknown[]=[];
    channelCount=0;
    channelCountMode="max";
    onprocessorerror?:()=>void;
    constructor(..._args:unknown[]){}
    connect(target:unknown){this.connections.push(target);}
    disconnect(){this.connections=[];}
  }
  globalThis.AudioWorkletNode=Node as unknown as typeof AudioWorkletNode;
  try{
    let loads=0, reject=true;
    const context={destination:new Node(),createStereoPanner(){},audioWorklet:{async addModule(){loads++; if(reject)throw Error("load");}}} as unknown as AudioContext;
    const a=ensureArrangementPeakWorklet(context,"url"),b=ensureArrangementPeakWorklet(context,"url");
    assert.equal(a,b);
    await assert.rejects(a,/Playback was not started/);
    reject=false;
    await ensureArrangementPeakWorklet(context,"url");
    await ensureArrangementPeakWorklet(context,"url");
    assert.equal(loads,2);
    const input=new Node(),nextInput=new Node();
    let failures=0;
    const first=createArrangementPeakOutput(context,input as unknown as GainNode,()=>failures++) as unknown as Node;
    const next=createArrangementPeakOutput(context,nextInput as unknown as GainNode,()=>failures++) as unknown as Node;
    assert.notEqual(first,next);
    assert.equal(input.channelCount,2);
    assert.equal(input.channelCountMode,"explicit");
    assert.deepEqual(input.connections,[first],"never connect marked master directly");
    assert.deepEqual(first.connections,[context.destination]);
    assert.deepEqual(nextInput.connections,[next]);
    first.onprocessorerror?.();
    assert.equal(failures,1);
    await assert.rejects(ensureArrangementPeakWorklet({} as AudioContext,"url"),/requires AudioWorklet/);
  }finally{globalThis.AudioWorkletNode=original;}
});
