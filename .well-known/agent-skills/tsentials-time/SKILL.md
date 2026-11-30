---
name: tsentials-time
description: Use when code needs the current time and must stay testable. DateTimeProvider has utcNow()/utcNowDate()/utcNowMs(); production passes the SystemDateTimeProvider object and tests pass createFakeDateTimeProvider() to freeze, advance or set the clock. It has no calendar helpers; use date-fns or Temporal for weekdays, ages and dates.
---

# tsentials/time

A clock you can inject. Domain and service code takes a `DateTimeProvider` instead of calling `new Date()` or `Date.now()`, so tests control time.

## When to use

- A service stamps, compares or expires things based on the current time.
- A test must freeze the clock or move it forward without sleeping.
- For weekday, age or date-only calculations use date-fns or `Temporal`.

## Import

```ts
import { createFakeDateTimeProvider, SystemDateTimeProvider } from 'tsentials/time';
import type { DateTimeProvider } from 'tsentials/time';
```

## DateTimeProvider

```ts ignore
interface DateTimeProvider {
  utcNow(): Date;              // current instant
  utcNowDate(): Date;          // today at 00:00:00.000 UTC
  utcNowMs(): number;          // like Date.now()
  readonly timeZone?: string;  // IANA zone of the local calendar; optional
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

## Removed date helpers

`nextDayOfWeek`, `previousDayOfWeek`, `toDateOnly`, `toTimeOnly`, `getAge`, `msToDate`, `DayOfWeek` and `TimeOnly` were removed in 5.0. See `docs/MIGRATION-5.md#time-calendar-helpers`.

| Removed | Use instead |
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

## Related skills

- `tsentials-maybe`: `Maybe.from` and `Maybe.map` replace `msToDate`.
