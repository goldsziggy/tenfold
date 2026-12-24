import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import archiver from 'archiver';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codeRoot = path.resolve(__dirname, '..');
const webDir = path.join(codeRoot, 'dist', 'web');
const outZip = path.join(codeRoot, 'dist', 'tenfold.zip');

const MAX_COLD_BOOT_BYTES = 3 * 1024 * 1024; // 3.0 MB

const FORBIDDEN_PATTERNS = [
  { name: 'Google Fonts CDN', regex: /fonts\.googleapis\.com|fonts\.gstatic\.com/i },
  { name: 'unpkg CDN', regex: /unpkg\.com/i },
  { name: 'jsDelivr CDN', regex: /jsdelivr\.net/i },
  { name: 'cdnjs CDN', regex: /cdnjs\.cloudflare\.com/i },
  { name: 'External <script src="http...">', regex: /<script[^>]+src\s*=\s*["']https?:\/\//i },
  { name: 'External <link href="http...">', regex: /<link[^>]+href\s*=\s*["']https?:\/\//i },
  { name: 'External CSS @import', regex: /@import\s+(?:url\s*\(\s*)?["']?https?:\/\//i },
];

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(3)} MB`;
}

function fail(message) {
  console.error(`[package-zip] AUDIT FAILED: ${message}`);
  process.exit(1);
}

async function main() {
  if (!fs.existsSync(webDir)) {
    fail(`Build directory does not exist: ${webDir}. Run "pnpm run build" first.`);
  }

  // 1. Verify required top-level files exist & parse cleanly
  const indexPath = path.join(webDir, 'index.html');
  const manifestPath = path.join(webDir, 'manifest.json');
  const manualPath = path.join(webDir, 'manual.json');

  for (const reqFile of [indexPath, manifestPath, manualPath]) {
    if (!fs.existsSync(reqFile)) {
      fail(`Missing required build artifact: ${path.relative(codeRoot, reqFile)}`);
    }
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    fail(`manifest.json failed to parse: ${err.message}`);
  }
  if (!manifest?.id || !manifest?.entry) {
    fail('manifest.json missing required "id" or "entry" field.');
  }

  let manual;
  try {
    manual = JSON.parse(fs.readFileSync(manualPath, 'utf8'));
  } catch (err) {
    fail(`manual.json failed to parse: ${err.message}`);
  }
  if (!manual?.title || !Array.isArray(manual?.sections)) {
    fail('manual.json missing required "title" or "sections" array.');
  }

  // 2. Verify index.html uses relative ./ paths (zero root-relative / paths)
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  const rootRelativeRefs = [...indexHtml.matchAll(/\b(?:src|href)\s*=\s*["'](\/[^"']*)["']/gi)];
  if (rootRelativeRefs.length > 0) {
    fail(
      `index.html contains root-relative asset path(s): ${rootRelativeRefs
        .map((m) => m[1])
        .join(', ')}`
    );
  }
  const relativeRefs = [...indexHtml.matchAll(/\b(?:src|href)\s*=\s*["'](\.\/[^"']+)["']/gi)];
  if (relativeRefs.length === 0) {
    fail('index.html has no relative "./" module/style references.');
  }

  // 3. Scan all files in dist/web/
  const allFiles = walkFiles(webDir);
  let totalUncompressedBytes = 0;
  let coldBootBytes = 0;
  let cssFileCount = 0;
  let jsFileCount = 0;

  for (const filePath of allFiles) {
    const stat = fs.statSync(filePath);
    totalUncompressedBytes += stat.size;
    const ext = path.extname(filePath).toLowerCase();
    const rel = path.relative(webDir, filePath).replace(/\\/g, '/');

    if (ext === '.html' || ext === '.css' || ext === '.js' || ext === '.mjs') {
      coldBootBytes += stat.size;
      if (ext === '.css') cssFileCount += 1;
      if (ext === '.js' || ext === '.mjs') jsFileCount += 1;

      const text = fs.readFileSync(filePath, 'utf8');

      // Zero forbidden external/CDN URLs
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(text)) {
          fail(`Forbidden external reference (${rule.name}) found in ${rel}`);
        }
      }

      // Zero backdrop-filter in built CSS files
      if (ext === '.css' && /backdrop-filter/i.test(text)) {
        fail(`Forbidden CSS "backdrop-filter" found in ${rel}`);
      }
    }
  }

  // 4. Cold-boot JS+CSS+HTML payload budget (< 3.0 MB)
  if (coldBootBytes >= MAX_COLD_BOOT_BYTES) {
    fail(
      `Cold-boot payload (${formatMB(coldBootBytes)}) exceeds 3.000 MB limit (${MAX_COLD_BOOT_BYTES} bytes).`
    );
  }

  // 5. Pack Code/dist/web/ into Code/dist/tenfold.zip via archiver
  if (fs.existsSync(outZip)) {
    fs.unlinkSync(outZip);
  }

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outZip);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);

    archive.pipe(output);
    archive.directory(webDir, false);
    void archive.finalize();
  });

  const zipBytes = fs.statSync(outZip).size;

  console.log('============================================================');
  console.log('TENFOLD STANDALONE SIDELOAD ZIP AUDIT — PASS');
  console.log('============================================================');
  console.log(`Manifest ID       : ${manifest.id} v${manifest.version}`);
  console.log(`Manual Sections   : ${manual.sections.length}`);
  console.log(`Relative HTML Refs: ${relativeRefs.length} (0 root-relative paths)`);
  console.log(`Files Packed      : ${allFiles.length} (${jsFileCount} JS, ${cssFileCount} CSS)`);
  console.log(`External/CDN Refs : 0`);
  console.log(`CSS backdrop-blur : 0`);
  console.log(`Cold-Boot JS+CSS+HTML : ${formatKB(coldBootBytes)} (${formatMB(coldBootBytes)} < 3.000 MB)`);
  console.log(`Total Uncompressed    : ${formatKB(totalUncompressedBytes)} (${formatMB(totalUncompressedBytes)})`);
  console.log(`Packaged Zip Size     : ${formatKB(zipBytes)} (${formatMB(zipBytes)})`);
  console.log(`Output Archive        : ${outZip}`);
  console.log('============================================================');
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
