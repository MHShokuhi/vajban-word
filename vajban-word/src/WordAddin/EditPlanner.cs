using System;
using System.Collections.Generic;

namespace Vajban.WordAddin
{
    // A contiguous slice of pane text and Word positions. Field codes are gaps
    // between slices (WordStart jumps); a "\r\a" cell mark is a collapsed slice
    // (two text characters, one Word position, so WordEnd < TextEnd - TextStart).
    public struct OffsetSegment
    {
        public int TextStart;
        public int TextEnd;
        public int WordStart;
        public int WordEnd;

        public OffsetSegment(int textStart, int textEnd, int wordStart)
            : this(textStart, textEnd, wordStart, wordStart + (textEnd - textStart)) { }

        public OffsetSegment(int textStart, int textEnd, int wordStart, int wordEnd)
        {
            TextStart = textStart;
            TextEnd = textEnd;
            WordStart = wordStart;
            WordEnd = wordEnd;
        }
    }

    // A half-open [Start, End) range: in Word positions a stretch that carries
    // no text (field code, content-control tag, field result), in text
    // positions a stretch that must stay untouched.
    public struct ZeroSpan
    {
        public int Start;
        public int End;

        public ZeroSpan(int start, int end)
        {
            Start = start;
            End = end;
        }
    }

    // One concrete Word edit, mapped before anything in the document changes:
    // either replacing [Start, End), or inserting Text at the end of a table
    // cell (CellEnd; AnchorBefore: the insertion point follows an anchor).
    public struct PlannedEdit
    {
        public int Start;
        public int End;
        public string Text;
        public bool CellEnd;
        public bool AnchorBefore;

        public PlannedEdit(int start, int end, string text, bool cellEnd, bool anchorBefore)
        {
            Start = start;
            End = end;
            Text = text;
            CellEnd = cellEnd;
            AnchorBefore = anchorBefore;
        }
    }

    // Everything EditPlanner.Plan needs, gathered by the COM adapter: the
    // snapshot text, the diff hunks against the new text, and the Word
    // structure mapped onto text positions.
    public sealed class PlanInput
    {
        public string PaneText;
        public List<DiffHunk> Hunks;
        public List<OffsetSegment> Segments; // null when text and Word positions are 1:1
        public int ContentStart;
        public List<ZeroSpan> FieldResults;  // Word positions of field results (null when unknown)
        public List<ZeroSpan> FixedSpans;    // text positions that stay untouched, sorted by Start
        public List<int> Anchors;           // text positions of embedded objects (null when none)
    }

    /// <summary>
    /// The pure half of applying edits: turns diff hunks over the pane text
    /// into ordered Word edits, or refuses with a message. It never touches COM,
    /// so it is unit-testable without Word.
    /// </summary>
    public static class EditPlanner
    {
        // Refusals produced while planning, kept next to the checks that raise them.
        const string AnchorInRange =
            "شیء جاسازی‌شده (تصویر، پانوشت یا نظر) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.";
        const string ObjectInRange =
            "شیء جاسازی‌شده (تصویر، فیلد، پانوشت یا نظر) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.";
        const string ShapeInRange =
            "شیء جاسازی‌شده (تصویر یا شکل) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.";
        const string FieldOverlap =
            "تغییر با نتیجهٔ یک فیلد ورد هم‌پوشانی دارد و اعمال نشد؛ فیلد را در ورد به متن تبدیل کنید (Ctrl+Shift+F9) یا تغییر را بیرون از فیلد بگذارید و دوباره از ورد بگیرید.";

        /// <summary>
        /// The whole planning pipeline: protects anchors and table marks,
        /// splits at fixed spans, maps the hunks to Word positions and validates
        /// them. Returns the edits in apply order (last position first), or null
        /// with refusal set to the user-facing reason.
        /// </summary>
        public static List<PlannedEdit> Plan(PlanInput input, out string refusal)
        {
            refusal = null;
            List<DiffHunk> hunks = ProtectAnchors(input.PaneText, input.Hunks);
            if (hunks == null) { refusal = AnchorInRange; return null; }
            hunks = ProtectCellMarks(input.PaneText, hunks);
            hunks = SplitAtFixedSpans(input.PaneText, hunks, input.FixedSpans ?? new List<ZeroSpan>());
            if (hunks == null) { refusal = ObjectInRange; return null; }
            if (input.Anchors != null)
            {
                foreach (DiffHunk h in hunks)
                {
                    if (HitsAnchor(h, input.Anchors)) { refusal = ShapeInRange; return null; }
                }
            }
            List<PlannedEdit> edits;
            refusal = MapEdits(input.PaneText, hunks, input.Segments, input.ContentStart, input.FieldResults, out edits);
            return refusal == null ? edits : null;
        }

