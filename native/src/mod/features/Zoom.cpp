// OptiFine-style zoom: hold the zoom key (default C, rebindable in Settings > Controls) to narrow
// the field of view. Works on any world or server because it only changes the local camera.

#include <atomic>
#include <chrono>
#include <cmath>

#include "ll/api/input/KeyRegistry.h"
#include "ll/api/memory/Hook.h"
#include "mc/client/game/IClientInstance.h"
#include "mc/client/renderer/game/LevelRendererPlayer.h"
#include "mc/deps/input/enums/FocusImpact.h"

#include "mod/NaOptimizer.h"
#include "mod/features/Features.h"

namespace na_optimizer {
namespace {

std::atomic<bool> zoomHeld{false};

/// Current zoom factor (1 = no zoom), eased towards the target on the render thread.
float                                 currentFactor = 1.0f;
std::chrono::steady_clock::time_point lastUpdate{};

float updateFactor(ZoomConfig const& cfg) {
    float const target = cfg.enabled && zoomHeld.load(std::memory_order_relaxed) ? cfg.factor : 1.0f;
    auto const  now    = std::chrono::steady_clock::now();
    if (!cfg.smooth || lastUpdate == std::chrono::steady_clock::time_point{}) {
        currentFactor = target;
    } else {
        float const dt = std::chrono::duration<float>(now - lastUpdate).count();
        float const t  = 1.0f - std::exp(-std::fmin(dt, 0.25f) * 14.0f);
        currentFactor += (target - currentFactor) * t;
        if (std::fabs(currentFactor - target) < 0.001f) currentFactor = target;
    }
    lastUpdate = now;
    return currentFactor;
}

LL_TYPE_INSTANCE_HOOK(
    ZoomFovHook,
    ll::memory::HookPriority::Normal,
    LevelRendererPlayer,
    &LevelRendererPlayer::getFov,
    float,
    float a,
    bool  enableVariableFOV
) {
    float const fov    = origin(a, enableVariableFOV);
    float const factor = updateFactor(NaOptimizer::getInstance().config().zoom);
    return factor > 1.0001f ? fov / factor : fov;
}

bool hooked = false;

} // namespace

void registerZoomKey() {
    auto& key = ll::input::KeyRegistry::getInstance().getOrCreateKey("na_zoom", {'C'});
    key.registerButtonDownHandler([](::FocusImpact, ::IClientInstance&) { zoomHeld = true; });
    key.registerButtonUpHandler([](::FocusImpact, ::IClientInstance&) { zoomHeld = false; });
}

bool installZoom() {
    hooked = ZoomFovHook::hook() == 0;
    return hooked;
}

void uninstallZoom() {
    zoomHeld = false;
    if (hooked) ZoomFovHook::unhook();
    hooked = false;
}

} // namespace na_optimizer
