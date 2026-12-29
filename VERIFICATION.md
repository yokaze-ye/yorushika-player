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
- 新增 `build/backup-signing-key.mjs`（`pnpm run key:backup|key:verify|key:restore`）：scrypt + AES-256-GCM 加密备份私钥、只在内存中解密做恢复演练、必要时恢复私钥文件；口令隐藏输入或经环境变量提供，不落盘、不打印私钥。真实私钥的备份由维护者在交互终端运行。
- `build/make-notices.mjs` 生成内容新增 UtaTen 数据来源声明；随包 `build/README*.txt` 与仓库 `README.md` 同步两层校验步骤、SmartScreen 首次运行提示与 UtaTen 来源说明。注意：改动 `build/README*.txt` 会改变下次打包的 buildId；已发布的 1.2.1 资产未重新打包或重签。
- CI 新增 Ubuntu 任务：在 `ubuntu-latest` 生产构建 Linux tar.gz，并通过 `xvfb-run -a node tests/linux-smoke.mjs --native` 对实际 tar.gz 解压产物跑冒烟测试；`electron-builder.linux.config.js` 支持用 `YORU_ELECTRON_LINUX_DIST` 指向 CI 的 Electron 运行时。
- 本地已验证：发布工具单测 8/8、原有单测 17/17、主进程 `tsc` 与渲染层 `vue-tsc` 通过、增强后的发布门禁在本地 1.2.1 产物上通过、`release:prepare` 与 `--check` 通过。推送后 GitHub Actions 的 `linux` 任务通过（真实 tar.gz + 原生生产包冒烟）；Windows 任务首次 `test:offline` 曾因首次播放进度断言的界面刷新竞态失败，已改为等待界面进度更新后再断言并重跑通过。

## 2026-12-29 桌面版：逐字歌词 + 桌面歌词（未发布）

- 逐字歌词：`src/common/lyrics.ts` 新增 Enhanced LRC `<mm:ss.xx>`、网易云 YRC、AMLL/Apple TTML 三种解析；桌面主进程歌词抓取按同一网易云曲目 ID 优先尝试 yrc 与 AMLL TTML DB 社区逐字时间轴，缺失时自动回退普通逐行 LRC；旧逐行缓存会尝试升级一次并保留回退。翻译优先用网易云逐行翻译按时间合并，TTML 自带翻译优先保留。
- 主播放页：`NowPlaying.vue` 当前句有逐字数据时按词/字渐变填色，学习模式仍使用 ruby 行级显示；无逐字数据回退原逐行高亮。歌词状态/时间轴/注音会话抽到 `src/render/lib/lyrics-state.ts`，播放页未打开时也能为桌面歌词提供歌词。
- 桌面歌词：新增主进程 `DesktopLyricsService`（置顶无边框透明窗口、转发歌词/进度、锁定后 `setIgnoreMouseEvents(true, { forward: true })` 鼠标穿透、全局快捷键 `Ctrl+Alt+L` 切换锁定/解锁、主窗口关闭时销毁）；新增 `desktop-lyrics.html` / `desktop-lyrics.ts` / `desktop-lyrics.css` 独立页面（纸色简洁主题、当前句逐字填色、翻译、下一句、悬停锁/隐藏按钮）；设置页新增「桌面歌词」显示/锁定开关（仅 Electron 桌面显示）；JSB 白名单新增 `desktopLyrics.*` 通道并限制歌词窗口只能调用自身需要的通道。
- 验证：主进程 `tsc`、渲染层 `vue-tsc` 通过；单测 18/18（新增 Enhanced LRC/YRC/TTML 解析测试）；生产 Vite 多页面构建（index + desktop-lyrics）与生产包调试钩子检查通过；`build/build-main.mjs` 主进程打包通过。用无头 Edge 对桌面歌词页面做冒烟：逐字 span 渐变填色、翻译/下一句显示、锁定按钮调用与锁定态隐藏控件均通过。
- 未做/限制：当前环境无法启动 Electron 图形窗口，桌面歌词窗口在真实 Electron 中的拖动/置顶/鼠标穿透与全局快捷键未做人工运行验证；AMLL 逐字覆盖取决于社区数据库，没有逐字数据的歌曲仍按行高亮；AMLL 为第三方社区数据源（公开请求只带曲目 ID，不带 Cookie/账号）。
