import test from 'node:test';
import assert from 'node:assert/strict';
import { createMedian, createMeter, createPace, createTraffic, describePath, describeReceiving, describeSending, describeTraffic } from '../public/js/numbers.js';

const path = (type = 'host') => [
  { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
  { id: 'P', type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.006, localCandidateId: 'L', remoteCandidateId: 'R' },
  { id: 'L', type: 'local-candidate', candidateType: type },
  { id: 'R', type: 'remote-candidate', candidateType: 'host' },
];
const inbound = (t, o = {}) => ({
  id: 'I', type: 'inbound-rtp', kind: 'video', timestamp: t, codecId: 'C', frameWidth: 1920, frameHeight: 1080, framesPerSecond: 30,
  bytesReceived: 0, framesDecoded: 0, totalDecodeTime: 0, jitterBufferDelay: 0, jitterBufferEmittedCount: 0, packetsLost: 0, freezeCount: 0, ...o,
});
const codec = { id: 'C', type: 'codec', mimeType: 'video/H264' };

test('receiving: rates come from two readings', () => {
  const read = createMeter('receiving');
  const first = read([inbound(1000), codec, ...path()]);
  assert.equal(first.width, 1920);
  assert.equal(first.mbps, null);
  assert.equal(first.bufferMs, null);
  const n = read([
    inbound(2000, { bytesReceived: 1_000_000, framesDecoded: 30, totalDecodeTime: 0.12, jitterBufferDelay: 1.2, jitterBufferEmittedCount: 30, packetsLost: 2, freezeCount: 1, powerEfficientDecoder: true }),
    codec,
    ...path(),
  ]);
  assert.equal(n.mbps, 8);
  assert.ok(Math.abs(n.codingMs - 4) < 1e-9);
  assert.ok(Math.abs(n.bufferMs - 40) < 1e-9);
  assert.equal(n.lost, 2);
  assert.equal(n.tripMs, 6);
  assert.equal(n.relayed, false);
  assert.equal(describeReceiving(n, 143.2), [
    '1920 × 1080 · 30 a second · H264 by the chip · 8.0 Mbit/s',
    'delay 143 ms · waiting 40 ms · decoding 4 ms',
    'froze 1 time · 2 packets lost just now',
    'network 6 ms there and back · straight between the devices',
  ].join('\n'));
});

test('sending: what holds it back, and a relay', () => {
  const read = createMeter('sending');
  const out = (t, o) => ({ id: 'O', type: 'outbound-rtp', kind: 'video', timestamp: t, codecId: 'C', frameWidth: 1280, frameHeight: 720, framesPerSecond: 24, bytesSent: 0, framesEncoded: 0, totalEncodeTime: 0, qualityLimitationReason: 'cpu', ...o });
  read([out(0), codec, ...path('relay')]);
  const n = read([out(1000, { bytesSent: 500_000, framesEncoded: 24, totalEncodeTime: 0.24 }), codec, ...path('relay')]);
  assert.equal(n.mbps, 4);
  assert.equal(n.limit, 'cpu');
  assert.equal(n.relayed, true);
  assert.match(describeSending(n), /encoding 10 ms/);
  assert.match(describeSending(n), /through a relay · held back by this device’s speed/);
});

test('a new stream after an old one: the busy one is read, without a jump in its rates', () => {
  const read = createMeter('receiving');
  read([inbound(1000, { bytesReceived: 9e9 })]);
  const n = read([inbound(2000, { bytesReceived: 9e9, framesPerSecond: 0 }), inbound(2000, { id: 'I2', bytesReceived: 1000 })]);
  assert.equal(n.mbps, null);
  assert.equal(n.fps, 30);
});

test('all that goes over a connection, each way, with or without a picture', () => {
  const read = createTraffic();
  const at = (t, bytesReceived, bytesSent) => path().map((r) => (r.type === 'transport' ? { ...r, timestamp: t, bytesReceived, bytesSent } : r));
  const first = read(at(1000, 5000, 9000));
  assert.equal(describeTraffic(first), '');
  assert.equal(describePath(first), 'network 6 ms there and back · straight between the devices');
  const n = read(at(3000, 5000 + 2_825_000, 9000 + 10_000));
  assert.ok(Math.abs(n.inMbps - 11.3) < 1e-9);
  assert.equal(describeTraffic(n), 'all data: 11.3 Mbit/s in, 0.04 out');
  assert.equal(describeTraffic(read(at(4000, 5000 + 2_825_000, 9000 + 10_000))), 'all data: 0.00 Mbit/s in, 0.00 out');
  // Another connection counts from its own start.
  assert.equal(describeTraffic(read(at(5000, 100, 100))), '');
  assert.equal(describeTraffic(read([])), '');
});

test('nothing yet', () => {
  assert.equal(createMeter('receiving')([]), null);
  assert.equal(describeReceiving(null, null), 'No picture yet');
  assert.equal(describeSending(null), '');
  assert.match(describeReceiving(createMeter('receiving')([inbound(1)]), null), /delay not known/);
});

test('the median shrugs off one late frame', () => {
  const m = createMedian(5);
  assert.equal(m.value, null);
  for (const v of [100, 102, 900, 101, 99, NaN]) m.add(v);
  assert.equal(m.value, 101);
  for (let i = 0; i < 5; i++) m.add(50);
  assert.equal(m.value, 50);
  m.clear();
  assert.equal(m.value, null);
});

test('how evenly a device draws', () => {
  const pace = createPace();
  assert.equal(pace.describe(), '');
  let now = 1000;
  for (let i = 0; i < 100; i++) pace.drawn((now += i % 25 === 24 ? 27.8 : 13.9));
  assert.equal(pace.describe(), 'drawing 69 a second, 4 late');
  for (let i = 0; i < 90; i++) pace.drawn((now += 11.1));
  assert.equal(pace.describe(), 'drawing 90 a second');
  assert.equal(pace.describe(), '');
});
