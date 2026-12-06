# Live online service verification

Date: 2026-12-06. The verification ran from 19:28 to 19:31 UTC against the
project's production `KammelnaWeb` Cloud Code script and private Cloud Save world.
It used four newly created test guests and direct Unity client REST requests.

| Check | Result |
| --- | --- |
| browser CORS preflights | Passed |
| four distinct authenticated guests | Passed |
| private world rejects direct player access | Passed |
| shared friend request and acceptance | Passed |
| named private password room and protected invitation | Passed |
| shared room chat, replay safety, and global chat read | Passed |
| four-player deal and one authoritative trick | Passed |
| session refresh reconnects to the same private hand | Passed |
| incomplete test match does not create ranking results | Passed |

All four guests left their temporary room, which was removed when the last
human left. The test friendship was removed. The four test profiles remain
with zero ranked games. Session tokens were kept in memory and are not included
in this repository. No global community messages were posted.

This result establishes the tested live service behavior. It does not establish
that the native Unity renderer was compiled or that online gameplay works in a
browser. Those checks require the new WebAssembly build and separate evidence.

The tested Cloud Code source is unchanged in source commit `29c4182`; its Git
blob is `c4705b070b269a413d32d399f14a9cb04d52b2de`.
