// NA Optimizer for LeviLauncher on Android: lifecycle, settings and the Mod Menu page.

#include <cmath>
#include <cstdlib>
#include <mutex>
#include <optional>
#include <string>
#include <string_view>

#include <pl/Config.hpp>
#include <pl/Mod.hpp>
#include <pl/ModMenu.hpp>

#include "Graphics.hpp"
#include "MenuSchema.hpp"
#include "Live.hpp"
#include "Overlay.hpp"
#include "Settings.hpp"
#include "SettingsSchema.hpp"
#include "Thermal.hpp"

namespace na_optimizer {
namespace {

std::optional<bool> parseBool(std::string_view value) {
    if (value == "true" || value == "1" || value == "on") return true;
    if (value == "false" || value == "0" || value == "off") return false;
    return std::nullopt;
}

std::optional<int> parseInt(std::string_view value) {
    std::string const text(value);
    char*             end    = nullptr;
    double const      parsed = std::strtod(text.c_str(), &end);
    if (end == text.c_str() || !std::isfinite(parsed)) return std::nullopt;
    return static_cast<int>(std::lround(parsed));
}

class NaOptimizerMod {
public:
    static NaOptimizerMod& instance() {
        static NaOptimizerMod mod;
        return mod;
    }

    NaOptimizerMod() : mSelf(*ll::mod::NativeMod::current()) {}

    bool load() {
        auto& log = mSelf.getLogger();
        {
            std::lock_guard lock(mMutex);
            mConfig.emplace(
                Settings{},
                mSelf.getConfigDir() / "config.json",
                mSelf.getConfigDir() / "config.schema.json"
            );
            if (!mConfig->load()) log.warn("Could not read config.json, using defaults");
            normalize(mConfig->value());
            if (!mConfig->save()) log.warn("Could not write {}", mConfig->configPath().string());
            publish(mConfig->value());
        }

        // Hook EGL as early as possible so the game's surface and swap interval are seen from the start.
        auto const hooks = graphics::install();
        thermal::start();
        log.info(
            "EGL hooks: present {}, present-with-damage {}, swap interval {}, window {}; refresh-rate API {}; thermal status {}",
            hooks.swapBuffers, hooks.swapBuffersWithDamage, hooks.swapInterval, hooks.windowSurface, hooks.setFrameRate,
            thermal::status()
        );
        if (!hooks.swapBuffers && !hooks.swapBuffersWithDamage) {
            log.error("No present hook: the frame limiter and FPS overlay will not work");
        }
        mRefreshSupported = hooks.windowSurface && hooks.setFrameRate;
        return true;
    }

    bool enable() {
        live().active.store(true);
        bool const registered = pl::modmenu::ModuleBuilder(overlay::kModuleId, "NA 优化")
                                    .modId(mSelf.getId())
                                    .description("帧率上限、发热限帧、垂直同步、刷新率和 FPS 面板。")
                                    .defaultEnabled(true)
                                    .onToggle(&NaOptimizerMod::onToggle)
                                    .onConfigChanged(&NaOptimizerMod::onConfigChanged)
                                    .registerModule();
        if (!registered) {
            mSelf.getLogger().error("Could not register the Mod Menu page; settings can still be changed in config.json");
        } else {
            refreshSchema();
        }
        mRegistered = registered;
        live().overlayDirty.store(true);
        mSelf.getLogger().info("NA Optimizer enabled");
        return true;
    }

    bool disable() {
        live().active.store(false);
        live().vsyncDirty.store(true);
        live().refreshDirty.store(true);
        if (mRegistered) {
            overlay::hide();
            pl::modmenu::clearConfigSchema(overlay::kModuleId);
            pl::modmenu::unregisterModule(overlay::kModuleId);
            mRegistered = false;
        }
        return true;
    }

    bool unload() {
        disable();
        graphics::uninstall();
        thermal::stop();
        return true;
    }

private:
    ll::mod::NativeMod&                          mSelf;
    std::mutex                                   mMutex;
    std::optional<pl::config::ConfigFile<Settings>> mConfig;
    bool                                         mRegistered       = false;
    bool                                         mRefreshSupported = false;

    static void onToggle(std::string_view moduleId, bool enabled) {
        if (moduleId != overlay::kModuleId) return;
        auto& l = live();
        l.active.store(enabled);
        l.vsyncDirty.store(true);
        l.refreshDirty.store(true);
        l.overlayDirty.store(true);
        if (!enabled) overlay::hide();
    }

    static void onConfigChanged(std::string_view moduleId, std::string_view key, std::string_view value) {
        if (moduleId == overlay::kModuleId) instance().handleConfigChanged(key, value);
    }

    void handleConfigChanged(std::string_view key, std::string_view value) {
        bool schemaChanged = false;
        {
            std::lock_guard lock(mMutex);
            if (!mConfig) return;
            Settings& s      = mConfig->value();
            auto      setBool = [&](bool& field) {
                if (auto v = parseBool(value)) field = *v;
            };
            auto setInt = [&](int& field) {
                if (auto v = parseInt(value)) field = *v;
            };
            if (key == "showOverlay") setBool(s.showOverlay);
            else if (key == "overlayDetails") setBool(s.overlayDetails);
            else if (key == "overlayCorner") setInt(s.overlayCorner);
            else if (key == "overlayTextSize") setInt(s.overlayTextSize);
            else if (key == "fpsLimit") setInt(s.fpsLimit);
            else if (key == "thermalLimit") {
                setBool(s.thermalLimit);
                schemaChanged = true; // shows or hides the hot limit choice
            } else if (key == "thermalLimitFps") setInt(s.thermalLimitFps);
            else if (key == "vsync") setInt(s.vsync);
            else if (key == "refreshRate") setInt(s.refreshRate);
            else return;
            normalize(s);
            if (!mConfig->save()) mSelf.getLogger().warn("Could not save config.json");
            publish(s);
        }
        if (schemaChanged) refreshSchema();
    }

    void refreshSchema() {
        Settings s;
        {
            std::lock_guard lock(mMutex);
            if (mConfig) s = mConfig->value();
        }
        pl::modmenu::setConfigSchemaJson(overlay::kModuleId, buildMenuSchema(s, mRefreshSupported));
    }
};

} // namespace
} // namespace na_optimizer

PL_REGISTER_MOD(na_optimizer::NaOptimizerMod, na_optimizer::NaOptimizerMod::instance())
