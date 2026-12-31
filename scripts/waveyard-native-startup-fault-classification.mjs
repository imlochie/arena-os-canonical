export function classifyNativeStartupFault({reportedImpossibleCount,badRows,firstPauseAt}){
 if(!Number.isFinite(firstPauseAt))return null;
 if(reportedImpossibleCount>0)return "impossible-source-origin";
 const beforePause=(Array.isArray(badRows)?badRows:[]).filter(row=>Number.isFinite(row?.at)&&row.at<=firstPauseAt);
 if(beforePause.length<2||beforePause.at(-1).at-beforePause[0].at<20)return null;
 return "measured-cross-lane-clock-split";
}
