using System;
using Vajban.WordAddin;
using Word = Microsoft.Office.Interop.Word;

class WordRoundTripTest : TestAssert
{
    // The placeholder character Word puts in Range.Text for an inline picture
    // (Word 365 uses '/'; older versions use the object replacement char).
    static int AnchorIndex(string paneText)
    {
        for (int i = 0; i < paneText.Length; i++)
        {
            char c = paneText[i];
            if (c == '\u0001' || c == '\uFFFC' || c == '/') return i;
        }
        return -1;
    }

    static void Main()
    {
        Word.Application app = new Word.Application();
        app.Visible = false;
        app.DisplayAlerts = 0;
        Word.Document doc = null;
        try
        {
            doc = app.Documents.Add();
            doc.Content.Text = "سلام دنيا\rاين يك آزمون است.\r";

            string error;
            Snapshot snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null && error == null, "read document");
            string corrected = snap.PaneText.Replace("دنيا", "دنیا").Replace("اين", "این").Replace("يك", "یک");
            ApplyOutcome outcome = WordDocument.Apply(app, snap, corrected, false);
            Check(outcome.Ok, "apply document: " + outcome.Message);
            Check(doc.Content.Text.TrimEnd('\r') == "سلام دنیا\rاین یک آزمون است.", "document text corrected, got: " + doc.Content.Text.Replace("\r", "|"));

            // the same snapshot is stale now
            outcome = WordDocument.Apply(app, snap, corrected + "!", false);
            Check(!outcome.Ok, "stale snapshot refused");

            // formatting outside the edit survives
            doc.Content.Text = "خط اول\rخط دوم با كلمه\rخط سوم\r";
            doc.Paragraphs[2].Range.Bold = -1;
            snap = WordDocument.ReadDocument(app, out error);
            corrected = snap.PaneText.Replace("كلمه", "کلمه");
            outcome = WordDocument.Apply(app, snap, corrected, false);
            Check(outcome.Ok, "apply with formatting: " + outcome.Message);
            Check((int)doc.Paragraphs[2].Range.Bold == -1, "bold kept, got " + doc.Paragraphs[2].Range.Bold);
            Check(doc.Content.Text.Contains("کلمه"), "word fixed");

            // selection mode
            doc.Content.Text = "یک دو سه چهار\r";
            app.Selection.SetRange(3, 9); // «دو سه»
            Snapshot sel = WordDocument.ReadSelection(app, out error);
            Check(sel != null, "read selection: " + (error ?? ""));
            outcome = WordDocument.Apply(app, sel, sel.PaneText.Replace("دو", "۲"), false);
            Check(outcome.Ok, "apply selection: " + outcome.Message);
            Check(doc.Content.Text.StartsWith("یک ۲ سه"), "selection replaced, got: " + doc.Content.Text.Replace("\r", "|"));

            // an insertion before the selection invalidates it even when the old
            // offsets still contain the same repeated text
            doc.Content.Text = "یک دو سه چهار\r";
            app.Selection.SetRange(3, 9); // «دو سه»
            Snapshot shifted = WordDocument.ReadSelection(app, out error);
            doc.Content.InsertBefore("صفر ");
            outcome = WordDocument.Apply(app, shifted, shifted.PaneText.Replace("دو", "۲"), false);
            Check(!outcome.Ok, "shifted selection refused");

            // a structural insertion (a field with no result) shifts positions
            // without changing the document text
            doc.Content.Text = "AAAAAAAAAAAAAAAAAAAA\r";
            app.Selection.SetRange(16, 18);
            Snapshot structural = WordDocument.ReadSelection(app, out error);
            Word.Field xe = doc.Fields.Add(doc.Range(0, 0), -1, "XE \"x\"", true);
            outcome = WordDocument.Apply(app, structural, "BB", false);
            Check(!outcome.Ok, "structurally shifted selection refused");
            Check(outcome.Message.Contains("ساختار سند"), "refused because the structure changed, got: " + outcome.Message);
            try { xe.Delete(); } catch { }

            // a snapshot from one document must not be applied to another
            doc.Content.Text = "الف ب\r";
            Snapshot docSnap = WordDocument.ReadDocument(app, out error);
            Word.Document doc2 = app.Documents.Add();
            try
            {
                doc2.Content.Text = "الف ب\r";
                doc2.Activate();
                outcome = WordDocument.Apply(app, docSnap, "الف پ\r", false);
                Check(!outcome.Ok, "snapshot from another document refused");
            }
            finally
            {
                try { doc2.Close(0); } catch { }
                try { doc.Activate(); } catch { }
            }

            // tracked changes
            doc.Content.Text = "این يك جمله است.\r";
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("يك", "یک"), true);
            Check(outcome.Ok, "apply tracked: " + outcome.Message);
            Check(doc.Revisions.Count > 0, "revision recorded, count=" + doc.Revisions.Count);

