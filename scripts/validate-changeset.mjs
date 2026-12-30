#!/usr/bin/env bun

/**
 * Validate changeset for CI - ensures exactly one valid changeset is added by the PR
 *
 * Key behavior:
 * - Checks added and edited notes. Only additions satisfy the code change requirement.
 * - Uses git diff to compare PR head against base branch
 * - Validates that the PR adds exactly one changeset with proper format
 * - Fails on unavailable comparisons; local scanning requires ALLOW_LOCAL_CHANGESET_SCAN=true
 */

import { readFileSync, readdirSync, existsSync } from 'fs';
import { join } from 'path';

import { getChangesetDir, getJsRoot, parseJsRootConfig } from './js-paths.mjs';
import { parseChangesetText, readPackageInfo } from './package-info.mjs';
import { printUntrusted } from './github-actions-log.mjs';
import {
  getPrComparison,
  getPrChanges,
  isTrustedReleasePr,
} from './pr-comparison.mjs';

/** Directory scanning is an explicit local mode, never a CI fallback. */
function getChangesetFiles(changesetDir, jsRoot) {
  if (process.env.PR_AUTHOR === 'dependabot[bot]') {
    console.log('Skipping changeset validation for dependabot[bot]');
    return null;
  }
  if (process.env.ALLOW_LOCAL_CHANGESET_SCAN === 'true') {
    if (
      process.env.CI ||
      process.env.GITHUB_ACTIONS ||
      process.env.GITHUB_EVENT_NAME
    ) {
      throw new Error('Local changeset scanning is forbidden in CI');
    }
    console.log('Explicit local mode: scanning the changeset directory');
    const added = existsSync(changesetDir)
      ? readdirSync(changesetDir).filter(
          (file) => file.endsWith('.md') && file !== 'README.md'
        )
      : [];
    return { added, edited: [], requiresChangeset: true };
  }
  const changes = getPrChanges(getPrComparison());
  if (isTrustedReleasePr()) {
    console.log('Skipping changeset validation for a trusted release PR');
    return null;
  }
  const packageRoot = jsRoot.replaceAll('\\', '/').replace(/^\.\//, '');
  const prefix =
    packageRoot === '.' ? '' : `${packageRoot.replace(/\/$/, '')}/`;
  const packagePaths = changes
    .flatMap((change) =>
      change.oldPath ? [change.oldPath, change.path] : [change.path]
    )
    .filter(
      (path) => path.startsWith(prefix) || path.startsWith('.github/workflows/')
    )
    .map((path) =>
      path.startsWith(prefix) ? path.slice(prefix.length) : path
    );
  const ignored = [
    'docs/',
    'examples/',
    'experiments/',
    'dev/log/',
    '.changeset/',
  ];
  const requiresChangeset = packagePaths.some(
    (path) =>
      !path.endsWith('.md') && !ignored.some((dir) => path.startsWith(dir))
  );
  const changesetPrefix = `${changesetDir.replaceAll('\\', '/').replace(/^\.\//, '')}/`;
  const notes = changes.filter(
    ({ status, path }) =>
      status !== 'D' &&
      path.startsWith(changesetPrefix) &&
      path.endsWith('.md') &&
      path !== `${changesetPrefix}README.md`
  );
  const added = [];
  const edited = [];
  for (const note of notes) {
    const target = note.status === 'A' ? added : edited;
    target.push(note.path.slice(changesetPrefix.length));
  }
  if (!requiresChangeset && notes.length === 0) {
    console.log(
      'Documentation-only or excluded package paths: no changeset required'
    );
    return null;
  }
  return { added, edited, requiresChangeset };
}

/**
 * Validate a single changeset file
 * @param {string} filePath Full path to the changeset file
 * @param {string} packageName
 * @returns {{valid: boolean, type?: string, description?: string, error?: string}}
 */
function validateChangesetFile(filePath, packageName) {
  try {
    const content = readFileSync(filePath, 'utf-8');

    const parsed = parseChangesetText(content, packageName);
    if (!parsed) {
      return {
        valid: false,
        error: `Expected one quoted package bump for '${packageName}' (major, minor or patch) and a non-empty description.`,
      };
    }
    return { valid: true, ...parsed };
  } catch (error) {
    return {
      valid: false,
      error: `Failed to read changeset file: ${error.message}`,
    };
  }
}

try {
  console.log('Validating changesets changed by this PR...');
  const jsRootConfig = parseJsRootConfig();
  const jsRoot = getJsRoot({ jsRoot: jsRootConfig, verbose: true });
  const changesetDir = getChangesetDir({ jsRoot });
  const { name: packageName } = readPackageInfo({ jsRoot });
  console.log(`Package: ${packageName}`);

  const files = getChangesetFiles(changesetDir, jsRoot);
  if (!files) {
    process.exit(0);
  }
  const { added: addedChangesetFiles, edited, requiresChangeset } = files;
  const changesetCount = addedChangesetFiles.length;

  console.log(`Found ${changesetCount} changeset file(s) added by this PR`);
  if (changesetCount > 0) {
    console.log('Added changesets:');
    addedChangesetFiles.forEach((file) => console.log(`  - ${file}`));
  }

  // Editing a pending note cannot satisfy a new code change.
  if (requiresChangeset && changesetCount === 0) {
    console.error(
      "::error::No changeset found in this PR. Please add a changeset by running 'npm run changeset' and commit the result."
    );
    process.exit(1);
  } else if (changesetCount > 1) {
    console.error(
      `::error::Multiple changesets found in this PR (${changesetCount}). Each PR should add exactly ONE changeset.`
    );
    console.error('::error::Found changeset files added by this PR:');
    addedChangesetFiles.forEach((file) => console.error(`  ${file}`));
    console.error(
      '\n::error::Please combine these into a single changeset or remove the extras.'
    );
    process.exit(1);
  }

  for (const name of [...addedChangesetFiles, ...edited]) {
    const changesetFile = join(changesetDir, name);
    console.log(`Validating changeset: ${changesetFile}`);

    const validation = validateChangesetFile(changesetFile, packageName);

    if (!validation.valid) {
      console.error(`::error::${validation.error}`);
      console.error(`\nFile content of ${changesetFile}:`);
      try {
        printUntrusted(readFileSync(changesetFile, 'utf-8'), {
          stream: process.stderr,
        });
      } catch {
        console.error('(could not read file)');
      }
      process.exit(1);
    }

    console.log('Changeset validation passed');
    console.log(`   Type: ${validation.type}`);
    console.log('   Description:');
    printUntrusted(validation.description);
  }
} catch (error) {
  console.error('Error during changeset validation:', error.message);
  if (process.env.DEBUG) {
    console.error('Stack trace:', error.stack);
  }
  process.exit(1);
}
