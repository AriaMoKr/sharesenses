// The first page: which device this is, and the code. Both go in the address, so a reload comes back
// to the same place; then the device's own module takes over.
import { codeInAddress, freshCode, keepCode, lastCode, readCode } from './code.js';

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const ROLES = { camera: () => import('./camera-page.js'), viewer: () => import('./viewer-page.js') };

const storage = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();

/** @param {'camera'|'viewer'} role @param {string} code */
async function become(role, code) {
  keepCode(storage, code);
  const url = new URL(location.href);
  url.searchParams.set('as', role);
  url.searchParams.set('room', code);
  history.replaceState(null, '', url);
  try {
    const { open } = await ROLES[role]();
    $('start').hidden = true;
    $(role).hidden = false;
    open(code);
  } catch (err) {
    console.error(err);
    $('start-error').textContent = `This page didn’t load properly: ${err.message}. Reload it to try again.`;
  }
}

for (const back of document.querySelectorAll('a.back')) back.setAttribute('href', location.pathname);

// The likelier button comes first, which is also the one Enter presses: the camera on a tablet or phone.
if (matchMedia('(pointer: coarse)').matches && !/OculusBrowser/.test(navigator.userAgent)) {
  const [viewer, camera] = $('start-form').querySelectorAll('button[name=as]');
  viewer.before(camera);
  viewer.classList.remove('main');
  camera.classList.add('main');
}

const role = new URL(location.href).searchParams.get('as');
const code = codeInAddress(location.href);
$('code').value = code ?? lastCode(storage) ?? freshCode();
$('new-code').onclick = () => {
  $('code').value = freshCode();
  $('start-error').textContent = '';
};
$('start-form').onsubmit = (e) => {
  e.preventDefault();
  const typed = readCode($('code').value);
  if (!typed) {
    $('start-error').textContent = 'A code has 8 to 32 letters and digits, such as k3vd-q8hn.';
    $('code').focus();
    return;
  }
  become(e.submitter?.value === 'camera' ? 'camera' : 'viewer', typed);
};

if (!window.isSecureContext) {
  // Browsers give the camera and VR only to pages that came safely.
  $('start-error').textContent = 'Open this page over https, or as http://localhost. At this address the browser won’t allow the camera or VR.';
  for (const b of $('start-form').querySelectorAll('button[name=as]')) b.disabled = true;
} else if (code && (role === 'camera' || role === 'viewer')) become(role, code);
