# NA 优化 · 原生模组版 (LeviLamina)

这是 NA 优化的 **原生模组** 版本。它是一个 Windows 客户端 DLL，由
[LeviLamina](https://github.com/LiteLDev/LeviLamina) 加载，通过
[LeviLauncher](https://github.com/LiteLDev/LeviLauncher) 安装。

附加包版（仓库根目录）只能用脚本 API 和资源包能做到的事情。原生模组直接修改游戏的渲染代码，
所以能做附加包做不到的优化，而且只在你自己的电脑上生效：进别人的世界或服务器也能用，不需要开作弊。

> **版本要求很严格**：本模组针对 **LeviLamina 26.60.14** 编译，只支持游戏 **1.26.60.x**（Windows 版）。
> 其他游戏版本上 LeviLamina 本身就不会加载，需要用对应版本的 LeviLamina 重新编译本模组。
> 主机和 iOS 不支持。**Android 请用 [`native-android/`](../native-android/README.md)**（LeviLauncher Android 的 `.levipack`）。

## 功能

| 功能 | 说明 | 默认 |
| --- | --- | --- |
| 实体渲染距离 | 基岩版没有实体渲染距离设置。超过距离的生物不再绘制；掉落物和经验球用更短的距离。刷怪塔、掉落物堆积时帧数提升明显 | 开：生物 64 格，掉落物 24 格，玩家始终显示 |
| 引擎粒子限制 | 烟、火焰、暴击、红石粉等写死在游戏里的粒子，资源包改不了。超过距离的不生成，其余按比例保留 | 开：32 格内保留 70% |
| 缩放 | 按住 **C** 缩小视野，类似 OptiFine 的缩放，带平滑过渡 | 开：4 倍 |
| FPS 面板 | 按 **F6** 在左上角显示 FPS、平均与最差帧时间、每秒绘制和跳过的实体数、每秒生成和跳过的粒子数 | 关 |
| 命令 | `/naopt status` 查看当前设置和统计；`/naopt reload` 修改配置文件后重新读取 | — |

按键可以在 **设置 → 键盘和鼠标** 里改。

### 和附加包版一起用

可以同时装，两者不冲突，而且互相补充：

- 资源包的粒子档位只能改“数据驱动”粒子；原生模组限制的是资源包改不了的引擎粒子。
- 附加包的清理掉落物、卡顿检测、TPS 显示是服务端（世界）功能，原生模组没有这些。
- 两边都有缩放。原生模组的缩放在任何世界都能用；附加包的缩放依赖世界里的命令权限。

## 安装（LeviLauncher，Windows）

1. 在 LeviLauncher 里新建或选择一个 **1.26.60.x** 的实例，并开启 **安装 LeviLamina**。
   已有的实例可以在 **实例设置 → 加载器** 里安装。
2. 下载编译好的模组。在 GitHub 仓库的 **Actions → Native mod (LeviLamina)** 里打开最新一次成功的运行，
   下载 `na-optimizer-native-windows-x64`。解压后得到 `na-optimizer` 文件夹，里面有：
   ```
   na-optimizer/
     na-optimizer.dll
     manifest.json
   ```
3. 二选一：
   - 在实例的 **模组（Mods）** 页面导入这个文件夹（或压缩包）；
   - 或者手动把整个 `na-optimizer` 文件夹放进实例目录下的 `mods\`，变成 `mods\na-optimizer\na-optimizer.dll`。
     **文件夹名必须是 `na-optimizer`**，要和 `manifest.json` 里的 `name` 一致，否则 LeviLamina 不会加载。
4. 从 LeviLauncher 启动实例。LeviLamina 的日志里出现
   `NA Optimizer enabled. Hold C to zoom, F6 toggles the FPS overlay, /naopt for commands.` 就说明加载成功。

> 注意：`.mcaddon` 附加包要在 **内容（Content）** 页面导入；DLL 模组放在 **模组（Mods）** 页面。不要放反。

## 配置

第一次启动后会生成 `mods\na-optimizer\config\config.json`：

```json
{
  "version": 1,
  "entityCulling": {
    "enabled": true,
    "entityDistance": 64.0,
    "itemDistance": 24.0,
    "alwaysRenderPlayers": true
  },
  "particles": {
    "enabled": true,
    "maxDistance": 32.0,
    "keepPercent": 70
  },
  "zoom": {
    "enabled": true,
    "factor": 4.0,
    "smooth": true
  },
  "overlay": {
    "showOnStart": false
  }
}
```

| 设置 | 范围 | 说明 |
| --- | --- | --- |
| `entityCulling.entityDistance` | 8–512 | 生物等实体的绘制距离（格） |
| `entityCulling.itemDistance` | 4–512 | 掉落物、经验球的绘制距离（格） |
| `entityCulling.alwaysRenderPlayers` | — | 为 `true` 时其他玩家不受距离限制 |
| `particles.maxDistance` | 4–256 | 超过这个距离的引擎粒子不生成（格） |
| `particles.keepPercent` | 1–100 | 距离内的粒子保留多少（%）。100 表示只按距离限制 |
| `zoom.factor` | 1.5–16 | 缩放倍数 |
| `zoom.smooth` | — | 缩放是否平滑过渡 |
| `overlay.showOnStart` | — | 进游戏时是否直接显示 FPS 面板 |

超出范围的数值会被自动限制到范围内。改完后在游戏里输入 `/naopt reload` 即可生效，不用重启。

## 已知限制

- **还没有在游戏里实际测试过。** 代码能在 GitHub Actions 上编译和链接通过（链接时会检查游戏里是否存在用到的函数），
  但我没有办法运行 Windows 版游戏。第一次用之前请备份存档，遇到崩溃请把 LeviLamina 的日志
  （实例目录下的 `logs\`）发给我。
- 某个功能的钩子安装失败时，日志里会出现 `hook failed, feature disabled`，其他功能照常工作。
- 实体渲染距离只是不绘制，实体仍然存在、仍然会攻击你。距离太短可能看不到远处的怪物。
- 引擎粒子限制也会减少药水效果、村民交易等提示性粒子；觉得少了可以把 `keepPercent` 调成 100。
- 部分服务器禁止修改过的客户端。这个模组只改本地渲染，但能不能用请以服务器规则为准。
- 游戏更新后，需要等 LeviLamina 发布对应版本，再重新编译本模组。

## 自己编译

需要 Windows、[xmake](https://xmake.io)、LLVM（clang-cl）和 Visual Studio 2022 生成工具（MSVC 和 Windows SDK）：

```bat
cd native
xmake repo -u
xmake f -y -p windows -a x64 -m release --target_type=client
xmake
```

输出在 `native\bin\na-optimizer\`。仓库里的 `.github/workflows/native.yml` 就是用同样的步骤在 GitHub Actions 上编译的。

源码结构：

| 文件 | 内容 |
| --- | --- |
| `src/mod/NaOptimizer.cpp` | 模组入口：读取配置、注册按键、安装各个钩子 |
| `src/mod/Config.h` | 配置结构和取值范围 |
| `src/mod/features/EntityCulling.cpp` | 钩住 `ActorRenderDispatcher::render`，按距离跳过实体绘制 |
| `src/mod/features/ParticleLimiter.cpp` | 钩住 `ParticleEngine::_emitParticleNew`，限制引擎粒子 |
| `src/mod/features/Zoom.cpp` | 钩住 `LevelRendererPlayer::getFov`，按住按键时缩小视野 |
| `src/mod/features/Overlay.cpp` | 在 HUD 绘制之后画 FPS 面板 |
| `src/mod/features/Commands.cpp` | 客户端命令 `/naopt` |
