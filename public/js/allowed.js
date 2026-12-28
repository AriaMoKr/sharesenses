// Who may watch. A code alone doesn't open the camera: the person at it allows each device once, and
// the camera's browser remembers that device by a secret the device keeps (its key). So a headset
// that was allowed can come back later with nobody at the camera, and a stranger with the code only
// gets a question asked.

const VIEWER_KEY = 'telep.viewer';
const ALLOWED_KEY = 'telep.allowed';
const KEY_RE = /^[0-9a-f]{32}$/;
const MOST = 50;

/** @param {unknown} key @returns {key is string} */
export function isKey(key) {
  return typeof key === 'string' && KEY_RE.test(key);
}

/** This device's key, made the first time and kept. @param {Storage|null} storage @returns {string} */
export function viewerKey(storage) {
  try {
    const kept = storage?.getItem(VIEWER_KEY);
    if (isKey(kept)) return kept;
  } catch {
    // Blocked storage: a key for this visit only.
  }
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    storage?.setItem(VIEWER_KEY, key);
  } catch {
    // As above.
  }
  return key;
}

/**
 * The devices this camera has allowed.
 * @param {Storage|null} storage
 */
export function createAllowed(storage) {
  /** @type {string[]} */
  let keys = [];
  try {
    const kept = JSON.parse(storage?.getItem(ALLOWED_KEY) ?? '[]');
    if (Array.isArray(kept)) keys = kept.filter(isKey).slice(-MOST);
  } catch {
    // Nothing readable: everyone is asked about again.
  }
  const save = () => {
    try {
      storage?.setItem(ALLOWED_KEY, JSON.stringify(keys));
    } catch {
      // Allowed for this visit only.
    }
  };
  return {
    get count() {
      return keys.length;
    },
    /** @param {unknown} key */
    has: (key) => isKey(key) && keys.includes(key),
    /** @param {unknown} key */
    add(key) {
      if (!isKey(key) || keys.includes(key)) return;
      keys = [...keys, key].slice(-MOST);
      save();
    },
    /** @param {unknown} key */
    remove(key) {
      if (!keys.includes(/** @type {string} */ (key))) return;
      keys = keys.filter((k) => k !== key);
      save();
    },
    forget() {
      keys = [];
      save();
    },
  };
}
