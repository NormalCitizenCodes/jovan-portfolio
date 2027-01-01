// Motion: each part comes in once, the first time it is seen (styles are at the end of style.css)
const opening = { jobs: 650, why: 950 }; // on first load these wait for the grey panel
// 3+ and 99% count up from 0 while their boxes open, easing into the final number
function countUp(stats, delay) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  stats.querySelectorAll('dd').forEach(dd => {
    const final = dd.textContent, end = parseInt(final, 10), unit = final.replace(/\d+/, '');
    const start = performance.now() + delay;
    dd.textContent = 0 + unit;
    requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / 1800));
      dd.textContent = Math.round(end * (1 - (1 - t) ** 3)) + unit;
      if (t < 1) requestAnimationFrame(step);
    });
  });
}
const reveal = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting, boundingClientRect }) => {
  if (!isIntersecting && boundingClientRect.bottom > 0) return;
  const wait = target.matches('.jobs') ? opening.jobs : target.closest('.why') ? opening.why : 0;
  target.style.setProperty('--d', `${Math.max(0, wait - performance.now())}ms`);
  if (target.matches('.stats')) countUp(target, Math.max(0, wait - performance.now()) + 350);
  // A row of artwork comes in together, including pieces still off to the side on a phone
  const row = target.matches('.piece') && target.closest('.wall, .row');
  (row ? [...row.querySelectorAll('.piece')] : [target]).forEach(el => { el.classList.add('in'); reveal.unobserve(el); });
}), { rootMargin: '0px 0px -10%', threshold: .12 });
document.querySelectorAll('.jobs, .why > *, section > h2, .piece, .service, .ask, .touch, .ways, .cards, .mark').forEach(el => reveal.observe(el));

// Top bar: see-through at the very top, paper once the page moves.
// The menu underlines the section being read; at the end of the page that is always Contact
const bar = document.querySelector('.bar');
const links = [...document.querySelectorAll('.bar nav a')];
const sections = links.map(l => document.querySelector(l.hash));
const paintBar = () => {
  bar.classList.toggle('past', scrollY > 8);
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const line = innerHeight * .25;
  const now = atEnd ? sections.length - 1 : sections.findLastIndex(s => s.getBoundingClientRect().top <= line);
  links.forEach((l, i) => i === now ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current'));
};
addEventListener('scroll', paintBar, { passive: true });
addEventListener('resize', paintBar);
paintBar();

// Full-size viewer: the piece grows out of its place on the page and returns to it
const viewer = document.getElementById('viewer');
const big = viewer.querySelector('img');
const pieces = [...document.querySelectorAll('.piece button')];
let current = 0;

function show(i) {
  current = (i + pieces.length) % pieces.length;
  const button = pieces[current];
  big.src = button.dataset.full;
  big.alt = button.querySelector('img').alt;
  viewer.querySelector('.title').textContent = button.parentElement.querySelector('figcaption').firstChild.textContent;
  viewer.querySelector('.count').textContent = `${current + 1} of ${pieces.length}`;
  // Fetch the neighbours so Previous and Next feel instant
  [1, -1].forEach(step => { new Image().src = pieces[(current + step + pieces.length) % pieces.length].dataset.full; });
}

function morph(from, to, change) {
  if (!document.startViewTransition) return change();
  from.style.viewTransitionName = 'art';
  const transition = document.startViewTransition(async () => {
    from.style.viewTransitionName = '';
    to.style.viewTransitionName = 'art';
    change();
    await Promise.race([big.decode().catch(() => {}), new Promise(done => setTimeout(done, 400))]);
  });
  transition.finished.finally(() => { to.style.viewTransitionName = ''; });
}

function closeViewer() {
  const thumb = pieces[current].querySelector('img');
  thumb.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  morph(big, thumb, () => viewer.close());
}

pieces.forEach((button, i) => button.addEventListener('click', () => {
  morph(button.querySelector('img'), big, () => { show(i); viewer.showModal(); });
}));
viewer.addEventListener('click', e => {
  if (e.target.dataset.go) show(current + Number(e.target.dataset.go));
  else if ('close' in e.target.dataset || e.target === big) closeViewer();
});
viewer.addEventListener('cancel', e => { e.preventDefault(); closeViewer(); });
viewer.addEventListener('close', () => pieces[current].focus({ preventScroll: true }));
viewer.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight') show(current + 1);
  if (e.key === 'ArrowLeft') show(current - 1);
});

// Swipe between pieces on a phone
let startX = null;
big.addEventListener('touchstart', e => { startX = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
big.addEventListener('touchend', e => {
  if (startX === null) return;
  const moved = e.changedTouches[0].clientX - startX;
  if (Math.abs(moved) > 50) show(current + (moved < 0 ? 1 : -1));
  startX = null;
});

// Copy the email address
const copy = document.getElementById('copy');
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText('andalanjovan@gmail.com');
    copy.textContent = 'Copied';
  } catch {
    copy.textContent = 'Couldn’t copy';
  }
  setTimeout(() => { copy.textContent = 'Copy email'; }, 2000);
});

// Star ratings: five radio buttons drawn as stars
const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.500 2.900 6.300 6.800.8-5 4.700 1.300 6.800-6-3.400-6 3.400 1.300-6.800-5-4.700 6.800-.8z"/></svg>';
document.querySelectorAll('[data-stars]').forEach(row => {
  for (let n = 1; n <= 5; n++) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="${row.dataset.stars}" value="${n}" aria-label="${n} out of 5">${star}`;
    row.append(label);
  }
  row.addEventListener('change', e => {
    [...row.children].forEach((l, i) => l.classList.toggle('on', i < e.target.value));
  });
});

// Calendly is slow to start, so it is fetched as soon as the visitor begins to scroll, ready by the time they reach it
const calendly = document.getElementById('calendly');
const loadCalendly = () => {
  if (calendly.childElementCount) return;
  const url = new URL(calendly.dataset.url);
  url.search = new URLSearchParams({ embed_domain: location.hostname, embed_type: 'Inline', hide_event_type_details: 1 });
  const frame = document.createElement('iframe');
  frame.title = 'Pick a time for an introductory call';
  frame.src = url;
  calendly.append(frame);
};
if (scrollY > 0) loadCalendly();
else addEventListener('scroll', loadCalendly, { once: true, passive: true });
// Calendly reports how tall its page is; give it that room, up to a point: long lists of times scroll inside
addEventListener('message', e => {
  if (e.origin !== 'https://calendly.com' || e.data?.event !== 'calendly.page_height') return;
  calendly.style.minHeight = `${Math.min(700, Math.max(620, parseInt(e.data.payload.height, 10) || 0))}px`;
});

// The site has no server, so feedback is sent through the visitor's own email app
document.getElementById('feedback-form').addEventListener('submit', e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const note = e.target.querySelector('.note');
  const rating = name => data.get(name) ? `${data.get(name)} out of 5` : 'Not rated';
  if (![...data.values()].some(v => v.trim())) {
    note.textContent = 'Please fill in at least one answer first.';
    return;
  }
  const body = [
    `Collaboration: ${rating('collaboration')}`,
    `Result/output: ${rating('result')}`,
    `Service or product: ${data.get('service') || '-'}`,
    `Feedback: ${data.get('comment') || '-'}`,
    `Feature as testimonial: ${data.get('feature') || 'Not answered'}`,
  ].join('\r\n');
  note.textContent = 'Your email app should open now. Press send there to finish.';
  location.href = `mailto:andalanjovan@gmail.com?subject=${encodeURIComponent('Portfolio feedback')}&body=${encodeURIComponent(body)}`;
});
