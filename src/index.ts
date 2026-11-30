// Core error and result types

export {
  asNonEmptyArray,
  head,
  isNonEmpty,
  last,
  NonEmptyArray,
  type ReadonlyNonEmptyArray,
} from './array/index.js';
export type { Cloneable } from './clone/cloneable.js';
export { cloneArray, deepClone } from './clone/cloneable.js';
export { Eq } from './eq/index.js';
export type {
  AppError,
  ConflictError,
  DomainKindError,
  FailureError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  UnexpectedError,
  UnknownError,
  ValidationError,
} from './errors/app-error.js';
export { Err, errorTypeToHttpStatus } from './errors/app-error.js';
export { DomainError } from './errors/domain-error.js';
export { ErrorMetadata } from './errors/error-metadata.js';
export { ErrorType } from './errors/error-type.js';
export { constant, flow, identity, pipe } from './function/index.js';
export { fetchResult, responseToResult } from './http/fetch-result.js';
// HTTP utilities
export { HttpCodes } from './http/http-codes.js';
export { RequestBuilder } from './http/request-builder.js';
export {
  httpStatusToError,
  httpStatusToErrorType,
  problemDetailsToErrors,
} from './http/status-mapper.js';
export type {
  Discriminated,
  DiscriminatedDefinition,
  DiscriminatedSpec,
  DiscriminatedVariant,
  Json,
  JsonArray,
  JsonObject,
  JsonPrimitive,
} from './json/index.js';
// JSON utilities
export {
  defineDiscriminated,
  isJson,
  isJsonArray,
  isJsonObject,
  isJsonPrimitive,
  parseAndValidate,
  safeJsonParse,
  safeJsonStringify,
} from './json/index.js';
// Maybe monad
export {
  asMaybe,
  choose,
  Maybe,
  tryFind,
  tryFirst,
  tryLast,
} from './maybe/index.js';
export { Ord, type Ordering } from './ord/index.js';
export type { AbortOptions } from './result/abort.js';
export {
  isAbortError,
  isCallerAbort,
  rethrowIfAborted,
  throwIfAborted,
  withAbort,
} from './result/abort.js';
export { maybeToResult, resultToMaybe } from './result/maybe-bridge.js';
export type { ResultJson, ResultPartition, VoidResult } from './result/result.js';
// Result pattern (railway-oriented programming)
export { Result, ResultUnwrapError } from './result/result.js';
export { fromAsync, ResultAsync } from './result/result-async.js';
export { chain, ResultChain } from './result/result-chain.js';
// Rule engine
export type { AsyncRule, Rule, TypedAsyncRule, TypedRule } from './rules/rule.js';
export { RuleEngine } from './rules/rule-engine.js';
export type { DateTimeProvider } from './time/date-time-provider.js';
export { createFakeDateTimeProvider, SystemDateTimeProvider } from './time/date-time-provider.js';
export { drawTree, Tree } from './tree/index.js';

import type { NonEmptyArray } from './array/index.js';
import type { Eq } from './eq/index.js';
import type { Ord } from './ord/index.js';
import type { Tree } from './tree/index.js';

/** @deprecated Use `NonEmptyArray`, which names the type and the namespace. Removed in 6.0; see docs/MIGRATION-6.md. */
export type NonEmptyArrayType<T> = NonEmptyArray<T>;
/** @deprecated Use `Eq`, which names the type and the namespace. Removed in 6.0; see docs/MIGRATION-6.md. */
export type EqType<T> = Eq<T>;
/** @deprecated Use `Ord`, which names the type and the namespace. Removed in 6.0; see docs/MIGRATION-6.md. */
export type OrdType<T> = Ord<T>;
/** @deprecated Use `Tree`, which names the type and the namespace. Removed in 6.0; see docs/MIGRATION-6.md. */
export type TreeType<T> = Tree<T>;
