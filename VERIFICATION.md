# Yorushika Player — 质量加固验证记录

当前已部署：1.2.0 win-x64，构建 `eb256961b8c4c251`（2026-12-25 19:30），随包 lldazell 投稿快照 110 条。
已公开发布：v1.2.1（Windows x64、Linux x64 实验版、Windows+Linux 合并包），构建 `d241b53e54dd4828`（2026-12-25 21:06）。Release：https://github.com/Yokaze-ye/yorushika-player/releases/tag/v1.2.1 。发布 tag 为 `v1.2.1`（提交 `66ecbd6`）；本机已安装的 1.2.0 未被覆盖。

## 已完成的改动

| 项 | 结果 |
|---|---|
| 本地 API 鉴权 | 每实例随机会话 Token，`HttpOnly; SameSite=Strict` Cookie；所有 `/api/*` 校验 Host/Origin/Sec-Fetch-Site |
| Electron 隔离 | sandbox、CSP、iframe sandbox、URL.origin 导航校验、JSB 主 frame + 同源校验；移除 `--no-sandbox` |
| B 站 Cookie 边界 | 仅 `*.bilibili.com` 带 Cookie；CDN 不带；HTTPS 重定向、限次数、响应/下载上限、`.part` 清理 |
| B 站音源 | 仅 lldazell（UID 1041772184）投稿；随包快照 + 10 分钟节流后台刷新，失败回退旧快照；无重选弹窗，在线标签不可点击 |
| 歌词 | 纯音乐名单不取歌词；错歌时长校验；占位诗句过滤 |
| i18n | 切回中文原地还原 DOM，不 reload，播放不中断 |
| 偏好持久化 | `prefs.json` 服务端权威；启动不请求 B 站；打开设置/主动在线动作才联网 |
| 播放状态 | `state.json` schemaVersion 1、原子写、损坏备份；恢复音量/模式/队列/上次本地曲目与进度，不自动播放 |
| 错误提示 | `ActionFailure {ok,code,message,retryable}`；手动匹配成功/失败以服务端 `ok` 为准；CD 全抓轨只在全部成功提示完成；手动匹配错误三语化 |
| 日志与诊断 | 脱敏、2MB 轮转、`/api/diagnostics`、设置页导出诊断包（不含路径/曲名） |
| 测试 | 单测 17 组；离线界面回归 33 项（不访问外部网络、不读取真实歌词缓存）；联网回归 12 项；共 45 项，见 `tests/README.md` |
| 安全边界 | 外部链接与登录弹窗统一 HTTPS 域名白名单；调试验收钩子只存在于开发/显式测试构建，生产产物自动检查无钩子 |
| 发布门禁 | `build/release-gate.mjs`：dist 引用完整、无未引用资源、manifest/zip/sha 一致；`--installed` 逐文件 SHA-256 对照安装目录 |
| 第三方清单 | `build/make-notices.mjs` 生成 `THIRD_PARTY_NOTICES.md`、`sbom.cdx.json` |
| 更新完整性工具 | `build/update-manifest.mjs`（Ed25519 签名/验签）、`build/verify-update-artifact.mjs`（验签+SHA/大小） |
| 应用内更新检查 | `/api/update/check` 读取 GitHub Release 的 `update.json`，随包 `resources/update-public.pem` 验签 + 版本比较；设置「关于」→「检查更新」；启动 1.5 秒后自动静默检查一次；只检测不下载/不执行；失败不打扰 |
| 全局媒体键 | 主进程 `globalShortcut` 注册 MediaPlayPause / MediaNextTrack / MediaPreviousTrack / MediaStop，preload 只读订阅转发到现有播放控制；退出释放；注册失败只告警 |
| 歌词帧级同步 | 真实 `timeupdate` 作为锚点、rAF 最多外推 1.2s、每次锚点自动纠偏；二分查找当前句；打开即定位当前句（暂停也生效）；标题标点归一 + 在线时长仅作候选排序提示 |
| 原子导入 | 曲库导入写 `.part-*` 成功后 rename，失败清理并返回错误 |
| 文档 | README 行为同步、CHANGELOG、本验证记录 |

## 可重复执行的验证

```powershell
node node_modules/typescript/bin/tsc -p tsconfig.main.json --noEmit
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit -p tsconfig.render.json
node --experimental-transform-types --test tests/unit.mjs
pnpm run build:test
pnpm run test:offline
pnpm run test:online
pnpm run build
```

最近一次代码验证与发布（2026-12-25，v1.2.1）：

- 主进程 `tsc`、渲染层 `vue-tsc` 通过（两层都启用 `noUnusedLocals`）
- 单测 17/17；离线 E2E 33/33、联网 E2E 12/12；完整回归 45/45
- 生产构建通过，并确认渲染 JS 中不含 `__yoru` / `__YORU_DEBUG_HOOKS__`
- 1.2.1 zip 已完成 SHA-256、Ed25519 和 `update.json` 验签；压缩包内无调试钩子、无私钥；发布门禁通过
- `verify-release.mjs` 改为使用随仓库固定公钥；用临时伪造公钥/签名清单测试时已被拒绝
- Linux x64 实际 tar.gz 解压产物在 WSL2 Ubuntu 24.04 + WSLg 通过冒烟测试：启动、6 个导航（隐藏 CD）、曲库扫描、WAV 播放、歌词/注音、设置、外链白名单、自动更新偏好
- GitHub Release 的 11 个版本化发布资产已全部下载回查：与本地 SHA-256 逐文件一致；Windows zip 固定公钥验签、update.json 验签与哈希匹配；Linux tar 与合并包校验文件匹配
- README 增加动态版本 / CI / 许可证 / 平台 / 技术栈徽章、Windows 与 Linux 一键下载按钮；Release 增加 `yorushika-player-windows-x64.zip`、`yorushika-player-linux-x64.tar.gz` 两个固定名称 latest 别名及校验文件（共 15 个资产），`releases/latest/download/...` 已验证直接返回 200 与正确字节数
- GitHub Actions `ci` 在 `e8904b4` 上通过：类型检查、单测、测试构建、离线 E2E、生产构建；此前两次失败分别为 Electron 运行时未下载与英文 runner 文案差异，均已修复
- 联网回归中 B 站偶发 412 风控；客户端会刷新匿名凭据重试或使用本地快照

## 外部前置条件（当前无法在代码内完成）

- **Authenticode 代码签名**：需要购买/申请受信任代码签名证书
- **独立公钥指纹渠道**：需要正式源码仓库/官网等发布渠道；目前自签 Ed25519 可验证归档一致性，但不是独立信任根
- **自动安装器**：目前应用只检查签名清单并打开官方资产浏览器下载，不做应用内下载、覆盖或回滚安装
- **真实 CD 硬件验证**：需多台 Windows 机器 + 真实音频 CD
- **任务中心、全接口错误码**：仍是后续任务

## 更新清单格式（已实现的工具层）

清单字段：`version, url(https), sha256(64 hex), size, minVersion, notes, publishedAt, channel, signature, algorithm`。
签名覆盖除 `signature/algorithm` 外全部字段的稳定 JSON；客户端应内置/独立渠道固定公钥，验证清单后才下载；下载后再核对 `sha256` 与 `size`。公钥不能只信任清单自带的副本。

## 2026-12-26 维护性改进（未发布）

- 发布门禁补强：`build/release-gate.mjs` 现在校验固定公钥 Ed25519 签名、`zip.sha256` / `zip.sig` / `update.json` / `resources/version.json` 的版本、构建指纹与构建时间，并在存在时校验 Linux tar.gz 与合并包的 `.sha256`；修复了 `.sha256` 文件缺失被误判为通过的问题。
- 新增 `build/release-lib.mjs` 与 `build/release-prepare.mjs`（`pnpm run release:prepare`，可加 `--check`）：校验 11 个版本化资产，生成本地 4 个 latest 别名（zip/tar.gz 字节一致，`.sha256` 中文件名改为别名自身）和 `release/UPLOAD_MANIFEST.txt`（15 个资产清单）。上传仍是手动，脚本不联网、不需要 token。
- 新增 `build/backup-signing-key.mjs`（`pnpm run key:backup|key:verify|key:restore|key:rekey`）：scrypt + AES-256-GCM 加密备份私钥、只在内存中解密做恢复演练、必要时恢复私钥文件；`key:rekey` 用旧口令解密后以新口令和全新 salt/IV 重新加密，写盘前回解核对固定公钥；口令隐藏输入或经环境变量提供，不落盘、不打印私钥。真实私钥的备份由维护者在交互终端运行。
- `build/make-notices.mjs` 生成内容新增 UtaTen 数据来源声明；随包 `build/README*.txt` 与仓库 `README.md` 同步两层校验步骤、SmartScreen 首次运行提示与 UtaTen 来源说明。注意：改动 `build/README*.txt` 会改变下次打包的 buildId；已发布的 1.2.1 资产未重新打包或重签。
- CI 新增 Ubuntu 任务：在 `ubuntu-latest` 生产构建 Linux tar.gz，并通过 `xvfb-run -a node tests/linux-smoke.mjs --native` 对实际 tar.gz 解压产物跑冒烟测试；`electron-builder.linux.config.js` 支持用 `YORU_ELECTRON_LINUX_DIST` 指向 CI 的 Electron 运行时。
- 本地已验证：发布工具单测 8/8、原有单测 17/17、主进程 `tsc` 与渲染层 `vue-tsc` 通过、增强后的发布门禁在本地 1.2.1 产物上通过、`release:prepare` 与 `--check` 通过。推送后 GitHub Actions 的 `linux` 任务通过（真实 tar.gz + 原生生产包冒烟）；Windows 任务首次 `test:offline` 曾因首次播放进度断言的界面刷新竞态失败，已改为等待界面进度更新后再断言并重跑通过。

