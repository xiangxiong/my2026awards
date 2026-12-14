// Metal, lacquer and satin are drawn locally. A common 360×430 frame keeps the plinths aligned.
const gold =
  '864312 ffd472 fff1b4 cd7423 9f4e11 ea9432 ffc557 fff4b7 ffffde ffda73 f3a336 ffd778 ffb936 e69723 b2610b 833206 c77712 ffb73c fff6ab a7500b';
const gradients = {
  metal: gold,
  bright: 'bc6420 ffd163 fff4b6 fffdeb ffd168 f4a52e bc6413 833a0d db8a19 fff2a1',
  copper: '5b2908 92420d a35411 f6a32a f9be4d ffd683 b75b11 743206',
  dark: '080913 212847 495173 242944 101425 060817 11182c 343a56 0b0d1a',
  band: 'ffeda2 ffbf3d b35712 712b06 f2a02d ffdb6f ffffcb',
  ruby: '7a051e cb1531 ff5654 ff8571 ff3e36 b51022 910c28',
  lacquer: '101b39 242b4c 454f74 252d53 151b35 101228 0b0e21 1e2641',
  shine: 'fffcdc fff1a6 ffb12e a94e0c ffb12e fff6b9',
};
function linear([id, colors]) {
  const stops = colors.split(' ');
  return `<linearGradient id="${id}" x2="${id === 'band' ? 0 : 1}" y2="${id === 'band' || id === 'shine' ? 1 : 0}">${stops.map((v, i) => `<stop offset="${(i / (stops.length - 1)).toFixed(3)}" stop-color="#${v}"/>`).join('')}</linearGradient>`;
}
const defs = `<defs>${Object.entries(gradients).map(linear).join('')}
<radialGradient id="shade" cx=".48" cy=".06" r=".88"><stop stop-color="#fff9bc" stop-opacity=".5"/><stop offset=".52" stop-color="#ffdc4c" stop-opacity="0"/><stop offset=".85" stop-color="#893403" stop-opacity=".54"/><stop offset=".96" stop-color="#ffbb20" stop-opacity=".35"/><stop offset="1" stop-color="#fff19d" stop-opacity=".65"/></radialGradient>
<radialGradient id="ball" cx=".35" cy=".23" r=".8"><stop stop-color="#ffffed"/><stop offset=".23" stop-color="#fff287"/><stop offset=".47" stop-color="#ffca39"/><stop offset=".83" stop-color="#c9750a"/><stop offset=".96" stop-color="#733406"/><stop offset="1" stop-color="#ffdb6e"/></radialGradient>
<radialGradient id="glint"><stop stop-color="white"/><stop offset=".24" stop-color="#ffedac" stop-opacity=".6"/><stop offset="1" stop-color="#ffc65d" stop-opacity="0"/></radialGradient>
</defs>`;
const glint = (x, y, s) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><circle r="29" fill="url(#glint)"/><path d="M0 -26Q1 -1 21 0Q1 1 0 26Q-1 1 -21 0Q-1 -1 0 -26" fill="#fffef3"/></g>`;
function star(x, y, r, angle) {
  const points = Array.from({ length: 10 }, (_, i) =>
    [Math.sin((i * Math.PI) / 5), -Math.cos((i * Math.PI) / 5)]
      .map((c) => (c * r * (i % 2 ? 0.48 : 1)).toFixed(2))
      .join(' '),
  );
  const colors = [
    '#ffed9f',
    '#ffd95a',
    '#ae5210',
    '#e78d12',
    '#b9520a',
    '#ffda53',
    '#ffac21',
    '#fff6ac',
    '#f7ae21',
    '#fffeda',
  ];
  const outline = points.join(' ');
  return `<g transform="translate(${x} ${y}) rotate(${angle})" stroke-linejoin="round"><polygon transform="translate(2 6)" points="${outline}" fill="url(#copper)" stroke="url(#copper)" stroke-width="${r * 0.11}"/><polygon points="${outline}" fill="url(#bright)" stroke="url(#shine)" stroke-width="${r * 0.09}"/>
 ${points.map((p, i) => `<path d="M0 0L${p} ${points[(i + 1) % 10]}Z" fill="${colors[i]}"/>`).join('')}
 <polygon points="${outline}" fill="url(#shade)" stroke="#fff2a6" stroke-width="1.5" opacity=".75"/></g>`;
}
const plinth = `<path fill="url(#dark)" stroke="#a17641" d="M95 325H265L278 401 263 414H97L82 401Z"/>
<path fill="url(#lacquer)" d="M108 333H252L259 402H101Z"/>
<path fill="url(#metal)" d="M89 328L102 317H258L271 328V337H89Z"/>
<path fill="url(#bright)" d="M89 328L102 317H258L271 328Z"/>
<path stroke="#fff4c4" stroke-width="1.8" d="M89 328H271M82 401H278"/>
<path fill="url(#metal)" d="M81 401H279V412H81Z"/>
<path fill="url(#dark)" d="M79 412H281L287 420V424H73V420Z"/>
<rect x="104" y="345" width="152" height="48" rx="4" fill="url(#shine)" stroke="url(#metal)" stroke-width="3"/>
<rect x="108" y="349" width="144" height="40" rx="2" fill="#271b1d" stroke="#9c510e"/>
<path fill="#ffdd84" d="M76 419H284V421H76Z"/>`;
const stem = `<path d="M110 318C172 291 166 248 149 216H211C194 248 188 291 250 318Z" fill="url(#metal)"/>
<rect x="146" y="216" width="68" height="12" rx="6" fill="url(#metal)" stroke="#94420a"/>
<rect x="155" y="230" width="50" height="10" rx="5" fill="url(#metal)"/>
<path fill="url(#metal)" d="M125 305H235L246 312V319H114V312Z"/>
<path stroke="#fff4c4" d="M125 305H235M115 312H245"/>`;
const handle = `<path d="M90 73C25 23 5 75 22 124C39 170 85 157 112 203" fill="none" stroke="url(#metal)" stroke-width="19"/>
<path d="M90 68C28 21 10 76 27 122C43 162 85 153 112 199" fill="none" stroke="url(#shine)" stroke-width="3"/>
<path d="M99 180Q56 142 51 171Q52 188 65 183Q74 176 65 171Q86 174 114 206" fill="url(#bright)"/>
<path d="M27 105C4 154 67 166 34 243L54 228 66 250C81 183 24 136 47 114Z" fill="url(#ruby)"/>
<path d="M33 113Q1 117 5 194L18 176 30 193Q18 149 46 122" fill="url(#ruby)"/>
<path d="M27 100L54 117 44 133 17 118Z" fill="url(#ruby)" stroke="#ff9a6f"/>`;
const bowl = 'M67 32C76 109 65 203 163 224Q180 228 197 224C295 203 284 109 293 32Z';
// Enamel inset with a raised </> mark. All lettering is vector artwork so
// the downloadable result card renders identically without external fonts.
const codeMark = 'M159 116L137 134L159 152M189 105L171 163M201 116L223 134L201 152';
function gefeiMedallion() {
  return `<circle cx="180" cy="138" r="63" fill="url(#copper)"/>
  <circle cx="180" cy="134" r="62" fill="url(#band)" stroke="url(#bright)" stroke-width="3"/>
  <circle cx="180" cy="134" r="55" fill="url(#lacquer)" stroke="#784018" stroke-width="2"/>
  <circle cx="180" cy="134" r="51" fill="none" stroke="url(#bright)" stroke-width="1.5"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${codeMark}" transform="translate(0 3)" stroke="#110f19" stroke-width="12"/>
    <path d="${codeMark}" stroke="url(#bright)" stroke-width="10"/>
    <path d="${codeMark}" transform="translate(0 -2)" stroke="#fff7c3" stroke-width="2"/>
  </g>${glint(226, 92, 0.78)}${glint(133, 174, 0.46)}`;
}
const gefeiPlate = `<g fill="none" stroke="#ffe29a" stroke-width="4.5" stroke-linejoin="round">
  <title>GEFEI</title>
  <path d="M140 361A10 10 0 0 0 121 366V372Q121 381 131 381Q140 381 140 375V369H131
    M166 357H151V381H166M151 369H164 M192 357H177V382M177 369H190
    M218 357H203V381H218M203 369H216 M227 357H241M234 357V381M227 381H241"/>
