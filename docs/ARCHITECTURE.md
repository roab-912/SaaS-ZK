# Architecture

## Livraison 2.0

Le registre assemblé par `createFundedRegistry` associe à chaque version la règle, ses paramètres, le constructeur du circuit, la correspondance avec la demande figée, la validation de la liaison et la projection du reçu. Le serveur repose sur cette définition pour toute la chaîne des contrôles financés. Seules TVA et Redevances sont enregistrées par défaut. Les définitions supplémentaires proviennent du code de l’application au démarrage. Aucun fichier client ne peut ajouter une règle de confiance.

[Le test de pointage](../tests/funded-passage.test.mjs) injecte un module fictif sur un serveur isolé. Il conserve les routes de demande, d’invitation, de calcul, de remise et de vérification, le registre d’unités et le moteur Noir. Le couple temps-position est signé en une seule valeur privée pour interdire la combinaison de plusieurs événements. Les deux coordonnées fictives sur 10 bits et la minute de la journée sont encodées dans un entier. Le pseudonyme est l’UUID privé de l’attestation. Le champ signé lie le pointage à l’empreinte de la demande, le circuit est reconstruit à partir du contexte et de la clé convenue. Chaque intervalle inclut sa borne basse et exclut sa borne haute.

Consulter les [mesures de la recette](recette-2.0/README.md) et la [procédure de migration et de reprise](recette-2.0/EXPLOITATION.md).

Le MVP conserve ses écrans, classes CSS, routes HTTP et tables SQLite. Les enveloppes historiques clair-proof/1 restent compatibles ; clair-proof/2 ajoute un résultat public vrai ou faux et des valeurs publiques lisibles.

## Responsabilités

Le [contrat des demandes de contrôle](CONTROLES.md) définit les modules TVA et Redevances, le contexte versionné des dossiers et les règles de réservation du parcours financé. Les migrations 4 et 5 ajoutent les espaces organisation, les devis pilotes, les révisions figées et les invitations à secret haché. Voir [Espaces organisation](ORGANISATIONS.md).

| Couche              | Emplacement                                | Responsabilité                                                                     |
| ------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Interface           | src/features/                              | Un module par écran ou fonctionnalité ; aucune dépendance aux SDK cryptographiques |
| Composants partagés | src/components/                            | Présentation réutilisable                                                          |
| Services navigateur | src/lib/                                   | HTTP, téléchargement, formatage et cycle de vie du worker                          |
| Domaine             | shared/                                    | Arbre typé, validation, empreintes, paramètres publics et enveloppe de preuve      |
| Application ZK      | zk/operations.mjs, zk/registry.mjs         | Contrat commun et sélection explicite d’un moteur approuvé                         |
| Adaptateur Noir     | zk/noir/                                   | Traduction Noir, compilation, WASM et preuve UltraHonk                             |
| Composition HTTP    | server/app.mjs                             | Assemblage des dépendances et ordre des middlewares                                |
| Routes              | server/routes/                             | Authentification, facturation, organisations, circuits/preuves et émetteurs        |
| Services serveur    | server/billing.mjs, server/compiler.mjs    | Cycle Stripe et compilation bornée/cachée                                          |
| Persistance         | server/database.mjs, server/repository.mjs | Schéma, migration idempotente et requêtes SQL paramétrées                          |

```mermaid
flowchart LR
  UI[Écrans React] --> Domain[Domaine public]
  UI --> Client[Services navigateur]
  Client --> HTTP[Routes et services serveur]
  HTTP --> Repo[Repository SQLite]
  HTTP --> Compiler[Registre des compilateurs]
  Compiler --> NoirCompiler[Compilateur Noir]
  Compiler --> CircomCompiler[Circom et préparation PLONK / FFLONK]
  Client --> Worker[Worker local]
  Worker --> Operations[Contrat ZK]
  Operations --> Registry[Registre des moteurs]
  Registry --> NoirRuntime[Noir / UltraHonk]
  Registry --> CircomRuntime[Circom / PLONK / FFLONK]
```

Les données privées passent du formulaire au worker uniquement. La compilation reçoit le circuit public ; l’enregistrement reçoit l’enveloppe publique, jamais le témoin.

## Moteurs disponibles

Le catalogue `shared/engines.mjs` expose Noir / UltraHonk, Circom / PLONK et Circom / FFLONK. Le champ optionnel `circuit.engine` conserve le choix sans modifier les anciens circuits. Les adaptateurs Circom résident dans `zk/circom/`. Voir [ENGINES.md](ENGINES.md) pour les paramètres, limites et compatibilité.

## Ajouter un moteur ZK

