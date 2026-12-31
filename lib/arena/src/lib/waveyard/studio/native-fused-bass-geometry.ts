/** Browser-safe admission predicates shared by actual audio measurements
 * and persisted preparation receipt validation; no estimator or worker imports. */
import type {pairedAttackQuarters,measureFusedBassLevels,measuredFusedBassPitch} from "./native-fused-bass-evidence";

export function pairedAttackQuartersAccepted(q:ReturnType<typeof pairedAttackQuarters>){
 return !!q&&q.length===4&&q.every(r=>r.matched>=8&&r.coverage>=.65&&r.medianRelativeMs!==null&&r.medianRelativeMs<=15&&r.p90RelativeMs!==null&&r.p90RelativeMs<=30&&r.p90BassMs!==null&&r.p90BassMs<=30&&r.p90DrumsMs!==null&&r.p90DrumsMs<=30);
}

export function fusedBassLevelsAccepted(rows:ReturnType<typeof measureFusedBassLevels>){
 return !!rows&&rows.length===4&&rows.every(q=>q.active>=20&&q.activeMedianDb!==null&&Math.abs(q.activeMedianDb)<=.5&&q.activeP90AbsDb!==null&&q.activeP90AbsDb<=1.25&&
   (q.quiet===0||q.quietSourceP90Db!==null&&q.quietPreparedP90Db!==null&&q.quietPreparedP90Db<=-45&&
     (q.quiet<3||q.quietSourceP90Db<-75||q.quietPreparedP90Db-q.quietSourceP90Db<=3)));
}

export function fusedBassPitchAccepted(q:ReturnType<typeof measuredFusedBassPitch>){
 return q.length===4&&q.every(r=>r.expectedMs>=3000&&r.coverage>=.8&&r.coverage<=1.001&&r.exact>=.9);
}
