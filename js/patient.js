{
  let S = load();
  const ui = { sel: null, mode: 'cabinet', booked: null, spe: 'Toutes', q: '', type: 'all', open: {} };
  const days = nextDays(5);
  const $ = (id) => document.getElementById(id);

  function toast(t) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = t;
    document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
  }

  $('range').textContent = 'Du ' + fmtDay(dayKey(days[0])) + ' au ' + fmtDay(dayKey(days[4])) + ' · créneaux issus du planning de chaque médecin';

  function renderFilters() {
    const spes = ['Toutes', ...new Set(DOCTORS.map((d) => d.spe))];
    $('filters').innerHTML = spes.map((s) => `<button type="button" data-spe="${esc(s)}" class="${s === ui.spe ? 'on' : ''}">${esc(s)}</button>`).join('');
  }

  function renderDocs() {
    const q = ui.q.trim().toLowerCase();
    const list = DOCTORS.filter((d) => (ui.spe === 'Toutes' || d.spe === ui.spe)
      && (!q || (d.name + ' ' + d.spe).toLowerCase().includes(q))
      && (ui.type !== 'visio' || d.visio));
    if (!list.length) { $('docs').innerHTML = '<div class="card">Aucun médecin ne correspond à votre recherche.</div>'; return; }
    $('docs').innerHTML = list.map((d) => {
      let next = null;
      const cols = days.map((day) => {
        const free = freeSlots(S, d, day); const k = dayKey(day);
        if (!next && free.length) next = fmtDay(k) + ' à ' + free[0].t;
        const openKey = d.id + k; const shown = ui.open[openKey] ? free : free.slice(0, 4);
        const btns = shown.map((s) => {
          const on = ui.sel && ui.sel.doc === d.id && ui.sel.day === k && ui.sel.time === s.t;
          return `<button type="button" class="slot ${on ? 'on' : ''}" data-doc="${d.id}" data-day="${k}" data-time="${s.t}">${s.t}</button>`;
        }).join('');
        const more = free.length > 4 && !ui.open[openKey] ? `<button type="button" class="more" data-open="${openKey}">+${free.length - 4} créneaux</button>` : '';
        return `<div class="d"><div class="dh">${DAYS[day.getDay()]}<br><span>${day.getDate()} ${MONTHS[day.getMonth()]}</span></div>${btns || '<div class="none">—</div>'}${more}</div>`;
      }).join('');
      return `<article class="card doc">
        <div class="who"><div class="avatar" style="background:${d.bg};color:${d.fg}">${d.ini}</div>
          <div><div class="name">${d.name}</div><div class="spe">${d.spe}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="chip">Cabinet · ${d.room}</span>${d.visio ? '<span class="chip v">Visio</span>' : ''}</div>
          <div class="next">Prochaine dispo : <strong style="color:#0f1b2d">${next || 'aucune cette semaine'}</strong></div></div></div>
        <div class="week">${cols}</div></article>`;
    }).join('');
  }

  function renderBooking() {
    const b = $('booking');
    if (ui.booked) {
      const a = ui.booked; const d = docById(a.doc);
      b.innerHTML = `<h2>Votre rendez-vous</h2><div class="ok"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7 12.5l3 3 7-7"/></svg>Rendez-vous confirmé</div>
        <div>${d.name} · ${fmtDay(a.day)} à ${a.time} · ${a.mode === 'visio' ? 'En visio' : 'Au cabinet'}</div>
        <div style="font-size:13px;color:#4a5872">L'agent IA a bloqué le créneau dans le planning du médecin et programmé un rappel SMS la veille. Il apparaît déjà dans le <a href="dashboard.html">dashboard de la clinique</a>.</div>
        <button class="btn ghost" type="button" id="again">Prendre un autre rendez-vous</button>`;
      return;
    }
    if (!ui.sel) { b.innerHTML = '<h2>Votre rendez-vous</h2><p style="margin:0;color:#4a5872">Choisissez un créneau dans le planning d\'un médecin pour le réserver.</p>'; return; }
    const d = docById(ui.sel.doc);
    b.innerHTML = `<h2>Votre rendez-vous</h2>
      <div class="box"><strong>${d.name}</strong><span style="font-size:14px;color:#4a5872">${d.spe}${d.visio ? ' · cabinet ou visio' : ' · cabinet uniquement'}</span><span style="font-weight:700;color:#1550c9">${fmtDay(ui.sel.day)} à ${ui.sel.time}</span></div>
      <div style="font-size:13px;font-weight:700;color:#4a5872">Mode de consultation</div>
      <div class="seg"><button type="button" data-mode="cabinet" class="${ui.mode === 'cabinet' ? 'on' : ''}">Au cabinet</button><button type="button" data-mode="visio" class="${ui.mode === 'visio' ? 'on' : ''}" ${d.visio ? '' : 'disabled title="Ce médecin ne consulte pas en visio"'}>En visio</button></div>
      <label class="field">Motif<input id="motif" type="text" value="Consultation de suivi"></label>
      <button class="btn primary" type="button" id="confirm">Confirmer le rendez-vous</button>`;
  }

  function renderAppts() {
    const mine = S.appointments.filter((a) => a.status !== 'cancelled' && a.patient === PATIENT.name).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
    if (!mine.length) { $('appts').innerHTML = '<p style="margin:0;color:#4a5872;font-size:15px">Aucun rendez-vous à venir.</p>'; return; }
    $('appts').innerHTML = mine.map((a) => {
      const d = docById(a.doc); const dt = new Date(a.day + 'T12:00');
      return `<div class="appt"><div class="cal">${dt.getDate()}<small>${MONTHS[dt.getMonth()].toUpperCase()}</small></div>
        <div class="info"><strong>${d.name}</strong><br>${a.time} · ${a.mode === 'visio' ? 'Visio' : 'Cabinet, ' + d.room}</div>
        ${a.mode === 'visio' ? `<a class="btn teal" style="min-height:40px;padding:0 12px;font-size:14px" href="visio.html?rdv=${a.id}">Rejoindre</a>` : ''}
        <button class="x" type="button" data-cancel="${a.id}">Annuler</button></div>`;
    }).join('');
  }

  function renderMsgs() {
    $('msgs').innerHTML = S.messages.map((m) => `<div class="bub ${m.from}">${esc(m.text)}${m.file ? `<br><span class="file">${esc(m.file)}</span>` : ''}<time>${m.t}</time></div>`).join('') + (ui.typing ? '<div class="typing">Dr Benali est en train d\'écrire…</div>' : '');
    $('msgs').scrollTop = 1e6;
  }

  function renderOnline() {
    const busy = new Set(S.queue.filter((q) => q.status === 'incall' || q.status === 'assigned').map((q) => q.doc));
    const on = DOCTORS.filter((d) => d.visio && !busy.has(d.id));
    const waiting = S.queue.filter((q) => q.status === 'waiting').length;
    $('online').innerHTML = on.slice(0, 4).map((d) => `<div style="background:${d.bg};color:${d.fg}">${d.ini}</div>`).join('');
    $('wait').innerHTML = `${on.length} médecin${on.length > 1 ? 's' : ''} disponible${on.length > 1 ? 's' : ''}<br>Attente estimée : ${Math.max(2, waiting * 2)} min`;
  }

  function all() { S = load(); renderFilters(); renderDocs(); renderBooking(); renderAppts(); renderMsgs(); renderOnline(); }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.spe) { ui.spe = t.dataset.spe; renderFilters(); renderDocs(); }
    else if (t.dataset.open) { ui.open[t.dataset.open] = true; renderDocs(); }
    else if (t.dataset.time) {
      ui.sel = { doc: t.dataset.doc, day: t.dataset.day, time: t.dataset.time }; ui.booked = null;
      ui.mode = ui.type === 'visio' && docById(t.dataset.doc).visio ? 'visio' : 'cabinet';
      renderDocs(); renderBooking();
      if (innerWidth < 900) $('booking').scrollIntoView({ behavior: 'smooth' });
    }
    else if (t.dataset.mode) { ui.mode = t.dataset.mode; renderBooking(); }
    else if (t.id === 'confirm') {
      S = load();
      const d = docById(ui.sel.doc);
      const a = { id: 'r' + Date.now().toString(36), doc: d.id, day: ui.sel.day, time: ui.sel.time, mode: ui.mode, motif: $('motif').value || 'Consultation', patient: PATIENT.name, status: 'confirmed', created: Date.now() };
      S.appointments.push(a);
      addLog(S, 'Planification', `Nouveau RDV : ${PATIENT.name} avec ${d.short}, ${fmtDay(a.day)} ${a.time} (${a.mode}).`);
      addLog(S, 'Rappels', `Rappel SMS programmé la veille du RDV de ${PATIENT.name}.`);
      save(S); ui.booked = a; ui.sel = null; all(); toast('Rendez-vous confirmé');
    }
    else if (t.id === 'again') { ui.booked = null; renderBooking(); $('medecins').scrollIntoView({ behavior: 'smooth' }); }
    else if (t.dataset.cancel) {
      S = load(); const a = S.appointments.find((x) => x.id === t.dataset.cancel); if (!a) return;
      a.status = 'cancelled';
      addLog(S, 'Planification', `Annulation : ${docById(a.doc).short} ${fmtDay(a.day)} ${a.time}. Créneau proposé à la liste d'attente.`);
      save(S); all(); toast('Rendez-vous annulé');
    }
    else if (t.id === 'reset') reset();
  });

  $('search').addEventListener('submit', (e) => { e.preventDefault(); ui.q = $('q').value; ui.type = $('mode').value; ui.spe = 'Toutes'; renderFilters(); renderDocs(); $('medecins').scrollIntoView({ behavior: 'smooth' }); });
  $('q').addEventListener('input', () => { ui.q = $('q').value; renderDocs(); });

  $('ondemand').addEventListener('submit', (e) => {
    e.preventDefault();
    S = load();
    const reason = $('reason').value.trim() || 'Consultation rapide';
    const q = { id: 'q' + Date.now().toString(36), name: PATIENT.name, reason, since: Date.now(), status: 'waiting', me: true };
    S.queue.push(q);
    addLog(S, 'Accueil', `Demande de visio de ${PATIENT.name} : « ${reason} ».`);
    save(S);
    location.href = 'visio.html?q=' + q.id;
  });

  $('send').addEventListener('submit', (e) => {
    e.preventDefault(); const v = $('msg').value.trim(); if (!v) return;
    S = load(); S.messages.push({ from: 'me', doc: 'sb', text: v, t: nowTime() }); save(S); $('msg').value = '';
    ui.typing = true; renderMsgs();
    setTimeout(() => {
      S = load(); ui.typing = false;
      const r = /rdv|rendez|dispo/i.test(v) ? "Vous pouvez réserver directement un créneau dans mon planning, l'assistant s'occupe du reste."
        : /ordonnance|renouvel/i.test(v) ? "Je vous prépare l'ordonnance, elle sera dans vos documents dans la journée."
        : "Bien reçu, je regarde cela entre deux consultations et je vous réponds.";
      S.messages.push({ from: 'doc', doc: 'sb', text: r, t: nowTime() }); save(S); renderMsgs();
    }, 2200);
  });

  window.addEventListener('storage', all);
  setInterval(renderOnline, 5000);
  all();
}
