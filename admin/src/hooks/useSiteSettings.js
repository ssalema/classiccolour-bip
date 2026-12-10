import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../api/services';
import { queryKeys } from '../api/queryKeys';

const DEFAULT_SITE_NAME = 'Classic Colour';

const EMPTY = {
  siteName: '',
  tagline: '',
  contactNumbers: [],
  email: '',
  address: '',
  logo: { url: '' },
  favicon: { url: '' },
};

/** Last public settings seen on this device, so the logo and name show at once. */
const SETTINGS_CACHE_KEY = 'cc.settings';

function readCachedSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_CACHE_KEY)) ?? undefined;
  } catch {
    return undefined;
  }
}

export function useSiteSettings() {
  const query = useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => settingsApi.public().then((r) => r.data),
    staleTime: 5 * 60 * 1000,
    // Shown immediately, but dated 0 so it is always refetched on load.
    initialData: readCachedSettings,
    initialDataUpdatedAt: 0,
  });

  const settings = useMemo(() => ({ ...EMPTY, ...(query.data ?? {}) }), [query.data]);
  return {
    ...query,
    settings,
    siteName: settings.siteName || DEFAULT_SITE_NAME,
    logoUrl: settings.logo?.url || '',
    faviconUrl: settings.favicon?.url || '',
  };
}

/** Bump (with index.html) when the favicon changes: iOS caches favicons by URL for a long time. */
const BUNDLED_FAVICON = '/favicon.png?v=2';

/** Pads a Cloudinary icon to a square, since iOS stretches non-square favicons. */
const squareIcon = (url, size, background = 'transparent') =>
  url.includes('res.cloudinary.com/') && url.includes('/image/upload/')
    ? url.replace('/image/upload/', `/image/upload/c_pad,w_${size},h_${size},b_${background},f_png/`)
    : url;

const setHeadLink = (id, rel, href) => {
  let link = document.getElementById(id);
  if (!href) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.id = id;
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.href = href;
};

const setMeta = (selector, attr, key, content) => {
  let meta = document.head.querySelector(selector);
  if (!content) {
    meta?.remove();
    return;
  }
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attr, key);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
};

/** Read by the inline script in index.html to title the tab before settings load. */
const SITE_NAME_CACHE_KEY = 'cc.siteName';

const appName = (siteName) => siteName || DEFAULT_SITE_NAME;

/** Browser tab title: the business name with an "ERP" suffix. */
const tabTitle = (siteName) => `${appName(siteName)} - ERP`;

/** Swaps in a data: manifest with the business name; URLs are absolute since it has no base URL. */
const setManifest = (name) => {
  const link = document.getElementById('app-manifest');
  if (!link) return;
  const abs = (path) => new URL(path, window.location.origin).href;
  const manifest = {
    id: abs('/'),
    lang: 'en',
    dir: 'ltr',
    name,
    short_name: name,
    description: name,
    start_url: abs('/'),
    scope: abs('/'),
    display: 'standalone',
    orientation: 'any',
    theme_color: '#0F2A47',
    background_color: '#ffffff',
    icons: [
      { src: abs('/icon-android.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: abs('/icon-android-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: abs('/icon-android-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  link.href = `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
};

/** Syncs tab title, favicon, manifest and meta tags with settings. Mounted once in App. */
export function useDocumentBranding() {
  const { data, dataUpdatedAt, settings, siteName, logoUrl, faviconUrl } = useSiteSettings();
  const { tagline } = settings;

  useEffect(() => {
    // Only server responses are saved (the cached copy is dated 0).
    if (!data || !dataUpdatedAt) return;
    try {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(data));
    } catch {
      // Storage unavailable: branding just loads with the request.
    }
  }, [data, dataUpdatedAt]);

  useEffect(() => {
    // Keep index.html's title (cached name or "Classic Colour") until settings load.
    if (siteName) {
      const title = tabTitle(siteName);
      document.title = title;
      try {
        localStorage.setItem(SITE_NAME_CACHE_KEY, siteName);
      } catch {
        // Storage unavailable: the tab just shows "Classic Colour" until settings load.
      }
      setManifest(title);
      setMeta('meta[name="application-name"]', 'name', 'application-name', title);
      setMeta('meta[name="apple-mobile-web-app-title"]', 'name', 'apple-mobile-web-app-title', title);
      setMeta('meta[property="og:site_name"]', 'property', 'og:site_name', title);
      setMeta('meta[property="og:title"]', 'property', 'og:title', title);
      setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
      setMeta('meta[property="og:image:alt"]', 'property', 'og:image:alt', `${siteName} logo`);
    }
    if (tagline) {
      setMeta('meta[name="description"]', 'name', 'description', tagline);
      setMeta('meta[property="og:description"]', 'property', 'og:description', tagline);
    }
    // Without a logo, keep index.html's static og:image so shared links still preview.
    if (logoUrl) setMeta('meta[property="og:image"]', 'property', 'og:image', logoUrl);
  }, [siteName, tagline, logoUrl]);

  useEffect(() => {
    setHeadLink('app-favicon', 'icon', faviconUrl ? squareIcon(faviconUrl, 128) : BUNDLED_FAVICON);
    setHeadLink('app-touch-icon', 'apple-touch-icon', faviconUrl ? squareIcon(faviconUrl, 180, 'white') : '/apple-icon.png');
  }, [faviconUrl]);
}
