/** Fluent UI badge colours. */
export type BadgeColor =
  'brand' | 'danger' | 'important' | 'informative' | 'severe' | 'subtle' | 'success' | 'warning';

export interface BadgeMeta {
  label: string;
  color: BadgeColor;
}
