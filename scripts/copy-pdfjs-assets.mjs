import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcBase = path.join(root, 'node_modules', 'pdfjs-dist');
const destBase = path.join(root, 'public', 'pdfjs');

const assetDirs = ['cmaps', 'standard_fonts'];

for (const dir of assetDirs) {
  const srcDir = path.join(srcBase, dir);
  const destDir = path.join(destBase, dir);
  if (!fs.existsSync(srcDir)) {
    throw new Error(`[copy-pdfjs-assets] missing source directory: ${srcDir}`);
  }
  fs.mkdirSync(destDir, { recursive: true });
  fs.cpSync(srcDir, destDir, { recursive: true, force: true });
  const count = fs.readdirSync(destDir).length;
  console.log(`[copy-pdfjs-assets] copied ${count} files -> public/pdfjs/${dir}/`);
}
