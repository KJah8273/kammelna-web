# Kammelna browser port

**Play:** [kjah8273.github.io/kammelna-web](https://kjah8273.github.io/kammelna-web/)

**Source:** [KJah8273/kammelna-web](https://github.com/KJah8273/kammelna-web)

A browser reconstruction of Kammelna Baloot, using the supplied Unity project
and original artwork, fonts, audio and recovery evidence from the 3.10.1 XAPK.
The default game uses the port's audited Baloot JavaScript engine. The compiled
Unity table remains available at [`?table=native`](https://kjah8273.github.io/kammelna-web/?table=native).

## Enhanced browser interface

The current source includes a complete local match and the port's online rooms,
with a responsive browser table and free customization. Its release is gated by
[Publish Kammelna WebGL](https://github.com/KJah8273/kammelna-web/actions/workflows/pages.yml):
the checked-in package is published only after its required checks pass.

- **Playable matches:** bidding, Sun/Hokm/Ashkal, doubles, melds, Eika, legal card
  play, trick collection, round scores and a winner at the match target. Three
  bots complete the other seats in practice. The browser and online service use
  the same engine source, verified by its extraction check.
- **Actual game presentation:** original card faces and recovered table artwork,
  fanned hands, visible turn and contract, animated trick collection, score
  details, results, and recovered effects/music. Portrait and landscape layouts
  use the selected artwork. Desktop adds a gray score/chat sidebar.
- **Original voice choices:** eight verified actors and all 216 original voice
  clips, with selected-actor calls for supported public bids and declarations.
  There are MP3 compatibility versions for all voice clips and the seven OGG
  effects, so the audio does not require recent iOS Vorbis support.
- **Original interface references:** a three-column desktop lobby, portrait main
  menu, compact More menu, two-column desktop settings, original panel sprites,
  profile editor, room filters, friends, chat and ranked podium.
- **Everything packaged is free:** seven wallpapers, three distinct card backs,
  seven profile pattern choices, preset or uploaded avatars, and editable titles
  and biography. There are no purchases, subscription requirements or rentals.
  The free indicator is not a balance on the original Kammelna service.
- **Persistent controls:** sound/effects/voices/music, legal-card highlighting,
  confirmation, automatic or manual hand order, practice speed, suit staggering,
  turn emphasis, supported-device vibration, reduced motion and local privacy
  options. Finishing a match records its actual score and round details in the
  local archive; an unfinished practice hand can be resumed after reload.
- **Phone and tablet layout:** portrait and landscape styles, safe-area insets,
  a dedicated wide phone lobby, touch card controls, and orientation-aware
  wallpaper artwork. The browser release gate checks 390 × 844, 844 × 390,
  768 × 1024 and 1024 × 768 while preserving the same active hand. These viewport
  checks do not claim a physical iPhone/iPad Safari run.
- **Online separation:** private hands and legal actions come from this port's
  authoritative service. Local practice results do not add ranked wins. Names
  synchronize with the guest profile; the new avatar, biography, title and extra
  cosmetic choices are local to this browser.

The enhanced table can run when Unity/WebGL is unavailable. This browser release
does **not** claim a new native Unity compilation: it preserves the existing
native export and its manifest, with separate source/output hashes for the web
interface. See [browser packaging](tools/BROWSER_SHELL_RELEASE.md) and
[artwork provenance](RecoveryReports/free-interface-art.json).
Voice identity and conversion evidence is recorded in
[original voice provenance](RecoveryReports/baloot-voices.json) and
[audio compatibility](RecoveryReports/audio-compatibility.json).

The original live web game was inspected in the user's Brave browser. Its newer
premium store previews do not establish that their standalone assets were
recovered. Only the distinct artwork present in the supplied files is included;
complete original-service and visual parity is not claimed.

## Verified native baseline

**The rebuilt online WebAssembly player is live.** Release
[`269ce1c`](https://github.com/KJah8273/kammelna-web/commit/269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f)
deployed successfully on **7 December 2026 at 17:04:51 UAE time**
(13:04:51 UTC), after both browser gates passed in
[Actions run 47826230273](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273).

Unity Build Automation #2 compiled source `bfe2691` with **426 passing Editor
checks**. The imported export passed all **101 artifact hashes** and **27
package checks**. CI then passed **10 offline browser steps** and **7 online
integration steps** before publishing the new player.

| Verification | Observed result and scope |
| --- | --- |
| Unity Editor | 394 engine/asset, 19 Arabic UI and 13 online presentation checks; zero failures |
| Offline browser | 10/10 steps, including five wallpaper choices, applying Majlis through native Unity, Play/Home/Resume and save/profile/wallpaper persistence after reload |
| Online integration | 7/7 recorded steps; four isolated guest identities, two compiled Unity clients and two service-only clients completed one authoritative trick |
| Native interaction | Sun bid through the real Unity button's `Press` callback, then one actual card click in each native client |
| Shared private state | 20 distinct initial private cards; all four views reached version 6 with seven cards each after the trick |
| Cleanup and diagnostics | 4/4 guests left the temporary room; zero ranked games added; no captured runtime/page/HTTP errors |
| Public HTTPS output | All 101 exported files and the build manifest returned 200; complete response-body lengths and SHA-256 hashes match the approved release, including `.wasm` and `.data` |
| Physical iPad and full online match | Not tested |

The browser gates ran against the released files on a CI loopback server and
the real Unity backend. The public HTTPS checks separately confirmed the
published output with 102 complete GET checks on 7 December 2026; they are not
a post-deployment browser play test. See the
[public-file results](BuildReports/browser-build-2/published-files.json). CI used
installed Chrome with SwiftShader and portrait touch viewports. Portrait
screenshots were visually reviewed. This does not establish physical iPad,
Safari or hardware-GPU compatibility.

See the [native online smoke-test record](BuildReports/native-online-browser-smoke.md),
[offline report](BuildReports/browser-build-2/menu/report.json),
[online report](BuildReports/browser-build-2/online/report.json) and
[build/import record](BuildReports/cloud-build-2.md). The online report separately
labels its mocked interface checks; the room and gameplay scenarios used the
real service. Earlier REST evidence for friends, chat and reconnect is recorded
in the [service smoke test](BuildReports/online-service-smoke-test.md).

Authored source comparison includes **26 explicitly pinned sprite metadata
exceptions**. Their rewritten build-side bytes were absent from the ZIP, so
semantic equivalence of those metadata files is not independently verified.
The corresponding PNGs, authored code and every exported artifact were checked;
the exact limitation remains documented in the build/import record.

Build #1 stopped at a serialization regression; build #2 includes the fix and
literal server fixtures. The [first build record](BuildReports/cloud-build-1.md)
and earlier [offline gameplay](BuildReports/live-smoke-test.md)/[menu](BuildReports/menu-smoke-test.md)
records remain historical evidence for the previous player.

## Features of the native baseline

- **Online Baloot:** named rooms, public/private visibility, optional password
  protection for public rooms and required passwords for private rooms. Four
  human players share a server-controlled match; each receives only their own
  hand and the permitted public table state.
- **Friends and chat:** friend codes, requests, invitations, room chat and global
  community chat. An invitation does not bypass a room password.
- **Rankings:** server-owned match statistics with no seeded wins. Only completed
  matches with four original human players, no bots and no timeout substitutions
  earn ranked results.
- **Offline practice:** the local Baloot engine and its saved game remain
  separate from online room state. Returning from an online table cannot replace
  the offline save.
- **Original artwork:** recovered menu/table sprites, card faces, Arabic fonts,
  sound effects and nine-slice controls. The updated menu removes the requested
  notification, subscription, voice-session, friendly-game and tournament/league
  shortcuts.
- **Free wallpaper shop:** preview and choose among five recovered table
  backgrounds. Selection is stored locally and synchronized to the guest profile
  when connected; the rebuilt native client applies it to both table modes.

| Wallpaper | Source ID |
| --- | --- |
| الطاولة الأصلية | `classic` |
| المجلس | `majlis` |
| بيت الشعر | `bait-shaar` |
| الحديقة | `garden` |
| جبال أبها | `abha` |

The browser UI waits for the new native capability handshake and a table-state
acknowledgement before presenting online gameplay. Copying new JavaScript over
the old player does not add the missing Unity rendering code.

### Guest identities and service scope

Online play uses this port's own anonymous Unity Authentication identities and
the `KammelnaWeb` Cloud Code service. These guests are separate from original
Kammelna app accounts. Their Unity session token is retained in this browser;
clearing browser storage can lose that identity. Original account sign-in,
purchases, balances and account transfer are not implemented.

The authoritative server uses a private Cloud Save document, validates actions
against the current match and deduplicates retried mutations. It is designed for
a small community; its shared-document architecture and service quotas limit
scale. The wallpaper shop makes no purchases. See
[server setup, rules and limits](server/README.md).

## Build and publish

The repository root is the Unity project. Use the configured Unity Build
Automation target or a licensed local **Unity 6000.3.8f1** installation with
**Web Build Support**. Both paths run the engine, Arabic UI and online
presentation suites before exporting a player.

A successful rebuild must produce a fresh player, the online JavaScript bridge,
all menu assets, current Editor reports and a `build-manifest.json` with
source/output hashes. The build gate rejects the supplied old player.

GitHub Pages publishes the checked-in `Builds/WebGL` folder through
[`.github/workflows/pages.yml`](.github/workflows/pages.yml). This workflow
validates the exported files and runs browser checks; it **does not compile
Unity C#**. Unity Build Automation does not automatically replace the files in
this repository.

Build #2's complete archive has been validated, imported, packed, browser-tested
and deployed as release `269ce1c`. To reproduce the import from the complete
archive, use a checkout whose authored Unity inputs match `bfe2691`:

```text
python tools/import-cloud-build.py UNITY_BUILD.zip --validate-only
python tools/import-cloud-build.py UNITY_BUILD.zip
python tools/prepare-webgl.py --pack
```

The importer verifies the native bridge and successful Editor reports before
replacing the previous player. A failed validation leaves the old output intact.

The pack helper stores the player as `*.wasm.gz` and its Unity data as
`*.data.gz`, with separate size and SHA-256 records. The Pages workflow restores
and verifies the original uncompressed bytes before
publishing. Keep the export's HTML, data, framework, loader, assets and manifest
together. A source-only commit does not update the running Unity player.

See [BUILD_WEBGL.md](tools/BUILD_WEBGL.md) for build commands, cloud settings and
release verification.

## Run locally and reproduce checks

The hosted play link needs no local server or editor installation. For local
development, use Python 3:

```text
python tools/serve-webgl.py --open
```

On Windows, `Start-WebGL.cmd` runs the same local launcher. Add `--port 8001`
if needed. Serve the game over HTTP/HTTPS; opening `index.html` directly from
the filesystem is unsupported. Offline practice can run without a match
server after loading, but this is not an offline-installable PWA guarantee.

Useful local checks:

```text
node --test server/kammelna-cloud.test.cjs
node tools/check-online-client.mjs
node tools/check-menu-bridge.mjs
node tools/check-webgl.mjs
```

These checks cover service rules, the browser protocol/bridge and exported-file
integrity. They do not compile C# or establish native gameplay.

`tools/check-online-live.mjs` exercises the actual UGS service using four
temporary guest identities. `tools/check-online-browser.cjs` additionally
requires the rebuilt native player and an installed Chrome browser; its scope
includes native acknowledgements and actions in at least two clients. Both
create live test state and clean up their rooms/friendships. A service REST
pass alone is not a native browser pass.

The live browser check requires `ONLINE_LIVE_TEST=1`. To run it in GitHub Actions,
push the complete validated release output and workflow to `main` with
`[verify online]` in the pushed HEAD commit's message. The workflow runs offline
verification first, then the live online check; failure in either prevents
Pages deployment while retaining the available browser evidence. Do not add
`[skip ci]` to a release push that should run these gates. Normal unmarked pushes
run offline verification only. The alternative is to dispatch **Publish Kammelna
WebGL** manually with **verify_online** enabled after the release is on `main`.

The offline browser gate has ten steps, including wallpaper selection, the
native wallpaper command and persistence. It blocks external requests and
creates no online profiles. Both browser gates passed for release `269ce1c`;
the archived reports above record their exact scope. A prior local attempt
could not launch a browser, so its result is not counted as verification.

## Recovery evidence and remaining limits

This is a reconstruction, not a recovered complete original Android client.
All 5,372 exported AssetRipper C# files were dummy placeholders, including 1,997
in the game assembly. ILSpy fragments and original native tables provide
useful evidence, but do not establish full algorithm recovery.

Six original native rank/points/declaration/team tables were verified against
the XAPK. Original gameplay rule parity, advanced auction/declaration behavior,
Hokom/Ekkah details and bot orchestration still need comparison and testing.
The native C# implementation is separate from the JavaScript engine. The new
default browser table and online service use exactly the same extracted engine;
that identity is checked independently. The older native table remains a
portrait 1080 × 1920 stage, while the enhanced browser table supports landscape.

The native baseline is published. The enhanced local engine has completed
50 simulated matches with card-conservation and scoring checks. Remaining
external validation includes a complete four-human online match, longer
sessions, browser/device restart reconnection, and physical iPad/Safari play. Original account sign-in and
complete original-game parity remain outside the current implementation.
Recovered inputs remain outside this compact repository.

Detailed evidence:

- [Recovery audit](RecoveryReports/recovery-audit.md)
- [Gameplay provenance](RecoveryReports/gameplay-provenance.md)
- [Native table verification](RecoveryReports/native-verification.json)
- [UI provenance](RecoveryReports/ui-provenance.md)
- [Menu provenance](RecoveryReports/menu-provenance.md)
- [Audio provenance](RecoveryReports/audio-provenance.json)
