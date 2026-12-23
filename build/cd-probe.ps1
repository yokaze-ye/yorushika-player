# 光驱/光盘探测工具（Windows PowerShell）
#
# 用途：外置光驱到货后，先跑这个确认三点：
#   1. 系统有没有认出光驱；
#   2. 能不能读到 CD 的 TOC（几条音轨、每轨起始 LBA）；
#   3. 能不能用 CDDA 模式读出一段音频扇区（这是"真读盘"的关键）。
#
# 用法（普通权限即可，如果提示 access denied 再用管理员）：
#   powershell -ExecutionPolicy Bypass -File build\cd-probe.ps1
#   powershell -ExecutionPolicy Bypass -File build\cd-probe.ps1 -SectorCount 8
#
# 输出 JSON 到 build\cd-probe-result.json，方便把结果发回排查。

param(
  [int]$SectorCount = 4,
  [string]$DriveLetter = ""
)

$ErrorActionPreference = "Stop"
$outFile = Join-Path $PSScriptRoot "cd-probe-result.json"

$csharp = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class CdProbe
{
    public const uint GENERIC_READ = 0x80000000;
    public const uint FILE_SHARE_READ = 0x00000001;
    public const uint OPEN_EXISTING = 3;
    public const uint IOCTL_CDROM_READ_TOC = 0x00024000;
    public const uint IOCTL_CDROM_RAW_READ = 0x0002403E;
    public const uint CDDA = 2;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool DeviceIoControl(IntPtr hDevice, uint dwIoControlCode, IntPtr lpInBuffer, uint nInBufferSize, byte[] lpOutBuffer, uint nOutBufferSize, out uint lpBytesReturned, IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool DeviceIoControl(IntPtr hDevice, uint dwIoControlCode, ref RAW_READ_INFO lpInBuffer, uint nInBufferSize, byte[] lpOutBuffer, uint nOutBufferSize, out uint lpBytesReturned, IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential)]
    public struct RAW_READ_INFO
    {
        public long DiskOffset;
        public uint SectorCount;
        public uint TrackMode;
    }

    public static IntPtr OpenDrive(char letter, out int err)
    {
        string path = @"\\.\" + letter + ":";
        IntPtr h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
        err = Marshal.GetLastWin32Error();
        return h;
    }

    public static string ReadToc(IntPtr h)
    {
        byte[] buf = new byte[1024];
        uint returned;
        bool ok = DeviceIoControl(h, IOCTL_CDROM_READ_TOC, IntPtr.Zero, 0, buf, (uint)buf.Length, out returned, IntPtr.Zero);
        if (!ok) return "ERROR:DeviceIoControl TOC failed " + Marshal.GetLastWin32Error();
        // DeviceIoControl 返回的 returned 就是实际写入的 TOC 字节数（含 2 字节长度头 + 各轨 8 字节条目）
        int len = (int)Math.Min(returned, (uint)buf.Length);
        int first = buf[2];
        int last = buf[3];
        var sb = new StringBuilder();
        long leadOut = -1;
        sb.Append("{\"firstTrack\":").Append(first).Append(",\"lastTrack\":").Append(last).Append(",\"tracks\":[");
        bool firstItem = true;
        // 每项 8 字节：Control/Adr, TrackNumber, Reserved, Address(4 = 0 + M + S + F，分:秒:帧)
        for (int off = 4; off + 8 <= len; off += 8)
        {
            int track = buf[off + 2];
            long lba = ((long)buf[off + 5] * 60L + buf[off + 6]) * 75L + buf[off + 7] - 150L; // 减去 2 秒 lead-in，得到从 0 开始的 LBA
            if (track == 0xAA) { leadOut = lba; continue; } // lead-out
            if (!firstItem) sb.Append(',');
            firstItem = false;
            sb.Append("{\"track\":").Append(track).Append(",\"startLba\":").Append(lba).Append('}');
        }
        sb.Append("],\"leadOutLba\":").Append(leadOut).Append('}');
        return sb.ToString();
    }

    public static string ReadSectors(IntPtr h, long startLba, uint count)
    {
        byte[] buf = new byte[2352 * count];
        RAW_READ_INFO info = new RAW_READ_INFO();
        info.DiskOffset = startLba * 2048L; // RAW_READ 的 DiskOffset = 扇区号 × 2048（CDDA 返回 2352 字节/扇区）
        info.SectorCount = count;
        info.TrackMode = CDDA;
        uint returned;
        bool ok = DeviceIoControl(h, IOCTL_CDROM_RAW_READ, ref info, (uint)Marshal.SizeOf(typeof(RAW_READ_INFO)), buf, (uint)buf.Length, out returned, IntPtr.Zero);
        if (!ok) return "ERROR:DeviceIoControl RAW_READ failed " + Marshal.GetLastWin32Error();
        int peak = 0;
        long nonZero = 0;
        long samples = returned / 2;
        for (int i = 0; i + 1 < returned; i += 2)
        {
            short s = (short)(buf[i] | (buf[i + 1] << 8));
            int a = Math.Abs((int)s);
            if (a > peak) peak = a;
            if (s != 0) nonZero++;
        }
        double ratio = samples == 0 ? 0 : (double)nonZero / samples;
        return "{\"ok\":true,\"bytes\":" + returned + ",\"peak\":" + peak + ",\"nonSilentRatio\":" + ratio.ToString("F4") + "}";
    }
}
"@

