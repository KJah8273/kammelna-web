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
export. Local import validation is recorded below; native browser gameplay
remains a separate release gate.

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

## Browser and publication status

`Builds/WebGL` now contains the rebuilt player. GitHub Pages still serves the
previous supplied offline player until the release gates and deployment succeed.
A local offline browser attempt stopped before launch because the available
Chromium wrapper had no installed browser binary. No new native canvas or
gameplay result was produced. Neither the offline browser gate nor the live
online browser gate has passed against build #2 yet.

The GitHub workflow is configured to use its installed Chrome for the ten-step
offline check, including wallpaper selection/native command/persistence, then
the live online check with two Unity clients and four guest identities. Editor
checks, successful import and service REST checks do not substitute for these
native browser results.

## Complete this release

1. Bring the complete imported output and release tooling to `main` with `[verify online]`
   in the pushed HEAD commit's message, without `[skip ci]`. That release push
   runs both browser gates in order before Pages deployment; a failure blocks
   deployment while preserving available evidence. Normal unmarked pushes
   remain offline-only. Alternatively, manually dispatch **Publish Kammelna
   WebGL** with **verify_online** enabled on the release commit.
2. Inspect the offline and online reports and screenshots, then record the
   actual gate outcomes, deployed commit and publication result. A failed
   gate must be resolved before claiming the rebuilt player is live.

The [build guide](../tools/BUILD_WEBGL.md) includes browser dependency settings
and commands, including reproducible import instructions. A complete match
and physical iPad/Safari validation remain additional work after these smoke tests.

[Build dashboard](https://cloud.unity.com/organizations/18968509149608/projects/fc16d10b-06a2-4f37-8319-3c1bc83a0a2a/cloud-build/buildtargets/kammelna-webgl-online/builds/2)
