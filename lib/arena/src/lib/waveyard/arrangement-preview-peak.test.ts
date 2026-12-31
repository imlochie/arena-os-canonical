import assert from "node:assert/strict";
import {test} from "node:test";
import {arrangementAudiblePositionMs,arrangementPeakDelayMs,createArrangementPeakOutput,ensureArrangementPeakWorklet,createArrangementStaticGain,connectArrangementStaticStereoPan} from "./arrangement-preview-peak";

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
    const context={destination:new Node(),createChannelSplitter(){},createChannelMerger(){},audioWorklet:{async addModule(){loads++; if(reject)throw Error("load");}}} as unknown as AudioContext;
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


test("marked static stereo matrix initializes every gain before connecting, with exact center and hard pans",()=>{
  const prior=globalThis.GainNode;
  const calls:Array<{from:string;to:string;output:number;input:number}>=[];
  let index=0;
  class Node {
    name:string;
    constructor(kind="node"){this.name=kind+index++;}
    connect(to:Node,output=0,input=0){calls.push({from:this.name,to:to.name,output,input});}
    disconnect(){}
  }
  class Gain extends Node {
    channelCount=0;channelCountMode="max";channelInterpretation="speakers";
    gain={value:1,setValueAtTime:(v:number,at:number)=>{assert.equal(at,0);this.gain.value=v;this.initialized=true;}};
    initialized=false;
    constructor(_ctx?:unknown,opts?:GainNodeOptions){super("gain");if(opts){this.channelCount=opts.channelCount!;this.gain.value=opts.gain!;}}
    connect(to:Node,output=0,input=0){assert.ok(this.initialized,"gain initialized before connection");super.connect(to,output,input);}
  }
  globalThis.GainNode=Gain as unknown as typeof GainNode;
  try{
    const context={createGain:()=>new Gain(),createChannelSplitter:()=>new Node("split"),createChannelMerger:()=>new Node("merge")} as unknown as AudioContext;
    const dest=new Node("dest"),input=createArrangementStaticGain(context,.45,2) as unknown as Gain;
    assert.equal(input.gain.value,.45);assert.equal(input.channelCount,2);
    assert.deepEqual(connectArrangementStaticStereoPan(context,input as unknown as AudioNode,dest as unknown as AudioNode,0),[]);
    assert.equal(calls.at(-1)?.to,dest.name);
    for(const pan of [-1,-.4,.4,1]){
      calls.length=0;
      const nodes=connectArrangementStaticStereoPan(context,input as unknown as AudioNode,dest as unknown as AudioNode,pan) as unknown as Node[];
      const [split,merge]=nodes;assert.equal(calls.at(-1)?.from,input.name);assert.equal(calls.at(-1)?.to,split!.name);
      if(Math.abs(pan)===1){
        assert.equal(nodes.length,2);
        const out=pan===-1?0:1;
        assert.deepEqual(calls.filter(c=>c.from===split!.name).map(c=>[c.output,c.input]),[[0,out],[1,out]]);
      }else{
        const gains=nodes.slice(2) as Gain[];
        assert.equal(gains.length,2);
        assert.ok(gains.every(g=>g.initialized&&g.channelCount===1));
        const values=gains.map(g=>g.gain.value).sort((a,b)=>a-b),angle=(pan<0?pan+1:pan)*Math.PI/2;
        assert.deepEqual(values,[Math.cos(angle),Math.sin(angle)].sort((a,b)=>a-b));
      }
      assert.ok(calls.some(c=>c.from===merge!.name&&c.to===dest.name));
    }
  }finally{globalThis.GainNode=prior;}
});
