import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function scanners(files) {
  const all =
    !files ||
    files.some((file) =>
      /^\.github\/(workflows\/security\.yml|codeql\/)|^scripts\/(security-scope|github-api|check-codeql-results|check-stored-analysis)\.mjs$/.test(
        file
      )
    );
  const dependencies =
    all ||
    files.some((file) =>
      /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|\.npmrc|[^/]*\.lock|bun\.lockb|pnpm-lock\.yaml)$|^scripts\/(run-with-budget-warning|npm-audit-report|check-deprecated-packages|check-dependency-graph)\.|^\.github\/workflows\/npm-lock-audit\.yml$/.test(
        file
      )
    );
  const languages = [];
  if (
    all ||
    files.some((file) =>
      /\.(?:[cm]?[jt]sx?|html?|vue|svelte|es6|es|json)$/i.test(file)
    )
  ) {
    languages.push('javascript-typescript');
  }
  if (
    all ||
    files.some((file) =>
      /^\.github\/workflows\/.*\.ya?ml$|(^|\/)action\.ya?ml$/.test(file)
    )
  ) {
    languages.push('actions');
  }
  return { languages, dependencies };
}

const exec = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' });

export function changes(env = process.env, run = exec) {
  const { GITHUB_EVENT_NAME: event, BASE, GITHUB_REPOSITORY: repo } = env;
  try {
    let base = BASE;
    if (event === 'push') {
      base = run(
        'gh',
        'api',
        `repos/${repo}/actions/workflows/security.yml/runs?branch=main&event=push&status=success&per_page=1`,
        '--jq',
        '.workflow_runs[0].head_sha'
      ).trim();
    } else if (event !== 'pull_request') {
      return null;
    }
    if (!/^[a-f0-9]{40}$/.test(base) || base === env.GITHUB_SHA) {
      return null;
    }
    run('git', 'merge-base', '--is-ancestor', base, 'HEAD');
    return run(
      'git',
      'diff',
      '--no-renames',
      '--name-only',
      '-z',
      base,
      'HEAD'
    ).split('\0');
  } catch {
    console.warn('Security comparison unavailable, running all scans');
    return null;
  }
}
// A successful job with a missing output must not silently deselect a scanner.
export function verifySelection(needs, event) {
  const { dependencies, languages } = needs.scope.outputs;
  const selected = JSON.parse(languages);
  if (
    !['true', 'false'].includes(dependencies) ||
    !Array.isArray(selected) ||
    !selected.every((language) =>
      ['actions', 'javascript-typescript'].includes(language)
    )
  ) {
    throw new Error('Missing or invalid security scan selection');
  }
  if (dependencies === 'true') {
    const { enabled, state } = needs['dependency-graph'].outputs;
    if (enabled === 'true' && state === 'enabled') {
      return;
    }
    if (
      event !== 'pull_request' ||
      enabled !== 'false' ||
      !['disabled', 'empty'].includes(state)
    ) {
      throw new Error('Missing or inconsistent dependency graph evidence');
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv[2] === '--verify') {
    verifySelection(
      JSON.parse(process.env.NEEDS_JSON),
      process.env.GITHUB_EVENT_NAME
    );
  } else {
    const { languages, dependencies } = scanners(changes());
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `languages=${JSON.stringify(languages)}\ndependencies=${dependencies}\n`
    );
  }
}
