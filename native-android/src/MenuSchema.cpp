#include "MenuSchema.hpp"

#include <string>
#include <utility>
#include <vector>

#include <pl/ModMenuConfig.hpp>

namespace na_optimizer {
namespace {

using pl::modmenu::ConfigChoiceStyleV2;
using pl::modmenu::ConfigConditionOpV2;
using pl::modmenu::ConfigControlTypeV2;
using pl::modmenu::ConfigNodeV2;
using pl::modmenu::ConfigOptionV2;

std::string boolValue(bool v) { return v ? "true" : "false"; }

ConfigNodeV2 toggle(std::string key, std::string category, std::string title, std::string description, bool value, bool fallback) {
    ConfigNodeV2 node;
    node.id              = key;
    node.key             = std::move(key);
    node.category        = std::move(category);
    node.title           = std::move(title);
    node.description     = std::move(description);
    node.type            = ConfigControlTypeV2::Toggle;
    node.defaultValue    = boolValue(fallback);
    node.currentValue    = boolValue(value);
    node.hasCurrentValue = true;
    return node;
}

ConfigNodeV2 choice(
    std::string                                       key,
    std::string                                       category,
    std::string                                       title,
    std::string                                       description,
    int                                               value,
    int                                               fallback,
    std::vector<std::pair<int, std::string>> const& options
) {
    ConfigNodeV2 node;
    node.id              = key;
    node.key             = std::move(key);
    node.category        = std::move(category);
    node.title           = std::move(title);
    node.description     = std::move(description);
    node.type            = ConfigControlTypeV2::Choice;
    node.choiceStyle     = options.size() <= 4 ? ConfigChoiceStyleV2::Segmented : ConfigChoiceStyleV2::Chips;
    node.defaultValue    = std::to_string(fallback);
    node.currentValue    = std::to_string(value);
    node.hasCurrentValue = true;
    for (auto const& [optionValue, label] : options) {
        node.options.push_back(ConfigOptionV2{.value = std::to_string(optionValue), .label = label});
    }
    return node;
}

ConfigNodeV2 info(std::string id, std::string category, std::string title, std::string description) {
    ConfigNodeV2 node;
    node.id          = std::move(id);
    node.category    = std::move(category);
    node.title       = std::move(title);
    node.description = std::move(description);
    node.type        = ConfigControlTypeV2::Info;
    return node;
}

std::vector<std::pair<int, std::string>> fpsOptions() {
    std::vector<std::pair<int, std::string>> options;
    for (int fps : kFpsLimits) options.emplace_back(fps, fps == 0 ? "不限制" : std::to_string(fps));
    return options;
}

std::vector<std::pair<int, std::string>> refreshOptions() {
    std::vector<std::pair<int, std::string>> options;
    for (int hz : kRefreshRates) options.emplace_back(hz, hz == 0 ? "系统默认" : std::to_string(hz) + " Hz");
    return options;
}

} // namespace

std::string buildMenuSchema(Settings const& s, bool refreshSupported) {
    Settings const d{}; // defaults, for the menu's reset
    pl::modmenu::ConfigSchemaBuilder schema;
    schema.category("overlay", "性能面板", "在屏幕角落显示 FPS 和帧时间。")
        .category("fps", "帧率", "限制帧率能减少发热和耗电，让画面更稳定。")
        .category("display", "屏幕", "垂直同步和刷新率。")
        .category("about", "说明")
        .defaultCategory("overlay");

    schema.node(toggle("showOverlay", "overlay", "显示性能面板", "FPS、平均帧时间和最慢一帧的时间（每 0.5 秒更新）。", s.showOverlay, d.showOverlay));
    schema.node(toggle("overlayDetails", "overlay", "显示详细信息", "第二行显示帧率上限、垂直同步、刷新率和手机温度状态。", s.overlayDetails, d.overlayDetails));
    schema.node(choice("overlayCorner", "overlay", "位置", "", s.overlayCorner, d.overlayCorner, {{0, "左上"}, {1, "右上"}, {2, "左下"}, {3, "右下"}}));
    ConfigNodeV2 size;
    size.id              = "overlayTextSize";
    size.key             = "overlayTextSize";
    size.category        = "overlay";
    size.title           = "字号";
    size.type            = ConfigControlTypeV2::SliderInt;
    size.minValue        = std::to_string(kMinTextSize);
    size.maxValue        = std::to_string(kMaxTextSize);
    size.step            = "2";
    size.unit            = "px";
    size.defaultValue    = std::to_string(d.overlayTextSize);
    size.currentValue    = std::to_string(s.overlayTextSize);
    size.hasCurrentValue = true;
    schema.node(std::move(size));

    schema.node(choice(
        "fpsLimit", "fps", "帧率上限",
        "60 Hz 屏幕建议选 30 或 60；120 Hz 屏幕可以选 40、60 或 120。选不能整除刷新率的数值（例如 60 Hz 上选 45）画面会有轻微顿挫。",
        s.fpsLimit, d.fpsLimit, fpsOptions()
    ));
    schema.node(toggle(
        "thermalLimit", "fps", "发热时自动限帧",
        "系统报告手机发热（中等及以上）时降低帧率，凉下来后恢复。可以避免过热降频造成的突然卡顿。需要 Android 11 或更新。",
        s.thermalLimit, d.thermalLimit
    ));
    auto hot = choice("thermalLimitFps", "fps", "发热时的帧率上限", "", s.thermalLimitFps, d.thermalLimitFps, {{20, "20"}, {30, "30"}, {40, "40"}});
    hot.visibleWhen.push_back({.key = "thermalLimit", .op = ConfigConditionOpV2::Truthy});
    schema.node(std::move(hot));

    schema.node(choice(
        "vsync", "display", "垂直同步",
        "关闭后帧率可以超过屏幕刷新率，操作延迟更低，但更耗电、更热。已经装了 Sodium+ 并让它管理垂直同步时，这里保持“游戏默认”。",
        s.vsync, d.vsync, {{0, "游戏默认"}, {1, "关闭"}, {2, "开启"}}
    ));
    auto refresh = choice(
        "refreshRate", "display", "请求屏幕刷新率",
        refreshSupported
            ? "请求系统把屏幕切到这个刷新率，用于高刷手机上游戏被锁在 60 Hz 的情况。手机系统可能不采纳：面板会显示请求是否成功，实际帧率以 FPS 为准。"
            : "这台设备不支持（需要 Android 11 或更新）。",
        s.refreshRate, d.refreshRate, refreshOptions()
    );
    refresh.disabled = !refreshSupported;
    schema.node(std::move(refresh));

    schema.node(info(
        "about_limits", "about", "Android 版能做什么",
        "Android 版只修改系统图形接口（EGL）这一层，所以不依赖游戏版本。实体渲染距离、引擎粒子限制和缩放需要修改游戏内部函数，Android 版做不到；"
        "这些在 Windows 原生模组里有，粒子减少可以用 NA 优化资源包的粒子档位。"
    ));
    return schema.toJson();
}

} // namespace na_optimizer
