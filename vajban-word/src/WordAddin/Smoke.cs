using System;
using System.Windows.Forms;

namespace Vajban.WordAddin
{
    /// <summary>End-to-end self test: VAJBAN_SMOKE=1 makes Word open the pane and run a full round trip, logging the result.</summary>
    static class Smoke
    {
        static Timer _timer;
        static int _stage;
        static int _wait;

        public static void Schedule(Connect c)
        {
            _timer = new Timer();
            _timer.Interval = 1000;
            _timer.Tick += (sender, e) =>
            {
                try { Step(c); }
                catch (Exception ex)
                {
                    Log.Info("smoke failed: " + ex);
                    _timer.Stop();
                }
            };
            _timer.Start();
        }

        static void Step(Connect c)
        {
            _stage++;
            Log.Info("smoke stage " + _stage);
            if (_stage == 1)
            {
                if (c.App.Documents.Count == 0) c.App.Documents.Add();
                c.App.ActiveDocument.Content.Text = "سلام دنيا، اين يك آزمون است.\r";
                c.ShowPane();
                Log.Info("smoke: pane=" + (c.ActiveControl() != null));
            }
            else if (_stage == 2)
            {
                TaskPaneControl pane = c.ActiveControl();
                if (pane == null || !pane.IsReady)
                {
                    _stage--; // wait for the bridge to be ready instead of guessing
                    Log.Info("smoke: waiting for pane");
                    return;
                }
                c.GetText("document");
            }
            else if (_stage == 3)
            {
                if (_wait++ < 2) { _stage--; return; } // let the pane ingest the text
                c.RequestApplyFromPane();
            }
            else
            {
                _timer.Stop();
                Log.Info("smoke: done");
            }
        }
    }
}
