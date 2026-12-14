import { config } from '../lib/config.ts';
import { esc } from '../lib/html.ts';
import { art, award, btn, dialog, el, event, modal, on, picker, shape, type Trophy } from './common.ts';

export function reveal(trophy: Trophy, sample = false, after = '', animate = true) {
  const id = trophy.awardId!;
  modal(
    sample ? 'Sample wall · Maya' : 'Your trophy',
    `<div id="reveal" class="stack center ${animate ? 'opening' : ''}">
    ${art(shape(id))}
    <div class="plaque"><h2>${esc(award(id).name)}</h2>
    <p class="small muted">From ${esc(trophy.signature || 'Anonymous')}</p></div>
    ${trophy.note ? `<blockquote>${esc(trophy.note)}</blockquote>` : ''}
    ${after}
    </div>${animate ? btn('skip-animation', 'Skip animation', 'text-link') : ''}`,
  );
  const view = el('#reveal');
  const finish = () => {
    if (!dialog.open || !view.isConnected) return;
    view.classList.remove('opening');
    el('#skip-animation')?.remove();
    if (sample) event('sample_reveal');
  };
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
  else {
    const timer = setTimeout(finish, 1150);
    on('#skip-animation', () => {
      clearTimeout(timer);
      finish();
    });
  }
}
const example: Record<string, string> = {
  'best-listener': 'You stayed on the phone until I got home. I still remember that.',
  'meme-curator': 'You sent that raccoon meme right before my interview. I walked in smiling.',
  'snack-hero': 'That emergency bag of pretzels saved the road trip. I owe you a lifetime supply.',
};
export function sample(id: string) {
  reveal(
    { id, awardId: id, note: example[id], openedAt: 1 },
    true,
    `<p><strong>2 of 3 predictions matched</strong></p>
    <p class="small muted">Maya guessed Best Listener, Meme Curator and Group Chat MVP. Friends gave her Best Listener twice, Meme Curator and Snack Hero. A repeat counts as one match.</p>
    <div class="actions">${btn('replay', 'Replay', 'secondary', 'refresh-cw')}${btn('view-guest', 'See a friend’s view', 'secondary', 'eye')}</div>`,
  );
  on('#replay', () => sample(id));
  on('#view-guest', () => {
    modal(
      'Sample wall · Friend’s view',
      `<h3>Give Maya a ${config.year} award</h3><p>Choose one trophy. Tell Maya why they deserve it.</p>
       <div id="picker"></div><p id="demo" class="muted">Preview only. Nothing will be sent.</p>${btn('replay', 'Back to reveal')}`,
    );
    const pick: string[] = [];
    picker(pick, false, () => {
      el('#demo').textContent =
        (pick.length ? award(pick[0]).prompt + ' ' : '') + 'Preview only. Nothing will be sent.';
    });
    on('#replay', () => sample(id));
  });
}
