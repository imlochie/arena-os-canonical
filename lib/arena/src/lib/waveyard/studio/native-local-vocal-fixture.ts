// Nonmusical generated clock and voice-like diagnostic, no song material.
export function makeLocalVocalDiagnostic(shiftMs=50,n=44100*60){
 const SR=44100,vocal=new Float32Array(n*2),donorDrum=new Float32Array(n*2),leadDrum=new Float32Array(n*2);
 const donorGrid:number[]=[],leadGrid:number[]=[];
 for(let t=500,i=0;t<n/44.1-500;t+=500,i++){
  const lead=t+(t>=14000&&t<=38000?shiftMs:0);
  donorGrid.push(t);leadGrid.push(lead);
  for(const [pcm,start] of [[donorDrum,t],[leadDrum,lead]] as const){
   const a=Math.round(start*44.1);
   for(let k=0;k<Math.round(.065*SR)&&a+k<n;k++){const u=k/SR,x=.23*Math.exp(-u*56)*Math.sin(2*Math.PI*111*u)+.085*Math.exp(-u*81)*Math.sin(2*Math.PI*1197*u);pcm[(a+k)*2]=pcm[(a+k)*2+1]=x;}
  }
  if(t>12500&&t<15000||t>36500&&t<39000)continue;
  const start=Math.round((t+105+(i%3)*13)*44.1),len=Math.round(.28*SR);
  for(let k=0;k<len&&start+k<n;k++){
   const u=k/SR,env=Math.min(1,u/.013,(len-k)/(SR*.027));
   const x=.12*env*(Math.sin(2*Math.PI*191*u)+.25*Math.sin(2*Math.PI*401*u))*(.8+.12*Math.sin(u*29+i*.37));
   vocal[(start+k)*2]=x;vocal[(start+k)*2+1]=x*.78;
  }
 }
 return {vocal,donorDrum,leadDrum,donorGrid,leadGrid};
}
