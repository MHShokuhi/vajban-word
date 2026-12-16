using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Extensibility;
using Microsoft.Office.Core;
using Word = Microsoft.Office.Interop.Word;

namespace Vajban.WordAddin
{
    [ComVisible(true)]
    [Guid(AddinGuid)]
    [ProgId("Vajban.WordAddin")]
    [ClassInterface(ClassInterfaceType.AutoDual)]
    public class Connect : IDTExtensibility2, IRibbonExtensibility, ICustomTaskPaneConsumer
    {
        public const string AddinGuid = "7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31";

        public static Connect Current;

        internal Word.Application App;
        internal Settings Settings;
        internal ICTPFactory CtpFactory;
        internal IRibbonUI Ribbon;

        readonly Dictionary<int, CustomTaskPane> _panes = new Dictionary<int, CustomTaskPane>();
        readonly Dictionary<int, TaskPaneControl> _controls = new Dictionary<int, TaskPaneControl>();
        readonly Dictionary<string, Snapshot> _snapshots = new Dictionary<string, Snapshot>();
        readonly List<string> _snapshotOrder = new List<string>();
        readonly HashSet<TaskPaneControl> _checkingRelease = new HashSet<TaskPaneControl>();
        readonly object _gate = new object();

        public static string PluginVersion
        {
            get { return typeof(Connect).Assembly.GetName().Version.ToString(3); }
        }

        // ---- IDTExtensibility2 -------------------------------------------------

        public void OnConnection(object application, ext_ConnectMode connectMode, object addInInst, ref Array custom)
        {
            try
            {
                Current = this;
                App = (Word.Application)application;
                Settings = Settings.Load();
                Log.Info("connected: mode=" + connectMode + " version=" + PluginVersion + " enabled=" + Settings.Enabled);
                if (Environment.GetEnvironmentVariable("VAJBAN_SMOKE") == "1") Smoke.Schedule(this);
            }
            catch (Exception ex)
            {
                Log.Info("OnConnection failed: " + ex);
            }
        }

        public void OnDisconnection(ext_DisconnectMode removeMode, ref Array custom)
        {
            try
            {
                RememberPaneWidth();
                foreach (CustomTaskPane pane in _panes.Values)
                {
                    try { pane.Visible = false; } catch { }
                }
                _panes.Clear();
                _controls.Clear();
                lock (_gate)
                {
                    _snapshots.Clear();
                    _snapshotOrder.Clear();
                    _checkingRelease.Clear();
                }
            }
            catch { }
            Log.Info("disconnected: " + removeMode);
            if (Current == this) Current = null;
        }

        public void OnAddInsUpdate(ref Array custom) { }

        public void OnStartupComplete(ref Array custom) { }

        public void OnBeginShutdown(ref Array custom) { }

        // ---- IRibbonExtensibility ---------------------------------------------

        public string GetCustomUI(string RibbonID)
        {
            try
            {
                string xml = RibbonXml.Value;
                Log.Info("ribbon requested: " + RibbonID + " xml=" + (xml == null ? 0 : xml.Length) + " chars");
                return xml;
            }
            catch (Exception ex) { Log.Info("ribbon xml failed: " + ex); return null; }
        }

        // ---- ICustomTaskPaneConsumer ------------------------------------------

        public void CTPFactoryAvailable(ICTPFactory CTPFactoryInst)
        {
            CtpFactory = CTPFactoryInst;
            Log.Info("CTP factory available");
        }

        // ---- ribbon callbacks --------------------------------------------------

        public void OnRibbonLoad(IRibbonUI ribbon)
        {
            Ribbon = ribbon;
            Log.Info("ribbon loaded");
        }

        public bool GetTogglePressed(IRibbonControl control)
        {
            return Settings == null || Settings.Enabled;
        }

        public bool GetControlEnabled(IRibbonControl control)
        {
            if (control != null && (control.Id == "ToggleEnabled" || control.Id == "About")) return true;
            return Settings != null && Settings.Enabled;
        }

        public void OnAction(IRibbonControl control)
        {
            if (control == null) return;
            switch (control.Id)
            {
                case "ToggleEnabled": SetEnabled(Settings == null || !Settings.Enabled); break;
                case "ShowPane": ShowPane(); break;
                case "CheckSelection": GetText("selection"); break;
                case "CheckDocument": GetText("document"); break;
                case "ApplyToWord": RequestApplyFromPane(); break;
                case "CheckRelease": CheckRelease(null); break;
                case "Help": ShowHelp(); break;
                case "About": About(); break;
            }
        }

