using System;
using System.Collections.Generic;
using System.Text;
using Vajban.WordAddin;

// Unit tests for the pure edit planner: no COM, no Word.
static class EditPlannerTest
{
    static int fails = 0;

    static void True(bool cond, string what)
    {
        if (!cond) { fails++; Console.WriteLine("FAIL: " + what); }
    }

    static void Eq(int expected, int actual, string what)
    {
        if (expected != actual)
        {
            fails++;
            Console.WriteLine("FAIL: " + what + " (expected " + expected + ", got " + actual + ")");
        }
    }

    static void Eq(string expected, string actual, string what)
    {
        if (expected != actual)
        {
            fails++;
            Console.WriteLine("FAIL: " + what + " (expected " + Esc(expected) + ", got " + Esc(actual) + ")");
        }
    }

    static string Esc(string s)
    {
        if (s == null) return "<null>";
        return "\"" + s.Replace("\\", "\\\\").Replace("\r", "\\r").Replace("\n", "\\n")
            .Replace("\a", "\\a").Replace("\u0001", "\\u0001").Replace("\u0002", "\\u0002")
            .Replace("\u0003", "\\u0003").Replace("\u0005", "\\u0005").Replace("\u0008", "\\u0008")
            .Replace("\uFFFC", "\\uFFFC") + "\"";
    }

    static DiffHunk H(int start, int end, string text) { return new DiffHunk(start, end, text); }

    static PlanInput Input(string paneText, List<DiffHunk> hunks)
    {
        return new PlanInput { PaneText = paneText, Hunks = hunks };
    }

    static PlanInput Input(string paneText, string revised)
    {
        return Input(paneText, Diff.Compute(paneText, revised));
    }

    // The edits are in apply order (last Word position first): applying them in
    // that order to the Word text must give the revised Word text.
    static string ApplyEdits(string wordText, List<PlannedEdit> edits)
    {
        var sb = new StringBuilder(wordText);
        foreach (PlannedEdit e in edits)
        {
            sb.Remove(e.Start, e.End - e.Start);
            sb.Insert(e.Start, e.Text);
        }
        return sb.ToString();
    }

    static void ExpectEdit(PlannedEdit e, int start, int end, string text, string what)
    {
        if (e.Start != start || e.End != end || e.Text != text)
        {
            fails++;
            Console.WriteLine("FAIL: " + what + " (expected (" + start + "," + end + "," + Esc(text) +
                "), got (" + e.Start + "," + e.End + "," + Esc(e.Text) + "))");
        }
    }

    static List<OffsetSegment> Segments(params int[] triples)
    {
        var list = new List<OffsetSegment>();
        for (int i = 0; i + 2 < triples.Length; i += 3)
            list.Add(new OffsetSegment(triples[i], triples[i + 1], triples[i + 2]));
        return list;
    }

    static List<ZeroSpan> Spans(params int[] pairs)
    {
        var list = new List<ZeroSpan>();
        for (int i = 0; i + 1 < pairs.Length; i += 2)
            list.Add(new ZeroSpan(pairs[i], pairs[i + 1]));
        return list;
    }

    static List<int> Anchors(params int[] positions)
    {
        return new List<int>(positions);
    }

    // The refusal messages are private constants: match their stable opening.
    const string AnchorReason = "شیء جاسازی‌شده (تصویر، پانوشت یا نظر)";
    const string ObjectReason = "شیء جاسازی‌شده (تصویر، فیلد، پانوشت یا نظر)";
    const string ShapeReason = "شیء جاسازی‌شده (تصویر یا شکل)";
    // the field refusal is the only one that names the Ctrl+Shift+F9 remedy
    const string FieldReason = "Ctrl+Shift+F9";

    static void Refused(PlanInput input, string reason, string what)
    {
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(input, out refusal);
        True(edits == null, what + ": no edits on refusal");
        True(refusal != null && refusal.IndexOf(reason, StringComparison.Ordinal) >= 0, what + ": refusal reason (" + Esc(refusal) + ")");
    }

