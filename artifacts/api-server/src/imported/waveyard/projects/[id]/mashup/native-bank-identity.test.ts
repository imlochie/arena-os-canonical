import {test} from "node:test";
import assert from "node:assert/strict";
import {describeNativeAuditionBank,describeNativeAuditionBanks,explicitNativeRolesMatch} from "./native-bank-identity";
const mk=(id:string,roles:string[])=>({info:{source:"separated",separationJobId:id+"-job"},allStems:roles.map((r,i)=>({id:id+"-"+r,sourceAssetId:id,separationJobId:id+"-job",stemType:r,checksumSha256:(i+1).toString(16).repeat(64),sampleRate:44100,channels:2}))});
const four=["vocals","drums","bass","other"],deep=[...four,"guitar","piano"];
test("classify only exact current complete bank roles and stable identities",()=>{
 const a=mk("A",four),b=mk("B",deep);
 const p=describeNativeAuditionBanks("A",a,"B",b);
 assert.equal(p.vocal.kind,"four");assert.equal(p.bed.kind,"deep");assert.match(p.nativeBankFingerprint!,/^[a-f0-9]{64}$/);
 assert.deepEqual(describeNativeAuditionBanks("A",{...a,allStems:[...a.allStems].reverse()},"B",b),p);
 assert.notEqual(describeNativeAuditionBanks("A",a,"B",{...b,allStems:b.allStems.map(s=>s.stemType==="piano"?{...s,checksumSha256:"f".repeat(64)}:s)}).nativeBankFingerprint,p.nativeBankFingerprint);
 for(const bad of [{...b,allStems:b.allStems.slice(0,5)},{...b,allStems:b.allStems.map(s=>s.stemType==="piano"?{...s,sourceAssetId:"A"}:s)},{...b,allStems:b.allStems.map(s=>s.stemType==="piano"?{...s,separationJobId:"stale"}:s)}]){
  assert.equal(describeNativeAuditionBank("B",bad).kind,"unsupported");
  assert.equal(describeNativeAuditionBanks("A",a,"B",bad).nativeBankFingerprint,null);
 }
 assert.equal(describeNativeAuditionBank("B",{...b,allStems:b.allStems.map(s=>s.stemType==="piano"?{...s,checksumSha256:b.allStems[0]!.checksumSha256}:s)}).kind,"unsupported");
});

test("native role selection cannot silently drop an explicit extra lane",()=>{
 const roles={drums:"replace",bass:"replace",other:"retain"};
 assert.equal(explicitNativeRolesMatch(roles,false),true);
 for(const extra of ["guitar","piano","percussion"])for(const decision of ["retain","replace","layer"]){
  assert.equal(explicitNativeRolesMatch({...roles,[extra]:decision},false),false);
 }
 assert.equal(explicitNativeRolesMatch({drums:"retain",bass:"retain",other:"retain",guitar:"retain",piano:"retain"},true),true);
 assert.equal(explicitNativeRolesMatch({...roles,percussion:"retain"},true),false);
 assert.equal(explicitNativeRolesMatch({...roles,vocals:"retain"},false),false);
 assert.equal(explicitNativeRolesMatch(null,false),false);
});