// Loads content saved in the admin page and runs the For Rent / For Sale tabs and the View gallery.
// If Supabase is not set up or unreachable, the content built into index.html stays.
(() => {
  const cfg = window.YOMA || {}, on = !!(cfg.url && cfg.key), base = (cfg.url || '').replace(/\/+$/, '');
  const $ = q => document.querySelector(q);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const web = u => /^https?:\/\//i.test(u || '') ? u : '';
  const api = (path, opt = {}) => fetch(base + '/rest/v1/' + path, { ...opt, headers: { apikey: cfg.key, 'Content-Type': 'application/json', ...opt.headers } });

  /* ---------- gallery ---------- */
  const main = el('img', { className: 'gmain' }), count = el('span', { className: 'gcount' });
  const title = el('h2', { id: 'gtitle' }), desc = el('p', { className: 'gdesc' }), thumbs = el('div', { className: 'gthumbs' }), none = el('p', { className: 'gnote', textContent: 'Real photos are coming soon. Contact us and we will send you some.' });
  const prev = el('button', { type: 'button', className: 'gnav gprev', textContent: '‹' }), next = el('button', { type: 'button', className: 'gnav gnext', textContent: '›' });
  const shut = el('button', { type: 'button', className: 'gclose', textContent: '×' }), ask = el('a', { className: 'btn', href: '#quote' });
  prev.setAttribute('aria-label', 'Previous photo'); next.setAttribute('aria-label', 'Next photo'); shut.setAttribute('aria-label', 'Close');
  count.setAttribute('aria-live', 'polite');
  const box = el('dialog', { className: 'gal' }, el('div', { className: 'ghead' }, title, shut), el('div', { className: 'gstage' }, main, prev, next, count), none, thumbs, desc, ask);
  box.setAttribute('aria-labelledby', 'gtitle');
  document.body.append(box);
  let pics = [], at = 0, item = {};
  const go = i => {
    at = (i + pics.length) % pics.length;
    main.src = pics[at]; main.alt = `${item.name}, photo ${at + 1}`;
    count.textContent = `${at + 1} / ${pics.length}`;
    [...thumbs.children].forEach((t, j) => t.setAttribute('aria-current', j === at));
  };
  const open = it => {
    item = it; pics = it.pics; title.textContent = it.name; desc.textContent = it.description || ''; desc.hidden = !it.description;
    ask.textContent = it.sold ? 'Ask about similar equipment' : 'Ask about this machine';
    main.parentNode.hidden = !pics.length; none.hidden = !!pics.length;
    thumbs.replaceChildren(...(pics.length > 1 ? pics : []).map((u, i) => {
      const b = el('button', { type: 'button', onclick: () => go(i) }, el('img', { src: u, alt: '', loading: 'lazy' }));
      b.setAttribute('aria-label', `Show photo ${i + 1}`); return b;
    }));
    prev.hidden = next.hidden = count.hidden = pics.length < 2;
    if (pics.length) go(0);
    box.showModal();
  };
  // Photos exist on the page only while the gallery is open.
  box.addEventListener('close', () => { main.removeAttribute('src'); main.alt = ''; thumbs.replaceChildren(); });
  let sx = null, sy = 0;
  main.draggable = false;
  main.parentNode.addEventListener('touchstart', e => { sx = e.touches.length === 1 ? e.touches[0].clientX : null; sy = e.touches[0].clientY; }, { passive: true });
  main.parentNode.addEventListener('touchcancel', () => { sx = null; });
  main.parentNode.addEventListener('touchend', e => {
    if (sx === null || pics.length < 2) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3 && !(window.visualViewport && visualViewport.scale > 1.05)) go(at + (dx < 0 ? 1 : -1));
  });
  prev.onclick = () => go(at - 1); next.onclick = () => go(at + 1); shut.onclick = () => box.close();
  box.onclick = e => { if (e.target === box) box.close(); };
  box.onkeydown = e => { if (pics.length > 1) { if (e.key === 'ArrowLeft') go(at - 1); if (e.key === 'ArrowRight') go(at + 1); } };
  const pick = n => { const s = $('#eq'); if ([...s.options].some(o => o.value === n)) s.value = n; };
  ask.onclick = () => { box.close(); pick(item.sold ? 'Not sure yet' : item.name); };
  const viewBtn = it => { const b = el('button', { type: 'button', className: 'view', textContent: 'View', onclick: () => open(it) }); b.setAttribute('aria-label', `View photos of ${it.name}`); return b; };

  // Cards built into the page
  document.querySelectorAll('#equipment .card').forEach(c => {
    if (c.querySelector('.shot')) c.append(viewBtn({ name: c.querySelector('h3').textContent, pics: [] }));
  });

  /* ---------- For Rent / For Sale tabs ---------- */
  const tabs = [...document.querySelectorAll('.etabs a')];
  const tab = id => tabs.forEach(a => { const me = a.hash === '#' + id; a.setAttribute('aria-selected', me); $(a.hash).hidden = !me; });
  const fromHash = () => { const id = location.hash.slice(1); if (id !== 'rent' && id !== 'sale') return false; tab(id); return true; };
  // Show the panel before the browser scrolls to it.
  document.querySelectorAll('a[href="#rent"],a[href="#sale"]').forEach(a => a.addEventListener('click', () => tab(a.hash.slice(1))));
  addEventListener('hashchange', () => { if (fromHash()) $(location.hash).scrollIntoView(); });
  if (fromHash()) $(location.hash).scrollIntoView(); else tab('rent');

  /* ---------- quote requests ---------- */
  const form = $('#f');
  const trap = el('input', { name: 'website', tabIndex: -1, autocomplete: 'off', className: 'trap' });
  trap.setAttribute('aria-hidden', 'true'); form.append(trap);
  form.addEventListener('submit', async () => {
    if (!on || trap.value) return;
    const d = new FormData(form), v = (k, n) => String(d.get(k) || '').trim().slice(0, n), noWa = /X/.test(C.wa);
    if (noWa) msg.textContent = 'Sending your request…';
    let ok = false;
    try {
      ok = (await api('quotes', { method: 'POST', keepalive: true, headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ name: v('n', 120), phone: v('p', 40), want: v('t', 80), equipment: v('e', 120), details: v('d', 3000) }) })).ok;
    } catch (e) {}
    if (noWa) msg.textContent = ok ? 'Thank you. We received your request and will contact you.' : 'Your request could not be sent. Please call us instead.';
  });

  /* ---------- saved content ---------- */
  const badge = () => { const s = el('span', { className: 'sold', textContent: 'Sold' }); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Sold'); return s; };

  function contact(c) {
    if (c.phone) C.phone = c.phone;
    if (c.email) C.email = c.email;
    if (c.addr) C.addr = c.addr;
    C.wa = String(c.wa || '').replace(/\D/g, '') || 'X';
    document.querySelectorAll('[data-c]').forEach(e => { const v = C[e.dataset.c]; e.textContent = v; if (e.dataset.h) e.href = e.dataset.h + ':' + v.replace(/\s/g, ''); });
    $('#hph').href = 'tel:' + C.phone.replace(/\s/g, '');
    $('#wa').href = C.wa === 'X' ? '#quote' : 'https://wa.me/' + C.wa;
    for (const n of ['Instagram', 'TikTok']) { const a = $(`.soc a[aria-label="${n}"]`), u = web(c[n.toLowerCase()]); if (u) a.href = u; a.style.display = u ? '' : 'none'; }
  }
  function hero(h) {
    const c = $('.hero .copy');
    if (h.small) c.querySelector('small').textContent = h.small;
    if (h.title) c.querySelector('h1').textContent = h.title;
    if (h.text) c.querySelector('p').textContent = h.text;
    const list = (h.slides || []).filter(s => web(s.url));
    if (!list.length) return;
    const imgs = list.map(s => el('img', { className: 'sl', src: s.url, alt: s.alt || '' }));
    $('.slides').replaceChildren(...imgs); sl.splice(0, sl.length, ...imgs);
    const ds = list.map((_, i) => { const b = el('button', { onclick: () => { show(i); play(); } }); b.setAttribute('aria-label', `Show slide ${i + 1}`); return b; });
    $('#dots').replaceChildren(...ds); dots.splice(0, dots.length, ...ds); $('#dots').hidden = ds.length < 2;
    show(0);
  }
  function services(list) {
    $('.svcs').replaceChildren(...list.map(s => {
      const ph = el('div', { className: 'ph' }), u = web(s.url);
      if (u && /\.mp4$/i.test(u)) {
        const v = el('video', { muted: true, loop: true, playsInline: true, src: u });
        v.autoplay = !matchMedia('(prefers-reduced-motion:reduce)').matches; v.setAttribute('aria-hidden', 'true'); ph.append(v);
      } else if (u) ph.append(el('img', { src: u, alt: s.alt || '', loading: 'lazy' }));
      else ph.innerHTML = '<svg viewBox="0 0 400 230" aria-hidden="true"><use href="#crane"/></svg>';
      if (s.sold) ph.prepend(badge());
      return el('div', { className: 'sv' }, ph, el('div', { className: 'in' }, el('h3', { textContent: s.title }), el('p', { textContent: s.text })));
    }));
  }
  function equipment(rows) {
    const make = (r, kind) => {
      const card = el('article', { className: 'card' }, el('h3', { textContent: r.name })), shot = el('div', { className: 'shotbox' }), p = el('div', { className: 'p' });
      if (web(r.cover)) shot.append(el('img', { className: 'shot', src: r.cover, alt: r.name, loading: 'lazy' }));
      if (r.sold) { shot.append(badge()); p.append(r.price || 'Sold'); }
      else p.append(el('a', { href: '#quote', textContent: r.price || (kind === 'rent' ? 'Rates on request' : 'Price on request'), onclick: () => pick(r.name) }));
      card.append(shot, el('div', { className: 'loc', textContent: r.location || 'Location on request' }), p,
        viewBtn({ name: r.name, description: r.description, sold: r.sold, pics: (Array.isArray(r.photos) ? r.photos : []).filter(web) }));
      return card;
    };
    for (const kind of ['rent', 'sale']) {
      const grid = $('#' + kind + ' .cards');
      grid.replaceChildren(...rows.filter(r => r.mode === kind || r.mode === 'both').map(r => make(r, kind)), grid.lastElementChild);
    }
    $('#eq').replaceChildren(...rows.filter(r => !r.sold).map(r => new Option(r.name)), new Option('Not sure yet'));
  }
  if (on) (async () => {
    try {
      const [s, e] = await Promise.all([api('settings?select=data&id=eq.1'), api('equipment?select=*&visible=eq.true&order=sort')]);
      if (!s.ok || !e.ok) return;
      const [row] = await s.json(), rows = await e.json();
      if (!row) return; // nothing imported yet
      const d = row.data;
      if (d.contact) contact(d.contact);
      if (d.hero) hero(d.hero);
      if (Array.isArray(d.services)) services(d.services);
      equipment(rows);
    } catch (err) { console.warn('Could not load saved content', err); }
  })();
})();