        void InvalidateRibbon()
        {
            try { if (Ribbon != null) Ribbon.Invalidate(); } catch { }
        }

        // ---- settings ----------------------------------------------------------

        public void SetEnabled(bool enabled)
        {
            if (Settings == null) return;
            Settings.Enabled = enabled;
            Settings.Save();
            if (enabled) ShowPane();
            else HidePanes();
            InvalidateRibbon();
            foreach (TaskPaneControl c in ControlsCopy()) c.SendState();
        }

        public void SetTracked(bool tracked)
        {
            if (!EnsureEnabled()) return;
            Settings.TrackedChanges = tracked;
            Settings.Save();
            foreach (TaskPaneControl c in ControlsCopy()) c.SendState();
        }

        // ---- task pane ---------------------------------------------------------

        public void ShowPane()
        {
            if (Settings == null || !Settings.Enabled) return;
            try
            {
                if (App == null) { Info("اول یک سند ورد باز کنید."); return; }
                Word.Window window = App.ActiveWindow;
                if (window == null) { Info("اول یک سند ورد باز کنید."); return; }
                int hwnd = window.Hwnd;
                // a closed Word window can leave its hwnd entries behind (the pane
                // dispose only runs when WindowHwnd was set); drop them so a
                // reused hwnd cannot find a dead pane
                PruneClosedWindows();
                CustomTaskPane pane;
                lock (_gate) _panes.TryGetValue(hwnd, out pane);
                if (pane != null)
                {
                    // hwnd may have been reused by a new window: poke the stored
                    // pane once and drop it when it no longer answers
                    try { pane.Visible = true; }
                    catch
                    {
                        lock (_gate) { _panes.Remove(hwnd); _controls.Remove(hwnd); }
                        pane = null;
                    }
                }
                if (pane == null)
                {
                    if (CtpFactory == null) { Info("ساخت پنل در این نسخهٔ ورد ممکن نشد."); return; }
                    pane = CtpFactory.CreateCTP("Vajban.TaskPaneControl", "واج‌بان", window);
                    pane.DockPosition = MsoCTPDockPosition.msoCTPDockPositionRight;
                    try { pane.Width = Settings.PaneWidth; } catch { }
                    lock (_gate) _panes[hwnd] = pane;
                }
                // ContentControl can be unavailable right after CreateCTP: retry
                // the lookup on every show instead of caching the failure forever
                if (ControlFor(hwnd) == null)
                {
                    TaskPaneControl control = null;
                    try { control = pane.ContentControl as TaskPaneControl; } catch { }
                    if (control == null)
                    {
                        // only take the last-created control if it belongs to this window.
                        TaskPaneControl last = TaskPaneControl.Current;
                        if (last != null && (last.WindowHwnd == 0 || last.WindowHwnd == hwnd)) control = last;
                    }
                    if (control != null)
                    {
                        control.WindowHwnd = hwnd;
                        lock (_gate) _controls[hwnd] = control;
                    }
                    else Log.Info("pane control not found for hwnd " + hwnd + " (will retry)");
                }
                pane.Visible = true;
                TaskPaneControl c = ControlFor(hwnd);
                if (c != null) c.SendState();
            }
            catch (Exception ex)
            {
                Log.Info("ShowPane failed: " + ex);
                Info("باز کردن پنل ممکن نشد: " + ex.Message);
            }
        }

        void HidePanes()
        {
            RememberPaneWidth();
            foreach (CustomTaskPane pane in PanesCopy())
            {
                try { pane.Visible = false; } catch { }
            }
        }

        void RememberPaneWidth()
        {
            if (Settings == null) return;
            try
            {
                foreach (CustomTaskPane pane in PanesCopy())
                {
                    if (pane.Width >= 240)
                    {
                        Settings.PaneWidth = pane.Width;
                        Settings.Save();
                        break;
                    }
                }
            }
            catch { }
        }

        internal void ForgetControl(int hwnd)
        {
            lock (_gate)
            {
                _controls.Remove(hwnd);
                _panes.Remove(hwnd);
            }
        }

        TaskPaneControl ControlFor(int hwnd)
        {
            lock (_gate)
            {
                TaskPaneControl c;
                _controls.TryGetValue(hwnd, out c);
                return c;
            }
        }

