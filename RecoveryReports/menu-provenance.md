# Browser main menu: artwork provenance and verification

## Scope

The browser main menu follows the user's supplied 709 × 1536 portrait screenshot
using artwork from the supplied game/recovery files. The screenshot is a layout
reference: it is not displayed as the interface, and no screenshot region was
cropped into a control or background.

The live menu is implemented in
`Assets/WebGLTemplates/Kammelna/Menu/menu.css` and `menu.js`. Its controls are real
HTML buttons. `Menu/bridge.js` connects them to callbacks already present in the
supplied Unity player. The original Android menu-controller implementation has
not been recovered or compiled into this interface.

## Original artwork and fonts

`Assets/WebGLTemplates/Kammelna/Menu/assets/provenance.json` records **51 files:
48 PNGs and three font files**. The principal scene reference is
`Assets/Scenes/Phone/02 Menu.unity` within the recovered exported project.

PNG extraction follows the scene's sprite references to the recovered atlas and
copies each sprite rectangle without resizing, recoloring or generating new
pixels. Unity's lower-left texture coordinates are converted to PNG row
coordinates. The manifest records each sprite path, atlas path and SHA-256,
rectangle, original nine-slice borders, output dimensions and output SHA-256.
Scaling and positioning happen in CSS. The inventory includes recovered assets
retained for reference as well as those currently displayed.

| Menu element | Example recovered source | Browser asset |
| --- | --- | --- |
| Main logo | `Sprite/kammelna_logo.asset` | `logo.png` |
| Header button | `Sprite/white_button_9_0.asset` | `header-button.png` |
| More icon | `Sprite/three_dots.asset` | `more.png` |
| Profile panel | `Sprite/user_panel_0.asset` | `profile-panel.png` |
| Green circular Play button | `Sprite/green_circle_button_4_0.asset` | `play-green.png` |
| Main controls background | `Sprite/darkBrown_gradient_extrudingTop_notch.asset` | `controls-panel.png` |
| White side buttons | `Sprite/white_alphaBorders_button_0.asset` | `side-button.png` |
| Bottom navigation background | `Sprite/brown_circleCenter_deep.asset` | `nav-panel.png` |
| Blank rank plate | `Sprite/brown_panel_2.asset` | `rank-plate.png` |

The logo, cards, rug, avatar, stat symbols, subscription/reward graphics and
navigation icons also come from those recovered atlases. The blank rank plate
uses its recorded left/right 80 and top/bottom 64 slice borders; the label
«جديد» is live text. No baked source label was erased from an image.

The font files are `HacenLiner.ttf`, `Sukar.ttf` and
`HacenLinerScreen-Regular.otf`. The first two are byte-for-byte copies of the
previously verified project resources. The OTF is preserved from
`Fonts/Common/HacenLiner/HacenLinerScreen-Regular.otf` in the recovered export.
Their individual hashes are in the manifest. The current stylesheet uses
HacenLiner for ordinary Arabic text and Sukar for display text.

## Missing advertisement artwork

The screenshot's **wooden tournament advertisement and silver tournament title
were not identified in the supplied archives**. The recovered `Mass Banner Item`
prefab has a dynamically assigned image rather than that saved banner artwork.

The additional archive audit is recorded in the manifest:

- All 1,720 regular files in `New folder (2).zip` match `recovery/input` by size
  and ZIP CRC.
- The 51 PNGs in `art.zip` do not add that banner or silver lettering.
- The supplied reconstructed Unity project adds no matching banner artwork.
- Relevant recovered sprite candidates and editor/build image paths were also
  inspected. A wooden Jackaroo board is a different asset and is not used as a
  substitute for the tournament advertisement.

The browser therefore uses an **original brown panel with readable Arabic
text** in this position. This is a known visual difference. It does not claim
pixel-identical recovery of the advertisement, and it invents no tournament
date, notification badge or event availability.

## Interactive behavior and player boundary

The four existing compiled artifacts—`WebGL.wasm`, `WebGL.data`,
`WebGL.loader.js` and `WebGL.framework.js`—remain unchanged. Their hashes are
recorded in `BuildReports/live-smoke-test.md`. This menu update does not put the
pending gameplay, text-rendering, suit-icon or in-game-layout C# changes into
those binaries.

The browser bridge uses the real player's registered button callbacks for Play,
Resume and sound, and its existing return-to-menu method for saving. It does
not fabricate a restored game from a browser flag. A local save hint controls
whether Resume is offered; the actual Unity resume callback still has to exist
and succeed. More exposes the native menu for older saves that predate that hint.

The guest name is a browser-local menu preference, not an original game account
or a synchronized player identity. Rules and information dialogs are authored
browser content. The existing sound control exposes a toggle without a reliable
state getter, so its menu label is neutral rather than asserting a guessed state.

Friends, rankings, online rooms, chat, purchases and tournaments have no service
implementation in this port. Their controls display an unavailable explanation.
No original account, matchmaking or payment backend is contacted by this menu.
If WebGL2 startup fails, the user can return to the menu; Play remains unavailable
and explains the persistent reason with a retry control.

The visual layout scales from the supplied portrait reference and handles safe
areas. The Unity game table still uses the supplied reconstruction's 1080 × 1920
stage. The original 2560 × 1920 tablet game scene and other in-game screens have
not been restored by this HTML menu work.

## Deployment and verification

`tools/update-web-shell.py` copies the template HTML and its `Menu` directory to
`Builds/WebGL`; it does not rebuild Unity. Static artifact/shell validation
currently passes **26 checks**. JavaScript syntax and referenced asset existence
were also checked.

The [dedicated menu CI run](https://github.com/KJah8273/kammelna-web/actions/runs/47687441846)
for commit `18205ec` passed **nine real Chromium integration steps**. It used
Chrome **158.0.8127.88**, WebGL2 through ANGLE/SwiftShader, and the enabled Chromium
sandbox. The ordinary software-rendering configuration worked; the explicit
SwiftShader opt-in fallback was not needed. Its report captured zero console
errors and zero page exceptions.

The checks cover real Unity initialization, Play dispatch, returning home,
same-session Resume, saved-game Resume after reload, local profile persistence,
the rules dialog and a separately simulated missing-WebGL2 condition. The latter
checks return-to-menu, the persistent failure reason and retry reload. Screenshots
record the actual lobby and game canvas. See `BuildReports/menu-smoke-test.md`
for the verification record and evidence links.

The earlier desktop Brave smoke test remains evidence for the unchanged
player: it observed one completed Hokom round, the next deal and save/resume.
It predates this HTML lobby and is documented separately in
`BuildReports/live-smoke-test.md`. Neither test establishes a complete match,
all original rules, performance on a physical iPad, or restoration of the full
Android client.
