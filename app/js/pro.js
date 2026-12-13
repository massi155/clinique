/* Espace professionnel : médecin (ses données) ou accueil / administration (toute la clinique). */
(async () => {
  const me = await requireRole(['doctor', 'staff', 'admin'], { allowPending: true });
  const role = me.profile.role, clinic = role === 'staff' || role === 'admin';
  const DAYS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  let view = 'jour', docs = [], doc = null, myDoc = null;
  const st = { cal: 'week', anchor: todayParis(), pFilter: '' };

  const listenPro = (ch) => ch;
  mountHeader({ me, active: 'pro.html', listen: listenPro });

  /* ---------- Compte en attente ---------- */
  if (me.profile.status !== 'active') {
    $('title').textContent = 'Compte en attente de validation';
    $('side').remove();
    $('view').innerHTML = `<div class="card" style="max-width:640px">${emptyState('shield', 'Votre compte professionnel doit être validé', 'Un administrateur de la clinique vérifie votre identité avant de vous donner accès aux rendez-vous et aux données des patients. Vous recevrez une notification dès la validation.', '<button class="btn sec" id="reload">Vérifier à nouveau</button>')}</div>`;
    $('reload').onclick = () => location.reload();
    return;
  }

  /* ---------- Fiches médecins ---------- */
  const { data: allDocs } = await sb.from('doctors').select('*').order('name');
  docs = allDocs || [];
  myDoc = docs.find((d) => d.user_id === me.user.id) || null;
  if (!clinic && !myDoc) { $('view').innerHTML = `<div class="alert warn">${ic('alert')}<span>Aucune fiche médecin n'est rattachée à votre compte. Contactez un administrateur.</span></div>`; return; }
  doc = myDoc || docs[0];
  if (clinic) {
    $('docSelWrap').hidden = false;
    $('docSel').innerHTML = docs.map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.specialty)}${d.published ? '' : ' (non publié)'}</option>`).join('');
    $('docSel').value = doc.id;
    $('docSel').onchange = () => { doc = docs.find((d) => d.id === $('docSel').value); render(); };
  }
  $('title').textContent = clinic ? (role === 'admin' ? 'Pilotage de la clinique' : 'Accueil de la clinique') : 'Bonjour ' + myDoc.name;
  $('sub').textContent = clinic ? 'Agenda, patients et disponibilités de chaque médecin.' : myDoc.specialty + ' · ' + fmtDay(new Date());

  const SECTIONS = [['jour', 'Aujourd\'hui', 'sun'], ['agenda', 'Agenda', 'cal'], ['patients', 'Patients', 'users'], ['dispo', 'Disponibilités', 'clock'], ['profil', 'Profil médecin', 'user'], ['visio', 'Visio à la demande', 'video'], ...(myDoc ? [['messages', 'Messages', 'msg']] : []), ['stats', 'Statistiques', 'chart'], ...(clinic ? [['assistants', 'Assistants', 'bot']] : [])];
  $('side').innerHTML = SECTIONS.map(([k, l, i]) => `<button role="tab" data-v="${k}" aria-selected="false">${ic(i)}${esc(l)}<span class="count" data-c="${k}" hidden></span></button>`).join('');
  qsa('#side [data-v]').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  function go(v, push = true) {
    view = SECTIONS.some((s) => s[0] === v) ? v : 'jour';
    qsa('#side [data-v]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === view)));
    if (push) history.replaceState(null, '', '#' + view);
    render();
  }
  window.addEventListener('hashchange', () => go(location.hash.slice(1), false));

  async function render() {
    const v = $('view'); v.classList.remove('view'); void v.offsetWidth; v.classList.add('view');
    v.innerHTML = `<div class="stack-lg">${skeleton(2)}</div>`;
    try { await ({ jour: renderToday, agenda: renderAgenda, patients: renderPatients, dispo: renderDispo, profil: renderProfile, visio: renderVisio, messages: renderMessages, stats: renderStats, assistants: renderAssistants })[view](); }
    catch (e) { v.innerHTML = `<div class="alert bad">${ic('alert')}<span>${esc(errMsg(e))}</span></div>`; }
  }

  /* ---------- Données ---------- */
  const dayStart = (iso) => parisToUtc(iso, '00:00').toISOString();
  async function apptsBetween(fromIso, toIso, doctorId = doc.id) {
    const { data, error } = await sb.rpc('pro_appointments', { p_from: dayStart(fromIso), p_to: dayStart(toIso), p_doctor: doctorId });
    if (error) throw error; return data || [];
  }
  async function hoursOf(id) { const { data } = await sb.from('doctor_hours').select('*').eq('doctor_id', id).order('weekday').order('start_time'); return data || []; }
  async function absencesOf(id) { const { data } = await sb.from('doctor_absences').select('*').eq('doctor_id', id).order('starts_on'); return data || []; }
  async function refreshCounts() {
    const [{ data: q }, pend] = await Promise.all([sb.rpc('staff_queue'), sb.rpc('pro_appointments', { p_from: new Date().toISOString(), p_to: new Date(Date.now() + 60 * 864e5).toISOString(), p_doctor: clinic ? null : doc.id })]);
    const waiting = (q || []).filter((x) => x.status === 'waiting' || (x.status === 'assigned' && myDoc && x.doctor_id === myDoc.id)).length;
    const pending = (pend.data || []).filter((a) => a.status === 'pending').length;
    const set = (k, n) => { const el = qs(`[data-c="${k}"]`); if (el) { el.hidden = !n; el.textContent = n; } };
    set('visio', waiting); set('jour', pending);
  }

  /* ---------- Détail d'un RDV ---------- */
  function apptDialog(a) {
    const started = new Date(a.starts_at) - Date.now() < 30 * 60000;
    const future = new Date(a.starts_at) > new Date();
    const d = docs.find((x) => x.id === a.doctor_id) || doc;
    const m = modal({
      title: esc(a.patient_name),
      body: `<div class="row">${statusBadge(a.status)}${a.mode === 'visio' ? `<span class="badge violet">${ic('video', 'sm')}Visio</span>` : `<span class="badge">${ic('home', 'sm')}Cabinet</span>`}${a.first_visit ? '<span class="badge blue">Nouveau patient</span>' : ''}</div>
        <div class="list">
          <div class="item">${ic('cal')}<div><span class="t">${esc(fmtFull(a.starts_at))} – ${esc(fmtTime(a.ends_at))}</span><br><span class="s">${esc(d.name)}</span></div></div>
          <div class="item">${ic('steth')}<div><span class="t">${esc(a.motif || 'Consultation')}</span>${a.patient_note ? `<br><span class="s">Note du patient : ${esc(a.patient_note)}</span>` : ''}</div></div>
          ${a.patient_phone ? `<div class="item">${ic('phone')}<a href="tel:${esc(a.patient_phone)}">${esc(a.patient_phone)}</a></div>` : ''}
          ${a.cancel_reason ? `<div class="item">${ic('info')}<span class="s">Motif d'annulation : ${esc(a.cancel_reason)}</span></div>` : ''}
        </div><p class="err" id="adErr"></p>`,
      foot: `<button class="btn ghost" id="adHist">${ic('clock', 'sm')}Historique</button>
        ${myDoc && a.doctor_id === myDoc.id ? `<button class="btn ghost" id="adMsg">${ic('msg', 'sm')}Écrire</button>` : ''}
        <span class="grow"></span>
        ${a.status === 'pending' ? '<button class="btn ok" id="adConfirm">Confirmer</button>' : ''}
        ${['pending', 'confirmed'].includes(a.status) && future ? '<button class="btn sec" id="adMove">Déplacer</button><button class="btn danger" id="adCancel">Annuler</button>' : ''}
        ${a.status === 'confirmed' && a.mode === 'visio' && started && new Date(a.ends_at) > Date.now() - 3600e3 ? `<a class="btn" href="visio.html?appt=${a.id}">${ic('video', 'sm')}Démarrer la visio</a>` : ''}
        ${['confirmed', 'done', 'no_show'].includes(a.status) && started ? `<button class="btn ${a.status === 'done' ? 'soft' : 'ok'}" id="adDone">Honoré</button><button class="btn ${a.status === 'no_show' ? 'soft' : 'danger'}" id="adNo">Absent</button>` : ''}`,
    });
    const act = async (fn, okMsg) => { const { error } = await fn(); if (error) { qs('#adErr', m.el).textContent = errMsg(error); return; } m.close(); toast(okMsg); render(); refreshCounts(); };
    const on = (id, f) => { const b = qs('#' + id, m.el); if (b) b.onclick = f; };
    on('adConfirm', () => act(() => sb.rpc('confirm_appointment', { p_id: a.id }), 'Rendez-vous confirmé, le patient est prévenu'));
    on('adDone', () => act(() => sb.rpc('set_appointment_outcome', { p_id: a.id, p_status: 'done' }), 'Consultation marquée comme honorée'));
    on('adNo', () => act(() => sb.rpc('set_appointment_outcome', { p_id: a.id, p_status: 'no_show' }), 'Patient marqué absent'));
    on('adCancel', async () => { m.close(); const r = await confirmDialog({ title: 'Annuler ce rendez-vous ?', text: `${a.patient_name} · ${fmtFull(a.starts_at)}. Le patient sera prévenu.`, ok: 'Annuler le RDV', danger: true, reason: true, reasonLabel: 'Motif communiqué au patient (facultatif)' }); if (!r) return; const { error } = await sb.rpc('cancel_appointment', { p_id: a.id, p_reason: typeof r === 'string' ? r : null }); if (error) return toast(errMsg(error), true); toast('Rendez-vous annulé, le patient est prévenu'); render(); });
    on('adMove', () => { m.close(); moveDialog(a); });
    on('adHist', () => { m.close(); historyDialog(a.patient_id, a.patient_name); });
    on('adMsg', () => { m.close(); st.thread = a.patient_id; go('messages'); });
  }
  function moveDialog(a) {
    let pick = null;
    const m = modal({ title: 'Déplacer le rendez-vous de ' + esc(a.patient_name), wide: true, body: `<p class="small muted">Actuellement : ${esc(fmtFull(a.starts_at))}. Le patient sera prévenu du changement.</p><div id="mvPick"></div><p class="small b" id="mvSel">Choisissez un créneau libre.</p><p class="err" id="mvErr"></p>`, foot: '<button class="btn sec" data-close>Annuler</button><button class="btn" id="mvOk" disabled>Déplacer</button>' });
    slotPicker(qs('#mvPick', m.el), { doctorId: a.doctor_id, cols: 5, max: 10, onPick: (s) => { pick = s; qs('#mvSel', m.el).textContent = 'Nouveau créneau : ' + fmtFull(s); qs('#mvOk', m.el).disabled = false; } });
    qs('#mvOk', m.el).onclick = (e) => busy(e.currentTarget, async () => { const { error } = await sb.rpc('reschedule_appointment', { p_id: a.id, p_start: pick, p_mode: null }); if (error) { qs('#mvErr', m.el).textContent = errMsg(error); return; } m.close(); toast('Rendez-vous déplacé, le patient est prévenu'); render(); });
  }
  async function historyDialog(pid, name) {
    const m = modal({ title: 'Historique · ' + esc(name), wide: true, body: skeleton(3, 'line') });
    const [{ data: list, error }, { data: p }] = await Promise.all([sb.from('appointments').select('*').eq('patient_id', pid).order('starts_at', { ascending: false }).limit(100), sb.from('profiles').select('full_name,phone,birth_date,city').eq('id', pid).maybeSingle()]);
    if (error) { qs('.mb', m.el).innerHTML = `<p class="err">${esc(errMsg(error))}</p>`; return; }
    qs('.mb', m.el).innerHTML = `${p ? `<div class="row small muted">${p.birth_date ? `<span>Né(e) le ${esc(fmtDate(p.birth_date + 'T12:00:00Z'))}</span>` : ''}${p.phone ? `<span>· ${esc(p.phone)}</span>` : ''}${p.city ? `<span>· ${esc(p.city)}</span>` : ''}</div>` : ''}
      ${(list || []).length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Médecin</th><th>Motif</th><th>Type</th><th>Statut</th></tr></thead><tbody>${list.map((a) => `<tr><td>${esc(fmtShort(a.starts_at))} ${esc(fmtTime(a.starts_at))}</td><td>${esc((docs.find((d) => d.id === a.doctor_id) || {}).name || '')}</td><td>${esc(a.motif || '')}</td><td>${a.mode === 'visio' ? 'Visio' : 'Cabinet'}</td><td>${statusBadge(a.status)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('clock', 'Aucun rendez-vous')}
      <p class="hint">Vous ne voyez que les rendez-vous auxquels vous avez accès.</p>`;
  }
  const evRow = (a) => `<button class="item link" style="width:100%;text-align:left;color:inherit" data-ev="${a.id}"><span class="appt" style="padding:0;border:0;background:none"><span class="date" style="width:58px"><b style="font-size:16px">${esc(fmtTime(a.starts_at))}</b><span>${esc(fmtTime(a.ends_at))}</span></span></span>
    <span class="grow" style="min-width:0"><span class="row" style="gap:6px"><span class="t">${esc(a.patient_name)}</span>${statusBadge(a.status)}${a.mode === 'visio' ? `<span class="badge violet">${ic('video', 'sm')}Visio</span>` : ''}${a.first_visit ? '<span class="badge blue">Nouveau</span>' : ''}</span><span class="s">${esc(a.motif || '')}${clinic ? ' · ' + esc((docs.find((d) => d.id === a.doctor_id) || {}).name || '') : ''}</span></span>${ic('chevR')}</button>`;
  const wireEv = (root, list) => qsa('[data-ev]', root).forEach((b) => (b.onclick = () => apptDialog(list.find((a) => a.id === b.dataset.ev))));

  /* ---------- Aujourd'hui ---------- */
  async function renderToday() {
    const t = todayParis();
    const [today, upcoming, statsR, qR] = await Promise.all([
      apptsBetween(t, addDays(t, 1), clinic ? null : doc.id),
      sb.rpc('pro_appointments', { p_from: new Date().toISOString(), p_to: new Date(Date.now() + 60 * 864e5).toISOString(), p_doctor: clinic ? null : doc.id }),
      sb.rpc('pro_stats', { p_doctor: clinic ? null : doc.id, p_days: 30 }),
      sb.rpc('staff_queue'),
    ]);
    const s = statsR.data || {}; const pend = (upcoming.data || []).filter((a) => a.status === 'pending');
    const live = today.filter((a) => a.status !== 'cancelled');
    const next = live.find((a) => new Date(a.ends_at) > new Date() && a.status === 'confirmed');
    const waiting = (qR.data || []).filter((x) => x.status === 'waiting');
    $('view').innerHTML = `<div class="stack-lg">
      <div class="grid g4">
        ${[['cal', live.length, 'RDV aujourd\'hui'], ['clock', s.upcoming ?? '—', 'RDV à venir'], ['chart', s.fill_7d != null ? s.fill_7d + ' %' : '—', 'Remplissage 7 jours'], ['users', s.new_patients ?? '—', 'Nouveaux patients (30 j)']].map(([i, v, l]) => `<div class="card kpi"><span class="ic-w">${ic(i)}</span><span class="v">${esc(v)}</span><span class="l">${esc(l)}</span></div>`).join('')}
      </div>
      <div class="split" style="grid-template-columns:minmax(0,1fr) 380px">
        <section class="card"><header><h2 class="grow">Rendez-vous du jour</h2><button class="btn sm sec" id="toAgenda">Ouvrir l'agenda</button></header>
          ${next ? `<div class="alert" style="margin-bottom:12px">${ic('clock')}<span class="grow">Prochain patient : <b>${esc(next.patient_name)}</b> à ${esc(fmtTime(next.starts_at))} · ${esc(next.motif || '')}</span><button class="btn sm" data-ev="${next.id}">Ouvrir</button></div>` : ''}
          <div class="list" id="todayList">${live.length ? live.map(evRow).join('') : emptyState('sun', 'Aucun rendez-vous aujourd\'hui', clinic ? '' : 'Profitez-en pour mettre à jour vos disponibilités.')}</div></section>
        <aside class="stack-lg">
          <section class="card"><header><h2 class="grow">À confirmer</h2>${pend.length ? `<span class="badge amber">${pend.length}</span>` : ''}</header>
            <div class="list" id="pendList">${pend.length ? pend.slice(0, 8).map(evRow).join('') : '<p class="small muted">Aucune demande en attente.</p>'}</div></section>
          <section class="card"><header><h2 class="grow">Visio à la demande</h2>${waiting.length ? `<span class="badge red">${waiting.length} en attente</span>` : ''}</header>
            ${waiting.length ? `<p class="small">${esc(waiting[0].patient_name)} · « ${esc(waiting[0].reason)} »</p><button class="btn sm" style="margin-top:10px" id="toVisio">Voir la file</button>` : '<p class="small muted">Personne n\'attend.</p>'}</section>
        </aside></div></div>`;
    wireEv($('view'), [...live, ...pend]);
    $('toAgenda').onclick = () => { st.cal = 'day'; st.anchor = t; go('agenda'); };
    const tv = $('toVisio'); if (tv) tv.onclick = () => go('visio');
    refreshCounts();
  }

  /* ---------- Agenda jour / semaine / mois ---------- */
  async function renderAgenda() {
    const PX = 1.1;
    const monday = (iso) => addDays(iso, 1 - isoDow(iso));
    let from, n;
    if (st.cal === 'day') { from = st.anchor; n = 1; } else if (st.cal === 'week') { from = monday(st.anchor); n = 7; }
    else { const first = st.anchor.slice(0, 8) + '01'; from = monday(first); n = 42; }
    const [list, hours, abs] = await Promise.all([apptsBetween(from, addDays(from, n)), hoursOf(doc.id), absencesOf(doc.id)]);
    const shown = list.filter((a) => a.status !== 'cancelled');
    const isAbs = (iso) => abs.find((x) => iso >= x.starts_on && iso <= x.ends_on);
    const title = st.cal === 'month' ? dayLabel(st.anchor, { month: 'long', year: 'numeric' }) : st.cal === 'day' ? dayLabel(st.anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Semaine du ' + dayLabel(from, { day: 'numeric', month: 'long' });
    const head = `<div class="row" style="margin-bottom:14px">
      <div class="row" style="gap:6px"><button class="ibtn" id="cPrev" aria-label="Précédent">${ic('chevL')}</button><button class="btn sm sec" id="cToday">Aujourd'hui</button><button class="ibtn" id="cNext" aria-label="Suivant">${ic('chevR')}</button></div>
      <h2 class="grow" style="text-transform:capitalize">${esc(title)}</h2>
      <div class="seg">${[['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois']].map(([k, l]) => `<button aria-pressed="${st.cal === k}" data-cal="${k}">${l}</button>`).join('')}</div></div>
      <div class="legend" style="margin-bottom:10px"><span><i style="background:var(--blue-100);border-left:3px solid var(--blue)"></i>Cabinet</span><span><i style="background:var(--violet-50);border-left:3px solid var(--violet)"></i>Visio</span><span><i style="background:var(--amber-50);border-left:3px solid var(--amber)"></i>À confirmer</span><span><i style="background:var(--green-50);border-left:3px solid var(--green)"></i>Honoré</span><span><i style="background:#f1f3f7"></i>Absence / fermé</span><span class="right">${shown.length} RDV · ${esc(doc.name)}</span></div>`;
    if (st.cal === 'month') {
      const cur = st.anchor.slice(0, 7);
      $('view').innerHTML = head + `<div class="month">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((x) => `<div class="mh">${x}</div>`).join('')}${Array.from({ length: 42 }, (_, i) => {
        const iso = addDays(from, i), dl = shown.filter((a) => parisDate(a.starts_at) === iso), ab = isAbs(iso);
        return `<div class="md${iso.slice(0, 7) !== cur ? ' out' : ''}${iso === todayParis() ? ' today' : ''}" data-day="${iso}" tabindex="0" role="button" aria-label="${esc(dayLabel(iso, { weekday: 'long', day: 'numeric', month: 'long' }))} : ${dl.length} rendez-vous"><span class="n">${+iso.slice(8)}</span>${ab ? `<span class="pill abs">${esc(ab.reason || 'Absent')}</span>` : ''}${dl.slice(0, 3).map((a) => `<span class="pill">${esc(fmtTime(a.starts_at))} ${esc(a.patient_name.split(' ')[0])}</span>`).join('')}${dl.length > 3 ? `<span class="xs muted">+${dl.length - 3} autres</span>` : ''}</div>`;
      }).join('')}</div>`;
      qsa('[data-day]').forEach((c) => { const open = () => { st.anchor = c.dataset.day; st.cal = 'day'; renderAgenda(); }; c.onclick = open; c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }; });
    } else {
      const startMin = Math.min(8 * 60, ...hours.map((h) => +h.start_time.slice(0, 2) * 60 + +h.start_time.slice(3, 5)), ...shown.map((a) => parisHM(a.starts_at))) - 30;
      const endMin = Math.max(19 * 60, ...hours.map((h) => +h.end_time.slice(0, 2) * 60 + +h.end_time.slice(3, 5)), ...shown.map((a) => parisHM(a.ends_at))) + 30;
      const s0 = Math.floor(startMin / 60) * 60, e0 = Math.ceil(endMin / 60) * 60, H = (e0 - s0) * PX;
      const top = (min) => (min - s0) * PX;
      const days = Array.from({ length: n }, (_, i) => addDays(from, i));
      const nowIso = todayParis(), nowMin = parisHM(new Date());
      $('view').innerHTML = head + `<div class="agenda" style="--days:${n}">
        <div class="hd" style="position:sticky;left:0"></div>${days.map((d) => `<div class="hd${d === nowIso ? ' today' : ''}${isAbs(d) ? ' off' : ''}">${esc(dayLabel(d, { weekday: 'short' }))}<small>${esc(dayLabel(d, { day: 'numeric', month: 'short' }))}</small></div>`).join('')}
        <div class="tcol" style="height:${H}px">${Array.from({ length: (e0 - s0) / 60 + 1 }, (_, i) => `<span style="top:${i * 60 * PX}px">${String(s0 / 60 + i).padStart(2, '0')}:00</span>`).join('')}</div>
        ${days.map((d) => {
          const ab = isAbs(d), wk = hours.filter((h) => h.weekday === isoDow(d));
          return `<div class="dcol" style="height:${H}px">${Array.from({ length: (e0 - s0) / 60 }, (_, i) => `<div class="hl" style="top:${i * 60 * PX}px"></div>`).join('')}
            ${ab ? `<div class="absent">${esc(ab.reason || 'Absent')}</div>` : wk.map((h) => { const a = +h.start_time.slice(0, 2) * 60 + +h.start_time.slice(3, 5), b = +h.end_time.slice(0, 2) * 60 + +h.end_time.slice(3, 5); return `<div class="work" style="top:${top(a)}px;height:${(b - a) * PX}px"></div>`; }).join('')}
            ${d === nowIso && nowMin > s0 && nowMin < e0 ? `<div class="now" style="top:${top(nowMin)}px"></div>` : ''}
            ${shown.filter((a) => parisDate(a.starts_at) === d).map((a) => { const a0 = parisHM(a.starts_at), a1 = parisHM(a.ends_at); return `<button class="ev ${a.status === 'pending' ? 'pending' : a.status === 'done' ? 'done' : a.status === 'no_show' ? 'no_show' : a.mode === 'visio' ? 'visio' : ''}" style="top:${top(a0) + 1}px;height:${Math.max(22, (a1 - a0) * PX - 2)}px" data-ev="${a.id}" aria-label="${esc(fmtTime(a.starts_at))} ${esc(a.patient_name)}, ${esc(STATUS[a.status][0])}"><b>${esc(fmtTime(a.starts_at))} ${esc(a.patient_name)}</b>${esc(a.motif || '')}</button>`; }).join('')}</div>`;
        }).join('')}</div>`;
      wireEv($('view'), shown);
      const ag = qs('.agenda'); if (ag) ag.scrollTop = Math.max(0, top(Math.min(nowMin, 9 * 60)) - 40);
    }
    const step = st.cal === 'day' ? 1 : st.cal === 'week' ? 7 : null;
    const shift = (dir) => { if (step) st.anchor = addDays(st.anchor, dir * step); else { const [y, mo] = st.anchor.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + dir, 1)); st.anchor = d.toISOString().slice(0, 10); } renderAgenda(); };
    $('cPrev').onclick = () => shift(-1); $('cNext').onclick = () => shift(1); $('cToday').onclick = () => { st.anchor = todayParis(); renderAgenda(); };
    qsa('[data-cal]').forEach((b) => (b.onclick = () => { st.cal = b.dataset.cal; renderAgenda(); }));
  }

  /* ---------- Patients ---------- */
  async function renderPatients() {
    const { data, error } = await sb.rpc('pro_patients', { p_search: null });
    if (error) throw error;
    const all = data || [];
    $('view').innerHTML = `<div class="row" style="margin-bottom:14px"><div class="field grow" style="max-width:420px"><label class="sr" for="pSearch">Rechercher un patient</label><input class="input" id="pSearch" type="search" placeholder="Rechercher un patient…" value="${esc(st.pFilter)}"></div><span class="small muted right">${all.length} patient(s) ${clinic ? 'de la clinique' : 'suivis'}</span></div><div id="pTable"></div>`;
    const paint = () => {
      const f = norm(st.pFilter), rows = all.filter((p) => !f || norm(p.full_name).includes(f));
      $('pTable').innerHTML = rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Patient</th><th>Téléphone</th><th>Dernière visite</th><th>Prochain RDV</th><th>Consultations</th><th>Absences</th></tr></thead><tbody>${rows.map((p) => `<tr class="click" data-p="${p.patient_id}" tabindex="0"><td><span class="row" style="gap:10px">${avatar(p.full_name)}<b>${esc(p.full_name)}</b></span></td><td>${esc(p.phone || '—')}</td><td>${p.last_visit ? esc(fmtShort(p.last_visit)) : '—'}</td><td>${p.next_visit ? esc(fmtShort(p.next_visit) + ' ' + fmtTime(p.next_visit)) : '—'}</td><td>${p.visits}</td><td>${p.no_shows ? `<span class="badge red">${p.no_shows}</span>` : '0'}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${emptyState('users', all.length ? 'Aucun patient ne correspond' : 'Aucun patient pour le moment', all.length ? '' : 'Les patients apparaissent ici après leur premier rendez-vous.')}</div>`;
      qsa('[data-p]').forEach((r) => { const open = () => historyDialog(r.dataset.p, all.find((p) => p.patient_id === r.dataset.p).full_name); r.onclick = open; r.onkeydown = (e) => { if (e.key === 'Enter') open(); }; });
    };
    $('pSearch').oninput = debounce((e) => { st.pFilter = e.target.value; paint(); }, 120);
    paint();
  }

  /* ---------- Disponibilités : horaires + congés ---------- */
  async function renderDispo() {
    const [hours, abs] = await Promise.all([hoursOf(doc.id), absencesOf(doc.id)]);
    let model = {}; for (let w = 1; w <= 7; w++) model[w] = hours.filter((h) => h.weekday === w).map((h) => [h.start_time.slice(0, 5), h.end_time.slice(0, 5)]);
    const future = abs.filter((a) => a.ends_on >= todayParis());
    $('view').innerHTML = `<div class="stack-lg">
      <section class="card"><header><h2 class="grow">Horaires de consultation</h2><span class="small muted">${esc(doc.name)}</span></header>
        <div class="form-grid" style="margin-bottom:10px">
          <div class="field"><label for="dSlot">Durée d'un créneau</label><select class="select" id="dSlot">${[10, 15, 20, 30, 45, 60].map((x) => `<option value="${x}" ${doc.slot_minutes === x ? 'selected' : ''}>${x} minutes</option>`).join('')}</select></div>
          <div class="field"><span class="lbl">Réservation</span><label class="check"><input type="checkbox" id="dAuto" ${doc.auto_confirm ? 'checked' : ''}><span>Confirmer automatiquement les nouveaux RDV</span></label><label class="check"><input type="checkbox" id="dVisio" ${doc.visio ? 'checked' : ''}><span>Proposer la téléconsultation</span></label></div>
        </div>
        <div class="hours" id="hEd"></div><p class="err" id="hErr"></p>
        <div class="row"><button class="btn" id="hSave">Enregistrer les horaires</button><span class="hint">Les rendez-vous déjà pris ne sont jamais supprimés automatiquement.</span></div></section>
      <section class="card"><header><h2 class="grow">Absences et congés</h2></header>
        <form class="form-grid" id="aForm" style="align-items:end"><div class="field"><label for="aFrom">Du</label><input class="input" type="date" id="aFrom" min="${todayParis()}" required></div><div class="field"><label for="aTo">Au (inclus)</label><input class="input" type="date" id="aTo" min="${todayParis()}" required></div>
          <div class="field"><label for="aWhy">Motif (visible des patients dans l'agenda : non)</label><input class="input" id="aWhy" maxlength="120" placeholder="Congés, formation…"></div><div><button class="btn" id="aAdd">${ic('plus', 'sm')}Ajouter l'absence</button></div></form>
        <p class="err" id="aErr"></p><div id="aConf"></div>
        <div class="list" style="margin-top:10px">${future.length ? future.map((a) => `<div class="item">${ic('cal')}<div class="grow"><span class="t">${a.starts_on === a.ends_on ? esc(dayLabel(a.starts_on, { weekday: 'long', day: 'numeric', month: 'long' })) : 'Du ' + esc(dayLabel(a.starts_on, { day: 'numeric', month: 'long' })) + ' au ' + esc(dayLabel(a.ends_on, { day: 'numeric', month: 'long', year: 'numeric' }))}</span><br><span class="s">${esc(a.reason || 'Absence')}</span></div><button class="btn sm danger" data-del="${a.id}" aria-label="Supprimer cette absence">${ic('trash', 'sm')}</button></div>`).join('') : '<p class="small muted">Aucune absence prévue.</p>'}</div></section></div>`;
    const paintH = () => {
      $('hEd').innerHTML = [1, 2, 3, 4, 5, 6, 7].map((w) => `<div class="hrow"><b>${DAYS[w]}</b><div class="ranges">${model[w].map(([a, b], i) => `<span class="range"><label class="sr" for="h${w}-${i}a">Début ${DAYS[w]}</label><input type="time" id="h${w}-${i}a" value="${a}" step="300" data-w="${w}" data-i="${i}" data-k="0"><span>–</span><label class="sr" for="h${w}-${i}b">Fin</label><input type="time" id="h${w}-${i}b" value="${b}" step="300" data-w="${w}" data-i="${i}" data-k="1"><button type="button" data-rm="${w}:${i}" aria-label="Retirer cette plage">${ic('x', 'sm')}</button></span>`).join('') || '<span class="small muted">Fermé</span>'}
        <button type="button" class="btn sm ghost" data-add="${w}">${ic('plus', 'sm')}Plage</button>${w > 1 && model[w - 1].length ? `<button type="button" class="link small" data-copy="${w}">Copier la veille</button>` : ''}</div></div>`).join('');
      qsa('#hEd input').forEach((i) => (i.onchange = () => { model[i.dataset.w][i.dataset.i][i.dataset.k] = i.value; }));
      qsa('[data-rm]').forEach((b) => (b.onclick = () => { const [w, i] = b.dataset.rm.split(':'); model[w].splice(+i, 1); paintH(); }));
      qsa('[data-add]').forEach((b) => (b.onclick = () => { const w = b.dataset.add, last = model[w][model[w].length - 1]; model[w].push(last ? [last[1] < '14:00' ? '14:00' : last[1], '18:00'] : ['09:00', '12:00']); paintH(); }));
      qsa('[data-copy]').forEach((b) => (b.onclick = () => { const w = +b.dataset.copy; model[w] = model[w - 1].map((r) => [...r]); paintH(); }));
    };
    paintH();
    $('hSave').onclick = (e) => busy(e.currentTarget, async () => {
      $('hErr').textContent = '';
      const rows = [];
      for (let w = 1; w <= 7; w++) {
        const rs = [...model[w]].sort((a, b) => (a[0] < b[0] ? -1 : 1));
        for (let i = 0; i < rs.length; i++) {
          if (!rs[i][0] || !rs[i][1] || rs[i][0] >= rs[i][1]) { $('hErr').textContent = `${DAYS[w]} : l'heure de fin doit être après l'heure de début.`; return; }
          if (i && rs[i][0] < rs[i - 1][1]) { $('hErr').textContent = `${DAYS[w]} : deux plages se chevauchent.`; return; }
          rows.push({ doctor_id: doc.id, weekday: w, start_time: rs[i][0], end_time: rs[i][1] });
        }
      }
      const { error: e1 } = await sb.from('doctors').update({ slot_minutes: +$('dSlot').value, auto_confirm: $('dAuto').checked, visio: $('dVisio').checked }).eq('id', doc.id);
      if (e1) { $('hErr').textContent = errMsg(e1); return; }
      const oldIds = hours.map((h) => h.id);
      if (rows.length) { const { error: e2 } = await sb.from('doctor_hours').insert(rows); if (e2) { $('hErr').textContent = errMsg(e2); return; } }
      if (oldIds.length) { const { error: e3 } = await sb.from('doctor_hours').delete().in('id', oldIds); if (e3) { $('hErr').textContent = errMsg(e3); return; } }
      Object.assign(doc, { slot_minutes: +$('dSlot').value, auto_confirm: $('dAuto').checked, visio: $('dVisio').checked });
      toast('Horaires enregistrés : les créneaux en ligne sont à jour'); renderDispo();
    });
    $('aForm').onsubmit = (e) => { e.preventDefault(); busy($('aAdd'), async () => {
      const f = $('aFrom').value, t = $('aTo').value || f;
      if (!f) { $('aErr').textContent = 'Choisissez une date de début.'; return; }
      if (t < f) { $('aErr').textContent = 'La date de fin doit être après la date de début.'; return; }
      const { error } = await sb.from('doctor_absences').insert({ doctor_id: doc.id, starts_on: f, ends_on: t, reason: $('aWhy').value.trim() || null });
      if (error) { $('aErr').textContent = errMsg(error); return; }
      const clash = (await apptsBetween(f, addDays(t, 1))).filter((a) => ['pending', 'confirmed'].includes(a.status));
      toast('Absence enregistrée : plus aucun créneau proposé sur cette période');
      await renderDispo();
      if (clash.length) { $('aConf').innerHTML = `<div class="alert warn" style="margin-top:12px">${ic('alert')}<div class="grow"><b>${clash.length} rendez-vous déjà pris sur cette période</b><p class="small">Ils ne sont pas annulés automatiquement : déplacez-les ou annulez-les (les patients seront prévenus).</p><div class="list">${clash.map(evRow).join('')}</div></div></div>`; wireEv($('aConf'), clash); }
    }); };
    qsa('[data-del]').forEach((b) => (b.onclick = async () => { if (!(await confirmDialog({ title: 'Supprimer cette absence ?', text: 'Les créneaux de cette période seront de nouveau proposés aux patients.', ok: 'Supprimer', danger: true }))) return; const { error } = await sb.from('doctor_absences').delete().eq('id', b.dataset.del); if (error) return toast(errMsg(error), true); toast('Absence supprimée'); renderDispo(); }));
  }

  /* ---------- Profil professionnel ---------- */
  async function renderProfile() {
    const { data: spes } = await sb.from('specialties').select('name').order('name');
    const d = doc;
    $('view').innerHTML = `<form class="stack-lg" id="dpForm" novalidate>
      <section class="card"><header><h2 class="grow">Identité</h2><a class="btn sm sec" href="medecin.html?id=${d.id}" target="_blank" rel="noopener">Voir le profil public</a></header>
        <div class="row" style="margin-bottom:16px;align-items:center"><span id="dpAv">${docAvatar(d, 'lg')}</span><div class="stack" style="gap:6px"><label class="btn sm sec" for="dpPhoto" style="cursor:pointer">${ic('user', 'sm')}Changer la photo</label><input type="file" id="dpPhoto" accept="image/jpeg,image/png,image/webp" class="sr"><span class="hint">JPG, PNG ou WebP, 2 Mo maximum.</span></div></div>
        <div class="form-grid">
          <div class="field"><label for="dpName">Nom affiché</label><input class="input" id="dpName" value="${esc(d.name)}" maxlength="80" required></div>
          <div class="field"><label for="dpSpe">Spécialité</label><select class="select" id="dpSpe">${(spes || []).map((s) => `<option ${s.name === d.specialty ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}${(spes || []).some((s) => s.name === d.specialty) ? '' : `<option selected>${esc(d.specialty)}</option>`}</select></div>
          <div class="field full"><label for="dpBio">Présentation</label><textarea class="textarea" id="dpBio" maxlength="1500">${esc(d.bio || '')}</textarea></div>
          <div class="field"><label for="dpDip">Diplômes et qualifications <span class="muted">(un par ligne)</span></label><textarea class="textarea" id="dpDip" maxlength="1500">${esc((d.diplomas || []).join('\n'))}</textarea></div>
          <div class="field"><label for="dpExp">Expérience professionnelle</label><textarea class="textarea" id="dpExp" maxlength="1500">${esc(d.experience || '')}</textarea></div>
          <div class="field full"><label for="dpLang">Langues parlées <span class="muted">(séparées par des virgules)</span></label><input class="input" id="dpLang" value="${esc((d.languages || []).join(', '))}" maxlength="200"></div>
        </div></section>
      <section class="card"><h2>Cabinet</h2><div class="form-grid" style="margin-top:14px">
          <div class="field full"><label for="dpAddr">Adresse</label><input class="input" id="dpAddr" value="${esc(d.address || '')}" maxlength="160"></div>
          <div class="field"><label for="dpCp">Code postal</label><input class="input" id="dpCp" value="${esc(d.postal_code || '')}" maxlength="10" inputmode="numeric"></div>
          <div class="field"><label for="dpCity">Ville</label><input class="input" id="dpCity" value="${esc(d.city || '')}" maxlength="80"></div>
          <div class="field"><label for="dpRoom">Salle / accès</label><input class="input" id="dpRoom" value="${esc(d.room || '')}" maxlength="80" placeholder="Ex. 2e étage, salle 3"></div>
          <div class="field"><label for="dpGeo">Coordonnées GPS <span class="muted">(facultatif, « lat, lng »)</span></label><input class="input" id="dpGeo" value="${d.lat != null ? esc(d.lat + ', ' + d.lng) : ''}" placeholder="36.75, 3.03"></div>
        </div></section>
      <section class="card"><h2>Tarifs</h2><div class="form-grid" style="margin-top:14px">
          <div class="field"><label for="dpPc">Consultation au cabinet (DA)</label><input class="input" id="dpPc" type="number" min="0" max="100000" step="100" value="${d.price_cabinet ?? ''}"></div>
          <div class="field"><label for="dpPv">Téléconsultation (DA)</label><input class="input" id="dpPv" type="number" min="0" max="100000" step="100" value="${d.price_visio ?? ''}"></div>
          <div class="field"><label for="dpSec">Conventionnement</label><select class="select" id="dpSec">${['Conventionné CNAS', 'Conventionné CASNOS', 'Non conventionné'].map((x) => `<option ${d.sector === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="field"><span class="lbl">Carte Chifa</span><label class="check"><input type="checkbox" id="dpVit" ${d.accepts_vitale ? 'checked' : ''}><span>Carte Chifa acceptée</span></label></div>
        </div></section>
      <p class="err" id="dpErr"></p><div class="row"><button class="btn lg" id="dpSave">Enregistrer le profil</button>${d.published ? '<span class="badge green">Profil publié</span>' : '<span class="badge amber">Non publié : en attente de validation par un administrateur</span>'}</div></form>`;
    $('dpPhoto').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 2 * 1024 * 1024) return toast('Image trop lourde (2 Mo maximum)', true);
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast('Format accepté : JPG, PNG ou WebP', true);
      const path = `${d.id}/photo-${Date.now()}.${f.type.split('/')[1]}`;
      const { error } = await sb.storage.from('avatars').upload(path, f, { upsert: true, contentType: f.type, cacheControl: '3600' });
      if (error) return toast(errMsg(error), true);
      const url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      const { error: e2 } = await sb.from('doctors').update({ photo_url: url }).eq('id', d.id);
      if (e2) return toast(errMsg(e2), true);
      d.photo_url = url; $('dpAv').innerHTML = docAvatar(d, 'lg'); toast('Photo mise à jour');
    };
    $('dpForm').onsubmit = (e) => { e.preventDefault(); busy($('dpSave'), async () => {
      const geo = $('dpGeo').value.trim(); let lat = null, lng = null;
      if (geo) { const m = geo.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)$/); if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) { $('dpErr').textContent = 'Coordonnées GPS invalides (format : 45.76, 4.85).'; return; } lat = +m[1]; lng = +m[2]; }
      const num = (v) => (v === '' ? null : Math.max(0, Math.min(100000, Math.round(+v))));
      const v = { name: $('dpName').value.trim(), specialty: $('dpSpe').value, bio: $('dpBio').value.trim() || null, diplomas: $('dpDip').value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20), experience: $('dpExp').value.trim() || null,
        languages: $('dpLang').value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10), address: $('dpAddr').value.trim() || null, postal_code: $('dpCp').value.trim() || null, city: $('dpCity').value.trim() || null, room: $('dpRoom').value.trim() || null,
        lat, lng, price_cabinet: num($('dpPc').value), price_visio: num($('dpPv').value), sector: $('dpSec').value, accepts_vitale: $('dpVit').checked };
      if (v.name.length < 3) { $('dpErr').textContent = 'Indiquez le nom affiché.'; return; }
      if (v.postal_code && !/^\d{5}$/.test(v.postal_code)) { $('dpErr').textContent = 'Code postal invalide (5 chiffres).'; return; }
      const { data, error } = await sb.from('doctors').update(v).eq('id', d.id).select().single();
      if (error) { $('dpErr').textContent = errMsg(error); return; }
      Object.assign(doc, data); $('dpErr').textContent = ''; toast('Profil enregistré');
    }); };
  }

  /* ---------- Visio à la demande ---------- */
  async function renderVisio() {
    const { data, error } = await sb.rpc('staff_queue'); if (error) throw error;
    const q = data || [];
    const docName = (id) => (docs.find((d) => d.id === id) || {}).name || '—';
    $('view').innerHTML = `<section class="card"><header><h2 class="grow">File d'attente</h2><span class="small muted">Triée par priorité puis par ancienneté</span></header>
      ${q.length ? `<div class="list">${q.map((r) => `<div class="item"><span class="av ${r.high ? '' : ''}" style="${r.high ? 'background:var(--red-50);color:var(--red)' : ''}">${esc(initials(r.patient_name))}</span><div class="grow" style="min-width:0"><span class="row" style="gap:6px"><span class="t">${esc(r.patient_name)}</span>${statusBadge(r.status)}<span class="badge ${r.high ? 'red' : ''}">Priorité ${esc(r.priority || 'normale')}</span><span class="xs muted">${esc(ago(r.created_at))}</span></span>
        <p class="small">« ${esc(r.reason)} »</p>${r.triage_note ? `<p class="xs muted">${esc(r.triage_note)}${r.suggested_doctor ? ' · Suggestion : ' + esc(docName(r.suggested_doctor)) : ''}</p>` : ''}</div>
        <div class="row">${r.status === 'waiting' ? (clinic ? `<select class="select" style="width:auto;min-height:34px" data-sel="${r.id}">${docs.filter((d) => d.visio).map((d) => `<option value="${d.id}" ${d.id === r.suggested_doctor ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select><button class="btn sm" data-assign="${r.id}">Affecter</button>` : `<button class="btn sm" data-take="${r.id}">Je le prends</button>`)
          : r.doctor_id && myDoc && r.doctor_id === myDoc.id ? `<a class="btn sm" href="visio.html?req=${r.id}">${ic('video', 'sm')}Rejoindre</a>` : `<span class="small muted">${esc(docName(r.doctor_id))}</span>`}</div></div>`).join('')}</div>` : emptyState('video', 'Personne n\'attend', 'Les demandes de visio des patients apparaissent ici en temps réel.')}</section>`;
    qsa('[data-take]').forEach((b) => (b.onclick = () => busy(b, async () => { const { error: e } = await sb.rpc('assign_visio', { p_req: b.dataset.take, p_doctor: myDoc.id }); if (e) return toast(errMsg(e), true); location.href = 'visio.html?req=' + b.dataset.take; })));
    qsa('[data-assign]').forEach((b) => (b.onclick = () => busy(b, async () => { const { error: e } = await sb.rpc('assign_visio', { p_req: b.dataset.assign, p_doctor: qs(`[data-sel="${b.dataset.assign}"]`).value }); if (e) return toast(errMsg(e), true); toast('Médecin affecté, le patient est prévenu'); renderVisio(); })));
    refreshCounts();
  }

  /* ---------- Messages (médecin) ---------- */
  async function renderMessages() {
    const { data: th, error } = await sb.rpc('doctor_threads'); if (error) throw error;
    const threads = (th || []).sort((a, b) => new Date(b.last_at) - new Date(a.last_at));
    if (st.thread && !threads.some((t) => t.patient_id === st.thread)) { const { data: p } = await sb.from('profiles').select('full_name').eq('id', st.thread).maybeSingle(); threads.unshift({ patient_id: st.thread, patient_name: (p && p.full_name) || 'Patient', last_body: '' }); }
    if (!threads.length) { $('view').innerHTML = `<div class="card">${emptyState('msg', 'Aucune conversation', 'Les messages de vos patients apparaîtront ici.')}</div>`; return; }
    st.thread ||= threads[0].patient_id;
    $('view').innerHTML = `<div class="card inbox"><div class="threads">${threads.map((t) => `<button class="th" data-t="${t.patient_id}" aria-selected="${t.patient_id === st.thread}">${avatar(t.patient_name)}<span class="grow" style="min-width:0"><b>${esc(t.patient_name)}</b><p>${esc(t.last_body || '')}</p></span></button>`).join('')}</div><div class="conv" id="conv"></div></div>`;
    qsa('.th').forEach((b) => (b.onclick = () => { st.thread = b.dataset.t; qsa('.th').forEach((x) => x.setAttribute('aria-selected', String(x === b))); openConv(threads); }));
    openConv(threads);
  }
  async function openConv(threads) {
    const t = threads.find((x) => x.patient_id === st.thread);
    $('conv').innerHTML = `<header>${avatar(t.patient_name)}<div class="grow"><b>${esc(t.patient_name)}</b></div><button class="btn sm sec" id="cvHist">Historique</button></header><div class="msgs" id="msgs">${skeleton(3, 'line')}</div>
      <form class="composer" id="cvForm"><label class="sr" for="cvIn">Réponse</label><textarea class="textarea" id="cvIn" maxlength="2000" rows="1" placeholder="Répondre…"></textarea><button class="btn" aria-label="Envoyer">${ic('send')}</button></form>`;
    $('cvHist').onclick = () => historyDialog(t.patient_id, t.patient_name);
    const { data } = await sb.from('messages').select('*').eq('doctor_id', myDoc.id).eq('patient_id', st.thread).order('created_at').limit(300);
    $('msgs').innerHTML = ''; (data || []).forEach(addMsg);
    $('cvIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('cvForm').requestSubmit(); } });
    $('cvForm').onsubmit = async (e) => { e.preventDefault(); const body = $('cvIn').value.trim(); if (!body) return; $('cvIn').value = ''; const { data: m, error } = await sb.from('messages').insert({ patient_id: st.thread, doctor_id: myDoc.id, sender_id: me.user.id, body }).select().single(); if (error) { $('cvIn').value = body; return toast(errMsg(error), true); } addMsg(m); };
  }
  function addMsg(m) { const box = $('msgs'); if (!box || qs(`[data-m="${m.id}"]`, box)) return; box.insertAdjacentHTML('beforeend', `<div class="bub${m.sender_id === me.user.id ? ' mine' : ''}" data-m="${m.id}">${esc(m.body)}<time>${esc(fmtShort(m.created_at))} ${esc(fmtTime(m.created_at))}</time></div>`); box.scrollTop = box.scrollHeight; }

  /* ---------- Statistiques ---------- */
  async function renderStats() {
    const target = clinic ? (st.statAll ? null : doc.id) : doc.id;
    const { data: s, error } = await sb.rpc('pro_stats', { p_doctor: target, p_days: 30 }); if (error) throw error;
    const per = Object.fromEntries((s.per_day || []).map((x) => [x.day, x.n]));
    const days = Array.from({ length: 44 }, (_, i) => addDays(todayParis(), i - 29)), max = Math.max(1, ...days.map((d) => per[d] || 0));
    const pct = (a, b) => (b ? Math.round((100 * a) / b) + ' %' : '—');
    $('view').innerHTML = `<div class="stack-lg">${clinic ? `<div class="seg"><button aria-pressed="${!st.statAll}" data-sa="0">${esc(doc.name)}</button><button aria-pressed="${!!st.statAll}" data-sa="1">Toute la clinique</button></div>` : ''}
      <div class="grid g4">${[['check', s.done, 'Consultations honorées (30 j)'], ['x', pct(s.no_show, s.done + s.no_show), 'Taux d\'absence'], ['cal', s.cancelled, 'Annulations (30 j)'], ['video', (s.visio_share ?? 0) + ' %', 'Part de visio']].map(([i, v, l]) => `<div class="card kpi"><span class="ic-w">${ic(i)}</span><span class="v">${esc(v ?? 0)}</span><span class="l">${esc(l)}</span></div>`).join('')}</div>
      <section class="card"><header><h2 class="grow">Activité</h2><span class="small muted">30 derniers jours et 14 prochains</span></header>
        <div class="bars" role="img" aria-label="Nombre de rendez-vous par jour">${days.map((d) => `<div class="${d === todayParis() ? 'today' : d > todayParis() ? 'fut' : ''}" style="height:${((per[d] || 0) / max) * 100}%" data-tip="${esc(dayLabel(d))} : ${per[d] || 0} RDV"></div>`).join('')}</div>
        <div class="row small muted" style="justify-content:space-between;margin-top:6px"><span>${esc(dayLabel(days[0]))}</span><span>Aujourd'hui</span><span>${esc(dayLabel(days[days.length - 1]))}</span></div></section>
      <div class="grid g3">${[['RDV à venir', s.upcoming], ['À confirmer', s.pending], ['Remplissage 7 jours', s.fill_7d != null ? s.fill_7d + ' %' : '—']].map(([l, v]) => `<div class="card kpi"><span class="v">${esc(v ?? 0)}</span><span class="l">${esc(l)}</span></div>`).join('')}</div></div>`;
    qsa('[data-sa]').forEach((b) => (b.onclick = () => { st.statAll = b.dataset.sa === '1'; renderStats(); }));
  }

  /* ---------- Assistants (accueil / admin) ---------- */
  async function renderAssistants() {
    const [{ data: ags }, { data: log }] = await Promise.all([sb.from('agent_settings').select('*').order('agent'), sb.from('agent_log').select('*').order('created_at', { ascending: false }).limit(60)]);
    const DESC = { Planification: 'Refuse les doubles réservations et propose les créneaux libérés à la liste d\'attente.', Accueil: 'Trie les demandes de visio par mots-clés (priorité, spécialité).', Rappels: 'Envoie une notification de rappel 24 h avant chaque RDV confirmé.', Visio: 'Suggère un médecin libre et affecte la demande après 3 min sans validation.' };
    $('view').innerHTML = `<div class="stack-lg"><div class="alert">${ic('info')}<span class="small">Ces assistants sont des <b>règles automatiques exécutées par la base</b> (pas d'intelligence artificielle pour l'instant). Les décisions sensibles restent validées par l'équipe.</span></div>
      <div class="grid g2">${(ags || []).map((a) => `<div class="card"><div class="row"><span class="kpi"><span class="ic-w">${ic('bot')}</span></span><b class="grow">${esc(a.agent)}</b><label class="check"><input type="checkbox" data-ag="${esc(a.agent)}" ${a.enabled ? 'checked' : ''}><span>${a.enabled ? 'Actif' : 'En pause'}</span></label></div><p class="small muted" style="margin-top:8px">${esc(DESC[a.agent] || '')}</p></div>`).join('')}</div>
      <section class="card"><h2>Journal</h2><div class="list">${(log || []).map((l) => `<div class="item"><span class="badge blue">${esc(l.agent)}</span><span class="grow small">${esc(l.message)}</span><span class="xs muted">${esc(ago(l.created_at))}</span></div>`).join('') || '<p class="small muted">Aucune activité.</p>'}</div></section></div>`;
    qsa('[data-ag]').forEach((c) => (c.onchange = async () => { const { error } = await sb.from('agent_settings').update({ enabled: c.checked }).eq('agent', c.dataset.ag); if (error) { c.checked = !c.checked; return toast(errMsg(error), true); } c.nextElementSibling.textContent = c.checked ? 'Actif' : 'En pause'; toast(c.dataset.ag + (c.checked ? ' activé' : ' mis en pause')); }));
  }

  /* ---------- Temps réel (canal privé du personnel) ---------- */
  const rerender = debounce(() => { const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || ''); if (!qs('.modal') && !typing && ['jour', 'agenda', 'visio'].includes(view)) render(); refreshCounts(); }, 400);
  sb.channel('pro', { config: { private: true } })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, rerender)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'visio_requests' }, rerender)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => { if (view === 'messages' && myDoc && p.new.doctor_id === myDoc.id && p.new.patient_id === st.thread) addMsg(p.new); })
    .subscribe();

  go(location.hash.slice(1) || 'jour', false);
  refreshCounts();
})();
