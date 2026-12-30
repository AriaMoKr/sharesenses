import test from 'node:test';
import assert from 'node:assert/strict';
import { startAt } from '../public/js/sdp.js';

const sdp = [
  'v=0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'a=rtpmap:111 opus/48000/2',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 103',
  'a=rtpmap:96 VP8/90000',
  'a=rtpmap:97 rtx/90000',
  'a=fmtp:97 apt=96',
  'a=rtpmap:103 H264/90000',
  'a=fmtp:103 level-asymmetry-allowed=1;packetization-mode=1',
  '',
].join('\r\n');

test('each video format gets the rate, whether or not it had settings', () => {
  const out = startAt(sdp, 4000).split('\r\n');
  assert.equal(out[out.indexOf('a=rtpmap:96 VP8/90000') + 1], 'a=fmtp:96 x-google-start-bitrate=4000');
  assert.ok(out.includes('a=fmtp:103 level-asymmetry-allowed=1;packetization-mode=1;x-google-start-bitrate=4000'));
});

test('or only the pictures that are asked for, each by its mid', () => {
  const two = [...sdp.split('\r\n').slice(0, -1), 'a=mid:1', 'm=video 9 UDP/TLS/RTP/SAVPF 96', 'a=mid:2', 'a=rtpmap:96 VP8/90000', ''].join('\r\n');
  const [first, later] = startAt(two, 4000, (mid) => mid !== '2').split('a=mid:1');
  assert.equal(first, startAt(sdp, 4000));
  assert.equal(later, two.split('a=mid:1')[1]);
});

test('sound and resending are left as they were, and nothing else changes', () => {
  const out = startAt(sdp, 4000).split('\r\n');
  assert.ok(out.includes('a=fmtp:111 minptime=10;useinbandfec=1'));
  assert.ok(out.includes('a=fmtp:97 apt=96'));
  assert.equal(out.length, sdp.split('\r\n').length + 1);
  assert.equal(out.at(-1), '');
  const data = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=sctp-port:5000\r\n';
  assert.equal(startAt(data, 4000), data);
});
