// The collage, shared by the gallery and its admin page.
// Photos are never cropped. They are sorted into rows that each fill the width at one height,
// choosing the breaks that keep every row close to a comfortable size.
const ratio = p => p.w / p.h;

export function rows(photos, phone) {
  const best = phone ? 1.42 : 2.8; // width of a good row, compared with its height
  const list = [...photos];
  // On a phone a tall photo looks best beside another tall one, so a lonely one borrows the next
  if (phone) {
    for (let i = 0; i < list.length; i++) {
      if (ratio(list[i]) >= .95) continue;
      const mate = list.findIndex((p, j) => j > i && ratio(p) < .95);
      if (mate > i + 1) list.splice(i + 1, 0, ...list.splice(mate, 1));
      i++;
    }
  }
  const cost = [0], from = [0];
  for (let end = 1; end <= list.length; end++) {
    cost[end] = Infinity;
    for (let start = end - 1, sum = 0; start >= 0 && end - start <= (phone ? 3 : 7); start--) {
      sum += ratio(list[start]);
      const c = cost[start] + Math.log(sum / best) ** 2;
      if (c < cost[end]) { cost[end] = c; from[end] = start; }
    }
  }
  const out = [];
  for (let end = list.length; end > 0; end = from[end]) out.unshift(list.slice(from[end], end));
  return out;
}

// Each photo has a small, medium and large copy. Photos marked "o" also have a full-size one, always a JPG
export const sizesOf = p => p.o ? ['s', 'm', 'l', 'o'] : ['s', 'm', 'l'];
export const file = (p, size) => `images/${p.id}-${size}.${size === 'o' ? 'jpg' : p.x || 'webp'}`;

export function makeShot(p, category, url = size => file(p, size)) {
  const shot = document.createElement('button');
  shot.type = 'button';
  shot.className = 'shot';
  shot.style.setProperty('--r', ratio(p).toFixed(4));
  shot.style.setProperty('--c', p.c);
  shot.dataset.full = url('l');
  if (p.o) shot.dataset.best = url('o');
  const img = new Image(p.w, p.h);
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = p.alt || `Photo in ${category}`;
  // "sizes" must be there before the browser picks a file; layOut sets the real value
  img.sizes = '50vw';
  img.srcset = ['s', 'm', 'l'].map((s, i) => `${url(s)} ${Math.min([640, 1200, p.w][i], p.w)}w`).join(', ');
  shot.append(img);
  return shot;
}

export function layOut(wall, photos, shotOf, phone) {
  wall.replaceChildren(...rows(photos, phone).map(row => {
    const line = document.createElement('div');
    line.className = 'line';
    const sum = row.reduce((a, p) => a + ratio(p), 0);
    line.style.setProperty('--sum', sum.toFixed(4));
    line.append(...row.map(p => {
      const shot = shotOf(p);
      shot.firstChild.sizes = `${Math.ceil(100 * ratio(p) / sum)}vw`;
      return shot;
    }));
    return line;
  }));
}
