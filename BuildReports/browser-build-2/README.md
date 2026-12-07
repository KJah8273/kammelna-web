# Browser evidence for Unity build 2

Release commit: [`269ce1c`](https://github.com/KJah8273/kammelna-web/commit/269ce1ca28e299a4941b8fa8fbc0b9cdda4c247f).
The [verification and deployment run](https://github.com/KJah8273/kammelna-web/actions/runs/47826230273)
completed successfully on 7 December 2026.

The original CI reports and all 16 screenshots are retained here. Every image
was checked against the byte length and SHA-256 recorded in its report.

## Results

| Gate | Result | Evidence |
| --- | --- | --- |
| Offline browser | 10/10 steps passed, including native wallpaper application and save/resume after reload | [Complete menu report](menu/report.json) |
| Live multiplayer browser | 7/7 steps passed; four isolated guests, two native Unity clients, one complete trick, four successful leave requests | [Complete online report](online/report.json) |
| Published files | All 101 exported response bodies and the build manifest match the approved byte lengths and SHA-256 hashes; 102/102 successful HTTPS GET checks | [Published-file checks](published-files.json) |

Chrome 158.0.8127.88 used a 709 × 1536 portrait viewport, the browser sandbox,
and SwiftShader rendering. Live game requests used the actual Unity backend.
The browser tests loaded files from the CI loopback server before deployment;
the public-site checks afterward used full HTTPS GET requests. They downloaded
and verified 56,591,140 artifact bytes, including the native WebAssembly and
Unity data files, plus the build manifest. Verification ran on 7 December 2026
from 17:19:51 to 17:21:19 UAE time. These checks establish deployed file integrity,
not an additional browser gameplay session on the public origin.

## Selected screenshots

- [Updated lobby](menu/01-lobby-portrait.png)
- [Five-wallpaper shop with Majlis applied](menu/01b-wallpaper-shop-majlis.png)
- [Native offline table using Majlis](menu/03-game-canvas-majlis.png)
- [First online player's eight-card hand](online/02-player-0-eight-cards.png)
- [Second online player's distinct hand](online/02-player-1-eight-cards.png)
- [Completed online trick](online/03-player-0-trick-complete.png)

Visual inspection of the lobby, shop, offline Majlis table, first online hand
and completed-trick screenshots found no release-blocking layout problem in
the captured viewport. Other images are retained as recorded evidence, without
claiming that hash verification alone establishes visual correctness.

The online report retains generated test identities and card-state evidence.
No credentials were recorded. No ranked game or global chat message was added;
the temporary guests' profiles remain with zero completed games.

A complete online match, long-running reliability, full original APK rule parity
and physical iPad/Safari play are not established by this smoke test. See the
[detailed online verification note](../native-online-browser-smoke.md).
