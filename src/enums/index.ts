import * as naming from './naming.js';

export type {
  DefineEnumOptions,
  EnumDefinition,
  EnumFormat,
  EnumMember,
  EnumMemberInfo,
  EnumMemberOptions,
  EnumParseMode,
  EnumParseOptions,
  EnumUnknownValueHandling,
  EnumValueError,
} from './enum-definition.js';
export { defineEnum, enumValueErrorToAppError } from './enum-definition.js';
export type { EnumNaming } from './naming.js';

// The naming helpers stay in use inside defineEnum; only their public exports are deprecated.
/**
 * Converts a member name to its wire name.
 *
 * @deprecated Read wire names from the enum: `MyEnum.format(member)` or `MyEnum.wireNames`. Removed in 5.0.
 */
export const convertEnumName = naming.convertEnumName;
/**
 * Lower-cases the leading uppercase run of a member name (camelCase wire name).
 *
 * @deprecated Pick the wire-name policy with `defineEnum`'s `naming` option. Removed in 5.0.
 */
export const toCamelCaseName = naming.toCamelCaseName;
/**
 * Splits a member name into separated words (UTF-16 code units).
 *
 * @deprecated Pick the wire-name policy with `defineEnum`'s `naming` option. Removed in 5.0.
 */
export const toSeparated = naming.toSeparated;
