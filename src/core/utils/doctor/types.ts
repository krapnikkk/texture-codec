import type { CodecContainer } from '../../codecs/capability-matrix';

export type TextureDoctorInputKind = 'container' | 'raster';
export type TextureDoctorSeverity = 'ok' | 'info' | 'warning' | 'critical';

export type TextureDoctorIssueCode =
  | 'oversizedTexture'
  | 'missingMipmaps'
  | 'nonPowerOfTwo'
  | 'blockMisaligned'
  | 'alphaWasted'
  | 'largePayload'
  | 'highBitsPerPixel'
  | 'cubemapOrArray'
  | 'volumeTexture'
  | 'decodeFailed'
  | 'unknownInput';

export interface TextureDoctorDetection {
  kind: TextureDoctorInputKind;
  container?: CodecContainer;
  sourceLabel: string;
}

export interface TextureDoctorContainerDetails {
  container?: CodecContainer;
  format?: string;
  width?: number;
  height?: number;
  depth?: number;
  mipLevels?: number;
  layers?: number;
  faces?: number;
  surfaces?: number;
  blockWidth?: number;
  blockHeight?: number;
  hasAlphaFormat?: boolean;
  supercompression?: string;
  metadataBytes?: number;
  notes?: string[];
}

export interface TextureDoctorChannelStats {
  pixels: number;
  alphaMin: number;
  alphaMax: number;
  alphaAverage: number;
  alphaCoveragePercent: number;
  transparentPercent: number;
  translucentPercent: number;
  opaquePercent: number;
  averageRed: number;
  averageGreen: number;
  averageBlue: number;
  lumaAverage: number;
  isOpaque: boolean;
}

export interface TextureDoctorMetrics {
  rawRgbaBytes: number;
  encodedBytes: number;
  compressionRatio: number;
  bitsPerPixel: number;
  megapixels: number;
  aspectRatio: number;
}

export interface TextureDoctorIssue {
  code: TextureDoctorIssueCode;
  severity: TextureDoctorSeverity;
  params: Record<string, string | number | boolean>;
}

export type TextureDoctorPlatformId =
  | 'webgl'
  | 'webgpu'
  | 'ios'
  | 'android'
  | 'desktop'
  | 'engines';

export type TextureDoctorCompatibilityStatus =
  | 'supported'
  | 'transcode'
  | 'conditional'
  | 'unsupported';

export type TextureDoctorCompatibilityReasonCode =
  | 'universalTranscode'
  | 'bcNativeDesktop'
  | 'bcWebExtension'
  | 'bcMobileUnsupported'
  | 'astcNativeApple'
  | 'astcAndroidConditional'
  | 'astcWebConditional'
  | 'astcDesktopLimited'
  | 'etcNativeMobile'
  | 'etcWebConditional'
  | 'etcDesktopLimited'
  | 'pvrtcLegacyApple'
  | 'pvrtcUnsupported'
  | 'crnTranscodeRuntime'
  | 'hdrFloatConditional'
  | 'rawRasterNeedsCompression'
  | 'containerEngineImport'
  | 'containerLegacyWrapper'
  | 'decodeErrorRisk'
  | 'topologyConstraint';

export interface TextureDoctorPlatformCompatibility {
  platform: TextureDoctorPlatformId;
  status: TextureDoctorCompatibilityStatus;
  reason: TextureDoctorCompatibilityReasonCode;
}

export type TextureDoctorSuggestionCode =
  | 'transcodeDdsToKtx2'
  | 'transcodeKtx2ToDds'
  | 'encodeToKtx2'
  | 'openContainerDecoder'
  | 'openPlatformPresets'
  | 'compareFormats'
  | 'checkWebGpuSupport'
  | 'openHdrViewer';

export interface TextureDoctorSuggestion {
  code: TextureDoctorSuggestionCode;
  href: string;
  container?: CodecContainer;
}

export interface TextureDoctorReport {
  fileName: string;
  fileSize: number;
  kind: TextureDoctorInputKind;
  container?: CodecContainer;
  sourceLabel: string;
  width: number;
  height: number;
  format: string;
  depth: number;
  mipLevels: number;
  layers: number;
  faces: number;
  blockWidth?: number;
  blockHeight?: number;
  score: number;
  status: 'healthy' | 'review' | 'risky' | 'blocked';
  previewDecoded: boolean;
  decodeError?: string;
  metrics: TextureDoctorMetrics;
  channelStats: TextureDoctorChannelStats | null;
  issues: TextureDoctorIssue[];
  platformCompatibility: TextureDoctorPlatformCompatibility[];
  suggestions: TextureDoctorSuggestion[];
  containerDetails?: TextureDoctorContainerDetails;
}

export const TEXTURE_DOCTOR_ACCEPT =
  '.astc,.basis,.crn,.dds,.ktx,.ktx2,.pkm,.pvr,.png,.jpg,.jpeg,.webp,.gif,.avif,.bmp,.tga,.tif,.tiff,.hdr,.exr';
