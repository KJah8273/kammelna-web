# Rebuild the Unity WebGL game

The uploaded project uses **Unity 6000.3.8f1**. Install that editor version with **Web Build Support** in Unity Hub. Use a normal, activated Unity installation. This project reconstructs local Baloot gameplay; rebuilding it does not recover the original online service.

## Windows

Close this project in Unity, then run from its root in PowerShell:

```powershell
& .\tools\build-webgl.ps1
```

The helper finds the matching editor in the usual Unity Hub location, or in a sibling `UnityEditors` folder. For a different installation:

```powershell
& .\tools\build-webgl.ps1 -UnityPath 'C:\Unity\6000.3.8f1\Editor\Unity.exe'
```

To run only the existing engine/asset suite and the new UI regression suite:

```powershell
& .\tools\build-webgl.ps1 -TestsOnly
```

The helper writes a uniquely named Unity log under `BuildReports`. If your local PowerShell policy prevents scripts from running, use the Unity menu or direct Unity command below; this helper does not change system policy.

## Unity menu or command line

Open the project with Unity 6000.3.8f1, select **Web** in **File → Build Profiles**, switch to that profile, then choose **Kammelna → Build WebGL**. The build runs both test suites before compiling. **Kammelna → Run All Tests** runs them without producing a player.

For automation on any system, call that system's Unity executable with these arguments, substituting absolute paths:

```text
-batchmode -quit -buildTarget WebGL -projectPath /absolute/path/KammelnaUnity -executeMethod Kammelna.EditorTools.KammelnaBuild.BuildWebGL -logFile /absolute/path/webgl-build.log
```

Paths containing spaces must be quoted for your shell. Select the target on the command line before Unity imports and compiles the project; the build method intentionally refuses a different active target.

## What a successful build produces

The output is `Builds/WebGL`. Success requires the Unity build report to pass, nonempty loader/framework/data/WebAssembly files, a valid WebAssembly header, and an HTML page with resolved template variables. Existing `Assets/Scenes/Main.unity` edits are preserved when rebuilding.

`build-manifest.json` records the editor version, UTC build time, and SHA-256 hashes for project inputs and generated outputs. Its artifact paths are relative to `Builds/WebGL`; its source paths are relative to the project root. Changing C# or assets after that build requires a new Unity build. The manifest describes the build at the time it was created; it is not proof of browser compatibility. Editing the generated HTML after building also changes its recorded hash.

Run the output through an HTTP/HTTPS server. The uncompressed `.wasm` file should be served as `application/wasm`, JavaScript as `application/javascript`, and `.data` as `application/octet-stream`. A successful editor build still needs a browser play test, particularly on the target iPad. Double-clicking `index.html` as a `file://` page is not a supported way to run it.

## Verification status of these changes

This update was prepared without an installed Unity editor. The new C# build gate and PowerShell helper have been reviewed, but must be executed on a machine with Unity 6000.3.8f1 to verify an updated compile. The previously supplied WebAssembly binary does not automatically contain later C# changes.

## Unity references

- [BuildPipeline API, including target support detection](https://docs.unity.com/en-us/engine/6000.3/script-reference/unityeditor/buildpipeline)
- [Build a player from the command line](https://docs.unity3d.com/6000.3/Documentation/Manual/build-command-line.html)
- [WebGL player settings API](https://docs.unity.com/en-us/engine/6000.3/script-reference/unityeditor/playersettings/webgl)