1. Créer un dossier zk/nom-du-moteur avec un identifiant versionné et stable, puis l’ajouter au catalogue shared/engines.mjs.
2. Fournir un adaptateur serveur avec id et compile(circuit), retournant hash et artifact, éventuellement source. L’empreinte correspond exactement au domaine canonique.
3. Fournir un adaptateur navigateur avec id, prove({circuit, compiled, values, onProgress}) et verify({envelope, compiled, onProgress}). Le premier retourne une enveloppe publique, le second {valid: boolean}.
4. Enregistrer statiquement le compilateur dans createCompiler (server/compiler.mjs) et l’adaptateur navigateur dans src/zk.worker.js. Aucun chemin de module n’est lu depuis un fichier de preuve.
5. Sélectionner le même identifiant dans compileForEngine et launchProof. Les vérifications sélectionnent automatiquement le moteur indiqué par l’enveloppe, parmi ceux explicitement enregistrés.
6. Ajouter des tests dédiés pour le contrat, de vraies preuves, les falsifications et la libération des ressources, puis le parcours navigateur.

Le registre vérifie les méthodes requises, refuse les doublons et les moteurs inconnus. Le compilateur contrôle l’empreinte renvoyée par l’adaptateur. Le worker contrôle l’empreinte et l’identifiant du moteur avant de l’appeler.

### Contrat de l’enveloppe v1

Le format v1 utilise une preuve binaire encodée en base64 et un tableau de paramètres publics hexadécimaux. Le premier paramètre lie les 248 premiers bits de SHA-256 au circuit ; les suivants suivent l’ordre des entrées publiques. Le moteur doit contraindre ces valeurs et disposer d’un encodage capable de représenter ce contexte. Un moteur ayant une autre sémantique nécessite un adaptateur explicite ou une nouvelle version d’enveloppe, pas une interprétation approximative de v1.

Les adaptateurs reconstruisent leurs clés depuis le circuit compilé. Une clé de vérification fournie librement par le détenteur d’une preuve n’est jamais utilisée.

### Contrat de l’enveloppe v2

Un circuit de version 2 contraint le résultat de la règle à un booléen public placé immédiatement après le contexte. L’enveloppe clair-proof/2 ajoute result et publicData, dont la concordance avec les paramètres encodés est contrôlée par parseProof. buildProofEnvelope construit ces champs à partir des paramètres réellement produits par le moteur. Les consommateurs doivent distinguer la validité cryptographique du résultat de la règle.

shared/evaluate.mjs évalue localement les données avant le calcul pour signaler champs manquants, divisions par zéro et dépassements. Ce diagnostic ne remplace jamais les contraintes des moteurs. shared/validation.mjs traduit les erreurs de schéma en messages indiquant les champs concernés, sans reprendre les valeurs rejetées.

### Provenance des entrées signées

shared/attestations.mjs fournit le format versionné, les signatures Web Crypto, les empreintes et les contrôles de provenance. Une entrée signed référence une politique de source liée à l’empreinte du circuit. L’enveloppe clair-proof/3 joint les attestations publiques attendues. clair-proof/4 ajoute les signatures privées Noir : seules les dates sont exposées dans privateAttestations, les attestations privées sont retirées de l’export. shared/private-attestations.mjs définit le message binaire signé et la liaison des dates ; zk/noir/private-signatures.mjs génère les contraintes SHA-256/P-256 et prépare le témoin privé. Les moteurs qui ne déclarent pas cette capacité sont refusés. zk/operations.mjs ajoute à la vérification ZK les contrôles de signature, de valeur publique et d’approbation courante. Les écrans ne traitent jamais une clé embarquée comme une autorité. Voir [SOURCES.md](SOURCES.md).

## Compatibilité et migration

- Le schéma public des circuits et son empreinte canonique sont conservés.
- Le moteur historique noir-beta9-ultrahonk-0.87 reste enregistré avec keccakZK activé.
- Les exports et sélecteurs de fichiers utilisent `.clair` ; les protocoles JSON et les archives SQLite restent inchangés.
- Le démarrage ajoute seulement les tables/index manquants ; il ne réinitialise pas les comptes.
- Les anciens mots de passe restent vérifiables et sont re-hachés après une connexion réussie.
- L’application serveur peut être importée sans ouvrir un port ; startServer est testable et propose un arrêt explicite.

L’architecture reste volontairement celle d’un MVP à un processus : le registre, les limites de débit, la file de compilation et les verrous Stripe sont locaux au processus.

## Vérificateur portable

`offline/` fournit une interface indépendante et un serveur limité à la boucle locale. La compilation et la vérification réutilisent les adaptateurs ZK du projet dans un processus isolé. `scripts/build-offline.mjs` assemble les modules explicitement autorisés, leurs dépendances, Node et les paramètres publics. `server/routes/offline.mjs` distribue cette archive avec un instantané `clair-trust/2` du registre, validé par `shared/trust-snapshot.mjs`. Le même registre est disponible sans compte via `GET /api/verification-registry`. Les deux vérificateurs partagent `shared/verification-report.mjs`, qui distingue calcul, provenance et comparaison. Seule la demande figée permet au commanditaire d’exporter sa référence séparément. Le statut de la source est relu à chaque consultation du dossier, sans modifier le reçu de remise. Aucun secret du serveur n’entre dans le paquet. Les détails d’utilisation, de confiance et de préparation sont dans [OFFLINE.md](OFFLINE.md).