    static void Main()
    {
        ToWordTests();
        MappingTests();
        MappingWithFieldGapTests();
        MappingInsideTableMarkPairTests();
        MapAfterZeroGapThenMarkTests();
        MapCoverageTests();
        PlanAcrossCollapsedMarkTests();
        PlanRoundTripTests();
        PlanRandomRoundTrip();
        AnchorTests();
        CellMarkTests();
        FixedSpanTests();
        ShapeAnchorTests();
        FieldResultTests();
        SegmentPlanTests();
        NoOpTests();
        FieldResultTextSpansTests();

        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }

    static void ToWordTests()
    {
        Eq("", EditPlanner.ToWord(""), "ToWord: empty");
        Eq("abc", EditPlanner.ToWord("abc"), "ToWord: no newline");
        Eq("a\rb\rc", EditPlanner.ToWord("a\nb\nc"), "ToWord: every \\n becomes \\r");
        Eq("a\rb", EditPlanner.ToWord("a\rb"), "ToWord: an existing \\r is kept");
        Eq("\r\r", EditPlanner.ToWord("\r\n"), "ToWord: the \\n of a \\r\\n pair still becomes \\r");
    }

    static void MappingTests()
    {
        // 1:1 mapping: segments null means text offset plus the content start
        Eq(10, EditPlanner.MapTextToWord(null, 10, 0), "MapTextToWord: null segments, start");
        Eq(17, EditPlanner.MapTextToWord(null, 10, 7), "MapTextToWord: null segments, offset");
        Eq(7, EditPlanner.MapWordToText(null, 10, 17), "MapWordToText: null segments");
        Eq(-3, EditPlanner.MapWordToText(null, 10, 7), "MapWordToText: null segments, before the content");
        for (int k = 0; k <= 20; k++)
            Eq(k, EditPlanner.MapWordToText(null, 5, EditPlanner.MapTextToWord(null, 5, k)),
                "round trip (null segments) at " + k);

        // no segments at all: every text position maps to the content start
        var none = new List<OffsetSegment>();
        Eq(42, EditPlanner.MapTextToWord(none, 42, 9), "MapTextToWord: empty segments");
        Eq(-1, EditPlanner.MapWordToText(none, 42, 50), "MapWordToText: empty segments");
    }

    static void MappingWithFieldGapTests()
    {
        // two 5-char slices with a 5-position field code between them
        List<OffsetSegment> seg = Segments(0, 5, 100, 5, 10, 110);
        Eq(100, EditPlanner.MapTextToWord(seg, 0, 0), "gap: first segment start");
        Eq(104, EditPlanner.MapTextToWord(seg, 0, 4), "gap: last char of the first segment");
        Eq(110, EditPlanner.MapTextToWord(seg, 0, 5), "gap: a boundary maps to the next segment, outside the field");
        Eq(112, EditPlanner.MapTextToWord(seg, 0, 7), "gap: inside the second segment");
        Eq(115, EditPlanner.MapTextToWord(seg, 0, 10), "gap: end of the last segment");
        Eq(115, EditPlanner.MapTextToWord(seg, 0, 12), "gap: past the end clamps to the last segment");

        Eq(2, EditPlanner.MapWordToText(seg, 0, 102), "gap: inside the first segment");
        Eq(5, EditPlanner.MapWordToText(seg, 0, 105), "gap: a Word position in the gap clamps to the previous segment end");
        Eq(5, EditPlanner.MapWordToText(seg, 0, 110), "gap: second segment start");
        Eq(7, EditPlanner.MapWordToText(seg, 0, 112), "gap: inside the second segment");
        Eq(-1, EditPlanner.MapWordToText(seg, 0, 99), "gap: before the first segment");
        for (int t = 0; t < 5; t++)
            Eq(t, EditPlanner.MapWordToText(seg, 0, EditPlanner.MapTextToWord(seg, 0, t)),
                "round trip in the first segment at " + t);
        for (int t = 5; t < 10; t++)
            Eq(t, EditPlanner.MapWordToText(seg, 0, EditPlanner.MapTextToWord(seg, 0, t)),
                "round trip in the second segment at " + t);
    }