Add-Type -TypeDefinition $csharp -ErrorAction Stop | Out-Null

function New-Result {
  param([bool]$ok, [string]$reason, $drives = @(), $detail = $null)
  [ordered]@{
    time     = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    machine  = $env:COMPUTERNAME
    ok       = $ok
    reason   = $reason
    drives   = $drives
    detail   = $detail
  } | ConvertTo-Json -Depth 6
}

$drives = @(Get-CimInstance Win32_CDROMDrive -ErrorAction SilentlyContinue |
  Select-Object Name, Drive, MediaType, MediaLoaded, Status)

if (-not $drives -or $drives.Count -eq 0) {
  $json = New-Result $false "no-drive" @()
  $json | Tee-Object -FilePath $outFile
  Write-Host "`n没有检测到光驱。插上 USB 光驱（并放好 CD）后重新运行。" -ForegroundColor Yellow
  if ($DriveLetter -eq "" ) { exit 1 }
}

# 选一个盘符：优先 MediaLoaded 的，否则参数指定
$target = $null
if ($DriveLetter -ne "") {
  $target = $drives | Where-Object { $_.Drive -eq ($DriveLetter.TrimEnd(':') + ':') } | Select-Object -First 1
} else {
  $target = $drives | Where-Object { $_.MediaLoaded } | Select-Object -First 1
  if (-not $target) { $target = $drives | Select-Object -First 1 }
}

if (-not $target) { (New-Result $false "drive-not-found" $drives) | Tee-Object -FilePath $outFile; exit 1 }

$letter = ($target.Drive -replace ':', '')[0]
Write-Host ("检测到光驱：" + $target.Name + "（" + $target.Drive + "）MediaLoaded=" + $target.MediaLoaded)

$err = 0
$h = [CdProbe]::OpenDrive($letter, [ref]$err)
if ($h -eq [IntPtr]::Zero -or $h -eq [IntPtr](-1)) {
  $json = New-Result $false ("open-failed win32=" + $err + "（可能需要管理员权限）") $drives
  $json | Tee-Object -FilePath $outFile
  exit 1
}

$detail = [ordered]@{}
try {
  $tocRaw = [CdProbe]::ReadToc($h)
  Write-Host "TOC: $tocRaw"
  $detail.tocRaw = $tocRaw

  if ($tocRaw -like "ERROR:*") {
    $json = New-Result $false $tocRaw $drives $detail
    $json | Tee-Object -FilePath $outFile
    exit 1
  }

  $toc = $tocRaw | ConvertFrom-Json
  $detail.toc = $toc
  if ($toc.tracks.Count -gt 0) {
    $first = $toc.tracks[0]
    Write-Host ("第 1 轨 startLba=" + $first.startLba + "，尝试 CDDA 读取 " + $SectorCount + " 个扇区…")
    $read = [CdProbe]::ReadSectors($h, [long]$first.startLba, [uint32]$SectorCount)
    Write-Host "RAW_READ: $read"
    $detail.rawRead = $read
    if ($read -like "ERROR:*") {
      (New-Result $false $read $drives $detail) | Tee-Object -FilePath $outFile
      exit 1
    }
  }
} finally {
  [CdProbe]::CloseHandle($h) | Out-Null
}

(New-Result $true "ok" $drives $detail) | Tee-Object -FilePath $outFile
Write-Host "`n探测完成，结果已写入 $outFile" -ForegroundColor Green
