---
name: tsentials-entity
description: Use when building DDD aggregate roots in TypeScript. createEntityBase() and createEntityBaseWithId() give audit fields and a domain event list, createSoftDeletable() gives soft and hard delete state, and DomainEvent is the event marker type. You compose them as private fields; there is no base class.
---

# tsentials/entity

Building blocks for aggregate roots: audit fields, domain events and soft deletion. Each factory returns a plain object. Keep it in a private field and delegate the members you want to expose.

## When to use

- An entity must record domain events and hand them to a dispatcher after a save.
- An entity needs `createdAt`/`createdBy`/`updatedAt`/`updatedBy` audit fields.
- An entity is soft deleted (and can be restored) instead of removed.

## Import

```ts
import { createEntityBase, createEntityBaseWithId, createSoftDeletable } from 'tsentials/entity';
import type { DomainEvent, DomainEventTiming, EntityBase, EntityBaseWithId, SoftDeletable } from 'tsentials/entity';
import type { CreationAudit, ModificationAudit, FullAudit } from 'tsentials/entity';
```

## Audit fields and domain events

`createEntityBase()` takes no arguments.

```ts
import { createEntityBase, type DomainEvent } from 'tsentials/entity';

interface OrderPlaced extends DomainEvent {
  readonly orderId: string;
}

class Order {
  private readonly base = createEntityBase();

  constructor(readonly id: string) {
    const event: OrderPlaced = { occurredOn: new Date('2025-01-15T10:00:00Z'), orderId: id };
    this.base.raise(event);
  }

  get domainEvents() { return this.base.domainEvents; }
  get createdBy() { return this.base.createdBy; }
  clearDomainEvents() { return this.base.clearDomainEvents(); }
  setCreatedInfo(at: Date, by: string) { this.base.setCreatedInfo(at, by); }
}

const order = new Order('ord-1');
order.setCreatedInfo(new Date('2025-01-15T10:00:00Z'), 'alice');
console.log(order.createdBy); // alice
console.log(order.domainEvents.length); // 1

// Dispatch after the save, then clear. clearDomainEvents returns the removed events.
const dispatched = order.clearDomainEvents();
console.log(dispatched.length, order.domainEvents.length); // 1 0
```

`EntityBase` members: `domainEvents`, `createdAt`, `createdBy`, `updatedAt`, `updatedBy` (getters), plus `raise(event)`, `clearDomainEvents()`, `setCreatedInfo(at, by)` and `setUpdatedInfo(at, by)`.

## Entities with an id

`createEntityBaseWithId<TId>(id?)` adds an `id` getter and `setId(id)`. Reading `id` before it is set throws `Error('Entity ID has not been set.')`.

```ts
import { createEntityBaseWithId } from 'tsentials/entity';

const base = createEntityBaseWithId<string>();
try {
  console.log(base.id);
} catch (e) {
  console.log((e as Error).message); // Entity ID has not been set.
}

base.setId('user-1');
console.log(base.id); // user-1
console.log(createEntityBaseWithId(42).id); // 42
```

## Soft deletion

`createSoftDeletable()` takes no arguments and is independent of `createEntityBase()`.

```ts
import { createSoftDeletable } from 'tsentials/entity';

const soft = createSoftDeletable();

soft.markAsDeleted(new Date('2025-02-01T00:00:00Z'), 'admin');
console.log(soft.isDeleted, soft.deletedBy); // true admin

soft.markAsHardDeleted();
console.log(soft.isHardDeleted); // true

soft.restore();
console.log(soft.isDeleted, soft.isHardDeleted, soft.deletedAt); // false false undefined
```

## DomainEvent

```ts ignore
interface DomainEvent {
  readonly occurredOn: Date;
  readonly timing?: DomainEventTiming; // 'pre-save' | 'post-save'; absent means 'post-save'
}
```

`DomainEvent` only requires `occurredOn`. It has no `type` field, so add your own fields in an interface that extends it. `timing` is a hint for your dispatcher: publish `'pre-save'` events before the save and the rest after it. The library itself does not dispatch events.

## Gotchas

- `domainEvents` is a getter, not a method. It returns a copy, so pushing to it does not change the entity. Use `raise` and `clearDomainEvents`.
- Until `setCreatedInfo` runs, `createdAt` is `new Date(0)` and `createdBy` is `''`. `updatedAt` and `updatedBy` start as `undefined`.
- `raise(null)` or `raise(undefined)` throws `TypeError`. `setCreatedInfo` and `setUpdatedInfo` throw `RangeError` for an invalid `Date` such as `new Date('x')`. Nothing is stored when they throw.
- `markAsDeleted(at, by)` needs both arguments and does not validate the date.
- `markAsHardDeleted()` also sets `isDeleted` to `true`. `restore()` clears all four soft-delete fields.

## Related skills

- `tsentials-time`: inject a `DateTimeProvider` to get the dates you pass to `setCreatedInfo` and `markAsDeleted`.
- `tsentials-mediator`: dispatch requests and run behaviors such as transactions around a save.
