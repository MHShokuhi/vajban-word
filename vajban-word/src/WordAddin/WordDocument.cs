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
        public static string ToWord(string paneText) { return paneText.Replace('\n', '\r'); }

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
            try { snap.DocumentLength = doc.Content.End - doc.Content.Start; } catch { snap.DocumentLength = 0; }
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
                // Field codes and content-control tags take Word positions but no
                // text, so the hash above cannot see them; a structural insertion
                // still shifts the stored selection offsets.
                int nowLength = -1;
                try { nowLength = doc.Content.End - doc.Content.Start; } catch { }
                if (snap.DocumentLength > 0 && nowLength >= 0 && nowLength != snap.DocumentLength)
                    return Fail("ساختار سند از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
                Word.Range check = MakeRange(doc, snap.Start, snap.End);
                if (TrimEndMarks(check.Text) != snap.WordText)
                    return Fail("متن انتخاب‌شده از زمان خواندن تغییر کرده است؛ دوباره از ورد بگیرید.");
            }

            bool approximate;
            List<DiffHunk> hunks = Diff.Compute(snap.PaneText, newPaneText, out approximate);
            if (approximate)
                return Fail("متن یا تغییرها بیش از حد بزرگ است و اعمال انجام نشد (قالب‌بندی از دست می‌رفت). متن را به چند بخش کوچک‌تر تقسیم کنید - مثلاً یک بخش را در ورد انتخاب کنید - و دوباره از ورد بگیرید.");
            if (hunks.Count == 0) return Ok("تغییری برای اعمال نبود.");
            if (AnchorSequence(snap.PaneText) != AnchorSequence(newPaneText))
                return Fail("شیء جاسازی‌شده (تصویر، پانوشت یا نظر) در متن عوض شده است؛ دوباره از ورد بگیرید و تغییرها را دوباره اعمال کنید.");
            hunks = ProtectAnchors(snap.PaneText, hunks);
            if (hunks == null)
                return Fail("شیء جاسازی‌شده (تصویر، پانوشت یا نظر) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.");
            hunks = ProtectCellMarks(snap.PaneText, hunks);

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
                contentStart = doc.Content.Start;
                if (storyText != null && doc.Content.End - contentStart != storyText.Length)
                {
                    if (!TryBuildOffsetSegments(doc, doc.Content, storyText, out segments, out fieldResults))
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

            // Field results and inline pictures are structure, not editable
            // text: split hunks at them so their text stays untouched. The
            // replacement must still contain that text in order; otherwise the
            // object itself was edited and the apply is refused.
            List<ZeroSpan> fixedSpans = FieldResultTextSpans(segments, contentStart, fieldResults);
            List<int> anchors = AnchorPositions(doc, contentStart, snap.WordText.Length, segments);
            foreach (int a in anchors) fixedSpans.Add(new ZeroSpan(a, a + 1));
            fixedSpans.Sort(delegate(ZeroSpan x, ZeroSpan y) { return x.Start.CompareTo(y.Start); });
            hunks = SplitAtFixedSpans(snap.PaneText, hunks, fixedSpans);
            if (hunks == null)
                return Fail("شیء جاسازی‌شده (تصویر، فیلد، پانوشت یا نظر) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.");
            foreach (DiffHunk h in hunks)
            {
                if (HitsAnchor(h, anchors))
                    return Fail("شیء جاسازی‌شده (تصویر یا شکل) در محدودهٔ تغییر است؛ دوباره از ورد بگیرید و آن بخش را دست‌نخورده بگذارید.");
            }

            // Map every hunk to Word positions before touching the document, so a
            // hunk that would edit a field result is refused up front instead of
            // half-applying.
            List<WordEdit> edits;
            string mapError = MapEdits(snap.PaneText, hunks, segments, contentStart, fieldResults, out edits);
            if (mapError != null) return Fail(mapError);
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

                foreach (WordEdit e in edits)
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
                        r.Text = e.Text;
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

        static string AnchorSequence(string text)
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
        // Returns true only when text was really inserted (the undo logic counts
        // actual edits).
        static bool InsertAtCellEnd(Word.Document doc, int pos, string text, bool anchorBefore)
        {
            if (text.Length == 0) return false;
            Word.Cell cell = FindCellBefore(doc, pos);
            if (cell != null) return InsertInCell(cell, text);
            if (anchorBefore)
            {
                Word.Range r = MakeRange(doc, pos - 1, pos);
                r.InsertAfter(text);
                return true;
            }
            Word.Range at = MakeRange(doc, pos, pos);
            at.InsertAfter(text);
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
                r.SetRange(r.End - 1, r.End - 1);
                r.InsertAfter(text);
                return true;
            }
            catch
            {
                try { cell.Range.InsertBefore(text); return true; }
                catch { return false; }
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
                        int textPos = MapWordToText(segments, contentStart, shape.Range.Start);
                        if (textPos >= 0 && textPos < textLength) anchors.Add(textPos);
                    }
                    catch { }
                }
            }
            catch { }
            return anchors;
        }

        static int MapWordToText(List<OffsetSegment> segments, int contentStart, int wordPos)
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

        // One concrete Word edit, mapped before anything in the document changes:
        // either replacing [Start, End), or inserting Text at the end of a table
        // cell (CellEnd).
        struct WordEdit
        {
            public int Start;
            public int End;
            public string Text;
            public bool CellEnd;
            public bool AnchorBefore;

            public WordEdit(int start, int end, string text, bool cellEnd, bool anchorBefore)
            {
                Start = start;
                End = end;
                Text = text;
                CellEnd = cellEnd;
                AnchorBefore = anchorBefore;
            }
        }

        // Maps every hunk to Word edits in apply order (last position first) and
        // validates them. Refusing here, before the first edit, keeps a field or
        // anchor from being half-edited.
        static string MapEdits(string paneText, List<DiffHunk> hunks, List<OffsetSegment> segments,
                               int contentStart, List<ZeroSpan> fieldResults, out List<WordEdit> edits)
        {
            edits = new List<WordEdit>();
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
                    edits.Add(new WordEdit(pos, pos, ToWord(h.Text), true, anchorBefore));
                }
                else
                {
                    wordHunks.Clear();
                    MapHunk(segments, contentStart, h, wordHunks);
                    for (int j = wordHunks.Count - 1; j >= 0; j--)
                    {
                        DiffHunk w = wordHunks[j];
                        if (w.Start == w.End && w.Text.Length == 0) continue; // nothing to do
                        edits.Add(new WordEdit(w.Start, w.End, ToWord(w.Text), false, false));
                    }
                }
            }
            foreach (WordEdit e in edits)
            {
                // A cell-end insertion is anchored to the cell, never to the
                // approximate text position, so it cannot land in a field.
                if (e.CellEnd) continue;
                if (HitsFieldResult(e, fieldResults))
                    return "تغییر با نتیجهٔ یک فیلد ورد هم‌پوشانی دارد و اعمال نشد؛ فیلد را در ورد به متن تبدیل کنید (Ctrl+Shift+F9) یا تغییر را بیرون از فیلد بگذارید و دوباره از ورد بگیرید.";
            }
            return null;
        }

        // Field results as text positions of the snapshot text, in order.
        static List<ZeroSpan> FieldResultTextSpans(List<OffsetSegment> segments, int contentStart, List<ZeroSpan> fieldResults)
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
                int pos = h.Start;
                string repl = h.Text;
                bool ok = true;
                foreach (ZeroSpan r in spans)
                {
                    if (r.End <= pos || r.Start >= h.End) continue;
                    if (pos > r.Start || h.End < r.End) { ok = false; break; } // hunk starts or ends inside it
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
                if ((pos < h.End || repl.Length > 0) && repl != paneText.Substring(pos, h.End - pos))
                    result.Add(new DiffHunk(pos, h.End, repl));
            }
            return result;
        }

        static bool HitsFieldResult(WordEdit e, List<ZeroSpan> fieldResults)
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
