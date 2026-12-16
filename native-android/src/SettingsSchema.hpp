#pragma once
// Field titles for the launcher's config page, which reads config.schema.json next to config.json.

#include <optional>
#include <string_view>

#include <pl/Config.hpp>

#include "Settings.hpp"

namespace pl::config {

template <>
struct Schema<na_optimizer::Settings> {
    static constexpr std::string_view title       = "NA 优化";
    static constexpr std::string_view description = "帧率上限、发热限帧、垂直同步、刷新率和性能面板。游戏里也可以在模组菜单中修改。";

    static constexpr FieldSchema field(std::string_view name) {
        if (name == "version") return {"版本", "配置格式版本，由模组管理。", std::nullopt, std::nullopt, true};
        if (name == "showOverlay") return {"显示性能面板", "在屏幕角落显示 FPS 和帧时间。", std::nullopt, std::nullopt, false};
        if (name == "overlayDetails")
            return {"面板显示详细信息", "第二行显示帧率上限、刷新率和手机温度状态。", std::nullopt, std::nullopt, false};
        if (name == "overlayCorner") return {"面板位置", "0 左上，1 右上，2 左下，3 右下。", 0.0, 3.0, false};
        if (name == "overlayTextSize") return {"面板字号", "像素。", double(na_optimizer::kMinTextSize), double(na_optimizer::kMaxTextSize), false};
        if (name == "fpsLimit")
            return {"帧率上限", "0 表示不限制。可选 30、40、45、60、90、120。限制帧率能减少发热和耗电，让帧时间更稳定。", 0.0, 120.0, false};
        if (name == "thermalLimit")
            return {"发热时自动限帧", "系统报告手机发热（中等及以上）时，把帧率限制到下面的数值，凉下来后恢复。需要 Android 11 或更新。", std::nullopt, std::nullopt, false};
        if (name == "thermalLimitFps") return {"发热时的帧率上限", "可选 20、30、40。", 20.0, 40.0, false};
        if (name == "vsync") return {"垂直同步", "0 游戏默认，1 关闭，2 开启。", 0.0, 2.0, false};
        if (name == "refreshRate")
            return {"请求屏幕刷新率", "0 表示系统默认。可选 60、90、120、144 Hz。需要 Android 11 或更新，手机系统可能不采纳。", 0.0, 144.0, false};
        return {};
    }
};

} // namespace pl::config