        public static string ToWord(string paneText) { return paneText.Replace('\n', '\r'); }

        // Embedded objects are anchors: structure, not text. Range.Text carries
        // placeholder characters for them. Word's documented values are U+0001
        // (inline picture in older versions), U+0002 (footnote reference),
        // U+0003 (endnote reference), U+0005 (comment reference) and U+0008
        // (drawn object); U+FFFC is the generic object replacement character.
        // Measured on Word 365: a footnote reference is U+0002, an inline
        // picture is '/' (U+002F - protected by position, see AnchorPositions),
        // while a comment reference and a floating shape/text-box anchor do not
        // appear in Content.Text at all (the shape takes one zero-text Word
        // position, which the offset mapping already skips).
        static bool IsAnchor(char c)
        {
            return c == '\u0001' || c == '\u0002' || c == '\u0003' ||
                   c == '\u0005' || c == '\u0008' || c == '\uFFFC';
        }

        public static string AnchorSequence(string text)
        {
            string seq = "";
            foreach (char c in text)
                if (IsAnchor(c)) seq += c;
            return seq;
        }

        // Never let a hunk span or delete an anchor. The hunk is split at the
        // anchors and the replacement is split the same way; the anchor
        // characters themselves stay in place. Returns null when a hunk would
        // move an anchor (the replacement around it has a different anchor
        // sequence), because the text cannot be redistributed safely then.
        static List<DiffHunk> ProtectAnchors(string paneText, List<DiffHunk> hunks)
        {
            var result = new List<DiffHunk>();
            foreach (DiffHunk h in hunks)
            {
                string orig = paneText.Substring(h.Start, h.End - h.Start);
                if (AnchorSequence(orig) != AnchorSequence(h.Text)) return null;
                string[] origParts = SplitAtAnchors(orig);
                string[] replParts = SplitAtAnchors(h.Text);
                int pos = h.Start;
                for (int i = 0; i < origParts.Length; i++)
                {
                    if (origParts[i] != replParts[i])
                        result.Add(new DiffHunk(pos, pos + origParts[i].Length, replParts[i]));
                    pos += origParts[i].Length;
                    if (i < origParts.Length - 1) pos++; // the anchor stays
                }
            }
            return result;
        }

        static string[] SplitAtAnchors(string s)
        {
            var parts = new List<string>();
            int start = 0;
            for (int i = 0; i < s.Length; i++)
            {
                if (IsAnchor(s[i]))
                {
                    parts.Add(s.Substring(start, i - start));
                    start = i + 1;
                }
            }
            parts.Add(s.Substring(start));
            return parts.ToArray();
        }

        // Table marks are structure, not text: never let a replacement range
        // swallow a cell mark (\a) or start on the paragraph mark that ends a
        // cell/row (\r\a) - Word rejects those edits with "not a valid action
        // for the end of a row". Split the hunk at the marks and leave every
        // mark in place; the text between marks is applied normally.
        static List<DiffHunk> ProtectCellMarks(string paneText, List<DiffHunk> hunks)
        {
            var result = new List<DiffHunk>();
            foreach (DiffHunk h in hunks)
            {
                string orig = paneText.Substring(h.Start, h.End - h.Start);
                string[] origParts = orig.Split('\a');
                string[] replParts = h.Text.Split('\a');
                int pos = h.Start;
                var parts = new List<DiffHunk>();
                for (int i = 0; i < origParts.Length || i < replParts.Length; i++)
                {
                    string o = i < origParts.Length ? origParts[i] : null;
                    string r = i < replParts.Length ? replParts[i] : null;
                    if (o != null)
                    {
                        string text = r ?? "";
                        // an identical replacement is no edit at all: it would
                        // only add an undo record and reset the character format
                        if ((o.Length > 0 || text.Length > 0) && o != text)
                            parts.Add(new DiffHunk(pos, pos + o.Length, text));
                        pos += o.Length;
                        if (i < origParts.Length - 1) pos++; // skip the cell mark itself
                    }
                    else if (r.Length > 0)
                    {
                        // The revised text has more table marks than the original:
                        // there is no cell to put them in, so keep the text in the
                        // last cell instead of dropping it.
                        if (parts.Count == 0)
                        {
                            parts.Add(new DiffHunk(pos, pos, r));
                        }
                        else
                        {
                            DiffHunk last = parts[parts.Count - 1];
                            last.Text += r;
                            parts[parts.Count - 1] = last;
                        }
                    }
                }
                foreach (DiffHunk p in parts)
                {
                    DiffHunk np = NormalizeTableHunk(paneText, p);
                    // normalization can turn a hunk into an identical
                    // replacement: applying it would only reset the character
                    // format and add an undo record, so it is no edit at all
                    if (np.Start == np.End && np.Text.Length == 0) continue;
                    if (np.Text == paneText.Substring(np.Start, np.End - np.Start)) continue;
                    result.Add(np);
                }
            }
            return result;
        }

