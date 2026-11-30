/**
 * Marker interface for domain events.
 *
 * @deprecated Declare your own event type, for example `interface DomainEvent { readonly occurredOn: Date }`. Removed in 5.0.
 */
export interface DomainEvent {
  readonly occurredOn: Date;
  /**
   * When the event should be dispatched relative to persistence. Absent means `'post-save'`.
   * Nothing in tsentials reads it; your dispatcher has to.
   */
  readonly timing?: DomainEventTiming;
}

/**
 * Timing of when the domain event should be dispatched relative to persistence.
 *
 * @deprecated Declare your own timing type if your dispatcher needs one; nothing in tsentials reads `timing`. Removed in 5.0.
 */
export type DomainEventTiming = 'pre-save' | 'post-save';
