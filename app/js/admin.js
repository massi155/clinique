/* Administration : utilisateurs, validation des professionnels, médecins, spécialités, RDV, signalements, journal. */
(async () => {
  const me = await requireRole(['admin']);
  mountHeader({ me, active: 'admin.html' });
  $('title').textContent = 'Administration';
  $('sub').textContent = 'Vue globale de la plateforme. Toutes les actions sont vérifiées par la base et enregistrées dans le journal.';
  let view = 'vue';
  const st = { uq: '', ur: '', us: '', aFrom: todayParis(), aDays: 7, aDoc: '' };
  const SECTIONS = [['vue', 'Vue globale', 'chart'], ['users', 'Utilisateurs', 'users'], ['medecins', 'Médecins', 'steth'], ['specialites', 'Spécialités', 'list'], ['rdv', 'Rendez-vous', 'cal'], ['signalements', 'Signalements', 'flag'], ['journal', 'Journal', 'shield']];
  $('side').innerHTML = SECTIONS.map(([k, l, i]) => `<button role="tab" data-v="${k}" aria-selected="false">${ic(i)}${esc(l)}<span class="count" data-c="${k}" hidden></span></button>`).join('');
  qsa('#side [data-v]').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  function go(v, push = true) {
    view = SECTIONS.some((s) => s[0] === v) ? v : 'vue';
    qsa('#side [data-v]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === view)));
    if (push) history.replaceState(null, '', '#' + view);
    render();
  }
  window.addEventListener('hashchange', () => go(location.hash.slice(1), false));
  async function render() {
    const v = $('view'); v.classList.remove('view'); void v.offsetWidth; v.classList.add('view');
    v.innerHTML = `<div class="stack-lg">${skeleton(2)}</div>`;
    try { await ({ vue: renderOverview, users: renderUsers, medecins: renderDoctors, specialites: renderSpecialties, rdv: renderAppts, signalements: renderReports, journal: renderAudit })[view](); }
    catch (e) { v.innerHTML = `<div class="alert bad">${ic('alert')}<span>${esc(errMsg(e))}</span></div>`; }
  }
  const count = (k, n) => { const el = qs(`[data-c="${k}"]`); if (el) { el.hidden = !n; el.textContent = n; } };

  /* ---------- Vue globale ---------- */
  async function renderOverview() {
    const { data: o, error } = await sb.rpc('admin_overview'); if (error) throw error;
    count('users', o.pending); count('signalements', o.reports_open);
    const u = o.users || {};
    $('view').innerHTML = `<div class="stack-lg">
      ${o.pending ? `<div class="alert warn">${ic('shield')}<span class="grow"><b>${o.pending} compte(s) professionnel(s) en attente de validation.</b></span><button class="btn sm" id="toPending">Valider</button></div>` : ''}
      <div class="grid g4">${[['users', u.patient || 0, 'Patients'], ['steth', `${o.doctors_published}/${o.doctors}`, 'Médecins publiés'], ['cal', o.appts_today, 'RDV aujourd\'hui'], ['clock', o.appts_7d, 'RDV sur 7 jours']].map(([i, v, l]) => `<div class="card kpi"><span class="ic-w">${ic(i)}</span><span class="v">${esc(v)}</span><span class="l">${esc(l)}</span></div>`).join('')}</div>
      <div class="grid g4">${[['RDV passés (30 j)', o.appts_30d_past], ['Taux d\'annulation (30 j)', o.cancel_rate_30d != null ? o.cancel_rate_30d + ' %' : '—'], ['Inscriptions (7 j)', o.signups_7d], ['Signalements ouverts', o.reports_open]].map(([l, v]) => `<div class="card kpi"><span class="v">${esc(v ?? 0)}</span><span class="l">${esc(l)}</span></div>`).join('')}</div>
      <section class="card"><h2>Comptes par rôle</h2><div class="row" style="margin-top:12px">${Object.entries(ROLE).map(([k, l]) => `<span class="badge blue">${esc(l)} : ${u[k] || 0}</span>`).join('')}${o.suspended ? `<span class="badge red">Suspendus : ${o.suspended}</span>` : ''}</div></section>
      <section class="card"><h2>Rôles et permissions</h2><div class="table-wrap" style="margin-top:12px"><table class="t"><thead><tr><th>Action</th><th>Patient</th><th>Médecin</th><th>Accueil</th><th>Admin</th></tr></thead><tbody>
        ${[['Réserver, déplacer, annuler ses RDV', 1, 0, 0, 0], ['Voir ses propres patients et leur historique', 0, 1, 1, 1], ['Voir l\'agenda de tous les médecins', 0, 0, 1, 1], ['Modifier son profil et ses horaires', 0, 1, 1, 1], ['Modifier le profil d\'un autre médecin', 0, 0, 1, 1], ['Régler les assistants automatiques', 0, 0, 1, 1], ['Valider / suspendre des comptes, changer les rôles', 0, 0, 0, 1], ['Publier un médecin, gérer les spécialités', 0, 0, 0, 1], ['Lire le journal d\'administration', 0, 0, 0, 1]].map(([l, ...r]) => `<tr><td>${esc(l)}</td>${r.map((x) => `<td>${x ? `<span class="badge green">${ic('check', 'sm')}</span>` : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div><p class="hint" style="margin-top:8px">Un compte médecin ou accueil « en attente » n'a accès à aucune donnée tant qu'il n'est pas validé. Ces règles sont appliquées par la base de données (RLS et fonctions sécurisées), pas seulement par l'interface.</p></section></div>`;
    const tp = $('toPending'); if (tp) tp.onclick = () => { st.us = 'pending'; go('users'); };
  }

  /* ---------- Utilisateurs ---------- */
  async function renderUsers() {
    $('view').innerHTML = `<div class="row" style="margin-bottom:14px"><input class="input" id="uq" type="search" placeholder="Nom ou e-mail…" value="${esc(st.uq)}" style="max-width:320px" aria-label="Rechercher un utilisateur">
      <select class="select" id="ur" style="width:auto" aria-label="Rôle"><option value="">Tous les rôles</option>${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${st.ur === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select class="select" id="us" style="width:auto" aria-label="Statut"><option value="">Tous les statuts</option><option value="pending" ${st.us === 'pending' ? 'selected' : ''}>En attente</option><option value="active" ${st.us === 'active' ? 'selected' : ''}>Actifs</option><option value="suspended" ${st.us === 'suspended' ? 'selected' : ''}>Suspendus</option></select></div><div id="uTable">${skeleton(1)}</div>`;
    const load = async () => {
      const { data, error } = await sb.rpc('admin_users', { p_search: st.uq || null, p_role: st.ur || null, p_status: st.us || null });
      if (error) { $('uTable').innerHTML = `<p class="err">${esc(errMsg(error))}</p>`; return; }
      count('users', (data || []).filter((u) => u.status === 'pending').length || null);
      $('uTable').innerHTML = (data || []).length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Statut</th><th>Fiche médecin</th><th>Inscrit</th><th>Dernière connexion</th><th></th></tr></thead><tbody>${data.map((u) => `<tr>
        <td><span class="row" style="gap:10px">${avatar(u.full_name)}<span><b>${esc(u.full_name)}</b><br><span class="xs muted">${esc(u.email)}</span></span></span></td>
        <td>${esc(ROLE[u.role])}</td><td>${u.status === 'pending' ? '<span class="badge amber"><i></i>En attente</span>' : statusBadge(u.status)}</td><td>${esc(u.doctor_name || '—')}</td>
        <td class="small">${esc(fmtShort(u.created_at))}</td><td class="small">${u.last_sign_in_at ? esc(ago(u.last_sign_in_at)) : '—'}</td>
        <td><div class="row" style="justify-content:flex-end;gap:6px">${u.status === 'pending' ? `<button class="btn sm ok" data-ok="${u.id}">Valider</button>` : ''}<button class="btn sm sec" data-ed="${u.id}">Modifier</button></div></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${emptyState('users', 'Aucun utilisateur trouvé')}</div>`;
      qsa('[data-ok]').forEach((b) => (b.onclick = () => busy(b, async () => {
        const u = data.find((x) => x.id === b.dataset.ok);
        const { error: e } = await sb.rpc('admin_set_user', { p_id: u.id, p_role: u.role, p_status: 'active' }); if (e) return toast(errMsg(e), true);
        if (u.doctor_id) await sb.rpc('admin_set_doctor', { p_id: u.doctor_id, p_published: true, p_unlink: false });
        toast(u.full_name + ' est validé(e)' + (u.doctor_id ? ' et son profil est publié' : '')); load();
      })));
      qsa('[data-ed]').forEach((b) => (b.onclick = () => editUser(data.find((x) => x.id === b.dataset.ed), load)));
    };
    $('uq').oninput = debounce((e) => { st.uq = e.target.value.trim(); load(); }, 250);
    $('ur').onchange = (e) => { st.ur = e.target.value; load(); }; $('us').onchange = (e) => { st.us = e.target.value; load(); };
    load();
  }
  function editUser(u, done) {
    const self = u.id === me.user.id;
    const m = modal({ title: 'Modifier · ' + esc(u.full_name), body: `<p class="small muted">${esc(u.email)}${u.doctor_name ? ' · Fiche : ' + esc(u.doctor_name) : ''}</p>
      <div class="form-grid"><div class="field"><label for="eRole">Rôle</label><select class="select" id="eRole" ${self ? 'disabled' : ''}>${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="eStatus">Statut</label><select class="select" id="eStatus" ${self ? 'disabled' : ''}><option value="active" ${u.status === 'active' ? 'selected' : ''}>Actif</option><option value="pending" ${u.status === 'pending' ? 'selected' : ''}>En attente</option><option value="suspended" ${u.status === 'suspended' ? 'selected' : ''}>Suspendu</option></select></div></div>
      ${self ? '<div class="alert warn">Vous ne pouvez pas modifier votre propre rôle ni votre statut.</div>' : '<div class="alert">Un compte suspendu ne peut plus se connecter à l\'application. Les changements sont enregistrés dans le journal.</div>'}<p class="err" id="eErr"></p>`,
      foot: `<button class="btn sec" data-close>Annuler</button><button class="btn" id="eOk" ${self ? 'disabled' : ''}>Enregistrer</button>` });
    qs('#eOk', m.el).onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('admin_set_user', { p_id: u.id, p_role: qs('#eRole', m.el).value, p_status: qs('#eStatus', m.el).value });
      if (error) { qs('#eErr', m.el).textContent = errMsg(error); return; }
      m.close(); toast('Utilisateur mis à jour'); done();
    });
  }

  /* ---------- Médecins ---------- */
  async function renderDoctors() {
    const { data, error } = await sb.from('doctors').select('*').order('name'); if (error) throw error;
    $('view').innerHTML = `<div class="table-wrap"><table class="t"><thead><tr><th>Médecin</th><th>Ville</th><th>Tarif</th><th>Compte</th><th>Visibilité</th><th></th></tr></thead><tbody>${(data || []).map((d) => `<tr>
      <td><span class="row" style="gap:10px">${docAvatar(d, '')}<span><a href="medecin.html?id=${d.id}" target="_blank" rel="noopener"><b>${esc(d.name)}</b></a><br><span class="xs muted">${esc(d.specialty)}</span></span></span></td>
      <td>${esc(d.city || '—')}</td><td>${euro(d.price_cabinet)}</td><td>${d.user_id ? '<span class="badge blue">Rattachée</span>' : '<span class="badge">Sans compte</span>'}</td>
      <td>${d.published ? '<span class="badge green"><i></i>Publié</span>' : '<span class="badge amber"><i></i>Masqué</span>'}</td>
      <td><div class="row" style="justify-content:flex-end;gap:6px"><button class="btn sm ${d.published ? 'sec' : 'ok'}" data-pub="${d.id}" data-on="${d.published ? 0 : 1}">${d.published ? 'Masquer' : 'Publier'}</button>${d.user_id ? `<button class="btn sm danger" data-unl="${d.id}">Détacher le compte</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>
      <p class="hint" style="margin-top:10px">Un médecin masqué n'apparaît plus dans la recherche et ne peut plus être réservé ; ses rendez-vous existants sont conservés. Les fiches de démonstration (adresses, tarifs) sont fictives.</p>`;
    qsa('[data-pub]').forEach((b) => (b.onclick = () => busy(b, async () => { const { error: e } = await sb.rpc('admin_set_doctor', { p_id: b.dataset.pub, p_published: b.dataset.on === '1', p_unlink: false }); if (e) return toast(errMsg(e), true); toast(b.dataset.on === '1' ? 'Médecin publié' : 'Médecin masqué'); renderDoctors(); })));
    qsa('[data-unl]').forEach((b) => (b.onclick = async () => { if (!(await confirmDialog({ title: 'Détacher le compte ?', text: 'Le compte utilisateur ne pourra plus gérer cette fiche médecin.', ok: 'Détacher', danger: true }))) return; const d = data.find((x) => x.id === b.dataset.unl); const { error: e } = await sb.rpc('admin_set_doctor', { p_id: d.id, p_published: d.published, p_unlink: true }); if (e) return toast(errMsg(e), true); toast('Compte détaché'); renderDoctors(); }));
  }

  /* ---------- Spécialités ---------- */
  async function renderSpecialties() {
    const [{ data: spes, error }, { data: docs }] = await Promise.all([sb.from('specialties').select('*').order('name'), sb.from('doctors').select('specialty')]);
    if (error) throw error;
    const used = {}; (docs || []).forEach((d) => (used[d.specialty] = (used[d.specialty] || 0) + 1));
    $('view').innerHTML = `<section class="card"><form class="row" id="spForm"><label class="sr" for="spName">Nouvelle spécialité</label><input class="input grow" id="spName" maxlength="60" placeholder="Nouvelle spécialité (ex. Rhumatologue)" style="max-width:380px"><button class="btn">${ic('plus', 'sm')}Ajouter</button></form><p class="err" id="spErr"></p>
      <div class="list" style="margin-top:8px">${(spes || []).map((s) => `<div class="item"><span class="grow"><span class="t">${esc(s.name)}</span><br><span class="s">${used[s.name] || 0} médecin(s)</span></span><button class="btn sm danger" data-rm="${s.id}" ${used[s.name] ? 'disabled title="Utilisée par des médecins"' : ''} aria-label="Supprimer ${esc(s.name)}">${ic('trash', 'sm')}</button></div>`).join('')}</div></section>`;
    $('spForm').onsubmit = async (e) => { e.preventDefault(); const n = $('spName').value.trim(); if (n.length < 3) { $('spErr').textContent = 'Nom trop court.'; return; } const { error: er } = await sb.from('specialties').insert({ name: n }); if (er) { $('spErr').textContent = errMsg(er); return; } toast('Spécialité ajoutée'); renderSpecialties(); };
    qsa('[data-rm]').forEach((b) => (b.onclick = async () => { if (!(await confirmDialog({ title: 'Supprimer cette spécialité ?', text: 'Elle ne sera plus proposée dans la recherche.', ok: 'Supprimer', danger: true }))) return; const { error: er } = await sb.from('specialties').delete().eq('id', b.dataset.rm); if (er) return toast(errMsg(er), true); toast('Spécialité supprimée'); renderSpecialties(); }));
  }

  /* ---------- Rendez-vous ---------- */
  async function renderAppts() {
    const { data: docs } = await sb.from('doctors').select('id,name').order('name');
    $('view').innerHTML = `<div class="row" style="margin-bottom:14px"><label class="lbl" for="aFrom">À partir du</label><input class="input" type="date" id="aFrom" value="${st.aFrom}" style="width:auto">
      <select class="select" id="aDays" style="width:auto" aria-label="Période">${[[1, '1 jour'], [7, '7 jours'], [30, '30 jours'], [60, '60 jours']].map(([v, l]) => `<option value="${v}" ${st.aDays === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select class="select" id="aDoc" style="width:auto" aria-label="Médecin"><option value="">Tous les médecins</option>${(docs || []).map((d) => `<option value="${d.id}" ${st.aDoc === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div><div id="aTable">${skeleton(1)}</div>`;
    const name = Object.fromEntries((docs || []).map((d) => [d.id, d.name]));
    const load = async () => {
      const { data, error } = await sb.rpc('pro_appointments', { p_from: parisToUtc(st.aFrom).toISOString(), p_to: parisToUtc(addDays(st.aFrom, st.aDays)).toISOString(), p_doctor: st.aDoc || null });
      if (error) { $('aTable').innerHTML = `<p class="err">${esc(errMsg(error))}</p>`; return; }
      $('aTable').innerHTML = (data || []).length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Patient</th><th>Médecin</th><th>Motif</th><th>Type</th><th>Statut</th><th></th></tr></thead><tbody>${data.map((a) => `<tr><td>${esc(fmtShort(a.starts_at))} ${esc(fmtTime(a.starts_at))}</td><td>${esc(a.patient_name)}</td><td>${esc(name[a.doctor_id] || '')}</td><td class="small">${esc(a.motif || '')}</td><td>${a.mode === 'visio' ? 'Visio' : 'Cabinet'}</td><td>${statusBadge(a.status)}</td>
        <td>${['pending', 'confirmed'].includes(a.status) && new Date(a.starts_at) > new Date() ? `<button class="btn sm danger" data-c="${a.id}">Annuler</button>` : ''}</td></tr>`).join('')}</tbody></table></div><p class="hint" style="margin-top:8px">${data.length} rendez-vous.</p>` : `<div class="card">${emptyState('cal', 'Aucun rendez-vous sur cette période')}</div>`;
      qsa('[data-c]').forEach((b) => (b.onclick = async () => { const r = await confirmDialog({ title: 'Annuler ce rendez-vous ?', text: 'Le patient et le médecin seront prévenus.', ok: 'Annuler le RDV', danger: true, reason: true }); if (!r) return; const { error: e } = await sb.rpc('cancel_appointment', { p_id: b.dataset.c, p_reason: typeof r === 'string' ? r : null }); if (e) return toast(errMsg(e), true); toast('Rendez-vous annulé'); load(); }));
    };
    $('aFrom').onchange = (e) => { st.aFrom = e.target.value || todayParis(); load(); };
    $('aDays').onchange = (e) => { st.aDays = +e.target.value; load(); };
    $('aDoc').onchange = (e) => { st.aDoc = e.target.value; load(); };
    load();
  }

  /* ---------- Signalements ---------- */
  async function renderReports() {
    const { data, error } = await sb.rpc('admin_reports'); if (error) throw error;
    count('signalements', (data || []).filter((r) => r.status === 'open').length);
    $('view').innerHTML = (data || []).length ? `<div class="stack">${data.map((r) => `<div class="card"><div class="row">${statusBadge(r.status)}<b class="grow">${esc(r.target_label || r.target_type)}</b><span class="xs muted">${esc(r.reporter || 'Utilisateur supprimé')} · ${esc(ago(r.created_at))}</span></div>
      <p style="margin-top:10px;white-space:pre-line">${esc(r.reason)}</p>${r.resolution ? `<p class="small muted" style="margin-top:6px">Décision : ${esc(r.resolution)}</p>` : ''}
      ${r.status === 'open' ? `<div class="row" style="margin-top:12px">${r.target_type === 'doctor' ? `<a class="btn sm sec" href="medecin.html?id=${r.target_id}" target="_blank" rel="noopener">Voir le profil</a>` : ''}<span class="grow"></span><button class="btn sm sec" data-rs="${r.id}" data-s="dismissed">Classer sans suite</button><button class="btn sm ok" data-rs="${r.id}" data-s="resolved">Marquer comme traité</button></div>` : ''}</div>`).join('')}</div>` : `<div class="card">${emptyState('flag', 'Aucun signalement', 'Les utilisateurs peuvent signaler un problème depuis le profil d\'un médecin.')}</div>`;
    qsa('[data-rs]').forEach((b) => (b.onclick = async () => {
      const r = await confirmDialog({ title: b.dataset.s === 'resolved' ? 'Marquer comme traité' : 'Classer sans suite', text: 'Indiquez la décision prise (enregistrée dans le journal).', ok: 'Valider', reason: true, reasonLabel: 'Décision' });
      if (!r) return;
      const { error: e } = await sb.rpc('admin_resolve_report', { p_id: b.dataset.rs, p_status: b.dataset.s, p_resolution: typeof r === 'string' ? r : null });
      if (e) return toast(errMsg(e), true); toast('Signalement mis à jour'); renderReports();
    }));
  }

  /* ---------- Journal ---------- */
  async function renderAudit() {
    const { data, error } = await sb.from('admin_audit').select('*').order('created_at', { ascending: false }).limit(200); if (error) throw error;
    const ids = [...new Set((data || []).map((x) => x.actor_id).filter(Boolean))];
    const { data: ps } = ids.length ? await sb.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
    const who = Object.fromEntries((ps || []).map((p) => [p.id, p.full_name]));
    const LABEL = { 'user.update': 'Utilisateur modifié', 'doctor.update': 'Fiche médecin modifiée', 'account.signup': 'Inscription', 'report.resolved': 'Signalement traité', 'report.dismissed': 'Signalement classé', 'report.open': 'Signalement rouvert', 'specialty.insert': 'Spécialité ajoutée', 'specialty.delete': 'Spécialité supprimée', 'specialty.update': 'Spécialité modifiée' };
    $('view').innerHTML = (data || []).length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Auteur</th><th>Action</th><th>Détails</th></tr></thead><tbody>${data.map((l) => `<tr><td class="small">${esc(fmtShort(l.created_at))} ${esc(fmtTime(l.created_at))}</td><td>${esc(who[l.actor_id] || '—')}</td><td><span class="badge blue">${esc(LABEL[l.action] || l.action)}</span></td><td class="xs muted" style="max-width:420px;word-break:break-word">${esc(l.details ? JSON.stringify(l.details) : l.target || '')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${emptyState('shield', 'Journal vide')}</div>`;
  }

  go(location.hash.slice(1) || 'vue', false);
})();
