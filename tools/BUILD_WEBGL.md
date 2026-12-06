# Build the Kammelna WebAssembly player

Use **Unity 6000.3.8f1** with **Web Build Support**. The repository root is the
Unity project. A rebuild is necessary for the online native table, wallpaper
application and pending C# fixes; the supplied old WebAssembly player does not
contain later source changes.

## Current cloud build

**Unity Build Automation build #2 successfully exported source commit
`bfe2691` after all 426 Editor checks passed**: 394 engine/asset, 19 Arabic UI
and 13 online presentation checks, with zero failures. The log recorded
`KAMMELNA_BUILD_MANIFEST` and `KAMMELNA_CLOUD_POST_EXPORT_OK` at
**2026-12-07 00:26:01 GST** (2026-12-06 20:26:01 UTC in Unity's log).

The dashboard lists a **28.55 MB build ZIP**. Its normal download redirected to
`prd-azure-eastus-01-cloud.plasticscm.com`, where Brave displayed
`ERR_BLOCKED_BY_CLIENT`; the browser connection then stopped responding.
**No archive has been downloaded or imported, no native browser check has run
against this export, and Pages remains on the previous player.** The next step
is obtaining the existing archive, not starting another Unity build.

Build #1 stopped at an online-state regression. Build #2 includes its decoder
fix and five literal service-state fixtures. See the
[build #2 evidence and remaining steps](../BuildReports/cloud-build-2.md).

[Open build #2](https://cloud.unity.com/organizations/18968509149608/projects/fc16d10b-06a2-4f37-8319-3c1bc83a0a2a/cloud-build/buildtargets/kammelna-webgl-online/builds/2)

| Setting | Configured value |
| --- | --- |
| Target name / ID | Kammelna WebGL Online / `kammelna-webgl-online` |
| Source branch | `main` |
| Project directory | Repository root |
| Editor / platform | `6000.3.8f1` / Web |
| Builder | Windows 11 24H2, Windows Micro, 8 vCPU / 16 GB RAM / 512 GB |
| Pre-export method | `Kammelna.EditorTools.KammelnaBuild.CloudBuildPreExport` |
| Post-export method | `Kammelna.EditorTools.KammelnaBuild.CloudBuildPostExport` |
| Automatic builds / schedule | Disabled; builds are started deliberately |

At setup on **2026-12-06**, Unity showed **200 of 200 free Windows build minutes
remaining**, with zero used. This is the observed allocation at setup, not an
unlimited-build promise. Check the remaining allowance before another build.

The pre-export hook checks the editor/target, runs all three Editor suites,
preserves or creates the bootstrap scene and configures the WebGL template.
The post-export hook uses Unity's actual export directory, validates the new
artifacts and native bridge, copies the current reports and writes the manifest.
It rejects an export that contains the supplied old player.

## Local Windows build

Use an activated Unity installation. Close this project in the Editor, then run
from its root in PowerShell:

```powershell
& .\tools\build-webgl.ps1
```

The helper finds the matching editor in the usual Unity Hub location or a
sibling `UnityEditors` folder. To select another installation:

```powershell
& .\tools\build-webgl.ps1 -UnityPath 'C:\Unity\6000.3.8f1\Editor\Unity.exe'
```

To run the engine/asset, Arabic UI and online presentation suites without
exporting a player:

```powershell
& .\tools\build-webgl.ps1 -TestsOnly
```

Logs receive unique names under `BuildReports`. If local PowerShell policy
blocks the helper, use the Unity menu or direct command below; the helper does
not change system policy.

## Unity menu or direct command

Open the project, select **Web** under **File → Build Profiles** and switch to
it. Choose **Kammelna → Build WebGL**, or **Kammelna → Run All Tests** to run only
the three Editor suites.

For batch automation, call the installed Unity executable with:

```text
-batchmode -quit -buildTarget WebGL -projectPath /absolute/path/kammelna-web -executeMethod Kammelna.EditorTools.KammelnaBuild.BuildWebGL -logFile /absolute/path/webgl-build.log
```

Quote paths containing spaces. Set the target before importing the project;
the build method rejects a different active target.

## Required output and build evidence

A local build writes `Builds/WebGL`; UBA supplies its own export directory.
A valid export includes:

- Resolved `index.html` and exactly one nonempty uncompressed loader,
  framework, data and WebAssembly artifact under `Build`.
- The online native capability/acknowledgement bridge in the linked framework.
- The complete `Menu` tree, including online UI/client scripts, styles,
  recovered artwork, fonts and wallpapers.
- Current `test-report.json`, `test-report.txt`, `ui-test-report.txt` and
  `online-presentation-test-report.txt` under its `BuildReports` directory.
- `build-manifest.json`, recording the editor, build time, build kind,
  native bridge version and SHA-256 hashes of source inputs and outputs.

The build log must show the test success markers and final build/export
success, not just a completed download or generated folder. A manifest
describes the files when exported; changing source requires another Unity
build, and editing exported files changes their recorded hashes.

## Continue from build #2 and publish the complete export

Keep the prepared tooling and records on `release/unity-online-build-2` while
the artifact is unavailable. The authored Unity inputs on that branch must
still match `bfe2691` for source comparison. No imported player or successful
new browser run should be recorded until its bytes are available.

1. Open build #2 in the authenticated Unity dashboard and obtain its existing
   ZIP through the normal download control once browser access is available.
   Retain the complete archive and its build logs/reports.
2. Validate the archive against the checkout without changing the old player:

   ```text
   python tools/import-cloud-build.py UNITY_BUILD_2.zip --validate-only
   ```

   The importer checks source/output hashes, the native bridge and successful
   Editor reports. Do not skip source comparison to force a mismatched import.
3. Import the validated archive, pack the WebAssembly transport copy and check
   the exported files and bridge:

   ```text
   python tools/import-cloud-build.py UNITY_BUILD_2.zip
   python tools/prepare-webgl.py --pack
   node tools/check-webgl.mjs
   node tools/check-menu-bridge.mjs
   ```

   Validation failures leave the previous output intact. Keep the matching
   HTML, loader, framework, data, assets, Editor reports and manifest together.
4. With `CHROME_BIN` and `PLAYWRIGHT_MODULE` set to installed dependencies,
   run the prepared ten-step offline browser gate:

   ```text
   node tools/check-menu-live.cjs Builds/WebGL BuildReports/release-offline-browser
   ```

   It covers initialization, mode selection, wallpaper preview/application,
   native Play/Home/Resume, reload persistence, rules and unavailable-WebGL
   behavior. External requests are blocked; it creates no online identities.
5. Run the actual online browser check with `ONLINE_LIVE_TEST=1` and the same
   browser dependencies:

   ```text
   node tools/check-online-browser.cjs Builds/WebGL BuildReports/release-online-browser
   ```

   It uses four separate guest identities and the live UGS service, with native
   table acknowledgements and actions in at least two clients. Inspect the
   report, screenshots and any errors. Offline practice, private hands/actions,
   room return, reconnect and wallpaper behavior need actual browser evidence.
6. Bring the complete validated output and release tooling to `main` with
   `[skip ci]` to avoid the normal push deployment, then manually run **Publish
   Kammelna WebGL** with **verify_online** enabled. That dispatch runs both
   browser gates before deployment. Record the deployed commit and actual
   workflow outcome. Complete-match and physical iPad checks remain separate
   from these smoke tests.

UBA does not automatically write a build back to GitHub. The Pages workflow
publishes checked-in output; it does not compile C# or deploy Cloud Code.
Deploy the `KammelnaWeb` script separately as described in
[the server guide](../server/README.md).

The pack helper stores the original WebAssembly bytes in `*.wasm.gz` with a
size/checksum record. Pages restores the uncompressed file before publication.
Serve `.wasm` as `application/wasm`, JavaScript as `application/javascript`
and `.data` as `application/octet-stream`. A `file://` launch is unsupported.

## What a build does and does not establish

The new player renders this port's own server-authorized room state and retains
separate offline practice. It does not restore original Kammelna accounts,
purchases or the original multiplayer backend. Editor tests and artifact hashes
establish their stated checks; actual browser interaction is still required
to verify the native renderer, and desktop Chrome results do not establish
physical iPad/Safari compatibility.

## Unity references

- [BuildPipeline API](https://docs.unity.com/en-us/engine/6000.3/script-reference/unityeditor/buildpipeline)
- [Command-line player builds](https://docs.unity3d.com/6000.3/Documentation/Manual/build-command-line.html)
- [WebGL player settings API](https://docs.unity.com/en-us/engine/6000.3/script-reference/unityeditor/playersettings/webgl)
