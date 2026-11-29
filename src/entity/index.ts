/**
 * The whole `tsentials/entity` module is deprecated.
 *
 * @deprecated Declare the fields on your class and keep the events in `readonly events: DomainEvent[] = []` with `pullEvents() { return this.events.splice(0); }`, and use your ORM for audit and soft delete (TypeORM `@CreateDateColumn`/`@DeleteDateColumn`, MikroORM filters, Prisma `@updatedAt`, Drizzle `$onUpdate`). Removed in 5.0.
 * @module
 */
export type { CreationAudit, FullAudit, ModificationAudit } from './audit.js';
export type { DomainEvent, DomainEventTiming } from './domain-event.js';
export type { EntityBase, EntityBaseWithId } from './entity-base.js';
export { createEntityBase, createEntityBaseWithId } from './entity-base.js';
export type { SoftDeletable } from './soft-deletable.js';
export { createSoftDeletable } from './soft-deletable.js';
