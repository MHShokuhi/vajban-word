using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using Word = Microsoft.Office.Interop.Word;

namespace Vajban.WordAddin
{
    public class Snapshot
    {
        public string Id;
        public string Mode;      // "selection" | "document"
        public string WordText;  // exact text in the document (trailing marks trimmed)
        public string PaneText;  // the same text as the pane shows it (\r -> \n)
        public int Start;
        public int End;
        public int WindowHwnd;          // the Word window the snapshot came from
        public string DocumentFullName; // and the document identity inside it
        public string DocumentFingerprint; // hash of the main story, for selection snapshots
        public int DocumentLength;         // Word positions in the main story, to notice structural shifts
        public bool HasExcludedStories;    // headers/footers/footnotes carry text that is not pulled
    }

    public class ApplyOutcome
    {
        public bool Ok;
        public bool Changed; // at least one edit was written to the document
        public string Message;
    }

    public static class WordDocument
    {
        public static string ToPane(string wordText) { return wordText.Replace('\r', '\n'); }
        public static string ToWord(string paneText) { return EditPlanner.ToWord(paneText); }

        /// <summary>Drops the trailing paragraph / cell marks: they are structure, not text to edit.</summary>
        public static string TrimEndMarks(string t)
        {
            if (string.IsNullOrEmpty(t)) return "";
            int end = t.Length;
            while (end > 0 && (t[end - 1] == '\r' || t[end - 1] == '\a' || t[end - 1] == '\n')) end--;
            return t.Substring(0, end);
        }

        public static Snapshot ReadDocument(Word.Application app, out string error)
        {
            error = null;
            Word.Document doc = ActiveDocument(app, out error);
            if (doc == null) return null;
            Word.Range content = doc.Content;
            string text;
            int start, end;
            try
            {
                text = TrimEndMarks(content.Text);
                start = content.Start;
                end = content.End;
            }
            finally { Release(content); }
            var snap = new Snapshot();
            snap.Id = Guid.NewGuid().ToString("N");
            snap.Mode = "document";
            snap.WordText = text;
            snap.PaneText = ToPane(text);
            snap.Start = start;
            snap.End = end;
            RememberDocument(app, doc, snap);
            snap.HasExcludedStories = HasExcludedStories(doc);
            return snap;
        }

        static bool HasExcludedStories(Word.Document doc)
        {
            try
            {
                // footnotes and endnotes live outside the main story too: their
                // text is never pulled, so any note is an excluded story
                try { if (doc.Footnotes.Count > 0) return true; } catch { }
                try { if (doc.Endnotes.Count > 0) return true; } catch { }
                var indexes = new[]
                {
                    Word.WdHeaderFooterIndex.wdHeaderFooterPrimary,
                    Word.WdHeaderFooterIndex.wdHeaderFooterEvenPages,
                    Word.WdHeaderFooterIndex.wdHeaderFooterFirstPage
                };
                for (int i = 1; i <= doc.Sections.Count; i++)
                {
                    Word.Section sec = doc.Sections[i];
                    foreach (Word.WdHeaderFooterIndex idx in indexes)
                    {
                        try { if (TrimEndMarks(sec.Headers[idx].Range.Text).Length > 0) return true; } catch { }
                        try { if (TrimEndMarks(sec.Footers[idx].Range.Text).Length > 0) return true; } catch { }
                    }
                }
            }
            catch { }
            return false;
        }

