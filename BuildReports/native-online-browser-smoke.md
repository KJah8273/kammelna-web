# Native Unity online browser smoke test

**Result: all seven recorded steps passed.** Two real Unity WebGL clients and
four isolated browser identities completed one server-authoritative Baloot
trick using the deployed Unity Gaming Services backend.

- Tested release commit:
  [`269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f`](https://github.com/KJah8273/kammelna-web/commit/269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f).
- Successful verification and Pages deployment:
  [Actions run 47826230273](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273),
  [job 146653159628](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273/job/146653159628).
- Online test window: **7 December 2026, 17:03:31–17:04:37 UAE time**
  (13:03:31.120–13:04:37.023 UTC in the machine-readable report).
- Evidence reviewed: [online/report.json](browser-build-2/online/report.json)
  and its seven PNG files from the successful run's browser evidence artifact.
  The complete offline and online evidence is preserved in
  [browser-build-2](browser-build-2/README.md).
- Test implementation: [check-online-browser.cjs](../tools/check-online-browser.cjs).

## Environment and scope

The runner used installed Chrome **158.0.8127.88**, with the Chromium sandbox
enabled and no browser download. WebGL 2 ran through **ANGLE/Vulkan SwiftShader**.
The helper's additional software-renderer fallback was not invoked; the observed
renderer was still SwiftShader, so this is not evidence of hardware-GPU testing.

The browser loaded the release's `Builds/WebGL` files from a loopback HTTP server
inside CI. Authentication and game requests went to the real Unity backend.
The workflow subsequently deployed the checked release to GitHub Pages. This
test therefore verifies the released files and their live backend integration;
it is not a separate post-deployment browser test of the public Pages origin.

Four fresh browser contexts provided four independent guest identities. Two
contexts ran the compiled Unity player; the other two ran the real browser
service client without a Unity canvas. Contexts used a 709 × 1536 viewport,
Arabic locale, touch capability, and reduced motion. These settings do not
establish physical iPad or Safari compatibility.

## Observed live results

| Scenario | Verified result |
| --- | --- |
| Native initialization | Both compiled players reached ready and exposed online capability plus native state acknowledgements. Fresh contexts had no automatically created guest profile. |
| Private room | Four distinct guests created and joined one private password room through the real service client. The room had four human seats. |
| Start and private hands | Clicking the room's four-player Start control opened the native table. Four initial hands contained five cards each, with 20 distinct cards in total. Both Unity clients acknowledged game version 1. |
| Bid | A Sun bid invoked the actual Unity action button's `Press` method through `SendMessage`. Its native callback reached the server, moved the game to playing, and both renderers acknowledged version 2. This bid was not a browser pointer click. |
| Native card interaction | Two actual browser card clicks, one in each Unity client, reached the server and advanced the game to versions 3 and 4. Native action-completion callbacks were observed. |
| Completed trick | The two service-only clients submitted their legal cards through the real client API. All four views then agreed on version 6, with one completed four-card trick and seven cards remaining per player. Both native clients acknowledged version 6. |
| Ranking side effects | All four test profiles still had zero completed games. The run added no ranked result. |

The acknowledgement records come from compiled C# through the WebGL plugin
callback. The recorder wrapped those callbacks without fabricating successful
acknowledgements. Neither native client recorded a rejected server view.

## Separate mocked interface checks

One isolated scenario used a mock service to check the HTML workflows. It
verified no automatic fresh authentication, required private-room passwords,
preserved create/join fields after failures, the profile callback, preserved
chat focus and draft text, and rendering remote strings as text.

Those checks establish interface behavior under controlled responses. They do
not establish a live negative-password test, live profile editing, friends,
global chat delivery, or leaderboard behavior. The live room and gameplay
scenarios above used real Unity services separately.

## Cleanup, diagnostics, and evidence handling

All **four of four cleanup requests** successfully left the temporary room;
no cleanup failure was recorded. The server removes a room when its last human
participant leaves. The report does not contain a separate post-cleanup room
lookup. The four guest profiles remain with zero completed games; they were
not deleted. No global chat message or ranked result was written.

The report contains **zero page exceptions, zero HTTP errors, zero failed
requests, zero console error entries, and zero native view rejections**.
Non-failing diagnostics were present: Unity's persistence-synchronization
deprecation warning and messages about querying sound length before loading.
This run does not establish audio quality or resolve those diagnostics.

All seven screenshot files matched their recorded byte lengths and SHA-256
hashes. They cover the mock chat draft and each native player's initial hand,
post-bid hand, and completed-trick view. Hash verification alone is not a visual
inspection claim.

The reviewed JSON contains no credential-value fields and no recognizable JWT,
Bearer credential, or GitHub token patterns. The test records that session
tokens were never exported, and its serializer redacts the generated room
password. The report retains test identity, room, and card-state evidence;
this summary intentionally omits guest identifiers, room identifiers,
passwords, and tokens. The credential review is a check of this report, not
a general secret-scanning guarantee for the repository.

## Limits

This smoke test covers **one online trick**, not a complete deal or full match.
It does not verify full-match scoring, long-running session reliability,
reconnection after a browser/device restart, load capacity, complete original
APK rule parity, or original account compatibility. A full online match and
physical iPad/Safari play remain untested. The successful offline browser
scenario in the same CI run has separate evidence and is not counted as
additional online gameplay here.