</g>`;
function cup(type) {
  const sealed = type === 'sealed';
  return `${handle}<g transform="translate(360) scale(-1 1)">${handle}</g>
 <path d="${bowl}" fill="url(#${sealed ? 'lacquer' : 'metal'})" stroke="#fff0ad" stroke-width="2"/>
 <path d="${bowl}" fill="url(#shade)"/>
 <path d="M96 44Q100 175 143 198Q108 137 119 44Z" fill="#fffadf" opacity=".48"/>
 <path d="M269 38Q265 175 215 201Q253 173 257 42Z" fill="#fffadf" opacity=".47"/>
 <path d="M72 60Q180 72 288 60M74 68Q180 79 286 68" fill="none" stroke="url(#bright)" stroke-width="3"/>
 <path d="M62 28Q180 9 298 28V42Q180 57 62 42Z" stroke="#ffed94" stroke-width="2" fill="url(#metal)"/>
 <ellipse cx="180" cy="28" rx="118" ry="9" stroke="url(#bright)" stroke-width="5" fill="url(#copper)"/>
 ${sealed ? '<path d="M156 130V115A24 24 0 1 1 204 115V130" stroke="#ffdc7d" stroke-width="10" fill="none"/><rect x="142" y="126" width="76" height="52" fill="url(#bright)" rx="8"/><circle cx="180" cy="151" r="9" fill="#412721"/>' : type === 'gefei' ? gefeiMedallion() : star(180, 130, 47, 0)}
 ${glint(101, 34, 1.25)}${glint(256, 167, 0.65)}`;
}
function heart() {
  const shape = 'M180 244C-102 65 116 -25 180 70C244 -25 462 65 180 244Z';
  return `<path d="${shape}" fill="url(#ball)" stroke="url(#metal)" stroke-width="13"/><path d="M61 118Q48 35 132 48Q76 63 61 118" fill="#fffdec"/>
 <path d="M191 75Q279 -5 307 99Q264 42 191 75" fill="#fff0a1"/>${glint(83, 57, 1.45)}`;
}
export function trophy(type) {
  const body =
    type === 'star'
      ? star(180, 143, 138, -9) + glint(87, 91, 1.45)
      : type === 'heart'
        ? heart()
        : cup(type);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 430">${defs}${type === 'empty' ? '' : stem + body}${plinth}${type === 'gefei' ? gefeiPlate : ''}</svg>`;
}
export function sky() {
  let seed = 2026;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let stars = '';
  for (let i = 0; i < 235; i++) {
    const x = Math.floor(rand() * 920),
      y = Math.floor(rand() * 600);
    stars +=
      i < 13
        ? glint(x, y, (rand() * 0.58 + 0.21).toFixed(2))
        : i < 46
          ? `<path transform="translate(${x} ${y}) rotate(${Math.floor(rand() * 300)}) scale(${(0.33 + rand() * 0.63).toFixed(2)})" d="M0 0L8 2 5 20H-2Z" fill="url(#shine)"/>`
          : `<circle cx="${x}" cy="${y}" r="${(rand() * 1.9 + 0.5).toFixed(1)}" fill="#ffe7a1" opacity="${rand().toFixed(1)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 600">${defs}${stars}</svg>`;
}
