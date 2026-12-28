import { defineConfig, type Connect, type Plugin } from 'vite';
import { localizePage, siteFiles } from './src/content/page';

const urlOf = (req: object): string => (req as { url?: string }).url ?? '';

const redirectTurkish: Connect.NextHandleFunction = (req, res, next) => {
  const turkish = /^\/tr(\?.*)?$/.exec(urlOf(req));
  if (!turkish) return next();
  res.statusCode = 301;
  res.setHeader('Location', `/tr/${turkish[1] ?? ''}`);
  res.end();
};

function readablePages(): Plugin {
  return {
    name: 'readable-pages',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use(redirectTurkish);
      server.middlewares.use((req, res, next) => {
        const url = urlOf(req);
        const file = siteFiles()[url.slice(1)];
        if (file === undefined) return next();
        res.setHeader('Content-Type', `${url.endsWith('.xml') ? 'application/xml' : 'text/plain'}; charset=utf-8`);
        res.end(file);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirectTurkish);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.server) return localizePage(html, ctx.originalUrl?.startsWith('/tr/') ? 'tr' : 'en');
      },
    },
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (index?.type !== 'asset') throw new Error('index.html is not in the bundle');
      const template = String(index.source);
      index.source = localizePage(template, 'en');
      this.emitFile({ type: 'asset', fileName: 'tr/index.html', source: localizePage(template, 'tr') });
      for (const [fileName, source] of Object.entries(siteFiles())) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

export default defineConfig({ plugins: [readablePages()] });
