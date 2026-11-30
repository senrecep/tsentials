---
name: tsentials-tree
description: Use when modelling recursive hierarchies such as categories, comment threads or org charts. Tree<T> with of/leaf construction, map/filter/fold, find/findAll search, toArray/toArrayWithDepth flattening, and drawTree pretty printing. Safe on very deep trees.
---

# tsentials/tree

Use `Tree<T>` for nested data where parent-child links matter. A tree is a plain object: `{ value: T; forest: ReadonlyArray<Tree<T>> }`.

```ts
import { drawTree, Tree } from 'tsentials/tree'; // Tree is both the type and the namespace
```

## Build and query

```ts
import { Tree } from 'tsentials/tree';

const t = Tree.of('Electronics', [
  Tree.of('Phones', [Tree.leaf('iPhone'), Tree.leaf('Android')]),
  Tree.leaf('Laptops'),
]);

console.log(Tree.root(t), Tree.size(t), Tree.isLeaf(t)); // Electronics 5 false
console.log(Tree.children(t).map(Tree.root)); // [ 'Phones', 'Laptops' ]
console.log(Tree.toArray(t)); // [ 'Electronics', 'Phones', 'iPhone', 'Android', 'Laptops' ]
console.log(Tree.toArrayWithDepth(t)[2]); // { value: 'iPhone', depth: 2 }
console.log(Tree.find(t, (v) => v.startsWith('A'))?.value); // Android
console.log(Tree.findAll(t, (v) => v.length > 6).map(Tree.root)); // [ 'Electronics', 'Android', 'Laptops' ]
```

## Transform and fold

`filter` keeps a node when it matches or when any descendant matches. `fold` reduces bottom-up: each node gets its value and its children's results.

```ts
import { Tree } from 'tsentials/tree';

const t = Tree.of(1, [Tree.of(2, [Tree.leaf(3)]), Tree.leaf(4)]);

console.log(Tree.toArray(Tree.map(t, (n) => n * 10))); // [ 10, 20, 30, 40 ]
console.log(Tree.toArray(Tree.filter(t, (n) => n === 3) ?? Tree.leaf(0))); // [ 1, 2, 3 ]
console.log(Tree.fold(t, (n, kids: readonly number[]) => n + kids.reduce((a, b) => a + b, 0))); // 10
```

## drawTree

```ts
import { drawTree, Tree } from 'tsentials/tree';

const t = Tree.of('root', [Tree.of('a', [Tree.leaf('a1')]), Tree.leaf('b')]);
console.log(drawTree(t, (v) => v.toUpperCase()));
// ROOT
// ├── A
// │   └── A1
// └── B
```

## Gotchas

- `find` returns `Tree<T> | null` (the node, not the value). `findAll` returns nodes too.
- `filter` returns `null` when nothing matches.
- `map`, `find`, `findAll`, `toArray` and `toArrayWithDepth` visit in pre-order. `fold` and `filter` work post-order.
- Every function uses an explicit stack instead of recursion. A tree 100,000 levels deep does not overflow the call stack.
- `drawTree` uses `String(value)` unless you pass a `show` function. Multi-line values stay indented under their node.

## Related

- `tsentials-array`: flat collections with a non-empty guarantee.
- `tsentials-record`: plain object utilities.
