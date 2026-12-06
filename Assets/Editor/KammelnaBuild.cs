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
            public int schemaVersion = 1;
            public string unityVersion;
            public string builtAtUtc;
            public string target = "WebGL";
            public string sourceBasis = "Local reconstruction";
            public string verification = "Editor tests and artifact integrity; browser testing is separate";
            public HashedFile[] sources;
            public HashedFile[] artifacts;
        }

        [MenuItem("Kammelna/Run All Tests")]
        public static void RunTests()
        {
            KammelnaTests.RunBatch();
            KammelnaUiTests.RunBatch();
            Debug.Log("KAMMELNA_ALL_TESTS_OK");
        }

        [MenuItem("Kammelna/Build WebGL")]
        public static void BuildWebGL()
        {
            Preflight();
            RunTests();
            CreateBootstrapScene();
            ConfigurePlayer();
            AssetDatabase.SaveAssets();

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

            ValidateArtifacts();
            WriteBuildManifest();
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

        private static void ValidateArtifacts()
        {
            string[] required = {
                "index.html", "Build/WebGL.loader.js", "Build/WebGL.framework.js",
                "Build/WebGL.data", "Build/WebGL.wasm"
            };
            foreach (string relative in required)
            {
                string path = Path.Combine(BuildPath, relative);
                if (!File.Exists(path) || new FileInfo(path).Length == 0)
                    throw new IOException("WebGL build is missing or has an empty artifact: " + relative);
            }
            using (FileStream stream = File.OpenRead(Path.Combine(BuildPath, "Build/WebGL.wasm")))
            {
                byte[] expected = { 0, 97, 115, 109, 1, 0, 0, 0 };
                foreach (byte value in expected)
                    if (stream.ReadByte() != value)
                        throw new IOException("The generated WebGL.wasm does not have a WebAssembly header.");
            }
            string index = File.ReadAllText(Path.Combine(BuildPath, "index.html"));
            if (index.Contains("{{{"))
                throw new IOException("The generated index.html still contains unresolved Unity template variables.");
        }

        private static HashedFile DescribeFile(string path, string relativeTo)
        {
            string prefix = Path.GetFullPath(relativeTo).TrimEnd(Path.DirectorySeparatorChar,
                Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string absolute = Path.GetFullPath(path);
            string hash;
            using (SHA256 sha = SHA256.Create())
            using (FileStream stream = File.OpenRead(absolute))
                hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
            return new HashedFile {
                path = absolute.Substring(prefix.Length).Replace('\\', '/'),
                sizeBytes = new FileInfo(absolute).Length,
                sha256 = hash
            };
        }

        private static void WriteBuildManifest()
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
            string manifestPath = Path.GetFullPath(Path.Combine(BuildPath, "build-manifest.json"));
            string[] outputPaths = Directory.GetFiles(BuildPath, "*", SearchOption.AllDirectories);
            Array.Sort(outputPaths, StringComparer.Ordinal);
            foreach (string path in outputPaths)
                if (!string.Equals(Path.GetFullPath(path), manifestPath, StringComparison.OrdinalIgnoreCase))
                    artifacts.Add(DescribeFile(path, BuildPath));
            BuildManifest manifest = new BuildManifest {
                unityVersion = Application.unityVersion,
                builtAtUtc = DateTime.UtcNow.ToString("o"),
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
