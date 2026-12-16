#include "Graphics.hpp"

#include <atomic>
#include <cerrno>
#include <cstdint>
#include <ctime>
#include <mutex>

#include <EGL/egl.h>
#include <android/native_window.h>
#include <dlfcn.h>

#include <pl/memory/Hook.hpp>

#include "Live.hpp"
#include "Overlay.hpp"
#include "Thermal.hpp"
#include "Timing.hpp"

namespace na_optimizer::graphics {
namespace {

using SwapBuffersFn           = EGLBoolean (*)(EGLDisplay, EGLSurface);
using SwapBuffersWithDamageFn = EGLBoolean (*)(EGLDisplay, EGLSurface, EGLint*, EGLint);
using SwapIntervalFn          = EGLBoolean (*)(EGLDisplay, EGLint);
using CreateWindowSurfaceFn   = EGLSurface (*)(EGLDisplay, EGLConfig, EGLNativeWindowType, EGLint const*);
using DestroySurfaceFn        = EGLBoolean (*)(EGLDisplay, EGLSurface);
// Android 11 / 12 NDK functions, looked up at run time.
using SetFrameRateFn             = std::int32_t (*)(ANativeWindow*, float, std::int8_t);
using SetFrameRateWithStrategyFn = std::int32_t (*)(ANativeWindow*, float, std::int8_t, std::int8_t);

constexpr std::int8_t kCompatibilityDefault   = 0; // ANATIVEWINDOW_FRAME_RATE_COMPATIBILITY_DEFAULT
constexpr std::int8_t kChangeOnlyIfSeamless   = 0; // ANATIVEWINDOW_CHANGE_FRAME_RATE_ONLY_IF_SEAMLESS
constexpr std::int8_t kChangeAlways           = 1; // ANATIVEWINDOW_CHANGE_FRAME_RATE_ALWAYS

struct Target {
    void* address  = nullptr;
    void* detour   = nullptr;
    void* original = nullptr;
    bool  hooked   = false;
};

Target gSwap, gSwapDamage, gInterval, gCreate, gDestroy;

SetFrameRateFn             gSetFrameRate             = nullptr;
SetFrameRateWithStrategyFn gSetFrameRateWithStrategy = nullptr;

// Render-thread state.
FramePacer gPacer;
FrameStats gStats;
thread_local bool gInPresent = false;

// The swap interval the game asked for last, restored when VSync goes back to "game default".
std::atomic<int>  gGameInterval{1};
std::atomic<bool> gIntervalOverridden{false};

// The game's window, held with a reference so it stays valid until its surface is destroyed.
std::mutex     gWindowMutex;
ANativeWindow* gWindow  = nullptr;
EGLSurface     gSurface = EGL_NO_SURFACE;
bool           gRefreshRequested = false;
std::atomic<bool> gRefreshApplied{false};

std::int64_t monotonicNow() {
    timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<std::int64_t>(ts.tv_sec) * kNanosPerSecond + ts.tv_nsec;
}

void sleepUntil(std::int64_t wake) {
    timespec ts{};
    ts.tv_sec  = static_cast<time_t>(wake / kNanosPerSecond);
    ts.tv_nsec = static_cast<long>(wake % kNanosPerSecond);
    while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, nullptr) == EINTR) {}
}

int desiredInterval(Live const& l) {
    if (l.active.load(std::memory_order_relaxed)) {
        int const mode = l.vsync.load(std::memory_order_relaxed);
        if (mode == 1) return 0;
        if (mode == 2) return 1;
    }
    return gGameInterval.load(std::memory_order_relaxed);
}

void applyVsync(EGLDisplay display, Live& l) {
    if (!l.vsyncDirty.exchange(false) || !gInterval.hooked) return;
    bool const override = l.active.load() && l.vsync.load() != 0;
    // Leave the game's own setting untouched until the user picks something else.
    if (!override && !gIntervalOverridden.load()) return;
    reinterpret_cast<SwapIntervalFn>(gInterval.original)(display, desiredInterval(l));
    gIntervalOverridden.store(override);
}

