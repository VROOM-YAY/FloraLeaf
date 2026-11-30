// FloraLeaf desktop shell. A small native window around the system WebView2 (Edge) runtime,
// replacing Electron. Fully offline: no accounts, no telemetry, no network calls.
//
// Built with the C# compiler that ships with Windows (.NET Framework 4.x), so the code
// sticks to C# 5. See scripts/build-host.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

[assembly: AssemblyTitle("FloraLeaf")]
[assembly: AssemblyProduct("FloraLeaf")]
[assembly: AssemblyDescription("FloraLeaf")]
[assembly: AssemblyCompany("FloraLeaf")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace FloraLeaf
{
    static class Program
    {
        public const string AppId = "app.floraleaf.editor";
        static Mutex _mutex;

        [DllImport("shell32.dll")] static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);

        [STAThread]
        static int Main(string[] args)
        {
            // Matches the installer's shortcuts, so Windows groups the taskbar button correctly.
            try { SetCurrentProcessExplicitAppUserModelID(AppId); } catch { }

            bool smoke = args.Any(a => a == "--smoke");
            // Test runs read reports from stdout; keep them UTF-8 like the old shell.
            if (smoke)
                try { Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true }); } catch { }
            string openFile = args.FirstOrDefault(a => a.EndsWith(".flproj", StringComparison.OrdinalIgnoreCase));

            // One window at a time, so two copies can't overwrite the same project.
            if (!smoke)
            {
                bool created;
                _mutex = new Mutex(true, @"Local\FloraLeafEditor", out created);
                if (!created)
                {
                    SingleInstance.Forward(openFile);
                    return 0;
                }
            }

            string version = null;
            try { version = CoreWebView2Environment.GetAvailableBrowserVersionString(); } catch { }
            // Lets the "runtime missing" prompt be checked on a PC that has the runtime.
            if (Environment.GetEnvironmentVariable("FLORALEAF_SIMULATE_NO_WEBVIEW2") == "1") version = null;
            if (string.IsNullOrEmpty(version))
            {
                // Opened by the installer's "launch when done": stay quiet; the prompt shows when the user opens FloraLeaf.
                bool fromSetup = args.Any(a => a == "--from-setup");
                if (!smoke && !fromSetup && MessageBox.Show(
                    "FloraLeaf needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11 and most Windows 10 PCs, but is missing here.\n\nOpen the download page now?",
                    "FloraLeaf", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                {
                    try { Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/"); } catch { }
                }
                Console.WriteLine("SMOKE-FAILED WebView2 runtime not found");
                return 1;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            MainForm form = new MainForm(smoke, openFile);
            if (!smoke) SingleInstance.Listen(form);
            Application.Run(form);
            return form.ExitCode;
        }
    }

    /// <summary>A second launch hands its .flproj file to the running window and exits.</summary>
    static class SingleInstance
    {
        static readonly string PipeName = "FloraLeafEditor-" + Environment.UserName;

        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

        public static void Forward(string file)
        {
            try
            {
                AllowSetForegroundWindow(-1);
                using (NamedPipeClientStream pipe = new NamedPipeClientStream(".", PipeName, PipeDirection.Out))
                {
                    pipe.Connect(3000);
                    byte[] data = Encoding.UTF8.GetBytes(file ?? "");
                    pipe.Write(data, 0, data.Length);
                }
            }
            catch { }
        }

        public static void Listen(MainForm form)
        {
            Thread t = new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        using (NamedPipeServerStream pipe = new NamedPipeServerStream(PipeName, PipeDirection.In, 1))
                        {
                            pipe.WaitForConnection();
                            MemoryStream ms = new MemoryStream();
                            pipe.CopyTo(ms);
                            string file = Encoding.UTF8.GetString(ms.ToArray());
                            if (form.IsHandleCreated) form.BeginInvoke((Action)(() => form.OnSecondInstance(file)));
                        }
                    }
                    catch { Thread.Sleep(200); }
                }
            });
            t.IsBackground = true;
            t.Start();
        }
    }

    /// <summary>The reply to one bridge call: JSON text, or an error message.</summary>
    class Reply
    {
        public string Json;
        public static Reply Raw(string json) { Reply r = new Reply(); r.Json = json; return r; }
        public static Reply Of(object value) { return Raw(Util.ToJson(value)); }
        public static readonly Reply Empty = Raw("");
    }

    /// <summary>An HTTP-style answer to a request for the app's own origin.</summary>
    class Served
    {
        public int Status = 200;
        public string Reason = "OK";
        public Dictionary<string, string> Headers = new Dictionary<string, string>();
        public Stream Body;
        public static Served Text(int status, string reason, string text)
        {
            Served s = new Served();
            s.Status = status; s.Reason = reason;
            s.Headers["Content-Type"] = "text/plain; charset=utf-8";
            s.Body = new MemoryStream(Encoding.UTF8.GetBytes(text ?? ""));
            return s;
        }
    }

    sealed class MainForm : Form
    {
        // A reserved name that never resolves, so nothing can leak to the network.
        public const string Host = "floraleaf.example";
        const string Origin = "https://" + Host;
        const string Csp = "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:";

        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html" }, { ".js", "text/javascript" }, { ".mjs", "text/javascript" }, { ".css", "text/css" },
            { ".png", "image/png" }, { ".svg", "image/svg+xml" }, { ".mp4", "video/mp4" }, { ".m4v", "video/mp4" },
            { ".mov", "video/quicktime" }, { ".webm", "video/webm" }, { ".mkv", "video/x-matroska" }, { ".mp3", "audio/mpeg" },
            { ".wav", "audio/wav" }, { ".m4a", "audio/mp4" }, { ".aac", "audio/aac" }, { ".ogg", "audio/ogg" },
            { ".flac", "audio/flac" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".webp", "image/webp" },
            { ".gif", "image/gif" }, { ".bmp", "image/bmp" }, { ".ttf", "font/ttf" }, { ".otf", "font/otf" },
            { ".woff", "font/woff" }, { ".woff2", "font/woff2" }, { ".json", "application/json" }, { ".opus", "audio/ogg" },
            { ".avi", "video/x-msvideo" }, { ".wasm", "application/wasm" }, { ".tflite", "application/octet-stream" },
            { ".ico", "image/x-icon" }, { ".txt", "text/plain" },
        };

        static readonly HashSet<string> FontExt = new HashSet<string>(new[] { ".ttf", ".otf", ".woff", ".woff2" }, StringComparer.OrdinalIgnoreCase);
        static readonly HashSet<string> StickerExt = new HashSet<string>(new[] { ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp" }, StringComparer.OrdinalIgnoreCase);
        // Small JSON libraries, such as the user's saved templates.
        static readonly HashSet<string> Libraries = new HashSet<string>(new[] { "templates" });

        readonly bool _smoke;
        readonly string _e2e = Environment.GetEnvironmentVariable("FLORALEAF_E2E");
        readonly string _devUrl = Environment.GetEnvironmentVariable("FLORALEAF_DEV_URL");
        readonly bool _devtools;
        readonly string _appRoot;
        readonly string _userData;
        string _pendingOpenFile;
        public int ExitCode;

        CoreWebView2Environment _env;
        CoreWebView2Controller _ctl;
        CoreWebView2 _wv;

        // Media files are only served once the page has been handed them through import, a
        // project file or the recordings folder. Exports may only write to a path the user
        // picked in a save dialog, or into a folder the user picked for batch conversion.
        readonly HashSet<string> _allowedMedia = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        readonly HashSet<string> _allowedOutputs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        readonly HashSet<string> _allowedDirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<int, ExportFile> _exports = new Dictionary<int, ExportFile>();
        int _nextExportId = 1;
        // Saves are queued per project, so a slow write can never land after a newer one.
        readonly Dictionary<string, Task> _saveQueues = new Dictionary<string, Task>();
        readonly object _lock = new object();

        class ExportFile { public FileStream Stream; public string Path; }

        public MainForm(bool smoke, string openFile)
        {
            _smoke = smoke;
            _pendingOpenFile = openFile;
            _devtools = Environment.GetCommandLineArgs().Contains("--devtools") || !string.IsNullOrEmpty(_devUrl);

            string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
            _appRoot = Environment.GetEnvironmentVariable("FLORALEAF_APP_DIR");
            if (string.IsNullOrEmpty(_appRoot)) _appRoot = Path.Combine(exeDir, "app");
            _appRoot = Path.GetFullPath(_appRoot);

            // Same folder Electron used, so existing projects, fonts and settings carry over.
            _userData = Environment.GetEnvironmentVariable("FLORALEAF_USER_DATA");
            if (string.IsNullOrEmpty(_userData))
                _userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "FloraLeaf");

            Text = "FloraLeaf";
            BackColor = Color.FromArgb(0x0c, 0x1a, 0x26);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.Sizable;
            AutoScaleMode = AutoScaleMode.None;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            Size = new Size(1500, 920);
        }

        string ProjectsDir { get { return Path.Combine(_userData, "projects"); } }
        string RecordingsDir { get { return Path.Combine(_userData, "recordings"); } }
        string FontsDir { get { return Path.Combine(_userData, "fonts"); } }
        string StickersDir { get { return Path.Combine(_userData, "stickers"); } }
        string SettingsFile { get { return Path.Combine(_userData, "settings.json"); } }

        // ---- Window frame ------------------------------------------------------------
        // FloraLeaf draws its own title bar. The window keeps a normal resizable frame (so
        // snapping, shadows and rounded corners still work), minus the caption strip.

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int dpi = Native.DpiOf(Handle);
            Rectangle work = Screen.FromHandle(Handle).WorkingArea;
            int w = Math.Min(Dip(1500, dpi), work.Width), h = Math.Min(Dip(920, dpi), work.Height);
            MinimumSize = new Size(Math.Min(Dip(1100, dpi), work.Width), Math.Min(Dip(680, dpi), work.Height));
            Bounds = new Rectangle(work.Left + (work.Width - w) / 2, work.Top + (work.Height - h) / 2, w, h);
            int dark = 1;
            Native.DwmSetWindowAttribute(Handle, 20, ref dark, 4); // dark frame, if Windows draws any
            Native.RefreshFrame(Handle);
        }

        static int Dip(int v, int dpi) { return v * dpi / 96; }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                Native.NCCALCSIZE_PARAMS p = (Native.NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(Native.NCCALCSIZE_PARAMS));
                int top = p.rgrc0.Top;
                base.WndProc(ref m);
                p = (Native.NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(Native.NCCALCSIZE_PARAMS));
                // A maximised window hangs its frame off the screen edge; keep the top on screen.
                p.rgrc0.Top = top + (Native.IsZoomed(Handle) ? Native.FrameThickness(Handle) : 0);
                Marshal.StructureToPtr(p, m.LParam, false);
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == Native.WM_DPICHANGED)
            {
                Native.RECT r = (Native.RECT)Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                int dpi = (int)((long)m.WParam & 0xFFFF);
                MinimumSize = new Size(Dip(1100, dpi), Dip(680, dpi));
                Native.SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (_ctl != null && WindowState != FormWindowState.Minimized) _ctl.Bounds = ClientRectangle;
            PostState();
        }

        protected override void OnMove(EventArgs e)
        {
            base.OnMove(e);
            if (_ctl != null) _ctl.NotifyParentWindowPositionChanged();
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            if (_ctl != null) try { _ctl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { }
        }

        void PostState()
        {
            Dictionary<string, object> s = new Dictionary<string, object>();
            s["maximized"] = WindowState == FormWindowState.Maximized;
            Post("window:state", s);
        }

        // ---- Close handshake ---------------------------------------------------------
        // Closing the window asks the editor to save first, so the last edits are never lost.
        // Inside a project the close button saves and goes back to Home instead; the page
        // answers closeCancel then. If the page does not answer in time, the window closes.

        bool _closeOk, _asking, _quitting, _crashed;
        System.Windows.Forms.Timer _closeTimer;

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_closeOk || _wv == null || _crashed) { base.OnFormClosing(e); return; }
            e.Cancel = true;
            if (_asking) return;
            _asking = true;
            bool quitting = _quitting || e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing;
            _closeTimer = new System.Windows.Forms.Timer();
            _closeTimer.Interval = 6000;
            _closeTimer.Tick += (s, a) => FinishClose();
            _closeTimer.Start();
            Dictionary<string, object> info = new Dictionary<string, object>();
            info["quitting"] = quitting;
            Post("app:beforeClose", info);
        }

        void FinishClose()
        {
            if (_closeOk) return;
            _closeOk = true;
            StopCloseTimer();
            BeginInvoke((Action)Close);
        }

        void CancelClose()
        {
            StopCloseTimer();
            _asking = false;
        }

        void StopCloseTimer()
        {
            if (_closeTimer != null) { _closeTimer.Stop(); _closeTimer.Dispose(); _closeTimer = null; }
        }

        void Quit()
        {
            _quitting = true;
            if (_wv == null || _crashed) _closeOk = true;
            Close();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            lock (_lock)
            {
                foreach (ExportFile f in _exports.Values) try { f.Stream.Dispose(); } catch { }
                _exports.Clear();
            }
            if (_ctl != null) try { _ctl.Close(); } catch { }
            base.OnFormClosed(e);
        }

        public void OnSecondInstance(string file)
        {
            if (!string.IsNullOrEmpty(file)) { _pendingOpenFile = file; Post("app:openFile", null); }
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            Native.SetForegroundWindow(Handle);
        }

        // ---- WebView2 ----------------------------------------------------------------

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            // Opens maximized; the centred size from OnHandleCreated is what Restore goes back to.
            if (!_smoke) WindowState = FormWindowState.Maximized;
            try
            {
                // Exports keep running at full speed while the window is covered or minimised.
                CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions(
                    "--disable-features=CalculateNativeWinOcclusion --disable-renderer-backgrounding " +
                    "--disable-background-timer-throttling --disable-backgrounding-occluded-windows " +
                    "--autoplay-policy=no-user-gesture-required" +
                    // Test runs only: a fake camera and microphone, and the whole screen picked without asking.
                    (_smoke && Environment.GetEnvironmentVariable("FLORALEAF_FAKE_MEDIA") == "1"
                        ? " --use-fake-device-for-media-stream --use-fake-ui-for-media-stream --auto-select-desktop-capture-source=\"Entire screen\"" : ""));
                string webData = Environment.GetEnvironmentVariable("FLORALEAF_USER_DATA");
                webData = string.IsNullOrEmpty(webData)
                    ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FloraLeaf", "WebView2")
                    : Path.Combine(webData, "WebView2");
                _env = await CoreWebView2Environment.CreateAsync(null, webData, opts);
                _ctl = await _env.CreateCoreWebView2ControllerAsync(Handle);
                _ctl.DefaultBackgroundColor = BackColor;
                _ctl.Bounds = ClientRectangle;
                _ctl.IsVisible = true;
                _wv = _ctl.CoreWebView2;

                CoreWebView2Settings s = _wv.Settings;
                s.AreDevToolsEnabled = _devtools;
                // The browser's own shortcuts (Ctrl+R reload, Ctrl+P print, F5...) would throw away edits.
                s.AreBrowserAcceleratorKeysEnabled = _devtools;
                s.AreDefaultContextMenusEnabled = _devtools;
                s.IsStatusBarEnabled = false;
                s.IsZoomControlEnabled = false;
                s.IsPinchZoomEnabled = false;
                s.IsSwipeNavigationEnabled = false;
                s.IsGeneralAutofillEnabled = false;
                s.IsPasswordAutosaveEnabled = false;
                // CSS `app-region: drag` areas move the window, like a title bar.
                try { s.IsNonClientRegionSupportEnabled = true; } catch { }

                _wv.NavigationStarting += (o, a) => { if (!IsAppUrl(a.Uri)) a.Cancel = true; };
                _wv.NewWindowRequested += (o, a) => { a.Handled = true; };
                _wv.PermissionRequested += (o, a) => { a.State = CoreWebView2PermissionState.Allow; };
                _wv.WebMessageReceived += OnWebMessage;
                _wv.ProcessFailed += OnProcessFailed;
                _wv.NavigationCompleted += OnNavigationCompleted;
                _wv.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                _wv.WebResourceRequested += OnWebResourceRequested;

                string bridge;
                using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream("bridge.js"))
                using (StreamReader sr = new StreamReader(rs)) bridge = sr.ReadToEnd();
                bridge = bridge.Replace("/*E2E*/false", string.IsNullOrEmpty(_e2e) ? "false" : "true");
                await _wv.AddScriptToExecuteOnDocumentCreatedAsync(bridge);

                if (_smoke) await StartConsoleCapture();
                // The window was activated before the page existed; hand it the keyboard now.
                if (ContainsFocus || Form.ActiveForm == this) try { _ctl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { }
                _wv.Navigate(string.IsNullOrEmpty(_devUrl) ? Origin + "/index.html" : _devUrl);
            }
            catch (Exception ex)
            {
                if (_smoke) { Console.WriteLine("SMOKE-FAILED " + ex.Message); ExitCode = 1; _closeOk = true; Close(); return; }
                MessageBox.Show(this, "FloraLeaf could not start its window:\n\n" + ex.Message, "FloraLeaf", MessageBoxButtons.OK, MessageBoxIcon.Error);
                _closeOk = true;
                Close();
            }
        }

        bool IsAppUrl(string url)
        {
            if (url.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase)) return true;
            return !string.IsNullOrEmpty(_devUrl) && url.StartsWith(_devUrl, StringComparison.OrdinalIgnoreCase);
        }

        void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                _crashed = true;
                _closeOk = true;
                Close();
                return;
            }
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
            {
                // The page can't answer the close handshake now. Reload it; the editor's own
                // recovery reopens the last saved state.
                _crashed = true;
                if (_smoke) { Console.WriteLine("SMOKE-FAILED renderer " + e.ProcessFailedKind); Quit(); return; }
                try { _wv.Reload(); } catch { }
            }
        }

        bool _loadedOnce;
        void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            _crashed = false;
            PostState();
            if (_loadedOnce) return;
            _loadedOnce = true;
            if (_smoke) RunSmoke();
        }

        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> msg;
            try { msg = Util.FromJson(e.WebMessageAsJson) as Dictionary<string, object>; } catch { return; }
            if (msg == null) return;
            string type = Util.Str(msg, "type");
            string payload = msg.ContainsKey("payload") && msg["payload"] != null ? msg["payload"].ToString() : "";
            switch (type)
            {
                case "pathForFile":
                    {
                        string path = "";
                        try
                        {
                            if (e.AdditionalObjects != null)
                                foreach (object o in e.AdditionalObjects)
                                {
                                    CoreWebView2File f = o as CoreWebView2File;
                                    if (f != null && !string.IsNullOrEmpty(f.Path)) { path = f.Path; break; }
                                }
                        }
                        catch { }
                        Dictionary<string, object> reply = new Dictionary<string, object>();
                        reply["type"] = "reply";
                        reply["id"] = msg.ContainsKey("id") ? msg["id"] : 0;
                        reply["value"] = path;
                        _wv.PostWebMessageAsJson(Util.ToJson(reply));
                        break;
                    }
                case "app:closeReady": if (_asking) FinishClose(); break;
                case "app:closeCancel": CancelClose(); break;
                case "win":
                    if (payload == "min") WindowState = FormWindowState.Minimized;
                    else if (payload == "max") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                    else if (payload == "close") Close();
                    else if (payload == "ready") PostState();
                    break;
            }
        }

        void Post(string type, object payload)
        {
            if (_wv == null) return;
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["type"] = type;
            m["payload"] = payload;
            try { _wv.PostWebMessageAsJson(Util.ToJson(m)); } catch { }
        }

        /// <summary>Post from any thread.</summary>
        void PostAsync(string type, object payload)
        {
            try { BeginInvoke((Action)(() => Post(type, payload))); } catch { }
        }

        // ---- Serving the app and media -----------------------------------------------

        void OnWebResourceRequested(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            Uri uri;
            if (!Uri.TryCreate(e.Request.Uri, UriKind.Absolute, out uri)) return;
            bool web = uri.Scheme == "http" || uri.Scheme == "https" || uri.Scheme == "ws" || uri.Scheme == "wss" || uri.Scheme == "ftp";
            if (!web) return;
            if (!string.Equals(uri.Host, Host, StringComparison.OrdinalIgnoreCase))
            {
                // Offline by design: only the dev server (in development) is let through.
                if (!string.IsNullOrEmpty(_devUrl) && e.Request.Uri.StartsWith(_devUrl, StringComparison.OrdinalIgnoreCase)) return;
                e.Response = _env.CreateWebResourceResponse(null, 403, "Forbidden", "");
                return;
            }

            CoreWebView2Deferral deferral = e.GetDeferral();
            string method = e.Request.Method;
            string range = null;
            try { if (e.Request.Headers.Contains("Range")) range = e.Request.Headers.GetHeader("Range"); } catch { }
            byte[] body = null;
            try
            {
                Stream content = e.Request.Content;
                if (content != null) { MemoryStream ms = new MemoryStream(); content.CopyTo(ms); body = ms.ToArray(); }
            }
            catch { }

            string path = Uri.UnescapeDataString(uri.AbsolutePath);
            Task<Served> work;
            if (path.StartsWith("/__ipc/") && method == "POST") work = HandleIpc(path.Substring(7), uri.Query, body ?? new byte[0]);
            else work = Task.Run(() => ServePath(path, range));

            TaskScheduler ui = TaskScheduler.FromCurrentSynchronizationContext();
            work.ContinueWith(t =>
            {
                Served s;
                if (t.IsFaulted) s = Served.Text(500, "Error", Util.Message(t.Exception));
                else s = t.Result;
                try
                {
                    s.Headers["Access-Control-Allow-Origin"] = "*";
                    s.Headers["Cache-Control"] = "no-store";
                    StringBuilder h = new StringBuilder();
                    foreach (KeyValuePair<string, string> kv in s.Headers) h.Append(kv.Key).Append(": ").Append(kv.Value).Append("\r\n");
                    e.Response = _env.CreateWebResourceResponse(s.Body, s.Status, s.Reason, h.ToString());
                }
                catch { }
                deferral.Complete();
            }, ui);
        }

        Served ServePath(string path, string range)
        {
            try
            {
                if (path.StartsWith("/media/"))
                {
                    string file = Util.FromBase64Url(path.Substring(7));
                    file = Path.GetFullPath(file);
                    lock (_lock) if (!_allowedMedia.Contains(file)) return Served.Text(403, "Forbidden", "Forbidden");
                    return ServeFile(file, range);
                }
                string rel = path == "/" ? "index.html" : path.TrimStart('/').Replace('/', '\\');
                string target = Path.GetFullPath(Path.Combine(_appRoot, rel));
                if (!target.StartsWith(_appRoot + "\\", StringComparison.OrdinalIgnoreCase)) return Served.Text(403, "Forbidden", "Forbidden");
                Served s = ServeFile(target, range);
                if (target.EndsWith(".html", StringComparison.OrdinalIgnoreCase)) s.Headers["Content-Security-Policy"] = Csp;
                return s;
            }
            catch (Exception)
            {
                return Served.Text(404, "Not Found", "Not found");
            }
        }

        static readonly Regex RangeRx = new Regex(@"bytes=(\d*)-(\d*)");
        const long RangeChunk = 4L * 1024 * 1024;

        /// <summary>Serve a local file with HTTP range support, so &lt;video&gt; can seek.</summary>
        static Served ServeFile(string file, string range)
        {
            FileInfo info = new FileInfo(file);
            if (!info.Exists) return Served.Text(404, "Not Found", "Not found");
            long size = info.Length;
            string ext = Path.GetExtension(file);
            string mime;
            if (!Mime.TryGetValue(ext, out mime)) mime = "application/octet-stream";
            Served s = new Served();
            s.Headers["Content-Type"] = mime;
            s.Headers["Accept-Ranges"] = "bytes";

            Match m = range == null ? null : RangeRx.Match(range);
            if (m != null && m.Success && (m.Groups[1].Value != "" || m.Groups[2].Value != ""))
            {
                string a = m.Groups[1].Value, b = m.Groups[2].Value;
                long start = a != "" ? long.Parse(a) : Math.Max(0, size - long.Parse(b));
                long end = a != "" && b != "" ? Math.Min(long.Parse(b), size - 1) : size - 1;
                // An open-ended request gets a bounded piece; the player asks for the rest.
                if (b == "" || a == "") end = Math.Min(end, start + RangeChunk - 1);
                if (start >= size || end < start)
                {
                    Served bad = Served.Text(416, "Range Not Satisfiable", "");
                    bad.Headers["Content-Range"] = "bytes */" + size;
                    return bad;
                }
                long len = end - start + 1;
                byte[] buf = new byte[len];
                using (FileStream fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    fs.Seek(start, SeekOrigin.Begin);
                    int read = 0;
                    while (read < len) { int n = fs.Read(buf, read, (int)(len - read)); if (n <= 0) break; read += n; }
                }
                s.Status = 206; s.Reason = "Partial Content";
                s.Headers["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
                s.Headers["Content-Length"] = len.ToString(CultureInfo.InvariantCulture);
                s.Body = new MemoryStream(buf);
                return s;
            }
            s.Headers["Content-Length"] = size.ToString(CultureInfo.InvariantCulture);
            if (size <= 32L * 1024 * 1024) s.Body = new MemoryStream(File.ReadAllBytes(file));
            else s.Body = new ClosingFileStream(file);
            return s;
        }

        string MediaUrl(string file)
        {
            string full = Path.GetFullPath(file);
            lock (_lock) _allowedMedia.Add(full);
            return Origin + "/media/" + Util.ToBase64Url(full);
        }

        // ---- Bridge calls --------------------------------------------------------------

        Task<Served> HandleIpc(string name, string query, byte[] body)
        {
            object[] args = new object[0];
            if (query.StartsWith("?a="))
            {
                object parsed = Util.FromJson(Uri.UnescapeDataString(query.Substring(3)));
                if (parsed is object[]) args = (object[])parsed;
                else if (parsed is System.Collections.ArrayList) args = ((System.Collections.ArrayList)parsed).ToArray();
            }
            Task<Reply> work;
            if (name == "saveProject")
            {
                // Queued per project, in the order the page asked.
                string id = Util.SafeId(Util.Arg(args, 0));
                lock (_lock)
                {
                    Task prev;
                    if (!_saveQueues.TryGetValue(id, out prev)) prev = Task.FromResult(0);
                    Task<Reply> job = prev.ContinueWith(_ => { SaveProject(id, body); return Reply.Empty; }, TaskScheduler.Default);
                    _saveQueues[id] = job;
                    work = job;
                }
            }
            else work = Task.Run(() => Dispatch(name, args, body));

            return work.ContinueWith(t =>
            {
                if (t.IsFaulted) return Served.Text(500, "Error", Util.Message(t.Exception));
                Served s = new Served();
                s.Headers["Content-Type"] = "application/json; charset=utf-8";
                s.Body = new MemoryStream(Encoding.UTF8.GetBytes(t.Result.Json ?? ""));
                return s;
            });
        }

        /// <summary>Run on the window's thread and wait, for dialogs and window changes.</summary>
        T OnUi<T>(Func<T> fn)
        {
            return (T)Invoke(fn);
        }

        Reply Dispatch(string name, object[] a, byte[] body)
        {
            switch (name)
            {
                case "mediaUrl": return Reply.Of(MediaUrl(Util.Arg(a, 0)));
                case "mediaExists": { string p = Util.Arg(a, 0); return Reply.Of(File.Exists(p) || Directory.Exists(p)); }

                case "listProjects": return Reply.Raw(ListProjects());
                case "deleteProject":
                    {
                        string file = Path.Combine(ProjectsDir, Util.SafeId(Util.Arg(a, 0)) + ".json");
                        Util.TryDelete(file);
                        Util.TryDelete(file + ".bak");
                        return Reply.Empty;
                    }

                case "listFonts": return Reply.Of(Util.ListLibrary(FontsDir, FontExt).Select(f => (object)FontEntry(f)).ToList());
                case "importFont":
                    {
                        string src = Util.Arg(a, 0);
                        if (!FontExt.Contains(Path.GetExtension(src))) throw new Exception("Choose a .ttf, .otf, .woff or .woff2 font");
                        return Reply.Of(FontEntry(Util.CopyInto(FontsDir, src)));
                    }
                case "removeFont": { string f = Util.Arg(a, 0); if (Util.InsideDir(FontsDir, f)) Util.TryDelete(f); return Reply.Empty; }
                case "listStickers": return Reply.Of(Util.ListLibrary(StickersDir, StickerExt).Select(f => (object)LibraryEntry(f)).ToList());
                case "importSticker":
                    {
                        string src = Util.Arg(a, 0);
                        if (!StickerExt.Contains(Path.GetExtension(src))) throw new Exception("Choose a PNG, JPG, WebP, GIF or SVG image");
                        return Reply.Of(LibraryEntry(Util.CopyInto(StickersDir, src)));
                    }
                case "removeSticker": { string f = Util.Arg(a, 0); if (Util.InsideDir(StickersDir, f)) Util.TryDelete(f); return Reply.Empty; }
                case "getLibrary":
                    {
                        string lib = Util.Arg(a, 0);
                        if (!Libraries.Contains(lib)) throw new Exception("Unknown library");
                        string text = Util.ReadJsonFile(Path.Combine(_userData, lib + ".json"));
                        return Reply.Raw(text ?? "[]");
                    }
                case "setLibrary":
                    {
                        string lib = Util.Arg(a, 0);
                        if (!Libraries.Contains(lib)) throw new Exception("Unknown library");
                        Util.WriteAtomic(Path.Combine(_userData, lib + ".json"), body);
                        return Reply.Empty;
                    }

                case "pickFolder":
                    {
                        string dir = OnUi(() => FolderPicker.Show(Handle));
                        if (string.IsNullOrEmpty(dir)) return Reply.Of(null);
                        dir = Path.GetFullPath(dir);
                        lock (_lock) _allowedDirs.Add(dir);
                        return Reply.Of(dir);
                    }
                case "freeName":
                    {
                        // A name in the chosen folder that does not overwrite anything already there.
                        string dir = Path.GetFullPath(Util.Arg(a, 0));
                        lock (_lock) if (!_allowedDirs.Contains(dir)) throw new Exception("Folder was not chosen in a dialog");
                        string fileName = Util.Arg(a, 1);
                        string ext = Path.GetExtension(fileName);
                        string stem = Regex.Replace(Path.GetFileNameWithoutExtension(fileName), "[\\\\/:*?\"<>|]+", "-");
                        string outPath = Path.Combine(dir, stem + ext);
                        for (int i = 2; File.Exists(outPath); i++) outPath = Path.Combine(dir, stem + " (" + i + ")" + ext);
                        return Reply.Of(outPath);
                    }

                case "saveRecording":
                    {
                        Directory.CreateDirectory(RecordingsDir);
                        string file = Path.Combine(RecordingsDir, Path.GetFileName(Util.Arg(a, 0)));
                        File.WriteAllBytes(file, body);
                        return Reply.Of(FileResult(file));
                    }

                case "saveDialog":
                    {
                        string defaultName = Util.Arg(a, 0), ext = Util.Arg(a, 1);
                        string chosen = OnUi(() =>
                        {
                            using (SaveFileDialog d = new SaveFileDialog())
                            {
                                d.FileName = Path.GetFileName(defaultName);
                                string dir = Path.GetDirectoryName(defaultName);
                                if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir)) d.InitialDirectory = dir;
                                d.Filter = ext.ToUpperInvariant() + "|*." + ext;
                                d.DefaultExt = ext;
                                d.AddExtension = true;
                                d.OverwritePrompt = true;
                                return d.ShowDialog(this) == DialogResult.OK ? d.FileName : null;
                            }
                        });
                        if (chosen == null) return Reply.Of(null);
                        lock (_lock) _allowedOutputs.Add(Path.GetFullPath(chosen));
                        return Reply.Of(chosen);
                    }
                case "writeFile":
                    {
                        string p = AssertOutput(Util.Arg(a, 0));
                        File.WriteAllBytes(p, body);
                        return Reply.Empty;
                    }
                // Streaming writes keep long exports out of memory.
                case "exportOpen":
                    {
                        string p = AssertOutput(Util.Arg(a, 0));
                        ExportFile f = new ExportFile();
                        f.Path = p;
                        f.Stream = new FileStream(p, FileMode.Create, FileAccess.Write, FileShare.Read);
                        lock (_lock) { int id = _nextExportId++; _exports[id] = f; return Reply.Of(id); }
                    }
                case "exportChunk":
                    {
                        int id = Util.ArgInt(a, 0);
                        long position = Util.ArgLong(a, 1);
                        ExportFile f;
                        lock (_lock) if (!_exports.TryGetValue(id, out f)) throw new Exception("Export file is not open");
                        lock (f) { f.Stream.Seek(position, SeekOrigin.Begin); f.Stream.Write(body, 0, body.Length); }
                        return Reply.Empty;
                    }
                case "exportClose":
                    {
                        int id = Util.ArgInt(a, 0);
                        bool discard = Util.ArgBool(a, 1);
                        ExportFile f;
                        lock (_lock) { if (!_exports.TryGetValue(id, out f)) return Reply.Empty; _exports.Remove(id); }
                        lock (f) f.Stream.Dispose();
                        if (discard) Util.TryDelete(f.Path);
                        return Reply.Empty;
                    }

                case "showInFolder":
                    Process.Start("explorer.exe", "/select,\"" + Util.Arg(a, 0) + "\"");
                    return Reply.Empty;

                case "getSettings":
                    {
                        string text = Util.ReadJsonFile(SettingsFile);
                        return Reply.Raw(text != null && text.TrimStart().StartsWith("{") ? text : "{}");
                    }
                case "saveSettings":
                    Directory.CreateDirectory(_userData);
                    Util.WriteAtomic(SettingsFile, body);
                    return Reply.Empty;

                case "ttsVoices": return Reply.Of(Speech.Voices());
                case "ttsSpeak":
                    {
                        Dictionary<string, object> req = Util.FromJson(Encoding.UTF8.GetString(body)) as Dictionary<string, object>;
                        if (req == null) throw new Exception("Nothing to say");
                        Directory.CreateDirectory(RecordingsDir);
                        string file = Path.Combine(RecordingsDir, "Speech-" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + ".wav");
                        double rate = 0;
                        if (req.ContainsKey("rate") && req["rate"] != null) double.TryParse(Convert.ToString(req["rate"], CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out rate);
                        Speech.Speak(Util.Str(req, "text"), Util.Str(req, "voice"), (int)Math.Max(-10, Math.Min(10, Math.Round(rate))), file);
                        return Reply.Of(FileResult(file));
                    }
                case "asrRecognizers": return Reply.Of(Speech.Recognizers());
                case "asrTranscribe":
                    {
                        string culture = Util.Arg(a, 0);
                        double seconds = Util.ArgDouble(a, 1);
                        string tmp = Path.Combine(Path.GetTempPath(), "floraleaf-asr-" + DateTime.Now.Ticks + ".wav");
                        File.WriteAllBytes(tmp, body);
                        try
                        {
                            return Reply.Of(Speech.Transcribe(tmp, culture, (p) => PostAsync("asr:progress", Math.Min(1.0, p / Math.Max(1.0, seconds)))));
                        }
                        finally { Util.TryDelete(tmp); }
                    }

                case "takeOpenFile":
                    {
                        // A .flproj file opened from Explorer (or passed on the command line).
                        string file = OnUi(() => { string f = _pendingOpenFile; _pendingOpenFile = null; return f; });
                        if (string.IsNullOrEmpty(file) || !File.Exists(file)) return Reply.Of(null);
                        Dictionary<string, object> r = new Dictionary<string, object>();
                        r["name"] = Path.GetFileName(file);
                        r["text"] = File.ReadAllText(file, Encoding.UTF8);
                        return Reply.Of(r);
                    }
            }
            if (!string.IsNullOrEmpty(_e2e)) return DispatchE2E(name, a);
            throw new Exception("Unknown call: " + name);
        }

        Dictionary<string, object> FileResult(string file)
        {
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["path"] = file;
            r["url"] = MediaUrl(file);
            return r;
        }

        Dictionary<string, object> LibraryEntry(string file)
        {
            Dictionary<string, object> r = FileResult(file);
            r["name"] = Path.GetFileNameWithoutExtension(file);
            return r;
        }

        Dictionary<string, object> FontEntry(string file)
        {
            Dictionary<string, object> r = LibraryEntry(file);
            string fallback = Regex.Replace(Path.GetFileNameWithoutExtension(file), "[-_]+", " ");
            r["family"] = FontNames.Read(File.ReadAllBytes(file), fallback);
            return r;
        }

        string AssertOutput(string file)
        {
            string p = Path.GetFullPath(file);
            lock (_lock)
            {
                if (_allowedOutputs.Contains(p)) return p;
                string dir = Path.GetDirectoryName(p);
                if (dir != null && _allowedDirs.Contains(dir)) return p;
            }
            throw new Exception("Output path was not chosen in a save dialog");
        }

        string ListProjects()
        {
            Directory.CreateDirectory(ProjectsDir);
            List<string> items = new List<string>();
            foreach (string file in Directory.GetFiles(ProjectsDir, "*.json"))
            {
                // Falls back to the backup when the main copy is damaged.
                string text = Util.ReadJsonFile(file) ?? Util.ReadJsonFile(file + ".bak");
                if (text != null) items.Add(text);
            }
            return "[" + string.Join(",", items) + "]";
        }

        void SaveProject(string id, byte[] json)
        {
            Directory.CreateDirectory(ProjectsDir);
            string file = Path.Combine(ProjectsDir, id + ".json");
            File.WriteAllBytes(file + ".tmp", json);
            // Keep the previous good copy, so a crash mid-write can never lose the project.
            if (File.Exists(file)) try { File.Copy(file, file + ".bak", true); } catch { }
            Util.Replace(file + ".tmp", file);
        }

        // ---- Smoke and end-to-end test runs --------------------------------------------

        async Task StartConsoleCapture()
        {
            _wv.GetDevToolsProtocolEventReceiver("Runtime.consoleAPICalled").DevToolsProtocolEventReceived += (o, ev) =>
            {
                try
                {
                    Dictionary<string, object> d = (Dictionary<string, object>)Util.FromJson(ev.ParameterObjectAsJson);
                    string type = Util.Str(d, "type");
                    string level = type == "error" ? "error" : type == "warning" ? "warning" : type == "debug" ? "debug" : "info";
                    List<string> parts = new List<string>();
                    foreach (object arg in (System.Collections.IEnumerable)d["args"])
                    {
                        Dictionary<string, object> x = (Dictionary<string, object>)arg;
                        if (x.ContainsKey("value")) parts.Add(x["value"] is string ? (string)x["value"] : Util.ToJson(x["value"]));
                        else parts.Add(Util.Str(x, "description"));
                    }
                    Console.WriteLine("[renderer:" + level + "] " + string.Join(" ", parts));
                }
                catch { }
            };
            _wv.GetDevToolsProtocolEventReceiver("Runtime.exceptionThrown").DevToolsProtocolEventReceived += (o, ev) =>
            {
                try
                {
                    Dictionary<string, object> d = (Dictionary<string, object>)((Dictionary<string, object>)Util.FromJson(ev.ParameterObjectAsJson))["exceptionDetails"];
                    string text = Util.Str(d, "text");
                    if (d.ContainsKey("exception")) text += " " + Util.Str((Dictionary<string, object>)d["exception"], "description");
                    Console.WriteLine("[renderer:error] " + text);
                }
                catch { }
            };
            await _wv.CallDevToolsProtocolMethodAsync("Runtime.enable", "{}");
        }

        /// <summary>Evaluate a script in the page, waiting for a returned promise.</summary>
        async Task<string> Evaluate(string code)
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p["expression"] = code;
            p["awaitPromise"] = true;
            p["returnByValue"] = true;
            string res = await _wv.CallDevToolsProtocolMethodAsync("Runtime.evaluate", Util.ToJson(p));
            Dictionary<string, object> d = (Dictionary<string, object>)Util.FromJson(res);
            if (d.ContainsKey("exceptionDetails"))
            {
                Dictionary<string, object> ex = (Dictionary<string, object>)d["exceptionDetails"];
                string msg = ex.ContainsKey("exception") ? Util.Str((Dictionary<string, object>)ex["exception"], "description") : Util.Str(ex, "text");
                throw new Exception(msg);
            }
            Dictionary<string, object> r = (Dictionary<string, object>)d["result"];
            return r.ContainsKey("value") ? Util.ToJson(r["value"]) : "undefined";
        }

        async void RunSmoke()
        {
            await Task.Delay(2500);
            try
            {
                if (!string.IsNullOrEmpty(_e2e))
                {
                    if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("FLORALEAF_E2E_MINIMIZE")))
                    {
                        WindowState = FormWindowState.Minimized;
                        await Task.Delay(800);
                    }
                    string media = Util.ToJson(Environment.GetEnvironmentVariable("FLORALEAF_E2E_MEDIA") ?? "");
                    string code = "window.__e2eMedia=" + media + ";\n" + File.ReadAllText(_e2e, Encoding.UTF8);
                    try { Console.WriteLine("E2E " + await Evaluate(code)); }
                    catch (Exception ex) { Console.WriteLine("E2E-FAILED " + ex.Message); }
                }
                else
                {
                    Console.WriteLine("SMOKE " + await Evaluate(SmokeScript));
                }
            }
            catch (Exception ex) { Console.WriteLine("SMOKE-FAILED " + ex.Message); ExitCode = 1; }
            Quit();
        }

        const string SmokeScript = @"(async () => ({
  title: document.title,
  root: document.getElementById('root').children.length,
  text: document.body.innerText.slice(0, 200),
  webgl2: !!document.createElement('canvas').getContext('webgl2'),
  desktop: !!window.floraleaf,
  worklet: await new AudioContext().audioWorklet.addModule(URL.createObjectURL(new Blob(['registerProcessor(""x"",class extends AudioWorkletProcessor{process(){return true}})'], { type: 'text/javascript' }))).then(() => true).catch((e) => e.message),
  networkBlocked: await fetch('https://example.com/').then(() => false).catch(() => true),
  wasmAllowed: await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => true).catch((e) => e.message),
  bundledAssets: Object.fromEntries(await Promise.all(['./fonts/fonts.json', './models/selfie_segmenter.tflite', './models/face_detector.tflite', './mediapipe/vision_wasm_internal.wasm', './mediapipe/vision_wasm_internal.js']
    .map(async (u) => [u, await fetch(u).then((r) => (r.ok ? r.arrayBuffer().then((b) => b.byteLength) : 'HTTP ' + r.status)).catch((e) => e.message)]))),
  fontsLoaded: await document.fonts.ready.then(() => document.fonts.check('48px ""Bebas Neue""')),
  h264: await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30 }).then(r => r.supported).catch(() => false),
  vp9: await VideoEncoder.isConfigSupported({ codec: 'vp09.00.40.08', width: 1280, height: 720, bitrate: 4e6, framerate: 30 }).then(r => r.supported).catch(() => false),
  aac: await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }).then(r => r.supported).catch(() => false),
  opus: await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }).then(r => r.supported).catch(() => false),
}))()";

        Reply DispatchE2E(string name, object[] a)
        {
            switch (name)
            {
                case "e2eShot":
                    {
                        string file = Path.Combine(Environment.GetEnvironmentVariable("FLORALEAF_SHOTS") ?? Path.GetTempPath(), Util.Arg(a, 0) + ".png");
                        Task t = OnUi(() => CaptureTo(file));
                        t.Wait();
                        return Reply.Empty;
                    }
                case "e2eKey":
                    {
                        string key = Util.Arg(a, 0);
                        List<string> mods = new List<string>();
                        if (a.Length > 1 && a[1] is System.Collections.IEnumerable)
                            foreach (object o in (System.Collections.IEnumerable)a[1]) mods.Add(Convert.ToString(o).ToLowerInvariant());
                        Task t = OnUi(() => SendKey(key, mods));
                        t.Wait();
                        return Reply.Empty;
                    }
                case "e2eAllowOutput": lock (_lock) _allowedOutputs.Add(Path.GetFullPath(Util.Arg(a, 0))); return Reply.Empty;
                case "e2eAllowDir":
                    {
                        string dir = Path.GetFullPath(Util.Arg(a, 0));
                        Directory.CreateDirectory(dir);
                        lock (_lock) _allowedDirs.Add(dir);
                        return Reply.Empty;
                    }
                case "e2eCloseWindow":
                    // Ask the window to close the way the user would, so the save-on-exit path runs.
                    Task.Delay(50).ContinueWith(_ => { try { BeginInvoke((Action)Close); } catch { } });
                    return Reply.Empty;
            }
            throw new Exception("Unknown call: " + name);
        }

        async Task CaptureTo(string file)
        {
            using (FileStream fs = new FileStream(file, FileMode.Create))
                await _wv.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
        }

        async Task SendKey(string key, List<string> mods)
        {
            int flags = 0;
            foreach (string m in mods)
            {
                if (m == "alt") flags |= 1;
                else if (m == "control" || m == "ctrl" || m == "commandorcontrol") flags |= 2;
                else if (m == "meta" || m == "cmd" || m == "command") flags |= 4;
                else if (m == "shift") flags |= 8;
            }
            int vk; string k, code;
            Util.KeyInfo(key, out vk, out k, out code);
            Dictionary<string, object> ev = new Dictionary<string, object>();
            ev["type"] = "rawKeyDown";
            ev["modifiers"] = flags;
            ev["windowsVirtualKeyCode"] = vk;
            ev["key"] = k;
            ev["code"] = code;
            await _wv.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", Util.ToJson(ev));
            if (k.Length == 1 && (flags & 7) == 0)
            {
                ev["type"] = "char";
                ev["text"] = k;
                await _wv.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", Util.ToJson(ev));
                ev.Remove("text");
            }
            ev["type"] = "keyUp";
            await _wv.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", Util.ToJson(ev));
        }
    }

    /// <summary>A large file served whole; its handle closes as soon as it has been read.</summary>
    sealed class ClosingFileStream : Stream
    {
        FileStream _fs;
        readonly long _length;
        public ClosingFileStream(string file)
        {
            _fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);
            _length = _fs.Length;
        }
        long _pos;
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return _length; } }
        public override long Position { get { return _pos; } set { Seek(value, SeekOrigin.Begin); } }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (_fs == null) return 0;
            int n = _fs.Read(buffer, offset, count);
            _pos += n;
            if (n == 0 || _pos >= _length) { _fs.Dispose(); _fs = null; }
            return n;
        }
        public override long Seek(long offset, SeekOrigin origin)
        {
            long target = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? _pos + offset : _length + offset;
            if (_fs == null)
            {
                if (target == _pos) return _pos;
                throw new IOException("Stream is closed");
            }
            _pos = _fs.Seek(target, SeekOrigin.Begin);
            return _pos;
        }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
        protected override void Dispose(bool disposing) { if (_fs != null) { _fs.Dispose(); _fs = null; } base.Dispose(disposing); }
    }

    /// <summary>Windows' own offline speech (System.Speech), in-process.</summary>
    static class Speech
    {
        public static List<object> Voices()
        {
            List<object> list = new List<object>();
            using (SpeechSynthesizer s = new SpeechSynthesizer())
                foreach (InstalledVoice v in s.GetInstalledVoices())
                {
                    if (!v.Enabled) continue;
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["name"] = v.VoiceInfo.Name;
                    d["culture"] = v.VoiceInfo.Culture.Name;
                    d["gender"] = v.VoiceInfo.Gender.ToString();
                    list.Add(d);
                }
            return list;
        }

        public static void Speak(string text, string voice, int rate, string file)
        {
            using (SpeechSynthesizer s = new SpeechSynthesizer())
            {
                if (!string.IsNullOrEmpty(voice))
                {
                    if (!s.GetInstalledVoices().Any(v => v.Enabled && v.VoiceInfo.Name == voice))
                        throw new Exception("The voice \"" + voice + "\" is not installed");
                    s.SelectVoice(voice);
                }
                s.Rate = rate;
                s.Volume = 100;
                s.SetOutputToWaveFile(file, new SpeechAudioFormatInfo(48000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
                s.Speak(text ?? "");
                s.SetOutputToNull();
            }
        }

        public static List<object> Recognizers()
        {
            List<object> list = new List<object>();
            foreach (RecognizerInfo r in SpeechRecognitionEngine.InstalledRecognizers())
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["name"] = r.Name;
                d["culture"] = r.Culture.Name;
                list.Add(d);
            }
            return list;
        }

        /// <summary>Offline dictation over a 16 kHz mono WAV, with word timings.</summary>
        public static List<object> Transcribe(string wav, string culture, Action<double> progress)
        {
            if (!SpeechRecognitionEngine.InstalledRecognizers().Any(r => r.Culture.Name == culture))
                throw new Exception("No offline speech recogniser for " + culture + " is installed in Windows");
            List<object> phrases = new List<object>();
            using (SpeechRecognitionEngine e = new SpeechRecognitionEngine(new CultureInfo(culture)))
            {
                e.LoadGrammar(new DictationGrammar());
                e.SetInputToWaveFile(wav);
                e.InitialSilenceTimeout = TimeSpan.FromHours(4);
                e.BabbleTimeout = TimeSpan.FromHours(4);
                e.EndSilenceTimeout = TimeSpan.FromSeconds(0.4);
                // The engine's own position stays at zero for file input, and asking again after
                // the end throws, so progress comes from each result's end time and a throw means done.
                int nulls = 0;
                while (true)
                {
                    RecognitionResult r;
                    try { r = e.Recognize(); } catch { break; }
                    if (r == null) { if (++nulls >= 3) break; continue; }
                    nulls = 0;
                    List<object> words = new List<object>();
                    foreach (RecognizedWordUnit w in r.Words)
                    {
                        try
                        {
                            RecognizedAudio a = r.GetAudioForWordRange(w, w);
                            Dictionary<string, object> wd = new Dictionary<string, object>();
                            wd["t"] = w.Text;
                            wd["s"] = a.AudioPosition.TotalSeconds;
                            wd["d"] = a.Duration.TotalSeconds;
                            words.Add(wd);
                        }
                        catch { }
                    }
                    Dictionary<string, object> p = new Dictionary<string, object>();
                    p["text"] = r.Text;
                    p["start"] = r.Audio.AudioPosition.TotalSeconds;
                    p["dur"] = r.Audio.Duration.TotalSeconds;
                    p["conf"] = (double)r.Confidence;
                    p["words"] = words;
                    phrases.Add(p);
                    progress((r.Audio.AudioPosition + r.Audio.Duration).TotalSeconds);
                }
            }
            return phrases;
        }
    }

    /// <summary>
    /// Read the full name (or family name) from a TrueType/OpenType 'name' table, so an
    /// imported font shows up as "Roboto Bold" rather than its file name. WOFF files are
    /// compressed, so they fall back to the file name.
    /// </summary>
    static class FontNames
    {
        static int U16(byte[] b, int o) { return (b[o] << 8) | b[o + 1]; }
        static long U32(byte[] b, int o) { return ((long)b[o] << 24) | ((long)b[o + 1] << 16) | ((long)b[o + 2] << 8) | b[o + 3]; }

        public static string Read(byte[] buf, string fallback)
        {
            try
            {
                string tag = Encoding.ASCII.GetString(buf, 0, 4);
                if (tag == "wOFF" || tag == "wOF2") return fallback;
                int numTables = U16(buf, 4);
                int nameOffset = -1;
                for (int i = 0; i < numTables; i++)
                {
                    int rec = 12 + i * 16;
                    if (Encoding.ASCII.GetString(buf, rec, 4) == "name") { nameOffset = (int)U32(buf, rec + 8); break; }
                }
                if (nameOffset < 0) return fallback;
                int count = U16(buf, nameOffset + 2);
                int strings = nameOffset + U16(buf, nameOffset + 4);
                Dictionary<int, string> found = new Dictionary<int, string>();
                Dictionary<int, int> platformOf = new Dictionary<int, int>();
                for (int i = 0; i < count; i++)
                {
                    int r = nameOffset + 6 + i * 12;
                    int platform = U16(buf, r), nameId = U16(buf, r + 6);
                    int len = U16(buf, r + 8), off = strings + U16(buf, r + 10);
                    if (nameId != 1 && nameId != 4) continue;
                    string s = "";
                    if (platform == 3 || platform == 0) { StringBuilder sb = new StringBuilder(); for (int j = 0; j + 1 < len; j += 2) sb.Append((char)U16(buf, off + j)); s = sb.ToString(); }
                    else if (platform == 1) s = Encoding.GetEncoding(28591).GetString(buf, off, len);
                    s = Regex.Replace(s, "[\\u0000-\\u001f\"\\\\]", "").Trim();
                    if (s != "" && (!found.ContainsKey(nameId) || platform == 3)) { found[nameId] = s; platformOf[nameId] = platform; }
                }
                string name = found.ContainsKey(4) ? found[4] : found.ContainsKey(1) ? found[1] : fallback;
                return name.Length > 80 ? name.Substring(0, 80) : name;
            }
            catch { return fallback; }
        }
    }

    static class Util
    {
        static JavaScriptSerializer Json()
        {
            JavaScriptSerializer j = new JavaScriptSerializer();
            j.MaxJsonLength = int.MaxValue;
            j.RecursionLimit = 4096;
            return j;
        }
        public static string ToJson(object o) { return Json().Serialize(o); }
        public static object FromJson(string s) { return Json().DeserializeObject(s); }

        public static string Message(Exception e)
        {
            AggregateException ag = e as AggregateException;
            if (ag != null) e = ag.Flatten().InnerExceptions.FirstOrDefault() ?? e;
            return e.Message;
        }

        public static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : "";
        }
        public static string Arg(object[] a, int i) { return i < a.Length && a[i] != null ? Convert.ToString(a[i], CultureInfo.InvariantCulture) : ""; }
        public static double ArgDouble(object[] a, int i) { return i < a.Length && a[i] != null ? Convert.ToDouble(a[i], CultureInfo.InvariantCulture) : 0; }
        public static int ArgInt(object[] a, int i) { return (int)ArgDouble(a, i); }
        public static long ArgLong(object[] a, int i) { return (long)ArgDouble(a, i); }
        public static bool ArgBool(object[] a, int i) { return i < a.Length && a[i] is bool && (bool)a[i]; }

        public static string SafeId(string id) { return Regex.Replace(id ?? "", "[^a-zA-Z0-9_-]", ""); }

        public static string ToBase64Url(string s)
        {
            return Convert.ToBase64String(Encoding.UTF8.GetBytes(s)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }
        public static string FromBase64Url(string s)
        {
            s = s.Replace('-', '+').Replace('_', '/');
            while (s.Length % 4 != 0) s += "=";
            return Encoding.UTF8.GetString(Convert.FromBase64String(s));
        }

        /// <summary>The file's text if it holds valid JSON, otherwise null.</summary>
        public static string ReadJsonFile(string file)
        {
            try
            {
                if (!File.Exists(file)) return null;
                string text = File.ReadAllText(file, Encoding.UTF8);
                FromJson(text);
                return text;
            }
            catch { return null; }
        }

        public static void WriteAtomic(string file, byte[] data)
        {
            File.WriteAllBytes(file + ".tmp", data);
            Replace(file + ".tmp", file);
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool MoveFileEx(string from, string to, int flags);
        public static void Replace(string from, string to)
        {
            if (!MoveFileEx(from, to, 1 /* REPLACE_EXISTING */ | 8 /* WRITE_THROUGH */))
                throw new IOException("Could not save " + Path.GetFileName(to) + " (error " + Marshal.GetLastWin32Error() + ")");
        }

        public static void TryDelete(string file) { try { if (File.Exists(file)) File.Delete(file); } catch { } }

        public static bool InsideDir(string dir, string file)
        {
            try
            {
                string d = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
                return Path.GetFullPath(file).StartsWith(d, StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        public static List<string> ListLibrary(string dir, HashSet<string> exts)
        {
            Directory.CreateDirectory(dir);
            return Directory.GetFiles(dir).Where(f => exts.Contains(Path.GetExtension(f))).OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
        }

        /// <summary>Copy a file into one of the library folders without overwriting another file.</summary>
        public static string CopyInto(string dir, string src)
        {
            Directory.CreateDirectory(dir);
            string ext = Path.GetExtension(src);
            string stem = Regex.Replace(Path.GetFileNameWithoutExtension(src), @"[^\w .()-]+", "-");
            if (stem.Length > 60) stem = stem.Substring(0, 60);
            if (stem == "") stem = "file";
            string dest = Path.Combine(dir, stem + ext);
            long size = new FileInfo(src).Length;
            for (int i = 2; File.Exists(dest); i++)
            {
                // The same file imported twice is reused rather than copied again.
                if (new FileInfo(dest).Length == size) return dest;
                dest = Path.Combine(dir, stem + " (" + i + ")" + ext);
            }
            File.Copy(src, dest);
            return dest;
        }

        public static void KeyInfo(string key, out int vk, out string k, out string code)
        {
            string up = key.ToUpperInvariant();
            if (key.Length == 1)
            {
                char c = up[0];
                vk = c;
                k = key.ToLowerInvariant();
                code = char.IsDigit(c) ? "Digit" + c : char.IsLetter(c) ? "Key" + c : key;
                if (c == ' ') { vk = 32; k = " "; code = "Space"; }
                return;
            }
            Dictionary<string, int> named = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
            {
                { "Backspace", 8 }, { "Tab", 9 }, { "Enter", 13 }, { "Return", 13 }, { "Escape", 27 }, { "Esc", 27 }, { "Space", 32 },
                { "PageUp", 33 }, { "PageDown", 34 }, { "End", 35 }, { "Home", 36 }, { "Left", 37 }, { "Up", 38 }, { "Right", 39 },
                { "Down", 40 }, { "Insert", 45 }, { "Delete", 46 },
            };
            Dictionary<string, string> keyName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { "Return", "Enter" }, { "Esc", "Escape" }, { "Space", " " }, { "Left", "ArrowLeft" }, { "Up", "ArrowUp" },
                { "Right", "ArrowRight" }, { "Down", "ArrowDown" },
            };
            string bare = up.StartsWith("ARROW") ? key.Substring(5) : key;
            if (named.TryGetValue(bare, out vk))
            {
                if (!keyName.TryGetValue(bare, out k)) k = key;
                code = k == " " ? "Space" : k;
                return;
            }
            int f;
            if (up.StartsWith("F") && int.TryParse(up.Substring(1), out f)) { vk = 0x6F + f; k = up; code = up; return; }
            vk = 0; k = key; code = key;
        }
    }

    /// <summary>The modern Windows folder picker (IFileOpenDialog in folder mode).</summary>
    static class FolderPicker
    {
        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogRCW { }

        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr parent);
            void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
            void SetFileTypeIndex(uint iFileType);
            void GetFileTypeIndex(out uint piFileType);
            void Advise(IntPtr pfde, out uint pdwCookie);
            void Unadvise(uint dwCookie);
            void SetOptions(uint fos);
            void GetOptions(out uint pfos);
            void SetDefaultFolder(IShellItem psi);
            void SetFolder(IShellItem psi);
            void GetFolder(out IShellItem ppsi);
            void GetCurrentSelection(out IShellItem ppsi);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
            void GetResult(out IShellItem ppsi);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItem
        {
            void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
            void GetParent(out IShellItem ppsi);
            void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        }

        public static string Show(IntPtr owner)
        {
            IFileDialog dlg = (IFileDialog)new FileOpenDialogRCW();
            try
            {
                uint opts;
                dlg.GetOptions(out opts);
                dlg.SetOptions(opts | 0x20 /* PICKFOLDERS */ | 0x40 /* FORCEFILESYSTEM */ | 0x800 /* PATHMUSTEXIST */);
                if (dlg.Show(owner) != 0) return null;
                IShellItem item;
                dlg.GetResult(out item);
                string path;
                item.GetDisplayName(0x80058000 /* SIGDN_FILESYSPATH */, out path);
                Marshal.ReleaseComObject(item);
                return path;
            }
            finally { Marshal.ReleaseComObject(dlg); }
        }
    }

    static class Native
    {
        public const int WM_NCCALCSIZE = 0x0083, WM_DPICHANGED = 0x02E0;
        public const int GWL_STYLE = -16;
        public const int WS_CAPTION = 0x00C00000, WS_THICKFRAME = 0x00040000;
        public const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_FRAMECHANGED = 0x20;

        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        public struct NCCALCSIZE_PARAMS { public RECT rgrc0, rgrc1, rgrc2; public IntPtr lppos; }

        [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hwnd, int index, int value);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
        [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int index, uint dpi);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        public static int DpiOf(IntPtr hwnd)
        {
            try { int d = (int)GetDpiForWindow(hwnd); return d > 0 ? d : 96; } catch { return 96; }
        }

        public static int FrameThickness(IntPtr hwnd)
        {
            try
            {
                uint dpi = (uint)DpiOf(hwnd);
                return GetSystemMetricsForDpi(33 /* SM_CYSIZEFRAME */, dpi) + GetSystemMetricsForDpi(92 /* SM_CXPADDEDBORDER */, dpi);
            }
            catch { return GetSystemMetrics(33) + GetSystemMetrics(92); }
        }

        public static void RefreshFrame(IntPtr hwnd)
        {
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
    }
}
