# Unity Build Automation attempt 2

Source: `bfe2691965b82390eb82c2d1c5421a19b88b5b07`.
Target: `kammelna-webgl-online`; editor: Unity 6000.3.8f1.

The actual Unity pre-export gate passed all 426 checks:

| Suite | Checks | Failures |
| --- | ---: | ---: |
| Engine and recovered assets | 394 | 0 |
| Arabic UI | 19 | 0 |
| Online presentation | 13 | 0 |

The log recorded `KAMMELNA_ALL_TESTS_OK` and
`KAMMELNA_CLOUD_PRE_EXPORT_OK`. The invalid-JSON rejection log is produced by
the deliberate malformed-input test; that suite completed with zero failures.

This attempt includes the decoder fix for absent inline objects and literal
server fixtures covering waiting, bidding, pre-trick play, a completed trick,
and round end. It also checks that receiving a newer server view does not
unlock an action awaiting its own completion acknowledgement.

## Export result

WebAssembly export completed successfully. Unity's log recorded:

- `KAMMELNA_BUILD_MANIFEST`
- `KAMMELNA_CLOUD_POST_EXPORT_OK`

These export markers appeared at **2026-12-07 00:26:01 GST**
(2026-12-06 20:26:01 UTC in the build log). The post-export hook validates the
new player and bridge, copies the current Editor reports and writes the
source/output hash manifest. The dashboard lists a **28.55 MB ZIP**.

This establishes an actual Unity compile, successful Editor gates and cloud
export. Local import validation, native browser results and the successful
Pages deployment are recorded below.

## Archive receipt, validation and import

The original dashboard download redirected to
`prd-azure-eastus-01-cloud.plasticscm.com`. Brave displayed
`ERR_BLOCKED_BY_CLIENT`; the browser connection subsequently stopped responding.
The user subsequently supplied the build #2 ZIP. It has now been validated,
imported into `Builds/WebGL`, and packed for repository transport.

The 14,152,405-byte Unity data file exceeded the connector's 16 MiB request
limit after Base64 encoding. It is transported as an 8,787,840-byte gzip, with
a separate size/SHA-256 record. The WASM gzip is 7,993,278 bytes. Deployment
restores both originals and checks the unchanged Unity export manifest.

| Check | Result |
| --- | --- |
| Manifest-listed export artifacts | All 101 hashes match |
| Authored source comparison | 318 files matched, including 119 exact LF/CRLF equivalents |
| Build-rewritten settings | Six documented paths excluded from authored-byte comparison |
| Sprite importer metadata | 26 exact authored/build hash pairs recorded as build-specific exceptions |
| Web package checks | 27 passed, zero failed; static integrity and simulated launcher flow |
| Uncompressed WebAssembly size | 30,103,368 bytes |
| Packed WebAssembly size | 7,993,278 bytes |

WebAssembly SHA-256:

```text
f542a623e490e3fde4ad5f1fc464d3ca9342354313b12d2ef3f744c546341752
```

The [import report](cloud-build-2-import.json) records the complete source
comparison and exception lists. The [web check report](cloud-build-2-web-check.json)
records the 27 checks, including V8 compilation without player instantiation.
That package check validates the export manifest but does not repeat authored
source comparison; the separate import report supplies that evidence.

### Metadata verification limit

Unity rewrote 26 sprite importer `.meta` files during this exact build. Their
authored and manifest hashes are pinned in
[`tools/known-build-metadata.json`](../tools/known-build-metadata.json). The
corresponding PNG bytes, authored code and every manifest-listed exported
artifact were independently checked. However, the rewritten source `.meta`
bytes are not included in the ZIP. Their actual settings and semantic
equivalence to the authored metadata therefore are **not independently
verified**. These are explicit exceptions for this build's exact hash pairs,
not a general exemption for `.meta` files or a claim that all source bytes match.
The six build-rewritten settings paths are recorded separately in the report.

## Browser verification and successful publication

