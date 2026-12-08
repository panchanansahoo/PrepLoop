const fs = require('fs');
const path = require('path');

// Patterns to remove (common mojibake fragments seen in repo)
const patterns = [
  /ÃƒÆ’Ã†â€™Ãƒâ€[^\n]*/g,
  /Ãƒâ€[^\n]*/g,
  /Ã¢â‚¬[^\n]*/g,
  /ÃƒÆ’[^\n]*/g,
];

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.expo',
  '.vite',
  '.deployment-backups',
]);

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (EXCLUDED_DIRS.has(e.name)) continue;
      walk(p);
    } else if (/\.(js|jsx|ts|tsx|css|md)$/.test(e.name)) {
      try {
        let content = fs.readFileSync(p, 'utf8');
        let orig = content;
        for (const re of patterns) content = content.replace(re, '');
        if (content !== orig) {
          fs.writeFileSync(p, content, 'utf8');
          console.log('Cleaned:', p);
        }
      } catch (err) {
        console.error('Failed:', p, err.message);
      }
    }
  }
}

const root = path.resolve(__dirname, '..');
console.log('Scanning from', root);
walk(root);
console.log('Done');
