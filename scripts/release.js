// Bumps the version, syncs the iOS build number and builds docs/.
// Used by `npm run release` locally and by the Release workflow
// (.github/workflows/release.yml), which runs the tests first.
// Usage: node scripts/release.js [patch|minor|major]   (default patch)
import {execSync} from 'child_process';

const bump =
  process.argv.slice(2).find((a) => ['patch', 'minor', 'major'].includes(a)) ||
  'patch';

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, {stdio: 'inherit'});
}

try {
  run('node scripts/check-clean-source.js --mode=all');
  run(`npm version ${bump} --no-git-tag-version`);
  run('node scripts/sync-version.js');
  run('npm run build');
} catch (error) {
  process.exit(error.status ?? 1);
}
