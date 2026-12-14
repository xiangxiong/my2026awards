import { canonicalAwardId } from '../lib/awards.ts';
import { config } from '../lib/config.ts';
import { esc, icon } from '../lib/html.ts';
import { api, award, btn, el, focusFlow, on, picker, run, toast, uuid, validName } from './common.ts';
import { owner } from './owner.ts';

export function creator() {
  const start = el<HTMLFormElement>('#start');
  const nameBox = el<HTMLInputElement>('#nickname');
  const preselect = canonicalAwardId(new URL(location.href).searchParams.get('award') || '');
  const predictions = preselect && award(preselect) ? [preselect] : [];
  const requestId = uuid();
  let source: string | undefined;
  try {
    if (location.hash === '#create') source = sessionStorage.getItem('ma_child') || undefined;
    sessionStorage.removeItem('ma_child');
  } catch {}
  start.onsubmit = (e) => {
    e.preventDefault();
    void run(start, () => {
      const name = validName(nameBox.value);
      const main = el('main');
      const next = document.createElement('section');
      next.className = 'flow';
      next.id = 'app';
      el('#create').hidden = true;
      el('.home-info').hidden = true;
      main.insertBefore(next, main.firstChild);
      next.innerHTML = `<div class="between">${btn('back', esc(name), 'text-link', 'arrow-left')}<span class="eyebrow">Private guesses</span></div>
      <h1>Which three do you think you'll get?</h1>
      <p>Only you can see your predictions. They lock when you create the wall.</p>
      <div id="picker"></div>
      <div class="selection"></div>
      <details class="settings"><summary>${icon('sliders-horizontal')} <span id="settings-label">Midnight · Open anytime</span> ${icon('chevron-down')}</summary>
        <fieldset><legend>Wall theme</legend><div class="filters">${config.themes.map((t, i) => `<label><input type="radio" name="style" value="${t}" ${!i ? 'checked' : ''}>${t}</label>`).join('')}</div></fieldset>
        <fieldset><legend>Reveal</legend>
         <label class="radio"><input type="radio" name="mode" value="anytime" checked> Open anytime</label>
         <label class="radio"><input type="radio" name="mode" id="timed" value="nye" disabled> New Year’s Eve</label>
         <p class="muted small">On New Year’s Eve, your wall stops collecting and unlocks on December 31, ${config.year} at ${config.hour % 12} PM in this time zone.</p>
         <label>Confirm time zone<select id="zone"></select></label>
         <p class="small" id="timing" role="status"></p>
        </fieldset>
      </details>
      <p id="hint" class="small muted" aria-live="polite"></p>
      <div class="actions">${btn('finish', 'Create my trophy wall', 'primary', 'trophy')}${btn('skip', 'Skip predictions', 'text-link')}</div>
      <p class="small muted">Collect up to ${config.free} trophies for free. Only you can read the notes.</p>`;
      focusFlow();
      el('#back').onclick = () => {
        document.body.removeAttribute('data-theme');
        next.remove();
        el('#create').hidden = false;
        el('.home-info').hidden = false;
        nameBox.focus();
      };
      function selection() {
        el('.selection').innerHTML = predictions
          .map(
            (id) =>
              `<button data-clear="${id}" aria-label="Remove ${esc(award(id).name)}">${esc(award(id).name)} ${icon('x')}</button>`,
          )
          .join('');
        for (const b of next.querySelectorAll<HTMLButtonElement>('[data-clear]')) {
          b.onclick = () => {
            predictions.splice(predictions.indexOf(b.dataset.clear!), 1);
            picker(predictions, true, selection);
            selection();
          };
        }
        el('#hint').textContent =
          predictions.length === 3
            ? 'Your three predictions are ready.'
            : 'Choose three awards or skip all predictions.';
        el<HTMLButtonElement>('#finish').disabled = predictions.length !== 3;
      }
      picker(predictions, true, selection);
      selection();
      const zone = el<HTMLSelectElement>('#zone'),
        timed = el<HTMLInputElement>('#timed');
      const instant = el<HTMLInputElement>('input[value=anytime]');
      const style = () => el<HTMLInputElement>('[name=style]:checked').value;
      const update = () => {
        document.body.dataset.theme = style();
        el('#settings-label').textContent =
          style() +
          ' · ' +
          (timed.checked
            ? `December 31, ${config.year} at ${config.hour % 12} PM · ${zone.value}`
            : 'Open anytime');
      };
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const zones = [
        ...new Set([
          detected,
          'UTC',
          ...(Intl.supportedValuesOf?.('timeZone') || [
            'America/New_York',
            'America/Chicago',
            'America/Denver',
            'America/Los_Angeles',
            'Asia/Shanghai',
            'Europe/London',
          ]),
        ]),
      ];
      for (const value of zones) zone.add(new Option(value || 'Choose a time zone', value || ''));
      let revision = 0,
        checking = false;
      async function checkTime() {
        const id = ++revision,
          wantTimed = timed.checked;
        checking = wantTimed;
        instant.checked = true;
        timed.disabled = true;
        update();
        const status = el('#timing');
        if (!zone.value) {
          checking = false;
          status.textContent = 'Choose a time zone to use New Year’s Eve.';
          return;
        }
        status.textContent = 'Checking local time…';
        try {
          const { available } = await api<{ available: boolean }>(
            '/api/time?zone=' + encodeURIComponent(zone.value),
          );
          if (id !== revision || !status.isConnected) return;
          timed.disabled = !available;
          if (wantTimed && available) timed.checked = true;
          update();
          status.textContent = available
            ? ''
            : 'This reveal time has passed. Choose another time zone or Open anytime.';
        } catch {
          status.textContent = 'Time zone unavailable. Try another zone or Open anytime.';
        } finally {
          if (id === revision) checking = false;
        }
      }
      next.querySelectorAll('input').forEach((input) => (input.onchange = update));
      zone.onchange = () => void checkTime();
      void checkTime();
      async function submit(skip: boolean) {
        if (next.hasAttribute('aria-busy')) return;
        if (!skip && predictions.length !== 3) return toast('Choose three awards or skip predictions.');
        if (checking) return toast('Wait for the new time zone to be confirmed.');
        next.setAttribute('aria-busy', 'true');
        try {
          const result = await api<{ code: string; recoveryCode: string }>('/api/create', {
            requestId,
            name,
            predictions: skip ? [] : predictions,
            theme: style(),
            mode: timed.checked ? 'nye' : 'anytime',
            timeZone: timed.checked ? zone.value : 'UTC',
            source,
          });
          document
            .querySelectorAll(
              'link[rel=canonical],meta[property="og:url"],script[type="application/ld+json"]',
            )
            .forEach((node) => node.remove());
          const robots = document.createElement('meta');
          robots.name = 'robots';
          robots.content = 'noindex, nofollow';
          document.head.appendChild(robots);
          document.getElementById('analytics')?.remove();
          history.pushState({}, '', '/m/' + result.code);
          document.body.dataset.page = 'm';
          document.title = 'My trophy wall | ' + config.brand;
          el('main').innerHTML = '<section id="app" class="flow"></section>';
          window.addEventListener('popstate', () => location.reload(), { once: true });
          await owner(result.recoveryCode);
        } finally {
          next.removeAttribute('aria-busy');
        }
      }
      on('#finish', () => submit(false));
      on('#skip', () => submit(true));
    });
  };
}