        static DiffHunk NormalizeTableHunk(string paneText, DiffHunk h)
        {
            // An insertion right on a cell mark belongs to the end of that cell.
            if (h.Start == h.End && h.Start < paneText.Length && paneText[h.Start] == '\a' && h.Start > 0)
                h = new DiffHunk(h.Start - 1, h.Start - 1, h.Text);

            // Never start on the paragraph mark that ends a cell or row
            // (pane text uses \n for Word's \r).
            if (h.Start < paneText.Length && IsParagraphMark(paneText[h.Start]) &&
                h.Start + 1 < paneText.Length && paneText[h.Start + 1] == '\a')
            {
                if (h.Start == h.End) return h; // plain insertion: handled by the caller
                string text = h.Text;
                if (text.Length > 0 && IsParagraphMark(text[text.Length - 1]))
                    text = text.Substring(0, text.Length - 1);
                return new DiffHunk(h.Start, h.Start, text);
            }

            // Never delete that paragraph mark either: stop the range before it.
            // The mark stays, so drop one trailing paragraph from the replacement.
            if (h.End > h.Start && h.End < paneText.Length && IsParagraphMark(paneText[h.End - 1]) &&
                paneText[h.End] == '\a')
            {
                string text = h.Text;
                if (text.Length > 0 && IsParagraphMark(text[text.Length - 1]))
                    text = text.Substring(0, text.Length - 1);
                return new DiffHunk(h.Start, h.End - 1, text);
            }
            return h;
        }

        static bool IsParagraphMark(char c)
        {
            return c == '\n' || c == '\r';
        }

        static bool IsCellMarkPair(string paneText, int pos)
        {
            return pos >= 0 && pos + 1 < paneText.Length &&
                   IsParagraphMark(paneText[pos]) && paneText[pos + 1] == '\a';
        }

        // First segment whose text range ends after textPos; at a boundary this
        // is the next segment, so insertions land outside the field code.
        static int FirstSegmentEndingAfter(List<OffsetSegment> segments, int textPos)
        {
            int lo = 0, hi = segments.Count;
            while (lo < hi)
            {
                int mid = (lo + hi) / 2;
                if (segments[mid].TextEnd <= textPos) lo = mid + 1;
                else hi = mid;
            }
            return lo;
        }

        // Last segment whose TextStart <= textPos (or -1 before the first).
        static int LastSegmentStartingAtOrBefore(List<OffsetSegment> segments, int textPos)
        {
            int lo = 0, hi = segments.Count;
            while (lo < hi)
            {
                int mid = (lo + hi) / 2;
                if (segments[mid].TextStart <= textPos) lo = mid + 1;
                else hi = mid;
            }
            return lo - 1;
        }

        // Maps a text position to the Word position where an insertion or edit
        // start belongs. Inside a collapsed table mark the insertion stays before
        // the mark; at a segment boundary the next segment wins (outside any gap).
        public static int MapTextToWord(List<OffsetSegment> segments, int contentStart, int textPos)
        {
            if (segments == null) return contentStart + textPos;
            if (segments.Count == 0) return contentStart;
            int i = LastSegmentStartingAtOrBefore(segments, textPos);
            if (i < 0) return segments[0].WordStart;
            OffsetSegment seg = segments[i];
            if (textPos >= seg.TextEnd) return seg.WordEnd;
            int textLen = seg.TextEnd - seg.TextStart;
            int wordLen = seg.WordEnd - seg.WordStart;
            if (wordLen >= textLen) return seg.WordStart + (textPos - seg.TextStart);
            return seg.WordStart; // inside a collapsed table mark: stay before it
        }

