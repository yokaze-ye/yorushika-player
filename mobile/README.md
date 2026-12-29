# Yorushika Player · Android（第一版 / 开发中）

基于 **Capacitor 8.7.2** 封装现有 Vue 3 渲染层，在 Android WebView 内运行；桌面 Electron 版不受影响。当前版本 **0.1.0**，仅为本机构建的 debug 测试包，不是正式发布。

## 第一版已实现

- 首页、专辑、单曲、MV 列表、LIVE 时间轴、搜索、播放队列/播放模式、主题与墨迹/樱花彩蛋（复用现有界面与响应式样式）
- **本地音频导入**：系统文件选择器多选音频，复制到应用私有目录（`files/music`），按文件名自动匹配曲库；支持手动匹配未识别文件
- **播放**：HTMLAudio 前台播放、进度跳转、音量、播放队列与顺序/随机/单曲循环
- **歌词**：在线抓取（网易云 Web 接口，通过 CapacitorHttp 原生请求绕过 CORS）、本地缓存、翻译、行级高亮、手动偏移、学习模式
- **唱音注音**：使用随包的 `resources/sung-readings.json`（UtaTen 整理的 88 首唱音表）；暂不含 kuromoji 词典兜底
- 中/英/日三语、设置持久化、上次曲目/进度/队列/音量恢复
- MV / LIVE：打开 B 站官方播放器 iframe 或外链浏览器（第一版未做真机验证）

## 第一版未包含 / 已知限制

- **不含 B 站在线音源/账号登录**、B 站缓存；设置页在 Android 上不显示这些入口
- **不含 CD/光驱/MCI**（Android 上导航不显示 CD）
- GitHub 更新检查在 Android 上停用（应用内提示 `android-unsupported`），更新检查按钮已隐藏
- **后台播放/锁屏媒体控制尚未接入**：目前是 WebView 内的 HTMLAudio，第一版按前台播放验证，后台与锁屏行为未在真机测试
- 暂不支持整目录扫描，只能在系统选择器中多选音频文件
- 暂未在真机/模拟器上运行；只完成了 Gradle debug 构建、APK 静态检查与无头 Edge 的移动端 Web 冒烟
- Debug 签名，不可作为正式发布包；发布前需另建 Android 发布签名（与 Ed25519 更新密钥分开保管）

## 构建

前置条件：Node.js ≥ 24、JDK 21、Android SDK Platform 36、Build-Tools 35/36、Gradle 8.14.3（或使用仓库内 `android/gradlew`）；首次构建需要网络下载 Maven 依赖。

在仓库根目录已安装桌面依赖（Vue、Vite、`@vitejs/plugin-vue`）的前提下：

```bash
cd mobile
npm ci

# 构建移动端 Web 包（复用 ../src/render 与 ../src/common）
node ../node_modules/vite/bin/vite.js build --config vite.config.mjs

# 同步 Web 资源与 Capacitor 配置到 android/
node node_modules/@capacitor/cli/bin/capacitor sync android

# 构建 debug APK
cd android
./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug
```

产物：`mobile/android/app/build/outputs/apk/debug/app-debug.apk`。

本机（Windows）构建时如用户目录不可写，可设置 `ANDROID_USER_HOME`、`GRADLE_USER_HOME`、`TEMP`/`TMP` 指向工作区可写目录（不要同时设置 `ANDROID_SDK_HOME`，AGP 会拒绝路径冲突）。

## 结构

| 文件 | 作用 |
|---|---|
| `src/main.ts` | Android 入口：先加载移动端样式与兼容桥，再加载现有 `src/render/main.ts` |
| `src/shim.ts` | 实现 `window.yoru`（`platform: 'android'`），把 `dialog.pickFiles` / `shell.openExternal` 等有限通道映射到原生插件；Web 环境下提供测试用 fallback |
| `src/mobile-api.ts` | 在 WebView 内实现桌面版 `/api/*` 的移动端子集：曲库映射、歌词/唱音、LIVE 数据、状态/偏好、歌词偏移、版本/诊断；B 站/CD 为明确的不支持响应 |
| `src/match.ts` | 与桌面相同的曲名匹配算法，去掉 `node:path` 依赖以适配 WebView |
| `src/furigana.ts` | 基于 UtaTen 唱音表（+ 少量手工读音）的假名注音 |
| `src/mobile.css` | 手机竖屏布局：顶部横向导航、单列内容、底部迷你播放条、全屏播放页适配 |
| `android/.../YoruMobilePlugin.java` | 原生插件：系统文件选择器（复制音频到应用私有目录）与受限制的外链打开（仅 https 的 bilibili.com / github.com 域名） |

## 隐私说明

- 本地优先、无遥测；不申请存储权限（系统文件选择器按次授权），`android:allowBackup="false"`
- 曲库映射、偏好、状态、歌词与注音缓存存放在 WebView `localStorage`；导入的音频复制到应用私有目录
- 歌词请求仍走**非官方**的网易云 Web 接口（仅用于取歌词与参考时长）；MV/LIVE 打开官方 B 站播放器页面，由页面自身发起请求
- B 站账号登录与 B 站在线音源第一版不接入，因此不会产生 B 站登录 Cookie 与音频请求的关联
- 唱音表 `resources/sung-readings.json` 整理自 UtaTen（<https://utaten.com/>，IBG Media）的振假名歌词，仅保存字词与读音对应关系，不包含歌词全文；本项目不主张对原始歌词或振假名的所有权，仅供个人学习使用，请遵守 UtaTen 的服务条款。设置页也显示此来源。

## 许可证

本项目自有代码以 GPL-3.0-only 发布。所有歌曲、封面、MV、LIVE 视频的版权归各自权利人所有；本项目不包含任何音视频文件。
