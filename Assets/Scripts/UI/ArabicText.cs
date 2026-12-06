using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Kammelna
{
    /// <summary>
    /// Arabic shaping + a small RTL reordering pass for Unity's legacy uGUI Text.
    ///
    /// Unity's built-in Text renders a string left to right and does not perform
    /// Arabic contextual shaping.  The recovered Kammelna fonts include the
    /// Unicode Arabic Presentation Forms, so this helper maps logical Arabic to
    /// isolated/final/initial/medial glyphs, forms lam-alef ligatures and emits a
    /// visually ordered string for a left-to-right renderer.  Digits and Latin
    /// runs are kept in logical order (a simple bidi approximation).
    ///
    /// This is a reconstruction helper, not a recovered original component.
    /// </summary>
    public static class ArabicText
    {
        private const int TableSize = 0x0700;
        private static readonly char[] Isolated = new char[TableSize];
        private static readonly char[] Final = new char[TableSize];
        private static readonly char[] Initial = new char[TableSize];
        private static readonly char[] Medial = new char[TableSize];
        private static readonly byte[] Join = new byte[TableSize]; // 0 none, 1 right, 2 dual

        static ArabicText()
        {
            Add('\u0621', '\uFE80', '\uFE80', '\uFE80', '\uFE80', 0); // hamza
            Add('\u0622', '\uFE81', '\uFE82', '\uFE81', '\uFE81', 1); // alef madda
            Add('\u0623', '\uFE83', '\uFE84', '\uFE83', '\uFE83', 1); // alef hamza above
            Add('\u0624', '\uFE85', '\uFE86', '\uFE85', '\uFE85', 1); // waw hamza
            Add('\u0625', '\uFE87', '\uFE88', '\uFE87', '\uFE87', 1); // alef hamza below
            Add('\u0626', '\uFE89', '\uFE8A', '\uFE8B', '\uFE8C', 2); // yeh hamza
            Add('\u0627', '\uFE8D', '\uFE8E', '\uFE8D', '\uFE8D', 1); // alef
            Add('\u0628', '\uFE8F', '\uFE90', '\uFE91', '\uFE92', 2); // beh
            Add('\u0629', '\uFE93', '\uFE94', '\uFE93', '\uFE93', 1); // teh marbuta
            Add('\u062A', '\uFE95', '\uFE96', '\uFE97', '\uFE98', 2); // teh
            Add('\u062B', '\uFE99', '\uFE9A', '\uFE9B', '\uFE9C', 2); // theh
            Add('\u062C', '\uFE9D', '\uFE9E', '\uFE9F', '\uFEA0', 2); // jeem
            Add('\u062D', '\uFEA1', '\uFEA2', '\uFEA3', '\uFEA4', 2); // hah
            Add('\u062E', '\uFEA5', '\uFEA6', '\uFEA7', '\uFEA8', 2); // khah
            Add('\u062F', '\uFEA9', '\uFEAA', '\uFEA9', '\uFEA9', 1); // dal
            Add('\u0630', '\uFEAB', '\uFEAC', '\uFEAB', '\uFEAB', 1); // thal
            Add('\u0631', '\uFEAD', '\uFEAE', '\uFEAD', '\uFEAD', 1); // reh
            Add('\u0632', '\uFEAF', '\uFEB0', '\uFEAF', '\uFEAF', 1); // zain
            Add('\u0633', '\uFEB1', '\uFEB2', '\uFEB3', '\uFEB4', 2); // seen
            Add('\u0634', '\uFEB5', '\uFEB6', '\uFEB7', '\uFEB8', 2); // sheen
            Add('\u0635', '\uFEB9', '\uFEBA', '\uFEBB', '\uFEBC', 2); // sad
            Add('\u0636', '\uFEBD', '\uFEBE', '\uFEBF', '\uFEC0', 2); // dad
            Add('\u0637', '\uFEC1', '\uFEC2', '\uFEC3', '\uFEC4', 2); // tah
            Add('\u0638', '\uFEC5', '\uFEC6', '\uFEC7', '\uFEC8', 2); // zah
            Add('\u0639', '\uFEC9', '\uFECA', '\uFECB', '\uFECC', 2); // ain
            Add('\u063A', '\uFECD', '\uFECE', '\uFECF', '\uFED0', 2); // ghain
            Add('\u0641', '\uFED1', '\uFED2', '\uFED3', '\uFED4', 2); // feh
            Add('\u0642', '\uFED5', '\uFED6', '\uFED7', '\uFED8', 2); // qaf
            Add('\u0643', '\uFED9', '\uFEDA', '\uFEDB', '\uFEDC', 2); // kaf
            Add('\u0644', '\uFEDD', '\uFEDE', '\uFEDF', '\uFEE0', 2); // lam
            Add('\u0645', '\uFEE1', '\uFEE2', '\uFEE3', '\uFEE4', 2); // meem
            Add('\u0646', '\uFEE5', '\uFEE6', '\uFEE7', '\uFEE8', 2); // noon
            Add('\u0647', '\uFEE9', '\uFEEA', '\uFEEB', '\uFEEC', 2); // heh
            Add('\u0648', '\uFEED', '\uFEEE', '\uFEED', '\uFEED', 1); // waw
            Add('\u0649', '\uFEEF', '\uFEF0', '\uFEEF', '\uFEEF', 1); // alef maksura
            Add('\u064A', '\uFEF1', '\uFEF2', '\uFEF3', '\uFEF4', 2); // yeh
            Add('\u0640', '\u0640', '\u0640', '\u0640', '\u0640', 2); // tatweel

            // Common extended letters (Persian/Urdu) that may appear in names.
            Add('\u067E', '\uFB56', '\uFB57', '\uFB58', '\uFB59', 2); // peh
            Add('\u0686', '\uFB7A', '\uFB7B', '\uFB7C', '\uFB7D', 2); // tcheh
            Add('\u0698', '\uFB8A', '\uFB8B', '\uFB8A', '\uFB8A', 1); // jeh
            Add('\u06A9', '\uFB8E', '\uFB8F', '\uFB90', '\uFB91', 2); // keheh
            Add('\u06AF', '\uFB92', '\uFB93', '\uFB94', '\uFB95', 2); // gaf
            Add('\u06CC', '\uFBFC', '\uFBFD', '\uFBFE', '\uFBFF', 2); // farsi yeh
        }

        private static void Add(char c, char iso, char fin, char init, char med, byte join)
        {
            int i = c;
            if (i < 0 || i >= TableSize) return;
            Isolated[i] = iso; Final[i] = fin; Initial[i] = init; Medial[i] = med; Join[i] = join;
        }

        private static bool IsArabicChar(char c)
        {
            return (c >= '\u0600' && c <= '\u06FF')
                || (c >= '\u0750' && c <= '\u077F')
                || (c >= '\u08A0' && c <= '\u08FF')
                || (c >= '\uFB50' && c <= '\uFDFF')
                || (c >= '\uFE70' && c <= '\uFEFF');
        }

        private static bool IsMark(char c)
        {
            return (c >= '\u064B' && c <= '\u065F')
                || (c >= '\u0610' && c <= '\u061A')
                || c == '\u0670'
                || (c >= '\u06D6' && c <= '\u06ED')
                || (c >= '\u08D3' && c <= '\u08FF');
        }

        private static bool IsArabicPunctuation(char c) =>
            c == '\u060C' || c == '\u061B' || c == '\u061F' || c == '\u066A' || c == '\u066B' || c == '\u066C';

        private static bool CanJoinNext(char c) => c < TableSize && Join[c] == 2;

        private static bool CanJoinPrev(char c) => c < TableSize && Join[c] != 0;

        private sealed class Cluster
        {
            public char Base;
            public string Suffix = "";
            public string Shaped;
            public bool Arabic;
            public bool Ltr;
            public bool Rtl;
            public bool JoinsPrevious;
            public bool JoinsNext;
        }

        /// <summary>Shape and visually reorder a logical Arabic string.</summary>
        public static string ForDisplay(string logical)
        {
            if (string.IsNullOrEmpty(logical)) return "";
            string[] lines = logical.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            StringBuilder result = new StringBuilder(logical.Length + 16);
            for (int i = 0; i < lines.Length; i++)
            {
                if (i > 0) result.Append('\n');
                result.Append(ShapeLine(lines[i]));
            }
            return result.ToString();
        }

        /// <summary>Wrap logical words using a character-width estimate, then shape each line.</summary>
        public static string ForDisplayWrapped(string logical, int maxChars)
        {
            return ForDisplayWrapped(logical, maxChars, visual => visual.Length);
        }

        /// <summary>
        /// Wrap logical words using the rendered width, then reorder each line.
        /// Wrapping an already visually ordered RTL paragraph in uGUI moves its
        /// ending words onto the first line, so layout must happen in this order.
        /// </summary>
        public static string ForDisplayWrapped(string logical, float maxWidth, Func<string, float> measureVisual)
        {
            if (string.IsNullOrEmpty(logical)) return "";
            if (maxWidth <= 0f || measureVisual == null) return ForDisplay(logical);
            List<string> output = new List<string>();
            string[] paragraphs = logical.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            for (int p = 0; p < paragraphs.Length; p++)
            {
                string[] words = paragraphs[p].Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                string current = "";
                for (int w = 0; w < words.Length; w++)
                {
                    string candidate = current.Length == 0 ? words[w] : current + " " + words[w];
                    if (measureVisual(ShapeLine(candidate)) <= maxWidth)
                    {
                        current = candidate;
                        continue;
                    }
                    if (current.Length > 0)
                    {
                        output.Add(ShapeLine(current));
                        current = "";
                    }

                    // An unusually long word/identifier still fits the label.
                    // Keep surrogate pairs and combining marks together.
                    string remaining = words[w];
                    while (measureVisual(ShapeLine(remaining)) > maxWidth)
                    {
                        int[] boundaries = StringInfo.ParseCombiningCharacters(remaining);
                        if (boundaries.Length <= 1) break;
                        int cut = boundaries[1];
                        for (int e = 2; e <= boundaries.Length; e++)
                        {
                            int end = e == boundaries.Length ? remaining.Length : boundaries[e];
                            if (measureVisual(ShapeLine(remaining.Substring(0, end))) > maxWidth) break;
                            cut = end;
                        }
                        output.Add(ShapeLine(remaining.Substring(0, cut)));
                        remaining = remaining.Substring(cut);
                        if (remaining.Length == 0) break;
                    }
                    current = remaining;
                }
                output.Add(ShapeLine(current));
            }
            return string.Join("\n", output.ToArray());
        }

        private static string ShapeLine(string line)
        {
            if (string.IsNullOrEmpty(line)) return "";

            // 1. Build clusters: a base character plus any following combining marks.
            List<Cluster> clusters = new List<Cluster>(line.Length);
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (IsMark(c) && clusters.Count > 0)
                {
                    clusters[clusters.Count - 1].Suffix += c;
                    continue;
                }
                Cluster cl = new Cluster();
                cl.Base = c;
                cl.Arabic = IsArabicChar(c);
                cl.Ltr = IsLtr(c);
                cl.Rtl = cl.Arabic && !cl.Ltr && !IsArabicPunctuation(c);
                cl.JoinsPrevious = CanJoinPrev(c);
                cl.JoinsNext = CanJoinNext(c);
                if (char.IsHighSurrogate(c) && i + 1 < line.Length && char.IsLowSurrogate(line[i + 1]))
                    cl.Suffix = line[++i].ToString();
                clusters.Add(cl);
            }

            // 2. Join lam + alef into one ligature cluster.
            List<Cluster> merged = new List<Cluster>(clusters.Count);
            for (int i = 0; i < clusters.Count; i++)
            {
                Cluster cl = clusters[i];
                if (cl.Base == '\u0644' && i + 1 < clusters.Count && IsAlefVariant(clusters[i + 1].Base))
                {
                    char lig;
                    switch (clusters[i + 1].Base)
                    {
                        case '\u0622': lig = '\uFEF5'; break; // lam + alef madda
                        case '\u0623': lig = '\uFEF7'; break; // lam + alef hamza above
                        case '\u0625': lig = '\uFEF9'; break; // lam + alef hamza below
                        default: lig = '\uFEFB'; break;       // lam + alef
                    }
                    Cluster ligCluster = new Cluster
                    {
                        Base = cl.Base,
                        Suffix = cl.Suffix + clusters[i + 1].Suffix,
                        Arabic = true,
                        Rtl = true,
                        JoinsPrevious = true,
                        // Alef closes the ligature: it never joins the next letter.
                        JoinsNext = false,
                    };
                    // Mark with a private flag in Shaped; resolved in step 3.
                    ligCluster.Shaped = "\u0001" + lig;
                    merged.Add(ligCluster);
                    i++;
                }
                else
                {
                    merged.Add(cl);
                }
            }
            clusters = merged;

            // 3. Select the contextual presentation form.
            for (int i = 0; i < clusters.Count; i++)
            {
                Cluster cl = clusters[i];
                if (!cl.Arabic)
                {
                    cl.Shaped = cl.Base + cl.Suffix;
                    continue;
                }

                if (!string.IsNullOrEmpty(cl.Shaped) && cl.Shaped[0] == '\u0001')
                {
                    char lig = cl.Shaped[1];
                    bool ligJoinPrev = i > 0 && clusters[i - 1].JoinsNext;
                    cl.Shaped = (ligJoinPrev ? (char)(lig + 1) : lig).ToString() + cl.Suffix;
                    continue;
                }

                byte joinType = cl.Base < TableSize ? Join[cl.Base] : (byte)0;
                if (joinType == 0)
                {
                    cl.Shaped = cl.Base + cl.Suffix;
                    continue;
                }

                bool joinPrev = i > 0 && clusters[i - 1].JoinsNext && cl.JoinsPrevious;
                bool joinNext = i + 1 < clusters.Count && cl.JoinsNext && clusters[i + 1].JoinsPrevious;

                char form;
                if (joinType == 2 && joinPrev && joinNext) form = Medial[cl.Base];
                else if (joinPrev) form = Final[cl.Base];
                else if (joinType == 2 && joinNext) form = Initial[cl.Base];
                else form = Isolated[cl.Base];

                cl.Shaped = form + cl.Suffix;
            }

            // 4. Simple bidi: emit runs in visual order for an RTL base direction.
            bool hasArabic = false;
            for (int i = 0; i < clusters.Count; i++) if (clusters[i].Arabic) { hasArabic = true; break; }
            if (!hasArabic)
                return string.Concat(clusters.ConvertAll(c => c.Shaped).ToArray());

            // Resolve brackets and spaces before grouping directional runs.
            // Digits (including Arabic-Indic digits) retain their logical order.
            // This remains a small UI-oriented approximation, not full Unicode bidi.
            int[] direction = new int[clusters.Count]; // -1 neutral, 0 LTR, 1 RTL
            for (int i = 0; i < clusters.Count; i++)
                direction[i] = clusters[i].Ltr ? 0 : (clusters[i].Rtl ? 1 : -1);

            Stack<int> brackets = new Stack<int>();
            for (int i = 0; i < clusters.Count; i++)
            {
                char c = clusters[i].Base;
                if (c == '(' || c == '[' || c == '{') brackets.Push(i);
                else if ((c == ')' || c == ']' || c == '}') && brackets.Count > 0)
                {
                    int open = brackets.Peek();
                    if (Mirror(clusters[open].Base) != c) continue;
                    brackets.Pop();
                    int enclosed = -1;
                    for (int j = open + 1; j < i; j++)
                    {
                        if (direction[j] == 1) { enclosed = 1; break; }
                        if (direction[j] == 0) enclosed = 0;
                    }
                    if (enclosed >= 0) direction[open] = direction[i] = enclosed;
                }
            }
            for (int i = 0; i < direction.Length; i++)
            {
                if (direction[i] >= 0) continue;
                int start = i;
                while (i + 1 < direction.Length && direction[i + 1] < 0) i++;
                int previous = start > 0 ? direction[start - 1] : 1;
                int next = i + 1 < direction.Length ? direction[i + 1] : 1;
                int resolved = previous == next ? previous : 1;
                for (int j = start; j <= i; j++) direction[j] = resolved;
            }

            List<List<Cluster>> groups = new List<List<Cluster>>();
            List<bool> groupRtl = new List<bool>();
            bool currentRtl = true;
            bool haveGroup = false;
            for (int i = 0; i < clusters.Count; i++)
            {
                Cluster cl = clusters[i];
                bool rtl = direction[i] == 1;
                if (!haveGroup || rtl != currentRtl)
                {
                    groups.Add(new List<Cluster>());
                    groupRtl.Add(rtl);
                    currentRtl = rtl;
                    haveGroup = true;
                }
                groups[groups.Count - 1].Add(cl);
            }

            StringBuilder visual = new StringBuilder(line.Length + 8);
            for (int g = groups.Count - 1; g >= 0; g--)
            {
                List<Cluster> group = groups[g];
                if (groupRtl[g])
                {
                    for (int i = group.Count - 1; i >= 0; i--)
                    {
                        string shaped = group[i].Shaped;
                        visual.Append(Mirror(shaped[0]));
                        if (shaped.Length > 1) visual.Append(shaped.Substring(1));
                    }
                }
                else
                {
                    for (int i = 0; i < group.Count; i++)
                        visual.Append(group[i].Shaped);
                }
            }

            return visual.ToString();
        }

        private static char Mirror(char c)
        {
            switch (c)
            {
                case '(': return ')';
                case ')': return '(';
                case '[': return ']';
                case ']': return '[';
                case '{': return '}';
                case '}': return '{';
                default: return c;
            }
        }

        private static bool IsAlefVariant(char c) =>
            c == '\u0622' || c == '\u0623' || c == '\u0625' || c == '\u0627';

        private static bool IsLtr(char c)
        {
            if (c >= '0' && c <= '9') return true;
            if (c >= '\u0660' && c <= '\u0669') return true;
            if (c >= '\u06F0' && c <= '\u06F9') return true;
            if (c >= 'A' && c <= 'Z') return true;
            if (c >= 'a' && c <= 'z') return true;
            if (c == '+' || c == '-' || c == '/' || c == '%' || c == ':' || c == '.' ||
                c == '\u066A' || c == '\u066B' || c == '\u066C') return true;
            return false;
        }

        /// <summary>Convenience method used throughout the reconstructed UI.</summary>
        public static string Ar(string logical) => ForDisplay(logical);
    }
}
