import importlib.util
import tempfile
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("instruments_fit", Path(__file__).with_name("instruments-fit-regression.py"))
FIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FIT)


class InstrumentsFitRegressionTests(unittest.TestCase):
    def run_case(self, defect=None, after_origin=0.0):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        before = FIT.make_capture(root / "before.pcm", "before")
        after = FIT.make_capture(root / "after.pcm", "after", defect, after_origin)
        return FIT.check(before, before.with_suffix(".pcm"), after, after.with_suffix(".pcm"))

    def test_recovered_instruments_same_bass_and_preserved_break_pass(self):
        report = self.run_case()
        self.assertTrue(report["pass"])
        self.assertEqual(report["bass_choice"], "bass-source-constant")
        self.assertGreater(report["instruments_after_active_rms"], 0.03)
        self.assertLess(report["instruments_shared_break_rms"], 0.003)

    def test_filling_intentional_break_fails_with_layer_and_interval(self):
        with self.assertRaisesRegex(ValueError, r"Instruments fills intentional shared break over lead 8\.0-10\.0 s"):
            self.run_case("break-fill")

    def test_dropping_another_layer_fails_with_layer_and_interval(self):
        with self.assertRaisesRegex(ValueError, r"drums layer changed/dropped over lead 4\.0-6\.0 s"):
            self.run_case("other-layer-drop")

    def test_changing_saved_bass_choice_fails(self):
        with self.assertRaisesRegex(ValueError, r"bass choice/placement changed .*sourceId"):
            self.run_case("bass-choice")

    def test_500ms_bass_offset_change_fails(self):
        with self.assertRaisesRegex(ValueError, r"bass choice/placement changed .*donorEntryOffsetMs"):
            self.run_case("bass-offset")

    def test_saved_bass_pitch_change_fails(self):
        with self.assertRaisesRegex(ValueError, r"bass choice/placement changed .*pitchSemitones"):
            self.run_case("bass-pitch")

    def test_different_recorder_origins_align_on_the_same_lead_clock(self):
        report = self.run_case(after_origin=0.25)
        self.assertEqual(report["audio_clock_origins_s"], [0.0, 0.25])


if __name__ == "__main__":
    unittest.main()
