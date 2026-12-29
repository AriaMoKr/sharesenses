// The page over https for devices at home, with this computer's own certificate (cert.mjs), and over
// http for this computer and adb, as npm start does.
//   node tools/serve-https.mjs [--https-port 8497] [--address 192.168.…] [--port 8097]
// Everyone on the home network can open the page then, though not a camera: that takes its code and
// an Allow. Only public/ is served.
import { X509Certificate } from 'node:crypto';
import { createServer } from 'node:https';
import { start } from 'common/tools/serve.mjs';
import { certificate, FOLDER, homeAddress } from './cert.mjs';

/** Where a device gets the authority, to trust it. */
export const AUTHORITY_PATH = '/telep-ca.crt';

/**
 * An https server that answers as `site` does, and gives out the authority.
 * @param {import('node:http').Server} site
 * @param {{ key: string, cert: string, ca: string }} certificates
 */
export function secure(site, { key, cert, ca }) {
  const authority = new X509Certificate(ca).raw;
  return createServer({ key, cert }, (req, res) => {
    if (new URL(req.url ?? '/', 'https://x').pathname !== AUTHORITY_PATH) {
      site.emit('request', req, res);
      return;
    }
    // This type makes an iPad offer to install it.
    res.writeHead(200, { 'content-type': 'application/x-x509-ca-cert', 'content-length': authority.length, 'content-disposition': 'attachment; filename="telep-ca.crt"' });
    res.end(req.method === 'HEAD' ? undefined : authority);
  });
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('tools/serve-https.mjs')) {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const port = Number(option('https-port') ?? 8497);
  const address = option('address') ?? (await homeAddress());
  if (!address) throw new Error('This computer is on no network, so there is no address to serve at.');
  const made = certificate({ address });
  const site = await start(args, { port: 8097, host: '127.0.0.1' });
  const server = secure(site, made);
  await new Promise((ok, fail) => server.once('error', fail).listen(port, () => ok(undefined)));
  console.log(`Share Senses: https://${address}:${port}/`);
  console.log(`to trust it on a device: https://${address}:${port}${AUTHORITY_PATH}`);
  if (made.madeAuthority) console.log(`a new certificate was made, in ${FOLDER}: devices that trusted an earlier one must be told again`);
}
