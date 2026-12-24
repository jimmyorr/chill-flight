import {defineConfig} from 'vite';
import fs from 'fs';
import process from 'node:process';
import {execSync} from 'child_process';

function getGitInfo(isBuild = false, isPreview = false) {
  let commitHash = 'unknown';
  try {
    commitHash = execSync('git rev-parse --short=7 HEAD').toString().trim();
  } catch {
    // fallback if git is unavailable
  }

  // Committer date of HEAD (ISO 8601). Git doesn't record push time; on
  // preview, main is pushed right after committing, so this is close.
  let commitTime = '';
  try {
    commitTime = execSync('git log -1 --format=%cI HEAD').toString().trim();
  } catch {
    // fallback if git is unavailable
  }

  let isDirty = false;
  try {
    const status = execSync('git status --porcelain', {
      encoding: 'utf-8',
    });
    if (status.trim()) {
      const lines = status.split('\n').filter((l) => l.length > 0);
      const dirtyFiles = lines
        .map((line) => {
          const match = line.match(/^.. (.+)$/);
          if (!match) return line.trim();
          const filePath = match[1].trim();
          if (filePath.includes(' -> ')) {
            return filePath.split(' -> ')[1].trim();
          }
          return filePath;
        })
        .filter((file) => {
          // Always ignore build output directory
          if (file.startsWith('docs/')) return false;
          // During production builds, ignore files modified as part of the release workflow
          if (isBuild) {
            const releaseFiles = [
              'package.json',
              'package-lock.json',
              'RELEASE_NOTES.md',
            ];
            if (
              releaseFiles.includes(file) ||
              file.startsWith('ios/') ||
              file.startsWith('android/')
            ) {
              return false;
            }
          }
          return true;
        });
      isDirty = dirtyFiles.length > 0;
    }
  } catch {
    // fallback if git is unavailable
  }

  let version = '0.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
    version = pkg.version;
    if (isPreview) {
      const parts = version.split('.').map(Number);
      if (parts.length === 3 && !parts.some(isNaN)) {
        version = `${parts[0]}.${parts[1]}.${parts[2] + 1}-preview`;
      } else {
        version = `${version}-preview`;
      }
    }
  } catch {
    // fallback
  }

  return {commitHash, commitTime, isDirty, version};
}

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      // @capacitor-firebase/analytics lists firebase as an optional peer dep.
      // The web build uses Google Tag Manager directly, so we stub this out
      // to avoid requiring the full Firebase SDK as a web dependency.
      'firebase/analytics': new URL(
        './src/stubs/firebase-analytics.js',
        import.meta.url
      ).pathname,
    },
  },
  server: {
    host: true,
  },
  dev: {
    sourcemap: false,
  },
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    // Test builds (lab.yml) keep the functions' names, for ?perfStacks=1
    minify: process.env.VITE_LAB ? false : undefined,
    // Main game code is ~1.9 MB minified; three, 3D models, and vendor stay split
    chunkSizeWarningLimit: 2200,
    rollupOptions: {
      input: {
        main: 'index.html',
        // Debug pages (debug/) are dev-only and not part of the build.
      },
      output: {
        ...(process.env.VITE_LAB && {
          minify: {compress: true, mangle: false, codegen: true},
        }),
        // Keep three.js, parametric 3D models, and vendor packages in their own
        // chunks so returning players keep them cached across releases and
        // interrupted loads on spotty connections preserve finished chunks
        codeSplitting: {
          groups: [
            {name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 20},
            {name: 'vendor', test: /node_modules[\\/]/, priority: 10},
            {
              name: 'models',
              test: /third-party[\\/]polyfork[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  plugins: [
    // Source files are already plain untranspiled ES modules. Returning an
    // empty Rollup sourcemap ({mappings: ''}) in dev serve mode skips Vite 8's
    // fallback MagicString inline base64 sourcemap injection, cutting dev JS
    // payloads ~5x over LAN Wi-Fi (e.g. chill-flight-logic.js: 1.87 MB -> 320 KB).
    {
      name: 'skip-dev-inline-sourcemaps',
      apply: 'serve',
      enforce: 'post',
      transform(code, id) {
        if (id.includes('node_modules')) return null;
        if (/\.[cm]?js(\?|$)/.test(id) && !code.includes('sourceMappingURL=')) {
          return {
            code: `${code}\n//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJtYXBwaW5ncyI6IiJ9`,
            map: null,
          };
        }
        return null;
      },
    },
    {
      name: 'dynamic-git-info',
      transformIndexHtml: {
        order: 'pre',
        handler(html, ctx) {
          const isBuild = !ctx.server;
          const isPreview = process.env.VITE_PREVIEW === 'true';
          const {commitHash, commitTime, isDirty, version} = getGitInfo(
            isBuild,
            isPreview
          );
          return [
            {
              tag: 'script',
              children: `window.__APP_VERSION__ = ${JSON.stringify(version)};\nwindow.__COMMIT_HASH__ = ${JSON.stringify(commitHash)};\nwindow.__COMMIT_TIME__ = ${JSON.stringify(commitTime)};\nwindow.__IS_DIRTY__ = ${JSON.stringify(isDirty)};\nwindow.__IS_DEV__ = ${JSON.stringify(!isBuild)};`,
              injectTo: 'head-prepend',
            },
            // Test builds report to the phone lab (lab/README.md)
            ...(process.env.VITE_LAB === 'true'
              ? [
                  {
                    tag: 'script',
                    children: fs.readFileSync(
                      new URL('./lab/in-game.js', import.meta.url),
                      'utf-8'
                    ),
                    injectTo: 'head-prepend',
                  },
                ]
              : []),
          ];
        },
      },
    },
  ],
});
