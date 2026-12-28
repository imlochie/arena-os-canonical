// Generated nonmusical, speech-like diagnostic signal. No recording or melody.
export function makeVocalIntensityDiagnostic(seed:number,S:number){const SR=44100;const out=new Float32Array(S*2);let rng=seed;const noise=()=>((rng=Math.imul(rng,1664525)+1013904223|0)>>>0)/2**31-1;let f=120;
 for(let start=2500,n=0;start<S-SR/2;start+=Math.floor(SR*(.23+((n++*19)%11)*.045))){
  const len=Math.floor(SR*(.13+(n%7)*.018)),initial=105+(n*33+seed*13)%180;let phase=0;
  for(let i=0;i<len&&start+i<S;i++){const t=i/SR;f=initial*(1+.08*Math.sin(t*23+n));phase+=2*Math.PI*f/SR;
   const articulation=Math.min(1,t/(.013+(n%4)*.004),(len-i)/(SR*.025)),bright=Math.max(0,1-t/.038);
   const x=articulation*(.09*Math.sin(phase)+.035*Math.sin(2*phase)+.02*Math.sin(3*phase)+.055*bright*noise());
   out[(start+i)*2]=x;out[(start+i)*2+1]=x*(.78+.1*Math.sin(t*12));}
 }
 return out;
}