        public static Snapshot ReadSelection(Word.Application app, out string error)
        {
            error = null;
            Word.Document doc = ActiveDocument(app, out error);
            if (doc == null) return null;
            Word.Selection sel = null;
            try
            {
                sel = app.Selection;
                if (sel == null) { error = "چیزی انتخاب نشده است."; return null; }
                if (sel.StoryType != Word.WdStoryType.wdMainTextStory)
                {
                    error = "فقط متن اصلی سند پشتیبانی می‌شود (نه سرصفحه، پانوشت یا جعبهٔ متن).";
                    return null;
                }
                string text = TrimEndMarks(sel.Text);
                if (text.Length == 0)
                {
                    error = "چیزی انتخاب نشده است؛ اول متنی را در ورد انتخاب کنید.";
                    return null;
                }
                var snap = new Snapshot();
                snap.Id = Guid.NewGuid().ToString("N");
                snap.Mode = "selection";
                snap.WordText = text;
                snap.PaneText = ToPane(text);
                snap.Start = sel.Start;
                snap.End = sel.End;
                RememberDocument(app, doc, snap);
                return snap;
            }
            finally { Release(sel); }
        }

        static void RememberDocument(Word.Application app, Word.Document doc, Snapshot snap)
        {
            snap.WindowHwnd = ActiveWindowHwnd(app);
            try { snap.DocumentFullName = doc.FullName ?? ""; } catch { snap.DocumentFullName = ""; }
            Word.Range content = null;
            try { content = doc.Content; snap.DocumentFingerprint = Fingerprint(content.Text); }
            catch { snap.DocumentFingerprint = ""; }
            finally { Release(content); content = null; }
            try { content = doc.Content; snap.DocumentLength = content.End - content.Start; }
            catch { snap.DocumentLength = 0; }
            finally { Release(content); }
        }

        static int ActiveWindowHwnd(Word.Application app)
        {
            try { return app.ActiveWindow != null ? app.ActiveWindow.Hwnd : 0; }
            catch { return 0; }
        }

        /// <summary>Stable 64-bit FNV-1a hash; used to notice any change in the main story.</summary>
        static string Fingerprint(string text)
        {
            unchecked
            {
                ulong h = 14695981039346656037UL;
                if (text != null)
                {
                    foreach (char c in text) { h ^= c; h *= 1099511628211UL; }
                    h ^= (ulong)text.Length;
                }
                return h.ToString("x16");
            }
        }

        static Word.Document ActiveDocument(Word.Application app, out string error)
        {
            error = null;
            try
            {
                if (app == null || app.Documents == null || app.Documents.Count == 0)
                {
                    error = "هیچ سندی در ورد باز نیست.";
                    return null;
                }
                return app.ActiveDocument;
            }
            catch (Exception ex)
            {
                error = "دسترسی به سند ممکن نشد: " + ex.Message;
                return null;
            }
        }

        // The caller owns the returned Range and must release it (see Release):
        // every Range this class creates is a COM wrapper that would otherwise
        // stay alive until the finalizer runs.
        static Word.Range MakeRange(Word.Document doc, int start, int end)
        {
            Word.Range r = doc.Content;
            r.SetRange(start, end);
            return r;
        }

        static string CheckIdentity(Word.Application app, Word.Document doc, Snapshot snap)
        {
            if (snap.WindowHwnd != 0 && ActiveWindowHwnd(app) != snap.WindowHwnd)
                return "پنجرهٔ فعال از زمان خواندن عوض شده است؛ دوباره از ورد بگیرید.";
            string fullName = "";
            try { fullName = doc.FullName ?? ""; } catch { }
            if (!string.IsNullOrEmpty(snap.DocumentFullName) &&
                !string.Equals(fullName, snap.DocumentFullName, StringComparison.OrdinalIgnoreCase))
                return "سند فعال از زمان خواندن عوض شده است؛ دوباره از ورد بگیرید.";
            return null;
        }