        // window-close cleanup: there is no WindowBeforeClose event in the Word
        // PIAs used here, so stale hwnd entries are pruned on the next use
        void PruneClosedWindows()
        {
            try
            {
                var open = new HashSet<int>();
                foreach (Word.Window w in App.Windows)
                {
                    try { open.Add(w.Hwnd); } catch { }
                }
                lock (_gate)
                {
                    foreach (int h in new List<int>(_panes.Keys))
                    {
                        if (!open.Contains(h)) { _panes.Remove(h); _controls.Remove(h); }
                    }
                }
            }
            catch (Exception ex) { Log.Info("window prune failed: " + ex.Message); }
        }

        internal TaskPaneControl ActiveControl()
        {
            try
            {
                if (App != null && App.ActiveWindow != null) return ControlFor(App.ActiveWindow.Hwnd);
            }
            catch { }
            return null;
        }

        List<TaskPaneControl> ControlsCopy()
        {
            lock (_gate) return new List<TaskPaneControl>(_controls.Values);
        }

        List<CustomTaskPane> PanesCopy()
        {
            lock (_gate) return new List<CustomTaskPane>(_panes.Values);
        }

        // ---- moving text between Word and the pane -----------------------------

        public void GetText(string mode)
        {
            if (!EnsureEnabled()) return;
            ShowPane();
            TaskPaneControl origin = ActiveControl();
            if (origin == null) { Info("پنل واج‌بان آماده نیست؛ دوباره تلاش کنید."); return; }

            string error = null;
            Snapshot snap = null;
            try
            {
                snap = mode == "document"
                    ? WordDocument.ReadDocument(App, out error)
                    : WordDocument.ReadSelection(App, out error);
            }
            catch (Exception ex)
            {
                Log.Info("read text failed: " + ex);
                Info("خواندن متن از ورد ممکن نشد: " + ex.Message);
                return;
            }
            if (snap == null) { Info(error); return; }
            Remember(snap);
            // before word-text: the pane may still ask to discard unsaved edits,
            // and a "pull cancelled" status must win over this warning
            if (snap.HasExcludedStories)
                origin.SendStatus("توجه: سرصفحه، پاصفحه یا پانوشتِ سند در متن خوانده‌شده نیست و بررسی نمی‌شود.", "warn");
            origin.SendWordText(snap);
        }

        public void ApplyText(TaskPaneControl origin, string id, string mode, string text)
        {
            if (origin == null) origin = ActiveControl();
            // every apply-text request gets exactly one terminal "applied"
            // reply, even when the add-in cannot apply: the pane waits for it
            if (Settings == null)
            {
                SendApplied(origin, false, "افزونه هنوز آماده نشده است؛ دوباره تلاش کنید.");
                return;
            }
            if (!Settings.Enabled)
            {
                SendApplied(origin, false, "افزونه غیرفعال است؛ از دکمهٔ «فعال» در نوار واج‌بان در ورد روشنش کنید.");
                return;
            }
            Snapshot snap = null;
            lock (_gate)
            {
                if (id != null) _snapshots.TryGetValue(id, out snap);
            }

            if (snap == null)
            {
                SendApplied(origin, false, "متن مبنا پیدا نشد؛ دوباره از ورد بگیرید.");
                return;
            }
            if (mode != snap.Mode)
            {
                SendApplied(origin, false, "نوع متن تغییر کرده است؛ دوباره از ورد بگیرید.");
                return;
            }
            ApplyOutcome outcome = null;
            try
            {
                outcome = WordDocument.Apply(App, snap, text ?? "", Settings.TrackedChanges);
            }
            catch (Exception ex)
            {
                Log.Info("apply text failed: " + ex);
                SendApplied(origin, false, "اعمال در ورد به خطا خورد: " + ex.Message);
                return;
            }
            // keep the snapshot on failure and on a no-op: the user can fix the
            // problem (or keep editing) and retry with the same pull
            if (outcome.Ok && outcome.Changed && id != null) ForgetSnapshot(id);
            SendApplied(origin, outcome.Ok, outcome.Message, outcome.Ok && !outcome.Changed);
        }

        public void RequestApplyFromPane()
        {
            if (!EnsureEnabled()) return;
            ShowPane();
            TaskPaneControl origin = ActiveControl();
            if (origin == null) { Info("پنل واج‌بان آماده نیست؛ دوباره تلاش کنید."); return; }
            origin.Send(Json.Msg("request-apply"));
        }

