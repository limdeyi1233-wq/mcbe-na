// Client command /naopt: reload the config file or show current settings and statistics.

#include <string>

#include "fmt/format.h"
#include "ll/api/command/CommandHandle.h"
#include "ll/api/command/CommandRegistrar.h"
#include "ll/api/event/EventBus.h"
#include "ll/api/event/Listener.h"
#include "ll/api/event/ListenerBase.h"
#include "ll/api/event/command/ClientCommandRegisterEvent.h"
#include "mc/server/commands/CommandOrigin.h"
#include "mc/server/commands/CommandOutput.h"
#include "mc/server/commands/CommandPermissionLevel.h"

#include "mod/NaOptimizer.h"
#include "mod/Stats.h"
#include "mod/features/Features.h"

namespace na_optimizer {
namespace {

ll::event::ListenerPtr listener;

void registerCommand() {
    auto& command = ll::command::CommandRegistrar::getClientInstance().getOrCreateCommand(
        "naopt",
        "NA Optimizer: /naopt reload | status",
        CommandPermissionLevel::Any
    );
    command.overload().text("reload").execute([](CommandOrigin const&, CommandOutput& output) {
        NaOptimizer::getInstance().loadConfig();
        output.success("[NA] 已重新读取配置文件 config/config.json");
    });
    command.overload().text("status").execute([](CommandOrigin const&, CommandOutput& output) {
        auto const& c = NaOptimizer::getInstance().config();
        auto&       s = stats();
        output.success(fmt::format("[NA] FPS {:.0f}", currentFps()));
        output.success(fmt::format(
            "[NA] 实体渲染距离 {}：生物 {:.0f} 格，掉落物 {:.0f} 格；已跳过 {} 次 / 已绘制 {} 次",
            c.entityCulling.enabled ? "开" : "关",
            c.entityCulling.entityDistance,
            c.entityCulling.itemDistance,
            s.entitiesCulled.load(),
            s.entitiesDrawn.load()
        ));
        output.success(fmt::format(
            "[NA] 粒子限制 {}：{:.0f} 格内保留 {}%；已跳过 {} 个 / 已生成 {} 个",
            c.particles.enabled ? "开" : "关",
            c.particles.maxDistance,
            c.particles.keepPercent,
            s.particlesSkipped.load(),
            s.particlesSpawned.load()
        ));
        output.success(fmt::format("[NA] 缩放 {}：{:.1f} 倍", c.zoom.enabled ? "开" : "关", c.zoom.factor));
    });
}

} // namespace

void installCommands() {
    // LeviLamina clears and rebuilds client commands each time the client command registry is set
    // up, so register after it (low priority) every time.
    listener = ll::event::EventBus::getInstance().emplaceListener<ll::event::ClientCommandRegisterEvent>(
        [](ll::event::ClientCommandRegisterEvent&) { registerCommand(); },
        ll::event::EventPriority::Low
    );
}

void uninstallCommands() {
    if (listener) ll::event::EventBus::getInstance().removeListener(listener);
    listener = nullptr;
}

} // namespace na_optimizer
