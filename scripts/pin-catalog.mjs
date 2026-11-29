// Regenerate docs/catalog-entry.json from package.json + the current git HEAD.
//
// The market listing pins `installSource.commit` to a 40-char SHA, so it must be
// refreshed after the final push. Run this, commit, and push:
//
//   node scripts/pin-catalog.mjs
//   git add docs/catalog-entry.json && git commit -m "chore: pin catalog to release commit"
//   git push
//
// Note: the recorded SHA is the parent of the pin commit. The only delta between
// the two is this one field, so pointing the market at either commit installs
// identical code.

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const target = join(root, 'docs', 'catalog-entry.json');
const entry = JSON.parse(readFileSync(target, 'utf8'));

const sha = execSync('git rev-parse HEAD', { cwd: root }).toString().trim();
const repoUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

// `summary` is deliberately not derived from pkg.description: the listing wants a
// self-contained pitch (rule count, injection points, what the ledger records),
// and description is tuned for the npm page instead.
entry.latestVersion = pkg.version;
entry.license = pkg.license;
entry.keywords = pkg.keywords;
entry.repository.url = repoUrl;
entry.homepage = repoUrl;
entry.package.name = pkg.name;
entry.installSource.commit = sha;
entry.updatedAt = new Date().toISOString();

writeFileSync(target, `${JSON.stringify(entry, null, 2)}\n`);
console.log(`pinned ${pkg.name}@${pkg.version} -> ${sha}`);
