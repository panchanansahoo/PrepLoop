#!/usr/bin/env bash
# ==============================================================================
# Git History Secret Scrubbing Utility for PrepLoop
# Usage: TARGET_SECRET="<leaked-secret>" ./scripts/scrub-git-history.sh
# ==============================================================================

set -euo pipefail

: "${TARGET_SECRET:?Set TARGET_SECRET environment variable to the secret string to scrub}"
SECRET_REPLACEMENT="${SECRET_REPLACEMENT:-REDACTED_WEBHOOK_SECRET}"

echo "================================================================="
echo "🔒 PREPLOOP GIT HISTORY SECRET SCRUBBER"
echo "================================================================="

# Create temporary replacement mapping file
TEMP_REPLACE_FILE=$(mktemp)
printf '%s==>%s\n' "$TARGET_SECRET" "$SECRET_REPLACEMENT" > "$TEMP_REPLACE_FILE"

echo "Scrubbing provided TARGET_SECRET across all branches and tags..."

if command -v git-filter-repo >/dev/null 2>&1; then
    echo "Using git-filter-repo (recommended)..."
    git filter-repo --replace-text "$TEMP_REPLACE_FILE" --force
elif command -v bfg >/dev/null 2>&1; then
    echo "Using BFG Repo-Cleaner..."
    BFG_FILE=$(mktemp)
    printf '%s\n' "$TARGET_SECRET" > "$BFG_FILE"
    bfg --replace-text "$BFG_FILE"
    rm -f "$BFG_FILE"
    git reflog expire --expire=now --all && git gc --prune=now --aggressive
else
    echo "Falling back to native git filter-branch..."
    export TARGET_SECRET
    git filter-branch --force --tree-filter '
        if [ -f scripts/test-webhook.js ]; then
            node -e "const fs=require(\"fs\");const p=\"scripts/test-webhook.js\";fs.writeFileSync(p,fs.readFileSync(p,\"utf8\").split(process.env.TARGET_SECRET).join(\"process.env.RAZORPAY_WEBHOOK_SECRET\"));" 2>/dev/null || true
        fi
    ' --tag-name-filter cat -- --all
fi

rm -f "$TEMP_REPLACE_FILE"

echo "Scrub complete."
echo "CRITICAL POST-SCRUB ACTIONS REQUIRED:"
echo "1. Run: git push origin --force --all"
echo "2. Run: git push origin --force --tags"
echo "3. Rotate RAZORPAY_WEBHOOK_SECRET in Razorpay Merchant Dashboard immediately."
