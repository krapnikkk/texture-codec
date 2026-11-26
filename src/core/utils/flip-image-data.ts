export function flipRgbaRows(
  data: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const rowSize = width * 4;
  const output = new Uint8Array(data.length);

  for (let y = 0; y < height; y += 1) {
    const srcOffset = y * rowSize;
    const dstOffset = (height - 1 - y) * rowSize;
    output.set(data.subarray(srcOffset, srcOffset + rowSize), dstOffset);
  }

  return output;
}

export function flipRgbaColumns(
  data: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const output = new Uint8Array(data.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const srcOffset = (y * width + x) * 4;
      const dstOffset = (y * width + (width - 1 - x)) * 4;
      output[dstOffset] = data[srcOffset];
      output[dstOffset + 1] = data[srcOffset + 1];
      output[dstOffset + 2] = data[srcOffset + 2];
      output[dstOffset + 3] = data[srcOffset + 3];
    }
  }

  return output;
}
