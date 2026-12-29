import test from 'node:test';
import assert from 'node:assert/strict';
import { hearingSays, sendingSays, startSays, turnedOff, wanted, withoutPicture } from '../public/js/ways.js';

const of = (picture, sound) => ({ picture, sound });
const [BOTH, SEES, HEARS, NEITHER] = [of(true, true), of(true, false), of(false, true), of(false, false)];

test('all is wanted, unless a device says otherwise', () => {
  assert.deepEqual(wanted({ key: 'x' }), BOTH, 'a page from before there was a choice');
  assert.deepEqual(wanted(undefined), BOTH);
  assert.deepEqual(wanted({ picture: false }), HEARS);
  assert.deepEqual(wanted({ picture: true, sound: false }), SEES);
  assert.deepEqual(wanted({ picture: false, sound: false }), NEITHER);
  assert.deepEqual(wanted({ picture: 0, sound: null }), BOTH, 'only a plain no is one');
});

test('the button names what it starts and stops', () => {
  assert.equal(startSays(BOTH, false), 'Start my cameras and microphone');
  assert.equal(startSays(SEES, false), 'Start my cameras');
  assert.equal(startSays(HEARS, false), 'Start my microphone');
  assert.equal(startSays(HEARS, true), 'Stop my microphone');
  assert.equal(startSays(NEITHER, false), 'Nothing to start');
  assert.equal(startSays(NEITHER, true), 'Nothing is sent');
});

test('the sender reads what the other one gets, whoever turned something off', () => {
  assert.match(sendingSays(BOTH, null), /^Your cameras and microphone are on\. On the other headset/);
  assert.match(sendingSays(HEARS, null), /^Your microphone is on\./);
  assert.equal(sendingSays(BOTH, BOTH), 'The other one sees what you see, and hears you.');
  for (const [on, wants] of [[SEES, BOTH], [BOTH, SEES]]) assert.equal(sendingSays(on, wants), 'The other one sees what you see, but doesn’t hear you.');
  for (const [on, wants] of [[HEARS, BOTH], [BOTH, HEARS]]) assert.equal(sendingSays(on, wants), 'The other one hears you, but doesn’t see what you see.');
  for (const [on, wants] of [[SEES, HEARS], [HEARS, SEES], [BOTH, NEITHER]]) assert.equal(sendingSays(on, wants), 'The other one gets nothing from you now.');
  for (const wants of [null, BOTH, NEITHER]) assert.equal(sendingSays(NEITHER, wants), 'You send nothing now.');
});

test('and which of it they turned off', () => {
  assert.equal(turnedOff(BOTH), '');
  assert.equal(turnedOff(HEARS), 'They’ve turned your picture off, so it isn’t sent.');
  assert.equal(turnedOff(SEES), 'They’ve turned your voice off, so it isn’t sent.');
  assert.equal(turnedOff(NEITHER), 'They’ve turned your picture and your voice off, so they aren’t sent.');
  assert.equal(turnedOff(HEARS, 'the'), 'They’ve turned the picture off, so it isn’t sent.');
  assert.equal(turnedOff(SEES, 'the'), 'They’ve turned the sound off, so it isn’t sent.');
});

test('the wearer reads why there is no picture or no voice', () => {
  assert.equal(hearingSays({ wants: BOTH, sounds: true, seen: true }), '');
  assert.equal(hearingSays({ wants: BOTH, sounds: true, seen: false }), ' You hear them.');
  assert.equal(hearingSays({ wants: BOTH, sounds: false, seen: true }), ' Their microphone is off.');
  assert.equal(hearingSays({ wants: SEES, sounds: true, seen: true }), ' Their voice is off.');
  assert.equal(withoutPicture({ wants: HEARS, sounds: true, pairs: true }), 'Their picture is off. You hear them.');
  assert.equal(withoutPicture({ wants: HEARS, sounds: false, pairs: true }), 'Their picture is off. Their microphone is off.');
  assert.equal(withoutPicture({ wants: NEITHER, sounds: true, pairs: true }), 'Their picture and their voice are off.');
  assert.equal(withoutPicture({ wants: HEARS, sounds: true, pairs: false }), 'The picture is off, and the sound is on.');
  assert.equal(withoutPicture({ wants: NEITHER, sounds: true, pairs: false }), 'The picture and the sound are off.');
});