        public static int MapWordToText(List<OffsetSegment> segments, int contentStart, int wordPos)
        {
            if (segments == null) return wordPos - contentStart;
            if (segments.Count == 0) return -1;
            if (wordPos < segments[0].WordStart) return -1;
            int lo = 0, hi = segments.Count;
            while (lo < hi)
            {
                int mid = (lo + hi) / 2;
                if (segments[mid].WordStart <= wordPos) lo = mid + 1;
                else hi = mid;
            }
            OffsetSegment seg = segments[lo - 1];
            if (seg.WordEnd < seg.WordStart + (seg.TextEnd - seg.TextStart) && wordPos >= seg.WordEnd)
                return seg.TextEnd; // a Word position at/after a collapsed table mark
            int textPos = seg.TextStart + (wordPos - seg.WordStart);
            if (textPos > seg.TextEnd) textPos = seg.TextEnd; // inside a zero-text gap
            return textPos;
        }

        // An edit that covers an anchor character would delete the object. An
        // insertion right before or after it is fine.
        static bool HitsAnchor(DiffHunk h, List<int> anchors)
        {
            if (h.End <= h.Start) return false;
            foreach (int a in anchors)
                if (a >= h.Start && a < h.End) return true;
            return false;
        }

        // Maps one hunk into Word positions. A hunk that crosses a field is
        // split: the replacement goes into the first slice, later slices are
        // deleted. The field itself is never touched.
        static void MapHunk(List<OffsetSegment> segments, int contentStart, DiffHunk h, List<DiffHunk> output)
        {
            int s = h.Start;
            int e = h.End;
            if (segments == null)
            {
                output.Add(new DiffHunk(contentStart + s, contentStart + e, h.Text));
                return;
            }
            if (s == e)
            {
                int w = MapTextToWord(segments, contentStart, s);
                output.Add(new DiffHunk(w, w, h.Text));
                return;
            }
            int i = FirstSegmentEndingAfter(segments, s);
            bool first = true;
            for (; i < segments.Count && segments[i].TextStart < e; i++)
            {
                OffsetSegment seg = segments[i];
                int a = s > seg.TextStart ? s : seg.TextStart;
                int b = e < seg.TextEnd ? e : seg.TextEnd;
                if (b <= a) continue;
                int segTextLen = seg.TextEnd - seg.TextStart;
                int segWordLen = seg.WordEnd - seg.WordStart;
                int ws = segWordLen >= segTextLen
                    ? seg.WordStart + (a - seg.TextStart)
                    : seg.WordStart; // start of a collapsed table mark
                int we = segWordLen >= segTextLen
                    ? seg.WordStart + (b - seg.TextStart)
                    : seg.WordEnd;   // end of a collapsed table mark
                output.Add(new DiffHunk(ws, we, first ? h.Text : ""));
                first = false;
            }
            if (first)
            {
                int w = MapTextToWord(segments, contentStart, s);
                output.Add(new DiffHunk(w, w, h.Text));
            }
        }

        // Maps every hunk to Word edits in apply order (last position first) and
        // validates them. Refusing here, before the first edit, keeps a field or
        // anchor from being half-edited.
        static string MapEdits(string paneText, List<DiffHunk> hunks, List<OffsetSegment> segments,
                               int contentStart, List<ZeroSpan> fieldResults, out List<PlannedEdit> edits)
        {
            edits = new List<PlannedEdit>();
            var wordHunks = new List<DiffHunk>();
            for (int i = hunks.Count - 1; i >= 0; i--)
            {
                DiffHunk h = hunks[i];
                if (h.Start == h.End && IsCellMarkPair(paneText, h.Start))
                {
                    if (h.Text.Length == 0) continue;
                    int pos = MapTextToWord(segments, contentStart, h.Start);
                    bool anchorBefore = h.Start > 0 &&
                        paneText[h.Start - 1] != '\a' &&
                        !IsParagraphMark(paneText[h.Start - 1]);
                    edits.Add(new PlannedEdit(pos, pos, ToWord(h.Text), true, anchorBefore));
                }
                else
                {
                    wordHunks.Clear();
                    MapHunk(segments, contentStart, h, wordHunks);
                    for (int j = wordHunks.Count - 1; j >= 0; j--)
                    {
                        DiffHunk w = wordHunks[j];
                        if (w.Start == w.End && w.Text.Length == 0) continue; // nothing to do
                        edits.Add(new PlannedEdit(w.Start, w.End, ToWord(w.Text), false, false));
                    }
                }
            }
            foreach (PlannedEdit e in edits)
            {
                // A cell-end insertion is anchored to the cell, never to the
                // approximate text position, so it cannot land in a field.
                if (e.CellEnd) continue;
                if (HitsFieldResult(e, fieldResults)) return FieldOverlap;
            }
            return null;
        }

