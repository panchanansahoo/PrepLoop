# Git History Secret Scrubbing Utility for PrepLoop (PowerShell)
# Usage: $env:TARGET_SECRET = "<leaked-secret>"; .\scripts\scrub-git-history.ps1

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "🔒 PREPLOOP GIT HISTORY SECRET SCRUBBER (PowerShell)" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

if ([string]::IsNullOrWhiteSpace($env:TARGET_SECRET)) {
    Write-Error "Set TARGET_SECRET environment variable to the secret string to scrub before running."
    exit 1
}

$replacement = if ([string]::IsNullOrWhiteSpace($env:SECRET_REPLACEMENT)) { "REDACTED_WEBHOOK_SECRET" } else { $env:SECRET_REPLACEMENT }
$replaceFile = Join-Path $PSScriptRoot "replace-patterns.txt"
"$($env:TARGET_SECRET)==>$replacement" | Out-File -FilePath $replaceFile -Encoding ascii

if (Get-Command git-filter-repo -ErrorAction SilentlyContinue) {
    Write-Host "Running git-filter-repo..." -ForegroundColor Green
    git filter-repo --replace-text $replaceFile --force
} else {
    Write-Host "git-filter-repo not found. Run: pip install git-filter-repo" -ForegroundColor Yellow
    Write-Host "Or execute native git filter-branch with `$env:TARGET_SECRET set:" -ForegroundColor Yellow
    Write-Host 'git filter-branch --force --tree-filter "if (Test-Path scripts/test-webhook.js) { (Get-Content scripts/test-webhook.js) -replace [regex]::Escape($env:TARGET_SECRET), ''process.env.RAZORPAY_WEBHOOK_SECRET'' | Set-Content scripts/test-webhook.js }" --tag-name-filter cat -- --all'
}

if (Test-Path $replaceFile) {
    Remove-Item $replaceFile -Force
}

Write-Host "`nPost-scrub required steps:" -ForegroundColor Red
Write-Host "1. git push origin --force --all"
Write-Host "2. git push origin --force --tags"
Write-Host "3. In Razorpay Dashboard -> Settings -> Webhooks -> Rotate secret immediately."
