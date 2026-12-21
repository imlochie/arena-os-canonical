"""Known audible anchors for the local phrase-comparison diagnostics."""
import importlib.util
import shutil
from pathlib import Path
import unittest

import numpy as np

spec = importlib.util.spec_from_file_location(
    "phrase_audibility", Path(__file__).with_name("compare-phrase-audibility.py")
)
lens = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lens)


class AudibilityControls(unittest.TestCase):
    rate = 8000

    def clean(self):
        t = np.arange(6 * self.rate) / self.rate
        x = np.zeros((len(t), 11))
        x[:, 5] = .025 * np.sin(2 * np.pi * 180 * t)
        x[:, 6] = .04 * np.sin(2 * np.pi * 85 * t)
        x[:, 7] = .06 * np.sin(2 * np.pi * 1300 * t)
        x[:, 10] = .015 * np.sin(2 * np.pi * 750 * t)
        x[:, 0] = x[:, 1] = x[:, [5, 6, 7, 10]].sum(axis=1)
        return x

    def test_missing_drum_span_is_localized_without_judging_intended_rest(self):
        a = self.clean()
        b = a.copy()
        b[self.rate:2*self.rate, 5] = 0
        self.assertEqual(lens.describe_comparison(a, b, self.rate, 20), [
            {"role": "drums", "quieter": "B", "from_lead_s": 21, "to_lead_s": 22}
        ])
        self.assertEqual(lens.describe_comparison(a, a, self.rate, 20), [])

    def test_clutter_and_a_second_vocal_are_independent(self):
        a = self.clean()
        b = a.copy()
        b[:, 10] *= 4
        b[:, 4] = a[:, 7] * .6
        first, second = [lens.examine(x, self.rate) for x in (a, b)]
        self.assertGreater(first["vocal_presence_margin_median_db"] - second["vocal_presence_margin_median_db"], 10)
        self.assertLess(first["lead_voice_relative_to_routed_db"], -70)
        self.assertGreater(second["lead_voice_relative_to_routed_db"], -6)

    def test_low_end_antiphase_is_visible_even_with_unchanged_stereo_power(self):
        a = self.clean()
        b = a.copy()
        b[:, 1] -= 2 * b[:, 6]
        first, second = [lens.examine(x, self.rate) for x in (a, b)]
        self.assertAlmostEqual(first["low_band_mono_fold_delta_db"], 0, places=4)
        self.assertLess(second["low_band_mono_fold_delta_db"], -12)

    def test_a_pitch_comparison_reports_an_unrelated_drum_change(self):
        drum = {"stemType": "drums", "atSeconds": 77, "donorEntryOffsetMs": 23000, "passageShift": 0}
        vocal = {"stemType": "vocals", "atSeconds": 81.3, "donorEntryOffsetMs": 2694, "passageShift": -2}
        a = {"before": [drum, vocal]}
        b = {"before": [{**drum, "donorEntryOffsetMs": 99000}, {**vocal, "passageShift": -4}]}
        self.assertEqual(set(lens.route_difference(a, b)), {"drums", "vocals"})
        b["before"][0] = {**drum, "toStemAssetId": "new disposable DB ID"}
        self.assertEqual(set(lens.route_difference(a, b)), {"vocals"})

    def test_voice_attack_diagnostic_responds_to_a_smoothed_envelope(self):
        t = np.arange(6 * self.rate) / self.rate
        carrier = np.sin(2 * np.pi * 2300 * t)
        bursts = sum(np.exp(-abs(t - start) / .015) for start in np.arange(.2, 5.8, .35))
        smooth = sum(np.exp(-abs(t - start) / .12) for start in np.arange(.2, 5.8, .35))
        self.assertGreater(lens.attack_contrast_db(.2 * carrier * bursts, self.rate),
                           lens.attack_contrast_db(.2 * carrier * smooth, self.rate))

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg loudness analyzer is not installed")
    def test_level_match_attenuates_the_louder_version_without_limiting(self):
        a = self.clean()
        (aa, bb), original, common = lens.match_levels(a, a * 2, self.rate)
        self.assertAlmostEqual(original[1] - original[0], 6.02, places=1)
        self.assertLessEqual(common, original[0])
        self.assertLess(abs(lens.power_db(aa[:, :2]) - lens.power_db(bb[:, :2])), .05)


if __name__ == "__main__":
    unittest.main()
