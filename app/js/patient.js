/* Espace patient : tableau de bord, rendez-vous, favoris, messagerie, profil. */
(async () => {
  const me = await requireRole(['patient']);
  const uid = me.user.id;
  let view = 'accueil', appts = [], docs = {}, visio = null, apptFilter = 'up', thread = null;

  const reload = { rdv: loadAppts, visio: loadVisio };
  mountHeader({
    me, active: 'patient.html',
    listen: (ch) => ch
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: 'patient_id=eq.' + uid }, async () => { await loadAppts(); if (['accueil', 'rdv'].includes(view)) render(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'visio_requests', filter: 'patient_id=eq.' + uid }, async () => { await loadVisio(); if (view === 'accueil') render(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'patient_id=eq.' + uid }, (p) => { if (view === 'messages' && thread === p.new.doctor_id) appendMsg(p.new); }),
  });
  qsa('[data-i]').forEach((e) => (e.innerHTML = ic(e.dataset.i)));
  $('hello').textContent = 'Bonjour ' + me.profile.full_name.split(' ')[0];

  async function loadDocs(ids) {
    const need = [...new Set(ids)].filter((x) => x && !docs[x]);
    if (!need.length) return;
    const { data } = await sb.from('doctors').select('*').in('id', need);
    (data || []).forEach((d) => (docs[d.id] = d));
  }
  async function loadAppts() {
    const { data, error } = await sb.from('appointments').select('*').eq('patient_id', uid).order('starts_at', { ascending: true }).limit(300);
    if (error) throw error;
    appts = data || []; await loadDocs(appts.map((a) => a.doctor_id));
  }
  async function loadVisio() {
    const { data } = await sb.from('visio_requests').select('*').eq('patient_id', uid).in('status', ['waiting', 'assigned', 'incall']).order('created_at', { ascending: false }).limit(1);
    visio = (data && data[0]) || null;
  }
  const upcoming = () => appts.filter((a) => ['pending', 'confirmed'].includes(a.status) && new Date(a.ends_at) > new Date());
  const past = () => appts.filter((a) => !upcoming().includes(a)).reverse();
  const canJoin = (a) => a.mode === 'visio' && a.status === 'confirmed' && new Date(a.starts_at) - Date.now() < 15 * 60000 && new Date(a.ends_at) > Date.now() - 30 * 60000;

  /* ---------- Navigation ---------- */
  function go(v, push = true) {
    view = ['accueil', 'rdv', 'favoris', 'messages', 'profil'].includes(v) ? v : 'accueil';
    qsa('[role=tab],.tabbar button').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.v === view)));
    if (push) history.replaceState(null, '', '#' + view);
    render();
  }
  qsa('[data-v]').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  window.addEventListener('hashchange', () => go(location.hash.slice(1), false));

  async function render() {
    const v = $('view'); v.classList.remove('view'); void v.offsetWidth; v.classList.add('view');
    try {
      if (view === 'accueil') return renderHome();
      if (view === 'rdv') return renderAppts();
      if (view === 'favoris') return renderFavs();
      if (view === 'messages') return renderMessages();
      if (view === 'profil') return renderProfile();
    } catch (e) { v.innerHTML = `<div class="alert bad">${ic('alert')}<span>${esc(errMsg(e))}</span></div>`; }
  }

  /* ---------- Accueil ---------- */
  function apptCard(a, opts = {}) {
    const d = docs[a.doctor_id] || { name: 'Médecin', specialty: '' };
    const isUp = upcoming().includes(a);
    return `<div class="appt${isUp ? '' : ' past'}" data-a="${a.id}">
      <div class="date"><span>${esc(fmt(a.starts_at, { month: 'short' }))}</span><b>${esc(fmt(a.starts_at, { day: 'numeric' }))}</b><span>${esc(fmtTime(a.starts_at))}</span></div>
      <div class="body"><div class="row" style="gap:8px"><span class="t">${esc(d.name)}</span>${statusBadge(a.status)}${a.mode === 'visio' ? `<span class="badge violet">${ic('video', 'sm')}Visio</span>` : ''}</div>
        <p class="small muted">${esc(d.specialty)} · ${esc(fmtFull(a.starts_at))}</p><p class="small">${esc(a.motif || 'Consultation')}${a.cancel_reason ? ` · <span class="muted">Motif d'annulation : ${esc(a.cancel_reason)}</span>` : ''}</p></div>
      <div class="acts">${isUp ? `
        ${canJoin(a) ? `<a class="btn sm" href="visio.html?appt=${a.id}">${ic('video', 'sm')}Rejoindre</a>` : ''}
        <button class="btn sm sec" data-act="move">${ic('move', 'sm')}Déplacer</button>
        <button class="btn sm ghost" data-act="ics" aria-label="Ajouter à mon agenda">${ic('download', 'sm')}</button>
        <button class="btn sm danger" data-act="cancel">Annuler</button>`
        : `<a class="btn sm sec" href="medecin.html?id=${a.doctor_id}">Reprendre RDV</a>`}</div></div>`;
  }
  function wireAppts(root) {
    qsa('[data-a] [data-act]', root).forEach((b) => (b.onclick = async () => {
      const a = appts.find((x) => x.id === b.closest('[data-a]').dataset.a), d = docs[a.doctor_id];
      if (b.dataset.act === 'ics') return downloadIcs(a, d);
      if (b.dataset.act === 'cancel') {
        const r = await confirmDialog({ title: 'Annuler ce rendez-vous ?', text: `${d.name} · ${fmtFull(a.starts_at)}. Le créneau sera proposé à d'autres patients.`, ok: 'Annuler le RDV', danger: true, reason: true });
        if (!r) return;
        const { error } = await sb.rpc('cancel_appointment', { p_id: a.id, p_reason: typeof r === 'string' ? r : null });
        if (error) return toast(errMsg(error), true);
        toast('Rendez-vous annulé'); await loadAppts(); render(); return;
      }
      if (b.dataset.act === 'move') moveDialog(a, d);
    }));
  }
  function moveDialog(a, d) {
    let pick = null;
    const m = modal({
      title: 'Déplacer le rendez-vous', wide: true,
      body: `<div class="recap">${docAvatar(d)}<div><b>${esc(d.name)}</b><p class="small muted">Actuellement : ${esc(fmtFull(a.starts_at))}</p></div></div>
        ${d.visio ? `<div class="seg" role="radiogroup" aria-label="Type"><label><input type="radio" name="mm" value="cabinet" ${a.mode === 'cabinet' ? 'checked' : ''}><span>Au cabinet</span></label><label><input type="radio" name="mm" value="visio" ${a.mode === 'visio' ? 'checked' : ''}><span>En visio</span></label></div>` : ''}
        <div id="mvPick"></div><p class="small b" id="mvSel" aria-live="polite">Choisissez un nouveau créneau.</p><p class="err" id="mvErr"></p>`,
      foot: `<button class="btn sec" data-close>Annuler</button><button class="btn" id="mvOk" disabled>Confirmer le déplacement</button>`,
    });
    slotPicker(qs('#mvPick', m.el), { doctorId: a.doctor_id, cols: 5, max: 8, onPick: (s) => { pick = s; qs('#mvSel', m.el).textContent = 'Nouveau créneau : ' + fmtFull(s); qs('#mvOk', m.el).disabled = false; } });
    qs('#mvOk', m.el).onclick = (e) => busy(e.currentTarget, async () => {
      const mm = qs('input[name=mm]:checked', m.el);
      const { error } = await sb.rpc('reschedule_appointment', { p_id: a.id, p_start: pick, p_mode: mm ? mm.value : null });
      if (error) { qs('#mvErr', m.el).textContent = errMsg(error); return; }
      m.close(); toast('Rendez-vous déplacé au ' + fmtFull(pick)); await loadAppts(); render();
    });
  }
  async function renderHome() {
    const up = upcoming(), next = up[0], nd = next && docs[next.doctor_id];
    const { data: favs } = await sb.from('favorites').select('doctor_id').limit(6); await loadDocs((favs || []).map((f) => f.doctor_id));
    $('view').innerHTML = `<div class="split"><div class="stack-lg">
      ${next ? `<section class="card next-hero"><p class="small muted">Prochain rendez-vous</p>
        <div class="row" style="margin-top:10px;align-items:flex-start">${docAvatar(nd)}<div class="grow"><h2 style="color:#fff">${esc(fmtFull(next.starts_at))}</h2><p class="muted">${esc(nd.name)} · ${esc(nd.specialty)} · ${next.mode === 'visio' ? 'Téléconsultation' : esc([nd.address, nd.city].filter(Boolean).join(', ') || 'Au cabinet')}</p>${next.status === 'pending' ? '<p class="small" style="margin-top:6px">En attente de confirmation par le médecin.</p>' : ''}</div></div>
        <div class="row" style="margin-top:16px">${canJoin(next) ? `<a class="btn sec" href="visio.html?appt=${next.id}">${ic('video')}Rejoindre la visio</a>` : next.mode === 'visio' ? '<span class="small muted">Le bouton « Rejoindre » apparaît 15 min avant.</span>' : ''}<button class="btn sec" id="nIcs">${ic('download')}Ajouter à mon agenda</button><button class="btn ghost" style="color:#fff" data-goto="rdv">Gérer</button></div></section>`
        : `<section class="card">${emptyState('cal', 'Aucun rendez-vous à venir', 'Trouvez un médecin et réservez en quelques clics.', '<a class="btn" href="index.html">Prendre rendez-vous</a>')}</section>`}
      <section class="card"><header><h2 class="grow">Besoin d'un médecin maintenant ?</h2><span class="badge violet">${ic('video', 'sm')}Visio à la demande · gratuite</span></header>
        <div id="visioBox"></div></section>
      ${up.length > 1 ? `<section class="card"><header><h2 class="grow">Ensuite</h2><button class="link small" data-goto="rdv">Tout voir</button></header><div class="stack">${up.slice(1, 4).map((a) => apptCard(a)).join('')}</div></section>` : ''}
    </div><aside class="stack-lg">
      <section class="card"><h2>Raccourcis</h2><div class="list">
        <a class="item" href="index.html"><span class="kpi"><span class="ic-w">${ic('search')}</span></span><span class="grow"><span class="t">Trouver un médecin</span><br><span class="s">Par spécialité, nom ou ville</span></span>${ic('chevR')}</a>
        <button class="item link" style="width:100%;text-align:left;color:inherit" data-goto="messages"><span class="kpi"><span class="ic-w">${ic('msg')}</span></span><span class="grow"><span class="t">Écrire à un médecin</span><br><span class="s">Messagerie avec vos médecins</span></span>${ic('chevR')}</button>
        <button class="item link" style="width:100%;text-align:left;color:inherit" data-goto="rdv"><span class="kpi"><span class="ic-w">${ic('clock')}</span></span><span class="grow"><span class="t">Historique</span><br><span class="s">${past().length} consultation(s) passée(s) ou annulée(s)</span></span>${ic('chevR')}</button>
      </div></section>
      <section class="card"><header><h2 class="grow">Mes médecins</h2><button class="link small" data-goto="favoris">Tout voir</button></header>
        ${(favs || []).length ? `<div class="list">${favs.map((f) => docs[f.doctor_id]).filter(Boolean).map((d) => `<a class="item" href="medecin.html?id=${d.id}">${docAvatar(d)}<span class="grow"><span class="t">${esc(d.name)}</span><br><span class="s">${esc(d.specialty)}</span></span>${ic('chevR')}</a>`).join('')}</div>` : '<p class="small muted">Ajoutez des médecins en favoris avec le cœur sur leur profil.</p>'}</section>
    </aside></div>`;
    qsa('[data-goto]').forEach((b) => (b.onclick = () => go(b.dataset.goto)));
    const ni = $('nIcs'); if (ni) ni.onclick = () => downloadIcs(next, nd);
    renderVisio();
  }
  function renderVisio() {
    const box = $('visioBox'); if (!box) return;
    if (visio) {
      box.innerHTML = `<div class="alert ${visio.status === 'waiting' ? 'warn' : ''}">${ic(visio.status === 'waiting' ? 'clock' : 'video')}<div class="grow"><b>${visio.status === 'waiting' ? 'Vous êtes dans la file d\'attente' : 'Un médecin vous attend'}</b><p class="small">« ${esc(visio.reason)} » · ${statusBadge(visio.status)}${visio.triage_note ? ' · ' + esc(visio.triage_note) : ''}</p></div></div>
        <div class="row" style="margin-top:12px"><a class="btn" href="visio.html?req=${visio.id}">${ic('video')}Ouvrir la salle d'attente</a>${visio.status !== 'incall' ? '<button class="btn danger" id="vCancel">Annuler la demande</button>' : ''}</div>`;
      const c = $('vCancel'); if (c) c.onclick = async () => { if (!(await confirmDialog({ title: 'Annuler la demande de visio ?', text: 'Vous quitterez la file d\'attente.', ok: 'Annuler la demande', danger: true }))) return; const { error } = await sb.from('visio_requests').update({ status: 'cancelled' }).eq('id', visio.id); if (error) return toast(errMsg(error), true); toast('Demande annulée'); await loadVisio(); renderVisio(); };
      return;
    }
    box.innerHTML = `<p class="small muted">Décrivez votre besoin : un médecin disponible vous rejoint en vidéo. En cas d'urgence vitale, appelez la Protection civile au <b>14</b>.</p>
      <form id="vForm" class="stack" style="margin-top:12px"><div class="field"><label for="vReason">Motif</label><textarea class="textarea" id="vReason" maxlength="500" placeholder="Ex. fièvre depuis hier chez mon enfant de 4 ans" required></textarea></div>
      <div class="row">${['Fièvre', 'Mal de gorge', 'Renouvellement d\'ordonnance', 'Problème de peau'].map((t) => `<button type="button" class="chip" data-r="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <p class="err" id="vErr"></p><button class="btn" type="submit" id="vBtn">${ic('video')}Demander une visio maintenant</button></form>`;
    qsa('[data-r]', box).forEach((c) => (c.onclick = () => { const t = $('vReason'); t.value = (t.value ? t.value + ', ' : '') + c.dataset.r.toLowerCase(); t.focus(); }));
    $('vForm').onsubmit = (e) => { e.preventDefault(); busy($('vBtn'), async () => {
      const reason = $('vReason').value.trim(); if (reason.length < 3) { $('vErr').textContent = 'Décrivez votre motif en quelques mots.'; return; }
      const { data, error } = await sb.from('visio_requests').insert({ patient_id: uid, reason }).select().single();
      if (error) { $('vErr').textContent = /unique|duplicate/.test(error.message) ? 'Vous avez déjà une demande en cours.' : errMsg(error); return; }
      location.href = 'visio.html?req=' + data.id;
    }); };
  }

  /* ---------- Rendez-vous ---------- */
  function renderAppts() {
    const list = apptFilter === 'up' ? upcoming() : past();
    $('view').innerHTML = `<div class="row" style="margin-bottom:16px"><div class="seg" role="tablist"><button role="tab" aria-pressed="${apptFilter === 'up'}" data-f="up">À venir (${upcoming().length})</button><button role="tab" aria-pressed="${apptFilter === 'past'}" data-f="past">Passés et annulés (${past().length})</button></div></div>
      <div class="stack" id="aList">${list.length ? list.map((a) => apptCard(a)).join('') : `<div class="card">${apptFilter === 'up' ? emptyState('cal', 'Aucun rendez-vous à venir', '', '<a class="btn" href="index.html">Prendre rendez-vous</a>') : emptyState('clock', 'Pas encore d\'historique')}</div>`}</div>`;
    qsa('[data-f]').forEach((b) => (b.onclick = () => { apptFilter = b.dataset.f; renderAppts(); }));
    wireAppts($('aList'));
  }

  /* ---------- Favoris ---------- */
  async function renderFavs() {
    $('view').innerHTML = `<div class="grid g3">${skeleton(3)}</div>`;
    const { data: favs, error } = await sb.from('favorites').select('doctor_id,created_at').order('created_at', { ascending: false });
    if (error) throw error;
    await loadDocs((favs || []).map((f) => f.doctor_id));
    const seen = [...new Set(appts.map((a) => a.doctor_id))].filter((id) => !(favs || []).some((f) => f.doctor_id === id));
    const tile = (d, isFav) => `<div class="card hover stack"><div class="row">${docAvatar(d)}<div class="grow"><b>${esc(d.name)}</b><p class="small muted">${esc(d.specialty)}</p></div>${isFav ? `<button class="fav" aria-pressed="true" data-unfav="${d.id}" aria-label="Retirer des favoris">${ic('heart')}</button>` : ''}</div>
      <p class="small muted">${ic('pin', 'sm')} ${esc([d.address, d.city].filter(Boolean).join(', ') || 'Clinique Lumen')}</p><div class="row"><a class="btn sm" href="medecin.html?id=${d.id}">Prendre RDV</a><button class="btn sm sec" data-write="${d.id}">${ic('msg', 'sm')}Écrire</button></div></div>`;
    $('view').innerHTML = `<h2 style="margin-bottom:12px">Favoris</h2>${(favs || []).length ? `<div class="grid g3">${favs.map((f) => docs[f.doctor_id]).filter(Boolean).map((d) => tile(d, true)).join('')}</div>` : `<div class="card">${emptyState('heart', 'Aucun favori', 'Ajoutez un médecin en favori depuis son profil pour le retrouver ici.', '<a class="btn" href="index.html">Trouver un médecin</a>')}</div>`}
      ${seen.length ? `<h2 style="margin:28px 0 12px">Médecins déjà consultés</h2><div class="grid g3">${seen.map((id) => docs[id]).filter(Boolean).map((d) => tile(d, false)).join('')}</div>` : ''}`;
    qsa('[data-unfav]').forEach((b) => (b.onclick = async () => { const { error: e } = await sb.from('favorites').delete().eq('doctor_id', b.dataset.unfav).eq('patient_id', uid); if (e) return toast(errMsg(e), true); toast('Retiré de vos favoris'); renderFavs(); }));
    qsa('[data-write]').forEach((b) => (b.onclick = () => { thread = b.dataset.write; go('messages'); }));
  }

  /* ---------- Messagerie ---------- */
  async function renderMessages() {
    $('view').innerHTML = `<div class="card inbox"><div class="threads" id="threads">${skeleton(4, 'line')}</div><div class="conv" id="conv"></div></div>`;
    const { data: th, error } = await sb.rpc('patient_threads');
    if (error) throw error;
    const { data: favs } = await sb.from('favorites').select('doctor_id');
    const ids = [...new Set([...(th || []).map((t) => t.doctor_id), ...(favs || []).map((f) => f.doctor_id), ...(thread ? [thread] : [])])];
    await loadDocs(ids);
    if (!ids.length) { $('view').innerHTML = `<div class="card">${emptyState('msg', 'Aucune conversation', 'Vous pourrez écrire aux médecins que vous avez consultés ou mis en favoris.', '<a class="btn" href="index.html">Trouver un médecin</a>')}</div>`; return; }
    if (!thread) thread = ids[0];
    const last = Object.fromEntries((th || []).map((t) => [t.doctor_id, t]));
    $('threads').innerHTML = ids.filter((id) => docs[id]).map((id) => `<button class="th" data-t="${id}" aria-selected="${id === thread}">${docAvatar(docs[id], '')}<span class="grow" style="min-width:0"><b>${esc(docs[id].name)}</b><p>${esc(last[id] && last[id].last_body ? last[id].last_body : docs[id].specialty)}</p></span></button>`).join('');
    qsa('.th').forEach((b) => (b.onclick = () => { thread = b.dataset.t; qsa('.th').forEach((x) => x.setAttribute('aria-selected', String(x === b))); openThread(); }));
    openThread();
  }
  async function openThread() {
    const d = docs[thread];
    $('conv').innerHTML = `<header>${docAvatar(d, '')}<div class="grow"><b>${esc(d.name)}</b><p class="small muted">${esc(d.specialty)}</p></div><a class="btn sm sec" href="medecin.html?id=${d.id}">Prendre RDV</a></header>
      <div class="msgs" id="msgs" aria-live="polite">${skeleton(3, 'line')}</div>
      <form class="composer" id="mForm"><label class="sr" for="mIn">Votre message</label><textarea class="textarea" id="mIn" maxlength="2000" placeholder="Écrire à ${esc(d.name)}…" rows="1"></textarea><button class="btn" type="submit" aria-label="Envoyer">${ic('send')}</button></form>
      <p class="hint" style="padding:0 14px 12px">Messagerie non urgente. Pas de données de santé réelles en version de démonstration.</p>`;
    const { data } = await sb.from('messages').select('*').eq('patient_id', uid).eq('doctor_id', thread).order('created_at').limit(300);
    $('msgs').innerHTML = (data || []).length ? '' : `<p class="small muted" style="text-align:center;margin:auto">Écrivez votre premier message à ${esc(d.name)}.</p>`;
    (data || []).forEach(appendMsg);
    $('mIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('mForm').requestSubmit(); } });
    $('mForm').onsubmit = async (e) => {
      e.preventDefault(); const body = $('mIn').value.trim(); if (!body) return;
      $('mIn').value = '';
      const { data: m, error } = await sb.from('messages').insert({ patient_id: uid, doctor_id: thread, sender_id: uid, body }).select().single();
      if (error) { $('mIn').value = body; toast(errMsg(error), true); return; }
      appendMsg(m);
    };
  }
  function appendMsg(m) {
    const box = $('msgs'); if (!box || qs(`[data-m="${m.id}"]`, box)) return;
    const empty = qs('p.muted', box); if (empty) empty.remove();
    box.insertAdjacentHTML('beforeend', `<div class="bub${m.sender_id === uid ? ' mine' : ''}" data-m="${m.id}">${esc(m.body)}<time>${esc(fmtShort(m.created_at))} ${esc(fmtTime(m.created_at))}</time></div>`);
    box.scrollTop = box.scrollHeight;
  }

  /* ---------- Profil ---------- */
  function renderProfile() {
    const p = me.profile;
    $('view').innerHTML = `<div class="split"><div class="stack-lg">
      <form class="card stack" id="pForm" novalidate><h2>Informations personnelles</h2>
        <div class="form-grid">
          <div class="field full"><label for="pName">Nom complet</label><input class="input" id="pName" value="${esc(p.full_name)}" maxlength="80" required autocomplete="name"></div>
          <div class="field"><label for="pPhone">Téléphone</label><input class="input" id="pPhone" type="tel" value="${esc(p.phone || '')}" maxlength="20" autocomplete="tel"></div>
          <div class="field"><label for="pBirth">Date de naissance</label><input class="input" id="pBirth" type="date" value="${esc(p.birth_date || '')}" max="${todayParis()}"></div>
          <div class="field full"><label for="pAddr">Adresse</label><input class="input" id="pAddr" value="${esc(p.address || '')}" maxlength="160" autocomplete="street-address"></div>
          <div class="field"><label for="pCity">Ville</label><input class="input" id="pCity" value="${esc(p.city || '')}" maxlength="80" autocomplete="address-level2"></div>
          <div class="field"><label>E-mail</label><input class="input" value="${esc(me.user.email)}" disabled></div>
        </div><p class="err" id="pErr"></p><div class="row"><button class="btn" id="pSave">Enregistrer</button></div></form>
      <form class="card stack" id="pwForm" novalidate><h2>Mot de passe</h2><div class="field"><label for="pw1">Nouveau mot de passe</label><input class="input" id="pw1" type="password" autocomplete="new-password" minlength="8"><span class="hint">8 caractères minimum, avec une lettre et un chiffre.</span></div><p class="err" id="pwErr"></p><div class="row"><button class="btn sec" id="pwBtn">Changer le mot de passe</button></div></form>
    </div><aside class="stack-lg">
      <section class="card stack"><h2>Mes données</h2><p class="small muted">Vos données ne sont visibles que par vous et par les médecins avec qui vous avez un rendez-vous ou un échange. Les droits d'accès sont vérifiés par la base de données.</p>
        <button class="btn sec" id="export">${ic('download')}Télécharger mes données (JSON)</button></section>
      <section class="card stack"><h2>Session</h2><button class="btn danger" id="out2">${ic('out')}Se déconnecter</button></section>
    </aside></div>`;
    $('pForm').onsubmit = (e) => { e.preventDefault(); busy($('pSave'), async () => {
      const v = { full_name: $('pName').value.trim(), phone: $('pPhone').value.trim() || null, birth_date: $('pBirth').value || null, address: $('pAddr').value.trim() || null, city: $('pCity').value.trim() || null };
      if (v.full_name.length < 2) { $('pErr').textContent = 'Indiquez votre nom.'; $('pName').setAttribute('aria-invalid', 'true'); return; }
      if (v.phone && !/^[+0-9 ().-]{6,20}$/.test(v.phone)) { $('pErr').textContent = 'Numéro de téléphone invalide.'; $('pPhone').setAttribute('aria-invalid', 'true'); return; }
      const { data, error } = await sb.from('profiles').update(v).eq('id', uid).select().single();
      if (error) { $('pErr').textContent = errMsg(error); return; }
      me.profile = data; $('pErr').textContent = ''; qsa('[aria-invalid]').forEach((x) => x.setAttribute('aria-invalid', 'false')); toast('Profil enregistré');
    }); };
    $('pwForm').onsubmit = (e) => { e.preventDefault(); busy($('pwBtn'), async () => {
      const pw = $('pw1').value; if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) { $('pwErr').textContent = '8 caractères minimum, avec une lettre et un chiffre.'; return; }
      const { error } = await sb.auth.updateUser({ password: pw }); if (error) { $('pwErr').textContent = errMsg(error); return; }
      $('pw1').value = ''; $('pwErr').textContent = ''; toast('Mot de passe modifié');
    }); };
    $('export').onclick = (e) => busy(e.currentTarget, async () => {
      const { data, error } = await sb.rpc('my_data_export'); if (error) return toast(errMsg(error), true);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const l = document.createElement('a'); l.href = url; l.download = 'mes-donnees-clinique-lumen.json'; l.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $('out2').onclick = logout;
  }

  /* ---------- Démarrage ---------- */
  $('view').innerHTML = `<div class="split"><div class="stack-lg">${skeleton(2)}</div><div class="stack-lg">${skeleton(1)}</div></div>`;
  try { await Promise.all([loadAppts(), loadVisio()]); } catch (e) { $('view').innerHTML = `<div class="alert bad">${ic('alert')}<span>${esc(errMsg(e))}</span></div>`; return; }
  go(location.hash.slice(1) || 'accueil', false);
  setInterval(() => { const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || ''); if ((view === 'accueil' || view === 'rdv') && !typing && !qs('.modal')) render(); }, 60000); // le bouton « Rejoindre » apparaît à l'heure
})();
