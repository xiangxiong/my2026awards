import { config } from '../lib/config.ts';
import { esc, icon } from '../lib/html.ts';
import { api, toast, modal, dialog, el, type Owner } from './common.ts';

type Receipt = {
  mode: 'test' | 'prod' | null;
  enabled: boolean;
  status: 'none' | 'pending' | 'paid' | 'canceled' | 'failed' | 'review' | 'refunded' | 'expired';
};

const price = '$' + (config.price / 100).toFixed(2);
const help = '<a class="text-link" href="/refunds">Payment help</a>';
const notices = {
  none: '',
  pending: 'Checkout started. If you already paid, check the status before trying again.',
  canceled: 'Checkout canceled here. A payment already submitted may still be confirmed.',
  failed: 'Checkout couldn’t start. Check your connection and try again.',
  expired: 'Checkout expired. If you see a charge, please don’t pay again.',
  review: 'Your payment needs review. Please don’t pay again.',
  refunded: `Pass refunded. Your trophies stay on your wall. The limit is back to ${config.free}.`,
  paid: 'Payment confirmed. Gold Spotlight is active.',
};
let generation = 0;

// Every wall render replaces this node. Ignore callbacks for any earlier render.
export async function checkout(wall: Owner): Promise<void> {
  const ticket = ++generation;
  const host = el('#upgrade');
  if (!host) return;
  const active = () => host.isConnected && ticket === generation;
  const returned = new URL(location.href).searchParams.get('checkout') === 'return';

  function confirm(test: boolean) {
    modal(
      'Gold Wall Pass',
      `
      ${test ? '<p class="gold">Test checkout only</p>' : ''}
      <p>For <strong>${esc(wall.name)}’s ${wall.year} wall</strong></p>
      <p>Collect up to ${config.gold} trophies total, with Gold Spotlight and celebration effects. Your existing trophies and reveal time stay the same.</p>
      <p><strong>${price} ${config.currency} total</strong> · One payment, no renewal.</p>
      <p class="muted small">A full refund removes Gold and restores the ${config.free}-trophy limit. You keep every trophy. <a class="text-link" href="/refunds">Refund policy</a></p>
      <p role="alert" id="pay-error"></p>
      <div class="actions">
        <button class="btn primary" type="button" id="pay-start">${test ? 'Continue to test checkout' : 'Continue to Waffo'} ${icon('arrow-right')}</button>
        <button class="btn secondary" type="button" id="pay-back">Not now</button>
      </div>`,
    );
    const start = el<HTMLButtonElement>('#pay-start');
    el('#pay-back').onclick = () => dialog.close();
    start.onclick = async () => {
      if (!active() || start.disabled) return;
      start.disabled = true;
      start.textContent = 'Opening checkout…';
      el('#pay-error').textContent = '';
      try {
        const { url } = await api<{ url: string }>('/api/pay/checkout', {
          code: wall.code,
          sku: config.sku,
        });
        if (!active() || !dialog.open || !start.isConnected) return;
        if (new URL(url).origin !== 'https://pancake.waffo.ai')
          throw new Error('Check your payment status and try again.');
        dialog.close();
        location.assign(url);
      } catch (error) {
        if (!active() || !dialog.open || !start.isConnected) return;
        el('#pay-error').textContent =
          error instanceof Error ? error.message : 'Checkout unavailable. Please try again.';
        start.textContent = 'Try again';
        start.disabled = false;
      }
    };
  }

  function draw(receipt: Receipt, attempt: number) {
    const { status, enabled, mode } = receipt;
    const confirming = returned && status === 'pending';
    if ((status === 'paid') !== wall.gold) {
      location.reload();
      return;
    }
    if (returned && !confirming) history.replaceState(history.state, '', location.pathname);
    if (wall.gold) {
      host.innerHTML = `<span class="gold">${icon('crown')} ${notices.paid}</span>`;
      return;
    }
    const offer = enabled && !wall.closed && !confirming && status !== 'review';
    const message = confirming
      ? 'Confirming payment. Your wall will update when Waffo confirms it. Please don’t pay again.'
      : notices[status];
    const retry = status !== 'none' && status !== 'refunded';
    const waiting = confirming && attempt < 6;
    host.innerHTML = `
      ${message ? `<p role="status" class="small">${message} ${help}</p>` : ''}
      ${offer ? `<p class="small">Get room for ${config.gold} trophies and a gold theme. ${price} once for this wall.</p>` : ''}
      ${!wall.closed && !enabled && !message ? '<a class="muted small" href="/pricing">Gold Wall Pass · Checkout unavailable</a>' : ''}
      ${
        offer || retry
          ? `<div class="actions">
        ${
          offer
            ? `<button type="button" class="btn secondary" id="pay-offer">${icon('crown')}
          ${mode === 'test' ? 'Test checkout' : status === 'pending' || status === 'canceled' ? 'Resume checkout' : 'Gold Wall Pass'}</button>`
            : ''
        }
        ${retry && !waiting ? '<button type="button" id="pay-check" class="text-link">Check payment status</button>' : ''}
        ${status === 'pending' && !confirming ? '<button type="button" id="pay-cancel" class="text-link">Leave checkout</button>' : ''}
      </div>`
          : ''
      }`;
    if (offer) el('#pay-offer').onclick = () => confirm(mode === 'test');
    if (retry && !waiting) el('#pay-check').onclick = () => checkout(wall);
    if (status === 'pending' && !confirming) {
      const cancel = el<HTMLButtonElement>('#pay-cancel');
      cancel.onclick = async () => {
        cancel.disabled = true;
        try {
          const updated = await api<Receipt>('/api/pay/cancel', { code: wall.code });
          if (active()) draw(updated, attempt);
        } catch {
          if (active()) toast('We couldn’t update checkout. Check your payment status.');
          cancel.disabled = false;
        }
      };
    }
    if (waiting) window.setTimeout(() => refresh(attempt + 1), 2500);
  }

  async function refresh(attempt: number) {
    if (!active()) return;
    try {
      const receipt = await api<Receipt>('/api/pay/status/' + encodeURIComponent(wall.code));
      if (active()) draw(receipt, attempt);
    } catch {
      if (!active()) return;
      host.innerHTML = `<p class="small muted">Couldn’t load payment status. ${help}</p>
        <button class="text-link" type="button" id="pay-retry">Check again</button>`;
      el('#pay-retry').onclick = () => checkout(wall);
    }
  }

  await refresh(0);
}
