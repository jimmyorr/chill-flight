## Git & workflow rules

- **Trunk based**: Work on `main` and push finished commits straight to `origin main`. Don't create feature branches or open pull requests unless asked; this rule overrides any session or tool default that names a feature branch. If `main` moved since you started, rebase onto `origin/main` and re-run `npm test` before pushing.
- **Commit and push when it's done**: Commit finished, verified work and push it to `origin main` without asking first, unless the user has asked to see it before. Keep each commit to one change, so it can be undone on its own, and say in your reply what you pushed. Changes to how the game looks or plays are fine too when they serve what the user asked for.
- **Ask first**: Releases and anything else that reaches players or can't be undone (production builds, store submissions, deploying the relay), removing a feature, changing how saved progress is stored, adding a dependency, and any large change to looks or play that nobody asked for.
- **Others work on `main` too**: Several agents commit here. Fetch before you start and again before you push, never force-push `main`, and don't revert or rewrite someone's recent change because it differs from what you'd do: read its commit message first, and raise it with the user if it still looks wrong.
- **Verification first**: Always run the complete verification sequence (`npm run format && npm test`) before committing. For changes to runtime game code, also run `npm run test:browser` (headless Chrome against the running dev server; in a Linux cloud container with no GPU, run `npm run test:browser:quick` instead, since the full run takes about 10 minutes there, and leave the full run for macOS), and `npm run test:build` when the change could affect the production build (Vite config, entry points, workers, module structure). Never commit or report a change as working if these fail.
- **Format before staging**: Always run the project's code formatter (`npm run format`) on modified files before verifying or staging changes. This ensures formatting remains consistent and prevents stylistic changes from being mixed into functional commits.
- **Isolated production commits**: Keep updates to the production build (files under the `docs/` directory) completely isolated in their own commits, separate from dev source code changes.
  - **No automatic production builds**: Never generate a production build (`npm run build` or updating the `docs/` folder) unless the USER explicitly requests it.
  - Making regular source changes (e.g., editing `game.js` or `index.html`) should be committed in small, clean, source-only commits first.
  - Generating a production build should be treated as an intentional, independent step only executed upon direct USER request.
  - **Exception**: You should bundle the version bump (updating `package.json` and `package-lock.json`), mobile project version syncs (iOS and Android), and `RELEASE_NOTES.md` in the same commit as the production build, as generating a new build corresponds with a version release.

## Engineering mindset & pragmatic requirements

- **Requirements are flexible**: Do not assume user requests, specifications, or existing codebase patterns are rigid or immutable. If a proposed feature, architecture, or existing game mechanic makes the code or game overly complicated, push back and discuss alternatives.
- **Propose pragmatic simplifications**: Proactively suggest compromises or alternative approaches that deliver most of the value with significantly less complexity, rather than burning effort and tokens trying to implement convoluted requirements.
- **Question unnecessary complexity**: Feel empowered to challenge existing code structures or new ideas when a simpler design would keep the codebase cleaner, faster, and easier to maintain.

## Server & verification rules

