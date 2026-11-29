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
export type {
  /** @deprecated Declare the audit fields on your class, or use your ORM's audit columns. Removed in 5.0. */
  CreationAudit,
  /** @deprecated Declare the audit fields on your class, or use your ORM's audit columns. Removed in 5.0. */
  FullAudit,
  /** @deprecated Declare the audit fields on your class, or use your ORM's audit columns. Removed in 5.0. */
  ModificationAudit,
} from './entity/audit.js';
// Entity / DDD base classes (deprecated, removed in 5.0)
export type {
  /** @deprecated Declare your own event type, for example `interface DomainEvent { readonly occurredOn: Date }`. Removed in 5.0. */
  DomainEvent,
  /** @deprecated Declare your own event type, for example `interface DomainEvent { readonly occurredOn: Date }`. Removed in 5.0. */
  DomainEventTiming,
} from './entity/domain-event.js';
export type {
  /** @deprecated Declare the fields on your class, keep events in `readonly events: DomainEvent[] = []` with `pullEvents() { return this.events.splice(0); }`, and use your ORM for audit and soft delete. Removed in 5.0. */
  EntityBase,
  /** @deprecated Declare the fields on your class, keep events in `readonly events: DomainEvent[] = []` with `pullEvents() { return this.events.splice(0); }`, and use your ORM for audit and soft delete. Removed in 5.0. */
  EntityBaseWithId,
} from './entity/entity-base.js';
export {
  /** @deprecated Declare the fields on your class, keep events in `readonly events: DomainEvent[] = []` with `pullEvents() { return this.events.splice(0); }`, and use your ORM for audit and soft delete. Removed in 5.0. */
  createEntityBase,
  /** @deprecated Declare the fields on your class, keep events in `readonly events: DomainEvent[] = []` with `pullEvents() { return this.events.splice(0); }`, and use your ORM for audit and soft delete. Removed in 5.0. */
  createEntityBaseWithId,
} from './entity/entity-base.js';
export type {
  /** @deprecated Declare `deletedAt` and `deletedBy` fields on your class, or use your ORM's soft delete. Removed in 5.0. */
  SoftDeletable,
} from './entity/soft-deletable.js';
export {
  /** @deprecated Declare `deletedAt` and `deletedBy` fields on your class, or use your ORM's soft delete. Removed in 5.0. */
  createSoftDeletable,
} from './entity/soft-deletable.js';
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
export {
  /** @deprecated Use plain `(value) => boolean` functions and type guards, combined with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0. */
  Predicate,
  /** @deprecated Use plain `(value) => boolean` functions and type guards, combined with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0. */
  type Predicate as PredicateType,
  /** @deprecated Use plain `(value) => boolean` functions and type guards, combined with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0. */
  type Refinement,
} from './predicate/index.js';
export {
  /** @deprecated Use the native `Object` functions (`Object.keys`, `Object.entries`, `Object.fromEntries`, `Object.hasOwn`, `Object.groupBy`) and spread syntax. Removed in 5.0. */
  Record,
} from './record/index.js';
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
export {
  /** @deprecated Return `Result<{ value: T; warnings: AppError[] }>` for partial success, or use `These` from fp-ts when you need lawful These semantics. Removed in 5.0. */
  These,
  /** @deprecated Return `Result<{ value: T; warnings: AppError[] }>` for partial success, or use `These` from fp-ts when you need lawful These semantics. Removed in 5.0. */
  type These as TheseType,
} from './these/index.js';
export type { DateTimeProvider } from './time/date-time-provider.js';
export { createFakeDateTimeProvider, SystemDateTimeProvider } from './time/date-time-provider.js';
export { drawTree, Tree, type Tree as TreeType } from './tree/index.js';
// Utilities
export {
  /** @deprecated Use a native discriminated union with a `switch` on `tag` and a `never` check. Removed in 5.0. */
  Union,
} from './union/union.js';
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
