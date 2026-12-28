import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { fetchPinnedCorpusResponse } from "./waveyard-real-audio-corpus.ts";

const manifestPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "waveyard-real-audio",
  "corpus.json",
);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
  schemaVersion: number;
  purpose: string;
  license: { id: string; url: string };
  source: {
    repository: string;
    commit: string;
    catalogPath: string;
    catalogSha256: string;
    licensePath: string;
    licenseSha256: string;
  };
  groundTruth: { status: string; detail: string; fields: string[] };
  tracks: Array<{
    id: string;
    file: string;
    path: string;
    bytes: number;
    sha256: string;
    license: string;
    licenseUrl: string;
    sourceUrl: string;
    proofPath: string;
    proofSha256: string;
    licenseCheckedAt: string;
  }>;
};

const sha256Pattern = /^[a-f0-9]{64}$/;

test("real-audio corpus pins its upstream commit and CC0 catalog/license hashes", () => {
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.source.repository, "https://github.com/Gedion-hub/briefroute-free-audio");
  assert.equal(manifest.source.commit, "787da12886e9d48362247a6b84413afcfbcb8f98");
  assert.equal(manifest.source.catalogPath, "catalog.json");
  assert.equal(manifest.source.catalogSha256, "04d18ecde6fed6a3306ab800de4ce4d99919eab363bd0aab3e1a03113eaf560b");
  assert.equal(manifest.source.licensePath, "LICENSE");
  assert.equal(manifest.source.licenseSha256, "989a406d23b9d21d9aaacf4c709f157e8cb7448f44dfdd6310e5dcab21fd246a");
  assert.match(manifest.source.catalogSha256, sha256Pattern);
  assert.match(manifest.source.licenseSha256, sha256Pattern);
  assert.equal(manifest.license.id, "CC0-1.0");
  assert.equal(manifest.license.url, "https://creativecommons.org/publicdomain/zero/1.0/");
});

test("each corpus track has CC0 source and saved-proof metadata with valid checksums", () => {
  assert.ok(manifest.tracks.length > 0, "the committed corpus must contain tracks");

  for (const track of manifest.tracks) {
    assert.ok(track.id.trim(), "track ID must be present");
    assert.ok(track.file.trim(), `${track.id}: filename must be present`);
    assert.ok(track.path.startsWith("music/"), `${track.id}: upstream asset path must be present`);
    assert.ok(Number.isSafeInteger(track.bytes) && track.bytes > 0, `${track.id}: byte size must be positive`);
    assert.match(track.sha256, sha256Pattern, `${track.id}: asset checksum must be SHA-256 hex`);
    assert.equal(track.license, "CC0-1.0", `${track.id}: track license must be CC0`);
    assert.equal(track.licenseUrl, manifest.license.url, `${track.id}: track license URL must match CC0`);
    assert.match(track.sourceUrl, /^https:\/\/freemusicarchive\.org\//, `${track.id}: source URL must identify its FMA page`);
    assert.ok(track.proofPath.startsWith("proof/"), `${track.id}: saved license-proof path must be present`);
    assert.match(track.proofSha256, sha256Pattern, `${track.id}: proof checksum must be SHA-256 hex`);
    assert.match(track.licenseCheckedAt, /^\d{4}-\d{2}-\d{2}$/, `${track.id}: license check date must be explicit`);
  }
});

test("track IDs, asset filenames, asset paths, and proof paths are unique", () => {
  for (const [label, values] of [
    ["IDs", manifest.tracks.map(({ id }) => id)],
    ["filenames", manifest.tracks.map(({ file }) => file)],
    ["asset paths", manifest.tracks.map(({ path }) => path)],
    ["proof paths", manifest.tracks.map(({ proofPath }) => proofPath)],
  ] as const) {
    assert.equal(new Set(values).size, values.length, `track ${label} must be unique`);
  }
});

test("the corpus explicitly keeps musical ground truth unverified", () => {
  assert.equal(manifest.groundTruth.status, "unverified");
  assert.match(manifest.purpose, /no verified stem or musical-quality labels/i);
  assert.match(manifest.groundTruth.detail, /not stems or musical truth/i);
  assert.match(manifest.groundTruth.detail, /not separation quality/i);
  for (const field of ["bpm", "key", "semanticSections", "stemContent", "separationQuality", "musicalQuality"]) {
    assert.ok(manifest.groundTruth.fields.includes(field), `ground-truth limitations must include ${field}`);
  }
});

test("pinned corpus retries temporary 503 on the same immutable URL only",async()=>{
 const url="https://raw.githubusercontent.com/example/repo/pinned/catalog.json";
 const urls:string[]=[],delays:number[]=[];
 const statuses=[503,503,200];
 const response=await fetchPinnedCorpusResponse(url,(async(input)=>{
   urls.push(String(input));return new Response(null,{status:statuses.shift()!});
 }) as typeof fetch,async ms=>{delays.push(ms)});
 assert.equal(response.status,200);
 assert.deepEqual(urls,[url,url,url]);assert.deepEqual(delays,[1000,3000]);
});
test("pinned corpus never retries forbidden/not-found and bounds service retries",async()=>{
 for(const status of [403,404,503]){
  let calls=0;
  const response=await fetchPinnedCorpusResponse("https://example.invalid/pinned",async()=>{
    calls++;return new Response(null,{status});
  },async()=>{});
  assert.equal(response.status,status);assert.equal(calls,status===503?3:1);
 }
});
