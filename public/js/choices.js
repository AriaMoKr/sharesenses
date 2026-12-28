// Pure: yes-or-no choices, kept by this browser until they're changed.

/** @param {Pick<Storage, 'getItem'>|null} storage @param {string} name @param {boolean} usual  before anyone chose */
export function choice(storage, name, usual) {
  try {
    const kept = storage?.getItem(`telep.${name}`);
    return kept === 'yes' || kept === 'no' ? kept === 'yes' : usual;
  } catch {
    return usual; // blocked storage
  }
}

/** @param {Pick<Storage, 'setItem'>|null} storage @param {string} name @param {boolean} yes */
export function keepChoice(storage, name, yes) {
  try {
    storage?.setItem(`telep.${name}`, yes ? 'yes' : 'no');
  } catch {
    // It lasts for this visit.
  }
}
