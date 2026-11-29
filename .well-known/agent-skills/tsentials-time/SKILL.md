---
name: tsentials-time
description: Use when code needs the current time and must stay testable. DateTimeProvider has utcNow()/utcNowDate()/utcNowMs(); production passes the SystemDateTimeProvider object and tests pass createFakeDateTimeProvider() to freeze, advance or set the clock. The UTC date helpers nextDayOfWeek, previousDayOfWeek, getAge, toDateOnly, toTimeOnly, msToDate and DayOfWeek are deprecated (removed in 5.0); use date-fns or Temporal.
---

# tsentials/time

A clock you can inject. Domain and service code takes a `DateTimeProvider` instead of calling `new Date()` or `Date.now()`, so tests control time.

## When to use

- A service stamps, compares or expires things based on the current time.
- A test must freeze the clock or move it forward without sleeping.
- For weekday, age or date-only calculations use date-fns or `Temporal`. The date helpers here are deprecated.

## Import

```ts
import { createFakeDateTimeProvider, SystemDateTimeProvider } from 'tsentials/time';
import type { DateTimeProvider } from 'tsentials/time';
```

The deprecated date helpers are exported from `tsentials/time` only, not from the root `tsentials` entry.

## DateTimeProvider

```ts ignore
interface DateTimeProvider {
  utcNow(): Date;              // current instant
  utcNowDate(): Date;          // today at 00:00:00.000 UTC
  utcNowMs(): number;          // like Date.now()
  readonly timeZone?: string;  // IANA zone; getAge uses it to find "today"
}
```

There is no `now()`, `nowMs()` or `today()`.

## Production and tests

`SystemDateTimeProvider` is a ready-made object, not a class. Do not call `new` on it. Its `timeZone` is the host's zone. `createFakeDateTimeProvider(date)` returns a provider fixed at `date` with `advance(ms)` and `setTime(date)`. Its `timeZone` is `'UTC'`.

```ts
import { createFakeDateTimeProvider, SystemDateTimeProvider, type DateTimeProvider } from 'tsentials/time';

class TokenService {
  constructor(private readonly clock: DateTimeProvider) {}

  issue() {
    return { expiresAt: new Date(this.clock.utcNowMs() + 60 * 60 * 1000) };
  }
}

const live = new TokenService(SystemDateTimeProvider);
console.log(live.issue().expiresAt > new Date()); // true

const clock = createFakeDateTimeProvider(new Date('2025-01-15T10:30:00Z'));
const service = new TokenService(clock);
console.log(service.issue().expiresAt.toISOString()); // 2025-01-15T11:30:00.000Z

clock.advance(2 * 60 * 60 * 1000);
console.log(clock.utcNow().toISOString()); // 2025-01-15T12:30:00.000Z
console.log(clock.utcNowDate().toISOString()); // 2025-01-15T00:00:00.000Z

clock.setTime(new Date('2025-06-01T00:00:00Z'));
console.log(clock.utcNowMs() === Date.parse('2025-06-01T00:00:00Z')); // true
```

## Date helpers (deprecated)

`nextDayOfWeek`, `previousDayOfWeek`, `toDateOnly`, `toTimeOnly`, `getAge`, `msToDate`, `DayOfWeek` and `TimeOnly` are deprecated and will be removed in 5.0. Do not use them in new code.

| Deprecated | Use instead |
|------------|-------------|
| `nextDayOfWeek`, `previousDayOfWeek` | date-fns `nextDay`, `previousDay`; for `includeCurrent`, `date.getUTCDay() === day ? date : nextDay(date, day)` (likewise `previousDay`) |
| `toDateOnly` | date-fns `startOfDay` with `@date-fns/tz`, or `Temporal.PlainDate` |
| `toTimeOnly`, `TimeOnly` | `Temporal.PlainTime` |
| `getAge` | date-fns `differenceInYears`, or `Temporal.PlainDate` `until(other, { largestUnit: 'years' })` |
| `msToDate` | `Maybe.map(Maybe.from(ms), (n) => new Date(n))`; with a default, `Maybe.or(Maybe.map(Maybe.from(ms), (n) => new Date(n)), Maybe.some(defaultValue))` |
| `DayOfWeek` | `Date.getUTCDay()` numbers (Sunday = 0), or the date-fns `Day` type |

