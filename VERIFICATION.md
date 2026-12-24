# Yorushika Player — 质量加固验证记录

当前部署：1.2.0 win-x64，构建 `ed5e9ed7482af565`（2026-12-24 20:24），随包 lldazell 投稿快照 110 条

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
| 离线测试 | `tests/unit.mjs` 10 条表驱动用例（state/redact/error/lyricTiming/matcher/UPDATE manifest/LRC/Bili ranking） |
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
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit
node --experimental-transform-types --test tests/unit.mjs
node tests/run.mjs
node build/release-gate.mjs --installed "<解压目录>\yorushika-player-1.2.0-win-x64"
```

最近一次结果（2026-12-23）：

- 类型检查通过
- 离线单测 10/10
- Electron 集成回归 40/40
- 发布门禁（含安装目录比对）通过
- MV 外链封面加载偶发受 hdslb 网络影响；非代码回归
- B 站空间接口可能 412/-352；客户端会刷新匿名凭据重试，失败继续用本地快照

## 外部前置条件（当前无法在代码内完成）

- **Authenticode 代码签名**：需要购买/申请受信任代码签名证书
- **独立公钥指纹渠道**：需要正式源码仓库/官网等发布渠道；目前自签 Ed25519 可验证归档一致性，但不是独立信任根
- **在线更新服务**：需要 HTTPS 分发服务器；当前只实现了清单签名/验签与下载包校验工具，未接下载—原子替换—失败回滚的运行时 GUI
- **公开源码仓库**：源码在本机可构建，但尚未公开托管
- **真实 CD 硬件验证**：需多台 Windows 机器 + 真实音频 CD
- **任务中心、全接口错误码**：仍是后续任务

## 更新清单格式（已实现的工具层）

清单字段：`version, url(https), sha256(64 hex), size, minVersion, notes, publishedAt, channel, signature, algorithm`。
签名覆盖除 `signature/algorithm` 外全部字段的稳定 JSON；客户端应内置/独立渠道固定公钥，验证清单后才下载；下载后再核对 `sha256` 与 `size`。公钥不能只信任清单自带的副本。
