/* Clinique Lumen — client Supabase et composants partagés par toutes les pages. */
const SB_URL = 'https://ylwqbykdczhspngrpuze.supabase.co';
const SB_KEY = 'sb_publishable_7Twm1oy-otyC7f3a2R8vPA_iDCZNN8I'; // clé publique : les droits sont contrôlés par la base (RLS + fonctions)
const sb = window.supabase.createClient(SB_URL, SB_KEY);
const TZ = 'Africa/Algiers';

/* ---------- Outils ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);
const qs = (sel, root = document) => root.querySelector(sel);
const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
const fmt = (d, o) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...o }).format(new Date(d));
const fmtTime = (d) => fmt(d, { hour: '2-digit', minute: '2-digit' });
const fmtDay = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtFull = (d) => fmtDay(d) + ' à ' + fmtTime(d);
const fmtDate = (d) => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
const parisDate = (d) => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-'); // AAAA-MM-JJ
const todayParis = () => parisDate(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isoDow = (iso) => { const g = new Date(iso + 'T12:00:00Z').getUTCDay(); return g === 0 ? 7 : g; };
const dayLabel = (iso, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...o }).format(new Date(iso + 'T12:00:00Z'));
/* Instant UTC correspondant à AAAA-MM-JJ HH:MM à Alger. */
function parisToUtc(iso, hm = '00:00') {
  const guess = new Date(iso + 'T' + hm + ':00Z');
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const g = (t) => +p.find((x) => x.type === t).value;
  const asParis = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  return new Date(guess.getTime() - (asParis - guess.getTime()));
}
const parisHM = (d) => { const t = fmtTime(d).split(':'); return +t[0] * 60 + +t[1]; };
const ago = (d) => { const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 60000)); if (m < 1) return "à l'instant"; if (m < 60) return 'il y a ' + m + ' min'; if (m < 1440) return 'il y a ' + Math.floor(m / 60) + ' h'; return fmtShort(d); };
const initials = (n) => String(n || '?').replace(/^Dr\.?\s+/i, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const euro = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-FR') + ' DA');
const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/* ---------- Icônes (traits, style cohérent) ---------- */
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  pin: '<path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  heart: '<path d="M12 20.5s-8-4.6-8-10.6A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.9c0 6-8 10.6-8 10.6z"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', chevD: '<path d="m6 9 6 6 6-6"/>',
  euro: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
  out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 0 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 0 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  steth: '<path d="M6 3v6a4 4 0 0 0 8 0V3"/><path d="M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  move: '<path d="M8 3 4 7l4 4M4 7h11a5 5 0 0 1 0 10h-2"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  lang: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  grad: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>',
  logo: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="m4 12 16-8-6 16-2-7z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
};
const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* ---------- Retours visuels ---------- */
function toast(t, kind) {
  let box = qs('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const bad = kind === true || kind === 'bad';
  const el = document.createElement('div'); el.className = 'toast' + (bad ? ' bad' : ' ok'); el.setAttribute('role', bad ? 'alert' : 'status');
  el.innerHTML = ic(bad ? 'alert' : 'check') + '<span>' + esc(t) + '</span>';
  box.appendChild(el); setTimeout(() => el.remove(), bad ? 5200 : 3200);
}
/* Message d'erreur compréhensible à partir d'une erreur Supabase. */
function errMsg(e) {
  const m = (e && (e.message || e.error_description || e.error)) || '';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Connexion impossible. Vérifiez votre accès à internet.';
  if (/JWT|expired|not authenticated/i.test(m)) return 'Votre session a expiré. Reconnectez-vous.';
  if (/permission denied|row-level security|violates row-level/i.test(m)) return "Vous n'avez pas les droits pour cette action.";
  if (/duplicate key|unique/i.test(m)) return 'Cet élément existe déjà.';
  if (/check constraint/i.test(m)) return 'Une des valeurs saisies est invalide.';
  return m || 'Une erreur est survenue. Réessayez.';
}
async function busy(btn, fn) { if (btn) btn.classList.add('loading'); try { return await fn(); } finally { if (btn) btn.classList.remove('loading'); } }
const skeleton = (n = 3, cls = 'block') => Array.from({ length: n }, () => `<div class="sk ${cls}"></div>`).join('');
const emptyState = (icon, title, text = '', action = '') => `<div class="empty"><div class="ic-w">${ic(icon, 'lg')}</div><b>${esc(title)}</b>${text ? `<p class="small">${esc(text)}</p>` : ''}${action}</div>`;

/* Modale accessible : renvoie { el, close }. */
function modal({ title, body, foot = '', wide = false, onClose }) {
  const prev = document.activeElement;
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mTitle"><div class="mh"><h2 id="mTitle" class="grow">${title}</h2><button type="button" class="ibtn" data-close aria-label="Fermer">${ic('x')}</button></div><div class="mb">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ''}</div>`;
  document.body.appendChild(m); document.body.style.overflow = 'hidden';
  const close = () => { if (!m.isConnected) return; m.remove(); if (!qs('.modal')) document.body.style.overflow = ''; document.removeEventListener('keydown', key); prev && prev.focus && prev.focus(); onClose && onClose(); };
  const key = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') { const f = qsa('button,a[href],input,select,textarea,[tabindex="0"]', m).filter((x) => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
  };
  document.addEventListener('keydown', key);
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
  setTimeout(() => { const f = qs('.mb input,.mb select,.mb textarea', m) || qs('.mf .btn:last-child', m) || qs('[data-close]', m); f && f.focus(); }, 30);
  return { el: m, close };
}
/* Confirmation, avec motif facultatif. Renvoie false, ou true / le texte saisi. */
function confirmDialog({ title, text, ok = 'Confirmer', danger = false, reason = false, reasonLabel = 'Motif (facultatif)' }) {
  return new Promise((res) => {
    let done = false;
    const m = modal({
      title: esc(title),
      body: `<p>${esc(text)}</p>${reason ? `<div class="field"><label for="cdReason">${esc(reasonLabel)}</label><textarea class="textarea" id="cdReason" maxlength="200"></textarea></div>` : ''}`,
      foot: `<button class="btn sec" data-close type="button">Retour</button><button class="btn ${danger ? 'danger' : ''}" id="cdOk" type="button">${esc(ok)}</button>`,
      onClose: () => { if (!done) res(false); },
    });
    qs('#cdOk', m.el).onclick = () => { done = true; const r = reason ? qs('#cdReason', m.el).value.trim() : true; m.close(); res(reason ? (r || true) : true); };
  });
}

