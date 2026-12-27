#!/usr/bin/env python3
"""Audit a *local, authorized* mixed recording against a verified source bank.

Report waveform source-clock evidence, repeated capture sections, held-out
source-role evidence and approximate relative source levels. A file name,
single matching hook, or repeated excerpt is not a full-song parity verdict.
This tool never acquires, creates, or modifies recordings.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import wave

import numpy as np
from scipy import fft, signal

ROLES = ("vocals", "drums", "bass", "other")
BANDS = ((35, 120), (120, 350), (350, 1000), (1000, 3500))


def sha(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def db(x: np.ndarray) -> float:
    return float(20 * np.log10(max(float(np.sqrt(np.mean(x*x))), 1e-10)))


def corr(a: np.ndarray, b: np.ndarray) -> float:
    a = a - a.mean()
    b = b - b.mean()
    return float(a @ b / max(float(np.linalg.norm(a)*np.linalg.norm(b)), 1e-10))


def decode(path: Path, sr: int) -> np.ndarray:
    return np.frombuffer(subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-ac", "1",
        "-ar", str(sr), "-f", "f32le", "-"
    ]), dtype="<f4")


def load_bank(manifest: Path, directory: Path, sr: int) -> tuple[dict, dict]:
    m = json.loads(manifest.read_text(encoding="utf-8"))
    p = m["input"]
    if set(m["roles"]) != set(ROLES) or p["processedStartSeconds"] != 0 or p["processedDurationSeconds"] != p["durationSeconds"]:
        raise ValueError("A verified complete four-role source bank is required")
    frames = m["outputFrameCount"]
    paths = {k: directory / (k+"-estimate.wav") for k in ROLES}
    paths["source"] = directory / "source.wav"
    identities = {**m["outputSha256"], "source": p["sha256"]}
    for k, file in paths.items():
        if sha(file) != identities[k]:
            raise ValueError(f"Source bank hash mismatch: {k}")
        with wave.open(str(file)) as wav:
            if wav.getnchannels() != 2 or wav.getframerate() != 44100 or wav.getnframes() != frames:
                raise ValueError(f"Source bank frame clock mismatch: {k}")
    decoded = {k: decode(f, sr) for k, f in paths.items()}
    if any(len(v) != len(decoded["source"]) for v in decoded.values()):
        raise ValueError("Decoded bank frame alignment mismatch")
    return {"frames": frames, "sourceSha256": identities["source"], "stemSha256": m["outputSha256"]}, decoded


class Matcher:
    def __init__(self, captured: np.ndarray, sr: int, seconds: int = 5):
        self.sr, self.n = sr, seconds * sr
        self.y = captured.astype(np.float64)
        if len(self.y) < self.n*2:
            raise ValueError("Short capture has no comparable source-clock sequence")
        p = np.r_[0, np.cumsum(self.y*self.y)]
        q = np.r_[0, np.cumsum(self.y)]
        self.norm = np.sqrt(np.maximum(1e-12, p[self.n:]-p[:-self.n]-(q[self.n:]-q[:-self.n])**2/self.n))
        self.size = fft.next_fast_len(len(self.y)+self.n-1)
        self.spec = fft.rfft(self.y, self.size)

    def matches(self, source: np.ndarray, stride: int = 12) -> list[dict]:
        out = []
        for t in range(5, int(len(source)/self.sr)-5, stride):
            start = t*self.sr
            q = source[start:start+self.n].astype(np.float64)
            if db(q) < -43 or len(q) != self.n:
                continue
            q -= q.mean()
            c = fft.irfft(self.spec * fft.rfft(q[::-1], self.size), self.size)[self.n-1:len(self.y)]
            c /= np.maximum(1e-10, self.norm*np.linalg.norm(q))
            peaks = signal.find_peaks(c, distance=self.sr*3)[0]
            edges = np.array([0, len(c)-1], dtype=int)
            peaks = np.unique(np.r_[peaks, edges])
            peaks = peaks[np.argsort(c[peaks])[-4:][::-1]]
            out.append({"sourceTime": t, "sourceRmsDb": db(q), "matches": [
                {"offsetSamples": int(i)-start, "correlation": float(c[i])}
                for i in peaks if c[i] > .25]})
        return out


def infer_offsets(rows: list[dict], duration: float, sr: int) -> list[dict]:
    """Cluster first-half offsets, then require independent held-out matches.
    Repeating hooks can generate multiple clusters: keep them distinct."""
    train = [r for r in rows if r["sourceTime"] < duration/2]
    held = [r for r in rows if r["sourceTime"] >= duration/2]
    seeds = [m["offsetSamples"] for r in train for m in r["matches"] if m["correlation"] >= .45]
    tolerance = max(2, round(sr*.012))
    def supporting(candidate: int, sample: list[dict]) -> list[dict]:
        out = []
        for r in sample:
            ms = [m for m in r["matches"] if abs(m["offsetSamples"]-candidate) <= tolerance and m["correlation"] >= .45]
            if ms:
                out.append({"sourceTime": r["sourceTime"], **max(ms, key=lambda m:m["correlation"])})
        return out
    clusters = []
    for seed in sorted(seeds):
        if any(abs(seed-c["offsetSamples"]) <= tolerance for c in clusters):
            continue
        first = supporting(seed, train)
        if len(first) < 3 or first[-1]["sourceTime"]-first[0]["sourceTime"] < 20:
            continue
        off = int(round(float(np.median([r["offsetSamples"] for r in first]))))
        later = supporting(off, held)
        clusters.append({"offsetSamples": off, "offsetSeconds": off/sr, "train": first, "held": later,
                         "verified": len(later) >= 3 and later[-1]["sourceTime"]-later[0]["sourceTime"] >= 20})
    return sorted(clusters, key=lambda c:(not c["verified"], -len(c["train"])-len(c["held"]), c["offsetSamples"]))


def assess_capture(source: np.ndarray, captured: np.ndarray, off: int, sr: int) -> list[dict]:
    rows = []
    for t in range(0, int(len(source)/sr)-1, 2):
        i, n = t*sr, 2*sr
        if i+off < 0 or i+off+n > len(captured) or i+n > len(source):
            rows.append({"sourceTime":t, "status":"outside-recorded-capture"})
            continue
        x = source[i:i+n]
        y = captured[i+off:i+off+n]
        level = db(x)
        c = corr(x,y) if level > -43 else None
        status = "quiet-source" if c is None else "source-clock-supported" if c >= .45 else "active-but-unconfirmed"
        rows.append({"sourceTime": t, "status": status, "sourceRmsDb":level, "correlation":c})
    return rows


def replay_sections(captured: np.ndarray, a: int, b: int, source_duration: float, sr: int) -> dict:
    rows = []
    for t in range(5, int(source_duration)-4, 6):
        i,n = t*sr,4*sr
        if min(i+a,i+b)<0 or max(i+a+n,i+b+n)>len(captured):continue
        x,y=captured[i+a:i+a+n],captured[i+b:i+b+n]
        if min(db(x),db(y))<-43:continue
        rows.append({"sourceTime":t,"correlation":corr(x,y),"gainDifferenceDb":db(y)-db(x)})
    matched=[r for r in rows if r["correlation"]>.9 and abs(r["gainDifferenceDb"])<1]
    return {"offsets":[a/sr,b/sr],"windows":rows,"matchedWindows":len(matched),
            "replayedSection":len(matched)>=4 and matched[-1]["sourceTime"]-matched[0]["sourceTime"]>=20}


def role_evidence(roles: dict, captured: np.ndarray, source: np.ndarray, off: int, sr: int) -> dict:
    rows=[]
    for lo,hi in BANDS:
        sos=signal.butter(4,[lo,hi],btype="bandpass",fs=sr,output="sos")
        native={k:signal.sosfiltfilt(sos,roles[k]) for k in ROLES}
        y=signal.sosfiltfilt(sos,captured)
        for t in range(4,int(len(source)/sr)-7,10):
            i,n=t*sr,6*sr
            if i+off<0 or i+off+n>len(y) or corr(source[i:i+n],captured[i+off:i+off+n])<.4:
                continue
            idx=np.arange(i,i+n);half=n//2;z=y[idx+off]
            for target in ROLES:
                competitors=[k for k in ROLES if k!=target]
                X=np.stack([native[k][idx+d]for k in competitors for d in [-3,-1,0,1,3]],axis=1)
                scale=np.maximum(np.linalg.norm(X[:half],axis=0),1e-8);X/=scale
                K=X[:half].T@X[:half]+np.eye(X.shape[1])*1e-4
                def residual(v):return v[half:]-X[half:]@np.linalg.solve(K,X[:half].T@v[:half])
                src=native[target][idx];a=residual(src);b=residual(z);gain=float(a@b/max(a@a,1e-10))
                rows.append({"role":target,"band":[lo,hi],"sourceTime":t,"correlation":corr(a,b),
                             "gainDb":float(20*np.log10(max(gain,1e-10))),"positive":gain>0,
                             "sourceRmsDb":db(src[half:]),"independentPowerFraction":float(a@a/max(src[half:]@src[half:],1e-10))})
    summary={}
    for role in ROLES:
        summary[role]=[]
        for band in BANDS:
            v=[x for x in rows if x["role"]==role and x["band"]==list(band) and x["sourceRmsDb"]>-43 and x["independentPowerFraction"]>.25]
            good=[x for x in v if x["correlation"]>.4 and x["positive"]]
            med=float(np.median([x["correlation"] for x in v])) if v else None
            supported=len(good)>=3 and len(good)>=.35*len(v) and med is not None and med>=.25
            summary[role].append({"band":list(band),"eligibleWindows":len(v),"confirmedWindows":len(good),
                                  "medianCorrelation":med,
                                  "independentSourceEvidence":bool(supported),
                                  "medianApproxGainDb":float(np.median([x["gainDb"] for x in good]))if supported else None})
    return {"summary":summary,"rows":rows}


def audit(manifest:Path, bank:Path, capture:Path, roles:list[str], sr:int)->dict:
    identity, tracks=load_bank(manifest,bank,sr)
    y=decode(capture,sr)
    group=sum(tracks[k]for k in roles)
    duration=len(group)/sr
    matcher=Matcher(y,sr)
    rows=matcher.matches(group)
    offsets=infer_offsets(rows,duration,sr)
    verified=[o for o in offsets if o["verified"]]
    # Bound expensive per-role residual regression to the strongest aligned
    # clock. Other verified clocks are still evaluated for replay/coverage.
    for o in verified:
        o["coverage"]=assess_capture(group,y,o["offsetSamples"],sr)
    replay=[replay_sections(y,a["offsetSamples"],b["offsetSamples"],duration,sr)for i,a in enumerate(verified)for b in verified[i+1:]]
    evidence=role_evidence(tracks,y,group,verified[0]["offsetSamples"],sr)if verified else None
    return {"sourceBank":identity,"captureSha256":sha(capture),"sourceDurationSeconds":duration,"captureDurationSeconds":len(y)/sr,
            "retainedRoleHypothesis":roles,"anchors":rows,"sourceClocks":offsets,"replayChecks":replay,
            "sourceRoleEvidence":evidence,"warning":"Verified source clock and role evidence describe this recording, not an exact UI fader, continuous full-song arrangement, or listening parity. Partial coverage and replay are not permission to copy missing source sections."}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--manifest",type=Path,required=True)
    p.add_argument("--bank",type=Path,required=True)
    p.add_argument("--capture",type=Path,required=True)
    p.add_argument("--retained",nargs="+",choices=ROLES,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    if len(set(a.retained))!=len(a.retained):p.error("duplicate retained roles")
    if a.out.exists():p.error("out already exists; preserve previous evidence")
    result=audit(a.manifest,a.bank,a.capture,a.retained,11025)
    a.out.write_text(json.dumps(result,indent=2),encoding="utf-8")
    print(json.dumps({"sourceClocks":[{"offsetSeconds":c["offsetSeconds"],"train":len(c["train"]),"held":len(c["held"]),"verified":c["verified"]} for c in result["sourceClocks"]],
                      "replay":[{"offsets":r["offsets"],"matchedWindows":r["matchedWindows"],"replayedSection":r["replayedSection"]} for r in result["replayChecks"]],
                      "sourceRoleSummary":result["sourceRoleEvidence"]["summary"]if result["sourceRoleEvidence"]else None},indent=2))

if __name__=="__main__":
    main()