            // undo once reverts the whole apply
            doc.Content.Text = "الف ب\r";
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, "الف ب پ\r", false);
            Check(outcome.Ok, "apply for undo");
            doc.Undo();
            Check(doc.Content.Text.TrimEnd('\r') == "الف ب", "one undo reverts the batch, got: " + doc.Content.Text.Replace("\r", "|"));

            // table cells: text is pulled, cell marks survive the write-back
            doc.Content.Text = "پیش از جدول\r";
            Word.Table table = doc.Tables.Add(doc.Content, 2, 2);
            table.Cell(1, 1).Range.Text = "يك الف";
            table.Cell(1, 2).Range.Text = "ب ب";
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("يك", "یک"), false);
            Check(outcome.Ok, "apply in table: " + outcome.Message);
            Check(table.Cell(1, 1).Range.Text.Contains("یک الف"), "table cell corrected, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));
            Check(table.Cell(1, 2).Range.Text.Contains("ب ب"), "neighbouring cell untouched");

            // offsets after several cell marks (and after the table) stay aligned
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 2, 2);
            table.Cell(1, 1).Range.Text = "الف";
            table.Cell(1, 2).Range.Text = "ب";
            table.Cell(2, 1).Range.Text = "پ";
            table.Cell(2, 2).Range.Text = "ت";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("ت", "ث").Replace("پایان", "پیدا"), false);
            Check(outcome.Ok, "apply in later cells: " + outcome.Message);
            Check(table.Cell(2, 2).Range.Text.Contains("ث"), "last cell corrected, got: " + table.Cell(2, 2).Range.Text.Replace("\a", "|"));
            Check(table.Cell(2, 1).Range.Text.Contains("پ"), "cell before it untouched, got: " + table.Cell(2, 1).Range.Text.Replace("\a", "|"));
            Check(doc.Content.Text.Contains("پیدا"), "text after table corrected");

            // a change that starts on the paragraph mark ending a cell/row must
            // not hit Word's "not a valid action for the end of a row"
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "الف";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            string extraParagraph = snap.PaneText.Replace("الف\n\a", "الف\n\n\a");
            outcome = WordDocument.Apply(app, snap, extraParagraph, false);
            Check(outcome.Ok, "apply at cell end: " + outcome.Message);
            Check(table.Cell(1, 1).Range.Text.Contains("الف"), "cell text kept after adding a paragraph");

            // inserting text into an empty cell (right before its cell mark)
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 2);
            table.Cell(1, 1).Range.Text = "الف";
            table.Cell(1, 2).Range.Text = "";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            string emptyCellText = snap.PaneText.Replace("الف\n\a\n\a", "الف\n\a\nب\a");
            outcome = WordDocument.Apply(app, snap, emptyCellText, false);
            Check(outcome.Ok, "apply in empty cell: " + outcome.Message);
            Check(table.Cell(1, 2).Range.Text.Contains("ب"), "empty cell filled, got: " + table.Cell(1, 2).Range.Text.Replace("\a", "|"));

            // inserting at the row mark stays at the end of the last cell
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "الف";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            string rowMarkText = snap.PaneText.Replace("\a\n\a", "\aX\n\a");
            outcome = WordDocument.Apply(app, snap, rowMarkText, false);
            Check(outcome.Ok, "apply at row mark: " + outcome.Message);
            Check(table.Cell(1, 1).Range.Text.Contains("الفX"), "row mark text kept in last cell, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));

            // inserting at a cell mark right after a field must stay outside the field
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "ABC";
            doc.Content.InsertAfter("پایان\r");
            int fieldPos = table.Cell(1, 1).Range.Start + 3;
            doc.Fields.Add(doc.Range(fieldPos, fieldPos), -1, "PAGE", true);
            snap = WordDocument.ReadDocument(app, out error);
            int markAt = snap.PaneText.IndexOf("\n\a");
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Insert(markAt, " X"), false);
            Check(outcome.Ok, "apply at cell end after field: " + outcome.Message);
            Check(table.Cell(1, 1).Range.Text.Contains(" X"), "text inserted at cell end, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));
            int xPos = -1;
            for (int p = doc.Content.Start; p < doc.Content.End && xPos < 0; p++)
            {
                try { if (doc.Range(p, p + 1).Text == "X") xPos = p; } catch { }
            }
            Check(xPos > doc.Fields[1].Result.End, "insert stays after the field, x=" + xPos + " fieldEnd=" + doc.Fields[1].Result.End);
            Check(doc.Fields[1].Result.Text == "1", "field result untouched, got: " + doc.Fields[1].Result.Text);
            doc.Fields.Update();
            Check(table.Cell(1, 1).Range.Text.Contains(" X"), "insert survives a field update, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));

            // content-control tags take Word positions but no text characters
            doc.Content.Text = "قبل\rبعد\r";
            doc.ContentControls.Add(Word.WdContentControlType.wdContentControlRichText, doc.Paragraphs[1].Range);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("بعد", "پس"), false);
            Check(outcome.Ok, "apply after content control: " + outcome.Message);
            Check(doc.Content.Text.Contains("پس"), "text after content control corrected, got: " + doc.Content.Text.Replace("\r", "|"));
            Check(doc.ContentControls.Count == 1, "content control kept, count=" + doc.ContentControls.Count);

            // field codes take Word positions but no text characters: offsets
            // after a field must still land on the right text
            doc.Content.Text = "قبل\r";
            Word.Range fieldAt = doc.Range(doc.Content.End - 1, doc.Content.End - 1);
            doc.Fields.Add(fieldAt, -1, "PAGE", true);
            doc.Content.InsertAfter("بعد\r");
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("قبل", "پیش").Replace("بعد", "پس"), false);
            Check(outcome.Ok, "apply around field: " + outcome.Message);
            Check(doc.Content.Text.Contains("پیش") && doc.Content.Text.Contains("پس"), "text around field corrected, got: " + doc.Content.Text.Replace("\r", "|"));
            Check(doc.Fields.Count == 1, "field kept, count=" + doc.Fields.Count);

            // a field with no result (XE) still maps, and is not edited
            doc.Content.Text = "قبل\rبعد\r";
            fieldAt = doc.Range(doc.Paragraphs[1].Range.End - 1, doc.Paragraphs[1].Range.End - 1);
            doc.Fields.Add(fieldAt, -1, "XE \"x\"", true);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("بعد", "پس"), false);
            Check(outcome.Ok, "apply after resultless field: " + outcome.Message);
            Check(doc.Content.Text.Contains("پس"), "text after resultless field corrected");
            Check(doc.Fields.Count == 1, "resultless field kept, count=" + doc.Fields.Count);

            // the same through a selection that starts on the field
            app.Selection.SetRange(doc.Content.Start + "پیش\r".Length, doc.Content.End);
            Snapshot fieldSel = WordDocument.ReadSelection(app, out error);
            Check(fieldSel != null, "read selection with field: " + (error ?? ""));
            outcome = WordDocument.Apply(app, fieldSel, fieldSel.PaneText.Replace("پس", "دیگر"), false);
            Check(outcome.Ok, "apply selection after field: " + outcome.Message);
            Check(doc.Content.Text.Contains("دیگر"), "selection text after field corrected, got: " + doc.Content.Text.Replace("\r", "|"));
            Check(doc.Fields.Count == 1, "field kept after selection apply, count=" + doc.Fields.Count);

            // a broken field result shares a diff token with the preceding word
            doc.Content.Text = "AB CD\r";
            doc.Fields.Add(doc.Range(2, 2), -1, "REF bm", true);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("AB", "AX"), false);
            Check(outcome.Ok, "apply next to a word-sharing field result: " + outcome.Message);
            Check(doc.Content.Text.Contains("AXError!"), "text before broken field corrected, got: " + doc.Content.Text.Replace("\r", "|"));
            Check(doc.Fields.Count == 1, "broken field kept, count=" + doc.Fields.Count);

            // a field nested in another field's code hides both results
            doc.Content.Text = "ABCDEF\r";
            doc.Fields.Add(doc.Range(2, 2), -1, "IF 1 = 1 \"yes\" \"no\"", true);
            int codePos = doc.Fields[1].Code.Start + 1;
            doc.Fields.Add(doc.Range(codePos, codePos), -1, "PAGE", true);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("B", "X"), false);
            Check(outcome.Ok, "apply around a nested field: " + outcome.Message);
            Check(doc.Content.Text.Contains("AXCDEF"), "text around nested field corrected, got: " + doc.Content.Text.Replace("\r", "|"));
            Check(doc.Fields.Count == 2, "nested fields kept, count=" + doc.Fields.Count);

            // a hunk crossing a field result keeps the result intact: extra text
            // goes after it, never inside it
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "ABC";
            doc.Content.InsertAfter("پایان\r");
            fieldPos = table.Cell(1, 1).Range.Start + 3;
            doc.Fields.Add(doc.Range(fieldPos, fieldPos), -1, "PAGE", true);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("ABC1", "ABC1X"), false);
            Check(outcome.Ok, "apply around a field result: " + outcome.Message);
            Check(doc.Fields[1].Result.Text == "1", "field result untouched, got: " + doc.Fields[1].Result.Text);
            Check(table.Cell(1, 1).Range.Text.Contains("ABC1X"), "text added after the field, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));

            // changing the result itself is refused
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "ABC";
            doc.Content.InsertAfter("پایان\r");
            fieldPos = table.Cell(1, 1).Range.Start + 3;
            doc.Fields.Add(doc.Range(fieldPos, fieldPos), -1, "PAGE", true);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("ABC1", "ABC2"), false);
            Check(!outcome.Ok, "editing a field result refused");
            Check(doc.Fields[1].Result.Text == "1", "field result kept after refusal, got: " + doc.Fields[1].Result.Text);

            // an inline picture is an anchor: changes around it apply, a hunk
            // over it is refused instead of deleting the picture
            doc.Content.Text = "AB CD\r";
            string png = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vajban-roundtrip.png");
            System.IO.File.WriteAllBytes(png, Convert.FromBase64String(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="));
            try
            {
                object missing = Type.Missing;
                object picAt = doc.Range(1, 1);
                doc.InlineShapes.AddPicture(png, ref missing, ref missing, ref picAt);
                snap = WordDocument.ReadDocument(app, out error);
                int anchorAt = AnchorIndex(snap.PaneText);
                Check(anchorAt >= 0, "picture placeholder pulled");
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("B", "X"), false);
                Check(outcome.Ok, "apply around a picture: " + outcome.Message);
                Check(doc.InlineShapes.Count == 1, "picture kept, count=" + doc.InlineShapes.Count);
                snap = WordDocument.ReadDocument(app, out error);
                anchorAt = AnchorIndex(snap.PaneText);
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Remove(anchorAt, 1), false);
                Check(!outcome.Ok, "deleting a picture anchor refused");
                Check(doc.InlineShapes.Count == 1, "picture still there after the refusal, count=" + doc.InlineShapes.Count);
            }
            finally { try { System.IO.File.Delete(png); } catch { } }

            // a floating shape/text box takes a Word position but no text
            // character: mapping must skip it and the shape must survive
            doc.Content.Text = "AB CD\r";
            object shapeAnchor = doc.Range(2, 2);
            doc.Shapes.AddShape(1, 100, 100, 40, 40, ref shapeAnchor);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("B", "X").Replace("C", "Y"), false);
            Check(outcome.Ok, "apply around a floating shape: " + outcome.Message);
            Check(doc.Shapes.Count == 1, "floating shape kept, count=" + doc.Shapes.Count);
            Check(doc.Content.Text.Contains("AX YD"), "text around floating shape corrected, got: " + doc.Content.Text.Replace("\r", "|"));

            doc.Content.Text = "AB CD\r";
            object boxAnchor = doc.Range(2, 2);
            doc.Shapes.AddTextbox((Microsoft.Office.Core.MsoTextOrientation)1, 100, 100, 60, 30, ref boxAnchor);
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("D", "Z"), false);
            Check(outcome.Ok, "apply around a text box: " + outcome.Message);
            Check(doc.Shapes.Count == 1, "text box kept, count=" + doc.Shapes.Count);
            Check(doc.Content.Text.Contains("AB CZ"), "text around text box corrected, got: " + doc.Content.Text.Replace("\r", "|"));

            // four floating shapes (the same +4 offset seen in a real report)
            doc.Content.Text = "متن ساده\r";
            for (int s = 0; s < 4; s++)
            {
                object anchorAt = doc.Range(1 + s, 1 + s);
                doc.Shapes.AddShape(1, 100 + s * 20, 100, 10, 10, ref anchorAt);
            }
            snap = WordDocument.ReadDocument(app, out error);
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("ساده", "تازه"), false);
            Check(outcome.Ok, "apply around several floating shapes: " + outcome.Message);
            Check(doc.Shapes.Count == 4, "floating shapes kept, count=" + doc.Shapes.Count);
            Check(doc.Content.Text.Contains("متن تازه"), "text with several floating shapes corrected, got: " + doc.Content.Text.Replace("\r", "|"));

            // a failed apply that made no edit must not undo the user's previous action
            doc.Content.Text = "الف ب\r";
            snap = WordDocument.ReadDocument(app, out error);
            object missingProtect = Type.Missing;
            doc.Protect(Word.WdProtectionType.wdAllowOnlyReading, ref missingProtect, ref missingProtect, ref missingProtect, ref missingProtect);
            try
            {
                outcome = WordDocument.Apply(app, snap, "الف پ\r", false);
                Check(!outcome.Ok, "apply on a protected document fails");
            }
            finally { doc.Unprotect(); }
            Check(doc.Content.Text.TrimEnd('\r') == "الف ب", "failed apply kept the document text, got: " + doc.Content.Text.Replace("\r", "|"));

            // a failed cell-end insertion must fail the apply loudly, not be
            // reported as a successful apply of zero edits
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "الف";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            string cellParagraph = snap.PaneText.Replace("الف\n\a", "الف\n\n\a");
            object missingCellProtect = Type.Missing;
            doc.Protect(Word.WdProtectionType.wdAllowOnlyReading, ref missingCellProtect, ref missingCellProtect, ref missingCellProtect, ref missingCellProtect);
            try
            {
                outcome = WordDocument.Apply(app, snap, cellParagraph, false);
                Check(!outcome.Ok, "cell-end insertion on a protected document fails the apply");
            }
            finally { doc.Unprotect(); }
            Check(table.Cell(1, 1).Range.Text.Contains("الف"), "cell text kept after the failed apply, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));

            // hunks that normalize away (here: deleting the paragraph mark before
            // a cell mark) are a no-op: Ok, but no change, so the caller keeps
            // its snapshot instead of treating it as an applied edit
            doc.Content.Text = "متن\r";
            table = doc.Tables.Add(doc.Content, 1, 1);
            table.Cell(1, 1).Range.Text = "الف";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            string mergedCell = snap.PaneText.Replace("الف\n\a", "الف\a");
            outcome = WordDocument.Apply(app, snap, mergedCell, false);
            Check(outcome.Ok, "cell-mark merge reports a no-op: " + outcome.Message);
            Check(!outcome.Changed, "no-op reports no change");
            Check(table.Cell(1, 1).Range.Text.Contains("الف"), "cell text kept after the no-op, got: " + table.Cell(1, 1).Range.Text.Replace("\a", "|"));

            // selecting a whole table (its text ends on a cell/row mark) and
            // applying a fix inside it must not be refused as a changed selection
            doc.Content.Text = "مقدمه\r";
            var tableForSel = doc.Content;
            tableForSel.Collapse(Word.WdCollapseDirection.wdCollapseEnd);
            table = doc.Tables.Add(tableForSel, 2, 2);
            table.Cell(1, 1).Range.Text = "يك الف";
            table.Cell(1, 2).Range.Text = "ب ب";
            table.Cell(2, 1).Range.Text = "دو";
            table.Cell(2, 2).Range.Text = "سه";
            doc.Content.InsertAfter("پایان\r");
            app.Selection.SetRange(table.Range.Start, table.Range.End);
            snap = WordDocument.ReadSelection(app, out error);
            Check(snap != null, "select whole table: " + (error ?? ""));
            if (snap != null)
            {
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("يك", "یک"), false);
                Check(outcome.Ok, "apply to a selection of a whole table: " + outcome.Message);
                Check(table.Cell(1, 1).Range.Text.Contains("یک"), "whole-table selection fixed the cell");
            }

            // a field/content control immediately before a cell mark must not
            // break offset mapping for surrounding table and document edits
            doc.Content.Text = "مقدمه\r";
            var ctlTableRange = doc.Content;
            ctlTableRange.Collapse(Word.WdCollapseDirection.wdCollapseEnd);
            table = doc.Tables.Add(ctlTableRange, 1, 1);
            table.Cell(1, 1).Range.Text = "ABC";
            doc.Fields.Add(doc.Range(table.Cell(1, 1).Range.End - 1, table.Cell(1, 1).Range.End - 1), -1, "PAGE", true);
            doc.Content.InsertAfter("پايان\r");
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null, "read table ending with a field: " + (error ?? ""));
            if (snap != null)
            {
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("ABC", "ABD").Replace("پايان", "پایان"), false);
                Check(outcome.Ok, "apply around a field before a cell mark: " + outcome.Message);
                Check(table.Cell(1, 1).Range.Text.Contains("ABD"), "cell around field corrected");
                Check(doc.Content.Text.Contains("پایان"), "text after table corrected");
            }

            // merged cell: inserting a paragraph at its end keeps the merge
            doc.Content.Text = "مقدمه\r";
            var mergedTableRange = doc.Content;
            mergedTableRange.Collapse(Word.WdCollapseDirection.wdCollapseEnd);
            table = doc.Tables.Add(mergedTableRange, 1, 2);
            table.Cell(1, 1).Range.Text = "يك الف";
            table.Cell(1, 1).Merge(table.Cell(1, 2));
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null, "read merged cell: " + (error ?? ""));
            if (snap != null)
            {
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("يك الف\n\a", "يك الف\n\n\a"), false);
                Check(outcome.Ok, "insert paragraph at merged cell end: " + outcome.Message);
                Check(table.Cell(1, 1).Range.Text.Contains("يك الف"), "merged cell text kept");
            }

            // nested table: a cell-end insertion inside the inner table lands
            // in the innermost cell, not between the inner and outer tables
            doc.Content.Text = "مقدمه\r";
            var outerRange = doc.Content;
            outerRange.Collapse(Word.WdCollapseDirection.wdCollapseEnd);
            table = doc.Tables.Add(outerRange, 1, 1);
            table.Cell(1, 1).Range.Text = "بیرون\r";
            Word.Table inner = table.Cell(1, 1).Range.Tables.Add(table.Cell(1, 1).Range, 1, 1);
            inner.Cell(1, 1).Range.Text = "دو";
            doc.Content.InsertAfter("پایان\r");
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null, "read nested table: " + (error ?? ""));
            if (snap != null)
            {
                outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("دو\n\a", "دو\n\n\a"), false);
                Check(outcome.Ok, "insert at nested cell end: " + outcome.Message);
                Check(inner.Cell(1, 1).Range.Text.Contains("دو"), "nested cell text kept");
            }

            // a header with text is reported as not pulled
            doc.Content.Text = "متن سند\r";
            doc.Sections[1].Headers[Word.WdHeaderFooterIndex.wdHeaderFooterPrimary].Range.Text = "سرصفحه\r";
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null && snap.HasExcludedStories, "header detected as excluded story");

            // an RTL bracket pair (Word stores it as ]متن[ in logical order) must
            // survive a pull and a write-back byte for byte
            string bracketed = "او همچنین ]در نامه‌ای به سال 1954[ گفته بود\r";
            doc.Content.Text = bracketed;
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null && snap.PaneText == bracketed.TrimEnd('\r'), "reversed bracket pair pulled unchanged, got: " + (snap == null ? "null" : snap.PaneText));
            outcome = WordDocument.Apply(app, snap, snap.PaneText.Replace("1954", "۱۹۵۴"), false);
            Check(outcome.Ok, "apply around a reversed bracket pair: " + outcome.Message);
            Check(doc.Content.Text.TrimEnd('\r') == "او همچنین ]در نامه‌ای به سال ۱۹۵۴[ گفته بود", "reversed bracket pair kept on apply, got: " + doc.Content.Text.Replace("\r", "|"));
        }
        catch (Exception ex)
        {
            fails++;
            Console.WriteLine("EXCEPTION: " + ex);
        }
        finally
        {
            try { if (doc != null) doc.Close(0); } catch { }
            try { app.Quit(); } catch { }
        }
        Finish();
    }
}
