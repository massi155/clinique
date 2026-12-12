/* Connexion à la base Supabase + petits outils partagés par les pages de l'application. */
const SB_URL = 'https://piahzjnfxzgmcpcfoaxc.supabase.co';
const SB_KEY = 'sb_publishable_HUQ26oOApzXvwT5PKyYpsw_uCvC5k_-'; // clé publique (protégée par les règles RLS de la base)
const sb = window.supabase.createClient(SB_URL, SB_KEY);
const TZ = 'Europe/Paris';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.getElementById(id);
const fmt = (d, o) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...o }).format(new Date(d));
const fmtTime = (d) => fmt(d, { hour: '2-digit', minute: '2-digit' });
const fmtDay = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtFull = (d) => fmtDay(d) + ' à ' + fmtTime(d);
const parisDate = (d) => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-'); // AAAA-MM-JJ
const todayParis = () => parisDate(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ago = (d) => { const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 60000)); return m < 1 ? "à l'instant" : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
const initials = (n) => String(n || '?').replace(/^Dr\.?\s+/i, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function toast(t, bad) {
  const el = document.createElement('div'); el.className = 'toast' + (bad ? ' bad' : ''); el.textContent = t; el.setAttribute('role', 'status');
  document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
}
function errMsg(e) { return (e && (e.message || e.error_description || e.error)) || 'Une erreur est survenue'; }

/* Vérifie la session et le rôle ; redirige sinon. Renvoie { user, profile }. */
async function requireRole(roles) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('index.html'); return new Promise(() => {}); }
  await sb.realtime.setAuth(session.access_token); // le temps réel doit écouter avec les droits de l'utilisateur, pas en anonyme
  const { data: profile } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if (!profile) { await sb.auth.signOut(); location.replace('index.html'); return new Promise(() => {}); }
  if (!roles.includes(profile.role)) { location.replace(profile.role === 'patient' ? 'patient.html' : 'clinique.html'); return new Promise(() => {}); }
  return { user: session.user, profile };
}
async function logout() { await sb.auth.signOut(); location.replace('index.html'); }
