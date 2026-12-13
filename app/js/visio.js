/* Téléconsultation : vidéo pair-à-pair (WebRTC), signalisation via Supabase Realtime. */
(async () => {
  const { user, profile } = await requireRole(['patient', 'doctor', 'staff', 'admin']);
  const isPatient = profile.role === 'patient';
  const home = isPatient ? 'patient.html' : 'pro.html';
  $('backLink').href = home; $('endLink').href = home;
  $('endLink').textContent = isPatient ? 'Retour à mon espace' : 'Retour à l\'espace pro';

  const q = new URLSearchParams(location.search);
  const kind = q.get('req') ? 'req' : q.get('appt') ? 'appt' : null;
  const id = q.get('req') || q.get('appt');
  const wait = (title, text) => { $('waitTitle').textContent = title; $('waitText').textContent = text || ''; $('wait').hidden = false; };
  const setState = (t, ok) => { $('state').className = 'pill' + (ok ? ' ok' : ''); $('state').querySelector('span').textContent = t; };
  if (!kind) { wait('Lien de visio invalide', 'Ouvrez la visio depuis votre espace.'); return; }

  /* ---------- Dossier : demande de visio ou RDV ---------- */
  let rec, doctor;
  const table = kind === 'req' ? 'visio_requests' : 'appointments';
  async function loadRec() {
    const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle();
    if (error || !data) { wait('Visio introuvable', "Cette consultation n'existe pas ou ne vous concerne pas."); return false; }
    rec = data;
    if (rec.doctor_id) { const { data: d } = await sb.from('doctors').select('*').eq('id', rec.doctor_id).single(); doctor = d; }
    return true;
  }
  if (!(await loadRec())) return;
  if (!isPatient) {
    const { data: p } = await sb.from('profiles').select('full_name').eq('id', rec.patient_id).maybeSingle();
    $('otherName').textContent = (p && p.full_name) || 'Patient';
    $('otherSub').textContent = kind === 'req' ? 'Visio à la demande · ' + rec.reason : 'RDV visio · ' + (rec.motif || '');
  }
  function showDoctor() {
    if (!isPatient) return;
    $('otherName').textContent = doctor ? doctor.name : 'En attente du médecin';
    $('otherSub').textContent = doctor ? doctor.specialty : (rec.reason || rec.motif || '');
  }
  showDoctor();

  /* ---------- Caméra / micro ---------- */
  let local = null;
  try { local = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); $('local').srcObject = local; }
  catch (e) {
    try { local = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e2) { local = null; }
    $('camOff').hidden = false; $('camOff').textContent = 'Caméra indisponible (autorisez-la dans le navigateur)';
  }
  const track = (k) => local && local.getTracks().find((t) => t.kind === k);
  function toggle(btn, k, label) {
    const t = track(k); if (!t) return toast(label + ' indisponible', true);
    t.enabled = !t.enabled; btn.classList.toggle('off', !t.enabled); btn.setAttribute('aria-pressed', String(!t.enabled));
    btn.textContent = t.enabled ? label : label + ' coupé' + (k === 'video' ? 'e' : '');
    if (k === 'video') $('camOff').hidden = t.enabled;
  }
  $('bMic').onclick = () => toggle($('bMic'), 'audio', 'Micro');
  $('bCam').onclick = () => toggle($('bCam'), 'video', 'Caméra');

  /* ---------- WebRTC ---------- */
  let pc = null, pending = [], ended = false, screen = null;
  /* Serveurs ICE. STUN seul ne suffit pas entre la 4G et une box : il faut un relais TURN.
     Relais Metered (offre gratuite) : renseigner TURN_APP (ex. « clinique.metered.live ») et TURN_KEY,
     la clé « front-end safe » d'un identifiant TURN (elle ne sert qu'à récupérer les serveurs). */
  const TURN_APP = '', TURN_KEY = '';
  const ICE = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };
  if (TURN_APP && TURN_KEY) {
    try {
      const r = await fetch(`https://${TURN_APP}/api/v1/turn/credentials?apiKey=${encodeURIComponent(TURN_KEY)}`);
      if (r.ok) { const list = await r.json(); if (Array.isArray(list) && list.length) ICE.iceServers = list; }
    } catch (e) { console.warn('Relais TURN indisponible, connexion directe seulement', e); }
  }
  const ch = sb.channel('room:' + id, { config: { private: true, presence: { key: profile.role + ':' + user.id }, broadcast: { self: false } } });
  const send = (event, payload) => ch.send({ type: 'broadcast', event, payload });

  function newPc() {
    if (pc) pc.close();
    pc = new RTCPeerConnection(ICE); pending = [];
    if (local) local.getTracks().forEach((t) => pc.addTrack(t, local));
    if (!track('video')) pc.addTransceiver('video', { direction: 'recvonly' });
    if (!track('audio')) pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.onicecandidate = (e) => e.candidate && send('ice', { c: e.candidate.toJSON(), from: user.id });
    pc.ontrack = (e) => { $('remote').srcObject = e.streams[0] || new MediaStream([e.track]); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') { $('wait').hidden = true; setState('En consultation', true); markInCall(); }
      else if (s === 'failed') { setState('Connexion impossible'); wait('Connexion vidéo impossible', "Le réseau bloque la connexion directe (pare-feu d'entreprise ?). Essayez un autre réseau, par exemple le partage 4G."); }
      else if (s === 'disconnected') setState('Connexion instable…');
    };
    return pc;
  }
  async function makeOffer() {
    newPc(); setState('Appel du patient…');
    const o = await pc.createOffer(); await pc.setLocalDescription(o);
    send('offer', { sdp: pc.localDescription.toJSON(), from: user.id });
  }
  async function flushIce() { for (const c of pending.splice(0)) await pc.addIceCandidate(c).catch(() => {}); }

  ch.on('broadcast', { event: 'offer' }, async ({ payload }) => {
    if (!isPatient || ended) return;
    newPc(); setState('Connexion…');
    await pc.setRemoteDescription(payload.sdp); await flushIce();
    const a = await pc.createAnswer(); await pc.setLocalDescription(a);
    send('answer', { sdp: pc.localDescription.toJSON(), from: user.id });
  });
  ch.on('broadcast', { event: 'answer' }, async ({ payload }) => {
    if (isPatient || !pc || pc.signalingState !== 'have-local-offer') return;
    await pc.setRemoteDescription(payload.sdp); await flushIce();
  });
  ch.on('broadcast', { event: 'ice' }, async ({ payload }) => {
    if (!pc || !pc.remoteDescription) { pending.push(payload.c); return; }
    await pc.addIceCandidate(payload.c).catch(() => {});
  });
  ch.on('broadcast', { event: 'chat' }, ({ payload }) => addChat(payload.name, payload.text, false));
  ch.on('broadcast', { event: 'bye' }, () => { if (!ended) finish(isPatient ? 'Le médecin a terminé la consultation.' : 'Le patient a quitté la visio.', false); });

  const others = () => Object.keys(ch.presenceState()).filter((k) => !k.endsWith(user.id));
  const otherIsPatient = (k) => k.startsWith('patient:');
  ch.on('presence', { event: 'join' }, ({ key }) => {
    if (key.endsWith(user.id) || ended) return;
    if (!isPatient && otherIsPatient(key)) makeOffer();
    if (isPatient && !otherIsPatient(key) && !(pc && pc.connectionState === 'connected')) setState('Le médecin arrive…');
  });
  ch.on('presence', { event: 'leave' }, ({ key }) => {
    if (key.endsWith(user.id) || ended || others().length) return;
    setState('En attente de l\'autre participant…');
    if (!isPatient) wait('Le patient s\'est déconnecté', 'Il peut revenir avec le même lien ; la visio reprendra automatiquement.');
  });

  let joined = false;
  async function joinRoom() {
    if (joined) return; joined = true;
    await new Promise((res) => ch.subscribe(async (s) => { if (s === 'SUBSCRIBED') { await ch.track({ name: profile.full_name, at: Date.now() }); res(); } }));
    if (!isPatient && others().some(otherIsPatient)) makeOffer();
  }

  /* ---------- Salle d'attente (patient, visio à la demande) ---------- */
  function renderWaiting() {
    if (kind !== 'req' || !isPatient) return;
    if (rec.triage_note || rec.priority) {
      $('triage').hidden = false;
      $('triage').innerHTML = `<b>Pré-tri automatique</b><br>Priorité : ${esc(rec.priority || '—')}${rec.triage_note ? '<br>' + esc(rec.triage_note) : ''}`;
    }
    if (rec.status === 'waiting') { wait('Salle d\'attente', 'Votre demande est dans la file de la clinique. Un médecin va être affecté (validation par l\'équipe, ou automatiquement par l\'agent Visio après 3 minutes). Gardez cette page ouverte.'); setState('En file d\'attente'); }
    else if (rec.status === 'assigned' || rec.status === 'incall') { wait((doctor ? doctor.name : 'Le médecin') + ' va vous rejoindre', 'La vidéo démarrera automatiquement dès son arrivée.'); setState('Médecin affecté'); joinRoom(); }
    else if (rec.status === 'done' || rec.status === 'cancelled') finish('Cette visio est terminée.', false);
  }
  if (kind === 'req') {
    sb.channel('u:' + user.id, { config: { private: true } }).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'visio_requests', filter: 'id=eq.' + id }, async (p) => {
      const was = rec.doctor_id; rec = p.new;
      if (rec.doctor_id && rec.doctor_id !== was) { const { data: d } = await sb.from('doctors').select('*').eq('id', rec.doctor_id).single(); doctor = d; showDoctor(); }
      if (!pc || pc.connectionState !== 'connected') renderWaiting();
      if ((rec.status === 'done' || rec.status === 'cancelled') && !ended) finish('La visio a été clôturée.', false);
    }).subscribe();
  }

  if (isPatient && kind === 'req') renderWaiting();
  else {
    if (kind === 'appt' && rec.status === 'cancelled') { wait('Rendez-vous annulé', 'Ce rendez-vous a été annulé.'); return; }
    if (kind === 'appt' && rec.mode !== 'visio') { wait('Rendez-vous au cabinet', "Ce rendez-vous n'est pas une téléconsultation."); return; }
    if (isPatient) { wait('Salle d\'attente', (doctor ? doctor.name : 'Le médecin') + ' vous rejoindra à l\'heure du rendez-vous (' + fmtFull(rec.starts_at) + '). Gardez cette page ouverte.'); setState('En attente du médecin'); }
    else wait('En attente du patient', 'La vidéo démarre dès que le patient ouvre la visio depuis son espace.');
    joinRoom();
  }

  async function markInCall() { if (!isPatient && kind === 'req' && rec.status !== 'incall') await sb.rpc('visio_state', { p_id: id, p_state: 'incall' }); }

  /* ---------- Partage d'écran ---------- */
  $('bScreen').onclick = async () => {
    if (!pc) return toast('Le partage démarre une fois la visio connectée', true);
    const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
    if (screen) { screen.getTracks().forEach((t) => t.stop()); screen = null; if (sender) sender.replaceTrack(track('video')); $('bScreen').textContent = "Partager l'écran"; return; }
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      if (!sender) { toast('Activez la caméra pour pouvoir partager l\'écran', true); screen.getTracks().forEach((t) => t.stop()); screen = null; return; }
      await sender.replaceTrack(screen.getVideoTracks()[0]); $('bScreen').textContent = 'Arrêter le partage';
      screen.getVideoTracks()[0].onended = () => { if (screen) $('bScreen').click(); };
    } catch (e) { screen = null; }
  };

  /* ---------- Discussion ---------- */
  function addChat(name, text, me) {
    $('chat').insertAdjacentHTML('beforeend', `<div class="bub ${me ? 'mine' : ''}"><b style="display:block;font-size:12px">${esc(name)}</b>${esc(text)}<time>${esc(fmtTime(new Date()))}</time></div>`);
    $('chat').scrollTop = 1e6;
  }
  $('chatForm').onsubmit = (e) => {
    e.preventDefault(); const v = $('chatIn').value.trim(); if (!v) return; $('chatIn').value = '';
    if (!joined) return toast('La discussion s\'ouvre quand le médecin rejoint la visio', true);
    send('chat', { name: profile.full_name, text: v }); addChat('Vous', v, true);
  };

  /* ---------- Fin ---------- */
  async function finish(text, mine) {
    if (ended) return; ended = true;
    if (mine) send('bye', {});
    if (pc) pc.close(); if (local) local.getTracks().forEach((t) => t.stop()); if (screen) screen.getTracks().forEach((t) => t.stop());
    $('endText').textContent = text; $('ended').hidden = false; setState('Terminée');
    if (mine) {
      const { error } = await sb.rpc('visio_state', { p_id: id, p_state: 'done' });
      if (error) toast(errMsg(error), true);
    }
    setTimeout(() => sb.removeChannel(ch), 500);
  }
  $('bEnd').onclick = () => finish(isPatient ? 'Merci. Vous retrouverez les suites de la consultation dans votre messagerie.' : 'Consultation clôturée.', true);
  window.addEventListener('pagehide', () => { if (!ended) ch.untrack(); });
})();
