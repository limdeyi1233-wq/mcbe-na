#pragma once
// The FPS overlay, drawn by LeviLauncher's HUD layer from draw commands this mod submits.

#include "Timing.hpp"

namespace na_optimizer::overlay {

inline constexpr char const* kModuleId = "na_optimizer.main";

struct Info {
    FrameSnapshot frame;
    int           userLimit    = 0;  ///< frame limit chosen in the menu, 0 = unlimited
    int           appliedLimit = 0;  ///< limit in effect (lower while the phone is hot)
    int           vsync        = 0;  ///< 0 game default, 1 off, 2 on
    int           refreshRate  = 0;  ///< requested refresh rate, 0 = system default
    bool          refreshApplied = false;
    int           thermalStatus = -1;
};

/// Replaces the overlay with the given numbers, using the current overlay settings.
void show(Info const& info);
/// Removes the overlay.
void hide();

} // namespace na_optimizer::overlay
