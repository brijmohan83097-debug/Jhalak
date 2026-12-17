const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const assetsDir = path.join(publicDir, 'assets');
const sourceLogoPath = path.join(assetsDir, 'aistudio', '1789529945278_1c51dda0.png');

if (!fs.existsSync(assetsDir)) {
  fs.mkdirSync(assetsDir, { recursive: true });
}

/**
 * Extracts the crisp royal-blue squircle badge from the 1024x1024 uploaded logo
 * and applies clean rounded squircle corners for transparent-corner app icons.
 */
async function buildBrandAssets() {
  if (!fs.existsSync(sourceLogoPath)) {
    console.warn('Source logo not found at:', sourceLogoPath);
    return;
  }

  console.log('Generating Jhalak brand & PWA icons from:', sourceLogoPath);

  // Extract central squircle badge (x:141..883, y:141..883 in 1024x1024 canvas)
  const squircleBuffer = await sharp(sourceLogoPath)
    .extract({ left: 141, top: 141, width: 742, height: 742 })
    .resize(512, 512, { fit: 'cover' })
    .ensureAlpha()
    .toBuffer();

  // Apply clean squircle alpha mask (rx=108 for 512x512) so corners are cleanly rounded
  const squircleMaskSvg = Buffer.from(
    `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="512" height="512" rx="108" ry="108" fill="#ffffff"/>
    </svg>`
  );

  const logo512Buffer = await sharp(squircleBuffer)
    .composite([{ input: squircleMaskSvg, blend: 'dest-in' }])
    .png({ quality: 100, compressionLevel: 9 })
    .toBuffer();

  // 1. Master logo.png & asset copies (512x512)
  await sharp(logo512Buffer).toFile(path.join(publicDir, 'logo.png'));
  fs.copyFileSync(path.join(publicDir, 'logo.png'), path.join(assetsDir, 'logo.png'));
  fs.copyFileSync(path.join(publicDir, 'logo.png'), path.join(assetsDir, 'jhalak-tiranga-logo.png'));
  console.log('✓ Created public/logo.png & public/assets/ copies');

  // 2. PWA "any" icons (512x512 & 192x192)
  fs.copyFileSync(path.join(publicDir, 'logo.png'), path.join(publicDir, 'pwa-512x512.png'));
  await sharp(logo512Buffer)
    .resize(192, 192)
    .png({ quality: 100, compressionLevel: 9 })
    .toFile(path.join(publicDir, 'pwa-192x192.png'));
  console.log('✓ Created public/pwa-512x512.png & public/pwa-192x192.png');

  // 3. Maskable icon (512x512 full-bleed royal blue background + icon inside 78% safe zone)
  const maskableBgSvg = Buffer.from(
    `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="bg" cx="50%" cy="40%" r="70%">
          <stop offset="0%" stop-color="#1E52B5"/>
          <stop offset="55%" stop-color="#09276E"/>
          <stop offset="100%" stop-color="#030F2C"/>
        </radialGradient>
      </defs>
      <rect width="512" height="512" fill="url(#bg)"/>
    </svg>`
  );

  const safeZoneIconBuffer = await sharp(logo512Buffer)
    .resize(396, 396)
    .png()
    .toBuffer();

  const maskable512Buffer = await sharp(maskableBgSvg)
    .composite([{ input: safeZoneIconBuffer, top: 58, left: 58 }])
    .png({ quality: 100, compressionLevel: 9 })
    .toBuffer();

  await sharp(maskable512Buffer).toFile(path.join(publicDir, 'pwa-maskable-512x512.png'));
  console.log('✓ Created public/pwa-maskable-512x512.png');

  // 4. Apple Touch Icon (180x180 opaque full-bleed square per iOS guidelines)
  const appleBgSvg = Buffer.from(
    `<svg width="180" height="180" xmlns="http://www.w3.org/2000/svg">
      <rect width="180" height="180" fill="#09276E"/>
    </svg>`
  );
  const appleInnerBuffer = await sharp(logo512Buffer).resize(156, 156).png().toBuffer();
  await sharp(appleBgSvg)
    .composite([{ input: appleInnerBuffer, top: 12, left: 12 }])
    .png({ quality: 100, compressionLevel: 9 })
    .toFile(path.join(publicDir, 'apple-touch-icon.png'));
  console.log('✓ Created public/apple-touch-icon.png');

  // 5. Favicons (32x32, 16x16, favicon.png, favicon.ico)
  await sharp(logo512Buffer)
    .resize(32, 32)
    .png({ quality: 100, compressionLevel: 9 })
    .toFile(path.join(publicDir, 'favicon-32x32.png'));
  await sharp(logo512Buffer)
    .resize(16, 16)
    .png({ quality: 100, compressionLevel: 9 })
    .toFile(path.join(publicDir, 'favicon-16x16.png'));
  fs.copyFileSync(path.join(publicDir, 'favicon-32x32.png'), path.join(publicDir, 'favicon.png'));
  fs.copyFileSync(path.join(publicDir, 'favicon-32x32.png'), path.join(publicDir, 'favicon.ico'));
  console.log('✓ Created favicons');

  // 6. Keep SVG paths synchronized with the new Jhalak PNG artwork
  const logoSvgWrapper = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${logo512Buffer.toString('base64')}"/></svg>\n`;
  const maskableSvgWrapper = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${maskable512Buffer.toString('base64')}"/></svg>\n`;
  fs.writeFileSync(path.join(publicDir, 'icon.svg'), logoSvgWrapper);
  fs.writeFileSync(path.join(publicDir, 'logo.svg'), logoSvgWrapper);
  fs.writeFileSync(path.join(assetsDir, 'logo.svg'), logoSvgWrapper);
  fs.writeFileSync(path.join(assetsDir, 'jhalak-tiranga-logo.svg'), logoSvgWrapper);
  fs.writeFileSync(path.join(publicDir, 'pwa-maskable.svg'), maskableSvgWrapper);
  console.log('✓ Synchronized SVG icon files');

  console.log('All Jhalak brand & PWA assets successfully generated!');
}

buildBrandAssets().catch((err) => {
  console.error('Error building brand assets:', err);
  process.exit(1);
});
