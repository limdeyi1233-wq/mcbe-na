#include "Overlay.hpp"

#include <bit>
#include <cstdint>
#include <string>
#include <vector>

#include <fmt/format.h>
#include <pl/ModMenu.hpp>

#include "Live.hpp"
#include "Thermal.hpp"

namespace na_optimizer::overlay {
namespace {

constexpr std::uint32_t kWhite  = 0xFFFFFFFFu;
constexpr std::uint32_t kGreen  = 0xFF7CFC8Au;
constexpr std::uint32_t kYellow = 0xFFFFE066u;
constexpr std::uint32_t kRed    = 0xFFFF6B6Bu;
// A text command's x3 holds the bits of its background colour (semi-transparent black).
float const kBackground = std::bit_cast<float>(0x99000000u);

// LeviLauncher's HUD layer measures from the right or bottom edge when a coordinate is at most
// -9000: x = -10000 - 16 means 16 px from the right edge.
constexpr float kFromFarEdge = -10000.0f;
constexpr float kMargin      = 16.0f;

std::uint32_t fpsColor(double fps, int target) {
    double const ratio = fps / (target > 0 ? target : 60);
    if (ratio >= 0.9) return kGreen;
    if (ratio >= 0.6) return kYellow;
    return kRed;
}

std::string detailLine(Info const& info) {
    std::string line;
    auto add = [&line](std::string part) {
        if (!line.empty()) line += "  ·  ";
        line += part;
    };
    if (info.appliedLimit > 0 && info.appliedLimit < info.userLimit) {
        add(fmt::format("上限 {}（发热降低）", info.appliedLimit));
    } else if (info.appliedLimit > 0 && info.userLimit == 0) {
        add(fmt::format("上限 {}（发热）", info.appliedLimit));
    } else if (info.appliedLimit > 0) {
        add(fmt::format("上限 {}", info.appliedLimit));
    } else {
        add("不限帧");
    }
    if (info.vsync == 1) add("垂直同步 关");
    if (info.vsync == 2) add("垂直同步 开");
    // Accepted only means the system took the request; the FPS shows whether the screen switched.
    if (info.refreshRate > 0 && info.refreshApplied) add(fmt::format("已请求 {} Hz", info.refreshRate));
    if (info.refreshRate > 0 && !info.refreshApplied) add(fmt::format("{} Hz 请求未成功", info.refreshRate));
    if (info.thermalStatus >= 0) add(fmt::format("温度 {}", thermal::label(info.thermalStatus)));
    return line;
}

} // namespace

void show(Info const& info) {
    auto&       l       = live();
    float const size    = static_cast<float>(l.overlayTextSize.load(std::memory_order_relaxed));
    int const   corner  = l.overlayCorner.load(std::memory_order_relaxed);
    bool const  details = l.overlayDetails.load(std::memory_order_relaxed);
    bool const  right   = corner == 1 || corner == 3;
    bool const  bottom  = corner == 2 || corner == 3;

    std::vector<std::pair<std::string, std::uint32_t>> lines;
    if (info.frame.fps > 0) {
        lines.emplace_back(
            fmt::format("NA  {:.0f} FPS   {:.1f} ms   最差 {:.1f} ms", info.frame.fps, info.frame.avgMs, info.frame.worstMs),
            fpsColor(info.frame.fps, info.appliedLimit)
        );
    } else {
        lines.emplace_back("NA  正在测量 FPS…", kWhite);
    }
    if (details) lines.emplace_back(detailLine(info), kWhite);

    float const lineHeight = size * 1.4f;
    std::vector<pl::modmenu::DrawCommand> commands;
    commands.reserve(lines.size());
    for (std::size_t i = 0; i < lines.size(); i++) {
        // y is the text baseline.
        float y;
        if (bottom) {
            float const fromBottom = kMargin + size * 0.3f + static_cast<float>(lines.size() - 1 - i) * lineHeight;
            y                      = kFromFarEdge - fromBottom;
        } else {
            y = kMargin + size + static_cast<float>(i) * lineHeight;
        }
        commands.push_back(pl::modmenu::DrawCommand{
            .type  = pl::modmenu::DrawCommandType::Text,
            .x     = right ? kFromFarEdge - kMargin : kMargin,
            .y     = y,
            .w     = right ? -1.0f : 0.0f, // -1 right-aligns the text at x
            .x3    = kBackground,
            .color = lines[i].second,
            .size  = size,
            .text  = std::move(lines[i].first),
        });
    }
    pl::modmenu::submitDrawCommands(kModuleId, commands);
}

void hide() { pl::modmenu::submitDrawCommands(kModuleId, std::span<pl::modmenu::DrawCommand const>{}); }

} // namespace na_optimizer::overlay
