import type { AppError } from './app-error.js';
import { ErrorMetadata } from './error-metadata.js';

/** Options of {@link groupErrorsByField}. */
export interface GroupErrorsByFieldOptions {
  /**
   * Renames each segment of a field path, such as `toCamelCase`. `items[0].sku` calls it with
   * `items` and `sku` and keeps `[0]`. A code used as a key is not renamed.
   */
  readonly naming?: ((segment: string) => string) | undefined;
}

/**
 * Groups the descriptions of errors by field: the `field` metadata
 * ({@link ErrorMetadata.getField}) or, when an error has none, its code. Keys and descriptions
 * keep the order of the errors.
 */
export function groupErrorsByField(
  errors: readonly AppError[],
  options: GroupErrorsByFieldOptions = {},
): Record<string, string[]> {
  const { naming } = options;
  // A Map, so a key such as `__proto__` is an own key of the result.
  const groups = new Map<string, string[]>();
  for (const error of errors) {
    const field = ErrorMetadata.getField(error.metadata);
    const key =
      field === undefined || naming === undefined
        ? (field ?? error.code)
        : field
            .split('.')
            .map((segment) => segment.replace(/^[^[]+/, (name) => naming(name)))
            .join('.');
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [error.description]);
    else list.push(error.description);
  }
  return Object.fromEntries(groups);
}
