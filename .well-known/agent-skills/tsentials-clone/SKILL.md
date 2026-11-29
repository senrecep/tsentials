---
name: tsentials-clone
description: Use when you need a deep copy. deepClone() copies any value (plain objects, arrays, Date, Map, Set, typed arrays, Error subclasses, URL, circular and shared references) with its own recursive code, so the result is the same on every runtime including React Native / Hermes. Cloneable<T> and cloneArray() cover class instances with custom clone logic.
---

# tsentials/clone

Typed deep copy. `deepClone()` handles data. `Cloneable<T>` handles class instances that must keep their prototype and methods.

## When to use

- Take a snapshot of data before changing it, so the original stays intact.
- Copy class-based domain objects with your own rules (`Cloneable<T>` plus `cloneArray`).

## Import

```ts
import { cloneArray, deepClone } from 'tsentials/clone';
import type { Cloneable } from 'tsentials/clone';
```

## deepClone(value)

```ts
import { deepClone } from 'tsentials/clone';

const original = { user: { id: 1 }, tags: ['admin'], at: new Date(0), seen: new Set([1]) };
const copy = deepClone(original);
copy.tags.push('editor');
console.log(original.tags); // [ 'admin' ]
console.log(copy.at instanceof Date, copy.at !== original.at); // true true

// Circular references are kept.
const node: { name: string; self?: unknown } = { name: 'a' };
node.self = node;
const loop = deepClone(node);
console.log(loop.self === loop); // true

// Errors keep their prototype, message and custom properties.
const err = Object.assign(new TypeError('fail'), { code: 'ERR_X' });
const errCopy = deepClone(err);
console.log(errCopy instanceof TypeError, errCopy.message, errCopy.code); // true fail ERR_X

// Values that cannot be copied degrade instead of throwing.
const fn = () => 42;
const odd = deepClone({ fn, sym: Symbol('x') });
console.log(odd.fn === fn, odd.sym); // true undefined
```

What `deepClone` does per type:

| Input | Result |
|-------|--------|
| Primitives | Returned as is |
| Plain object, class instance | New plain object with the own enumerable string keys copied |
| Array | Deep copy. Holes and non-index own properties (such as a regex match's `index`) are kept |
| `Date`, `RegExp`, `Map`, `Set`, `URL`, `URLSearchParams` | New instance with copied contents |
| `ArrayBuffer`, `DataView`, typed arrays | Buffer copied. Views over one buffer still share one copied buffer |
| `Error` and subclasses | Same prototype; `message`, `name`, `stack`, `cause` and custom own properties copied; constructor not called |
| `Boolean`/`Number`/`String`/`BigInt` wrapper objects | New wrapper with the same value |
| `WeakMap`, `WeakSet` | New empty instance (their contents cannot be read) |
| Functions, `Promise`, `Blob`, `File`, `SharedArrayBuffer` | Same reference |
| Symbol values | `undefined` |
| Symbol keys, an own `__proto__` key | Dropped |

## Cloneable&lt;T&gt; and cloneArray(items)

`cloneArray` calls `.clone()` on every element.

```ts
import { cloneArray, type Cloneable } from 'tsentials/clone';

class Product implements Cloneable<Product> {
  constructor(public name: string, public tags: string[]) {}

  clone(): Product {
    return new Product(this.name, [...this.tags]); // copy nested collections too
  }
}

const products = [new Product('pen', ['office'])];
const working = cloneArray(products);
working[0]?.tags.push('sale');

console.log(products[0]?.tags, working[0]?.tags); // [ 'office' ] [ 'office', 'sale' ]
console.log(working[0] instanceof Product); // true
```

## Gotchas

- A class instance passed to `deepClone` comes back as a plain object: it is no longer `instanceof` the class and loses its methods. Errors are the only exception. Implement `Cloneable<T>` for classes.
- `deepClone` never calls the native `structuredClone`, so the output is the same on Node, browsers and Hermes.
- It throws only on extremely deep nesting (`RangeError` from recursion).
- Types are detected by brand checks, not `Symbol.toStringTag`. An object that fakes `toStringTag` as `'Map'`, or is built with `Object.create(Map.prototype)`, is copied as a plain object. Map, Set, Date, RegExp, buffers, URL and URLSearchParams from another realm (an iframe or a `vm` context) are recognised too. Error, Blob, File and Promise are detected with `instanceof`, so a cross-realm Error comes back as a plain object without its prototype or `message`.
- Inside your own `clone()`, copy nested arrays and objects. A shallow copy shares them with the original.

## Related skills

- `tsentials-entity`: aggregate roots that may implement `Cloneable<T>`.
- `tsentials-json`: `safeJsonStringify` when you need a serialised copy instead.
