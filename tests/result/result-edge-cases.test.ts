import { Err } from '../../src/errors/app-error.js';
import { Result } from '../../src/result/result.js';

const success = Result.success(1);
const never = (): never => {
  throw new Error('must not be called');
};

describe('Result edge cases', () => {
  it('mapEachErrorAsync returns a success unchanged', async () => {
    expect(await Result.mapEachErrorAsync(success, never)).toBe(success);
  });

  it('traverseAsync rethrows the first exception when concurrent items both throw', async () => {
    const first = new Error('first');
    const second = new Error('second');
    const fn = (item: number): Promise<Result<number>> =>
      new Promise((_resolve, reject) =>
        setTimeout(() => reject(item === 0 ? first : second), item),
      );
    await expect(Result.traverseAsync([0, 5], fn, { concurrency: 2 })).rejects.toBe(first);
  });

  it('tapErrorFirst reports only the first error', () => {
    const fn = vi.fn();
    const a = Err.validation('A', 'a');
    Result.tapErrorFirst(Result.failureFrom([a, Err.validation('B', 'b')]), fn);
    expect(fn).toHaveBeenCalledExactlyOnceWith(a);
  });

  it('tapErrorFirst skips a hand-built failure without errors', () => {
    const fn = vi.fn();
    const empty = { ok: false, errors: [] } as unknown as Result<number>;
    expect(Result.tapErrorFirst(empty, fn)).toBe(empty);
    expect(fn).not.toHaveBeenCalled();
  });
});
