import {
  CODEC_CONTAINERS,
  CODEC_REGISTRY,
  type CodecContainer,
  type ContainerCodecRegistration,
  type PixelTranscodeRouteCapability,
} from './capability-matrix';

export interface ContainerTranscodeCapability {
  sourceContainer: CodecContainer;
  targetContainer: CodecContainer;
  mode: 'pixel-round-trip';
  supportedTargetFormats: readonly string[];
  defaultEncodeOptions: Readonly<Record<string, string | number | boolean>>;
}

type ContainerTranscodeMatrix = Partial<
  Record<CodecContainer, Partial<Record<CodecContainer, ContainerTranscodeCapability>>>
>;

function buildContainerTranscodeMatrix(): ContainerTranscodeMatrix {
  const matrix: ContainerTranscodeMatrix = {};
  for (const sourceContainer of CODEC_CONTAINERS) {
    const routes = CODEC_REGISTRY[sourceContainer]
      .transcodeViaPixels as ContainerCodecRegistration['transcodeViaPixels'];
    if (!routes) continue;

    for (const [targetContainer, route] of Object.entries(routes) as Array<
      [CodecContainer, PixelTranscodeRouteCapability]
    >) {
      matrix[sourceContainer] ??= {};
      matrix[sourceContainer]![targetContainer] = {
        sourceContainer,
        targetContainer,
        mode: 'pixel-round-trip',
        supportedTargetFormats: route.supportedTargetFormats,
        defaultEncodeOptions: route.defaultEncodeOptions,
      };
    }
  }
  return matrix;
}

export const CONTAINER_TRANSCODE_MATRIX = buildContainerTranscodeMatrix();

export function getContainerTranscodeCapability(
  sourceContainer: CodecContainer,
  targetContainer: CodecContainer
): ContainerTranscodeCapability | null {
  return CONTAINER_TRANSCODE_MATRIX[sourceContainer]?.[targetContainer] ?? null;
}

export function isContainerTranscodeSupported(
  sourceContainer: CodecContainer,
  targetContainer: CodecContainer
): boolean {
  return getContainerTranscodeCapability(sourceContainer, targetContainer) !== null;
}

export function getSupportedTranscodeTargets(sourceContainer: CodecContainer): CodecContainer[] {
  return Object.keys(CONTAINER_TRANSCODE_MATRIX[sourceContainer] ?? {}) as CodecContainer[];
}

export function getSupportedTranscodeFormats(
  sourceContainer: CodecContainer,
  targetContainer: CodecContainer
): string[] {
  const capability = getContainerTranscodeCapability(sourceContainer, targetContainer);
  return capability ? [...capability.supportedTargetFormats] : [];
}
