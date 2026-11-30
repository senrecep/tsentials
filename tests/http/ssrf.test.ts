import { ErrorType } from '../../src/errors/error-type.js';
import { inNetworks, parseNetwork } from '../../src/http/blocked-address.js';
import { checkOutboundUrl, guardedFetch, type SsrfBlockReason } from '../../src/http/ssrf.js';
import type { Result } from '../../src/result/result.js';

const reasonOf = (r: Result<unknown>): SsrfBlockReason | undefined =>
  r.ok ? undefined : (r.errors[0]?.metadata?.get('reason') as SsrfBlockReason);

const resolveTo =
  (...addresses: string[]) =>
  async (): Promise<readonly string[]> =>
    addresses;

describe('parseNetwork / inNetworks', () => {
  it.each(['10.0.0.0', '10.0.0.0/33', '10.0.0.0/8/1', 'nope/8', '::/129', '10.0.0.0/x'])(
    'throws a TypeError for %s',
    (cidr) => {
      expect(() => parseNetwork(cidr)).toThrow(TypeError);
    },
  );

  it('matches the same family and IPv4 embedded in IPv6', () => {
    const nets = [parseNetwork('10.0.0.0/8')];
    expect(inNetworks('10.1.2.3', nets)).toBe(true);
    expect(inNetworks('::ffff:10.1.2.3', nets)).toBe(true);
    expect(inNetworks('11.0.0.1', nets)).toBe(false);
    expect(inNetworks('example.com', nets)).toBe(false);
    expect(inNetworks('fc00::1', [parseNetwork('fc00::/7')])).toBe(true);
    expect(inNetworks('10.0.0.1', [parseNetwork('::/0')])).toBe(false);
  });
});

