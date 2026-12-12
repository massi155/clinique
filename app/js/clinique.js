(async () => {
  const { user, profile } = await requireRole(['doctor', 'staff']);
  const WD = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const AG = [
    { id: 'Planification', name: 'Agent Planification', tint: 'rgba(61,123,255,.55)', role: 'Valide chaque réservation contre le planning réel, empêche les doubles réservations et propose les créneaux libérés à la liste d\'attente.' },
    { id: 'Accueil', name: 'Agent Accueil & triage', tint: 'rgba(20,184,159,.6)', role: 'Analyse le motif de chaque demande de visio, fixe la priorité et oriente vers la bonne spécialité.' },
    { id: 'Visio', name: 'Agent Visio à la demande', tint: 'rgba(122,77,255,.6)', role: 'Propose le médecin libre le plus adapté ; affecte seul si personne ne valide sous 3 minutes.' },
    { id: 'Rappels', name: 'Agent Rappels', tint: 'rgba(255,170,60,.55)', role: 'Envoie la confirmation à la réservation et un rappel 24 h avant chaque RDV (notifications ; SMS dans une version réelle).' }
  ];
  const COLORS = { Planification: '#9cbcff', Accueil: '#7ff0d9', Rappels: '#ffd27a', Visio: '#c7b3ff', Système: '#d4def5' };
  let doctors = [], myDoc = null, queue = [], log = [], settings = {}, dayAppts = [], daySlots = [], todayAppts = [], threads = [], msgs = [], hours = [];
  const ui = { day: todayParis(), patient: null, hoursDoc: null };

  $('uname').textContent = profile.full_name;
  $('logout').onclick = logout;

  const parisH = (t) => Number(fmt(t, { hour: 'numeric', hourCycle: 'h23' })) + Number(fmt(t, { minute: 'numeric' })) / 60;
  const docBy = (id) => doctors.find((d) => d.id === id) || {};
  const nextDays = () => { const out = []; let d = todayParis(); while (out.length < 6) { if (new Date(d + 'T12:00:00Z').getUTCDay() !== 0) out.push(d); d = addDays(d, 1); } return out; };
  const range = (day) => [new Date(day + 'T00:00:00Z').getTime() - 864e5, new Date(day + 'T00:00:00Z').getTime() + 2 * 864e5].map((x) => new Date(x).toISOString());

  /* ---------- Chargements ---------- */
  async function loadDoctors() {
    const { data } = await sb.from('doctors').select('*').order('name'); doctors = data || [];
    myDoc = doctors.find((d) => d.user_id === user.id) || null;
    if (!ui.hoursDoc) ui.hoursDoc = myDoc ? myDoc.id : (doctors[0] || {}).id;
    $('urole').textContent = profile.role === 'staff' ? 'Accueil / secrétariat' : myDoc ? myDoc.name + ' · ' + myDoc.specialty : 'Médecin';
  }
  async function loadQueue() { const { data } = await sb.rpc('staff_queue'); queue = data || []; }
  async function loadLog() { const { data } = await sb.from('agent_log').select('*').order('created_at', { ascending: false }).limit(60); log = data || []; }
  async function loadSettings() { const { data } = await sb.from('agent_settings').select('*'); settings = Object.fromEntries((data || []).map((s) => [s.agent, s.enabled])); }
  async function loadDay() {
    const [f, t] = range(ui.day);
    const [a, s] = await Promise.all([sb.rpc('staff_appointments', { p_from: f, p_to: t }), sb.rpc('available_slots', { p_from: ui.day, p_days: 1 })]);
    dayAppts = (a.data || []).filter((x) => parisDate(x.starts_at) === ui.day); daySlots = s.data || [];
    if (ui.day === todayParis()) todayAppts = dayAppts;
  }
  async function loadToday() {
    if (ui.day === todayParis()) return;
    const [f, t] = range(todayParis()); const { data } = await sb.rpc('staff_appointments', { p_from: f, p_to: t });
    todayAppts = (data || []).filter((x) => parisDate(x.starts_at) === todayParis());
  }
  async function loadThreads() { if (!myDoc) return; const { data } = await sb.rpc('doctor_threads'); threads = (data || []).sort((a, b) => new Date(b.last_at) - new Date(a.last_at)); }
  async function loadMsgs() { if (!myDoc || !ui.patient) { msgs = []; return; } const { data } = await sb.from('messages').select('*').eq('doctor_id', myDoc.id).eq('patient_id', ui.patient).order('created_at').limit(200); msgs = data || []; }
  async function loadHours() { if (!ui.hoursDoc) return; const { data } = await sb.from('doctor_hours').select('*').eq('doctor_id', ui.hoursDoc).order('weekday').order('start_time'); hours = data || []; }

  /* ---------- Affichage ---------- */
  function renderHead() {
    const waiting = queue.filter((q) => q.status === 'waiting').length; const live = queue.filter((q) => q.status !== 'waiting').length;
    const freeToday = ui.day === todayParis() ? daySlots.length : null;
    $('today').textContent = fmtDay(new Date()).replace(/^./, (c) => c.toUpperCase()) + ' · ' + fmtTime(new Date());
    $('headline').textContent = `${todayAppts.length} rendez-vous aujourd'hui, ${waiting} patient${waiting > 1 ? 's' : ''} en attente de visio.`;
    const rate = freeToday !== null && (todayAppts.length + freeToday) ? Math.round(todayAppts.length / (todayAppts.length + freeToday) * 100) + ' %' : '—';
    const K = [
      ["RDV aujourd'hui", todayAppts.length, todayAppts.filter((a) => a.mode === 'visio').length + ' en visio'],
      ['Visios en cours', live, live ? 'médecin affecté' : 'aucune'],
      ["File d'attente visio", waiting, waiting ? 'plus ancienne : ' + ago(queue.filter((q) => q.status === 'waiting').slice(-1)[0].created_at) : 'aucune attente'],
      ['Remplissage du jour', rate, freeToday !== null ? freeToday + ' créneaux encore libres' : '']
    ];
    $('kpis').innerHTML = K.map(([l, v, d]) => `<div class="glass kpi"><div class="l">${l}</div><div class="v">${esc(v)}</div><div class="d">${esc(d)}</div></div>`).join('');
  }
  function renderMine() {
    if (!myDoc) { $('mes-visios').hidden = true; $('navMine').hidden = true; return; }
    const reqs = queue.filter((q) => q.doctor_id === myDoc.id && q.status !== 'waiting');
    const vis = todayAppts.filter((a) => a.doctor_id === myDoc.id && a.mode === 'visio' && new Date(a.ends_at) > Date.now());
    const items = [
      ...reqs.map((q) => `<div class="q"><div class="av">${esc(initials(q.patient_name))}</div><div class="tx"><b>${esc(q.patient_name)}<span class="prio ${q.high ? 'hi' : ''}">${esc(q.priority || '')}</span></b><span>Visio à la demande · ${esc(q.reason)} · attend depuis ${esc(ago(q.created_at))}</span></div><a class="qb" href="visio.html?req=${q.id}" style="display:inline-flex;align-items:center">Rejoindre la visio</a></div>`),
      ...vis.map((a) => `<div class="q"><div class="av">${esc(initials(a.patient_name))}</div><div class="tx"><b>${esc(a.patient_name)}</b><span>RDV visio à ${esc(fmtTime(a.starts_at))} · ${esc(a.motif)}</span></div><a class="qb" href="visio.html?appt=${a.id}" style="display:inline-flex;align-items:center">Ouvrir la visio</a></div>`)
    ];
    $('mine').innerHTML = items.join('') || '<div class="empty">Aucune visio pour vous pour l\'instant.</div>';
  }
  function renderQueue() {
    if (!queue.length) { $('queue').innerHTML = '<div class="empty">Aucun patient en attente.</div>'; return; }
    const opts = doctors.filter((d) => d.visio).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    $('queue').innerHTML = queue.map((q) => {
      const sug = docBy(q.suggested_doctor);
      let act;
      if (q.status === 'waiting') act = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">${sug.id ? `<button type="button" class="qb" data-assign="${q.id}" data-doc="${sug.id}">Valider : ${esc(sug.name)}</button>` : ''}
        <label class="sr" for="o${q.id}">Autre médecin</label><select id="o${q.id}" style="min-height:44px;border-radius:12px;padding:0 8px;background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.25)"><option value="">Autre médecin…</option>${opts}</select></div>`;
      else act = `<span class="qb done" style="display:inline-flex;align-items:center">${q.status === 'assigned' ? 'Affecté' : 'En visio'} · ${esc(docBy(q.doctor_id).name || '')}</span>`;
      return `<div class="q"><div class="av">${esc(initials(q.patient_name))}</div><div class="tx">
        <b>${esc(q.patient_name)}${q.priority ? `<span class="prio ${q.high ? 'hi' : ''}">${esc(q.priority)}</span>` : ''}</b>
        <span>${esc(q.reason)} · attend depuis ${esc(ago(q.created_at))}</span>
        ${q.triage_note ? `<em>${esc(q.triage_note)}</em>` : ''}</div>${act}</div>`;
    }).join('');
  }
  function renderLog() {
    $('log').innerHTML = log.length ? log.slice(0, 30).map((l) => `<div><time>${esc(fmtTime(l.created_at))}</time><div><strong style="color:${COLORS[l.agent] || '#fff'}">${esc(l.agent)}</strong> · <span>${esc(l.message)}</span></div></div>`).join('') : '<div class="empty">Aucune action.</div>';
  }
  function renderAgents() {
    const today = todayParis();
    $('agentList').innerHTML = AG.map((a) => {
      const on = settings[a.id] !== false; const mine = log.filter((l) => l.agent === a.id);
      const n = mine.filter((l) => parisDate(l.created_at) === today).length;
      return `<article class="glass agent ${on ? '' : 'paused'}">
        <div class="row"><div class="ic" style="background:${a.tint}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4M9 13h.01M15 13h.01M9.5 16.5h5"/></svg></div>
        <div><div class="nm">${a.name}</div><div class="st" style="color:${on ? '#7ff0d9' : '#ffd27a'}">${on ? '● Actif' : 'En pause'}</div></div>
        <button type="button" class="sw" role="switch" aria-checked="${on}" aria-label="${a.name}" data-agent="${a.id}"></button></div>
        <div class="role">${a.role}</div>
        <div class="n"><b>${n}</b> actions aujourd'hui</div>
        <div class="last">${mine[0] ? esc(mine[0].message) : 'En attente de demandes…'}</div></article>`;
    }).join('');
  }
  function renderPlan() {
    $('days').innerHTML = nextDays().map((d) => `<button type="button" data-day="${d}" class="${d === ui.day ? 'on' : ''}">${esc(fmtShort(d + 'T12:00:00Z'))}</button>`).join('');
    const H0 = 8, H1 = 19, span = H1 - H0; const x = (h) => (h - H0) / span * 100;
    let html = `<div class="hours"><div style="width:150px;flex:none"></div><div>${Array.from({ length: span }, (_, i) => `<b style="left:${x(H0 + i)}%">${H0 + i}h</b>`).join('')}</div></div>`;
    const nowH = parisH(new Date()); const nowLine = ui.day === todayParis() && nowH > H0 && nowH < H1 ? `<div class="now" style="left:${x(nowH)}%"></div>` : '';
    for (const d of doctors) {
      const blk = (s, e, cls, label, tip) => { const a = Math.max(H0, parisH(s)), b = Math.min(H1, parisH(e)); return b > a ? `<div class="blk ${cls}" title="${esc(tip)}" style="left:${x(a)}%;width:calc(${x(b) - x(a)}% - 3px)">${esc(label)}</div>` : ''; };
      const free = daySlots.filter((s) => s.doctor_id === d.id).map((s) => blk(s.starts_at, s.ends_at, 'free', '', fmtTime(s.starts_at) + ' · libre')).join('');
      const ap = dayAppts.filter((a) => a.doctor_id === d.id).map((a) => blk(a.starts_at, a.ends_at, a.mode === 'visio' ? 'v' : 'c', a.patient_name, fmtTime(a.starts_at) + ' · ' + a.patient_name + ' · ' + a.motif)).join('');
      html += `<div class="prow"><div class="pname"><strong>${esc(d.name)}</strong><br><span>${esc(d.specialty)}</span></div><div class="track">${free}${ap}${nowLine}</div></div>`;
    }
    $('plan').innerHTML = html;
  }
  function renderMsgs() {
    if (!myDoc) { $('msgHint').textContent = 'Réservée aux comptes médecin'; $('threads').innerHTML = '<div class="empty">Les échanges patient ↔ médecin sont visibles uniquement par le médecin concerné.</div>'; return; }
    $('msgHint').textContent = threads.length + ' conversation' + (threads.length > 1 ? 's' : '');
    $('threads').innerHTML = threads.length ? threads.map((t) => `<button type="button" class="who ${t.patient_id === ui.patient ? 'on' : ''}" data-patient="${t.patient_id}"><b>${esc(t.patient_name)}</b><br><span style="font-size:13px;color:#c3d0ec">${esc(t.last_body.slice(0, 60))}</span></button>`).join('') : '<div class="empty">Aucun message de patient pour l\'instant.</div>';
    $('send').hidden = !ui.patient;
    $('msgs').innerHTML = ui.patient ? msgs.map((m) => `<div class="bub ${m.sender_id === user.id ? 'me' : 'doc'}">${esc(m.body)}<time>${esc(fmtShort(m.created_at))} · ${esc(fmtTime(m.created_at))}</time></div>`).join('') : '';
    $('msgs').scrollTop = 1e6;
  }
  function renderHours() {
    const canPick = profile.role === 'staff';
    const d = docBy(ui.hoursDoc); if (!d.id) { $('hours').innerHTML = '<div class="empty">Aucun médecin.</div>'; return; }
    const editable = canPick || (myDoc && myDoc.id === d.id);
    $('hours').innerHTML = `${canPick ? `<label class="f" style="color:#c3d0ec">Médecin<select id="hdoc">${doctors.map((x) => `<option value="${x.id}" ${x.id === d.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : `<div><b>${esc(d.name)}</b></div>`}
      ${hours.length ? hours.map((h) => `<div class="row"><span style="width:90px">${WD[h.weekday]}</span><span>${h.start_time.slice(0, 5)} – ${h.end_time.slice(0, 5)}</span>${editable ? `<button type="button" class="xbtn" data-delh="${h.id}" aria-label="Supprimer ${WD[h.weekday]} ${h.start_time.slice(0, 5)}">Supprimer</button>` : ''}</div>`).join('') : '<div class="empty">Aucun horaire : ce médecin n\'a pas de créneaux.</div>'}
      ${editable ? `<form id="addh" class="row"><label class="sr" for="hw">Jour</label><select id="hw">${WD.slice(1).map((w, i) => `<option value="${i + 1}">${w}</option>`).join('')}</select>
        <label class="sr" for="hs">Début</label><input id="hs" type="time" value="09:00" required><label class="sr" for="he">Fin</label><input id="he" type="time" value="12:00" required><button class="lbtn" type="submit">Ajouter</button></form>
        <form id="doch" class="row"><label style="display:flex;gap:6px;align-items:center">Durée d'un créneau <input id="hslot" type="number" min="10" max="120" step="5" value="${d.slot_minutes}" style="width:80px"> min</label>
        <label style="display:flex;gap:6px;align-items:center"><input id="hvis" type="checkbox" ${d.visio ? 'checked' : ''}> Consulte en visio</label><button class="lbtn" type="submit">Enregistrer</button></form>` : ''}`;
  }
  const renderAll = () => { renderHead(); renderMine(); renderQueue(); renderLog(); renderAgents(); renderPlan(); renderMsgs(); renderHours(); };

  /* ---------- Actions ---------- */
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.agent) {
      const on = settings[b.dataset.agent] !== false;
      const { error } = await sb.from('agent_settings').update({ enabled: !on }).eq('agent', b.dataset.agent);
      if (error) return toast(errMsg(error), true);
      settings[b.dataset.agent] = !on; renderAgents(); toast(b.dataset.agent + (on ? ' en pause' : ' réactivé'));
    } else if (b.dataset.assign) {
      b.disabled = true;
      const { error } = await sb.rpc('assign_visio', { p_req: b.dataset.assign, p_doctor: b.dataset.doc });
      if (error) { toast(errMsg(error), true); b.disabled = false; }
    } else if (b.dataset.day) { ui.day = b.dataset.day; await loadDay(); renderPlan(); }
    else if (b.dataset.patient) { ui.patient = b.dataset.patient; await loadMsgs(); renderMsgs(); }
    else if (b.dataset.delh) {
      const { error } = await sb.from('doctor_hours').delete().eq('id', b.dataset.delh);
      if (error) return toast(errMsg(error), true);
      await Promise.all([loadHours(), loadDay()]); renderHours(); renderPlan();
    }
  });
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'hdoc') { ui.hoursDoc = e.target.value; await loadHours(); renderHours(); }
    else if (e.target.id && e.target.id.startsWith('o') && e.target.closest('#queue') && e.target.value) {
      const { error } = await sb.rpc('assign_visio', { p_req: e.target.id.slice(1), p_doctor: e.target.value });
      if (error) toast(errMsg(error), true);
    }
  });
  document.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (e.target.id === 'addh') {
      const { error } = await sb.from('doctor_hours').insert({ doctor_id: ui.hoursDoc, weekday: Number($('hw').value), start_time: $('hs').value, end_time: $('he').value });
      if (error) return toast(/check/i.test(error.message) ? "L'heure de fin doit être après l'heure de début" : errMsg(error), true);
      toast('Horaire ajouté'); await Promise.all([loadHours(), loadDay()]); renderHours(); renderPlan();
    } else if (e.target.id === 'doch') {
      const { error } = await sb.from('doctors').update({ slot_minutes: Number($('hslot').value), visio: $('hvis').checked }).eq('id', ui.hoursDoc);
      if (error) return toast(errMsg(error), true);
      toast('Enregistré'); await Promise.all([loadDoctors(), loadDay()]); renderHours(); renderPlan(); renderQueue();
    } else if (e.target.id === 'send') {
      const v = $('msg').value.trim(); if (!v || !ui.patient) return; $('msg').value = '';
      const { error } = await sb.from('messages').insert({ patient_id: ui.patient, doctor_id: myDoc.id, sender_id: user.id, body: v });
      if (error) { toast(errMsg(error), true); $('msg').value = v; }
    }
  });

  /* ---------- Temps réel ---------- */
  const timers = {}; const later = (k, fn) => { clearTimeout(timers[k]); timers[k] = setTimeout(fn, 250); };
  sb.channel('clinique')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'visio_requests' }, () => later('q', async () => { await loadQueue(); renderHead(); renderMine(); renderQueue(); }))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => later('a', async () => { await Promise.all([loadDay(), loadToday()]); renderHead(); renderMine(); renderPlan(); }))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'agent_log' }, (p) => { log.unshift(p.new); renderLog(); renderAgents(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_settings' }, async () => { await loadSettings(); renderAgents(); })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async (p) => {
      if (!myDoc || p.new.doctor_id !== myDoc.id) return;
      await loadThreads(); if (p.new.patient_id === ui.patient) await loadMsgs(); renderMsgs();
      if (p.new.sender_id !== user.id) toast('Nouveau message patient');
    })
    .subscribe();
  setInterval(async () => { await Promise.all([loadQueue(), loadDay(), loadToday()]); renderHead(); renderMine(); renderQueue(); renderPlan(); }, 60000);

  await loadDoctors();
  await Promise.all([loadQueue(), loadLog(), loadSettings(), loadDay(), loadThreads(), loadHours()]);
  await loadToday();
  renderAll();
})();