Les offres sont centralisées dans server/plans.mjs. La migration SQLite v2 ajoute le plan et les réservations de génération sans supprimer les données existantes. Le repository applique les quotas de stockage et de génération dans des transactions. Les routes administrateur ne renvoient que des statistiques agrégées aux identifiants autorisés. Voir [BILLING.md](BILLING.md) pour les règles de comptage et Stripe.

## Circuits prêts à utiliser

La page Mes circuits présente un catalogue : majorité, revenu strictement supérieur à un seuil, revenus couvrant trois fois un loyer et département francilien. La sélection ouvre directement le formulaire de génération sans enregistrer le modèle. Le circuit public version 2 est enregistré au lancement de la génération, après validation des données et des attestations, ou lors d’un enregistrement explicite dans l’éditeur. Personnaliser un modèle ne conserve donc pas une copie non modifiée dans l’espace utilisateur. Un circuit identique déjà présent est réutilisé, sans consommer de place supplémentaire. Les données privées ne sont jamais préremplies ni envoyées lors de cet enregistrement.

Les modèles et leurs paramètres publics initiaux sont définis dans src/features/circuits/catalog-model.js. Le moteur par défaut est Noir ; les options avancées du catalogue permettent de choisir un autre moteur. Le bouton Circuit personnalisé ouvre l’éditeur existant. Depuis un modèle, Personnaliser ce circuit permet notamment de configurer des attestations : les modèles de départ utilisent des valeurs déclarées.

Les seuils de revenus et les loyers sont exprimés en euros entiers par mois. Le seuil de majorité est une date publique, initialisée à la date d’il y a 18 ans, et ajustable dans le formulaire. Les seuils effectivement utilisés sont inclus dans la preuve ; le vérificateur doit les examiner.

## Programme TVA spécialisé

Le modèle TVA utilise un programme Noir fixe, une matrice privée bornée à 500 pièces et un relevé exhaustif signé. Le contrat de données est dans shared/vat.mjs ; zk/noir/vat-source.mjs émet le programme et zk/noir/vat-runtime.mjs construit les engagements et témoins privés. L’interface est dans src/features/vat/. Les routes, quotas, archives, registre d’émetteurs et vérificateur portable existants sont réutilisés. Voir [TVA.md](TVA.md) pour le périmètre, les formats et la limite de confiance sur l’exhaustivité.

## Adaptateur UBL

shared/ubl.mjs normalise les factures après contrôles ; shared/vat-documents.mjs définit la traçabilité privée et son engagement signé. src/lib/ubl-validation.js exécute les XSD et Schematron embarqués, et src/features/vat/ubl-import.js gère le lot local. scripts/build-ubl-assets.mjs reconstruit les ressources officielles épinglées sans téléchargement. Aucun endpoint serveur n’accepte les factures XML. Le programme Noir TVA reste indépendant de la syntaxe UBL. Voir [UBL.md](UBL.md).

## Parcours guidés

JourneySteps fournit les repères d’étapes accessibles. VatPage conserve le lot privé en mémoire pendant l’import, la signature et la preuve. VatAuthority est affiché dans ce même parcours ; son callback onReady transmet le lot signé au parent, qui revérifie le registre, la signature et les empreintes avant de poursuivre. Le lot ne rejoint ni l’état global de l’application, ni le stockage du navigateur, ni une nouvelle route serveur. Quitter la page arrête les opérations en cours. Le téléchargement du lot reste possible pour une remise à une autre personne. Les réglages cryptographiques et le collage JSON/JWK sont des options avancées. Voir [UX.md](UX.md).

## Facturation intégrée

server/billing.mjs coordonne la synchronisation Stripe et les verrous par compte. server/billing-checkout.mjs gère les sessions Elements de souscription et de remplacement de carte, puis leur confirmation autoritative. server/billing-management.mjs gère le statut masqué, les prévisualisations, changements d’offre et le renouvellement. Les routes restent dans server/routes/billing.mjs et les tarifs dans server/pricing.mjs.

src/features/billing/PaymentPage.jsx assemble les pages Clair. CheckoutPayment et InvoicePayment isolent les deux parcours du SDK navigateur ; src/lib/stripe-client.js charge Stripe à la demande. Ces pages sont chargées paresseusement et naviguées dans des documents distincts pour conserver l’isolation des pages ZK. Voir [BILLING.md](BILLING.md).

## Durcissement de sécurité

server/audit.mjs centralise les événements de sécurité expurgés ; server/runtime-policy.mjs définit les branches et minima Node admis pour la production et les distributions. La compilation Noir est exécutée dans zk/noir/compile-worker.mjs avec contrôle des chemins temporaires par compile-path.mjs, délai et ressources bornées. Le processus HTTP ne charge pas le SDK du compilateur pour effectuer le travail.

Les polyfills navigateur génériques ont été remplacés par src/lib/browser-globals.js et une injection limitée aux trois globals nécessaires. La validation utilise Zod 4 ; le format canonique des circuits et les versions ZK sont conservés. Voir [l’audit](AUDIT-SECURITE-2026-11-02.md).
