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

        // Word caps a document at 32 MB of text: a longer pull/apply payload is
        // not a document and is rejected instead of exhausting memory.
        internal const int MaxTextLength = 32 * 1024 * 1024;

        readonly WebView2 _web;
        // one entry per queued message: the type is kept next to the JSON so an
        // overflowing queue can drop an informational message, never a critical one
        readonly Queue<KeyValuePair<string, string>> _queue = new Queue<KeyValuePair<string, string>>();
        const int MaxQueuedMessages = 100;
        // the message count alone allows 100 x 32 MB: cap the payload too
        const long MaxQueuedChars = 64L * 1024 * 1024;
        long _queuedChars;
        bool _applyingText;           // an apply-text runs now: a re-entrant one must not reach Word
        bool _ready;
        bool _webFailed;              // the WebView2 is unusable: the fallback label is shown
        bool _inLocalNavigation;      // a local navigation is loading: _ready is suspended
        bool _readyBeforeNavigation;  // and this is what it was, to restore on cancel
        string _statusAfterReload;    // shown in the pane once the reloaded bridge is ready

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
                // the await resumes after the pane may have been closed
                if (IsDisposed || _web.IsDisposed) return;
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
                // DenyCors: the page itself (same origin) is still served, but no
                // other origin may read these files.
                core.SetVirtualHostNameToFolderMapping("vajban.local", Paths.UiDir, CoreWebView2HostResourceAccessKind.DenyCors);
                // The pane is offline: every request that is not exactly
                // https://vajban.local is failed, nothing is allowlisted. All
                // source kinds (document, workers) are filtered.
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += OnWebResourceRequested;
                core.WebMessageReceived += OnWebMessage;
                core.NavigationStarting += OnNavigationStarting;
                core.FrameNavigationStarting += OnFrameNavigationStarting;
                core.NewWindowRequested += OnNewWindowRequested;
                core.NavigationCompleted += OnNavigationCompleted;
                core.ProcessFailed += OnProcessFailed;
                core.DownloadStarting += OnDownloadStarting;
                core.PermissionRequested += OnPermissionRequested;
                core.Navigate("https://" + WebOrigin.Host + "/index.html");
                Log.Info("webview: navigating to " + Paths.UiDir);
            }
            catch (Exception ex)
            {
                Log.Info("webview init failed: " + ex);
                if (IsDisposed || _web.IsDisposed) return;
                ShowFallback("باز کردن رابط کاربری ممکن نشد: " + ex.Message);
            }
        }

        void ShowFallback(string message)
        {
            _ready = false;
            if (_webFailed || IsDisposed || _web.IsDisposed) return;
            _webFailed = true;
            try
            {
                Controls.Remove(_web);
                // Disposing the WebView2 inside one of its own event callbacks can
                // deadlock: defer it to the next message loop iteration.
                if (IsHandleCreated) BeginInvoke(new Action(() => { try { _web.Dispose(); } catch { } }));
                else _web.Dispose();
            }
            catch
            {
                try { _web.Dispose(); } catch { }
            }
            try
            {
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
                // not ready yet: only the bridge's "ready" message means the page
                // can receive posts (about/privacy pages have no listener at all)
                _inLocalNavigation = false;
                return;
            }
            if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled)
            {
                // canceled by us (external link) or by the user (stop): the old page is still there
                if (_inLocalNavigation) { _ready = _readyBeforeNavigation; _inLocalNavigation = false; }
                return;
            }
            _inLocalNavigation = false;
            ShowFallback("باز کردن رابط کاربری ممکن نشد. پوشهٔ برنامه را بررسی کنید و پنل را دوباره باز کنید؛ جزئیات در پروندهٔ گزارش (vajban.log) است.");
        }

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            // a reload drops the page's message listener: queue sends until the
            // bridge posts "ready" again instead of posting into the void
            if (WebOrigin.IsLocal(e.Uri))
            {
                // a second navigation while one is still loading abandons the
                // first target: its queued messages will never be read. The very
                // first navigation must keep the queue: a pull sent right after
                // the pane was created is queued for THIS page and must be
                // delivered when the bridge announces "ready".
                bool replacesLoadingPage = _inLocalNavigation;
                if (!_inLocalNavigation) { _readyBeforeNavigation = _ready; _inLocalNavigation = true; }
                _ready = false;
                if (replacesLoadingPage && _queue.Count > 0)
                {
                    Log.Info("webview: dropped " + _queue.Count + " queued message(s) on navigation");
                    _queue.Clear();
                    _queuedChars = 0;
                }
                return;
            }
            e.Cancel = true;
            Log.Info("webview: navigation blocked: " + e.Uri);
            OpenExternal(e.Uri);
        }

        void OnFrameNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            // same policy as the top-level document, but a frame reload does not
            // affect _ready: the main page's listener is still there. about:blank
            // and about:srcdoc inherit the parent origin and cannot reach the
            // network through this filter, so they are allowed.
            if (WebOrigin.IsLocal(e.Uri) || IsInheritedAbout(e.Uri)) return;
            e.Cancel = true;
            Log.Info("webview: frame navigation blocked: " + e.Uri);
            OpenExternal(e.Uri);
        }

        static bool IsInheritedAbout(string uri)
        {
            return string.Equals(uri, "about:blank", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(uri, "about:srcdoc", StringComparison.OrdinalIgnoreCase);
        }

        void OnWebResourceRequested(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            string uri = e.Request != null ? e.Request.Uri : null;
            if (WebOrigin.IsLocal(uri)) return;
            Log.Info("webview: request blocked: " + (uri ?? ""));
            try
            {
                CoreWebView2 core = _web.CoreWebView2;
                if (core == null) return;
                e.Response = core.Environment.CreateWebResourceResponse(
                    null, 403, "Blocked", "Content-Type: text/plain");
            }
            catch (Exception ex)
            {
                Log.Info("webview: could not block " + (uri ?? "") + ": " + ex.Message);
            }
        }

        void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            string uri = "";
            try { if (e.DownloadOperation != null) uri = e.DownloadOperation.Uri; } catch { }
            e.Cancel = true;
            e.Handled = true;
            Log.Info("webview: download blocked: " + uri);
        }

        void OnPermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            e.State = CoreWebView2PermissionState.Deny;
            e.Handled = true;
            Log.Info("webview: permission denied: " + e.PermissionKind + " " + (e.Uri ?? ""));
        }

        void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            Log.Info("webview: process failed: " + e.ProcessFailedKind + " exit=" + e.ExitCode);
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                ShowFallback("نمایش صفحه از کار افتاد. پنل را ببندید و دوباره باز کنید؛ جزئیات در پروندهٔ گزارش (vajban.log) است.");
                return;
            }
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
            {
                // busy, not dead: a huge document can block the renderer for
                // minutes and it may recover on its own. Reloading here would
                // silently throw away the pulled text, so wait instead.
                Log.Info("webview: renderer unresponsive, waiting for it to recover");
                return;
            }
            // a renderer crash can be recovered: reload and let the bridge say "ready"
            _ready = false;
            _statusAfterReload = "پنل از کار افتاد و دوباره بارگذاری شد؛ اگر کادر خالی است، متن را دوباره از ورد بگیرید.";
            try
            {
                CoreWebView2 core = _web.CoreWebView2;
                if (core == null)
                {
                    ShowFallback("نمایش صفحه از کار افتاد. پنل را ببندید و دوباره باز کنید؛ جزئیات در پروندهٔ گزارش (vajban.log) است.");
                    return;
                }
                core.Reload();
            }
            catch (Exception ex)
            {
                Log.Info("webview: reload after process failure failed: " + ex.Message);
                ShowFallback("نمایش صفحه از کار افتاد. پنل را ببندید و دوباره باز کنید؛ جزئیات در پروندهٔ گزارش (vajban.log) است.");
            }
        }

        void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (WebOrigin.IsLocal(e.Uri)) return;
            Log.Info("webview: new window blocked: " + e.Uri);
            OpenExternal(e.Uri);
        }

        void OpenExternal(string url)
        {
            // http(s) leaves the pane; mailto is the only other scheme the pages
            // link to (support). Everything else (file:, javascript:, ...) stays blocked.
            if (!WebOrigin.IsExternalWeb(url) && !IsMailto(url)) return;
            // a navigation callback can run while Word is busy: ask on the next
            // message loop turn instead of opening a dialog inside the callback
            if (IsHandleCreated && !IsDisposed)
            {
                try { BeginInvoke(new Action(() => ConfirmAndOpen(url))); return; }
                catch { }
            }
            ConfirmAndOpen(url);
        }

        static bool IsMailto(string uriString)
        {
            Uri uri;
            return Uri.TryCreate(uriString, UriKind.Absolute, out uri) && uri.Scheme == Uri.UriSchemeMailto;
        }

        static void ConfirmAndOpen(string url)
        {
            // The page chooses this URL, so it is never opened silently: the
            // dialog shows exactly what will open and the user must accept it.
            DialogResult answer = MessageBox.Show(
                "این نشانی باز شود؟\n\n" + url,
                "باز کردن نشانی",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes)
            {
                Log.Info("webview: external open declined: " + url);
                return;
            }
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
                        if (_statusAfterReload != null)
                        {
                            SendStatus(_statusAfterReload, "warn");
                            _statusAfterReload = null;
                        }
                        break;
                    case "get-text":
                        if (c != null) c.GetText(Json.Str(msg, "mode"));
                        break;
                    case "word-text-cancelled":
                        // the pane rejected the pulled text: forget the snapshot
                        // GetText already stored, so cancels cannot evict a live one
                        if (c != null) c.WordTextCancelled(Json.Str(msg, "id"));
                        break;
                    case "apply-text":
                        {
                            string text = Json.Str(msg, "text");
                            if (text.Length > MaxTextLength)
                            {
                                Log.Info("webview: apply-text rejected: " + text.Length + " chars (max " + MaxTextLength + ")");
                                SendStatus("متن برای اعمال بیش از حد بزرگ است.", "err");
                                // every apply-text gets one terminal "applied": the pane waits for it
                                SendApplied(false, "متن برای اعمال بیش از حد بزرگ است؛ آن را کوتاه‌تر کنید.", false, Json.Str(msg, "id"));
                                break;
                            }
                            // Word COM calls pump messages: a second apply-text can
                            // arrive while the first is inside WordDocument.Apply
                            if (_applyingText)
                            {
                                Log.Info("webview: apply-text ignored: an apply is already running");
                                SendStatus("اعمال قبلی هنوز در جریان است؛ کمی بعد دوباره تلاش کنید.", "warn");
                                // the busy request is terminal too: answer it instead of
                                // leaving the pane blocked until APPLY_TIMEOUT
                                SendApplied(false, "یک اعمال دیگر در حال اجراست؛ کمی بعد دوباره تلاش کنید.", false, Json.Str(msg, "id"));
                                break;
                            }
                            if (c != null)
                            {
                                _applyingText = true;
                                try { c.ApplyText(this, Json.Str(msg, "id"), Json.Str(msg, "mode"), text); }
                                finally { _applyingText = false; }
                            }
                        }
                        break;
                    case "request-apply":
                        if (c != null) c.RequestApplyFromPane();
                        break;
                    case "set-enabled":
                        // a malformed value must not flip the add-in: keep the current setting
                        if (c != null) c.SetEnabled(Json.Bool(msg, "enabled", c.Settings == null || c.Settings.Enabled));
                        break;
                    case "set-tracked":
                        if (c != null) c.SetTracked(Json.Bool(msg, "tracked", c.Settings != null && c.Settings.TrackedChanges));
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
            if (_webFailed || _web.IsDisposed) return; // no page will ever read it
            string json = Json.Serialize(msg);
            if (!_ready || _web.CoreWebView2 == null)
            {
                Enqueue(Convert.ToString(msg.ContainsKey("type") ? msg["type"] : ""), json);
                return;
            }
            PostRaw(json);
        }

        // The page must not lose word-text/applied/state: a dropped one leaves
        // the pane waiting forever or out of sync with Word. On overflow an
        // informational message is dropped first; when only critical messages
        // are queued, the oldest critical one goes so the newest survives.
        void Enqueue(string type, string json)
        {
            long size = json.Length;
            if (_queue.Count >= MaxQueuedMessages || _queuedChars + size > MaxQueuedChars)
            {
                if (!IsCriticalMessage(type))
                {
                    Log.Info("webview: queue full, dropped '" + type + "' message");
                    return;
                }
                // make room for a critical message: a low-priority one goes
                // first; only when every queued message is critical, the oldest
                while (_queue.Count > 0 &&
                       (_queue.Count >= MaxQueuedMessages || _queuedChars + size > MaxQueuedChars))
                {
                    if (DropOldestNonCritical()) continue;
                    KeyValuePair<string, string> dropped = _queue.Dequeue();
                    _queuedChars -= dropped.Value.Length;
                    Log.Info("webview: queue full, dropped oldest critical '" + dropped.Key + "' message");
                }
            }
            _queue.Enqueue(new KeyValuePair<string, string>(type, json));
            _queuedChars += size;
        }

        static bool IsCriticalMessage(string type)
        {
            return type == "word-text" || type == "applied" || type == "state";
        }

        bool DropOldestNonCritical()
        {
            bool dropped = false;
            int count = _queue.Count;
            for (int i = 0; i < count; i++)
            {
                KeyValuePair<string, string> item = _queue.Dequeue();
                if (!dropped && !IsCriticalMessage(item.Key))
                {
                    dropped = true;
                    _queuedChars -= item.Value.Length;
                    Log.Info("webview: queue full, dropped oldest low-priority '" + item.Key + "' message");
                    continue;
                }
                _queue.Enqueue(item);
            }
            return dropped;
        }

        void PostRaw(string json)
        {
            try { _web.CoreWebView2.PostWebMessageAsJson(json); }
            catch (Exception ex) { Log.Info("post to web failed: " + ex.Message); }
        }

        void Flush()
        {
            if (_webFailed) return;
            while (_queue.Count > 0) PostRaw(_queue.Dequeue().Value);
            _queuedChars = 0;
        }

        /// <summary>Runs a script in the page (used by the VAJBAN_SMOKE self test).</summary>
        internal void ExecuteScript(string script)
        {
            if (_webFailed || _web.IsDisposed) return;
            try
            {
                CoreWebView2 core = _web.CoreWebView2;
                if (core == null) return;
                core.ExecuteScriptAsync(script);
            }
            catch (Exception ex)
            {
                Log.Info("webview: execute script failed: " + ex.Message);
            }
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
            SendApplied(ok, message, false, null);
        }

        public void SendApplied(bool ok, string message, bool noop)
        {
            SendApplied(ok, message, noop, null);
        }

        public void SendApplied(bool ok, string message, bool noop, string id)
        {
            Dictionary<string, object> msg = Json.Msg("applied");
            msg["ok"] = ok;
            msg["message"] = message;
            if (noop) msg["noop"] = true;
            // echo the id of the apply-text request this reply answers (null when unknown)
            msg["id"] = id;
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
