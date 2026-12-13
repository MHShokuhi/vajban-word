using System;
using System.Collections.Generic;
using System.Globalization;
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
        public bool HasExcludedStories;    // headers/footers/footnotes carry text that is not pulled
    }

    public class ApplyOutcome
    {
        public bool Ok;
        public string Message;
    }

    public static class WordDocument
    {
        public static string ToPane(string wordText) { return wordText.Replace('\r', '\n'); }
        public static string ToWord(string paneText) { return paneText.Replace('\n', '\r'); }

        /// <summary>Drops the trailing paragraph / cell marks: they are structure, not text to edit.</summary>
        public static string TrimEndMarks(string t)
        {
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
            string text = TrimEndMarks(content.Text);
            var snap = new Snapshot();
            snap.Id = Guid.NewGuid().ToString("N");
            snap.Mode = "document";
            snap.WordText = text;
            snap.PaneText = ToPane(text);
            snap.Start = content.Start;
            snap.End = content.End;
            RememberDocument(app, doc, snap);
            snap.HasExcludedStories = HasExcludedStories(doc);
            return snap;
        }

        static bool HasExcludedStories(Word.Document doc)
        {
            try
            {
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
            Word.Selection sel = app.Selection;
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

        static void RememberDocument(Word.Application app, Word.Document doc, Snapshot snap)
        {
            snap.WindowHwnd = ActiveWindowHwnd(app);
            try { snap.DocumentFullName = doc.FullName ?? ""; } catch { snap.DocumentFullName = ""; }
            try { snap.DocumentFingerprint = Fingerprint(doc.Content.Text); } catch { snap.DocumentFingerprint = ""; }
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
            try { storyText = doc.Content.Text; } catch { }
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
                Word.Range check = MakeRange(doc, snap.Start, snap.End);
                if (TrimEndMarks(check.Text) != snap.WordText)
                    return Fail("متن انتخاب‌شده از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
            }

            bool approximate;
            List<DiffHunk> hunks = Diff.Compute(snap.PaneText, newPaneText, out approximate);
            if (approximate)
                return Fail("متن یا تغییرها بیش از حد بزرگ است و اعمال انجام نشد (قالب‌بندی از دست می‌رفت). متن را به چند بخش کوچک‌تر تقسیم کنید - مثلاً یک بخش را در ورد انتخاب کنید - و دوباره از ورد بگیرید.");
            if (hunks.Count == 0) return Ok("تغییری برای اعمال نبود.");
            hunks = ProtectCellMarks(snap.PaneText, hunks);

            // Word range positions count characters that have no text counterpart
            // (field codes, content-control tags) and count a \r\a table mark as
            // one. Build the text->position map only when the two differ. Selections
            // map their own range, so an unrelated structure elsewhere in a large
            // document cannot block an apply on a clean page.
            List<OffsetSegment> segments = null;
            int contentStart;
            if (snap.Mode == "document")
            {
                contentStart = doc.Content.Start;
                if (storyText != null && doc.Content.End - contentStart != storyText.Length)
                {
                    if (!TryBuildOffsetSegments(doc, doc.Content, storyText, out segments))
                    {
                        Log.Info("offset mapping failed: text length " + storyText.Length +
                            ", content [" + doc.Content.Start + "," + doc.Content.End + ")");
                        return Fail("ساختار سند (فیلد یا شیء جاسازی‌شده) با متن آن هم‌خوان نیست؛ اعمال تغییرها روی این سند پشتیبانی نمی‌شود.");
                    }
                }
            }
            else
            {
                contentStart = snap.Start;
                Word.Range selected = MakeRange(doc, snap.Start, snap.End);
                string selectedText = "";
                try { selectedText = selected.Text; } catch { }
                if (selectedText.Length > 0 && selected.End - selected.Start != selectedText.Length)
                {
                    if (!TryBuildOffsetSegments(doc, selected, selectedText, out segments))
                    {
                        Log.Info("offset mapping failed in selection: text length " + selectedText.Length +
                            ", range [" + selected.Start + "," + selected.End + ")");
                        return Fail("ساختار انتخاب (فیلد یا شیء جاسازی‌شده) با متن آن هم‌خوان نیست؛ یک بخش ساده‌تر را انتخاب کنید.");
                    }
                }
            }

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

                var wordHunks = new List<DiffHunk>();
                for (int i = hunks.Count - 1; i >= 0; i--)
                {
                    DiffHunk h = hunks[i];
                    if (h.Start == h.End && IsCellMarkPair(snap.PaneText, h.Start))
                    {
                        int pos = MapTextToWord(segments, contentStart, h.Start);
                        bool anchorBefore = h.Start > 0 &&
                            snap.PaneText[h.Start - 1] != '\a' &&
                            !IsParagraphMark(snap.PaneText[h.Start - 1]);
                        InsertAtCellEnd(doc, pos, ToWord(h.Text), anchorBefore);
                    }
                    else
                    {
                        wordHunks.Clear();
                        MapHunk(segments, contentStart, h, wordHunks);
                        for (int j = wordHunks.Count - 1; j >= 0; j--)
                        {
                            Word.Range r = MakeRange(doc, wordHunks[j].Start, wordHunks[j].End);
                            r.Text = ToWord(wordHunks[j].Text);
                        }
                    }
                    applied++;
                }

                return Ok(hunks.Count.ToString(CultureInfo.InvariantCulture) + " تغییر در ورد اعمال شد.");
            }
            catch (Exception ex)
            {
                Log.Info("apply failed after " + applied + " hunk(s): " + ex);
                bool rolledBack = false;
                if (recording)
                {
                    try { undo.EndCustomRecord(); } catch { }
                    recording = false;
                    if (applied > 0)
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
                        if (o.Length > 0 || text.Length > 0)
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
                    result.Add(NormalizeTableHunk(paneText, p));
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
                if (h.Start == h.End) return h; // plain insertion: handled in Apply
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

        // Inserts text just before a cell/row mark without touching the mark.
        static void InsertAtCellEnd(Word.Document doc, int pos, string text, bool anchorBefore)
        {
            if (text.Length == 0) return;
            if (anchorBefore)
            {
                Word.Range r = MakeRange(doc, pos - 1, pos);
                r.InsertAfter(text);
                return;
            }
            // Empty cell (or row mark): there is no text before the mark to
            // anchor an InsertAfter, so put the text at the end of the cell.
            Word.Cell cell = FindCellBefore(doc, pos);
            if (cell != null)
            {
                InsertInCell(doc, cell, text);
                return;
            }
            Word.Range at = MakeRange(doc, pos, pos);
            at.InsertAfter(text);
        }

        static void InsertInCell(Word.Document doc, Word.Cell cell, string text)
        {
            try
            {
                string content = TrimEndMarks(cell.Range.Text);
                if (content.Length == 0)
                {
                    cell.Range.InsertBefore(text);
                    return;
                }
                int at = cell.Range.Start + content.Length;
                Word.Range r = MakeRange(doc, at - 1, at);
                r.InsertAfter(text);
            }
            catch
            {
                try { cell.Range.InsertBefore(text); } catch { }
            }
        }

        static Word.Cell FindCellBefore(Word.Document doc, int pos)
        {
            Word.Cell best = null;
            try
            {
                foreach (Word.Table table in doc.Tables)
                {
                    foreach (Word.Cell cell in table.Range.Cells)
                    {
                        try
                        {
                            if (cell.Range.Start <= pos && pos < cell.Range.End) return cell;
                            if (cell.Range.End <= pos) best = cell;
                        }
                        catch { }
                    }
                }
            }
            catch { }
            return best;
        }

        // A 1:1 slice of text and Word positions. Field codes are gaps between
        // slices: they take Word positions but contribute no text characters.
        struct OffsetSegment
        {
            public int TextStart;
            public int TextEnd;
            public int WordStart;

            public OffsetSegment(int textStart, int textEnd, int wordStart)
            {
                TextStart = textStart;
                TextEnd = textEnd;
                WordStart = wordStart;
            }
        }

        struct ZeroSpan
        {
            public int Start;
            public int End;

            public ZeroSpan(int start, int end)
            {
                Start = start;
                End = end;
            }
        }

        // Word positions include characters with no text counterpart: field
        // codes, field end markers and content-control tags. Collect them as
        // zero-text spans, then synchronize the text with Word positions in one
        // pass. Table \r\a marks are handled by ConsumeTo (two text characters,
        // one Word position). No per-character COM calls, so it stays usable on
        // very large documents.
        static bool TryBuildOffsetSegments(Word.Document doc, Word.Range content, string text, out List<OffsetSegment> segments)
        {
            segments = new List<OffsetSegment>();
            var gaps = new List<ZeroSpan>();
            try
            {
                foreach (Word.Field field in content.Fields)
                {
                    try
                    {
                        // This PIA has no Field.Range; a field spans the begin
                        // marker, code, separator, result and end marker.
                        Word.Range code = field.Code;
                        int start = code.Start > 0 ? code.Start - 1 : 0;
                        if (start < content.Start) continue;
                        try
                        {
                            Word.Range result = field.Result;
                            int end = result.End + 1;
                            if (end > content.End) continue;
                            AddGap(gaps, start, result.Start);
                            AddGap(gaps, result.End, end);
                        }
                        catch
                        {
                            // Some fields (XE, TC, ...) have no result at all and
                            // throw on Field.Result; they are begin+code+end.
                            int end = code.End + 1;
                            if (end > content.End) continue;
                            AddGap(gaps, start, end);
                        }
                    }
                    catch { return false; }
                }
                foreach (Word.ContentControl control in content.ContentControls)
                {
                    try
                    {
                        int start = control.Range.Start;
                        int end = control.Range.End;
                        if (start < content.Start || end > content.End) continue;
                        if (start > content.Start) AddGap(gaps, start - 1, start);
                        if (end < content.End) AddGap(gaps, end, end + 1);
                    }
                    catch { return false; }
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
            try
            {
                if (doc.Range(wordPos, wordPos + 1).Text.Length != 0) return false;
            }
            catch { return false; }
            if (textPos > segStart) segments.Add(new OffsetSegment(segStart, textPos, segWord));
            wordPos++;
            segStart = textPos;
            segWord = wordPos;
            return true;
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

        static int MapTextToWord(List<OffsetSegment> segments, int contentStart, int textPos)
        {
            if (segments == null) return contentStart + textPos;
            if (segments.Count == 0) return contentStart;
            int i = FirstSegmentEndingAfter(segments, textPos);
            if (i < segments.Count)
            {
                OffsetSegment next = segments[i];
                if (textPos < next.TextStart)
                {
                    // Inside a table mark pair (two text characters, one Word
                    // position): an insertion stays before the mark.
                    if (i > 0)
                    {
                        OffsetSegment prev = segments[i - 1];
                        int pairs = (textPos - prev.TextEnd) / 2;
                        return prev.WordStart + (prev.TextEnd - prev.TextStart) + pairs;
                    }
                    return next.WordStart;
                }
                return next.WordStart + (textPos - next.TextStart);
            }
            OffsetSegment last = segments[segments.Count - 1];
            return last.WordStart + (last.TextEnd - last.TextStart);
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
                int ws = seg.WordStart + (a - seg.TextStart);
                int we = seg.WordStart + (b - seg.TextStart);
                output.Add(new DiffHunk(ws, we, first ? h.Text : ""));
                first = false;
            }
            if (first)
            {
                int w = MapTextToWord(segments, contentStart, s);
                output.Add(new DiffHunk(w, w, h.Text));
            }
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