## 2026-12-28 Android 第一版（0.1.0，调试构建）

- 新增 `mobile/` 子项目：Capacitor 8.7.2 封装现有 Vue 3 渲染层，在 WebView 内实现桌面 `/api/*` 的移动端子集（曲库映射、歌词/翻译、唱音注音、LIVE 数据、状态/偏好、歌词偏移）；原生插件 `YoruMobilePlugin` 负责系统音频多选（复制到应用私有 `files/music`）与受限外链打开。
- 第一版范围：本地曲库导入/自动匹配/手动匹配、播放/队列/播放模式、歌词抓取与缓存/翻译/行级高亮/手动偏移、唱音学习模式（UtaTen 唱音表，无 kuromoji 兜底）、三语/主题/LIVE 页面/MV 外链；不含 CD、B 站在线音源/账号登录、GitHub 更新检查（设置页在 Android 隐藏对应入口）。
- 已验证：使用本地 JDK 21 + Gradle 8.14.3 + AGP 8.13.0 + Android SDK Platform 36 执行 `assembleDebug` 成功；`aapt2` 检查包名 `com.yorushika.player`、versionName `0.1.0`、versionCode `1`、minSdk 24、targetSdk 36、应用名「夜鹿播放器」、声明权限仅 INTERNET（另有 AndroidX 内部动态接收器权限）。
- 移动端 Web 包经无头 Edge 冒烟通过：启动后 6 个导航（无 CD）、标题栏隐藏、平台类 `platform-android`、曲库多选导入并匹配「藍二乗」、WAV 播放进度从 0:01 前进到 0:02、歌词接口返回 36 行（含翻译）、唱音接口返回 120 个注音段、设置页显示三语切换且隐藏 B 站入口；无页面错误。
- 未做：真机/模拟器运行验证；系统文件选择器弹窗在真机的实际交互；后台播放/锁屏媒体控制（第一版使用 WebView HTMLAudio，仅验证前台播放）；Android 发布签名。当前 APK 为 debug 签名，不能作为正式发布包。

## 2026-12-29 桌面版：逐字歌词 + 桌面歌词（未发布）

- 逐字歌词：`src/common/lyrics.ts` 新增 Enhanced LRC `<mm:ss.xx>`、网易云 YRC、AMLL/Apple TTML、酷狗 KRC 解析；主进程歌词抓取优先网易云 YRC，之后并行尝试 AMLL TTML（按网易云曲目 ID）与酷狗 KRC（`src/main/modules/server/kugou-lyrics.ts`，按歌手/标题/时长过滤 LIVE/伴奏版本）。网易云搜索不可用时仍可单独使用酷狗 KRC。缺失时回退普通逐行 LRC；旧逐行缓存会尝试升级一次并保留回退。翻译优先用网易云逐行翻译按时间合并，TTML 自带翻译优先保留。
- 主播放页：`NowPlaying.vue` 当前句有完整真实词时间轴时逐词渐变填色，绘制由 `src/render/lib/wordKaraoke.ts` 直接改 DOM、不写响应式时钟；学习模式仍使用 ruby 行级显示。`validKaraokeWords` 要求文本覆盖完整、时间合法且不越过下一行/音频结尾，缺失或不完整就退回整行，不补造时长。页脚新增一个只有「词」字的桌面歌词开关（`v-if="desktopLyrics.supported"`，移动端不显示）。
- 桌面歌词：新增主进程 `DesktopLyricsService`：置顶无边框透明窗口，跟随主窗口所在显示器；锁定后 `setIgnoreMouseEvents(true, { forward: true })` 鼠标穿透并取消焦点；解锁可回到设置开关，也可用全局快捷键（优先 `Ctrl+Alt+L`，被占用时依次尝试 `Ctrl+Alt+Shift+L` / `Ctrl+Alt+Y`，实际可用快捷键通过状态广播显示在设置页）。
- 桌面歌词窗口：平时透明，只显示当前句（衬线墨色、逐词填色、翻译），文字带柔和纸色描边保证可读；鼠标移入才展开纸白圆角底、细边框与锁定/隐藏按钮；锁定后始终透明、控件隐藏。窗口通过带 `revision` 的整包同步，播放进度变化不再重建 DOM；Vue 响应式歌词先转普通 JSON 再走 contextBridge（修复跨进程发送 Proxy 失败导致窗口收不到歌词/一直空白的问题）。
- 验证：主进程 `tsc`、渲染层 `vue-tsc` 通过；单测 21/21（新增逐字时间轴完整性/回退、KRC 解析、酷狗候选筛选 3 组）；离线 E2E 35/35 通过，新增「逐字歌词：真实时间轴逐词填色、缺时间退回整行」与「桌面歌词：词按钮、悬停纸色小窗、逐字填色、锁定/解锁、显示隐藏」两项；在真实 Electron 窗口中截图核对，桌面歌词透明/悬停态与逐字填色正常。真实接口抽查 `春泥棒/藍二乗/ただ君に晴れ/言って。` 均返回酷狗 KRC 逐字时间轴（分别 61/42/53/51 行带词时间轴，起止/边界检查无异常；当时网易云因连续查询被限流，实际走的是酷狗独立回退）。
- 未做/限制：Electron 测试用例验证了锁定后的 `locked` 状态、透传调用路径及窗口隐藏/恢复，未用真实系统鼠标点击穿透窗口做人工点按；全局快捷键在当前机器上 `Ctrl+Alt+L` 被占用，实际回退注册为 `Ctrl+Alt+Shift+L`（设置页会显示）；AMLL 逐字覆盖取决于社区数据库，没有逐字数据的歌曲仍按行高亮；AMLL 为第三方社区数据源（公开请求只带曲目 ID，不带 Cookie/账号）。

## 2026-12-29 构建 v1.2.2（本地，未上传）

- 版本：`package.json` 1.2.2；Windows / Linux / 合并包共用构建指纹 `bd9d3524fd2973d5`（2026-12-29 13:24）。随包 `build/README*.txt`、服务端 UA、SBOM 与第三方声明同步更新；第三方声明补充 AMLL 与酷狗 KRC 数据来源。
- 主要产物：
  - `yorushika-player-1.2.2-win-x64.zip`：188,322,963 字节，SHA-256 `6bda04d169c3a68235849193709af67a8745c2aa9bb2e27408d164afdd80025e`，已用固定私钥完成 Ed25519 签名，`update.json` 最低版本 `1.2.0`。
  - `yorushika-player-1.2.2-linux-x64.tar.gz`：159,149,247 字节，SHA-256 `eb96a5fa40352cd670b45ef95834a871da7c5f54e63e24c863e3d22e8805d5a0`。
  - `Yorushika-1.2.2-win-linux-bundle.zip`：352,729,840 字节，SHA-256 `ab671f481bb169f48591be21e3c90b5103e61a22dcf58fbb27b35331d2ea564e`。
- 验证：`tsc`/`vue-tsc` 通过；单测 21/21、发布工具单测 8/8、离线 E2E 35/35、生产构建无调试钩子；`release-gate.mjs`（含 `--installed release/win-unpacked` 逐文件 SHA-256 比对）、`release-prepare.mjs --check`、`verify-release.mjs`、`verify-update-artifact.mjs` 全部通过。三个压缩包完整性检查正常，Windows/Linux/合并包内 `version.json` 均为 1.2.2 / 同一 buildId，无 `.userdata`、`state.json`、日志、Cookies 或私钥。
- Linux 生产包通过 WSL2 Ubuntu 24.04 + WSLg 冒烟：首屏、版本 1.2.2、Linux 平台、6 个导航、无调试钩子、曲库扫描、WAV 播放、歌词/翻译/假名、设置/外链白名单、更新偏好均通过。
- 修复 `build/release-gate.mjs` 只扫描 `index.html`、把桌面歌词页面资源误报为未引用旧资源的问题；现在同时校验 `index.html` 与 `desktop-lyrics.html`。
- 已生成 11 个版本化资产、4 个 latest 别名（`release/latest-aliases/`）与 `release/UPLOAD_MANIFEST.txt`，共 15 个待上传资产。**尚未提交 Git、推送或上传 GitHub Release。**

## 2026-12-29 构建 v1.2.3（本地，未上传）

