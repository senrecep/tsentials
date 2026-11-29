import { Err } from '../errors/app-error.js';
import { ErrorMetadata } from '../errors/error-metadata.js';
import { ErrorType } from '../errors/error-type.js';
import { rethrowIfAborted, withAbort } from '../result/abort.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';
import {
  inNetworks,
  isBlockedAddress,
  isIpLiteral,
  type Network,
  parseNetwork,
} from './blocked-address.js';
import {
  assertTimeout,
  DEFAULT_HTTP_TIMEOUT_MS,
  discardBody,
  HTTP_TIMEOUT_CODE,
  startTimeout,
} from './fetch-result.js';

/** Why {@link checkOutboundUrl} or {@link guardedFetch} refused a request (metadata `reason`). */
export type SsrfBlockReason =
  | 'RequestNotAllowed'
  | 'HostNotAllowed'
  | 'AddressNotAllowed'
  | 'RedirectLimitExceeded';

/**
 * Rules for an outbound request. Host names compare as the URL parser writes them: lower case,
 * without a trailing dot, and an internationalized name in its punycode form, so `'bücher.example'`
 * matches `xn--bcher-kva.example`.
 */
export type SsrfOptions = {
  /** Allow `http:` as well as `https:`. Default `false`. */
  allowHttp?: boolean;
  /** Only these ports (the scheme's default port counts as 443 or 80). Default: any port. */
  allowedPorts?: readonly number[];
  /** Host names that are always refused. */
  blockedHosts?: readonly string[];
  /** Host names that skip the address checks, such as a known internal service. Not an allowlist. */
  allowedHosts?: readonly string[];
  /** Extra CIDR ranges to refuse, such as `'203.0.114.0/24'`. */
  blockedNetworks?: readonly string[];
  /** CIDR ranges to accept even when they are in a blocked range, such as `'10.1.0.0/16'`. */
  allowedNetworks?: readonly string[];
  /**
   * Resolves a host name to its IP addresses. Without it, a URL with a host name (not an IP
   * literal) is refused.
   */
  resolve?: (host: string, signal?: AbortSignal) => Promise<readonly string[]>;
};

/** `RequestInit` plus {@link SsrfOptions} and a redirect limit, for {@link guardedFetch}. */
export type GuardedFetchInit = RequestInit &
  SsrfOptions & {
    /**
     * Redirects followed before the request fails with `RedirectLimitExceeded`. Default 5.
     * A value that is not a non-negative integer throws a RangeError.
     */
    maxRedirects?: number;
    /**
     * Milliseconds for the checks (including `resolve`) and every hop, up to the final response
     * headers. Reading the body is not covered. Default 30000 (30 s); `0` or `Infinity` disables it.
     * When it elapses the result is a failure with code `Http.Timeout` (Unexpected). A negative,
     * NaN or too-large value throws a RangeError.
     */
    timeout?: number;
  };

const SSRF_BLOCKED_CODE = 'Http.SsrfBlocked';
const DEFAULT_MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BODY_HEADERS = [
  'content-type',
  'content-length',
  'content-encoding',
  'content-language',
  'content-location',
];
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];

const blocked = <T>(reason: SsrfBlockReason, description: string): Result<T> =>
  R.failure(Err.forbidden(SSRF_BLOCKED_CODE, description, ErrorMetadata.fromRecord({ reason })));

const hostKey = (host: string): string => host.toLowerCase().replace(/\.$/, '');

/** An option host name in the form the URL parser gives `hostname` (punycode, lower case). */
const optionHostKey = (host: string): string =>
  hostKey(URL.canParse(`http://${host}`) ? new URL(`http://${host}`).hostname : host);

type CompiledRules = {
  blockedHosts: ReadonlySet<string>;
  allowedHosts: ReadonlySet<string>;
  blockedNets: readonly Network[];
  allowedNets: readonly Network[];
};

