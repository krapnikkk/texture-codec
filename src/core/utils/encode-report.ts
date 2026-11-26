import type { EncodeReport } from '../types/texture';

export interface BuildEncodeReportParams {
  container: string;
  format: string;
  width: number;
  height: number;
  inputBytes: number;
  outputBytes: number;
  rawRgbaBytes: number;
  options?: Record<string, unknown>;
}

interface GpuEstimate {
  bytes: number;
  method: EncodeReport['estimatedGpuMethod'];
}

const UNCOMPRESSED_BYTES_PER_PIXEL: Record<string, number> = {
  A8: 1,
  R8: 1,
  RG8: 2,
  RGB8: 3,
  RGBA8: 4,
  R16F: 2,
  RG16F: 4,
  RG16_UINT: 4,
  RG32_UINT: 8,
  RGB16F: 6,
  RGBA16F: 8,
  R32F: 4,
  RG32F: 8,
  RGB32F: 12,
  RGBA32F: 16,
};

function ceilBlocks(size: number, blockSize: number): number {
  return Math.max(1, Math.ceil(size / blockSize));
}

function estimateBlockBytes(
  width: number,
  height: number,
  blockWidth: number,
  blockHeight: number,
  bytesPerBlock: number
): number {
  return ceilBlocks(width, blockWidth) * ceilBlocks(height, blockHeight) * bytesPerBlock;
}

function normalizeFormat(format: string): string {
  return format.trim().toUpperCase().replace(/\s+/g, '_');
}

function parseAstcBlock(format: string, options?: Record<string, unknown>): [number, number] | null {
  const optionBlockX = typeof options?.blockX === 'number' ? options.blockX : undefined;
  const optionBlockY = typeof options?.blockY === 'number' ? options.blockY : undefined;
  if (optionBlockX && optionBlockY) {
    return [optionBlockX, optionBlockY];
  }

  const match = format.match(/(\d{1,2})[xX×](\d{1,2})/);
  if (!match) {
    return null;
  }

  return [Number(match[1]), Number(match[2])];
}

function estimateEtcBytes(format: string, width: number, height: number): number | null {
  const normalized = normalizeFormat(format);
  if (!normalized.includes('ETC') && !normalized.includes('EAC')) {
    return null;
  }

  const uses16ByteBlocks =
    normalized.includes('RGBA') ||
    normalized.includes('SRGBA') ||
    normalized.includes('RG11') ||
    normalized.includes('EAC_RG');

  return estimateBlockBytes(width, height, 4, 4, uses16ByteBlocks ? 16 : 8);
}

function estimateBcnBytes(format: string, width: number, height: number): number | null {
  const normalized = normalizeFormat(format);
  switch (normalized) {
    case 'BC1':
    case 'DXT1':
    case 'BC4':
      return estimateBlockBytes(width, height, 4, 4, 8);
    case 'BC2':
    case 'BC3':
    case 'DXT3':
    case 'DXT5':
    case 'BC5':
    case 'BC6H':
    case 'BC7':
      return estimateBlockBytes(width, height, 4, 4, 16);
    default:
      return null;
  }
}

function estimatePvrtcBytes(format: string, width: number, height: number): number | null {
  const normalized = normalizeFormat(format);
  if (!normalized.includes('PVRTC')) {
    return null;
  }

  const bitsPerPixel = normalized.includes('2BPP') ? 2 : 4;
  return Math.max(32, Math.ceil((width * height * bitsPerPixel) / 8));
}

function estimateUncompressedBytes(format: string, width: number, height: number): number | null {
  const normalized = normalizeFormat(format);
  const bytesPerPixel = UNCOMPRESSED_BYTES_PER_PIXEL[normalized];
  if (!bytesPerPixel) {
    return null;
  }
  return width * height * bytesPerPixel;
}

function estimateGpuBytes({
  format,
  width,
  height,
  outputBytes,
  options,
}: Pick<BuildEncodeReportParams, 'format' | 'width' | 'height' | 'outputBytes' | 'options'>): GpuEstimate {
  const normalized = normalizeFormat(format);
  const astcBlock = parseAstcBlock(format, options);
  if (astcBlock) {
    return {
      bytes: estimateBlockBytes(width, height, astcBlock[0], astcBlock[1], 16),
      method: 'block-format',
    };
  }

  const bcnBytes = estimateBcnBytes(format, width, height);
  if (bcnBytes !== null) {
    return { bytes: bcnBytes, method: 'block-format' };
  }

  if (normalized.includes('UASTC')) {
    return {
      bytes: estimateBlockBytes(width, height, 4, 4, 16),
      method: 'block-format',
    };
  }

  if (normalized.includes('ETC1S')) {
    return {
      bytes: estimateBlockBytes(width, height, 4, 4, 8),
      method: 'block-format',
    };
  }

  const etcBytes = estimateEtcBytes(format, width, height);
  if (etcBytes !== null) {
    return { bytes: etcBytes, method: 'block-format' };
  }

  const pvrtcBytes = estimatePvrtcBytes(format, width, height);
  if (pvrtcBytes !== null) {
    return { bytes: pvrtcBytes, method: 'block-format' };
  }

  const uncompressedBytes = estimateUncompressedBytes(format, width, height);
  if (uncompressedBytes !== null) {
    return { bytes: uncompressedBytes, method: 'uncompressed-format' };
  }

  return { bytes: outputBytes, method: 'encoded-size' };
}

export function buildEncodeReport({
  container,
  format,
  width,
  height,
  inputBytes,
  outputBytes,
  rawRgbaBytes,
  options,
}: BuildEncodeReportParams): EncodeReport {
  const gpuEstimate = estimateGpuBytes({
    format,
    width,
    height,
    outputBytes,
    options,
  });
  const pixelCount = Math.max(1, width * height);

  return {
    container,
    format,
    width,
    height,
    inputBytes,
    outputBytes,
    rawRgbaBytes,
    compressionRatio: outputBytes > 0 ? inputBytes / outputBytes : 0,
    estimatedGpuBytes: gpuEstimate.bytes,
    estimatedGpuBitsPerPixel: (gpuEstimate.bytes * 8) / pixelCount,
    estimatedGpuMethod: gpuEstimate.method,
  };
}
