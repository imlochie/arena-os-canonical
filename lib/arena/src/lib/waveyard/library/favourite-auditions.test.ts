import assert from "node:assert/strict";
import {test} from "node:test";
import {rankFavouriteAuditions,type FavouriteAuditionTrack} from "./favourite-auditions";
const lead={key:"A minor",keyConfidence:1,bpm:100,bpmConfidence:1};
const tr=(id:string,patch:Partial<FavouriteAuditionTrack>={}):FavouriteAuditionTrack=>({id,title:id,artist:"",rating:4,labels:[],...lead,...patch});
test("explicit favourites preserve fit tiers, use own label only in ties, and keep incompatible exploration visible",()=>{
 const tracks=[tr("first"),tr("wide",{rating:5,bpm:173,labels:["night"]}),tr("labeled",{labels:[" NIGHT "]}),tr("five",{rating:5}),tr("incompatible",{key:"F# major",rating:5,labels:["night"]}),tr("unrated",{rating:0}),tr("same-session",{rating:5}),tr("first")];
 const rows=rankFavouriteAuditions({lead,currentLabels:["Night"],excludedTrackIds:["same-session"],tracks});
 assert.deepEqual(rows.map(r=>r.track.id),["labeled","five","first","wide","incompatible"]);
 assert.deepEqual(rows[0]!.commonLabels,["NIGHT"]);assert.equal(rows.at(-1)!.outsideKeyNeighborhood,true);
 assert.match(rows.at(-1)!.keyLabel,/explore manually/);
});
test("no curation is not dislike or a fabricated taste rank, malformed labels are unknown",()=>{
 assert.deepEqual(rankFavouriteAuditions({lead,currentLabels:[],excludedTrackIds:[],tracks:[tr("u",{rating:0}),tr("low",{rating:3}),tr("invalid",{rating:99})]}),[]);
 const rows=rankFavouriteAuditions({lead,currentLabels:null,excludedTrackIds:[],tracks:[tr("old",{key:null,keyConfidence:null,bpm:null,rating:4,labels:undefined as unknown as string[]})]});
 assert.equal(rows.length,1);assert.deepEqual(rows[0]!.commonLabels,[]);assert.equal(rows[0]!.outsideKeyNeighborhood,false);assert.match(rows[0]!.keyLabel,/unknown/i);
});
