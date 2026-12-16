#pragma once
// Settings as read by the render thread. The Mod Menu changes them from another thread, so every
// value is an atomic, and the `*Dirty` flags ask the render thread to re-apply a setting.

#include <atomic>

#include "Settings.hpp"

namespace na_optimizer {

struct Live {
    std::atomic<bool> active{true}; ///< module switched on in the Mod Menu
    std::atomic<bool> showOverlay{true};
    std::atomic<bool> overlayDetails{true};
    std::atomic<int>  overlayCorner{0};
    std::atomic<int>  overlayTextSize{28};
    std::atomic<int>  fpsLimit{0};
    std::atomic<bool> thermalLimit{false};
    std::atomic<int>  thermalLimitFps{30};
    std::atomic<int>  vsync{0};
    std::atomic<int>  refreshRate{0};

    std::atomic<bool> vsyncDirty{true};
    std::atomic<bool> refreshDirty{true};
    std::atomic<bool> overlayDirty{true};
};

inline Live& live() {
    static Live instance;
    return instance;
}

inline void publish(Settings const& s) {
    auto& l = live();
    l.showOverlay.store(s.showOverlay);
    l.overlayDetails.store(s.overlayDetails);
    l.overlayCorner.store(s.overlayCorner);
    l.overlayTextSize.store(s.overlayTextSize);
    l.fpsLimit.store(s.fpsLimit);
    l.thermalLimit.store(s.thermalLimit);
    l.thermalLimitFps.store(s.thermalLimitFps);
    l.vsync.store(s.vsync);
    l.refreshRate.store(s.refreshRate);
    l.vsyncDirty.store(true);
    l.refreshDirty.store(true);
    l.overlayDirty.store(true);
}

} // namespace na_optimizer
