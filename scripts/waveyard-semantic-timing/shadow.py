"""Source-only numeric semantic hypotheses, no waveform output or checkpoint deserialization."""
import argparse,hashlib,json,math,os,pathlib,re,struct,time
import numpy as np
SHA="8e31b2fe0a60751d2644e2f12c75ba6c1b72a6d4beba2fe9f65734b00e5491bc"
UPSTREAM="6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b"
RATE=22050;HOP=441
def peak_rss_kib():
 # Optional process telemetry is not timing evidence. Windows has no resource module.
 if os.name=="nt":return None
 import resource
 return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
def chk(x,s):
 if not x:raise ValueError(s)
def sha(b):return hashlib.sha256(b).hexdigest()
def file_sha(p):
 h=hashlib.sha256()
 with p.open("rb") as f:
  for b in iter(lambda:f.read(1048576),b""):h.update(b)
 return h.hexdigest()
def generated():
 rng=np.random.default_rng(1729);pcm=np.zeros(RATE*90,dtype="<f4");events=[];bars=[];t=RATE*3
 for bar in range(34):
  meter=4 if bar<10 or bar>=22 else 3
  step=round(RATE*(.5 if bar<10 else .45 if bar<22 else .56+.002*(bar-22)))
  for beat in range(meter):
   if t>=pcm.size-RATE:break
   pcm[t:t+1200]+=(.18 if beat==0 else .08)*(rng.standard_normal(1200)*np.exp(-np.arange(1200)/180)).astype(np.float32)
   events.append(t)
   if beat==0:bars.append(t)
   q=t+step//2;pcm[q:q+500]+=(.025*rng.standard_normal(500)*np.exp(-np.arange(500)/90)).astype(np.float32)
   t+=step
 return pcm,{"kind":"generated_nonmusical_clicks","beat_samples":events,"downbeat_samples":bars}
def peaks(a):
 chosen=[]
 for i,x in enumerate(a):
  if x>0 and x==np.max(a[max(0,i-3):i+4]):
   if chosen and i==chosen[-1]+1:
    if x>a[chosen[-1]]:chosen[-1]=i
   else:chosen.append(i)
 return [{"frame":i,"source_sample":i*HOP,"logit":float(a[i])} for i in chosen]
def load_numeric(p):
 chk(file_sha(p)==SHA and 8405448<p.stat().st_size<9000000,"pinned numeric model")
 with p.open("rb") as f:
  n=struct.unpack("<Q",f.read(8))[0];chk(0<n<=128000,"header")
  def unique(pairs):
   d={}
   for k,v in pairs:chk(k not in d,"duplicate key");d[k]=v
   return d
  h=json.loads(f.read(n),object_pairs_hook=unique);data=f.read(8405449)
 chk(h.pop("__metadata__")=={"upstream_checkpoint_sha256":UPSTREAM,"conversion":"pure-protocol2-symbolic-v1"} and len(h)==166 and len(data)==8405448,"metadata")
 w={"F32":4,"I64":8};types={"F32":"<f4","I64":"<i8"};at=0;out={}
 for k,v in h.items():
  chk(re.fullmatch(r"[A-Za-z0-9_.]+",k) and type(v) is dict and set(v)=={"dtype","shape","data_offsets"},"tensor metadata")
  dt,z,ofs=v["dtype"],v["shape"],v["data_offsets"]
  chk(dt in w and type(z) is list and len(z)<=8 and all(type(i)is int and 0<i<=8405448 for i in z),"tensor shape")
  count=math.prod(z)*w[dt];chk(ofs==[at,at+count] and at+count<=len(data),"tensor extent")
  x=np.frombuffer(data[at:at+count],dtype=types[dt]).copy().reshape(z);chk(np.isfinite(x).all(),"nonfinite tensor");out[k]=x;at+=count
 chk(at==len(data),"payload");return out
