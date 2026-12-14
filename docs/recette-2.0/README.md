# Clair 2.0 · Recette des contrôles financés

Le 14 décembre 2026, deux organisations de démonstration ont traité **20 dossiers** sur la même installation. Chacune a consommé 10 unités. Le fournisseur commun a répondu gratuitement. Un tiers sans compte a pu vérifier chaque preuve. Après restauration, les 20 preuves et les 40 reçus correspondaient aux originaux.

[Installer, ajouter un client et restaurer](EXPLOITATION.md) · [Consulter les mesures brutes](mesures.json) · [Rejouer les tests](../TESTING.md)

## Vérifier un résultat

| Contrôle de septembre 2026  | Résultat public | Fichiers de démonstration                                                                                                     |
| --------------------------- | --------------: | ----------------------------------------------------------------------------------------------------------------------------- |
| Redevances                  |        300,00 € | [Preuve](royalties.preuve.clair) · [Référence de demande](royalties.demande.clair) · [Reçus et verdict](royalties.recus.json) |
| TVA des ventes après avoirs |         19,10 € | [Preuve](vat.preuve.clair) · [Référence de demande](vat.demande.clair) · [Reçus et verdict](vat.recus.json)                   |

1. Télécharger les fichiers bruts. Ouvrir **Vérifier une preuve** et choisir le fichier `.preuve.clair`. Ajouter la référence `.demande.clair` pour comparer la preuve au contrôle attendu. En situation réelle, demander cette référence au commanditaire par un canal indépendant.
2. Lire séparément le calcul, la correspondance avec la demande et le statut de la source. Une signature identifie la clé qui a signé le lot. L’organisation doit encore établir qui détient cette clé et quelles données la source garantit.
3. Comparer les empreintes des reçus. La remise par le fournisseur coûte zéro unité. Le commanditaire confirme une unité pour la vérification. La relecture du même résultat ne consomme rien de plus.

Les clés sont fictives et propres à cette exécution. Le [registre archivé](sources.clair) permet de reproduire le verdict à cette date. Une autre installation peut indiquer une source inconnue. Le registre expire après sept jours et les signatures sont soumises à une limite de fraîcheur. Pour une démonstration à jour, relancer la recette. Ne jamais approuver ces clés de démonstration en production.

### Retrouver les montants à la main

- **Redevances** — La vente de 12 000 € du produit A et son avoir de 2 000 € donnent une base de 10 000 €. La vente de 5 000 € du produit B est exclue. Le taux de 3 % donne 300,00 €. Le [calcul de référence](../../tests/helpers/royalty-oracle.mjs) travaille en centimes entiers avec `BigInt`, indépendamment du circuit. Il arrondit une seule fois en fin de période, les demi-centimes à l’écart de zéro. Voir les [lignes fictives](../../tests/helpers/royalties.mjs) et les [cas de référence](../../tests/royalty-oracle.test.mjs).
- **TVA** — Les [deux pièces UBL fictives](../../tests/helpers/ubl.mjs) passent par le validateur et la signature du lot. Les 21,38 € de TVA facturée, diminués de 2,28 € sur l’avoir, donnent 19,10 €. La portée du résultat est décrite dans le [guide TVA](../TVA.md).

| Cas de redevances à 3 %                          | Montant de référence |
| ------------------------------------------------ | -------------------: |
| Vente A de 100 € et avoir B de 25 €              |               3,00 € |
| Vente B de 100 € sans ligne A                    |               0,00 € |
| Avoir A de 100 € rattaché à une vente antérieure |              −3,00 € |
| Vente A de 0,50 €                                |               0,02 € |
| Avoir A de 0,50 €                                |              −0,02 € |
| Deux ventes A distinctes de 0,50 €               |               0,03 € |
| Lot vide explicitement confirmé et signé         |               0,00 € |

Le retrait d’une ligne signée, un avoir sans rattachement ou une pièce dupliquée doivent être refusés. Une preuve valable pour un autre contrat ou une autre demande ne permet pas de répondre à ce dossier. Voir les [contrôles du lot](../../tests/shared/royalties.test.mjs) et les [contrôles de la preuve](../../tests/shared/royalties-proof.test.mjs).

## Reproduire sur une installation isolée

Après [installation](EXPLOITATION.md), depuis la racine du dépôt, choisir la commande adaptée.

