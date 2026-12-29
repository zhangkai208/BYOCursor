using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

// A single, fixed capability. No paths, commands, window IDs or key sequences from the caller.
internal static class NotepadController
{
    const int WM_GETTEXT = 0x000D, WM_GETTEXTLENGTH = 0x000E, EM_REPLACESEL = 0x00C2;
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr window, IntPtr child);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessageTimeout(IntPtr window, int msg, int count, StringBuilder buffer,
                                            int flags, int timeout, out IntPtr result);

    static int Message(IntPtr editor, int code, int count, StringBuilder buffer)
    {
        IntPtr result;
        if (SendMessageTimeout(editor, code, count, buffer, 2, 1500, out result) == IntPtr.Zero)
            throw new InvalidOperationException();
        return result.ToInt32();
    }

    static bool Official(Process p)
    {
        string path = p.MainModule.FileName;
        string packages = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                                       @"WindowsApps\Microsoft.WindowsNotepad_");
        return path.StartsWith(packages, StringComparison.OrdinalIgnoreCase) &&
               path.EndsWith(@"__8wekyb3d8bbwe\Notepad\Notepad.exe", StringComparison.OrdinalIgnoreCase);
    }

    static IntPtr FindWindow()
    {
        IntPtr found = IntPtr.Zero;
        foreach (Process p in Process.GetProcessesByName("Notepad"))
        using (p)
        {
            if (p.MainWindowHandle == IntPtr.Zero || !Official(p)) continue;
            if (found != IntPtr.Zero) throw new InvalidOperationException();
            found = p.MainWindowHandle;
        }
        return found;
    }

    static AutomationElement ById(AutomationElement parent, string id)
    {
        return parent.FindFirst(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.AutomationIdProperty, id));
    }

    sealed class State
    {
        public readonly HashSet<string> Tabs = new HashSet<string>();
        public string Selected;
        public IntPtr Editor;
    }

    // Inspect controls, never the names or contents of pre-existing documents.
    static State Inspect(AutomationElement root)
    {
        var state = new State();
        var tabs = ById(root, "Tabs");
        if (tabs == null) return null;
        foreach (AutomationElement tab in tabs.FindAll(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem)))
        {
            string id = string.Join(":", tab.GetRuntimeId());
            state.Tabs.Add(id);
            var selection = (SelectionItemPattern)tab.GetCurrentPattern(SelectionItemPattern.Pattern);
            if (selection.Current.IsSelected) state.Selected = id;
        }
        var editors = root.FindAll(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ClassNameProperty, "RichEditD2DPT"));
        if (editors.Count != 1 || state.Selected == null) return null;
        var info = editors[0].Current;
        if (info.IsOffscreen || !info.IsEnabled || info.NativeWindowHandle == 0) return null;
        state.Editor = new IntPtr(info.NativeWindowHandle);
        return state;
    }

    static bool Bound(IntPtr window, int pid, State state)
    {
        int owner;
        return state != null && IsChild(window, state.Editor) &&
               GetWindowThreadProcessId(state.Editor, out owner) != 0 && owner == pid &&
               GetForegroundWindow() == window;
    }

    static string Normalize(string text) { return text.Replace("\r\n", "\n").Replace('\r', '\n'); }

    static int Run()
    {
        var window = FindWindow();
        if (window == IntPtr.Zero)
        {
            using (Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "notepad.exe"))
                { UseShellExecute = false })) { }
            for (int i = 0; window == IntPtr.Zero && i < 60; i++) {
                Thread.Sleep(100);
                window = FindWindow();
            }
        }
        if (window == IntPtr.Zero) return 10;
        if (IsIconic(window)) ShowWindowAsync(window, 9);
        SetForegroundWindow(window);
        Thread.Sleep(450);
        var root = AutomationElement.FromHandle(window);
        int pid = root.Current.ProcessId;
        using (var process = Process.GetProcessById(pid))
            if (!Official(process) || root.Current.ClassName != "Notepad") return 10;
        var before = Inspect(root);
        var add = ById(root, "AddButton");
        if (add == null || !add.Current.IsEnabled || !Bound(window, pid, before)) return 11;
        ((InvokePattern)add.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
        State fresh = null;
        for (int i = 0; i < 25; i++)
        {
            Thread.Sleep(100);
            var next = Inspect(root);
            if (next != null && next.Editor != before.Editor && next.Tabs.Count == before.Tabs.Count + 1 &&
                next.Tabs.IsSupersetOf(before.Tabs) && !before.Tabs.Contains(next.Selected))
            {
                fresh = next;
                break;
            }
        }
        if (!Bound(window, pid, fresh) || Message(fresh.Editor, WM_GETTEXTLENGTH, 0, null) != 0) return 12;
        // Wait for the parent to authorize the single edit. EOF/cancel never submits text.
        Console.WriteLine("ready");
        // A separate commit line keeps a truncated pipe from authorizing a partial write.
        string encoded = Console.ReadLine();
        if (encoded == null || encoded.Length > 32000 || Console.ReadLine() != "commit") return 13;
        string text = Normalize(new UTF8Encoding(false, true).GetString(Convert.FromBase64String(encoded)));
        if (string.IsNullOrWhiteSpace(text) || text.Length > 8000 || text.Contains("\0")) return 13;
        var current = Inspect(root);
        if (!Bound(window, pid, current) || current.Editor != fresh.Editor || current.Selected != fresh.Selected ||
            !current.Tabs.SetEquals(fresh.Tabs) || Message(current.Editor, WM_GETTEXTLENGTH, 0, null) != 0) return 12;
        if (GetForegroundWindow() != window) return 12;
        Message(current.Editor, EM_REPLACESEL, 1, new StringBuilder(text.Replace("\n", "\r\n")));
        Console.WriteLine("verifying");
        var after = Inspect(root);
        if (!Bound(window, pid, after) || after.Selected != fresh.Selected || after.Editor != fresh.Editor) return 14;
        var buffer = new StringBuilder(16002);
        Message(after.Editor, WM_GETTEXT, buffer.Capacity, buffer);
        if (Normalize(buffer.ToString()) != text) return 14;
        Console.WriteLine("verified");
        return 0;
    }

    [MTAThread]
    static int Main()
    {
        try {
            return Run();
        } catch { return 15; }
    }
}
