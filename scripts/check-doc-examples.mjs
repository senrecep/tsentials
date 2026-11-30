// Type-checks and runs every TypeScript code block in the docs against the built package.
// Fence info: ```ts runs the block; ```ts no-run only type-checks it (network, databases);
// ```ts ignore skips it (a fragment or a signature). Run `npm run build` first.
// Pass file paths to check only those files: npm run check:docs -- README.md docs/IDEMPOTENCY.md
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.doc-examples', String(process.pid));
const FENCE = /^```(ts|typescript)([^\n]*)\n([\s\S]*?)^```/gm;

const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
const sources = [
  join(ROOT, 'README.md'),
  ...readdirSync(join(ROOT, 'docs')).filter((n) => n.endsWith('.md')).map((n) => join(ROOT, 'docs', n)),
  ...dirs(join(ROOT, 'examples')).map((n) => join(ROOT, 'examples', n, 'README.md')),
  ...dirs(join(ROOT, '.well-known', 'agent-skills')).map((n) => join(ROOT, '.well-known', 'agent-skills', n, 'SKILL.md')),
].filter((p) => existsSync(p));
const only = process.argv.slice(2).map((p) => resolve(p));
const selected = only.length ? sources.filter((p) => only.includes(p)) : sources;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const blocks = [];
let ignored = 0;
for (const file of selected) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(FENCE)) {
    const flags = m[2].trim().split(/\s+/);
    if (flags.includes('ignore')) {
      ignored++;
      continue;
    }
    const line = text.slice(0, m.index).split('\n').length;
    const where = `${relative(ROOT, file)}:${line}`;
    const name = `${relative(ROOT, file).replace(/[^\w]+/g, '_')}_${line}`;
    // `export {}` keeps every block in its own module scope.
    writeFileSync(join(OUT, `${name}.ts`), `${m[3]}\nexport {};\n`);
    blocks.push({ name, where, run: !flags.includes('no-run'), code: m[3] });
  }
}

writeFileSync(
  join(OUT, 'tsconfig.json'),
  JSON.stringify({
    extends: '../../tsconfig.json',
    compilerOptions: { noEmit: true, rootDir: '.', declaration: false, sourceMap: false, types: ['node'], lib: ['ES2024', 'DOM'] },
    include: ['*.ts'],
  }),
);

const failures = [];
const tsc = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', join(OUT, 'tsconfig.json')], {
  encoding: 'utf8',
});
if (tsc.status !== 0) {
  for (const b of blocks) {
    const lines = tsc.stdout.split('\n').filter((l) => l.includes(`${b.name}.ts`));
    if (lines.length) failures.push(`${b.where} does not type-check:\n  ${lines.join('\n  ')}`);
  }
  if (!failures.length) failures.push(`tsc failed:\n${tsc.stdout}${tsc.stderr}`);
}

let ran = 0;
for (const b of blocks.filter((x) => x.run)) {
  const js = join(OUT, `${b.name}.mjs`);
  try {
    writeFileSync(js, transformSync(b.code, { loader: 'ts', format: 'esm', target: 'es2022' }).code);
    execFileSync(process.execPath, [js], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe', timeout: 15_000 });
    ran++;
  } catch (e) {
    failures.push(`${b.where} failed when run:\n  ${String(e.stderr || e.message || e).trim().split('\n').slice(0, 6).join('\n  ')}`);
  }
}

console.log(`${blocks.length} blocks type-checked, ${ran} run, ${ignored} ignored, in ${selected.length} files`);
if (failures.length) {
  console.error(`\n${failures.length} problem(s):\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
rmSync(OUT, { recursive: true, force: true });
