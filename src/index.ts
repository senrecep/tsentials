import * as str from './string/index.js';

// Core error and result types

export {
  append,
  asNonEmptyArray,
  head,
  init,
  isNonEmpty,
  last,
  NonEmptyArray,
  type NonEmptyArray as NonEmptyArrayType,
  prepend,
  type ReadonlyNonEmptyArray,
  tail,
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
export { constant, flip, flow, identity, pipe } from './function/index.js';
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
  MaybeAsync,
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
// The root copies of the string converters are deprecated; 'tsentials/string' is not.
/**
 * "hello world" / "helloWorld" / "hello-world" → "helloWorld"
 *
 * @deprecated Import toCamelCase from 'tsentials/string'. Removed in 5.0.
 */
export const toCamelCase = str.toCamelCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "hello-world"
 *
 * @deprecated Import toKebabCase from 'tsentials/string'. Removed in 5.0.
 */
export const toKebabCase = str.toKebabCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "HELLO_WORLD"
 *
 * @deprecated Import toMacroCase from 'tsentials/string'. Removed in 5.0.
 */
export const toMacroCase = str.toMacroCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "HelloWorld"
 *
 * @deprecated Import toPascalCase from 'tsentials/string'. Removed in 5.0.
 */
export const toPascalCase = str.toPascalCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "hello_world"
 *
 * @deprecated Import toSnakeCase from 'tsentials/string'. Removed in 5.0.
 */
export const toSnakeCase = str.toSnakeCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "Hello World"
 *
 * @deprecated Import toTitleCase from 'tsentials/string'. Removed in 5.0.
 */
export const toTitleCase = str.toTitleCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "Hello-World"
 *
 * @deprecated Import toTrainCase from 'tsentials/string'. Removed in 5.0.
 */
export const toTrainCase = str.toTrainCase;
/**
 * "hello world" / "helloWorld" / "hello-world" → "_helloWorld"
 *
 * @deprecated Import toUnderscoreCamelCase from 'tsentials/string'. Removed in 5.0.
 */
export const toUnderscoreCamelCase = str.toUnderscoreCamelCase;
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
