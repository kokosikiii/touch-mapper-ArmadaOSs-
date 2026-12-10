# touch-mapper

ArmadaOS Freedom 独立触屏映射插件（Decky Loader）。

把 ArmadaOS Freedom 的「Freedom Touch」触屏映射拆成独立插件，只保留键盘映射键 + 游戏内编辑，方便单独安装、单独升级（不受 armada-control 更新覆盖）。

> ⚠️ **仅适用于 ArmadaOS Freedom（ARM 安卓平板，如联想 Y700 四代）。**
> 不适用于标准 Steam Deck / SteamOS：本插件的触摸屏发现、屏幕方向、Steam 库路径、X11 atom 都依赖 ArmadaOS 的 `/usr/libexec/armada-device-env` 与专有环境，在标准 Steam Deck 上会启动失败。**不要往 Steam Deck 安装。**

## 功能

- 键盘键映射（`key:xxx`，如 `key:enter`、`key:space`、`key:w`）
- 游戏内编辑：拖位置 / 改大小 / 透明度 / 增删键
- 按游戏开关（per-game enabled）
- 后端抽自 Freedom Control / armada-control

## 安装

1. 下载 Releases 里的 `touch-mapper-v0.1.0.zip`
2. Decky Loader → 设置 → 开发者 → 从 ZIP 安装 → 选这个 zip
3. 重启 plugin_loader（或重进 Decky 游戏模式）
4. Decky 面板里打开「触屏映射」

## 来源与许可

`py_modules/freedom_touch/` 与 `py_modules/touch_mapper/controller.py` 抽自 ArmadaOS-Freedom/freedom-control 的 `decky/armada-control`（Freedom Touch），按 **GPL-2.0** 授权。

本项目同样以 **GPL-2.0** 发布，见 LICENSE。

## 状态

v0.1.0 — 首个发布版本，仅 ArmadaOS Freedom 验证。标准 Steam Deck 适配未做。
