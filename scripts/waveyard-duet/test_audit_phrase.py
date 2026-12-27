import unittest
from audit_phrase import compare

def row(s,e,v,n=8):
    return dict(startMs=s,endMs=e,attacks=n,verdict=v,evidence=dict(deviationSpreadMs=45))
def r(name, phrases, **kwargs):
    return dict(id=name, measuredBpm=120,diagnostics=dict(gridUsable=True),
                phrases=phrases,recommendations=[],**kwargs)
class TestContrast(unittest.TestCase):
    def test_native_warning_protected(self):
        n=r("native",[row(1000,4000,"crowded")])
        c=r("candidate",[row(1400,4700,"crowded")])
        a=compare(n,c,300,1.1)
        self.assertEqual(a["counts"],{"present-in-native":1})
        self.assertFalse(a["automaticEditsAllowed"])
    def test_candidate_only_not_edit(self):
        n=r("native",[row(1000,4000,"aligned")])
        c=r("candidate",[row(1400,4700,"misplaced")])
        self.assertEqual(compare(n,c,300,1.1)["counts"],{"candidate-only-review":1})
    def test_split_and_single_attack_abstain(self):
        n=r("native",[row(1000,4000,"aligned"),row(6000,7000,"aligned",1)])
        c=r("candidate",[row(1400,2800,"misplaced"),row(6900,8000,"crowded",1)])
        self.assertEqual(compare(n,c,300,1.1)["counts"],{"unverified":2})
    def test_invalid_clock(self):
        with self.assertRaises(ValueError): compare({}, {},0,0)
if __name__=="__main__":unittest.main()
