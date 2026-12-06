# Continuation changes

This is a development checkpoint prepared on 2026-12-06.

## Published and tested on GitHub Pages

- Uploaded the Unity project, recovery reports, and existing compiled player to
  `KJah8273/kammelna-web`; all 224 initial files matched the prepared Git tree.
- Added automatic Pages publication with checksum-verified WASM restoration and
  the existing 25-check validation gate. The first deployment succeeded.
- Tested the live game in desktop Brave: startup, bidding and human card input,
  bot progression, a completed Hokom round, score display, and the next deal.
- Verified that a saved match survives a page reload and can be resumed.
- Recorded the exact scope and remaining limitations in
  `BuildReports/live-smoke-test.md`.

## Present in the included browser page

- Missing or timed-out loader errors, startup failures and lost graphics contexts
  now display a usable error panel and reload action.
- Long loading shows a retry option without falsely declaring failure.
- Progress ignores invalid/regressing values and remains accessible.
- Safe-area padding and a bounded high-DPI rendering scale reduce avoidable
  canvas rendering demand on tablets.
- Fullscreen is offered only when supported.
- The loading page accurately distinguishes playing an already loaded offline
  game from reopening the page without a connection.
- A Python local server supplies the correct MIME types; Start-WebGL.cmd launches it.

The four compiled Unity artifacts are byte-for-byte unchanged from the upload.

## In source; requires Unity rebuild

- Four aces in Sun/Ashkal scores 40 declaration points, not the previous
  inconsistent 80 in an ordinary successful hand.
- Five-card sequence-100 declaration priority and earned Hokom baloot on a sweep.
- Original readable second-round Hokom AI acceptance predicates restored.
- Saved-game phase, turn, deck, trick, array and random-state validation.
- Arabic-Indic/Persian number order, lam–alef joining and mixed-script handling.
- Logical wrapping before visual Arabic ordering, using the recovered fonts.
- Muting stops in-progress effects.
- Original Hokom suit chooser icons traced to the recovered phone scene.
- Existing test report failure flags are preserved; targeted gameplay/UI
  regressions are added.
- Exact-editor/module/platform preflight, both test suites, artifact validation
  and a source/build hash manifest are part of the Unity build command.

## Recovery work completed

- Compared the repeated partial archives against their full versions.
- Audited exported dummy scripts and partial ILSpy methods.
- Retrieved the original XAPK, matched its metadata, and verified six original
  native game-data tables through ELF load mappings.
- Recorded original asset lineage and remaining reconstructed behavior.
- Included reproducible native verification and icon extraction tools.

## Verification limits

The 25 passing web checks are static/package and simulated-launcher checks.
The local HTTP test checks responses and MIME types. Neither is a rendering or
gameplay test. A separate live desktop Brave smoke test now covers actual play
of the supplied player. No Unity/C# tests were executed or new Unity player
produced here. Rebuild and test actual play before treating the source changes
as integrated.
