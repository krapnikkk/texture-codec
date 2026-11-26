import { getTextureFormatDescriptor } from './texture-format-descriptors';

export function formatToDisplayLabel(format: string): string {
  return getTextureFormatDescriptor(format)?.displayName ?? format.replaceAll('_', ' ');
}
