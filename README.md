# Clinique Lumen — plateforme de prise de rendez-vous

Plateforme médicale complète, inspirée des grands services de prise de RDV en ligne : recherche de médecins, réservation en temps réel, espace patient, espace médecin, administration, messagerie et téléconsultation.

- **En ligne :** https://clinique-gules.vercel.app (et https://massi155.github.io/clinique/)
- **Maquette de départ (sans serveur) :** dépôt [massi155/test-clinique](https://github.com/massi155/test-clinique)

> **Version de démonstration.** Les médecins, adresses et tarifs sont **fictifs**. L'hébergement n'est pas certifié HDS : n'y saisissez pas de vraies données de santé.

## Pages

| Page | Pour qui | Contenu |
|---|---|---|
| `app/index.html` | Tout le monde | Recherche instantanée (spécialité, nom, symptôme, ville, « autour de moi »), autocomplétion, filtres (disponibilité, visio, secteur 1), tri, cartes médecins avec créneaux |
| `app/medecin.html?id=` | Tout le monde | Profil (présentation, diplômes, expérience, langues, tarifs, adresse, horaires), calendrier de créneaux, réservation guidée, favoris, alerte « créneau plus tôt », signalement |
| `app/connexion.html` | Tout le monde | Connexion, inscription patient ou professionnel, mot de passe oublié |
| `app/patient.html` | Patients | Tableau de bord, prochain RDV, RDV à venir / passés (déplacer, annuler, ajouter à l'agenda), visio à la demande, médecins favoris, messagerie, profil, export de ses données |
| `app/pro.html` | Médecins, accueil | Journée, agenda jour / semaine / mois, patients et historique, horaires, absences et congés, profil professionnel avec photo, file de visio, messages, statistiques, assistants |
| `app/admin.html` | Administrateurs | Vue globale, utilisateurs (validation, rôles, suspension), médecins (publication), spécialités, rendez-vous, signalements, journal d'administration |
| `app/visio.html` | Participants | Téléconsultation vidéo (WebRTC), chat, partage d'écran |

## Architecture

- **Front-end :** HTML, CSS et JavaScript sans framework ni étape de build (`app/css/ui.css` = design system, `app/js/sb.js` = composants partagés).
- **Back-end :** Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions), région Paris.
- **Sécurité :** toutes les règles sont appliquées par la base, jamais seulement par l'interface :
  - Row Level Security sur chaque table ; les écritures sensibles passent par des fonctions `SECURITY DEFINER` qui vérifient le rôle (`book_appointment`, `reschedule_appointment`, `cancel_appointment`, `confirm_appointment`, `admin_*`…) ;
  - rôles `patient`, `doctor`, `staff` (accueil), `admin` et statuts `active`, `pending`, `suspended` ; un compte professionnel reste sans aucun accès tant qu'un administrateur ne l'a pas validé ;
  - un médecin ne voit que ses patients et ses RDV ; l'accueil et l'administration voient la clinique ;
  - canaux temps réel privés (`u:<id>`, `pro`, `room:<id>`) autorisés par la base ;
  - réservation transactionnelle : verrou par médecin, vérification du créneau côté serveur, index unique anti-doublon ;
  - journal des actions d'administration (`admin_audit`).
- **Fuseau horaire :** tous les créneaux sont calculés en heure de Paris (changement d'heure géré).
- Migrations SQL : `supabase/migrations/` · fonction d'inscription : `supabase/functions/signup/`.

## Ce qui reste à configurer (hors code)

| Sujet | Où | Pourquoi |
|---|---|---|
| Désactiver « Allow public access » du Realtime | Supabase → Project Settings → Realtime | Oblige tous les canaux temps réel à passer par les règles d'accès |
| Activer la protection contre les mots de passe divulgués | Supabase → Authentication → Sign In / Providers | Refuse les mots de passe connus des fuites |
| Fournisseur d'e-mails (SMTP) | Supabase → Authentication → SMTP | Sans lui, les e-mails « mot de passe oublié » sont très limités |
| URL de redirection | Supabase → Authentication → URL Configuration | Ajouter `https://clinique-gules.vercel.app/app/connexion.html` |
| SMS et e-mails de rappel | Colonnes `email_status` / `sms_status` de `notifications` | Prévu : brancher un fournisseur (ex. Brevo, Twilio) dans une Edge Function |
| Serveur relais vidéo (TURN) | `app/js/visio.js` (`ICE`) | Sans relais, la visio peut échouer derrière certains pare-feu |
| Hébergement de données de santé (HDS), RGPD | Hébergeur et contrats | Obligatoire avant d'accueillir de vrais patients en France |
| Carte interactive | `app/medecin.html` | Un lien OpenStreetMap est fourni ; une carte intégrée demande un fournisseur de tuiles |

## Assistants automatiques

Planification (anti-doublon, liste d'attente), Accueil (pré-tri des demandes de visio par mots-clés), Rappels (24 h avant), Visio (affectation après 3 min). Ce sont des **règles exécutées par la base**, pas de l'IA ; elles se règlent dans l'espace pro (accueil / admin).
