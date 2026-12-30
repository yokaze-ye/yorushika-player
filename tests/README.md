# Electron 版回归测试

测试分为离线单测、离线端到端（36 项）和联网端到端（12 项）；完整套件共 48 项。

```powershell
pnpm install
pnpm run test:unit       # 28 组纯函数 / 安全边界单测，不启动界面
pnpm run test:release    # 8 组发布工具单测：固定公钥验签、别名校验、密钥备份/恢复
pnpm run build:test      # 构建带测试钩子的渲染层；不要用于发布
pnpm run test:offline    # 36 项，不需要外部网络，也不读取真实用户缓存
pnpm run test:online     # 12 项，需要访问 B 站 / GitHub / MV 封面 CDN
pnpm run test            # 跑 36 + 12 全部
node tests/run.mjs eggs  # 只跑名字里带 eggs 的离线用例
node tests/run.mjs --online bili  # 只跑联网用例里名字含 bili 的
```

**不要用 `build:test` 的产物打包。** `build:test` 只在显式 `--mode test` 构建中保留 `window.__yoru` 验收钩子；`pnpm run build` 会执行生产构建，并自动用 `build/check-prod-bundle.mjs` 确认产物里没有调试钩子。

## 它会做什么

1. 在 `tests/.tmp/fixture` 造一个完全合成、与真实资料无关的数据目录：
   - `home/data/folder.txt` 指向 `music/`
   - 4 个 8kHz 静音 WAV（藍二乗 / カトレア / 言って。各 8 秒，春泥棒 240 秒用于 3:32 彩蛋）
   - 固定的 36 行合成歌词与中文翻译（覆盖行数、当前句、暂停定位、读音标注）；不再从真实歌词缓存复制
   - 同名错歌、在线时长适配、纯音乐占位等专项夹具
2. 用 `YORUSHIKA_HOME` 指过去启动 Electron（测试脚本带 `--no-sandbox`，这不影响正式启动路径）
3. 用 CDP 驱动界面断言，跑完自动关闭测试进程

## 分组

| 组 | 数量 | 联网 | 覆盖 |
| --- | ---: | --- | --- |
| boot | 1 | 否 | 首页、导航、版本号、焦点轮廓 |
| library | 3 | 否 | 自动扫描、旧导入、拖入与文件选择桥 |
| player | 4 | 否 | 点歌、下一首、拖动、空格键 |
| queue | 4 | 否 | 空队列、拖入、上下文归属与排序 |
| lyrics | 9 | 否 | 36 行翻译、当前句、当前句始终居中、暂停定位、版本校验、纯音乐、假名、平假名模式下仍逐字、逐字时间轴与中文派生逐字、实时 audio 时钟、QQ QRC 及逐行对齐译文/拆分长句对齐/缓存刷新单测、桌面歌词（初始字号 42、累计点击 1/2/3 次、中文逐字、顶部控制条、真实鼠标展开/移开收起、整块面板自定义拖动且外框/内容宽高不变、开锁/闭锁图标与动效、词按钮锁标、平假名同步与同款按钮、字号/切歌/播放/顺序/音量、锁定不可调出与鼠标穿透状态、设置页无残留入口） |
| eggs | 3 | 否 | 墨迹、樱花、退出后恢复标题栏 |
| live | 1 | 否 | 本地 LIVE 时间轴与跳转 |
| cd | 1 | 否 | 光驱检测、轨道列表、自动/MCI/libcdio 缓冲流/抓轨 WAV 四个按钮及偏好切换；有盘时抓最短轨，自动模式优先 MCI，检查后端确认的暂停耗时与位置不漂移、原位恢复、快速双击、MCI 在途切本地歌、helper 中途退出自动回退缓冲流、自动下一轨、单曲循环及自动/WAV 切换 |
| bili | 10 | **是** | 在线音源、账号入口、缓存、歌词时长适配、回退 |
| i18n | 1 | 否 | 中英日切换与播放不中断 |
| prefs | 2 | 否 | 语言偏好、启动自动检查更新偏好持久化 |
| mv | 3 | 1 项是 | 弹窗与 bvid、按钮显示；封面加载需网络 |
| window | 1 | 否 | 全屏 JSB |
| security | 2 | 否 | 本地 API 会话鉴权、外链白名单拒绝 |
| media | 1 | 否 | preload 媒体键订阅与播放/暂停/切歌 |
| update | 1 | **是** | GitHub Release 签名清单检查 |
| state | 1 | 否 | 音量、模式、上次曲目与进度恢复 |

`test:online` 单独跑时也会先从首屏开始等待；两组都可以独立执行。联网失败可能是 GitHub 或 B 站限流、接口变化造成，先看日志再判定产品回归。

## Linux 包的冒烟测试

`tests/linux-smoke.mjs` 专门测试 **生产** Linux 包，不依赖 `__yoru` 调试钩子。在 Windows + WSL2（Ubuntu 24.04，WSLg）上：

```powershell
pnpm run build                                         # 生产渲染层，去掉调试钩子
pnpm exec electron-builder --config electron-builder.linux.config.js --linux dir
pnpm run test:linux                                    # 经 WSL 运行 Linux 包
```

它会从 `release/linux-unpacked` 复制一份到 WSL 临时目录，使用全合成曲库并验证：当前发布版本号、Linux 平台、6 个导航（无 CD 入口）、曲库扫描、WAV 实际播放、歌词与假名、外链白名单、关闭自动检查后不请求更新接口而手动检查仍生效。原生 Linux 桌面可用 `node tests/linux-smoke.mjs --native`（需可用的 X11/Wayland 会话）。

CI 的 `linux` 任务在 Ubuntu 上真实构建 Linux tar.gz，然后用 `xvfb-run -a node tests/linux-smoke.mjs --native` 运行同一套生产包冒烟测试；`--native` 在存在 `release/yorushika-player-<版本>-linux-x64.tar.gz` 时会优先解压实际 tar.gz 进行测试，而不是只测未压缩目录。

## 注意

- 测试使用独立的 `tests/.tmp/fixture`，不会碰真实的 `%LOCALAPPDATA%\YorushikaPlayer\data`。
- `--offline` 跳过 B 站音源、更新检查等联网用例；i18n 里两个依赖在线播放状态的断言也会跳过。
- 标题栏颜色是渐变过渡，断言都带轮询（最多 6 秒），不要改成立即取色。
- 如果 Electron 在这台机器的终端里起不来（无 `--no-sandbox` 时静默退出），先确认测试脚本里的启动参数还在。这个参数只属于测试入口，正式启动器不得添加。
