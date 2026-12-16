#pragma once
// EGL hooks: frame limiter, VSync override, refresh-rate request and frame timing. These hook the
// system's libEGL, not Minecraft itself, so they do not depend on the game version.

namespace na_optimizer::graphics {

struct HookReport {
    bool swapBuffers           = false;
    bool swapBuffersWithDamage = false;
    bool swapInterval          = false;
    bool windowSurface         = false;
    bool setFrameRate          = false; ///< ANativeWindow_setFrameRate is available (Android 11+)
};

HookReport install();
void       uninstall();

} // namespace na_optimizer::graphics