    static void MappingInsideTableMarkPairTests()
    {
        // "\n\a" is two text characters but one Word position
        List<OffsetSegment> seg = Segments(0, 2, 100, 4, 6, 103);
        Eq(102, EditPlanner.MapTextToWord(seg, 0, 2), "table pair: an insertion stays before the mark");
        Eq(102, EditPlanner.MapTextToWord(seg, 0, 3), "table pair: still before the mark on the second character");
        Eq(103, EditPlanner.MapTextToWord(seg, 0, 4), "table pair: after the pair is the next segment");
        Eq(2, EditPlanner.MapWordToText(seg, 0, 102), "table pair: back maps to the previous segment end");
        Eq(4, EditPlanner.MapWordToText(seg, 0, 103), "table pair: WordEnd back maps to the end of the pair");
    }

    // A field/code gap immediately before a table mark: the pair is two pane
    // characters but one Word position, and must not be inferred from a 1:1 slice.
    static void MapAfterZeroGapThenMarkTests()
    {
        var seg = new List<OffsetSegment>();
        seg.Add(new OffsetSegment(0, 2, 100, 102));
        seg.Add(new OffsetSegment(2, 4, 102, 103)); // "\n\a" collapsed
        seg.Add(new OffsetSegment(4, 6, 103, 105));
        Eq(102, EditPlanner.MapTextToWord(seg, 0, 2), "gap then pair: insertion before the pair");
        Eq(102, EditPlanner.MapTextToWord(seg, 0, 3), "gap then pair: insertion inside the pair");
        Eq(103, EditPlanner.MapTextToWord(seg, 0, 4), "gap then pair: after the pair");
        Eq(2, EditPlanner.MapWordToText(seg, 0, 102), "gap then pair: back-map to the start of the pair");
        Eq(4, EditPlanner.MapWordToText(seg, 0, 103), "gap then pair: back-map after the pair");
        Eq(105, EditPlanner.MapTextToWord(seg, 0, 6), "gap then pair: end of range");
    }

    // Every mapped segment must be contiguous in both text and Word space,
    // and map back monotonically without ever landing inside a collapsed mark.
    static void MapCoverageTests()
    {
        var seg = new List<OffsetSegment>();
        seg.Add(new OffsetSegment(0, 2, 100, 102));
        seg.Add(new OffsetSegment(2, 4, 102, 103)); // "\n\a"
        seg.Add(new OffsetSegment(4, 5, 103, 104));
        seg.Add(new OffsetSegment(5, 8, 106, 109)); // field gap 104..106
        seg.Add(new OffsetSegment(8, 10, 109, 110)); // "\n\a"
        for (int i = 0; i < seg.Count; i++)
        {
            if (i == 0) continue;
            Eq(seg[i - 1].TextEnd, seg[i].TextStart, "map: text contiguous at " + i);
            True(seg[i].WordStart >= seg[i - 1].WordEnd, "map: Word nondecreasing at " + i);
        }
        for (int t = 0; t <= 10; t++)
        {
            int w = EditPlanner.MapTextToWord(seg, 0, t);
            True(w >= 100 && w <= 110, "map: in range at text " + t);
            int back = EditPlanner.MapWordToText(seg, 0, w);
            True(back >= 0 && back <= 10, "map: back in range at text " + t);
        }
        Eq(102, EditPlanner.MapTextToWord(seg, 0, 3), "map: position inside the pair stays before the mark");
        Eq(110, EditPlanner.MapTextToWord(seg, 0, 10), "map: final range end");
    }

