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
