import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { isPrivateOrReservedIp } from './newsPaywallService';

export interface DnsRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsRecord[]>;

export type RequestFn = (
  parsed: URL,
  pinned: DnsRecord,
  options: {
    timeoutMs: number;
    maxBytes: number;
    headers: Record<string, string>;
  },
) => Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}>;

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  lookupFn?: DnsLookupFn;
  requestFn?: RequestFn;
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  url: string;
  contentType: string;
  body: string;
  blockedReason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.internal',
  '0.0.0.0',
  '::',
  '::1',
]);

export function parseAndValidateUrlSyntax(rawUrl: string): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) return null;
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return null;
  }

  return parsed;
}

export async function resolveAndValidatePublicIps(
  parsed: URL,
  lookupFn: DnsLookupFn = (h) => dns.lookup(h, { all: true }),
): Promise<DnsRecord[] | null> {
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    if (isPrivateOrReservedIp(hostname)) return null;
    return [{ address: hostname, family: ipVersion }];
  }

  try {
    const records = await lookupFn(hostname);
    if (!Array.isArray(records) || records.length === 0) return null;
    for (const rec of records) {
      if (!rec?.address || isPrivateOrReservedIp(rec.address)) {
        return null;
      }
    }
    return records;
  } catch {
    return null;
  }
}

function performPinnedRequest(
  parsed: URL,
  pinned: DnsRecord,
  options: {
    timeoutMs: number;
    maxBytes: number;
    headers: Record<string, string>;
  },
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

    let settled = false;
    const finish = (err?: Error, value?: { status: number; headers: http.IncomingHttpHeaders; body: string }) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value!);
    };

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        agent: false,
        headers: {
          ...options.headers,
          Host: parsed.host,
        },
        ...(isHttps ? { servername: net.isIP(hostname) === 0 ? hostname : undefined } : {}),
        // Pin the validated DNS record directly to the socket connection to prevent DNS rebinding.
        lookup: (_host, lookupOpts, cb) => {
          if (lookupOpts && typeof lookupOpts === 'object' && lookupOpts.all) {
            cb(null, [{ address: pinned.address, family: pinned.family }]);
            return;
          }
          cb(null, pinned.address, pinned.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const headers = res.headers;

        // Do not buffer redirect bodies.
        if (status >= 300 && status < 400) {
          res.resume();
          finish(undefined, { status, headers, body: '' });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (totalBytes + buf.length > options.maxBytes) {
            const remaining = options.maxBytes - totalBytes;
            if (remaining > 0) chunks.push(buf.subarray(0, remaining));
            totalBytes = options.maxBytes;
            res.destroy();
            finish(undefined, {
              status,
              headers,
              body: Buffer.concat(chunks).toString('utf8'),
            });
            return;
          }
          chunks.push(buf);
          totalBytes += buf.length;
        });

        res.on('end', () => {
          finish(undefined, {
            status,
            headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('error', (err) => finish(err));
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error('Request timed out'));
    }, options.timeoutMs);

    req.on('close', () => clearTimeout(timer));
    req.on('error', (err) => finish(err));
    req.end();
  });
}

export async function safeFetchExternalHtml(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 4000;
  const maxRedirects = options.maxRedirects ?? 5;
  const maxBytes = options.maxBytes ?? 150000;
  const headers = options.headers ?? {
    'User-Agent': 'Mozilla/5.0 (compatible; QUORIX/1.0)',
    Accept: 'text/html,application/xhtml+xml',
  };
  const lookupFn = options.lookupFn;
  const requestFn = options.requestFn ?? performPinnedRequest;

  const deadline = Date.now() + timeoutMs;
  const visited = new Set<string>();
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = parseAndValidateUrlSyntax(currentUrl);
    if (!parsed) {
      return { ok: false, status: 0, url: currentUrl, contentType: '', body: '', blockedReason: 'invalid-or-blocked-url' };
    }

    const normalized = parsed.toString();
    if (visited.has(normalized)) {
      return { ok: false, status: 0, url: normalized, contentType: '', body: '', blockedReason: 'redirect-loop' };
    }
    visited.add(normalized);

    const records = await resolveAndValidatePublicIps(parsed, lookupFn);
    if (!records || records.length === 0) {
      return { ok: false, status: 0, url: normalized, contentType: '', body: '', blockedReason: 'blocked-ip' };
    }

    const remainingMs = Math.max(1, deadline - Date.now());
    const response = await requestFn(parsed, records[0], {
      timeoutMs: remainingMs,
      maxBytes,
      headers,
    });

    if (response.status >= 300 && response.status < 400) {
      const locationHeader = response.headers.location;
      const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
      if (!location) {
        return { ok: false, status: response.status, url: normalized, contentType: '', body: '', blockedReason: 'missing-redirect-location' };
      }
      if (hop === maxRedirects) {
        return { ok: false, status: response.status, url: normalized, contentType: '', body: '', blockedReason: 'too-many-redirects' };
      }
      try {
        currentUrl = new URL(location, normalized).toString();
      } catch {
        return { ok: false, status: response.status, url: normalized, contentType: '', body: '', blockedReason: 'invalid-redirect-url' };
      }
      continue;
    }

    const ctHeader = response.headers['content-type'];
    const contentType = (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader || '').toLowerCase();
    const ok = response.status >= 200 && response.status < 300;
    return {
      ok,
      status: response.status,
      url: normalized,
      contentType,
      body: ok ? response.body : '',
    };
  }

  return { ok: false, status: 0, url: currentUrl, contentType: '', body: '', blockedReason: 'too-many-redirects' };
}
