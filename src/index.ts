// Core error and result types

export {
  asNonEmptyArray,
  head,
  isNonEmpty,
  last,
  NonEmptyArray,
  type NonEmptyArray as NonEmptyArrayType,
  type ReadonlyNonEmptyArray,
} from './array/index.js';
export type { Cloneable } from './clone/cloneable.js';
export { cloneArray, deepClone } from './clone/cloneable.js';
export { Eq, type Eq as EqType } from './eq/index.js';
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
export { Ord, type Ord as OrdType, type Ordering } from './ord/index.js';
export type { AbortOptions } from './result/abort.js';
export {
  isAbortError,
  isCallerAbort,
  rethrowIfAborted,
  throwIfAborted,
  withAbort,
} from './result/abort.js';
export { maybeToResult, resultToMaybe } from './result/maybe-bridge.js';
export type { VoidResult } from './result/result.js';
// Result pattern (railway-oriented programming)
export { Result, ResultUnwrapError } from './result/result.js';
export { fromAsync, ResultAsync } from './result/result-async.js';
export { chain, ResultChain } from './result/result-chain.js';
// Rule engine
export type { AsyncRule, Rule, TypedAsyncRule, TypedRule } from './rules/rule.js';
export { RuleEngine } from './rules/rule-engine.js';
export type { DateTimeProvider } from './time/date-time-provider.js';
export { createFakeDateTimeProvider, SystemDateTimeProvider } from './time/date-time-provider.js';
export { drawTree, Tree, type Tree as TreeType } from './tree/index.js';
export type { UuidBase64UrlOptions, UuidByteOrder } from './uuid/index.js';
export {
  createUuidv5,
  monotonicUuidv7,
  sqlServerUuid,
  UuidNamespaces,
  uuidFromBase64Url,
  uuidToBase64Url,
  uuidv5,
  uuidv7,
} from './uuid/index.js';
