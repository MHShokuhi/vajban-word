using System;
using Vajban.WordAddin;
using Word = Microsoft.Office.Interop.Word;

static class WordRoundTripTest
{
    static int fails;

    static void Check(bool cond, string what)
    {
        if (!cond) { fails++; Console.WriteLine("FAIL: " + what); }
        else Console.WriteLine("ok: " + what);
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

            // a header with text is reported as not pulled
            doc.Content.Text = "متن سند\r";
            doc.Sections[1].Headers[Word.WdHeaderFooterIndex.wdHeaderFooterPrimary].Range.Text = "سرصفحه\r";
            snap = WordDocument.ReadDocument(app, out error);
            Check(snap != null && snap.HasExcludedStories, "header detected as excluded story");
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
        Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILURES");
        Environment.ExitCode = fails == 0 ? 0 : 1;
    }
}
