/**
 * One-shot Phase 6 static image optimizer (not a runtime dependency).
 * Usage: npx -y -p sharp node scripts/optimize-phase6-images.mjs
 *
 * - Writes sibling .webp next to originals
 * - Recompresses oversized originals in place (same URL/path)
 * - Skips SVG and already-small files
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(__dirname, '../public');

const TARGETS = [
  // Homepage project / impact visuals (actively referenced)
  'Assets/public_assets/images/homepage/biogas.png',
  'Assets/public_assets/images/homepage/ddugky.png',
  'Assets/public_assets/images/homepage/enterprenuership.png',
  'Assets/public_assets/images/homepage/harit-umang.png',
  'Assets/public_assets/images/homepage/Faculty.jpeg',
  'Assets/public_assets/images/homepage/fftl_lab.jpg',
  'Assets/public_assets/images/homepage/industry_align.jpeg',
  'Assets/public_assets/images/homepage/iot.jpg',
  'Assets/public_assets/images/homepage/iot_lab.jpeg',
  'Assets/public_assets/images/homepage/Lean_Management.jpeg',
  'Assets/public_assets/images/homepage/MSME_Digital.jpeg',
  'Assets/public_assets/images/homepage/MSME_Workforce.jpeg',
  'Assets/public_assets/images/homepage/sic.jpeg',
  'Assets/public_assets/images/homepage/sic-main.jpg',
  'Assets/public_assets/images/homepage/Smart_Manufacturing.jpeg',
  'Assets/public_assets/images/homepage/VR-Based_Road_Safety.jpeg',
  'Assets/public_assets/images/homepage/walkathon.jpg',
  'Assets/public_assets/images/homepage/esdm.jpg',
  'Assets/public_assets/images/homepage/ericsson.png',
  // Card / listing fallbacks & icons
  'Assets/public_assets/images/newjoblisting/course_img.jpg',
  'Assets/public_assets/images/verified.png',
  'Assets/public_assets/images/newjoblisting/qualification.png',
  'Assets/public_assets/images/newjoblisting/onsite.png',
  // Brand (LCP-adjacent)
  'Assets/images/logo/focalyt_new_logo.png',
];

const MAX_EDGE = 1280;
const JPEG_QUALITY = 78;
const WEBP_QUALITY = 74;
const MIN_BYTES_TO_REWRITE = 80 * 1024;

async function main() {
  const sharp = (await import('sharp')).default;
  const results = [];

  for (const rel of TARGETS) {
    const abs = path.join(publicRoot, rel);
    if (!fs.existsSync(abs)) {
      results.push({ rel, status: 'missing' });
      continue;
    }

    const before = fs.statSync(abs).size;
    const ext = path.extname(abs).toLowerCase();
    const webpAbs = abs.replace(/\.(png|jpe?g|gif)$/i, '.webp');
    const base = sharp(abs).rotate();
    const meta = await base.metadata();

    const resize =
      meta.width && meta.width > MAX_EDGE
        ? { width: MAX_EDGE, withoutEnlargement: true }
        : undefined;

    // Always emit/update sibling WebP for <picture>
    let pipeline = sharp(abs).rotate();
    if (resize) pipeline = pipeline.resize(resize);
    const webpBuf = await pipeline.webp({ quality: WEBP_QUALITY, effort: 4 }).toBuffer();
    fs.writeFileSync(webpAbs, webpBuf);

    let after = before;
    if (before >= MIN_BYTES_TO_REWRITE || (meta.width && meta.width > MAX_EDGE)) {
      let out = sharp(abs).rotate();
      if (resize) out = out.resize(resize);

      if (ext === '.png') {
        // Prefer smaller PNG; if still huge, keep WebP for modern browsers
        const pngBuf = await out.png({ compressionLevel: 9, quality: 80, palette: true }).toBuffer();
        // Only overwrite if meaningfully smaller and not broken
        if (pngBuf.length < before * 0.92) {
          fs.writeFileSync(abs, pngBuf);
          after = pngBuf.length;
        } else {
          // Photo-like PNG: rewrite as high-quality JPEG is not an option (URL). Keep original + webp.
          after = before;
        }
      } else if (ext === '.jpg' || ext === '.jpeg') {
        const jpgBuf = await out.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
        if (jpgBuf.length < before) {
          fs.writeFileSync(abs, jpgBuf);
          after = jpgBuf.length;
        }
      }
    }

    results.push({
      rel,
      status: 'ok',
      before,
      after,
      webp: fs.statSync(webpAbs).size,
      width: meta.width,
      height: meta.height,
    });
  }

  const webpPaths = results
    .filter((r) => r.status === 'ok' && r.webp)
    .map((r) => `/${r.rel.replace(/\\/g, '/')}`.replace(/\.(png|jpe?g|gif)$/i, '.webp'));

  const manifestDir = path.resolve(__dirname, '../src/assets');
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.writeFileSync(
    path.join(manifestDir, 'webp-manifest.json'),
    `${JSON.stringify(webpPaths, null, 2)}\n`
  );

  const summary = {
    files: results.length,
    beforeBytes: results.reduce((s, r) => s + (r.before || 0), 0),
    afterOriginalBytes: results.reduce((s, r) => s + (r.after || 0), 0),
    webpBytes: results.reduce((s, r) => s + (r.webp || 0), 0),
    webpManifestCount: webpPaths.length,
    results,
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