- 版本：`package.json` 1.2.3；Windows / Linux / 合并包共用构建指纹 `f4b432194753afda`（2026-12-29 13:46）。本版包含播放页歌词始终居中、CD libcdio 缓冲流式播放与旧 CD 偏好迁移。
- 歌词滚动：`NowPlaying.vue` 每次换句都用实际布局位置计算滚动目标并平滑居中，`study`/`furi` 改变行高后重新居中；`.np-lyrics.has-lines` 的上下 50% 留白让首句和尾句也能居中。新增端到端用例检查两句先后切换后的垂直居中误差。
- CD 缓冲流式播放：新增 `src/main/modules/cd/cd-stream.service.ts`（`yoru-cd-stream.exe` 读取 CD-DA → 按 16 扇区块预读/缓存 → `/api/cd-stream` WAV Range；会话/关闭/状态接口 `/api/cd/stream/*`），`ServerService` 注入并注册路由，CD 页面默认引擎改为「缓冲流式（推荐）」，保留「MCI 直接播放 / 抓轨 WAV」，并在流或 MCI 不可用时回退 WAV。暂停改为立即暂停，恢复时从同一个 HTMLAudio 缓冲位置继续；错误监听在会话失效时自动回退。
- 偏好：`CdPlaybackEngine` 增加 `stream`，新增 `cdEngineManual`；旧版未带手动标志的 MCI 默认值自动迁移为 `stream`，用户手动切换后才保存并保留 MCI/WAV。
- 第三方 CD 组件与许可：随包新增 `resources/yoru-cd-stream.exe`（831,366 字节，GPL-3.0-or-later）、`resources/libiconv-2.dll`（1,139,262 字节）与 `resources/cd-stream/`（helper/libcdio 源码、补丁、tar.gz 及 GPL/LGPL 许可文本；构建脚本已去掉贡献者本机路径）。`LICENSE`、README、随包 README、`THIRD_PARTY_NOTICES.md` 与 SBOM 已同步注明；主项目仍为 MIT，不把第三方 GPL 组件改写为 MIT。
- 验证：`tsc`/`vue-tsc` 通过；单测 22/22、发布工具单测 8/8、离线 E2E 36/36（新增「正在播放的每一句始终保持在歌词区垂直居中」；CD 用例增加旧偏好迁移、默认缓冲流式、暂停/恢复点连续性检查及无光盘时流接口状态），生产构建无调试钩子；`release-gate.mjs`、`--installed`、`release-prepare.mjs --check`、`verify-update-artifact.mjs` 全部通过；三个压缩包与 1.2.3 构建指纹/版本一致；Linux tar.gz 在 WSL2 Ubuntu 24.04 + WSLg 生产包冒烟通过。
- 本机没有音频 CD，**未实际验证真实光驱上的缓冲流播放与暂停/恢复**；已验证随包 helper 的 `--help`、x64 PE 结构、无光盘时 `/api/cd/stream/open` 失败返回与 `/api/cd-stream` 404，以及代码/类型/模拟状态路径。有音频 CD 的机器需实测一次。
- 主要产物：
  - `yorushika-player-1.2.3-win-x64.zip`：191,896,783 字节，SHA-256 `f3b01a0fb084d87e1fd7644cf9043d9ce651d2b2dcb33bc02b0107035159b326`。
  - `yorushika-player-1.2.3-linux-x64.tar.gz`：162,758,905 字节，SHA-256 `bdb9488722a20456642d7b02a355d53b6220a750dfd072a4d36605d7271899f6`。
  - `Yorushika-1.2.3-win-linux-bundle.zip`：359,960,057 字节，SHA-256 `cdffa695f056089cf046fc2e7c6cd211608e9e62ec99a9fed7a3ef572ec6cdb1`。
- 已生成 11 个版本化资产 + 4 个 latest 别名 + `UPLOAD_MANIFEST.txt`。1.2.2 的本地构建未上传，已被 1.2.3 取代；**1.2.3 尚未提交 Git、推送或上传 GitHub Release。**

## 2026-12-29 构建 v1.2.4（本地，未上传；已部署到 E 盘版本库）

- 版本：`package.json` 1.2.4；Windows / Linux / 合并包共用构建指纹 `a4b040c9c23b398a`（2026-12-29 14:17）。
- 中文逐字：新增 `translationKaraokeWords()`（`src/common/lyrics.ts`），只读取同一句已经通过 `validKaraokeWords()` 校验的日语 `words`，按原句每个词的有效演唱时长分配中文/翻译字符（空格与标点权重较低），不另行请求中文时间轴，也不按中日语序强行逐词对齐。日语缺可靠词级时间时返回 `null`，原句和中文一起回退整行。
- 渲染：主播放页 `NowPlaying.vue` 与桌面歌词窗口都渲染 `.tw` 中文逐字 span，并用同一套 `paintWordSpans()` 填色；桌面歌词 `rebuildLine()` 同时绘制日语 `.kw` 与中文 `.tw`。
- 桌面歌词开关：`NowPlaying.vue` 的「词」按钮改为连续点击状态机（700ms 窗口）：1 下打开、2 下锁定、3 下关闭；显示/锁定/隐藏动作通过 `desktopActionQueue` 串行，避免快速连点被回包乱序覆盖。按钮提示与设置说明三语更新。
- 控制面板：桌面歌词窗口高度调到 200，未锁定悬停时显示纸色面板：字号 22–52（`localStorage` 记忆）、上一首/下一首、播放/暂停、播放顺序、音量、锁定、隐藏。新增 `desktopLyrics.command` JSB 通道、payload 的 `mode`/`volume`、preload 的 `onDesktopLyricsCommand`；命令由 `DesktopLyricsService.command()` 白名单清洗后转发给主窗口，主渲染层调用 `prevTrack/nextTrack/togglePlay/cycleMode/setVolume`，播放状态仍只有一份来源。锁定后 `setIgnoreMouseEvents(true,{forward:true})`、透明且 `.dl-panel { display:none }`，再次悬停也无法调出。
- 设置页：移除独立的「锁定桌面歌词」行与 `setDesktopLyricsLocked` 入口，只保留「桌面歌词」显示开关；解锁方式为快捷键、主按钮三击关闭后再单击，或在设置里关闭再打开。
- 居中稳定性：`NowPlaying.vue` 改为自管 rAF 滚动（不依赖原生 smooth 是否被窗口挂起），并在换句/歌词就绪/容器挂载后复核；若动画结束仍偏心则立即校正。樱花彩蛋清理按完整 8 秒计算，避免接近末尾触发时提前拆花瓣。
- 翻译合并：`mergeTranslations()` 在同一时间窗内改取时间最近的翻译，避免数组里先出现的相邻句被误配。
- 验证：`tsc`、`vue-tsc` 通过；单测 **24/24**（新增中文逐字派生/停顿回退、三击动作、命令白名单、payload mode/volume）；发布工具单测 **8/8**；离线 E2E **36/36**（新增中文逐字、实际用时定位、三击、双击锁定、控制面板字号/音量/播放暂停/切歌/播放顺序/锁定、锁定后不可调出、设置页只剩一个桌面歌词开关）；生产构建 `check-prod-bundle` 无调试钩子；`release-gate.mjs`（含 `--installed release/win-unpacked`）、`release-prepare.mjs --check`、`verify-update-artifact.mjs` 全部通过；Linux tar.gz 在 WSL2 Ubuntu 24.04 + WSLg 生产包冒烟通过。
- 主要产物：
  - `yorushika-player-1.2.4-win-x64.zip`：191,901,145 字节，SHA-256 `fd5dfc98c4c21544275e20dafbc20f27a427ff50d99671892c625047294fe154`。
  - `yorushika-player-1.2.4-linux-x64.tar.gz`：162,762,715 字节，SHA-256 `50d87403584c7a7313053a54ece2178a454c43819e496699297a5ccec6ea96d4`。
  - `Yorushika-1.2.4-win-linux-bundle.zip`：359,969,098 字节，SHA-256 `94a5dbc76bf808a679517cf334a22b941d1ed71d25c26ea253bcbcfcec8d65d5`。
