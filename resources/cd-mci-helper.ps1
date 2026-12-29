$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$cs = @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class CdMciNative
{
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    static extern int mciSendStringW(string cmd, StringBuilder ret, int retLen, IntPtr hwnd);

    public static string Send(string cmd, out int err)
    {
        StringBuilder sb = new StringBuilder(512);
        err = mciSendStringW(cmd, sb, sb.Capacity, IntPtr.Zero);
        return sb.ToString();
    }
}
'@
Add-Type -TypeDefinition $cs | Out-Null

$alias = "yorucd"
$opened = $false
$script:requestId = $null

function Write-JsonLine($obj) {
    if ($null -ne $script:requestId) { $obj["id"] = $script:requestId }
    $json = $obj | ConvertTo-Json -Compress -Depth 5
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $trim = $line.Trim()
    if (-not $trim) { continue }
    $raw = @($trim -split "\s+")
    $script:requestId = $null
    if ($raw.Count -gt 1 -and $raw[0] -match "^\d+$") {
        $script:requestId = [int64]$raw[0]
        $cmd = [string]$raw[1]
        if ($raw.Count -gt 2) { $p = @($raw[2..($raw.Count - 1)]) } else { $p = @() }
    } else {
        $cmd = [string]$raw[0]
        if ($raw.Count -gt 1) { $p = @($raw[1..($raw.Count - 1)]) } else { $p = @() }
    }
    $e = 0
    $r = ""
    try {
        if ($cmd -eq "open") {
            $drive = [string]$p[0]
            if ($opened) {
                $e = 0
                $r = [CdMciNative]::Send("close $alias", [ref]$e) | Out-Null
            }
            $e = 0
            $ret = [CdMciNative]::Send("open $drive type cdaudio alias $alias", [ref]$e)
            if ($e -ne 0) {
                $opened = $false
                Write-JsonLine @{ ok = $false; error = "open failed mci=$e" }
                continue
            }
            $opened = $true
            $e = 0
            $null = [CdMciNative]::Send("set $alias time format milliseconds", [ref]$e)

            $totalVal = [int64]0
            $e = 0
            $totalText = [CdMciNative]::Send("status $alias length", [ref]$e)
            if ($e -eq 0 -and $totalText.Trim()) {
                try { $totalVal = [int64]$totalText.Trim() } catch { }
            }

            $posObj = $null
            $e = 0
            $posText = [CdMciNative]::Send("status $alias position", [ref]$e)
            if ($e -eq 0 -and $posText.Trim()) {
                try { $posObj = [int64]$posText.Trim() } catch { $posObj = $null }
            }

            $lens = @()
            $e = 0
            $numText = [CdMciNative]::Send("status $alias number of tracks", [ref]$e)
            if ($e -eq 0 -and $numText.Trim()) {
                try {
                    $n = [int]$numText.Trim()
                    for ($i = 1; $i -le $n; $i++) {
                        $e = 0
                        $lenText = [CdMciNative]::Send("status $alias length track $i", [ref]$e)
                        if ($e -ne 0 -or -not $lenText.Trim()) { $lens = @(); break }
                        try { $lens += [int64]$lenText.Trim() } catch { $lens = @(); break }
                    }
                } catch { $lens = @() }
            }

            $outObj = @{ ok = $true; totalMs = $totalVal; tracks = $lens }
            if ($null -ne $posObj) { $outObj.positionMs = $posObj }
            Write-JsonLine $outObj
            continue
        }

        if ($cmd -eq "play") {
            $start = [int64]$p[0]
            $end = [int64]$p[1]
            $e = 0
            $null = [CdMciNative]::Send("play $alias from $start to $end", [ref]$e)
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "pause") {
            $e = 0
            $null = [CdMciNative]::Send("pause $alias", [ref]$e)
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "resume") {
            $e = 0
            $null = [CdMciNative]::Send("resume $alias", [ref]$e)
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "stop") {
            $e = 0
            $null = [CdMciNative]::Send("stop $alias", [ref]$e)
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "seek") {
            $to = [int64]$p[0]
            $e = 0
            $null = [CdMciNative]::Send("seek $alias to $to", [ref]$e)
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "status") {
            $e = 0
            $posText = [CdMciNative]::Send("status $alias position", [ref]$e)
            if ($e -ne 0) { Write-JsonLine @{ ok = $false; error = "status position failed mci=$e" }; continue }
            $e = 0
            $modeText = [CdMciNative]::Send("status $alias mode", [ref]$e)
            $e2 = 0
            $trackText = [CdMciNative]::Send("status $alias current track", [ref]$e2)
            Write-JsonLine @{
                ok = $true
                positionMs = [int64]$posText.Trim()
                mode = $modeText.Trim()
                currentTrack = [int]($trackText.Trim())
            }
            continue
        }

        if ($cmd -eq "close") {
            $e = 0
            $null = [CdMciNative]::Send("close $alias", [ref]$e)
            $opened = $false
            Write-JsonLine @{ ok = ($e -eq 0); err = $e }
            continue
        }

        if ($cmd -eq "quit") {
            if ($opened) {
                $e = 0
                $null = [CdMciNative]::Send("close $alias", [ref]$e)
            }
            Write-JsonLine @{ ok = $true }
            break
        }

        Write-JsonLine @{ ok = $false; error = "unknown command $cmd" }
    } catch {
        Write-JsonLine @{ ok = $false; error = $_.Exception.Message }
    }
}
