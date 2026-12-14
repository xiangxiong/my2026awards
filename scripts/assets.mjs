import { build } from 'esbuild';
import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { trophy, sky } from './art.mjs';

const dir = 'public/bundle';
await mkdir(dir, { recursive: true });
for (const [src, target] of [
  ['@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2', 'serif.woff2'],
  ['@fontsource/dm-serif-display/files/dm-serif-display-latin-400-italic.woff2', 'italic.woff2'],
  ['@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', 'sans.woff2'],
  ['@fontsource-variable/dm-sans/LICENSE', 'dm-sans-license.txt'],
  ['@fontsource/dm-serif-display/LICENSE', 'dm-serif-license.txt'],
  ['lucide-react/LICENSE', 'lucide-license.txt'],
])
  await copyFile('node_modules/' + src, dir + '/' + target);

const icons = [
  'trophy',
  'link',
  'link-2',
  'shield-check',
  'arrow-right',
  'arrow-left',
  'user-round',
  'menu',
  'x',
  'copy',
  'qr-code',
  'download',
  'rocket',
  'share-2',
  'check',
  'heart',
  'lock',
  'lock-keyhole',
  'key-round',
  'sparkles',
  'play',
  'star',
  'clock',
  'refresh-cw',
  'chevron-down',
  'eye',
  'trash-2',
  'circle-check',
  'calendar-days',
  'send',
  'users',
  'hand-heart',
  'message-circle',
  'flag',
  'crown',
  'wand-sparkles',
  'gift',
  'mouse-pointer-click',
  'ticket',
  'plus',
  'mail',
  'list',
  'undo-2',
  'library',
  'search',
  'check-check',
  'settings',
  'sliders-horizontal',
  'party-popper',
  'globe',
  'sun',
  'mic',
  'music',
  'compass',
  'award',
  'zap',
  'earth',
  'coffee',
  'headphones',
  'gem',
  'plane',
  'book-open',
  'paw-print',
  'flame',
  'bell',
  'moon',
  'list-checks',
  'pencil',
  'bookmark',
  'shield',
  'clipboard',
  'medal',
  'badge-check',
];
const symbols = await Promise.all(
  icons.map(async (name) => {
    const { __iconNode: nodes } = await import(
      '../node_modules/lucide-react/dist/esm/icons/' + name + '.mjs'
    );
    return (
      '<symbol id="' +
      name +
      '" viewBox="0 0 24 24"><g stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      nodes
        .map(
          ([tag, attributes]) =>
            '<' +
            tag +
            ' ' +
            Object.entries(attributes)
              .filter(([k]) => k !== 'key')
              .map(([k, v]) => k + '="' + v + '"')
              .join(' ') +
            '/>',
        )
        .join('') +
      '</g></symbol>'
    );
  }),
);
await writeFile(
  dir + '/icons.svg',
  '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('') + '</svg>',
);
for (const name of ['cup', 'star', 'heart', 'sealed', 'empty'])
  await writeFile(dir + '/' + name + '.svg', trophy(name));
await writeFile(dir + '/sky.svg', sky());
await build({
  entryPoints: ['client/main.ts'],
  bundle: true,
  outfile: dir + '/main.js',
  target: 'es2020',
  format: 'esm',
  minify: true,
});
