import { awards, gefeiHero } from './awards.ts';
import { config } from './config.ts';
import { esc, icon } from './html.ts';

const { brand, year, free, gold, hour, currency } = config;
const price = new Intl.NumberFormat(config.lang, { style: 'currency', currency }).format(
  config.price / 100,
);
// This hosted test session is independent of the owner's wall-specific checkout.
const testCheckoutUrl =
  'https://pancake.waffo.ai/store/my-2026-awards-01xgzc0e/checkout/cs_f552135a-bf96-7fc1-3cd4-844853aacde9?pid=PROD_7JXTwpSgXxwYxz3UQAh8vL&test=true';
const testCheckout = `href="${esc(testCheckoutUrl)}" target="_blank" rel="noopener noreferrer"`;
const priceLink = `class="gold-price" ${testCheckout} aria-label="${price} ${currency} once per wall, open Waffo test checkout in a new tab"`;
const reveal = `December 31, ${year}, at ${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
const catalog = '/funny-awards-for-friends';
const create = '<a class="btn primary" href="/#create">Create my trophy wall</a>';
const mine = '<a class="btn secondary" href="/mine">My walls</a>';

const awardNames = new Map(awards.map(({ id, name }) => [id, esc(name)]));
const examples = [
  ['best-listener', 'For the friend who let you talk through a rough night without trying to fix it.'],
  ['meme-curator', 'For the friend who always has the perfect reaction image ready.'],
  ['chat-mvp', 'For the friend who turned a quiet group chat into weekend plans.'],
  ['snack-hero', 'For the friend who packed extra granola bars for a two-hour hike that took six.'],
  ['future-star', 'For the friend whose open mic set had the whole room singing along.'],
  ['brave', 'For the friend who moved to a new city without knowing a soul.'],
];

const sampleNotes: Record<string, string> = {
  Kind: 'You stayed on the phone until I got home. I still remember that.',
  Funny: 'You sent that raccoon meme right before my interview. I walked in smiling.',
  'Group Chat':
    'After three quiet weeks, one photo of your cat in the dishwasher got all twelve of us talking again.',
  Everyday: 'That emergency bag of pretzels saved the road trip. I owe you a lifetime supply.',
  Future: 'When you sell out your first arena, I’ll still have the ticket from that tiny coffee shop.',
  'Year in Review': 'You went to that dance class alone. Six months later, you were up there teaching it.',
  [gefeiHero.category]: 'By the time I got back from lunch, you’d already shipped the feature I asked for.',
};

function plans(paid: boolean) {
  return `<div class="cards">
    <div>
      <h3>Free</h3>
      <p>Collect up to ${free} trophies. Choose from all ${awards.length} awards, make three private predictions or skip them, and read every note.</p>
      <p>You can open trophies as they arrive or save them for New Year’s Eve. Revisit your results and share a summary for free.</p>
    </div>
    <div>
      <h3>Gold Wall Pass</h3>
      <p><strong>${paid ? 'Available' : 'Test checkout only'}</strong> · <a ${priceLink}>${price} ${currency} once per wall</a></p>
      <p>Room for ${gold} trophies total, the Gold Spotlight theme and a celebration effect. Your existing trophies stay on the wall. No subscription.</p>
      <a class="text-link" ${testCheckout}>Open Waffo test checkout</a>
    </div>
  </div>`;
}

function faq(paid: boolean) {
  const questions = [
    [
      `What is ${brand}?`,
      'It’s a personal end-of-year awards page. Your friends give you trophies, and you can compare their picks with three guesses you made before sharing.',
    ],
    [
      'How do I let friends give me awards online?',
      'Enter your nickname, make three guesses or skip that step, and share your link. Each friend chooses one award and can add a short note. No one needs an account.',
    ],
    [
      'Is it free to create a trophy wall?',
      `Yes. You can collect ${free} trophies and read every note for free. ${
        paid
          ? `An optional ${price} one-time upgrade gives this wall room for ${gold} trophies and a gold theme.`
          : 'Paid upgrades are currently unavailable.'
      }`,
    ],
    [
      'Can my friends send anonymous awards?',
      'Yes. The name field is off by default. Friends can sign a note if they want to. A personal story or writing style can still give someone away.',
    ],
    [
      'Who can read my award notes?',
      'Only the wall owner can open received notes on the wall. Other visitors can see how many trophies have arrived, but they can’t read the notes or see who sent them.',
    ],
    [
      'Do I have to wait for everyone to vote?',
      `No. In Open anytime mode, you can open your first trophy as soon as it arrives. If you choose New Year’s Eve, trophies unlock on ${reveal} in the time zone you selected when creating the wall.`,
    ],
    [
      'How are my predictions scored?',
      `Each different award you guessed correctly counts once. If two friends give you ${awardNames.get('best-listener')}, you get two trophies and one correct guess.`,
    ],
    [
      'Can I share my awards on Instagram or WhatsApp?',
      'Yes. Copy your invite link into a WhatsApp chat or add it to an Instagram Story using the Link sticker. Share the invitation, and keep your recovery code private.',
    ],
    [
      'How is this different from a group poll?',
      'Every award sent through your link goes to you. There’s no guest list to build or winner to pick from a group. You can start with a single friend.',
    ],
  ];
  return questions
    .map(
      ([question, answer]) => `<details><summary>${esc(question)}</summary><p>${esc(answer)}</p></details>`,
    )
    .join('');
}

function home(paid: boolean) {
  return `<div class="marketing home-info">
    <section class="steps" id="how-it-works">
      <h2>How it works</h2>
      <p class="lead">${brand} is a personal trophy wall your friends fill for you. Share one link so each friend can choose an award and leave a private note. Guess three awards before you share, then see which ones you got right. You can start free without an account.</p>
      <ol class="cards steps-list">
        <li><h3>Make your predictions</h3><p>Pick three different awards or skip this step. Your guesses lock when you create your wall.</p></li>
        <li><h3>Send one link</h3><p>Each friend can give you a trophy and add a note of up to 200 characters.</p></li>
        <li><h3>Open your trophies</h3><p>Open the first one as soon as it arrives, or save them all for New Year’s Eve.</p></li>
      </ol>
    </section>
    <section class="examples">
      <h2>Awards you could get</h2>
      <ul class="cards">
        <li class="edition-example">
          <img src="/bundle/gefei.svg" alt="" width="80" height="96" loading="lazy">
          <div><span class="edition-badge">${esc(gefeiHero.badge)}</span>
            <h3><a href="${catalog}#${gefeiHero.id}">${esc(gefeiHero.name)}</a></h3>
            <p>${esc(gefeiHero.description)}</p>
          </div>
          <button type="button" class="btn play" data-sample="${gefeiHero.id}">${icon('play')} Preview trophy</button>
        </li>
        ${examples
        .map(
          ([id, example]) =>
            `<li><h3><a href="${catalog}#${id}">${awardNames.get(id)}</a></h3><p>${esc(example)}</p></li>`,
        )
        .join('')}</ul>
      <a class="btn secondary" href="${catalog}">Browse all ${awards.length} awards</a>
    </section>
    <section class="comparison">
      <p class="eyebrow">Sample wall · Maya</p>
      <h2>2 of 3 predictions matched</h2>
      <div class="cards">
        <div><h3>What I guessed</h3><p>${awardNames.get('best-listener')}<br>${awardNames.get('meme-curator')}<br>${awardNames.get('chat-mvp')}</p></div>
        <div><h3>What my friends gave me</h3><p>${awardNames.get('best-listener')} × 2<br>${awardNames.get('meme-curator')}<br>${awardNames.get('snack-hero')}</p></div>
      </div>
      <p>Maya opened four trophies. Two friends picked ${awardNames.get('best-listener')}, so she got two trophies and one match for that guess. ${awardNames.get('meme-curator')} was her second match.</p>
    </section>
    <section class="privacy">
      <h2>Who can see what?</h2>
      <p>Anyone with the link can see your nickname and trophy count. Only you can see your guesses, open trophies and read notes on your wall. Friends can leave their name off, though an inside joke might give them away.</p>
      <a class="text-link" href="/privacy">How privacy works</a>
    </section>
    <section class="plans">
      <h2>What’s included?</h2>
      ${plans(paid)}
      <a class="text-link" href="/pricing">See pricing and upgrade details</a>
    </section>
    <section class="faq" id="faq">
      <h2>Frequently asked questions</h2>
      ${faq(paid)}
      <a class="text-link" href="/help">Get help with your wall</a>
    </section>
    <section class="cta"><h2>What would your friends pick?</h2>${create}</section>
  </div>`;
}

function library() {
  const categories = [...new Set(awards.map((award) => award.category))];
  return `<div class="marketing library">
    <section>
      <p class="eyebrow">Award ideas</p>
      <h1>${awards.length} funny awards for friends</h1>
      <p class="lead">Find a trophy that fits your friend. Copy the name, then use their invite link to give it. Think you’d win it yourself? Pick it as your first guess for a new wall.</p>
      <p>These friendship awards work all year: at a birthday dinner, on the anniversary of a group chat, or on an ordinary Tuesday. Each one below says when to give it and includes a line you can borrow for the note.</p>
      <div class="actions">
        <label>Search awards<input type="search" id="award-search" placeholder="Try listener or snack"></label>
        <label>Category<select id="award-category">
          <option value="">All categories</option>
          ${categories.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join('')}
        </select></label>
      </div>
      <p id="award-empty" role="status" hidden>No awards match. Try another word or choose all categories.</p>
    </section>
    ${categories
      .map(
        (category) => `<section data-category="${esc(category)}">
      <h2>${esc(category)}</h2>
      <p>Sample note · “${esc(sampleNotes[category])}”</p>
      <ul class="award-list">${awards
        .filter((award) => award.category === category)
        .map(
          ({ id, name, prompt, occasion, example }) =>
            `<li id="${esc(id)}" data-award="${esc(id)}">
          ${id === gefeiHero.id ? `<span class="edition-badge">${esc(gefeiHero.badge)}</span>` : ''}
          <h3>${esc(name)}</h3>
          <p>${esc(prompt)}</p>
          <p class="occasion">Give it ${esc(occasion)}.</p>
          <p class="sample-line">“${esc(example)}”</p>
          <div class="actions">
            <button type="button" class="btn secondary" data-copy-name="${esc(name)}" aria-label="Copy name of ${esc(name)}">${icon('copy')} Copy name</button>
            <a class="text-link" href="/?award=${encodeURIComponent(id)}" rel="nofollow" aria-label="Predict ${esc(name)} on my wall">Predict this award</a>
          </div>
        </li>`,
        )
        .join('')}</ul>
    </section>`,
      )
      .join('')}
    <section class="cta"><h2>Make your own predictions</h2>
      <p>You can change the first pick, clear it or skip all three before you create your wall.</p>
      <div class="actions">${create}<a href="/#how-it-works" class="text-link">How it works</a></div>
    </section>
  </div>`;
}

function contactLink(contact: string) {
  if (/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(contact)) {
    return `<a class="text-link" href="mailto:${esc(contact)}">${esc(contact)}</a>`;
  }
  if (URL.canParse(contact) && new URL(contact).protocol === 'https:') {
    return `<a class="text-link" href="${esc(contact)}">Contact support</a>`;
  }
  return 'A direct support address is not available yet.';
}

function article(title: string, summary: string, body: string) {
  return `<div class="marketing article">
    <section><h1>${esc(title)}</h1><p class="lead">${esc(summary)}</p></section>
    ${body}
    <section class="cta"><div class="actions">${create}${mine}</div></section>
  </div>`;
}

function pricing(paid: boolean) {
  return `<div class="marketing pricing">
    <div class="pricing-intro">
      <p class="eyebrow">Pricing</p>
      <h1>Start free. <em>No subscriptions.</em></h1>
      <p>Collect up to ${free} trophies for free on your ${year} wall. Need more room? Gold gives you space for ${gold}. Friends never pay to give an award.</p>
    </div>
    <section>
      <h2 id="wall-plans">${icon('trophy')} Compare walls</h2>
      <table aria-labelledby="wall-plans" class="wall-plans">
        <thead><tr><th scope="col">Feature</th><th scope="col">Free wall</th><th scope="col">Gold Wall Pass</th></tr></thead>
        <tbody>
          <tr><th scope="row">Price</th><td><strong>$0</strong></td>
            <td><a ${priceLink}><strong>${price} ${currency}</strong> <span>once per wall</span></a></td></tr>
          <tr><th scope="row">Capacity</th><td>${free} trophies</td><td>${gold} trophies</td></tr>
          <tr><th scope="row">Theme</th><td>${config.themes.length} themes</td><td>Gold Spotlight</td></tr>
          <tr><th scope="row">Reveal</th><td>Standard animation</td><td>Celebration effect</td></tr>
        </tbody>
      </table>
      <p>Each trophy takes one spot, even if two friends pick the same award. When your wall fills up, you can remove a trophy to free a spot. Gold adds ${gold - free} spots and keeps every trophy.</p>
      <a class="text-link" ${testCheckout}>Open Waffo test checkout ${icon('arrow-right')}</a>
    </section>
    <section>
      <h2 id="wall-features">${icon('star')} Included with every wall</h2>
      <table aria-labelledby="wall-features">
        <tbody>
          <tr><th scope="row">Awards</th><td>Friends can pick from <a href="${catalog}">all ${awards.length} awards</a> and sign a note or stay anonymous.</td></tr>
          <tr><th scope="row">Predictions</th><td>Make three private guesses before sharing your link, or skip this step.</td></tr>
          <tr><th scope="row">Opening time</th><td>Open trophies as they arrive or save them for New Year’s Eve.</td></tr>
          <tr><th scope="row">Results</th><td>Read every note, check your predictions and share a summary.</td></tr>
        </tbody>
      </table>
    </section>
    <section>
      <h2>${icon('shield-check')} Checkout and refunds</h2>
      <p>Test checkout won’t upgrade a wall. ${paid ? 'Only the owner can <a href="/mine">choose a wall to upgrade</a> in My walls. ' : ''}A pass covers one wall and stays with it when you <a href="/recover">recover your wall</a> on another device.</p>
      <p>Gold never reveals anonymous senders or opens trophies early. <a href="/refunds">Refunds and payment help</a></p>
      <a class="btn primary" href="/#create">${icon('arrow-left')} Create my free wall</a>
    </section>
  </div>`;
}

export function content(path: string, paid: boolean, contact: string, operator: string): string {
  switch (path) {
    case '/':
      return home(paid);
    case catalog:
      return library();
    case '/pricing':
      return pricing(paid);
    case '/help':
      return article(
        'Help with your trophy wall',
        'Start with the browser you used to create your wall or give an award.',
        `
      <section>
        <h2>How do I get back to my wall?</h2>
        <p>Open <a href="/mine">My walls</a> in the same browser. If you switched devices or cleared cookies, <a href="/recover">enter your recovery code</a>. Save that code privately when you create the wall. Anyone who has it can manage the wall.</p>
        <p>The nickname, invitation and public wall code can’t restore access. If you lose the recovery code and no browser still has access, you’ll need a new wall.</p>
      </section>
      <section>
        <h2>How do I share a QR code?</h2>
        <p>Open your wall and choose Invite friends, then Show QR Code. Let a friend scan your screen or download the PNG. In WeChat you can press and hold the image to save it. It contains only your public invitation link.</p>
      </section>
      <section>
        <h2>How do I give or withdraw an award?</h2>
        <p>Open your friend’s invitation, choose one award and preview your note. To sign it, turn off “Send anonymously” and add your name. You can also send a trophy without a note.</p>
        <p>To take it back, reopen the invitation in the same browser and withdraw the award. You can send another if the wall is still open and has space. The owner may have already read your note.</p>
      </section>
      <section>
        <h2>Why can’t I open a trophy?</h2>
        <p>Open anytime lets you reveal each new trophy as it arrives. On a New Year’s Eve wall, all trophies unlock on ${reveal} in the time zone chosen at creation. That’s also when new awards stop.</p>
        <p>For example, if you chose New York and travel to California, the wall still unlocks on New York time. Refresh the wall to check for new trophies or retry after reconnecting.</p>
      </section>
      <section>
        <h2>How do I stop awards or delete my wall?</h2>
        <p>Open the wall from <a href="/mine">My walls</a>. You can report a trophy and remove it separately. Removing it prevents that browser session from sending another award to the wall.</p>
        <p>Stop accepting awards to keep your trophies. To erase the wall and its notes, choose the delete option and confirm. The invitation and recovery code will stop working.</p>
        <p>For billing questions, see <a href="/refunds">payment help</a>. For anything else, visit <a href="/contact">Contact</a>.</p>
      </section>`,
      );
    case '/privacy':
      return article(
        'Privacy',
        'Share the invitation with friends. Keep your recovery code private.',
        `
      <section>
        <h2>What other people can see</h2>
        <p>Anyone with an invitation or wall code can see the nickname, theme, trophy count, capacity, reveal rules and whether the wall is open. For example, they might see that Maya has four trophies. They can’t see which four, her predictions, the notes or signatures.</p>
        <p>Only the owner can open trophies on the wall. “Send anonymously” omits your signature. A story or writing style could still identify you. The owner can share what they read.</p>
      </section>
      <section>
        <h2>What we store</h2>
        <p>We save your wall settings, predictions, trophies, notes, any signatures and activity times on our server. A browser cookie lasting up to one year lets you return, withdraw your own award and manage walls. Anyone using that browser may have the same access.</p>
        <p>We keep a one-way digest of the recovery code. We use temporary identifiers derived from browser sessions and network addresses to limit abuse. The one-award limit applies to a browser session, so we can’t reliably identify the same person across devices.</p>
        <p>When enabled, our own usage counts can link actions such as giving an award and creating a wall. These counts omit names, notes, recovery codes and invitation URLs.</p>
        <p>We use PVUV in cookieless mode to count visits to public pages. It receives the public page address without query parameters or fragments, along with browser and screen information. The script runs separately from the page and cannot read the form. We leave it off invitations, personal walls, recovery and checkout pages.</p>
      </section>
      <section>
        <h2>Keeping and deleting data</h2>
        <p>Walls have no automatic expiration. A sender can withdraw a trophy from the same browser. An owner can remove one. Either action erases the choice, note and signature. We keep limited records of the action and browser identifier to prevent repeat submissions.</p>
        <p><a href="/help">Deleting a wall</a> erases its content, access credentials, awards, reports and linked usage records. A marker remains so the invitation can show that the wall is gone. Deletion can’t recall messages or copies someone saved elsewhere.</p>
        <p>For purchases, Waffo handles checkout and may request payment, billing and contact details. We keep transaction references, amounts, product and refund records for reconciliation, even after wall deletion. We don’t store card details.</p>
        <p>See <a href="/contact">contact options</a> for privacy questions.</p>
      </section>`,
      );
    case '/terms':
      return article(
        'Terms of use',
        `Use ${brand} to celebrate a friend who shared their invitation with you.`,
        `
      <section>
        <h2>Giving an award</h2>
        <p>Send one award per friend’s wall. Don’t use another browser to evade limits or a removal. Keep notes kind and respect other people’s privacy. Avoid impersonation, harassment, spam and private personal details.</p>
        <p>For example, celebrate a friend for walking you home without including anyone’s street address. You can <a href="/help">withdraw your trophy</a> using the same browser.</p>
      </section>
      <section>
        <h2>Managing a wall</h2>
        <p>Keep your browser session and recovery code secure. Predictions lock when you create the wall. Owners can stop awards, report or remove a trophy, or permanently delete the wall. Read <a href="/privacy">how privacy works</a> before sharing.</p>
      </section>
      <section>
        <h2>Upgrades</h2>
        <p>${paid ? 'The optional Gold Wall Pass applies to a single wall.' : 'New paid upgrades are currently unavailable.'} See <a href="/pricing">pricing</a> and <a href="/refunds">refunds</a> for details. Deleting a wall does not request a refund.</p>
      </section>
      <section>
        <h2>Disclaimer and limitation of liability</h2>
        <p>We provide ${brand} “as is” and “as available.” We don’t guarantee that the service will be uninterrupted or error-free.</p>
        <p>Where the law allows, we are responsible only for direct, reasonably foreseeable losses caused by our breach of these terms or our negligence. We exclude indirect and consequential losses.</p>
        <p>Our total liability is limited to the greater of US$4.99 or the total amount you paid for the service in the 12 months before the event that led to your claim. If you used the service for free, the limit is US$4.99.</p>
        <p>These limits do not affect your refund rights or statutory consumer rights. They do not apply to fraud, death or personal injury caused by our negligence, or any other liability that the law does not allow us to limit.</p>
      </section>
      <section>
        <h2>Term and termination</h2>
        <p>These terms apply while you use ${brand}. You can stop at any time. If you own a wall, you can <a href="/help">delete it and its contents</a> from My walls.</p>
        <p>If you violate these terms, we may remove offending trophies, notes or other content and restrict you from sending further awards. For serious or repeated violations, we may suspend or permanently close your trophy wall.</p>
        <p>Wall owners can also remove a trophy themselves. This erases the note and signature and prevents the same browser session from sending another award to that wall.</p>
      </section>`,
      );
    case '/refunds':
      return article(
        'Refunds and payment help',
        paid
          ? `A Gold Wall Pass costs ${price} ${currency} once for one wall. There’s no automatic renewal.`
          : 'Checkout is currently unavailable. You can make a free wall without a payment method.',
        `
      <section>
        <h2>Still waiting for an upgrade?</h2>
        <p>Open the original wall from <a href="/mine">My walls</a> and check its status. On a new device, <a href="/recover">recover the wall</a> first. The upgrade appears after payment confirmation. If you see a charge, please don’t pay again.</p>
      </section>
      <section>
        <h2>Requesting a review</h2>
        <p>For a duplicate or unexpected charge, a missing upgrade or a refund request, use <a href="/contact">Contact</a> with your order reference, purchase date and a short explanation. Never send card details or a recovery code. Deleting a wall does not start a refund.</p>
      </section>
      <section>
        <h2>After a confirmed refund</h2>
        <p>A full refund removes Gold Spotlight and its celebration effect and restores the ${free}-trophy limit. A partial refund leaves the pass in place.</p>
        <p>For example, if you collected ${free + 3} trophies, you keep all ${free + 3}. New awards pause until the count falls below ${free} and the wall is still open. The original reveal rules still apply.</p>
        <a class="text-link" href="/pricing">Review pricing</a>
      </section>`,
      );
    case '/contact':
      return article(
        'Contact',
        'Get help with access, a trophy or a payment.',
        `
      <section>
        <h2>Support</h2>
        <p>${contactLink(contact)}</p>
        ${operator ? `<p>${esc(operator)} operates ${brand}.</p>` : ''}
        <p>Tell us what happened and which browser you used. For example, “I switched phones and can’t find my wall.” Never send a recovery code, private note, invitation link or card details.</p>
      </section>
      <section>
        <h2>Help you can use right now</h2>
        <p><a href="/recover">Recover your wall</a> with your private code. To report or remove a trophy, open your wall from <a href="/mine">My walls</a>.</p>
        <p>See <a href="/help">wall help</a>, <a href="/refunds">refunds and payment help</a> or <a href="/privacy">privacy</a>.</p>
      </section>`,
      );
    default:
      return '';
  }
}
