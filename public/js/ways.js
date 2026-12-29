// Pure: what goes each way between two devices, and how the page says so. Each has a picture and a sound to
// send, and may want only one of the other's, or neither. What is off on either side isn't sent at all
// (camera-page.js holds it back), instead of being hidden or silent only where it arrives.

/** Of a picture and a sound, each by itself. @typedef {{ picture: boolean, sound: boolean }} Both */
export const KINDS = /** @type {const} */ (['picture', 'sound']);

/** What a device wants, by its message: all of it, unless it says otherwise. @param {any} message @returns {Both} */
export const wanted = (message) => ({ picture: message?.picture !== false, sound: message?.sound !== false });

/** 'cameras and microphone': those of the two that are so. @param {Both} which @param {string} cameras @param {string} microphone */
const named = ({ picture, sound }, cameras, microphone) => [picture && cameras, sound && microphone].filter(Boolean).join(' and ');

/** The button that starts what a headset is to send, or stops it. @param {Both} ticked @param {boolean} running */
export function startSays(ticked, running) {
  const its = named(ticked, 'cameras', 'microphone');
  if (!its) return running ? 'Nothing is sent' : 'Nothing to start';
  return `${running ? 'Stop' : 'Start'} my ${its}`;
}

/**
 * How it stands with what one of two headsets sends.
 * @param {Both} on  what is on here
 * @param {Both|null} wants  what whoever is allowed wants of it; null while there is nobody
 */
export function sendingSays(on, wants) {
  const its = named(on, 'cameras', 'microphone');
  if (!its) return 'You send nothing now.';
  if (!wants) return `Your ${its} ${on.picture ? 'are' : 'is'} on. On the other headset, open this page, enter the code and choose “Two headsets”.`;
  const seen = on.picture && wants.picture;
  const heard = on.sound && wants.sound;
  if (seen) return `The other one sees what you see, ${heard ? 'and hears you' : 'but doesn’t hear you'}.`;
  return heard ? 'The other one hears you, but doesn’t see what you see.' : 'The other one gets nothing from you now.';
}

/** What a device has turned off of what it could get, for whoever sends it; '' when nothing. @param {Both} wants @param {string} [whose]  'your' picture and voice, or 'the' picture and sound */
export function turnedOff({ picture, sound }, whose = 'your') {
  const its = named({ picture: !picture, sound: !sound }, `${whose} picture`, `${whose} ${whose === 'your' ? 'voice' : 'sound'}`);
  return its && `They’ve turned ${its} off, so ${picture || sound ? 'it isn’t' : 'they aren’t'} sent.`;
}

/**
 * What you hear of the other headset, said after what you see of it; '' where you see and hear it, as usual.
 * @param {{ wants: Both, sounds: boolean, seen: boolean }} o  sounds: its microphone is on. seen: you see through it
 */
export function hearingSays({ wants, sounds, seen }) {
  if (!wants.sound) return ' Their voice is off.';
  if (!sounds) return ' Their microphone is off.';
  return seen ? '' : ' You hear them.';
}

/**
 * With the picture turned off here: what there is instead.
 * @param {{ wants: Both, sounds: boolean, pairs: boolean }} o  pairs: it's another headset's, and not a tablet's
 */
export function withoutPicture({ wants, sounds, pairs }) {
  if (!wants.sound) return pairs ? 'Their picture and their voice are off.' : 'The picture and the sound are off.';
  return pairs ? `Their picture is off.${hearingSays({ wants, sounds, seen: false })}` : 'The picture is off, and the sound is on.';
}
