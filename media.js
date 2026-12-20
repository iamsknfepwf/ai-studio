// Length of an MP4/MOV file in seconds, read from the file itself (so the browser
// can't claim a shorter video than was uploaded). null = can't tell.
function videoSeconds(buf) {
  let longest = 0;
  // Returns [type, contentStart, end] for each box between start and end.
  function* boxes(start, end) {
    for (let p = start; p + 8 <= end;) {
      let size = buf.readUInt32BE(p), head = 8;
      const type = buf.toString("latin1", p + 4, p + 8);
      if (size === 1) { if (p + 16 > end) return; size = Number(buf.readBigUInt64BE(p + 8)); head = 16; }
      else if (size === 0) size = end - p;
      if (size < head) return;
      yield [type, p + head, Math.min(end, p + size)];
      p += size;
    }
  }
  // mvhd and mdhd share this layout: version, dates, timescale, duration
  function header(p, end) {
    const v1 = buf[p] === 1, at = p + (v1 ? 20 : 12);
    if (at + (v1 ? 12 : 8) > end) return 0;
    const scale = buf.readUInt32BE(at);
    const length = v1 ? Number(buf.readBigUInt64BE(at + 4)) : buf.readUInt32BE(at + 4);
    if (!scale || (!v1 && length === 0xffffffff)) return 0;
    movieScale ||= scale;
    return length / scale;
  }
  let movieScale = 0, fragmented = false;
  function walk(start, end) {
    for (const [type, p, e] of boxes(start, end)) {
      if (["moov", "trak", "mdia", "mvex"].includes(type)) walk(p, e);
      else if (type === "mvhd" || type === "mdhd") longest = Math.max(longest, header(p, e));
      else if (type === "mehd" && movieScale && p + 8 <= e) longest = Math.max(longest, (buf[p] === 1 ? Number(buf.readBigUInt64BE(p + 4)) : buf.readUInt32BE(p + 4)) / movieScale);
      else if (type === "moof") fragmented = true;
    }
  }
  try { walk(0, buf.length); } catch { return null; }
  // A fragmented file may hold more than its header says, so its length can't be trusted.
  if (fragmented) return null;
  return longest > 0 && Number.isFinite(longest) ? longest : null;
}
module.exports = { videoSeconds };
