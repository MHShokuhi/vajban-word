using System;
using System.Windows.Forms;
using Word = Microsoft.Office.Interop.Word;

namespace Vajban.WordAddin
{
    /// <summary>
    /// End-to-end self test (VAJBAN_SMOKE=1): opens the pane on a new temporary
    /// document, pulls the text into the pane, edits it there, applies it back
    /// and asserts the document changed - then closes the document without
    /// saving. The document the user has open is never touched, and a timeout
    /// stops a stuck stage instead of hanging Word.
    /// </summary>
    static class Smoke
    {
        const int TimeoutSeconds = 60;
        const string OriginalText = "سلام دنيا، اين يك آزمون است.";
        const string CorrectedText = "سلام دنیا، این یک آزمون است.";

        static Timer _timer;
        static DateTime _started;
        static int _stage;
        static int _applyTicks;
        static Word.Document _doc;
        static bool _done;

        public static void Schedule(Connect c)
        {
            if (_timer != null) return;
            _started = DateTime.Now;
            _timer = new Timer();
            _timer.Interval = 1000;
            _timer.Tick += (sender, e) =>
            {
                try { Step(c); }
                catch (Exception ex) { Fail("exception: " + ex); }
            };
            _timer.Start();
        }

        static void Step(Connect c)
        {
            if (_done) return;
            if ((DateTime.Now - _started).TotalSeconds > TimeoutSeconds)
            {
                Fail("timed out after " + TimeoutSeconds + " seconds");
                return;
            }
            if (_stage == 0)
            {
                _stage = 1;
                Prepare(c);
            }
            else if (_stage == 1)
            {
                TaskPaneControl pane = c.ActiveControl();
                if (pane == null || !pane.IsReady) return; // the timeout bounds this wait
                Log.Info("smoke: pulling the document text into the pane");
                c.GetText("document");
                _stage = 2;
            }
            else if (_stage == 2)
            {
                if (DocumentText() == CorrectedText)
                {
                    Log.Info("smoke: PASS - the pane round trip changed the document text as expected");
                    Finish();
                    return;
                }
                TaskPaneControl pane = c.ActiveControl();
                if (pane == null) { Fail("the task pane disappeared"); return; }
                // Edit the pane text and let the bridge apply it. Retried every
                // tick until the document shows the change: the bridge ignores
                // the click while it has no snapshot yet.
                string script =
                    "var b=document.getElementById('text');" +
                    "var a=document.getElementById('vjb-apply');" +
                    "if(b&&a&&!a.disabled){b.textContent=" + Json.Serialize(CorrectedText) + ";a.click();}";
                // The script silently does nothing when the ids are missing (the
                // upstream editor or the bridge changed): fail clearly instead
                // of waiting for the timeout.
                _applyTicks++;
                if (_applyTicks > 10)
                {
                    Fail("the pane did not apply the edit: ids 'text'/'vjb-apply' are missing or the bridge never became ready");
                    return;
                }
                pane.ExecuteScript(script);
            }
        }

        static void Prepare(Connect c)
        {
            if (c.App == null) { Fail("Word is not available"); return; }
            _doc = c.App.Documents.Add();
            _doc.Content.Text = OriginalText + "\r";
            Log.Info("smoke: temporary document created");
            c.ShowPane();
            Log.Info("smoke: pane=" + (c.ActiveControl() != null));
        }

        static string DocumentText()
        {
            try
            {
                if (_doc == null) return "";
                return WordDocument.TrimEndMarks(_doc.Content.Text);
            }
            catch (Exception ex)
            {
                Log.Info("smoke: reading the temporary document failed: " + ex.Message);
                return "";
            }
        }

        static void Fail(string reason)
        {
            if (_done) return;
            Log.Info("smoke: FAIL - " + reason);
            Finish();
        }

        static void Finish()
        {
            _done = true;
            if (_timer != null)
            {
                _timer.Stop();
                _timer.Dispose();
                _timer = null;
            }
            try
            {
                // the cast picks _Document.Close over the DocumentEvents2 Close event
                if (_doc != null) ((Word._Document)_doc).Close(0); // wdDoNotSaveChanges
            }
            catch (Exception ex)
            {
                Log.Info("smoke: closing the temporary document failed: " + ex.Message);
            }
            finally
            {
                _doc = null;
            }
        }
    }
}
