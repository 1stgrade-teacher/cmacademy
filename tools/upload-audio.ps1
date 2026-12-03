# 강의 mp3를 Cloudflare R2(cm-audio)로 올립니다.
#   - 저장소 안의 경로를 그대로 R2에 만들되, 맨 앞에 비밀 접두사를 붙입니다.
#     (예: <접두사>/구문/plus-syntax-buildup/chapter01/unit01_audio/1.mp3)
#   - 접두사는 tools\.r2-prefix 파일에 들어 있습니다. (git에 올라가지 않음. 공개 저장소이므로 절대 커밋 금지)
#   - 이미 올라간 파일은 건너뛰고, 새로 생기거나 내용이 바뀐 파일만 올립니다.
#   - 로컬 파일은 지우지 않습니다. (copy 방식)
#
# 사용법 (저장소 어디서든 실행 가능):
#   .\tools\upload-audio.ps1                          # 저장소 전체
#   .\tools\upload-audio.ps1 -Folder "구문\새강의"      # 폴더 하나만 (빠름)
#   .\tools\upload-audio.ps1 -DryRun                  # 실제 업로드 없이 무엇이 올라갈지만 확인
#
# 처음 한 번: rclone 설치 후 'r2' 원격 설정이 필요합니다. (README 또는 대화 기록 참고)

param(
  [string]$Folder = "",
  [string]$Remote = "r2:cm-audio",
  [switch]$DryRun,
  [switch]$NoVerify
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

# 비밀 접두사 읽기
$prefixFile = Join-Path $PSScriptRoot ".r2-prefix"
if (-not (Test-Path $prefixFile)) { Write-Host "tools\.r2-prefix 파일이 없습니다. (접두사 파일을 복사해 두세요)" -ForegroundColor Red; exit 1 }
$prefix = (Get-Content $prefixFile -Raw).Trim()
if ($prefix.Length -lt 16) { Write-Host "접두사가 너무 짧습니다." -ForegroundColor Red; exit 1 }

# rclone 위치 찾기
$rclone = (Get-Command rclone -ErrorAction SilentlyContinue).Source
if (-not $rclone -and (Test-Path "C:\rclone\rclone.exe")) { $rclone = "C:\rclone\rclone.exe" }
if (-not $rclone) { Write-Host "rclone을 찾을 수 없습니다. C:\rclone\rclone.exe 를 확인하세요." -ForegroundColor Red; exit 1 }

# r2 원격이 설정돼 있는지 확인
$name = ($Remote -split ":")[0] + ":"
$remotes = & $rclone listremotes
if ($remotes -notcontains $name) { Write-Host "rclone 원격 '$name' 이(가) 없습니다. rclone config 로 먼저 설정하세요." -ForegroundColor Red; exit 1 }

# 올릴 위치 / 받을 위치
$src = $root; $dst = "$Remote/$prefix"
if ($Folder) {
  $rel = $Folder.Trim('\', '/')
  $src = Join-Path $root $rel
  if (-not (Test-Path $src)) { Write-Host "폴더가 없습니다: $src" -ForegroundColor Red; exit 1 }
  $dst = "$Remote/$prefix/" + ($rel -replace '\\', '/')
}

$filters = @(
  "--filter", "- .git/**", "--filter", "- node_modules/**", "--filter", "- **/node_modules/**",
  "--filter", "+ *.mp3", "--filter", "+ *.m4a", "--filter", "+ *.wav", "--filter", "+ *.ogg", "--filter", "+ *.aac",
  "--filter", "- *"
)

Write-Host "올리기:  $src" -ForegroundColor Cyan
Write-Host "받는 곳: $Remote/(비밀 접두사)/..." -ForegroundColor Cyan

$common = @("--checksum", "--transfers", "32", "--checkers", "32", "--s3-no-check-bucket", "--stats", "30s", "--stats-one-line")
if ($DryRun) { $common += "--dry-run" }

& $rclone copy $src $dst @filters @common
if ($LASTEXITCODE -ne 0) { Write-Host "업로드 중 오류가 있었습니다. 다시 실행하면 못 올린 파일만 이어서 올립니다." -ForegroundColor Red; exit $LASTEXITCODE }

if (-not $DryRun -and -not $NoVerify) {
  Write-Host "검증 중..." -ForegroundColor Cyan
  & $rclone check $src $dst @filters --one-way --size-only
  if ($LASTEXITCODE -ne 0) { Write-Host "검증 실패: 로컬과 R2가 다른 파일이 있습니다." -ForegroundColor Red; exit $LASTEXITCODE }
}

Write-Host "완료. 사이트에서는 입장 코드 확인 후 자동으로 R2에서 재생됩니다." -ForegroundColor Green
if ($DryRun) { Write-Host "(DryRun: 실제로는 올리지 않았습니다)" -ForegroundColor Yellow }