```ts
import { Maybe } from 'tsentials/maybe';

const toDate = (ms: number | null | undefined) => Maybe.map(Maybe.from(ms), (n) => new Date(n));
console.log(Maybe.isNone(toDate(null))); // true
console.log(Maybe.getOrThrow(toDate(0), 'none').toISOString()); // 1970-01-01T00:00:00.000Z
```

The helpers still work in 4.x. They read dates in UTC and return new values. Inputs are never changed.

```ts
import { DayOfWeek, getAge, msToDate, nextDayOfWeek, previousDayOfWeek, toDateOnly, toTimeOnly } from 'tsentials/time';
import { Maybe } from 'tsentials/maybe';

const saturday = new Date('2024-06-15T10:00:00Z');

// DayOfWeek: Sunday = 0 ... Saturday = 6. The time of day is kept.
console.log(nextDayOfWeek(saturday, DayOfWeek.Monday).toISOString()); // 2024-06-17T10:00:00.000Z
console.log(nextDayOfWeek(saturday, DayOfWeek.Saturday).toISOString()); // 2024-06-22T10:00:00.000Z
console.log(nextDayOfWeek(saturday, DayOfWeek.Saturday, true).toISOString()); // 2024-06-15T10:00:00.000Z
console.log(previousDayOfWeek(saturday, DayOfWeek.Friday).toISOString()); // 2024-06-14T10:00:00.000Z

console.log(getAge(new Date('2000-06-15'), new Date('2024-06-14'))); // 23
console.log(toDateOnly(new Date('2024-06-15T10:30:00Z')).toISOString()); // 2024-06-15T00:00:00.000Z
console.log(toTimeOnly(new Date('2024-06-15T10:30:15.250Z'))); // { hour: 10, minute: 30, second: 15, millisecond: 250 }

console.log(Maybe.isSome(msToDate(1609459200000))); // true
console.log(Maybe.isNone(msToDate(null))); // true
console.log(Maybe.getOrThrow(msToDate(undefined, new Date(0)), 'none').toISOString()); // 1970-01-01T00:00:00.000Z
```

| Function | Signature |
|----------|-----------|
| `nextDayOfWeek` | `(date, dayOfWeek, includeCurrent = false) => Date` |
| `previousDayOfWeek` | `(date, dayOfWeek, includeCurrent = false) => Date` |
| `getAge` | `(birthDate, today: Date \| DateTimeProvider) => number` |
| `toDateOnly` | `(date) => Date` at 00:00 UTC |
| `toTimeOnly` | `(date) => TimeOnly` with `hour`, `minute`, `second`, `millisecond` |
| `msToDate` | `(ms: number \| null \| undefined, defaultValue?: Date) => Maybe<Date>` |

## Gotchas

- `nextDayOfWeek` and `previousDayOfWeek` on a date that is already the target weekday move a full week, unless `includeCurrent` is `true`.
- `getAge` throws `RangeError` when the birth date is after the reference date. In non-leap years a Feb 29 birthday adds the year on Mar 1.
- `getAge(birth, provider)` takes "today" from the provider's `timeZone` when it has one. `SystemDateTimeProvider` uses the host's zone, so near midnight the result can differ from a UTC `Date`. A provider without `timeZone` uses `utcNowDate()`.
- `msToDate(null)` and `msToDate(undefined)` return `None` unless you pass a `defaultValue`.

## Related skills

- `tsentials-maybe`: `Maybe.from` and `Maybe.map` replace `msToDate`.
- `tsentials-entity`: pass provider dates to `setCreatedInfo` and `markAsDeleted`.
