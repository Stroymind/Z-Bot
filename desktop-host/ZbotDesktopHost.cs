using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ZbotDesktop
{
    internal static class NativeWin32
    {
        [DllImport("dwmapi.dll")]
        internal static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        internal static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll")]
        internal static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll")]
        internal static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [StructLayout(LayoutKind.Sequential)]
        internal struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        internal static IntPtr CreateKillOnCloseJob()
        {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) return IntPtr.Zero;
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = 0x2000;
            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(job, 9, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
            return job;
        }
    }

    public sealed class MainWindow : Form
    {
        private readonly WebView2 webView;
        private readonly bool readerOnly;
        private Process bridgeProcess;
        private IntPtr jobHandle;
        private int serverPort = 8787;
        private bool miniMode = false;
        private Rectangle savedBounds;

        public MainWindow(bool isReaderOnly)
        {
            readerOnly = isReaderOnly;
            Text = readerOnly ? "Zbot Reader" : "Zbot";
            Width = readerOnly ? 1160 : 1280;
            Height = readerOnly ? 800 : 820;
            MinimumSize = new Size(380, 520);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = readerOnly ? Color.FromArgb(250, 249, 246) : Color.FromArgb(16, 17, 21);

            string iconPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "zbot.ico");
            if (File.Exists(iconPath))
            {
                try { Icon = new Icon(iconPath); } catch { }
            }

            webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = BackColor
            };
            Controls.Add(webView);

            HandleCreated += (s, e) =>
            {
                int dark = readerOnly ? 0 : 1;
                try { NativeWin32.DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)); } catch { }
            };

            Load += async (s, e) => await InitializeAsync();
            FormClosed += (s, e) => CleanupServer();
        }

        private void SetMiniMode(bool enable)
        {
            if (miniMode == enable) return;
            miniMode = enable;
            if (miniMode)
            {
                savedBounds = Bounds;
                TopMost = true;
                Width = 420;
                Height = 680;
                var wa = Screen.FromControl(this).WorkingArea;
                Left = Math.Max(wa.Left + 16, wa.Right - Width - 20);
                Top = Math.Max(wa.Top + 16, wa.Bottom - Height - 24);
            }
            else
            {
                TopMost = false;
                if (savedBounds.Width >= 600 && savedBounds.Height >= 480)
                {
                    Bounds = savedBounds;
                }
                else
                {
                    Width = readerOnly ? 1160 : 1280;
                    Height = readerOnly ? 800 : 820;
                }
            }
        }

        private static string FindNodeExecutable()
        {
            string[] candidates = new[]
            {
                @"D:\node.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(Path.PathSeparator))
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try
                {
                    string p = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            return "node.exe";
        }

        private static bool IsZbotServerAlive(int port)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/v1/subscriptions");
                req.Timeout = 450;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private static int PickPort(int preferred)
        {
            try
            {
                var listener = new TcpListener(IPAddress.Loopback, preferred);
                listener.Start();
                listener.Stop();
                return preferred;
            }
            catch
            {
                var listener = new TcpListener(IPAddress.Loopback, 0);
                listener.Start();
                int p = ((IPEndPoint)listener.LocalEndpoint).Port;
                listener.Stop();
                return p;
            }
        }

        private async Task EnsureServerStartedAsync()
        {
            if (IsZbotServerAlive(8787))
            {
                serverPort = 8787;
                return;
            }
            serverPort = PickPort(8787);
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string scriptPath = Path.Combine(baseDir, "app", "scripts", "ai-bridge.mjs");
            if (!File.Exists(scriptPath))
            {
                scriptPath = Path.GetFullPath(Path.Combine(baseDir, "..", "Zone", "scripts", "ai-bridge.mjs"));
            }
            if (!File.Exists(scriptPath)) return;

            string nodeExe = FindNodeExecutable();
            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + scriptPath + "\" --desktop",
                WorkingDirectory = Path.GetDirectoryName(Path.GetDirectoryName(scriptPath)),
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };
            psi.EnvironmentVariables["PORT"] = serverPort.ToString();
            psi.EnvironmentVariables["ZBOT_DESKTOP"] = "1";

            jobHandle = NativeWin32.CreateKillOnCloseJob();
            bridgeProcess = Process.Start(psi);
            if (bridgeProcess != null && jobHandle != IntPtr.Zero)
            {
                try { NativeWin32.AssignProcessToJobObject(jobHandle, bridgeProcess.Handle); } catch { }
            }

            for (int i = 0; i < 40; i++)
            {
                if (IsZbotServerAlive(serverPort)) break;
                await Task.Delay(120);
            }
        }

        private async Task InitializeAsync()
        {
            await EnsureServerStartedAsync();
            string userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ZbotDesktop",
                "WebView2"
            );
            Directory.CreateDirectory(userDataDir);
            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await webView.EnsureCoreWebView2Async(env);
            webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            webView.CoreWebView2.WebMessageReceived += (s, ev) =>
            {
                try
                {
                    string msg = ev.TryGetWebMessageAsString();
                    if (msg == "mini:toggle") BeginInvoke((Action)(() => SetMiniMode(!miniMode)));
                    else if (msg == "mini:on") BeginInvoke((Action)(() => SetMiniMode(true)));
                    else if (msg == "mini:off") BeginInvoke((Action)(() => SetMiniMode(false)));
                }
                catch { }
            };
            await webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("window.ZbotNativeDesktop = true;");
            string query = readerOnly ? "?desktop=1&reader=1" : "?desktop=1";
            webView.CoreWebView2.Navigate("http://127.0.0.1:" + serverPort + "/" + query);
        }

        private void CleanupServer()
        {
            try
            {
                if (bridgeProcess != null && !bridgeProcess.HasExited)
                {
                    bridgeProcess.Kill();
                }
            }
            catch { }
        }

        [STAThread]
        public static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string exeName = Path.GetFileNameWithoutExtension(Application.ExecutablePath) ?? "";
            bool isReader = exeName.IndexOf("Reader", StringComparison.OrdinalIgnoreCase) >= 0;
            if (args != null)
            {
                foreach (string a in args)
                {
                    if (string.Equals(a, "--reader", StringComparison.OrdinalIgnoreCase)) isReader = true;
                }
            }
            Application.Run(new MainWindow(isReader));
        }
    }
}
