"""Regression tests for the layered browser capture gate (stdlib only)."""
from array import array
import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location(
    "verify_layered_capture", Path(__file__).with_name("verify-layered-capture.py")
)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


class CaptureChecks(unittest.TestCase):
    def fixture(self, *, empty_fill=False, second_voice=False, restored=True, clipped=False, brief_voice=False,
                instruments=False, missing_instruments=False, doubled_instruments=False, moved_instruments=False,
                instrument_gap=False, bass_gap=False, expected_levels=()):
        rate = 8000
        capture = {
            "start": 0,
            "restore": 5.9,
            "obs": {
                "rate": rate, "began": 0,
                "traces": [["d", 0, True], ["b", 1, True], ["v", 2, True]],
                "donors": [{"time": .2, "when": 3.8, "context": 3}],
            },
            "before": [
                {"stemType": "drums", "id": "d"},
                {"stemType": "bass", "id": "b"},
                {"stemType": "vocals", "atSeconds": 1, "id": "v"},
            ],
            "after": [{"stemType": "drums", "id": "d"}, {"stemType": "vocals", "id": "v", "atSeconds": 1}],
            "changes": [{"method": "DELETE", "status": 200 if restored else 500}],
        }
        if instruments:
            capture["lanes"] = 11
            capture["obs"]["frames"] = [800, 1600, 2400]
            capture["obs"]["donors"].insert(0, {"time": 0, "when": 0, "context": 0})
            capture["obs"]["traces"].append(["i", 3, True])
            other = {"stemType": "other", "id": "i", "donorEntryOffsetMs": 2100}
            capture["before"].append(other)
            capture["after"].append({**other, "donorEntryOffsetMs": 2700 if moved_instruments else 2100})
        data = array("f")
        for i in range(6 * rate):
            sound = .07 if i % 24 < 12 else -.07
            drums = sound if 1.25 <= i / rate < 1.5 and not empty_fill else 0
            mix = 1 if clipped and 1.25 <= i / rate < 2.5 else sound
            voice = sound if not brief_voice or 1.25 <= i / rate < 1.45 else 0
            gap = 3 <= i / rate < 3.5
            bass = 0 if bass_gap and gap else sound
            data.extend([mix, mix, 0, 0, sound if second_voice else 0, drums, bass, voice, sound])
            if instruments:
                other = 0 if missing_instruments or (instrument_gap and gap) else sound
                data.extend([sound if doubled_instruments else 0, other])
        return checker.verify(capture, data, (1.25, 5.75), [(1.25, 1.5)], [(1.5, 2.25)], True,
                              expected_levels=expected_levels)

    def test_reference_clock_uses_frame_stamps_and_the_immediate_donor_not_the_vocal(self):
        def make(context):
            return {"start": 58.5, "obs": {"rate": 8000, "frames": [4000, 4800, 5600], "donors": [
                {"time": 58.51, "when": 0, "context": context},
                {"time": 67.9, "when": 9, "context": 8},
            ]}}
        reference = make(.5)
        candidate = make(.85)
        self.assertAlmostEqual(checker.relative_capture_correction(candidate, reference), -.35)
        candidate["obs"]["frames"][2] += 1
        with self.assertRaises(ValueError):
            checker.relative_capture_correction(candidate, reference)

    def test_expected_fill_rest_and_restore_are_observed(self):
        result = self.fixture()
        self.assertTrue(result["technical_pass"], result["errors"])
        self.assertEqual(result["listening_verdict"], "not measured")

    def test_a_four_role_pass_requires_isolated_instruments_and_preserved_placement(self):
        self.assertTrue(self.fixture(instruments=True)["technical_pass"])
        for options, expected in (
            ({"missing_instruments": True}, "Routed Instruments were not sustained"),
            ({"doubled_instruments": True}, "Original Instruments were not at least"),
            ({"moved_instruments": True}, "Bass Restore did not persist"),
        ):
            with self.subTest(options=options):
                result = self.fixture(instruments=True, **options)
                self.assertFalse(result["technical_pass"])
                self.assertTrue(any(error.startswith(expected) for error in result["errors"]), result["errors"])

    def test_a_short_supported_window_cannot_hide_in_a_passing_phrase_average(self):
        for role, gap in (("bass", "bass_gap"), ("instruments", "instrument_gap")):
            with self.subTest(role=role):
                self.assertTrue(self.fixture(instruments=True, **{gap: True})["technical_pass"])
                level = checker.parse_level_window(f"{role}:3:3.5:-40:0")
                good = self.fixture(instruments=True, expected_levels=[level])
                self.assertTrue(good["technical_pass"], good["errors"])
                bad = self.fixture(instruments=True, expected_levels=[level], **{gap: True})
                self.assertFalse(bad["technical_pass"])
                self.assertFalse(bad["expected_role_windows"][0]["pass"])
                self.assertIn(f"Expected {role}", bad["errors"][0])

    def test_a_measured_rest_is_not_a_required_note(self):
        level = checker.parse_level_window("bass:3:3.5:-140:-52")
        self.assertTrue(self.fixture(bass_gap=True, expected_levels=[level])["technical_pass"])
        self.assertFalse(self.fixture(expected_levels=[level])["technical_pass"])
        with self.assertRaises(ValueError):
            self.fixture(expected_levels=[checker.parse_level_window("instruments:3:3.5:-40:0")])
        with self.assertRaises(checker.argparse.ArgumentTypeError):
            checker.parse_level_window("bass:3:3.5:nan:0")

    def test_role_window_cannot_count_audio_outside_the_saved_route(self):
        for value in ("vocals:0.25:0.5:-140:-52", "bass:5.8:5.95:-40:0"):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "saved cue and before Restore"):
                self.fixture(expected_levels=[checker.parse_level_window(value)])

    def test_a_brief_vocal_tick_is_not_a_sustained_phrase(self):
        result = self.fixture(brief_voice=True)
        self.assertFalse(result["technical_pass"])
        self.assertIn("Routed vocal was not sustained through the chosen phrase", result["errors"])

    def test_checked_failures_cannot_be_hidden_by_a_correct_handoff(self):
        result = self.fixture(empty_fill=True, second_voice=True, restored=False, clipped=True)
        self.assertEqual(result["handoff_error_ms"], 0)
        self.assertFalse(result["technical_pass"])
        self.assertEqual(len(result["errors"]), 5)
        self.assertIn("Routed drums were missing over a phrase not annotated as a drum rest", result["errors"])


if __name__ == "__main__":
    unittest.main()