    // A hunk that spans a "\n\a" pair must never emit a Word edit whose range
    // includes the collapsed cell mark at Word position 102.
    static void PlanAcrossCollapsedMarkTests()
    {
        var seg = new List<OffsetSegment>();
        seg.Add(new OffsetSegment(0, 2, 100, 102));
        seg.Add(new OffsetSegment(2, 4, 102, 103)); // "\n\a"
        seg.Add(new OffsetSegment(4, 6, 103, 105));
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(
            new PlanInput { PaneText = "ab\n\acd", Hunks = new List<DiffHunk> { H(0, 6, "AB\n\aCD") }, Segments = seg },
            out refusal);
        True(refusal == null && edits != null, "collapsed mark: plan succeeds");
        if (edits != null)
            foreach (PlannedEdit e in edits)
                True(!(e.Start <= 102 && e.End > 102), "collapsed mark: edit never covers the cell mark");
    }

    static void PlanRoundTripTests()
    {
        // Without fields, anchors or table marks the planner must map the diff
        // hunks 1:1 and the edits must rebuild the revised Word text exactly.
        string[][] cases = new string[][]
        {
            new string[] { "", "" },
            new string[] { "", "abc" },
            new string[] { "abc", "" },
            new string[] { "a", "a" },
            new string[] { "hello world", "hello brave world" },
            new string[] { "سلام دنیا", "سلام دنیا!" },
            new string[] { "یک دو سه", "یک  دو سه" },
            new string[] { "الف ب ب ج", "الف ب ج" },
            new string[] { "الف ج", "الف ب ب ج" },
            new string[] { "line1\nline2\n", "line1\nlineX\nline2\n" },
            new string[] { "a\nb\nc", "a\n\nc" },
            new string[] { "مي‌خواهم بروم", "می‌خواهم بروم" }
        };
        foreach (string[] c in cases)
        {
            string refusal;
            List<PlannedEdit> edits = EditPlanner.Plan(Input(c[0], c[1]), out refusal);
            True(refusal == null, "round trip " + Esc(c[0]) + " -> " + Esc(c[1]) + ": no refusal");
            if (edits == null) continue;
            Eq(EditPlanner.ToWord(c[1]), ApplyEdits(EditPlanner.ToWord(c[0]), edits),
                "round trip " + Esc(c[0]) + " -> " + Esc(c[1]));
            for (int i = 1; i < edits.Count; i++)
                True(edits[i].Start <= edits[i - 1].Start, "edits are in apply order (last position first)");
        }
    }

    static void PlanRandomRoundTrip()
    {
        var rnd = new Random(1234);
        string alphabet = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی 0123.\n\r\u200C";
        for (int t = 0; t < 400; t++)
        {
            var a = new StringBuilder();
            var b = new StringBuilder();
            int la = rnd.Next(0, 40), lb = rnd.Next(0, 40);
            for (int i = 0; i < la; i++) a.Append(alphabet[rnd.Next(alphabet.Length)]);
            for (int i = 0; i < lb; i++) b.Append(alphabet[rnd.Next(alphabet.Length)]);
            string pane = a.ToString(), revised = b.ToString();
            string refusal;
            List<PlannedEdit> edits = EditPlanner.Plan(Input(pane, revised), out refusal);
            if (refusal != null || edits == null)
            {
                fails++;
                Console.WriteLine("FAIL: plain text refused " + Esc(pane) + " -> " + Esc(revised));
                continue;
            }
            string got = ApplyEdits(EditPlanner.ToWord(pane), edits);
            if (got != EditPlanner.ToWord(revised))
            {
                fails++;
                Console.WriteLine("FAIL: random round trip " + Esc(pane) + " -> " + Esc(revised) + " got " + Esc(got));
            }
        }
    }

