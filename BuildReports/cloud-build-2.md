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
export. It does not establish a downloaded, imported or browser-tested player.

## Artifact access blocker and publication status

The normal dashboard download redirected to
`prd-azure-eastus-01-cloud.plasticscm.com`. Brave displayed
`ERR_BLOCKED_BY_CLIENT`; the browser connection subsequently stopped responding.
No ZIP bytes were downloaded for local inspection. The build manifest and
archive inventory have therefore not been independently validated locally.

`Builds/WebGL` and GitHub Pages still contain the previous supplied offline
player. No native online browser verification or new player publication is
claimed. The release tooling and documentation are prepared for
`release/unity-online-build-2`, separate from the live output.

## Resume this release

1. Obtain the existing build #2 ZIP using its normal authenticated Unity
   dashboard download when browser access is available. Another Unity build
   is not needed merely to retry artifact retrieval.
2. On a checkout whose authored Unity inputs still match `bfe2691`, run:

   ```text
   python tools/import-cloud-build.py UNITY_BUILD_2.zip --validate-only
   python tools/import-cloud-build.py UNITY_BUILD_2.zip
   python tools/prepare-webgl.py --pack
   node tools/check-webgl.mjs
   node tools/check-menu-bridge.mjs
   ```

   The importer verifies the complete export, native bridge, successful Editor
   reports and authored source hashes before replacing the previous player.
3. Run the prepared ten-step isolated offline browser check, including the
   wallpaper selection/native command/persistence check. Then run the native
   multi-client online check with `ONLINE_LIVE_TEST=1` against the live service.
   Neither gate has yet passed against build #2.
4. Bring the complete output and release tooling to `main` with `[skip ci]`,
   then manually dispatch **Publish Kammelna WebGL** with **verify_online**
   enabled so both browser gates precede deployment. Record the actual outcome.

The [build guide](../tools/BUILD_WEBGL.md) includes browser dependency settings
and commands. A complete match and physical iPad/Safari validation remain
additional work after these smoke tests.

[Build dashboard](https://cloud.unity.com/organizations/18968509149608/projects/fc16d10b-06a2-4f37-8319-3c1bc83a0a2a/cloud-build/buildtargets/kammelna-webgl-online/builds/2)
