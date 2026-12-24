# YODO Payout Server (IP fixe pour reversements automatiques Wave)

Ce mini-serveur autonome exécute uniquement le **webhook SasPay** et le **reversement automatique vers Wave** (`POST /api/v1/payouts/initialize/`), conçu pour tourner sur un hébergeur à **adresse IP fixe** (requis par la whitelist IP de SasPay).

## Déploiement simple en 4 étapes (ex. sur Render — sans ligne de commande)

1. Crée un compte sur **render.com**, clique sur **New → Web Service**, connecte ton dépôt GitHub **`Christ-Hub-pixel/YODO`** et choisis **Docker** (`Dockerfile Path: payout-server/Dockerfile`, plan **Starter** à ~7 $/mois qui fournit des **Static Outbound IPs**).
2. Dans **Environment Variables** sur Render, ajoute :
   - `SASPAY_SECRET_KEY` (ta clé `sk_live_...` avec scope **`BOTH` ou `PAYOUT`**)
   - `SASPAY_WEBHOOK_SECRET` (ton secret webhook)
   - `AUTO_PAYOUT_ENABLED` = `true`
   - `AUTO_PAYOUT_PHONE` = `+2250708924626`
   - `AUTO_PAYOUT_NETWORK` = `wave_ci`
   - `AUTO_PAYOUT_COUNTRY` = `CI`
   - `GITHUB_TOKEN`, `GITHUB_REPO=Christ-Hub-pixel/YODO`, `GITHUB_BRANCH=main`, `ADMIN_PASSWORD`
3. Dans **Render → Connect → Outbound IP Addresses**, copie les adresses IP fixes et ajoute-les dans **SasPay → Développeur → Whitelist IP**.
4. Dans **SasPay → Webhooks**, mets l'URL de ton serveur Render :
   ```text
   https://<ton-service>.onrender.com/api/saspay-webhook
   ```
   Dès qu'un client paie sur la boutique Vercel, SasPay appelle ce serveur à IP fixe qui déclenche immédiatement le virement vers ton Wave `+225 07 08 92 46 26` !