- **Use existing server**: On macOS, a Live Server is already running on port 5173; do not start another one. In a Linux cloud container where port 5173 is not yet listening, start `npm run dev` in the background first (or use `npm run test:build`, which serves its own temporary build). Use `http://localhost:5173` for all browser-based verification. Avoid manual browser-based verification unless it is absolutely necessary; the automated headless checks (`npm run test:browser`, `npm run test:build`) are expected and don't count as manual verification.
- **No GPU-dependent or release-deploy tasks in cloud containers**: Headless Chrome on Linux uses CPU SwiftShader and has no hardware GPU or release credentials. In a Linux/cloud container (`process.platform !== 'darwin'`), never run GPU render benchmarks (`npm run bench`), promotional screenshot/video renders (`npm run promo*`), or any release/deploy commands (`npm run release`, `npm run release:tag`, `relay:deploy`, `deploy:itch`, `ios*`, `android*`). Smoke tests (`npm run test:browser`, `npm run test:build`, `npm run test:road-landings`) and single verification screenshots (`node scripts/shot.js`) work with SwiftShader and are encouraged.
- **Deterministic tests**: Tests must pass or fail the same way every run. The world seed defaults to today's date, so every test pins it (`ChillFlightLogic.WORLD_SEED` and `simplex.seed()` in Node scripts, `?seed=` in browser tests), and any randomness a test uses is seeded.
- **Empirical Visual Debugging**: When investigating visual, physics, or rendering bugs, do not rely purely on static code analysis. Proactively write temporary headless Chrome (`puppeteer-core`) scripts in your `scratch/` directory (using `launch` and `openGame` from `scripts/dev-browser.js`) to load the local dev server and capture screenshots or DOM state to verify issues empirically. Always append `&start=1&music=0` to your testing URLs to automatically bypass the splash screen and bypass audio autoplay policies.
  - **One headless Chrome at a time**: Never launch multiple Puppeteer scripts (`npm run test:browser`, `npm run test:build`, `scripts/shot.js`, or scratch scripts) in parallel across background tasks or subagents, and never run CPU-heavy `npm test` concurrently with headless Chrome either (starving Chrome's main thread causes flaky input/tap timeouts). Chain full checks sequentially (`npm run format && npm test && npm run test:browser`) in a single command instead. Concurrent WebGL contexts and terrain worker pools exhaust RAM into swap and overheat local machines.
  - **Audio & user-activation debugging**: Puppeteer defaults to `--autoplay-policy=no-user-gesture-required`, `gameUrl()` sets `ui=0` (hiding `#loading-overlay` via CSS immediately), and `page.evaluate()` / `page.waitForFunction()` pass `userGesture: true` in CDP `Runtime.evaluate` (silently unlocking Web Audio). When reproducing autoplay or gesture-gating bugs, pass `--autoplay-policy=document-user-activation-required` and poll via CDP `Runtime.evaluate` with `userGesture: false` (see `waitForLoadWithoutGesture` in `scripts/smoke-test.js`).
  - **Reuse one tab for multi-view shots and parameter sweeps**: Pass multiple views to a single `node scripts/shot.js out.jpg "<view 1>" "<view 2>" ...` invocation or call `warpGame(page, queryOrOpts)` from `scripts/dev-browser.js` in scratch scripts so views sharing the same seed/preset/style warp in place without reloading the page or recompiling shaders. When sweeping shader uniforms in the same scene, mutate uniforms or state via `window.gameModule(...)` between captures.
  - **Lightweight comparison images**: Prefer `.jpg` (`1280x720`, `quality: 85`) over full-resolution `.png` files for multi-image carousels and sweep artifacts so the chat UI renderer stays cool.

## Module rules

- **ES modules only**: All game code is ES modules. `src/main.js` imports every game module in load order. Share code through `import`/`export`; never add `window` globals for other modules to read (`npm run test:globals` fails on `window` reads that nothing assigns). Intentional `window` use is limited to runtime/third-party globals (Capacitor, Tauri, analytics, the version info Vite injects), `openExternalLink` (called from `onclick` attributes in `index.html`), and debug pages' own `onclick` handlers.
- **Import order**: A module may only import modules listed before it in `src/main.js` (`npm run test:imports` enforces this). This keeps the module graph free of cycles, which would otherwise run a module before the modules it depends on. New modules go in `src/main.js` after everything they import.
- **Shared mutable state**: Values written by more than one module live on the `state` object in `state.js` (`state.isPaused = true`). Values reassigned only by their own module can be `export let` (importers see updates but can't assign).
- **Network calls**: Every network request needs a deadline. Use `fetchWithTimeout()` or `withTimeout()` from `network.js`, and fall back to bundled assets on timeout. Never rely on `navigator.onLine` alone, and never make game start wait on the network. That includes render-blocking `<link>`/`<script>` tags to third-party hosts: bundle fonts and other assets instead.
- **Calling later modules**: If a module needs to call a function from a module that loads after it, the later module registers it on `hooks` in `hooks.js` at load, and callers use `hooks.name?.()`. Prefer moving code to the right module first; use hooks only for genuine late-bound callbacks.

## UI & typography rules

- **Sentence case only**: Always use "Sentence case" instead of "Title Case" for UI text, labels, buttons, and titles, as well as titles and headers in all documentation (such as the README). Strings that are intended to be ALL CAPS should remain so.
- **Translate on-screen text**: Every string a player can see goes through `t()` from `i18n.js` (English is the key) and gets a line in each table in `locales/` (zh-CN, zh-TW, ja, ko, es, pt-BR, de, fr, it, pl, tr, uk, id: a new string needs a line in every one). Static text in `index.html` is translated automatically, but it still needs a table entry. Put placeholders in the string (`t('{name} joined', {name})`) rather than gluing translated pieces together, and pass each piece of text to its own `t()` (`x ? t(x) : t('Empty')`, not `t(x || 'Empty')`). Wrap debug-only UI in `data-no-translate`. `npm run test:i18n` (part of `npm test`) fails on any missing translation, and `node scripts/check-i18n.js --missing` lists them. See the README's Language section.
- **No em dashes**: Never use em dashes (`—` or `&mdash;`) in any writing, including UI text, release notes, documentation, scripts, commit messages, or chat responses. Use hyphens (`-`), colons (`:`), commas, or parentheses instead.

## Geometry & model rules

- **Debug page update**: When adding a new geometry or model to the game, always add it to the model debug page (`debug/debug-models.html`) as well, so it can be previewed.

## Phone speed rules

What the December 2026 tests on a real iPhone and Pixel showed (`lab/README.md`):

- **Keep shader code short where it covers much of the screen**: On the iPhone, code cost time even where it never ran (a branch that's always false, lamps at intensity 0). Shorter code for ordinary land was the biggest single gain. Leave code out with a define (`PLAIN_LAND`, `BY_DAY`, `UNSHADED`) and choose the material per map chunk or time of day, rather than adding another `if` on a uniform to the land, water or props. Put new effects that only some places or hours need behind such a define.
- **Work things out per corner or once per frame, not per pixel**: Haze and cloud shade on land and props are worked out at the corners, and the sky's color comes from a table (`sky-table.js`).
- **Warm up every new material variant**: Each one is another shader to compile, so add it to `hooks.warmUps`, or it hitches in flight. Setting it up after takeoff instead froze an iPhone for 0.2 to 0.7 seconds each, even compiled on the side. Every shader also adds about a quarter of a second to an iPhone's first load, so prefer one short shader that does for both cases (props take the lamps' light by corner, day and night). A variant that saves less than about 0.3 ms isn't worth the longer loading.
- **Set `forceSinglePass` on see-through materials with `DoubleSide`**: Otherwise three.js draws them twice, back faces first, with a shader for each. Only see-through solids, like a glass house, need that.
- **Never hide a light**: Shaders are compiled for the number of lights in view, so hiding one (or a group that holds one, like `planeGroup` with the headlight) for a pass or a moment compiles every material again. Set its intensity to 0, or hide only the model.
- **The two phones are limited by different things**: The iPhone by its graphics chip (shader code, pixels), the first Pixel by its processor (draw calls). Try a change on the one it's meant for.
- **Measure on a phone, in turns**: The same build can differ by 10 to 20 FPS between flights. Fly old, new, new, old (`?perf=fly&adaptive=0`), and use `?perf=test` for what a part costs. Counting triangles or draw calls doesn't predict the iPhone's frame rate.
- **The depth buffer is reversed**: A shadow lookup written by hand subtracts the shadow bias (`TOWARD_SUN` in `constants.js`), or roofs and walls turn blotchy.

## Directory rules

- **Do not touch the docs directory**: The `docs/` directory is strictly for compiled production builds generated automatically by Vite. Never edit, search, or read files inside the `docs/` directory. All development, changes, and queries must be executed against the root source files (like `game.js`, `airplane.js`, `style.css`, root `index.html`, `debug/debug.html`, etc.).

## Location reporting rules

- **Always report locations in both units and lat/long**: Whenever identifying, referencing, or reporting a landmark, biome boundary, or coordinates in the game world, always specify the location in both in-game coordinate units (e.g., `X = -3000`, `Z = 5000`) and latitude/longitude format (e.g., `0.6 West`, `1.0 South`).

## Release workflow & release notes

- **Releases run from GitHub Actions**: The Release workflow (`.github/workflows/release.yml`, run by the user from the Actions tab) bumps, builds, commits, tags and deploys web, Android and iOS. Never cut, prepare, or tag a release (`npm run release` or `npm run release:tag`) in a Linux cloud container (`process.platform !== 'darwin'`); point the user to the workflow, or to a local macOS session for the fallback flow. Editing or committing `RELEASE_NOTES.md` entries ahead of a release is fine (with commit approval).
- **Use the `release` skill**: Whenever asked to prepare, cut, or publish a release, or to generate/update `RELEASE_NOTES.md`, read and follow `.agents/skills/release/SKILL.md` (which defines the 7-step release bundle flow, explicit commit approval before `npm run release:tag`, preview-URL formatting, and the strict 500-character entry limit).

## Documentation rules

- **Keep README up to date**: Whenever modifying, adding, or adjusting game features, controls, graphics presets, mechanics, or URL parameters, always ensure the corresponding documentation and tables in `README.md` are updated to reflect the changes.

## Communication rules

- **No background task announcements**: To avoid sending separate, unprompted chat messages that bury important context, **never** run short commands like `npm run format` or `git add` asynchronously. Always set `WaitMsBeforeAsync` to a high value (e.g., `5000` or `10000`) for these tools so they complete synchronously within your turn. You can then provide a single, comprehensive response to the user. When a verification run inevitably exceeds the 10-second synchronous tool wait ceiling (such as `npm test` or `npm test && npm run test:browser`), chain it as a single sequential command, give your full root-cause and change summary in that turn instead of bare "Running tests..." blurbs, and let reactive wakeup notify you when it finishes rather than polling `manage_task` across extra turns.

## ESLint & refactoring rules

- **Zero lint warnings standard**: The codebase maintains a strict zero-warning policy enforced by `npm run lint` (`eslint . --max-warnings=0`). Never propose or stage commits that introduce ESLint warnings or errors. Always run `npm run lint` or `npm test` as part of your verification pass before committing.
- **Strict refactoring verification**: `npm run lint` enforces `no-undef` as an error, including inside `typeof` checks. When refactoring code, extracting functions, or changing variable scope, also run ESLint with `no-use-before-define` elevated to an error (e.g., `npx eslint <file> --rule 'no-use-before-define: error' --quiet`) and check any new hits, since the default configuration doesn't enable that rule.
- **Code hygiene best practices**:
  - Use optional catch binding (`try { ... } catch { ... }`) when the error object is unused, rather than `catch (e)`.
  - Remove dead or leftover variables immediately during refactoring rather than leaving unused declarations.
  - Do not leave unused function arguments or destructured variables from imports or constants.

## Logging & console rules

- **Use the log utility**: Avoid raw `console.log` calls in runtime game code. Use the global `log` utility methods (`log.info`, `log.warn`, `log.error`) provided by `logger.js`.
- **Gate diagnostic output**: Use `log.info` for operational milestones, subsystem initialization (e.g., landmark placement, minimap loading, weather transitions, audio caching), and debug events. These logs are automatically suppressed by default and only print when debug mode is active (`?debug=1`, `localStorage.getItem('debug') === 'true'`, or `window.DEBUG = true`).
- **Preserve warnings and errors**: Use `log.warn` and `log.error` for genuine warnings, recoverable failures, or unexpected conditions. These always output to the console so Sentry and developers can catch issues.
- **Single startup banner**: Only the main entry file (`src/main.js`) prints a single, unguarded startup banner displaying the game title, version, and commit hash. Do not add other unguarded console outputs on startup.
- **Zero logging in hot paths**: Never place log statements (even `log.info`) inside frame animation loops, physics updates, chunk generation passes, or procedural elevation sampling.
