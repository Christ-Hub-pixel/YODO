# YODO Clothing Brand — Architecture du projet

Boutique e-commerce streetwear (**YODO Clothing Brand**, Côte d'Ivoire, devise **F CFA / XOF**) construite en HTML / CSS / JavaScript natif (ES Modules), avec une scène 3D Three.js, un backend serverless Node.js déployable sur **Vercel**, paiement Mobile Money via **SasPay**, comptes clients chiffrés et back-office d'administration.

## Fonctionnalités principales

- **Vitrine & Catalogue** : page d'accueil avec scène 3D Three.js (`0.170.0`), pages Boutique, Homme, Femme, Streetwear et Fiche produit avec visuels multi-angles, filtres et favoris (`localStorage`).
- **Panier & Paiement SasPay** : panier persistant, codes promo (`YODO10`, `BIENVENUE`), zones de livraison dynamiques (`data/store-config.json`), paiement Mobile Money (Wave, Orange Money, MTN MoMo, Moov Money) et repli WhatsApp.
- **Comptes clients chiffrés** : compte client obligatoire avant checkout, matricule unique (`YODO-CL-XXXX`), mots de passe hachés en `scrypt`, coffre chiffré **AES-256-GCM** (`data/customers.enc`), historique et suivi de commande.
- **Espace Admin** (`/pages/admin.html`) : authentification par nom + mot de passe, CRUD produits, upload d'images (validation binaire JPG/PNG/WebP), gestion des tarifs/promos/bannière/maintenance et suivi de préparation (`data/orders-status.json`).
- **Persistance hybride** : écriture sur disque en local (`dev-server.mjs`), ou commits automatiques via l'API GitHub (`GITHUB_TOKEN`) en production sur Vercel.

## Arborescence

```text
YODO/
├── index.html                   # Accueil + hero 3D
├── style.css / admin.css        # Feuilles de style boutique & admin
├── dev-server.mjs               # Serveur local (statique + routes /api/*)
├── vercel.json                  # Routage 403 /data/* + en-têtes sécurité
├── .env.example                 # Variables d'environnement documentées
├── api/                         # Fonctions serverless Node.js (>= 18)
│   ├── _admin.js                # Auth admin, cookies HMAC, lecture/écriture dépôt
│   ├── _customers.js            # Coffre AES-256-GCM, scrypt, sessions clients
│   ├── _saspay.js               # Helpers SasPay, pagination, rate limit, HMAC
│   ├── admin-auth.js            # Connexion / déconnexion admin
│   ├── admin-store.js           # CRUD produits & configuration boutique
│   ├── admin-upload.js          # Upload sécurisé des photos produit
│   ├── admin-orders.js          # Liste commandes SasPay & statuts livraison
│   ├── create-checkout.js       # Création session SasPay (prix recalculés serveur)
│   ├── verify-payment.js        # Vérification cryptographique du paiement
│   ├── saspay-webhook.js        # Webhook signé HMAC + persistance statut
│   ├── customer-auth.js         # Inscription / connexion / profil client
│   ├── customer-orders.js       # Historique commandes du client connecté
│   └── track-order.js           # Suivi public par référence + téléphone
├── data/
│   ├── store-config.json        # Paramètres publics (bannière, zones, promos)
│   ├── orders-status.json       # Statuts commandes (accès public bloqué)
│   └── customers.enc            # Coffre clients chiffré (accès public bloqué)
├── js/                          # Modules ES frontend
├── pages/                       # Pages HTML (boutique, panier, compte, admin...)
├── assets/                      # Photos produits, logos, vidéos
└── tests/
    └── security.test.mjs        # Tests automatisés (node --test)
```

## Variables d'environnement

Copier `.env.example` vers `.env.local` pour le développement local (ou les configurer dans Vercel → *Settings* → *Environment Variables*) :

- `SASPAY_SECRET_KEY` : clé secrète SasPay (`sk_test_...` ou `sk_live_...`).
- `SASPAY_ENV` : `sandbox` ou `live`.
- `SASPAY_WEBHOOK_SECRET` : secret de signature webhook SasPay (16+ caractères).
- `ADMIN_NAME` : nom complet requis à la connexion admin (défaut : `Dogou Yohann`).
- `ADMIN_PASSWORD` : mot de passe admin (12+ caractères recommandés).
- `ADMIN_SESSION_SECRET` : secret de signature des sessions admin (optionnel).
- `CUSTOMER_ENC_KEY` : clé de chiffrement AES-256-GCM pour `data/customers.enc` (recommandé en production).
- `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH` : requis sur Vercel pour la persistance des modifications admin, clients et webhooks.

## Lancement local

```bash
npm start
```

Le serveur démarre sur `http://localhost:3000` et expose automatiquement les routes `/api/*`.

## Tests

```bash
npm test
```

Exécute la suite native `node --test` vérifiant les helpers cryptographiques, la validation des téléphones et URLs SasPay, le rate limiting, la protection `vercel.json` et l'intégrité du catalogue.

## Déploiement Vercel

- `vercel.json` bloque l'accès public direct à `/data/customers.enc` et `/data/orders-status.json` (`403 Forbidden`).
- Configurez les en-têtes de sécurité (`CSP`, `HSTS`, `X-Frame-Options`, `X-Robots-Tag`, `Cache-Control`).
- Aucune dépendance npm n'est requise (`engines.node >= 18`).
