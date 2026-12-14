const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const esc = (value: unknown) => String(value).replace(/[&<>"']/g, (c) => escapes[c]);
export const icon = (name: string) =>
  `<svg class="icon" aria-hidden="true"><use href="/bundle/icons.svg#${esc(name)}"/></svg>`;
