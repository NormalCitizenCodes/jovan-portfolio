import { layOut, makeShot } from './collage.js?v=2';

// The title sets behind the mountains as the page scrolls away
const title = document.querySelector('.cover h1');
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  addEventListener('scroll', () => {
    if (scrollY < innerHeight) title.style.setProperty('--set', Math.round(scrollY * .35));
  }, { passive: true });
}

// Build the page from the photo list
const { categories } = await (await fetch('photos.json', { cache: 'no-cache' })).json();
const sets = categories.filter(c => c.photos.length).map(c => {
  const set = document.createElement('section');
  set.className = 'set';
  set.id = c.id;
  const h2 = document.createElement('h2');
  h2.textContent = c.name;
  const wall = document.createElement('div');
  wall.className = 'shots';
  set.append(h2, wall);
  const made = new Map(c.photos.map(p => [p, makeShot(p, c.name)]));
  return { set, lay: phone => layOut(wall, c.photos, p => made.get(p), phone) };
});
const wide = matchMedia('(min-width:821px)');
const layAll = () => sets.forEach(s => s.lay(!wide.matches));
layAll();
document.getElementById('gallery').append(...sets.map(s => s.set));
const bar = document.querySelector('.sets');
const tabs = sets.map(({ set }) => {
  const a = document.createElement('a');
  a.href = '#' + set.id;
  a.textContent = set.firstChild.textContent;
  return a;
});
bar.append(...tabs);
// A link such as /photography/#food goes straight to that category
if (location.hash && scrollY < 50) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: 'instant' });

// Category bar: marks the part being looked at
let marked = -1;
const mark = () => {
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const now = end ? sets.length - 1 : sets.findLastIndex(s => s.set.getBoundingClientRect().top <= innerHeight * .35);
  if (now === marked) return;
  marked = now;
  tabs.forEach((t, i) => i === now ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current'));
  if (now >= 0) bar.scrollTo({ left: tabs[now].offsetLeft - 60, behavior: 'smooth' });
};
addEventListener('scroll', mark, { passive: true });
addEventListener('resize', mark);
mark();

// Photos slide up once, the first time they are seen
let shots = [...document.querySelectorAll('.shot')];
const seen = new IntersectionObserver(list => list.forEach(({ target, isIntersecting, boundingClientRect }) => {
  if (!isIntersecting && boundingClientRect.bottom > 0) return;
  target.classList.replace('later', 'lift');
  seen.unobserve(target);
}), { rootMargin: '0px 0px -4%' });
shots.forEach(s => { s.classList.add('later'); seen.observe(s); });

// Full-screen viewer
const viewer = document.getElementById('photo');
const track = viewer.querySelector('.track');
const where = viewer.querySelector('.where');
const slides = shots.map(() => {
  const slide = document.createElement('div');
  slide.className = 'slide';
  track.append(slide);
  return slide;
});
// Turning a tablet can change the rows, and with them the order
wide.addEventListener('change', () => {
  layAll();
  shots = [...document.querySelectorAll('.shot')];
  slides.forEach(s => s.replaceChildren());
  if (viewer.open) settle(at);
});
let at = 0;

// The small copy already on the page shows at once; the sharp one loads over it. Neighbours load ahead
function fill(i) {
  if (!slides[i] || slides[i].childElementCount) return;
  const thumb = shots[i].querySelector('img');
  const small = new Image(), full = new Image();
  small.src = thumb.currentSrc || thumb.src;
  small.alt = '';
  full.src = shots[i].dataset.full;
  full.alt = thumb.alt;
  full.addEventListener('load', () => small.remove());
  slides[i].append(small, full);
}
// The full-size copy is heavy, so it loads only once the screen can show more than the large one holds:
// when someone zooms in, or on a big sharp display
function sharpen() {
  const shot = shots[at], slide = slides[at];
  if (!viewer.open || !shot.dataset.best || slide.querySelector('.best')) return;
  const img = shot.querySelector('img');
  const r = img.width / img.height, large = Math.min(img.getAttribute('width'), 2400);
  const shown = Math.min(slide.clientWidth, slide.clientHeight * r) * devicePixelRatio * (window.visualViewport?.scale || 1);
  if (shown <= large * 1.05) return;
  const best = new Image();
  best.className = 'best';
  best.alt = '';
  best.src = shot.dataset.best;
  // It goes on top once it is ready, so nothing flickers
  best.decode().then(() => { if (slides[at] === slide && !slide.querySelector('.best')) slide.append(best); }, () => {});
}
window.visualViewport?.addEventListener('resize', sharpen);
function settle(i) {
  at = i;
  [i, i + 1, i - 1].forEach(fill);
  // Full-size photos use a lot of a phone's memory, so only the one being looked at keeps it
  slides.forEach((s, j) => { if (j !== i) s.querySelector('.best')?.remove(); });
  sharpen();
  const set = shots[i].closest('.set');
  const group = [...set.querySelectorAll('.shot')];
  where.textContent = `${set.querySelector('h2').textContent}, ${group.indexOf(shots[i]) + 1} of ${group.length}`;
  viewer.querySelector('[data-go="-1"]').hidden = i === 0;
  viewer.querySelector('[data-go="1"]').hidden = i === shots.length - 1;
}
const jump = (i, behavior = 'instant') => track.scrollTo({ left: i * track.clientWidth, behavior });
const step = by => jump(Math.min(shots.length - 1, Math.max(0, at + by)));

track.addEventListener('scroll', () => {
  const i = Math.round(track.scrollLeft / track.clientWidth);
  if (viewer.open && i !== at && slides[i]) settle(i);
}, { passive: true });
// Turning the phone keeps the same photo
new ResizeObserver(() => { if (viewer.open) jump(at); }).observe(track);

shots.forEach(shot => shot.addEventListener('click', () => {
  const i = shots.indexOf(shot);
  viewer.showModal();
  settle(i);
  jump(i);
  // The phone's Back button then closes the photo instead of leaving the page
  history.pushState({ photo: true }, '');
}));
addEventListener('popstate', () => { if (viewer.open) viewer.close(); });
const shut = () => history.state?.photo ? history.back() : viewer.close();
viewer.querySelector('.shut').addEventListener('click', shut);
viewer.addEventListener('cancel', e => { e.preventDefault(); shut(); });
viewer.addEventListener('close', () => {
  shots[at].scrollIntoView({ block: 'nearest', behavior: 'instant' });
  shots[at].focus({ preventScroll: true });
});
viewer.querySelectorAll('.go').forEach(b => b.addEventListener('click', () => step(Number(b.dataset.go))));
viewer.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
});
