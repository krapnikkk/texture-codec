const MEBIBYTE = 1024 * 1024;

/** Structural limits used to keep parser arithmetic and allocations bounded. */
export const PARSER_HARD_LIMITS = Object.freeze({
  maxFileBytes: 256 * 1024 * 1024,
  maxWidth: 32_768,
  maxHeight: 32_768,
  maxDepth: 2_048,
  maxTexels: 268_435_456,
  maxDecodedBytes: 512 * 1024 * 1024,
  maxMetadataBytes: 16 * 1024 * 1024,
});

export interface OperationMemoryBudget {
  maxCompressedInputBytes: number;
  maxWorkerSourceBytes: number;
  maxEstimatedPeakBytes: number;
  maxBatchInputBytes: number;
  maxBatchOutputBytes: number;
}

/** Browser working-set limits. These are intentionally lower than parser hard limits. */
export const OPERATION_MEMORY_BUDGET: Readonly<OperationMemoryBudget> = Object.freeze({
  maxCompressedInputBytes: 64 * MEBIBYTE,
  maxWorkerSourceBytes: 128 * MEBIBYTE,
  maxEstimatedPeakBytes: 512 * MEBIBYTE,
  maxBatchInputBytes: 64 * MEBIBYTE,
  maxBatchOutputBytes: 128 * MEBIBYTE,
});

/** Conservative defaults for ordinary desktop/mobile browser workflows. */
export const DEVICE_RECOMMENDED_LIMITS = Object.freeze({
  maxRgba8Dimension: 4_096,
  maxRgba32fDimension: 2_048,
  maxBatchFiles: 10,
});

/** @deprecated Use PARSER_HARD_LIMITS when implementing parser safety checks. */
export const TEXTURE_LIMITS = PARSER_HARD_LIMITS;

function assertNonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative safe integer, got ${value}`);
  }
}

export function checkedAdd(left: number, right: number, label: string): number {
  assertNonNegativeSafeInteger(left, `${label} left operand`);
  assertNonNegativeSafeInteger(right, `${label} right operand`);
  const result = left + right;
  if (!Number.isSafeInteger(result)) {
    throw new Error(`${label} exceeds the safe integer range`);
  }
  return result;
}

export function checkedMultiply(left: number, right: number, label: string): number {
  assertNonNegativeSafeInteger(left, `${label} left operand`);
  assertNonNegativeSafeInteger(right, `${label} right operand`);
  const result = left * right;
  if (!Number.isSafeInteger(result)) {
    throw new Error(`${label} exceeds the safe integer range`);
  }
  return result;
}

export function checkedCeilDiv(value: number, divisor: number, label: string): number {
  assertNonNegativeSafeInteger(value, label);
  if (!Number.isSafeInteger(divisor) || divisor <= 0) {
    throw new Error(`${label} divisor must be a positive safe integer, got ${divisor}`);
  }
  return Math.ceil(value / divisor);
}

export function assertInputByteLength(byteLength: number, label = 'Texture file'): number {
  assertNonNegativeSafeInteger(byteLength, `${label} byte length`);
  if (byteLength > PARSER_HARD_LIMITS.maxFileBytes) {
    throw new Error(
      `${label} exceeds the ${PARSER_HARD_LIMITS.maxFileBytes}-byte input limit: ${byteLength}`
    );
  }
  return byteLength;
}

export function assertTextureFileSize(data: Uint8Array, label = 'Texture file'): void {
  if (!(data instanceof Uint8Array)) {
    throw new Error(`${label} must be binary data`);
  }
  assertInputByteLength(data.byteLength, label);
}

export function assertAllocationByteLength(byteLength: number, label: string): number {
  assertNonNegativeSafeInteger(byteLength, label);
  if (byteLength > PARSER_HARD_LIMITS.maxDecodedBytes) {
    throw new Error(
      `${label} exceeds the ${PARSER_HARD_LIMITS.maxDecodedBytes}-byte decoded-data limit: ${byteLength}`
    );
  }
  return byteLength;
}

export function assertMetadataByteLength(byteLength: number, label: string): number {
  assertNonNegativeSafeInteger(byteLength, label);
  if (byteLength > PARSER_HARD_LIMITS.maxMetadataBytes) {
    throw new Error(
      `${label} exceeds the ${PARSER_HARD_LIMITS.maxMetadataBytes}-byte metadata limit: ${byteLength}`
    );
  }
  return byteLength;
}

export function assertTextureDimensions(
  width: number,
  height: number,
  depth = 1,
  bytesPerTexel = 4,
  label = 'Texture'
): { texels: number; decodedBytes: number } {
  if (!Number.isSafeInteger(width) || width <= 0 || width > PARSER_HARD_LIMITS.maxWidth) {
    throw new Error(
      `${label} width must be between 1 and ${PARSER_HARD_LIMITS.maxWidth}, got ${width}`
    );
  }
  if (!Number.isSafeInteger(height) || height <= 0 || height > PARSER_HARD_LIMITS.maxHeight) {
    throw new Error(
      `${label} height must be between 1 and ${PARSER_HARD_LIMITS.maxHeight}, got ${height}`
    );
  }
  if (!Number.isSafeInteger(depth) || depth <= 0 || depth > PARSER_HARD_LIMITS.maxDepth) {
    throw new Error(
      `${label} depth must be between 1 and ${PARSER_HARD_LIMITS.maxDepth}, got ${depth}`
    );
  }
  if (!Number.isSafeInteger(bytesPerTexel) || bytesPerTexel <= 0) {
    throw new Error(`${label} bytes per texel must be a positive safe integer, got ${bytesPerTexel}`);
  }

  const planeTexels = checkedMultiply(width, height, `${label} texel count`);
  const texels = checkedMultiply(planeTexels, depth, `${label} texel count`);
  if (texels > PARSER_HARD_LIMITS.maxTexels) {
    throw new Error(`${label} exceeds the ${PARSER_HARD_LIMITS.maxTexels}-texel limit: ${texels}`);
  }

  const decodedBytes = checkedMultiply(texels, bytesPerTexel, `${label} decoded byte length`);
  assertAllocationByteLength(decodedBytes, `${label} decoded byte length`);
  return { texels, decodedBytes };
}

export function assertBrowserCompressedInputByteLength(
  byteLength: number,
  label = 'Browser codec input',
  budget: Partial<OperationMemoryBudget> = OPERATION_MEMORY_BUDGET
): number {
  const maxBytes = budget.maxCompressedInputBytes ?? OPERATION_MEMORY_BUDGET.maxCompressedInputBytes;
  assertNonNegativeSafeInteger(byteLength, `${label} byte length`);
  if (byteLength > maxBytes) {
    throw new Error(
      `${label} exceeds the ${maxBytes}-byte browser input budget: ${byteLength}`
    );
  }
  return byteLength;
}

export function assertBrowserWorkerSourceByteLength(
  byteLength: number,
  label = 'Browser codec source',
  budget: Partial<OperationMemoryBudget> = OPERATION_MEMORY_BUDGET
): number {
  const maxBytes = budget.maxWorkerSourceBytes ?? OPERATION_MEMORY_BUDGET.maxWorkerSourceBytes;
  assertNonNegativeSafeInteger(byteLength, `${label} byte length`);
  if (byteLength > maxBytes) {
    throw new Error(
      `${label} exceeds the ${maxBytes}-byte Worker source budget: ${byteLength}`
    );
  }
  return byteLength;
}

/**
 * Estimates the encode working set retained across the main thread, Worker/WASM,
 * padded source, preview, and comparison/export paths.
 */
export function assertBrowserEncodeOperationBudget(
  sourceByteLength: number,
  width: number,
  height: number,
  label = 'Browser encode',
  budget: Partial<OperationMemoryBudget> = OPERATION_MEMORY_BUDGET
): number {
  const maxPeakBytes = budget.maxEstimatedPeakBytes ?? OPERATION_MEMORY_BUDGET.maxEstimatedPeakBytes;
  assertBrowserWorkerSourceByteLength(sourceByteLength, `${label} source`, budget);
  const { decodedBytes: rgba8Bytes } = assertTextureDimensions(width, height, 1, 4, label);
  const retainedSourceBytes = checkedMultiply(sourceByteLength, 4, `${label} retained source bytes`);
  const derivedRgbaBytes = checkedMultiply(rgba8Bytes, 4, `${label} derived RGBA bytes`);
  const estimatedPeakBytes = checkedAdd(
    retainedSourceBytes,
    derivedRgbaBytes,
    `${label} estimated peak bytes`
  );
  if (estimatedPeakBytes > maxPeakBytes) {
    throw new Error(
      `${label} estimated peak memory ${estimatedPeakBytes} bytes exceeds the ` +
        `${maxPeakBytes}-byte browser operation budget`
    );
  }
  return estimatedPeakBytes;
}
