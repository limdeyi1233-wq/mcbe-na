// Engine particle limiter: drops far-away particles and thins out the rest. These are the
// hard-coded particles (smoke, flames, crits, redstone dust ...) that a resource pack cannot change;
// the data-driven ones are handled by the resource pack's particle levels.

#include <cstdint>

#include "ll/api/memory/Hook.h"
#include "mc/client/particle/ParticleEngine.h"
#include "mc/comprehensive/ParticleType.h"
#include "mc/deps/core/math/Vec3.h"

#include "mod/NaOptimizer.h"
#include "mod/Stats.h"
#include "mod/features/Features.h"

namespace na_optimizer {
namespace {

/// Small, fast per-thread random number generator (xorshift32).
uint32_t nextRandom() {
    thread_local uint32_t state = 0x9e3779b9u;
    state ^= state << 13;
    state ^= state >> 17;
    state ^= state << 5;
    return state;
}

bool shouldSkip(Vec3 const& pos, ParticleConfig const& cfg) {
    if (auto const player = localPlayerPosition()) {
        float const dx = pos.x - player->x;
        float const dy = pos.y - player->y;
        float const dz = pos.z - player->z;
        if (dx * dx + dy * dy + dz * dz > cfg.maxDistance * cfg.maxDistance) return true;
    }
    return cfg.keepPercent < 100 && static_cast<int>(nextRandom() % 100u) >= cfg.keepPercent;
}

LL_TYPE_INSTANCE_HOOK(
    ParticleLimiterHook,
    ll::memory::HookPriority::Normal,
    ParticleEngine,
    &ParticleEngine::_emitParticleNew,
    void,
    ::ParticleSystemEngine& particleSystemEngine,
    ::ParticleType          type,
    ::Vec3 const&           pos,
    ::Vec3 const&           dir,
    int                     data
) {
    auto const& cfg = NaOptimizer::getInstance().config().particles;
    if (cfg.enabled && shouldSkip(pos, cfg)) {
        stats().particlesSkipped.fetch_add(1, std::memory_order_relaxed);
        return;
    }
    stats().particlesSpawned.fetch_add(1, std::memory_order_relaxed);
    origin(particleSystemEngine, type, pos, dir, data);
}

bool hooked = false;

} // namespace

bool installParticleLimiter() {
    hooked = ParticleLimiterHook::hook() == 0;
    return hooked;
}

void uninstallParticleLimiter() {
    if (hooked) ParticleLimiterHook::unhook();
    hooked = false;
}

} // namespace na_optimizer
