// Windows GUI helper for agy-theme-pure file context menu actions.
// Uses Win32 foreground activation + Shell APIs so Explorer, Open With, Save As,
// and launched apps appear immediately in the foreground instead of flashing on the taskbar.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace AgyFileHelper
{
    internal static class Native
    {
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        public const int SW_SHOW = 5;
        public const int SW_RESTORE = 9;
        public const uint ASFW_ANY = 0xFFFFFFFF;
        public const byte VK_MENU = 0x12;
        public const uint KEYEVENTF_KEYUP = 0x0002;
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_SHOWWINDOW = 0x0040;
        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

        public const int OAIF_ALLOW_REGISTRATION = 0x0001;
        public const int OAIF_REGISTER_EXT = 0x0002;
        public const int OAIF_EXEC = 0x0004;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct OPENASINFO
        {
            [MarshalAs(UnmanagedType.LPWStr)]
            public string pcszFile;
            [MarshalAs(UnmanagedType.LPWStr)]
            public string pcszClass;
            public int oaifInFlags;
        }

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr SetActiveWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll")]
        public static extern bool AllowSetForegroundWindow(uint dwProcessId);

        [DllImport("user32.dll")]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr ILCreateFromPathW(string pszPath);

        [DllImport("shell32.dll")]
        public static extern void ILFree(IntPtr pidl);

        [DllImport("shell32.dll")]
        public static extern int SHOpenFolderAndSelectItems(IntPtr pidlFolder, uint cidl, IntPtr apidl, uint dwFlags);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        public static extern int SHOpenWithDialog(IntPtr hwndParent, ref OPENASINFO oai);

        public static string GetClass(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(256);
            GetClassName(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        public static string GetTitle(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(512);
            GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        public static HashSet<IntPtr> SnapshotVisibleWindows()
        {
            HashSet<IntPtr> set = new HashSet<IntPtr>();
            EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                if (IsWindowVisible(h)) set.Add(h);
                return true;
            }, IntPtr.Zero);
            return set;
        }

        public static List<IntPtr> FindExplorerWindows()
        {
            List<IntPtr> list = new List<IntPtr>();
            EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                if (IsWindowVisible(h) && GetClass(h) == "CabinetWClass")
                {
                    list.Add(h);
                }
                return true;
            }, IntPtr.Zero);
            return list;
        }

        public static void ForceForeground(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
            if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
            else ShowWindow(hwnd, SW_SHOW);

            IntPtr fg = GetForegroundWindow();
            if (fg == hwnd) return;

            uint fgPid;
            uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
            uint targetPid;
            uint targetTid = GetWindowThreadProcessId(hwnd, out targetPid);
            uint curTid = GetCurrentThreadId();

            bool attachedFg = false;
            bool attachedTarget = false;
            try
            {
                if (fgTid != 0 && fgTid != curTid) attachedFg = AttachThreadInput(curTid, fgTid, true);
                if (targetTid != 0 && targetTid != curTid && targetTid != fgTid) attachedTarget = AttachThreadInput(curTid, targetTid, true);

                AllowSetForegroundWindow(ASFW_ANY);
                BringWindowToTop(hwnd);
                SetForegroundWindow(hwnd);

                if (GetForegroundWindow() != hwnd)
                {
                    // Fallback: neutral Alt tap + brief TopMost toggle overcomes Windows foreground lock.
                    keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
                    keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                    BringWindowToTop(hwnd);
                    SetForegroundWindow(hwnd);
                    SetActiveWindow(hwnd);
                }
            }
            finally
            {
                if (attachedTarget) AttachThreadInput(curTid, targetTid, false);
                if (attachedFg) AttachThreadInput(curTid, fgTid, false);
            }
        }
    }

    internal static class Program
    {
        private static Form CreateForegroundProxy(bool centerOnScreen = false)
        {
            Form proxy = new Form();
            proxy.FormBorderStyle = FormBorderStyle.None;
            proxy.ShowInTaskbar = false;
            if (centerOnScreen)
            {
                proxy.StartPosition = FormStartPosition.CenterScreen;
            }
            else
            {
                proxy.StartPosition = FormStartPosition.Manual;
                proxy.Location = new Point(-32000, -32000);
            }
            proxy.Size = new Size(1, 1);
            proxy.Opacity = 0.0;
            proxy.TopMost = true;
            proxy.Show();
            Native.ForceForeground(proxy.Handle);
            Native.AllowSetForegroundWindow(Native.ASFW_ANY);
            Application.DoEvents();
            return proxy;
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            if (arg.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return arg;
            StringBuilder sb = new StringBuilder();
            sb.Append('"');
            int backslashes = 0;
            for (int i = 0; i < arg.Length; i++)
            {
                char c = arg[i];
                if (c == '\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    if (backslashes > 0)
                    {
                        sb.Append('\\', backslashes);
                        backslashes = 0;
                    }
                    sb.Append(c);
                }
            }
            if (backslashes > 0) sb.Append('\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        private static void FocusNewWindow(HashSet<IntPtr> before, IntPtr ignoreHwnd, int timeoutMs, Func<IntPtr, bool> matcher)
        {
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                IntPtr found = IntPtr.Zero;
                Native.EnumWindows(delegate(IntPtr h, IntPtr l)
                {
                    if (h == ignoreHwnd || !Native.IsWindowVisible(h)) return true;
                    if (!before.Contains(h) && (matcher == null || matcher(h)))
                    {
                        found = h;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);

                if (found != IntPtr.Zero)
                {
                    Native.ForceForeground(found);
                    return;
                }
                Thread.Sleep(35);
            }
        }

        private static int DoReveal(string targetPath)
        {
            bool isDir = Directory.Exists(targetPath);
            string folderPath = isDir ? targetPath : Path.GetDirectoryName(targetPath);
            string folderName = Path.GetFileName((folderPath ?? string.Empty).TrimEnd('\\', '/'));

            List<IntPtr> beforeExplorer = Native.FindExplorerWindows();
            HashSet<IntPtr> beforeSet = new HashSet<IntPtr>(beforeExplorer);

            using (Form proxy = CreateForegroundProxy())
            {
                if (isDir)
                {
                    ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", QuoteArg(targetPath));
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }
                else
                {
                    IntPtr pidl = Native.ILCreateFromPathW(targetPath);
                    if (pidl != IntPtr.Zero)
                    {
                        try
                        {
                            int hr = Native.SHOpenFolderAndSelectItems(pidl, 0, IntPtr.Zero, 0);
                            if (hr != 0)
                            {
                                ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", "/select," + QuoteArg(targetPath));
                                psi.UseShellExecute = false;
                                Process.Start(psi);
                            }
                        }
                        finally
                        {
                            Native.ILFree(pidl);
                        }
                    }
                    else
                    {
                        ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", "/select," + QuoteArg(targetPath));
                        psi.UseShellExecute = false;
                        Process.Start(psi);
                    }
                }

                // Wait for a new Explorer window, or match an existing Explorer window showing the same folder.
                Stopwatch sw = Stopwatch.StartNew();
                IntPtr targetHwnd = IntPtr.Zero;
                while (sw.ElapsedMilliseconds < 2500)
                {
                    List<IntPtr> current = Native.FindExplorerWindows();
                    for (int i = 0; i < current.Count; i++)
                    {
                        if (!beforeSet.Contains(current[i]))
                        {
                            targetHwnd = current[i];
                            break;
                        }
                    }
                    if (targetHwnd != IntPtr.Zero) break;

                    if (sw.ElapsedMilliseconds >= 350 && !string.IsNullOrEmpty(folderName))
                    {
                        for (int i = 0; i < current.Count; i++)
                        {
                            string title = Native.GetTitle(current[i]);
                            if (!string.IsNullOrEmpty(title) &&
                                title.IndexOf(folderName, StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                targetHwnd = current[i];
                                break;
                            }
                        }
                        if (targetHwnd != IntPtr.Zero) break;
                    }
                    Thread.Sleep(40);
                }

                proxy.TopMost = false;
                proxy.Hide();
                if (targetHwnd != IntPtr.Zero)
                {
                    Native.ForceForeground(targetHwnd);
                }
            }
            return 0;
        }

        private static bool IsOpenWithWindow(IntPtr h)
        {
            uint pid;
            Native.GetWindowThreadProcessId(h, out pid);
            try
            {
                Process proc = Process.GetProcessById((int)pid);
                string name = proc.ProcessName;
                if (name.Equals("OpenWith", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("PickerHost", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("rundll32", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            catch { }
            string cls = Native.GetClass(h);
            if (cls == "WinUIDesktopWin32WindowClass" || cls == "ApplicationFrameWindow" || cls == "#32770")
            {
                return true;
            }
            string title = Native.GetTitle(h);
            if (!string.IsNullOrEmpty(title) && (
                title.IndexOf("选取应用", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("打开方式", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("Open with", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("Pick an app", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                return true;
            }
            return false;
        }

        private static int DoOpenWith(string targetPath)
        {
            HashSet<IntPtr> before = Native.SnapshotVisibleWindows();
            using (Form proxy = CreateForegroundProxy())
            {
                IntPtr proxyHandle = proxy.Handle;
                Native.OPENASINFO info = new Native.OPENASINFO();
                info.pcszFile = targetPath;
                info.pcszClass = null;
                info.oaifInFlags = Native.OAIF_ALLOW_REGISTRATION | Native.OAIF_REGISTER_EXT | Native.OAIF_EXEC;

                // SHOpenWithDialog on Windows 11 launches OpenWith.exe asynchronously and returns immediately.
                // Run it on a worker thread if it blocks (Windows 10) while the main thread watches and focuses OpenWith.
                int dialogResult = 0;
                bool dialogDone = false;
                Thread launcher = new Thread(delegate()
                {
                    dialogResult = Native.SHOpenWithDialog(IntPtr.Zero, ref info);
                    dialogDone = true;
                });
                launcher.SetApartmentState(ApartmentState.STA);
                launcher.IsBackground = true;
                launcher.Start();

                // Wait briefly then hide our invisible proxy so it does not compete with OpenWith.exe for focus.
                Thread.Sleep(120);
                proxy.TopMost = false;
                proxy.Hide();

                if (dialogDone && dialogResult != 0 && dialogResult != unchecked((int)0x800704C7))
                {
                    ProcessStartInfo psi = new ProcessStartInfo("rundll32.exe", "shell32.dll,OpenAs_RunDLL " + targetPath);
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                }

                // Synchronously wait up to 3.5s for OpenWith.exe / PickerHost window and bring it to foreground.
                Stopwatch sw = Stopwatch.StartNew();
                IntPtr found = IntPtr.Zero;
                while (sw.ElapsedMilliseconds < 3500)
                {
                    Native.EnumWindows(delegate(IntPtr h, IntPtr l)
                    {
                        if (h == proxyHandle || before.Contains(h)) return true;
                        if (!Native.IsWindowVisible(h) && !Native.IsIconic(h)) return true;
                        if (IsOpenWithWindow(h))
                        {
                            found = h;
                            return false;
                        }
                        return true;
                    }, IntPtr.Zero);

                    if (found != IntPtr.Zero)
                    {
                        Native.ForceForeground(found);
                        // WinUI 3 OpenWith finishes its first XAML frame slightly after HWND creation; reinforce once.
                        Thread.Sleep(120);
                        if (Native.IsWindow(found) && Native.GetForegroundWindow() != found)
                        {
                            Native.ForceForeground(found);
                        }
                        break;
                    }
                    Thread.Sleep(35);
                }
            }
            return 0;
        }

        private static int DoSaveAs(string sourcePath)
        {
            if (!File.Exists(sourcePath)) return 1;
            string ext = Path.GetExtension(sourcePath);
            string filter = !string.IsNullOrEmpty(ext)
                ? string.Format("{0} (*{1})|*{1}|All files (*.*)|*.*", ext.TrimStart('.').ToUpperInvariant(), ext)
                : "All files (*.*)|*.*";

            using (Form proxy = CreateForegroundProxy(true))
            using (SaveFileDialog dlg = new SaveFileDialog())
            {
                dlg.InitialDirectory = Path.GetDirectoryName(sourcePath);
                dlg.FileName = Path.GetFileName(sourcePath);
                dlg.Filter = filter;
                dlg.OverwritePrompt = true;
                if (dlg.ShowDialog(proxy) == DialogResult.OK && !string.IsNullOrEmpty(dlg.FileName))
                {
                    File.Copy(sourcePath, dlg.FileName, true);
                }
            }
            return 0;
        }

        private static int DoOpenDefault(string targetPath)
        {
            HashSet<IntPtr> before = Native.SnapshotVisibleWindows();
            using (Form proxy = CreateForegroundProxy())
            {
                IntPtr proxyHandle = proxy.Handle;
                ProcessStartInfo psi = new ProcessStartInfo(targetPath);
                psi.UseShellExecute = true;
                Process.Start(psi);
                proxy.TopMost = false;
                proxy.Hide();
                FocusNewWindow(before, proxyHandle, 1800, null);
            }
            return 0;
        }

        private static IntPtr FindVisibleWindowByProcessName(string procName, IntPtr ignoreHwnd)
        {
            IntPtr result = IntPtr.Zero;
            Native.EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                if (h == ignoreHwnd || !Native.IsWindowVisible(h)) return true;
                uint pid;
                Native.GetWindowThreadProcessId(h, out pid);
                try
                {
                    Process p = Process.GetProcessById((int)pid);
                    if (p.ProcessName.Equals(procName, StringComparison.OrdinalIgnoreCase))
                    {
                        result = h;
                        return false;
                    }
                }
                catch { }
                return true;
            }, IntPtr.Zero);
            return result;
        }

        private static int DoLaunch(string exePath, string[] extraArgs)
        {
            HashSet<IntPtr> before = Native.SnapshotVisibleWindows();
            string procName = Path.GetFileNameWithoutExtension(exePath);
            using (Form proxy = CreateForegroundProxy())
            {
                IntPtr proxyHandle = proxy.Handle;
                StringBuilder argBuilder = new StringBuilder();
                for (int i = 0; i < extraArgs.Length; i++)
                {
                    if (i > 0) argBuilder.Append(' ');
                    argBuilder.Append(QuoteArg(extraArgs[i]));
                }
                ProcessStartInfo psi = new ProcessStartInfo(exePath, argBuilder.ToString());
                psi.UseShellExecute = false;
                Process proc = Process.Start(psi);
                proxy.TopMost = false;
                proxy.Hide();

                uint launchedPid = proc != null ? (uint)proc.Id : 0;
                Stopwatch sw = Stopwatch.StartNew();
                bool focused = false;
                while (sw.ElapsedMilliseconds < 2000)
                {
                    IntPtr found = IntPtr.Zero;
                    Native.EnumWindows(delegate(IntPtr h, IntPtr l)
                    {
                        if (h == proxyHandle || !Native.IsWindowVisible(h) || before.Contains(h)) return true;
                        if (launchedPid != 0)
                        {
                            uint pid;
                            Native.GetWindowThreadProcessId(h, out pid);
                            if (pid == launchedPid) { found = h; return false; }
                        }
                        found = h;
                        return false;
                    }, IntPtr.Zero);
                    if (found != IntPtr.Zero)
                    {
                        Native.ForceForeground(found);
                        focused = true;
                        break;
                    }
                    Thread.Sleep(35);
                }

                // Single-instance apps (e.g. VS Code / Typora / Antigravity) reuse an existing window.
                if (!focused && !string.IsNullOrEmpty(procName))
                {
                    IntPtr existing = FindVisibleWindowByProcessName(procName, proxyHandle);
                    if (existing != IntPtr.Zero)
                    {
                        Native.ForceForeground(existing);
                    }
                }
            }
            return 0;
        }

        private static int DoCopyText()
        {
            using (StreamReader reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8))
            {
                string text = reader.ReadToEnd();
                if (!string.IsNullOrEmpty(text))
                {
                    Clipboard.SetText(text);
                }
            }
            return 0;
        }

        [STAThread]
        public static int Main(string[] args)
        {
            if (args.Length == 0) return 1;
            string cmd = args[0];
            try
            {
                if (cmd == "--self-test")
                {
                    return 0;
                }
                if (cmd == "reveal" && args.Length >= 2) return DoReveal(args[1]);
                if (cmd == "open-with" && args.Length >= 2) return DoOpenWith(args[1]);
                if (cmd == "save-as" && args.Length >= 2) return DoSaveAs(args[1]);
                if (cmd == "open" && args.Length >= 2) return DoOpenDefault(args[1]);
                if (cmd == "copy-text") return DoCopyText();
                if (cmd == "launch" && args.Length >= 2)
                {
                    string[] rest = new string[args.Length - 2];
                    Array.Copy(args, 2, rest, 0, rest.Length);
                    return DoLaunch(args[1], rest);
                }
                return 1;
            }
            catch
            {
                return 1;
            }
        }
    }
}
