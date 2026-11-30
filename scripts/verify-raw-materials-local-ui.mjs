/** Real browser, real `next dev`, the Opportunity OS Raw Materials page.
 * No Supabase/DB fixture needed — the page renders purely from
 * lib/opportunity/raw-materials.ts (static, real, researched data). */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH ?? '/opt/pw-browsers/chromium';
const output = process.env.KEBU_RAW_MATERIALS_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), 'kebu-raw-materials-ui-'));
mkdirSync(output, { recursive: true });

const PORT = 38492;

const temp = mkdtempSync(join(tmpdir(), 'kebu-raw-materials-config-'));
const config = join(temp, 'playwright.config.mjs');
writeFileSync(
  config,
  `import{defineConfig}from${JSON.stringify(join(root, 'node_modules/playwright/test.mjs'))};export default defineConfig({testDir:${JSON.stringify(join(root, 'tests/opportunity'))},testMatch:'raw-materials-ui.local.spec.ts',workers:1,retries:0,maxFailures:1,timeout:60000,reporter:[['list'],['json',{outputFile:${JSON.stringify(join(output, 'results.json'))}}]],outputDir:${JSON.stringify(join(output, 'traces'))},use:{actionTimeout:20000,baseURL:${JSON.stringify(`http://127.0.0.1:${PORT}`)},viewport:{width:1280,height:900},screenshot:'only-on-failure',launchOptions:{executablePath:${JSON.stringify(chromium)},args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote']}}});`,
);

const env = {
  ...process.env,
  // Deliberately unconfigured — this page never touches Supabase.
  NEXT_PUBLIC_SUPABASE_URL: '',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
  DATABASE_URL: '',
  ANTHROPIC_API_KEY: '',
  VERCEL_ENV: '',
};
rmSync(join(root, '.next/dev'), { recursive: true, force: true });

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('close', () => { clearTimeout(timer); done(); });
    child.kill();
  });
}

let server, tests;
try {
  const log = createWriteStream(join(output, 'server.log'));
  server = spawn(
    process.execPath,
    [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(PORT)],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('Startup timeout — see ' + join(output, 'server.log'))), 60000);
    server.stdout.on('data', (bytes) => {
      if (bytes.toString().includes('Ready')) {
        clearTimeout(timer);
        done();
      }
    });
    server.on('exit', (code) => fail(Error('Server exit ' + code)));
  });

  tests = spawn(process.execPath, [join(root, 'node_modules/playwright/cli.js'), 'test', '--config', config], {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  const code = await new Promise((done) => tests.on('exit', done));
  const report = JSON.parse(readFileSync(join(output, 'results.json'), 'utf8'));
  const receipt = { ...report.stats };
  writeFileSync(join(output, 'verification.json'), JSON.stringify(receipt, null, 2));
  console.log('RAW_MATERIALS_UI_RESULT', JSON.stringify(receipt));
  if (code !== 0 || report.stats.unexpected || report.stats.skipped) throw Error('Raw materials browser gate failed');
  console.log('Raw materials UI verification passed. Output:', output);
} finally {
  await stopChild(tests);
  await stopChild(server);
}