/* ---------- Statuts ---------- */
const STATUS = {
  confirmed: ['Confirmé', 'green'], pending: ['À confirmer', 'amber'], cancelled: ['Annulé', 'red'], done: ['Honoré', 'blue'], no_show: ['Absent', 'red'],
  active: ['Actif', 'green'], suspended: ['Suspendu', 'red'], open: ['Ouvert', 'amber'], resolved: ['Traité', 'green'], dismissed: ['Classé', ''],
  waiting: ['En file', 'amber'], assigned: ['Médecin affecté', 'blue'], incall: ['En visio', 'violet'],
};
const statusBadge = (s) => { const [l, c] = STATUS[s] || [s, '']; return `<span class="badge ${c}"><i></i>${esc(l)}</span>`; };
const ROLE = { patient: 'Patient', doctor: 'Médecin', staff: 'Accueil', admin: 'Administrateur' };
const homeFor = (role) => (role === 'patient' ? 'patient.html' : role === 'admin' ? 'admin.html' : 'pro.html');
const avatar = (name, url, cls = '') => `<span class="av ${cls}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : esc(initials(name))}</span>`;
const docAvatar = (d, cls = 'md') => `<span class="av ${cls}" style="${d.photo_url ? '' : `background:${esc(d.bg || '#dce8fd')};color:${esc(d.fg || '#083f8f')}`}">${d.photo_url ? `<img src="${esc(d.photo_url)}" alt="" loading="lazy">` : esc(initials(d.name))}</span>`;

