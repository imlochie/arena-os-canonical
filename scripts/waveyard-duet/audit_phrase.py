"""Report-only native-performance contrast for an independent phrase analyzer.

No audio I/O or edit proposal is emitted. Coordinates of a candidate must be
mapped to the same verified source by a caller who knows the placement/rate.
Only one-to-one phrase matches with corroborating boundaries are compared.
"""
import argparse
import collections
import json
import math
from pathlib import Path

BAD = frozenset(("misplaced", "crowded", "rushed", "timing-scatter"))

def compare(native, candidate, entry_ms, duration_ratio):
    if not math.isfinite(entry_ms) or not math.isfinite(duration_ratio) or duration_ratio <= 0:
        raise ValueError("invalid source clock")
    native_period = 60000 / native["measuredBpm"]
    candidate_period = 60000 / candidate["measuredBpm"]
    if not all(math.isfinite(x) and x > 0 for x in (native_period, candidate_period)):
        raise ValueError("invalid measured beat periods")
    rows = []
    for result in candidate["phrases"]:
        if result["verdict"] not in BAD:
            continue
        start = (result["startMs"] - entry_ms) / duration_ratio
        end = (result["endMs"] - entry_ms) / duration_ratio
        row = dict(candidateStartMs=result["startMs"], candidateEndMs=result["endMs"],
                   sourceStartMs=start, sourceEndMs=end, verdict=result["verdict"],
                   status="unverified", reason="phrase boundaries not independently matched")
        rows.append(row)
        if not all(x["diagnostics"]["gridUsable"] for x in (native, candidate)):
            row["reason"] = "grid unusable"; continue
        # Reject changed segmentation rather than compare differing attacks.
        matches = [p for p in native["phrases"]
                   if abs(p["startMs"]-start) <= 100 and abs(p["endMs"]-end) <= 100]
        if len(matches) != 1:
            continue
        p = matches[0]
        row["nativeVerdict"] = p["verdict"]
        row["nativeAttacks"] = p["attacks"]
        row["candidateAttacks"] = result["attacks"]
        if min(p["attacks"], result["attacks"]) < 4:
            row["reason"] = "too few attacks for matched comparison"; continue
        if not .75 <= result["attacks"]/p["attacks"] <= 1.33:
            row["reason"] = "attack detection changed materially"; continue
        # Relative beat units, not unsigned ms on different tempos.
        n, c = p["evidence"], result["evidence"]
        row["nativeSpreadBeats"] = n["deviationSpreadMs"]/native_period
        row["candidateSpreadBeats"] = c["deviationSpreadMs"]/candidate_period
        if p["verdict"] == result["verdict"]:
            row.update(status="present-in-native", reason="same warning on unmodified performance; not a mandate to correct")
        elif p["verdict"] in BAD:
            row.update(status="native-also-flagged", reason="native performance also flagged differently; attribution uncertain")
        else:
            row.update(status="candidate-only-review", reason="new warning relative to matched native phrase; inspect with backing evidence before edits")
    return {"native": native["id"], "candidate": candidate["id"],
            "nativeDirectRecommendations": len(native["recommendations"]),
            "candidateDirectRecommendations": len(candidate["recommendations"]),
            "counts": dict(collections.Counter(r["status"] for r in rows)),
            "phrases": rows, "automaticEditsAllowed": False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("report",type=Path);p.add_argument("--native",required=True)
    p.add_argument("--candidate",required=True);p.add_argument("--entry-ms",required=True,type=float)
    p.add_argument("--duration-ratio",required=True,type=float);p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    data=json.loads(a.report.read_text())
    by_id={r["id"]:r for r in data}
    if len(by_id)!=len(data): raise ValueError("duplicate report identifier")
    out=compare(by_id[a.native],by_id[a.candidate],a.entry_ms,a.duration_ratio)
    with a.out.open("x") as f: json.dump(out,f,indent=2)
    print(json.dumps({k:v for k,v in out.items() if k!="phrases"}))
if __name__=="__main__":main()
