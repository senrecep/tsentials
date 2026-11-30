import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { test } from 'vitest';

const items = Array.from({ length: 1_000 }, (_, i) => i);
const parse = (n: number): Result<number> =>
  n >= 0 ? Result.success(n * 2) : Result.failure(Err.validation('n.Negative', 'n < 0'));

test('Result pipeline', async ({ bench }) => {
  await bench.compare(
    bench('then/map/ensure chain (5 steps, success)', () => {
      let r = Result.success(1);
      r = Result.then(r, parse);
      r = Result.map(r, (n) => n + 1);
      r = Result.then(r, parse);
      r = Result.map(r, (n) => n + 1);
      Result.ensure(r, (n) => n > 0, Err.validation('n.Zero', 'n is 0'));
    }),
    bench('then/map/ensure chain (5 steps, fails at step 1)', () => {
      let r = Result.success(-1);
      r = Result.then(r, parse);
      r = Result.map(r, (n) => n + 1);
      r = Result.then(r, parse);
      r = Result.map(r, (n) => n + 1);
      Result.ensure(r, (n) => n > 0, Err.validation('n.Zero', 'n is 0'));
    }),
  );
});

test('Result.traverse vs a plain loop (1000 items)', async ({ bench }) => {
  await bench.compare(
    bench('Result.traverse', () => {
      Result.traverse(items, parse);
    }),
    bench('plain loop', () => {
      const out: number[] = [];
      for (const n of items) {
        const r = parse(n);
        if (!r.ok) return;
        out.push(r.value);
      }
    }),
  );
});
