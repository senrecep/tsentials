# Golden wire vectors

These files hold fixed inputs and the exact outputs that other systems read: error JSON and type ordinals, HTTP status mapping, `Retry-After` parsing, enum wire names, UUIDv5, idempotency keys and problem+json bodies. `vectors.test.ts` checks the library against them.

A vector change is a wire-format change. Clients, servers and stored records written by an earlier version may no longer agree with the new output. Change a vector only on purpose, and add an entry to `docs/BEHAVIOUR-CHANGES.md` in the same change.

| File                    | What it freezes                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `error-types.json`      | `ErrorType` names and numeric values, `Err.toJSON` and `Err.fromJSON`               |
| `http-status.json`      | `errorTypeToHttpStatus` and `httpStatusToErrorType`                                 |
| `retry-after.json`      | `parseRetryAfter` and the `retryAfterMs` metadata of a response, with a fixed clock |
| `enums.json`            | `defineEnum` wire names and values for a sample enum                                |
| `uuidv5.json`           | `uuidv5` for the standard namespaces                                                |
| `idempotency-keys.json` | `idempotencyKeys.for`, `idempotencyKeys.fromMessage` and `idempotencyStorageKey`    |
| `problem-details.json`  | `toProblemDetails` bodies for fixed error lists                                     |

`tests/idempotency/fixtures/key-vectors.json` is the full idempotency key specification with more cases, checked by `tests/idempotency/keys.test.ts`.
