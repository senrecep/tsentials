# Benchmarks

`npm run bench` builds the package and runs `benchmarks/*.bench.ts` with `vitest bench`. The benchmarks import the built package (`tsentials/...` resolves to `dist/`), and Node loads it without the test runner's transforms.

The numbers below are indicative. They come from one run on one machine and change with the machine, the Node version and the load. They are not a CI gate. Use them to spot a large regression in your own before and after runs on the same machine.

Machine: AMD Ryzen 5 5600 (6 cores, 12 threads), 62 GB RAM, Linux, Node 26.13.1, vitest 5.1.0.

| Benchmark | Operations per second | Mean time |
|-----------|----------------------:|----------:|
| Result pipeline: `then`/`map`/`ensure`, 5 steps, success | 2,065,886 | 0.5 µs |
| Result pipeline: same steps, fails at step 1 | 1,047,280 | 1.0 µs |
| `Result.traverse`, 1000 items | 25,877 | 39 µs |
| Plain `for` loop over the same 1000 items | 26,011 | 39 µs |
| `Validator.validate`, nested object with 10 items | 439,934 | 2.4 µs |
| `deepClone`, nested record with 20 items | 31,415 | 32 µs |
| `safeJsonParse`, 1 KB document | 104,372 | 9.7 µs |
| `JSON.parse`, same document | 182,727 | 5.5 µs |
| `uuidv7` | 557,742 | 1.9 µs |
| `monotonicUuidv7` | 556,725 | 1.9 µs |
| `keysetPaginate`, 10,000 items, first page of 50 | 210 | 4.8 ms |
| `keysetPaginate`, 10,000 items, page after a cursor | 194 | 5.2 ms |
| `toProblemDetails`, three errors | 1,927,780 | 0.5 µs |

`keysetPaginate` filters and sorts the whole array on every call. For large data sets, page in the database with `planKeysetPage` and `keysetPredicateToSql`.
