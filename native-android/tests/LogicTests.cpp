// Host unit tests for the frame timing logic and settings. Built and run by CI with the host compiler:
//   cmake -S native-android -B build/host && cmake --build build/host && ctest --test-dir build/host

#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "Settings.hpp"
#include "Timing.hpp"

using namespace na_optimizer;

static int failures = 0;

#define CHECK(cond)                                                                                \
    do {                                                                                           \
        if (!(cond)) {                                                                             \
            std::fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, #cond);         \
            failures++;                                                                            \
        }                                                                                          \
    } while (0)

static constexpr std::int64_t ms(double v) { return static_cast<std::int64_t>(v * 1e6); }

static void pacerUnlimitedNeverWaits() {
    FramePacer p;
    for (std::int64_t t = 1; t < ms(100); t += ms(3)) CHECK(p.wakeTime(t, 0) == t);
}

static void pacerSpacesFastFrames() {
    // The game could render every 5 ms; at a 60 FPS limit the frames must be ~16.67 ms apart.
    FramePacer   p;
    std::int64_t now      = ms(1000);
    std::int64_t lastWake = 0;
    for (int i = 0; i < 120; i++) {
        std::int64_t const wake = p.wakeTime(now, 60);
        CHECK(wake >= now);
        if (i > 0) {
            double const gap = static_cast<double>(wake - lastWake) / 1e6;
            CHECK(std::fabs(gap - 1000.0 / 60.0) < 0.01);
        }
        lastWake = wake;
        now      = wake + ms(5); // next frame is ready 5 ms after presenting
    }
}

static void pacerDoesNotBurstAfterSlowFrame() {
    FramePacer   p;
    std::int64_t now = ms(1000);
    p.wakeTime(now, 30);
    now += ms(200); // a long hitch
    std::int64_t const wake = p.wakeTime(now, 30);
    CHECK(wake == now);
    // The next frame, ready immediately, still waits a full interval.
    std::int64_t const next = p.wakeTime(now + ms(1), 30);
    CHECK(next - wake >= ms(33));
}

static void pacerKeepsCadenceWhenSlightlyLate() {
    FramePacer   p;
    std::int64_t now = ms(1000);
    std::int64_t w0  = p.wakeTime(now, 50); // 20 ms interval
    // Ready 2 ms after the deadline: presents at once, and the following deadline stays on the grid.
    std::int64_t w1 = p.wakeTime(w0 + ms(22), 50);
    CHECK(w1 == w0 + ms(22));
    std::int64_t w2 = p.wakeTime(w1 + ms(1), 50);
    CHECK(w2 == w0 + ms(40));
}

static void statsReportsSteadyFrameRate() {
    FrameStats    s;
    FrameSnapshot snap;
    int           reports = 0;
    std::int64_t  t       = ms(5000);
    for (int i = 0; i < 300; i++) {
        t += ms(1000.0 / 60.0);
        if (s.onFrame(t, snap)) {
            reports++;
            CHECK(std::fabs(snap.fps - 60.0) < 0.5);
            CHECK(std::fabs(snap.avgMs - 16.67) < 0.05);
            CHECK(std::fabs(snap.worstMs - 16.67) < 0.05);
        }
    }
    CHECK(reports >= 8 && reports <= 10);
}

static void statsTracksWorstFrame() {
    FrameStats    s;
    FrameSnapshot snap;
    std::int64_t  t     = ms(1000);
    bool          found = false;
    s.onFrame(t, snap);
    for (int i = 0; i < 100 && !found; i++) {
        t += (i == 10) ? ms(80) : ms(10);
        if (s.onFrame(t, snap)) {
            found = true;
            CHECK(std::fabs(snap.worstMs - 80.0) < 0.01);
        }
    }
    CHECK(found);
}

static void statsIgnoresBackgroundGap() {
    FrameStats    s;
    FrameSnapshot snap;
    std::int64_t  t = ms(1000);
    s.onFrame(t, snap);
    t += ms(10);
    s.onFrame(t, snap);
    t += ms(30000); // the app was in the background for 30 s
    CHECK(!s.onFrame(t, snap));
    bool reported = false;
    for (int i = 0; i < 100 && !reported; i++) {
        t += ms(10);
        if (s.onFrame(t, snap)) {
            reported = true;
            CHECK(snap.worstMs < 11.0);
        }
    }
    CHECK(reported);
}

static void thermalLimit() {
    CHECK(effectiveFpsLimit(0, false, 4, 30) == 0);
    CHECK(effectiveFpsLimit(60, false, 4, 30) == 60);
    CHECK(effectiveFpsLimit(60, true, 1, 30) == 60); // light: no change
    CHECK(effectiveFpsLimit(60, true, 2, 30) == 30); // moderate: limited
    CHECK(effectiveFpsLimit(0, true, 3, 30) == 30);  // unlimited becomes the hot limit
    CHECK(effectiveFpsLimit(20, true, 3, 30) == 20); // a lower user limit stays
    CHECK(effectiveFpsLimit(60, true, -1, 30) == 60); // unknown status
}

static void settingsNormalize() {
    Settings s;
    s.version         = 0;
    s.overlayCorner   = 9;
    s.overlayTextSize = 2;
    s.fpsLimit        = 59;
    s.thermalLimitFps = 100;
    s.vsync           = -3;
    s.refreshRate     = 100;
    normalize(s);
    CHECK(s.version == Settings{}.version);
    CHECK(s.overlayCorner == 3);
    CHECK(s.overlayTextSize == kMinTextSize);
    CHECK(s.fpsLimit == 60);
    CHECK(s.thermalLimitFps == 40);
    CHECK(s.vsync == 0);
    CHECK(s.refreshRate == 90);

    Settings d;
    normalize(d);
    Settings const fresh;
    CHECK(d.fpsLimit == fresh.fpsLimit && d.refreshRate == fresh.refreshRate && d.overlayTextSize == fresh.overlayTextSize);
}

int main() {
    pacerUnlimitedNeverWaits();
    pacerSpacesFastFrames();
    pacerDoesNotBurstAfterSlowFrame();
    pacerKeepsCadenceWhenSlightlyLate();
    statsReportsSteadyFrameRate();
    statsTracksWorstFrame();
    statsIgnoresBackgroundGap();
    thermalLimit();
    settingsNormalize();
    if (failures) {
        std::fprintf(stderr, "%d check(s) failed\n", failures);
        return EXIT_FAILURE;
    }
    std::puts("all logic tests passed");
    return EXIT_SUCCESS;
}
