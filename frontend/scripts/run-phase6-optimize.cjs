/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');

let sharp;
try {
  sharp = require('D:/Portal/_sharp_tmp/node_modules/sharp');
} catch (err) {
  console.error('sharp not found at D:/Portal/_sharp_tmp. Install there first.');
  console.error(err.message);
  process.exit(1);
}

const publicRoot = path.resolve(__dirname, '../public');
const manifestPath = path.resolve(__dirname, '../src/assets/webp-manifest.json');

const TARGETS = [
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
  'Assets/public_assets/images/newjoblisting/course_img.jpg',
  'Assets/public_assets/images/verified.png',
  'Assets/public_assets/images/newjoblisting/qualification.png',
  'Assets/public_assets/images/newjoblisting/onsite.png',
  'Assets/images/logo/focalyt_new_logo.png',
];

const MAX_EDGE = 1280;
const JPEG_QUALITY = 78;
const WEBP_QUALITY = 74;
const MIN_BYTES_TO_REWRITE = 80 * 1024;

function writeAtomic(targetPath, buffer) {
  const tmp = `${targetPath}.tmp-opt`;
  fs.writeFileSync(tmp, buffer);
  try {
    fs.renameSync(tmp, targetPath);
  } catch {
    fs.copyFileSync(tmp, targetPath);
    fs.unlinkSync(tmp);
  }
}

async function run() {
  const results = [];

  for (const rel of TARGETS) {
    const abs = path.join(publicRoot, rel);
    if (!fs.existsSync(abs)) {
      results.push({ rel, status: 'missing' });
      continue;
    }

    try {
      const before = fs.statSync(abs).size;
      const ext = path.extname(abs).toLowerCase();
      const webpAbs = abs.replace(/\.(png|jpe?g|gif)$/i, '.webp');
      const inputBuf = fs.readFileSync(abs);
      const meta = await sharp(inputBuf).rotate().metadata();
      const resize =
        meta.width && meta.width > MAX_EDGE
          ? { width: MAX_EDGE, withoutEnlargement: true }
          : undefined;

      let pipeline = sharp(inputBuf).rotate();
      if (resize) pipeline = pipeline.resize(resize);
      const webpBuf = await pipeline.webp({ quality: WEBP_QUALITY, effort: 4 }).toBuffer();
      writeAtomic(webpAbs, webpBuf);

      let after = before;
      if (before >= MIN_BYTES_TO_REWRITE || (meta.width && meta.width > MAX_EDGE)) {
        let out = sharp(inputBuf).rotate();
        if (resize) out = out.resize(resize);

        if (ext === '.png') {
          const pngBuf = await out.png({ compressionLevel: 9, quality: 80, palette: true }).toBuffer();
          if (pngBuf.length < before * 0.92) {
            writeAtomic(abs, pngBuf);
            after = pngBuf.length;
          }
        } else if (ext === '.jpg' || ext === '.jpeg') {
          const jpgBuf = await out.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
          if (jpgBuf.length < before) {
            writeAtomic(abs, jpgBuf);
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
    } catch (err) {
      results.push({ rel, status: 'error', error: err.message });
    }
  }

  const webpPaths = results
    .filter((r) => r.status === 'ok' && r.webp)
    .map((r) => `/${r.rel.replace(/\\/g, '/')}`.replace(/\.(png|jpe?g|gif)$/i, '.webp'));

  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify(webpPaths, null, 2)}\n`);

  console.log(
    JSON.stringify(
      {
        files: results.length,
        beforeBytes: results.reduce((s, r) => s + (r.before || 0), 0),
        afterOriginalBytes: results.reduce((s, r) => s + (r.after || 0), 0),
        webpBytes: results.reduce((s, r) => s + (r.webp || 0), 0),
        webpManifestCount: webpPaths.length,
        results,
      },
      null,
      2
    )
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
