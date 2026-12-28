import { CONTACT_LINKS, PROFILES } from './contact';
import { L, type Lang, type Localized } from './i18n';
import { CHESS, EASELS } from './landmarks';
import { sentences } from './sentences';
import { STATIONS } from './stations';

/** What the site says to search engines, link previews and programs. All of it comes from the texts the world shows. */

export const SITE = 'https://muratozcan.me';
export const PATH: Record<Lang, string> = { en: '/', tr: '/tr/' };
const NAME = 'Murat Özcan';
const LANGS: Lang[] = ['en', 'tr'];
const LOCALE: Record<Lang, string> = { en: 'en_US', tr: 'tr_TR' };
const IMAGE = `${SITE}/og.jpg`;
const IMAGE_ALT = L(
  'A stone path under a wooden arch with a welcome board, flowers and lanterns on both sides, and the name Murat Özcan.',
  'Üzerinde hoş geldiniz tabelası olan ahşap bir kemerin altından geçen taş yol, iki yanında çiçekler ve fenerler, önde Murat Özcan yazısı.',
);
const NEEDS_JS = L('The 3D world needs JavaScript. This is all of its text.', '3B dünya için JavaScript gerekiyor. İçindeki yazıların hepsi burada.');
const UNIVERSITY = L('Yıldız Technical University', 'Yıldız Teknik Üniversitesi');
const KNOWS = ['C#', '.NET', 'SQL Server', 'Razor', 'Blazor', 'React', 'Tailwind', 'CI/CD'];
const KNOWS_FROM = ['backend', 'frontend', 'data', 'infrastructure', 'security'];

interface Entry {
  title: Localized;
  joke?: Localized;
  body: Localized;
}

const ENTRIES: Entry[] = [
  ...STATIONS.map((s) => ({ title: s.title, joke: s.object, body: s.body })),
  CHESS,
  EASELS,
];

const station = (id: string) => STATIONS.find((s) => s.id === id)!;

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function title(l: Lang): string {
  return `${NAME} – ${station('title').title[l]}`;
}

export function description(l: Lang): string {
  const backend = sentences(station('backend').body[l]).slice(0, 2).join(' ');
  const data = sentences(station('data').body[l]).slice(0, 2).join(' ');
  const last = sentences(station('contact').body[l]).at(-1);
  return `${backend} ${station('data').title[l]}: ${data} ${last}`;
}

export function textHtml(l: Lang): string {
  const links = CONTACT_LINKS.map((c) => `<a href="${escape(c.href)}">${escape(c.name)}</a>`).join(' ');
  const entries = ENTRIES.map(
    (e) =>
      `<section><h2>${escape(e.title[l])}</h2>${e.joke ? `<p>${escape(e.joke[l])}</p>` : ''}<p>${escape(e.body[l])}</p></section>`,
  );
  return [`<h1>${NAME}</h1>`, `<p>${links}</p>`, ...entries].join('\n');
}

function jsonLd(l: Lang): string {
  const website = `${SITE}/#website`;
  const graph = [
    { '@type': 'WebSite', '@id': website, url: `${SITE}/`, name: NAME, inLanguage: LANGS },
    {
      '@type': 'ProfilePage',
      '@id': `${SITE}${PATH[l]}#page`,
      url: SITE + PATH[l],
      name: title(l),
      inLanguage: l,
      isPartOf: { '@id': website },
      mainEntity: {
        '@type': 'Person',
        '@id': `${SITE}/#person`,
        name: NAME,
        url: `${SITE}/`,
        image: IMAGE,
        sameAs: Object.values(PROFILES),
        knowsAbout: [...KNOWS, ...KNOWS_FROM.map((id) => station(id).title[l])],
        alumniOf: { '@type': 'CollegeOrUniversity', name: UNIVERSITY[l] },
      },
    },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function headHtml(l: Lang): string {
  const other = LANGS.find((x) => x !== l)!;
  const link = (rel: string, href: string, more = '') => `<link rel="${rel}"${more} href="${href}">`;
  const property = (name: string, content: string) => `<meta property="${name}" content="${escape(content)}">`;
  const named = (name: string, content: string) => `<meta name="${name}" content="${escape(content)}">`;
  return [
    `<title>${escape(title(l))}</title>`,
    named('description', description(l)),
    link('canonical', SITE + PATH[l]),
    ...LANGS.map((x) => link('alternate', SITE + PATH[x], ` hreflang="${x}"`)),
    link('alternate', SITE + PATH.en, ' hreflang="x-default"'),
    property('og:type', 'website'),
    property('og:url', SITE + PATH[l]),
    property('og:site_name', NAME),
    property('og:title', title(l)),
    property('og:description', description(l)),
    property('og:locale', LOCALE[l]),
    property('og:locale:alternate', LOCALE[other]),
    property('og:image', IMAGE),
    property('og:image:width', '1200'),
    property('og:image:height', '630'),
    property('og:image:alt', IMAGE_ALT[l]),
    named('twitter:card', 'summary_large_image'),
    named('twitter:title', title(l)),
    named('twitter:description', description(l)),
    named('twitter:image', IMAGE),
    named('twitter:image:alt', IMAGE_ALT[l]),
    `<script type="application/ld+json">${jsonLd(l)}</script>`,
  ].join('\n');
}

export function localizePage(template: string, l: Lang): string {
  const fill = (html: string, slot: string, content: string): string => {
    if (!html.includes(slot)) throw new Error(`index.html has lost ${slot}`);
    return html.replace(slot, () => content);
  };
  let html = fill(template, '<html lang="en">', `<html lang="${l}">`);
  html = fill(html, '<!--page:head-->', headHtml(l));
  html = fill(html, '<!--page:noscript-->', NEEDS_JS[l]);
  html = fill(html, '<main id="summary"><!--page:text--></main>', `<main id="summary" lang="${l}">\n${textHtml(l)}\n</main>`);
  return l === 'tr' ? html.replace(/[ \t]*<span lang="en">[^<]*<\/span>\n?/g, '') : html;
}

function sitemap(): string {
  const alternates = [...LANGS.map((l) => [l, PATH[l]]), ['x-default', PATH.en]]
    .map(([l, path]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${path}"/>`)
    .join('\n');
  const urls = LANGS.map((l) => `  <url>\n    <loc>${SITE}${PATH[l]}</loc>\n${alternates}\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
}

function llms(): string {
  const entries = ENTRIES.map((e) => [`### ${e.title.en}`, e.joke?.en, e.body.en].filter(Boolean).join('\n\n'));
  return `# ${NAME}

> ${NAME} builds software, mostly with C#, .NET and SQL Server, and runs the servers it lives on. He studied mathematical engineering at ${UNIVERSITY.en}.

The site is a small 3D world to walk around in. All of its text is below.

- [English](${SITE}${PATH.en})
- [Türkçe](${SITE}${PATH.tr})

## Contact

${CONTACT_LINKS.map((c) => `- [${c.name}](${c.href})`).join('\n')}

## What the site says

${entries.join('\n\n')}
`;
}

export function siteFiles(): Record<string, string> {
  return {
    'sitemap.xml': sitemap(),
    'llms.txt': llms(),
    'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
  };
}
