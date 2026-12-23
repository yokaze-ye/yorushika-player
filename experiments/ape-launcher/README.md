# 真 APE 实验（2026-12-20，未发布）

> **⚠ 严重事故（2026-12-20 13:14）：在真实 Windows 桌面上双击最终候选
> `Yorushika-1.1.16-win-linux-APE.exe` 后系统蓝屏重启，停止码 0x00000050
> （PAGE_FAULT_IN_NONPAGED_AREA，minidump: `C:\Windows\Minidump\122026-8515-01.dmp`）。
> 那个 353MB 单文件 APE 已从发送目录和 release 移除，实验副本改名为
> `quarantine\*.quarantined`。**不要再运行那个单文件 APE。**
> 拆分版（1.24MB 小 APE + 外部 ZIP）后来在驱动 RUNNING 下验证可用，见文末。
> 原因尚未确认；先不要再试。**

## 已成功

- 用 Cosmopolitan Libc `cosmocc` 编出 `hello-ape.exe`（674,167 字节）。
- **同一个文件、同一个 SHA-256** 在 WSL Ubuntu 里作为 Linux 程序运行，在 Windows 里
  直接作为 PE 运行，输出了 “APE hello”。SHA-256:
  `47cb83500b9770c07be70cfbd6f0f18aaee2f0981e8da86f724c06710bbb6811`

## 启动器（最新候选）

- `yoru-ape.c` 用 `cosmo.h` 的 `IsWindows()` 判断系统；把整个 352MB 的
  `Yorushika-1.1.16-win-linux-bundle.zip` 追加在 APE 后面，合成
  `Yorushika-1.1.16-win-linux-APE.exe`（353,886,366 字节，
  SHA-256 `8d7ecc18e08bba8bb3b247cc96ea96220596826646e16e1d1f2bbd7d8700f96e`）。
- **Linux / WSL：端到端通过**。先解压（unzip 对目录模式的 `filename not matched`
  警告不能用于中止流程），检查 `yorushika-player`，再 `execl("/bin/sh", ... start-yorushika.sh)`，
  WSLg 中成功出现主窗口。
- **Windows：只验证到解压**。用 `posix_spawn` 调 `C:\Windows\System32\tar.exe`
  成功解出完整 `windows/`（114 文件、404.8MB；`Yorushika.exe` 在内）。
  `posix_spawn` 启动解出的 `Yorushika.exe` 返回 0 但测试中未留下窗口/新日志，
  Windows 启动环节仍未确认。可能是测试方式（PowerShell 启动 GUI 立即返回并被任务
  回收）的问题，需要在桌面双击 APE 再确认。
- 候选放在 release 与本地发送目录；**Windows 未验证前不建议当作正式 Windows 包**。

## 最终进展：载荷拆分的规避方案成功（2026-12-20）

逐步实验（全部在 `MessageTransfer` 服务 RUNNING 时进行，没有再蓝屏）：

1. 1.24MB 纯 APE stub（无附加载荷）→ 正常打印，tar 报无 ZIP 后退出
2. 2.29MB APE + 1MB 小 ZIP → tar 成功解出 dummy，随后因缺 Electron 报错
3. 1.24MB APE + 独立的 352MB bundle ZIP → tar 成功解出完整 `windows/`；
   用户手动双击后 Electron 主窗口出现，重复关闭/打开成功
4. 带空格目录、缺少 bundle ZIP 的提示均单独验证

结论：触发 `MessageTransfer.sys` 的是那个 353MB 的单文件 APE；把载荷拆成
`Yorushika-APE-split.exe`（1.24MB）和同目录的
`Yorushika-1.1.16-win-linux-bundle.zip` 后，驱动运行中也能工作。

候选目录：本地发送目录下的 `Yorushika-1.1.16-win-linux-APE-split\`。两个文件必须放在一起。
启动器 SHA-256: `868466c6c9399d0f3a087516010149b2a06e5fdcaf84ff93fe5d65e2d054ac86`。
这是规避该特定驱动的实验方案；其他电脑上的安全软件/反作弊兼容性仍未知。

## 环境

- 工具链放在 WSL: `/root/cosmocc-dir`，来源 `https://cosmo.zip/pub/cosmocc/cosmocc.zip`
  （443,880,999 字节）。
- 在 WSL 里编译 APE 时要临时：`echo -1 > /proc/sys/fs/binfmt_misc/WSLInterop`，
  否则 cosmocc 会误判自己在 Windows 上。测完 `wsl --shutdown` 重启即可恢复该 interop；
  编译 APE 的 C 源码不受影响。
