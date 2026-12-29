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
        public string SelectionRawText;    // exact sel.Text in selection mode (trailing cell marks kept)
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
                string raw = sel.Text ?? "";
                string text = TrimEndMarks(raw);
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
                snap.SelectionRawText = raw;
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

            try
            {
                if (doc.ProtectionType != Word.WdProtectionType.wdNoProtection)
                    return Fail("سند محافظت شده است؛ اعمال تغییرها ممکن نیست. ابتدا محافظت را در ورد بردارید.");
            }
            catch { }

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
                    string expected = snap.SelectionRawText ?? snap.WordText;
                    if (check.Text != expected && TrimEndMarks(check.Text) != snap.WordText)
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
                    // Length equality can cancel out (a collapsed \r\a mark
                    // versus a field tag); build the explicit map whenever the
                    // text contains a cell mark or structure may exist.
                    if (storyText != null && (content.End - contentStart != storyText.Length ||
                                              storyText.IndexOf('\a') >= 0))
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
                    if (selectedText.Length > 0 && (selected.End - selected.Start != selectedText.Length ||
                                                    selectedText.IndexOf('\a') >= 0))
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
                            throw new InvalidOperationException("درج متن در انتهای خانهٔ جدول ممکن نشد؛ خانه قفل یا محافظت‌شده است. آن خانه را در ورد انتخاب کنید و متن را دستی وارد کنید.");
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
            Word.Cell cell = TryCellAt(doc, pos);
            if (cell != null)
            {
                try
                {
                    // Insert at the cell's own end mark by Word position:
                    // merged, empty and nested cells all resolve to the
                    // innermost cell containing pos. A row mark rejects
                    // InsertBefore, so fall back to the cell range.
                    if (TryInsertBefore(doc, pos, text)) return true;
                    Word.Range cellRange = cell.Range;
                    try
                    {
                        if (cellRange.End > cellRange.Start)
                        {
                            cellRange.SetRange(cellRange.End - 1, cellRange.End - 1);
                            cellRange.InsertAfter(text);
                            return true;
                        }
                    }
                    catch { }
                    finally { Release(cellRange); }
                    Word.Range fallback = cell.Range;
                    try { fallback.InsertBefore(text); return true; }
                    catch { return false; }
                    finally { Release(fallback); }
                }
                finally { Release(cell); }
            }
            // No uniquely identified cell at pos: try pos itself first (a cell
            // mark in a nested table), then pos - 1 (the row mark closing a row).
            if (TryInsertBefore(doc, pos, text)) return true;
            if (pos <= 0) return false;
            if (TryInsertBefore(doc, pos - 1, text)) return true;
            if (anchorBefore)
            {
                Word.Range r = MakeRange(doc, pos - 1, pos);
                try { r.InsertAfter(text); }
                finally { Release(r); }
                return true;
            }
            return false;
        }

        // doc.Range(pos,pos).Cells returns the single innermost cell at pos;
        // outside a table Word throws COMException.
        static Word.Cell TryCellAt(Word.Document doc, int pos)
        {
            Word.Range r = null;
            Word.Cells cells = null;
            try
            {
                // Word needs a non-collapsed range for .Cells; one character
                // forward lands inside the cell whose end mark is at pos.
                r = doc.Range(pos, pos + 1);
                cells = r.Cells;
                if (cells.Count != 1) return null;
                Word.Cell cell = cells[1];
                bool inside;
                Word.Range cellRange = cell.Range;
                try { inside = cellRange.Start <= pos && pos < cellRange.End; }
                finally { Release(cellRange); }
                if (inside) return cell;
                Release(cell);
            }
            catch (COMException) { return null; }
            catch { return null; }
            finally
            {
                Release(cells);
                Release(r);
            }
            return null;
        }

        static bool TryInsertBefore(Word.Document doc, int pos, string text)
        {
            Word.Range r = null;
            try
            {
                r = doc.Range(pos, pos);
                r.InsertBefore(text);
                return true;
            }
            catch (COMException) { return false; }
            catch { return false; }
            finally { Release(r); }
        }

        // Word positions without story text (field codes/markers, content-control
        // tags, floating shape anchors) are gaps; AlignWordRange finds unknown
        // ones by comparing Word's range text. Field results are reported apart.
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
                    catch { }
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
                    catch { }
                    finally { Release(controlRange); }
                }
                // A floating shape (text box, picture, WordArt...) has an anchor
                // that takes one Word position but no text character. Its own
                // text lives in another story and is not part of content.
                foreach (Word.Shape shape in doc.Shapes)
                {
                    Word.Range anchor = null;
                    try
                    {
                        anchor = shape.Anchor;
                        if (anchor.StoryType != Word.WdStoryType.wdMainTextStory) continue;
                        int start = anchor.Start;
                        if (start < content.Start || start >= content.End) continue;
                        AddGap(gaps, start, start + 1);
                    }
                    catch { }
                    finally { Release(anchor); }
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
                if (!AlignWordRange(doc, wordPos, merged[i].Start, text, ref textPos, segments)) return false;
                wordPos = merged[i].End;
            }
            if (!AlignWordRange(doc, wordPos, content.End, text, ref textPos, segments)) return false;
            return textPos == text.Length;
        }

        static void AddGap(List<ZeroSpan> gaps, int start, int end)
        {
            if (end > start) gaps.Add(new ZeroSpan(start, end));
        }

        // Text index after `words` Word positions: one character each, except a
        // \r\a cell mark takes two. -1 if the text ends first.
        static int PredictWordEnd(string text, int start, int words)
        {
            int p = start;
            for (int i = 0; i < words; i++)
            {
                if (p >= text.Length) return -1;
                p += (p + 1 < text.Length && text[p] == '\r' && text[p + 1] == '\a') ? 2 : 1;
            }
            return p;
        }

        // Maps a clean run: one character per Word position, \r\a collapsed to one.
        static void AddCleanSegments(string text, int start, int end, int wordStart, List<OffsetSegment> segments)
        {
            int p = start;
            int w = wordStart;
            while (p < end)
            {
                if (p + 1 < end && text[p] == '\r' && text[p + 1] == '\a')
                {
                    segments.Add(new OffsetSegment(p, p + 2, w, w + 1));
                    p += 2;
                    w += 1;
                    continue;
                }
                int segStart = p;
                int segWord = w;
                while (p < end && !(p + 1 < end && text[p] == '\r' && text[p + 1] == '\a'))
                {
                    p++;
                    w++;
                }
                segments.Add(new OffsetSegment(segStart, p, segWord, segWord + (p - segStart)));
            }
        }

        static string RangeText(Word.Document doc, int start, int end, out bool ok)
        {
            Word.Range r = null;
            try
            {
                r = doc.Range(start, end);
                ok = true;
                return r.Text ?? "";
            }
            catch
            {
                ok = false;
                return "";
            }
            finally { Release(r); }
        }

        static bool MatchesText(string actual, string text, int textPos)
        {
            return actual.Length <= text.Length - textPos &&
                   string.CompareOrdinal(actual, 0, text, textPos, actual.Length) == 0;
        }

        static bool SpanMatches(Word.Document doc, int w0, int words, string text, int textPos)
        {
            int predicted = PredictWordEnd(text, textPos, words);
            if (predicted < 0) return false;
            bool ok;
            string actual = RangeText(doc, w0, w0 + words, out ok);
            return ok && actual.Length == predicted - textPos && MatchesText(actual, text, textPos);
        }

        // Synchronizes text at textPos with Word positions [w0, w1). Ranges with
        // no matching story text (hidden structure) are skipped; clean ranges
        // cost one range read, others binary-search the first gap.
        static bool AlignWordRange(Word.Document doc, int w0, int w1, string text, ref int textPos, List<OffsetSegment> segments)
        {
            int words = w1 - w0;
            if (words < 0) return false;
            if (words == 0) return true;
            int predicted = PredictWordEnd(text, textPos, words);
            bool ok;
            string actual = RangeText(doc, w0, w1, out ok);
            if (!ok) return false;
            if (predicted >= 0 && actual.Length == predicted - textPos && MatchesText(actual, text, textPos))
            {
                AddCleanSegments(text, textPos, predicted, w0, segments);
                textPos = predicted;
                return true;
            }
            if (words == 1)
            {
                // No match at a single position: hidden structure (zero text,
                // or a nested field result absent from the story text).
                return true;
            }
            int lo = 1, hi = words;
            while (lo < hi)
            {
                int mid = lo + (hi - lo) / 2;
                if (SpanMatches(doc, w0, mid, text, textPos)) lo = mid + 1;
                else hi = mid;
            }
            int oddOffset = lo - 1;
            int oddPos = w0 + oddOffset;
            if (oddOffset > 0)
            {
                int pred = PredictWordEnd(text, textPos, oddOffset);
                if (pred < 0) return false;
                AddCleanSegments(text, textPos, pred, w0, segments);
                textPos = pred;
            }
            if (!AlignWordRange(doc, oddPos, oddPos + 1, text, ref textPos, segments)) return false;
            return AlignWordRange(doc, oddPos + 1, w1, text, ref textPos, segments);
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
