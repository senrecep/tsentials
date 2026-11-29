/**
 * Generic discriminated union utility type.
 *
 * IMPORTANT: TypeScript has NATIVE discriminated unions, this utility is for
 * when you need a programmatic, tag-based union over a record of types.
 * For most use cases, prefer native TypeScript union types directly:
 *
 *   type Shape = { kind: 'circle'; radius: number } | { kind: 'rect'; w: number; h: number };
 *
 * Use Union<T> when you want a uniform API for tag dispatch with exhaustiveness checking.
 *
 * @example
 * type PaymentResult = Union<{
 *   success: { transactionId: string };
 *   pending: { estimatedMs: number };
 *   failed: { error: AppError };
 * }>;
 *
 * function toMessage(result: PaymentResult): string {
 *   return Union.match(result, {
 *     success: ({ transactionId }) => `Paid! Ref: ${transactionId}`,
 *     pending: ({ estimatedMs }) => `Pending for ${estimatedMs}ms`,
 *     failed: ({ error }) => `Failed: ${error.description}`,
 *   });
 * }
 *
 * @deprecated Use a native discriminated union such as `{ tag: 'a'; value: A } | { tag: 'b'; value: B }` with a `switch` on `tag`. Removed in 5.0.
 */
export type Union<T extends Record<string, unknown>> = {
  [K in keyof T]: { readonly tag: K; readonly value: T[K] };
}[keyof T];

/**
 * Any tagged value: the shape every Union<T> member conforms to.
 * Used so utilities can infer directly from the union value itself
 * (inferring T back out of Union<T> is not possible for the compiler).
 */
type Tagged = { readonly tag: PropertyKey; readonly value: unknown };

/**
 * Utilities for working with Union<T> values.
 *
 * @deprecated Use a native discriminated union such as `{ tag: 'a'; value: A } | { tag: 'b'; value: B }` with a `switch` on `tag`. Removed in 5.0.
 */
export const Union = {
  /**
   * Creates a tagged union value.
   *
   * @deprecated Write the `{ tag, value }` object literal directly. Removed in 5.0.
   */
  of<T extends Record<string, unknown>, K extends keyof T>(tag: K, value: T[K]): Union<T> {
    return Object.freeze({ tag, value }) as Union<T>;
  },

  /**
   * Exhaustive pattern match over a Union<T>.
   * TypeScript ensures all cases are handled at compile time.
   *
   * @deprecated Use a `switch` on `tag` with a `never` check in the `default` branch, or ts-pattern `match(value).with(...).exhaustive()`. Removed in 5.0.
   */
  match<U extends Tagged, R>(
    union: U,
    handlers: { [K in U['tag']]: (value: Extract<U, { readonly tag: K }>['value']) => R },
  ): R {
    const tag = union.tag as string | symbol;
    // Own properties only: a tag such as 'constructor' must not reach Object.prototype.
    const handler = Object.hasOwn(handlers, tag)
      ? (handlers as Record<string | symbol, (value: unknown) => R>)[tag]
      : undefined;
    if (handler === undefined) throw new Error(`Unhandled union tag: ${String(union.tag)}`);
    return handler(union.value);
  },

  /**
   * Type guard: checks if the union has a specific tag.
   *
   * @deprecated Compare `value.tag === tag`, which narrows the union the same way. Removed in 5.0.
   */
  is<U extends Tagged, K extends U['tag']>(
    union: U,
    tag: K,
  ): union is Extract<U, { readonly tag: K }> {
    return union.tag === tag;
  },

  /**
   * Extracts the value for a specific tag, throws otherwise.
   *
   * @deprecated Narrow with `value.tag === tag` and read `value.value`. Removed in 5.0.
   */
  get<U extends Tagged, K extends U['tag']>(
    union: U,
    tag: K,
  ): Extract<U, { readonly tag: K }>['value'] {
    if (union.tag !== tag) {
      throw new Error(`Expected union tag '${String(tag)}' but got '${String(union.tag)}'.`);
    }
    return union.value as Extract<U, { readonly tag: K }>['value'];
  },

  /**
   * Partitions a Union array into two groups by their tags.
   * Items with tags other than leftTag or rightTag are discarded.
   *
   * @example
   * type Shape = Union<{ circle: { r: number }; rect: { w: number; h: number } }>;
   * const shapes: Shape[] = [
   *   { tag: 'circle', value: { r: 5 } },
   *   { tag: 'rect', value: { w: 3, h: 4 } },
   * ];
   * const { lefts, rights } = Union.partition(shapes, 'circle', 'rect');
   * // lefts: Array<{ r: number }>
   * // rights: Array<{ w: number; h: number }>
   *
   * @deprecated Use `items.filter((i) => i.tag === tag).map((i) => i.value)` once per tag, since `partition` returns the unwrapped values. Removed in 5.0.
   */
  partition<U extends Tagged, K1 extends U['tag'], K2 extends U['tag']>(
    items: ReadonlyArray<U>,
    leftTag: K1,
    rightTag: K2,
  ): {
    lefts: Array<Extract<U, { readonly tag: K1 }>['value']>;
    rights: Array<Extract<U, { readonly tag: K2 }>['value']>;
  } {
    const lefts: Array<Extract<U, { readonly tag: K1 }>['value']> = [];
    const rights: Array<Extract<U, { readonly tag: K2 }>['value']> = [];
    for (const item of items) {
      if (item.tag === leftTag) lefts.push(item.value as Extract<U, { readonly tag: K1 }>['value']);
      else if (item.tag === rightTag)
        rights.push(item.value as Extract<U, { readonly tag: K2 }>['value']);
    }
    return { lefts, rights };
  },

  /**
   * Groups a Union array by tag into a partial record.
   * Each key in the result contains values for that tag.
   *
   * @example
   * const groups = Union.groupBy(shapes);
   * groups.circle // Array<{ r: number }>
   * groups.rect   // Array<{ w: number; h: number }>
   *
   * @deprecated Use `Object.groupBy(items, (i) => i.tag)` and map each group with `.map((i) => i.value)`, since `groupBy` returns the unwrapped values. Removed in 5.0.
   */
  groupBy<U extends Tagged>(
    items: ReadonlyArray<U>,
  ): { [K in U['tag']]?: Array<Extract<U, { readonly tag: K }>['value']> } {
    // A Map plus Object.fromEntries keeps tags like '__proto__' or 'constructor' as own keys.
    const groups = new Map<PropertyKey, Array<unknown>>();
    for (const item of items) {
      const group = groups.get(item.tag);
      if (group === undefined) groups.set(item.tag, [item.value]);
      else group.push(item.value);
    }
    return Object.fromEntries(groups) as {
      [K in U['tag']]?: Array<Extract<U, { readonly tag: K }>['value']>;
    };
  },
} as const;
