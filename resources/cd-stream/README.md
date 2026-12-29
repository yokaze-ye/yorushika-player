# yoru-cd-stream

Yorushika Player 的 CD-DA 读取组件。它读取光驱上的音频 CD，并把 44.1 kHz / 16 bit / 立体声 PCM
写到标准输出（每个扇区 2352 字节，Windows 上为小端）。播放器主进程按范围消费这些 PCM，自己缓存并
通过本地 HTTP 以 WAV 形式交给渲染层的 `<audio>`。

## 文件

- `../yoru-cd-stream.exe` — 本目录源码构建出的可执行文件。
- `../libiconv-2.dll` — GNU libiconv 1.19.1（LGPL-2.1-or-later）运行库。
- `LICENSE-libcdio-GPL-3.0.txt` — libcdio 的 GPL-3.0-or-later 许可。
- `LICENSE-libiconv-LGPL-2.1.txt`、`LICENSE-libiconv-GPL-3.0.txt` — libiconv 的许可。
- `source/` — 对应源码与构建脚本。

## 使用的开源库

### GNU libcdio 2.4.0

- 来源：<https://github.com/libcdio/libcdio-C/releases/download/2.4.0/libcdio-2.4.0.tar.gz>
- 许可：GPL-3.0-or-later（见 `LICENSE-libcdio-GPL-3.0.txt`）
- 完整上游源码：`source/libcdio-2.4.0.tar.gz`
- Yorushika 的修改：`source/libcdio-2.4.0-yoru.patch`

补丁内容：

1. `lib/driver/MSWindows/win32.c`：Windows 的 `read_audio_sectors` 先尝试
   `read_audio_sectors_win32ioctl`（`IOCTL_CDROM_RAW_READ`），失败后再回退到 MMC `READ CD`。
   这套 USB 光驱的 MMC 音频读取不可用，但 raw IOCTL 可用。
2. `lib/driver/MSWindows/win32_ioctl.c`：恢复并修正被上游关闭的 raw IOCTL 实现——
   CDDA 的 `RAW_READ_INFO.DiskOffset` 按 `LSN × 2048` 计算（不是 ×2352），失败重试 5 次；
   并修正 `CreateFile` 失败时返回 `INVALID_HANDLE_VALUE` 却被当成有效句柄的问题。
3. 构建时在 configure 生成的 `config.h` 中启用 `HAVE_WINDOWS_H`（UCRT64 下探测遗漏，
   否则 `image/bincue.c` 等文件缺少 `MAX_PATH` 等 Windows 定义）。

构建脚本见 `source/build-libcdio.sh` 与 `source/build.sh`，在 MSYS2 UCRT64（gcc 16、pkgconf）中执行。
需要安装：`mingw-w64-ucrt-x86_64-gcc`、`pkgconf`、`libcdio`、`libiconv`、`make`、`patch`。
脚本用环境变量 `YORU_CD_BUILD_ROOT` 指定临时构建工作区（默认当前目录）：先在该工作区把
`source/libcdio-2.4.0.tar.gz` 解压到 `tools/libcdio-release/libcdio-2.4.0`，再依次运行
`build-libcdio.sh` 和 `build.sh`；脚本会把修改后的 libcdio 安装到 `tools/libcdio-patched`，
并把 `yoru-cd-stream.exe` 输出到脚本所在目录（即本组件的发布目录）。

### GNU libiconv 1.19.1

- 来源：<https://www.gnu.org/software/libiconv/>
- 许可：LGPL-2.1-or-later（库；`LICENSE-libiconv-LGPL-2.1.txt`）。
- 打包的是 MSYS2 UCRT64 的 `mingw-w64-ucrt-x86_64-libiconv` 运行库 `libiconv-2.dll`，
  放在 exe 同目录，由 Windows 加载器查找；可替换为兼容的 libiconv-2.dll。

## helper 自身

`source/cd-stream-helper.c` 以 GPL-3.0-or-later 发布。命令行：

```text
yoru-cd-stream --drive F: --toc
yoru-cd-stream --drive F: --start-lsn 150922 --sectors 21668 --chunk 16
```

`--chunk` 上限为 16（这块 USB 光驱一次接受超过 16 扇区会返回 Windows 错误 998）。
