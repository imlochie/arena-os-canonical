import assert from "node:assert/strict";
import {test} from "node:test";
import {nativeInstrumentAlternativeImproves,nativeInstrumentAlternativeKind} from "./native-instrument-alternative";
const m=(first:number,second:number,firstMs=12000,secondMs=12000)=>({first,second,firstMs,secondMs,mean:(first+second)/2});
const s=(a:number,b:number,v:number,w:number)=>({bass:m(a,b),vocal:m(v,w),activeMs:30000});
test("recommend only a substantial improvement protecting the singer in both halves",()=>{
 assert(nativeInstrumentAlternativeImproves(s(.12,.17,.42,.30),s(.20,.33,.41,.39)));
 assert(!nativeInstrumentAlternativeImproves(s(.12,.17,.42,.30),s(.14,.36,.41,.39)),"one half cannot rescue another");
 assert(!nativeInstrumentAlternativeImproves(s(.12,.17,.42,.30),s(.20,.33,.35,.39)),"do not harm singer");
 assert(!nativeInstrumentAlternativeImproves(s(.20,.33,.41,.39),s(.12,.17,.42,.30)),"native is not always better");
});
test("refuse unavailable low-coverage or non-finite comparisons",()=>{
 const a=s(.12,.17,.42,.30),c=s(.20,.33,.41,.39);
 assert(!nativeInstrumentAlternativeImproves({...a,bass:m(.12,.17,300,12000)},c));
 assert(!nativeInstrumentAlternativeImproves({...a,vocal:m(.42,.30,1000,12000)},c));
 assert(!nativeInstrumentAlternativeImproves(a,{...c,activeMs:400}));
 assert(!nativeInstrumentAlternativeImproves(a,{...c,bass:m(.20,.33,13000,12000)}),"unmatched coverage is not a fair comparison");
 assert(!nativeInstrumentAlternativeImproves(a,{...c,bass:m(NaN,.33)}));
});

test("mixed singer evidence is an invitation, not a verified improvement",()=>{
 const a=s(.18,.10,.38,.27),b=s(.22,.28,.33,.38);
 assert.equal(nativeInstrumentAlternativeKind(a,b),"compare-original-instruments");
 assert(!nativeInstrumentAlternativeImproves(a,b));
 assert.equal(nativeInstrumentAlternativeKind(a,s(.22,.28,.20,.38)),null);
});
