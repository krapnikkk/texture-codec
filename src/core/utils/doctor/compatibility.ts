import type { CodecContainer } from '../../codecs/capability-matrix';
import type {
  TextureDoctorCompatibilityReasonCode,
  TextureDoctorInputKind,
  TextureDoctorPlatformCompatibility,
  TextureDoctorSuggestion,
} from './types';

function isHdrFormatText(formatText: string): boolean {
  return /\b(bc6h|rgba16f|rgba32f|rgb16f|rgb32f|rg16f|rg32f|r16f|r32f|float|hdr|exr|rgbm|rgbd)\b/.test(
    formatText
  );
}

export function evaluatePlatformCompatibility(input: {
  kind: TextureDoctorInputKind;
  container?: CodecContainer;
  format: string;
  depth: number;
  layers: number;
  faces: number;
  hasDecodeFailure?: boolean;
}): TextureDoctorPlatformCompatibility[] {
  const formatText = input.format.toLowerCase();
  const isUnknownFormat = !formatText || formatText === 'unknown';
  const hasVolumeOrArray = input.depth > 1 || input.layers > 1 || input.faces > 1;

  if (input.hasDecodeFailure && isUnknownFormat) {
    return (['webgl', 'webgpu', 'ios', 'android', 'desktop', 'engines'] as const).map((platform) => ({
      platform,
      status: 'unsupported',
      reason: 'decodeErrorRisk',
    }));
  }

  let entries: TextureDoctorPlatformCompatibility[];

  if (
    input.container === 'basis' ||
    (input.container === 'ktx2' && /basis|etc1s|uastc/.test(formatText))
  ) {
    entries = [
      { platform: 'webgl', status: 'transcode', reason: 'universalTranscode' },
      { platform: 'webgpu', status: 'transcode', reason: 'universalTranscode' },
      { platform: 'ios', status: 'transcode', reason: 'universalTranscode' },
      { platform: 'android', status: 'transcode', reason: 'universalTranscode' },
      { platform: 'desktop', status: 'transcode', reason: 'universalTranscode' },
      { platform: 'engines', status: 'conditional', reason: 'containerEngineImport' },
    ];
  } else if (input.container === 'crn') {
    const isEtc = /etc1|etc2/.test(formatText);
    entries = isEtc
      ? [
          { platform: 'webgl', status: 'transcode', reason: 'crnTranscodeRuntime' },
          { platform: 'webgpu', status: 'conditional', reason: 'crnTranscodeRuntime' },
          { platform: 'ios', status: 'transcode', reason: 'crnTranscodeRuntime' },
          { platform: 'android', status: 'transcode', reason: 'crnTranscodeRuntime' },
          { platform: 'desktop', status: 'unsupported', reason: 'etcDesktopLimited' },
          { platform: 'engines', status: 'conditional', reason: 'crnTranscodeRuntime' },
        ]
      : [
          { platform: 'webgl', status: 'transcode', reason: 'crnTranscodeRuntime' },
          { platform: 'webgpu', status: 'conditional', reason: 'crnTranscodeRuntime' },
          { platform: 'ios', status: 'unsupported', reason: 'bcMobileUnsupported' },
          { platform: 'android', status: 'unsupported', reason: 'bcMobileUnsupported' },
          { platform: 'desktop', status: 'transcode', reason: 'crnTranscodeRuntime' },
          { platform: 'engines', status: 'conditional', reason: 'crnTranscodeRuntime' },
        ];
  } else if (/bc6h/.test(formatText)) {
    entries = [
      { platform: 'webgl', status: 'conditional', reason: 'hdrFloatConditional' },
      { platform: 'webgpu', status: 'conditional', reason: 'hdrFloatConditional' },
      { platform: 'ios', status: 'unsupported', reason: 'bcMobileUnsupported' },
      { platform: 'android', status: 'unsupported', reason: 'bcMobileUnsupported' },
      { platform: 'desktop', status: 'supported', reason: 'bcNativeDesktop' },
      { platform: 'engines', status: 'supported', reason: 'containerEngineImport' },
    ];
  } else if (/bc[1-7]|dxt[1-5]|dxn|ati[12]/.test(formatText)) {
    entries = [
      { platform: 'webgl', status: 'conditional', reason: 'bcWebExtension' },
      { platform: 'webgpu', status: 'conditional', reason: 'bcWebExtension' },
      { platform: 'ios', status: 'unsupported', reason: 'bcMobileUnsupported' },
      { platform: 'android', status: 'unsupported', reason: 'bcMobileUnsupported' },
      { platform: 'desktop', status: 'supported', reason: 'bcNativeDesktop' },
      { platform: 'engines', status: 'supported', reason: 'containerEngineImport' },
    ];
  } else if (input.container === 'astc' || /astc/.test(formatText)) {
    const isAstcHdr = isHdrFormatText(formatText);
    const engineReason: TextureDoctorCompatibilityReasonCode =
      input.container === 'astc' ? 'containerLegacyWrapper' : 'containerEngineImport';
    entries = [
      {
        platform: 'webgl',
        status: 'conditional',
        reason: isAstcHdr ? 'hdrFloatConditional' : 'astcWebConditional',
      },
      {
        platform: 'webgpu',
        status: 'conditional',
        reason: isAstcHdr ? 'hdrFloatConditional' : 'astcWebConditional',
      },
      {
        platform: 'ios',
        status: isAstcHdr ? 'conditional' : 'supported',
        reason: isAstcHdr ? 'hdrFloatConditional' : 'astcNativeApple',
      },
      {
        platform: 'android',
        status: 'conditional',
        reason: isAstcHdr ? 'hdrFloatConditional' : 'astcAndroidConditional',
      },
      { platform: 'desktop', status: 'unsupported', reason: 'astcDesktopLimited' },
      { platform: 'engines', status: 'conditional', reason: engineReason },
    ];
  } else if (/pvrtc/.test(formatText)) {
    entries = [
      { platform: 'webgl', status: 'conditional', reason: 'pvrtcLegacyApple' },
      { platform: 'webgpu', status: 'unsupported', reason: 'pvrtcUnsupported' },
      { platform: 'ios', status: 'conditional', reason: 'pvrtcLegacyApple' },
      { platform: 'android', status: 'unsupported', reason: 'pvrtcUnsupported' },
      { platform: 'desktop', status: 'unsupported', reason: 'pvrtcUnsupported' },
      { platform: 'engines', status: 'conditional', reason: 'pvrtcLegacyApple' },
    ];
  } else if (input.container === 'pkm' || /etc1|etc2|eac/.test(formatText)) {
    const engineReason: TextureDoctorCompatibilityReasonCode =
      input.container === 'pkm' ? 'containerLegacyWrapper' : 'containerEngineImport';
    entries = [
      { platform: 'webgl', status: 'conditional', reason: 'etcWebConditional' },
      { platform: 'webgpu', status: 'conditional', reason: 'etcWebConditional' },
      { platform: 'ios', status: 'supported', reason: 'etcNativeMobile' },
      { platform: 'android', status: 'supported', reason: 'etcNativeMobile' },
      { platform: 'desktop', status: 'unsupported', reason: 'etcDesktopLimited' },
      { platform: 'engines', status: 'conditional', reason: engineReason },
    ];
  } else if (isHdrFormatText(formatText)) {
    entries = (['webgl', 'webgpu', 'ios', 'android', 'desktop', 'engines'] as const).map((platform) => ({
      platform,
      status: 'conditional',
      reason: 'hdrFloatConditional',
    }));
  } else if (input.kind === 'raster' || /rgba8|rgb8|bgra8|argb|l8|r8|rg8/.test(formatText)) {
    entries = (['webgl', 'webgpu', 'ios', 'android', 'desktop', 'engines'] as const).map((platform) => ({
      platform,
      status: 'supported',
      reason: 'rawRasterNeedsCompression',
    }));
  } else {
    entries = (['webgl', 'webgpu', 'ios', 'android', 'desktop', 'engines'] as const).map((platform) => ({
      platform,
      status: 'conditional',
      reason: input.hasDecodeFailure ? 'decodeErrorRisk' : 'containerLegacyWrapper',
    }));
  }

  if (input.depth > 1 || hasVolumeOrArray) {
    return entries.map((entry) => {
      if (input.depth > 1 && entry.status === 'supported') {
        return { ...entry, status: 'conditional', reason: 'topologyConstraint' };
      }
      if (hasVolumeOrArray && entry.platform === 'webgl' && entry.status === 'supported') {
        return { ...entry, status: 'conditional', reason: 'topologyConstraint' };
      }
      return entry;
    });
  }

  return entries;
}

