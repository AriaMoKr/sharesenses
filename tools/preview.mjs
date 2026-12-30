// Makes public/social.jpg, 1280 × 640, from docs/social.svg: what a link to the page shows (index.html's og:image), and
// the repository's social preview on GitHub, which is uploaded there by hand (Settings → General → Social preview).
//   node tools/preview.mjs [--out <folder>]     (npm run preview)
// It's drawn in headless Chrome, with this computer's own fonts, so the JPEG is committed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome } from 'common/tools/chrome.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const file = join(at >= 0 ? args[at + 1] : 'public', 'social.jpg');
const svg = readFileSync('docs/social.svg', 'utf8');
const chrome = await launchChrome();
try {
  const page = await chrome.newPage();
  const jpeg = await page.evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)});
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 640 });
    canvas.getContext('2d').drawImage(img, 0, 0, 1280, 640);
    return canvas.toDataURL('image/jpeg', 0.92);
  })()`);
  const bytes = Buffer.from(jpeg.slice(jpeg.indexOf(',') + 1), 'base64');
  writeFileSync(file, bytes);
  console.log(`${file}  ${(bytes.length / 1024).toFixed(0)} kB`);
} finally {
  await chrome.close();
}
