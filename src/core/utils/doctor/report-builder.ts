import type { CodecContainer } from '../../codecs/capability-matrix';
import { isPowerOfTwo } from '../math-utils';
import {
  buildTextureDoctorSuggestions,
  evaluatePlatformCompatibility,
} from './compatibility';
import type {
  TextureDoctorChannelStats,
  TextureDoctorContainerDetails,
  TextureDoctorInputKind,
  TextureDoctorIssue,
  TextureDoctorMetrics,
  TextureDoctorReport,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function getMipCountFromFormat(format: string): number | null {
  const match = format.match(/mip=(\d+)/i);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function analyzeRgbaChannels(
  data: Uint8Array,
  width: number,
  height: number
): TextureDoctorChannelStats {
  const pixels = Math.max(0, width * height);
  if (pixels === 0 || data.length < pixels * 4) {
    return {
      pixels,
      alphaMin: 0,
      alphaMax: 0,
      alphaAverage: 0,
      alphaCoveragePercent: 0,
      transparentPercent: 0,
      translucentPercent: 0,
      opaquePercent: 0,
      averageRed: 0,
      averageGreen: 0,
      averageBlue: 0,
      lumaAverage: 0,
      isOpaque: false,
    };
  }

  let alphaMin = 255;
  let alphaMax = 0;
  let alphaSum = 0;
  let redSum = 0;
  let greenSum = 0;
  let blueSum = 0;
  let transparent = 0;
  let translucent = 0;
  let opaque = 0;

  for (let offset = 0; offset < pixels * 4; offset += 4) {
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const alpha = data[offset + 3];

    redSum += red;
    greenSum += green;
    blueSum += blue;
    alphaSum += alpha;
    alphaMin = Math.min(alphaMin, alpha);
    alphaMax = Math.max(alphaMax, alpha);

    if (alpha === 0) {
      transparent += 1;
    } else if (alpha === 255) {
      opaque += 1;
    } else {
      translucent += 1;
    }
  }

  const nonOpaque = transparent + translucent;
  const averageRed = redSum / pixels;
  const averageGreen = greenSum / pixels;
  const averageBlue = blueSum / pixels;

  return {
    pixels,
    alphaMin,
    alphaMax,
    alphaAverage: round(alphaSum / pixels, 1),
    alphaCoveragePercent: round((nonOpaque / pixels) * 100, 2),
    transparentPercent: round((transparent / pixels) * 100, 2),
    translucentPercent: round((translucent / pixels) * 100, 2),
    opaquePercent: round((opaque / pixels) * 100, 2),
    averageRed: round(averageRed, 1),
    averageGreen: round(averageGreen, 1),
    averageBlue: round(averageBlue, 1),
    lumaAverage: round(averageRed * 0.2126 + averageGreen * 0.7152 + averageBlue * 0.0722, 1),
    isOpaque: alphaMin === 255 && alphaMax === 255,
  };
}

export function buildTextureDoctorReport(input: {
  fileName: string;
  fileSize: number;
  kind: TextureDoctorInputKind;
  sourceLabel: string;
  width: number;
  height: number;
  format: string;
  data?: Uint8Array | null;
  container?: CodecContainer;
  containerDetails?: TextureDoctorContainerDetails | null;
  decodeError?: string | null;
}): TextureDoctorReport {
  const details = input.containerDetails ?? undefined;
  const width = Math.max(0, input.width || details?.width || 0);
  const height = Math.max(0, input.height || details?.height || 0);
  const depth = Math.max(1, details?.depth ?? 1);
  const mipLevels = Math.max(1, details?.mipLevels ?? getMipCountFromFormat(input.format) ?? 1);
  const layers = Math.max(1, details?.layers ?? 1);
  const faces = Math.max(1, details?.faces ?? 1);
  const hasDimensions = width > 0 && height > 0;
  const rawRgbaBytes = hasDimensions ? Math.max(0, width * height * 4) : 0;
  const bitsPerPixel = hasDimensions ? (input.fileSize * 8) / (width * height) : 0;
  const metrics: TextureDoctorMetrics = {
    rawRgbaBytes,
    encodedBytes: input.fileSize,
    compressionRatio:
      hasDimensions && input.fileSize > 0 ? round(rawRgbaBytes / input.fileSize, 2) : 0,
    bitsPerPixel: round(bitsPerPixel, 2),
    megapixels: hasDimensions ? round((width * height) / 1_000_000, 2) : 0,
    aspectRatio: hasDimensions ? round(width / height, 3) : 0,
  };
  const hasDecodedPixels = Boolean(
    input.data && hasDimensions && input.data.length >= width * height * 4
  );
  const channelStats =
    hasDecodedPixels && input.data ? analyzeRgbaChannels(input.data, width, height) : null;
  const decodeError = input.decodeError?.trim() || undefined;
  const previewDecoded = hasDecodedPixels && !decodeError;
  const issues: TextureDoctorIssue[] = [];
  const maxSide = Math.max(width, height);
  const isCompressedContainer = input.kind === 'container';
  const blockWidth = details?.blockWidth;
  const blockHeight = details?.blockHeight;
  const resolvedFormat = details?.format ?? input.format;
  const formatText = `${resolvedFormat} ${input.format}`.toLowerCase();
  const formatHasAlpha =
    details?.hasAlphaFormat === true ||
    /rgba|alpha|bc2|bc3|bc7|dxt3|dxt5|pvrtc.*rgba|etc2_rgba|a1/.test(formatText);

  if (decodeError) {
    issues.push({
      code: 'decodeFailed',
      severity: 'critical',
      params: { reason: decodeError },
    });
  }

  if (hasDimensions) {
    if (maxSide > 16384 || width * height > 134_000_000) {
      issues.push({
        code: 'oversizedTexture',
        severity: 'critical',
        params: { width, height, maxSide },
      });
    } else if (maxSide > 8192 || width * height > 67_000_000) {
      issues.push({
        code: 'oversizedTexture',
        severity: 'warning',
        params: { width, height, maxSide },
      });
    }

    if (mipLevels <= 1 && maxSide >= 512) {
      issues.push({
        code: 'missingMipmaps',
        severity: 'warning',
        params: { maxSide },
      });
    }

    if ((!isPowerOfTwo(width) || !isPowerOfTwo(height)) && maxSide >= 512) {
      issues.push({
        code: 'nonPowerOfTwo',
        severity: 'info',
        params: { width, height },
      });
    }

    if (
      blockWidth &&
      blockHeight &&
      (width % blockWidth !== 0 || height % blockHeight !== 0)
    ) {
      issues.push({
        code: 'blockMisaligned',
        severity: 'warning',
        params: { width, height, blockWidth, blockHeight },
      });
    }

    if (channelStats && formatHasAlpha && channelStats.isOpaque) {
      issues.push({
        code: 'alphaWasted',
        severity: 'info',
        params: { format: resolvedFormat },
      });
    }

    if (isCompressedContainer && input.fileSize >= rawRgbaBytes * 0.95 && rawRgbaBytes > 0) {
      issues.push({
        code: 'largePayload',
        severity: 'warning',
        params: { compressionRatio: metrics.compressionRatio },
      });
    }

    if (isCompressedContainer && metrics.bitsPerPixel > 12) {
      issues.push({
        code: 'highBitsPerPixel',
        severity: 'info',
        params: { bitsPerPixel: metrics.bitsPerPixel },
      });
    }
  }

  if (faces > 1 || layers > 1) {
    issues.push({
      code: 'cubemapOrArray',
      severity: 'info',
      params: { faces, layers },
    });
  }

  if (depth > 1) {
    issues.push({
      code: 'volumeTexture',
      severity: 'info',
      params: { depth },
    });
  }

  const score = clamp(
    100 -
      issues.reduce((sum, issue) => {
        if (issue.severity === 'critical') return sum + 34;
        if (issue.severity === 'warning') return sum + 14;
        if (issue.severity === 'info') return sum + 4;
        return sum;
      }, 0),
    0,
    100
  );
  const status =
    score >= 90 ? 'healthy' : score >= 75 ? 'review' : score >= 50 ? 'risky' : 'blocked';

  const platformCompatibility = evaluatePlatformCompatibility({
    kind: input.kind,
    container: input.container,
    format: resolvedFormat,
    depth,
    layers,
    faces,
    hasDecodeFailure: Boolean(decodeError),
  });
  const suggestions = buildTextureDoctorSuggestions({
    kind: input.kind,
    container: input.container,
    format: resolvedFormat,
    previewDecoded,
  });

  return {
    fileName: input.fileName,
    fileSize: input.fileSize,
    kind: input.kind,
    container: input.container,
    sourceLabel: input.sourceLabel,
    width,
    height,
    format: resolvedFormat,
    depth,
    mipLevels,
    layers,
    faces,
    blockWidth,
    blockHeight,
    score,
    status,
    previewDecoded,
    decodeError,
    metrics,
    channelStats,
    issues,
    platformCompatibility,
    suggestions,
    containerDetails: details,
  };
}
