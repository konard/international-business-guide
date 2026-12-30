import { describe, expect } from 'test-anywhere';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { itUnless, sandboxed, noPosixShell } from './helpers/skip.js';

const itShell = itUnless(sandboxed, noPosixShell);
function probe(answer, mode = '', recovery = false, graph = '', body = '') {
  const dir = mkdtempSync(join(tmpdir(), 'dependency-graph-'));
  try {
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash
if [[ "$2" == graphql ]]; then
  [[ -n "$GRAPH" ]] || exit 1
  echo "$GRAPH"
  exit 0
fi
printf 'call\\n' >> "$CALLS"
if [[ "$RECOVERY" == 1 && -s "$CALLS" && $(wc -l < "$CALLS") -gt 1 ]]; then echo "[]"; exit 0; fi
if [[ "$ANSWER" == noisy ]]; then echo "warning" >&2; echo "[]"; exit 0; fi
if [[ "$ANSWER" == stderr ]]; then echo "[]" >&2; exit 0; fi
if [[ "$ANSWER" == enabled ]]; then echo "[]"; exit 0; fi
if [[ "$ANSWER" == json:* ]]; then echo "\${ANSWER#json:}"; exit 0; fi
if [[ -n "$BODY" ]]; then echo "$BODY"; fi
printf '%s\\n' "$ANSWER" >&2
exit 1
`,
      { mode: 0o755 }
    );
    const output = join(dir, 'output');
    const calls = join(dir, 'calls');
    const result = spawnSync(
      'bash',
      [resolve('scripts/check-dependency-graph.sh'), 'base', 'head', mode],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          REPO: 'owner/repo',
          ANSWER: answer,
          GRAPH: graph,
          BODY: body,
          GITHUB_STEP_SUMMARY: join(dir, 'summary'),
          RECOVERY: recovery ? '1' : '0',
          CALLS: calls,
          GITHUB_OUTPUT: output,
          DEPENDENCY_GRAPH_ATTEMPTS: '2',
          DEPENDENCY_GRAPH_RETRY_SECONDS: '0',
        },
      }
    );
    return {
      ...result,
      output: readFileSync(output, 'utf8'),
      calls: readFileSync(calls, 'utf8').trim().split('\n').length,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
describe('dependency graph prerequisite', () => {
  itShell(
    'allows enabled graphs and warns on a plain disabled response in PRs',
    () => {
      expect(probe('enabled').output).toContain('state=enabled');
      const result = probe('gh: Dependency graph is disabled (HTTP 403)');
      expect(result.status).toBe(0);
      expect(result.calls).toBe(1);
      expect(result.output).toContain('enabled=false\nstate=disabled');
      expect(result.stdout).toContain('::warning::');
      expect(result.stdout).toContain(
        'https://github.com/owner/repo/settings/security_analysis'
      );
    }
  );
  itShell(
    'does not mistake uncertain wording or unrelated errors for a disabled graph',
    () => {
      for (const reason of [
        'gh: Cannot determine whether the dependency graph is disabled (HTTP 403)',
        'gh: Dependency graph is disabled (HTTP 401)',
        'gh: Dependency graph is disabled (HTTP 403)\npermission denied',
      ]) {
        expect(probe(reason).status).toBe(1);
      }
    }
  );
  itShell('rejects a contradictory REST error body', () => {
    const diagnostic = 'gh: Dependency graph is disabled (HTTP 403)';
    const check = (message, status = '403') =>
      probe(diagnostic, '', false, '', JSON.stringify({ message, status }));
    expect(check('Dependency graph is disabled').status).toBe(0);
    expect(check('Forbidden').status).toBe(1);
    expect(check('Dependency graph is disabled', '401').status).toBe(1);
  });
  itShell('uses only successful stdout as graph evidence', () => {
    expect(probe('noisy').output).toContain('state=enabled');
    expect(probe('stderr').status).toBe(1);
  });
  itShell('requires the setting outside PRs', () => {
    const result = probe('gh: Forbidden (HTTP 403)', '--require');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('::error::');
    expect(result.stdout).toContain('repository contents access');
    for (const reason of [
      'Forbidden',
      'Resource not accessible by integration',
    ]) {
      const pr = probe(`gh: ${reason} (HTTP 403)`);
      expect(pr.status).toBe(1);
      expect(pr.calls).toBe(1);
      expect(pr.output).toContain('state=unavailable');
    }
  });
  itShell(
    'requires a readable lock and confirmed empty graph to warn on a bare PR denial',
    () => {
      const answer = 'gh: Forbidden (HTTP 403)';
      const graph = (totalCount, object = { __typename: 'Blob' }) =>
        JSON.stringify({
          data: {
            repository: { object, dependencyGraphManifests: { totalCount } },
          },
        });
      const result = probe(answer, '', false, graph(0));
      expect(result.status).toBe(0);
      expect(result.output).toContain('enabled=false\nstate=empty');
      expect(result.stdout).toContain('::warning::');
      const recovered = probe(answer, '--require', true, graph(0));
      expect(recovered.status).toBe(0);
      expect(recovered.output).toContain('state=enabled');
      const required = probe(answer, '--require', false, graph(0));
      expect(required.status).toBe(1);
      expect(required.stdout).toContain('settings/security_analysis');
      for (const response of [graph(1), graph(0, null), 'bad', '{}']) {
        expect(probe(answer, '', false, response).status).toBe(1);
      }
      expect(
        probe(
          'gh: Resource not accessible by integration (HTTP 403)',
          '',
          false,
          graph(0)
        ).status
      ).toBe(1);
    }
  );
  itShell(
    'retries ambiguous answers without diagnosing a disabled graph',
    () => {
      for (const answer of [
        'gh: API rate limit exceeded (HTTP 403)',
        'gh: secondary rate limit (HTTP 403)',
        'gh: Service unavailable (HTTP 503)',
        'connection reset',
        'network unavailable',
        'gh: Too many requests (HTTP 429)',
        'gh: unexpected end of JSON input',
      ]) {
        const result = probe(answer);
        expect(result.status).toBe(1);
        expect(result.stdout).not.toContain(answer);
        expect(result.calls).toBe(2);
        expect(result.output).toContain('state=unavailable');
        expect(result.stdout).not.toContain('is disabled');
        expect(probe(answer, '--require').status).toBe(1);
      }
      const recovered = probe('gh: Service unavailable (HTTP 503)', '', true);
      expect(recovered.calls).toBe(2);
      expect(recovered.output).toContain('state=enabled');
    }
  );
});
itShell('validates a single complete comparison before enabling review', () => {
  const change = {
    change_type: 'added',
    manifest: 'a',
    ecosystem: 'npm',
    name: 'x',
    version: '1',
  };
  expect(probe(`json:${JSON.stringify([change])}`).status).toBe(0);
  for (const input of [
    '[{}]',
    '[] []',
    'null',
    'bad',
    JSON.stringify([{ ...change, version: 1 }]),
    JSON.stringify([{ ...change, manifest: ' ' }]),
  ]) {
    const result = probe(`json:${input}`);
    expect(result.calls).toBe(2);
    expect(result.status).toBe(1);
    expect(result.output).toContain('state=unavailable');
  }
});
