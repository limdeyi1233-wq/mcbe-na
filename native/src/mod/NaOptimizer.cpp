#include "mod/NaOptimizer.h"

#include <exception>
#include <filesystem>

#include "ll/api/Config.h"
#include "ll/api/mod/RegisterHelper.h"
#include "ll/api/service/TargetedBedrock.h"
#include "mc/client/game/ClientInstance.h"
#include "mc/client/player/LocalPlayer.h"

#include "mod/Stats.h"
#include "mod/features/Features.h"

namespace na_optimizer {

Stats& stats() {
    static Stats instance;
    return instance;
}

NaOptimizer& NaOptimizer::getInstance() {
    static NaOptimizer instance;
    return instance;
}

std::optional<Vec3> localPlayerPosition() {
    auto client = ll::service::getClientInstance();
    if (!client) return std::nullopt;
    LocalPlayer* player = client->getLocalPlayer();
    if (!player) return std::nullopt;
    return player->getPosition();
}

bool NaOptimizer::loadConfig() {
    auto const path = getSelf().getConfigDir() / "config.json";
    Config     next{};
    try {
        if (!ll::config::loadConfig(next, path)) {
            // Missing or outdated file: write the current defaults merged with what was read.
            ll::config::saveConfig(next, path);
        }
    } catch (...) {
        getSelf().getLogger().error("Could not read {}, using defaults", path.string());
        next = Config{};
    }
    sanitize(next);
    mConfig = next;
    return true;
}

bool NaOptimizer::load() {
    loadConfig();
    // Keys must exist before the game builds its input mappings, so register them early.
    registerZoomKey();
    registerOverlayKey();
    return true;
}

bool NaOptimizer::enable() {
    auto& logger = getSelf().getLogger();
    auto  report = [&](char const* feature, bool ok) {
        if (ok) logger.info("{}: on", feature);
        else logger.warn("{}: hook failed, feature disabled (is this the supported game version?)", feature);
    };
    report("Entity render distance", installEntityCulling());
    report("Particle limiter", installParticleLimiter());
    report("Zoom", installZoom());
    installOverlay();
    installCommands();
    logger.info("NA Optimizer enabled. Hold C to zoom, F6 toggles the FPS overlay, /naopt for commands.");
    return true;
}

bool NaOptimizer::disable() {
    uninstallCommands();
    uninstallOverlay();
    uninstallZoom();
    uninstallParticleLimiter();
    uninstallEntityCulling();
    return true;
}

} // namespace na_optimizer

LL_REGISTER_MOD(na_optimizer::NaOptimizer, na_optimizer::NaOptimizer::getInstance());
