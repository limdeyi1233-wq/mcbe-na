#pragma once
// Settings stored in mods/na-optimizer/config/config.json and shown in the in-game Mod Menu.
// No preloader dependencies, so the host unit tests can use it.

#include <algorithm>
#include <array>
#include <cstdlib>

namespace na_optimizer {

struct Settings {
    int  version         = 1;
    bool showOverlay     = true;  ///< FPS overlay
    bool overlayDetails  = true;  ///< second overlay line: limits, refresh rate, temperature
    int  overlayCorner   = 0;     ///< 0 top left, 1 top right, 2 bottom left, 3 bottom right
    int  overlayTextSize = 28;    ///< pixels
    int  fpsLimit        = 0;     ///< 0 = unlimited
    bool thermalLimit    = false; ///< lower the frame limit while the phone is hot
    int  thermalLimitFps = 30;
    int  vsync           = 0;     ///< 0 game default, 1 off, 2 on
    int  refreshRate     = 0;     ///< requested display refresh rate in Hz, 0 = system default
};

inline constexpr std::array<int, 7> kFpsLimits{0, 30, 40, 45, 60, 90, 120};
inline constexpr std::array<int, 3> kThermalLimits{20, 30, 40};
inline constexpr std::array<int, 5> kRefreshRates{0, 60, 90, 120, 144};
inline constexpr int                kMinTextSize = 16;
inline constexpr int                kMaxTextSize = 56;

template <std::size_t N>
int nearestAllowed(int value, std::array<int, N> const& allowed) {
    int best = allowed[0];
    for (int v : allowed) {
        if (std::abs(v - value) < std::abs(best - value)) best = v;
    }
    return best;
}

/// Keeps every value inside the choices the menu offers.
inline void normalize(Settings& s) {
    s.version         = Settings{}.version;
    s.overlayCorner   = std::clamp(s.overlayCorner, 0, 3);
    s.overlayTextSize = std::clamp(s.overlayTextSize, kMinTextSize, kMaxTextSize);
    s.fpsLimit        = nearestAllowed(s.fpsLimit, kFpsLimits);
    s.thermalLimitFps = nearestAllowed(s.thermalLimitFps, kThermalLimits);
    s.vsync           = std::clamp(s.vsync, 0, 2);
    s.refreshRate     = nearestAllowed(s.refreshRate, kRefreshRates);
}

} // namespace na_optimizer