void applyRefreshLocked(Live& l) {
    if (!gWindow || (!gSetFrameRate && !gSetFrameRateWithStrategy)) {
        gRefreshApplied.store(false);
        return;
    }
    int const rate = l.active.load() ? l.refreshRate.load() : 0;
    if (rate <= 0 && !gRefreshRequested) return;
    std::int32_t result;
    if (gSetFrameRateWithStrategy) {
        result = gSetFrameRateWithStrategy(gWindow, static_cast<float>(rate), kCompatibilityDefault, rate > 0 ? kChangeAlways : kChangeOnlyIfSeamless);
    } else {
        result = gSetFrameRate(gWindow, static_cast<float>(rate), kCompatibilityDefault);
    }
    gRefreshRequested = rate > 0;
    gRefreshApplied.store(rate > 0 && result == 0);
}

void applyRefresh(Live& l) {
    if (!l.refreshDirty.exchange(false)) return;
    std::lock_guard lock(gWindowMutex);
    applyRefreshLocked(l);
}

/// Runs right before a frame is handed to the display.
void beforePresent(EGLDisplay display) {
    auto& l = live();
    applyVsync(display, l);
    applyRefresh(l);
    if (!l.active.load(std::memory_order_relaxed)) {
        gPacer.wakeTime(0, 0);
        return;
    }
    int const limit = effectiveFpsLimit(
        l.fpsLimit.load(std::memory_order_relaxed),
        l.thermalLimit.load(std::memory_order_relaxed),
        thermal::status(),
        l.thermalLimitFps.load(std::memory_order_relaxed)
    );
    std::int64_t const now  = monotonicNow();
    std::int64_t const wake = gPacer.wakeTime(now, limit);
    if (wake > now) sleepUntil(wake);
}

/// Runs right after a frame was handed to the display.
void afterPresent() {
    auto&         l = live();
    FrameSnapshot snapshot;
    bool const    fresh = gStats.onFrame(monotonicNow(), snapshot);
    bool const    shown = l.active.load(std::memory_order_relaxed) && l.showOverlay.load(std::memory_order_relaxed);
    bool const    dirty = l.overlayDirty.exchange(false);
    if (!shown) {
        if (dirty) overlay::hide();
        return;
    }
    static FrameSnapshot last;
    if (fresh) last = snapshot;
    if (!fresh && !dirty) return;
    int const userLimit = l.fpsLimit.load(std::memory_order_relaxed);
    int const status    = thermal::status();
    overlay::show(overlay::Info{
        .frame          = last,
        .userLimit      = userLimit,
        .appliedLimit   = effectiveFpsLimit(userLimit, l.thermalLimit.load(), status, l.thermalLimitFps.load()),
        .vsync          = l.vsync.load(std::memory_order_relaxed),
        .refreshRate    = l.refreshRate.load(std::memory_order_relaxed),
        .refreshApplied = gRefreshApplied.load(std::memory_order_relaxed),
        .thermalStatus  = status,
    });
}

/// Shared by both swap entry points. The guard keeps a swap that calls the other one internally
/// from being counted twice.
template <class Call>
EGLBoolean present(EGLDisplay display, Call&& call) {
    if (gInPresent) return call();
    gInPresent = true;
    beforePresent(display);
    EGLBoolean const result = call();
    afterPresent();
    gInPresent = false;
    return result;
}

EGLBoolean swapBuffersDetour(EGLDisplay display, EGLSurface surface) {
    return present(display, [&] { return reinterpret_cast<SwapBuffersFn>(gSwap.original)(display, surface); });
}

EGLBoolean swapBuffersWithDamageDetour(EGLDisplay display, EGLSurface surface, EGLint* rects, EGLint count) {
    return present(display, [&] {
        return reinterpret_cast<SwapBuffersWithDamageFn>(gSwapDamage.original)(display, surface, rects, count);
    });
}

EGLBoolean swapIntervalDetour(EGLDisplay display, EGLint interval) {
    gGameInterval.store(interval, std::memory_order_relaxed);
    auto& l = live();
    if (l.active.load() && l.vsync.load() != 0) {
        gIntervalOverridden.store(true);
        interval = desiredInterval(l);
    }
    return reinterpret_cast<SwapIntervalFn>(gInterval.original)(display, interval);
}

