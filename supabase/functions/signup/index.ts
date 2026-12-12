import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

// Création de compte.
// - Patient : compte actif tout de suite.
// - Médecin / accueil : compte "en attente" ; un administrateur doit le valider avant tout accès aux données.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  try {
    const b = await req.json();
    const email = String(b.email || "").trim().toLowerCase();
    const password = String(b.password || "");
    const fullName = clean(b.full_name, 80);
    const phone = clean(b.phone, 20);
    const role = b.role === "staff" || b.role === "doctor" ? b.role : "patient";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email) || email.length > 160) return json({ error: "Adresse e-mail invalide" }, 400);
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return json({ error: "Mot de passe : 8 caractères minimum, avec au moins une lettre et un chiffre" }, 400);
    if (fullName.length < 2) return json({ error: "Indiquez votre nom" }, 400);
    if (phone && !/^[+0-9 ().-]{6,20}$/.test(phone)) return json({ error: "Numéro de téléphone invalide" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

    let doctorId: string | null = null;
    if (role === "doctor") {
      if (b.doctor_id) {
        const { data: d } = await admin.from("doctors").select("id,user_id").eq("id", String(b.doctor_id)).maybeSingle();
        if (!d) return json({ error: "Fiche médecin introuvable" }, 400);
        if (d.user_id) return json({ error: "Cette fiche médecin a déjà un compte" }, 409);
        doctorId = d.id;
      } else {
        const spe = clean(b.specialty, 60);
        if (spe.length < 3) return json({ error: "Indiquez votre spécialité" }, 400);
        const { data: d, error } = await admin.from("doctors").insert({
          name: /^dr\.?\s/i.test(fullName) ? fullName : "Dr " + fullName, specialty: spe, visio: b.visio !== false, published: false,
        }).select("id").single();
        if (error) return json({ error: "Création de la fiche médecin impossible" }, 500);
        doctorId = d.id;
      }
    }

    const { data: u, error: e1 } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
    if (e1 || !u.user) {
      if (doctorId && !b.doctor_id) await admin.from("doctors").delete().eq("id", doctorId);
      const exists = /already|registered|exists/i.test(e1?.message || "");
      return json({ error: exists ? "Un compte existe déjà avec cet e-mail" : "Création du compte impossible" }, exists ? 409 : 500);
    }
    const status = role === "patient" ? "active" : "pending";
    const { error: e2 } = await admin.from("profiles").insert({ id: u.user.id, role, status, full_name: fullName, phone: phone || null });
    if (e2) {
      await admin.auth.admin.deleteUser(u.user.id);
      if (doctorId && !b.doctor_id) await admin.from("doctors").delete().eq("id", doctorId);
      return json({ error: "Création du profil impossible" }, 500);
    }
    if (doctorId) await admin.from("doctors").update({ user_id: u.user.id }).eq("id", doctorId);
    await admin.from("agent_log").insert({ agent: "Système", message: `Nouveau compte ${role === "patient" ? "patient" : (role === "doctor" ? "médecin" : "accueil") + " (à valider)"} : ${fullName}.` });
    await admin.from("admin_audit").insert({ actor_id: u.user.id, action: "account.signup", target: u.user.id, details: { role, status } });
    return json({ ok: true, role, status });
  } catch (_e) {
    return json({ error: "Requête invalide" }, 400);
  }
});
