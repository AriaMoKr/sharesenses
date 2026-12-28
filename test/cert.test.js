import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { createServer as createSite } from 'node:http';
import { get } from 'node:https';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { certificate, isPrivate, localName, sign, SERVER_DAYS } from '../tools/cert.mjs';
import { AUTHORITY_PATH, secure } from '../tools/serve-https.mjs';

const hasOpenssl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const needs = { skip: hasOpenssl ? false : 'openssl is not installed' };
const made = [];
const folder = () => {
  const f = mkdtempSync(join(tmpdir(), 'telep-test-'));
  made.push(f);
  return f;
};
after(() => made.forEach((f) => rmSync(f, { recursive: true, force: true })));

/** Serves with a certificate, and opens `path` as a device that trusts `ca` and asked for `host`. */
async function visit(certificates, { ca = certificates.ca, host = 'localhost', path = '/' } = {}) {
  const site = createSite((req, res) => res.end(`page ${req.url}`));
  const server = secure(site, certificates);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    return await new Promise((ok, fail) =>
      get({ host: '127.0.0.1', port: server.address().port, path, ca, servername: /^[\d.]+$/.test(host) ? '' : host, headers: { host }, checkServerIdentity: (_, cert) => require_(cert, host) }, (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d)).on('end', () => ok({ body: Buffer.concat(parts), type: res.headers['content-type'] }));
      }).on('error', fail),
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
/** What a browser checks: that the certificate names the address asked for. */
function require_(cert, host) {
  const x = new X509Certificate(cert.raw);
  const ok = /^[\d.]+$/.test(host) ? x.checkIP(host) : x.checkHost(host);
  return ok ? undefined : new Error(`not for ${host}`);
}

test('private addresses, and no others', () => {
  for (const yes of ['192.168.1.20', '10.1.2.3', '172.16.0.1', '172.31.255.255', '127.0.0.1']) assert.ok(isPrivate(yes), yes);
  for (const no of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '11.0.0.1', '', 'desk.local', '1.2.3']) assert.ok(!isPrivate(no), no);
  assert.equal(localName('DESK'), 'desk.local');
  assert.equal(localName('My PC.lan'), 'my-pc.local');
});

test('a device that trusts the authority opens the page, by address and by name', needs, async () => {
  const c = certificate({ address: '192.168.1.20', name: 'desk.local', folder: folder() });
  assert.ok(c.madeAuthority && c.madeServer);
  for (const host of ['192.168.1.20', 'desk.local', 'localhost', '127.0.0.1']) {
    assert.equal(String((await visit(c, { host, path: '/x?room=1' })).body), 'page /x?room=1', host);
  }
  await assert.rejects(visit(c, { host: '192.168.1.21' }), /not for/);
  await assert.rejects(visit(c, { ca: [] }), /unable to|self-signed|issuer/i);
  const given = await visit(c, { path: AUTHORITY_PATH });
  assert.equal(given.type, 'application/x-x509-ca-cert');
  assert.equal(new X509Certificate(given.body).fingerprint256, new X509Certificate(c.ca).fingerprint256);
});

test('what Apple’s devices ask of a certificate', needs, () => {
  const c = certificate({ address: '192.168.1.20', name: 'desk.local', folder: folder() });
  const server = new X509Certificate(c.cert);
  assert.ok(SERVER_DAYS <= 398);
  assert.ok((Date.parse(server.validTo) - Date.parse(server.validFrom)) / 864e5 <= 398);
  assert.deepEqual(server.keyUsage, ['1.3.6.1.5.5.7.3.1']); // Node's name for the extended usage: a server
  assert.equal(server.ca, false);
  assert.equal(new X509Certificate(c.ca).ca, true);
});

test('the authority can’t vouch for anyone else, even with its key', needs, async () => {
  const home = folder();
  const c = certificate({ address: '192.168.1.20', name: 'desk.local', folder: home });
  for (const [n, server] of [{ names: ['example.com'], addresses: ['192.168.1.20'] }, { names: ['desk.local'], addresses: ['8.8.8.8'] }, { names: ['other.local'], addresses: ['127.0.0.1'] }].entries()) {
    const into = join(home, `forged${n}`);
    mkdirSync(into);
    sign(home, server, into);
    const forged = { key: readFileSync(join(into, 'server.key'), 'utf8'), cert: readFileSync(join(into, 'server.crt'), 'utf8'), ca: c.ca };
    await assert.rejects(visit(forged, { host: server.names[0] }), /permitted subtree/i, JSON.stringify(server));
  }
});

test('kept while it fits; a new address or an old age renews it, and devices needn’t be told', needs, () => {
  const home = folder();
  const o = { address: '192.168.1.20', name: 'desk.local', folder: home };
  const first = certificate(o);
  const again = certificate(o);
  assert.deepEqual([again.madeAuthority, again.madeServer, again.cert === first.cert], [false, false, true]);
  const moved = certificate({ ...o, address: '192.168.1.22' });
  assert.deepEqual([moved.madeAuthority, moved.madeServer, moved.ca === first.ca], [false, true, true]);
  assert.ok(new X509Certificate(moved.cert).checkIP('192.168.1.22'));
  const later = certificate({ ...o, address: '192.168.1.22', now: Date.now() + 380 * 864e5 });
  assert.deepEqual([later.madeAuthority, later.madeServer], [false, true]);
  const renamed = certificate({ ...o, name: 'new.local' });
  assert.ok(renamed.madeAuthority);
  assert.throws(() => certificate({ ...o, address: '8.8.8.8' }), /not an address on a home network/);
});