| Commande PowerShell                               | Exercice                                                                                                                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run test:release`                        | Une série de quatre dossiers, avec coupures et restauration. C’est le scénario de la CI Linux.                                                                          |
| `npm.cmd run test:release -- 5`                   | Cinq séries, soit vingt dossiers. Une pause de 61 secondes entre les séries respecte les limites de débit.                                                              |
| `npm.cmd test -- tests/release-evidence.test.mjs` | Recompiler et vérifier les deux preuves publiées, les signatures, les références et les empreintes des reçus à la date d’enregistrement. Seul ce test fixe son horloge. |

Le [scénario](../../scripts/recette-2.0.mjs) crée un [serveur local distinct](../../tests/helpers/release-server.mjs) avec une base temporaire, une clé éphémère, un opérateur, deux gestionnaires et un compte gratuit. Il crée les organisations par l’API, active leurs devis, fait approuver la source par chacune, envoie les invitations et inverse les rôles TVA et Redevances entre les deux organisations à chaque paire. Le fournisseur calcule les preuves UltraHonk dans le processus client. Les fichiers publics sont déposés dans un nouveau sous-dossier de `data/release-2.0/`. Clés, identifiants et preuves changent à chaque exécution. Comparer les montants et les garanties.

## Mesure sur le poste de recette

Windows x64 10.0.26300, Node 24.22.2, un processus serveur et une base SQLite locale. Les deux organisations demandent, remettent et vérifient par paires. Le client calcule ses deux preuves l’une après l’autre. Les durées de remise et de vérification couvrent les appels HTTP initiaux jusqu’à la lecture de la réponse, hors calcul local de la preuve et hors répétitions. Les percentiles prennent le rang entier supérieur.

| Mesure                                                             | Observations |     Médiane | 95e centile |     Maximum |
| ------------------------------------------------------------------ | -----------: | ----------: | ----------: | ----------: |
| Remise                                                             |           20 |   724,59 ms | 1 313,13 ms | 1 342,33 ms |
| Vérification du commanditaire                                      |           20 | 1 157,28 ms | 1 548,38 ms | 3 141,92 ms |
| Attente avant compilation sans cache, validation et file comprises |           24 |     2,50 ms |   994,85 ms | 1 025,57 ms |
| Acquisition du verrou SQLite par `BEGIN IMMEDIATE`                 |          104 |     0,01 ms |     0,03 ms |     0,04 ms |

Aucune erreur de verrouillage observée. Le pic de mémoire résidente du serveur atteint **222,66 Mio**. La base a grandi de **31 744 octets par dossier** en moyenne, d’après les pages SQLite hors journal. Le temps processeur du serveur, opérations de préparation et relectures incluses, représente **1,6414 seconde par dossier**, hors démarrage, restauration et génération côté client. Pour estimer la part processeur, multiplier le prix d’une heure de processeur par `1,6414 / 3 600`. Ajouter la mémoire, les périodes d’inactivité, le stockage, les sauvegardes, le réseau, l’exploitation et la redondance selon l’hébergement retenu.

Ces petits lots utilisent une capacité de 10. Les tests spécialisés éprouvent séparément **50 lignes de redevances** et **500 pièces de TVA**. La capacité d’import ne garantit pas la capacité de preuve. Le test numérique vérifie une ligne hors périmètre à 10¹² centimes, un résultat de 4 294 967 295 centimes et le refus du centime suivant. Les durées ci-dessus ne prédisent ni celles des lots maximaux ni le débit à grande échelle.

### Coupures et restauration

| Incident simulé                      | Durée locale | Contrôle effectué                                                                        |
| ------------------------------------ | -----------: | ---------------------------------------------------------------------------------------- |
| Arrêt forcé après remise             |    400,57 ms | Redémarrage et renvoi de deux dossiers avec récupération des mêmes reçus de remise       |
| Arrêt forcé après débit              |    425,39 ms | Redémarrage et relecture des deux reçus de vérification à l’identique, sans second débit |
| Sauvegarde à chaud                   |     24,23 ms | Copie SQLite en présence du journal WAL, contrôle d’intégrité et empreinte               |
| Restauration dans un répertoire neuf |    380,90 ms | Contrôle de l’empreinte, redémarrage et lecture des deux soldes                          |

La comparaison complète après reprise a retrouvé les 20 preuves et les deux reçus de chaque dossier. Elle vient après le chronométrage. La migration depuis la base du tag 1.0 (schéma 3) et les étapes intermédiaires est vérifiée séparément. La 2.0 conserve le schéma 7 de la 1.9, les versions des modules et les formats de preuve. La [procédure d’exploitation](EXPLOITATION.md) couvre la copie avant migration et le retour arrière.

## Contrôles de confidentialité et de compatibilité

La recette a inspecté les chemins d’API, les corps JSON de **321 échanges HTTP** et **50 entrées de journal applicatif**. Aucun des 11 marqueurs privés ni des 15 noms de champs interdits n’a été trouvé. Les secrets d’accès sont admis uniquement aux étapes prévues pour l’authentification et les invitations. Les références publiques du contrat, de la période et du partenaire restent visibles. Le test navigateur complète le contrôle des requêtes réellement émises par le poste du répondant.

| Garantie examinée                                                                                                     | Tests associés                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parcours guidé, réponses déclarées ou signées selon la demande, invité gratuit, partage à un tiers et confidentialité | [Navigateur](../../tests/organizations.spec.mjs), [pilote Redevances](../../tests/funded-pilot.test.mjs), [pilote TVA](../../tests/funded-vat.test.mjs)                       |
| Cloisonnement, dernière unité concurrente, changement de période et répétitions                                       | [Invitations](../../tests/server/invitations.test.mjs), [stockage](../../tests/server/repository.test.mjs), [organisations](../../tests/server/routes/organizations.test.mjs) |
| Paiement, champs transmis à Stripe et traitement des notifications                                                    | [Facturation des organisations](../../tests/server/organization-billing.test.mjs), [abonnements](../../tests/billing.test.mjs)                                                |
| Signatures, lot vide signé, arrondis, capacités maximales et limites numériques                                       | [Redevances](../../tests/royalties-crypto.test.mjs), [TVA](../../tests/vat-crypto.test.mjs), [preuves archivées](../../tests/release-evidence.test.mjs)                       |
| Migration des archives, essais, abonnements, quotas, invitations et réservations                                      | [Copie et restauration](../../tests/database-copy.test.mjs), [migrations](../../tests/server/database.test.mjs)                                                               |
| Vérification portable sous Windows x64                                                                                | [Distribution](../../tests/offline-distribution.test.mjs), [mode d’emploi](../OFFLINE.md)                                                                                     |

Le scénario à deux organisations fonctionne en mode démonstration. Les tests du paiement utilisent un client Stripe simulé et des notifications signées de test. Aucune carte ni transaction réelle n’a été utilisée. Cette observation couvre les flux testés. Les journaux du futur hébergeur, les sauvegardes et un parcours de paiement avec les prix du client restent à contrôler sur l’infrastructure de déploiement.

## Étendre le parcours et décider du pilote

Le [test Passage](../../tests/funded-passage.test.mjs) ajoute une règle uniquement au serveur de test. Une source signe ensemble une minute, deux coordonnées fictives et le lien à la demande. Le témoin privé conserve le point exact et le pseudonyme du boîtier. Le même moteur et le même registre d’unités servent à vérifier le résultat. Le test couvre aussi les sorties de zone ou de créneau, une signature altérée et le réemploi dans un autre dossier.

Seules TVA et Redevances sont proposées aux clients. Une extension réelle exige notamment un circuit audité, un import guidé et un rapport adapté. Pour le pointage, il faut aussi qualifier le matériel, relier le porteur au boîtier, gérer les clés et examiner la collecte. Un pointage seul ne prouve ni la durée d’une visite ni la qualité d’un soin.

**À valider avec le premier client avant commercialisation**

- Faire réaliser le parcours par un gestionnaire et un répondant non techniques sur leurs postes, puis faire relire le résultat par un tiers, y compris sur un second poste déconnecté.
- Faire confirmer le périmètre du contrat, les avoirs, l’arrondi, les lots vides, la source autorisée ou la déclaration admise et les modalités de renouvellement des clés.
- Confirmer les tarifs, les unités, les prix Stripe de test et le fonctionnement du paiement complet.
- Fixer les volumes de pointe, le délai de réponse cible, la perte de données acceptable et le délai de reprise. Rejouer les mesures avec ces volumes sur l’hébergement retenu.

La mesure concerne un serveur unique. Après plusieurs pilotes payants reproductibles, réévaluer la file des tâches, l’idempotence, l’état partagé et la base transactionnelle avant de multiplier les instances. Une promesse de haute disponibilité exige un essai de basculement pendant une vérification, avec le même reçu, une seule unité débitée et une restauration chronométrée sur une autre infrastructure.
