$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$bundledNode = Join-Path $root '.tools/node_modules/node/bin/node.exe'
$node = if (Test-Path -LiteralPath $bundledNode) { $bundledNode } else { (Get-Command node -CommandType Application -ErrorAction Stop).Source }
$env:INITIAL_ADMIN_EMAIL = Read-Host 'E-mail do administrador'
$secret = Read-Host 'Senha (mínimo de 12 caracteres)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $env:INITIAL_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  Push-Location (Join-Path $root 'apps/api')
  try {
    & $node (Join-Path $root 'node_modules/tsx/dist/cli.mjs') src/bootstrap-admin.ts
    if ($LASTEXITCODE -ne 0) { throw 'Criação do administrador falhou.' }
  } finally { Pop-Location }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:INITIAL_ADMIN_PASSWORD,Env:INITIAL_ADMIN_EMAIL -ErrorAction SilentlyContinue
}