describe('checkOutboundUrl', () => {
  it('accepts a public https IP literal', async () => {
    const r = await checkOutboundUrl('https://8.8.8.8/dns');
    expect(r.ok && r.value.href).toBe('https://8.8.8.8/dns');
  });

  it('returns a Forbidden Http.SsrfBlocked failure', async () => {
    const r = await checkOutboundUrl('https://127.0.0.1/');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]?.code).toBe('Http.SsrfBlocked');
    expect(r.errors[0]?.type).toBe(ErrorType.Forbidden);
    expect(reasonOf(r)).toBe('AddressNotAllowed');
  });

  it.each([
    ['/relative', {}],
    ['http://8.8.8.8/', {}],
    ['ftp://8.8.8.8/', { allowHttp: true }],
    ['https://8.8.8.8:8443/', { allowedPorts: [443] }],
    ['http://8.8.8.8/', { allowHttp: true, allowedPorts: [443] }],
  ])('refuses %s with RequestNotAllowed', async (url, options) => {
    expect(reasonOf(await checkOutboundUrl(url, options))).toBe('RequestNotAllowed');
  });

  it('accepts http with allowHttp and allowed ports', async () => {
    expect((await checkOutboundUrl('http://8.8.8.8/', { allowHttp: true })).ok).toBe(true);
    const port = await checkOutboundUrl(new URL('https://8.8.8.8:8443/'), {
      allowedPorts: [8443],
    });
    expect(port.ok).toBe(true);
    const https = await checkOutboundUrl('https://8.8.8.8/', { allowedPorts: [443] });
    expect(https.ok).toBe(true);
  });

  it('normalises legacy IPv4 forms through the URL parser', async () => {
    expect(reasonOf(await checkOutboundUrl('https://0x7f000001/'))).toBe('AddressNotAllowed');
    expect(reasonOf(await checkOutboundUrl('https://[::1]/'))).toBe('AddressNotAllowed');
  });

  it('applies blockedHosts and allowedHosts by name', async () => {
    const blocked = await checkOutboundUrl('https://8.8.8.8/', { blockedHosts: ['8.8.8.8'] });
    expect(reasonOf(blocked)).toBe('HostNotAllowed');
    const named = await checkOutboundUrl('https://API.Example.com./', {
      blockedHosts: ['api.example.com'],
    });
    expect(reasonOf(named)).toBe('HostNotAllowed');
    const allowed = await checkOutboundUrl('https://internal.local/', {
      allowedHosts: ['INTERNAL.local.'],
    });
    expect(allowed.ok).toBe(true);
  });

  it('matches internationalized host names in their punycode form', async () => {
    const r = await checkOutboundUrl('https://BÜCHER.example/', {
      blockedHosts: ['bücher.example'],
    });
    expect(reasonOf(r)).toBe('HostNotAllowed');
    const puny = await checkOutboundUrl('https://bücher.example/', {
      allowedHosts: ['xn--bcher-kva.example'],
    });
    expect(puny.ok).toBe(true);
    const odd = await checkOutboundUrl('https://8.8.8.8/', { blockedHosts: ['a b'] });
    expect(odd.ok).toBe(true);
  });

  it('rejects when the caller aborts while the resolver ignores the signal', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const resolve = (): Promise<readonly string[]> => {
      controller.abort(reason);
      return new Promise(() => undefined);
    };
    await expect(
      checkOutboundUrl('https://example.com/', { resolve, signal: controller.signal }),
    ).rejects.toBe(reason);
  });

  it('fails closed for a host name without a resolver', async () => {
    expect(reasonOf(await checkOutboundUrl('https://example.com/'))).toBe('HostNotAllowed');
  });

  it('checks every resolved address', async () => {
    const ok = await checkOutboundUrl('https://example.com/', { resolve: resolveTo('8.8.8.8') });
    expect(ok.ok).toBe(true);
    const mixed = await checkOutboundUrl('https://example.com/', {
      resolve: resolveTo('8.8.8.8', '10.0.0.5'),
    });
    expect(reasonOf(mixed)).toBe('AddressNotAllowed');
    const none = await checkOutboundUrl('https://example.com/', { resolve: resolveTo() });
    expect(reasonOf(none)).toBe('HostNotAllowed');
  });

  it('passes the signal to the resolver and turns a resolver error into HostNotAllowed', async () => {
    const signal = new AbortController().signal;
    const resolve = vi.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    const r = await checkOutboundUrl('https://example.com/', { resolve, signal });
    expect(reasonOf(r)).toBe('HostNotAllowed');
    expect(resolve).toHaveBeenCalledWith('example.com', signal);
  });

  it('rejects when the caller aborts during resolve', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const resolve = async (): Promise<readonly string[]> => {
      controller.abort(reason);
      throw reason;
    };
    await expect(
      checkOutboundUrl('https://example.com/', { resolve, signal: controller.signal }),
    ).rejects.toBe(reason);
  });

  it('applies blockedNetworks and allowedNetworks', async () => {
    const extra = await checkOutboundUrl('https://8.8.8.8/', { blockedNetworks: ['8.8.8.0/24'] });
    expect(reasonOf(extra)).toBe('AddressNotAllowed');
    const exception = await checkOutboundUrl('https://10.1.2.3/', {
      allowedNetworks: ['10.1.0.0/16'],
    });
    expect(exception.ok).toBe(true);
    await expect(
      checkOutboundUrl('https://8.8.8.8/', { allowedNetworks: ['bad'] }),
    ).rejects.toThrow(TypeError);
    await expect(
      checkOutboundUrl('https://8.8.8.8/', { blockedNetworks: ['bad'] }),
    ).rejects.toThrow(TypeError);
  });
});

