import { useSearchParams } from 'react-router';

/**
 * List filters kept in the URL query string, so filtered views can be linked to and survive a
 * reload. Changing a filter resets the page offset.
 */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>;
  const offset = Math.max(0, Number.parseInt(params.get('offset') ?? '0', 10) || 0);

  /** Updates filters; `keepOffset` is for values that do not filter the list (e.g. a selection). */
  const setFilters = (changes: Partial<Record<K, string>>, { keepOffset = false } = {}) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes) as [K, string | undefined][]) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        if (!keepOffset) next.delete('offset');
        return next;
      },
      { replace: true },
    );

  const setOffset = (value: number) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value > 0) next.set('offset', String(value));
        else next.delete('offset');
        return next;
      },
      { replace: true },
    );

  return { values, offset, setFilters, setOffset };
}