        void SendApplied(TaskPaneControl origin, bool ok, string message)
        {
            SendApplied(origin, ok, message, false);
        }

        void SendApplied(TaskPaneControl origin, bool ok, string message, bool noop)
        {
            if (origin != null) origin.SendApplied(ok, message, noop);
            else Info(message);
        }

        void Remember(Snapshot snap)
        {
            lock (_gate)
            {
                if (!_snapshots.ContainsKey(snap.Id)) _snapshotOrder.Add(snap.Id);
                _snapshots[snap.Id] = snap;
                // evict the oldest snapshot, not whatever key the dictionary happens to enumerate first
                while (_snapshotOrder.Count > 8)
                {
                    string oldest = _snapshotOrder[0];
                    _snapshotOrder.RemoveAt(0);
                    _snapshots.Remove(oldest);
                }
            }
        }

        void ForgetSnapshot(string id)
        {
            lock (_gate)
            {
                _snapshots.Remove(id);
                _snapshotOrder.Remove(id);
            }
        }

        // the pane refused a pulled text (unsaved pane edits): drop the snapshot
        // GetText stored for it, so a cancelled pull cannot evict a live one
        internal void WordTextCancelled(string id)
        {
            if (id == null) return;
            ForgetSnapshot(id);
            Log.Info("pull cancelled in the pane: snapshot forgotten");
        }

        // ---- release check -----------------------------------------------------

        public void CheckRelease(TaskPaneControl origin)
        {
            if (!EnsureEnabled()) return;
            ShowPane();
            if (origin == null) origin = ActiveControl();
            // the "checking" state is per pane: a check in one window must not
            // leave another pane waiting for a result that will never arrive
            if (origin != null)
            {
                lock (_gate)
                {
                    if (_checkingRelease.Contains(origin))
                    {
                        origin.SendReleaseStatus("", "بررسی نسخهٔ تازه در جریان است…");
                        return;
                    }
                    _checkingRelease.Add(origin);
                }
            }
            TaskPaneControl target = origin;
            Action<string, string> report = (kind, message) =>
            {
                if (target != null) target.SendReleaseStatus(kind, message);
                else Log.Info("release check: " + kind + " " + message);
            };
            report("", "در حال بررسی نسخهٔ تازه…");
            try
            {
                System.Threading.Tasks.Task.Run(() =>
                {
                    try
                    {
                        ReleaseInfo release = ReleaseChecker.Latest();
                        if (release == null)
                        {
                            report("ok", "هنوز نسخه‌ای در GitHub منتشر نشده است.");
                        }
                        else if (ReleaseChecker.IsNewer(release.Version, PluginVersion))
                        {
                            if (target != null) target.SendRelease(release);
                            else report("ok", "نسخهٔ " + release.Version + " موجود است: " + release.Url);
                        }
                        else
                        {
                            report("ok", "واج‌بان به‌روز است (نسخهٔ " + PluginVersion + ").");
                        }
                    }
                    catch (WebException wex)
                    {
                        var resp = wex.Response as HttpWebResponse;
                        int code = resp != null ? (int)resp.StatusCode : 0;
                        report("err", code == 403
                            ? "GitHub موقتاً درخواست را رد کرد (محدودیت نرخ). کمی بعد دوباره تلاش کنید."
                            : "اتصال به GitHub برای بررسی نسخهٔ تازه ممکن نشد. اتصال شبکه را بررسی کنید.");
                    }
                    catch (Exception ex)
                    {
                        report("err", "بررسی نسخهٔ تازه ممکن نشد: " + ex.Message);
                    }
                    finally
                    {
                        if (target != null)
                        {
                            lock (_gate) _checkingRelease.Remove(target);
                        }
                    }
                });
            }
            catch (Exception ex)
            {
                // the background check never started: clear the per-pane marker
                // so a later check is not answered with "still checking"
                if (target != null) lock (_gate) _checkingRelease.Remove(target);
                report("err", "بررسی نسخهٔ تازه ممکن نشد: " + ex.Message);
            }
        }

