using System;
using System.IO;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Kammelna.EditorTools
{
    /// <summary>
    /// Batch-mode WebGL build for the reconstructed project.
    /// Run with:
    ///   Unity.exe -batchmode -quit -buildTarget WebGL -projectPath ... -executeMethod
    ///   Kammelna.EditorTools.KammelnaBuild.BuildWebGL
    /// </summary>
    public static class KammelnaBuild
    {
        public const string ScenePath = "Assets/Scenes/Main.unity";
        public const string BuildPath = "Builds/WebGL";
        public const string ExpectedEditorVersion = "6000.3.8f1";
        private const string PreparedKey = "Kammelna.WebGL.PreparedForExport";
        private const string SuppliedPlayerHash = "c53df8771b9723e121af4f5c824d69a40e8542447f238420ded35bedc9ed8835";

        [Serializable]
        private sealed class HashedFile
        {
            public string path;
            public long sizeBytes;
            public string sha256;
        }

        [Serializable]
        private sealed class BuildManifest
        {
            public int schemaVersion = 2;
            public string unityVersion;
            public string builtAtUtc;
            public string target = "WebGL";
            public string sourceBasis = "Reconstructed client with original artwork";
            public string buildKind;
            public int nativeBridgeVersion = 1;
            public string verification = "Editor tests and artifact integrity; browser testing is separate";
            public HashedFile[] sources;
            public HashedFile[] artifacts;
        }

        [MenuItem("Kammelna/Run All Tests")]
        public static void RunTests()
        {
            KammelnaTests.RunBatch();
            KammelnaUiTests.RunBatch();
            KammelnaOnlineTests.RunBatch();
            Debug.Log("KAMMELNA_ALL_TESTS_OK");
        }

        // UBA Advanced settings > Pre-export method:
        // Kammelna.EditorTools.KammelnaBuild.CloudBuildPreExport
        // The documented parameterless signature needs no UnityEngine.CloudBuild package.
        public static void CloudBuildPreExport()
        {
            PreparePlayer();
            Debug.Log("KAMMELNA_CLOUD_PRE_EXPORT_OK");
        }

        // UBA Advanced settings > Post-export method:
        // Kammelna.EditorTools.KammelnaBuild.CloudBuildPostExport
        // UBA supplies the real output directory; never substitute the checked-in old player.
        public static void CloudBuildPostExport(string exportPath)
        {
            FinalizeExport(ExportDirectory(exportPath), "Unity Build Automation");
            Debug.Log("KAMMELNA_CLOUD_POST_EXPORT_OK " + exportPath);
        }

        private static void PreparePlayer()
        {
            SessionState.SetBool(PreparedKey, false);
            Preflight();
            RunTests();
            CreateBootstrapScene();
            ConfigurePlayer();
            AssetDatabase.SaveAssets();
            // SessionState survives a domain reload, but not a new Editor process.
            // Cached files from an earlier cloud job cannot stand in for this gate.
            SessionState.SetBool(PreparedKey, true);
        }

        [MenuItem("Kammelna/Build WebGL")]
        public static void BuildWebGL()
        {
            PreparePlayer();

            BuildPlayerOptions options = new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = BuildPath,
                target = BuildTarget.WebGL,
                targetGroup = BuildTargetGroup.WebGL,
                options = BuildOptions.None
            };

            BuildReport report = BuildPipeline.BuildPlayer(options);
            BuildSummary summary = report.summary;
            Debug.Log(string.Format(
                "KAMMELNA_BUILD result={0} size={1} bytes errors={2} warnings={3} output={4}",
                summary.result, summary.totalSize, summary.totalErrors, summary.totalWarnings,
                Path.GetFullPath(BuildPath)));

            if (summary.result != BuildResult.Succeeded)
                throw new Exception("WebGL build failed: " + summary.result);

            FinalizeExport(Path.GetFullPath(BuildPath), "Unity Editor");
            Debug.Log("KAMMELNA_BUILD_OK " + Path.Combine(BuildPath, "index.html"));
        }

        private static void Preflight()
        {
            if (Application.unityVersion != ExpectedEditorVersion)
                throw new InvalidOperationException("This project uses Unity " + ExpectedEditorVersion +
                    ". Open it in that editor to produce a comparable build. Current: " + Application.unityVersion);
            if (!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.WebGL, BuildTarget.WebGL))
                throw new InvalidOperationException("Web Build Support is missing. Add it to Unity " +
                    ExpectedEditorVersion + " in Unity Hub before building.");
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
                throw new InvalidOperationException("Switch the active Build Profile to Web before building. " +
                    "For batch mode, launch Unity with -buildTarget WebGL.");
            if (!File.Exists("Assets/WebGLTemplates/Kammelna/index.html"))
                throw new FileNotFoundException("The Kammelna WebGL template is missing.");
            foreach (string relative in new[] {
                "Assets/Plugins/WebGL/KammelnaOnline.jslib",
                "Assets/WebGLTemplates/Kammelna/Menu/menu.js",
                "Assets/WebGLTemplates/Kammelna/Menu/bridge.js",
                "Assets/WebGLTemplates/Kammelna/Menu/online-client.js",
                "Assets/WebGLTemplates/Kammelna/Menu/online.js"
            })
                if (!File.Exists(relative)) throw new FileNotFoundException("Client build input is missing: " + relative);
        }

        private static void CreateBootstrapScene()
        {
            // Keep an existing scene intact: rebuilding must not erase later scene edits.
            if (File.Exists(ScenePath))
            {
                EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
                return;
            }
            if (!Application.isBatchMode && !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
                throw new OperationCanceledException("Build cancelled before creating the bootstrap scene.");
            Directory.CreateDirectory("Assets/Scenes");
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            GameObject cameraGo = new GameObject("Main Camera", typeof(Camera), typeof(AudioListener));
            cameraGo.tag = "MainCamera";
            Camera camera = cameraGo.GetComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0.055f, 0.035f, 0.025f, 1f);
            camera.orthographic = true;
            camera.orthographicSize = 5f;
            camera.cullingMask = 0;
            camera.depth = -10f;
            cameraGo.transform.position = new Vector3(0f, 0f, -10f);

            GameObject app = new GameObject("Kammelna Application");
            app.AddComponent<KammelnaGame>();

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(ScenePath, true)
            };
            Debug.Log("KAMMELNA_SCENE_SAVED " + ScenePath);
        }

        private static string ExportDirectory(string exportPath)
        {
            if (string.IsNullOrWhiteSpace(exportPath))
                throw new ArgumentException("UBA did not supply an export path.");
            string directory = Path.GetFullPath(exportPath);
            if (File.Exists(directory) && Path.GetFileName(directory) == "index.html")
                directory = Path.GetDirectoryName(directory);
            if (!Directory.Exists(directory) || !File.Exists(Path.Combine(directory, "index.html")))
                throw new IOException("The supplied WebGL export path has no index.html: " + directory);
            return directory;
        }

        private static void FinalizeExport(string outputRoot, string buildKind)
        {
            if (!SessionState.GetBool(PreparedKey, false))
                throw new InvalidOperationException("Run the Kammelna pre-export hook in this Editor session before validating a build.");
            try
            {
                ValidateArtifacts(outputRoot);
                CopyVerificationReports(outputRoot);
                WriteBuildManifest(outputRoot, buildKind);
            }
            finally { SessionState.SetBool(PreparedKey, false); }
        }

        private static string RequireArtifact(string directory, string pattern)
        {
            string[] matches = Directory.Exists(directory) ? Directory.GetFiles(directory, pattern) : new string[0];
            if (matches.Length != 1 || new FileInfo(matches[0]).Length == 0)
                throw new IOException("Expected exactly one non-empty uncompressed " + pattern + " in " + directory);
            return matches[0];
        }

        private static void ValidateArtifacts(string outputRoot)
        {
            string indexPath = Path.Combine(outputRoot, "index.html");
            if (!File.Exists(indexPath)) throw new IOException("The WebGL export is missing index.html.");
            string directory = Path.Combine(outputRoot, "Build");
            string loader = RequireArtifact(directory, "*.loader.js");
            string framework = RequireArtifact(directory, "*.framework.js");
            string data = RequireArtifact(directory, "*.data");
            string wasm = RequireArtifact(directory, "*.wasm");
            using (FileStream stream = File.OpenRead(wasm))
            {
                byte[] expected = { 0, 97, 115, 109, 1, 0, 0, 0 };
                foreach (byte value in expected)
                    if (stream.ReadByte() != value)
                        throw new IOException("The generated WebGL.wasm does not have a WebAssembly header.");
            }
            string index = File.ReadAllText(indexPath);
            if (index.Contains("{{{"))
                throw new IOException("The generated index.html still contains unresolved Unity template variables.");
            // UBA may choose a different artifact stem from the local 'WebGL'.
            foreach (string artifact in new[] { loader, framework, data, wasm })
                if (!index.Contains(Path.GetFileName(artifact)))
                    throw new IOException("The launcher does not reference its exported artifact: " + Path.GetFileName(artifact));
            if (HashFile(wasm) == SuppliedPlayerHash)
                throw new IOException("The export still contains the supplied old player, not the rebuilt online-capable client.");
            string frameworkSource = File.ReadAllText(framework);
            foreach (string marker in new[] { "KammelnaNativeCapabilities", "onStateApplied", "onViewRejected", "stateAck" })
                if (!frameworkSource.Contains(marker))
                    throw new IOException("The native browser bridge is missing from the linked WebGL framework: " + marker);
            foreach (string relative in new[] { "Menu/menu.js", "Menu/menu.css", "Menu/bridge.js",
                "Menu/online-client.js", "Menu/online.js", "Menu/online.css" })
            {
                string path = Path.Combine(outputRoot, relative);
                if (!File.Exists(path) || new FileInfo(path).Length == 0)
                    throw new IOException("The exported lobby is missing: " + relative);
            }
        }

        private static void CopyVerificationReports(string outputRoot)
        {
            string source = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "BuildReports"));
            string target = Path.Combine(outputRoot, "BuildReports");
            Directory.CreateDirectory(target);
            foreach (string file in new[] { "test-report.json", "test-report.txt", "ui-test-report.txt",
                "online-presentation-test-report.txt" })
            {
                string report = Path.Combine(source, file);
                if (!File.Exists(report)) throw new IOException("The current Editor verification report is missing: " + file);
                File.Copy(report, Path.Combine(target, file), true);
            }
        }

        private static string HashFile(string path)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream stream = File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }

        private static HashedFile DescribeFile(string path, string relativeTo)
        {
            string prefix = Path.GetFullPath(relativeTo).TrimEnd(Path.DirectorySeparatorChar,
                Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string absolute = Path.GetFullPath(path);
            return new HashedFile {
                path = absolute.Substring(prefix.Length).Replace('\\', '/'),
                sizeBytes = new FileInfo(absolute).Length,
                sha256 = HashFile(absolute)
            };
        }

        private static void WriteBuildManifest(string outputRoot, string buildKind)
        {
            string root = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            List<HashedFile> sources = new List<HashedFile>();
            foreach (string directory in new[] { "Assets", "Packages", "ProjectSettings" })
            {
                string[] paths = Directory.GetFiles(Path.Combine(root, directory), "*", SearchOption.AllDirectories);
                Array.Sort(paths, StringComparer.Ordinal);
                foreach (string path in paths)
                    sources.Add(DescribeFile(path, root));
            }
            List<HashedFile> artifacts = new List<HashedFile>();
            string manifestPath = Path.GetFullPath(Path.Combine(outputRoot, "build-manifest.json"));
            string[] outputPaths = Directory.GetFiles(outputRoot, "*", SearchOption.AllDirectories);
            Array.Sort(outputPaths, StringComparer.Ordinal);
            foreach (string path in outputPaths)
                if (!string.Equals(Path.GetFullPath(path), manifestPath, StringComparison.OrdinalIgnoreCase))
                    artifacts.Add(DescribeFile(path, outputRoot));
            BuildManifest manifest = new BuildManifest {
                unityVersion = Application.unityVersion,
                builtAtUtc = DateTime.UtcNow.ToString("o"),
                buildKind = buildKind,
                sources = sources.ToArray(),
                artifacts = artifacts.ToArray()
            };
            File.WriteAllText(manifestPath, JsonUtility.ToJson(manifest, true), new UTF8Encoding(false));
            Debug.Log("KAMMELNA_BUILD_MANIFEST " + manifestPath);
        }

        private static void ConfigurePlayer()
        {
            PlayerSettings.companyName = "Kammelna Local Reconstruction";
            PlayerSettings.productName = "Kammelna Baloot";
            PlayerSettings.bundleVersion = "3.10.1-reconstruction";
            PlayerSettings.runInBackground = true;

            PlayerSettings.WebGL.template = "PROJECT:Kammelna";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.dataCaching = true;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
            PlayerSettings.WebGL.nameFilesAsHashes = false;
            PlayerSettings.defaultWebScreenWidth = 1080;
            PlayerSettings.defaultWebScreenHeight = 1920;

            QualitySettings.vSyncCount = 1;
            QualitySettings.antiAliasing = 2;
        }
    }
}
