import { OutputPeakLimiter } from "./output-peak-limiter";
import {sessionPeakStereoMatrix} from "./studio/session-peak-stereo-pan";

const readiness = new WeakMap<AudioContext, Promise<void>>();

export function ensureArrangementPeakWorklet(context: AudioContext, url: string): Promise<void> {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined" || typeof context.createChannelSplitter !== "function" || typeof context.createChannelMerger !== "function") {
    return Promise.reject(new Error("Protected Studio playback requires AudioWorklet and stereo panning. Use a current browser and retry."));
  }
  const existing = readiness.get(context);
  if (existing) return existing;
  const loading = context.audioWorklet.addModule(url).catch(() => {
    if (readiness.get(context) === loading) readiness.delete(context);
    throw new Error("Protected Studio output could not be loaded. Playback was not started. Retry Preview arrangement.");
  });
  readiness.set(context, loading);
  return loading;
}

export function createArrangementPeakOutput(context: AudioContext, input: GainNode, failed: () => void) {
  input.channelCount = 2;
  input.channelCountMode = "explicit";
  const output = new AudioWorkletNode(context, "waveyard-output-peak", {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
  });
  output.onprocessorerror = failed;
  try {
    input.connect(output);
    output.connect(context.destination);
  } catch (error) {
    input.disconnect();
    output.disconnect();
    throw error;
  }
  return output;
}

export function arrangementPeakDelayMs(sampleRate: number): number {
  return new OutputPeakLimiter(sampleRate).delayFrames * 1000 / sampleRate;
}

/** Initialize static gains before any graph edge exists. An explicit value
 * at audio time zero avoids implementation-dependent parameter dezippering at
 * the first nonzero source sample. Constructor supports exact initial value;
 * older WebAudio contexts can express the same constant AudioParam timeline. */
export function createArrangementStaticGain(context:AudioContext,value:number,channels:1|2):GainNode {
  if(!Number.isFinite(value)||value<0)throw new Error("Invalid protected Studio static gain.");
  let gain:GainNode|null=null;
  if(typeof GainNode!=="undefined"){
    try{gain=new GainNode(context,{gain:value,channelCount:channels,channelCountMode:"explicit",channelInterpretation:"discrete"});}
    catch{/* Older engines may only expose the factory constructor. */}
  }
  if(!gain){
    gain=context.createGain();
    gain.gain.value=value;
    gain.channelCount=channels;
    gain.channelCountMode="explicit";
    gain.channelInterpretation="discrete";
  }
  gain.gain.setValueAtTime(value,0);
  return gain;
}

/** Explicit static stereo channel matrix. No StereoPanner parameter is
 * ramped from an initial center position; the law is exact from sample one.
 * The caller owns and disconnects the returned nodes with the scheduled clip. */
export function connectArrangementStaticStereoPan(context:AudioContext,input:AudioNode,destination:AudioNode,pan:number):AudioNode[] {
  const matrix=sessionPeakStereoMatrix(pan);
  if(pan===0){input.connect(destination);return [];}
  const nodes:AudioNode[]=[];
  try {
    const splitter=context.createChannelSplitter(2),merger=context.createChannelMerger(2);
    nodes.push(splitter,merger);
    for(let out=0;out<2;out++)for(let source=0;source<2;source++){
      const coefficient=matrix[out]![source]!;
      if(coefficient===0)continue;
      if(coefficient===1)splitter.connect(merger,source,out);
      else{
        const cross=createArrangementStaticGain(context,coefficient,1);
        nodes.push(cross);
        splitter.connect(cross,source,0);
        cross.connect(merger,0,out);
      }
    }
    // All coefficients have been set before input is connected.
    merger.connect(destination);
    input.connect(splitter);
    return nodes;
  }catch(error){
    for(const node of nodes){try{node.disconnect();}catch{/* already disconnected */}}
    throw error;
  }
}

/** The programme cursor is delayed by the actual linked-peak processor. */
export function arrangementAudiblePositionMs(originMs: number, elapsedMs: number, delayMs: number, endMs = Infinity) {
  return Math.min(endMs, originMs + Math.max(0, elapsedMs - delayMs));
}
