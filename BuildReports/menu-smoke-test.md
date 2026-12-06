# Original-art menu browser verification

Verified on **6 December 2026**, against commit
`18205ecb5bf4aca20a0d3932f7c8d2a34ab1a77f`.

- Published game: <https://kjah8273.github.io/kammelna-web/>
- Successful browser check and Pages deployment:
  <https://github.com/KJah8273/kammelna-web/actions/runs/47687441846>
- Exact machine-readable result: [menu-live/report.json](menu-live/report.json)
- Reference: the user's supplied portrait menu photograph, 709 × 1536 pixels.

## Environment and result

**All nine integration steps passed.** GitHub Actions' installed Chrome
158.0.8127.88 ran the actual supplied Unity WebGL player with WebGL 2 and ANGLE
SwiftShader, in a fresh browser profile with the Chromium sandbox enabled.
No browser was downloaded. The ordinary software-renderer configuration worked;
the test's CI-only explicit SwiftShader fallback was not needed.

The check used a local HTTP server serving the same checked-in `Builds/WebGL`
files that the successful workflow then deployed. This is real browser and
Unity execution, separate from the 26 static artifact/launcher checks and the
10 mocked bridge checks. The new browser check does not compile Unity source.

| Scenario | Observed result |
| --- | --- |
| Initialization | Real Unity instance reached ready; original-art lobby and images loaded. |
| Play | `Play Button.Press` opened the actual bidding table with five cards. |
| Home | `Kammelna Application.ReturnToMenu` saved the game and restored the HTML lobby. |
| Resume in the same session | `Resume Button.Press` returned to the saved game. |
| Local profile | Edited Arabic name persisted after a full page reload. |
| Resume after reload | The real saved game resumed through Unity's retained resume-button callback. |
| Rules | Arabic rules dialog opened and closed; local test name was restored to guest. |
| Missing WebGL 2 | Error screen provided a return-to-menu action; Play explained the persistent failure and offered reload. |
| Runtime errors | No browser exceptions, Unity SendMessage receiver errors, console errors, or failed runtime asset downloads were recorded. |

The separate graphics-capability launch step makes nine recorded steps in the
JSON result. The saved-game hint in browser storage is only a hint: the bridge
still invokes Unity's real saved-game button and reports a missing receiver.
It does not turn a failed resume into a new game.

## Visual inspection

The captured images were downloaded from the successful Actions run. Their
SHA-256 values were checked against the test report. The menu, actual game,
and after-reload game screenshots were visually inspected.

- [Portrait home menu](menu-live/01-lobby-portrait.png)
- [Game after Play](menu-live/02-game-start.png)
- [Canvas only](menu-live/03-game-canvas.png)
- [Game after same-session resume](menu-live/04-resumed-game.png)
- [Game after reload and resume](menu-live/05-game-after-reload.png)
- [Rules dialog](menu-live/06-rules-dialog.png)
- [Home with the resume control](menu-live/07-lobby-final.png)
- [Graphics limitation dialog](menu-live/08-graphics-unavailable-dialog.png)

The new-game and after-reload pictures show the same King of Clubs offer and
same five-card hand: Nine, Ten and Queen of Spades, Ten of Hearts and Jack of
Diamonds. This supports the saved-state continuation result; a visible canvas
alone would not prove that a game had resumed.

The restored home screen follows the reference's header, profile, central Play
button, side controls, tournament section and bottom navigation. Original assets
and fonts supply the visible artwork. The exact wooden tournament promotion and
silver title were not found in the provided recovery files; that area uses a
recovered panel and text. Guest data and unavailable online features are labelled
honestly rather than copying the photograph's account balances, notification
counts or tournament date.

After deployment, the public URL was also opened in the available cloud browser.
That browser lacks WebGL 2. Its error-to-menu path successfully displayed the live
restored menu at the desktop viewport. It could not provide gameplay verification;
the successful Chrome CI execution provides the new-menu gameplay evidence above.

## Limits

This update restores the browser home menu around the supplied offline player.
All four compiled Unity artifacts remain identical to the supplied build. The
full original in-game controls, score panels, tablet scene, online services and
pending C# fixes are not newly compiled or restored by this change.

The earlier [desktop Brave smoke test](live-smoke-test.md) completed one Hokom
round and observed scoring, the next deal and save/resume in the supplied player.
This new check specifically verifies the new lobby and its game transition. It
does not establish complete rule parity, a completed full match, or physical
phone/iPad compatibility.
