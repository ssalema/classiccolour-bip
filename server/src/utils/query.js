/** Escapes user input so it can be safely embedded in a RegExp. */
export function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Lower-cased, de-duplicated words of a name, stored for index-backed search.
 * e.g. "Asian Paints (Royale)" -> ["asian", "paints", "royale"]
 */
export function searchWords(...texts) {
  return [
    ...new Set(
      texts
        .join(' ')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
    ),
  ];
}

/** Matches documents where every typed word starts one of the stored words. */
export function wordPrefixFilter(field, search) {
  const words = searchWords(search);
  if (!words.length) return null;
  return { [field]: { $all: words.map((w) => new RegExp(`^${escapeRegex(w)}`)) } };
}

export function buildPaginationMeta({ page, limit, total }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 };
}

/** Sort spec with an `_id` tie-breaker, so paging is stable. */
export const sortSpec = (sort, order) => {
  const direction = order === 'asc' ? 1 : -1;
  return { [sort]: direction, _id: direction };
};

/** `{ $gte, $lte }` date filter from optional bounds. */
export function dateRange(from, to) {
  if (!from && !to) return undefined;
  const range = {};
  if (from) range.$gte = from;
  if (to) range.$lte = to;
  return range;
}
