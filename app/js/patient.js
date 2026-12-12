(async () => {
  const { user, profile } = await requireRole(['patient']);
  const ui = { sel: null, mode: 'cabinet', spe: 'Toutes', open: {}, chatDoc: null, booking: false };
  let doctors = [], slots = [], appts = [], notifs = [], waitlist = [], req = null, msgs = [];

  $('uname').textContent = profile.full_name; $('ini').textContent = initials(profile.full_name);
  $('hello').textContent = 'Bonjour ' + profile.full_name.split(' ')[0] + ', de quoi avez-vous besoin ?';
  $('logout').onclick = logout;

  /* ---------- Chargements ---------- */
  async function loadDoctors() {
    const { data } = await sb.from('doctors').select('*').order('name'); doctors = data || [];
    if (!ui.chatDoc && doctors[0]) ui.chatDoc = doctors[0].id;
    $('mdoc').innerHTML = doctors.map((d) => `<option value="${d.id}" ${d.id === ui.chatDoc ? 'selected' : ''}>${esc(d.name)} · ${esc(d.specialty)}</option>`).join('');
  }
  async function loadSlots() {
    const { data, error } = await sb.rpc('available_slots', { p_from: todayParis(), p_days: 8 });
    if (error) { $('docs').innerHTML = '<p class="err">Impossible de charger les plannings.</p>'; return; }
    slots = data || [];
  }
  async function loadAppts() {
    const { data } = await sb.from('appointments').select('*').eq('patient_id', user.id).eq('status', 'confirmed').gte('ends_at', new Date(Date.now() - 3600e3).toISOString()).order('starts_at');
    appts = data || [];
  }
  async function loadNotifs() { const { data } = await sb.from('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20); notifs = data || []; }
  async function loadWait() { const { data } = await sb.from('waitlist').select('doctor_id').eq('patient_id', user.id); waitlist = (data || []).map((w) => w.doctor_id); }
  async function loadReq() {
    const { data } = await sb.from('visio_requests').select('*').eq('patient_id', user.id).in('status', ['waiting', 'assigned', 'incall']).order('created_at', { ascending: false }).limit(1);
    req = data && data[0] || null;
  }
  async function loadMsgs() {
    if (!ui.chatDoc) return;
    const { data } = await sb.from('messages').select('*').eq('patient_id', user.id).eq('doctor_id', ui.chatDoc).order('created_at').limit(200); msgs = data || [];
  }

  /* ---------- Affichage ---------- */
  const docName = (id) => (doctors.find((d) => d.id === id) || {}).name || 'Médecin';
  function days() { // 5 prochains jours ouvrés (lun-sam)
    const out = []; let d = todayParis();
    while (out.length < 5) { const wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (wd !== 0) out.push(d); d = addDays(d, 1); }
    return out;
  }
  function renderFilters() {
    const spes = ['Toutes', ...new Set(doctors.map((d) => d.specialty))];
    $('filters').innerHTML = spes.map((s) => `<button type="button" data-spe="${esc(s)}" class="${s === ui.spe ? 'on' : ''}">${esc(s)}</button>`).join('');
  }
  function renderDocs() {
    const ds = days(); const list = doctors.filter((d) => ui.spe === 'Toutes' || d.specialty === ui.spe);
    if (!list.length) { $('docs').innerHTML = '<div class="card">Aucun médecin.</div>'; return; }
    $('docs').innerHTML = list.map((d) => {
      const mine = slots.filter((s) => s.doctor_id === d.id);
      const next = mine[0];
      const cols = ds.map((day) => {
        const free = mine.filter((s) => parisDate(s.starts_at) === day); const k = d.id + day;
        const shown = ui.open[k] ? free : free.slice(0, 4);
        const btns = shown.map((s) => `<button type="button" class="slot ${ui.sel && ui.sel.doctor === d.id && ui.sel.start === s.starts_at ? 'on' : ''}" data-doc="${d.id}" data-start="${s.starts_at}">${fmtTime(s.starts_at)}</button>`).join('');
        const more = free.length > 4 && !ui.open[k] ? `<button type="button" class="more" data-open="${k}">+${free.length - 4} créneaux</button>` : '';
        return `<div class="d"><div class="dh">${esc(fmt(day + 'T12:00:00Z', { weekday: 'short' }))}<br><span>${esc(fmt(day + 'T12:00:00Z', { day: 'numeric', month: 'short' }))}</span></div>${btns || '<div class="none">—</div>'}${more}</div>`;
      }).join('');
      const onWl = waitlist.includes(d.id);
      return `<article class="card doc">
        <div class="who"><div class="avatar" style="background:${esc(d.bg)};color:${esc(d.fg)}">${esc(initials(d.name))}</div>
          <div><div class="name">${esc(d.name)}</div><div class="spe">${esc(d.specialty)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="chip">Cabinet${d.room ? ' · ' + esc(d.room) : ''}</span>${d.visio ? '<span class="chip v">Visio</span>' : ''}</div>
          <div class="next">Prochaine dispo : <strong style="color:#0f1b2d">${next ? esc(fmtFull(next.starts_at)) : 'aucune cette semaine'}</strong></div>
          <button type="button" class="wl" data-wl="${d.id}">${onWl ? '✓ Vous serez prévenu(e) si un créneau se libère' : 'Me prévenir si un créneau se libère'}</button></div></div>
        <div class="week">${cols}</div></article>`;
    }).join('');
  }
  function renderBooking() {
    const b = $('booking');
    if (!ui.sel) { b.innerHTML = '<h2>Votre rendez-vous</h2><p style="margin:0;color:#4a5872">Choisissez un créneau dans le planning d\'un médecin pour le réserver.</p>'; return; }
    const d = doctors.find((x) => x.id === ui.sel.doctor);
    b.innerHTML = `<h2>Votre rendez-vous</h2>
      <div class="box"><strong>${esc(d.name)}</strong><span style="font-size:14px;color:#4a5872">${esc(d.specialty)}${d.visio ? ' · cabinet ou visio' : ' · cabinet uniquement'}</span><span style="font-weight:700;color:#1550c9">${esc(fmtFull(ui.sel.start))}</span></div>
      <div style="font-size:13px;font-weight:700;color:#4a5872">Mode de consultation</div>
      <div class="seg"><button type="button" data-mode="cabinet" class="${ui.mode === 'cabinet' ? 'on' : ''}">Au cabinet</button><button type="button" data-mode="visio" class="${ui.mode === 'visio' ? 'on' : ''}" ${d.visio ? '' : 'disabled'}>En visio</button></div>
      <label class="field">Motif<input id="motif" type="text" maxlength="200" placeholder="Ex. renouvellement d'ordonnance"></label>
      <button class="btn primary" type="button" id="confirm" ${ui.booking ? 'disabled' : ''}>${ui.booking ? 'Réservation…' : 'Confirmer le rendez-vous'}</button>`;
  }
  function renderAppts() {
    if (!appts.length) { $('appts').innerHTML = '<p style="margin:0;color:#4a5872;font-size:15px">Aucun rendez-vous à venir.</p>'; $('appts').classList.remove('loading'); return; }
    $('appts').classList.remove('loading');
    $('appts').innerHTML = appts.map((a) => {
      const d = doctors.find((x) => x.id === a.doctor_id) || {};
      return `<div class="appt"><div class="cal">${esc(fmt(a.starts_at, { day: 'numeric' }))}<small>${esc(fmt(a.starts_at, { month: 'short' }).toUpperCase())}</small></div>
        <div class="info"><strong>${esc(d.name)}</strong><br>${esc(fmtTime(a.starts_at))} · ${a.mode === 'visio' ? 'Visio' : 'Cabinet' + (d.room ? ', ' + esc(d.room) : '')}<br><span style="color:#4a5872">${esc(a.motif)}</span></div>
        ${a.mode === 'visio' ? `<a class="btn teal" style="min-height:40px;padding:0 12px;font-size:14px" href="visio.html?appt=${a.id}">Rejoindre</a>` : ''}
        <button class="x" type="button" data-cancel="${a.id}">Annuler</button></div>`;
    }).join('');
  }
  function renderNotifs() {
    const n = notifs.filter((x) => !x.read).length; $('nbN').textContent = n ? '(' + n + ')' : '';
    $('nlist').innerHTML = notifs.length ? notifs.map((x) => `<div class="notif ${x.read ? '' : 'unread'}"><div>${esc(x.body)}<time>${esc(fmtShort(x.created_at))} · ${esc(fmtTime(x.created_at))}</time></div></div>`).join('') : '<p style="margin:0;color:#4a5872">Aucune notification.</p>';
  }
  function renderReq() {
    const c = $('odContent'); c.classList.remove('loading');
    if (!req) {
      c.innerHTML = `<form id="odForm" class="reqstate"><div class="big">Un médecin en vidéo, maintenant.</div>
        <label class="sr" for="reason">Motif</label><textarea id="reason" required maxlength="300" placeholder="Décrivez votre motif en une phrase (ex. fièvre de mon enfant depuis hier)"></textarea>
        <button class="go" type="submit">Lancer une visio maintenant</button>
        <small>L'agent Accueil évalue l'urgence, l'agent Visio choisit le médecin libre le plus adapté, l'équipe valide.</small></form>`;
      return;
    }
    const st = req.status === 'waiting' ? 'En file d\'attente · ' + (req.priority ? 'priorité ' + req.priority.toLowerCase() : 'analyse en cours') : req.status === 'assigned' ? docName(req.doctor_id) + ' va vous rejoindre' : 'Visio en cours avec ' + docName(req.doctor_id);
    c.innerHTML = `<div class="reqstate"><div class="big">${esc(st)}</div>
      <div style="color:#e3fbf7;font-size:15px">Motif : ${esc(req.reason)} · demandé il y a ${esc(ago(req.created_at))}</div>
      ${req.triage_note ? `<div style="color:#e3fbf7;font-size:14px">${esc(req.triage_note)}</div>` : ''}
      <a class="go" href="visio.html?req=${req.id}">Entrer dans la salle d'attente</a>
      <button type="button" class="wl" style="color:#fff" id="cancelReq">Annuler ma demande</button></div>`;
  }
  function renderMsgs() {
    $('msgs').innerHTML = msgs.length ? msgs.map((m) => `<div class="bub ${m.sender_id === user.id ? 'me' : 'doc'}">${esc(m.body)}<time>${esc(fmtShort(m.created_at))} · ${esc(fmtTime(m.created_at))}</time></div>`).join('') : '<p class="hint" style="margin:0">Aucun message avec ce médecin pour l\'instant.</p>';
    $('msgs').scrollTop = 1e6;
  }

  /* ---------- Actions ---------- */
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.spe) { ui.spe = t.dataset.spe; renderFilters(); renderDocs(); }
    else if (t.dataset.open) { ui.open[t.dataset.open] = true; renderDocs(); }
    else if (t.dataset.start) {
      ui.sel = { doctor: t.dataset.doc, start: t.dataset.start }; ui.mode = 'cabinet'; renderDocs(); renderBooking();
      if (innerWidth < 900) $('booking').scrollIntoView({ behavior: 'smooth' });
    }
    else if (t.dataset.mode) { ui.mode = t.dataset.mode; renderBooking(); }
    else if (t.id === 'confirm') {
      ui.booking = true; renderBooking();
      const { error } = await sb.rpc('book_appointment', { p_doctor: ui.sel.doctor, p_start: ui.sel.start, p_mode: ui.mode, p_motif: $('motif').value });
      ui.booking = false;
      if (error) { toast(errMsg(error), true); renderBooking(); await loadSlots(); renderDocs(); return; }
      toast('Rendez-vous confirmé'); ui.sel = null;
      await Promise.all([loadSlots(), loadAppts(), loadNotifs(), loadWait()]); renderDocs(); renderBooking(); renderAppts(); renderNotifs();
    }
    else if (t.dataset.cancel) {
      t.disabled = true;
      const { error } = await sb.rpc('cancel_appointment', { p_id: t.dataset.cancel });
      if (error) { toast(errMsg(error), true); t.disabled = false; return; }
      toast('Rendez-vous annulé'); await Promise.all([loadSlots(), loadAppts()]); renderDocs(); renderAppts();
    }
    else if (t.dataset.wl) {
      const id = t.dataset.wl;
      const q = waitlist.includes(id) ? sb.from('waitlist').delete().eq('patient_id', user.id).eq('doctor_id', id) : sb.from('waitlist').insert({ patient_id: user.id, doctor_id: id });
      const { error } = await q; if (error) { toast(errMsg(error), true); return; }
      await loadWait(); renderDocs();
    }
    else if (t.id === 'cancelReq') {
      await sb.from('visio_requests').update({ status: 'cancelled' }).eq('id', req.id); req = null; renderReq();
    }
    else if (t.id === 'readAll') {
      await sb.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false); await loadNotifs(); renderNotifs();
    }
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'odForm') {
      e.preventDefault(); const reason = $('reason').value.trim(); if (!reason) return;
      e.target.querySelector('button').disabled = true;
      const { data, error } = await sb.from('visio_requests').insert({ patient_id: user.id, reason }).select().single();
      if (error) { toast(errMsg(error), true); e.target.querySelector('button').disabled = false; return; }
      location.href = 'visio.html?req=' + data.id;
    } else if (e.target.id === 'send') {
      e.preventDefault(); const v = $('msg').value.trim(); if (!v || !ui.chatDoc) return;
      $('msg').value = '';
      const { error } = await sb.from('messages').insert({ patient_id: user.id, doctor_id: ui.chatDoc, sender_id: user.id, body: v });
      if (error) { toast(errMsg(error), true); $('msg').value = v; }
    }
  });
  $('mdoc').addEventListener('change', async () => { ui.chatDoc = $('mdoc').value; await loadMsgs(); renderMsgs(); });

  /* ---------- Temps réel ---------- */
  sb.channel('patient-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + user.id }, async (p) => { await loadNotifs(); renderNotifs(); if (p.eventType === 'INSERT') toast(p.new.body); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'visio_requests', filter: 'patient_id=eq.' + user.id }, async () => { await loadReq(); renderReq(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: 'patient_id=eq.' + user.id }, async () => { await Promise.all([loadAppts(), loadSlots()]); renderAppts(); renderDocs(); })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'patient_id=eq.' + user.id }, (p) => { if (p.new.doctor_id === ui.chatDoc && !msgs.some((m) => m.id === p.new.id)) { msgs.push(p.new); renderMsgs(); } else if (p.new.sender_id !== user.id) toast('Nouveau message de ' + docName(p.new.doctor_id)); })
    .subscribe();
  setInterval(async () => { await loadSlots(); renderDocs(); }, 60000);

  await loadDoctors();
  await Promise.all([loadSlots(), loadAppts(), loadNotifs(), loadWait(), loadReq(), loadMsgs()]);
  renderFilters(); renderDocs(); renderBooking(); renderAppts(); renderNotifs(); renderReq(); renderMsgs();
})();
