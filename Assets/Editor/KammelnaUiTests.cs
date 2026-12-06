using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

namespace Kammelna.EditorTools
{
    /// <summary>Focused regressions for the reconstructed Arabic browser UI.</summary>
    public static class KammelnaUiTests
    {
        private static readonly List<string> Results = new List<string>();
        private static int _failures;

        [MenuItem("Kammelna/Run UI Regression Tests")]
        public static void RunBatch()
        {
            Results.Clear();
            _failures = 0;

            Run("Arabic-Indic scores retain digit order", () =>
                Require(ArabicText.ForDisplay("الهدف ١٥٢ نقطة").Contains("١٥٢")));
            Run("Persian digits retain order", () =>
                Require(ArabicText.ForDisplay("الهدف ۱۵۲ نقطة").Contains("۱۵۲")));
            Run("Arabic-Indic number alone", () =>
                Equal("١٥٢", ArabicText.ForDisplay("١٥٢")));
            Run("Western version number", () =>
                Require(ArabicText.ForDisplay("الإصدار 3.10.1").Contains("3.10.1")));
            Run("Lam-alef remains isolated after alef", () =>
                Equal("\uFE8F\uFEFB", ArabicText.ForDisplay("لاب")));
            Run("Lam-alef stops joining the next word letter", () =>
                Equal("\uFE90\uFECB\uFEFC\uFE91", ArabicText.ForDisplay("بلاعب")));
            Run("Two lam-alef ligatures do not join", () =>
                Equal("\uFEFB\uFEFB", ArabicText.ForDisplay("لالا")));
            Run("Combining marks remain with their base", () =>
                Equal("\uFEFC\uFE91\u064E", ArabicText.ForDisplay("بَلا")));
            Run("Latin brackets keep their orientation", () =>
                Require(ArabicText.ForDisplay("الإصدار (3.10.1)").Contains("(3.10.1)")));
            Run("Nested Latin brackets", () =>
                Require(ArabicText.ForDisplay("الإصدار ([3.10.1])").Contains("([3.10.1])")));
            Run("Arabic brackets are mirrored with the RTL run", () =>
                Equal("(" + ArabicText.ForDisplay("كملنا") + ")", ArabicText.ForDisplay("(كملنا)")));
            Run("Spaces survive mixed Arabic and number runs", () =>
                Equal(ArabicText.ForDisplay("نقطة") + " 152 " + ArabicText.ForDisplay("الهدف"),
                    ArabicText.ForDisplay("الهدف 152 نقطة")));
            Run("Emoji surrogate pair stays intact", () =>
                Require(ArabicText.ForDisplay("لعبة \U0001F642").Contains("\U0001F642")));
            Run("Wrapping retains logical paragraph order", () =>
                Equal(ArabicText.ForDisplay("واحد") + "\n" + ArabicText.ForDisplay("اثنان") +
                    "\n" + ArabicText.ForDisplay("ثلاثة"),
                    ArabicText.ForDisplayWrapped("واحد اثنان ثلاثة", 5)));
            Run("Wrapping retains blank paragraphs", () =>
                Equal(ArabicText.ForDisplay("واحد") + "\n\n" + ArabicText.ForDisplay("اثنان"),
                    ArabicText.ForDisplayWrapped("واحد\n\nاثنان", 5)));
            Run("Long tokens split at intact text elements", () =>
                Equal("\U0001F642\n\U0001F642", ArabicText.ForDisplayWrapped(
                    "\U0001F642\U0001F642", 1f,
                    visual => StringInfo.ParseCombiningCharacters(visual).Length)));
            Run("Latin-only labels are preserved", () =>
                Equal("Unity (6000.3.8f1)", ArabicText.ForDisplay("Unity (6000.3.8f1)")));
            Run("Original recovered Hokom suit icons are available", () =>
            {
                string[] names = { "spade", "heart", "club", "diamond" };
                for (int suit = 0; suit < names.Length; suit++)
                {
                    Require(Resources.Load<Texture2D>("Art/suits/" + names[suit]) != null,
                        "Missing recovered icon " + names[suit]);
                    Sprite sprite = UiKit.SuitIcon(suit);
                    Require(sprite != null && sprite.name == "recovered_suit_" + names[suit],
                        "The original icon must be used instead of the fallback");
                }
            });
            Run("uGUI labels wrap before RTL reordering", TestFontLayout);

            string reportDirectory = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "BuildReports"));
            Directory.CreateDirectory(reportDirectory);
            string report = "Kammelna UI regression tests\n" + DateTime.UtcNow.ToString("o") + "\n\n" +
                string.Join("\n", Results.ToArray()) + "\n\nchecks=" + Results.Count +
                " failures=" + _failures + "\n";
            File.WriteAllText(Path.Combine(reportDirectory, "ui-test-report.txt"), report, new UTF8Encoding(false));
            Debug.Log(report);
            if (_failures > 0) throw new Exception("Kammelna UI regressions failed: " + _failures);
            Debug.Log("KAMMELNA_UI_TESTS_OK checks=" + Results.Count);
        }

        private static void TestFontLayout()
        {
            Font font = Resources.Load<Font>("Fonts/HacenLiner");
            Require(font != null, "Recovered body font is missing");
            GameObject root = new GameObject("UI regression root", typeof(RectTransform));
            try
            {
                string[] words = { "واحد", "اثنان", "ثلاثة" };
                Text text = UiKit.Label(root.transform, "RTL paragraph", "", 29, Color.white,
                    TextAnchor.UpperRight, Vector2.zero, Vector2.zero, Vector2.zero,
                    new Vector2(860f, 1200f), font, false);
                TextGenerationSettings settings = text.GetGenerationSettings(Vector2.zero);
                settings.horizontalOverflow = HorizontalWrapMode.Overflow;
                settings.verticalOverflow = VerticalWrapMode.Overflow;
                float maxWordWidth = 0f;
                foreach (string word in words)
                {
                    float width = text.cachedTextGeneratorForLayout.GetPreferredWidth(
                        ArabicText.ForDisplay(word), settings) / text.pixelsPerUnit;
                    maxWordWidth = Mathf.Max(maxWordWidth, width);
                }
                Require(maxWordWidth > 0f, "Font must provide measurable Arabic glyphs");
                text.rectTransform.sizeDelta = new Vector2(maxWordWidth + 3f, 1200f);
                UiKit.SetLabel(text, string.Join(" ", words));
                string[] lines = text.text.Split('\n');
                Require(lines.Length == 3, "Expected one logical word per line");
                for (int i = 0; i < words.Length; i++) Equal(ArabicText.ForDisplay(words[i]), lines[i]);
                Require(text.horizontalOverflow == HorizontalWrapMode.Overflow,
                    "Unity must not re-wrap visual RTL strings");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        private static void Run(string name, Action test)
        {
            try { test(); Results.Add("PASS " + name); }
            catch (Exception error)
            {
                _failures++;
                Results.Add("FAIL " + name + ": " + error.Message);
            }
        }

        private static void Require(bool condition, string message = "Unexpected output")
        {
            if (!condition) throw new Exception(message);
        }

        private static void Equal(string expected, string actual)
        {
            if (expected != actual)
                throw new Exception("Expected " + Escape(expected) + "; got " + Escape(actual));
        }

        private static string Escape(string value)
        {
            StringBuilder result = new StringBuilder();
            foreach (char c in value)
                result.Append(c >= 32 && c <= 126 ? c.ToString() : "\\u" + ((int)c).ToString("X4"));
            return result.ToString();
        }
    }
}