        public static ApplyOutcome Apply(Word.Application app, Snapshot snap, string newPaneText, bool tracked)
        {
            string error;
            Word.Document doc = ActiveDocument(app, out error);
            if (doc == null) return Fail(error);

            string identityError = CheckIdentity(app, doc, snap);
            if (identityError != null) return Fail(identityError);

            string storyText = null;
            Word.Range storyRange = null;
            try { storyRange = doc.Content; storyText = storyRange.Text; } catch { }
            finally { Release(storyRange); }
            if (snap.Mode == "document")
            {
                string now = TrimEndMarks(storyText ?? "");
                if (now != snap.WordText)
                    return Fail("سند از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
            }
            else
            {
                // An insertion before the selection shifts its offsets; the old range
                // can still contain the same repeated text. The whole-story hash
                // catches any change, not just a change at the stored offsets.
                string nowFingerprint = storyText != null ? Fingerprint(storyText) : "";
                if (snap.DocumentFingerprint.Length > 0 && nowFingerprint != snap.DocumentFingerprint)
                    return Fail("متن سند از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
                // Field codes and content-control tags take Word positions but no
                // text, so the hash above cannot see them; a structural insertion
                // still shifts the stored selection offsets.
                int nowLength = -1;
                Word.Range lengthRange = null;
                try { lengthRange = doc.Content; nowLength = lengthRange.End - lengthRange.Start; } catch { }
                finally { Release(lengthRange); }
                if (snap.DocumentLength > 0 && nowLength >= 0 && nowLength != snap.DocumentLength)
                    return Fail("ساختار سند از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
                Word.Range check = MakeRange(doc, snap.Start, snap.End);
                try
                {
                    if (TrimEndMarks(check.Text) != snap.WordText)
                        return Fail("متن انتخاب‌شده از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
                }
                finally { Release(check); }
            }

            bool approximate;
            List<DiffHunk> hunks = Diff.Compute(snap.PaneText, newPaneText, out approximate);
            if (approximate)
                return Fail("متن یا تغییرها بیش از حد بزرگ است و اعمال انجام نشد (قالب‌بندی از دست می‌رفت). متن را به چند بخش کوچک‌تر تقسیم کنید - مثلاً یک بخش را در ورد انتخاب کنید - و دوباره از ورد بگیرید.");
            if (hunks.Count == 0) return Ok("تغییری برای اعمال نبود.");
            if (EditPlanner.AnchorSequence(snap.PaneText) != EditPlanner.AnchorSequence(newPaneText))
                return Fail("شیء جاسازی‌شده (تصویر، پانوشت یا نظر) در متن عوض شده است؛ دوباره از ورد بگیرید و تغییرها را دوباره اعمال کنید.");

            // Word range positions count characters that have no text counterpart
            // (field codes, content-control tags) and count a \r\a table mark as
            // one. Build the text->position map only when the two differ. Selections
            // map their own range, so an unrelated structure elsewhere in a large
            // document cannot block an apply on a clean page.
            List<OffsetSegment> segments = null;
            List<ZeroSpan> fieldResults = null;
            int contentStart;
            if (snap.Mode == "document")
            {
                Word.Range content = null;
                try
                {
                    content = doc.Content;
                    contentStart = content.Start;
                    if (storyText != null && content.End - contentStart != storyText.Length)
                    {
                        if (!TryBuildOffsetSegments(doc, content, storyText, out segments, out fieldResults))
                        {
                            Log.Info("offset mapping failed: text length " + storyText.Length +
                                ", content [" + content.Start + "," + content.End + ")");
                            return Fail("ساختار سند (فیلد یا شیء جاسازی‌شده) با متن آن هم‌خوان نیست؛ اعمال تغییرها روی این سند پشتیبانی نمی‌شود.");
                        }
                    }
                }
                finally { Release(content); }
            }
            else
            {
                contentStart = snap.Start;
                Word.Range selected = MakeRange(doc, snap.Start, snap.End);
                try
                {
                    string selectedText = "";
                    try { selectedText = selected.Text ?? ""; } catch { }
                    if (selectedText.Length > 0 && selected.End - selected.Start != selectedText.Length)
                    {
                        if (!TryBuildOffsetSegments(doc, selected, selectedText, out segments, out fieldResults))
                        {
                            Log.Info("offset mapping failed in selection: text length " + selectedText.Length +
                                ", range [" + selected.Start + "," + selected.End + ")");
                            return Fail("ساختار انتخاب (فیلد یا شیء جاسازی‌شده) با متن آن هم‌خوان نیست؛ یک بخش ساده‌تر را انتخاب کنید.");
                        }
                    }
                }
                finally { Release(selected); }
            }

            // Field results and inline pictures are structure, not editable
            // text: they become fixed spans the planner keeps untouched.
            List<ZeroSpan> fixedSpans = EditPlanner.FieldResultTextSpans(segments, contentStart, fieldResults);
            List<int> anchors = AnchorPositions(doc, contentStart, snap.WordText.Length, segments);
            foreach (int a in anchors) fixedSpans.Add(new ZeroSpan(a, a + 1));
            fixedSpans.Sort(delegate(ZeroSpan x, ZeroSpan y) { return x.Start.CompareTo(y.Start); });

            // Map every hunk to Word positions before touching the document, so a
            // hunk that would edit a field result or an anchor is refused up front
            // instead of half-applying.
            var plan = new PlanInput();
            plan.PaneText = snap.PaneText;
            plan.Hunks = hunks;
            plan.Segments = segments;
            plan.ContentStart = contentStart;
            plan.FieldResults = fieldResults;
            plan.FixedSpans = fixedSpans;
            plan.Anchors = anchors;
            string refusal;
            List<PlannedEdit> edits = EditPlanner.Plan(plan, out refusal);
            if (edits == null) return Fail(refusal);
            // hunks can normalize away (an identical replacement, a hunk that
            // only touched a kept mark): no real edit means no change, so the
            // caller keeps its snapshot instead of reporting a successful apply
            if (edits.Count == 0) return Ok("تغییری برای اعمال نبود.");

            bool prevTrack = false;
            Word.UndoRecord undo = null;
            bool recording = false;
            bool trackChanged = false;
            int applied = 0;
            var savedOptions = new List<KeyValuePair<Action<bool>, bool>>();
            try
            {
                prevTrack = doc.TrackRevisions;
                if (tracked && !prevTrack) { doc.TrackRevisions = true; trackChanged = true; }

                // keep Word's autoformat from rewriting the inserted text
                Word.Options options = app.Options;
                DisableOption(options, o => o.AutoFormatAsYouTypeReplaceQuotes, (o, v) => o.AutoFormatAsYouTypeReplaceQuotes = v, savedOptions);
                DisableOption(options, o => o.AutoFormatAsYouTypeApplyBulletedLists, (o, v) => o.AutoFormatAsYouTypeApplyBulletedLists = v, savedOptions);
                DisableOption(options, o => o.AutoFormatAsYouTypeApplyNumberedLists, (o, v) => o.AutoFormatAsYouTypeApplyNumberedLists = v, savedOptions);
                DisableOption(options, o => o.AutoFormatAsYouTypeDefineStyles, (o, v) => o.AutoFormatAsYouTypeDefineStyles = v, savedOptions);

                try
                {
                    undo = app.UndoRecord;
                    if (undo != null) { undo.StartCustomRecord("واج‌بان"); recording = true; }
                }
                catch { }

                foreach (PlannedEdit e in edits)
                {
                    if (e.CellEnd)
                    {
                        if (!InsertAtCellEnd(doc, e.Start, e.Text, e.AnchorBefore))
                            throw new InvalidOperationException("درج متن در انتهای خانهٔ جدول ممکن نشد.");
                        applied++;
                    }
                    else
                    {
                        Word.Range r = MakeRange(doc, e.Start, e.End);
                        try { r.Text = e.Text; }
                        finally { Release(r); }
                        applied++;
                    }
                }

                ApplyOutcome done = Ok(applied.ToString(CultureInfo.InvariantCulture) + " تغییر در ورد اعمال شد.");
                done.Changed = applied > 0;
                return done;
            }
            catch (Exception ex)
            {
                Log.Info("apply failed after " + applied + " edit(s): " + ex);
                bool rolledBack = false;
                if (recording)
                {
                    // Undo only our own record: when EndCustomRecord fails the
                    // record is still open and doc.Undo() would undo the user's
                    // previous action instead.
                    bool recordEnded = false;
                    try { undo.EndCustomRecord(); recordEnded = true; } catch { }
                    recording = !recordEnded; // the finally retries an open record
                    if (recordEnded && applied > 0)
                    {
                        try { doc.Undo(); rolledBack = true; } catch { }
                    }
                }
                string suffix = rolledBack
                    ? " (تغییرهای نیمه‌کاره برگردانده شد.)"
                    : (applied > 0 ? " (بخشی از تغییرها ممکن است اعمال شده باشد؛ با Ctrl+Z برگردانید.)" : "");
                return Fail("اعمال در ورد به خطا خورد: " + ex.Message + suffix);
            }
            finally
            {
                if (recording)
                {
                    try { undo.EndCustomRecord(); } catch { }
                }
                if (trackChanged)
                {
                    try { doc.TrackRevisions = prevTrack; } catch { }
                }
                RestoreOptions(savedOptions);
            }
        }

        // Inserts text just before a cell/row mark without touching the mark.
        // Returns true only when text was really inserted (the undo logic counts
        // actual edits).
        static bool InsertAtCellEnd(Word.Document doc, int pos, string text, bool anchorBefore)
        {
            if (text.Length == 0) return false;
            Word.Cell cell = FindCellBefore(doc, pos);
            if (cell != null)
            {
                try { return InsertInCell(cell, text); }
                finally { Release(cell); }
            }
            if (anchorBefore)
            {
                Word.Range r = MakeRange(doc, pos - 1, pos);
                try { r.InsertAfter(text); }
                finally { Release(r); }
                return true;
            }
            Word.Range at = MakeRange(doc, pos, pos);
            try { at.InsertAfter(text); }
            finally { Release(at); }
            return true;
        }

        static bool InsertInCell(Word.Cell cell, string text)
        {
            try
            {
                // Insert just before the cell mark, using Word positions only:
                // the text mapping can land inside a field that ends the cell
                // (its markers take Word positions but no text).
                Word.Range r = cell.Range;
                try
                {
                    r.SetRange(r.End - 1, r.End - 1);
                    r.InsertAfter(text);
                }
                finally { Release(r); }
                return true;
            }
            catch
            {
                Word.Range fallback = null;
                try { fallback = cell.Range; fallback.InsertBefore(text); return true; }
                catch { return false; }
                finally { Release(fallback); }
            }
        }

        static Word.Cell FindCellBefore(Word.Document doc, int pos)
        {
            Word.Cell best = null;
            Word.Tables tables = null;
            try
            {
                tables = doc.Tables;
                int tableCount = tables.Count;
                for (int t = 1; t <= tableCount; t++)
                {
                    Word.Table table = null;
                    Word.Range tableRange = null;
                    Word.Cells cells = null;
                    try
                    {
                        table = tables[t];
                        tableRange = table.Range;
                        cells = tableRange.Cells;
                        int cellCount = cells.Count;
                        for (int i = 1; i <= cellCount; i++)
                        {
                            Word.Cell cell = null;
                            Word.Range cellRange = null;
                            try
                            {
                                cell = cells[i];
                                cellRange = cell.Range;
                                if (cellRange.Start <= pos && pos < cellRange.End)
                                {
                                    Word.Cell hit = cell;
                                    cell = null; // returned to the caller, which releases it
                                    Release(best); // a remembered cell from an earlier table
                                    best = null;
                                    return hit;
                                }
                                if (cellRange.End <= pos)
                                {
                                    Release(best);
                                    best = cell;
                                    cell = null;
                                }
                            }
                            catch { }
                            finally
                            {
                                Release(cellRange);
                                Release(cell);
                            }
                        }
                    }
                    finally
                    {
                        Release(cells);
                        Release(tableRange);
                        Release(table);
                    }
                }
            }
            catch { }
            finally { Release(tables); }
            return best;
        }


        // Word positions include characters with no text counterpart: field
        // codes, field end markers and content-control tags. Collect them as
        // zero-text spans, then synchronize the text with Word positions in one
        // pass. Table \r\a marks are handled by ConsumeTo (two text characters,
        // one Word position). No per-character COM calls, so it stays usable on
        // very large documents. Field results are reported separately: their
        // text is editable-looking but belongs to a field.
        static bool TryBuildOffsetSegments(Word.Document doc, Word.Range content, string text,
                                           out List<OffsetSegment> segments, out List<ZeroSpan> fieldResults)
        {
            segments = new List<OffsetSegment>();
            fieldResults = new List<ZeroSpan>();
            var gaps = new List<ZeroSpan>();
            try
            {
                foreach (Word.Field field in content.Fields)
                {
                    Word.Range code = null;
                    try
                    {
                        // This PIA has no Field.Range; a field spans the begin
                        // marker, code, separator, result and end marker.
                        code = field.Code;
                        int start = code.Start > 0 ? code.Start - 1 : 0;
                        if (start < content.Start) continue;
                        Word.Range result = null;
                        try
                        {
                            result = field.Result;
                            int end = result.End + 1;
                            if (end > content.End) continue;
                            AddGap(gaps, start, result.Start);
                            AddGap(gaps, result.End, end);
                            if (result.Start >= content.Start && result.End > result.Start)
                                fieldResults.Add(new ZeroSpan(result.Start, result.End));
                        }
                        catch
                        {
                            // Some fields (XE, TC, ...) have no result at all and
                            // throw on Field.Result; they are begin+code+end.
                            int end = code.End + 1;
                            if (end > content.End) continue;
                            AddGap(gaps, start, end);
                        }
                        finally { Release(result); }
                    }
                    catch { return false; }
                    finally { Release(code); }
                }
                foreach (Word.ContentControl control in content.ContentControls)
                {
                    Word.Range controlRange = null;
                    try
                    {
                        controlRange = control.Range;
                        int start = controlRange.Start;
                        int end = controlRange.End;
                        if (start < content.Start || end > content.End) continue;
                        if (start > content.Start) AddGap(gaps, start - 1, start);
                        if (end < content.End) AddGap(gaps, end, end + 1);
                    }
                    catch { return false; }
                    finally { Release(controlRange); }
                }
            }
            catch { return false; }

            gaps.Sort(delegate(ZeroSpan a, ZeroSpan b) { return a.Start.CompareTo(b.Start); });
            var merged = new List<ZeroSpan>();
            for (int i = 0; i < gaps.Count; i++)
            {
                if (merged.Count > 0 && gaps[i].Start <= merged[merged.Count - 1].End)
                {
                    ZeroSpan last = merged[merged.Count - 1];
                    if (gaps[i].End > last.End)
                    {
                        last.End = gaps[i].End;
                        merged[merged.Count - 1] = last;
                    }
                }
                else merged.Add(gaps[i]);
            }

            int textPos = 0;
            int wordPos = content.Start;
            for (int i = 0; i < merged.Count; i++)
            {
                if (merged[i].End <= wordPos) continue;
                if (merged[i].Start < wordPos) return false;
                if (!ConsumeTo(doc, text, merged[i].Start, segments, ref textPos, ref wordPos)) return false;
                wordPos = merged[i].End;
            }
            if (!ConsumeTo(doc, text, content.End, segments, ref textPos, ref wordPos)) return false;
            return textPos == text.Length;
        }

        static void AddGap(List<ZeroSpan> gaps, int start, int end)
        {
            if (end > start) gaps.Add(new ZeroSpan(start, end));
        }

        // Consumes text until the Word position targetWord. Normal characters
        // advance both by one; a \r\a table mark advances text by two and Word
        // by one. Known field/content-control gaps are skipped by the caller.
        // Anything else that takes a Word position but has no text is probed
        // and skipped here, so an unknown structural mark cannot block an apply.
        static bool ConsumeTo(Word.Document doc, string text, int targetWord, List<OffsetSegment> segments, ref int textPos, ref int wordPos)
        {
            if (targetWord < wordPos) return false;
            int p = textPos;
            int w = wordPos;
            int segStart = p;
            int segWord = w;
            while (w < targetWord)
            {
                if (p >= text.Length)
                {
                    if (!SkipZeroText(doc, ref w, segments, ref segStart, ref segWord, p)) return false;
                    continue;
                }
                int pair = text.IndexOf("\r\a", p, text.Length - p, StringComparison.Ordinal);
                int normal = pair < 0 ? text.Length - p : pair - p;
                int need = targetWord - w;
                if (need <= normal)
                {
                    p += need;
                    w += need;
                }
                else
                {
                    p += normal;
                    w += normal;
                    if (p + 1 < text.Length && text[p] == '\r' && text[p + 1] == '\a')
                    {
                        if (p > segStart) segments.Add(new OffsetSegment(segStart, p, segWord));
                        p += 2;
                        w += 1;
                        segStart = p;
                        segWord = w;
                    }
                    else if (!SkipZeroText(doc, ref w, segments, ref segStart, ref segWord, p))
                    {
                        return false;
                    }
                }
            }
            if (p > segStart) segments.Add(new OffsetSegment(segStart, p, segWord));
            textPos = p;
            wordPos = w;
            return true;
        }

        static bool SkipZeroText(Word.Document doc, ref int wordPos, List<OffsetSegment> segments, ref int segStart, ref int segWord, int textPos)
        {
            Word.Range probe = null;
            try
            {
                probe = doc.Range(wordPos, wordPos + 1);
                if (probe.Text.Length != 0) return false;
            }
            catch { return false; }
            finally { Release(probe); }
            if (textPos > segStart) segments.Add(new OffsetSegment(segStart, textPos, segWord));
            wordPos++;
            segStart = textPos;
            segWord = wordPos;
            return true;
        }


        // Text positions of embedded objects (inline pictures, OLE objects) in
        // the mapped content. Range.Start is a Word position; positions outside
        // the editable text are ignored.
        static List<int> AnchorPositions(Word.Document doc, int contentStart, int textLength, List<OffsetSegment> segments)
        {
            var anchors = new List<int>();
            try
            {
                foreach (Word.InlineShape shape in doc.InlineShapes)
                {
                    try
                    {
                        int textPos = EditPlanner.MapWordToText(segments, contentStart, shape.Range.Start);
                        if (textPos >= 0 && textPos < textLength) anchors.Add(textPos);
                    }
                    catch { }
                }
            }
            catch { }
            return anchors;
        }





        static void DisableOption(Word.Options options, Func<Word.Options, bool> get, Action<Word.Options, bool> set,
                                  List<KeyValuePair<Action<bool>, bool>> saved)
        {
            try
            {
                bool old = get(options);
                if (!old) return;
                set(options, false);
                saved.Add(new KeyValuePair<Action<bool>, bool>(v => set(options, v), old));
            }
            catch { }
        }

        static void RestoreOptions(List<KeyValuePair<Action<bool>, bool>> saved)
        {
            for (int i = saved.Count - 1; i >= 0; i--)
            {
                try { saved[i].Key(saved[i].Value); } catch { }
            }
        }

        // Releases a COM wrapper this code created (Range, Cell, Field, content
        // collections). The Application and Document objects are the long-lived
        // objects of a call and are never released here.
        static void Release(object comObject)
        {
            if (comObject == null) return;
            try { if (Marshal.IsComObject(comObject)) Marshal.ReleaseComObject(comObject); }
            catch { }
        }

        static ApplyOutcome Ok(string message)
        {
            var o = new ApplyOutcome();
            o.Ok = true;
            o.Message = message;
            return o;
        }

        static ApplyOutcome Fail(string message)
        {
            var o = new ApplyOutcome();
            o.Ok = false;
            o.Message = message;
            return o;
        }
    }
}
