param(
  [string]$Action = "status",
  [string]$Drive = "",
  [long]$StartLba = -1,
  [long]$EndLba = -1,
  [string]$OutFile = ""
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$cs = @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class CdTool
{
    public const uint GENERIC_READ = 0x80000000;
    public const uint FILE_SHARE_READ = 0x00000001;
    public const uint FILE_SHARE_WRITE = 0x00000002;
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

    public static IntPtr OpenDrive(string driveLetter, out int err)
    {
        string letter = (driveLetter ?? "").Trim().Substring(0, 1).ToUpperInvariant();
        string path = @"\\.\" + letter + ":";
        IntPtr h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
        err = Marshal.GetLastWin32Error();
        return h;
    }

    public static string ReadToc(IntPtr h)
    {
        byte[] buf = new byte[2048];
        uint returned;
        bool ok = DeviceIoControl(h, IOCTL_CDROM_READ_TOC, IntPtr.Zero, 0, buf, (uint)buf.Length, out returned, IntPtr.Zero);
        if (!ok) return "{\"ok\":false,\"error\":\"TOC failed win32=" + Marshal.GetLastWin32Error() + "\"}";
        int len = (int)Math.Min(returned, (uint)buf.Length);
        if (len < 4) return "{\"ok\":false,\"error\":\"TOC too short\"}";
        int first = buf[2];
        int last = buf[3];
        var sb = new StringBuilder();
        sb.Append("{\"ok\":true,\"firstTrack\":").Append(first).Append(",\"lastTrack\":").Append(last).Append(",\"tracks\":[");
        bool firstItem = true;
        long leadOut = -1;
        long firstLba = -1;
        for (int off = 4; off + 8 <= len; off += 8)
        {
            int track = buf[off + 2];
            // TOC addresses are absolute MSF with 2 seconds of lead-in; IOCTL LBA is zero-based.
            long lba = ((long)buf[off + 5] * 60L + buf[off + 6]) * 75L + buf[off + 7] - 150L;
            if (track == 0xAA) { leadOut = lba; continue; }
            if (firstLba < 0) firstLba = lba;
            if (!firstItem) sb.Append(',');
            firstItem = false;
            sb.Append("{\"track\":").Append(track).Append(",\"startLba\":").Append(lba).Append('}');
        }
        sb.Append("],\"firstLba\":").Append(firstLba).Append(",\"leadOutLba\":").Append(leadOut).Append('}');
        return sb.ToString();
    }

    public static string RipTrack(IntPtr h, long startLba, long endLba, string outFile)
    {
        long total = endLba - startLba;
        if (total <= 0) return "{\"ok\":false,\"error\":\"empty range\"}";
        if (total > 450000) return "{\"ok\":false,\"error\":\"track too long\"}";
        const int sectorBytes = 2352;
        int chunk = 16;
        byte[] inBuf = new byte[sectorBytes * chunk];
        try
        {
            using (FileStream fs = new FileStream(outFile, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
            {
                fs.Write(new byte[44], 0, 44);
                long done = 0;
                while (done < total)
                {
                    uint count = (uint)Math.Min((long)chunk, total - done);
                    RAW_READ_INFO info = new RAW_READ_INFO();
                    // Windows RAW_READ expects DiskOffset = sector number * 2048 (even for CDDA,
                    // where each returned sector is 2352 bytes). Using 2352 here makes each
                    // sequential chunk skip/overlap and produces choppy playback.
                    info.DiskOffset = (startLba + done) * 2048L;
                    info.SectorCount = count;
                    info.TrackMode = CDDA;
                    uint ret = 0;
                    bool ok = false;
                    int lastErr = 0;
                    for (int attempt = 0; attempt < 5 && !ok; attempt++)
                    {
                        ok = DeviceIoControl(h, IOCTL_CDROM_RAW_READ, ref info, (uint)Marshal.SizeOf(typeof(RAW_READ_INFO)), inBuf, (uint)(sectorBytes * count), out ret, IntPtr.Zero);
                        lastErr = Marshal.GetLastWin32Error();
                        if (!ok) Thread.Sleep(150);
                    }
                    if (!ok) return "{\"ok\":false,\"error\":\"raw read failed at lba " + (startLba + done) + " win32=" + lastErr + "\"}";
                    int len = (int)(count * sectorBytes);
                    if (ret < (uint)len) len = (int)ret;
                    // Windows CDDA raw reads on this path already return little-endian PCM;
                    // byte-swapping here would turn music into white noise.
                    fs.Write(inBuf, 0, len);
                    done += count;
                }
                long dataBytes = total * (long)sectorBytes;
                byte[] hd = new byte[44];
                PutAscii(hd, 0, "RIFF");
                PutU32(hd, 4, (uint)(36 + dataBytes));
                PutAscii(hd, 8, "WAVE");
                PutAscii(hd, 12, "fmt ");
                PutU32(hd, 16, 16);
                PutU16(hd, 20, 1);
                PutU16(hd, 22, 2);
                PutU32(hd, 24, 44100);
                PutU32(hd, 28, 44100 * 4);
                PutU16(hd, 32, 4);
                PutU16(hd, 34, 16);
                PutAscii(hd, 36, "data");
                PutU32(hd, 40, (uint)dataBytes);
                fs.Seek(0, SeekOrigin.Begin);
                fs.Write(hd, 0, 44);
            }
            return "{\"ok\":true,\"sectors\":" + total + ",\"bytes\":" + (total * (long)sectorBytes) + "}";
        }
        catch (Exception e)
        {
            return "{\"ok\":false,\"error\":\"" + e.Message.Replace("\\", "/").Replace("\"", "'") + "\"}";
        }
    }

    static void PutAscii(byte[] b, int off, string s)
    {
        for (int i = 0; i < s.Length; i++) b[off + i] = (byte)s[i];
    }
    static void PutU16(byte[] b, int off, int v)
    {
        b[off] = (byte)(v & 0xff); b[off + 1] = (byte)((v >> 8) & 0xff);
    }
    static void PutU32(byte[] b, int off, uint v)
    {
        b[off] = (byte)(v & 0xff); b[off + 1] = (byte)((v >> 8) & 0xff);
        b[off + 2] = (byte)((v >> 16) & 0xff); b[off + 3] = (byte)((v >> 24) & 0xff);
    }
}
'@
Add-Type -TypeDefinition $cs | Out-Null

if ($Action -eq "status") {
  $list = @()
  $cim = @(Get-CimInstance Win32_CDROMDrive -ErrorAction SilentlyContinue)
  foreach ($d in $cim) {
    $letter = if ($d.Drive) { [string]$d.Drive } else { "" }
    $item = [ordered]@{
      letter = $letter
      name = [string]$d.Name
      mediaLoaded = [bool]$d.MediaLoaded
      status = [string]$d.Status
    }
    $disc = $null
    if ($item.mediaLoaded -and $letter) {
      $err = 0
      $h = [CdTool]::OpenDrive($letter, [ref]$err)
      if ($h -eq [IntPtr](-1) -or $h -eq [IntPtr]::Zero) {
        $item.error = "open failed win32=" + $err
      } else {
        try {
          $raw = [CdTool]::ReadToc($h)
          $toc = $raw | ConvertFrom-Json
          if ($toc.ok) {
            $tracks = @()
            for ($i = 0; $i -lt $toc.tracks.Count; $i++) {
              $cur = $toc.tracks[$i]
              $next = if ($i + 1 -lt $toc.tracks.Count) { [long]$toc.tracks[$i + 1].startLba } else { [long]$toc.leadOutLba }
              $dur = if ($next -gt 0) { [math]::Round(($next - [long]$cur.startLba) / 75.0, 3) } else { 0 }
              $tracks += [ordered]@{ track = [int]$cur.track; startLba = [long]$cur.startLba; duration = [double]$dur }
            }
            $total = 0.0
            foreach ($t in $tracks) { $total += [double]$t.duration }
            $disc = [ordered]@{
              drive = $letter
              name = $item.name
              firstTrack = [int]$toc.firstTrack
              lastTrack = [int]$toc.lastTrack
              leadOutLba = [long]$toc.leadOutLba
              tracks = $tracks
              totalDuration = [math]::Round($total, 3)
            }
          } else {
            $item.error = [string]$toc.error
          }
        } catch {
          $item.error = $_.Exception.Message
        } finally {
          [CdTool]::CloseHandle($h) | Out-Null
        }
      }
    }
    $list += $item
    if ($disc -and -not $script:bestDisc) { $script:bestDisc = $disc }
  }
  $res = [ordered]@{ ok = $true; drives = $list; disc = $script:bestDisc }
  $res | ConvertTo-Json -Compress -Depth 8
  exit 0
}

if ($Action -eq "rip") {
  if (-not $Drive -or $StartLba -lt 0 -or $EndLba -le $StartLba -or -not $OutFile) {
    [ordered]@{ ok = $false; error = "bad arguments" } | ConvertTo-Json -Compress
    exit 1
  }
  $err = 0
  $h = [CdTool]::OpenDrive($Drive, [ref]$err)
  if ($h -eq [IntPtr](-1) -or $h -eq [IntPtr]::Zero) {
    [ordered]@{ ok = $false; error = "open failed win32=$err" } | ConvertTo-Json -Compress
    exit 1
  }
  try {
    [CdTool]::RipTrack($h, [long]$StartLba, [long]$EndLba, $OutFile)
  } finally {
    [CdTool]::CloseHandle($h) | Out-Null
  }
  exit 0
}

[ordered]@{ ok = $false; error = "unknown action" } | ConvertTo-Json -Compress
exit 1
