# Démontrer Clair 2.0 de bout en bout

[Voir les 23 étapes en vidéo](../videos/2026-12-14/clair-2.0.mp4?raw=true) · [Retour à l’accueil du dépôt](../README.md)

Le scénario se joue avec deux fenêtres. Atelier Clair finance le contrôle. Le partenaire répond gratuitement. Pour montrer la vérification publique, ouvrez ensuite un autre navigateur sans vous connecter.

## Démarrer une session

Avec [Node.js 24.22.2](../.node-version) et npm, ouvrez un terminal à la racine du projet. Après un premier `npm ci`, choisissez **une** des deux commandes.

| Objectif                                                   | Commande                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Démontrer tous les contrôles sans abonnement ni clé Stripe | `npm run demo:clair`                                                                                |
| Montrer aussi les forfaits et la facturation de test       | `npm run demo:clair -- --stripe` après la [configuration Stripe](#présenter-les-abonnements-stripe) |

Sous PowerShell, utilisez `npm.cmd` si l’exécution de `npm.ps1` est bloquée. Attendez l’affichage de **Clair · démonstration isolée**. Gardez le terminal ouvert. Il indique le mot de passe temporaire des deux comptes et le chemin du dossier `data/demo-clair/session-…` de ce lancement.

1. Dans une fenêtre normale, ouvrez [Clair](http://localhost:3003), cliquez sur **Connexion** et connectez-vous avec `gestion@example.test`.
2. Dans une fenêtre privée, ouvrez la même adresse et connectez-vous avec `partenaire@example.test`. Deux onglets d’une même fenêtre partageraient la connexion.
3. Gardez le dossier de la session à portée de main. Utilisez des données fictives uniquement. Le premier calcul peut nécessiter un accès Internet pour obtenir les paramètres cryptographiques publics.

Chaque lancement crée une base en mémoire, une clé de signature éphémère, une source approuvée **Facturation Atelier** et quatre contrôles pour trois partenaires. La base habituelle du projet reste intacte. La vidéo commence avec les comptes connectés.

## Retrouver les actions

- **Vue d’ensemble** permet de choisir un contrôle. **Espaces organisation** regroupe les demandes envoyées et les forfaits des organisations. **Demandes reçues** rassemble les dossiers auxquels répondre.
- **Vérifier une preuve** reste accessible sans connexion. Ouvrez **Plus** pour retrouver les preuves archivées, les circuits, les sources et l’aide.
- Après connexion, cliquez sur votre initiale en haut à droite pour ouvrir **Espace personnel**, **Mon abonnement** ou vous déconnecter. Le bouton d’apparence permet de passer du thème clair au thème sombre.
- Sur téléphone, ouvrez le menu en haut à gauche. **Plus** déplie les outils complémentaires dans ce menu.

## 1. Demander des redevances

Dans la fenêtre du demandeur, cliquez sur **Redevances sur ventes** depuis la vue d’ensemble. Vérifiez que l’organisation active est **Atelier Clair**.

| Champ                           | Valeur de la démo                        |
| ------------------------------- | ---------------------------------------- |
| Entreprise partenaire           | `FR00000000000`                          |
| Adresse du contact invité       | `partenaire@example.test`                |
| Période                         | Du 01/09/2026 au 30/09/2026              |
| Date limite de réponse          | Conserver la date proposée               |
| Référence et version du contrat | `C-1` et `1`                             |
| Référence du produit            | `SKU-A`                                  |
| Taux de redevance (%)           | `3`                                      |
| Niveau d’origine accepté        | **Déclaration et pièces justificatives** |

1. Cliquez sur **Enregistrer le brouillon**. Aucune unité n’est réservée à ce stade.
2. Dans **Mes demandes**, ouvrez **Vérifier les informations avant l’envoi**. Relisez le récapitulatif et cliquez sur **Envoyer la demande de contrôle**.
3. Cliquez sur **Copier le lien** et collez-le dans la barre d’adresse de la fenêtre privée. Le partage de l’invitation est manuel. Le lien est masqué dans la vidéo.

Le solde passe à **3 disponibles · 1 réservé · 0 consommé**.

## 2. Répondre gratuitement

Dans la fenêtre du partenaire, saisissez `FR00000000000` comme nom d’entreprise. Cliquez sur **Accepter et ouvrir mon dossier**. Le bandeau indique que le contrôle est pris en charge par Atelier Clair.

1. Dans **Reprendre avec un lot préparé**, sélectionnez `redevances.clair` dans le dossier de cette session.
2. Cliquez sur **Calculer ma réponse**. Attendez **Votre réponse est prête**.
3. Relisez les informations publiques et le niveau d’origine. Le montant attendu est **300,00 €**. Cliquez sur **Transmettre ma réponse** et attendez **Réponse transmise**.

Pour retrouver le montant, retirez l’avoir de 2 000 € des ventes de 12 000 € du produit A. Les 5 000 € du produit B sont exclus. À 3 %, la redevance sur 10 000 € est de 300 €. Le taux et le résultat permettent donc de déduire les ventes nettes à l’arrondi près.

## 3. Vérifier et accepter le montant

Revenez dans la fenêtre du demandeur. Ouvrez **Espaces organisation** ou actualisez la page. Dans **Mes demandes**, filtrez sur **À vérifier** puis cliquez sur **Vérifier le résultat · 1 contrôle**.

Vérifiez la période, le partenaire, la référence du produit et la mention **Calcul vérifié sur les données déclarées**. La première vérification réussie consomme une unité. Le solde devient **3 disponibles · 0 réservé · 1 consommé**. Cliquez sur **Accepter le montant** pour enregistrer la décision humaine. Cette décision n’entraîne aucun débit supplémentaire.

## 4. Montrer la vérification publique

1. Dans le dossier vérifié, ouvrez **Aperçu avant partage**. Téléchargez la référence de la demande et la preuve publique. Conservez les fichiers privés du partenaire sur son appareil.
2. Dans un autre navigateur, ouvrez [Vérifier une preuve](http://localhost:3003/?view=verify) sans vous connecter. Dans **Parcourir les fichiers**, sélectionnez la **preuve publique téléchargée**.
3. Cliquez sur **Ajouter la référence (facultatif)** et sélectionnez la référence obtenue du demandeur. Pour un contrôle réel, recevez cette référence séparément par un canal de confiance.
4. Cliquez sur **Vérifier la preuve**. Vérifiez que la preuve est valide et correspond à la demande attendue. Sans la référence, la concordance reste non évaluée.

Le tiers n’a besoin d’aucun abonnement. Il voit les montants et les identifiants publics. La vérification ne consomme aucune unité.

## 5. Refaire le parcours avec une source signée

Revenez à la **Vue d’ensemble** du demandeur et créez une nouvelle demande. Réutilisez le même partenaire, la même adresse et la même période. Copiez le nouveau lien après l’envoi.

| Contrôle                                    | Paramètres à choisir                                                                                              | Lot à ouvrir côté partenaire | Résultat                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| TVA facturée                                | Source attendue **Facturation Atelier**                                                                           | `tva-signee.clair`           | 21,38 € de TVA sur les ventes moins 2,28 € sur l’avoir donnent **19,10 €**. |
| Redevances sur ventes, variante facultative | Même contrat, produit et taux. Choisir **Données signées par une source approuvée**, puis **Facturation Atelier** | `redevances-signees.clair`   | **300,00 €** avec une origine signée.                                       |

Le partenaire ouvre le nouveau lien, accepte le dossier, charge le lot, calcule et transmet sa réponse. Le demandeur vérifie le résultat et l’origine. Après les deux contrôles de la vidéo, le solde est **2 disponibles · 0 réservé · 2 consommés**. La variante facultative consomme une troisième unité si elle est vérifiée.

Les deux XML du dossier permettent d’examiner les pièces fictives de TVA. La clé privée du générateur n’est pas exportée. La signature atteste le lien avec la source enregistrée, qui reste responsable de la complétude du lot. Pour montrer la signature manuelle et la révocation, utilisez la [démo TVA dédiée](demo-tva/DEMONSTRATION.md).

## Présenter les abonnements Stripe

Cette partie est facultative. Pour éviter qu’un forfait limité à un module remplace le pilote pendant la présentation, montrez la facturation après les contrôles.

### Préparer le poste une fois

Si le poste est déjà configuré, exécutez `npm run stripe:demo`. Le résultat attendu est **3 sur 3** et **Configuration locale prête**. Passez alors au lancement avec `--stripe`.

Sur une nouvelle installation, suivez ces étapes.

1. Installez [Stripe CLI](https://docs.stripe.com/stripe-cli/use-cli). Sur Windows, vérifiez `stripe.exe --version`.
2. Si `.env` est absent, copiez [le modèle](../.env.example). Configurez les [prix mensuels de test et les clés](BILLING.md) du même environnement. Renseignez `BILLING_MODE=stripe`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ESSENTIAL`, `STRIPE_PRICE_PRO` et `STRIPE_WEBHOOK_SECRET`. Pour obtenir le secret de test, connectez la CLI au même environnement et utilisez `stripe.exe listen --print-secret`. Gardez `ALLOW_LIVE_PAYMENTS=false`. Ne partagez jamais le fichier ni les secrets.
3. Laissez `STRIPE_ORGANIZATION_PLANS=[]` pour installer les offres de démonstration. Lancez `npm run stripe:demo` pour consulter les tarifs de démo existants sans modification.
4. Lancez `npm run stripe:demo -- --apply` pour créer les tarifs annuels manquants et le taux fictif de 20 % dans Stripe test. La commande renseigne les identifiants dans le fichier local et refuse de remplacer des offres personnalisées. Elle réutilise les tarifs de démo compatibles aux exécutions suivantes.
5. Lancez `npm run demo:clair -- --stripe`. Le serveur local ouvre son propre relais Stripe CLI et utilise son secret de signature en mémoire. Aucun deuxième relais n’est nécessaire pour le port 3003.

Ces prix illustrent la démo. Le taux de 20 % sert à la simulation. Les éventuels frais de mise en service ne sont pas inclus.

| Forfait de test   | Partenaires actifs | Contrôles par an | Annuel HT | Annuel TTC simulé |
| ----------------- | -----------------: | ---------------: | --------: | ----------------: |
| TVA               |                  5 |               20 |   2 400 € |           2 880 € |
| Redevances        |                 10 |               40 |   4 800 € |           5 760 € |
| TVA et redevances |                 25 |              120 |   7 200 € |           8 640 € |

### Montrer la facture et le paiement de test

1. Connectez-vous avec `gestion@example.test`. Ouvrez **Espaces organisation → Forfait annuel et factures**. Enregistrez **Atelier Clair**, `compta@example.test`, **1 rue du Test**, **75000 Paris**, **FR**. Laissez le numéro de TVA vide.
2. Cliquez sur **Voir le tarif · TVA et redevances**. Vérifiez les deux modules, 25 partenaires, 120 contrôles et **8 640 €** dont **1 440 €** de taxes. Le tarif doit être relu après cinq minutes. La vidéo s’arrête ici.
3. Pour poursuivre en simulation, cliquez sur **Confirmer et ouvrir Stripe test**. Vérifiez que vous êtes en mode test. Utilisez uniquement une [carte de test Stripe](https://docs.stripe.com/testing) comme `4242 4242 4242 4242`, avec une date future et un CVC fictif de trois chiffres. N’utilisez aucune donnée bancaire réelle.
4. Au retour, cliquez si nécessaire sur **Actualiser le statut**. Vérifiez la facture et le forfait actif. Une facture payée en mode test fait passer l’organisation du pilote au forfait choisi. Pour montrer les offres individuelles, utilisez **Mon abonnement** dans un compte de démonstration distinct. Elles sont indépendantes des contrôles financés.

Pour changer de forfait ou suspendre le renouvellement, consultez le [guide de facturation des organisations](ABONNEMENTS-ORGANISATIONS.md).

## Terminer ou recommencer

- **Ctrl+C** arrête le serveur et son relais. La base en mémoire disparaît. Les lots fictifs restent dans le dossier de session et les objets de test restent dans Stripe. Si vous avez simulé un abonnement, gérez-le avant de fermer la session ou depuis le tableau de bord Stripe de test.
- Pour rejouer la démonstration, relancez la commande et utilisez le nouveau mot de passe, les nouveaux liens et les nouveaux lots. Une autre session utilise une autre clé.
- Si l’invitation ne s’ouvre pas, vérifiez l’adresse du compte dans la fenêtre privée et le port **3003**. Si un lot signé est refusé, vérifiez son nom, la période et le dossier de session.
- Pour aller plus loin, essayez la [vérification hors ligne](OFFLINE.md) ou la [recette avec deux organisations](recette-2.0/README.md).
