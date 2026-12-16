#pragma once

#include <optional>

#include "ll/api/mod/NativeMod.h"
#include "mc/deps/core/math/Vec3.h"

#include "mod/Config.h"

namespace na_optimizer {

class NaOptimizer {
public:
    static NaOptimizer& getInstance();

    NaOptimizer() : mSelf(*ll::mod::NativeMod::current()) {}

    [[nodiscard]] ll::mod::NativeMod& getSelf() const { return mSelf; }

    [[nodiscard]] Config const& config() const { return mConfig; }

    /// Read config/config.json (writing defaults when it is missing). Returns false on failure.
    bool loadConfig();

    bool load();
    bool enable();
    bool disable();

private:
    ll::mod::NativeMod& mSelf;
    Config              mConfig;
};

/// Feet position of the local player, if the client is in a world.
std::optional<Vec3> localPlayerPosition();

} // namespace na_optimizer
