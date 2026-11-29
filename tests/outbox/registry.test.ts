import {
  createOutboxEvent,
  createOutboxEventRegistry,
  OutboxErrorCodes,
  type OutboxEvent,
  toOutboxMessages,
} from '../../src/outbox/index.js';
import { createFakeDateTimeProvider } from '../../src/time/index.js';

type Placed = OutboxEvent<'OrderPlaced'> & { orderId: string };
type Shipped = OutboxEvent<'OrderShipped'> & { carrier: string };

describe('createOutboxEvent', () => {
  it('sets a UUIDv7 id and occurredAt from the clock', () => {
    const clock = createFakeDateTimeProvider(new Date('2026-03-01T10:00:00Z'));
    const e = createOutboxEvent('OrderPlaced', { orderId: 'o-1' }, clock);
    expect(e.type).toBe('OrderPlaced');
    expect(e.orderId).toBe('o-1');
    expect(e.occurredAt.toISOString()).toBe('2026-03-01T10:00:00.000Z');
    expect(e.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(createOutboxEvent('X', {}).eventId).not.toBe(e.eventId);
  });

  it('keeps the creation order of events created in one millisecond', () => {
    const events = Array.from({ length: 1000 }, (_, n) => createOutboxEvent('X', { n }));
    const sorted = [...events].sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || (a.eventId < b.eventId ? -1 : 1),
    );
    expect(sorted.map((e) => e.n)).toEqual(events.map((e) => e.n));
    const clock = createFakeDateTimeProvider(new Date('2026-03-01T10:00:00Z'));
    const fixed = Array.from({ length: 1000 }, (_, n) => createOutboxEvent('X', { n }, clock));
    expect(fixed.every((e, i) => i === 0 || (fixed[i - 1] as typeof e).eventId < e.eventId)).toBe(
      true,
    );
  });

  it('takes occurredAt from the eventId timestamp without a clock', () => {
    const e = createOutboxEvent('X', {});
    const ms = Number.parseInt(e.eventId.slice(0, 8) + e.eventId.slice(9, 13), 16);
    expect(e.occurredAt.getTime()).toBe(ms);
  });
});

describe('createOutboxEventRegistry', () => {
  it('round-trips an event through the default JSON codec', () => {
    const registry = createOutboxEventRegistry<Placed | Shipped>().add('OrderPlaced');
    const event = createOutboxEvent('OrderPlaced', { orderId: 'o-1' });
    const parsed = registry.parse('OrderPlaced', registry.stringify(event));
    expect(parsed.ok && parsed.value).toEqual(event);
    expect(parsed.ok && parsed.value.occurredAt).toBeInstanceOf(Date);
    expect(registry.has('OrderPlaced')).toBe(true);
    expect(registry.has('OrderShipped')).toBe(false);
  });

  it('uses a custom codec', () => {
    const registry = createOutboxEventRegistry<Shipped>().add('OrderShipped', {
      stringify: (e) => e.carrier,
      parse: (content) => ({
        eventId: 'e',
        type: 'OrderShipped',
        occurredAt: new Date(0),
        carrier: content,
      }),
    });
    const event = createOutboxEvent('OrderShipped', { carrier: 'ups' });
    expect(registry.stringify(event)).toBe('ups');
    const parsed = registry.parse('OrderShipped', 'dhl');
    expect(parsed.ok && parsed.value.carrier).toBe('dhl');
  });

  it('throws on a duplicate or unregistered type', () => {
    const registry = createOutboxEventRegistry().add('A');
    expect(() => registry.add('A')).toThrow(TypeError);
    expect(() => registry.stringify({ eventId: '1', type: 'B', occurredAt: new Date() })).toThrow(
      "Outbox event type 'B' is not registered.",
    );
  });

  it('fails to parse an unknown type or bad content', () => {
    const registry = createOutboxEventRegistry()
      .add('A')
      .add('B', {
        parse: () => {
          throw 'nope';
        },
      });
    const unknown = registry.parse('C', '{}');
    expect(!unknown.ok && unknown.errors[0]?.code).toBe(OutboxErrorCodes.UnknownEventType);
    const bad = registry.parse('A', '{');
    expect(!bad.ok && bad.errors[0]?.code).toBe(OutboxErrorCodes.InvalidContent);
    const thrown = registry.parse('B', '{}');
    expect(!thrown.ok && thrown.errors[0]?.description).toBe(
      "Cannot read the content of a 'B' message: nope",
    );
  });
});

describe('toOutboxMessages', () => {
  it('maps events to due messages', () => {
    const clock = createFakeDateTimeProvider(new Date('2026-03-01T10:00:00Z'));
    const registry = createOutboxEventRegistry<Placed>().add('OrderPlaced');
    const event = createOutboxEvent('OrderPlaced', { orderId: 'o-1' }, clock);
    clock.advance(5);
    const [message] = toOutboxMessages([event], registry, clock);
    expect(message).toEqual({
      id: event.eventId,
      type: 'OrderPlaced',
      content: JSON.stringify(event),
      occurredAt: event.occurredAt,
      nextAttemptAt: new Date('2026-03-01T10:00:00.005Z'),
    });
    expect(toOutboxMessages([event], registry)[0]?.nextAttemptAt).toBeInstanceOf(Date);
  });
});
