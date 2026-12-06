# Gameplay recovery and source lineage

Reviewed on 2026-12-06 against the supplied `recovery(1).zip` and the original
`كملنا+-+Kammelna_3.10.1_APKPure.xapk`.

## What this project contains

`Assets/Scripts/Baloot/BalootEngine.cs` is a working-source reconstruction of the
offline Baloot game. It combines selected recovered constants and readable
algorithm fragments with newly written orchestration, bots, legal-move handling
and local saves. It is not a lossless recompilation of the original Android game.

The recovery archive materially improves the evidence: its `recovery/ilspy/`
directory contains decompiled method bodies. However, those bodies include
unresolved native loads, missing call targets, invalid pointer/object arithmetic
and `Cpp2ILHelpers.NoteDecompilerIssue` markers. They cannot be copied into Unity
as usable source. The separate AssetRipper exported gameplay scripts are dummy
classes, not recovered implementations.

No uploaded executable or DLL was run during this review. The recovery archive
alone contains metadata but no native library. The original 3.10.1 XAPK was then
located and read, providing the matching ARM64 `libil2cpp.so`. Its metadata is
byte-for-byte identical to the recovery input. Six native tables have now been
read directly using ELF virtual-address mapping and agree with the port's values.
The reproducible check is `tools/verify-original.py`; its result is recorded in
`RecoveryReports/native-verification.json`.

| Native table | ELF virtual address | Verified integer values |
| --- | --- | --- |
| Normal rank, 7 through ace | `0x0162538C` | 1, 2, 3, 7, 4, 5, 6, 8 |
| Hokom rank, 7 through ace | `0x0162530C` | 9, 10, 15, 13, 16, 11, 12, 14 |
| Normal points, 10/J/Q/K/A | `0x01625550` | 10, 2, 3, 4, 11 |
| Hokom points, 7 through ace | `0x0162534C` | 0, 0, 14, 10, 20, 3, 4, 11 |
| Declaration raw values | `0x015657C0` | 20, 50, 100, 400 |
| One-based seat-to-team mapping | `0x01564020` | 1, 2, 1, 2 |

Native library SHA-256:
`002b22fe359f54b4b8d672a6c60eaae134c94be9b7107214d34b8c93cdade9e2`.
Metadata version is 39; metadata SHA-256:
`3ac202c2b9f48b9b2ddc43cdbb9218234629b7c49016ff49d0bff871d92e3168`.
Data-table agreement does not establish full algorithm, UI or game equivalence.

## Method lineage

Paths in this table are relative to `recovery/ilspy/` inside the recovery archive.

| Port behavior | Recovered source and method | Evidence and limits |
| --- | --- | --- |
| Card encoding | `Card.cs`, `AsInt`; `Rank.cs`; `Suit.cs` | `rank + 13 * suit`; ranks SEVEN through ACE are 5–12; suits are spades, hearts, clubs, diamonds in positions 0–3. The decompiled copy constructor is incomplete and was not reused. |
| Sun/Ashkal equivalence | `BalootGameModeExtensions.cs`, `IsSunOrAshkal`; `BalootGame.cs` enums | The readable mode test is equivalent to `(mode & ~2) == 1`, selecting modes 1 and 3. The port keeps separate bid labels but uses Sun scoring for Ashkal. |
| Card rank and score tables | `KammelnaOffline.Baloot.BalootUtils.cs`, `GetCardValueRank`, `GetCardValueForScores`; original ARM64 ELF | The decompiled methods provide the table addresses. Reading those addresses from the matching original ELF now verifies every rank/point integer listed above. |
| Five-card initial deal and completion to eight | `KammelnaOffline.Baloot.BalootGameController.cs`, `CardDistributionFirstPhase`, `CardDistributionSecondPhase` | The first phase takes five cards per player, then a floor card; the second adds the floor card to its recipient and distributes two or three additional cards. Ashkal redirects the floor card to the bidder's partner. The port's dealing structure already agrees with these readable operations. |
| Declaration categories | `BalootProject.cs`; `KammelnaOffline.Baloot.BalootUtils.cs`, `CheckProject400`, `CheckProject100`, `CheckProject50`, `CheckProjectSira` | The enum is Sira/P50/P100/P400. Sequence sizes 3, 4 and 5 are explicit. `CheckProject400` excludes Hokom; `CheckProject100` tries a five-card sequence before a quartet. |
| Declaration points | `KammelnaOffline.Baloot.BalootUtils.cs`, `ProjectValue`; controller `CalculateProjects`; original ARM64 ELF | The packed value `112590420184268820` (`0x0190006400320014`) contains 20, 50, 100 and 400; the original ELF's raw-value table independently agrees. `ProjectValue` divides by 5 or 10 and halves the P400 result. `CalculateProjects` independently contains P400 = 40 for Sun/Ashkal. |
| First-round Hokom AI | `KammelnaOffline.Baloot.BalootUtils.cs`, `CheckIfAiCouldBuyHokom1` | Readable acceptance branches include product >= 80 with at least three trump cards and a jack; 9/10/ace; or exactly four trump cards containing a 9 or jack. The port's existing `NativeHokomFirst` follows those branches. |
| Second-round Hokom AI | Same file, `CheckIfAiCouldBuyHokom2` | The candidate product is accumulated for a suit group containing an ace and excluding the floor suit. Readable final branches use product >= 80, at least three cards and a jack; 9/10/ace; or exactly four cards with a 9/jack. The added off-suit-point requirement in the old port is not present in those branches. Candidate ordering and damaged enumeration are not fully recovered. |
| Round/game scoring | Controller `OnEndRound`; utility `WinnerTeam`, `BidSuccess` | 152 target, Sun/Hokom divisors and sweep constants are visible. The large score routine still has unresolved arithmetic and control flow, so the complete score path is not claimed byte-for-byte equivalent. |
| Legal moves | Utility `PlayableCards` | The original method accepts closed-Hokom and Ekkah flags. This port implements the documented open-Hokom subset; complete original variants remain outstanding. |
| Auction | `KammelnaOffline.Baloot.BalootBiddingManager.cs` and `BalootBiddingOption.cs` | The original has a larger auction state machine including conversion, confirmation, double/triple/four/qahwa and open/closed Hokom. The port's two-round pass/Sun/Hokom/Ashkal auction remains reconstructed. |
| General bot play | `KammelnaOffline.Baloot.BalootAiLogic.cs`, `PlayCard`, `Bait`, `Starve` | Some helper structure is readable, but important state access and call results are damaged. The port's deterministic card selection remains reconstructed. |
| Save/restore | No original save schema reused | The checksummed `KMBL` format is the port's local deterministic save format, not an original network protocol. |