/** Normalizes the host lists and parses the CIDR ranges once; an invalid CIDR throws a TypeError. */
const compileRules = (options: SsrfOptions): CompiledRules => ({
  blockedHosts: new Set((options.blockedHosts ?? []).map(optionHostKey)),
  allowedHosts: new Set((options.allowedHosts ?? []).map(optionHostKey)),
  blockedNets: (options.blockedNetworks ?? []).map(parseNetwork),
  allowedNets: (options.allowedNetworks ?? []).map(parseNetwork),
});

/**
 * Checks a URL before a server-side request to it. Returns the parsed `URL`, or a Forbidden
 * failure with code `Http.SsrfBlocked` and metadata `reason` ({@link SsrfBlockReason}):
 *
 * 1. Not an absolute URL, a scheme other than `https:` (`http:` too with `allowHttp`), or a port
 *    outside `allowedPorts` → `RequestNotAllowed`.
 * 2. A host in `blockedHosts` → `HostNotAllowed`. A host in `allowedHosts` → success.
 * 3. An IP literal is checked as is. A host name is resolved with `resolve`; no resolver, no
 *    address or a resolver error → `HostNotAllowed` (fail closed).
 * 4. Any address that {@link isBlockedAddress} refuses or that is in `blockedNetworks`, and is not
 *    in `allowedNetworks` → `AddressNotAllowed`.
 *
 * An invalid CIDR in the options throws a TypeError. A caller abort during `resolve` rejects,
 * even when the resolver ignores the signal.
 * The check does not stop DNS rebinding: the address the HTTP client connects to can differ from
 * the one checked here. Closing that gap needs a DNS lookup hook in the HTTP client itself.
 */
export async function checkOutboundUrl(
  url: string | URL,
  options: SsrfOptions & { signal?: AbortSignal | null } = {},
): Promise<Result<URL>> {
  return checkCompiled(url, options, compileRules(options), options.signal ?? undefined);
}

async function checkCompiled(
  url: string | URL,
  options: SsrfOptions,
  rules: CompiledRules,
  signal: AbortSignal | undefined,
): Promise<Result<URL>> {
  if (!URL.canParse(url)) return blocked('RequestNotAllowed', `'${url}' is not an absolute URL.`);
  const target = new URL(url);
  if (target.protocol !== 'https:' && !(options.allowHttp && target.protocol === 'http:'))
    return blocked('RequestNotAllowed', `Scheme '${target.protocol}' is not allowed.`);
  const port = Number(target.port || (target.protocol === 'https:' ? 443 : 80));
  if (options.allowedPorts && !options.allowedPorts.includes(port))
    return blocked('RequestNotAllowed', `Port ${port} is not allowed.`);

  const host = hostKey(target.hostname);
  if (rules.blockedHosts.has(host))
    return blocked('HostNotAllowed', `Host '${host}' is not allowed.`);
  if (rules.allowedHosts.has(host)) return R.success(target);

  let addresses: readonly string[] = [host];
  if (!isIpLiteral(host)) {
    if (!options.resolve)
      return blocked('HostNotAllowed', `Host '${host}' cannot be checked without a resolver.`);
    try {
      addresses = await withAbort(options.resolve(host, signal), signal);
    } catch (e) {
      rethrowIfAborted(e, signal);
      return blocked('HostNotAllowed', `Host '${host}' could not be resolved.`);
    }
    if (addresses.length === 0)
      return blocked('HostNotAllowed', `Host '${host}' has no addresses.`);
  }

  const denied = addresses.find(
    (a) =>
      (isBlockedAddress(a) || inNetworks(a, rules.blockedNets)) &&
      !inNetworks(a, rules.allowedNets),
  );
  return denied === undefined
    ? R.success(target)
    : blocked('AddressNotAllowed', `Address '${denied}' of host '${host}' is not allowed.`);
}

