# Contributing to tsentials

## Setup

```sh
git clone https://github.com/senrecep/tsentials.git
cd tsentials
npm install
npm run build
npm test
```

You need Node.js 22 or later.

## Project structure

```
src/                     Library source, one folder per module
tests/                   Tests, mirroring src/
docs/                    Guides (Markdown) and the GitHub Pages site
examples/                Runnable example apps (Redis, SQL)
.well-known/agent-skills Agent skills, one SKILL.md per module group
docs7/                   Generated docs site; never edit by hand
scripts/                 Build, package, size and docs checks
```

## Workflow

### Branch names

- `feat/short-description` for a new feature
- `fix/short-description` for a bug fix
- `docs/short-description` for documentation only
- `chore/short-description` for tooling, dependencies or config

### Changes

- Put source in `src/` and tests in the matching file under `tests/`.
- Add tests for every new behaviour.
- When a change alters what an existing API does at runtime, add an entry to [docs/BEHAVIOUR-CHANGES.md](docs/BEHAVIOUR-CHANGES.md).

### Checks

Run these before you open a pull request:

```sh
npm run build        # TypeScript build, must have 0 errors
npm test             # all tests must pass
npm run typecheck
npm run check        # Biome lint and format check of src/ and tests/
```

`npm run lint:fix` fixes lint issues and `npm run format` formats the code.

If you edit README.md, `docs/`, an example README or a SKILL.md:

```sh
npm run check:docs   # type-checks and runs every TypeScript example (needs dist/)
npm run docs7        # regenerates docs7/
```

Doc examples must be complete programs: their own imports from `tsentials/<module>`, defined inputs, and a `console.log` with the expected output as a trailing comment. Use ` ```ts no-run ` for examples that need a network, Redis or a database, and ` ```ts ignore ` only for fragments or type signatures that cannot run.

### Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(result): add flatMap utility method
fix(maybe): handle null in fromTry correctly
docs(readme): update async pipeline examples
chore(deps): upgrade vitest to v3
test(rules): add async rule engine coverage
```

release-please reads these messages. `feat`, `fix`, `perf` and `revert` commits on `main` go into the next release and its CHANGELOG entry. Do not bump the version or edit CHANGELOG.md by hand.

### Pull requests

- One feature or fix per pull request.
- Update the docs when the public API changes.
- Say what changed and why in the description.

## Design rules

A new method or type must:

1. Have a name that says exactly what it does.
2. Be free of side effects, unless it is a `tap` variant.
3. Fit the railway pattern: return a `Result` with structured errors for expected failures.
4. Have an async variant when callers will need one (`foo()` and `fooAsync()`).
5. Be tested.

## Coding conventions

- TypeScript strict mode: `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`.
- ESM only (`"type": "module"`), no CommonJS.
- No `any`. Use generics.
- Return `Result.failure(...)` for expected failures. Throw only for programmer errors, such as a `TypeError` or `RangeError` for an invalid argument.
- Build errors with the `Err` factories (`AppError`), not `new Error(...)`.
- `Result` and `Maybe` are namespaces of static functions, not classes.

## Reporting issues

Include:

- the tsentials version (`npm list tsentials`)
- the Node.js version (`node --version`)
- the TypeScript version (`npx tsc --version`)
- a minimal reproduction

## License

By contributing, you agree that your contributions are licensed under the [MIT License](./LICENSE).