    static void AnchorTests()
    {
        // A hunk that spans an anchor but keeps it is split around it: the
        // anchor character itself never appears in an edit.
        string pane = "a\u0002b";
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(Input(pane, new List<DiffHunk> { H(0, 3, "x\u0002y") }), out refusal);
        True(refusal == null, "anchor: kept anchor is not a refusal");
        if (edits != null)
        {
            Eq(2, edits.Count, "anchor: the hunk is split around the anchor");
            ExpectEdit(edits[0], 2, 3, "y", "anchor: second piece first (apply order)");
            ExpectEdit(edits[1], 0, 1, "x", "anchor: first piece second");
        }

        Refused(Input(pane, new List<DiffHunk> { H(0, 3, "xy") }), AnchorReason, "anchor: deleting an anchor");

        // an anchor appearing only in the replacement is refused too
        Refused(Input("ab", new List<DiffHunk> { H(0, 2, "a\u0002b") }), AnchorReason, "anchor: inserting an anchor");

        // two anchors swapped: the sequence differs even though the count is the same
        Refused(Input("\u0001\u0002", new List<DiffHunk> { H(0, 2, "\u0002\u0001") }), AnchorReason, "anchor: swapped anchors");

        // every documented anchor character is protected
        foreach (char c in new char[] { '\u0001', '\u0002', '\u0003', '\u0005', '\u0008', '\uFFFC' })
        {
            string text = "a" + c + "b";
            Eq(c.ToString(), EditPlanner.AnchorSequence(text), "AnchorSequence: keeps " + ((int)c).ToString("X4"));
            Refused(Input(text, new List<DiffHunk> { H(0, 3, "ab") }), AnchorReason, "anchor: deleting U+" + ((int)c).ToString("X4"));
        }
        Eq("", EditPlanner.AnchorSequence("plain"), "AnchorSequence: plain text has none");
        Eq("\u0002\u0001", EditPlanner.AnchorSequence("x\u0002y\u0001z"), "AnchorSequence: in order");
    }

    static void CellMarkTests()
    {
        string refusal;

        // A hunk spanning a cell mark: the mark stays, the text on each side is
        // edited in its own cell.
        List<PlannedEdit> edits = EditPlanner.Plan(Input("x\ay", new List<DiffHunk> { H(0, 3, "x\az") }), out refusal);
        True(refusal == null, "cell mark: no refusal");
        if (edits != null)
        {
            Eq(1, edits.Count, "cell mark: only the changed cell text is an edit");
            ExpectEdit(edits[0], 2, 3, "z", "cell mark: edit after the mark");
        }

        // An insertion right before a "\n\a" pair is a cell-end insertion:
        // anchored to the cell end, not to the approximate text position.
        edits = EditPlanner.Plan(Input("ab\n\acd", new List<DiffHunk> { H(2, 2, "X") }), out refusal);
        True(refusal == null, "cell end: no refusal");
        if (edits != null && edits.Count == 1)
        {
            ExpectEdit(edits[0], 2, 2, "X", "cell end: insertion position");
            True(edits[0].CellEnd, "cell end: flagged");
            True(edits[0].AnchorBefore, "cell end: anchored after real text");
        }
        else { fails++; Console.WriteLine("FAIL: cell end: expected one edit, got " + (edits == null ? -1 : edits.Count)); }

        // after a cell mark the insertion is not anchored to text
        edits = EditPlanner.Plan(Input("a\a\n\ab", new List<DiffHunk> { H(2, 2, "X") }), out refusal);
        if (edits != null && edits.Count == 1) True(!edits[0].AnchorBefore, "cell end: no anchor before after a cell mark");
        else { fails++; Console.WriteLine("FAIL: cell end after mark: expected one edit"); }

        // an empty insertion at a cell pair is no edit at all
        edits = EditPlanner.Plan(Input("ab\n\acd", new List<DiffHunk> { H(2, 2, "") }), out refusal);
        True(edits != null && edits.Count == 0, "cell end: empty insertion is dropped");

        // a replacement that ends on the paragraph mark before a cell mark
        // stops before it and drops the trailing paragraph from the replacement
        edits = EditPlanner.Plan(Input("ab\n\acd", new List<DiffHunk> { H(0, 3, "XY") }), out refusal);
        if (edits != null && edits.Count == 1) ExpectEdit(edits[0], 0, 2, "XY", "cell mark: replacement stops before \\n\\a");
        else { fails++; Console.WriteLine("FAIL: cell mark: expected the replacement to stop before the mark"); }

        edits = EditPlanner.Plan(Input("ab\n\acd", new List<DiffHunk> { H(0, 3, "X\nY\n") }), out refusal);
        if (edits != null && edits.Count == 1) ExpectEdit(edits[0], 0, 2, "X\rY", "cell mark: trailing paragraph dropped from the replacement");
        else { fails++; Console.WriteLine("FAIL: cell mark: expected the trimmed replacement"); }

        // a revised text with more table marks than the original: the extra
        // mark has no cell, so its text stays in the last cell
        edits = EditPlanner.Plan(Input("a\ab", new List<DiffHunk> { H(0, 3, "a\aX\aY") }), out refusal);
        if (edits != null && edits.Count == 1) ExpectEdit(edits[0], 2, 3, "XY", "cell mark: extra marks merge into the last cell");
        else { fails++; Console.WriteLine("FAIL: cell mark: expected the merged cell edit"); }
    }

