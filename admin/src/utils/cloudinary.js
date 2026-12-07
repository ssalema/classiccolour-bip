/**
 * Small square Cloudinary thumbnail (2x for sharp screens, auto format/quality) for `size` px.
 * Non-Cloudinary or empty URLs are returned unchanged.
 */
export function thumbnailUrl(url, size) {
  if (!url || !url.includes('res.cloudinary.com/') || !url.includes('/image/upload/')) return url || undefined;
  const px = Math.ceil(size * 2);
  return url.replace('/image/upload/', `/image/upload/c_fill,g_auto,w_${px},h_${px},f_auto,q_auto/`);
}
