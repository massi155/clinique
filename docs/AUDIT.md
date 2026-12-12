# Audit et plan de refonte — Clinique Lumen (version fonctionnelle)

Date : 12 décembre 2026. Périmètre : dépôt `massi155/clinique` (dossier `app/`) et projet Supabase `clinique` (Paris).
La maquette `massi155/test-clinique` (sans serveur) n'est pas concernée : elle reste une démonstration.

## 1. Architecture actuelle

| Couche | Technologie | Constat |
|---|---|---|
| Front | HTML + CSS + JavaScript sans framework, 4 pages (`index`, `patient`, `clinique`, `visio`) | Simple, rapide, aucune étape de build. On garde ce choix. |
| Client base | `supabase-js` 2.49 chargé depuis jsDelivr | Repli `vendor/supabase.js` **cassé en ligne** : le dossier `vendor/` est exclu par `.gitignore`. |
| Back | Supabase : PostgreSQL + règles RLS + fonctions SQL + 1 fonction Edge `signup` + tâche planifiée chaque minute | Bonne base : la logique métier est côté serveur. |
| Temps réel | Supabase Realtime (changements de tables + canal de signalisation visio) | Fonctionne. |
| Visio | WebRTC pair-à-pair, serveur STUN public, pas de TURN | Échoue derrière certains pare-feu. |
| Hébergement | GitHub Pages + Vercel (fichiers statiques) | OK. |

Tables : `profiles`, `doctors`, `doctor_hours`, `appointments`, `waitlist`, `visio_requests`, `messages`, `notifications`, `agent_log`, `agent_settings`, `clinic_settings`.

## 2. Ce qui fonctionne et sera conservé

- Créneaux calculés côté serveur à partir des horaires (`available_slots`, heure de Paris).
- Réservation par fonction serveur (`book_appointment`) + **index unique anti double réservation** (`appointments_no_double`).
- Annulation, liste d'attente, rappels 24 h, notifications en base.
- Visio à la demande (file, triage par règles, affectation), messagerie, temps réel.
- Les 4 « agents » (règles SQL) et leur journal.

## 3. Problèmes trouvés

### Sécurité (prioritaires)
1. **N'importe qui peut devenir médecin.** Le code clinique `LUMEN-5282` est écrit dans le dépôt public ; avec lui, on crée un compte médecin sans validation.
2. **Tout médecin voit tous les rendez-vous et tous les patients** de la clinique (nom, motif), pas seulement les siens (`is_staff()` regroupe médecin et accueil).
3. Pas de rôle **administrateur**, pas de suspension de compte, pas de journal des actions sensibles.
4. Le canal de signalisation visio (`room:<id>`) n'est pas protégé : un utilisateur connecté qui connaît l'identifiant peut l'écouter.
5. Fonctions internes (`is_staff`, `agent_on`, `my_doctor_id`…) appelables depuis l'API.
6. Protection contre les mots de passe compromis désactivée (réglage Supabase Auth).
7. Le patient peut passer une demande de visio en « terminée » lui-même (sans gravité) ; un médecin peut modifier la ligne `doctors` d'un autre médecin s'il est « staff » (voulu pour l'accueil, mais sans contrôle de champ).

### Fonctionnel
- Pas de profil patient modifiable, pas d'historique, pas de favoris, pas de modification de RDV (seulement annuler).
- Médecins : pas de profil public (présentation, diplômes, tarifs, adresse, langues, photo), pas d'absences/congés, pas de calendrier semaine/mois, pas de liste de patients, pas de statistiques, pas de confirmation de RDV.
- Recherche : un seul filtre par spécialité ; pas de recherche par nom, ville, disponibilité ; pas de tri.
- Notifications : le médecin n'est pas prévenu d'un nouveau RDV ou d'une annulation.
- Pas d'espace administrateur.

### UX / UI
- Le patient a tout sur une seule page très longue ; la réservation se fait dans une colonne latérale éloignée du créneau cliqué (sur mobile, saut de page).
- Le dashboard est en glassmorphism sombre, en décalage avec la nouvelle direction (fond clair, bleu médical).
- États de chargement en texte brut, pas de squelettes ; peu d'états vides soignés.
- Pas de page « profil médecin » partageable.

## 4. Architecture cible

- On garde HTML/CSS/JS + Supabase (pas de nouvelle dépendance).
- **Un design system unique** `app/css/ui.css` (couleurs, typo, boutons, cartes, formulaires, squelettes, modales, onglets) utilisé par toutes les pages.
- Pages :
  - `index.html` : connexion / inscription.
  - `recherche.html` : moteur de recherche (public, sans compte).
  - `medecin.html?id=` : profil public + calendrier + réservation.
  - `patient.html` : tableau de bord patient (RDV à venir et passés, favoris, messages, notifications, profil, proches non inclus).
  - `pro.html` : espace médecin / accueil (agenda jour-semaine-mois, patients, disponibilités, absences, profil pro, statistiques, visio).
  - `admin.html` : administration.
  - `visio.html` : téléconsultation (conservée, restylée).
- Base :
  - rôles `patient`, `doctor`, `staff`, `admin` + statut de compte `active` / `pending` / `suspended`. Un compte professionnel est **en attente** tant qu'un administrateur ne l'a pas validé.
  - un médecin ne voit que **ses** patients et **ses** RDV ; l'accueil et l'admin voient la clinique.
  - nouvelles tables : `specialties`, `doctor_absences`, `favorites`, `reports`, `admin_audit`.
  - fonctions transactionnelles : réserver, déplacer, annuler, confirmer, marquer terminé/absent, avec verrou et vérification serveur.
  - notifications typées (`kind`, `link`) pour le patient **et** le médecin ; colonnes prêtes pour l'envoi e-mail/SMS.

## 5. Plan par phases

| Phase | Contenu |
|---|---|
| 5–6 (d'abord, car tout en dépend) | Migrations : rôles et statuts, cloisonnement médecin, admin, absences, favoris, profils enrichis, statuts de RDV, fonctions de réservation/modification, notifications médecin, journal admin, droits d'exécution |
| 3 | Design system + refonte de toutes les pages |
| 4 | Recherche, profil médecin, réservation en 3 clics, espace patient, espace médecin, espace admin |
| 7 | Tests navigateur de bout en bout sur la vraie base (comptes de test supprimés après) |
| 8 | Responsive (mobile / tablette / desktop), performances |
| 9 | Vérification finale + documentation de ce qui reste à configurer |

## 6. Hors de portée de ce dépôt (à configurer)

- Envoi réel d'e-mails et de SMS : il faut un fournisseur (ex. Brevo, Twilio) et ses clés.
- Serveur TURN pour la visio derrière pare-feu.
- Hébergement certifié **HDS** et conformité RGPD (registre, DPO, contrat de sous-traitance) avant toute vraie donnée de santé.
- Carte géographique : nécessite un fournisseur de cartes ; la recherche par ville et « près de moi » marche sans.