    static void FixedSpanTests()
    {
        var fixedSpans = Spans(2, 4); // "cd" is structure (a field result, a picture)

        // the replacement no longer contains the fixed text: the object was edited
        Refused(new PlanInput { PaneText = "abcdef", Hunks = new List<DiffHunk> { H(0, 6, "abXYef") }, FixedSpans = fixedSpans },
            ObjectReason, "fixed span: replacement lost the fixed text");

        // the hunk starts inside the fixed span
        Refused(new PlanInput { PaneText = "abcdef", Hunks = new List<DiffHunk> { H(3, 6, "dXf") }, FixedSpans = fixedSpans },
            ObjectReason, "fixed span: hunk starts inside");

        // the hunk ends inside the fixed span
        Refused(new PlanInput { PaneText = "abcdef", Hunks = new List<DiffHunk> { H(1, 3, "bcd") }, FixedSpans = fixedSpans },
            ObjectReason, "fixed span: hunk ends inside");

        // the text after the fixed span is still edited; the fixed text is kept
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abcdef", Hunks = new List<DiffHunk> { H(0, 6, "abcdXef") }, FixedSpans = fixedSpans },
            out refusal);
        True(refusal == null, "fixed span: kept text is not a refusal");
        if (edits != null && edits.Count == 1) ExpectEdit(edits[0], 4, 6, "Xef", "fixed span: only the text after it is edited");
        else { fails++; Console.WriteLine("FAIL: fixed span: expected one edit after the span"); }