        public void OpenUrl(string url)
        {
            Uri uri;
            string releasePath = "/" + ReleaseChecker.Owner + "/" + ReleaseChecker.Repo;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri) ||
                uri.Scheme != Uri.UriSchemeHttps ||
                !uri.Host.Equals("github.com", StringComparison.OrdinalIgnoreCase) ||
                !(uri.AbsolutePath.Equals(releasePath, StringComparison.OrdinalIgnoreCase) ||
                  uri.AbsolutePath.StartsWith(releasePath + "/", StringComparison.OrdinalIgnoreCase)))
            {
                Info("نشانی صفحهٔ انتشار معتبر نیست.");
                return;
            }
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
            catch (Exception ex) { Info("باز کردن صفحهٔ انتشار ممکن نشد: " + ex.Message); }
        }

        // ---- misc --------------------------------------------------------------

        public void ShowHelp()
        {
            try
            {
                using (var form = new Form())
                {
                    form.Text = "راهنمای واج‌بان";
                    form.RightToLeft = RightToLeft.Yes;
                    form.RightToLeftLayout = true;
                    form.FormBorderStyle = FormBorderStyle.FixedDialog;
                    form.MaximizeBox = false;
                    form.MinimizeBox = false;
                    form.StartPosition = FormStartPosition.CenterScreen;
                    form.ClientSize = new Size(470, 330);
                    form.Font = new Font("Tahoma", 9.5f);

                    var text = new Label();
                    text.Dock = DockStyle.Fill;
                    text.Padding = new Padding(16);
                    text.Text =
                        "افزونهٔ واج‌بان در ورد\n\n" +
                        "• «فعال»: روشن یا خاموش کردن افزونه.\n" +
                        "• «بررسی انتخاب» / «بررسی سند»: آوردن متن به پنل.\n" +
                        "• «اعمال در ورد»: نوشتن اصلاح‌های پنل در سند؛ فقط بخش‌های تغییرکرده جایگزین می‌شوند و قالب‌بندی می‌ماند.\n" +
                        "• Alt+↓ و Alt+↑ (وقتی پنل فعال است): ایراد بعدی و قبلی.\n" +
                        "• ⚙ در پنل: ثبت به‌صورت تغییرات ردیابی، بررسی نسخهٔ تازه.\n" +
                        "• Ctrl+Z در ورد: برگشت کل یک اعمال.\n" +
                        "• اگر سند پس از گرفتن متن تغییر کند، اعمال انجام نمی‌شود؛ دوباره از ورد بگیرید.\n\n" +
                        "به‌روزرسانی فقط دستی است: دکمهٔ «بررسی نسخهٔ تازه» صفحهٔ انتشار را نشان می‌دهد.";
                    form.Controls.Add(text);

                    var close = new Button();
                    close.Text = "بستن";
                    close.Dock = DockStyle.Bottom;
                    close.Height = 36;
                    close.Click += (s, e) => form.Close();
                    form.Controls.Add(close);
                    form.CancelButton = close;
                    form.ShowDialog();
                }
            }
            catch (Exception ex)
            {
                Log.Info("help failed: " + ex);
            }
        }

        public void About()
        {
            string text = "واج‌بان برای ورد\n"
                + "نسخهٔ افزونه: " + PluginVersion + "\n"
                + "موتور واج‌بان: " + InstalledVersion.CommitShort + "\n\n"
                + "ابزاری برای بررسی و اصلاح خودکار متن فارسی، بر پایهٔ دستور خط فارسی فرهنگستان زبان و ادب فارسی.\n"
                + "افزونهٔ ورد: github.com/MHShokuhi/vajban-word (MIT)\n"
                + "موتور واج‌بان: github.com/NavidBerahmand/vajban (PolyForm Noncommercial 1.0.0)";
            MessageBox.Show(text, "دربارهٔ واج‌بان", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        public void Info(string text)
        {
            Log.Info("info: " + text);
            TaskPaneControl c = ActiveControl();
            if (c != null) c.SendStatus(text, "warn");
            else
            {
                try { if (App != null) App.StatusBar = text; } catch { }
            }
        }

        bool EnsureEnabled()
        {
            if (Settings != null && Settings.Enabled) return true;
            Info("افزونه غیرفعال است؛ از دکمهٔ «فعال» در نوار واج‌بان در ورد روشنش کنید.");
            return false;
        }
    }

    static class RibbonXml
    {
        static string _value;

        public static string Value
        {
            get
            {
                if (_value == null)
                {
                    using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Vajban.WordAddin.Ribbon.xml"))
                    {
                        if (s == null) { _value = ""; return _value; }
                        using (var r = new StreamReader(s)) _value = r.ReadToEnd();
                    }
                }
                return _value;
            }
        }
    }
}