EGLSurface createWindowSurfaceDetour(EGLDisplay display, EGLConfig config, EGLNativeWindowType window, EGLint const* attributes) {
    EGLSurface const surface = reinterpret_cast<CreateWindowSurfaceFn>(gCreate.original)(display, config, window, attributes);
    if (surface != EGL_NO_SURFACE && window) {
        std::lock_guard lock(gWindowMutex);
        if (gWindow) ANativeWindow_release(gWindow);
        gWindow = window;
        ANativeWindow_acquire(gWindow);
        gSurface          = surface;
        gRefreshRequested = false;
        live().refreshDirty.store(true);
        // A new surface starts with the default swap interval: apply the override again.
        live().vsyncDirty.store(true);
    }
    return surface;
}

EGLBoolean destroySurfaceDetour(EGLDisplay display, EGLSurface surface) {
    {
        std::lock_guard lock(gWindowMutex);
        if (surface == gSurface && gWindow) {
            ANativeWindow_release(gWindow);
            gWindow  = nullptr;
            gSurface = EGL_NO_SURFACE;
            gRefreshApplied.store(false);
        }
    }
    return reinterpret_cast<DestroySurfaceFn>(gDestroy.original)(display, surface);
}

bool hookTarget(Target& t) {
    if (!t.address) return false;
    t.hooked = pl::memory::hook(t.address, t.detour, &t.original, pl::memory::HookPriority::Normal) == 0;
    return t.hooked;
}

void unhookTarget(Target& t) {
    if (t.hooked) pl::memory::unhook(t.address, t.detour);
    t.hooked = false;
}

} // namespace

HookReport install() {
    HookReport report;
    void*      egl = dlopen("libEGL.so", RTLD_NOW | RTLD_LOCAL);
    if (!egl) return report;

    gSwap.address    = dlsym(egl, "eglSwapBuffers");
    gSwap.detour     = reinterpret_cast<void*>(&swapBuffersDetour);
    gInterval.address = dlsym(egl, "eglSwapInterval");
    gInterval.detour = reinterpret_cast<void*>(&swapIntervalDetour);
    gCreate.address  = dlsym(egl, "eglCreateWindowSurface");
    gCreate.detour   = reinterpret_cast<void*>(&createWindowSurfaceDetour);
    gDestroy.address = dlsym(egl, "eglDestroySurface");
    gDestroy.detour  = reinterpret_cast<void*>(&destroySurfaceDetour);
    // Some renderers present with the damage-region variant instead of eglSwapBuffers.
    gSwapDamage.address = dlsym(egl, "eglSwapBuffersWithDamageKHR");
    if (!gSwapDamage.address) gSwapDamage.address = reinterpret_cast<void*>(eglGetProcAddress("eglSwapBuffersWithDamageKHR"));
    gSwapDamage.detour = reinterpret_cast<void*>(&swapBuffersWithDamageDetour);

    if (void* android = dlopen("libandroid.so", RTLD_NOW | RTLD_LOCAL)) {
        gSetFrameRate             = reinterpret_cast<SetFrameRateFn>(dlsym(android, "ANativeWindow_setFrameRate"));
        gSetFrameRateWithStrategy = reinterpret_cast<SetFrameRateWithStrategyFn>(dlsym(android, "ANativeWindow_setFrameRateWithChangeStrategy"));
    }

    report.swapBuffers           = hookTarget(gSwap);
    report.swapBuffersWithDamage = hookTarget(gSwapDamage);
    report.swapInterval          = hookTarget(gInterval);
    // The window is only needed for the refresh-rate request; both hooks or neither.
    if (hookTarget(gCreate) && !hookTarget(gDestroy)) unhookTarget(gCreate);
    report.windowSurface = gCreate.hooked && gDestroy.hooked;
    report.setFrameRate  = gSetFrameRate || gSetFrameRateWithStrategy;
    return report;
}

void uninstall() {
    unhookTarget(gSwap);
    unhookTarget(gSwapDamage);
    unhookTarget(gInterval);
    unhookTarget(gCreate);
    unhookTarget(gDestroy);
    std::lock_guard lock(gWindowMutex);
    if (gWindow) ANativeWindow_release(gWindow);
    gWindow  = nullptr;
    gSurface = EGL_NO_SURFACE;
}

} // namespace na_optimizer::graphics