- E 盘部署：`E:\Yorushika-Player-Versions\` 已建立，包含可直接运行的 `1.2.4\Yorushika.exe`、历史 `1.2.3\Yorushika.exe`、根目录 `README.md`、`LATEST.txt`、`打开最新版.cmd`。两个版本目录各 132 个文件，无 `.userdata`。已通过 Node 启动 E 盘 1.2.4 并用 CDP 确认界面显示 `YORUSHIKA PLAYER · v1.2.4 · 2026-12-29`、`window.yoru` 可用且生产包无 `window.__yoru`；随后已结束自检进程并删除自检生成的 `.userdata`。
- 其他本地副本：`downloads\Yorushika-Player-1.2.4-release`（16 个文件：11 个版本化资产 + `latest-aliases/` 4 个 + 上传清单）和 `downloads\Yorushika-Player-1.2.4-双平台`（win/linux 压缩包、sha256、使用说明）。**1.2.4 尚未提交 Git、推送或上传 GitHub Release。**
- 逐字覆盖抽查：公开来源（网易云 YRC 可用时优先、AMLL TTML、酷狗 KRC）并不能让每句都有词级时间；抽查 36 首至少 32 首取得词级时间，部分歌仍有整行回退（如《藍二乗》KRC 46 行中 42 行有词级时间，缺的是重复的「ただ ただ…」句）。这些句没有可靠词级时间时不补造，原句与中文一起整行高亮。真实音频 CD 的暂停/恢复仍因本机无音频 CD 未实测（沿用 1.2.3 的已知缺口）。

## 2026-12-29 晚间构建 v1.2.5（本地，未上传；已部署 E 盘）

- 版本：`package.json` 1.2.5；Windows / Linux / 合并包共用构建指纹 `5765d25e46cbb76f`（2026-12-29 20:01）。
- 逐字来源补全：参考 JPOP Corpus Tool 的公开说明与代码路径，确认它除网易云 YRC、AMLL、酷狗 KRC 外还使用 **QQ 音乐 QRC**（以及 LRCLIB Enhanced LRC）。本版新增 `src/main/modules/server/qq-lyrics.ts`（独立实现的 QQ 非标准 DES + zlib + hex 解码、QRC 候选筛选）和 `parseQrc()`（`src/common/lyrics.ts`，后缀时间 `词(start,duration)`，支持 XML LyricContent 包装）。`ServerService.fetchQqQrc()` 先用 QQ 曲库搜索数字 songID，再以游客会话请求 `GetPlayLyricInfo` 的 QRC；不携带账号 Cookie。网易云 YRC、AMLL、QQ、酷狗并行后按真实词级覆盖率选择，失败静默回退。
- 抽查：QQ QRC 对《藍二乗》46/46、《パレード》33/33、《夜行》44/44、《八月、某、月明かり》76/77、《言って。》54/54、《春泥棒》58/58、《ヒッチコック》81/81 等取得词级行；此前《藍二乗》酷狗 42/46、《パレード》27/33。真实接口通过 app `/api/lyrics?title=パレード&duration=299` 返回 `src: netease+qq`、33 行全部带 `words`、21 行带翻译。
- 旧缓存升级：新增 `wordsRevision` 字段（当前 `LYRICS_WORDS_REVISION = 2`）。旧缓存即使已有部分逐字也会强制重新比对一次全部来源；新来源没有更好时保留旧歌词但记录本次检查，避免每次播放重复联网。测试夹具的合成歌词写入 revision 2，离线测试不触发歌词网络刷新。
- 设置页：从 `SettingsPanel.vue` 移除整行桌面歌词入口（显示开关、锁定开关、说明、JS 导入与打开设置时的状态刷新），现在设置页完全没有 `.desktop-lyrics-pref`。
- 桌面歌词面板：按参考图重做顶部控制条（歌名可拖动、上一首/播放暂停/下一首/锁定/关闭），悬停再展开播放顺序、字号、音量细调行；保留原版透明状态下的墨色衬线歌词、逐字渐变和中文逐字，悬停切换到参考图的深色玻璃背景；增加下一句 `.dl-next` 预览。修复真实鼠标悬停不出的根因：顶层 `.dl` 不再设 `-webkit-app-region: drag`，仅 `.dl-song` 拖动，且用 `pointerenter/pointerleave/mousemove` 维护 `.panel-open`（`mousemove` 先判断是否在 `.dl` 矩形内）。顺带修复下一首按钮与下一句歌词重复使用 `dl-next` ID 导致下一句被挤成竖列的问题。
- 验证：`tsc` 与 `vue-tsc` 通过；单测 **25/25**（新增 QQ QRC DES 官方向量、QRC 后缀解析、QQ 候选筛选）；发布工具测试 **8/8**；离线 E2E 中所有歌词/桌面歌词/设置/安全/缓存用例通过，桌面歌词用例明确验证 `panel-open`、顶层 app-region 非 drag、标题区 drag、深色玻璃背景、8 个控件和设置页 0 行桌面歌词；全量离线 **35/36**，唯一失败是当前光驱实测 CD 轨尾自动下一轨（《盗作》第 2 轨 seek 到末尾后 25 秒内未进入第 3 轨，属既有 CD 实现，本次未改；1.2.4 已知缺口由“无光盘”变为真实 CD 暴露）。生产构建无调试钩子；1.2.5 的 `release-gate`（含 `--installed`）、`release-prepare`、`verify-update-artifact` 通过；Linux tar/合并包校验通过。
- 主要产物：
  - `yorushika-player-1.2.5-win-x64.zip`：191,906,037 字节，SHA-256 `a25b9f51fef4394dd812f8f5a5d245ef2956cd94869940394d492fcdec2cc17c`。
  - `yorushika-player-1.2.5-linux-x64.tar.gz`：162,772,495 字节，SHA-256 `4593da9397472a9e20a5bb6a753a968d00e41f94c5d0aea62c5af85e061e6511`。
  - `Yorushika-1.2.5-win-linux-bundle.zip`：359,978,952 字节，SHA-256 `a0105959d5b8192d0338767b6bcd83fa77f6627e13d6cb55288c37517f45c9e0`。
- E 盘：`E:\Yorushika-Player-Versions\1.2.5\Yorushika.exe` 已部署（132 个文件，无 `.userdata`）；`1.2.3`、`1.2.4` 历史版本保留，`LATEST.txt` 与根 README 更新到 1.2.5。干净副本在 `downloads\Yorushika-Player-1.2.5-release` 和 `downloads\Yorushika-Player-1.2.5-双平台`。**仍未提交 Git、推送或上传 GitHub Release。**

## 2026-12-29 深夜构建 v1.2.6（本地，未上传；已部署 E 盘）

- 版本：`package.json` 1.2.6；构建指纹 `ce436ede966de8c5`（2026-12-29 20:28）。
- 拖动：新增 `desktopLyrics.moveBy` JSB 通道和 `sanitizeDesktopLyricsMove()`（±500 像素小位移清洗）；`DesktopLyricsService.moveBy()` 移动当前歌词窗口。桌面歌词顶层、顶部歌名均不再使用原生 drag；整块面板除按钮/滑杆外 pointerdown 后可拖动，位移按 rAF 合并发送。`pointerdown` 拦截控件、`dragging` 时保持面板打开。
- 锁定表现：未锁定时挂锁按钮显示开锁 SVG；点击后 `.dl.locking` 先播开锁→闭锁 0.24s 动画，180ms 后调用 `setLocked`；锁定瞬间 `.dl.locked .dl-body` 播 `dl-lock-settle` 收敛动画。唱片页「词」按钮在 `desktopLyrics.locked` 时渲染 `.np-word-lock` 右下角锁形徽标（弹入动画），解锁即消失。
- 面板残留：删除所有依赖 `:focus-within` / `:hover` 显示面板的 CSS 规则，面板只由 `.panel-open` 控制；`pointerleave`、`documentElement.mouseleave`、窗口 `blur` 都收起，拖动中除外。点击过按钮后焦点仍在也照样收起。
- 平假名：桌面歌词 payload 增加 `study` 与 `furigana`（每句 `{s,r?}` 分段），主渲染层监视 `study/furi` 并写入 revision；桌面 `rebuildLine()` 在开启学习模式且有注音时渲染 `<ruby><rt>`，否则保持逐字 `.kw`。桌面顶部控制条新增 `#dl-study`（与唱片页 `#i-mic-note` 同款 SVG），点击发 `toggleStudy` 命令，唱片页与桌面双向同步。
- 文案：主按钮 aria/title 与 README 改为「点击一次打开，点击两次锁定，点击三次关闭」；连带测试断言和注释统一为一次/两次/三次。
- 验证：`tsc`/`vue-tsc` 通过；单测 **25/25**（新增 moveBy 清洗、toggleStudy 命令、payload study/furigana 清洗）；发布工具测试通过；桌面歌词专项 E2E 通过，覆盖整块面板拖动使窗口 screenX/screenY 改变、拖动区为 no-drag、未锁定开锁图标、双击后词按钮锁标、解锁后锁标消失、锁定动画名、按钮保留焦点时鼠标移开仍关闭面板、桌面平假名按钮双向切换并渲染 ruby、锁定后不可调出；生产构建无调试钩子；1.2.6 的 release-gate（含 installed）、release-prepare、verify-update-artifact 通过；Linux tar/合并包校验通过。
- 主要产物：
  - `yorushika-player-1.2.6-win-x64.zip`：191,907,605 字节，SHA-256 `bb667393d040d75380ea2ed6a2217eb5309bbf702ff81cb8c120208d8beb0515`。
  - `yorushika-player-1.2.6-linux-x64.tar.gz`：162,772,018 字节，SHA-256 `2a7355f28fdc733b0752c75a88ff0bb8038e748e707c5fa13cc43c3667b066fb`。
  - `Yorushika-1.2.6-win-linux-bundle.zip`：359,982,349 字节，SHA-256 `83d5a3c7530afd100d0e9d91f5efc823bf46af71c0316671a704ee1040aa1d70`。
- E 盘：`E:\Yorushika-Player-Versions\1.2.6\Yorushika.exe` 已部署（132 个文件，无 `.userdata`）；`LATEST.txt` 与根 README 更新到 1.2.6；历史 1.2.3/1.2.4/1.2.5 保留。干净副本在 `downloads\Yorushika-Player-1.2.6-release` 与 `...-双平台`。仍未提交 Git、推送或上传 GitHub Release。
- 已知问题：全量离线 E2E 在实体音频 CD 存在时会停在既有的「CD 轨尾自动下一轨」用例（1.2.5 记录），本次未改 CD 代码；所有新增桌面歌词/逐字/设置用例通过。

## 2026-12-29 夜间快速部署 v1.2.7（仅 Windows，完整发布流程暂缓）