describe('guardedFetch', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const redirect = (status: number, location?: string): Response =>
    new Response(null, { status, headers: location ? { location } : {} });

  const call = (i: number): { url: string; init: RequestInit; headers: Headers } => {
    const [url, init = {}] = fetchMock.mock.calls[i] ?? [];
    return { url: String(url), init, headers: new Headers(init.headers) };
  };

  it('returns the response whatever its status and forces manual redirects', async () => {
    fetchMock.mockResolvedValueOnce(new Response('missing', { status: 404 }));
    const r = await guardedFetch('https://8.8.8.8/x');
    expect(r.ok && r.value.status).toBe(404);
    expect(call(0).init.redirect).toBe('manual');
    expect(call(0).init.method).toBe('GET');
  });

  it('refuses a blocked URL without calling fetch', async () => {
    const r = await guardedFetch('https://169.254.169.254/latest/meta-data');
    expect(reasonOf(r)).toBe('AddressNotAllowed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-checks every redirect hop', async () => {
    fetchMock.mockResolvedValueOnce(redirect(302, 'https://127.0.0.1/admin'));
    const r = await guardedFetch('https://8.8.8.8/');
    expect(reasonOf(r)).toBe('AddressNotAllowed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows a relative redirect and keeps the method and body on 307', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(307, '/next'))
      .mockResolvedValueOnce(new Response('done'));
    const r = await guardedFetch('https://8.8.8.8/start', {
      method: 'post',
      body: 'payload',
      headers: { authorization: 'Bearer t', 'content-type': 'text/plain' },
    });
    expect(r.ok).toBe(true);
    const second = call(1);
    expect(second.url).toBe('https://8.8.8.8/next');
    expect(second.init.method).toBe('POST');
    expect(second.init.body).toBe('payload');
    expect(second.headers.get('authorization')).toBe('Bearer t');
    expect(second.headers.get('content-type')).toBe('text/plain');
  });

  it.each([
    [303, 'PUT'],
    [301, 'POST'],
    [302, 'POST'],
  ])('switches to GET without a body after %i on %s', async (status, method) => {
    fetchMock
      .mockResolvedValueOnce(redirect(status, 'https://8.8.8.8/b'))
      .mockResolvedValueOnce(new Response('ok'));
    await guardedFetch('https://8.8.8.8/a', {
      method,
      body: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(call(1).init.method).toBe('GET');
    expect(call(1).init.body).toBeNull();
    expect(call(1).headers.has('content-type')).toBe(false);
  });

  it('keeps HEAD on 303 and PUT on 301', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(303, 'https://8.8.8.8/b'))
      .mockResolvedValueOnce(redirect(301, 'https://8.8.8.8/c'))
      .mockResolvedValueOnce(new Response(null));
    await guardedFetch('https://8.8.8.8/a', { method: 'HEAD' });
    expect(call(1).init.method).toBe('HEAD');
    fetchMock
      .mockResolvedValueOnce(redirect(301, 'https://8.8.8.8/b'))
      .mockResolvedValueOnce(new Response(null));
    await guardedFetch('https://8.8.8.8/a', { method: 'PUT', body: 'x' });
    expect(call(4).init.method).toBe('PUT');
  });

  it('drops credentials on a cross-origin redirect', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(308, 'https://1.1.1.1/b'))
      .mockResolvedValueOnce(new Response('ok'));
    await guardedFetch('https://8.8.8.8/a', {
      headers: {
        authorization: 'Bearer t',
        cookie: 'a=1',
        'proxy-authorization': 'x',
        'x-id': '1',
      },
    });
    const { headers } = call(1);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('proxy-authorization')).toBe(false);
    expect(headers.get('x-id')).toBe('1');
  });

  it('keeps credentials on a same-origin redirect', async () => {
    fetchMock.mockResolvedValueOnce(redirect(302, '/b')).mockResolvedValueOnce(new Response('ok'));
    await guardedFetch('https://8.8.8.8/a', { headers: { authorization: 'Bearer t' } });
    expect(call(1).headers.get('authorization')).toBe('Bearer t');
  });

  it('drops credentials when the scheme changes on the same host', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(302, 'http://8.8.8.8/b'))
      .mockResolvedValueOnce(new Response('ok'));
    await guardedFetch('https://8.8.8.8/a', {
      allowHttp: true,
      headers: { authorization: 'Bearer t', cookie: 'a=1' },
    });
    expect(call(1).url).toBe('http://8.8.8.8/b');
    expect(call(1).headers.has('authorization')).toBe(false);
    expect(call(1).headers.has('cookie')).toBe(false);
  });

  it('stops after maxRedirects', async () => {
    fetchMock.mockImplementation(async () => redirect(302, 'https://8.8.8.8/loop'));
    const r = await guardedFetch('https://8.8.8.8/', { maxRedirects: 2 });
    expect(reasonOf(r)).toBe('RedirectLimitExceeded');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock.mockClear();
    expect(reasonOf(await guardedFetch('https://8.8.8.8/'))).toBe('RedirectLimitExceeded');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it.each([Number.NaN, -1, 1.5])('throws a RangeError for maxRedirects %s', async (n) => {
    await expect(guardedFetch('https://8.8.8.8/', { maxRedirects: n })).rejects.toThrow(RangeError);
  });

  it('returns a redirect without Location as is', async () => {
    fetchMock.mockResolvedValueOnce(redirect(302));
    const r = await guardedFetch('https://8.8.8.8/');
    expect(r.ok && r.value.status).toBe(302);
  });

  it('refuses an invalid Location', async () => {
    fetchMock.mockResolvedValueOnce(redirect(302, 'https://[::1'));
    expect(reasonOf(await guardedFetch('https://8.8.8.8/'))).toBe('RequestNotAllowed');
  });

  it('refuses an opaque redirect', async () => {
    const opaque = { type: 'opaqueredirect', status: 0, headers: new Headers() } as Response;
    fetchMock.mockResolvedValueOnce(opaque);
    expect(reasonOf(await guardedFetch('https://8.8.8.8/'))).toBe('RequestNotAllowed');
  });

  it('turns a network error into an Unexpected failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    const r = await guardedFetch('https://8.8.8.8/');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.type).toBe(ErrorType.Unexpected);
  });

  it('rejects with the abort reason when the caller aborts', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    fetchMock.mockImplementationOnce(async () => {
      controller.abort(reason);
      throw reason;
    });
    await expect(guardedFetch('https://8.8.8.8/', { signal: controller.signal })).rejects.toBe(
      reason,
    );
  });

  it('throws a TypeError for an invalid CIDR before any request', async () => {
    await expect(guardedFetch('https://8.8.8.8/', { blockedNetworks: ['bad'] })).rejects.toThrow(
      TypeError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([Number.NaN, -1, 2 ** 31])('throws a RangeError for timeout %s', async (t) => {
    await expect(guardedFetch('https://8.8.8.8/', { timeout: t })).rejects.toThrow(RangeError);
  });

  describe('timeout', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const hang = async (_: unknown, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });

    it('fails with Http.Timeout when fetch runs past the timeout', async () => {
      fetchMock.mockImplementationOnce(hang);
      const pending = guardedFetch('https://8.8.8.8/', { timeout: 100 });
      await vi.advanceTimersByTimeAsync(100);
      const r = await pending;
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.errors[0]?.code).toBe('Http.Timeout');
        expect(r.errors[0]?.type).toBe(ErrorType.Unexpected);
      }
    });

    it('covers a resolver that ignores the signal', async () => {
      const resolve = (): Promise<readonly string[]> => new Promise(() => undefined);
      const pending = guardedFetch('https://example.com/', { resolve });
      await vi.advanceTimersByTimeAsync(30_000);
      const r = await pending;
      expect(!r.ok && r.errors[0]?.code).toBe('Http.Timeout');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('can be disabled with 0 and still rejects on a caller abort', async () => {
      fetchMock.mockImplementationOnce(hang);
      const controller = new AbortController();
      const reason = new Error('stop');
      const pending = guardedFetch('https://8.8.8.8/', { timeout: 0, signal: controller.signal });
      const settled = expect(pending).rejects.toBe(reason);
      await vi.advanceTimersByTimeAsync(60_000);
      controller.abort(reason);
      await settled;
    });
  });

  it('passes the resolver options to every check', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(302, 'https://evil.example/'))
      .mockResolvedValueOnce(new Response('ok'));
    const resolve = vi.fn(async (host: string) =>
      host === 'evil.example' ? ['10.0.0.1'] : ['8.8.8.8'],
    );
    const r = await guardedFetch('https://api.example/', { resolve });
    expect(reasonOf(r)).toBe('AddressNotAllowed');
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(call(0).init).not.toHaveProperty('resolve');
  });
});
