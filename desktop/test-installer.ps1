# The one-click installer changes the current user's shortcuts and registry.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Run only on a disposable GitHub-hosted Windows runner'
}

$setup = Join-Path $PSScriptRoot 'dist/out/Etude-windows-setup.exe'
$install = Join-Path $env:RUNNER_TEMP 'Etude QA 日本'
$exe = Join-Path $install 'Etude.exe'
$uninstall = Join-Path $install 'Uninstall Etude.exe'
$menu = Join-Path ([Environment]::GetFolderPath('Programs', 'Create')) 'Etude.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory', 'Create')) 'Etude.lnk'
# WScript.Shell replaces characters outside the active code page with question marks.
$shell = New-Object -ComObject Shell.Application

function Get-EtudeRegistration {
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
    if (!(Test-Path -LiteralPath $key)) { return }
    Get-ItemProperty "$key\*" |
        Where-Object { $_.DisplayName -match '^Etude( |$)' }
}
function Invoke-EtudeSetup($file, $options) {
    $process = Start-Process -FilePath $file -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$file exited with $($process.ExitCode)" }
}
function Test-EtudeInstallation {
    if (!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath $uninstall) -or
        (Get-EtudeRegistration).UninstallString -notlike "*$uninstall*") {
        throw 'Missing installation or incorrect uninstall registration'
    }
    foreach ($link in $menu, $desktop) {
        if (!(Test-Path -LiteralPath $link)) { throw "Missing shortcut: $link" }
        $folder = $shell.Namespace((Split-Path -Parent $link))
        $target = $folder.ParseName((Split-Path -Leaf $link)).GetLink.Path
        if ($target -ne $exe) { throw "Incorrect shortcut: $link -> $target" }
    }
    Write-Host 'Verified executable, uninstall registration and both shortcuts'
}

if ((Get-EtudeRegistration) -or (Test-Path -LiteralPath $install, $menu, $desktop) -contains $true) {
    throw 'Expected a clean runner'
}
# NSIS requires /D last, without quotes even for paths with spaces.
Invoke-EtudeSetup $setup "/S /D=$install"
Test-EtudeInstallation
$env:ETUDE_HOME = Join-Path $env:RUNNER_TEMP 'Etude test data'
$env:ETUDE_TELEMETRY = '0'
$database = Join-Path $env:ETUDE_HOME 'etude.db'
Start-Process -FilePath $menu
for ($i = 0; $i -lt 120; $i++) {
    $window = Get-Process -Name Etude -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 }
    if ($window -and (Test-Path -LiteralPath $database)) { break }
    Start-Sleep -Milliseconds 250
}
if (!$window) { throw 'No Etude window after Start menu launch' }
if (!(Test-Path -LiteralPath $database)) { throw 'Start menu launch did not open the test collection' }
if (!$window.CloseMainWindow() -or !$window.WaitForExit(15000)) { throw 'Normal quit failed' }
Write-Host 'Launched and closed Etude from the Start menu shortcut'

# Exercise the updater's silent replacement path with the same build.
$before = (Get-FileHash -LiteralPath $database).Hash
Invoke-EtudeSetup $setup '/S --updated'
Test-EtudeInstallation
if ((Get-FileHash -LiteralPath $database).Hash -ne $before) { throw 'Update changed the collection' }
$env:DESKTOP_APP = $exe
node test/e2e/desktop-package.ts
if ($LASTEXITCODE -ne 0) { throw 'Installed app check failed' }

Invoke-EtudeSetup $uninstall '/currentuser /S'
if ((Get-EtudeRegistration) -or (Test-Path -LiteralPath $exe, $uninstall, $menu, $desktop) -contains $true) {
    throw 'Uninstall left files, shortcuts or registration behind'
}
if ((Get-FileHash -LiteralPath $database).Hash -ne $before) { throw 'Uninstall changed the collection' }
Write-Host 'Verified uninstall and collection preservation'
