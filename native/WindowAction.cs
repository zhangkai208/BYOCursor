using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;

// A single window snapshot, or one validated UI Automation invocation. No global input.
internal static class WindowAction
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref Point point);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, int flags);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr h, StringBuilder text, int size);

    static string Identity(IntPtr h, int excluded, string title)
    {
        int pid;
        var text = new StringBuilder(2048);
        if (h == IntPtr.Zero || GetAncestor(h, 2) != h || !IsWindowVisible(h) || IsIconic(h) ||
            !IsWindowEnabled(h) || GetWindowThreadProcessId(h, out pid) == 0 || pid == excluded ||
            GetWindowText(h, text, text.Capacity) <= 0 || text.ToString() != title)
            throw new InvalidOperationException();
        using (var process = Process.GetProcessById(pid)) return pid + ":" + process.StartTime.ToFileTimeUtc();
    }

    static Rectangle Bounds(IntPtr h)
    {
        Rect r;
        if (!GetWindowRect(h, out r)) throw new InvalidOperationException();
        var rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        if (rect.Width < 50 || rect.Height < 50 || rect.Width > 8192 || rect.Height > 8192 ||
            rect.Width * rect.Height > 20000000) throw new InvalidOperationException();
        return rect;
    }

    static bool Capture(IntPtr h, Bitmap bitmap)
    {
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.Black);
            var dc = g.GetHdc();
            try { if (!PrintWindow(h, dc, 2)) return false; }
            finally { g.ReleaseHdc(dc); }
        }
        int bright = 0;
        using (var small = new Bitmap(bitmap, 96, 96))
        {
            for (int x = 0; x < small.Width; x++) for (int y = 0; y < small.Height; y++)
            {
                var pixel = small.GetPixel(x, y);
                if (Math.Max(pixel.R, Math.Max(pixel.G, pixel.B)) > 12) bright++;
            }
        }
        return bright > 30;
    }

    static string Jpeg(Bitmap bitmap)
    {
        double scale = Math.Min(1, 1440.0 / Math.Max(bitmap.Width, bitmap.Height));
        using (var image = new Bitmap(bitmap, (int)(bitmap.Width * scale), (int)(bitmap.Height * scale)))
        using (var stream = new MemoryStream())
        {
            image.Save(stream, ImageFormat.Jpeg);
            return "data:image/jpeg;base64," + Convert.ToBase64String(stream.ToArray());
        }
    }

    // Bind the control identity and geometry in both modes. Only the visual mode reads pixels.
    static string Key(AutomationElement button, string label, Rectangle rect, Bitmap bitmap)
    {
        using (var part = bitmap == null ? null : bitmap.Clone(rect, PixelFormat.Format24bppRgb))
        using (var stream = new MemoryStream())
        using (var hash = SHA256.Create())
        {
            if (part != null) part.Save(stream, ImageFormat.Bmp);
            var meta = Encoding.UTF8.GetBytes(string.Join(":", button.GetRuntimeId()) + "|" + rect + "|" + label);
            stream.Write(meta, 0, meta.Length);
            stream.Position = 0;
            return Convert.ToBase64String(hash.ComputeHash(stream));
        }
    }

    static int Run(IntPtr h, int excluded, string title, string expected, string requested, bool visual)
    {
        string owner = Identity(h, excluded, title);
        if (expected != "" && owner != expected) return 10;
        if (requested != "" && expected == "") return 10;
        var window = Bounds(h);
        Rect area;
        var origin = new Point();
        if (!GetClientRect(h, out area) || !ClientToScreen(h, ref origin)) return 10;
        var client = new Rectangle(origin.X, origin.Y, area.Right, area.Bottom);
        using (var bitmap = visual ? new Bitmap(window.Width, window.Height, PixelFormat.Format24bppRgb) : null)
        {
            if (visual && !Capture(h, bitmap)) return 11;
            var root = AutomationElement.FromHandle(h);
            var matches = root.FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
            var buttons = new List<object>();
            // Without a pixel preview, require the entire observed button set to remain stable.
            var keys = new List<string>();
            InvokePattern candidate = null;
            foreach (AutomationElement button in matches)
            {
                if (buttons.Count == 80) break;
                var info = button.Current;
                if (!info.IsEnabled || info.IsOffscreen || info.IsPassword || info.BoundingRectangle.IsEmpty) continue;
                var name = info.Name;
                if (string.IsNullOrWhiteSpace(name) || name.Length > 80) continue;
                var r = info.BoundingRectangle;
                var rect = Rectangle.Round(new RectangleF((float)r.X, (float)r.Y, (float)r.Width, (float)r.Height));
                if (rect.Width < 6 || rect.Height < 6 || !window.Contains(rect) || !client.Contains(rect) || rect.Width * rect.Height > 1500000) continue;
                object action;
                if (!button.TryGetCurrentPattern(InvokePattern.Pattern, out action)) continue;
                rect.Offset(-window.Left, -window.Top);
                var key = Key(button, name, rect, bitmap);
                keys.Add(key);
                if (key == requested)
                {
                    if (candidate != null) return 12;
                    candidate = (InvokePattern)action;
                }
                buttons.Add(new { label = name, key, x = (double)rect.X / window.Width, y = (double)rect.Y / window.Height,
                    width = (double)rect.Width / window.Width, height = (double)rect.Height / window.Height });
            }
            if (Identity(h, excluded, title) != owner || Bounds(h) != window) return 10;
            string state = "";
            if (!visual)
            {
                using (var hash = SHA256.Create())
                {
                    var layout = window.Size + "|" + string.Join("|", keys);
                    state = Convert.ToBase64String(hash.ComputeHash(Encoding.UTF8.GetBytes(layout)));
                }
            }
            if (requested != "")
            {
                if (!visual && Console.ReadLine() != state) return 12;
                if (candidate == null) return 12;
                candidate.Invoke();
                return 0;
            }
            var json = new JavaScriptSerializer { MaxJsonLength = 5000000 };
            Console.Write(json.Serialize(new { owner, state, image = visual ? Jpeg(bitmap) : null, buttons }));
            return 0;
        }
    }

    [MTAThread]
    static int Main(string[] args)
    {
        try
        {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
            string title = Encoding.UTF8.GetString(Convert.FromBase64String(Console.ReadLine()));
            string owner = Console.ReadLine(), key = Console.ReadLine();
            if (owner == null || key == null) return 10;
            if (args.Length != 3 || (args[2] != "ui" && args[2] != "visual")) return 10;
            return Run(new IntPtr(long.Parse(args[0])), int.Parse(args[1]), title, owner, key, args[2] == "visual");
        }
        catch { return 10; }
    }
}
