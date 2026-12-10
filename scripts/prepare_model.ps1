# 把本机 HuggingFace 缓存里的 BGE 中文 embedding 模型复制到仓库 models/ 下，供 Dockerfile 烤进镜像。
# 用法（仓库根目录）：powershell -ExecutionPolicy Bypass -File scripts\prepare_model.ps1
$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $repo "models\bge-small-zh-v1.5"
$hub  = Join-Path $env:USERPROFILE ".cache\huggingface\hub\models--BAAI--bge-small-zh-v1.5\snapshots"

if (-not (Test-Path $hub)) {
  Write-Error "找不到本机模型缓存：$hub。先在有网的机器上跑一次 backend.rag.init_kb 让 sentence-transformers 下载模型，或手动 huggingface-cli download BAAI/bge-small-zh-v1.5。"
}
$snap = Get-ChildItem $hub -Directory | Select-Object -First 1
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Get-ChildItem $snap.FullName -File | Where-Object { $_.Name -ne "README.md" } | Copy-Item -Destination $dest -Force
$size = [math]::Round(((Get-ChildItem $dest -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "已复制到 $dest（$size MB）"