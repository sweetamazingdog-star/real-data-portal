import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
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

test('weekly_kpi_report.py renders styled HTML, WoW deltas, and redacts secrets in summary/logs', () => {
  const pythonBin = resolvePythonBin();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdl-kpi-test-'));
  const summaryPath = path.join(tmpDir, 'summary.md');
  const htmlPath = path.join(tmpDir, 'report.html');

  const fakePass = 'SUPER_SECRET_APP_PASS_999';
  const fakeToken = 'FAKE_CF_TOKEN_888';
  const fakeEmail = 'secret-user@example.com';

  try {
    const res = spawnSync(
      pythonBin,
      [
        path.join(ROOT, 'scripts', 'weekly_kpi_report.py'),
        '--mock-offline',
        '--dry-run',
        '--summary-out',
        summaryPath,
        '--html-out',
        htmlPath,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          GMAIL_USER: fakeEmail,
          GMAIL_APP_PASSWORD: fakePass,
          REPORT_TO_EMAIL: fakeEmail,
          CLOUDFLARE_API_TOKEN: fakeToken,
          CLOUDFLARE_ACCOUNT_ID: 'FAKE_ACC_ID_777',
        },
      }
    );

    assert.equal(res.status, 0, `stderr=${res.stderr} stdout=${res.stdout}`);
    const parsed = JSON.parse(res.stdout.trim());
    assert.equal(parsed.ok, true);
    assert.equal(parsed.email_status, 'dry_run');

    const summary = fs.readFileSync(summaryPath, 'utf8');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // HTML email styling & WoW deltas present
    assert.match(html, /border-collapse:collapse/);
    assert.match(html, /Cloudflare Visits/);
    assert.match(html, /\+24/);
    assert.match(html, /\+61/);
    assert.match(html, /t\.co/);

    // Strict secret & email redaction across all outputs
    for (const secret of [fakePass, fakeToken, fakeEmail, 'FAKE_ACC_ID_777']) {
      assert.equal(res.stdout.includes(secret), false, `stdout leaked ${secret}`);
      assert.equal(res.stderr.includes(secret), false, `stderr leaked ${secret}`);
      assert.equal(summary.includes(secret), false, `summary leaked ${secret}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('weekly-kpi-report.yml matches Monday 06:00 JST schedule and least-privilege permissions', () => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'weekly-kpi-report.yml');
  const yml = fs.readFileSync(wfPath, 'utf8');
  assert.match(yml, /cron:\s*['"]0 21 \* \* 0['"]/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /permissions:\s*\r?\n\s*contents:\s*read/);
  assert.match(yml, /scripts\/weekly_kpi_report\.py/);
  assert.doesNotMatch(yml, /issues:\s*write/);
  assert.doesNotMatch(yml, /contents:\s*write/);
});