- 作者要求先放一个可快速部署的修补版，后续修改累积后再统一走完整流程。因此本版只构建/签名 Windows zip，并把 `release\win-unpacked` 复制到 E 盘 `1.2.7`；未构建 Linux、合并包，未生成 update.json/release-gate。
- 中文翻译缺失：QQ QRC 把网易云一句长歌词拆成多行时，行时间/正文对不上；新增 `mergeSplitLines()` 按相邻 QQ 行拼接后的正文键 + 3.5 秒时间窗合并回网易云一句，合并 words 并接上译文；`isCredit()` 增加“词：/曲：/詞：”，QQ 结果过滤「曲名 - 歌手/Yorushika」标题行。真实接口复测《パレード》从 33 行 21~22 行有中文，变为剔除 1 标题+2 署名后 22 行全部带中文。
- 平假名模式逐字：新增 `furiganaKaraokeWords()`（common/lyrics.ts），把当前句的注音分段映射到已校验的词时间（词内字符均分）；唱片页与桌面窗口在 ruby base 内继续使用 `.kw` + `paintWordSpans`，rt 只显示读音；注音正文不匹配时退回静态 ruby。E2E 确认 study 开启时桌面 5 个 `.kw`、唱片页 5 个 `.kw` 且有 now/pending。
- 累计点击：移除 700ms 定时窗口，`advanceDesktopLyricsClick()` 在 `lib/desktop-lyrics.ts` 中用不超时的累计次数 1→打开 / 2→锁定 / 3→关闭；`clickSequence` 三次后归零。外部通过面板/快捷键改变状态时在点击队列空闲后同步到 visible/locked 对应次数；`pendingClicks` 防止连点回包把计数重置。按钮 title/aria 与文档统一为“点击一次/两次/三次”。
- 验证：tsc/vue-tsc 通过；单测 **26/26**（新增 furiganaKaraokeWords 映射与不匹配回退）；桌面专项 E2E 通过，含三次点击之间间隔 900ms（超过旧 700ms 窗口）仍按打开→锁定→关闭执行、第二次点击后词按钮锁标出现、第三次关闭后锁标收起、平假名模式双向切换且两侧都保留 `.kw` 逐字、拖动与鼠标移开/失焦收起仍正常。
- 构建/部署：1.2.7 构建指纹 `0b2cd7b71f92b370`（2026-12-29 20:59）；Windows zip 已签名，SHA-256 `783157edf030449bde4dbe3066c8df083a53e3518fc7ffa1f271ef2e9e8d01bf`。E 盘 `1.2.7\Yorushika.exe` 已部署（132 个文件，无 `.userdata`），`LATEST.txt`=1.2.7，根 README 更新。Windows zip 另复制到 `downloads\yorushika-player-1.2.7-win-x64.zip`。未提交 Git、未上传；完整 Linux/合并包/release gate 等留待后续版本累积后统一执行。

## 2026-12-29 夜间快速部署 v1.2.8（仅 Windows，修复染色延迟）

- 作者反馈歌词字体染色有延迟。根因：桌面歌词每 250ms 的 payload 使用 `player.current`，它只在 `audio.timeupdate`（约 4Hz）时更新，最多滞后约 250ms；同时桌面每次都把本地时钟 anchor 重置到这个旧值，抹掉了前一次外推，导致染色持续落后。
- 修复：`store.ts` 新增 `currentPlaybackPosition()`：普通本地/在线/CD 缓冲流直接读 `audio.currentTime`，CD MCI 仍走轮询的 `player.current`。主播放页 rAF 时钟、activeLine watch、居中重定位都改用它；`sendDesktopLyricsNow()` 的 `currentTime` 在发送瞬间读取该实时位置；桌面 `sampleTime` 的外推上限由 0.8s 提高到 1.5s。
- 验证：`tsc`/`vue-tsc` 通过；单测 26/26；桌面专项 E2E 重新通过；生产构建无调试钩子；Windows zip 已签名。仍为 Windows 快速部署，Linux/合并包/release gate 等未执行。
- 1.2.8 构建指纹 `65e09e5b282338a6`（2026-12-29 21:09），Windows zip 191,908,864 字节，SHA-256 `552b873b4d3a07b657481941053d60eebddb8207cd25d7e2ef1e5f2bfd96eb9b`。E 盘 `1.2.8\Yorushika.exe` 已部署（132 文件、无 `.userdata`），LATEST=1.2.8，README 更新；zip 在 `downloads\yorushika-player-1.2.8-win-x64.zip`。未提交/推送/上传。

## 2026-12-29 夜间快速部署 v1.2.9（QQ 逐行译文对齐）

- 作者截图显示 QQ 把「あの頃ずっと頭に描いた夢も / 大人になるほど時効になっていく」拆成两行，但中文只有网易云的一整句。检查确认这是 QQ/KRC 与网易云分行不一致的常见情况。
- 方案：不再靠猜字数切中文。QQ `GetPlayLyricInfo` 在 `trans=1` 时返回与 QRC 分行对齐的译文（`crypt=1` 时用同一 QRC 解密得到 LRC，另保留 Base64 明文兜底）；`fetchQqQrc()` 把解码后的逐行译文挂到各自的 QQ 行。`mergeSplitLines()` 遇到整组已有译文时保留 QQ 原始分行，只有缺对齐译文时才按网易云整句合并/回退。
- 复测（真实接口）：《パレード》30 行/30 行有中文；《八月、某、月明かり》74/74；《言って。》51/51；《藍二乗》43/43（QQ 偶发请求失败时回退酷狗，仍保持完整中文）；《夜行》酷狗回退 34 行中 30 行有中文（含标题行，剩余为网易云本身未翻译句）；《春泥棒》55/56（缺标题行）。标题和“词：/曲：”署名已过滤。
- 缓存：`LYRICS_WORDS_REVISION = 3`，旧仓库缓存强制刷新；测试夹具同步 revision 3。
- 验证：tsc/vue-tsc、单测 26/26；生产构建无调试钩子；Windows zip 已签名。仍为 Windows 快速部署，Linux/合并包/release gate 等未执行。
- 1.2.9 构建指纹 `d3621950668a19b6`（2026-12-29 21:18），Windows zip 已签名，SHA-256 `50af9dbced7f6dfb7f9533a749e077fdae2ceb40200235f00b10802a8cfa8af4`；E 盘 `1.2.9\Yorushika.exe` 已部署（132 文件、无 `.userdata`），LATEST=1.2.9，README 更新；zip 在 `downloads\yorushika-player-1.2.9-win-x64.zip`。未提交/推送/上传。

## 2026-12-29 夜间快速部署 v1.3.0（CD 播放方式融合、MCI 暂停即时）

- 作者要求融合 CD 的缓冲流式与 MCI：缓冲模式启动/跳转慢，MCI 硬件暂停不即时；解决其中一个即可去掉另一个。实测本机 MCI `play` 首启约 2.1s（含开设备/起转），硬件 `pause` 0.4–1.1s，`stop` 约 45ms，硬件 `resume` 快但没有解决暂停延迟。
- 方案：界面改为「自动（推荐）」与「抓轨 WAV」两个按钮。自动模式优先 MCI 直接播放；MCI 不可用时自动改用 libcdio 缓冲流；流式也不可用时回退抓轨 WAV。旧 `stream`/`mci` 偏好和 localStorage 值迁移为 `auto`，WAV 保留。再次点击「自动」会清掉 `cdMciBroken/cdStreamBroken`，允许重试；换盘也会重置。
- MCI 暂停：移除硬件 `pause`。`CdMciService.pause()` 先读取停止前位置，再 `stop` 并记录 `pausedPosAbs`；`status()` 在暂停时不覆盖最后位置并返回记录位置；`resume()` 用 `play <position> <end>` 从记录位置继续（极靠轨尾时回退 120ms，失败重试一次）。因此暂停点稳定、恢复不从头开始。
- MCI 实测（光驱 I:，《盗作》第 1 轨）：专项与全量回归各测一次，点击到界面暂停分别为 22ms、57ms；恢复为 11ms、12ms；暂停后 700ms 位置不漂移，恢复点接续暂停点。后端状态确认 `paused:true/playing:false`。
- 验证：`tsc`/`vue-tsc` 通过；单测 26/26；完整离线 E2E **36/36**（包含实体 CD：自动模式优先 MCI、暂停/恢复与耗时限值、MCI 跳转、轨尾自动下一轨、单曲循环、自动→WAV→自动切回、偏好迁移与仅两个按钮）。生产构建无调试钩子，Windows zip 已签名。
- 文档同步：CHANGELOG、README、三份 build README、tests/README、UA 与 Linux 冒烟版本注释更新到 1.3.0。
- 1.3.0 构建指纹 `6514b4f3e454f3ef`（2026-12-29 21:37），Windows zip 191,908,973 字节，SHA-256 `60b121efce77c2942e2c6483b64775d37365190013dc12df3345e7c332884313`。E 盘 `1.3.0\Yorushika.exe` 已部署（132 文件、无 `.userdata`），LATEST=1.3.0，README 更新；zip 在 `downloads\yorushika-player-1.3.0-win-x64.zip`。未提交/推送/上传；Linux、合并包、update.json、release-gate 等仍留待完整发布流程。

## 2026-12-29 v1.3.1 完整发布（桌面歌词初始字号 42；代码审查与 CD 稳定性补强）

