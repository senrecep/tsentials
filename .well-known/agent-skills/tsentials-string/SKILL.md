---
name: tsentials-string
description: Use when converting string casing with toPascalCase/toCamelCase/toKebabCase/toSnakeCase/toMacroCase/toTrainCase/toTitleCase/toUnderscoreCamelCase. Word splitting is Unicode aware and handles case changes, uppercase runs like "XMLParser", digit runs, and any punctuation or whitespace.
---

# tsentials/string

Use it to convert names between conventions. Every function takes one string, accepts any input casing, and returns a new string.

Import from `tsentials/string`. The same functions exported from the root `tsentials` entry are deprecated and will be removed in 5.0.

## API

```ts
import {
  toCamelCase,
  toKebabCase,
  toMacroCase,
  toPascalCase,
  toSnakeCase,
  toTitleCase,
  toTrainCase,
  toUnderscoreCamelCase,
} from 'tsentials/string';

console.log(toPascalCase('hello-world')); // HelloWorld
console.log(toCamelCase('hello-world')); // helloWorld
console.log(toKebabCase('helloWorld')); // hello-world
console.log(toSnakeCase('helloWorld')); // hello_world
console.log(toMacroCase('helloWorld')); // HELLO_WORLD
console.log(toTrainCase('hello_world')); // Hello-World
console.log(toTitleCase('helloWorld')); // Hello World
console.log(toUnderscoreCamelCase('helloWorld')); // _helloWorld
```

## How words are split

```ts
import { toKebabCase, toMacroCase, toSnakeCase } from 'tsentials/string';

// Any character that is not a letter, combining mark or digit separates words and is dropped
console.log(toSnakeCase('foo.bar/baz')); // foo_bar_baz
// An uppercase or titlecase letter starts a word, in any script
console.log(toKebabCase('überÄpfel')); // über-äpfel
// A digit run is its own word
console.log(toSnakeCase('Hello123World')); // hello_123_world
// An uppercase run splits before its last capital when a lowercase letter follows
console.log(toSnakeCase('XMLParser'), toSnakeCase('userIDs')); // xml_parser user_i_ds
// Letters without case (CJK, Thai, Hebrew) stay inside the word
console.log(toSnakeCase('user用户Name')); // user用户_name
// Case mapping is toUpperCase/toLowerCase
console.log(toMacroCase('straße')); // STRASSE
```

## Gotchas

- `"userIDs"` becomes `user_i_ds`, because `Ds` reads as a new capitalized word. Write `userIds` if you want `user_ids`.
- There is no options object and no locale handling.
- An input with no letters or digits gives an empty result: `toCamelCase('--')` is `""`, and `toUnderscoreCamelCase('')` is `"_"`.

## Related

- `tsentials-enums`: has its own wire-name policies (`naming`) for enum members.
