import { readdir, readFile, stat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { gzipSync } from 'node:zlib';

const assetsDir = join(process.cwd(), 'dist', 'assets');
const DEFAULT_MAX_BYTES = Number(process.env.MAX_FRONTEND_ASSET_BYTES || 550_000);
const DEFAULT_MAX_GZIP_BYTES = Number(process.env.MAX_FRONTEND_ASSET_GZIP_BYTES || 180_000);

// Specific chunk budgets in bytes (uncompressed)
const CHUNK_BUDGETS = {
  'vendor-editor': 1_400_000,
  'vendor-three-core': 760_000,
  'vendor-prettier': 650_000,
  'vendor-monaco': 800_000,
  'vendor-supabase': 350_000,
  'vendor-icons': 250_000,
  'data-': 350_000,
  index: 240_000,
  default: DEFAULT_MAX_BYTES,
};

// Specific chunk budgets in bytes (gzip) — prevents silent bloat on real wire transfer
const CHUNK_GZIP_BUDGETS = {
  'vendor-editor': 350_000,
  'vendor-three-core': 220_000,
  'vendor-prettier': 200_000,
  'vendor-monaco': 250_000,
  'vendor-supabase': 90_000,
  'vendor-icons': 50_000,
  'data-': 100_000,
  index: 85_000,
  default: DEFAULT_MAX_GZIP_BYTES,
};

function getBudgetForFile(fileName, table = CHUNK_BUDGETS) {
  for (const [prefix, budget] of Object.entries(table)) {
    if (prefix !== 'default' && fileName.includes(prefix)) {
      return budget;
    }
  }
  return table.default;
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(path)));
    else files.push(path);
  }
  return files;
}

try {
  const files = await collectFiles(assetsDir);
  const oversized = [];
  let checkedCount = 0;

  for (const file of files) {
    // Only check JS/CSS bundles
    if (!file.endsWith('.js') && !file.endsWith('.css')) continue;
    checkedCount++;

    const fileStat = await stat(file);
    const size = fileStat.size;
    const raw = await readFile(file);
    const gzipSize = gzipSync(raw).length;
    const name = basename(file);
    const budget = getBudgetForFile(name, CHUNK_BUDGETS);
    const gzipBudget = getBudgetForFile(name, CHUNK_GZIP_BUDGETS);

    if (size > budget || gzipSize > gzipBudget) {
      oversized.push({ file: name, size, budget, gzipSize, gzipBudget });
    }
  }

  if (oversized.length > 0) {
    console.error('🚨 Bundle budget check failed:');
    for (const item of oversized) {
      console.error(
        `  ❌ ${item.file}: ${(item.size / 1024).toFixed(1)} kB raw (limit ${(item.budget / 1024).toFixed(1)} kB), ${(item.gzipSize / 1024).toFixed(1)} kB gzip (limit ${(item.gzipBudget / 1024).toFixed(1)} kB)`
      );
    }
    process.exit(1);
  }

  console.log(`✅ Bundle budget check passed for ${checkedCount} JS/CSS assets (${files.length} total) — raw & gzip verified.`);
} catch (err) {
  console.error(`Failed to verify bundle budget: ${err.message}`);
  process.exit(1);
}
