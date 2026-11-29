/**
 * The whole `tsentials/union` module is deprecated.
 *
 * @deprecated Use a native discriminated union such as `{ tag: 'a'; value: A } | { tag: 'b'; value: B }` with a `switch` on `tag`. Removed in 5.0.
 * @module
 */
export { Union } from './union.js';
