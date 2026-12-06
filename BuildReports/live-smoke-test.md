# Hosted player smoke test

Date: 2026-12-06 (Asia/Dubai)

## Target and deployment

- Play URL: https://kjah8273.github.io/kammelna-web/
- Repository: https://github.com/KJah8273/kammelna-web
- Published player commit: `65812faa09eac8aed772e998e87bc1ffbe2cbcfa`
- Deployment: https://github.com/KJah8273/kammelna-web/actions/runs/47683342529
- Deployment result: **success**, including artifact validation and Pages upload.
- Browser: connected desktop Brave, normal viewport; observed game canvas was
  1440 by 895 pixels during play. No device emulation was applied.

This was direct interaction with the hosted Unity WebAssembly player. It is
separate from the Node artifact checker, and does not establish that the newer
C# source changes were compiled.

## Observed results

| Check | Observation | Result |
| --- | --- | --- |
| Loading | The progress overlay disappeared and the actual Unity menu rendered with the recovered logo and artwork. | Passed |
| New game | The Play Baloot button opened the table and dealt the auction hand. | Passed |
| Bidding | A Sun bid was accepted and a complete eight-card hand was dealt. | Passed for the observed path |
| Human input and bots | Playing the nine of spades placed it on the table; a bot responded with the king of spades. Subsequent Hokom play also progressed through bot turns. | Passed |
| Legal card handling | A disabled card did not advance play. A raised legal card did advance the same position. | Passed for the observed position |
| Save after reload | The menu showed Resume after a full page reload. Selecting it restored the Hokom match, which remained playable. | Passed |
| Round completion | A Hokom hearts hand progressed to an empty human hand and the round-result panel. | Passed |
| Score display | The result panel showed 0 for the player's team and 18 for the opponents, with card points 86/76 and declarations 2/0. | Display and progression verified; complete scoring parity not asserted |
| Next round | Continue opened round 2 bidding, preserving the 0-18 match score. | Passed |
| Final menu | Returning to the menu exposed Resume for round 2. | Passed |
| Console errors | The browser error-level log query returned an empty list after the tested sequence. | No captured error-level messages |

The live tab was left at the menu for the user, with the test match resumable.

## Non-blocking observations

The captured console included Unity's deprecation warning for manual
`JS_FileSystem_Sync()` and informational messages saying the length of a sound
was requested before it loaded. These did not prevent the observed save/reload
or gameplay sequence. Audible output was not independently verified.

An early shared-browser observation changed from the initial Sun table to a
fresh Hokom hand between commands. That transition was not reproduced as an
automatic engine reset. Source inspection found no timer-driven reset during
active play. The initial Sun interaction is therefore counted only as a bid
and card-play check; the subsequently resumed Hokom hand supplies the recorded
round-completion evidence. No claim is made about the cause of the transition.

## Scope limits

- The four compiled player artifacts remain byte-for-byte identical to the
  supplied Unity build. The updated HTML launcher is deployed, but the newer
  C# gameplay, Arabic rendering, audio-mute, save-validation and icon changes
  remain pending a licensed Unity rebuild.
- One Hokom hand and the next deal were observed. A complete match to 152 points,
  all bidding/declaration branches and original-rule parity were not verified.
- This was desktop Brave. No physical iPad or mobile Safari test was performed.
- The port remains a reconstructed offline Baloot game using recovered assets
  and data. Original accounts, purchases and online multiplayer are not present.
- The test does not prove offline reopening, performance on other devices, or
  absence of every possible runtime error.

## File integrity evidence

The initial repository tree `a97bd01a87e57b038000c26c1532a311090a120a`
matched the locally constructed tree of all 224 uploaded files. Each binary
upload's Git blob SHA matched its local file. The packed WebAssembly was
restored and checked in the successful deployment workflow before publication.

| Runtime file | Bytes | SHA-256 |
| --- | ---: | --- |
| WebGL.wasm | 30,010,986 | `c53df8771b9723e121af4f5c824d69a40e8542447f238420ded35bedc9ed8835` |
| WebGL.data | 8,435,441 | `a8b31968f2e76e662a90717626031494340423d1f643369ac8bbba7021854e1b` |
| WebGL.loader.js | 26,982 | `8b76944081ba7619a65a55d2bf4c2be60f3805126adabbf570583cbd2427d953` |
| WebGL.framework.js | 421,556 | `686353fadd2176513b59321f22fb539c0824fe64ef1d7866f90dd400bcd6411b` |
