#pragma once

#include <cstdint>

namespace na_optimizer {

// Each install function returns false when its hook could not be installed (for example on an
// unsupported game version); the rest of the mod keeps working.

bool installEntityCulling();
void uninstallEntityCulling();

bool installParticleLimiter();
void uninstallParticleLimiter();

void registerZoomKey();
bool installZoom();
void uninstallZoom();

void registerOverlayKey();
void installOverlay();
void uninstallOverlay();

void installCommands();
void uninstallCommands();

/// Frames per second measured on the HUD screen (0 before the first second).
double currentFps();

} // namespace na_optimizer
