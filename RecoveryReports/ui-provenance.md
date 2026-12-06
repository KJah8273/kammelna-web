# UI recovery, provenance, and browser-port status

## What the recovery archive establishes

The newly available recovery archive contains real serialized Unity scenes, prefabs, fonts, audio, textures, sprite rectangles, and GUID references. It does **not** contain a complete, working export of the original UI controllers. The browser project's `KammelnaGame`, `UiKit`, `ArabicText`, and `SoundManager` remain reconstruction code.

An inventory of `recovery/export-pristine/ExportedProject/Assets/Scripts` found **5,372 C# files, all containing AssetRipper's “Dummy class” explanation**. Within that tree, all **1,997 files under `KammenlaAssembly`** are such stubs. Examples include `BalootBiddingButtons.cs`, `BalootPlayingButtons.cs`, `BalootGameSoundControls.cs`, and `BalootUserbox.cs`. These files preserve type names, not working methods or the original UI event implementation.

The separate `recovery/ilspy` directory contains more useful recovered method fragments. They still require review: for example, `BalootGame.cs` includes `Cpp2ILHelpers.NoteDecompilerIssue` calls for unresolved unmanaged loads, invalid reconstructed casts, and compiler-generated identifiers that are not ordinary compilable C# source. The intact-looking portions do not make the whole client restored.

## Recovered original screen structure

There are **27 `.unity` scenes** in the exported project, including phone and tablet versions of server fetching, login, menu, Baloot, Jackaroo, Tarneeb, settings, and tutorial screens. The current browser project implements the local Baloot reconstruction; those other original scenes are not silently imported or represented as functional browser features.

| Evidence in the recovered export | Observation | Current browser-project status |
| --- | --- | --- |
| `Assets/Scenes/Phone/03 Game_Baloot.unity` | 1,032 serialized GameObjects; primary canvas reference resolution 1080 × 1920 | Current reconstruction uses a phone-style 1080 × 1920 stage; it does not load this original scene. |
| `Assets/Scenes/Tablet/03T Game_Baloot.unity` | 1,313 serialized GameObjects; several primary canvas scalers use 2560 × 1920 | Original tablet layout is recovered evidence, not restored browser behavior. The portrait stage remains a fidelity gap on wide screens. |
| Both Baloot scenes | Named controls include Sun, Pass, Hokom suit buttons, open/closed Hokom, and additional bidding controls | Only the engine's implemented options are exposed. Recovered button objects alone do not supply missing bidding rules. |
| `Assets/Prefabs/Features/Room/Offline/Offline Play Area.prefab` | Original offline presentation prefab exists | Useful reference for a future original-layout adapter; not a functional replacement for the reconstructed engine/UI. |
| Offline `Topbar`, `Sidebar`, and `End Game Popup` prefabs in the same directory | Original offline screen structure exists | Reconstructed equivalents currently supply the live controls. |

Counts above refer to serialized files and GameObject records, not runtime-tested functional objects.

## Asset provenance verified against this recovery archive

### Exact file matches

The following existing reconstruction resources match recovered files byte for byte:

| Resource in this project | Matching recovered file under `Assets/` |
| --- | --- |
| `Resources/Art/avatar1.png`, `avatar2.png`, `avatar3.png` | Corresponding `Texture2D/avatar*.png` files |
| `Resources/Fonts/HacenLiner.ttf` | `Fonts/Common/HacenLiner/Hacen Liner Screen.ttf` |
| `Resources/Fonts/Sukar.ttf` | `Font/Sukar Regular.ttf` |
| `Resources/Audio/card1.ogg` through `card6.ogg` | `Sounds/Cards/card1.ogg` through `card6.ogg` |
| `Resources/Audio/your-turn.ogg` | `Sounds/Effects/Generics/Your_Turn.ogg` |

### Repaired WAV headers, identical audio payloads

All eight existing WAV resources match their recovered audio payloads. The only byte differences are the RIFF container size and data-chunk size fields, which are zero in the recovery export and repaired in the browser project. Full comparison records and audio payload SHA-256 hashes are in `audio-provenance.json`.

