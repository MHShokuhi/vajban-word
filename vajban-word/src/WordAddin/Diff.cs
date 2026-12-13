using System;
using System.Collections.Generic;
using System.Text;

namespace Vajban.WordAddin
{
    public struct DiffHunk
    {
        public int Start;   // character offset in the original text
        public int End;     // character offset in the original text (exclusive)
        public string Text; // replacement text

        public DiffHunk(int start, int end, string text)
        {
            Start = start;
            End = end;
            Text = text;
        }
    }

    /// <summary>
    /// Word-level Myers diff between two versions of a text. Only the changed
    /// regions become hunks, so applying them to the Word document keeps all
    /// formatting outside the edited words.
    /// </summary>
    public static class Diff
    {
        const int MaxTokensForMyers = 60000;
        // Myers keeps one int vector per edit-distance step. Cap that trace so a
        // pair of very different large texts falls back instead of exhausting memory.
        const long MaxTraceBytes = 128L * 1024 * 1024;

        public static List<DiffHunk> Compute(string original, string revised)
        {
            bool approximate;
            return Compute(original, revised, out approximate);
        }

        /// <summary>
        /// Same as Compute, but also reports when the texts were too large or too
        /// different for the word-level diff: the result is then one replacement of
        /// the whole changed middle, which loses formatting when applied to Word.
        /// </summary>
        public static List<DiffHunk> Compute(string original, string revised, out bool approximate)
        {
            approximate = false;
            var hunks = new List<DiffHunk>();
            if (original == revised) return hunks;

            List<string> ta = Tokenize(original);
            List<string> tb = Tokenize(revised);

            int pre = 0;
            while (pre < ta.Count && pre < tb.Count && ta[pre] == tb[pre]) pre++;
            int suf = 0;
            while (suf < ta.Count - pre && suf < tb.Count - pre &&
                   ta[ta.Count - 1 - suf] == tb[tb.Count - 1 - suf]) suf++;

            // character offset of every token start in the original
            int[] offA = new int[ta.Count + 1];
            for (int i = 0; i < ta.Count; i++) offA[i + 1] = offA[i] + ta[i].Length;

            int n = ta.Count - pre - suf;
            int m = tb.Count - pre - suf;

            List<int[]> steps = null;
            if (n + m <= MaxTokensForMyers)
            {
                int[] a = new int[n];
                int[] b = new int[m];
                var ids = new Dictionary<string, int>();
                for (int i = 0; i < n; i++) a[i] = Id(ids, ta[pre + i]);
                for (int i = 0; i < m; i++) b[i] = Id(ids, tb[pre + i]);
                // Myers keeps a trace of every step: two very different large texts
                // can exhaust memory, in which case the whole-middle fallback is fine.
                try { steps = Myers(a, b); }
                catch (OutOfMemoryException) { steps = null; }
            }

            if (steps == null)
            {
                // too large (or out of memory): one replacement of the whole changed middle
                approximate = true;
                var ins = new StringBuilder();
                for (int i = 0; i < m; i++) ins.Append(tb[pre + i]);
                hunks.Add(new DiffHunk(offA[pre], offA[ta.Count - suf], ins.ToString()));
                return hunks;
            }

            int posA = 0;
            int runStart = -1;
            var inserted = new StringBuilder();
            foreach (int[] step in steps)
            {
                if (step[0] == 0) // equal
                {
                    if (runStart >= 0)
                    {
                        hunks.Add(new DiffHunk(offA[pre + runStart], offA[pre + posA], inserted.ToString()));
                        runStart = -1;
                        inserted.Length = 0;
                    }
                    posA++;
                }
                else if (step[0] == 1) // deletion from a
                {
                    if (runStart < 0) runStart = posA;
                    posA++;
                }
                else // insertion of b
                {
                    if (runStart < 0) runStart = posA;
                    inserted.Append(tb[pre + step[2]]);
                }
            }
            if (runStart >= 0) hunks.Add(new DiffHunk(offA[pre + runStart], offA[pre + posA], inserted.ToString()));
            return hunks;
        }

        static int Id(Dictionary<string, int> ids, string token)
        {
            int id;
            if (!ids.TryGetValue(token, out id))
            {
                id = ids.Count;
                ids[token] = id;
            }
            return id;
        }

        static List<string> Tokenize(string s)
        {
            var list = new List<string>();
            int i = 0;
            while (i < s.Length)
            {
                int j = i;
                bool ws = char.IsWhiteSpace(s[i]);
                while (j < s.Length && char.IsWhiteSpace(s[j]) == ws) j++;
                list.Add(s.Substring(i, j - i));
                i = j;
            }
            return list;
        }

        /// <summary>Applies hunks to the original text; used by the tests.</summary>
        public static string Apply(string original, List<DiffHunk> hunks)
        {
            var sb = new StringBuilder(original);
            for (int i = hunks.Count - 1; i >= 0; i--)
            {
                DiffHunk h = hunks[i];
                sb.Remove(h.Start, h.End - h.Start);
                sb.Insert(h.Start, h.Text);
            }
            return sb.ToString();
        }

        // Myers shortest edit script. Steps: [0,ai,bi] equal, [1,ai,-1] delete, [2,-1,bi] insert.
        static List<int[]> Myers(int[] a, int[] b)
        {
            int n = a.Length;
            int m = b.Length;
            int max = n + m;
            if (max == 0) return new List<int[]>();

            long perStep = (2L * max + 1) * sizeof(int);
            long stepsBudget = MaxTraceBytes / perStep;
            if (stepsBudget < 2) return null;
            int maxD = (int)Math.Min(max, stepsBudget - 2);

            var v = new int[2 * max + 1];
            var trace = new List<int[]>();
            for (int d = 0; d <= max; d++)
            {
                if (d > maxD) return null;
                trace.Add((int[])v.Clone());
                for (int k = -d; k <= d; k += 2)
                {
                    int x;
                    if (k == -d || (k != d && v[max + k - 1] < v[max + k + 1])) x = v[max + k + 1];
                    else x = v[max + k - 1] + 1;
                    int y = x - k;
                    while (x < n && y < m && a[x] == b[y]) { x++; y++; }
                    v[max + k] = x;
                    if (x >= n && y >= m) return Backtrack(trace, d, max, n, m);
                }
            }
            return null;
        }

        static List<int[]> Backtrack(List<int[]> trace, int dEnd, int max, int n, int m)
        {
            var steps = new List<int[]>();
            int x = n;
            int y = m;
            for (int d = dEnd; d > 0; d--)
            {
                int[] v = trace[d];
                int k = x - y;
                int prevK;
                if (k == -d || (k != d && v[max + k - 1] < v[max + k + 1])) prevK = k + 1;
                else prevK = k - 1;
                int prevX = v[max + prevK];
                int prevY = prevX - prevK;
                while (x > prevX && y > prevY)
                {
                    x--; y--;
                    steps.Add(new[] { 0, x, y });
                }
                if (x == prevX)
                {
                    y = prevY;
                    steps.Add(new[] { 2, -1, y });
                }
                else
                {
                    x = prevX;
                    steps.Add(new[] { 1, x, -1 });
                }
            }
            while (x > 0 && y > 0)
            {
                x--; y--;
                steps.Add(new[] { 0, x, y });
            }
            steps.Reverse();
            return steps;
        }
    }
}
