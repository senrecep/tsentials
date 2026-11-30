import { Err } from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import { ResiliencePolicy, retryIfFailed } from '../../src/resilience/index.js';
import { Result } from '../../src/result/result.js';

function recordingTime() {
  const delays: number[] = [];
  return {
    delays,
    time: {
      delay: async (ms: number) => {
        delays.push(ms);
      },
    },
  };
}

const failing = async () => Result.failure<number>(Err.unexpected('Down', 'down'));

describe('retry useJitter and maxDelay', () => {
  afterEach(() => vi.restoreAllMocks());

  it('scales each backoff by 0.75 + 0.5 * Math.random()', async () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.5).mockReturnValueOnce(1);
    const { delays, time } = recordingTime();
    await ResiliencePolicy.create({ time })
      .withRetry({ maxAttempts: 3, delay: 100, useJitter: true })
      .execute(failing);
    expect(delays).toEqual([75, 200, 500]);
  });

  it('does not jitter by default', async () => {
    const random = vi.spyOn(Math, 'random');
    const { delays, time } = recordingTime();
    await retryIfFailed(failing, { maxAttempts: 2, delay: 100, time });
    expect(delays).toEqual([100, 200]);
    expect(random).not.toHaveBeenCalled();
  });

  it('caps the jittered backoff at maxDelay', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const { delays, time } = recordingTime();
    await retryIfFailed(failing, {
      maxAttempts: 3,
      delay: 100,
      useJitter: true,
      maxDelay: 300,
      time,
    });
    expect(delays).toEqual([125, 250, 300]);
  });

  it('does not cap the Retry-After wait at maxDelay', async () => {
    const { delays, time } = recordingTime();
    await retryIfFailed(
      async () =>
        Result.failure<number>(
          Err.unexpected('Busy', 'busy', ErrorMetadata.fromRecord({ retryAfterMs: 2_000 })),
        ),
      { maxAttempts: 1, delay: 100, maxDelay: 50, time },
    );
    expect(delays).toEqual([2_000]);
  });

  it('rejects maxDelay outside 0 … 1 day', async () => {
    expect(() => ResiliencePolicy.create().withRetry({ maxDelay: -1 })).toThrow(RangeError);
    expect(() => ResiliencePolicy.create().withRetry({ maxDelay: 86_400_001 })).toThrow(RangeError);
    expect(() => ResiliencePolicy.create().withRetry({ maxDelay: Number.NaN })).toThrow(RangeError);
    await expect(retryIfFailed(failing, { maxDelay: -1 })).rejects.toThrow(RangeError);
  });
});

describe('retry jitter', () => {
  afterEach(() => vi.restoreAllMocks());

  it('jitter: true scales each backoff like useJitter', async () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.5).mockReturnValueOnce(1);
    const { delays, time } = recordingTime();
    await ResiliencePolicy.create({ time })
      .withRetry({ maxRetries: 3, delay: 100, jitter: true })
      .execute(failing);
    expect(delays).toEqual([75, 200, 500]);
  });

  it('throws a TypeError when jitter and useJitter are both set', () => {
    expect(() => ResiliencePolicy.create().withRetry({ jitter: true, useJitter: false })).toThrow(
      new TypeError('Set jitter or useJitter, not both; useJitter is deprecated.'),
    );
  });
});
