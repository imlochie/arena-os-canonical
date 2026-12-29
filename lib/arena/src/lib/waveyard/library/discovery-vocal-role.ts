import {boundNativeVocalRoleCoverage,type NativeVocalRoleCoverage} from "../studio/native-vocal-role-coverage";
export type DiscoveryVocalRoleEvidence={stemAssetId:string;sourceChecksumSha256:string;stemChecksumSha256:string;status:"sparse"|"mixed"|"substantial";fraction:number};
/** Derive discovery evidence from a completed, exact selected bank's worker
 * metadata. A prior or recursive bank, noncanonical geometry, changed
 * source/stem checksum, or incomplete measurement never becomes a rank. */
export function discoveryVocalRoleFromMetadata(input:{metadata:string;sourceId:string;sourceChecksumSha256:string|null;stemAssetId:string;stemChecksumSha256:string;fileSizeBytes:number;durationSeconds:number;sampleRate:number;channels:number;format:string;codec:string}):DiscoveryVocalRoleEvidence|null{
 const {metadata,sourceId,sourceChecksumSha256,stemAssetId,stemChecksumSha256,fileSizeBytes,durationSeconds,sampleRate,channels,format,codec}=input;
 if(!stemAssetId||!sourceChecksumSha256||sampleRate!==44100||channels!==2||format!=="wav"||codec!=="pcm_s16le"||!Number.isSafeInteger(fileSizeBytes)||fileSizeBytes<=44||(fileSizeBytes-44)%4!==0)return null;
 const frames=(fileSizeBytes-44)/4;if(Math.round(frames/44100)!==durationSeconds)return null;
 let evidence:NativeVocalRoleCoverage|undefined;try{const job=JSON.parse(metadata);if(job.sourceChecksumSha256!==sourceChecksumSha256||job.model!=="stems_4"||job.engine!=="mdx")return null;evidence=job.vocalRoleCoverage;}catch{return null;}
 const measured=boundNativeVocalRoleCoverage(evidence,{role:"vocals",sourceId,sourceChecksumSha256,stemChecksumSha256,preparedSourceFrames:frames});
 return measured?{stemAssetId,sourceChecksumSha256,stemChecksumSha256,status:measured.status,fraction:measured.fraction}:null;
}
/** Use only evidence for the already selected audible bank. No trusted
 * source or stem identity is a deliberate unknown, not a sparse vocal. */
export function boundDiscoveryVocalRole(e:DiscoveryVocalRoleEvidence|null|undefined,selectedStemId:string|null|undefined){
 if(!e||!selectedStemId||e.stemAssetId!==selectedStemId||!(/^[a-f0-9]{64}$/.test(e.sourceChecksumSha256)&&/^[a-f0-9]{64}$/.test(e.stemChecksumSha256))||e.sourceChecksumSha256===e.stemChecksumSha256||!Number.isFinite(e.fraction)||e.fraction<0||e.fraction>1||!["sparse","mixed","substantial"].includes(e.status)||e.status==="sparse"&&e.fraction>.12||e.status==="substantial"&&e.fraction<.5)return null;
 return e;
}
