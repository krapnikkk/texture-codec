import { getTextureFormatDescriptor } from './texture-format-descriptors';

export type BaseFormatCategory = 'etc' | 'astc' | 'bcn' | 'pvrtc';
export type PvrFormatCategory = BaseFormatCategory | 'uncompressed';
export interface FormatOption {
  value: string;
  label: string;
  description: string;
}

export function guessBaseFormatCategory(format: string): BaseFormatCategory {
  const family = getTextureFormatDescriptor(format)?.family;
  if (family === 'pvrtc' || family === 'etc' || family === 'astc' || family === 'bcn') {
    return family;
  }
  throw new Error(`Texture format does not belong to a base compressed category: ${format}`);
}

export function guessPvrFormatCategory(format: string): PvrFormatCategory {
  const family = getTextureFormatDescriptor(format)?.family;
  if (family === 'pvrtc' || family === 'etc' || family === 'astc' || family === 'bcn') {
    return family;
  }
  if (family === 'raw') {
    return 'uncompressed';
  }
  throw new Error(`Texture format does not belong to a PVR category: ${format}`);
}

export function buildFormatOptions<TCategory extends string>(params: {
  formats: readonly string[];
  categoryResolver: (format: string) => TCategory;
  labelResolver: (format: string) => string;
  descriptionResolver: (format: string) => string;
}): Record<TCategory, FormatOption[]> {
  const { formats, categoryResolver, labelResolver, descriptionResolver } = params;
  const result = {} as Record<TCategory, FormatOption[]>;

  for (const format of formats) {
    const category = categoryResolver(format);
    if (!result[category]) {
      result[category] = [];
    }
    result[category].push({
      value: format,
      label: labelResolver(format),
      description: descriptionResolver(format),
    });
  }

  return result;
}

export function getFirstAvailableCategory<TCategory extends string>(params: {
  formatOptions: Record<TCategory, FormatOption[]>;
  categoryOrder: readonly TCategory[];
  preferredCategory: TCategory;
}): TCategory {
  const { formatOptions, categoryOrder, preferredCategory } = params;
  if ((formatOptions[preferredCategory]?.length ?? 0) > 0) {
    return preferredCategory;
  }
  return categoryOrder.find((category) => (formatOptions[category]?.length ?? 0) > 0) ?? preferredCategory;
}

export function getDefaultFormatForCategory<TCategory extends string>(params: {
  formatOptions: Record<TCategory, FormatOption[]>;
  category: TCategory;
  fallback: string;
}): string {
  const { formatOptions, category, fallback } = params;
  return formatOptions[category]?.[0]?.value ?? fallback;
}
