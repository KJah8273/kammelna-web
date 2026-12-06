# Kammelna browser port

**Play online:** [kjah8273.github.io/kammelna-web](https://kjah8273.github.io/kammelna-web/)

**Repository:** [KJah8273/kammelna-web](https://github.com/KJah8273/kammelna-web)

## Current status

This repository continues the supplied Unity project using the original 3.10.1
XAPK and recovery files. It contains updated Unity source, recovered suit icons,
an improved browser page, reproducible recovery tools and verification reports.

**The included `.wasm`, `.data`, loader and framework are the previously supplied
compiled player. Only their hosting HTML has been updated. The C# fixes and new
suit icons require a full Unity rebuild before they appear in the browser.**

No new Unity player was compiled in this environment. Unity and a standalone
C# compiler were unavailable. **The supplied player is now deployed and has
passed a live desktop Brave smoke test**, including a completed Hokom round,
round scoring, the next deal, and save/resume across a page reload.
A physical iPad play test has not been completed. The current scope is a local
Baloot reconstruction; the complete original Android client has not been restored.

The successful [Pages deployment](https://github.com/KJah8273/kammelna-web/actions/runs/47683342529)
published commit `65812faa09eac8aed772e998e87bc1ffbe2cbcfa`.
See [the live test record](BuildReports/live-smoke-test.md) for observations and limits.

## Automatic GitHub Pages deployment

The Pages workflow in `.github/workflows/pages.yml` validates and publishes the
contents of `Builds/WebGL` to the play URL above. It runs automatically when
changes to that folder, the web preparation/check scripts, or the workflow reach `main`.

The large WebAssembly file is stored as `Build/WebGL.wasm.gz` to fit the connected
upload service's request limit. The workflow restores `WebGL.wasm` and verifies
its recorded size and SHA-256 before publishing. Browsers receive the original
uncompressed file; no special compression headers or player changes are required.
The local Python launcher performs the same restoration automatically.

The deployment currently uses the **supplied existing compiled player plus the
updated hosting shell**. GitHub Actions does not compile Unity C# in this workflow.
The gameplay, Arabic UI, and recovered-icon source updates require a licensed
Unity rebuild. After a new build, `python tools/prepare-webgl.py --pack` refreshes
the stored WebAssembly file and its checksum. Committing the generated WebGL files
to `main` then publishes the rebuilt game automatically.

Opening the hosted play URL requires no local server, editor installation, or
download of the Unity project.

## Build the updated Unity source on Windows

The repository root is the Unity project directory. These build steps produce a
new player containing the pending C# and resource changes.

1. Clone or download this repository.
2. Use **Unity 6000.3.8f1**, with a valid Unity license and **Web Build Support** installed.
3. Close this project in Unity if using the command below.
4. Open PowerShell in the repository root, then run:

```powershell
& .\tools\build-webgl.ps1
```

For an editor outside the default Unity Hub location:

```powershell
& .\tools\build-webgl.ps1 -UnityPath 'D:\UnityEditors\6000.3.8f1\Editor\Unity.exe'
```

Or open the project in Unity, switch **File → Build Profiles → Web**, then use
**Kammelna → Build WebGL**. The build runs the gameplay and UI regression suites,
checks the generated artifacts and writes a source/build hash manifest.

See `tools/BUILD_WEBGL.md` for full details. Logs and test reports go to
`BuildReports`. The output folder is `Builds/WebGL`.

## Run the browser version locally

With Python 3 installed, double-click **Start-WebGL.cmd**. It starts a server
only on this computer and opens the game in your browser. Keep its terminal
window open while playing. This launcher works with the included old player,
or with the updated player after a successful Unity build.

On other systems, or from a terminal:

```text
python tools/serve-webgl.py --open
```

If port 8000 is occupied, add `--port 8001`. Other static HTTP/HTTPS hosts can
serve the entire `Builds/WebGL` folder after `python tools/prepare-webgl.py`.
Serve `.wasm` as `application/wasm` and
`.data` as `application/octet-stream`. Opening `index.html` directly from the
filesystem is not supported by this Unity build.

The current game runs locally against bots. It does not implement original
accounts, purchases or online multiplayer. Loaded gameplay does not require
an online match server; offline reopening of the page is not guaranteed.

## Source changes in this update

- Correct four-aces declaration scoring to 40 match points in Sun/Ashkal.
- Correct sequence-100 declaration priority and retain earned baloot on the
  successful bidder's Hokom sweep.
- Restore readable original second-round Hokom bidding predicates, including
  an ace/jack/nine trump group without an invented off-suit-points condition.
- Reject malformed saved states, impossible turns/tricks and a zero random
  state that could otherwise stall a future shuffle. The save layout is unchanged.
- Preserve Arabic-Indic and Persian number order, correct lam–alef joining,
  handle mixed-script brackets/emoji, and wrap logical text before display ordering.
- Stop ongoing sound effects when muting.
- Recover the original phone Hokom suit icons from their scene/atlas references.
- Improve loader errors, retry controls, slow-loading feedback, safe-area layout
  and rendering resolution on high-DPI tablets.
- Add a build gate, reproducible checks and explicit provenance documentation.

## What was actually verified

| Verification | Result | Scope |
| --- | --- | --- |
| Original XAPK metadata | Exact match to recovery metadata, version 39 | Original input identity |
| Six original native tables | All match the port's rank/points/declaration/team data | Data verification, not full algorithm parity |
| Recovered suit icons | Four original scene-to-sprite-to-atlas mappings verified | Source assets; require Unity rebuild |
| Audio provenance | Seven exact OGG matches, eight WAVs with exact audio payloads | WAV header length fields were repaired earlier |
| Browser artifact and launcher checks | 25 passed, zero failed | Static integrity and simulated launcher control flow |
| Local HTTP server | Correct MIME types and expected missing-file responses | HTTP serving, not browser gameplay |
| Python helpers | Syntax checked; native verifier and icon recovery executed | Relevant local tools |
| New Unity gameplay/UI tests | Added and source-reviewed, not executed here | Unity rebuild required |
| GitHub Pages deployment | Successful; supplied artifacts validated in CI | Publishes the existing player, not a Unity source rebuild |
| Hosted browser gameplay | Passed desktop Brave smoke test: startup, bidding, play, Hokom round result, next deal | One round; not a full match or complete rule-parity test |
| Hosted save/resume | Saved match remained available after page reload and resumed | Observed in desktop Brave |
| Physical iPad gameplay | Not tested | Target-device validation remains required |

`BuildReports/web-check.json` explicitly records that the supplied WASM was
validated and compiled by Node/V8 without instantiation. This is **not** a
Unity source compilation or a gameplay test.
The separate `BuildReports/live-smoke-test.md` records actual browser interaction
with the published player on 2026-12-06.

## Original recovery evidence

All 5,372 exported C# files in the AssetRipper project are `Dummy class.`
placeholders, including 1,997 in the game's assembly. The separate ILSpy output
contains useful constants and method fragments, but also unresolved native
loads/calls, invalid arithmetic and missing behavior. Its decompiler's method
percentage does not mean the original game source was fully recovered.

The original XAPK was retrieved separately. Its ARM64 `libil2cpp.so` and matching
metadata resolved the earlier missing-native-input issue. No original Android
binary or recovered DLL was executed; the native-table verification reads bytes through ELF
load-segment mappings. Full recovered inputs are not duplicated in this small
repository; keep the original XAPK and recovery archive separately for recovery work.

Read:

- `RecoveryReports/recovery-audit.md` — archive inventory and recovery limitations.
- `RecoveryReports/gameplay-provenance.md` — method-level evidence and reconstructed behavior.
- `RecoveryReports/native-verification.json` — exact original identities and native tables.
- `RecoveryReports/ui-provenance.md` and `ui-assets.json` — original graphics and remaining layout gaps.
- `RecoveryReports/audio-provenance.json` — sound payload comparisons.

## Reproduce the available checks

Requires Node for the first command, and Python for the others. Icon extraction
additionally requires Pillow. Python 3.10 or later is recommended for all helpers.

```text
node tools/check-webgl.mjs
python tools/verify-original.py PATH_TO_ORIGINAL.xapk --recovery PATH_TO_RECOVERY.zip
python tools/recover-ui-assets.py PATH_TO_RECOVERY.zip
```

`tools/update-web-shell.py` updates only the hosting HTML for the existing
uncompressed artifact names. It cannot compile C# or update Unity assets.
After a full Unity build, use its generated HTML and manifest together.

## Remaining work

Rebuild the updated Unity source and play a complete match in a desktop browser
and on the target iPad. Then restore and validate
the original advanced auction, open/closed Hokom/Ekkah rules, declaration
resolution and original bot orchestration.

The current UI remains a portrait 1080×1920 stage. The recovered original
tablet scene uses a wider 2560×1920 layout and has not been reinstated. The
recovery reports deliberately separate this gap from the restored artwork.
