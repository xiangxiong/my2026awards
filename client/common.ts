import { awards, gefeiHero } from '../lib/awards.ts';
import { esc, icon } from '../lib/html.ts';

export type Wall = {
  code: string;
  name: string;
  theme: string;
  year: number;
  count: number;
  capacity: number;
  mode: 'anytime' | 'nye';
  timeZone: string;
  unlockAt: number | null;
  locked: boolean;
  closed: boolean;
  full: boolean;
  owner: boolean;
  sent: boolean;
  blocked: boolean;
  now: number;
};
export type Trophy = {
  id: string;
  openedAt: number | null;
  awardId?: string;
  note?: string;
  signature?: string | null;
};
export type Owner = Wall & {
  gold: boolean;
  predictions: string[];
  trophies: Trophy[];
  matches: number | null;
  results: { awardId: string; count: number }[];
};
export const el = <T = HTMLElement>(selector: string) => document.querySelector(selector) as T;
export const dialog = el<HTMLDialogElement>('#dialog');
export const award = (id: string) => awards.find((a) => a.id === id)!;
export const btn = (id: string, label: string, classes = 'secondary', symbol = '') =>
  `<button type="button" id="${id}" class="btn ${classes}">${symbol ? icon(symbol) : ''}${label}</button>`;
export const amount = (text: string) => {
  if (!Intl.Segmenter) return Array.from(text).length;
  return Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)).length;
};
export const uuid = () =>
  crypto.randomUUID?.() ||
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export function validName(value: string) {
  if (!value.trim() || amount(value.trim()) > 24) throw Error('Use 1 to 24 characters for your name.');
  return value.trim();
}

export async function api<T>(path: string, data?: unknown): Promise<T> {
  if (!navigator.onLine) throw Error('You’re offline. Reconnect and try again.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, {
      signal: controller.signal,
      method: data === undefined ? 'GET' : 'POST',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', 'X-Awards': '1' },
      cache: 'no-store',
      credentials: 'same-origin',
      keepalive: path === '/api/event',
    });
    const result = (await response.json()) as T & { message?: string };
    if (!response.ok) throw Error(result.message || 'Something went wrong. Please try again.');
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw Error('That took too long. Try again to confirm your request.');
    if (error instanceof TypeError || error instanceof SyntaxError)
      throw Error('We couldn’t reach the trophy service. Check your connection and try again.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export function event(name: string, code?: string, action?: string) {
  if (document.body.dataset.events !== '1') return;
  const detail = name === 'award_selected' ? { award_id: action } : { action };
  void api('/api/event', { event: name, code, ...detail }).catch(() => {});
}
let toastTimer: ReturnType<typeof setTimeout>;
export function toast(message: string) {
  const box = el('#toast');
  (dialog.open ? dialog : document.body).appendChild(box);
  box.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.textContent = ''), 4100);
}
export function on(selector: string, fn: () => unknown) {
  const node = el<HTMLButtonElement>(selector);
  if (node) node.onclick = () => run(node, fn);
}
export async function run(node: HTMLElement, fn: () => unknown) {
  if (node.getAttribute('aria-busy') === 'true') return;
  node.setAttribute('aria-busy', 'true');
  try {
    await fn();
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Please try again.');
  } finally {
    node.removeAttribute('aria-busy');
  }
}
export function modal(title: string, bodyHTML: string) {
  document.body.appendChild(el('#toast'));
  dialog.innerHTML = `<div class="modal-head"><h2 id="dialog-title">${esc(title)}</h2>
    <button aria-label="Close" id="close">${icon('x')}</button></div><div class="modal-content">${bodyHTML}</div>`;
  el('#close').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.addEventListener('close', () => {
  const box = el('#toast');
  if (box) document.body.appendChild(box);
  if (!dialog.open) dialog.replaceChildren();
});
export function confirmAction(title: string, description: string, label: string, fn: () => Promise<void>) {
  modal(
    title,
    `<p>${esc(description)}</p><div class="actions">${btn('cancel', 'Cancel')}${btn('yes', label, 'danger')}</div>`,
  );
  on('#cancel', () => dialog.close());
  on('#yes', async () => {
    await fn();
    dialog.close();
  });
}

export async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
    return true;
  } catch {
    modal(
      'Copy by hand',
      `<p>Select the text below and choose Copy on your device.</p><textarea readonly aria-label="Text to copy" rows="4">${esc(text)}</textarea>`,
    );
    el<HTMLTextAreaElement>('dialog textarea').select();
    return false;
  }
}
export function shape(id: string) {
  if (id === gefeiHero.id) return 'gefei';
  return [
    'meme-curator',
    'future-star',
    'glow-up',
    'chat-mvp',
    'brave',
    'playlist',
    'travel',
    'next-ceo',
    'one-liner',
    'sticker',
  ].includes(id)
    ? 'star'
    : [
          'snack-hero',
          'hype-friend',
          'remembers',
          'safe-place',
          'made-year',
          'voice-note',
          'style',
          'planner',
          'rescue-pet',
          'late-night-lifeline',
        ].includes(id)
      ? 'heart'
      : 'cup';
}
export const art = (type: string) => `<img src="/bundle/${type}.svg" alt="" class="trophy-art">`;
export const editionBadge = `<span class="edition-badge">${esc(gefeiHero.badge)}</span>`;
export const codeOfPage = () => location.pathname.split('/')[2];
export const revealRule = (w: Wall) =>
  w.mode === 'nye'
    ? `New Year’s Eve · ${new Intl.DateTimeFormat('en-US', { timeZone: w.timeZone, dateStyle: 'long', timeStyle: 'short' }).format(w.unlockAt!)} (${esc(w.timeZone)})`
    : 'Open anytime';
