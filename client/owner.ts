import { esc, icon } from '../lib/html.ts';
import {
  api,
  art,
  award,
  btn,
  codeOfPage,
  confirmAction,
  copy,
  dialog,
  el,
  event,
  focusFlow,
  modal,
  on,
  revealRule,
  run,
  shape,
  theme,
  toast,
  type Owner,
  type Trophy,
} from './common.ts';
import { checkout } from './checkout.ts';
import { inviteHeading } from './guest.ts';
import { reveal } from './reveal.ts';

declare const qrcode: (
  type: number,
  level: string,
) => { addData: (url: string) => void; make: () => void; createSvgTag: (size: number) => string };
async function qr(link: string) {
  if (typeof qrcode === 'undefined')
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = () => resolve();
      script.onerror = () => reject(Error('QR code unavailable. Copy your link instead.'));
      script.src = '/qrcode.min.js';
      document.head.appendChild(script);
    });
  const matrix = qrcode(0, 'M');
  matrix.addData(link);
  matrix.make();
  return matrix.createSvgTag(6);
}
async function share(text: string, code: string, result = false) {
  if (!navigator.share) return;
  try {
    if (!result) event('invite_action', code, 'share');
    await navigator.share({ text });
    if (result) event('result_shared', code, 'share');
  } catch (error) {
    if ((error as Error).name !== 'AbortError') toast('Sharing isn’t available here. Use Copy instead.');
  }
}
function invite(w: Owner) {
  const link = location.origin + '/w/' + w.code;
  const text =
    (w.predictions.length
      ? 'I guessed which 3 awards I’d get this year. Give me one and tell me why 🏆 You can stay anonymous. '
      : `Before ${w.year} ends, what award would you give me? 🏆 Pick one and leave me a note. `) + link;
  modal(
    'Invite friends',
    `<div class="invite-preview stack">
    <span class="eyebrow">What friends will see</span>${inviteHeading(w).replaceAll('h1>', 'h3>')}
    </div><p class="share-text">${esc(text)}</p><div class="actions">
      ${typeof navigator.share === 'function' ? btn('share', 'Share', 'primary', 'share-2') : ''}
      ${btn('copy-link', 'Copy link', 'primary', 'link')}
      ${btn('copy-text', 'Copy invite', 'secondary', 'copy')}
      ${btn('qr', 'QR code', 'secondary', 'qr-code')}
    </div><div id="qr-image" aria-label="Invitation QR code"></div>`,
  );
  on('#copy-link', async () => {
    if (await copy(link, 'Link copied')) event('invite_action', w.code, 'link');
  });
  on('#copy-text', async () => {
    if (await copy(text, 'Invite copied')) event('invite_action', w.code, 'text');
  });
  on('#share', () => share(text, w.code));
  on('#qr', async () => {
    const box = el('#qr-image');
    const svg = await qr(link);
    if (!box.isConnected) return;
    box.innerHTML = svg;
    box.scrollIntoView({ block: 'nearest' });
    event('invite_action', w.code, 'qr');
  });
}
function shareResults(w: Owner) {
  const top = w.results.filter((r) => r.count === w.results[0].count).map((r) => award(r.awardId).name);
  const text =
    (w.matches === null ? '' : `I guessed ${w.matches} out of 3! `) +
    (top.length === 1
      ? `My friends voted me ${top[0]}.`
      : `My friends gave me a tie for first: ${new Intl.ListFormat('en').format(top)}.`) +
    ' What would yours say? ' +
    location.origin +
    '/';
  modal(
    'Share my results',
    `<p>Review your summary. Notes and names stay private.</p><p class="share-text">${esc(text)}</p>
    <div class="actions">${btn('copy-summary', 'Copy results', 'primary', 'copy')}${typeof navigator.share === 'function' ? btn('share-summary', 'Share', 'secondary', 'share-2') : ''}</div>`,
  );
  on('#copy-summary', async () => {
    if (await copy(text, 'Results copied')) event('result_shared', w.code, 'copy');
  });
  on('#share-summary', () => share(text, w.code, true));
}
function results(w: Owner) {
  const show = w.results.length > 0;
  if (!show && !w.predictions.length) return '';
  return `<section class="summary stack">
    ${show ? `<p class="eyebrow">${w.closed ? 'Opened trophies' : 'So far'}</p>` : ''}
    ${show && w.matches !== null ? `<h2>${w.matches} of 3 predictions matched</h2>` : ''}
    <div class="scores">
    ${
      w.predictions.length
        ? `<div><h3>What I guessed</h3>
      ${w.predictions.map((id) => `<p>${w.results.some((r) => r.awardId === id) ? icon('circle-check') : icon('lock-keyhole')} ${esc(award(id).name)}</p>`).join('')}</div>`
        : ''
    }
    ${show ? `<div><h3>What my friends gave me</h3>${w.results.map(({ awardId, count }) => `<p>${esc(award(awardId).name)} × ${count}${w.results.filter((r) => r.count === count).length > 1 ? ' · Tied' : ''}</p>`).join('')}</div>` : ''}
    </div>${show ? btn('share-results', 'Share my results', 'secondary', 'share-2') : ''}
  </section>`;
}
function slot(t: Trophy | undefined, i: number, locked: boolean) {
  if (!t) return `<div class="slot empty">${art('empty')}<span>Empty</span></div>`;
  const label = t.awardId ? award(t.awardId).name : locked ? 'Sealed' : 'Tap to open';
  return `<button class="slot ${t.awardId ? 'opened' : locked ? 'sealed' : 'ready'}" ${locked ? 'disabled' : `data-open="${i}"`} aria-label="Trophy ${i + 1} · ${esc(label)}">
   ${art(t.awardId ? shape(t.awardId) : 'sealed')}<span>${esc(label)}</span></button>`;
}
let timer: ReturnType<typeof setTimeout>;
export async function owner(recoveryCode?: string) {
  const code = codeOfPage(),
    url = '/api/m/' + code,
    app = el('#app');
  if (recoveryCode) {
    modal(
      'Save your recovery code',
      `<p>This is the only time we’ll show it. Save it privately to open your wall on another device. Never share it, even with support.</p>
      <code id="recovery">${esc(recoveryCode)}</code><div class="actions">${btn('save-code', 'Copy recovery code', 'primary', 'key-round')}${btn('saved', 'Done')}</div>`,
    );
    on('#save-code', async () => {
      try {
        await navigator.clipboard.writeText(recoveryCode);
        toast('Recovery code copied');
      } catch {
        const sel = window.getSelection();
        sel?.selectAllChildren(el('#recovery'));
        toast('Select Copy to save your code.');
      }
    });
    on('#saved', () => dialog.close());
    document.documentElement.scrollTop = 0;
  }
  async function refresh() {
    const w = await api<Owner>(url);
    render(w);
  }
  function render(w: Owner) {
    theme(w);
    const remaining = w.trophies.filter((t) => !t.openedAt);
    const canInvite = !w.full && !w.closed;
    const title = esc(w.name) + '’s ' + w.year + ' Awards';
    const status = w.closed ? 'This wall is closed to new awards.' : w.full ? 'Your wall is full.' : '';
    const waiting = w.closed
      ? 'No trophies arrived this time. Start a new wall and open it anytime.'
      : 'Your first trophy is waiting for a friend.';
    app.classList.add('wall');
    app.innerHTML = `<div class="wall-head stack">
      <p class="eyebrow">${icon(w.gold ? 'crown' : 'trophy')} ${esc(w.theme)} · My trophy wall</p>
      <h1>${title}</h1>
      <p class="muted small">${icon(w.locked ? 'lock' : 'clock')} ${revealRule(w)}${w.locked ? ' · Awards unlock and entries close together.' : ''}</p>
      <div class="progress"><strong>${w.count} of ${w.capacity} trophies collected</strong><progress value="${w.count}" max="${Math.max(w.capacity, w.count)}" aria-label="Trophies collected"></progress></div>
      <div id="upgrade"></div>
      ${status ? `<p>${status}</p>` : ''}
      ${!w.count ? `<p>${waiting}</p>` : ''}
      <div class="actions">
       ${canInvite ? btn('invite', 'Invite friends', 'primary', 'share-2') : ''}
       ${remaining.length && !w.locked ? btn('open-all', 'Open all available', 'secondary', 'sparkles') : ''}
       ${btn('refresh', 'Refresh', 'secondary', 'refresh-cw')}
       ${w.closed ? '<a class="btn primary" href="/">Make a new wall</a>' : ''}
      </div>
      ${canInvite ? btn('public-code', `Wall code <code>${code}</code> ${icon('copy')}`, 'text-link') : ''}
    </div>
    <div class="slots">${Array.from({ length: Math.max(w.capacity, w.count) }, (_, i) => slot(w.trophies[i], i, w.locked)).join('')}</div>
    ${results(w)}
    <details class="settings"><summary>${icon('settings')} Manage this wall ${icon('chevron-down')}</summary>
      <p class="small">Open a trophy to report or remove it. Use your private recovery code to restore access from another device.</p>
      <div class="actions">${w.closed ? '' : btn('stop', 'Stop accepting awards')}${btn('delete', 'Delete wall', 'danger', 'trash-2')}</div>
    </details>`;
    void checkout(w);
    on('#invite', () => invite(w));
    on('#public-code', () => copy(w.code, 'Wall code copied'));
    on('#share-results', () => shareResults(w));
    on('#refresh', async () => {
      await refresh();
      toast('Wall refreshed');
    });
    on('#stop', () =>
      confirmAction(
        'Stop accepting awards?',
        'Your wall will stay closed. You’ll keep the trophies and their original reveal time.',
        'Stop accepting',
        async () => {
          await api(url + '/close', {});
          await refresh();
        },
      ),
    );
    on('#delete', () =>
      confirmAction(
        'Delete this wall?',
        'This permanently deletes your wall, trophies and notes. Your invitation and recovery code will stop working.',
        'Delete permanently',
        async () => {
          await api(url + '/delete', { confirm: true });
          location.replace('/mine');
        },
      ),
    );
    function view(t: Trophy, animate: boolean) {
      reveal(
        t,
        false,
        `<div class="actions">${btn('report', 'Report', 'text-link', 'flag')}${btn('remove', 'Remove', 'text-link', 'trash-2')}</div>`,
        animate,
      );
      on('#report', async () => {
        await api(url + '/report', { id: t.id });
        toast('Report received');
      });
      on('#remove', () =>
        confirmAction(
          'Remove this trophy?',
          'The trophy and note will be erased. That sender can’t give you another award from the same browser session.',
          'Remove',
          async () => {
            await api(url + '/remove', { id: t.id });
            await refresh();
          },
        ),
      );
    }
    async function open(t?: Trophy) {
      const next = await api<Owner>(url + '/open', t ? { id: t.id } : { all: true });
      render(next);
      const first = next.trophies.find((item) => item.id === (t || remaining[0]).id);
      if (first?.awardId) view(first, !t?.openedAt);
    }
    for (const b of app.querySelectorAll<HTMLButtonElement>('[data-open]')) {
      b.onclick = () =>
        run(app, async () => {
          const t = w.trophies[Number(b.dataset.open)];
          await open(t);
        });
    }
    on('#open-all', () => open());
    clearTimeout(timer);
    if (w.locked && w.unlockAt)
      timer = setTimeout(() => void run(app, refresh), Math.min(2147483647, w.unlockAt - w.now + 300));
  }
  try {
    await refresh();
    if (!dialog.open) focusFlow();
  } catch (error) {
    app.innerHTML = `<h1>We couldn’t load this wall.</h1><p>${esc((error as Error).message)}</p>${btn('retry', 'Try again')} <a href="/recover" class="text-link">Recover a wall</a>`;
    on('#retry', refresh);
  }
}
