#pragma once
// Frame pacing and frame statistics. Pure logic with no Android dependencies, so the host unit
// tests in tests/ can exercise it.

#include <algorithm>
#include <cstdint>

namespace na_optimizer {

inline constexpr std::int64_t kNanosPerSecond = 1'000'000'000;

/// Spaces presented frames evenly at a target rate. Call `wakeTime` right before presenting; it
/// returns the time to sleep until (equal to `now` when no wait is needed).
class FramePacer {
public:
    std::int64_t wakeTime(std::int64_t now, int fps) {
        if (fps <= 0) {
            mNext = 0;
            mFps  = 0;
            return now;
        }
        std::int64_t const interval = kNanosPerSecond / fps;
        // Start over when the limit changes, on the first frame, or after falling more than a frame
        // behind (a slow frame or the game being paused): never present a burst to catch up.
        if (fps != mFps || mNext == 0 || now - mNext > interval) {
            mFps  = fps;
            mNext = now;
        }
        std::int64_t const wake = std::max(now, mNext);
        mNext += interval;
        return wake;
    }

private:
    std::int64_t mNext = 0;
    int          mFps  = 0;
};

struct FrameSnapshot {
    double fps     = 0; ///< frames per second over the last window
    double avgMs   = 0; ///< average frame time
    double worstMs = 0; ///< longest frame in the window
};

/// Collects present-to-present times and produces a snapshot about twice a second.
class FrameStats {
public:
    static constexpr std::int64_t kWindow = kNanosPerSecond / 2;
    /// Gaps longer than this (the app was in the background, a loading screen) start a new window.
    static constexpr std::int64_t kMaxGap = 2 * kNanosPerSecond;

    /// Records a frame presented at `now`. Returns true and fills `out` when a window completes.
    bool onFrame(std::int64_t now, FrameSnapshot& out) {
        if (mLast == 0 || now - mLast > kMaxGap || now < mLast) {
            mLast        = now;
            mWindowStart = now;
            mFrames      = 0;
            mWorst       = 0;
            return false;
        }
        std::int64_t const frame = now - mLast;
        mLast                    = now;
        mFrames++;
        mWorst = std::max(mWorst, frame);

        std::int64_t const elapsed = now - mWindowStart;
        if (elapsed < kWindow) return false;

        out.fps      = static_cast<double>(mFrames) * kNanosPerSecond / static_cast<double>(elapsed);
        out.avgMs    = static_cast<double>(elapsed) / mFrames / 1e6;
        out.worstMs  = static_cast<double>(mWorst) / 1e6;
        mWindowStart = now;
        mFrames      = 0;
        mWorst       = 0;
        return true;
    }

private:
    std::int64_t mLast        = 0;
    std::int64_t mWindowStart = 0;
    std::int64_t mWorst       = 0;
    int          mFrames      = 0;
};

/// The frame limit actually applied: the user's limit, lowered while the phone is hot if the
/// thermal limit is on. 0 means unlimited.
inline int effectiveFpsLimit(int userLimit, bool thermalLimitOn, int thermalStatus, int thermalLimitFps) {
    // AThermalStatus: 0 none, 1 light, 2 moderate, 3 severe ... Throttling usually starts at moderate.
    constexpr int kModerate = 2;
    if (!thermalLimitOn || thermalStatus < kModerate || thermalLimitFps <= 0) return userLimit;
    return userLimit > 0 ? std::min(userLimit, thermalLimitFps) : thermalLimitFps;
}

} // namespace na_optimizer
