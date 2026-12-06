import { createHash } from 'node:crypto';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

/** Public URL for link previews. A localhost URL is useless to WhatsApp & co., so it's ignored in production builds. */
const resolveSiteUrl = (siteUrl, isBuild) =>
  siteUrl && !(isBuild && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(siteUrl)) ? siteUrl : '';

/** Link-preview bots need absolute og:/twitter: URLs, so prefix them with the public site URL. */
const absoluteSocialUrls = (siteUrl) => ({
  name: 'absolute-social-urls',
  transformIndexHtml(html, ctx) {
    if (!siteUrl) {
      if (!ctx.server) {
        console.warn(
          '\n[absolute-social-urls] VITE_SITE_URL is not set to the public URL: shared links will show no preview image.\n',
        );
      }
      // A relative og:url is worse than none.
      return html.replace(/\s*<meta\s+property="og:url"[^>]*>/, '');
    }
    const base = siteUrl.replace(/\/+$/, '');
    return html.replace(
      /(<meta\s+(?:property|name)="(?:og:url|og:image|twitter:image)"\s+content=")\/([^"]*)"/g,
      (_match, head, path) => `${head}${base}/${path}"`,
    );
  },
});

/**
 * Production-only CSP. Inline scripts are allowed by hash so injected ones can't run (dev skipped for HMR).
 * The API may be on another origin (runtime config.js), hence https: in connect-src.
 */
const contentSecurityPolicy = (apiUrl) => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
        ([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`,
      );
      let apiOrigin = '';
      try {
        apiOrigin = apiUrl ? new URL(apiUrl).origin : '';
      } catch {
        // Relative or empty API URL: covered by 'self'.
      }
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${hashes.join(' ')}`,
        // MUI/Emotion inject <style> tags at runtime.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        `connect-src 'self' https: ${apiOrigin}`,
        "worker-src 'self' blob:",
        "frame-src 'self' blob:",
        // useDocumentBranding swaps in a data: manifest carrying the site name.
        "manifest-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');
      return html.replace(
        /<meta charset="UTF-8" \/>/,
        (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy.replace(/\s+/g, ' ').trim()}" />`,
      );
    },
  },
});

/** Preloads Inter latin early; latin-ext (only the ₹ sign) loads on demand, off the critical path. */
const preloadFonts = () => ({
  name: 'preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      return Object.keys(bundle ?? {})
        .filter((file) => /inter-latin-wght-normal-[\w-]+\.woff2$/.test(file))
        .map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' },
          injectTo: 'head',
        }));
    },
  },
});

/** Same headers as public/_headers, for the dev and preview servers. */
const securityHeaders = {
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      absoluteSocialUrls(resolveSiteUrl(env.VITE_SITE_URL, command === 'build')),
      contentSecurityPolicy(env.VITE_API_URL),
      preloadFonts(),
      // DEV_HTTPS=true serves dev over a self-signed https cert, so phone-only
      // browser APIs that need a secure context (the contacts picker) work on the LAN.
      env.DEV_HTTPS === 'true' && basicSsl(),
    ].filter(Boolean),
    define: {
      // Identifies this build; data cached in the browser by an older build is discarded (api/queryPersistence.js).
      __APP_BUILD__: JSON.stringify(String(Date.now())),
    },
    // Pre-bundle lazy deps so dev doesn't force-reload the page on first use.
    optimizeDeps: {
      entries: ['index.html', 'src/**/*.{js,jsx}'],
      include: ['jspdf', 'html2canvas-pro'],
    },
    server: {
      port: 5173,
      // Listen on the LAN so the panel can be opened on a phone (http://<your-ip>:5173).
      host: true,
      headers: securityHeaders,
      // Same-origin proxy in development keeps the refresh cookie SameSite=Strict.
      proxy: {
        '/api': {
          target: env.VITE_PROXY_TARGET || 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 4173,
      host: true,
      headers: securityHeaders,
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            // Small shared libs; without this they'd land in a lazy chunk and be fetched with it.
            if (/node_modules[\\/](dayjs|@babel[\\/]runtime|react-transition-group|dom-helpers)[\\/]/.test(id)) return 'mui';
            // Only MUI's styling core is shared; components stay in the page chunks that use them.
            // Don't add a manual chunk for @mui/x-date-pickers: it would pull shared MUI deps in eagerly.
            if (
              id.includes('@emotion') ||
              /@mui[\\/](system|styled-engine|utils|private-theming|core-downloads-tracker)[\\/]/.test(id) ||
              /@mui[\\/]material[\\/](styles|utils|internal|zero-styled|DefaultPropsProvider)[\\/]/.test(id)
            ) {
              return 'mui';
            }
            // Login carousel only.
            if (/node_modules[\/](swiper|ssr-window|dom7)[\/]/.test(id)) return 'swiper';
            // Icons used across most pages: one shared, long-cached chunk.
            if (id.includes('lucide-react')) return 'lucide';
            if (id.includes('react-hook-form') || id.includes('zod') || id.includes('@hookform')) return 'forms';
            if (/node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/.test(id) && !id.includes('server')) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});
