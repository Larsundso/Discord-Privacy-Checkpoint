import { defineConfig, loadEnv } from 'vite';

// Built page may talk to one host only: Discord's CDN, for custom emoji pictures, and the page asks for those
// only while the start page toggle is on. Dev mode skips this so HMR's websocket still works.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://cdn.discordapp.com",
  "connect-src 'self' https://cdn.discordapp.com", // 'self' only loads the bundled igdb-games.txt; the CDN only serves emoji images
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// robots.txt and sitemap.xml need the absolute site URL, so they are written at build time from VITE_SITE_URL (.env).
function seoFiles() {
  let site;
  return {
    name: 'seo-files',
    apply: 'build',
    config(_, { mode }) { site = loadEnv(mode, process.cwd()).VITE_SITE_URL; },
    generateBundle() {
      // index.html appends "/" and "/og.png" to the same value, so a missing or slash-terminated URL must fail the build
      if (!/^https?:\/\/.*[^/]$/.test(site ?? '')) this.error('Set VITE_SITE_URL in .env to the absolute site URL without a trailing slash, e.g. https://example.org');
      const file = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
      file('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
      file('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site}/</loc><lastmod>${new Date().toISOString().slice(0, 10)}</lastmod></url>
  <url><loc>${site}/privacy/</loc><lastmod>${new Date().toISOString().slice(0, 10)}</lastmod></url>
</urlset>
`);
    },
  };
}

export default defineConfig({
  base: '/', // served from the domain root, so the 404 page finds its assets at any depth
  input: { main: 'index.html', privacy: 'privacy/index.html', notFound: '404.html' },
  worker: { format: 'es' },
  plugins: [{
    name: 'csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`),
  }, seoFiles()],
});
