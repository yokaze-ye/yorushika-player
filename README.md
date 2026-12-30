<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/render/public/logo-full-white.png">
  <img src="src/render/public/logo-full-black.png" alt="Yorushika Player" width="280">
</picture>

# Yorushika Player（夜鹿播放器）

**把夏天写进夜色里，再唱一首不结束的歌。**

本地优先的ヨルシカ桌面播放器 · Windows / Linux · Electron · NestJS · Vue 3

[![最新版本](https://img.shields.io/github/v/release/Yokaze-ye/yorushika-player?style=for-the-badge&label=%E6%9C%80%E6%96%B0%E7%89%88&color=1f6feb&logo=github)](https://github.com/Yokaze-ye/yorushika-player/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/Yokaze-ye/yorushika-player/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Yokaze-ye/yorushika-player/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-GPL--3.0--only-blue?style=for-the-badge)](LICENSE)
[![platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-555555?style=for-the-badge&logo=windows&logoColor=white)](#下载)
[![built with](https://img.shields.io/badge/built%20with-Electron%20%7C%20Vue%203%20%7C%20NestJS-ea7a20?style=for-the-badge&logo=electron&logoColor=white)](#开发)

<br>

[![下载 Windows 最新版](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-Windows%20x64%20%E6%9C%80%E6%96%B0%E7%89%88-2ea44f?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/Yokaze-ye/yorushika-player/releases/latest/download/yorushika-player-windows-x64.zip)
[![下载 Linux 最新版](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-Linux%20x64%20%E6%9C%80%E6%96%B0%E7%89%88-e67e22?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/Yokaze-ye/yorushika-player/releases/latest/download/yorushika-player-linux-x64.tar.gz)

[全部版本与校验文件](https://github.com/Yokaze-ye/yorushika-player/releases) · [更新日志](CHANGELOG.md)

官方网站：<https://yokaze-ye.github.io/yorushika-player/> · <https://chimerical-kangaroo-809c1c.netlify.app/#manifesto>

</div>

> 作者：**时雨丸子** · 许可证：GPL-3.0-only（见 [LICENSE](LICENSE)、[NOTICE.md](NOTICE.md)） · 版本：以最新 Release 和程序「设置 → 关于」为准。
> 粉丝作品，不包含任何受版权保护的音频/视频文件。

嗨喽，大家好，这里是b站的时雨丸子desuο(=•ω＜=)ρ⌒☆,也是驱动了自己的3G网络 来github上来上传了。这个播放器主打简洁大方，最开始的构想是源于感觉“电脑上用播放器简直是多此一举啊！！”的时候，又想听yorushika的歌，多带一个耳机也太离谱了，所以随手用ai写了一个（ai时代真是太好力），感觉这个黑白色还挺好看，然后开始疯狂蹬自行车，把这个拿出来了，算是闲暇时光的消遣吧，1.2.1版本我觉得应该是功能都差不多了，对我来说。还有这个CD读取加歌词，目前还没有在我用的光驱以外测试过，所以谨慎使用，所以如果有问题的希望b站私信我哦捏该~如果以后还有更新，会在b站上发动态的ψ(｀∇´)ψ

## 下载

| 平台 | 一键下载 | 说明 |
| --- | --- | --- |
| **Windows x64** | [下载最新版 ZIP](https://github.com/Yokaze-ye/yorushika-player/releases/latest/download/yorushika-player-windows-x64.zip) | Windows 10/11 便携版，解压即用 |
| **Linux x64（实验）** | [下载最新版 tar.gz](https://github.com/Yokaze-ye/yorushika-player/releases/latest/download/yorushika-player-linux-x64.tar.gz) | 已在 WSL2 Ubuntu 24.04 + WSLg 通过生产包冒烟测试；其他发行版依赖与注意事项见包内 `README-linux.txt` |
| **全部版本** | [GitHub Releases](https://github.com/Yokaze-ye/yorushika-player/releases) | 版本化压缩包、Windows+Linux 合并包、SBOM、SHA-256 与 Ed25519 清单 |

顶部下载按钮使用 GitHub 的 `releases/latest/download/<固定文件名>`，文件名不带版本号；发布页里对应的 latest 别名与版本化文件字节一致。Windows 可执行文件尚未做 Authenticode 签名，首次运行可能提示“未知发布者”；完整性与签名验证方法见下文。

> **首次运行被 Windows 提示“未知发布者”怎么办？** 可执行文件尚未做 Authenticode 签名，SmartScreen 可能提示“Windows 已保护你的电脑”。点「更多信息」→「仍要运行」即可；建议双击包内的 `启动播放器（首次使用请双击）.cmd`（首次会自动清除下载标记）。请只从本仓库 Releases 下载，并按下文「官方发布包校验」核对哈希或签名，不要运行来源不明的副本。

> **Android 版（开发中）**：源码与构建说明见 [mobile/README.md](mobile/README.md)。第一版（0.1.0）只覆盖本地曲库导入/前台播放/歌词/唱音学习等核心功能的调试包，暂不含 B 站在线音源、账号登录与 CD，尚未发布正式安装包。

## 画面

<p align="center">
  <a href="docs/screenshots/nowplaying.png"><img src="docs/screenshots/nowplaying.png" width="100%" alt="播放页与动态歌词"></a>
</p>

<p align="center">
  <a href="docs/screenshots/furigana.png"><img src="docs/screenshots/furigana.png" width="49%" alt="平假名学习模式"></a>
  <a href="docs/screenshots/home-hero.png"><img src="docs/screenshots/home-hero.png" width="49%" alt="主页"></a>
</p>

## 功能

- 本地曲库：选择文件夹/拖入文件自动匹配曲目，重复文件自动去重
- 播放：顺序/循环/随机、手动队列、拖拽排序、淡入淡出切歌
- 歌词：在线抓取 + 本地缓存、逐句/逐字（逐词）高亮、当前播放句始终保持在歌词区中央、中文翻译逐字高亮、学习模式（汉字平假名、唱音修正）；逐字时钟直接跟随 `audio.currentTime`，不等待 `timeupdate` 回写，桌面歌词也用发送瞬间的实时播放位置；中文的逐字时间只从同一句日语已验证的 `words` 派生（同一时间来源，不按语序强行对应）；逐字时间轴并行尝试网易云 YRC、AMLL TTML、QQ 音乐 QRC、酷狗 KRC，按真实词级覆盖率选最优，缺失或不完整时原句与中文一起回退逐句显示，不估算、不补造时间。QQ 提供与 QRC 分行对齐的逐行译文时直接保留原始分行和各自中文；没有对齐译文时才按网易云整句合并/回退；学习模式在平假名 ruby 下继续逐字填色
- 桌面歌词：唱片页底部「词」按钮累计点击——第 1 次打开、第 2 次锁定、第 3 次关闭，没有快速连点超时；未锁定时平时透明，只显示逐字歌词、中文翻译和下一句，鼠标移入展开参考图风格的深色玻璃顶部控制条（歌名、上一首/播放暂停/下一首、平假名标注、锁定、关闭）和字号/播放顺序/音量细调行，保留原版的衬线字体与逐字渐变。新用户的字号初始值为 **42**，可在 22–52 之间调节并记住自己的选择。顶部控制条未锁定时显示开锁图标，锁定前有开锁→闭锁动效；锁定后唱片页「词」按钮右下角出现锁形徽标，鼠标穿透且控制条无法调出，只保留固定歌词模块；鼠标离开或窗口失焦会收起面板。唱片页开启学习模式时桌面歌词同步显示平假名 ruby（仍保留逐字填色），桌面端也可用同款麦克风音符图标按钮切换。按全局快捷键（优先 `Ctrl+Alt+L`，被占用时自动换备选）解锁，也可以从主播放页「词」按钮关闭后重新打开来清除锁定；设置页不再放桌面歌词开关或锁定按钮，所有入口都在主播放页「词」按钮和桌面控制条上
- LIVE：5 场演唱会、逐段时间码，点击直接空降到 B 站整场视频对应时间
- MV：内嵌 B 站播放器，可在浏览器打开
- 彩蛋：藍二乗墨迹、春泥棒樱花；标题栏随主题与彩蛋无缝变色
- **B 站音源（可选）**：本机没有的歌，可用 B 站视频的音轨来听（有损；默认关闭，可在设置里开启并登录 B 站）
- **CD / 光驱**：检测音频 CD、按轨道时长识别专辑（自动填曲名与歌词）；Windows 版的「自动（推荐）」优先用 MCI 直接播放，MCI 不可用时自动改用 libcdio 缓冲流，仍不可用再回退抓轨 WAV；也可以手动选择只用 MCI、只用 libcdio 缓冲流或只用抓轨 WAV（手动方式失败时不会自动切换）。MCI 暂停时立刻记录当前位置并停转，恢复时从该位置继续，避免硬件 pause 的延迟和暂停点偏移。播放页使用普通银白 CD 光盘造型，并可一键打开 WAV 文件夹（需要 Windows 光驱）
- 隐私：无遥测；联网仅用于歌词、LIVE/MV、本地服务、更新检查（GitHub Release，失败静默，可在设置里关闭启动自动检查），以及开启 B 站音源后的音轨获取
- 全局媒体键：播放/暂停、上一首、下一首、停止（不抢占系统音量键；停止会暂停并回到开头）

## 开发

```bash
pnpm install
pnpm run dev                  # 构建主进程，启动 Vite 热更新和 Electron 开发窗口
pnpm run typecheck            # 主进程 + 渲染层严格类型检查
pnpm run test:unit            # 28 组单测
pnpm run test:release         # 发布校验、latest 别名与密钥备份工具单测
pnpm run build:test           # E2E 专用的测试构建（保留验收钩子）
pnpm run test:offline         # 36 项不依赖外网的界面回归
pnpm run test:online          # 12 项 B 站 / 更新检查联网回归
pnpm run test:linux           # WSL2/Linux 上的 1.3.3 生产包冒烟测试
pnpm run build                # 生产构建，自动确认调试钩子已移除
pnpm run pack:zip             # 打包 Windows x64 压缩包
pnpm run verify:release       # 发布门禁：固定公钥验签、update.json 与包哈希
pnpm run release:prepare      # 校验 11 个版本化资产，生成 4 个 latest 别名与 15 个资产上传清单
pnpm run key:backup           # 加密备份签名私钥（口令隐藏输入，备份写到仓库外）
pnpm run key:rekey <备份文件>  # 更换备份口令（输入旧口令，再输入两次新口令；私钥与公钥不变）
```

测试细节与分组见 [`tests/README.md`](tests/README.md)。CI 配置在 `.github/workflows/ci.yml`，push 到 main 或 PR 会跑类型检查、单测、离线 E2E 和生产构建检查。正式 Release 由受保护的 `.github/workflows/release.yml` 自动构建、签名并发布，一次性的环境/密钥/分支保护配置和发版步骤见 [`RELEASE.md`](RELEASE.md)。

## B 站音源与账号

- 设置 → 关于 → 打开「使用 B 站作为音源」后，本机没有的歌会自动用 B 站视频的音轨播放
  （只取声音、不显示画面；音质为有损，界面会提示）。
- 在线音源仅取 UP 主 `lldazell`（UID 1041772184）的投稿；随包附带投稿快照，播放时后台再用 WBI 签名刷新列表。不再提供手动换源界面。
- 旁边的箭头可打开应用内 B 站登录窗口；登录态保存在本机，LIVE/MV 内嵌页与音源共用同一个账号。
- 启动阶段不会请求 B 站账号或匿名指纹接口；只有打开设置查看账号、主动使用在线音源或播放 LIVE/MV 内嵌内容时才会访问 B 站。默认在启动约 1.5 秒后静默向 GitHub 检查更新（只读签名清单、不下载安装包，可在设置 → 关于关闭自动检查），失败不会影响软件使用。
- 在线音源缓存在 `%LOCALAPPDATA%\YorushikaPlayer\data\bili-audio`，可在设置里查看占用并清空。
- 界面语言、B 站音源开关/模式、CD 播放方式、桌面歌词字号等偏好保存在 `%LOCALAPPDATA%\YorushikaPlayer\data\prefs.json`，重启后仍生效。
- 音量、播放模式、队列、上次曲目与进度保存在版本化的 `data/state.json`，启动时会恢复（上次曲目不自动播放）。
- 本地文件永远优先；音频版权归原作者/UP 所有，仅供个人试听，请支持正版。

## 官方发布包校验（防篡改 / 防冒名）

官方每次发布都会提供压缩包、对应的 `.sha256` 哈希文件，以及 Windows 包的 `.release.json`（内含 Ed25519 签名清单）和 `.zip.sig`。校验分两层，普通用户做到第一层即可。

### 普通用户：核对 SHA-256（推荐）

1. 在 [Releases](https://github.com/Yokaze-ye/yorushika-player/releases) 下载压缩包和对应的 `.sha256` 文件：版本化包如 `yorushika-player-1.3.3-win-x64.zip` 对应 `yorushika-player-1.3.3-win-x64.zip.sha256`；latest 别名 `yorushika-player-windows-x64.zip` 对应 `yorushika-player-windows-x64.zip.sha256`（Linux 同理）。
2. 用 7-Zip 右键压缩包 → **CRC SHA** → **SHA-256**，复制算出的 64 位十六进制值。
3. 与 `.sha256` 文件里的值逐字符对比（忽略大小写，不用比后面的文件名）。

- 两个值一致：文件下载完整、内容与发布时相同；
- 不一致：**不是官方版本或已损坏，请勿运行**，请重新下载后再核对；
- 7-Zip 只校验哈希，**不验证签名**；想确认“这确实是作者签发的包”请看下一层；
- 没有 7-Zip 时，也可用 Windows 自带的 `certutil -hashfile <压缩包路径> SHA256`。

### 进阶：验证 Ed25519 签名

需要安装 Node.js，并克隆本仓库以使用固定公钥和校验脚本（**不要信任清单自带的 `publicKey`**）。目前 Ed25519 发布清单针对 Windows zip；Linux tar.gz 与合并包提供 SHA-256 校验。

| 文件 | 内容 |
| --- | --- |
| `yorushika-player-<版本>-win-x64.zip` | 程序本体 |
| `yorushika-player-<版本>-win-x64.zip.sha256` | 压缩包 SHA-256 |
| `yorushika-player-<版本>-win-x64.release.json` + `.zip.sig` | 哈希清单与 Ed25519 签名 |

```powershell
git clone https://github.com/Yokaze-ye/yorushika-player.git
cd yorushika-player
# 把下载的 zip 和对应的 .release.json 放到仓库根目录后执行
node build/verify-release.mjs .\yorushika-player-1.3.3-win-x64.zip .\yorushika-player-1.3.3-win-x64.release.json --public-key .\resources\update-public.pem
```

- 脚本会用仓库内固定的 `resources/update-public.pem`（公钥指纹 `7dcc21b598c53946fdc766ea98f8a9ba1d05d3b406607b0bcd0e19932059b481`）核对大小、SHA-256 和 Ed25519 签名；通过时输出 `✅` 和「结论：这是作者（时雨丸子）签名的官方发布包。」；
- 哈希或签名对不上 = **不是官方版本，请勿运行**；
- 必须使用仓库内固定的公钥文件；如果清单能自己替换公钥，就说明它来自不可信渠道。`verify-release.mjs` 在清单内公钥与固定公钥不一致时会直接失败。


## 目录

```
src/main/        NestJS 主进程（窗口、本地 HTTP 服务、曲库、歌词、注音、版本）
src/preload/     preload 桥（白名单通道）
src/render/      Vue 3 渲染层（页面、播放器、歌词、LIVE）
src/common/      主进程/渲染层共享类型
resources/      曲库数据、LIVE 时间码、唱音表、kuromoji 词典
build/          构建、打包、签名、校验、CD 探测脚本
tests/          CDP 驱动的自动化测试
```

## 第三方数据来源

- 唱音表 `resources/sung-readings.json`（用于平假名学习模式的唱音修正）整理自 UtaTen（<https://utaten.com/>，运营方 IBG Media）的振假名歌词，仅保存字词与读音的对应关系，不包含歌词全文。本项目不主张对原始歌词或振假名的所有权，仅供个人学习使用；相关权利归 UtaTen 及其权利人所有，使用时应遵守 UtaTen 的服务条款。
- 逐字歌词时间轴来自社区维护的 AMLL TTML DB（<https://github.com/amll-dev/amll-ttml-db>，按网易云曲目 ID 匹配，逐字时间轴部分为 CC0 社区贡献）、QQ 音乐的 QRC 公开曲库响应以及酷狗音乐的 KRC 公开歌词数据（按歌名/歌手/时长匹配，公开请求不携带账号或 Cookie）；网易云 YRC 可用时也会采用。多来源并行后按真实词级覆盖率选最优。QRC 解密模块改编自 [JPOP Corpus Tool](https://github.com/Yisoragoto/jpop-corpus-tool) 的 `rust/crates/jp-lyric-format/src/crypt.rs`（Copyright (C) 2026 Yisoragoto and JPOP Corpus contributors，GPL-3.0-or-later）；JPOP 的实现注明其 QRC 解密独立编写并参考了 [LDDC](https://github.com/chenmozhijin/LDDC)（GPL-3.0-only）。本项目按 GPL-3.0-only 分发，署名、版权与上游许可见 [NOTICE.md](NOTICE.md)。歌词文本与时间轴版权归原作者/权利人所有；没有完整逐字数据的歌曲或句子自动回退到逐行歌词，中文也沿用相同的回退规则。

## 许可证与第三方组件

本项目自有代码以 **GPL-3.0-only** 发布，完整许可文本见 [LICENSE](LICENSE)，项目版权、改编来源和第三方组件说明见 [NOTICE.md](NOTICE.md)；第三方组件保留各自原许可。对应版本源码在本仓库的版本标签中提供，GitHub Release 也提供自动生成的源码归档。

Windows 版 CD 自动模式在 MCI 不可用时使用的缓冲流回退（以及抓轨读取）依赖 `resources/yoru-cd-stream.exe`。该 helper 是独立 GPL 程序，自身源码为 GPL-3.0-or-later，由 GNU libcdio 2.4.0（GPL-3.0-or-later，包含 Windows raw audio IOCTL 修改）和 GNU libiconv 1.19.1（LGPL-2.1-or-later）构建。GNU libcdio 与 libiconv 的对应源码、补丁、MSYS2 构建配方和许可文本随包放在 `resources/cd-stream/`。Linux 包不启用 CD 功能。

## 免责声明

本项目为个人学习/粉丝作品，与 n-buna、suis、Universal Music 及 B 站无关。
所有歌曲、封面、MV、LIVE 视频的版权归各自权利人所有；本项目不提供、不打包任何音视频内容。