- 作者要求把桌面歌词字号初始值调到 42，并把之前暂缓的完整发布流程全部走一遍；另要求先做代码质量检查。本版只做本地构建、签名与验证，不提交 Git、不推送、不上传 GitHub，也不删除本机缓存。
- 桌面字号：`desktop-lyrics.ts` 的 `FONT_DEFAULT`、HTML 滑杆/输出初始值和 CSS `--dl-font` 都改为 42；保留 22–52 可调范围和已保存值优先。新增 `AppPreferences.desktopLyricsFontSize`（默认 42）与共享 `sanitizeDesktopLyricsFontSize()`；`PreferencesService.set/load` 校验并写入 `prefs.json`。桌面窗口移除 localStorage 字号键，改为 `/api/prefs` 读取、input 防抖/change/beforeunload 保存；`fontSizeTouched` 防止迟到的初始 GET 覆盖用户刚拖出的值，`flushFontSize` 在用户未改时不会保存。修复原因：本地服务端口每次启动随机，origin 变化会让桌面窗口 localStorage 字号跨启动丢失。UI 和测试里修改字号后清除 localStorage 并重载，仍能从服务器偏好恢复 44。
- 桌面无障碍：面板收起时 `.dl-head/.dl-tuning` 除透明外不可聚焦/不可点；用 `inert` + `visibility:hidden` 与延迟 visibility 过渡，保留淡出动画。E2E 确认收起态 Tab/程序聚焦按钮失败，展开后 visibility 恢复。
- 文档校正：三份随包 README 的版本号、桌面歌词累计点击、初始字号、组合面板、解锁方式同步更新；README 的单测/离线回归数量更新到 27/36；`cd.mciStopped` 新增三语提示。
- 代码审查（CD）：独立审查发现并已修复 4 类缺陷——(1) CD 起播在途时切歌/切本地歌可残留旧 MCI 与新音源叠音；(2) helper 响应无请求 ID，超时后的迟到 JSON 会错配到下一个命令；(3) helper 中途退出/状态失败只停轮询，界面假装播放且不自动回退；(4) MCI pause/resume 无串行/去抖，快速连点会执行错误动作。修复包括：`cdLoadSeq` 代次检查（fade/leave/MCI/stream/rip/audio.play 后）、`startPlayback/stopAllPlayback` 取消在途、`leaveCd` 无条件 stop、MCI 主进程 `controlQueue` 串行化、桌面端“最新目标状态”队列、helper 请求 ID 与迟到响应丢弃、轮询失败按 MCI 不可用回退、缓冲流 open/close 代次。复审确认无阻塞、未发现死锁或旧请求影响新会话。
- 额外边界修复：暂停中 MCI helper 退出时界面保持暂停并置 `cdReloadOnPlay`，不会自动从头出声；下一次用户点播放才装载缓冲流。流式失败 close 后再做 seq 检查，避免过期 toast。桌面复审另指出 `beforeunload` 无修改时可能写回默认 42，已加用户修改标记保护；收起动画已用延迟 visibility 保留。
- 回归验证：`tsc`/`vue-tsc` 通过；单测 **27/27**（新增字号默认 42、边界校正）；发布工具单测 **8/8**；完整离线 E2E **36/36**；生产构建 `check-prod-bundle` 通过。实体 CD 用例约 52 秒，包含 MCI 正常播放、暂停/恢复、后端确认的耗时、位置稳定、快速双击合并、MCI 轨尾下一轨/单曲循环、自动↔WAV、在途切本地歌、helper 播放中退出自动回退缓冲流、暂停中退出保持暂停并在下次播放装载缓冲流。最终全量日志：暂停探测 **41ms**、恢复探测 **27ms**；专项日志此前为 51ms/12ms；均要求后端 `paused:true, playing:false` 且 700ms 位置不漂移。旧硬件 pause 约 0.4–1.1s 的路径已不再调用。
- 联网 E2E：首轮 11/12，失败项是测试夹具的 451 歌词缓存缺少当前 `wordsRevision/wordsCheckedAt`，被真实接口刷新成 43 行；已为夹具固定 `wordsRevision:3` 与当前检查时间，后续歌词适配项通过。整组运行受 B 站 412/风控与测试启动波动影响（出现过单测 45s eval 超时和一次首屏等待失败），失败项单独重跑通过；12 项联网用例均有通过记录，但未获得稳定的一次性 12/12，故障日志显示为外部接口/测试启动而非本版功能断言。
- 完整构建：Windows `package.mjs` → zip；签名 `sign-release.mjs`；`make-update-json.mjs --min-version 1.2.0`；Linux `electron-builder.linux.config.js`（CSC 禁用、npmmirror 镜像、`.cache/electron-linux-45.6.2`）→ 生成 `linux-unpacked` → `make-linux-tar.py`；`build-win-linux-bundle.py`；`make-notices.mjs` 生成声明与 SBOM。Windows/Linux/合并包内的 `version.json` 均为 1.3.1/buildId `410074284d11b7ed`/2026-12-29 22:11；归档审计 win 140 项、linux 140 项、bundle 264 项，未发现 `.userdata`、`state.json`、`prefs.json`、Cookies、私钥或日志文件。
- 验证/校验：`verify-release.mjs` 固定公钥 Ed25519 + SHA-256 通过；`verify-update-artifact.mjs` 通过；`release-gate.mjs` 与 `release-gate.mjs --installed release\win-unpacked` 通过（资源引用、manifest、zip、签名、update.json、Linux/bundle sha、安装目录逐文件哈希）；`release-prepare.mjs` 生成并校验 4 个 latest 别名及 15 个资产的上传清单，`--check` 通过。Linux tar.gz 在 WSL2 Ubuntu 24.04.5 + WSLg 用实际包解压运行冒烟通过（首屏/版本/6 导航/无调试钩子、曲库、WAV、歌词与假名、设置、外链白名单、更新偏好）。
- 最终产物：
  - `yorushika-player-1.3.1-win-x64.zip`：191,910,434 字节，SHA-256 `f2039e05adb2d8e0a3c4065d80a73a22d77586c0df214647d37fcf87cefda812`；`update.json` minVersion 1.2.0。
  - `yorushika-player-1.3.1-linux-x64.tar.gz`：162,772,708 字节，SHA-256 `1f91db67a6e0573e1eb84a80d4d9796b659a63967e537b1a39732518087eb5c2`。
  - `Yorushika-1.3.1-win-linux-bundle.zip`：359,988,295 字节，SHA-256 `a93edf35c4eaf84b99580010eb2fce8b6ebe4213485ea0f0e694983348b6c1ca`。
