import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
import type {SelectedVocalOutroWitness} from "./native-selected-vocal-outro";
import {validateSelectedVocalQuietArrangement} from "./native-selected-vocal-quiet-arrangement-geometry";
export function validateSelectedVocalOutro(plan:NativeRoleClockPlan,q:QuietArrangementWitness,w:SelectedVocalOutroWitness):boolean{
 if(!validateSelectedVocalQuietArrangement(plan,q)||!w||w.status!=="word-release-audition-unverified"||
 w.cutFrame!==(q.durationFrames+q.trimFrames)%q.cycleFrames||
 !Number.isSafeInteger(w.extensionFrames)||w.extensionFrames<Math.round(.15*44100)||w.extensionFrames>3*44100||
 w.cutFrame+w.extensionFrames+1323>=q.compactSpans[0]!.from||
 w.echoFrames!==Math.round(44100*60/plan.masterBpm)*4||w.previewFrames!==q.durationFrames+w.extensionFrames+w.echoFrames||
 ![w.sourceRmsDb,w.preparedRmsDb,w.beforeCut?.rmsDb,w.beforeCut?.peakDb,w.afterCut?.rmsDb,w.afterCut?.peakDb].every(x=>Number.isFinite(x))||
 w.beforeCut.rmsDb< -28||w.beforeCut.peakDb< -18||w.afterCut.rmsDb< -28||w.afterCut.peakDb< -18)return false;
 return true;
}