        // a hunk that is exactly the fixed text with no change is no edit
        edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abcdef", Hunks = new List<DiffHunk> { H(2, 4, "cd") }, FixedSpans = fixedSpans },
            out refusal);
        True(edits != null && edits.Count == 0, "fixed span: unchanged fixed text produces no edit");
    }

    static void ShapeAnchorTests()
    {
        Refused(new PlanInput { PaneText = "abc", Hunks = new List<DiffHunk> { H(0, 2, "XY") }, Anchors = Anchors(1) },
            ShapeReason, "shape: an edit covering an embedded object");

        // an insertion right before or after the object is fine
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abc", Hunks = new List<DiffHunk> { H(1, 1, "Z") }, Anchors = Anchors(1) },
            out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "shape: insertion before the object is allowed");
        edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abc", Hunks = new List<DiffHunk> { H(2, 2, "Z") }, Anchors = Anchors(1) },
            out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "shape: insertion after the object is allowed");

        // an anchor outside every hunk does not block
        edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abcde", Hunks = new List<DiffHunk> { H(0, 2, "XY") }, Anchors = Anchors(4) },
            out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "shape: anchor outside the hunks is ignored");
    }

    static void FieldResultTests()
    {
        // field results are Word positions of the snapshot's field results
        var fieldResults = Spans(5, 8);

        Refused(new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(5, 6, "x") }, FieldResults = fieldResults },
            FieldReason, "field: a replacement inside the result");
        Refused(new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(7, 7, "x") }, FieldResults = fieldResults },
            FieldReason, "field: an insertion inside the result");
        Refused(new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(5, 5, "x") }, FieldResults = fieldResults },
            FieldReason, "field: an insertion on the start marker");
        Refused(new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(8, 9, "x") }, FieldResults = fieldResults },
            FieldReason, "field: a replacement starting on the end marker");

        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(9, 9, "x") }, FieldResults = fieldResults },
            out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "field: an insertion after the result is allowed");
        edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abcdefghij", Hunks = new List<DiffHunk> { H(3, 5, "x") }, FieldResults = fieldResults },
            out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "field: a replacement ending on the start marker is allowed");

        // no field results known: nothing is refused
        edits = EditPlanner.Plan(Input("abcdefghij", new List<DiffHunk> { H(5, 6, "x") }), out refusal);
        True(refusal == null && edits != null && edits.Count == 1, "field: without field results nothing is refused");
    }

    static void SegmentPlanTests()
    {
        // "abc" with a 2-position field gap between b and c
        List<OffsetSegment> seg = Segments(0, 2, 100, 2, 3, 105);

        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abc", Hunks = new List<DiffHunk> { H(1, 3, "XY") }, Segments = seg },
            out refusal);
        True(refusal == null, "segments: no refusal");
        if (edits != null && edits.Count == 2)
        {
            ExpectEdit(edits[0], 105, 106, "", "segments: the tail slice is deleted first");
            ExpectEdit(edits[1], 101, 102, "XY", "segments: the replacement goes into the first slice");
        }
        else { fails++; Console.WriteLine("FAIL: segments: expected two edits, got " + (edits == null ? -1 : edits.Count)); }

        // an insertion on a segment boundary lands at the next segment's start,
        // outside the field code
        edits = EditPlanner.Plan(
            new PlanInput { PaneText = "abc", Hunks = new List<DiffHunk> { H(2, 2, "Z") }, Segments = seg },
            out refusal);
        if (edits != null && edits.Count == 1) ExpectEdit(edits[0], 105, 105, "Z", "segments: boundary insertion");
        else { fails++; Console.WriteLine("FAIL: segments: expected one boundary insertion"); }
    }

    static void NoOpTests()
    {
        string refusal;
        List<PlannedEdit> edits = EditPlanner.Plan(Input("abc", new List<DiffHunk> { H(0, 2, "ab") }), out refusal);
        True(refusal == null && edits != null && edits.Count == 0, "no-op: an identical replacement is no edit");

        edits = EditPlanner.Plan(Input("abc", new List<DiffHunk> { H(1, 1, "") }), out refusal);
        True(refusal == null && edits != null && edits.Count == 0, "no-op: an empty insertion is no edit");

        edits = EditPlanner.Plan(Input("abc", "abc"), out refusal);
        True(refusal == null && edits != null && edits.Count == 0, "no-op: identical text has no hunks");
    }

    static void FieldResultTextSpansTests()
    {
        List<OffsetSegment> seg = Segments(0, 5, 100, 5, 10, 110);
        List<ZeroSpan> spans = EditPlanner.FieldResultTextSpans(seg, 0, Spans(102, 104));
        True(spans.Count == 1 && spans[0].Start == 2 && spans[0].End == 4, "field spans: mapped into text positions");

        spans = EditPlanner.FieldResultTextSpans(seg, 0, Spans(102, 112));
        True(spans.Count == 1 && spans[0].Start == 2 && spans[0].End == 7, "field spans: across the gap");

        spans = EditPlanner.FieldResultTextSpans(seg, 0, Spans(105, 107));
        True(spans.Count == 0, "field spans: a span inside the gap collapses and is dropped");

        spans = EditPlanner.FieldResultTextSpans(seg, 0, Spans(112, 114, 102, 104));
        True(spans.Count == 2 && spans[0].Start == 2 && spans[1].Start == 7, "field spans: sorted by start");

        spans = EditPlanner.FieldResultTextSpans(seg, 0, null);
        True(spans.Count == 0, "field spans: unknown field results are empty");

        spans = EditPlanner.FieldResultTextSpans(null, 10, Spans(12, 14));
        True(spans.Count == 1 && spans[0].Start == 2 && spans[0].End == 4, "field spans: 1:1 without segments");
    }
}
