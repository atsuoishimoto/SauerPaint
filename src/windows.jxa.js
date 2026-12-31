// Prints "x,y,width,height" in points for each visible window, front to back.
// Run with: osascript -l JavaScript windows.jxa.js
/* global ObjC, $ */
ObjC.import('CoreGraphics');
function run() {
  const ON_SCREEN_ONLY = 1, NO_DESKTOP = 16;
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | NO_DESKTOP, 0)));
  return list.filter((w) => {
    const b = w.kCGWindowBounds;
    // Layers from 20 up are the Dock, the menu bar and menus.
    return w.kCGWindowLayer >= 0 && w.kCGWindowLayer < 20 && w.kCGWindowAlpha > 0 && b.Width >= 8 && b.Height >= 8;
  }).map(({ kCGWindowBounds: b }) => [b.X, b.Y, b.Width, b.Height].join(',')).join('\n');
}
