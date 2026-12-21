"""Create a local, level-matched A/B and compare audible problems, not taste.

Inputs are trusted 11-lane Waveyard player captures of the same blend and lead
clock. Use the same source versions and explicitly document any changed route.
Requires NumPy, SciPy and FFmpeg. No network or upload is used.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import math
from pathlib import Path
import secrets
import subprocess
import wave

import numpy as np
from scipy.signal import butter, sosfiltfilt

spec = importlib.util.spec_from_file_location(
    "capture_clock", Path(__file__).with_name("verify-layered-capture.py")
)
capture_clock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture_clock)

LANES = 11
ROLES = {"drums": 5, "bass": 6, "vocals": 7, "instruments": 10}


def power_db(samples):
    return float(10 * np.log10(max(1e-14, np.mean(np.square(samples, dtype=np.float64)))))


def loudness_lufs(stereo, rate):
    # FFmpeg's EBU R128 measurement; use only one scalar gain afterwards.
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(rate), "-ac", "2",
         "-i", "pipe:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"],
        input=np.asarray(stereo, dtype="<f4", order="C").tobytes(), capture_output=True, check=True,
    )
    report = result.stderr.decode(errors="replace")
    value = float(json.loads(report[report.rfind("{"):report.rfind("}") + 1])["input_i"])
    if not math.isfinite(value) or value < -60:
        raise ValueError("Use a sustained, audible phrase for level matching")
    return value


def match_levels(a, b, rate):
    levels = [loudness_lufs(x[:, :2], rate) for x in (a, b)]
    common = min(-20, *levels)
    # Never boost a quiet version into clipping or add limiting for comparison.
    return [x * 10 ** ((common - level) / 20) for x, level in zip((a, b), levels)], levels, common


def band(x, rate, low, high):
    return sosfiltfilt(butter(3, [low, high], fs=rate, btype="bandpass", output="sos"), x, axis=0)


def read_window(meta, pcm, bounds):
    c = json.loads(meta.read_text(encoding="utf-8"))
    if c.get("lanes") != LANES:
        raise ValueError("Expected an 11-lane player capture")
    rate = c["obs"]["rate"]
    origin = capture_clock.audio_clock_origin(c)
    left, right = [round((t - origin) * rate) for t in bounds]
    size = pcm.stat().st_size
    if size > capture_clock.MAX_CAPTURE_BYTES or size % (4 * LANES):
        raise ValueError("Invalid capture size")
    if not 0 <= left < right <= size // (4 * LANES):
        raise ValueError("Capture does not include the requested lead-time window")
    samples = np.memmap(pcm, dtype="<f4", mode="r", shape=(size // (4 * LANES), LANES))[left:right]
    if not np.isfinite(samples).all():
        raise ValueError("Nonfinite PCM")
    return c, rate, np.array(samples)


def route_difference(a, b):
    """Capture IDs differ between disposable databases; compare saved placement."""
    keys = ("atSeconds", "donorEntryOffsetMs", "passageShift")
    routes = [{row["stemType"]: tuple(row.get(k) for k in keys) for row in c["before"]}
              for c in (a, b)]
    return {r: {"A": routes[0].get(r), "B": routes[1].get(r)}
            for r in sorted(routes[0].keys() | routes[1].keys())
            if routes[0].get(r) != routes[1].get(r)}


def attack_contrast_db(x, rate):
    # A relative consonant/attack diagnostic, not a score or a warp detector.
    high = band(x, rate, 1800, min(6500, rate * .42))
    hop = round(rate * .02)
    levels = np.array([power_db(high[i:i+hop]) for i in range(0, len(high) - hop + 1, hop)])
    rises = np.diff(np.maximum(levels, -65))
    active_rises = rises[(rises > 0) & (levels[1:] > -60)]
    return round(float(np.percentile(active_rises, 90)), 2) if len(active_rises) >= 5 else None


def examine(x, rate):
    voice = band(x[:, 7], rate, 500, 3600)
    # Lane 8 is the remaining backing, lane 10 is the separate fitted Other.
    backing = band(x[:, [5, 6, 8, 10]].sum(axis=1), rate, 500, 3600)
    hop = round(rate * .1)
    frames = [(power_db(voice[i:i+hop]), power_db(backing[i:i+hop]))
              for i in range(0, len(x) - hop + 1, hop)]
    active = [v - b for v, b in frames if v > -55]
    low = band(x[:, :2], rate, 40, 150)
    stereo_power = power_db(low)
    fold = power_db(low.mean(axis=1)) - stereo_power if stereo_power > -60 else None
    return {
        "routed_role_dbfs": {r: round(power_db(x[:, i]), 2) for r, i in ROLES.items()},
        "lead_voice_relative_to_routed_db": round(power_db(x[:, 4]) - power_db(x[:, 7]), 2),
        "vocal_presence_margin_median_db": round(float(np.median(active)), 2) if active else None,
        "vocal_presence_margin_p10_db": round(float(np.percentile(active, 10)), 2) if active else None,
        "vocal_presence_frames": len(active),
        "vocal_high_band_attack_contrast_db": attack_contrast_db(x[:, 7], rate),
        "low_band_mono_fold_delta_db": round(fold, 2) if fold is not None else None,
        "stereo_sample_peak": round(float(np.abs(x[:, :2]).max()), 5),
    }


def describe_comparison(a, b, rate, start):
    """List sustained lane losses without inferring whether a rest is intended."""
    hop = round(rate * .1)
    findings = []
    for role, col in ROLES.items():
        run = []
        def flush():
            if len(run) >= 3:
                findings.append({
                    "role": role, "quieter": run[0][1],
                    "from_lead_s": round(start + run[0][0] / rate, 3),
                    "to_lead_s": round(start + (run[-1][0] + hop) / rate, 3),
                })
            run.clear()
        for i in range(0, len(a) - hop + 1, hop):
            aa, bb = (power_db(x[i:i+hop, col]) for x in (a, b))
            side = "B" if aa >= -42 and bb <= -48 and aa - bb >= 12 else (
                "A" if bb >= -42 and aa <= -48 and bb - aa >= 12 else None)
            if side is None or (run and run[-1][1] != side):
                flush()
            if side is not None:
                run.append((i, side))
        flush()
    return findings


def write_blind(folder, versions, rate):
    folder.mkdir(parents=True, exist_ok=False)  # Do not overwrite earlier auditions.
    order = [0, 1] if secrets.randbelow(2) == 0 else [1, 0]
    for name, i in zip(("X", "Y"), order):
        stereo = versions[i][:, :2]
        with wave.open(str(folder / (name + ".wav")), "wb") as f:
            f.setnchannels(2)
            f.setsampwidth(2)
            f.setframerate(rate)
            f.writeframes(np.rint(np.clip(stereo, -1, 32767/32768) * 32768).astype("<i2").tobytes())
    (folder / "reveal-after-listening.json").write_text(
        json.dumps(dict(zip(("X", "Y"), ["AB"[i] for i in order])), indent=2), encoding="utf-8"
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("a_meta", "a_pcm", "b_meta", "b_pcm"):
        ap.add_argument(name, type=Path)
    ap.add_argument("--phrase", type=capture_clock.parse_interval, required=True)
    ap.add_argument("--inspect", action="append", default=[], type=capture_clock.parse_interval,
                    help="An exact listening/check window inside the matched phrase, in lead seconds")
    ap.add_argument("--changed-role", action="append", default=[], choices=["drums", "bass", "other", "vocals"],
                    help="Refuse the comparison if any other saved route changed")
    ap.add_argument("--local-audition", type=Path)
    args = ap.parse_args()
    if not 4 <= args.phrase[1] - args.phrase[0] <= 30:
        ap.error("Compare a sustained 4–30 second phrase, not an isolated click")
    a, rate, xa = read_window(args.a_meta, args.a_pcm, args.phrase)
    b, other_rate, xb = read_window(args.b_meta, args.b_pcm, args.phrase)
    if rate != other_rate or abs(a["start"] - b["start"]) > .01:
        ap.error("Use captures of the same lead cue and sample rate")
    changed = route_difference(a, b)
    if args.changed_role and set(changed) != set(args.changed_role):
        ap.error(f"Saved routes differ for {list(changed)}, not {args.changed_role}; use a matched control")
    n = min(len(xa), len(xb))
    (aa, bb), levels, common = match_levels(xa[:n], xb[:n], rate)
    windows = []
    for left, right in args.inspect:
        i, j = [round((t - args.phrase[0]) * rate) for t in (left, right)]
        if not 0 <= i < j <= n:
            ap.error("--inspect must lie inside the matched phrase")
        windows.append({"lead_time_s": [left, right],
                        "routed_dbfs_A": {r: round(power_db(aa[i:j, col]), 2) for r, col in ROLES.items()},
                        "routed_dbfs_B": {r: round(power_db(bb[i:j, col]), 2) for r, col in ROLES.items()}})
    report = {
        "lead_time_s": args.phrase, "input_lufs": levels, "matched_lufs": common,
        "saved_route_differences": changed, "inspected_windows": windows,
        "A": examine(aa, rate), "B": examine(bb, rate),
        "audible_role_differences_to_check": describe_comparison(aa, bb, rate, args.phrase[0]),
        "listening_verdict": "not measured",
    }
    if args.local_audition:
        write_blind(args.local_audition, (aa, bb), rate)
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
