// Pure: a small change to the description of a connection (SDP) as it comes from the other device.

/**
 * Chrome begins every connection at 0.3 Mbit/s and feels its way up, so a 1080p picture begins small:
 * measured on one PC, 480 × 270 for more than 11 s. A rate named beside each video format in the
 * other side's description makes Chrome begin there instead (x-google-start-bitrate, its own; other
 * browsers pass over it). It still slows down when the network can't carry that.
 * @param {string} sdp
 * @param {number} kbps
 * @returns {string}
 */
export function startAt(sdp, kbps) {
  const lines = sdp.split(/\r?\n/);
  const isVideo = /^a=rtpmap:(\d+) (?:VP8|VP9|AV1|H264|H265)\//i;
  const formats = new Set();
  for (const line of lines) {
    const m = isVideo.exec(line);
    if (m) formats.add(m[1]);
  }
  const described = new Set();
  for (const line of lines) {
    const m = /^a=fmtp:(\d+) /.exec(line);
    if (m) described.add(m[1]);
  }
  const extra = `x-google-start-bitrate=${kbps}`;
  return lines
    .flatMap((line) => {
      const fmtp = /^a=fmtp:(\d+) /.exec(line)?.[1];
      if (fmtp && formats.has(fmtp)) return [`${line};${extra}`];
      const format = isVideo.exec(line)?.[1];
      if (format && !described.has(format)) return [line, `a=fmtp:${format} ${extra}`];
      return [line];
    })
    .join('\r\n');
}