Release commit
[`269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f`](https://github.com/KJah8273/kammelna-web/commit/269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f)
passed both browser gates and deployed the rebuilt player to
[GitHub Pages](https://kjah8273.github.io/kammelna-web/) on
**7 December 2026 at 17:04:51 UAE time** (13:04:51 UTC).

- [Successful Actions run 47826230273](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273)
- [Verification/deployment job 146653159628](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273/job/146653159628)
- [Offline browser report](browser-build-2/menu/report.json)
- [Online browser report](browser-build-2/online/report.json)
- [Detailed native online smoke-test record](native-online-browser-smoke.md)

### Offline gate: 10/10 steps passed

The isolated Chrome check verified initialization, all five wallpaper choices,
Majlis selection and its actual native `SetWallpaper` command, opening offline
practice, Home/save, Resume, persistence of the save/profile/wallpaper across
reload, rules, and unavailable-WebGL handling. External requests were blocked;
the offline check created no online profiles.

### Online integration gate: 7/7 steps passed

Four isolated guest identities used the real Unity service: two ran the compiled
Unity player and two ran the service client without a Unity canvas. The
integration report also includes a separately identified mocked HTML workflow
scenario; its assertions are not counted as live service behavior.

The live scenarios verified:

- A private password room with four human seats and 20 distinct private cards
  across the initial five-card hands.
- A Sun bid using the actual Unity button's `Press` method and native callback.
  This bid was invoked through `SendMessage`, not a browser pointer click.
- Two actual card clicks, one in each native Unity client, with native action
  completion acknowledgements.
- The remaining two service clients submitting their permitted moves to finish
  one four-card trick. All four views agreed on version 6 with seven cards each,
  and both native clients acknowledged that version.
- Four of four guests leaving the temporary room during cleanup, with zero
  completed/ranked games added. Guest profiles were not deleted.

No captured runtime exceptions, page exceptions, HTTP errors, failed requests
or native view rejections were recorded. Non-failing audio/persistence warnings
remain described in the detailed report; this is not an audio-quality test.

Chrome ran with its sandbox enabled and used SwiftShader. The browser tests
served the release files over CI loopback HTTP and connected to the live UGS
backend; they were not post-deployment browser sessions at the public Pages
origin. Portrait screenshots were visually reviewed. A physical iPad, Safari
and hardware GPU were not tested.

Preserved screenshots:
[lobby](browser-build-2/menu/01-lobby-portrait.png),
[wallpaper shop](browser-build-2/menu/01b-wallpaper-shop-majlis.png),
[offline Majlis table](browser-build-2/menu/03-game-canvas-majlis.png),
[online player 0](browser-build-2/online/02-player-0-eight-cards.png),
[online player 1](browser-build-2/online/02-player-1-eight-cards.png), and
[completed trick](browser-build-2/online/03-player-0-trick-complete.png).

### Public HTTPS checks after deployment

The public `build-manifest.json` returned HTTP 200 and matched the imported
manifest byte-for-byte by SHA-256:

```text
11c45999767db88c5e2bd19764dc32d742e70cceb22017acb7a0207c8cd590c0
```

The final public-file review downloaded every manifest-listed artifact using
HTTPS GET and compared each complete response body against its approved byte
length and SHA-256 hash. **All 101 exported artifacts matched**, as did the
public manifest: **102 successful GET checks**. The artifacts total 56,591,140
bytes. Verification ran on **7 December 2026, 17:19:51–17:21:19 UAE time**.

This includes complete body checks for the 30,103,368-byte
`Build/WebGL.wasm` and 14,152,405-byte `Build/WebGL.data`, which returned HTTP 200
with `application/wasm` and `application/octet-stream` respectively. The public
launcher and all menu files also matched. These full-body checks supersede the
earlier HEAD-only checks of the binary files; they are file-integrity evidence,
not another browser gameplay test. The
[published-file report](browser-build-2/published-files.json) records all
individual expected and observed lengths, hashes, content types and results.

## Remaining validation

The rebuilt player is live and the recorded release gates are complete.
The online smoke test covered one trick, not a complete deal or match.
Full-match scoring, long sessions, reconnect after a browser/device restart,
load capacity and physical iPad/Safari play remain untested. The port's guests
remain separate from original Kammelna accounts, and complete original APK rule
parity has not been established. The 26 pinned metadata exceptions above remain
a provenance limitation even though browser verification passed.

The [build guide](../tools/BUILD_WEBGL.md) gives reproducible import and release
commands for later work. No further build or deployment is required merely to
repeat this completed release.

[Build dashboard](https://cloud.unity.com/organizations/18968509149608/projects/fc16d10b-06a2-4f37-8319-3c1bc83a0a2a/cloud-build/buildtargets/kammelna-webgl-online/builds/2)
