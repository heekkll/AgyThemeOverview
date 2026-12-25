# AgyThemeOverview（AGY Theme Pure · Windows & macOS Codex 定制版）

基于开源项目 [imhanjie/agy-theme-pure](https://github.com/imhanjie/agy-theme-pure)（MIT License）打造的 **Windows 完整适配 + 真实 Codex 配色 + 文件右键菜单增强版**，同时兼容 macOS，无侵入、零修改 Antigravity 应用本体。

当前版本 **`v1.0.5`**（正式稳定版：全面适配 **Antigravity 2.43.1** 原生多语言界面，修复原生中文环境下左上角前进/后退按钮错位溢出与顶部语言提示横幅被窗口控制栏遮挡无法关闭的问题；本地文件右键菜单支持 **「添加到对话框」** 一键生成原生 `@文件` 引用胶囊；集成**液态玻璃四色绿→蓝→黄→红智能变色额度仪表**、全界面 **1,796 条**五语言深度汉化、头像「账号与切换」直达入口、4 套侧栏「文件夹 vs 对话」层级配色、侧栏项目置顶、中英一体化字体方案、Codex 配色与文件右键菜单），已验证适配 **Antigravity 2.35.2 / 2.36.0 / 2.38.0 / 2.40.0 / 2.40.1 / 2.41.3 / 2.42.0 / 2.43.1**。

---

## 核心特性与相对原版的增强

### 1. 完整支持 Windows 10 / 11（同时保留 macOS 支持）
- **无黑框持久后台守护**：通过独立于 `app/` 的 `supervisor.mjs` + `start-hidden.vbs` + WMI `Win32_Process.Create` 拉起，彻底脱离终端/IDE 进程树，重启 Antigravity 也不会掉线。
- **自动开机自启**：写入当前用户注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\AgyThemePure`（无需管理员权限）。
- **快捷方式自动注入调试参数**：安装时自动为开始菜单、任务栏、桌面的 `Antigravity.lnk` 补充 `--remote-debugging-port=0`（卸载时自动还原），打开软件即秒加载主题；同时保留冷启动 `EnumWindows` + `WM_CLOSE` 兜底重开机制。
- **零外部依赖的会话缓存统计**：优先使用 Node.js 内置 `node:sqlite` 只读查询本地对话 `.db`，无需手动安装 `sqlite3`。
- **Windows 原生音频可视化**：新增 C# 5 WASAPI Loopback 频谱捕获模块（`audio-meter.cs`），开启音频可视化时通过系统自带 `.NET Framework 4.8` `csc.exe` 自动编译运行，音频仅在本地内存分析。
- **Windows 顶栏与字体优化**：移除左侧 macOS 红绿灯留白并将侧栏折叠按钮对齐 52px 导航轨；优先使用 `Segoe UI Variable` / `Microsoft YaHei UI` / `Cascadia Mono`。
- **独立更新源与一键升级**：内置更新检查已指向本仓库 `heekkll/AgyThemeOverview` 的 GitHub Releases（推送 `vX.Y.Z` 标签即可通过 GitHub Actions 自动打包发布），避免拉取仅支持 macOS 的上游压缩包误覆盖 Windows 定制功能。

### 2. 真实 Codex 桌面端配色 & 6 套可选字体方案
默认 `Codex`（`classic`）配色已调校为真实 Codex 桌面端风格（同时保留 `Claude Code`、`淡绿`、`雾蓝`、`浅藤紫`、`暖沙` 共 6 套明暗配色）：
- **用户消息气泡**：中性灰（浅色 `#f2f2f2` / 深色 `#2b2b2b`）+ 黑白高对比文字
- **文件胶囊与超链接**：Codex 蓝（浅色 `#1d63c4` / 深色 `#6ba5ff`）
- **发送 / 语音按钮**：高对比黑白按钮（深色白底黑图标 / 浅色黑底白图标）
- **独立「字体方案」切换**（适用于 `Codex`、`Claude Code` 及所有配色方案，位于「Pure 主题设置」配色方案下方；各方案优先使用中英一体化字形，且行内反引号胶囊自动继承当前正文字体，仅多行代码块保留等宽字体）：
  - `系统默认`：保留系统原生无衬线字体
  - `Mac 风格（鸿蒙黑体）`：`HarmonyOS Sans SC`（自带配套英文数字，圆润均衡、最接近 macOS 观感）
  - `现代利落（MiSans）`：`MiSans VF`（自带配套英文数字，笔画干练、暗色清晰）
  - `思源黑体（Noto Sans SC）`：`Noto Sans SC`
  - `霞鹜文楷（LXGW WenKai）`：`LXGW WenKai`（温润护眼、适合长文阅读）
  - `原生 macOS（SF Pro + 苹方）`：`PingFang SC` / `SF Pro`（macOS 原生或本机已安装苹方时优先调用）
  - Windows 端可运行仓库内 `.\install-fonts-win.ps1` 一键下载并安装免费开源的 `Inter`、`HarmonyOS Sans SC`、`MiSans VF`、`LXGW WenKai` 到当前用户字体库（无需管理员权限）。

### 3. 侧栏「文件夹 vs 对话」层级区分（4 套可选方案）与项目置顶

- **侧栏层级样式切换**（位于「Pure 主题设置 → 侧栏层级样式」，支持深/浅色自动适配并与全部 6 套主配色自由组合）：
  - 统一解决原生侧栏中**项目文件夹与子对话字重、字色、左对齐一致导致难以分辨**的问题；
  - 所有层级方案均为项目文件夹启用 **`600` 加粗标题 + 专属图标色**，为归属项目下的子对话增加 **`22px` 树状缩进 + 居中于文件夹图标下方（`15.5px`）的 1px 淡竖引导线 + 次级柔灰字色**（悬停或选中时恢复高对比主文字色），同时不影响未归入项目的「最近会话」与「按状态分组」视图：

  | 方案名称 | 文件夹图标（深 / 浅） | 文件夹标题与底色（深 / 浅） | 子对话字色（深 / 浅） | 风格定位 |
  | :--- | :--- | :--- | :--- | :--- |
  | **暖琥珀图标 + 层级缩进**（默认） | `#E0B06A` / `#C27D24` | `#F0F0F0` / `#16181D`（透明底） | `#A2A2A2` / `#525862` | 经典 VS Code / macOS 质感，与冰川蓝置顶图钉冷暖呼应 |
  | **冰川浅蓝系** | `#7CC4FA` / `#2B7FD9` | `#E4F1FF` / `#153B66`（透明底） | `#9DA3AC` / `#57606A` | 与冰川蓝置顶图钉完全同色系，清爽统一 |
  | **极简微底色卡片** | `#D4D4D4` / `#4B5563` | `#F2F2F2` / `#111827`（微底色条） | `#9A9A9A` / `#5B626D` | Linear 极简风格，无彩色干扰，靠块面明暗分组 |
  | **暖金项目 + 冷灰对话** | `#E5B567` / `#B87314` | `#F3E5CC` / `#3A2810`（淡暖金底） | `#98A0AC` / `#5C6470` | 最高辨识度，长列表一眼定位项目边界 |
  | **原生扁平** | 随主主题 | 随主主题（无缩进与引导线） | 随主主题 | 保留原版完全扁平风格 |

- **侧栏项目置顶 / 取消置顶**（持久化保存、跨窗口同步、折叠/展开平滑联动）：
  - 鼠标悬停任意项目行，点击右侧新增的 **📌 图钉按钮**即可一键置顶或取消置顶；
  - 也可点击项目右侧 **`⋮` 选项菜单 →「置顶项目 / 取消置顶项目」**操作（同时补齐 Windows 菜单「在资源管理器中显示」中文化）；
  - 已置顶项目会自动移至项目列表顶部并常驻**冰川浅蓝**（`#7CC4FA` / `#2B7FD9`）图钉徽标，支持同时置顶多个项目，重启 Antigravity 自动记忆顺序。

### 4. Codex 风格「本地文件链接右键菜单」（含前台窗口激活）

右键点击对话中任意本地文件链接，即可弹出快捷菜单（按住 `Shift + 右键` 可临时使用原生右键菜单）；Windows 端内置原生 C# GUI 前台激活助手（`win-file-helper.cs`），通过 `SHOpenFolderAndSelectItems` / `SHOpenWithDialog` 与 Win32 前台窗口切换机制，确保资源管理器、打开方式、另存为与外部应用**直接弹出到桌面最前，不再只在任务栏闪烁**：
- **添加到对话框**：一键将该本地文件以原生 `@文件名` 引用胶囊形式插入当前会话输入框并自动聚焦（支持分屏精准定位当前面板输入框，多行链接自动去除 `#L` 片段）
- **打开文件**：调用系统默认程序直接在前台打开
- **在 VS Code 中打开**（自动检测本机 `Code.exe`，带 `#L行号` 自动 `--goto` 跳转）
- **打开方式 ›**（仿 Codex 自动探测本机已安装应用并带图标展示）：
  - 编辑器类：`VS Code`、`Visual Studio`、`Sublime Text`、`Cursor`、`Notepad++`、`Typora`、`Antigravity`、`记事本`
  - 系统与终端类：`默认应用`、`资源管理器`、`终端`（Windows Terminal / PowerShell）、`Git Bash`、`WSL`
  - `选择其他应用…`：直接在前台调起 Windows 原生「选择应用」对话框
- **另存为...**：直接在前台弹出 Windows 原生保存文件对话框另存副本
- **复制路径**：复制完整本地绝对路径到剪贴板
- **复制文件内容**：读取文件 UTF-8 内容并复制到剪贴板（上限 5 MB）
- **在资源管理器中打开**（macOS：在访达中显示）：直接在前台弹出资源管理器并高亮选中目标文件

### 5. 已同步上游 v0.5.5 视觉与交互升级
- **工具调用动效**：运行中的工具调用文字持续扫光；切换文案时旧文字淡出、新文字自左向右显现，右侧计时与箭头随文案长度平滑移动。
- **回复操作栏自动显隐**：复制、赞、踩与时间戳默认隐藏，鼠标移入回复区域或键盘聚焦按钮时平滑淡入，移开时淡出。
- **侧栏对齐与简洁文案**：统一展开/收起时的标题栏按钮样式，修正收起态按钮与项目名称的垂直对齐；简体中文会话列表使用「展开显示」与「收起」（已去除数量显示）。
- **输入框光晕优化**：处理消息时流动光晕从圆角边缘向内渐淡，去掉彩色描边与边缘露出的白线。
- **账号菜单快捷设置、账号直达与自动检查更新**：左下角头像浮窗集成 **「账号与切换」**（一键直达原生「设置 → 账号」安全换号，保留原有手动切换）、**「主题设置」**（发现更新时自动亮红点）与 **「设置」**；设置面板支持「自动检查更新」开关、更新说明自动展开以及 GitHub 仓库入口；音频可视化升级为更顺滑的实时频谱映射。

### 6. 完整保留并深度扩展原版核心能力
- **五语言全界面深度本地化（1,767 条宿主词条 + 动态模板）**：简体中文、繁體中文、English、日本語、한국어，同步上游 `v0.5.12` 全部词条（含环境凭据、分支会话、定时任务排程、季节性细节、2.40 代码块工具栏）并补全 Antigravity `2.40.0` 新增词条：左上角应用菜单（文件/缩放/放大/缩小/重置缩放/版本/检查更新）、设置侧栏搜索与「环境」页、账户隐私与套餐管理按钮、反馈占位提示、Token 用量、原生会话右键菜单及全部子菜单（重命名/置顶/未读/延后/复制/分支/分屏等）。
- **液态玻璃（Liquid Glass）双端四色智能变色额度仪表**：侧栏底部额度图标采用半透明磨砂玻璃胶囊外壳，外环（5 小时额度）与内部菱形（每周额度）各自依据实时余量按四档在 **翡翠绿（75–100%）→ 冰川蓝（50–75%）→ 琥珀金黄（25–50%）→ 珊瑚红（0–25%）** 之间平滑渐变；内部菱形叠加透明空腔、镜面高光玻璃描边、顶部斜向反光与亮色液面高光线；并支持**对话结束后 3 秒自动刷新（60 秒冷却防频刷）、额度重置点自动补刷、切回前台刷新与 10 分钟兜底轮询**。
- **输入框上下文与回答用量面板**：查看上下文已用量、占比明细、**本次会话与上次回答的缓存命中率**、输出 Token、生成速率（TPS）与首 Token 耗时。
- **流彩输入框动效 & 思考动图**：可在「Pure 主题设置」随时开关所有视觉与功能项。

---

## 在新电脑上快速复刻安装

### 环境要求
- **系统**：Windows 10 / 11（x64）或 macOS
- **Node.js**：`>= 20.19`（推荐 **Node.js 22 / 24 LTS**，内置 `node:sqlite` 可直接启用会话缓存命中率统计）
- **Antigravity**：桌面端（建议 `2.35.2` / `2.36.0`）

### 方式 A：Windows 一键安装（推荐）

1. 先**完全退出**正在运行的 Antigravity。
2. 克隆或下载解压本仓库到任意目录，然后二选一：
   - **双击运行**目录中的 `一键安装.bat`；
   - 或在 PowerShell 中进入仓库目录执行：
     ```powershell
     .\install-win.ps1
     ```
3. 安装完成后，**直接从开始菜单或任务栏打开 Antigravity**，1～2 秒内主题与中文界面会自动生效。

### 方式 B：Windows 手动命令行安装

```powershell
git clone https://github.com/heekkll/AgyThemeOverview.git
cd AgyThemeOverview
npm ci
node install.mjs install
```

完成后完全退出并重新打开 Antigravity 即可（或直接运行 `node install.mjs launch` 启动）。

### 方式 C：macOS 安装

```sh
git clone https://github.com/heekkll/AgyThemeOverview.git
cd AgyThemeOverview
npm ci
node install.mjs install --launch
```

---

## 常用管理命令

安装完成后，运行代码会复制到 `~/.gemini/antigravity/agy-theme-pure/app/`，之后即使移走源码目录，也可以通过以下路径调用管理命令（Windows 下将 `~` 替换为 `%USERPROFILE%`）：

| 场景 | 命令 |
| :--- | :--- |
| 查看运行状态与调试连接 | `node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs status` |
| 环境与依赖一键诊断 | `node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs doctor` |
| 以调试模式直接启动 Antigravity | `node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs launch` |
| 源码目录前台运行 / 改样式热重载 | `npm start`（`Ctrl+C` 还原并退出） |
| 运行自动化测试套件 | `npm test` |
| 卸载后台服务并还原快捷方式 | `node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs uninstall` |
| 彻底卸载并清空偏好设置与日志 | `node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs uninstall --purge` |

---

## 发布新版本（支持设置页「检查更新」一键升级）

本仓库已配置 GitHub Actions 自动发布工作流（`.github/workflows/release.yml`），且插件内「检查更新」已指向 `heekkll/AgyThemeOverview`：

1. 同步更新 `package.json` 与 `package-lock.json` 中的 `version`（例如改为 `0.5.6`）并提交到 `main`；
2. 打上对应的版本标签并推送：
   ```powershell
   git tag v0.5.6
   git push origin main --tags
   ```
3. GitHub Actions 会自动运行测试、打包 `agy-theme-pure-0.5.6.tgz` 并创建 GitHub Release；随后在任意电脑的「Pure 主题设置 → 检查更新」即可直接检测并一键升级。

---

## 官方 Antigravity 更新后的维护说明

- **日常更新**：插件不修改 Antigravity 应用本体，官方推送更新时可直接放心更新。
- **若更新后主题未自动加载**：可能是官方更新器重置了 `Antigravity.lnk` 快捷方式参数，重新执行一次：
  ```powershell
  node ~/.gemini/antigravity/agy-theme-pure/app/install.mjs install
  ```
  再重启 Antigravity 即可恢复。
- **本地文件位置（Windows）**：
  - 程序目录：`%USERPROFILE%\.gemini\antigravity\agy-theme-pure\app\`
  - 偏好配置：`%USERPROFILE%\.gemini\antigravity\agy-theme-pure\preferences.json`
  - 运行日志：`%USERPROFILE%\.gemini\antigravity\agy-theme-pure\agy-theme-pure.log`

---

## 致谢与协议

- 上游项目：[imhanjie/agy-theme-pure](https://github.com/imhanjie/agy-theme-pure)
- 开源协议：[MIT License](./LICENSE)（非官方社区项目，与 Google、Antigravity、OpenAI 或 Anthropic 无隶属关系）
