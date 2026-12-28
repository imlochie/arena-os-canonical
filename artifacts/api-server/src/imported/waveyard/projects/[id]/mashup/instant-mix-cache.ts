import {createHash} from "node:crypto";
import type {MashupPlan,renderMashupWithBus} from "@workspace/arena/lib/waveyard/studio/mashup";

export type InstantMixRecipe = {
  recipe: ReturnType<typeof renderMashupWithBus>["gainRecipe"];
  bedGain: number;
  masterGain: number;
  limiterApplied: boolean;
};

/** Cache only derived gain metadata, never rendered PCM. The input has already
 * been authenticated and checksum-verified by the route. Hash the actual
 * decoded samples as well as the exact plan and ordered roles: two replaced
 * stems with the same title, or a changed delivery/tempo/pitch, cannot alias. */
export function instantMixRecipeKey(input: {
  ownerId:string; projectId:string; vocalsSourceId:string; bedSourceId:string;
  plan:MashupPlan; sampleRate:number; layeredRoles:readonly string[];
  vocals:Float32Array; bed:Float32Array;
  retainedParts:readonly {stemType:string;stemAssetId:string;stemChecksumSha256:string;pcm:Float32Array}[];
  donors:ReadonlyMap<string,Float32Array>;
}): string {
  const {ownerId,projectId,vocalsSourceId,bedSourceId,plan,sampleRate,layeredRoles,vocals,bed,retainedParts,donors}=input;
  const hash=createHash("sha256");
  hash.update(JSON.stringify(["instant-mix-recipe-v1",ownerId,projectId,vocalsSourceId,bedSourceId,plan,sampleRate,layeredRoles]));
  const add=(identity:unknown,pcm:Float32Array)=>{
    hash.update(JSON.stringify([identity,pcm.length]));
    hash.update(new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength));
  };
  add("vocals",vocals);add("bed",bed);
  for(const part of retainedParts)add([part.stemType,part.stemAssetId,part.stemChecksumSha256],part.pcm);
  for(const [role,pcm] of donors)add(role,pcm);
  return hash.digest("hex");
}

/** The audition binds the exact editable role identities as well as the
 * PCM/plan recipe. Identical decoded samples from a different separation
 * bank are not interchangeable source assets in a saved project. */
export function ordinaryPreviewFingerprint(
  recipeKey:string|null,
  assets:readonly {id:string;stemType:string;checksumSha256:string|null}[],
):string|null {
  if(!recipeKey||!assets.length||assets.some(a=>!a.id||!a.checksumSha256))return null;
  const identities=assets.map(a=>JSON.stringify([a.stemType,a.id,a.checksumSha256])).sort();
  return createHash("sha256").update(JSON.stringify(["ordinary-preview-v1",recipeKey,identities])).digest("hex");
}

export class InstantMixRecipeCache {
  private readonly entries=new Map<string,{value:InstantMixRecipe;createdAt:number}>();
  private readonly maxEntries:number;
  private readonly ttlMs:number;
  private readonly now:()=>number;
  constructor(maxEntries=3,ttlMs=10*60_000,now=Date.now){
    if(!Number.isSafeInteger(maxEntries)||maxEntries<1||!Number.isFinite(ttlMs)||ttlMs<=0)throw new Error("Invalid Instant recipe cache bounds.");
    this.maxEntries=maxEntries;this.ttlMs=ttlMs;this.now=now;
  }
  get(key:string):InstantMixRecipe|undefined {
    const entry=this.entries.get(key);
    if(!entry)return undefined;
    if(this.now()-entry.createdAt>=this.ttlMs){this.entries.delete(key);return undefined;}
    this.entries.delete(key);this.entries.set(key,entry);
    return entry.value;
  }
  set(key:string,value:InstantMixRecipe) {
    if(!value.recipe.duckCurve || !Number.isFinite(value.bedGain) || !Number.isFinite(value.masterGain))return;
    this.entries.delete(key);
    while(this.entries.size>=this.maxEntries)this.entries.delete(this.entries.keys().next().value!);
    // Curve belongs to this cache; it cannot keep the full renderer result alive.
    const duck=value.recipe.duckCurve;
    this.entries.set(key,{createdAt:this.now(),value:{...value,recipe:{...value.recipe,duckCurve:{hop:duck.hop,depth:Float32Array.from(duck.depth)}}}});
  }
}
