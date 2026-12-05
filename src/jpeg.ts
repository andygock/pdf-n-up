const encoder = new TextEncoder();
const jfif = encoder.encode("JFIF\0");
const icc = encoder.encode("ICC_PROFILE\0");
const adobe = encoder.encode("Adobe");

export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  let offset = 2;
  let inScan = false;
  let sawScan = false;
  let cleaned: Uint8Array | undefined;
  let written = 0;
  let keepFrom = 0;

  while (offset < bytes.length) {
    const start = inScan ? bytes.indexOf(0xff, offset) : offset;
    if (start < 0 || bytes[start] !== 0xff) break;
    offset = start + 1;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];

    // Stuffed bytes and restart markers belong to the compressed scan data.
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7)))
      continue;
    if (marker === 0x01) continue; // TEM has no segment length.
    if (marker === 0xd9 && sawScan) {
      // Discard trailing data after the first complete image.
      if (!cleaned)
        return offset === bytes.length && bytes.byteOffset === 0
          ? bytes
          : bytes.slice(0, offset);
      cleaned.set(bytes.subarray(keepFrom, offset), written);
      return cleaned.subarray(0, written + offset - keepFrom);
    }

    const length = (bytes[offset] << 8) | bytes[offset + 1];
    const end = offset + length;
    if (
      marker < 0xc0 ||
      marker === 0xd8 ||
      marker === 0xd9 ||
      length < 2 ||
      end > bytes.length
    )
      break;

    if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
      const payload = offset + 2;
      const matches = (signature: Uint8Array) =>
        end >= payload + signature.length &&
        signature.every((value, index) => bytes[payload + index] === value);
      // Keep standard colour information and the JFIF header, minus its thumbnail.
      const isJfif = marker === 0xe0 && length >= 16 && matches(jfif);
      const keep =
        (isJfif &&
          length === 16 &&
          bytes[end - 2] === 0 &&
          bytes[end - 1] === 0) ||
        (marker === 0xe2 && length >= 16 && matches(icc)) ||
        (marker === 0xee && length === 14 && matches(adobe));
      if (!keep) {
        cleaned ??= new Uint8Array(bytes.length);
        cleaned.set(bytes.subarray(keepFrom, start), written);
        written += start - keepFrom;
        if (isJfif) {
          cleaned.set([0xff, 0xe0, 0, 16], written);
          cleaned.set(bytes.subarray(payload, payload + 12), written + 4);
          written += 18;
        }
        keepFrom = end;
      }
    }

    inScan = marker === 0xda || (inScan && marker === 0xdc);
    sawScan ||= marker === 0xda;
    offset = end;
  }

  throw new Error("Invalid JPEG marker sequence.");
}
