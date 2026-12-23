# Electron 版回归测试

```powershell
npm run build      # 先构建 dist/main + dist/render
npm test           # 或 node tests/run.mjs
node tests/run.mjs eggs    # 只跑名字带 eggs 的用例
```

## 它会做什么

1. 在 `tests/.tmp/fixture` 造一个干净的数据目录：
   - `home/data/folder.txt` 指向 `music/`
   - 4 个 8kHz 静音 WAV（藍二乗 / カトレア / 言って。各 8 秒，春泥棒 240 秒用于 3:32 彩蛋）
   - 把真实缓存里的《藍二乗》歌词复制一份，顺带覆盖 BOM 解析
2. 用 `YORUSHIKA_HOME` 指过去启动 Electron（带 `--no-sandbox`，本机环境需要）
3. 通过 CDP 驱动界面断言，跑完自动关窗口

## 用例（12）

| 组 | 用例 |
| --- | --- |
| boot | 首页 8 张专辑 / 5 个导航 / 标题栏纸色 |
| library | 启动自动扫描，4 首全部匹配 |
| player | 点歌能出声、进度走动 |
| player | 下一首切到队列里的下一首 |
| queue | 队列面板打开并有条目 |
| lyrics | 《藍二乗》36 行、带翻译 |
| eggs | 墨迹彩蛋 + 标题栏转天空蓝 `#8FC9EF` |
| eggs | 3:32 樱花彩蛋（花瓣 20+）+ 标题栏转樱花粉 `#F3BCCF` |
| eggs | 退出唱片页标题栏回纸色 `#E7E4DC` |
| i18n | 切 English：导航 / 搜索占位翻译、写入 localStorage |
| mv | MV 弹窗打开且 bvid 正确（藍二乗 = BV1yH4y1w7HA） |
| window | 全屏 JSB 能进能出 |

## 注意

- 测试用独立 `YORUSHIKA_HOME`，不会碰你真实的 `%LOCALAPPDATA%\YorushikaPlayer\data`。
- 标题栏颜色是渐变过渡，断言都带轮询（最多 6 秒），不要改成立即取色。
- 如果 Electron 在这台机器的终端里起不来（无 `--no-sandbox` 时静默退出），先确认脚本里的启动参数还在。
