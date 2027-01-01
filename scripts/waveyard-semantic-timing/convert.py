"""Pinned official small0 checkpoint -> numeric safetensors, no pickle deserializer."""
import argparse, hashlib, json, math, pickletools, re, struct, stat, zipfile
from pathlib import Path, PurePosixPath
from dataclasses import dataclass
SHA="6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b"
EXPECTED="8e31b2fe0a60751d2644e2f12c75ba6c1b72a6d4beba2fe9f65734b00e5491bc"
CFG={"spect_dim":128,"transformer_dim":128,"ff_mult":4,"n_layers":6,"head_dim":32,"stem_dim":32,"dropout":{"frontend":.1,"transformer":.2},"sum_head":True,"partial_transformers":True}
MAX=24_000_000
@dataclass(frozen=True)
class G: name:str
@dataclass(frozen=True)
class S: key:str; dtype:str; count:int
@dataclass(frozen=True)
class T: store:S; offset:int; shape:tuple; stride:tuple
class Ordered(dict): pass
MARK=object()
TYPES={"torch FloatStorage":("F32",4),"torch LongStorage":("I64",8)}
GS=set(TYPES)|{"collections OrderedDict","torch._utils _rebuild_tensor_v2"}
W={"F32":4,"I64":8}
def chk(x,s):
 if not x: raise ValueError(s)
