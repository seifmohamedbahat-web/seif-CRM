# The eyes and hands of Seifo on this computer (src/lib/hands.ts starts it, only on the laptop and only for the owner).
# One line of JSON in, one line of JSON out. Only the fixed list at the end exists: nothing that arrives here is ever run as a command.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding($false)
$in = New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$out = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), $utf8); $out.AutoFlush = $true
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase, Microsoft.VisualBasic
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Imaging; using System.IO;
using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Automation; using System.Windows.Forms;

public class Win { public long id; public string title, app; public bool small; }
public class Ctl { public string type, name; public int x, y; public bool secret, noText; }

public static class Pc {
  delegate bool Each(IntPtr h, IntPtr p);
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI m; [FieldOffset(0)] public KI k; }
  [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public U u; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, IN[] i, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
  [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr h, IntPtr r, bool now);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int a, int b, int c, int d, int w, int h);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);

  // Real pixels, also on a screen that is set to 125 %.
  public static void Real() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }

  static Win About(IntPtr h) {
    var s = new StringBuilder(300); GetWindowText(h, s, 300); uint pid; GetWindowThreadProcessId(h, out pid);
    var app = ""; try { app = Process.GetProcessById((int)pid).ProcessName; } catch { }
    return new Win { id = h.ToInt64(), title = s.ToString(), app = app, small = IsIconic(h) };
  }
  public static Win Front() { return About(GetForegroundWindow()); }
  public static Win[] Windows() {
    var l = new List<Win>();
    EnumWindows((h, p) => {
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (IsWindowVisible(h) && cloaked == 0 && (GetWindowLong(h, -20) & 0x80) == 0) { var w = About(h); if (w.title != "" && w.title != "Program Manager") l.Add(w); }
      return true;
    }, IntPtr.Zero);
    return l.ToArray();
  }
  public static bool Show(long id, string how) {
    var h = new IntPtr(id);
    if (how == "minimize") return ShowWindow(h, 6) || true;
    if (how == "close") return PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); // as the X does: the app may still ask to save
    if (how == "maximize") ShowWindow(h, 3); else if (IsIconic(h)) ShowWindow(h, 9);
    Send(new IN { type = 0 }); // Windows lets only the program that gave the last input bring a window to the front
    SetForegroundWindow(h); Thread.Sleep(250);
    return GetForegroundWindow() == h;
  }

  // The bar is a window of Chrome. Its frame is cut away, it leaves the taskbar, and it lies on the desktop where the owner put it. While Seifo talks it is above everything.
  static int cutL, cutT, seenW, seenH;
  static IntPtr FindBar() {
    var bar = IntPtr.Zero;
    EnumWindows((x, p) => { var s = new StringBuilder(60); GetWindowText(x, s, 60); if (s.ToString() == "Seifo bar") { var a = About(x).app.ToLower(); if (a == "chrome" || a == "msedge") { bar = x; return false; } } return true; }, IntPtr.Zero);
    return bar;
  }
  static Point Inside(Rectangle area, int x, int y) { return new Point(Math.Max(area.Left, Math.Min(area.Right - seenW, x)), Math.Max(area.Top, Math.Min(area.Bottom - seenH, y))); }
  public static bool Bar(double w, double h, double top, double side, double round, bool up, bool placed, int x, int y) {
    var bar = FindBar(); if (bar == IntPtr.Zero) return false;
    var look = GetWindowLong(bar, -20); if ((look & 0x80) == 0) { ShowWindow(bar, 0); SetWindowLong(bar, -20, (look | 0x80) & ~0x40000); ShowWindow(bar, 8); }
    var box = GetWindowLong(bar, -16); if ((box & 0x10000) != 0) SetWindowLong(bar, -16, box & ~0x10000); // no button to make it as big as the screen
    var k = GetDpiForWindow(bar) / 96.0; int W = (int)((w + 2 * side) * k), H = (int)((h + top + side) * k), r = (int)(round * k);
    cutL = (int)(side * k); cutT = (int)(top * k); seenW = (int)(w * k); seenH = (int)(h * k);
    var area = (placed ? Screen.FromPoint(new Point(x + 20, y + 20)) : Screen.PrimaryScreen).WorkingArea;
    var at = placed ? Inside(area, x, y) : new Point(area.Left + (area.Width - seenW) / 2, area.Top + (int)(8 * k));
    // Chrome opens a window as big as the last one of its profile was. A full-size window takes no place and covers the whole screen, so it is made normal first, and looked at again.
    for (var n = 0; n < 4; n++) {
      if (IsZoomed(bar) || IsIconic(bar)) { ShowWindow(bar, 4); Thread.Sleep(60); }
      SetWindowRgn(bar, CreateRoundRectRgn(cutL, cutT, cutL + seenW + 1, cutT + seenH + 1, r, r), true);
      SetWindowPos(bar, new IntPtr(up ? -1 : -2), at.X - cutL, at.Y - cutT, W, H, 0x10);
      Thread.Sleep(60); RC now; GetWindowRect(bar, out now);
      if (!IsZoomed(bar) && now.L == at.X - cutL && now.T == at.Y - cutT) return true;
    }
    return false;
  }
  // It follows the mouse for as long as the button is down.
  public static int[] MoveBar(bool up) {
    var bar = FindBar(); if (bar == IntPtr.Zero || seenW == 0) return new int[0];
    RC a; PT m, n; GetWindowRect(bar, out a); GetCursorPos(out m); int x = a.L + cutL, y = a.T + cutT, x0 = x, y0 = y;
    for (var t = 0; t < 2500 && (GetAsyncKeyState(1) & 0x8000) != 0; t++) {
      GetCursorPos(out n); var to = Inside(Screen.FromPoint(new Point(n.X, n.Y)).WorkingArea, x0 + n.X - m.X, y0 + n.Y - m.Y);
      if (to.X != x || to.Y != y) { x = to.X; y = to.Y; SetWindowPos(bar, new IntPtr(-1), x - cutL, y - cutT, 0, 0, 0x11); }
      Thread.Sleep(8);
    }
    if (!up) SetWindowPos(bar, new IntPtr(-2), 0, 0, 0, 0, 0x13); // it stays where it was put, above the window that is there, until that window is used again
    return new int[] { x, y };
  }

  public static string Shot(int width, out int w, out int h) {
    var b = Screen.PrimaryScreen.Bounds; w = b.Width; h = b.Height;
    using (var all = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(all)) g.CopyFromScreen(b.Location, Point.Empty, b.Size);
      var k = Math.Min(1.0, (double)width / b.Width);
      using (var less = new Bitmap(all, new Size((int)(b.Width * k), (int)(b.Height * k)))) using (var m = new MemoryStream()) {
        var p = new EncoderParameters(1); p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 72L);
        less.Save(m, Array.Find(ImageCodecInfo.GetImageEncoders(), (c) => c.MimeType == "image/jpeg"), p); return Convert.ToBase64String(m.ToArray());
      }
    }
  }

  static readonly ControlType[] Kinds = { ControlType.Button, ControlType.Edit, ControlType.Hyperlink, ControlType.ListItem, ControlType.MenuItem, ControlType.TabItem, ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.TreeItem, ControlType.Document, ControlType.Slider, ControlType.SplitButton, ControlType.DataItem };
  static Ctl Read(AutomationElement e, bool cached) {
    var i = cached ? e.Cached : e.Current; var r = i.BoundingRectangle;
    var n = (i.Name ?? "").Replace("\r", " ").Replace("\n", " ").Trim(); if (n.Length > 70) n = n.Substring(0, 70);
    return new Ctl { type = i.ControlType.ProgrammaticName.Replace("ControlType.", ""), name = n, secret = i.IsPassword, x = r.IsEmpty ? -1 : (int)(r.X + r.Width / 2), y = r.IsEmpty ? -1 : (int)(r.Y + r.Height / 2) };
  }
  // What can be pressed or filled in, in the window in front. A big page may take too long: then the picture has to do.
  public static Ctl[] Controls(int most, int ms) {
    var h = GetForegroundWindow(); var l = new List<Ctl>(); var b = Screen.PrimaryScreen.Bounds;
    var t = new Thread(() => {
      try {
        Real(); var top = AutomationElement.FromHandle(h); var any = new List<Condition>(); foreach (var k in Kinds) any.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, k));
        var c = new CacheRequest(); c.AutomationElementMode = AutomationElementMode.None;
        c.Add(AutomationElement.NameProperty); c.Add(AutomationElement.ControlTypeProperty); c.Add(AutomationElement.BoundingRectangleProperty); c.Add(AutomationElement.IsPasswordProperty);
        using (c.Activate()) foreach (AutomationElement e in top.FindAll(TreeScope.Descendants, new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsEnabledProperty, true), new OrCondition(any.ToArray())))) {
          var x = Read(e, true); if (x.x >= b.Left && x.y >= b.Top && x.x < b.Right && x.y < b.Bottom && (x.name != "" || x.type == "Edit")) lock (l) { if (l.Count < most) l.Add(x); }
        }
      } catch { }
    }); t.IsBackground = true; t.Start(); t.Join(ms);
    lock (l) return l.ToArray();
  }
  // A button, a link, or a page that can only be read: letters would go nowhere.
  static bool Deaf(AutomationElement e) {
    var t = e.Current.ControlType; object v;
    foreach (var k in new[] { ControlType.Button, ControlType.Hyperlink, ControlType.ListItem, ControlType.TabItem, ControlType.MenuItem, ControlType.CheckBox, ControlType.RadioButton, ControlType.TreeItem, ControlType.Image }) if (t == k) return true;
    return (t == ControlType.Document || t == ControlType.Edit) && e.TryGetCurrentPattern(ValuePattern.Pattern, out v) && ((ValuePattern)v).Current.IsReadOnly;
  }
  static Ctl One(Func<AutomationElement> find, bool text) {
    Ctl f = null; var t = new Thread(() => { try { Real(); var e = find(); var c = Read(e, false); if (text) c.noText = Deaf(e); f = c; } catch { } }); t.IsBackground = true; t.Start(); t.Join(2500);
    return f ?? new Ctl { type = "", name = "", x = -1, y = -1 };
  }
  // Where the next letter would go, and what lies at a point.
  public static Ctl Focus() { return One(() => AutomationElement.FocusedElement, true); }
  public static Ctl At(int x, int y) { return One(() => AutomationElement.FromPoint(new System.Windows.Point(x, y)), false); }

  static void Send(params IN[] i) { SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(IN))); }
  static IN Mouse(uint flags, int data) { return new IN { type = 0, u = new U { m = new MI { flags = flags, data = unchecked((uint)data) } } }; }
  static IN Key(ushort vk, ushort scan, uint flags) { return new IN { type = 1, u = new U { k = new KI { vk = vk, scan = scan, flags = flags } } }; }
  public static PT Cursor() { PT p; GetCursorPos(out p); return p; }
  public static void Click(int x, int y, bool right, int times) {
    SetCursorPos(x, y); Thread.Sleep(60);
    for (var i = 0; i < times; i++) { Send(Mouse(right ? 8u : 2u, 0)); Thread.Sleep(30); Send(Mouse(right ? 16u : 4u, 0)); Thread.Sleep(60); }
  }
  public static void Scroll(int notches) { for (var i = 0; i < Math.Abs(notches); i++) { Send(Mouse(0x800, notches > 0 ? 120 : -120)); Thread.Sleep(25); } }
  static readonly HashSet<int> Far = new HashSet<int> { 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B };
  public static void Keys(int[] vk) {
    foreach (var k in vk) { Send(Key((ushort)k, 0, Far.Contains(k) ? 1u : 0u)); Thread.Sleep(15); }
    for (var i = vk.Length - 1; i >= 0; i--) { Send(Key((ushort)vk[i], 0, Far.Contains(vk[i]) ? 3u : 2u)); Thread.Sleep(15); }
  }
  // Letter by letter, in any language, without touching the clipboard. A new line is Shift+Enter, because Enter alone sends a message in most chats.
  public static void Type(string s) {
    foreach (var c in s.Replace("\r", "")) { if (c == '\n') Keys(new[] { 0x10, 0x0D }); else if (c == '\t') Send(Key(0, ' ', 4), Key(0, ' ', 6)); else Send(Key(0, c, 4), Key(0, c, 6)); Thread.Sleep(4); }
  }

  // The small sign in the corner while Seifo works. It cannot be clicked, and it is left out of the pictures.
  class Sign : Form {
    public Label l = new Label();
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x20 | 0x80 | 0x8 | 0x80000; return p; } }
  }
  static Sign sign;
  public static void Say(string text) {
    if (sign == null) {
      if (text == "") return;
      var up = new ManualResetEvent(false);
      var t = new Thread(() => {
        Real(); var s = new Sign { FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, TopMost = true, ShowInTaskbar = false, BackColor = ColorTranslator.FromHtml("#2563eb"), Padding = new Padding(2), Opacity = 0.96, AutoScaleMode = AutoScaleMode.None };
        var a = Screen.PrimaryScreen.WorkingArea; s.Size = new Size(460, 74); s.Location = new Point(a.Right - 480, a.Top + 20);
        s.l.Dock = DockStyle.Fill; s.l.BackColor = ColorTranslator.FromHtml("#050505"); s.l.ForeColor = Color.White; s.l.Font = new Font("Segoe UI", 15, GraphicsUnit.Pixel); s.l.Padding = new Padding(14, 0, 14, 0); s.l.TextAlign = ContentAlignment.MiddleLeft; s.l.UseMnemonic = false;
        s.Controls.Add(s.l); s.Shown += (o, e) => { SetWindowDisplayAffinity(s.Handle, 0x11); up.Set(); }; sign = s; Application.Run(s);
      }); t.IsBackground = true; t.SetApartmentState(ApartmentState.STA); t.Start(); up.WaitOne(3000);
    }
    var f = sign; if (f != null) f.BeginInvoke((Action)(() => { f.l.Text = text; f.l.RightToLeft = System.Text.RegularExpressions.Regex.IsMatch(text, "[\u0600-\u06FF]") ? RightToLeft.Yes : RightToLeft.No; f.Visible = text != ""; if (text != "") f.TopMost = true; }));
  }
}
'@
[Pc]::Real()

