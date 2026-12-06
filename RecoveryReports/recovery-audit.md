# Kammelna recovery archive audit

**Finding:** The recovered archive contains substantial original-game asset data and useful decompilation evidence, but does not contain a restored, buildable implementation of the original game. The separate `KammelnaUnity` project remains a local gameplay reconstruction. This audit inspected files and headers; it did not execute uploaded assemblies or native binaries.

**Input update:** The matching original **Kammelna 3.10.1 XAPK was subsequently retrieved from the user's saved files**. Its ARM64 native library and metadata are now available for analysis. Static verification confirmed that the metadata matches this recovery archive and that all six checked native rule tables agree with the reconstruction. No re-upload is needed for those inputs. See [native-verification.json](native-verification.json) for hashes, addresses and results.

Archive inspected: `recovery(1).zip`, **393,666,195 bytes**, containing **22,956 files** and **846,081,843 uncompressed bytes**. Archive-relative paths below refer to that file. The exported project declares **Unity 6000.3.8f1**, matching the reconstruction project. Evidence: `recovery/export-pristine/ExportedProject/ProjectSettings/ProjectVersion.txt`.

## What is present

| Material | Count | Meaning |
|---|---:|---|
| Exported Unity scenes | 27 | Includes phone/tablet menu, login, Baloot, Jackaroo, Tarneeb, store, settings and tutorial layouts |
| Exported prefabs | 581 | Reusable object/UI asset structure |
| Exported PNG images | 357 | Includes large sprite atlases; not a count of individual sprites |
| Exported audio files | 428 | 385 OGG and 43 WAV files |
| Exported font files | 16 | 15 TTF and one OTF |
| Exported C# files | 5,372 | **Every file contains AssetRipper's `Dummy class.` placeholder** |
| C# files under `Scripts/KammenlaAssembly` | 1,997 | **Every one is also a dummy**; this count includes game/client systems beyond Baloot |
| Cpp2IL output assemblies | 175 | Generated recovery outputs, not independently verified runnable original assemblies |
| Selected ILSpy C# outputs | 32 files / 27 unique contents | Partial decompilation evidence; repeated exports of nested types duplicate complete parent files |
| Input Unity asset bundles | 763 | All identified by a `UnityFS` header |

Asset counts were taken under `recovery/export-pristine/ExportedProject/Assets`. The scene and prefab data can support a closer visual reconstruction, but the placeholder scripts do not restore their behavior. For example, the exported `BalootGame.cs`, `Card.cs`, and `KammelnaOffline/Baloot/BalootGameController.cs` contain empty `MonoBehaviour` shells and an explanatory AssetRipper comment.

## Why the decompiler's success percentage is insufficient

`recovery/cpp2il-3.10.1.log` identifies Cpp2IL version `2022.1.0-development.1743+b5ad444`, IL2CPP metadata version **39**, an ELF input, and the use of force options. It reports **58,233 / 58,234** methods successfully decompiled, rounded to **100%**. That figure records the tool's output process; it does not establish semantically correct, compilable game source.

The log also records a failed `AdjustSdk.JSONClass` enumerator decompilation and skipped analysis for the large `TutorialCards` static constructor and a ZXing routine. More decisively, the 27 distinct selected C# outputs contain:

- **3,363** `Cpp2ILHelpers.NoteDecompilerIssue(...)` calls: 2,544 unresolved unmanaged loads, 629 missing methods, 125 indirect calls, 33 indirect jumps, 30 unknown call targets and two unimplemented instructions.
- **5,845** IL comments reporting an expected/unknown result type.
- **18** explicit `/*Error: ... */` decompiler comments.

These are marker occurrence counts, not counts or percentages of broken methods. They were deduplicated by SHA-256 of each C# file before counting.

| Selected decompiled class | Issue helper calls | Invalid-type comments | Explicit errors |
|---|---:|---:|---:|
| `KammelnaOffline.Baloot.BalootGameController` | 477 | 908 | 3 |
| `KammelnaOffline.Baloot.BalootPlayingManager` | 294 | 501 | 4 |
| `KammelnaOffline.Baloot.BalootUtils` | 687 | 1,224 | 0 |
| `KammelnaOffline.Common.OfflineGameController` | 662 | 1,031 | 11 |
| `KammelnaOffline.Baloot.BalootBiddingManager` | 115 | 409 | 0 |

