// FPS and statistics overlay in the top-left corner, toggled with F6 (rebindable).
// Native mods can measure real frame times, which the add-on's script API cannot.

#include <atomic>
#include <chrono>
#include <cstdint>
#include <optional>
#include <string>

#include "fmt/format.h"
#include "ll/api/event/EventBus.h"
#include "ll/api/event/Listener.h"
#include "ll/api/event/render/UIRenderEvent.h"
#include "ll/api/input/KeyRegistry.h"
#include "mc/client/game/IClientInstance.h"
#include "mc/client/gui/CaretMeasureData.h"
#include "mc/client/gui/TextAlignment.h"
#include "mc/client/gui/TextMeasureData.h"
#include "mc/client/gui/screens/ScreenView.h"
#include "mc/client/renderer/screen/MinecraftUIRenderContext.h"
#include "mc/deps/core/math/Color.h"
#include "mc/deps/input/RectangleArea.h"
#include "mc/deps/input/enums/FocusImpact.h"

#include "mod/NaOptimizer.h"
#include "mod/Stats.h"
#include "mod/features/Features.h"

namespace na_optimizer {
namespace {

using Clock = std::chrono::steady_clock;

std::atomic<bool>      visible{false};
ll::event::ListenerPtr listener;

struct FrameStats {
    Clock::time_point windowStart{};
    Clock::time_point lastFrame{};
    int               frames     = 0;
    double            maxFrameMs = 0;
    // Results of the last full second.
    double fps     = 0;
    double avgMs   = 0;
    double worstMs = 0;
    // Counters at the start of the window, to show per-second rates.
    uint64_t drawn0 = 0, culled0 = 0, spawned0 = 0, skipped0 = 0;
    uint64_t drawnPerSec = 0, culledPerSec = 0, spawnedPerSec = 0, skippedPerSec = 0;
};

FrameStats frame;
std::atomic<double> lastFps{0};

void countFrame() {
    auto const now = Clock::now();
    if (frame.windowStart == Clock::time_point{}) {
        frame.windowStart = frame.lastFrame = now;
        return;
    }
    double const frameMs = std::chrono::duration<double, std::milli>(now - frame.lastFrame).count();
    frame.lastFrame      = now;
    frame.frames++;
    if (frameMs > frame.maxFrameMs) frame.maxFrameMs = frameMs;

    double const windowSec = std::chrono::duration<double>(now - frame.windowStart).count();
    if (windowSec < 1.0) return;

    auto& s             = stats();
    auto  drawn         = s.entitiesDrawn.load(std::memory_order_relaxed);
    auto  culled        = s.entitiesCulled.load(std::memory_order_relaxed);
    auto  spawned       = s.particlesSpawned.load(std::memory_order_relaxed);
    auto  skipped       = s.particlesSkipped.load(std::memory_order_relaxed);
    frame.fps           = frame.frames / windowSec;
    frame.avgMs         = windowSec * 1000.0 / frame.frames;
    frame.worstMs       = frame.maxFrameMs;
    frame.drawnPerSec   = static_cast<uint64_t>((drawn - frame.drawn0) / windowSec);
    frame.culledPerSec  = static_cast<uint64_t>((culled - frame.culled0) / windowSec);
    frame.spawnedPerSec = static_cast<uint64_t>((spawned - frame.spawned0) / windowSec);
    frame.skippedPerSec = static_cast<uint64_t>((skipped - frame.skipped0) / windowSec);
    frame.drawn0        = drawn;
    frame.culled0       = culled;
    frame.spawned0      = spawned;
    frame.skipped0      = skipped;
    frame.windowStart   = now;
    frame.frames        = 0;
    frame.maxFrameMs    = 0;
    lastFps.store(frame.fps, std::memory_order_relaxed);
}

void drawLine(MinecraftUIRenderContext& ctx, float y, std::string text, mce::Color const& color) {
    RectangleArea const    rect{4.0f, 420.0f, y, y + 10.0f};
    TextMeasureData const  measure{1.0f, 0.0f, true, true, false, ui::TextAlignment::Left};
    CaretMeasureData const caret{-1, false};
    ctx.drawDebugText(rect, std::move(text), color, 1.0f, ui::TextAlignment::Left, measure, caret);
}

void drawOverlay(MinecraftUIRenderContext& ctx) {
    mce::Color const white(1.0f, 1.0f, 1.0f, 1.0f);
    mce::Color const fpsColor = frame.fps >= 55   ? mce::Color(0.4f, 1.0f, 0.4f, 1.0f)
                              : frame.fps >= 30 ? mce::Color(1.0f, 0.9f, 0.3f, 1.0f)
                                                : mce::Color(1.0f, 0.4f, 0.4f, 1.0f);
    drawLine(ctx, 4.0f, fmt::format("FPS {:.0f}  frame {:.1f} ms  worst {:.1f} ms", frame.fps, frame.avgMs, frame.worstMs), fpsColor);
    drawLine(ctx, 14.0f, fmt::format("Entities drawn {}/s  culled {}/s", frame.drawnPerSec, frame.culledPerSec), white);
    drawLine(ctx, 24.0f, fmt::format("Particles spawned {}/s  skipped {}/s", frame.spawnedPerSec, frame.skippedPerSec), white);
    ctx.flushText(0.0f, std::nullopt);
}

} // namespace

double currentFps() { return lastFps.load(std::memory_order_relaxed); }

void registerOverlayKey() {
    auto& key = ll::input::KeyRegistry::getInstance().getOrCreateKey("na_overlay", {0x75 /* VK_F6 */});
    key.registerButtonDownHandler([](::FocusImpact, ::IClientInstance&) { visible = !visible.load(); });
}

void installOverlay() {
    visible  = NaOptimizer::getInstance().config().overlay.showOnStart;
    listener = ll::event::EventBus::getInstance().emplaceListener<ll::event::AfterUIRenderEvent>(
        [](ll::event::AfterUIRenderEvent& ev) {
            // Count frames once per frame: only when the in-game HUD is drawn.
            if (ev.screenView().getScreenName().find("hud_screen") == std::string::npos) return;
            countFrame();
            if (visible.load(std::memory_order_relaxed)) drawOverlay(ev.uiRenderContext());
        }
    );
}

void uninstallOverlay() {
    if (listener) ll::event::EventBus::getInstance().removeListener(listener);
    listener = nullptr;
}

} // namespace na_optimizer