export function theme(w: Wall) {
  document.body.dataset.theme = w.theme;
}
export function focusFlow() {
  const title = el('main h1');
  if (title) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

const categoryIcons = ['headphones', 'sparkles', 'message-circle', 'coffee', 'star', 'award'];
const categories = [...new Set(awards.map((a) => a.category))];
const featuredFirst = [gefeiHero, ...awards.filter((a) => a.id !== gefeiHero.id)];
const suggestions = new Set(categories.map((category) => featuredFirst.find((a) => a.category === category)));
const moreLabel = `View all ${awards.length} awards`;
export function picker(selected: string[], multiple: boolean, changed: () => void) {
  const root = el('#picker');
  root.innerHTML = `<div class="between"><button class="text-link" id="more" aria-expanded="false">${moreLabel} ${icon('chevron-down')}</button>
    <span id="chosen" aria-live="polite"></span></div>
    <div class="filters" hidden>${['All', ...categories].map((c) => `<button data-cat="${c}">${c}</button>`).join('')}</div>
    <div class="choices"></div>`;
  let all = false,
    category = 'All';
  function paint() {
    el('#chosen').textContent = multiple ? `${selected.length} of 3 selected` : 'Choose one';
    const list = featuredFirst.filter((a) => all
      ? category === 'All' || a.category === category
      : suggestions.has(a) || selected.includes(a.id));
    const prev = el('button[data-choice]:focus')?.dataset.choice;
    el('.choices').innerHTML = list
      .map((a) => {
        const pressed = selected.includes(a.id);
        const label = a.id === gefeiHero.id
          ? `${art('gefei')}<span>${editionBadge}<strong>${esc(a.name)}</strong><small>${esc(gefeiHero.description)}</small></span>${icon(pressed ? 'check' : 'plus')}`
          : `${icon(pressed ? 'check' : categoryIcons[categories.indexOf(a.category)])}<span>${esc(a.name)}</span>`;
        return `<button type="button" aria-pressed="${pressed}" data-choice="${a.id}">${label}</button>`;
      })
      .join('');
    for (const node of root.querySelectorAll<HTMLButtonElement>('[data-choice]')) {
      node.onclick = () => {
        const id = node.dataset.choice!,
          i = selected.indexOf(id);
        if (i >= 0) selected.splice(i, 1);
        else if (!multiple) selected.splice(0, 1, id);
        else if (selected.length < 3) selected.push(id);
        else return toast('Unselect a prediction to choose another.');
        paint();
        changed();
      };
    }
    if (prev) el(`[data-choice="${prev}"]`)?.focus({ preventScroll: true });
    for (const node of root.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
      node.setAttribute('aria-pressed', String(node.dataset.cat === category));
      node.onclick = () => {
        category = node.dataset.cat!;
        paint();
      };
    }
  }
  el('#more').onclick = () => {
    all = !all;
    category = 'All';
    el('#more').textContent = all ? 'Show suggested awards' : moreLabel;
    el('#more').setAttribute('aria-expanded', String(all));
    el('.filters').hidden = !all;
    paint();
  };
  paint();
}
