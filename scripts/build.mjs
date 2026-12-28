/**
 * Builds the extension into dist/ (load that folder as an unpacked extension).
 *
 *   npm run build     one-off build
 *   npm run watch     rebuild on change
 *   node scripts/build.mjs --minify   smaller output (readable output is the default)
 *
 * Build order matters: the stand-alone viewer is bundled first into build/viewer.bundle.txt,
 * because the side panel imports that file as text and inlines it into every exported sitemap.html.
 */
import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { writeIcons } from './icons.mjs';

const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');

mkdirSync('dist', { recursive: true });
mkdirSync('build', { recursive: true });

/** Options shared by every bundle. CSS and HTML files are imported as plain strings. */
const shared = {
  bundle: true,
  target: 'chrome116',
  minify,
  sourcemap: minify ? false : 'linked',
  logLevel: 'info',
  loader: { '.txt': 'text', '.css': 'text', '.html': 'text' },
};

/** The viewer that ends up inside the exported sitemap.html. */
const viewer = {
  ...shared,
  entryPoints: ['src/viewer/index.ts'],
  outfile: 'build/viewer.bundle.txt',
  format: 'iife',
  sourcemap: false, // embedded as text, a map would not be reachable
};

/** The service worker is an ES module (manifest: background.type = "module"). */
const background = {
  ...shared,
  entryPoints: { background: 'src/background/index.ts' },
  outdir: 'dist',
  format: 'esm',
};

/** Content script, the main-world scripts and the side panel are classic scripts. */
const pages = {
  ...shared,
  entryPoints: {
    content: 'src/content/index.ts',
    'main-world': 'src/content/main-world.ts',
    'main-world-hooks': 'src/content/main-world-hooks.ts',
    sidepanel: 'src/sidepanel/index.ts',
  },
  outdir: 'dist',
  format: 'iife',
};

function copyStaticFiles() {
  copyFileSync('manifest.json', 'dist/manifest.json');
  copyFileSync('src/sidepanel/sidepanel.html', 'dist/sidepanel.html');
  copyFileSync('src/sidepanel/sidepanel.css', 'dist/sidepanel.css');
  writeIcons('dist');
}

if (watch) {
  for (const options of [viewer, background, pages]) {
    await (await context(options)).watch();
  }
  copyStaticFiles();
  console.log(
    'watching for changes... (edits to the viewer need a second save to reach the side panel)',
  );
} else {
  await build(viewer);
  await Promise.all([build(background), build(pages)]);
  copyStaticFiles();
  console.log('built -> dist/  (load it via chrome://extensions > Load unpacked)');
}