| Browser resource | Recovered source under `Assets/Sounds/` |
| --- | --- |
| `click.wav` | `Effects/Generics/click.wav` |
| `kaboot.wav` | `Effects/Winning Sounds/kaboot.wav` |
| `lose-game.wav` | `Effects/Losing Sounds/losing game.wav` |
| `lose-round.wav` | `Effects/Losing Sounds/losing round.wav` |
| `main-theme.wav` | `Music/Main theme.wav` |
| `play-now.wav` | `Effects/Generics/Play_Now_Cards.wav` |
| `win-game.wav` | `Effects/Winning Sounds/winning game.wav` |
| `win-round.wav` | `Effects/Winning Sounds/win round.wav` |

Thus all **15 audio resources** have a verified source: seven exact OGG matches and eight WAVs with the same audio data and repaired length fields.

### Card and logo atlases

The recovered sprite assets expose the expected card and logo names, atlas texture GUIDs, and rectangles. For example, `Sprite/s7.asset` points to a 348 × 512 rectangle in the recovered game atlas, matching the dimensions of the existing `Resources/Art/cards/s7.png`. The existing card and logo PNGs are **not all byte- or pixel-identical** to crops from the newly supplied decoded atlases. A checked seven-of-spades crop has identical alpha and small RGB differences; transparency and texture decoding can contribute to such differences. This report does not claim an exact match for every existing cropped artwork asset.

## Fidelity improvement implemented in this continuation

The original phone Baloot scene's suit-button image references were traced through their `.meta` GUIDs to sprite records and then to the atlas. Four original icons were recovered and added to the reconstructed Hokom suit chooser:

| Original scene object | Original sprite | New resource | Dimensions |
| --- | --- | --- | --- |
| `Button - Hokom Spades / Icon` | `spade_4.asset` | `Art/suits/spade` | 27 × 27 |
| `Button - Hokom Hearts / Icon` | `heart_7.asset` | `Art/suits/heart` | 31 × 27 |
| `Button - Hokom Clubs / Icon` | `club_4.asset` | `Art/suits/club` | 27 × 30 |
| `Button - Hokom Diamonds / Icon` | `diamond_4.asset` | `Art/suits/diamond` | 29 × 29 |

The four PNGs total **4,313 bytes**. Extraction preserves the original atlas pixels without resizing or recoloring, and Unity import settings disable power-of-two rescaling, mipmaps, and block compression for these small UI textures. The chooser uses the original black/red colors. The procedural fallback remains for missing resources; its club shape is also corrected to place the single lobe at the top.

`ui-assets.json` records each source sprite, GUID, texture rectangle, atlas hash, output hash, and pixel hash. `tools/recover-ui-assets.py` reproduces the extraction from the recovery ZIP, checks that the scene references each sprite GUID, and rejects unexpected rotated or out-of-bounds sprite rectangles. It reads data and never executes recovered binaries or scripts. Pillow is required only when rerunning this extraction tool; the recovered PNGs are already included.

## Reconstruction fixes retained

The source also fixes Arabic-Indic and Persian digit order, lam–alef joining, mixed-direction punctuation and spaces, surrogate-pair handling, and paragraph wrapping before RTL visual ordering. Text layout uses the font measurement API from the uploaded project's actual uGUI source. Muting now stops currently playing effects as well as music.

These are fixes to the reconstruction, not recovered original Arabic layout code. `ArabicText` remains a limited UI-oriented bidi approximation rather than a complete Unicode bidi engine.

## Verification and remaining build boundary

Completed here: archive inventory, source inspection, exact file/audio comparisons, sprite-reference tracing, PNG extraction, inspection of all four recovered suit icons, and independent source review of the Unity text-measurement calls.

The Unity regression runner now contains **19 UI checks**, including preservation of digits, lam–alef behavior, mixed text and brackets, logical wrapping, recovered-font measurement, and use of the recovered suit sprites. The runner is `Kammelna.EditorTools.KammelnaUiTests.RunBatch` and is called by the updated build entry point.

**Those C# tests have not been executed here, and these C# / resource changes are not in the uploaded existing WASM.** Unity 6000.3.8f1 with Web Build Support is required to rebuild them. Browser tests of the existing binary and updated HTML shell must not be reported as validation of these uncompiled source changes.

The highest-value remaining UI work is an adapter for the recovered 2560 × 1920 tablet layout, replacing original controller dependencies with explicit local engine bindings. That work requires Unity scene validation and target-browser testing. Importing thousands of dummy scripts would not restore the original client.