Examples include compiler-generated names emitted as invalid C# identifiers (`<Rank>k__BackingField`, `<>c`), unresolved loads replaced with zero-valued objects, arithmetic on `object` values, and methods reaching their end without returning. Copying these files into `Assets/Scripts` is not a valid restoration step.

Of the seven unique outputs without these issue markers, five are enums (`BalootProject`, `BalootBiddingOption`, `ProjectType`, `Rank`, `Suit`) and two are small abstract base classes. Even the marker-free `BiddingManager` output still has invalid backing-field identifiers. These files are useful for names, values and interfaces; absence of issue markers does not prove an implementation is usable. The remaining 20 unique outputs all contain issue-helper calls.

The `.err.txt` examples inspected under `recovery/ilspy` contain an ILSpy version-update warning. They should not be confused with the semantic problems visible inside the generated C#.

## Native input recovered separately

`recovery/input/Data/Managed/Metadata/global-metadata.dat` is present (**21,777,292 bytes**). Its header is the IL2CPP metadata signature followed by version **39**. However, no archive filename ends in `.so`, `.elf`, `.apk`, or `.xapk`, and **none of the 1,717 input files begins with an ELF or PE executable header**. The large unnamed file under `input/Data` is serialized Unity data, not the native game library.

The original native library used by the recorded Cpp2IL run is therefore absent from **this recovery archive** as a standalone executable input. That gap has now been resolved by retrieving the original XAPK separately:

- Package/version: `com.remalit.kammelna`, **3.10.1**.
- XAPK size: **222,792,733 bytes**.
- Native source: `config.arm64_v8a.apk:lib/arm64-v8a/libil2cpp.so`, **131,598,624 bytes**, AArch64 ELF64 little-endian.
- Original metadata: **21,777,292 bytes**, version **39**, SHA-256 identical to the recovery metadata.
- Static native checks: **NormalRank, HokomRank, NormalPoints, HokomPoints, ProjectAbnat and OneBasedSeatTeams** all match the expected values. `tools/verify-original.py` produced the accompanying [native-verification.json](native-verification.json).

This establishes matching inputs and specific table values. It does not validate damaged decompiled methods, auction control flow, the original UI behavior or complete game equivalence. Native code was read as data, not executed. The retrieved library can now be used to investigate unresolved routines against the original instructions.

## Relationship to the existing browser project

A SHA-256 comparison of the **originally supplied project's 65** `Assets/Resources` image/audio/font files found **12** byte-identical to exported recovery files: three avatars, seven OGG sounds and both fonts. The other 45 PNGs and eight WAVs were not byte-identical to corresponding exported files. The subsequent UI pass verified that all eight WAV audio payloads are exact, with only repaired length fields, and recovered four additional original suit-icon crops. See `ui-provenance.md`, `audio-provenance.json` and `ui-assets.json`. Cropping atlas sprites or re-encoding images changes hashes, so non-matching bytes do **not** disprove artwork provenance.

The existing project's own source describes the runtime UI, bots and orchestration as reconstruction code. This audit does not establish complete behavioral equivalence to the Android client. Original account, network, store and matchmaking functionality is not supplied by the standalone offline browser build.

## Next practical work

1. Use the recovered phone/tablet Baloot scenes, sprite metadata and prefabs as evidence for restoring layout and presentation, while retaining the working isolated game implementation.
2. Repair and validate small recoverable routines one at a time, using concrete expected behavior and the existing regression suites. Treat the damaged ILSpy output as analysis material, not production source.
3. Use the separately retrieved matching native library to investigate unresolved decompilation, recording each verified routine and retaining the original input hashes. The six verified tables are a starting point, not proof of whole-game parity.
4. Build the updated reconstruction with Unity 6000.3.8f1, then test actual play in the target browsers. No new Unity player was compiled during this audit.

This report establishes the state of the supplied recovery evidence. It does not claim that either the export or the current reconstruction is the complete original game.
