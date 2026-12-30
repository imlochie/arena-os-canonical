# Verified local stem recovery after native clock disagreement

Scope: normal local original player at unity tempo and key, visible active
idle deck, neither a preview, saved blend, staged transition nor parked
original. Default-Off preference is unchanged. The existing strict native
clock authority guard must first stop the bank and preserve the last verified
cue. An exact, source-bound, complete local original bank may automatically
retry once using shared PCM, without guessing offsets, seeking individual
decoders, freezing existing donor decisions or preempting healthy playback.
Cancellation and lost verification remain fail closed. No universal or
seamless-recovery claim: actual sound may have advanced further than the
last independently accepted cue, so a short repeat is possible.

Independent generated WebKit PCM checks:
- Four actual audible native roles before injected staircase, no exact reads;
  strict guard stopped at 701 ms, last verified cue 1.600 s. Verified exact
  shared recovery: 77 × 2,048 simultaneous frames, shared offset zero,
  peak error approximately 1.833e-9, minimum RMS 0.0431. 24 bounded ranges.
  Existing isolation, independent donor audibility and editable Studio passed.
- Six actual native roles, strict guard stop 668 ms, cue 1.720 s; same
  77 windows, zero offset and sample error, 36 bounded ranges. Existing
  donor and Studio path passed.
- Actual verified HTTP 422 source refusal: no sound resumed, explicit
  retry succeeded. Delayed-range user cancellation aborted and stayed
  silent; explicit retry succeeded. Unverified capability: zero automatic
  exact reads and safe stop.
- Saved pending donor (no buffer scheduled at injection) resumed by
  the independent donor graph; 8/8 measured actual 230 Hz windows.
  Final rerun stopped **before fault injection** on real native audio
  dropout despite close DOM clock reports. The strict control was not
  relaxed and the earlier success does not erase this native failure.
- Narrow idle/parked phase guard web types and healthy Off native
  control passed; no automatic preemptive switch. Generic native
  playback can still be unreliable under unanimous decoder reports.

The hosted workflow adds six generated local fault controls and retains
all ordinary native browser and timing matrix assertions. Failure of
either group still fails the job, even if a later group succeeds.
Hosted verification remains outstanding for this revision. No real-song
musical parity conclusion follows from these transport tests.
