# Installs the standalone `writr` CLI/TUI binary on Windows. No Node.js or Electron required.
#
#   irm https://github.com/<owner>/<repo>/releases/latest/download/install.ps1 | iex
#
# Environment: WRITR_VERSION (default latest), WRITR_INSTALL_DIR, WRITR_REPO,
#   WRITR_BASE_URL (https URL or a local directory containing the release files; mirrors/offline installs),
#   WRITR_NO_MODIFY_PATH=1 (do not add the install directory to your user PATH)
$ErrorActionPreference = 'Stop'

$repo = if ($env:WRITR_REPO) { $env:WRITR_REPO } else { '__WRITR_REPO__' }
$version = if ($env:WRITR_VERSION) { $env:WRITR_VERSION } else { 'latest' }
$installDir = if ($env:WRITR_INSTALL_DIR) { $env:WRITR_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\writr' }

if ($env:WRITR_BASE_URL) {
  $baseUrl = $env:WRITR_BASE_URL
} else {
  if ($repo -eq '__WRITR_REPO__' -or -not $repo) { throw 'Set WRITR_REPO=owner/repo (this copy of the script was not stamped by a release).' }
  $baseUrl = if ($version -eq 'latest') { "https://github.com/$repo/releases/latest/download" } else { "https://github.com/$repo/releases/download/$version" }
}

$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
if ($arch -ne 'x64') { throw "Only windows-x64 binaries are published (detected $arch). Install via npm instead." }
$asset = 'writr-windows-x64.exe'

function Get-ReleaseFile([string]$name, [string]$destination) {
  if ($baseUrl -match '^(https?)://') {
    Invoke-WebRequest -Uri "$baseUrl/$name" -OutFile $destination -UseBasicParsing
  } else {
    $dir = $baseUrl -replace '^file:///', ''
    Copy-Item -LiteralPath (Join-Path $dir $name) -Destination $destination
  }
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("writr-install-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host "Downloading $asset ($version)..."
  Get-ReleaseFile $asset (Join-Path $tmp $asset)
  Get-ReleaseFile 'SHA256SUMS' (Join-Path $tmp 'SHA256SUMS')

  $line = Get-Content (Join-Path $tmp 'SHA256SUMS') | Where-Object { ($_ -split '\s+', 2)[1].TrimStart('*') -eq $asset } | Select-Object -First 1
  if (-not $line) { throw "No checksum listed for $asset in SHA256SUMS" }
  $expected = ($line -split '\s+')[0].ToLowerInvariant()
  $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $asset)).Hash.ToLowerInvariant()
  if ($expected -ne $actual) { throw "Checksum mismatch for $asset (expected $expected, got $actual); refusing to install." }

  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  $dest = Join-Path $installDir 'writr.exe'
  Move-Item -Force (Join-Path $tmp $asset) $dest
  Write-Host "Installed writr to $dest"

  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($env:WRITR_NO_MODIFY_PATH -ne '1' -and ($userPath -split ';') -notcontains $installDir) {
    [Environment]::SetEnvironmentVariable('Path', "$userPath;$installDir", 'User')
    Write-Host "Added $installDir to your user PATH. Open a new terminal to use 'writr'."
  }
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
