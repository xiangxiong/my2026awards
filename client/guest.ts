import { gefeiHero } from '../lib/awards.ts';
import { esc, icon } from '../lib/html.ts';
import {
  api,
  amount,
  art,
  award,
  btn,
  codeOfPage,
  confirmAction,
  dialog,
  editionBadge,
  el,
  event,
  focusFlow,
  modal,
  on,
  picker,
  revealRule,
  shape,
  theme,
  toast,
  uuid,
  validName,
  type Wall,
} from './common.ts';

export function inviteHeading(w: Wall) {
  return `<h1>Give ${esc(w.name)} a ${w.year} award</h1>
    <p>Choose one trophy. Tell ${esc(w.name)} why they deserve it.</p>
    <p class="muted small">${w.count} of ${w.capacity} trophies collected · ${revealRule(w)}</p>`;
}
export async function guest() {
  const code = codeOfPage(),
    url = '/api/w/' + code;
  const w = await api<Wall>(url);
  const app = el('#app'),
    name = esc(w.name);
  const make = '<a class="btn primary" href="/">Make my own wall</a>';
  theme(w);
  if (!w.owner) event('invite_opened', code);
  const withdraw = () =>
    confirmAction(
      'Withdraw your award?',
      'Your trophy and note will disappear. You can send another award while this wall is open.',
      'Withdraw',
      async () => {
        await api(url + '/withdraw', {});
        location.reload();
      },
    );
  function success(id?: string) {
    app.innerHTML = `<div class="center stack">
      ${id ? art(shape(id)) : '<div class="big-icon">' + icon('circle-check') + '</div>'}
      <h1>${id ? `You gave ${name} the ${esc(award(id).name)} award!` : `You’ve already given ${name} an award.`}</h1>
      <div class="gift-next">
        <h3>You just made someone's day! 🎉</h3>
        <p>Now it's your turn to receive an award.<br>What would your friends give you?</p>
        <a href="/#create" id="own" class="btn primary">${icon('trophy')} Create My Own Award Wall</a>
        <div id="back-wall"></div>
      </div>
      <p class="small muted">You can withdraw this award from this browser.</p>${btn('withdraw', 'Withdraw my award', 'text-link', 'undo-2')}</div>`;
    focusFlow();
    on('#own', () => {
      if (document.body.dataset.events === '1')
        try {
          sessionStorage.setItem('ma_child', code);
        } catch {}
    });
    on('#withdraw', withdraw);
    void api<{ walls: Wall[] }>('/api/me')
      .then(({ walls }) => {
        if (walls.length)
          el('#back-wall').innerHTML =
            `<a class="btn secondary" href="/m/${walls[0].code}">Back to my wall</a>`;
      })
      .catch(() => {});
  }
  if (w.sent) return success();
  if (w.owner || w.closed || w.blocked || w.full) {
    const message = w.owner
      ? 'This is your wall. You can’t give yourself an award.'
      : w.blocked
        ? 'You can’t send another award to this wall.'
        : w.closed
          ? 'This wall has stopped accepting awards.'
          : 'This wall is full.';
    app.innerHTML = `${inviteHeading(w)}<p>${message}</p>${w.owner ? `<a class="btn primary" href="/m/${code}">Back to my wall</a>` : make}`;
    return;
  }
  app.innerHTML = `<p class="eyebrow">${icon('trophy')} One award per friend</p>
  ${inviteHeading(w)}
  ${w.mode === 'nye' ? '<p class="small">Awards stay sealed until then. Sending closes at the same time.</p>' : ''}
  <div id="picker"></div>
  <div id="note-area" hidden class="stack">
    <label for="note"><strong id="pick"></strong> · Add a note (optional)</label>
    <textarea id="note" rows="3" aria-describedby="counter"></textarea>
    <div class="between"><label class="radio"><input id="anonymous" type="checkbox" checked>Send anonymously</label>
      <span class="small muted" id="counter">0 / 200</span></div>
    <label hidden id="signature-box">Your name or nickname
      <input id="signature" autocomplete="off" placeholder="Sign your award"></label>
    ${btn('preview', 'Preview my award', 'primary wide', 'eye')}
  </div>`;
  const pick: string[] = [],
    requestId = uuid();
  const note = el<HTMLTextAreaElement>('#note'),
    anonymous = el<HTMLInputElement>('#anonymous'),
    signature = el<HTMLInputElement>('#signature');
  picker(pick, false, () => {
    const item = award(pick[0]);
    const area = el('#note-area');
    area.hidden = !item;
    if (!item) return;
    event('award_selected', code, item.id);
    el('#pick').textContent = item.name;
    note.placeholder = item.prompt;
    area.scrollIntoView({ block: 'nearest' });
  });
  note.oninput = () => {
    const count = amount(note.value);
    el('#counter').textContent = `${count} / 200`;
    el('#counter').classList.toggle('over', count > 200);
    el<HTMLButtonElement>('#preview').disabled = count > 200;
  };
  anonymous.onchange = () => {
    el('#signature-box').hidden = anonymous.checked;
    if (anonymous.checked) signature.value = '';
    else signature.focus();
  };
  on('#preview', () => {
    const id = pick[0];
    const data = {
      awardId: id,
      anonymous: anonymous.checked,
      signature: anonymous.checked ? undefined : validName(signature.value),
      note: note.value.trim(),
      requestId,
    };
    if (amount(data.note) > 200) throw Error('Use up to 200 characters.');
    modal(
      'Preview your award',
      `<div class="center stack">
    ${art(shape(id))}${id === gefeiHero.id ? editionBadge : ''}<h3>${esc(award(id).name)}</h3>
    ${data.note ? `<blockquote>${esc(data.note)}</blockquote>` : ''}
    <p>From ${esc(data.signature || 'Anonymous')}</p>
    <p class="muted small">Only ${name} can read your note. An inside joke may still give you away.</p>
    <div class="actions">${btn('edit', 'Edit')}${btn('give', 'Give this award', 'primary', 'send')}</div></div>`,
    );
    on('#edit', () => dialog.close());
    on('#give', async () => {
      try {
        await api(url + '/send', data);
      } catch (error) {
        if (
          error instanceof Error &&
          /full|already|stopped accepting|deleted|can’t send/.test(error.message)
        ) {
          dialog.close();
          await guest().catch(() => {
            location.reload();
          });
        }
        throw error;
      }
      dialog.close();
      success(id);
    });
  });
  if (w.unlockAt)
    setTimeout(
      async () => {
        if (!app.isConnected) return;
        try {
          const current = await api<Wall>(url);
          if (current.closed && !current.sent) {
            dialog.close();
            await guest();
          }
        } catch {
          toast('Check your connection and refresh.');
        }
      },
      Math.min(2147483647, w.unlockAt - w.now + 300),
    );
}
