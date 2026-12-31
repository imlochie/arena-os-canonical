import {createHash} from "node:crypto";
import {parseProtectedVocalIdentity} from "./protected-vocal-timing";
import {bindInitialProtectedVocalTimingReceipt,protectedVocalInitialQuietProof} from "./protected-vocal-timing-plan";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
/** Historical initial protection provenance only. Current edits can change
 * clips intentionally; the stored original plan and receipt remain facts.
 * Source and job were independently checked when the protected mix was
 * planned/rendered/kept. No original local interval list is retained. */
export function validSavedInitialProtectedVocalTiming(mashupPlan:unknown):boolean{
 if(!record(mashupPlan))return true;
 const r=mashupPlan.protectedVocalTimingReceipt,digest=mashupPlan.protectedVocalTimingReceiptSha256;
 if(r===undefined&&digest===undefined)return true;
 if(!record(r)||!record(mashupPlan.nativeRolePlan)||typeof digest!=="string")return false;
 const identity=parseProtectedVocalIdentity(r.identity);if(!identity)return false;
 const plan=mashupPlan.nativeRolePlan as unknown as NativeRoleClockPlan;
 const parsed=bindInitialProtectedVocalTimingReceipt(r,plan,identity,hash(plan));
 return !!parsed&&protectedVocalInitialQuietProof(plan,parsed)&&hash(parsed)===digest;
}
