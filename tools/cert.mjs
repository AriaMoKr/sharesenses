// This computer's own certificate, so that devices at home can open the page over https without it
// being published (tools/serve-https.mjs). openssl makes two, kept in ~/.telep, outside the project:
//   ca.crt      the authority, which a device can be told to trust. It can vouch only for localhost,
//               this computer's name and addresses on private networks (its name constraints), so a
//               device that trusts it can't be fooled about any site on the internet, even if
//               someone took its key.
//   server.crt  what the page is served with, signed by the authority. It is made again when this
//               computer's address changes or its time runs out. Devices go on trusting it, since
//               the authority stays.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

export const FOLDER = join(homedir(), '.telep');
const AUTHORITY_DAYS = 3650;
/** Apple's devices refuse a server's certificate made for longer than 398 days. */
export const SERVER_DAYS = 397;
const RENEW_WITH_DAYS_LEFT = 30;
const DAY = 24 * 60 * 60 * 1000;

/** The private networks, as addresses and masks: what the authority may vouch for besides this computer's names. */
const PRIVATE = [['127.0.0.0', '255.0.0.0'], ['10.0.0.0', '255.0.0.0'], ['172.16.0.0', '255.240.0.0'], ['192.168.0.0', '255.255.0.0']];
const number = (address) => address.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** Whether an IPv4 address is on a private network. @param {string} address */
export function isPrivate(address) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return false;
  return PRIVATE.some(([net, mask]) => (number(address) & number(mask)) === (number(net) & number(mask)));
}

/** This computer's name on the home network, such as 'desk.local'. @param {string} [name] */
export const localName = (name = hostname()) => `${name.toLowerCase().split('.')[0].replace(/[^a-z0-9-]/g, '-')}.local`;

/** This computer's address on the network it goes out by, or null without one. Nothing is sent. @returns {Promise<string|null>} */
export function homeAddress() {
  const socket = createSocket('udp4');
  return new Promise((done) => {
    const answer = (address) => {
      socket.close();
      done(address);
    };
    socket.once('error', () => answer(null));
    socket.connect(9, '192.0.2.1', () => answer(socket.address().address)); // an address for documentation
  });
}

function openssl(...args) {
  try {
    execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    if (/** @type {any} */ (err).code === 'ENOENT') throw new Error('openssl was not found. MSYS2 UCRT64, Linux and macOS have it.');
    throw new Error(`openssl ${args[0]}: ${String(/** @type {any} */ (err).stderr ?? err).trim()}`);
  }
}
const list = (kind, items) => items.map((item, i) => `${kind}.${i} = ${item}`).join('\n');
const newKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });

/** Runs `work` with a folder for openssl's settings, removed after. @param {(folder: string) => void} work */
function aside(work) {
  const folder = mkdtempSync(join(tmpdir(), 'telep-cert-'));
  try {
    work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Makes the authority in `folder`. @param {string} folder @param {string} name this computer's (localName) */
function makeAuthority(folder, name) {
  writeFileSync(join(folder, 'ca.key'), newKey(), { mode: 0o600 });
  aside((temp) => {
    const settings = join(temp, 'ca.cnf');
    writeFileSync(settings, `[req]
prompt = no
distinguished_name = who
x509_extensions = authority
[who]
CN = Telepresence page on ${name}
[authority]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, @only
[only]
${list('permitted;DNS', ['localhost', name])}
${list('permitted;IP', PRIVATE.map((p) => p.join('/')))}
`);
    openssl('req', '-x509', '-new', '-config', settings, '-key', join(folder, 'ca.key'), '-sha256', '-days', String(AUTHORITY_DAYS), '-out', join(folder, 'ca.crt'));
  });
}

/**
 * Signs a server's certificate with the authority in `folder`, as server.key and server.crt in `into`.
 * @param {string} folder
 * @param {{ names: string[], addresses: string[] }} server
 * @param {string} [into]
 */
export function sign(folder, { names, addresses }, into = folder) {
  writeFileSync(join(into, 'server.key'), newKey(), { mode: 0o600 });
  aside((temp) => {
    const settings = join(temp, 'server.cnf');
    const request = join(temp, 'server.csr');
    writeFileSync(settings, `[req]
prompt = no
distinguished_name = who
[who]
CN = ${names[0]}
[server]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
subjectAltName = @as
[as]
${list('DNS', names)}
${list('IP', addresses)}
`);
    openssl('req', '-new', '-config', settings, '-key', join(into, 'server.key'), '-out', request);
    openssl('x509', '-req', '-in', request, '-CA', join(folder, 'ca.crt'), '-CAkey', join(folder, 'ca.key'), '-set_serial', `0x01${randomBytes(15).toString('hex')}`,
      '-days', String(SERVER_DAYS), '-sha256', '-extfile', settings, '-extensions', 'server', '-out', join(into, 'server.crt'));
  });
}

/** Whether a certificate has at least `days` left. @param {X509Certificate} cert @param {number} days @param {number} now */
const lasts = (cert, days, now) => Date.parse(cert.validTo) - now > days * DAY;

/**
 * The certificate to serve with, made or renewed where it's needed.
 * @param {{ address: string, name?: string, folder?: string, now?: number }} o  address: this computer's
 *   on the home network
 * @returns {{ key: string, cert: string, ca: string, name: string, madeAuthority: boolean, madeServer: boolean }}
 *   PEM; and whether the authority is new, so that devices must be told to trust it (again)
 */
export function certificate({ address, name = localName(), folder = FOLDER, now = Date.now() }) {
  if (!isPrivate(address)) throw new Error(`${address} is not an address on a home network, so this certificate can't cover it.`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = (f) => join(folder, f);
  const read = (f) => readFileSync(file(f), 'utf8');
  const has = (...files) => files.every((f) => existsSync(file(f)));

  let authority = has('ca.key', 'ca.crt') ? new X509Certificate(read('ca.crt')) : null;
  // Its limits name this computer, so a new name needs a new one.
  const madeAuthority = !authority || !authority.subject.split('\n').includes(`CN=Telepresence page on ${name}`) || !lasts(authority, SERVER_DAYS, now);
  if (madeAuthority) {
    makeAuthority(folder, name);
    authority = new X509Certificate(read('ca.crt'));
  }
  const server = !madeAuthority && has('server.key', 'server.crt') ? new X509Certificate(read('server.crt')) : null;
  const madeServer = !server || !server.checkIssued(/** @type {X509Certificate} */ (authority)) || !server.checkIP(address) || !lasts(server, RENEW_WITH_DAYS_LEFT, now);
  if (madeServer) sign(folder, { names: [name, 'localhost'], addresses: [address, '127.0.0.1'] });
  return { key: read('server.key'), cert: read('server.crt'), ca: read('ca.crt'), name, madeAuthority, madeServer };
}
