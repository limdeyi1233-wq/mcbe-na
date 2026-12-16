// Entity render distance: skip drawing entities that are far from the local player.
// Bedrock has no entity render distance setting; crowded farms and item floods cost a lot of FPS.

#include "ll/api/memory/Hook.h"
#include "mc/client/renderer/BaseActorRenderContext.h"
#include "mc/client/renderer/actor/ActorRenderDispatcher.h"
#include "mc/deps/core/math/Vec2.h"
#include "mc/deps/core/math/Vec3.h"
#include "mc/world/actor/Actor.h"
#include "mc/world/actor/ActorType.h"

#include "mod/NaOptimizer.h"
#include "mod/Stats.h"
#include "mod/features/Features.h"

namespace na_optimizer {
namespace {

bool shouldCull(Actor& entity, EntityCullingConfig const& cfg) {
    if (cfg.alwaysRenderPlayers && entity.isPlayer()) return false;
    auto const player = localPlayerPosition();
    if (!player) return false;
    auto const  type  = entity.getEntityTypeId();
    bool const  item  = type == ActorType::ItemEntity || type == ActorType::Experience;
    float const limit = item ? cfg.itemDistance : cfg.entityDistance;
    return entity.distanceToSqr(*player) > limit * limit;
}

LL_TYPE_INSTANCE_HOOK(
    EntityCullingHook,
    ll::memory::HookPriority::Normal,
    ActorRenderDispatcher,
    &ActorRenderDispatcher::render,
    void,
    ::BaseActorRenderContext& entityRenderContext,
    ::Actor&                  entity,
    ::Vec3 const&             cameraTargetPos,
    ::Vec3 const&             pos,
    ::Vec2 const&             rot,
    bool                      ignoreLighting
) {
    auto const& cfg = NaOptimizer::getInstance().config().entityCulling;
    if (cfg.enabled && shouldCull(entity, cfg)) {
        stats().entitiesCulled.fetch_add(1, std::memory_order_relaxed);
        return;
    }
    stats().entitiesDrawn.fetch_add(1, std::memory_order_relaxed);
    origin(entityRenderContext, entity, cameraTargetPos, pos, rot, ignoreLighting);
}

bool hooked = false;

} // namespace

bool installEntityCulling() {
    hooked = EntityCullingHook::hook() == 0;
    return hooked;
}

void uninstallEntityCulling() {
    if (hooked) EntityCullingHook::unhook();
    hooked = false;
}

} // namespace na_optimizer
