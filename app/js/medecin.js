/* Profil médecin + parcours de réservation (créneau → informations → confirmation). */
const MOTIFS = {
  'Médecin généraliste': ['Consultation de suivi', 'Symptômes récents (fièvre, toux…)', 'Renouvellement d\'ordonnance', 'Certificat médical', 'Bilan de santé'],
  'Pédiatre': ['Suivi de l\'enfant', 'Vaccination', 'Enfant malade', 'Certificat (sport, crèche)'],
  'Cardiologue': ['Première consultation', 'Suivi cardiologique', 'Palpitations / douleur thoracique', 'Bilan avant sport'],
  'Dermatologue': ['Examen des grains de beauté', 'Acné', 'Eczéma / psoriasis', 'Problème de peau récent'],
  'Gynécologue': ['Suivi gynécologique', 'Contraception', 'Suivi de grossesse', 'Consultation urgente'],
};
const DEFAULT_MOTIFS = ['Première consultation', 'Consultation de suivi', 'Autre motif'];

(async () => {
  const me = await currentUser();
  mountHeader({ me }); mountFooter();
  const q = new URLSearchParams(location.search);
  const id = q.get('id');
  const fail = (t) => { $('main').innerHTML = `<div class="page narrow"><div class="card">${emptyState('steth', t, 'Le lien est peut-être incorrect.', '<a class="btn" href="index.html">Rechercher un médecin</a>')}</div></div>`; };
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return fail('Médecin introuvable');

  const [{ data: d }, { data: hours }] = await Promise.all([
    sb.from('doctors').select('*').eq('id', id).maybeSingle(),
    sb.from('doctor_hours').select('*').eq('doctor_id', id).order('weekday').order('start_time'),
  ]);
  if (!d) return fail('Ce médecin n\'est pas (ou plus) visible');
  document.title = d.name + ' — ' + d.specialty + ' — Clinique Lumen';
  const isPatient = me && me.profile.role === 'patient' && me.profile.status === 'active';
  let fav = false, waiting = false;
  if (isPatient) {
    const [{ data: f }, { data: w }] = await Promise.all([sb.from('favorites').select('doctor_id').eq('doctor_id', id), sb.from('waitlist').select('id').eq('doctor_id', id)]);
    fav = !!(f && f.length); waiting = !!(w && w.length);
  }
  const addr = [d.address, [d.postal_code, d.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  /* ---------- En-tête ---------- */
  $('dHead').innerHTML = `${docAvatar(d, 'lg')}<div class="grow"><h1 style="font-size:28px">${esc(d.name)}</h1><p class="muted" style="margin-top:4px">${esc(d.specialty)}${d.sector ? ' · ' + esc(d.sector) : ''}</p>
    <div class="row" style="margin-top:10px">${d.visio ? `<span class="badge violet">${ic('video', 'sm')}Téléconsultation</span>` : ''}${d.accepts_vitale ? `<span class="badge blue">${ic('card', 'sm')}Carte Chifa acceptée</span>` : ''}${d.published ? '' : '<span class="badge amber">Profil non publié</span>'}</div></div>
    <div class="row">${isPatient ? `<button class="btn sec" id="favBtn" aria-pressed="${fav}">${ic('heart')}<span>${fav ? 'Dans mes favoris' : 'Ajouter aux favoris'}</span></button>` : ''}</div>`;

  /* ---------- Corps ---------- */
  const DAYS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const byDay = {}; (hours || []).forEach((h) => (byDay[h.weekday] ||= []).push(h.start_time.slice(0, 5) + ' – ' + h.end_time.slice(0, 5)));
  $('dBody').innerHTML = `
    <section class="card"><h2>Présentation</h2><p style="white-space:pre-line">${esc(d.bio || 'Ce médecin n\'a pas encore rédigé sa présentation.')}</p>
      <div class="facts" style="margin-top:18px">
        ${d.languages && d.languages.length ? `<div><span class="ic-w">${ic('lang')}</span><div><b>Langues parlées</b><p class="small muted">${esc(d.languages.join(', '))}</p></div></div>` : ''}
        ${d.experience ? `<div><span class="ic-w">${ic('steth')}</span><div><b>Expérience</b><p class="small muted" style="white-space:pre-line">${esc(d.experience)}</p></div></div>` : ''}
        ${d.diplomas && d.diplomas.length ? `<div><span class="ic-w">${ic('grad')}</span><div><b>Diplômes et formations</b><ul class="small muted" style="margin:4px 0 0;padding-left:18px">${d.diplomas.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
      </div></section>
    <section class="card"><h2>Tarifs</h2>
      <div class="price"><span>Consultation au cabinet</span><b>${euro(d.price_cabinet)}</b></div>
      ${d.visio ? `<div class="price"><span>Téléconsultation</span><b>${euro(d.price_visio)}</b></div>` : ''}
      <p class="hint" style="margin-top:10px">${esc(d.sector || '')}${d.accepts_vitale ? ' · Carte Chifa acceptée' : ''}. Tarifs indicatifs de démonstration.</p></section>
    <section class="card"><h2>Adresse et accès</h2>
      <div class="facts"><div><span class="ic-w">${ic('pin')}</span><div><b>${esc(addr || 'Clinique Lumen')}</b>${d.room ? `<p class="small muted">${esc(d.room)}</p>` : ''}
      ${d.lat ? `<a class="small" href="https://www.openstreetmap.org/?mlat=${+d.lat}&mlon=${+d.lng}#map=17/${+d.lat}/${+d.lng}" target="_blank" rel="noopener">Voir le plan et l'itinéraire</a>` : ''}</div></div></div></section>
    <section class="card"><h2>Horaires de consultation</h2><div class="wk">${[1, 2, 3, 4, 5, 6, 7].map((w) => `<b>${DAYS[w]}</b><span class="${byDay[w] ? '' : 'off'}">${byDay[w] ? esc(byDay[w].join(' · ')) : 'Fermé'}</span>`).join('')}</div></section>
    ${me ? `<p class="small muted"><button class="link small" id="report">${ic('flag', 'sm')} Signaler un problème sur ce profil</button></p>` : ''}`;

  /* ---------- Réservation ---------- */
  let mode = q.get('mode') === 'visio' && d.visio ? 'visio' : 'cabinet', chosen = q.get('slot');
  $('modeSeg').innerHTML = `<button type="button" role="radio" aria-pressed="${mode === 'cabinet'}" aria-checked="${mode === 'cabinet'}" data-m="cabinet">${ic('home', 'sm')}Au cabinet</button>${d.visio ? `<button type="button" role="radio" aria-pressed="${mode === 'visio'}" aria-checked="${mode === 'visio'}" data-m="visio">${ic('video', 'sm')}En visio</button>` : ''}`;
  qsa('#modeSeg button').forEach((b) => (b.onclick = () => { mode = b.dataset.m; qsa('#modeSeg button').forEach((x) => { x.setAttribute('aria-pressed', String(x === b)); x.setAttribute('aria-checked', String(x === b)); }); }));
  const picker = slotPicker($('picker'), { doctorId: id, cols: 4, max: 6, selected: chosen, onPick: (s) => { chosen = s; openBooking(); } });
  if (chosen) picker.goto(parisDate(chosen) < todayParis() ? todayParis() : parisDate(chosen));
  sb.rpc('search_doctors', { p_q: null }).then(({ data }) => { const r = (data || []).find((x) => x.id === id); $('mNext').innerHTML = r && r.next_slot ? `Prochain RDV<br><b>${esc(fmtShort(r.next_slot))} à ${fmtTime(r.next_slot)}</b>` : 'Aucune disponibilité en ligne'; });

  function paintWait() {
    if (!isPatient) { $('waitBox').innerHTML = ''; return; }
    $('waitBox').innerHTML = `<hr class="sep" style="margin:4px 0 12px"><label class="check"><input type="checkbox" id="waitCk" ${waiting ? 'checked' : ''}><span class="small">Me prévenir si un créneau se libère plus tôt</span></label>`;
    $('waitCk').onchange = async (e) => {
      const on = e.target.checked;
      const { error } = on ? await sb.from('waitlist').insert({ patient_id: me.user.id, doctor_id: id }) : await sb.from('waitlist').delete().eq('doctor_id', id).eq('patient_id', me.user.id);
      if (error) { e.target.checked = !on; return toast(errMsg(error), true); }
      waiting = on; toast(on ? 'Vous serez prévenu(e) si un créneau se libère' : 'Alerte désactivée');
    };
  }
  paintWait();

  function openBooking() {
    if (!chosen) return;
    if (!me) { sessionStorage.setItem('pendingBooking', JSON.stringify({ doctor: id, slot: chosen, mode })); location.href = 'connexion.html'; return; }
    if (!isPatient) { toast('Seul un compte patient peut réserver un rendez-vous.', true); return; }
    const motifs = MOTIFS[d.specialty] || DEFAULT_MOTIFS;
    const m = modal({
      title: 'Confirmer votre rendez-vous',
      body: `<div class="recap">${docAvatar(d)}<div><b>${esc(d.name)}</b><p class="small muted">${esc(d.specialty)}</p><p class="b" style="margin-top:4px">${ic('cal', 'sm')} ${esc(fmtFull(chosen))}</p></div><button class="link small right" data-close>Changer</button></div>
        <div class="field"><span class="lbl">Type de consultation</span><div class="choices" style="grid-template-columns:${d.visio ? '1fr 1fr' : '1fr'}">
          <label class="choice"><input type="radio" name="bm" value="cabinet" ${mode === 'cabinet' ? 'checked' : ''}><span><b>Au cabinet</b><br><span class="small muted">${euro(d.price_cabinet)}</span></span></label>
          ${d.visio ? `<label class="choice"><input type="radio" name="bm" value="visio" ${mode === 'visio' ? 'checked' : ''}><span><b>En visio</b><br><span class="small muted">${euro(d.price_visio)}</span></span></label>` : ''}</div></div>
        <div class="field"><label for="bMotif">Motif de consultation</label><select class="select" id="bMotif" required><option value="">Choisissez un motif</option>${motifs.map((x) => `<option>${esc(x)}</option>`).join('')}<option value="__autre">Autre</option></select>
          <input class="input" id="bMotif2" maxlength="120" placeholder="Précisez le motif" hidden></div>
        <div class="field"><span class="lbl">Avez-vous déjà consulté ce médecin ?</span><div class="seg"><label><input type="radio" name="bf" value="0" checked><span>Oui</span></label><label><input type="radio" name="bf" value="1"><span>Non, c'est la première fois</span></label></div></div>
        <div class="field"><label for="bNote">Message pour le médecin <span class="muted">(facultatif)</span></label><textarea class="textarea" id="bNote" maxlength="500" placeholder="Informations utiles (sans données sensibles en version de démonstration)"></textarea></div>
        <div class="alert">${ic('info')}<span class="small">Patient : <b>${esc(me.profile.full_name)}</b>. Vous recevrez une confirmation et un rappel la veille. Annulation gratuite jusqu'à l'heure du RDV.</span></div>
        <p class="err" id="bErr" role="alert"></p>`,
      foot: `<button class="btn sec" data-close type="button">Retour</button><button class="btn" id="bOk" type="button">Confirmer le rendez-vous</button>`,
    });
    qs('#bMotif', m.el).onchange = (e) => { qs('#bMotif2', m.el).hidden = e.target.value !== '__autre'; };
    if (q.get('confirmer')) { const pb = JSON.parse(sessionStorage.getItem('pendingBooking') || 'null'); if (pb && pb.mode) { const r = qs(`input[name=bm][value=${pb.mode}]`, m.el); if (r) r.checked = true; } }
    qs('#bOk', m.el).onclick = async (e) => {
      const sel = qs('#bMotif', m.el).value, motif = sel === '__autre' ? qs('#bMotif2', m.el).value.trim() : sel;
      if (!motif) { qs('#bErr', m.el).textContent = 'Choisissez un motif de consultation.'; qs('#bMotif', m.el).setAttribute('aria-invalid', 'true'); qs('#bMotif', m.el).focus(); return; }
      const bm = qs('input[name=bm]:checked', m.el).value;
      await busy(e.currentTarget, async () => {
        const { data: a, error } = await sb.rpc('book_appointment', { p_doctor: id, p_start: chosen, p_mode: bm, p_motif: motif, p_first_visit: qs('input[name=bf]:checked', m.el).value === '1', p_note: qs('#bNote', m.el).value.trim() || null });
        if (error) { qs('#bErr', m.el).textContent = errMsg(error); if (/disponible|réservé/.test(error.message)) { picker.refresh(); } return; }
        sessionStorage.removeItem('pendingBooking'); m.close(); chosen = null; picker.refresh(); booked(a, bm);
      });
    };
  }
  function booked(a, bm) {
    const m = modal({
      title: a.status === 'confirmed' ? 'C\'est réservé !' : 'Demande envoyée',
      body: `<div class="empty" style="padding:8px 0"><div class="ic-w" style="background:var(--green-50);color:var(--green)">${ic('check', 'lg')}</div><b>${esc(d.name)} · ${esc(fmtFull(a.starts_at))}</b><p class="small">${bm === 'visio' ? 'Téléconsultation : le lien sera dans « Mes rendez-vous ».' : esc(addr)}</p>${a.status === 'pending' ? '<p class="small">Ce médecin confirme lui-même ses rendez-vous : vous serez prévenu(e) dès sa réponse.</p>' : ''}</div>
        <div class="alert">${ic('info')}<span class="small">À apporter : carte Chifa, pièce d'identité, ordonnances et résultats récents, carnet de santé pour un enfant.</span></div>`,
      foot: `<button class="btn sec" id="ics" type="button">${ic('download')}Ajouter à mon agenda</button><a class="btn" href="patient.html#rdv">Voir mes rendez-vous</a>`,
    });
    qs('#ics', m.el).onclick = () => downloadIcs(a, d);
  }
  if (chosen && (q.get('confirmer') || isPatient || !me)) { if (new Date(chosen) > new Date()) setTimeout(openBooking, 300); }

  /* ---------- Favoris / signalement ---------- */
  const fb = $('favBtn');
  if (fb) fb.onclick = async () => {
    const { error } = fav ? await sb.from('favorites').delete().eq('doctor_id', id).eq('patient_id', me.user.id) : await sb.from('favorites').insert({ doctor_id: id });
    if (error) return toast(errMsg(error), true);
    fav = !fav; fb.setAttribute('aria-pressed', String(fav)); qs('span', fb).textContent = fav ? 'Dans mes favoris' : 'Ajouter aux favoris'; toast(fav ? 'Ajouté à vos favoris' : 'Retiré de vos favoris');
  };
  const rp = $('report');
  if (rp) rp.onclick = () => {
    const m = modal({ title: 'Signaler un problème', body: `<p class="small muted">Informations erronées, comportement inapproprié… Votre signalement est transmis à l'administration de la clinique.</p><div class="field"><label for="rr">Décrivez le problème</label><textarea class="textarea" id="rr" maxlength="1000" minlength="5"></textarea></div><p class="err" id="rErr"></p>`, foot: '<button class="btn sec" data-close>Annuler</button><button class="btn" id="rOk">Envoyer</button>' });
    qs('#rOk', m.el).onclick = async () => {
      const t = qs('#rr', m.el).value.trim(); if (t.length < 5) { qs('#rErr', m.el).textContent = 'Décrivez le problème en quelques mots.'; return; }
      const { error } = await sb.from('reports').insert({ target_type: 'doctor', target_id: id, reason: t });
      if (error) { qs('#rErr', m.el).textContent = errMsg(error); return; }
      m.close(); toast('Signalement envoyé. Merci.');
    };
  };
})();
