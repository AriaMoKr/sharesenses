// The dev server (common's) on this site's port: node tools/serve.mjs [--port 8097]
// On 127.0.0.1, not "localhost", which on Windows can mean IPv6 only: adb reverse couldn't reach it.
import { start } from 'common/tools/serve.mjs';
await start(process.argv.slice(2), { port: 8097, host: '127.0.0.1' });
