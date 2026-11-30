(() => {
  const cfg = window.YOMA || {}, base = (cfg.url || '').replace(/\/+$/, ''), PUB = base + '/storage/v1/object/public/media/';
  const $ = q => document.querySelector(q), m = $('#m');
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const btn = (text, fn, cls = '') => el('button', { type: 'button', className: 'b ' + cls, textContent: text, onclick: e => run(fn, e.currentTarget) });
  let noteT; const note = (t, err) => { clearTimeout(noteT); $('#note').textContent = t; $('#note').className = err ? 'err' : ''; if (t) noteT = setTimeout(() => note(''), err ? 9000 : 4000); };
  async function run(fn, b) { if (b) b.disabled = true; try { await fn(); } catch (e) { note(e.message || 'Something went wrong', true); } finally { if (b) b.disabled = false; } }

  /* ---------- session and API ---------- */
  let ses = null, dirty = false, settings = null;
  try { ses = JSON.parse(sessionStorage.getItem('yoma-admin')); } catch (e) {}
  const keep = s => { ses = s && { at: s.access_token, rt: s.refresh_token, exp: Date.now() + s.expires_in * 1000, id: s.user.id }; if (ses) sessionStorage.setItem('yoma-admin', JSON.stringify(ses)); else sessionStorage.removeItem('yoma-admin'); };
  async function auth(grant, body) {
    const r = await fetch(`${base}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.msg || j.error_description || 'Login failed'), { status: r.status });
    keep(j);
  }
  let refreshing;
  async function token() {
    if (ses && ses.exp < Date.now() + 60000) {
      refreshing = refreshing || auth('refresh_token', { refresh_token: ses.rt }).finally(() => { refreshing = null; });
      try { await refreshing; } catch (e) { if (e.status >= 400 && e.status < 500) { keep(null); throw new Error('Your session ended. Copy any unsaved text, then reload this page and log in again.'); } throw e; }
    }
    if (!ses) throw new Error('You are logged out. Reload this page and log in again.');
    return ses.at;
  }
  async function call(path, method = 'GET', body, headers = {}) {
    const raw = body instanceof Blob;
    const r = await fetch(base + path, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: { apikey: cfg.key, Authorization: 'Bearer ' + await token(), 'Content-Type': raw ? body.type : 'application/json', ...headers } });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) {
      const why = (j && (j.message || j.msg)) || `Request failed (${r.status})`;
      if (/location/i.test(why) && /column/i.test(why)) throw new Error('The location field is not in Supabase yet. Run setup/update-1.sql in the SQL Editor, then press Save again.');
      if (/bucket not found/i.test(why)) throw new Error('The photo storage is missing. Run setup/update-1.sql in the Supabase SQL Editor.');
      throw new Error(why);
    }
    return j;
  }
  const rest = (p, method, body) => call('/rest/v1/' + p, method, body, method && method !== 'GET' ? { Prefer: 'return=representation' } : {});
  // Writes must report a changed row, because a refused update can come back empty.
  const write = async (p, method, body) => { const r = await rest(p, method, body); if (!r || !r.length) throw new Error('Nothing was saved. Reload the page and try again.'); return r[0]; };

  /* ---------- files ---------- */
  const put = async blob => {
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }[blob.type];
    if (!ext) throw new Error('Please use a JPG, PNG or WebP photo, or an MP4 video.');
    if (blob.size > 50 * 1048576) throw new Error('That file is larger than 50 MB.');
    const name = crypto.randomUUID() + '.' + ext;
    await call('/storage/v1/object/media/' + name, 'POST', blob, { 'cache-control': 'max-age=31536000' });
    return PUB + name;
  };
  // Photos are redrawn at up to 2400px, which also removes hidden GPS location data.
  async function upload(file) {
    if (file.type === 'video/mp4') return put(file);
    let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw new Error(`"${file.name}" cannot be read here. Save it as a JPG and try again.`); }
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    return put(await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Photo could not be processed.')), /png|webp/.test(file.type) ? 'image/webp' : 'image/jpeg', .9)));
  }
  const filesIn = o => { const s = new Set(); JSON.stringify(o ?? '', (k, v) => { if (typeof v === 'string' && v.startsWith(PUB)) s.add(v.slice(PUB.length)); return v; }); return s; };
  async function tidy(before, after) {
    const kept = filesIn(after), gone = [...filesIn(before)].filter(n => !kept.has(n));
    if (gone.length) try { await call('/storage/v1/object/media', 'DELETE', { prefixes: gone }); } catch (e) { note('Saved, but a removed photo could not be deleted from storage.', true); }
  }

  /* ---------- form pieces ---------- */
  const touch = () => { dirty = true; };
  let fresh = []; // uploaded but not saved yet
  const field = (o, k, text, type = 'text') => { const i = el(type === 'area' ? 'textarea' : 'input', type === 'area' ? { rows: 3 } : { type }); i.value = o[k] || ''; i.oninput = () => { o[k] = i.value; touch(); }; return el('label', {}, text, i); };
  const check = (o, k, text) => { const i = el('input', { type: 'checkbox', checked: !!o[k] }); i.onchange = () => { o[k] = i.checked; touch(); }; return el('label', { className: 'ck' }, i, text); };
  const pickFile = (text, done, { multiple = false, video = false } = {}) => {
    const i = el('input', { type: 'file', multiple, accept: 'image/*' + (video ? ',video/mp4' : ''), hidden: true });
    const b = btn(text, () => i.click());
    i.onchange = () => run(async () => {
      const fs = [...i.files], mine = turn; let bad = '';
      for (let n = 0; n < fs.length; n++) { note(`Uploading ${n + 1} of ${fs.length}…`); try { const u = await upload(fs[n]); if (mine !== turn) { await tidy([u], null); return; } fresh.push(u); touch(); done(u); } catch (e) { bad = e.message; } }
      i.value = ''; if (bad) note(bad, true); else note('Uploaded. Press Save to publish.');
    }, b);
    return el('span', {}, b, i);
  };
  const media = u => u.endsWith('.mp4') ? el('video', { src: u, muted: true }) : el('img', { src: u, alt: '' });
  const move = (a, i, d) => { const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; touch(); };
  const arrow = (t, label, fn, off) => { const b = el('button', { type: 'button', className: 'b', textContent: t, onclick: fn, disabled: off }); b.setAttribute('aria-label', label); return b; };
  const single = (o, k, text, video) => {
    const w = el('div', { className: 'pics' });
    const draw = () => w.replaceChildren(...(o[k] ? [el('div', { className: 'pic' }, media(o[k]), btn('Remove', () => { o[k] = ''; touch(); draw(); }, 'r'))] : []));
    draw(); return el('div', {}, el('b', {}, text), w, pickFile(o[k] ? 'Replace' : 'Choose file', u => { o[k] = u; draw(); }, { video }));
  };
  const many = (list, get, make, extra) => {
    const w = el('div', { className: 'pics' });
    const draw = () => w.replaceChildren(...list.map((x, i) => el('div', { className: 'pic' }, media(get(x)), extra ? extra(x) : null,
      el('div', { className: 'row' }, arrow('←', 'Move earlier', () => { move(list, i, -1); draw(); }, !i), arrow('→', 'Move later', () => { move(list, i, 1); draw(); }, i === list.length - 1), arrow('×', 'Remove photo', () => { list.splice(i, 1); touch(); draw(); })))));
    draw(); return el('div', {}, w, el('p', {}, pickFile('Add photos', u => { list.push(make(u)); draw(); }, { multiple: true })));
  };
  async function saveSettings(data) {
    const before = [settings, fresh]; fresh = [];
    await write('settings?id=eq.1', 'PATCH', { data });
    settings = structuredClone(data); dirty = false; note('Saved. The website is updated.');
    await tidy(before, settings);
  }

  /* ---------- tabs ---------- */
  const tabs = {
    async 'Quote requests'() {
      const PAGE = 50, list = el('div'), more = btn('Load older requests', () => load()); let last = 0;
      const load = async () => {
        const rows = await rest(`quotes?select=*&order=created_at.desc,id&limit=${PAGE}&offset=${last}`); last += rows.length; more.hidden = rows.length < PAGE;
        if (!last) list.append(el('p', { className: 'mute' }, 'No requests yet. They appear here when a customer sends the form.'));
        list.append(...rows.map(q => {
          const s = el('select', {}, new Option('New', 'new'), new Option('Contacted', 'contacted'), new Option('Done', 'done')); s.value = q.status; s.setAttribute('aria-label', 'Status');
          const card = el('div', { className: 'box q ' + q.status }, el('div', { className: 'row' }, el('b', { className: 'grow' }, q.name), s),
            el('p', { className: 'mute' }, `${new Date(q.created_at).toLocaleString()} · ${q.want} · ${q.equipment}`), q.details ? el('p', { className: 'pre' }, q.details) : null,
            el('div', { className: 'row' }, el('a', { href: 'tel:' + q.phone.replace(/[^\d+]/g, '') }, q.phone), btn('Delete', async () => { if (!confirm(`Delete the request from ${q.name}?`)) return; await write('quotes?id=eq.' + q.id, 'DELETE'); card.remove(); last--; note('Deleted.'); }, 'r')));
          s.onchange = () => run(async () => { try { await write('quotes?id=eq.' + q.id, 'PATCH', { status: s.value }); q.status = s.value; card.className = 'box q ' + q.status; note('Status saved.'); } catch (e) { s.value = q.status; throw e; } });
          return card;
        }));
      };
      await load(); return [el('h1', {}, 'Quote requests'), list, more];
    },
    async Equipment() {
      const rows = await rest('equipment?select=*&order=sort,id');
      const edit = r => {
        const old = r.id ? structuredClone(r) : null, sel = el('select', {}, new Option('Rent', 'rent'), new Option('Sale', 'sale'), ...(r.mode === 'both' ? [new Option('Both', 'both')] : [])); sel.value = r.mode; sel.onchange = () => { r.mode = sel.value; touch(); };
        m.replaceChildren(el('h1', {}, r.id ? 'Edit equipment' : 'Add equipment'), el('div', { className: 'box' }, field(r, 'name', 'Title'),
          el('div', { className: 'two' }, el('label', {}, 'Rent or Sale', sel), field(r, 'price', 'Price (leave empty for "on request")')), field(r, 'location', 'Location'), field(r, 'description', 'Description (shown after a customer clicks View)', 'area'),
          single(r, 'cover', 'Cover photo (the only photo on the card)'), el('div', {}, el('h2', {}, 'Real photos'), el('p', { className: 'mute' }, 'Customers see these only after they click View. You can choose several at once, reorder them with the arrows, and delete with ×.'), many(r.photos, x => x, u => u)),
          check(r, 'sold', 'Mark as sold'), check(r, 'visible', 'Show on the website'),
          el('div', { className: 'row' }, btn('Save', async () => {
            r.name = r.name.trim(); if (!r.name) throw new Error('Enter a title first.'); if (r.name.length > 120) throw new Error('Please use a shorter name.');
            const { id, ...data } = r, before = [old, fresh]; fresh = []; const saved = await write('equipment' + (id ? '?id=eq.' + id : ''), id ? 'PATCH' : 'POST', data);
            dirty = false; note('Saved. The website is updated.'); await tidy(before, saved); await show('Equipment');
          }, 'y'), btn('Cancel', () => show('Equipment')))));
        scrollTo(0, 0);
      };
      const swap = async (i, d) => {
        let k = i + d; while (rows[k] && (rows[k].mode === 'rent') !== (rows[i].mode === 'rent')) k += d;
        if (!rows[k]) return;
        [rows[i], rows[k]] = [rows[k], rows[i]];
        for (let n = 0; n < rows.length; n++) if (rows[n].sort !== n) { await write('equipment?id=eq.' + rows[n].id, 'PATCH', { sort: n }); rows[n].sort = n; }
        await show('Equipment');
      };
      return [el('h1', {}, 'Equipment'), el('p', {}, btn('Add equipment', () => edit({ name: '', mode: 'sale', price: '', location: '', description: '', cover: '', photos: [], sold: false, visible: true, sort: rows.length ? Math.max(...rows.map(r => r.sort)) + 1 : 0 }), 'y')),
        ...['rent', 'sale'].flatMap(kind => { const group = rows.filter(r => (r.mode === 'rent') === (kind === 'rent')); return [el('h2', { style: 'margin:24px 0 12px' }, kind === 'rent' ? 'For Rent' : 'For Sale'), ...(group.length ? [] : [el('p', { className: 'mute' }, 'Nothing here yet.')]), ...group.map(r => { const i = rows.indexOf(r), g = group.indexOf(r); return el('div', { className: 'box' }, el('div', { className: 'row' }, r.cover ? el('img', { className: 'th', src: r.cover, alt: '' }) : el('span', { className: 'th' }),
          el('div', { className: 'grow' }, el('b', {}, r.name), el('p', { className: 'mute' }, `${{ sale: 'For sale', rent: 'For rent', both: 'For rent or sale' }[r.mode]}${r.sold ? ' · Sold' : ''}${r.visible ? '' : ' · Hidden'} · ${r.price || 'Price on request'} · ${r.location || 'No location'} · ${r.photos.length} real photo${r.photos.length === 1 ? '' : 's'}`)),
          arrow('↑', 'Move up', e => run(() => swap(i, -1), e.currentTarget), !g), arrow('↓', 'Move down', e => run(() => swap(i, 1), e.currentTarget), g === group.length - 1), btn('Edit', () => edit(structuredClone(r))),
          btn('Delete', async () => { if (!confirm(`Delete ${r.name} and its photos? This cannot be undone.`)) return; await write('equipment?id=eq.' + r.id, 'DELETE'); note('Deleted.'); await tidy(r, null); await show('Equipment'); }, 'r'))); })]; })];
    },
    async 'Page content'() {
      const d = structuredClone(settings), h = d.hero, list = el('div');
      const draw = () => list.replaceChildren(...d.services.map((s, i) => el('div', { className: 'box' }, field(s, 'title', 'Service name'), field(s, 'text', 'Text', 'area'), single(s, 'url', 'Photo or MP4 video', true), field(s, 'alt', 'Photo description for screen readers'), check(s, 'sold', 'Show a Sold stamp'),
        el('div', { className: 'row' }, arrow('↑', 'Move up', () => { move(d.services, i, -1); draw(); }, !i), arrow('↓', 'Move down', () => { move(d.services, i, 1); draw(); }, i === d.services.length - 1), btn('Remove service', () => { d.services.splice(i, 1); touch(); draw(); }, 'r')))));
      draw();
      return [el('h1', {}, 'Page content'), el('div', { className: 'box' }, el('h2', {}, 'Top of the page'), field(h, 'small', 'Small line'), field(h, 'title', 'Heading'), field(h, 'text', 'Text', 'area'), el('b', {}, 'Slideshow photos'), many(h.slides, s => s.url, u => ({ url: u, alt: '' }), s => field(s, 'alt', 'Description'))),
        el('h1', {}, 'Services'), list, el('div', { className: 'row' }, btn('Add service', () => { d.services.push({ title: '', text: '', url: '', alt: '', sold: false }); touch(); draw(); }), btn('Save page content', () => saveSettings(d), 'y'))];
    },
    async 'Contact details'() {
      const d = structuredClone(settings), c = d.contact;
      return [el('h1', {}, 'Contact details'), el('div', { className: 'box' }, el('div', { className: 'two' }, field(c, 'phone', 'Phone', 'tel'), field(c, 'wa', 'WhatsApp with country code, e.g. 2348012345678', 'tel'), field(c, 'email', 'Email', 'email'), field(c, 'addr', 'Address')),
        field(c, 'instagram', 'Instagram link (empty hides it)', 'url'), field(c, 'tiktok', 'TikTok link (empty hides it)', 'url'), el('div', {}, btn('Save contact details', async () => {
          for (const k of ['phone', 'email', 'addr']) if (!(c[k] || '').trim()) throw new Error('Phone, email and address cannot be empty.');
          const n = (c.wa || '').replace(/\D/g, ''); if (n && (n.startsWith('0') || n.length < 8 || n.length > 15)) throw new Error('Enter WhatsApp with the country code and no leading 0, e.g. 2348012345678.'); c.wa = n;
          for (const k of ['instagram', 'tiktok']) if (c[k] && !/^https:\/\//i.test(c[k])) throw new Error('Social links must start with https://');
          await saveSettings(d);
        }, 'y')))];
    }
  };
  let turn = 0;
  async function show(name) {
    if (dirty && !confirm('Leave without saving your changes?')) return;
    const unused = fresh; fresh = []; if (unused.length) run(() => tidy(unused, null));
    dirty = false; const mine = ++turn; m.replaceChildren(el('p', {}, 'Loading…'));
    $('#tabs').replaceChildren(...Object.keys(tabs).map(t => { const b = el('button', { type: 'button', textContent: t, onclick: () => show(t) }); b.setAttribute('aria-current', t === name); return b; }));
    try { const out = await tabs[name](); if (mine === turn) { m.replaceChildren(...out); scrollTo(0, 0); } }
    catch (e) { if (mine === turn) m.replaceChildren(el('p', {}, 'Could not load this section: ' + e.message), btn('Try again', () => show(name))); }
  }

  /* ---------- first run: copy what is on the website now ---------- */
  async function importSite() {
    const res = await fetch('index.html'); if (!res.ok) throw new Error('index.html must be in the same folder as admin.html.');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html'), t = (p, q) => p.querySelector(q)?.textContent.trim() || '';
    const made = [], grab = async e => { const s = e?.getAttribute('src'); if (!s) return ''; note(`Copying photo ${made.length + 1}…`); const u = await put(await (await fetch(s)).blob()); made.push(u); return u; };
    const copy = doc.querySelector('.hero .copy'), slides = [], services = [], gear = []; let added = false;
    try {
      for (const i of doc.querySelectorAll('.sl')) slides.push({ url: await grab(i), alt: i.alt });
      for (const s of doc.querySelectorAll('.sv')) { const i = s.querySelector('img'); services.push({ title: t(s, 'h3'), text: t(s, '.in p'), url: await grab(s.querySelector('video') || i), alt: i?.alt || '', sold: !!s.querySelector('.sold') }); }
      for (const c of doc.querySelectorAll('#equipment .card')) { const i = c.querySelector('.shot'); if (i) gear.push({ name: t(c, 'h3'), mode: c.closest('#sale') ? 'sale' : 'rent', cover: await grab(i), sort: gear.length }); }
      const had = await rest('equipment?select=id&limit=1');
      if (!had.length) { await write('equipment', 'POST', gear); added = true; } else await tidy(gear, null);
      const data = { contact: { phone: '+234 000 000 0000', wa: '', email: 'info@yourcompany.com', addr: 'Port Harcourt, Nigeria', instagram: 'https://www.instagram.com/', tiktok: 'https://www.tiktok.com/' }, hero: { small: t(copy, 'small'), title: t(copy, 'h1'), text: t(copy, 'p'), slides }, services };
      settings = (await write('settings', 'POST', { id: 1, data })).data;
    } catch (e) { await tidy(made.filter(u => !added || !gear.some(g => g.cover === u)), null); throw e; }
    note('Your website content is ready to edit.'); await show('Equipment');
  }

  async function start() {
    const ok = await rest('rpc/is_admin', 'POST', {});
    $('#top').hidden = false;
    if (ok !== true) { m.replaceChildren(el('h1', {}, 'Not an admin yet'), el('p', {}, 'You logged in, but this account has no admin access. Run setup/add-admin.sql in Supabase with this email, then reload.')); return; }
    const [row] = await rest('settings?select=data&id=eq.1');
    if (!row) { m.replaceChildren(el('div', { className: 'box' }, el('h1', {}, 'Welcome'), el('p', {}, 'Copy the text, equipment and photos already on your website into the admin so you can edit them. You only do this once.'), btn('Import my website', importSite, 'y'))); return; }
    settings = row.data; await show('Quote requests');
  }
  function login() {
    $('#top').hidden = true;
    const e = el('input', { type: 'email', required: true, autocomplete: 'username' }), p = el('input', { type: 'password', required: true, autocomplete: 'current-password' }), b = el('button', { className: 'b y', textContent: 'Log in' });
    const f = el('form', { className: 'box login' }, el('h1', {}, 'Yomatech Admin'), el('label', {}, 'Email', e), el('label', {}, 'Password', p), b);
    f.onsubmit = ev => { ev.preventDefault(); run(async () => { await auth('password', { email: e.value.trim(), password: p.value }); await start(); }, b); };
    m.replaceChildren(f);
  }
  $('#out').onclick = () => run(async () => {
    if (dirty && !confirm('Log out without saving your changes?')) return;
    const unused = fresh; fresh = []; if (unused.length) await tidy(unused, null);
    dirty = false; try { await call('/auth/v1/logout?scope=local', 'POST'); } catch (e) {} keep(null); settings = null; turn++; login();
  });
  addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

  let role = ''; try { role = JSON.parse(atob(cfg.key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch (e) {}
  if (/^sb_secret_/.test(cfg.key || '') || role === 'service_role') m.append(el('div', { className: 'box login' }, el('h1', {}, 'Wrong key'), el('p', {}, 'config.js contains a SECRET key. Replace it with the publishable key, and rotate the secret key in Supabase if this file was ever uploaded.')));
  else if (!base || !cfg.key) m.append(el('div', { className: 'box login' }, el('h1', {}, 'Almost ready'), el('p', {}, 'The admin page needs your Supabase project. Follow setup/README.md, then paste the two values into config.js and reload.')));
  else if (ses) start().catch(e => { login(); note(e.message, true); });
  else login();
})();
