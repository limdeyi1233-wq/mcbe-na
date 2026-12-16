#pragma once

namespace na_optimizer {

/// Entity render distance: entities farther than this from the local player are not drawn.
struct EntityCullingConfig {
    bool  enabled             = true;
    float entityDistance      = 64.0f; ///< blocks, mobs and other entities
    float itemDistance        = 24.0f; ///< blocks, dropped items and XP orbs
    bool  alwaysRenderPlayers = true;
};

/// Engine particles (smoke, flames, crit, redstone dust ...), the ones resource packs cannot change.
struct ParticleConfig {
    bool  enabled     = true;
    float maxDistance = 32.0f; ///< blocks, particles farther away are not spawned
    int   keepPercent = 70;    ///< 1-100, share of the remaining particles that are spawned
};

/// OptiFine-style zoom while the zoom key (default C) is held.
struct ZoomConfig {
    bool  enabled = true;
    float factor  = 4.0f; ///< field of view is divided by this
    bool  smooth  = true;
};

/// FPS and statistics overlay, toggled with F6.
struct OverlayConfig {
    bool showOnStart = false;
};

/// Stored as config/config.json in the mod folder.
struct Config {
    int                 version = 1;
    EntityCullingConfig entityCulling{};
    ParticleConfig      particles{};
    ZoomConfig          zoom{};
    OverlayConfig       overlay{};
};

/// Clamp loaded values into safe ranges.
inline void sanitize(Config& c) {
    auto clampf = [](float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); };
    c.entityCulling.entityDistance = clampf(c.entityCulling.entityDistance, 8.0f, 512.0f);
    c.entityCulling.itemDistance   = clampf(c.entityCulling.itemDistance, 4.0f, 512.0f);
    c.particles.maxDistance        = clampf(c.particles.maxDistance, 4.0f, 256.0f);
    c.particles.keepPercent        = c.particles.keepPercent < 1 ? 1 : (c.particles.keepPercent > 100 ? 100 : c.particles.keepPercent);
    c.zoom.factor                  = clampf(c.zoom.factor, 1.5f, 16.0f);
}

} // namespace na_optimizer
