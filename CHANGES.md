# Continuation changes

## 2026-12-07: reference table layout and connection recovery

- Reworked the browser table around the observed gray reference surround,
  compact session sidebar, larger card fan and recovered bottom tray. The wide
  layout now includes a 1024 × 768 iPad-sized viewport.
- Added working tray controls for sound, help/chat, scores and settings. Legal
  bidding actions and card confirmation take the tray's action slot when needed.
- Recovered nine original victory/loss sprites from the supplied Unity export,
  with atlas hashes and prefab provenance. The final result uses the original
  gold/red score ribbon, stacked team panels and a full-screen blurred backdrop.
- Added both teams' names and portraits and cumulative match scores to the result
  panel. Online turn rings use the real
  server deadline; practice retains its untimed turns.
- Recover up to two explicit temporary authentication failures while retaining
  the saved identity. Expired credentials and uncertain anonymous network
  failures are still reported without creating a replacement guest.
- Fixed card taps moving away from the contact point because generic button
  press styling overrode the fanned-card transform. Touch selection keeps the
  card stable; mouse hover retains its preview lift.
- Expanded the real browser gates with exposed card touch regions, desktop and
  tablet sidebar checks, all five result-panel sizes and narrowly verified
  authentication recovery. HTTP failures remain recorded in the evidence.
- This is a browser interface release. It retains the compiled Unity player
  and its original manifest; it does not claim a new C# or native build.

## 2026-12-07: rebuilt online player published

- Unity Build Automation #2 compiled source `bfe2691` with 426 passing Editor
  checks. The complete supplied archive was validated and imported, including
  all 101 manifest-listed artifact hashes and 27 package checks.
- Release `269ce1c` passed both browser gates and deployed to
  [GitHub Pages](https://kjah8273.github.io/kammelna-web/) at 17:04:51 UAE time.
- Final public HTTPS review matched all 101 exported response bodies and the
  build manifest against their approved byte lengths and SHA-256 hashes,
  including the complete native WebAssembly and Unity data files.
- The offline browser gate passed all ten steps, including native wallpaper
  application, local play, save/resume and persistence across page reload.
- The online gate passed all seven recorded steps. Four isolated guest
  identities, including two compiled Unity clients, completed one trick with
  distinct private hands and actual native card clicks. The test added no
  completed or ranked games; all four guests left its temporary room.
- The release includes named/password rooms, friends and chat, rankings,
  separate offline practice and five recovered wallpapers. Original app
  accounts and complete original-game rule parity are not restored.
- The verification reports and all sixteen screenshots are retained in
  [the build #2 evidence directory](BuildReports/browser-build-2/README.md).
  Public-file verification and the current machine-readable state are recorded
  there and in [checkpoint-status.json](checkpoint-status.json).

The browser evidence uses Chrome/SwiftShader and CI-hosted release files with
the real Unity backend. A complete online match and physical iPad/Safari play
remain unverified. At that checkpoint, a fresh check in the user's connected Brave browser could
not run because the browser connection was unavailable.
The 26 pinned build-time sprite metadata exceptions remain documented in the
[build/import record](BuildReports/cloud-build-2.md).

## Historical checkpoint: 2026-12-06

The following notes describe the earlier supplied player and source checkpoint.
Their rebuild and verification limitations have been superseded only to the
extent documented in the release entry above.

### Published and tested on GitHub Pages

- Uploaded the Unity project, recovery reports, and existing compiled player to
  `KJah8273/kammelna-web`; all 224 initial files matched the prepared Git tree.
- Added automatic Pages publication with checksum-verified WASM restoration and
  the existing 25-check validation gate. The first deployment succeeded.
- Tested the live game in desktop Brave: startup, bidding and human card input,
  bot progression, a completed Hokom round, score display, and the next deal.
- Verified that a saved match survives a page reload and can be resumed.
- Recorded the exact scope and remaining limitations in
  `BuildReports/live-smoke-test.md`.

### Present in the included browser page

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

### In source at that checkpoint; then required Unity rebuild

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

### Recovery work completed

- Compared the repeated partial archives against their full versions.
- Audited exported dummy scripts and partial ILSpy methods.
- Retrieved the original XAPK, matched its metadata, and verified six original
  native game-data tables through ELF load mappings.
- Recorded original asset lineage and remaining reconstructed behavior.
- Included reproducible native verification and icon extraction tools.

### Verification limits at that checkpoint

The 25 passing web checks are static/package and simulated-launcher checks.
The local HTTP test checks responses and MIME types. Neither is a rendering or
gameplay test. A separate live desktop Brave smoke test now covers actual play
of the supplied player. No Unity/C# tests were executed or new Unity player
produced here. Rebuild and test actual play before treating the source changes
as integrated.
