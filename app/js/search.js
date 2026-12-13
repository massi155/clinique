/* Accueil : recherche instantanée, autocomplétion, filtres, tri, cartes médecins avec disponibilités. */
(async () => {
  const me = await currentUser();
  mountHeader({ me, active: 'index.html' }); mountFooter();
  qsa('[data-i]').forEach((e) => (e.innerHTML = ic(e.dataset.i)));

  /* Bouton « visio gratuite » : adapté au rôle connecté (la visio à la demande est réservée aux patients). */
  const vc = $('visioCta');
  if (vc && me) {
    if (me.profile.role === 'patient') vc.href = 'patient.html';
    else {
      vc.href = 'pro.html#visio'; vc.textContent = 'Voir les demandes de visio';
      vc.parentElement.querySelector('.grow').insertAdjacentHTML('beforeend', `<p class="small" style="margin-top:6px;color:var(--amber)">Vous êtes connecté en ${esc((ROLE[me.profile.role] || '').toLowerCase())}. Pour demander une visio, utilisez un compte patient (par exemple dans une fenêtre de navigation privée).</p>`);
    }
  }

  const url = new URLSearchParams(location.search);
  const st = { q: url.get('q') || '', city: url.get('ville') || '', spe: url.get('spe') || '', f: new Set(), sort: 'score', lat: null, lng: null };
  $('q').value = st.q; $('city').value = st.city;
  const isPatient = me && me.profile.role === 'patient' && me.profile.status === 'active';
  let favs = new Set();
  if (isPatient) { const { data } = await sb.from('favorites').select('doctor_id'); favs = new Set((data || []).map((x) => x.doctor_id)); }

  /* Spécialités et villes (référentiels publics) */
  const [{ data: spes }, { data: docs0 }] = await Promise.all([
    sb.from('specialties').select('name').order('name'),
    sb.from('doctors').select('city,postal_code').eq('published', true),
  ]);
  const SPE = (spes || []).map((s) => s.name);
  $('fSpe').insertAdjacentHTML('beforeend', SPE.map((s) => `<option${s === st.spe ? ' selected' : ''}>${esc(s)}</option>`).join(''));
  const cities = [...new Set((docs0 || []).flatMap((d) => [d.city, d.postal_code]).filter(Boolean))];
  $('cities').innerHTML = cities.map((c) => `<option value="${esc(c)}">`).join('');
  const SYMPTOMS = { 'fièvre': 'Médecin généraliste', 'toux': 'Médecin généraliste', 'grippe': 'Médecin généraliste', 'certificat': 'Médecin généraliste', 'enfant': 'Pédiatre', 'bébé': 'Pédiatre', 'vaccin': 'Pédiatre', 'acné': 'Dermatologue', 'peau': 'Dermatologue', 'grain de beauté': 'Dermatologue', 'eczéma': 'Dermatologue', 'cœur': 'Cardiologue', 'tension': 'Cardiologue', 'palpitations': 'Cardiologue', 'grossesse': 'Gynécologue', 'contraception': 'Gynécologue', 'yeux': 'Ophtalmologue', 'vue': 'Ophtalmologue', 'anxiété': 'Psychiatre', 'dos': 'Kinésithérapeute', 'dent': 'Dentiste' };

  /* ---------- Recherche ---------- */
  let seq = 0, rows = [];
  async function run() {
    const my = ++seq;
    $('results').setAttribute('aria-busy', 'true');
    $('results').innerHTML = Array.from({ length: 3 }, () => `<div class="card doc-card"><div class="info"><div class="row"><div class="sk" style="width:52px;height:52px;border-radius:14px"></div><div class="grow stack" style="gap:8px"><div class="sk title"></div><div class="sk line" style="width:40%"></div></div></div><div class="sk line"></div><div class="sk line" style="width:70%"></div></div><div class="avail"><div class="sk block"></div></div></div>`).join('');
    const days = st.f.has('d3') ? 3 : st.f.has('d7') ? 7 : null;
    const { data, error } = await sb.rpc('search_doctors', { p_q: st.q || null, p_specialty: st.spe || null, p_city: st.lat ? null : st.city || null, p_visio: st.f.has('visio') ? true : null, p_lat: st.lat, p_lng: st.lng, p_within_days: days });
    if (my !== seq) return;
    $('results').setAttribute('aria-busy', 'false');
    if (error) { $('results').innerHTML = `<div class="alert bad">${ic('alert')}<span>${esc(errMsg(error))}</span></div>`; return; }
    rows = (data || []).filter((d) => !st.f.has('s1') || d.sector === 'Conventionné CNAS');
    paint();
    const qp = new URLSearchParams(); if (st.q) qp.set('q', st.q); if (st.city) qp.set('ville', st.city); if (st.spe) qp.set('spe', st.spe);
    history.replaceState(null, '', qp.toString() ? '?' + qp : location.pathname);
  }
  function paint() {
    const sorters = { score: null, next: (a, b) => (a.next_slot ? +new Date(a.next_slot) : 9e15) - (b.next_slot ? +new Date(b.next_slot) : 9e15), dist: (a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9), price: (a, b) => (a.price_cabinet ?? 1e9) - (b.price_cabinet ?? 1e9) };
    const list = sorters[st.sort] ? [...rows].sort(sorters[st.sort]) : rows;
    const any = st.q || st.city || st.spe || st.f.size || st.lat;
    $('reset').hidden = !any;
    $('rTitle').textContent = st.spe ? st.spe + (st.spe.endsWith('e') ? 's' : '') : st.q ? 'Résultats pour « ' + st.q + ' »' : 'Nos médecins';
    $('rSub').textContent = list.length + ' médecin' + (list.length > 1 ? 's' : '') + (st.lat ? ' autour de vous' : st.city ? ' à ' + st.city : '') + ' · données de démonstration';
    if (!list.length) {
      const sugg = SYMPTOMS[norm(st.q)] ? ` <button class="btn sm soft" data-spe="${esc(SYMPTOMS[norm(st.q)])}">Voir les ${esc(SYMPTOMS[norm(st.q)])}s</button>` : '';
      $('results').innerHTML = `<div class="card">${emptyState('search', 'Aucun médecin ne correspond', 'Essayez une autre spécialité, une autre ville, ou retirez des filtres.', `<div class="row">${sugg}<button class="btn sm sec" id="reset2">Effacer la recherche</button></div>`)}</div>`;
      $('reset2').onclick = reset; const s = qs('[data-spe]'); if (s) s.onclick = () => { st.q = ''; $('q').value = ''; st.spe = s.dataset.spe; $('fSpe').value = st.spe; run(); };
      return;
    }
    $('results').innerHTML = list.map(card).join('');
    list.forEach((d) => {
      const el = qs(`[data-doc="${d.id}"] .avail`);
      if (!d.next_slot) { el.innerHTML = `<div class="next-av">${ic('cal')}<span>Aucune disponibilité en ligne pour le moment.</span></div>`; return; }
      const days = Math.round((new Date(d.next_slot) - Date.now()) / 864e5);
      if (days > 5) { el.innerHTML = `<div class="next-av">${ic('clock')}<span class="grow">Prochain RDV le <b>${esc(fmtFull(d.next_slot))}</b></span><a class="btn sm" href="medecin.html?id=${d.id}&slot=${encodeURIComponent(d.next_slot)}">Réserver</a></div>`; return; }
      slotPicker(el, { doctorId: d.id, cols: 4, max: 4, onPick: (s) => (location.href = `medecin.html?id=${d.id}&slot=${encodeURIComponent(s)}`) });
    });
    qsa('.fav').forEach((b) => (b.onclick = () => toggleFav(b)));
  }
  const card = (d) => `<article class="card doc-card hover" data-doc="${d.id}">
    <div class="info">
      <div class="who">${docAvatar(d)}<div class="grow"><h3><a href="medecin.html?id=${d.id}">${esc(d.name)}</a></h3><p class="muted small">${esc(d.specialty)}</p></div>
        ${isPatient ? `<button class="fav" data-id="${d.id}" aria-pressed="${favs.has(d.id)}" aria-label="${favs.has(d.id) ? 'Retirer des' : 'Ajouter aux'} favoris">${ic('heart')}</button>` : ''}</div>
      <div class="meta">
        <span>${ic('pin', 'sm')}<span>${esc([d.address, [d.postal_code, d.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Clinique Lumen')}${d.distance_km != null ? ` · <b>${d.distance_km} km</b>` : ''}</span></span>
        <span>${ic('euro', 'sm')}<span>Consultation ${euro(d.price_cabinet)}${d.visio ? ' · visio gratuite' : ''} · ${esc(d.sector || '')}</span></span>
        ${d.languages && d.languages.length ? `<span>${ic('lang', 'sm')}<span>${esc(d.languages.join(', '))}</span></span>` : ''}
      </div>
      <div class="row">${d.visio ? `<span class="badge violet">${ic('video', 'sm')}Visio</span>` : ''}${d.slots_7d ? `<span class="badge green">${d.slots_7d} créneaux cette semaine</span>` : ''}</div>
      <div class="row" style="margin-top:auto"><a class="btn sec sm" href="medecin.html?id=${d.id}">Voir le profil</a></div>
    </div>
    <div class="avail"><div class="sk block"></div></div>
  </article>`;
  async function toggleFav(b) {
    const id = b.dataset.id, on = favs.has(id);
    const { error } = on ? await sb.from('favorites').delete().eq('doctor_id', id).eq('patient_id', me.user.id) : await sb.from('favorites').insert({ doctor_id: id });
    if (error) return toast(errMsg(error), true);
    on ? favs.delete(id) : favs.add(id); b.setAttribute('aria-pressed', String(!on)); toast(on ? 'Retiré de vos favoris' : 'Ajouté à vos favoris');
  }
  function reset() { st.q = st.city = st.spe = ''; st.f.clear(); st.lat = st.lng = null; $('q').value = $('city').value = ''; $('fSpe').value = ''; qsa('.chip').forEach((c) => c.setAttribute('aria-pressed', 'false')); run(); }

  /* ---------- Autocomplétion ---------- */
  let acIdx = -1, acItems = [];
  const hl = (t, q) => { const i = norm(t).indexOf(norm(q)); return i < 0 || !q ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length)); };
  const showAc = debounce(async () => {
    const q = $('q').value.trim();
    if (q.length < 1) { hideAc(); return; }
    const spe = SPE.filter((s) => norm(s).includes(norm(q))).slice(0, 4).map((s) => ({ t: 'spe', label: s }));
    const sym = Object.keys(SYMPTOMS).filter((k) => norm(k).startsWith(norm(q))).slice(0, 3).map((k) => ({ t: 'sym', label: k, spe: SYMPTOMS[k] }));
    const { data } = await sb.rpc('search_doctors', { p_q: q }); const docs = (data || []).filter((d) => norm(d.name).includes(norm(q))).slice(0, 4).map((d) => ({ t: 'doc', label: d.name, sub: d.specialty, id: d.id, d }));
    acItems = [...spe, ...sym, ...docs]; acIdx = -1;
    if (!acItems.length) { hideAc(); return; }
    const grp = (t, title) => { const its = acItems.map((x, i) => [x, i]).filter(([x]) => x.t === t); return its.length ? `<div class="grp">${title}</div>` + its.map(([x, i]) => `<div role="option" id="ac${i}" data-i="${i}" aria-selected="false">${x.t === 'doc' ? docAvatar(x.d, '') : ic(x.t === 'spe' ? 'steth' : 'info')}<span>${hl(x.label, q)}${x.sub ? `<br><span class="xs muted">${esc(x.sub)}</span>` : x.spe ? `<br><span class="xs muted">→ ${esc(x.spe)}</span>` : ''}</span></div>`).join('') : ''; };
    $('acList').innerHTML = grp('spe', 'Spécialités') + grp('sym', 'Motifs fréquents') + grp('doc', 'Médecins');
    $('acList').hidden = false; $('q').setAttribute('aria-expanded', 'true');
    qsa('[role=option]', $('acList')).forEach((o) => o.addEventListener('mousedown', (e) => { e.preventDefault(); pick(+o.dataset.i); }));
  }, 150);
  function hideAc() { $('acList').hidden = true; $('q').setAttribute('aria-expanded', 'false'); $('q').removeAttribute('aria-activedescendant'); }
  function pick(i) {
    const x = acItems[i]; hideAc(); if (!x) return;
    if (x.t === 'doc') { location.href = 'medecin.html?id=' + x.id; return; }
    st.spe = x.t === 'spe' ? x.label : x.spe; st.q = ''; $('q').value = ''; $('fSpe').value = st.spe; run();
  }
  $('q').addEventListener('input', showAc);
  $('q').addEventListener('blur', () => setTimeout(hideAc, 100));
  $('q').addEventListener('keydown', (e) => {
    if ($('acList').hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
      qsa('[role=option]', $('acList')).forEach((o) => o.setAttribute('aria-selected', String(+o.dataset.i === acIdx)));
      $('q').setAttribute('aria-activedescendant', 'ac' + acIdx);
    } else if (e.key === 'Enter' && acIdx >= 0) { e.preventDefault(); pick(acIdx); } else if (e.key === 'Escape') hideAc();
  });
  /* Recherche instantanée pendant la frappe */
  const live = debounce(() => { st.q = $('q').value.trim(); st.city = $('city').value.trim(); if (st.city) st.lat = st.lng = null; run(); }, 350);
  $('q').addEventListener('input', live); $('city').addEventListener('input', live);
  $('sForm').onsubmit = (e) => { e.preventDefault(); hideAc(); st.q = $('q').value.trim(); st.city = $('city').value.trim(); run(); $('rTitle').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('geo').onclick = () => {
    if (!navigator.geolocation) return toast('Localisation indisponible sur cet appareil', true);
    $('geo').textContent = 'Localisation…';
    navigator.geolocation.getCurrentPosition((p) => { st.lat = p.coords.latitude; st.lng = p.coords.longitude; st.city = ''; $('city').value = ''; $('city').placeholder = 'Autour de moi'; $('geo').textContent = 'Autour de moi'; st.sort = 'dist'; $('sort').value = 'dist'; run(); },
      () => { $('geo').textContent = 'Autour de moi'; toast('Autorisez la localisation dans votre navigateur, ou saisissez une ville', true); }, { timeout: 8000 });
  };
  $('fSpe').onchange = () => { st.spe = $('fSpe').value; run(); };
  $('sort').onchange = () => { st.sort = $('sort').value; paint(); };
  qsa('.chip[data-f]').forEach((c) => (c.onclick = () => {
    const f = c.dataset.f, on = c.getAttribute('aria-pressed') !== 'true';
    if (on && (f === 'd3' || f === 'd7')) { st.f.delete('d3'); st.f.delete('d7'); qsa('.chip[data-f^=d]').forEach((x) => x.setAttribute('aria-pressed', 'false')); }
    on ? st.f.add(f) : st.f.delete(f); c.setAttribute('aria-pressed', String(on)); run();
  }));
  $('reset').onclick = reset;
  run();
})();
