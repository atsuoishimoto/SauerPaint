# Prints "x,y,width,height" in physical pixels for each visible window, front to back.
# Keep this file ASCII: Windows PowerShell reads scripts without a BOM in the legacy code page.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class WindowList {
  delegate bool Callback(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Callback c, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out Rect r, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  public static List<string> Get() {
    var list = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if ((GetWindowLong(h, -20) & 0x20) != 0) return true;            // WS_EX_TRANSPARENT: click-through overlays
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // other desktops, suspended apps
      var name = new StringBuilder(64);
      GetClassName(h, name, 64);
      if (name.ToString() == "Progman" || name.ToString() == "WorkerW") return true;      // the desktop itself
      Rect r;                                                           // visible frame, without the invisible resize border
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      if (r.R - r.L >= 8 && r.B - r.T >= 8) list.Add(r.L + "," + r.T + "," + (r.R - r.L) + "," + (r.B - r.T));
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
'@
[WindowList]::Get()
