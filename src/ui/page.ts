import { lang, onLangChange } from '../content/i18n';
import { PATH, SITE, description, textHtml, title } from '../content/page';

export function keepPageInStep(): void {
  const text = document.getElementById('summary') as HTMLElement;
  const update = () => {
    const l = lang();
    if (location.pathname !== PATH[l]) {
      history.replaceState(history.state, '', PATH[l] + location.search + location.hash);
    }
    if (text.lang === l) return;
    text.lang = l;
    text.innerHTML = textHtml(l);
    document.title = title(l);
    document.querySelector('meta[name="description"]')?.setAttribute('content', description(l));
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', SITE + PATH[l]);
  };
  onLangChange(update);
  update();
}
