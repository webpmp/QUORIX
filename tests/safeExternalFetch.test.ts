import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseAndValidateUrlSyntax,
  resolveAndValidatePublicIps,
  safeFetchExternalHtml,
  type RequestFn,
} from '../src/server/safeExternalFetch';

const PUBLIC_IP = '93.184.216.34';
const PUBLIC_IP_2 = '93.184.216.35';
const publicLookup = async () => [{ address: PUBLIC_IP, family: 4 }];

test('parseAndValidateUrlSyntax accepts public http/https and rejects unsafe schemes, credentials, and local hostnames', () => {
  assert.ok(parseAndValidateUrlSyntax('https://www.reuters.com/markets/story'));
  assert.ok(parseAndValidateUrlSyntax('http://example.com/news'));

  assert.equal(parseAndValidateUrlSyntax('file:///etc/passwd'), null);
  assert.equal(parseAndValidateUrlSyntax('javascript:alert(1)'), null);
  assert.equal(parseAndValidateUrlSyntax('ftp://example.com/file'), null);
  assert.equal(parseAndValidateUrlSyntax('https://user:pass@example.com/a'), null);
  assert.equal(parseAndValidateUrlSyntax('http://localhost:3000/api/news'), null);
  assert.equal(parseAndValidateUrlSyntax('http://sub.localhost/api'), null);
  assert.equal(parseAndValidateUrlSyntax('http://service.local/api'), null);
  assert.equal(parseAndValidateUrlSyntax('http://metadata.google.internal/computeMetadata/v1/'), null);
  assert.equal(parseAndValidateUrlSyntax('http://0.0.0.0/'), null);
  assert.equal(parseAndValidateUrlSyntax('http://[::1]/secret'), null);
});

test('resolveAndValidatePublicIps rejects private, loopback, link-local, IPv6 private, IPv4-mapped IPv6, and mixed DNS answers', async () => {
  const blockedLiterals = [
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/internal',
    'http://192.168.1.1/router',
    'http://[::ffff:127.0.0.1]/secret',
    'http://[::ffff:7f00:1]/secret',
    'http://[fc00::1]/internal',
    'http://[fe80::1]/link-local',
    'http://[ff02::1]/multicast',
  ];

  for (const url of blockedLiterals) {
    const parsed = new URL(url);
    assert.equal(await resolveAndValidatePublicIps(parsed, publicLookup), null, `Expected blocked: ${url}`);
  }

  const privateDns = async () => [{ address: '127.0.0.1', family: 4 }];
  assert.equal(
    await resolveAndValidatePublicIps(new URL('https://rebind.example.com/article'), privateDns),
    null,
  );

  const mixedDns = async () => [
    { address: PUBLIC_IP, family: 4 },
    { address: '10.0.0.8', family: 4 },
  ];
  assert.equal(
    await resolveAndValidatePublicIps(new URL('https://mixed.example.com/article'), mixedDns),
    null,
  );

  const resolved = await resolveAndValidatePublicIps(new URL('https://www.reuters.com/markets/story'), publicLookup);
  assert.deepEqual(resolved, [{ address: PUBLIC_IP, family: 4 }]);
});

test('safeFetchExternalHtml blocks unsafe URLs and private DNS targets without making network requests', async () => {
  let requests = 0;
  const requestFn: RequestFn = async () => {
    requests++;
    return { status: 200, headers: { 'content-type': 'text/html' }, body: '<html></html>' };
  };

  const privateRes = await safeFetchExternalHtml('https://private.example.com/article', {
    lookupFn: async () => [{ address: '169.254.169.254', family: 4 }],
    requestFn,
  });
  assert.equal(privateRes.ok, false);
  assert.equal(privateRes.blockedReason, 'blocked-ip');

  const loopbackRes = await safeFetchExternalHtml('http://127.0.0.1:8080/internal', {
    lookupFn: publicLookup,
    requestFn,
  });
  assert.equal(loopbackRes.ok, false);
  assert.equal(loopbackRes.blockedReason, 'blocked-ip');

  const ipv6Res = await safeFetchExternalHtml('http://[fc00::1]/secret', {
    lookupFn: publicLookup,
    requestFn,
  });
  assert.equal(ipv6Res.ok, false);
  assert.equal(ipv6Res.blockedReason, 'blocked-ip');

  const schemeRes = await safeFetchExternalHtml('file:///etc/passwd', {
    lookupFn: publicLookup,
    requestFn,
  });
  assert.equal(schemeRes.ok, false);
  assert.equal(schemeRes.blockedReason, 'invalid-or-blocked-url');

  assert.equal(requests, 0);
});