function Brightness($by) {
  try {
    $now = (Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness
    $to = [Math]::Max(5, [Math]::Min(100, $now + $by)); $m = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods | Select-Object -First 1
    Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$to } | Out-Null; return $to
  } catch { throw 'This screen does not let programs change its brightness.' }
}
function Facts {
  $p = [Windows.Forms.SystemInformation]::PowerStatus; $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"; $o = Get-CimInstance Win32_OperatingSystem
  $net = try { (Get-NetConnectionProfile -ErrorAction Stop | Select-Object -First 1).Name } catch { $null }
  @{ battery = $(if ($p.BatteryChargeStatus -band 128) { $null } else { [int]($p.BatteryLifePercent * 100) }); charging = ($p.PowerLineStatus -eq 'Online'); diskFreeGb = [int]($d.FreeSpace / 1GB); diskGb = [int]($d.Size / 1GB); memoryFreeGb = [Math]::Round($o.FreePhysicalMemory / 1MB, 1); memoryGb = [Math]::Round($o.TotalVisibleMemorySize / 1MB, 1); onSince = $o.LastBootUpTime.ToString('yyyy-MM-dd HH:mm'); network = $net }
}
function Clip($text) {
  if ($null -ne $text) { [Windows.Forms.Clipboard]::SetText([string]$text); return @{ copied = $true } }
  $d = [Windows.Forms.Clipboard]::GetDataObject()
  # Password managers mark what they copy, so that nobody keeps or reads it.
  if ($d -and ($d.GetDataPresent('ExcludeClipboardContentFromMonitorProcessing') -or $d.GetDataPresent('Clipboard Viewer Ignore') -or $d.GetDataPresent('CanIncludeInClipboardHistory'))) { throw 'What is copied is marked as private, so it is not read.' }
  @{ text = [Windows.Forms.Clipboard]::GetText() }
}
function Trash($path) {
  $f = [Microsoft.VisualBasic.FileIO.FileSystem]; $ui = [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs; $bin = [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
  if ([IO.Directory]::Exists($path)) { $f::DeleteDirectory($path, $ui, $bin) } else { $f::DeleteFile($path, $ui, $bin) }
  @{ trashed = $path }
}

while ($null -ne ($line = $in.ReadLine())) {
  $a = $null
  try {
    $a = $line | ConvertFrom-Json
    $r = switch ($a.do) {
      'ready' { @{ ready = $true } }
      'front' { [Pc]::Front() }
      'windows' { , [Pc]::Windows() }
      'show' { @{ done = [Pc]::Show([long]$a.id, [string]$a.how) } }
      'shot' { $w = 0; $h = 0; $j = [Pc]::Shot([int]$a.width, [ref]$w, [ref]$h); @{ jpeg = $j; w = $w; h = $h } }
      'controls' { , [Pc]::Controls([int]$a.most, [int]$a.ms) }
      'focus' { [Pc]::Focus() }
      'at' { [Pc]::At([int]$a.x, [int]$a.y) }
      'cursor' { [Pc]::Cursor() }
      'click' { [Pc]::Click([int]$a.x, [int]$a.y, [bool]$a.right, [int]$a.times); [Pc]::Cursor() }
      'scroll' { [Pc]::Scroll([int]$a.by); @{ done = $true } }
      'keys' { for ($i = 0; $i -lt [Math]::Max(1, [int]$a.times); $i++) { [Pc]::Keys([int[]]$a.vk) }; @{ done = $true } }
      'type' { [Pc]::Type([string]$a.text); @{ done = $true } }
      'say' { [Pc]::Say([string]$a.text); @{ done = $true } }
      'bar' { @{ done = [Pc]::Bar([double]$a.w, [double]$a.h, [double]$a.top, [double]$a.side, [double]$a.round, [bool]$a.up, ($null -ne $a.x), [int]$a.x, [int]$a.y) } }
      'bar_move' { $to = [Pc]::MoveBar([bool]$a.up); if ($to.Length) { @{ x = $to[0]; y = $to[1] } } else { @{ x = $null } } }
      'brightness' { @{ brightness = Brightness ([int]$a.by) } }
      'facts' { Facts }
      'clip' { Clip $a.text }
      'trash' { Trash ([string]$a.path) }
      default { throw "Unknown: $($a.do)" }
    }
    $out.WriteLine((@{ id = $a.id_; ok = $true; is = $r } | ConvertTo-Json -Compress -Depth 5))
  } catch { $out.WriteLine((@{ id = $a.id_; ok = $false; why = [string]$_.Exception.Message } | ConvertTo-Json -Compress)) }
}