def sha(b):return hashlib.sha256(b).hexdigest()
def it(x):return type(x) is int
def dct(x):return type(x) in (dict,Ordered)
def shape(x):chk(type(x) is tuple and len(x)<=8 and all(it(n) and 0<=n<=MAX for n in x),"invalid shape/stride");return x
def parse(b):
 st=[];memo={};stores={}
 def pop():chk(st,"underflow");return st.pop()
 def top():chk(st,"no top");return st[-1]
 def mark():
  for i in range(len(st)-1,-1,-1):
   if st[i] is MARK:r=st[i+1:];del st[i:];return r
  raise ValueError("mark absent")
 def put(a,k,v):chk(dct(a) and type(k) in (str,int) and k not in a and len(a)<25000,"dict mutation");a[k]=v
 def persist(a):
  chk(type(a) is tuple and len(a)==5 and a[0]=="storage" and type(a[1]) is G,"storage ID")
  _,ty,k,loc,n=a
  chk(ty.name in TYPES and type(k) is str and re.fullmatch(r"0|[1-9][0-9]{0,5}",k) and type(loc) is str and re.fullmatch(r"cpu|cuda:[0-9]{1,2}",loc) and it(n) and 0<=n<=MAX//TYPES[ty.name][1],"storage geometry")
  v=S(k,TYPES[ty.name][0],n);chk(k not in stores or stores[k]==v,"storage conflict");stores[k]=v;return v
 def reduce(g,a):
  chk(type(g) is G and type(a) is tuple,"reduce type")
  if g.name=="collections OrderedDict":chk(a==(),"OrderedDict args");return Ordered()
  chk(g.name=="torch._utils _rebuild_tensor_v2" and len(a)==6 and a[4] is False and dct(a[5]) and not a[5],"tensor factory")
  s,o,z,t=a[:4];chk(type(s) is S and it(o) and o>=0,"tensor storage");z=shape(z);t=shape(t)
  chk(len(z)==len(t) and all(n>0 for n in z),"dense shape")
  e=1
  for n,k in zip(reversed(z),reversed(t)):
   chk(n<=1 or k==e,"noncontiguous");e*=n
  chk(e<=MAX and o+e<=s.count,"tensor extents");return T(s,o,z,t)
 for i,(op,a,pos) in enumerate(pickletools.genops(b)):
  n=op.name;chk(i<150000 and len(st)<25000 and len(memo)<25000,"limits")
  if n=="PROTO":chk(i==0 and a==2,"protocol")
  elif n=="MARK":st.append(MARK)
  elif n=="EMPTY_DICT":st.append({})
  elif n=="EMPTY_TUPLE":st.append(())
  elif n in ("BININT","BININT1","BININT2"):chk(it(a) and abs(a)<=10**12,"integer");st.append(a)
  elif n=="BINFLOAT":chk(math.isfinite(a),"float");st.append(a)
  elif n=="BINUNICODE":chk(type(a) is str and len(a)<=65536,"string");st.append(a)
  elif n=="NEWFALSE":st.append(False)
  elif n=="NEWTRUE":st.append(True)
  elif n=="NONE":st.append(None)
  elif n=="GLOBAL":chk(a in GS,"unsupported GLOBAL");st.append(G(a))
  elif n in ("BINPUT","LONG_BINPUT"):chk(it(a) and 0<=a<25000 and a not in memo,"memo");memo[a]=top()
  elif n in ("BINGET","LONG_BINGET"):chk(a in memo,"missing memo");st.append(memo[a])
  elif n=="TUPLE":st.append(tuple(mark()))
  elif n in ("TUPLE1","TUPLE2","TUPLE3"):
   q=int(n[-1]);chk(len(st)>=q,"tuple");v=tuple(st[-q:]);del st[-q:];st.append(v)
  elif n=="BINPERSID":st.append(persist(pop()))
  elif n=="REDUCE":v=pop();g=pop();st.append(reduce(g,v))
  elif n=="SETITEMS":
   v=mark();chk(len(v)%2==0,"dict pairs")
   for j in range(0,len(v),2):put(top(),v[j],v[j+1])
  elif n=="STOP":chk(pos==len(b)-1 and len(st)==1 and type(st[0]) is dict,"final object");return st[0],stores
  else:raise ValueError("unsupported opcode "+n)
 raise ValueError("missing stop")
def convert(path,out):
 chk(path.is_file() and path.stat().st_size==8451101 and sha(path.read_bytes())==SHA,"official file identity")
 with zipfile.ZipFile(path) as z:
  rows=z.infolist();chk(len(rows)<2000 and sum(e.file_size for e in rows)<=MAX,"archive bound")
  names=set();roots=set()
  for e in rows:
   n=PurePosixPath(e.filename)
   chk(not n.is_absolute() and ".." not in n.parts and e.filename not in names and "\\" not in e.filename and not stat.S_ISLNK(e.external_attr>>16) and not e.flag_bits&1 and len(n.parts)>=2,"unsafe member")
   names.add(e.filename);roots.add(n.parts[0])
  chk(len(roots)==1 and z.testzip() is None,"archive integrity")
  prefix=roots.pop()+"/";p=prefix+"data.pkl";chk(p in names and 0<z.getinfo(p).file_size<=1000000,"pickle bound")
  root,stores=parse(z.read(p));hp=root["hyper_parameters"]
  chk(dct(hp) and all(type(hp.get(k)) is type(v) and hp.get(k)==v for k,v in CFG.items()),"fixed config mismatch")
  chk(z.read(prefix+"byteorder")==b"little","byteorder")
  st=root["state_dict"];chk(dct(st) and len(st)==166 and len(stores)==155,"state count")
  storage={prefix+"data/"+s.key:s for s in stores.values()}
  chk(set(storage)=={n for n in names if re.fullmatch(re.escape(prefix)+r"data/[0-9]+",n)},"storage members")
  raw={}
  for n,s in storage.items():
   data=z.read(n);chk(len(data)==s.count*W[s.dtype],"storage bytes");raw[s.key]=data
  h={};payload=[];receipt=[];at=0
  for n,t in st.items():
   chk(type(n) is str and re.fullmatch(r"model\.[A-Za-z0-9_.]+",n) and type(t) is T,"state entry")
   k=n[6:];chk(k not in h,"duplicate state")
   w=W[t.store.dtype]; start=t.offset*w; count=math.prod(t.shape)*w;data=raw[t.store.key][start:start+count]
   chk(len(data)==count and at+count<=MAX,"payload bound")
   h[k]={"dtype":t.store.dtype,"shape":list(t.shape),"data_offsets":[at,at+count]}
   payload.append(data);receipt.append({"key":k,"storage":t.store.key,"offset":start,"sha256":sha(data)});at+=count
  chk(at==8405448,"payload size")
  h["__metadata__"]={"upstream_checkpoint_sha256":SHA,"conversion":"pure-protocol2-symbolic-v1"}
  j=json.dumps(h,separators=(",",":"),allow_nan=False).encode();j+=b" "*((-len(j))%8)
  result=struct.pack("<Q",len(j))+j+b"".join(payload)
  chk(sha(result)==EXPECTED,"historical deterministic conversion hash mismatch")
  with out.open("xb") as f:f.write(result)
  return {"source_sha256":SHA,"numeric_sha256":EXPECTED,"config":CFG,"tensors":receipt,"payload_bytes":at}
if __name__=="__main__":
 p=argparse.ArgumentParser();p.add_argument("source",type=Path);p.add_argument("output",type=Path);p.add_argument("receipt",type=Path);a=p.parse_args()
 chk(not a.output.exists() and not a.receipt.exists(),"refuse overwrite")
 a.receipt.write_text(json.dumps(convert(a.source,a.output),indent=2))