test('DNS pinning / rebinding: validates once per hop and pins the validated IP', async () => {
  let lookupCalls = 0;
  let seenPinnedIp = '';
  const rebindingLookup = async () => {
    lookupCalls++;
    return lookupCalls === 1
      ? [{ address: PUBLIC_IP, family: 4 }]
      : [{ address: '127.0.0.1', family: 4 }];
  };

  const res = await safeFetchExternalHtml('https://rebind.example.com/news', {
    lookupFn: rebindingLookup,
    requestFn: async (_parsed, pinned) => {
      seenPinnedIp = pinned.address;
      return { status: 200, headers: { 'content-type': 'text/html' }, body: '<meta name="description" content="ok">' };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(lookupCalls, 1);
  assert.equal(seenPinnedIp, PUBLIC_IP);
});

test('redirects to 127.0.0.1, 169.254.169.254, IPv6 loopback, and IPv6 ULA are rejected before fetching', async () => {
  const targets = [
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/secret',
    'http://[fc00::1]/internal',
  ];

  for (const target of targets) {
    const requestedUrls: string[] = [];
    const res = await safeFetchExternalHtml('https://public.example.com/start', {
      lookupFn: publicLookup,
      requestFn: async (parsed) => {
        requestedUrls.push(parsed.toString());
        if (parsed.hostname === 'public.example.com') {
          return { status: 302, headers: { location: target }, body: '' };
        }
        throw new Error(`Prohibited destination was requested: ${parsed.toString()}`);
      },
    });

    assert.equal(res.ok, false, `Expected redirect to ${target} to fail`);
    assert.deepEqual(requestedUrls, ['https://public.example.com/start']);
  }
});

test('redirect loops, excessive redirects, relative redirects, protocol switches, and unsupported protocols are handled safely', async () => {
  // Redirect loop
  const loopRes = await safeFetchExternalHtml('https://loop.example.com/a', {
    lookupFn: publicLookup,
    requestFn: async (parsed) => {
      if (parsed.pathname === '/a') return { status: 302, headers: { location: '/b' }, body: '' };
      return { status: 302, headers: { location: '/a' }, body: '' };
    },
  });
  assert.equal(loopRes.ok, false);
  assert.equal(loopRes.blockedReason, 'redirect-loop');

  // More than 5 redirects
  const excessiveRes = await safeFetchExternalHtml('https://chain.example.com/0', {
    maxRedirects: 5,
    lookupFn: publicLookup,
    requestFn: async (parsed) => {
      const n = Number(parsed.pathname.slice(1));
      return { status: 302, headers: { location: `/${n + 1}` }, body: '' };
    },
  });
  assert.equal(excessiveRes.ok, false);
  assert.equal(excessiveRes.blockedReason, 'too-many-redirects');

  // Relative redirect + HTTP -> HTTPS -> HTTP
  const hops: string[] = [];
  const validChainRes = await safeFetchExternalHtml('http://news.example.com/start', {
    lookupFn: async (h) => [{ address: h === 'news.example.com' ? PUBLIC_IP : PUBLIC_IP_2, family: 4 }],
    requestFn: async (parsed) => {
      hops.push(parsed.toString());
      if (parsed.toString() === 'http://news.example.com/start') {
        return { status: 301, headers: { location: '/relative' }, body: '' };
      }
      if (parsed.toString() === 'http://news.example.com/relative') {
        return { status: 302, headers: { location: 'https://secure.example.com/final' }, body: '' };
      }
      if (parsed.toString() === 'https://secure.example.com/final') {
        return { status: 302, headers: { location: 'http://plain.example.com/done' }, body: '' };
      }
      return { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>done</p>' };
    },
  });
  assert.equal(validChainRes.ok, true);
  assert.deepEqual(hops, [
    'http://news.example.com/start',
    'http://news.example.com/relative',
    'https://secure.example.com/final',
    'http://plain.example.com/done',
  ]);

  // Redirect to unsupported protocol
  const badProtoRes = await safeFetchExternalHtml('https://public.example.com/badproto', {
    lookupFn: publicLookup,
    requestFn: async () => ({ status: 302, headers: { location: 'file:///etc/passwd' }, body: '' }),
  });
  assert.equal(badProtoRes.ok, false);
  assert.equal(badProtoRes.blockedReason, 'invalid-or-blocked-url');
});

test('overall timeout deadline is shared across redirects and maxBytes is forwarded', async () => {
  const seenTimeouts: number[] = [];
  let seenMaxBytes = 0;

  const res = await safeFetchExternalHtml('https://timeout.example.com/1', {
    timeoutMs: 200,
    maxBytes: 150000,
    lookupFn: publicLookup,
    requestFn: async (parsed, _pinned, opts) => {
      seenTimeouts.push(opts.timeoutMs);
      seenMaxBytes = opts.maxBytes;
      await new Promise((r) => setTimeout(r, 30));
      if (parsed.pathname === '/1') {
        return { status: 302, headers: { location: '/2' }, body: '' };
      }
      return { status: 200, headers: { 'content-type': 'text/html' }, body: 'ok' };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(seenMaxBytes, 150000);
  assert.equal(seenTimeouts.length, 2);
  assert.ok(seenTimeouts[1] < seenTimeouts[0], `Expected remaining timeout to decrease: ${seenTimeouts.join(' -> ')}`);
});

test('TLS / request errors fail closed without fallback', async () => {
  await assert.rejects(
    () =>
      safeFetchExternalHtml('https://badcert.example.com/article', {
        lookupFn: publicLookup,
        requestFn: async () => {
          const err: NodeJS.ErrnoException = new Error('self-signed certificate');
          err.code = 'DEPTH_ZERO_SELF_SIGNED_CERT';
          throw err;
        },
      }),
    /self-signed certificate/,
  );
});
