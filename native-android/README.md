# NA 优化 · Android 原生模组（LeviLauncher Android）

这是给 **LeviLauncher Android** 用的原生模组（`.levipack`）。它通过 LeviLauncher 的原生预加载器
（[preloader-android](https://github.com/LiteLDev/preloader-android)）加载，设置在游戏里的 **模组菜单** 中修改。

Android 版只修改系统图形接口（EGL）这一层，不碰 Minecraft 自己的代码，所以**不依赖游戏版本**，
游戏更新后也不用重新编译。

## 功能

| 功能 | 说明 | 默认 |
| --- | --- | --- |
| FPS 面板 | 屏幕角落显示 FPS、平均帧时间、最慢一帧的时间；第二行显示帧率上限、垂直同步、刷新率请求和手机温度状态。位置和字号可调 | 开，左上角 |
| 帧率上限 | 不限制 / 30 / 40 / 45 / 60 / 90 / 120。按固定间隔出帧，比忽快忽慢更顺，也更省电、更凉 | 不限制 |
| 发热时自动限帧 | 系统报告手机发热（中等及以上）时降到 20 / 30 / 40 帧，凉下来自动恢复，减少过热降频造成的突然卡顿（Android 11+） | 关 |
| 垂直同步 | 游戏默认 / 关闭 / 开启。关闭后帧率可以超过屏幕刷新率，操作延迟更低，但更耗电 | 游戏默认 |
| 请求屏幕刷新率 | 系统默认 / 60 / 90 / 120 / 144 Hz。用于高刷手机上游戏被锁在 60 Hz 的情况（Android 11+，系统可能不采纳） | 系统默认 |

**帧率上限怎么选**：最好选能整除屏幕刷新率的数值。60 Hz 屏幕选 30 或 60；120 Hz 屏幕选 40、60 或 120。
在 60 Hz 屏幕上选 45 这种数值，画面会有轻微顿挫。

### 做不到的

实体渲染距离、引擎粒子限制、缩放这些功能要修改 Minecraft 内部的函数。Android 版的游戏没有公开这些函数的符号，
每个游戏版本的位置都不一样，所以 Android 版做不了（Sodium+ 的 Android 版同样没有实体剔除）。替代办法：

- 粒子：用 NA 优化资源包的 **极简 / 轻量粒子** 档位。
- 实体太多：用 NA 优化行为包的定时清理和实体密度限制。
- 缩放：行为包的 `/na:zoom`（在自己的世界里）。
- 界面动画：装 **NA 优化 · 界面秒开** 资源包。

## 安装

1. 用 **LeviLauncher Android** 的较新版本（带游戏内模组菜单的版本）。只支持 64 位（arm64-v8a）设备。
2. 下载 `na-optimizer-1.0.0-arm64-v8a.levipack`：在 GitHub 仓库的 **Actions → Native mod (LeviLauncher Android)**
   里打开最新一次成功的运行，下载 `na-optimizer-android-arm64`，解压得到 `.levipack`。
3. 在 LeviLauncher 里打开 **模组（Mods）** 页面，导入这个 `.levipack`，并确认 “NA Optimizer” 已启用。
   - 注意：`.mcaddon`（行为包、资源包）要在 **内容（Content）** 页面导入，`.levipack` 放在 **模组** 页面，不要放反。
4. 启动游戏。左上角出现 `NA  xx FPS …` 就说明加载成功。
5. 打开 LeviLauncher 的模组菜单，找到 **NA 优化**，修改设置。设置会立即生效，并保存到
   `mods/na-optimizer/config/config.json`，下次启动沿用。

### 和 Sodium+ 一起用

可以一起装。两个模组都挂在 `eglSwapBuffers` 上，钩子会依次执行，不冲突。但**垂直同步只让一个模组管**：
Sodium+ 的“最高帧率”档会关闭垂直同步，这时 NA 优化的垂直同步保持 **游戏默认**。

## 配置文件

`mods/na-optimizer/config/config.json`（第一次启动后生成，旁边的 `config.schema.json` 供启动器的配置页面使用）：

```json
{
  "version": 1,
  "showOverlay": true,
  "overlayDetails": true,
  "overlayCorner": 0,
  "overlayTextSize": 28,
  "fpsLimit": 0,
  "thermalLimit": false,
  "thermalLimitFps": 30,
  "vsync": 0,
  "refreshRate": 0
}
```

| 键 | 取值 |
| --- | --- |
| `overlayCorner` | 0 左上，1 右上，2 左下，3 右下 |
| `overlayTextSize` | 16–56（像素） |
| `fpsLimit` | 0（不限制）、30、40、45、60、90、120 |
| `thermalLimitFps` | 20、30、40 |
| `vsync` | 0 游戏默认，1 关闭，2 开启 |
| `refreshRate` | 0（系统默认）、60、90、120、144 |

不在可选范围内的数值会被改成最接近的可选值。

## 已知限制

- **没有在真机上测试过。** 代码在 GitHub Actions 上用 Android NDK 编译，并检查了打包格式、导出的入口函数，
  以及模组菜单配置页的格式（按预加载器的校验规则）。帧率控制的逻辑有单元测试，但实际效果需要在手机上确认。
  有问题的话，把 LeviLauncher 的日志里 `NA Optimizer` 开头的几行发给我：第一次启动时会记录每个钩子是否安装成功。
- FPS 是按游戏实际交给屏幕的帧计算的，和系统的帧率统计可能有一点差别。
- 刷新率请求只是“请求”，小米 HyperOS 等系统可能按自己的规则决定刷新率。
- 关闭垂直同步、提高刷新率都会增加耗电和发热。

## 自己编译

需要 Android NDK r28c、CMake 3.22+、Ninja，以及 LiteLDev/preloader-android 的源码：

```bash
git clone https://github.com/LiteLDev/preloader-android native-android/third_party/preloader
cmake -S native-android -B build/android -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE=$ANDROID_NDK/build/cmake/android.toolchain.cmake \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28 -DANDROID_STL=c++_shared \
  -DCMAKE_BUILD_TYPE=Release
cmake --build build/android --target levipack
# 输出：build/android/na-optimizer-1.0.0-arm64-v8a.levipack

# 单元测试（电脑上直接运行，不需要 NDK）
cmake -S native-android -B build/host && cmake --build build/host && ctest --test-dir build/host
```

| 文件 | 内容 |
| --- | --- |
| `src/Mod.cpp` | 生命周期、读写配置、注册模组菜单 |
| `src/MenuSchema.cpp` | 模组菜单里的设置页面 |
| `src/Graphics.cpp` | EGL 钩子：帧率上限、垂直同步、刷新率请求、帧时间统计 |
| `src/Overlay.cpp` | FPS 面板 |
| `src/Thermal.cpp` | 读取手机温度状态（Android 11+ 的 thermal API） |
| `src/Timing.hpp` | 出帧节奏和帧时间统计（纯逻辑，有单元测试） |
| `tests/` | 单元测试，和模组菜单配置格式的检查 |
