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
        // A paragraph pair that is too different for Myers becomes one replacement
        // hunk; above this size that hunk is reported approximate (Word refuses it).
        const int MaxFallbackChars = 8192;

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

            // Paragraph-chunked diff: a whole-document Myers trace grows with the
            // document size, so sparse edits in a long document exhaust the budget
            // and fall back to one huge replacement. Diffing paragraph by paragraph
            // keeps each trace small; identical paragraphs anchor the alignment when
            // paragraphs were inserted or removed.
            if (HasParagraphBreak(ta, pre, n) || HasParagraphBreak(tb, pre, m))
            {
                bool chunkedApproximate;
                hunks = ComputeByParagraphs(ta, tb, offA, pre, n, m, out chunkedApproximate);
                approximate = chunkedApproximate;
                return hunks;
            }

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

            return StepsToHunks(steps, tb, offA, pre, 0, 0);
        }

        static List<DiffHunk> StepsToHunks(List<int[]> steps, List<string> tb, int[] offA, int pre, int aBase, int bBase)
        {
            var hunks = new List<DiffHunk>();
            int posA = 0;
            int runStart = -1;
            var inserted = new StringBuilder();
            foreach (int[] step in steps)
            {
                if (step[0] == 0) // equal
                {
                    if (runStart >= 0)
                    {
                        hunks.Add(new DiffHunk(offA[pre + aBase + runStart], offA[pre + aBase + posA], inserted.ToString()));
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
                    inserted.Append(tb[pre + bBase + step[2]]);
                }
            }
            if (runStart >= 0) hunks.Add(new DiffHunk(offA[pre + aBase + runStart], offA[pre + aBase + posA], inserted.ToString()));
            return hunks;
        }

        static bool HasParagraphBreak(List<string> tokens, int start, int count)
        {
            for (int i = 0; i < count; i++)
                if (tokens[start + i].IndexOf('\n') >= 0) return true;
            return false;
        }

        // Paragraph segments of the token range [start, start+count): each segment
        // ends after a token containing '\n'. Ranges are [tokenStart, tokenCount]
        // relative to the range start.
        static List<int[]> Segments(List<string> tokens, int start, int count)
        {
            var segs = new List<int[]>();
            int segStart = 0;
            for (int i = 0; i < count; i++)
            {
                if (tokens[start + i].IndexOf('\n') >= 0)
                {
                    segs.Add(new[] { segStart, i - segStart + 1 });
                    segStart = i + 1;
                }
            }
            if (segStart < count) segs.Add(new[] { segStart, count - segStart });
            return segs;
        }

        static string SegmentText(List<string> tokens, int tokenStart, int count)
        {
            var sb = new StringBuilder();
            for (int i = 0; i < count; i++) sb.Append(tokens[tokenStart + i]);
            return sb.ToString();
        }

        static List<DiffHunk> ComputeByParagraphs(List<string> ta, List<string> tb, int[] offA, int pre, int n, int m, out bool approximate)
        {
            approximate = false;
            var result = new List<DiffHunk>();
            List<int[]> segA = Segments(ta, pre, n);
            List<int[]> segB = Segments(tb, pre, m);

            // Anchor on identical paragraphs so inserted/removed paragraphs do not
            // shift the pairing of everything after them.
            var anchors = new List<int[]>();
            {
                var ids = new Dictionary<string, int>();
                int[] aIds = new int[segA.Count];
                int[] bIds = new int[segB.Count];
                for (int i = 0; i < segA.Count; i++) aIds[i] = Id(ids, SegmentText(ta, pre + segA[i][0], segA[i][1]));
                for (int i = 0; i < segB.Count; i++) bIds[i] = Id(ids, SegmentText(tb, pre + segB[i][0], segB[i][1]));
                List<int[]> steps = null;
                try { steps = Myers(aIds, bIds); } catch (OutOfMemoryException) { steps = null; }
                if (steps != null)
                    foreach (int[] step in steps)
                        if (step[0] == 0) anchors.Add(new[] { step[1], step[2] });
                // No anchors (or budget exhausted): the runs below pair by position.
            }

            int cursorA = 0, cursorB = 0;
            for (int k = 0; k <= anchors.Count; k++)
            {
                int anchorA = k < anchors.Count ? anchors[k][0] : segA.Count;
                int anchorB = k < anchors.Count ? anchors[k][1] : segB.Count;
                int runA = anchorA - cursorA;
                int runB = anchorB - cursorB;
                int paired = Math.Min(runA, runB);
                for (int i = 0; i < paired; i++)
                {
                    bool segApprox;
                    List<DiffHunk> part = DiffSegmentPair(ta, tb, offA, pre, segA[cursorA + i], segB[cursorB + i], out segApprox);
                    if (segApprox) approximate = true;
                    result.AddRange(part);
                }
                if (runA > paired)
                {
                    int startTok = pre + segA[cursorA + paired][0];
                    int endTok = pre + segA[anchorA - 1][0] + segA[anchorA - 1][1];
                    result.Add(new DiffHunk(offA[startTok], offA[endTok], ""));
                }
                if (runB > paired)
                {
                    int insTok = paired > 0
                        ? pre + segA[cursorA + paired - 1][0] + segA[cursorA + paired - 1][1]
                        : (anchorA < segA.Count ? pre + segA[anchorA][0] : pre + n);
                    var ins = new StringBuilder();
                    for (int i = cursorB + paired; i < anchorB; i++)
                        ins.Append(SegmentText(tb, pre + segB[i][0], segB[i][1]));
                    result.Add(new DiffHunk(offA[insTok], offA[insTok], ins.ToString()));
                }
                cursorA = anchorA + 1;
                cursorB = anchorB + 1;
            }
            return result;
        }

        static List<DiffHunk> DiffSegmentPair(List<string> ta, List<string> tb, int[] offA, int pre, int[] segA, int[] segB, out bool approximate)
        {
            approximate = false;
            var ids = new Dictionary<string, int>();
            int[] a = new int[segA[1]];
            int[] b = new int[segB[1]];
            for (int i = 0; i < a.Length; i++) a[i] = Id(ids, ta[pre + segA[0] + i]);
            for (int i = 0; i < b.Length; i++) b[i] = Id(ids, tb[pre + segB[0] + i]);
            List<int[]> steps = null;
            try { steps = Myers(a, b); } catch (OutOfMemoryException) { steps = null; }
            if (steps == null)
            {
                int start = offA[pre + segA[0]];
                int end = offA[pre + segA[0] + segA[1]];
                if (end - start > MaxFallbackChars) approximate = true;
                return new List<DiffHunk> { new DiffHunk(start, end, SegmentText(tb, pre + segB[0], segB[1])) };
            }
            return StepsToHunks(steps, tb, offA, pre, segA[0], segB[0]);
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
