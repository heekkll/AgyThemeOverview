# One-click Windows font installer for AgyThemeOverview
# Installs free/open-source UI fonts for the current user (no admin required):
#   - Inter (rsms/inter, SIL OFL)
#   - HarmonyOS Sans SC (Huawei, free for commercial use)
#   - MiSans VF (Xiaomi, free for commercial use)
#   - LXGW WenKai Regular & Medium (lxgw/LxgwWenKai, SIL OFL)
param(
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinFontApi {
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
    public static extern int AddFontResourceW(string lpszFilename);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessageTimeoutW(
        IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam,
        uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);

    public static void NotifyFontChange() {
        UIntPtr res;
        SendMessageTimeoutW(new IntPtr(0xffff), 0x001D, UIntPtr.Zero, IntPtr.Zero, 0x0002, 2000, out res);
    }
}
"@

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem

$userFontsDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'
$regPath = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
New-Item -ItemType Directory -Path $userFontsDir -Force | Out-Null
if (-not (Test-Path $regPath)) {
  New-Item -Path $regPath -Force | Out-Null
}

$workDir = Join-Path $env:TEMP 'agy-theme-fonts-tmp'
New-Item -ItemType Directory -Path $workDir -Force | Out-Null

function Get-TrueTypeDisplayName([string]$fontPath) {
  $pfc = New-Object System.Drawing.Text.PrivateFontCollection
  try {
    $pfc.AddFontFile($fontPath)
    $family = if ($pfc.Families.Count -gt 0) { $pfc.Families[0].Name } else { [IO.Path]::GetFileNameWithoutExtension($fontPath) }
    $base = [IO.Path]::GetFileNameWithoutExtension($fontPath)
    if ($base -eq $family) { return "$family (TrueType)" }
    return "$base (TrueType)"
  } finally {
    $pfc.Dispose()
  }
}

function Install-UserFont([string]$srcFile) {
  $fileName = [IO.Path]::GetFileName($srcFile)
  $destFile = Join-Path $userFontsDir $fileName
  if ($Force -or -not (Test-Path -LiteralPath $destFile)) {
    Copy-Item -LiteralPath $srcFile -Destination $destFile -Force
  }
  $regName = Get-TrueTypeDisplayName $destFile
  Set-ItemProperty -Path $regPath -Name $regName -Value $destFile
  [void][WinFontApi]::AddFontResourceW($destFile)
  Write-Host "  [+] Installed: $fileName ($regName)"
}

function Download-File([string]$url, [string]$dest) {
  if ((-not $Force) -and (Test-Path -LiteralPath $dest) -and ((Get-Item -LiteralPath $dest).Length -gt 102400)) {
    Write-Host "  [cache] $([IO.Path]::GetFileName($dest))"
    return
  }
  Write-Host "  [download] $url"
  & curl.exe -fL --retry 3 --connect-timeout 20 -o $dest $url
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to download $url (exit $LASTEXITCODE)"
  }
}

try {
  Write-Host "=== 1/4 Inter (v4.1) ==="
  $interZip = Join-Path $workDir 'Inter-4.1.zip'
  Download-File 'https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip' $interZip
  $interDir = Join-Path $workDir 'inter'
  if (Test-Path $interDir) { Remove-Item $interDir -Recurse -Force }
  [IO.Compression.ZipFile]::ExtractToDirectory($interZip, $interDir)
  $interTargets = @('Inter-Regular.ttf', 'Inter-Medium.ttf', 'Inter-SemiBold.ttf', 'Inter-Bold.ttf', 'Inter-Italic.ttf', 'Inter-MediumItalic.ttf', 'Inter-SemiBoldItalic.ttf', 'Inter-BoldItalic.ttf')
  $interFiles = Get-ChildItem -Path $interDir -Recurse -Filter '*.ttf' | Where-Object { $interTargets -contains $_.Name }
  if (-not $interFiles) {
    $interFiles = Get-ChildItem -Path $interDir -Recurse -Filter 'InterVariable*.ttf'
  }
  foreach ($f in $interFiles) { Install-UserFont $f.FullName }

  Write-Host "=== 2/4 HarmonyOS Sans SC ==="
  $hwZip = Join-Path $workDir 'HarmonyOS_Sans.zip'
  Download-File 'https://media.githubusercontent.com/media/huawei-fonts/HarmonyOS-Sans/main/HarmonyOS%20Sans.zip' $hwZip
  $hwDir = Join-Path $workDir 'harmony'
  if (Test-Path $hwDir) { Remove-Item $hwDir -Recurse -Force }
  [IO.Compression.ZipFile]::ExtractToDirectory($hwZip, $hwDir)
  $hwFiles = Get-ChildItem -Path $hwDir -Recurse -Filter '*HarmonyOS_Sans_SC*.ttf'
  if (-not $hwFiles) {
    $hwFiles = Get-ChildItem -Path $hwDir -Recurse -Filter '*.ttf' | Where-Object { $_.Name -match 'SC' }
  }
  foreach ($f in $hwFiles) { Install-UserFont $f.FullName }

  Write-Host "=== 3/4 MiSans (Variable Font) ==="
  $miFile = Join-Path $workDir 'MiSansVF.ttf'
  Download-File 'https://raw.githubusercontent.com/dsrkafuu/misans/main/raw/Normal/MiSansVF.ttf' $miFile
  Install-UserFont $miFile

  Write-Host "=== 4/4 LXGW WenKai (Regular & Medium) ==="
  foreach ($wkName in @('LXGWWenKai-Regular.ttf', 'LXGWWenKai-Medium.ttf')) {
    $wkFile = Join-Path $workDir $wkName
    Download-File "https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/$wkName" $wkFile
    Install-UserFont $wkFile
  }

  [WinFontApi]::NotifyFontChange()
  Write-Host ""
  Write-Host "Done! Installed fonts for current user in: $userFontsDir"
  Write-Host "Registered families matching our presets:"
  $installed = (New-Object System.Drawing.Text.InstalledFontCollection).Families | Select-Object -ExpandProperty Name | Sort-Object
  $installed | Where-Object { $_ -match 'Inter|HarmonyOS|MiSans|LXGW|Noto Sans SC|PingFang|SF Pro' } | ForEach-Object { Write-Host "  - $_" }
} finally {
  if (Test-Path $workDir) {
    Remove-Item $workDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
