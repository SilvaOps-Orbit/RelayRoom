param([Parameter(Mandatory=$true)][string]$Plan, [switch]$NoDialog)
$ErrorActionPreference = 'Stop'
$p = Get-Content -LiteralPath $Plan -Raw -Encoding UTF8 | ConvertFrom-Json
$movedOld = $false
$installedNew = $false
$stage = $null
$backup = $null
function Write-UpdateLog([string]$Message) {
    Add-Content -LiteralPath $p.logFile -Value ((Get-Date -Format o) + ' ' + $Message)
}
try {
    $install = [System.IO.Path]::GetFullPath([string]$p.installDir).TrimEnd('\')
    $parent = [System.IO.Path]::GetDirectoryName($install)
    if (!$parent -or !(Test-Path -LiteralPath (Join-Path $install 'RelayRoom.exe'))) { throw 'Invalid installation folder.' }
    if ($p.sha256 -notmatch '^[a-f0-9]{64}$' -or $p.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid update plan.' }
    $hash = (Get-FileHash -LiteralPath $p.packageFile -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $p.sha256) { throw 'Package hash changed.' }
    $id = [guid]::NewGuid().ToString('N')
    $stage = Join-Path $parent ('.relay-stage-' + $id)
    $backup = $install + '.previous-' + $id
    New-Item -ItemType Directory -Path $stage | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead([string]$p.packageFile)
    try {
        if ($zip.Entries.Count -gt 20000) { throw 'Too many archive entries.' }
        $total = 0L
        foreach ($entry in $zip.Entries) {
            $name = $entry.FullName.Replace('/', '\')
            if ([System.IO.Path]::IsPathRooted($name) -or $name.Contains(':') -or
                ($name.Split('\') | Where-Object { $_ -eq '..' -or $_ -eq '.' })) { throw 'Unsafe archive path.' }
            $type = ($entry.ExternalAttributes -shr 16) -band 0xF000
            if ($type -eq 0xA000) { throw 'Archive links are not allowed.' }
            $target = [System.IO.Path]::GetFullPath((Join-Path $stage $name))
            if (!$target.StartsWith($stage + '\', [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Archive path escaped staging folder.' }
            if ($name.EndsWith('\')) { New-Item -ItemType Directory -Force -Path $target | Out-Null; continue }
            $total += $entry.Length
            if ($total -gt 3GB) { throw 'Expanded archive is too large.' }
            [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($target)) | Out-Null
            $source = $entry.Open()
            try {
                $dest = [System.IO.File]::Open($target, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write)
                try { $source.CopyTo($dest) } finally { $dest.Dispose() }
            } finally { $source.Dispose() }
        }
    } finally { $zip.Dispose() }
    $package = Join-Path $stage 'resources\app\package.json'
    if (!(Test-Path -LiteralPath (Join-Path $stage 'RelayRoom.exe')) -or !(Test-Path -LiteralPath $package)) { throw 'Incomplete portable package.' }
    $metadata = Get-Content -LiteralPath $package -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($metadata.version -ne $p.version -or $metadata.name -ne 'relay-room') { throw 'Package version does not match the signed manifest.' }
    Wait-Process -Id $p.parentId -Timeout 90 -ErrorAction SilentlyContinue
    if (Get-Process -Id $p.parentId -ErrorAction SilentlyContinue) { throw 'Relay Room did not close in time.' }
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        try { [System.IO.Directory]::Move($install, $backup); $movedOld = $true; break }
        catch { if ($attempt -eq 9) { throw }; Start-Sleep -Seconds 2 }
    }
    [System.IO.Directory]::Move($stage, $install); $installedNew = $true
    if ($p.relaunch) {
        $proc = Start-Process -FilePath (Join-Path $install 'RelayRoom.exe') -WorkingDirectory $install -PassThru
        Start-Sleep -Seconds 5
        if ($proc.HasExited) { throw 'The updated app exited during startup.' }
    }
    Write-UpdateLog ('Installed ' + $p.version + '. Previous version: ' + $backup)
} catch {
    $failure = $_.Exception.Message
    try {
        if ($movedOld) {
            if ($installedNew -and (Test-Path -LiteralPath $install)) {
                [System.IO.Directory]::Move($install, $install + '.failed-' + [guid]::NewGuid().ToString('N'))
            }
            if (!(Test-Path -LiteralPath $install)) { [System.IO.Directory]::Move($backup, $install) }
        }
        Write-UpdateLog ('Update failed: ' + $failure)
        if ($p.relaunch -and (Test-Path -LiteralPath (Join-Path $p.installDir 'RelayRoom.exe'))) {
            Start-Process -FilePath (Join-Path $p.installDir 'RelayRoom.exe') -WorkingDirectory $p.installDir
        }
    } catch { try { Write-UpdateLog ('Recovery failed: ' + $_.Exception.Message) } catch {} }
    if (!$NoDialog) { try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(('Update failed. See ' + $p.logFile + [Environment]::NewLine + $failure), 'Relay Room update') | Out-Null
    } catch {} }
    exit 1
}
