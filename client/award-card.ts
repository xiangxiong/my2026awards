import { gefeiHero } from '../lib/awards.ts';

function artwork(name: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = '/bundle/' + name + '.svg';
  });
}

// Only the recipient's display name enters this renderer. Never capture the wall DOM.
export async function gefeiCard(name: string) {
  const [cup, sky] = await Promise.all([
    artwork('gefei'),
    artwork('sky'),
    document.fonts?.load('80px Display'),
    document.fonts?.load('600 38px Sans'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Image unavailable');
  const light = ctx.createRadialGradient(540, 425, 0, 540, 425, 805);
  light.addColorStop(0, '#715039');
  light.addColorStop(0.45, '#192e60');
  light.addColorStop(1, '#070e21');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.drawImage(sky, 0, 65, 1080, 704);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffcf7277';
  ctx.strokeRect(35, 35, 1010, 1280);
  ctx.fillStyle = '#ffd47d';
  for (const x of [35, 1045]) {
    for (const y of [35, 1315]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-8, -8, 16, 16);
      ctx.restore();
    }
  }

  ctx.textAlign = 'center';
  ctx.font = '700 36px Sans, sans-serif';
  ctx.fillText(gefeiHero.badge.toUpperCase(), 540, 134);
  ctx.shadowColor = '#ffa12c66';
  ctx.shadowBlur = 42;
  ctx.drawImage(cup, 310, 179, 460, 550);
  ctx.shadowBlur = 0;
  ctx.font = '84px Display, Georgia, serif';
  ctx.fillText(gefeiHero.name, 540, 838, 945);
  ctx.fillStyle = '#fff8e9';
  ctx.font = '600 40px Sans, sans-serif';
  ctx.fillText(gefeiHero.slogan, 540, 910);
  ctx.fillStyle = '#c0cce5';
  ctx.font = '500 34px Sans, sans-serif';
  ctx.fillText('Awarded by friends to', 540, 1015);
  ctx.fillStyle = '#fff8e9';
  ctx.font = '700 76px Sans, system-ui, sans-serif';
  const size = Math.min(76, Math.floor(76 * 915 / ctx.measureText(name).width));
  ctx.font = '700 ' + Math.max(36, size) + 'px Sans, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 540, 1090, 915);
  ctx.fillStyle = '#ffcf7277';
  ctx.fillRect(450, 1180, 180, 2);
  ctx.fillStyle = '#ffd47d';
  ctx.font = '600 38px Sans, sans-serif';
  ctx.fillText('myawardwall.com', 540, 1240);
  return canvas.toDataURL('image/png');
}