        // Field results as text positions of the snapshot text, in order.
        public static List<ZeroSpan> FieldResultTextSpans(List<OffsetSegment> segments, int contentStart, List<ZeroSpan> fieldResults)
        {
            var spans = new List<ZeroSpan>();
            if (fieldResults == null) return spans;
            foreach (ZeroSpan r in fieldResults)
            {
                int a = MapWordToText(segments, contentStart, r.Start);
                int b = MapWordToText(segments, contentStart, r.End);
                if (a >= 0 && b > a) spans.Add(new ZeroSpan(a, b));
            }
            spans.Sort(delegate(ZeroSpan x, ZeroSpan y) { return x.Start.CompareTo(y.Start); });
            return spans;
        }

        // Fixed text is structure (a field result, an inline picture): a hunk
        // that crosses it is split so it stays untouched. The replacement is cut
        // around that text, which it must still contain (in order); otherwise
        // the object itself was edited and the apply is refused (null).
        static List<DiffHunk> SplitAtFixedSpans(string paneText, List<DiffHunk> hunks, List<ZeroSpan> spans)
        {
            if (spans.Count == 0) return hunks;
            var result = new List<DiffHunk>();
            foreach (DiffHunk h in hunks)
            {
                int start = h.Start;
                int end = h.End;
                string repl = h.Text;
                bool ok = true;
                bool drop = false;
                foreach (ZeroSpan r in spans)
                {
                    if (r.End <= start || r.Start >= end) continue;
                    if (start >= r.Start && end <= r.End)
                    {
                        // Fixed structure: only an identical replacement is allowed, and it is no edit.
                        if (repl != paneText.Substring(start, end - start)) { ok = false; break; }
                        drop = true;
                        break;
                    }
                    if (start > r.Start && start < r.End)
                    {
                        // Starts inside it: the rest of the span stays unchanged.
                        string prefix = paneText.Substring(start, r.End - start);
                        if (!repl.StartsWith(prefix, StringComparison.Ordinal)) { ok = false; break; }
                        repl = repl.Substring(prefix.Length);
                        start = r.End;
                        continue;
                    }
                    if (end > r.Start && end < r.End)
                    {
                        // Ends inside it: the covered part of the span stays unchanged.
                        string suffix = paneText.Substring(r.Start, end - r.Start);
                        if (!repl.EndsWith(suffix, StringComparison.Ordinal)) { ok = false; break; }
                        repl = repl.Substring(0, repl.Length - suffix.Length);
                        end = r.Start;
                        break;
                    }
                }
                if (!ok) return null;
                if (drop) continue;

                int pos = start;
                foreach (ZeroSpan r in spans)
                {
                    if (r.Start < start || r.End > end) continue;
                    if (r.End <= pos) continue;
                    string orig = paneText.Substring(r.Start, r.End - r.Start);
                    int k = repl.IndexOf(orig, StringComparison.Ordinal);
                    if (k < 0) { ok = false; break; }
                    if (r.Start > pos || k > 0)
                    {
                        string piece = repl.Substring(0, k);
                        if (piece != paneText.Substring(pos, r.Start - pos))
                            result.Add(new DiffHunk(pos, r.Start, piece));
                    }
                    pos = r.End;
                    repl = repl.Substring(k + orig.Length);
                }
                if (!ok) return null;
                if ((pos < end || repl.Length > 0) && repl != paneText.Substring(pos, end - pos))
                    result.Add(new DiffHunk(pos, end, repl));
            }
            return result;
        }

        static bool HitsFieldResult(PlannedEdit e, List<ZeroSpan> fieldResults)
        {
            if (fieldResults == null) return false;
            foreach (ZeroSpan s in fieldResults)
            {
                if (e.End > e.Start)
                {
                    // Any overlap, including a range that starts on the field's
                    // end marker (that edit would replace the marker itself).
                    if (e.Start <= s.End && e.End > s.Start) return true;
                }
                else if (e.Start >= s.Start && e.Start <= s.End) return true;
            }
            return false;
        }
    }
}
