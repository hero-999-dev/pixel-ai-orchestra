# Builds Orchestra.exe (launcher with icon) into the repository root.
# Requires only Windows (uses the .NET Framework 4 csc.exe shipped with the OS) and Python+Pillow for the logo.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { $csc = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" }
if (-not (Test-Path $csc)) { throw 'csc.exe not found (.NET Framework 4 is required)' }

if (-not (Test-Path "$root\assets\orchestra.ico")) {
  python "$PSScriptRoot\make-logo.py"
}

& $csc /nologo /target:winexe /optimize+ /platform:anycpu `
  /out:"$root\Orchestra.exe" `
  /win32icon:"$root\assets\orchestra.ico" `
  /reference:System.dll /reference:System.Windows.Forms.dll `
  "$PSScriptRoot\Orchestra.cs"

Write-Host "built $root\Orchestra.exe"
