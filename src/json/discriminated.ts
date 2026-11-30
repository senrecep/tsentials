import { Err } from '../errors/app-error.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';
import { isJsonObject } from './json-guards.js';
import type { JsonObject } from './json-types.js';
import { safeJsonParse } from './json-utils.js';

/**
 * The plain discriminated union for a map of variant name → variant fields:
 * each member is `{ type: K } & T[K]`, so a `switch (value.type)` narrows it.
 *
 * @example
 * type Shapes = { circle: { radius: number }; rect: { w: number; h: number } };
 * type Shape = Discriminated<Shapes>;
 * // { type: 'circle'; radius: number } | { type: 'rect'; w: number; h: number }
 */
export type Discriminated<T> = {
  // A numeric variant key is a string at runtime, so `type` is its string form.
  [K in keyof T & (string | number)]: { type: `${K}` } & T[K];
}[keyof T & (string | number)];

/** How one variant is read from and written to JSON. */
export interface DiscriminatedVariant<V> {
  /** The discriminator value on the wire. Defaults to the variant name. */
  readonly wire?: string | undefined;
  /** Other discriminator values accepted by `decode`. `encode` always writes `wire`. */
  readonly aliases?: readonly string[] | undefined;
  /**
   * Builds the variant from the object's fields (the discriminator property removed).
   * Return a plain object: the decoded value is a copy of its own fields plus `type`,
   * so a class instance loses its prototype, methods and getters.
   */
  readonly decode: (fields: JsonObject) => Result<V>;
  /**
   * Writes the variant's fields. Defaults to copying its own fields except `type`,
   * which suits JSON-shaped fields only: give an `encode` for a variant with a
   * `Date`, `bigint`, `undefined`, `Map` or class instance field.
   */
  readonly encode?: ((value: V) => JsonObject) | undefined;
}

/** The spec passed to {@link defineDiscriminated}. */
export interface DiscriminatedSpec<T> {
  /** Used in error descriptions. */
  readonly name: string;
  /** The discriminator property on the wire. Default `'$type'`. */
  readonly property?: string | undefined;
  readonly variants: { readonly [K in keyof T]: DiscriminatedVariant<T[K]> };
}

/** The codec returned by {@link defineDiscriminated}. */
export interface DiscriminatedDefinition<T> {
  readonly name: string;
  readonly property: string;
  /** The primary wire name of every variant, in declaration order. */
  readonly wireNames: readonly string[];
  /** Reads an already parsed JSON value. */
  decode(json: unknown): Result<Discriminated<T>>;
  /** Parses JSON text, then decodes it. */
  parse(text: string): Result<Discriminated<T>>;
  /** Writes `{ [property]: wire, ...fields }`. */
  encode(value: Discriminated<T>): JsonObject;
}

type AnyVariant = DiscriminatedVariant<object>;

const withoutKey = (obj: object, key: string): JsonObject =>
  // fromEntries defines own properties, so a '__proto__' key stays data.
  Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

/**
 * Defines a codec for polymorphic JSON objects that carry their variant name in
 * a discriminator property (default `'$type'`). Matching is case-sensitive.
 *
 * Decode failures (all Validation): `Json.NotAnObject`, `Json.MissingDiscriminator`,
 * `Json.UnknownDiscriminator` (lists the allowed values), or the variant decoder's own errors.
 *
 * Variant fields must not include `type`; the decoded value sets it to the variant name.
 *
 * @throws {TypeError} when there are no variants or a wire name or alias repeats.
 *   `encode` throws `TypeError` for a value whose `type` is not a variant name.
 */
export function defineDiscriminated<
  T extends { [K in keyof T]: object & { readonly type?: never } },
>(spec: DiscriminatedSpec<T>): DiscriminatedDefinition<T> {
  const { name } = spec;
  const property = spec.property ?? '$type';
  const variants = spec.variants as unknown as Record<string, AnyVariant>;
  const byWire = new Map<string, string>();
  const wireOf = new Map<string, string>();

  for (const [key, variant] of Object.entries(variants)) {
    const wire = variant.wire ?? key;
    wireOf.set(key, wire);
    for (const value of [wire, ...(variant.aliases ?? [])]) {
      if (byWire.has(value)) {
        throw new TypeError(
          `Discriminated '${name}' uses the discriminator value '${value}' twice.`,
        );
      }
      byWire.set(value, key);
    }
  }
  if (wireOf.size === 0)
    throw new TypeError(`Discriminated '${name}' must define at least one variant.`);

  const wireNames = Object.freeze([...wireOf.values()]);
  const fail = (code: string, description: string) =>
    R.failure<Discriminated<T>>(Err.validation(code, description));

  const decode = (json: unknown): Result<Discriminated<T>> => {
    if (!isJsonObject(json)) return fail('Json.NotAnObject', `${name} JSON must be an object.`);
    const tag = json[property];
    if (typeof tag !== 'string') {
      return fail(
        'Json.MissingDiscriminator',
        `${name} JSON needs a string '${property}' property.`,
      );
    }
    const key = byWire.get(tag);
    if (key === undefined) {
      return fail(
        'Json.UnknownDiscriminator',
        `Unknown ${name} '${property}' value '${tag}'. Allowed: ${wireNames.join(', ')}.`,
      );
    }
    const decoded = (variants[key] as AnyVariant).decode(withoutKey(json, property));
    return decoded.ok
      ? R.success({ ...decoded.value, type: key } as unknown as Discriminated<T>)
      : (decoded as Result<never>);
  };

  return Object.freeze({
    name,
    property,
    wireNames,
    decode,
    parse: (text: string) => R.then(safeJsonParse(text), decode),
    encode: (value: Discriminated<T>): JsonObject => {
      const key = (value as { type: string }).type;
      const wire = wireOf.get(key);
      if (wire === undefined) {
        throw new TypeError(`Discriminated '${name}' has no variant '${key}'.`);
      }
      const encode = (variants[key] as AnyVariant).encode;
      const fields = encode ? encode(value) : withoutKey(value, 'type');
      return { [property]: wire, ...withoutKey(fields, property) };
    },
  });
}
