using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Vajban.WordAddin
{
    /// <summary>
    /// The task pane content: the offline vajban page in a WebView2, plus the
    /// bridge that moves text between the page and the Word document.
    /// </summary>
    [ComVisible(true)]
    [Guid("9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92")]
    [ProgId("Vajban.TaskPaneControl")]
    [ClassInterface(ClassInterfaceType.AutoDispatch)]
    public class TaskPaneControl : UserControl
    {
        public static TaskPaneControl Current;

        public int WindowHwnd { get; set; }

        public bool IsReady { get { return _ready; } }

        readonly WebView2 _web;
        readonly Queue<string> _queue = new Queue<string>();
        bool _ready;
        bool _inLocalNavigation;      // a local navigation is loading: _ready is suspended
        bool _readyBeforeNavigation;  // and this is what it was, to restore on cancel

        public TaskPaneControl()
        {
            Current = this;
            Dock = DockStyle.Fill;
            BackColor = Color.White;
            _web = new WebView2();
            _web.Dock = DockStyle.Fill;
            Controls.Add(_web);
            Load += OnLoaded;
        }

        void OnLoaded(object sender, EventArgs e)
        {
            InitWebView();
        }

        async void InitWebView()
        {
            try
            {
                var props = new CoreWebView2CreationProperties();
                props.UserDataFolder = Paths.WebViewData;
                _web.CreationProperties = props;
                await _web.EnsureCoreWebView2Async(null);
                CoreWebView2 core = _web.CoreWebView2;
                if (core == null)
                {
                    Log.Info("webview: CoreWebView2 is null");
                    ShowFallback("موتور نمایش صفحه (WebView2) در دسترس نیست.");
                    return;
                }
                core.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("VAJBAN_DEV") == "1";
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.SetVirtualHostNameToFolderMapping("vajban.local", Paths.UiDir, CoreWebView2HostResourceAccessKind.Allow);
                core.WebMessageReceived += OnWebMessage;
                core.NavigationStarting += OnNavigationStarting;
                core.NewWindowRequested += OnNewWindowRequested;
                core.NavigationCompleted += OnNavigationCompleted;
                core.Navigate("https://" + WebOrigin.Host + "/index.html");
                Log.Info("webview: navigating to " + Paths.UiDir);
            }
            catch (Exception ex)
            {
                Log.Info("webview init failed: " + ex);
                ShowFallback("باز کردن رابط کاربری ممکن نشد: " + ex.Message);
            }
        }

        void ShowFallback(string message)
        {
            try
            {
                Controls.Clear();
                var label = new Label();
                label.Dock = DockStyle.Fill;
                label.TextAlign = ContentAlignment.MiddleCenter;
                label.RightToLeft = RightToLeft.Yes;
                label.Text = message;
                Controls.Add(label);
            }
            catch { }
        }

        void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            Log.Info("webview: navigation completed success=" + e.IsSuccess + " error=" + e.WebErrorStatus);
            if (e.IsSuccess)
            {
                _inLocalNavigation = false;
                _ready = true;
                Flush();
                SendState();
                return;
            }
            if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled)
            {
                // canceled by us (external link) or by the user (stop): the old page is still there
                if (_inLocalNavigation) { _ready = _readyBeforeNavigation; _inLocalNavigation = false; }
                return;
            }
            _inLocalNavigation = false;
            _ready = false;
            ShowFallback("باز کردن رابط کاربری ممکن نشد. پوشهٔ برنامه را بررسی کنید و پنل را دوباره باز کنید؛ جزئیات در پروندهٔ گزارش (vajban.log) است.");
        }

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            // a reload drops the page's message listener: queue sends until the
            // bridge posts "ready" again instead of posting into the void
            if (WebOrigin.IsLocal(e.Uri))
            {
                if (!_inLocalNavigation) { _readyBeforeNavigation = _ready; _inLocalNavigation = true; }
                _ready = false;
                return;
            }
            e.Cancel = true;
            Log.Info("webview: navigation blocked: " + e.Uri);
            OpenExternal(e.Uri);
        }

        void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (WebOrigin.IsLocal(e.Uri)) return;
            Log.Info("webview: new window blocked: " + e.Uri);
            OpenExternal(e.Uri);
        }

        static void OpenExternal(string url)
        {
            if (!WebOrigin.IsExternalWeb(url)) return;
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch (Exception ex) { Log.Info("could not open " + url + ": " + ex.Message); }
        }

        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!WebOrigin.IsLocal(e.Source))
            {
                Log.Info("web message ignored from " + (e.Source ?? ""));
                return;
            }
            Dictionary<string, object> msg;
            try { msg = Json.ParseObject(e.WebMessageAsJson); }
            catch (Exception ex) { Log.Info("web message parse failed: " + ex.Message); return; }

            string type = Json.Str(msg, "type");
            Connect c = Connect.Current;
            try
            {
                switch (type)
                {
                    case "ready":
                        _ready = true;
                        Flush();
                        SendState();
                        break;
                    case "get-text":
                        if (c != null) c.GetText(Json.Str(msg, "mode"));
                        break;
                    case "apply-text":
                        if (c != null) c.ApplyText(this, Json.Str(msg, "id"), Json.Str(msg, "mode"), Json.Str(msg, "text"));
                        break;
                    case "request-apply":
                        if (c != null) c.RequestApplyFromPane();
                        break;
                    case "set-enabled":
                        if (c != null) c.SetEnabled(Json.Bool(msg, "enabled", true));
                        break;
                    case "set-tracked":
                        if (c != null) c.SetTracked(Json.Bool(msg, "tracked", false));
                        break;
                    case "check-release":
                        if (c != null) c.CheckRelease(this);
                        break;
                    case "open-url":
                        if (c != null) c.OpenUrl(Json.Str(msg, "url"));
                        break;
                    case "debug":
                        Log.Info("bridge: " + Json.Str(msg, "event") + " len=" + Json.Str(msg, "length"));
                        break;
                }
            }
            catch (Exception ex)
            {
                Log.Info("handling web message '" + type + "' failed: " + ex);
            }
        }

        public void Send(Dictionary<string, object> msg)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action<Dictionary<string, object>>(Send), msg); } catch { }
                return;
            }
            string json = Json.Serialize(msg);
            if (!_ready || _web.CoreWebView2 == null)
            {
                if (_queue.Count < 100) _queue.Enqueue(json);
                return;
            }
            PostRaw(json);
        }

        void PostRaw(string json)
        {
            try { _web.CoreWebView2.PostWebMessageAsJson(json); }
            catch (Exception ex) { Log.Info("post to web failed: " + ex.Message); }
        }

        void Flush()
        {
            while (_queue.Count > 0) PostRaw(_queue.Dequeue());
        }

        public void SendState()
        {
            Connect c = Connect.Current;
            Dictionary<string, object> msg = Json.Msg("state");
            msg["enabled"] = c != null && c.Settings != null && c.Settings.Enabled;
            msg["tracked"] = c != null && c.Settings != null && c.Settings.TrackedChanges;
            msg["version"] = Connect.PluginVersion;
            msg["commit"] = InstalledVersion.CommitShort;
            Send(msg);
        }

        public void SendStatus(string text, string kind)
        {
            Dictionary<string, object> msg = Json.Msg("status");
            msg["text"] = text;
            msg["kind"] = kind;
            Send(msg);
        }

        public void SendWordText(Snapshot snap)
        {
            Dictionary<string, object> msg = Json.Msg("word-text");
            msg["id"] = snap.Id;
            msg["mode"] = snap.Mode;
            msg["text"] = snap.PaneText;
            Send(msg);
        }

        public void SendApplied(bool ok, string message)
        {
            Dictionary<string, object> msg = Json.Msg("applied");
            msg["ok"] = ok;
            msg["message"] = message;
            Send(msg);
        }

        public void SendReleaseStatus(string kind, string message)
        {
            Dictionary<string, object> msg = Json.Msg("release-status");
            msg["kind"] = kind;
            msg["message"] = message;
            Send(msg);
        }

        public void SendRelease(ReleaseInfo release)
        {
            Dictionary<string, object> msg = Json.Msg("release");
            msg["version"] = release.Version;
            msg["url"] = release.Url;
            msg["name"] = release.Name;
            Send(msg);
        }

        protected override void Dispose(bool disposing)
        {
            try
            {
                if (WindowHwnd != 0 && Connect.Current != null) Connect.Current.ForgetControl(WindowHwnd);
            }
            catch { }
            if (Current == this) Current = null;
            base.Dispose(disposing);
        }
    }
}
