import { esc, icon } from '../lib/html.ts';
import { api, copy, el, event, on, run, type Wall } from './common.ts';
import { creator } from './create.ts';
import { sample } from './reveal.ts';
import { owner } from './owner.ts';
import { guest } from './guest.ts';

const mode = document.body.dataset.page;
const menu = el('#menu');
menu.onclick = () =>
  menu.setAttribute('aria-expanded', String(el('.nav-links').classList.toggle('active')));
el('.nav-links').onclick = () => {
  el('.nav-links').classList.remove('active');
  menu.setAttribute('aria-expanded', 'false');
};
window.addEventListener('pageshow', (e) => {
  if (e.persisted && ['w', 'm', 'mine', 'recover'].includes(document.body.dataset.page || ''))
    location.reload();
});

function library() {
  const search = el<HTMLInputElement>('#award-search'),
    category = el<HTMLSelectElement>('#award-category');
  if (!search) return;
  function filter() {
    let total = 0;
    for (const section of document.querySelectorAll<HTMLElement>('[data-category]')) {
      let visible = 0;
      for (const li of section.querySelectorAll<HTMLElement>('[data-award]')) {
        li.hidden =
          !!(category.value && category.value !== section.dataset.category) ||
          !li.textContent?.toLowerCase().includes(search.value.trim().toLowerCase());
        if (!li.hidden) visible++;
      }
      section.hidden = !visible;
      total += visible;
    }
    el('#award-empty').hidden = !!total;
  }
  search.oninput = filter;
  category.onchange = filter;
  filter();
  for (const b of document.querySelectorAll<HTMLElement>('[data-copy-name]')) {
    b.onclick = () => void copy(b.dataset.copyName!, 'Award name copied');
  }
}
function codeForm(recover: boolean) {
  const title = recover ? 'Recover my wall' : 'Enter a wall code';
  el('#app').innerHTML = `<h1>${title}</h1>
    <p>${recover ? 'Use the private code you saved when you made your wall. A public wall code or nickname won’t work.' : 'A friend’s public code opens their invitation.'}</p>
    <form id="code-form" autocomplete="off" class="stack">
    <input id="recovery-input" aria-label="${recover ? 'Recovery code' : 'Wall code'}" type="${recover ? 'password' : 'text'}" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="${recover ? 'Private recovery code' : 'Public wall code'}">
    <button class="btn primary">${recover ? 'Recover my wall' : 'Open invitation'}</button></form>
    <a href="/mine" class="text-link">My walls</a>`;
  const form = el('form');
  form.onsubmit = (e) => {
    e.preventDefault();
    void run(form, async () => {
      const value = el<HTMLInputElement>('#recovery-input').value.trim();
      if (recover) {
        const { code } = await api<{ code: string }>('/api/recover', { recoveryCode: value });
        location.replace('/m/' + code);
      } else {
        if (!/^[A-Za-z0-9_-]{16}$/.test(value))
          throw Error('Enter the 16-character wall code from your friend.');
        location.replace('/w/' + value);
      }
    });
  };
}
async function init() {
  if (mode === 'home' || mode === 'content') event('landing_view');
  switch (mode) {
    case 'home':
      creator();
      for (const b of document.querySelectorAll<HTMLElement>('[data-sample]'))
        b.onclick = () => sample(b.dataset.sample!);
      break;
    case 'content':
      library();
      break;
    case 'recover':
    case 'code':
      codeForm(mode === 'recover');
      break;
    case 'm':
      await owner();
      break;
    case 'w':
      await guest();
      break;
    case 'mine': {
      const { walls } = await api<{ walls: Wall[] }>('/api/me');
      el('#app').innerHTML =
        `<h1>My walls</h1><p>${walls.length ? 'Your trophy walls on this browser.' : 'No walls saved in this browser yet.'}</p>
        <div class="stack">${walls.map((w) => `<a class="btn secondary" href="/m/${w.code}">${icon('trophy')} <span>${esc(w.name)} · ${w.year}</span> ${icon('arrow-right')}</a>`).join('')}</div>
        <div class="actions"><a class="btn primary" href="/">Make a new wall</a><a class="btn secondary" href="/recover">Recover my wall</a></div>
        <a class="text-link" href="/code">Enter a friend’s wall code</a>`;
      break;
    }
  }
}
void init().catch((error) => {
  const app = el('#app');
  if (app) {
    app.innerHTML = `<h1>We couldn’t load this wall.</h1><p>${esc(error.message)}</p><button id="retry" class="btn secondary">Try again</button> <a href="/" class="btn primary">Make my own wall</a>`;
    on('#retry', () => location.reload());
  }
});