- 本地交付：E 盘 `1.3.1\Yorushika.exe`（132 文件、无 `.userdata`）；`LATEST.txt`=1.3.1，E 根 `README.md` 更新。`downloads\Yorushika-Player-1.3.1-release\` 保留 11 个版本化资产 + 4 个 latest 别名 + `UPLOAD_MANIFEST.txt`（16 文件）；`downloads\Yorushika-Player-1.3.1-双平台\` 有 win/linux 包、sha、合并包、说明书（9 文件）；三个包及 sha 另复制到 downloads 根。**尚未提交 Git、推送、上传 GitHub 或创建 Release。**
- 缓存策略未改：B 站在线音频仍保留最近 2 首，第 3 首清最早，退出清音频缓存但保留登录/歌词时间轴/map；歌词缓存按歌曲长期保留并按 revision/7 天升级；CD 自动模式 MCI 直读无磁盘缓存，libcdio 预读仅在内存，`cd-v4\track-*.wav` 抓轨缓存不自动清理（本机清理方式为打开 WAV 文件夹手动删除；作者明确本轮不需要一键清空按钮）。

## 2026-12-30 v1.3.2 许可证纠错版（GPL-3.0-only；GitHub 已发布）

- 结论与触发：核对 `src/main/modules/server/qq-lyrics.ts` 与 JPOP Corpus Tool 的 `rust/crates/jp-lyric-format/src/crypt.rs`（GPL-3.0-or-later，Copyright (C) 2026 Yisoragoto and JPOP Corpus contributors）时，函数结构、非标准 DES 修正、密钥拼接顺序、PC2 D-half 偏移处理与测试向量高度对应，不宜再称为“独立实现”；JPOP 的实现注明其 QRC 解密参考了 LDDC（chenmozhijin，GPL-3.0-only）。作者确认主项目采用 **GPL-3.0-only**。本版只做许可证与来源标注纠错，不改变播放、歌词、桌面歌词、CD 或其他产品功能。
- 主项目许可证：根 `LICENSE` 换成完整 GNU GPL v3 文本；`package.json`、`mobile/package.json`、`mobile/package-lock.json`、`src/main/modules/version/version.service.ts`、关于面板默认许可证、移动端关于接口、源码 SPDX 文件头、README、移动端 README、三份 build README、关于页、官网、`build/make-notices.mjs`、SBOM 与测试断言统一为 GPL-3.0-only。原有第三方 npm 依赖的 MIT/Apache-2.0 等许可保留，未被改写。
- QRC 署名：`qq-lyrics.ts` 文件头明确为改编自 JPOP Corpus Tool 的上述文件，保留上游版权与 GPL-3.0-or-later 说明，并记录 JPOP 参考 LDDC（GPL-3.0-only）；删除“MIT 独立实现”“仅参考/独立编写”一类表述。仓库新增 `NOTICE.md`，记录项目版权、QRC 改编署名、JPOP/LDDC 关系、helper 与 libiconv/libcdio 的独立组件关系及第三方依赖许可边界；README 与随包 README 同步。
- 对应源码：补齐 `resources/cd-stream/source/libiconv-1.19.1.tar.gz`（GNU 上游完整源码，5,895,620 字节，SHA-256 `9a06844846d664d7122161700c10a64480d7c7bcead3091925a785b38c91edab`）、`PKGBUILD-libiconv`（MSYS2 `mingw-w64-libiconv` 1.19.1-1）、`0002-fix-cr-for-awk-in-configure.all.patch`、`0003-add-cp65001-as-utf8-alias.patch` 与 `iconv.pc`；上游源码和补丁 SHA-256 与 PKGBUILD 的 `sha256sums` 逐项一致。CD helper 自身仍为独立 GPL-3.0-or-later 程序；GNU libcdio 2.4.0 为 GPL-3.0-or-later，GNU libiconv 1.19.1 为 LGPL-2.1-or-later。
- 打包与源码交付：Windows/Linux 的 electron-builder `extraFiles` 均新增 `LICENSE` 与 `NOTICE.md`；`build/package.mjs` 的 buildId 输入增加这两个文件；Linux/合并包复用同一 `resources/version.json`。版本根 `LICENSE`、`NOTICE.md` 与 `resources/cd-stream/source/` 随包分发；完整项目对应源码由 `v1.3.2` 标签及 GitHub Release 自动生成的源码归档提供。
- 测试：`tsc -p tsconfig.main.json --noEmit` 通过；`vue-tsc --noEmit -p tsconfig.render.json` 通过；单测 **27/27**；发布工具单测 **8/8**；生产构建前用 `vite build --mode test` 重建测试渲染包，完整离线 E2E **36/36**（关于页展开断言已更新为 GPL-3.0-only）；生产构建 `check-prod-bundle.mjs` 通过（3 个 JS 文件，无调试钩子）。
- 发布校验：`release-gate.mjs`、`release-gate.mjs --installed release\win-unpacked`、`verify-release.mjs`（固定公钥 Ed25519 + SHA-256）、`verify-update-artifact.mjs`、`release-prepare.mjs` 与 `--check` 全部通过。Linux tar 在 WSL2 Ubuntu + WSLg 用实际发布包解压运行冒烟通过（首屏/版本、导航、无调试钩子、曲库、WAV、歌词/假名、设置、外链白名单、更新偏好）。
- 归档审计：Windows zip **147** 项、Linux tar **147** 项、合并包 **278** 项；各平台解压顶层均含 `LICENSE` 与 `NOTICE.md`，Windows/Linux 包均含 libiconv 完整源码、`PKGBUILD-libiconv`、两个补丁与 `iconv.pc`；三包 `version.json` 均为 `1.3.2`、buildId `1c05e1852e1914cf`、时间 `2026-12-30 06:59`。路径级审计未发现 `.userdata`、`Cookies`、`state.json`、`prefs.json`、`private.pem` 或 `.log` 文件。
- 最终产物（`update.json` minVersion 1.2.0、channel stable）：
  - `yorushika-player-1.3.2-win-x64.zip`：197,058,897 字节，SHA-256 `d1501d0d93b68591e86416a2214825502fd3f0cb978299bd61d4684efba8f6f9`。
  - `yorushika-player-1.3.2-linux-x64.tar.gz`：167,948,543 字节，SHA-256 `ba17f7beb22ff03499f49a6318d56cd1bdb34ee0932a4fe708b099715d62f375`。
  - `Yorushika-1.3.2-win-linux-bundle.zip`：370,336,090 字节，SHA-256 `b6b827d30af39d5a3af2d87a5e59a445c89a1ee705972bf43efcea1bddf52311`。
- 本地交付复核：E 盘 `1.3.2` 有 **139** 文件、无 `.userdata`，与 `release\win-unpacked` 文件清单及逐文件 SHA-256 一致；`LATEST.txt`=1.3.2，E 根 `README.md` 已更新。`downloads\Yorushika-Player-1.3.2-release` 16 文件（11 个版本化资产 + 4 个 latest 别名 + 上传清单）、`latest-aliases` 4 文件、`downloads\Yorushika-Player-1.3.2-双平台` 9 文件，包及 `.sha256` 与 `release\` 对应文件哈希一致；三个包及 sha 在 downloads 根的副本也一致。
- GitHub：许可证迁移提交 `b4f1f2ac8c8cfbe07eb69a37691f9848d053f8ca`（`Relicense project under GPL-3.0-only and fix QRC attribution`），标签 `v1.3.2`；Release <https://github.com/Yokaze-ye/yorushika-player/releases/tag/v1.3.2> 已发布为稳定版 Latest（2026-12-30 07:15:43 北京时间）。15 个资产全部上传并重新下载核对：`HASH_MISMATCHES=0`、`EXTRA_FILES=0`；4 个 latest 固定别名与 `update.json` 返回 200。CI（`ci`，run `52634286383`，提交 `b4f1f2a`）conclusion=success。旧 `v1.3.1` Release 说明已加警告：包内 MIT 与“QRC 独立实现”标注不准确，自 1.3.2 起统一 GPL-3.0-only，旧资产未删除；源码归档标签 URL 返回 200（application/x-gzip）。
- 说明：本节随后的 docs-only 提交只补记验证与手册事实，不改动 `v1.3.2` 标签、已签名清单或任何已上传资产。

## 2026-12-30 v1.3.3 本地 Windows 构建（CD 播放方式可选；桌面歌词拖动修复）

- 需求与版本：在 Windows 便携版上把 MCI 与 libcdio 缓冲流变为可选播放方式，并修复桌面歌词窗口拖动变大的问题。按《Yorushika Player 开发、测试与发布指南》把版本从 1.3.2 递增为 **1.3.3**，同步 CHANGELOG、项目 README、三份随包 README、服务器 User-Agent、测试说明与 Linux 冒烟版本注释；本轮只做本地构建，不 commit、push、上传或创建 Release。
- CD：`CdPlaybackEngine` 扩展为 `auto | mci | stream | wav`，`PreferencesService.set/load` 校验并保留四种值；CD 页新增 MCI 与 libcdio 缓冲流按钮。自动模式仍按 MCI → libcdio 缓冲流 → 抓轨 WAV 回退；手动方式只使用所选引擎，失败时不切换到其他引擎并提示重试，下一次点播放重新装载所选引擎（不会误播 `audio` 中残留的上一音源）。偏好继续写入 `prefs.json` 并跨启动恢复，旧 `auto`/`wav` 行为不变，旧 `mci`/`stream` 值重新被采用。新增三语按钮/失败提示/说明文案。
- 桌面歌词：根因是 125% 等非整数显示缩放下，拖动时反复调用 Electron `setPosition` 会被 Windows 的 DIP 换算逐次取整放大（修复前 50 次小步 `moveBy` 实测 `outerWidth/innerWidth` 从 952 增到 1002）。`moveBy` 改为使用创建时固定的逻辑宽高调用 `setBounds` 只移动位置；保留指针 rAF 合并。实测修复后 50 次 `moveBy`：位置 x 292 → 392，`outerWidth/innerWidth` 仍为 952、`outerHeight/innerHeight` 仍为 200。真实鼠标/CDP 拖动：内容区与布局宽高始终保持 952×200；外框会在首次激活时由 952×200 变为 953×201（1px 系统边框），随后 8 次移动与第二次拖动均不再增长。曾试验 `thickFrame:false` 无法消掉这 1px 激活边框，已回退该无收益改动。
- 测试：`tsc -p tsconfig.main.json --noEmit` 通过；`vue-tsc --noEmit -p tsconfig.render.json` 通过；`tests/unit.mjs` **28/28** 通过（新增 CD 播放方式合法值/非法值回退单测）；`tests/release-tools.mjs` **8/8** 通过。重新执行 `vite build --mode test` 并确认包含调试钩子后，`node tests/run.mjs --offline` 最终 **36/36** 通过。加强后的桌面歌词用例断言内容区/布局宽高不变且外框不随移动累积；CD 用例断言四种按钮并实际点击 mci / stream / auto 检查 localStorage、服务端偏好与选中态。CD 硬件分支在测试运行时未检测到光盘（日志 `此机器当前无光盘，跳过抓轨`），1.3.3 未重新执行真实光驱播放；版本升级前的 1.3.2 本地补丁曾在真实光驱（PLDS DVD-ROM，最短轨《湖の街》）验证手动 MCI、手动 libcdio 缓冲流（约 19 MB 数据）、抓轨 WAV 与自动 MCI 成功，该次验证早于版本递增和手动失败重试标记，不能替代 1.3.3 的硬件回归。
- 生产构建与打包：`node build/build-main.mjs` → `vite build` → `check-prod-bundle.mjs` 通过（3 个 JS 文件，无调试钩子）；`node build/package.mjs` 成功。`resources/version.json`：version `1.3.3`、date `2026-12-30`、time `19:25`、buildId `7dc256823cf2019a`。`release/yorushika-player-1.3.3-win-x64.zip` 为 197,059,182 字节，SHA-256 `cd9aafe812a7b05e7419b6c10e21ac4b4333bf8a5f37646a5244f9831c519c65`；zip 与 `release/win-unpacked` 均为 139 个文件，逐文件数量/大小/SHA-256 全部一致，禁入路径审计（`.userdata`、Cookies、state.json、prefs.json、private.pem、.git、.log）为 0。打包后对 `release/win-unpacked` 做了隔离启动验证：显示 1.3.3，能以测试参数启动，桌面歌词 50 次 `moveBy` 与合成指针拖动 30 步的宽高均保持不变；运行时产生的 `.userdata` 与 `YorushikaPlayer-data` 已清理，清理后再次逐文件核对与 zip 一致。该包在本机自动化终端下需要 `--no-sandbox` 才能启动（测试入口参数，不是正式启动要求）。
- 签名阻塞：本机 `build/signing/private.pem` 不存在；`build/signing/public.pem` 与从官方 1.3.2 安装包取得的 `resources/update-public.pem` SHA-256 均为 `CA32D22A76AD53939EBE117163A74A577C46B8F6C57D7F43C6CF318409A9D005`，二者一致。按指南“没有签名私钥或没有授权不得新建密钥替代已有信任链”，本轮未运行 `make-signing-key.mjs`，未执行 `sign-release.mjs`、`make-update-json.mjs`、`verify-release.mjs`、`verify-update-artifact.mjs`、`release-gate.mjs`（含 `--installed`）与 `release-prepare.mjs`；因此没有 `.sha256`、`.sig`、`.release.json`、`update.json`、Linux/合并包、latest 别名或上传清单，上述门禁均未通过（未执行而非通过）。`release/win-unpacked` 与 zip 是**未签名本地构建**，在提供私钥并完成签名/门禁前不应作为正式发布资产；1.3.3 尚未部署到 `E:`。此前 E 盘被原地替换的 1.3.2 目录及其备份仍保留，未再改动 `.userdata` 或真实用户数据。


## 2026-12-30 受保护的自动发布 workflow（方案 B，本地准备，未触发远端运行）

- 需求：协作者（`558inches`）能推送代码但没有更新签名私钥；执行 `git fetch` 后确认远端 `main` 已到 `a3d57e2`（含 `d626153` Release 1.3.3 提交），但远端仍无 `v1.3.3` 标签与 Release（最新公开 Release 仍是 v1.3.2）。维护者要求让协作者以后可直接触发发布，同时不把私钥交给他。
- 新增 `.github/workflows/release.yml`：`push: tags v*` 或 `workflow_dispatch`（输入标签）触发；三个作业 `build-windows` → `build-linux` → `publish`。前两个不含任何 secret，最后一个 `publish` 使用 `environment: release`（需要仓库维护者在 GitHub 配置 Required reviewers 与 v* 标签部署规则）并只在作业内申请 `contents: write`。
- 签名密钥只放在 `release` 环境的两个 environment secret：`YORU_SIGNING_KEY_BACKUP_B64`（`yorushika-signing-key-20261230-143317.keybackup.json` 的 Base64）与 `YORU_SIGNING_KEY_PASSPHRASE`（备份口令）。`publish` 在审批通过后才解码备份、用 `backup-signing-key.mjs restore` 临时恢复 `build/signing/private.pem`，签名/校验完成后无论成功失败都在 `if: always()` 步骤删除明文与备份临时文件。构建日志不打印 secret。
- 流程：Windows 作业跑 typecheck、28 组单测、发布工具单测、生产构建、`package.mjs`、`make-notices`，上传 win zip + notices/sbom + version.json；Linux 作业复用 Windows 生成的 `resources/version.json`，构建 Linux tar.gz 并核对包内 version.json 一致；`publish` 下载两平台产物后从归档解出 `win-unpacked/linux-unpacked`，运行 `build-win-linux-bundle.py` 生成合并包，再用固定公钥签名的 `sign-release.mjs` / `make-update-json.mjs` / `release-prepare.mjs` 生成 11 个版本化资产与 4 个 latest 别名。先创建/更新 draft Release 上传 15 个资产并用 GitHub 返回的摘要核对远端名称、大小、SHA-256，全部一致后才 `gh release edit --draft=false --latest=true` 发布为 Latest；已正式发布的标签拒绝覆盖。
- 新增 `build/release-ci.mjs`：`guard` 校验 RELEASE_TAG 必须等于 `v` + package.json 版本、标签指向当前检出提交且该提交是 `origin/main` 祖先；`checksum` 生成 Linux tar/合并包的 `sha256sum` 文件；`notes` 从 CHANGELOG 提取当前版本小节；`asset-paths/asset-names` 输出 15 个资产；`verify-remote-assets` 核对 `gh release view --json assets` 与本地文件。新增 `RELEASE.md` 写清 GitHub 环境/密钥/分支与标签保护的一次性配置和发版/重试/轮换步骤；README 增加入口。
- 本地验证：`tests/release-tools.mjs` **11/11** 通过（新增标签守卫、CHANGELOG 说明提取、checksum CLI 用例）；`node --check build/release-ci.mjs` 通过；`node build/release-ci.mjs notes` 输出 1.3.3 小节、`asset-names` 输出 15 行；workflow YAML 已用 js-yaml 解析确认三个作业结构。工作流 action 固定到官方 v4 标签对应提交 SHA（checkout 11d5960a、pnpm/action-setup b906affc、setup-node 49933ea5、upload-artifact ea165f8d、download-artifact d3f86a10）。
- 尚未完成/未验证：本地 gh token 已被 GitHub 返回 401，未在 GitHub 创建 `release` 环境/环境 secret/分支与标签保护，也未提交推送 workflow 或创建 `v1.3.3` 标签；因此 GitHub Actions 上的实际构建、审批、签名与发布**尚未执行**，1.3.3 Release 仍不存在。该工作流不修改本地已有未签名产物；只有维护者按 `RELEASE.md` 完成环境配置并批准后才会生效。


## 2026-12-30 23:06 v1.3.3 经 GitHub Actions 自动发布（结果补记）

- GitHub 配置已完成：创建 `release` 环境并启用必需审核人 `yokaze-ye` 与仅允许 `v*` 标签部署策略；环境级 Secrets 写入 `YORU_SIGNING_KEY_BACKUP_B64`（`yorushika-signing-key-20261230-143317.keybackup.json` 的 Base64）与 `YORU_SIGNING_KEY_PASSPHRASE`（未落盘/未写入仓库）；为 `main` 开启分支保护（要求 PR 与 1 位维护者批准、禁止强推/删除、管理员可绕过以便维护者直接操作）；创建 tag ruleset `protect-release-tags`（`refs/tags/v*` 禁止删除与 non-fast-forward）。`gh` 经设备码重新授权 `yokaze-ye`（token scopes gist/read:org/repo/workflow，约 8 小时过期并自动刷新）。
- 推送：本地 `rekey` 提交 `bc888f7`、workflow 提交 `4c3bcb5` 已推到 `main`；558inches 的 `1eef785`、`d626153`、`a3d57e2` 仍是 `main` 的祖先（先于上述两个提交）。 annotated tag `v1.3.3`（tag 对象 `a18d3b8`）指向 `4c3bcb5` 并已推送。
- Actions 运行 [52775222139](https://github.com/yokaze-ye/yorushika-player/actions/runs/52775222139)（release workflow，tag v1.3.3）：`build-windows` 成功（typecheck、28 组单测、发布工具单测、构建、package、notices）；`build-linux` 成功（复用 Windows version.json，Linux tar 与包内 version.json 一致）；`publish` 在 `release` 环境等待审批后由维护者批准，成功恢复临时私钥、生成 Windows+Linux 合并包及其 sha256、签 Windows zip 与 update.json、通过 release-prepare 校验，draft 上传 15 个资产并由远端 digest 核对一致，随后把 draft 发布为 Latest；临时私钥步骤执行清理。
- 实际 Release：<https://github.com/yokaze-ye/yorushika-player/releases/tag/v1.3.3> 已发布为 Latest（2026-12-30T15:05:19Z），`draft=false`、15 个资产齐全。远端摘要示例：Windows zip 197,058,687 字节 `sha256:a5ecd1a35d9a5e1539c2dbcc1f4e471cbfd68cc5415e051fa0467d562c509079`；Linux tar 167,948,323 字节 `sha256:53cd8f4532bca57d7d04ca3843234f3d43b9a3c2e2792936453a018cea50ddf1`；合并包 370,335,190 字节 `sha256:7f414cd913a1e39776710a4f0162b320e2b28f84394a5dfffe22d393d3580358`；update.json `sha256:7435b6a2ffc3f03f8547e8947f4e66d2e044163350dbffc734e15d207bdf3e2f`。latest 别名与对应版本化包摘要一致。
- 已知小问题（仅影响本次 run 的显示状态，不影响发布）：`Publish verified release as Latest` 步骤中 `gh release edit --draft=false --latest=true` 与发布本身成功，但随后状态打印误用了 `gh release view --json` 不支持的 `isLatest` 字段，使该步骤 exit 1、整个 run 被标红；已在提交 `83dc482` 改为用 `gh api repos/.../releases/latest --jq .tag_name` 核对 Latest 后再打印，并已推送 `main`。`v1.3.3` 标签按不可变规则保持指向 `4c3bcb5`，未重跑或覆盖已发布资产；后续版本使用修正后的 workflow。
