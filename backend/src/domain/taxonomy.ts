export const ALLOWED_CATEGORIES = [
  'programacion',
  'negocios',
  'finanzas',
  'ia',
  'productividad',
  'diseno',
  'salud',
  'ciencia',
  'cultura',
  'otros',
] as const;

export type Category = (typeof ALLOWED_CATEGORIES)[number];

const TAG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidCategory(value: string): value is Category {
  return (ALLOWED_CATEGORIES as readonly string[]).includes(value);
}

export function validateTags(tags: readonly string[]): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (tags.length < 3 || tags.length > 6) {
    errors.push(`Expected between 3 and 6 tags, received ${tags.length}`);
  }

  const seen = new Set<string>();
  for (const tag of tags) {
    if (!TAG_REGEX.test(tag)) {
      errors.push(`Invalid tag "${tag}": must be lowercase alphanumeric with hyphens`);
    }
    if (seen.has(tag)) {
      errors.push(`Duplicate tag "${tag}"`);
    }
    seen.add(tag);
  }

  return { valid: errors.length === 0, errors };
}

export function toSlug(input: string, maxLength = 48): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');

  return normalized.length > 0 ? normalized : 'video';
}
