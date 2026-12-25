import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolvePythonBin() {
  for (const bin of ['python3', 'python']) {
    const check = spawnSync(bin, ['--version'], { stdio: 'ignore' });
    if (check.status === 0) return bin;
  }
  throw new Error('No python executable found (tried python3, python)');
}

test('fetch_estat.py redacts secrets from helper, stderr, and raised exceptions', () => {
  const pythonBin = resolvePythonBin();
  const script = [
    'import io, json, sys, urllib.error, urllib.request',
    `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})`,
    'import fetch_estat',
    'secret = "SECRET_TEST_TOKEN_999"',
    'masked = fetch_estat.redact_secrets(f"https://api.e-stat.go.jp/x?appId={secret}&foo=1", [secret])',
    'assert secret not in masked, masked',
    'assert "[REDACTED]" in masked, masked',
    'masked_re = fetch_estat.redact_secrets("url=https://example.test/api?appId=OTHER_KEY_ABC&x=2")',
    'assert "OTHER_KEY_ABC" not in masked_re, masked_re',
    'def boom(req, timeout=45):',
    '    raise urllib.error.URLError(f"connection failed for https://api.e-stat.go.jp/rest/3.0/app/json/getStatsList?appId={secret}")',
    'orig = urllib.request.urlopen',
    'urllib.request.urlopen = boom',
    'err_buf = io.StringIO()',
    'orig_err = sys.stderr',
    'sys.stderr = err_buf',
    'try:',
    '    caught = None',
    '    try:',
    '        fetch_estat.api_get("getStatsList", {"appId": secret, "lang": "J"}, retries=2)',
    '    except Exception as exc:',
    '        caught = exc',
    '    finally:',
    '        sys.stderr = orig_err',
    '        urllib.request.urlopen = orig',
    '    assert caught is not None, "expected RuntimeError"',
    '    msg = str(caught)',
    '    stderr_out = err_buf.getvalue()',
    '    assert secret not in msg, f"secret leaked in exception: {msg}"',
    '    assert secret not in stderr_out, f"secret leaked in stderr: {stderr_out}"',
    '    assert "[REDACTED]" in msg, f"missing [REDACTED] in exception: {msg}"',
    '    assert "[REDACTED]" in stderr_out, f"missing [REDACTED] in stderr: {stderr_out}"',
    '    assert caught.__cause__ is None and caught.__suppress_context__ is True, "exception chain must be suppressed"',
    '    print("ESTAT_REDACTION_OK")',
    'except Exception:',
    '    sys.stderr = orig_err',
    '    raise',
  ].join('\n');

  const out = execFileSync(pythonBin, ['-c', script], { encoding: 'utf8' });
  assert.match(out, /ESTAT_REDACTION_OK/);
});

test('monthly-data-deploy.yml sanitizes error logs before posting GitHub Issues', () => {
  const yml = fs.readFileSync(
    path.join(ROOT, '.github', 'workflows', 'monthly-data-deploy.yml'),
    'utf8'
  );
  assert.match(yml, /ESTAT_APP_ID:\s*\$\{\{\s*secrets\.ESTAT_APP_ID\s*\}\}/);
  assert.match(yml, /MLIT_API_KEY:\s*\$\{\{\s*secrets\.MLIT_API_KEY\s*\}\}/);
  assert.match(yml, /\[REDACTED\]/);
  assert.match(yml, /Ocp-Apim-Subscription-Key/);
  assert.match(yml, /const tail = fs\.existsSync\('\/tmp\/refresh_error\.log'\)\s*\?\s*sanitize\(/);
});

test('BaseLayout.astro includes WCAG skip-link and #main-content target', () => {
  const layout = fs.readFileSync(
    path.join(ROOT, 'src', 'layouts', 'BaseLayout.astro'),
    'utf8'
  );
  assert.match(layout, /href="#main-content"\s+class="skip-link"/);
  assert.match(layout, /<main[^>]*id="main-content"/);
});

test('public/_headers defines core security headers', () => {
  const headers = fs.readFileSync(path.join(ROOT, 'public', '_headers'), 'utf8');
  for (const name of [
    'Content-Security-Policy:',
    'X-Frame-Options:',
    'Strict-Transport-Security:',
    'X-Content-Type-Options:',
  ]) {
    assert.ok(headers.includes(name), `missing header: ${name}`);
  }
});
