# Changelog

## 未发布 — 代码质量清理

- 删除 10 个未使用符号，主进程（`tsc`）与渲染层（`vue-tsc`）都启用 `noUnusedLocals`；`pnpm run typecheck` 现在同时检查两层
- 外部链接白名单统一到 `common/external-url.ts`：只允许 B 站页面（www/space/search）与本仓库官方更新资产，JSB 与窗口弹窗拦截共用；B 站登录窗口也限制在 bilibili.com 域名内
- `window.__yoru` 仅在开发服务器或显式 `--mode test` 构建中挂载；生产构建由 `build/check-prod-bundle.mjs` 自动检查不含调试钩子
- 拆分大文件：B 站 HTTP/WBI 工具、服务端 HTTP 工具、歌词时间轴存储、B 站账号状态与 toast、NowPlaying 场景特效分别独立成模块
- 回归夹具改为全合成歌词，不再读取真实用户歌词缓存；单测 16 组，离线 E2E 32 项和联网 E2E 12 项可独立运行（共 44 项）
- 修复缺失的 `pnpm run dev` 启动器；新增真实 GitHub Actions CI（类型检查、单测、离线 E2E、生产构建与调试钩子检查）；更新测试说明

## 1.2.0 — 2026-12-23

首个公开维护版本，汇总 1.1.16 期间的全部加固：

- 本地 API 会话鉴权、Electron sandbox/CSP/导航与 IPC 校验、B 站 Cookie 域限制
- B 站音源仅限 UP 主 lldazell（UID 1041772184），本地投稿快照 + 后台刷新
- 纯音乐不取错歌歌词、歌词时长校验、切语言不刷新不中断播放
- 版本化 `state.json`（schemaVersion 1）、原子写入、损坏备份与状态恢复
- 偏好服务端持久化、启动阶段不访问 B 站
- 日志脱敏/轮转/诊断导出、统一失败契约与三语错误提示
- 原子导入、离线单测 10 条、发布门禁（含安装目录逐文件比对）、SBOM/许可清单、更新清单签名/验包工具
- 版本号统一由 `package.json` 驱动；bundle 脚本动态读取版本
- 新增设置页「检查更新」：读取 GitHub Release 的 `update.json`，用随包固定 Ed25519 公钥验签后比较版本/最低版本；只提示与打开下载页，不自动下载或执行
- 随包启动器改名 `启动播放器（首次使用请双击）.cmd`；打包配置纳入 buildId
- 设置「关于」底部操作区重做：导出诊断包/检查更新统一为胶囊按钮，更新状态显示为带状态点的提示条
- 启动后自动静默检查更新；有新版时在标题栏右侧下方弹出纸色通知卡片（前往下载 / 关闭），设置页手动检查共用状态
- 全局媒体键：播放/暂停、上一首、下一首、停止（窗口不在前台也生效；Linux Wayland 走 GlobalShortcutsPortal）
- 歌词精度：`timeupdate` 锚点 + `requestAnimationFrame` 帧级时间外推与自动纠偏、二分查找当前句；歌词标题忽略标点差异，在线音源用视频时长在同名候选中择优（移除“找不到同名就任取一首”的危险回退）
- 打开/重新打开歌词页（含暂停状态）立即定位当前唱句；之后只在本句将离开视区时才平滑滚动

## 1.1.16 — 2026-12-23 14:10

- `release-gate.mjs --installed <dir>`：逐文件 SHA-256 比对官方 zip 与已安装目录，发现旧资源/缺文件/内容不同即失败
- 新增 `build/verify-update-artifact.mjs`：验签更新清单并核对下载包 sha256/size
- 离线纯函数进一步抽取并测试（LRC/时长/占位/B 站候选评分），单测 10 条

## 1.1.16 — 2026-12-23 13:55

- 曲库导入改为同目录 `.part-*` 临时文件 + 原子改名；写入失败清理临时文件并返回 `import_write_failed`
- 新增 `build/update-manifest.mjs`：更新清单 Ed25519 签名/验签（覆盖 version/url/sha256/minVersion/notes），篡改检测有离线单测
- 离线单测扩充到 7 条

## 1.1.16 — 2026-12-23 13:34

- 状态持久化改为版本化 `state.json`（schemaVersion 1），原子写入、损坏文件备份为 `state.broken-*.json`，自动迁移旧 `state.txt`
- 启动时恢复上次音量、播放模式、队列；上次本地曲目恢复到暂停状态和上次进度，不自动出声
- 新增 `/api/diagnostics` 与设置页「导出诊断包」；日志写入前脱敏 Cookie/token/URL 查询串/用户目录，超过 2MB 轮转
- 手动匹配失败返回统一 `{ ok:false, code, message, retryable }`，提示显示具体原因
- 发布门禁脚本 `npm run verify:release`：检查 dist 资源引用完整、无未引用旧资源、zip 与 manifest 一致

## 更早

- 安全加固：本地 API 同源会话 Cookie、sandbox、CSP、导航与 IPC 校验、B 站 Cookie 不发给 CDN
- B 站音源仅限 UP 主 lldazell（UID 1041772184），本地投稿快照 + 后台刷新（stale-while-revalidate）
- 纯音乐不取歌词、错歌时长校验、切语言不刷新页面不中断播放