/**
 * `fetch` that runs {@link checkOutboundUrl} before the request and again before every redirect.
 * Returns the final `Response` whatever its status (pass it to `responseToResult`), or a failure:
 * `Http.SsrfBlocked` (Forbidden) when a check fails, `Http.Timeout` (Unexpected) when `timeout`
 * (30 s) elapses before the final response headers, or an Unexpected failure for a network error.
 * A caller abort (`init.signal`) rejects with the abort reason. An invalid CIDR in the options
 * throws a TypeError, and an invalid `maxRedirects` or `timeout` a RangeError, before any request.
 *
 * Redirects are followed by hand (`redirect` is always `'manual'`), at most `maxRedirects` (5):
 * 303 (except for HEAD), and 301/302 after a POST, switch to GET without a body; a redirect to
 * another origin drops the `Authorization`, `Cookie` and `Proxy-Authorization` headers. A runtime
 * that hides redirects (`opaqueredirect`, as in browsers) gives `RequestNotAllowed`. A stream body
 * cannot be sent again after a 307/308 redirect. DNS rebinding is not prevented.
 */
export async function guardedFetch(
  url: string | URL,
  init: GuardedFetchInit = {},
): Promise<Result<Response>> {
  const {
    allowHttp: _allowHttp,
    allowedPorts: _allowedPorts,
    blockedHosts: _blockedHosts,
    allowedHosts: _allowedHosts,
    blockedNetworks: _blockedNetworks,
    allowedNetworks: _allowedNetworks,
    resolve: _resolve,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    timeout = DEFAULT_HTTP_TIMEOUT_MS,
    ...request
  } = init;
  if (!Number.isInteger(maxRedirects) || maxRedirects < 0)
    throw new RangeError(`maxRedirects must be a non-negative integer (got ${maxRedirects}).`);
  assertTimeout(timeout);
  const rules = compileRules(init);
  const callerSignal = init.signal ?? undefined;
  const timer = new AbortController();
  const signal = callerSignal ? AbortSignal.any([callerSignal, timer.signal]) : timer.signal;
  const handle = startTimeout(timeout, timer);
  try {
    return await follow(url, init, request, rules, maxRedirects, signal);
  } catch (e) {
    if (callerSignal?.aborted || !timer.signal.aborted) throw e;
    return R.failure(Err.fromException(e, ErrorType.Unexpected, HTTP_TIMEOUT_CODE));
  } finally {
    clearTimeout(handle);
  }
}

async function follow(
  url: string | URL,
  options: SsrfOptions,
  request: RequestInit,
  rules: CompiledRules,
  maxRedirects: number,
  signal: AbortSignal,
): Promise<Result<Response>> {
  const headers = new Headers(request.headers);
  let method = (request.method ?? 'GET').toUpperCase();
  let body = request.body ?? null;
  let current: string | URL = url;

  for (let redirects = 0; ; redirects++) {
    const checked = await checkCompiled(current, options, rules, signal);
    if (!checked.ok) return R.failureFrom(checked.errors);
    const target = checked.value;

    let response: Response;
    try {
      response = await fetch(target, {
        ...request,
        method,
        headers,
        body,
        redirect: 'manual',
        signal,
      });
    } catch (e) {
      rethrowIfAborted(e, signal);
      return R.failure(Err.fromException(e, ErrorType.Unexpected));
    }
    if (response.type === 'opaqueredirect') {
      return blocked('RequestNotAllowed', 'The redirect target is hidden and cannot be checked.');
    }
    const location = REDIRECT_STATUSES.has(response.status)
      ? response.headers.get('location')
      : null;
    if (location === null) return R.success(response);
    discardBody(response);
    if (redirects >= maxRedirects)
      return blocked('RedirectLimitExceeded', `More than ${maxRedirects} redirects.`);

    if (!URL.canParse(location, target))
      return blocked('RequestNotAllowed', `Redirect location '${location}' is not a valid URL.`);
    const next = new URL(location, target);
    const status = response.status;
    if ((status === 303 && method !== 'HEAD') || (status <= 302 && method === 'POST')) {
      method = 'GET';
      body = null;
      for (const name of BODY_HEADERS) headers.delete(name);
    }
    if (next.origin !== target.origin) {
      for (const name of CREDENTIAL_HEADERS) headers.delete(name);
    }
    current = next;
  }
}
