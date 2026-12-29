// A stand-in for the second headset, for someone with only one: this computer joins with the same code, in a headless
// Chrome, and sends back what it gets. So the headset shows its wearer their own room in depth, after the way there
// and back over the network, and does all it would do with another one.
//   node tools/partner.mjs <code> [--at http://127.0.0.1:8097/]     (npm start or npm run https serves the page)
// It answers only the first headset it meets, since what it sends is what that one sees. Ctrl+C ends it.
import { readFileSync } from 'node:fs';
import { launchChrome, sleep } from 'common/tools/chrome.mjs';
import { readCode } from '../public/js/code.js';

const args = process.argv.slice(2);
const at = args.indexOf('--at');
const site = at >= 0 ? args.splice(at, 2)[1] : 'http://127.0.0.1:8097/';
const code = readCode(args[0]);
if (!code) {
  console.error('Usage: node tools/partner.mjs <code>, with the code the headset shows');
  process.exit(1);
}
const iwer = readFileSync(new URL('../node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8');
const echo = readFileSync(new URL('./echo.js', import.meta.url), 'utf8');

const chrome = await launchChrome({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--window-size=900,700'] });
let over = false;
const end = async () => {
  if (over) return;
  over = true;
  await chrome.close();
  process.exit(0);
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, end); // Ctrl+C, or its window closed
try {
  const page = await chrome.newPage();
  await page.send('Page.enable');
  await page.send('Page.bringToFront');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.telepTest = {};;${iwer};if (location.protocol.startsWith('http')) { window.xr = new IWER.XRDevice(IWER.metaQuest3); window.xr.installRuntime({ forceInstall: true }); }\n${echo}` });
  await page.goto(`${site}?as=both&room=${code}`, 500);
  await page.evaluate(`document.getElementById('microphone').checked = false; document.getElementById('camera-toggle').click()`);
  let said = '';
  let its = null; // the headset it answers
  while (!over) {
    const now = JSON.parse(
      await page.evaluate(`(() => {
        const T = window.telepTest, who = T.mine?.asking;
        const peers = T.link ? [...T.link.session.peers.values()] : [];
        return JSON.stringify({ asking: who && { id: who.id, name: who.name, page: peers.find((p) => p.peerId === who.id)?.page }, on: !!T.mine?.on, status: document.getElementById('viewer-status').textContent, numbers: T.numbers ?? '', here: peers.map((p) => p.peerId) });
      })()`),
    );
    if (now.asking) {
      its ??= now.asking.page === 'both' ? now.asking.id : null;
      const yes = now.asking.id === its;
      await page.evaluate(`telepTest.mine.decide(${JSON.stringify(now.asking.id)}, ${yes})`);
      console.log(
        yes ? `${now.asking.name} may see the echo.`
        : now.asking.page === 'both' ? `Turned down ${now.asking.name}: only one headset gets the echo, its own.`
        : `Turned down ${now.asking.name}, which only looks on. On the headset, go back and choose “Two headsets”.`,
      );
    }
    if (its && !now.here.includes(its)) its = null; // it left, and may come back under another id
    const words = /^Seeing/.test(now.status) ? `Echoing.\n  ${now.numbers.split('\n').slice(0, 2).join('\n  ')}` : now.status;
    if (words !== said) console.log(`${new Date().toLocaleTimeString('en-GB')}  ${words}`);
    said = words;
    await sleep(/^Seeing/.test(now.status) ? 5000 : 500);
  }
} catch (err) {
  if (!over) console.error('The stand-in stopped:', err.message);
} finally {
  await end();
}