/* ---------- Session ---------- */
async function currentUser() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  sb.realtime.setAuth(session.access_token);
  const { data: profile } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!profile) return null;
  return { user: session.user, profile };
}
/* Protège une page : redirige si non connecté ou mauvais rôle. Les vérifications réelles sont faites par la base. */
async function requireRole(roles, { allowPending = false } = {}) {
  const me = await currentUser();
  if (!me) { location.replace('connexion.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search + location.hash)); return new Promise(() => {}); }
  if (me.profile.status === 'suspended') { await sb.auth.signOut(); location.replace('connexion.html?suspendu=1'); return new Promise(() => {}); }
  if (!roles.includes(me.profile.role)) { location.replace(homeFor(me.profile.role)); return new Promise(() => {}); }
  if (me.profile.status === 'pending' && !allowPending) { location.replace('pro.html'); return new Promise(() => {}); }
  return me;
}
async function logout() { await sb.auth.signOut(); location.replace('index.html'); }

/* ---------- En-tête + notifications ---------- */
const NOTIF_ICON = { appointment_confirmed: ['check', 'ok'], appointment_new: ['cal', 'info'], appointment_pending: ['clock', 'warn'], appointment_cancelled: ['x', 'bad'], appointment_moved: ['move', 'warn'], reminder: ['bell', 'info'], slot_freed: ['clock', 'ok'], visio_assigned: ['video', 'info'], account_validated: ['shield', 'ok'], account_suspended: ['alert', 'bad'], message: ['msg', 'info'] };
function mountHeader({ me, active = '', links, listen }) {
  const role = me && me.profile.role;
  const nav = links || (role === 'patient' ? [['index.html', 'Trouver un médecin', 'search'], ['patient.html', 'Mon espace', 'home']]
    : role === 'admin' ? [['admin.html', 'Administration', 'shield'], ['pro.html', 'Dashboard', 'steth'], ['index.html', 'Site public', 'search']]
    : role ? [['pro.html', 'Dashboard', 'steth'], ['index.html', 'Site public', 'search']]
    : [['index.html', 'Trouver un médecin', 'search'], ['connexion.html?next=pro.html', 'Espace médecins / Dashboard', 'steth']]);
  const h = document.createElement('header'); h.className = 'top';
  h.innerHTML = `<div class="in">
    <a class="brand" href="index.html"><i>${ic('logo')}</i>Clinique Lumen</a>
    <nav class="nav" aria-label="Navigation principale">${nav.map(([u, l]) => `<a href="${u}"${active === u ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>
    <div class="act">${me ? `
      <div class="wrap-rel"><button class="ibtn" id="hBell" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">${ic('bell')}<span class="dot" id="hDot" hidden></span></button></div>
      <div class="wrap-rel"><button class="me" id="hMe" aria-haspopup="true" aria-expanded="false">${avatar(me.profile.full_name)}<span>${esc(me.profile.full_name.split(' ')[0])}</span>${ic('chevD', 'sm')}</button></div>`
      : `<a class="btn sec sm" href="connexion.html">Se connecter</a><a class="btn sm" href="connexion.html?inscription=1">Créer un compte</a>`}</div></div>`;
  document.body.prepend(h);
  if (!me) return {};
  const closeMenus = () => { qsa('.menu', h).forEach((m) => m.remove()); qsa('[aria-expanded]', h).forEach((b) => b.setAttribute('aria-expanded', 'false')); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.wrap-rel')) closeMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
  $('hMe').onclick = () => {
    const open = qs('.menu.um', h); closeMenus(); if (open) return;
    $('hMe').setAttribute('aria-expanded', 'true');
    $('hMe').insertAdjacentHTML('afterend', `<div class="menu um"><div class="small muted" style="padding:8px 12px">${esc(me.profile.full_name)}<br><b>${ROLE[role]}</b></div><hr>
      <a href="${homeFor(role)}">${ic(role === 'patient' ? 'home' : role === 'admin' ? 'shield' : 'steth')}Mon espace</a>
      ${role === 'patient' ? `<a href="patient.html#profil">${ic('user')}Mon profil</a>` : `<a href="pro.html#profil">${ic('user')}Mon profil</a>`}
      <hr><button type="button" id="hOut">${ic('out')}Se déconnecter</button></div>`);
    $('hOut').onclick = logout;
  };
  /* Notifications : chargement + temps réel sur le canal privé de l'utilisateur. */
  let notes = [];
  const unread = () => notes.filter((n) => !n.read).length;
  const paint = () => { const n = unread(); $('hDot').hidden = !n; $('hDot').textContent = n > 9 ? '9+' : n; };
  const load = async () => { const { data } = await sb.from('notifications').select('*').eq('user_id', me.user.id).order('created_at', { ascending: false }).limit(30); notes = data || []; paint(); };
  load();
  const ch = sb.channel('u:' + me.user.id, { config: { private: true } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + me.user.id }, (p) => { notes.unshift(p.new); paint(); toast(p.new.body); document.dispatchEvent(new CustomEvent('notif', { detail: p.new })); });
  if (listen) listen(ch);
  ch.subscribe();
  $('hBell').onclick = async () => {
    const open = qs('.menu.notifs', h); closeMenus(); if (open) return;
    $('hBell').setAttribute('aria-expanded', 'true');
    $('hBell').insertAdjacentHTML('afterend', `<div class="menu notifs" role="region" aria-label="Notifications"><header><b>Notifications</b>${unread() ? '<button class="link small" id="hRead">Tout marquer comme lu</button>' : ''}</header>
      ${notes.length ? notes.map((n) => { const [i, c] = NOTIF_ICON[n.kind] || ['info', 'info']; return `<a class="nt${n.read ? '' : ' unread'}" href="${esc(n.link || '#')}"><span class="k ${c}">${ic(i)}</span><span>${esc(n.body)}<time>${esc(ago(n.created_at))}</time></span></a>`; }).join('') : emptyState('bell', 'Aucune notification', 'Vous serez prévenu(e) ici à chaque changement.')}</div>`);
    const r = $('hRead');
    if (r) r.onclick = async (e) => { e.preventDefault(); await sb.from('notifications').update({ read: true }).eq('user_id', me.user.id).eq('read', false); notes.forEach((n) => (n.read = true)); paint(); closeMenus(); };
  };
  return { reload: load };
}
function mountFooter() {
  const f = document.createElement('footer'); f.className = 'foot';
  f.innerHTML = `<div class="in"><span>© Clinique Lumen — version de démonstration. Médecins, adresses et tarifs fictifs. Ne saisissez pas de vraies données de santé.</span><span><a href="index.html">Trouver un médecin</a> · <a href="connexion.html">Espace professionnel</a></span></div>`;
  document.body.appendChild(f);
}

/* ---------- Créneaux ---------- */
/* Créneaux libres (serveur) groupés par jour (heure d'Alger) : { 'AAAA-MM-JJ': [Date…] } */
async function loadSlots(doctorId, fromIso, days) {
  const { data, error } = await sb.rpc('available_slots', { p_from: fromIso, p_days: days, p_doctor: doctorId });
  if (error) throw error;
  const by = {}; (data || []).forEach((s) => { (by[parisDate(s.starts_at)] ||= []).push(s.starts_at); });
  return by;
}
/* Calendrier de créneaux : colonnes par jour, navigation par semaine. */
function slotPicker(el, { doctorId, cols = 5, max = 6, onPick, selected }) {
  let start = todayParis(), expanded = false, cache = {};
  const colsNow = () => (window.innerWidth < 520 ? 3 : cols);
  async function render() {
    const n = colsNow();
    el.innerHTML = `<div class="cal"><div class="cal-nav"><button class="ibtn" data-prev aria-label="Jours précédents" ${start <= todayParis() ? 'disabled' : ''}>${ic('chevL')}</button><div class="grow small muted" style="text-align:center">${esc(dayLabel(start, { day: 'numeric', month: 'long' }))} – ${esc(dayLabel(addDays(start, n - 1), { day: 'numeric', month: 'long' }))}</div><button class="ibtn" data-next aria-label="Jours suivants">${ic('chevR')}</button></div><div class="cal-grid" style="--cols:${n}">${Array.from({ length: n }, () => `<div class="cal-day"><div class="sk line"></div>${skeleton(3, 'line')}</div>`).join('')}</div></div>`;
    qs('[data-prev]', el).onclick = () => { start = addDays(start, -n); if (start < todayParis()) start = todayParis(); render(); };
    qs('[data-next]', el).onclick = () => { start = addDays(start, n); render(); };
    const key = start + ':' + n;
    try { cache[key] ||= await loadSlots(doctorId, start, n); } catch (e) { qs('.cal-grid', el).innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; return; }
    const by = cache[key];
    const total = Object.values(by).reduce((a, b) => a + b.length, 0);
    if (!total) {
      qs('.cal-grid', el).outerHTML = `<div class="next-av">${ic('cal')}<span class="grow">Aucune disponibilité sur ces dates.</span><button class="btn sm" data-find>Prochaine disponibilité</button></div>`;
      qs('[data-find]', el).onclick = async (e) => {
        await busy(e.target, async () => {
          const all = await loadSlots(doctorId, addDays(start, n), 56); const first = Object.keys(all).sort()[0];
          if (!first) return toast('Aucune disponibilité dans les 2 prochains mois', true);
          start = first; render();
        });
      };
      return;
    }
    let more = false;
    qs('.cal-grid', el).innerHTML = Array.from({ length: n }, (_, i) => {
      const d = addDays(start, i), list = by[d] || [];
      if (list.length > max) more = true;
      const shown = expanded ? list : list.slice(0, max);
      return `<div class="cal-day"><b>${esc(dayLabel(d, { weekday: 'short' }))}<small>${esc(dayLabel(d, { day: 'numeric', month: 'short' }))}</small></b>${shown.map((s) => `<button class="slot" data-s="${s}" aria-pressed="${selected === s}" aria-label="${esc(fmtFull(s))}">${fmtTime(s)}</button>`).join('') || '<span class="slot none">—</span>'}</div>`;
    }).join('');
    if (more || expanded) qs('.cal', el).insertAdjacentHTML('beforeend', `<button class="link small cal-more" data-more>${expanded ? 'Voir moins d\'horaires' : 'Voir plus d\'horaires'}</button>`);
    const mb = qs('[data-more]', el); if (mb) mb.onclick = () => { expanded = !expanded; render(); };
    qsa('.slot[data-s]', el).forEach((b) => (b.onclick = () => { selected = b.dataset.s; qsa('.slot', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); onPick && onPick(b.dataset.s); }));
  }
  render();
  let w = colsNow(); window.addEventListener('resize', debounce(() => { if (colsNow() !== w) { w = colsNow(); render(); } }, 200));
  return { refresh: () => { cache = {}; render(); }, goto: (iso) => { start = iso; render(); } };
}

/* ---------- Calendrier (.ics) ---------- */
function downloadIcs(a, doctor) {
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const where = a.mode === 'visio' ? 'Téléconsultation (lien dans votre espace patient)' : [doctor.address, doctor.postal_code, doctor.city].filter(Boolean).join(', ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Clinique Lumen//FR', 'BEGIN:VEVENT', 'UID:' + a.id + '@clinique-lumen', 'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(a.starts_at), 'DTEND:' + z(a.ends_at),
    'SUMMARY:' + ('RDV ' + doctor.name + ' (' + doctor.specialty + ')').replace(/[,;]/g, ' '), 'LOCATION:' + where.replace(/[,;]/g, ' '), 'DESCRIPTION:' + ('Motif : ' + (a.motif || 'Consultation')).replace(/[,;]/g, ' '),
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Rappel RDV', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const l = document.createElement('a'); l.href = url; l.download = 'rdv-clinique-lumen.ics'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
