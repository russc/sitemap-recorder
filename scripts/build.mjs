/**
 * Builds the extension into dist/ (load that folder as an unpacked extension).
 *
 *   npm run build     one-off build
 *   npm run watch     rebuild on change
 *   node scripts/build.mjs --minify   smaller output (readable output is the default)
 */
import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync, watchFile } from 'node:fs';
import { resolve } from 'node:path';
import { writeIcons } from './icons.mjs';

const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');

mkdirSync('dist', { recursive: true });

/** Options shared by every bundle. CSS and HTML files are imported as plain strings. */
const shared = {
  bundle: true,
  target: 'chrome116',
  minify,
  sourcemap: minify ? false : 'linked',
  logLevel: 'info',
  loader: { '.txt': 'text', '.css': 'text', '.html': 'text' },
};

/**
 * `import text from 'viewer:bundle'` gives the canvas viewer as one script, minified and
 * without a source map, so the exported HTML can carry it. The viewer is built here, on
 * every build of the service worker, and its files are watched in watch mode.
 */
const viewerBundle = {
  name: 'viewer-bundle',
  setup(b) {
    b.onResolve({ filter: /^viewer:bundle$/ }, () => ({
      path: 'viewer-bundle',
      namespace: 'viewer',
    }));
    b.onLoad({ filter: /.*/, namespace: 'viewer' }, async () => {
      const result = await build({
        ...shared,
        minify: true,
        sourcemap: false,
        logLevel: 'silent',
        entryPoints: ['src/viewer/index.ts'],
        format: 'iife',
        write: false,
        metafile: true,
      });
      return {
        contents: `export default ${JSON.stringify(result.outputFiles[0].text)};`,
        loader: 'js',
        watchFiles: Object.keys(result.metafile.inputs).map((f) => resolve(f)),
      };
    });
  },
};

/** The service worker is an ES module (manifest: background.type = "module"). */
const background = {
  ...shared,
  plugins: [viewerBundle],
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
    canvas: 'src/viewer/index.ts',
  },
  outdir: 'dist',
  format: 'iife',
};

/** Files that go into dist/ as they are: source path -> name in dist/. */
const STATIC_FILES = {
  'manifest.json': 'manifest.json',
  'src/sidepanel/sidepanel.html': 'sidepanel.html',
  'src/sidepanel/sidepanel.css': 'sidepanel.css',
  'src/viewer/canvas.html': 'canvas.html',
  'src/viewer/viewer.css': 'canvas.css',
};

const copyStatic = (source) => copyFileSync(source, `dist/${STATIC_FILES[source]}`);

function copyStaticFiles() {
  Object.keys(STATIC_FILES).forEach(copyStatic);
  writeIcons('dist');
}

if (watch) {
  for (const options of [background, pages]) {
    await (await context(options)).watch();
  }
  copyStaticFiles();
  // esbuild only watches what it bundles, so these need watching of their own.
  // watchFile (polling) keeps working when an editor replaces the file on save.
  for (const source of Object.keys(STATIC_FILES)) {
    watchFile(source, { interval: 300 }, () => {
      copyStatic(source);
      console.log(`copied ${source}`);
    });
  }
  console.log('watching for changes...');
} else {
  await Promise.all([build(background), build(pages)]);
  copyStaticFiles();
  console.log('built -> dist/  (load it via chrome://extensions > Load unpacked)');
}