## Changes made from this review

### Second-round Hokom decisions

`BotHokomSecond` now follows the readable ace/product/card-count conditions:

- The product-and-jack branch requires an ace in that candidate suit.
- It no longer requires ten points in other suits. An ace/jack/nine trump group
  with low off-suit cards can therefore be bought instead of incorrectly passed.
- The fallback tests exactly four trump cards, as the recovered method does.

`BotSuit` still ranks possible suits using the port's own weighted heuristic.
These changes improve the recovered decision predicates; they do not establish
complete equivalence of the original AI's suit selection or auction behavior.

Focused fixtures were added to `TestRecoveredHokomAuction` for ace/jack/nine with
zero off-suit points, a three-card group missing its ace, the four-card fallback,
and the distinction between four and five cards.

### Declaration scoring and precedence

The earlier fixes in this continuation are supported or qualified by the new
evidence:

- **Four aces:** the recovered `ProjectValue` and `CalculateProjects` both
  establish 40 match points in Sun/Ashkal. `FinishRound` now converts the already
  computed declaration match points back into the round's arithmetic units,
  preventing the port from adding 80 on an ordinary successful hand. This is a
  consistency correction to the port, not a claim that the entire damaged native
  score routine has been recovered.
- **Sequence 100:** recovered `CheckProject100` tries a sequence before a quartet.
  The port gives the five-card sequence priority in its declaration comparison.
  The complete original cross-player comparison and project-set optimization are
  still reconstructed.
- **Baloot on a sweep:** the port now retains its earned +2 on a successful-bidder
  Hokom sweep, consistent with its existing defender-sweep branch. Full original
  declaration timing and all declaration-conflict variants are not recovered.

The official GEA/Riyadh Calendar rules also corroborate sequence-100 priority
(section 5-2), Sun four aces = 40 and Hokom baloot = 2 (section 6):
<https://enjoy.sa/media/j1ofreng/baloot.pdf>. Those rules are corroboration, not a
substitute for proving the original app's exact behavior.

## Source landmarks for the next recovery pass

- Utility source lines 1265–1285: sequence-first `CheckProject100` structure.
- Utility source lines 6263–6447: first-round Hokom AI.
- Utility source lines 6449–7567: second-round Hokom AI; ace filter around 7028,
  final product/card-count branches around 7470–7530.
- Utility source lines 7800–7829: packed project values and the P400 halving step.
- Controller source lines 2174–2180: explicit P400 raw name and 40/20 match values.
- Controller source lines 4355–4681: the two dealing phases.

Line numbers refer to the supplied decompiled text, with CRLF counted as one line.

SHA-256 identities of the principal evidence files:

| File | SHA-256 |
| --- | --- |
| `KammelnaOffline.Baloot.BalootUtils.cs` | `6390d300d36b88bef4f24dff919a8e98e883ce3111ed12bf8793b739e51f1ac3` |
| `KammelnaOffline.Baloot.BalootGameController.cs` | `3eec3b1d3825502ea88dae3dd4e01f1a8dbe8bda4db40254b327fea3e704ed6f` |
| `KammelnaOffline.Baloot.BalootAiLogic.cs` | `4e28896754f9e48205872fe4966e67e44302c0bc89afdcbbcdd8dde46d11bc98` |
| `Card.cs` | `513b350ea33ecb9387ca88dd2161721a35a895f7170383f49063c5fd3f65827e` |

## Verification and remaining work

The source edits were statically reviewed, including all save-validation phase
transitions. The C# regression suites were added but were **not executed in this
environment**, which has no Unity editor, C# compiler or standalone .NET/Mono
toolchain. The installed artifact-processing .NET WASM runtime has no compiler
assemblies and does not provide a source build path.

The pre-existing browser WASM is not rebuilt by changing these C# files. Run the
project's supplied Unity build helper to produce a new binary and execute the
gameplay/UI regression suites, then test that rebuilt binary in the target
browser. An existing compiled build can still exhibit the old gameplay rules.

The matching native-library input is now available, resolving that recovery
blocker. The next recovery work is to correlate complete native method control
flow with the damaged Cpp2IL output, then validate the reconstructed behavior.
Remaining fidelity work includes the full auction state machine,
closed-Hokom/Ekkah, exact project resolution and original bot orchestration.
Original online services and accounts are not implemented by the offline engine.
