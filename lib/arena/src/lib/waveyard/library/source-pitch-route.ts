/** Source-local pitch route, so an already fitted donor bypasses the original's
 * deck pitch node. Original and donor meet only at the shared channel fader. */
export type OriginalPitchRoute = {
  source:AudioNode;
  dry:GainNode;
  wet:GainNode;
  originalInput:GainNode;
  mixGain:GainNode;
};
export function connectOriginalPitchRoute(r:OriginalPitchRoute){
  r.source.connect(r.dry);
  r.dry.connect(r.originalInput);
  r.wet.connect(r.originalInput);
  r.originalInput.connect(r.mixGain);
}
export function attachOriginalPitchProcessor(r:OriginalPitchRoute,node:AudioNode){
  r.source.connect(node);
  node.connect(r.wet);
}
export function detachOriginalPitchProcessor(r:OriginalPitchRoute,node:AudioNode){
  r.source.disconnect(node);
  node.disconnect(r.wet);
}
