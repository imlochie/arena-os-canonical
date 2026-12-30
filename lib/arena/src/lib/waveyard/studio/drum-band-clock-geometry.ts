import type {measureDrumBandClock} from "./drum-band-clock-evidence";
export type DrumBandClockReports=ReturnType<typeof measureDrumBandClock>;
/** Supplemental guard for fresh fits only. An aggregate attack improvement
 * cannot authorize a missing previously audible high/quiet hit or a
 * degraded dense run. A truly empty band/channel is not evidence. */
export function drumBandClockPreserved(reports:DrumBandClockReports):boolean{
 if(!reports||reports.length!==2||reports.some(x=>!x))return false;
 let witnessed=0;
 for(const report of reports){
  for(const band of report!.bandRows)for(const row of band.quarters){
   if(!row.source)continue;
   if(row.beforeMatched)witnessed+=row.beforeMatched;
   if(row.lostPreviouslyMatched||row.afterMatched<row.beforeMatched)return false;
   if(row.beforeMatched>=3){
    if(row.beforeTimingP90Ms===null||row.afterTimingP90Ms===null||row.afterTimingP90Ms>row.beforeTimingP90Ms+10||
       row.beforeTextureP10===null||row.afterTextureP10===null||row.afterTextureP10<row.beforeTextureP10-.04||
       row.beforeBandLevelErrorP90Db===null||row.afterBandLevelErrorP90Db===null||row.afterBandLevelErrorP90Db>row.beforeBandLevelErrorP90Db+1.5)return false;
   }
  }
  for(const run of report!.rapidRows){
   if(run.lostPreviouslyMatched||run.afterMatched<run.beforeMatched||
    run.beforeGapP90Ms!==null&&(run.afterGapP90Ms===null||run.afterGapP90Ms>run.beforeGapP90Ms+10))return false;
  }
 }
 return witnessed>=24;
}
