# Déploiement sur Vercel — Imam Planning

## Étapes

1) Ajouter `vercel.json` à la racine du projet (au même niveau que `package.json`).

2) Sur Vercel : https://vercel.com/new
   - Importer le projet (GitHub recommandé) ou "Import Project" depuis le dossier local (via Vercel CLI).
   - Project Name : `imam-planning` (le sous-domaine sera `imam-planning.vercel.app` si disponible).

3) Paramètres de build
   - Framework Preset : **Vite**
   - Build Command : **npm run build**
   - Output Directory : **dist**

4) Variables d’environnement (Settings → Environment Variables)
   - `VITE_SUPABASE_URL` : (URL de ton projet Supabase)
   - `VITE_SUPABASE_ANON_KEY` : (clé anonyme)
   - Ajoute-les pour **Production** et **Preview**.

5) Déployer → Vercel génère une URL publique.

## Liens à partager

- Vue publique : `https://<ton-domaine>/public?id=TON_ID_PUBLIC`
- Vue admin : `https://<ton-domaine>/?id=TON_ID_PUBLIC&edit=TON_EDIT_ID`