export function buildTextureDoctorSuggestions(input: {
  kind: TextureDoctorInputKind;
  container?: CodecContainer;
  format: string;
  previewDecoded: boolean;
}): TextureDoctorSuggestion[] {
  const suggestions: TextureDoctorSuggestion[] = [];
  const seen = new Set<string>();
  const push = (item: TextureDoctorSuggestion) => {
    if (seen.has(item.href) || suggestions.length >= 4) {
      return;
    }
    seen.add(item.href);
    suggestions.push(item);
  };

  const formatText = input.format.toLowerCase();
  const isHdr = isHdrFormatText(formatText);

  if (input.container === 'dds') {
    push({ code: 'transcodeDdsToKtx2', href: '/dds-to-ktx2' });
    if (input.previewDecoded) {
      push({ code: 'openContainerDecoder', href: '/dds/decode', container: 'dds' });
    }
    if (isHdr) {
      push({ code: 'openHdrViewer', href: '/hdr-viewer' });
    }
    push({ code: 'checkWebGpuSupport', href: '/webgpu-texture-compression-support' });
    return suggestions;
  }

  if (input.container === 'ktx2') {
    push({ code: 'transcodeKtx2ToDds', href: '/ktx2-to-dds' });
    if (input.previewDecoded) {
      push({ code: 'openContainerDecoder', href: '/ktx2/decode', container: 'ktx2' });
    }
    if (isHdr) {
      push({ code: 'openHdrViewer', href: '/hdr-viewer' });
    }
    push({ code: 'checkWebGpuSupport', href: '/webgpu-texture-compression-support' });
    return suggestions;
  }

  if (input.container) {
    if (input.previewDecoded) {
      push({
        code: 'openContainerDecoder',
        href: `/${input.container}/decode`,
        container: input.container,
      });
    }
    push({ code: 'encodeToKtx2', href: '/ktx2/encode' });
    push({ code: 'openPlatformPresets', href: '/platform-presets' });
    push({ code: 'checkWebGpuSupport', href: '/webgpu-texture-compression-support' });
    return suggestions;
  }

  if (isHdr) {
    push({ code: 'openHdrViewer', href: '/hdr-viewer' });
    push({ code: 'encodeToKtx2', href: '/hdr-to-ktx2' });
    push({ code: 'openPlatformPresets', href: '/platform-presets' });
    return suggestions;
  }

  push({ code: 'openPlatformPresets', href: '/platform-presets' });
  push({ code: 'compareFormats', href: '/texture-compression-comparison' });
  push({ code: 'encodeToKtx2', href: '/ktx2/encode' });
  return suggestions;
}
