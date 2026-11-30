export type { AbortOptions } from './abort.js';

import { observe as observeInternal } from './abort.js';

export {
  isAbortError,
  isCallerAbort,
  rethrowIfAborted,
  throwIfAborted,
  withAbort,
} from './abort.js';

/**
 * Marks a promise as handled so its rejection is never reported as unhandled.
 *
 * @deprecated Internal helper, exported by mistake. Removed in 6.0 with no replacement; write
 * `promise.then(undefined, () => {})` instead. See docs/MIGRATION-6.md.
 */
export const observe: (promise: PromiseLike<unknown>) => void = observeInternal;
export { maybeToResult, resultToMaybe } from './maybe-bridge.js';
export type { ResultJson, ResultPartition, TraverseOptions, VoidResult } from './result.js';
export { Result, ResultUnwrapError } from './result.js';
export { fromAsync, ResultAsync } from './result-async.js';
export { chain, ResultChain } from './result-chain.js';
export type { ResultSerializer } from './serializer.js';
export { jsonResultSerializer } from './serializer.js';
export type {
  ErrorOfType,
  RecoveredError,
  TypedError,
  TypedResultEqualsOptions,
  TypedResultHandlers,
  TypedResultJson,
  TypedResultJsonCases,
} from './typed-result.js';
export { TypedResult, TypedResultUnwrapError } from './typed-result.js';
