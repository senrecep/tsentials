import { readJsonBody } from '../../src/http/index.js';
import type { Result } from '../../src/result/result.js';

const URL_ = 'https://api.example.com/items';
const post = (
  body: BodyInit | null,
  headers: Record<string, string> = { 'content-type': 'application/json' },
) => new Request(URL_, { method: 'POST', body, headers });
const codeOf = (r: Result<unknown>) => (r.ok ? undefined : r.errors[0]?.code);

const streamOf = (chunks: string[], onCancel: () => void = () => {}) =>
  new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift();
      if (next === undefined) controller.close();
      else controller.enqueue(new TextEncoder().encode(next));
    },
    cancel: onCancel,
  });
const streamed = (stream: ReadableStream<Uint8Array>, signal?: AbortSignal) =>
  new Request(URL_, {
    method: 'POST',
    body: stream,
    headers: { 'content-type': 'application/json' },
    duplex: 'half',
    ...(signal ? { signal } : {}),
  } as RequestInit);

describe('readJsonBody', () => {
  it('parses JSON with json and +json types', async () => {
    expect(await readJsonBody(post('{"a":1}'))).toEqual({ ok: true, value: { a: 1 } });
    const merge = post('[1]', { 'content-type': 'Application/Merge-Patch+JSON; charset=utf-8' });
    expect(await readJsonBody(merge)).toEqual({ ok: true, value: [1] });
  });

  it('rejects other content types', async () => {
    expect(codeOf(await readJsonBody(post('{}', { 'content-type': 'text/plain' })))).toBe(
      'Http.UnsupportedMediaType',
    );
    expect(codeOf(await readJsonBody(post(null, {})))).toBe('Http.UnsupportedMediaType');
  });

  it('fails an empty, malformed or rejected body with $', async () => {
    expect(codeOf(await readJsonBody(post('')))).toBe('$');
    expect(codeOf(await readJsonBody(post(null)))).toBe('$');
    expect(codeOf(await readJsonBody(post('{')))).toBe('$');
    expect(codeOf(await readJsonBody(post(new Uint8Array([0x22, 0xff, 0x22]))))).toBe('$');
    const isNumber = (v: unknown): v is number => typeof v === 'number';
    expect(codeOf(await readJsonBody(post('"a"'), { guard: isNumber }))).toBe('$');
    expect(await readJsonBody(post('2'), { guard: isNumber })).toEqual({ ok: true, value: 2 });
  });

  it('limits the size by content-length and while reading', async () => {
    const big = post('[1,2,3]', { 'content-type': 'application/json', 'content-length': '7' });
    expect(codeOf(await readJsonBody(big, { maxBytes: 4 }))).toBe('Http.PayloadTooLarge');
    const cancel = vi.fn();
    const res = await readJsonBody(streamed(streamOf(['[1,', '2,', '3]'], cancel)), {
      maxBytes: 5,
    });
    expect(codeOf(res)).toBe('Http.PayloadTooLarge');
    expect(cancel).toHaveBeenCalled();
    expect((await readJsonBody(streamed(streamOf(['[1,', '2]'])), { maxBytes: 0 })).ok).toBe(true);
    expect((await readJsonBody(post('[1,2,3]'), { maxBytes: Number.POSITIVE_INFINITY })).ok).toBe(
      true,
    );
  });

  it('rejects a maxBytes that is NaN or negative', async () => {
    await expect(readJsonBody(post('1'), { maxBytes: Number.NaN })).rejects.toThrow(RangeError);
    await expect(readJsonBody(post('1'), { maxBytes: -1 })).rejects.toThrow(RangeError);
  });

  it('turns a stream error into $', async () => {
    const failing = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('reset'));
      },
    });
    expect(codeOf(await readJsonBody(streamed(failing)))).toBe('$');
  });

  it('rejects with the caller abort reason', async () => {
    const aborted = AbortSignal.abort(new Error('stop'));
    await expect(readJsonBody(post('{}'), { signal: aborted })).rejects.toThrow('stop');
    const controller = new AbortController();
    const pending = readJsonBody(
      streamed(new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) })),
      {
        signal: controller.signal,
      },
    );
    controller.abort(new Error('late'));
    await expect(pending).rejects.toThrow('late');
  });
});