def main():
 p=argparse.ArgumentParser();p.add_argument("--numeric",type=pathlib.Path,required=True);p.add_argument("--output",type=pathlib.Path,required=True)
 s=p.add_mutually_exclusive_group(required=True);s.add_argument("--generated",action="store_true");s.add_argument("--pcm",type=pathlib.Path)
 p.add_argument("--pcm-sha");p.add_argument("--source",type=pathlib.Path);p.add_argument("--source-sha")
 a=p.parse_args();chk(not a.output.exists(),"overwrite");arr=load_numeric(a.numeric)
 if a.generated:signal,truth=generated();source={"kind":"generated-nonmusical"}
 else:
  chk(a.source and a.source_sha and a.pcm_sha and file_sha(a.source)==a.source_sha and file_sha(a.pcm)==a.pcm_sha,"source identity")
  n=a.pcm.stat().st_size;chk(n%4==0 and 4*RATE<=n<=4*RATE*900,"PCM bound")
  signal=np.fromfile(a.pcm,dtype="<f4");truth=None;source={"kind":"authorized-local-exact","source_sha256":a.source_sha}
 chk(np.isfinite(signal).all(),"nonfinite PCM")
 os.environ["CUDA_VISIBLE_DEVICES"]=""
 import torch,importlib.metadata as md
 chk(torch.__version__=="2.11.0+cpu" and md.version("torchaudio")=="2.11.0+cpu" and md.version("beat-this")=="1.1.0" and torch.version.cuda is None,"exact runtime")
 torch.set_num_threads(2);torch.set_num_interop_threads(1)
 def forbidden(*a,**kw):raise RuntimeError("checkpoint deserialization/network forbidden")
 torch.load=forbidden;torch.hub.load_state_dict_from_url=forbidden
 from beat_this.model.beat_tracker import BeatThis
 from beat_this.preprocessing import LogMelSpect
 from beat_this.inference import split_predict_aggregate
 from beat_this.model.postprocessor import Postprocessor
 t=time.monotonic()
 model=BeatThis(spect_dim=128,transformer_dim=128,ff_mult=4,n_layers=6,head_dim=32,stem_dim=32,dropout={"frontend":.1,"transformer":.2},sum_head=True,partial_transformers=True).to("cpu").eval()
 expected=model.state_dict();chk(set(expected)==set(arr),"keys")
 state={k:torch.from_numpy(v) for k,v in arr.items()};aliases={}
 for k,v in expected.items():
  chk(state[k].dtype==v.dtype and state[k].shape==v.shape,"dtype/shape")
  ident=(v.untyped_storage().data_ptr(),v.storage_offset(),tuple(v.shape),tuple(v.stride()),v.dtype)
  chk(ident not in aliases or torch.equal(state[k],state[aliases[ident]]),"alias mismatch");aliases[ident]=k
 r=model.load_state_dict(state,strict=True);chk(not r.missing_keys and not r.unexpected_keys,"state strict")
 for k,v in model.state_dict().items():chk(torch.equal(v,state[k]),"loaded tensor mismatch")
 loaded=time.monotonic()
 with torch.inference_mode():
  spec=LogMelSpect(device="cpu")(torch.tensor(signal,dtype=torch.float32,device="cpu"))
  r=split_predict_aggregate(spect=spec,chunk_size=1500,overlap_mode="keep_first",border_size=6,model=model)
  b,d=[r[k].detach().cpu().numpy().astype("<f4") for k in ("beat","downbeat")]
 chk(b.ndim==1 and d.shape==b.shape and np.isfinite(b).all() and np.isfinite(d).all() and abs(len(b)-(len(signal)//HOP+1))<=1,"logit geometry")
 bp=[x for x in peaks(b) if x["source_sample"]<len(signal)];dp=[x for x in peaks(d) if x["source_sample"]<len(signal)]
 links=[]
 for x in dp:
  near=[y for y in bp if abs(y["source_sample"]-x["source_sample"])<=2*HOP]
  if len(near)==1 and sum(abs(y["source_sample"]-near[0]["source_sample"])<=2*HOP for y in dp)==1:
   links.append({"raw_downbeat_frame":x["frame"],"beat_frame":near[0]["frame"],"difference_samples":x["source_sample"]-near[0]["source_sample"]})
 with torch.inference_mode():ub,ud=Postprocessor(type="minimal",fps=50)(torch.from_numpy(b),torch.from_numpy(d))
 output={"version":"research-beatthis-raw-logit-v1","source_identity":source,"pcm_sha256":sha(signal.tobytes()),"pcm_rate":RATE,"pcm_samples":len(signal),"hop":HOP,
 "model":"small0","upstream_checkpoint_sha256":UPSTREAM,"converted_numeric_sha256":SHA,"deps":{k:md.version(k) for k in ("beat-this","torch","torchaudio","numpy","soxr","einops","rotary-embedding-torch")},
 "beat_logits":b.tolist(),"downbeat_logits":d.tolist(),"raw_beat_peaks":bp,"raw_downbeat_peaks":dp,"bounded_unique_raw_links":links,"official_decoder_seconds":{"beats":np.asarray(ub).tolist(),"downbeats":np.asarray(ud).tolist()},"truth":truth,"elapsed_seconds":time.monotonic()-t,"model_load_seconds":loaded-t,"peak_rss_kib":peak_rss_kib(),"authority":"source model hypothesis only; no verified musical beat or bar"}
 with a.output.open("x") as f:json.dump(output,f,allow_nan=False,separators=(",",":"))
if __name__=="__main__":main()
