import { Err } from '../errors/index.js';
import { Result } from '../result/result.js';
import { type DateTimeProvider, SystemDateTimeProvider } from '../time/date-time-provider.js';
import { monotonicUuidv7 } from '../uuid/index.js';
import type { NewOutboxMessage, OutboxEvent } from './types.js';

/** Error codes of the outbox module. */
export const OutboxErrorCodes = {
  /** The registry has no codec for the message type (Failure). */
  UnknownEventType: 'Outbox.UnknownEventType',
  /** The codec could not read the message content (Failure). */
  InvalidContent: 'Outbox.InvalidContent',
} as const;

/**
 * Creates an event with a new monotonic UUIDv7 `eventId` and `occurredAt` set to now (the id's
 * timestamp, or `clock` when given). Events created in the same millisecond keep their creation
 * order when sorted by `occurredAt`, then `eventId`.
 *
 * ```ts
 * import { createOutboxEvent } from 'tsentials/outbox';
 * const placed = createOutboxEvent('OrderPlaced', { orderId: 'o-1' });
 * console.log(placed.type, placed.orderId); // OrderPlaced o-1
 * ```
 */
export function createOutboxEvent<const TType extends string, TFields extends object>(
  type: TType,
  fields: TFields,
  clock?: DateTimeProvider,
): TFields & OutboxEvent<TType> {
  const eventId = monotonicUuidv7();
  const ms = clock
    ? clock.utcNowMs()
    : Number.parseInt(eventId.slice(0, 8) + eventId.slice(9, 13), 16);
  return { ...fields, eventId, type, occurredAt: new Date(ms) };
}

/** Turns one event type into message content and back. Both default to JSON. */
export interface OutboxEventCodec<E> {
  stringify?(event: E): string;
  /** May throw; the processor treats a throw as a failed attempt. */
  parse?(content: string): E;
}

/** Maps each event `type` to its codec. Build one with {@link createOutboxEventRegistry}. */
export interface OutboxEventRegistry<E extends OutboxEvent = OutboxEvent> {
  /** Registers a type. Throws `TypeError` when the type is already registered. */
  add<T extends E['type']>(type: T, codec?: OutboxEventCodec<Extract<E, { type: T }>>): this;
  has(type: string): boolean;
  /** Throws `TypeError` for an unregistered type. */
  stringify(event: E): string;
  /** Fails with `Outbox.UnknownEventType` or `Outbox.InvalidContent`. */
  parse(type: string, content: string): Result<E>;
}

const defaultParse = (content: string): OutboxEvent => {
  const value = JSON.parse(content) as OutboxEvent;
  return { ...value, occurredAt: new Date(value.occurredAt) };
};

/**
 * Creates an empty event registry. `E` is the union of your event types; the default codec
 * writes the event as JSON and reads `occurredAt` back as a `Date`.
 */
export function createOutboxEventRegistry<
  E extends OutboxEvent = OutboxEvent,
>(): OutboxEventRegistry<E> {
  const codecs = new Map<string, OutboxEventCodec<E>>();
  const registry: OutboxEventRegistry<E> = {
    add(type, codec = {}) {
      if (codecs.has(type))
        throw new TypeError(`Outbox event type '${type}' is already registered.`);
      codecs.set(type, codec as OutboxEventCodec<E>);
      return this;
    },
    has: (type) => codecs.has(type),
    stringify(event) {
      const codec = codecs.get(event.type);
      if (!codec) throw new TypeError(`Outbox event type '${event.type}' is not registered.`);
      return codec.stringify ? codec.stringify(event) : JSON.stringify(event);
    },
    parse(type, content) {
      const codec = codecs.get(type);
      if (!codec) {
        return Result.failure(
          Err.failure(
            OutboxErrorCodes.UnknownEventType,
            `Outbox event type '${type}' is not registered.`,
          ),
        );
      }
      try {
        return Result.success(codec.parse ? codec.parse(content) : (defaultParse(content) as E));
      } catch (e) {
        return Result.failure(
          Err.failure(
            OutboxErrorCodes.InvalidContent,
            `Cannot read the content of a '${type}' message: ${e instanceof Error ? e.message : String(e)}`,
          ),
        );
      }
    },
  };
  return registry;
}

/**
 * Serialises events into messages for {@link OutboxStore.add}: the id is `eventId` and
 * `nextAttemptAt` is now. Throws `TypeError` for an unregistered type.
 */
export function toOutboxMessages<E extends OutboxEvent>(
  events: readonly E[],
  registry: OutboxEventRegistry<E>,
  clock: DateTimeProvider = SystemDateTimeProvider,
): NewOutboxMessage[] {
  const now = clock.utcNowMs();
  return events.map((event) => ({
    id: event.eventId,
    type: event.type,
    content: registry.stringify(event),
    occurredAt: event.occurredAt,
    nextAttemptAt: new Date(now),
  }));
}
