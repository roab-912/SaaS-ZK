# Contrat des demandes de contrôle · 1.7.0

Le [catalogue](../shared/control-catalog.mjs) identifie les règles par leur identifiant et leur version. Les modules financés TVA et Redevances sont tous deux en version 2. La création, l’invitation, le calcul et la vérification utilisent cette définition. Les anciennes demandes conservent leur contexte. Le contrôle [TVA autonome](TVA.md) conserve ses programmes historiques.

## Contexte partagé

Valider strictement la demande avec le schéma commun et les paramètres propres à la version du module. Calculer SHA-256 sur les octets UTF-8 du JSON canonique du tableau `["clair-control-context/1", contexte]`. Le sérialiseur partagé trie récursivement les clés des objets, conserve l’ordre des tableaux et produit du JSON compact. Les dates civiles utilisent YYYY-MM-DD. Le résultat est une chaîne hexadécimale minuscule de 64 caractères. Le [vecteur fixé](../tests/shared/control-catalog.test.mjs) sert de référence aux implémentations indépendantes. Cette empreinte a un domaine distinct de l’empreinte historique du circuit et de l’engagement sur le lot privé.

L’identifiant public de demande, sa révision, les deux entreprises, la période, l’échéance, le module et sa version, la politique de source et les paramètres métier sont tous engagés. Pour les redevances, inclure contrat, version du contrat, référence vendeur, taux en points de base et devise. Le calcul du pilote porte sur les ventes nettes HT moins avoirs éligibles, avec arrondi unique sur la période. Le traitement des soldes négatifs et la correspondance article/contrat restent à confirmer avec le premier client.

En mode déclaré, le résultat désigne les données comme déclarées par le partenaire. En mode signé, la demande fige émetteur, empreinte de clé, propriétaire et exigence éventuelle d’indépendance. La vérification contrôle ces attentes contre une source de confiance configurée par les parties. Le rapprochement du contexte doit utiliser les attentes conservées par le commanditaire ou fournies séparément au tiers. Un hash calculé à partir du seul fichier reçu ne démontre ni sa concordance au dossier ni la véracité des données.

## Cycle du dossier

| Événement autorisé                                                  | Nouvel état      | Unité du forfait |
| ------------------------------------------------------------------- | ---------------- | ---------------- |
| Création du brouillon                                               | Brouillon        | Disponible       |
| Envoi par le gestionnaire                                           | Invité           | Réservée         |
| Acceptation par le destinataire                                     | En cours         | Réservée         |
| Remise recevable par l’invité                                       | À vérifier       | Réservée         |
| Première vérification réussie à la demande du gestionnaire          | Vérifié          | Consommée        |
| Déclin de l’invitation, annulation ou expiration avant vérification | Fermé avec motif | Libérée          |

Le [modèle de transitions](../shared/control-lifecycle.mjs) exprime l’état cible d’une unité. L’envoi réserve maintenant le devis d’origine et crée l’invitation dans la même transaction que le contexte figé. L’acceptation, le déclin, l’annulation et l’expiration mettent à jour l’unité de manière idempotente. Le destinataire authentifié est rattaché à ce dossier, puis choisit l’entreprise concernée s’il est membre de plusieurs espaces. Le [pilote de redevances](PILOTE-REDEVANCES.md) relie la remise, les deux reçus et le débit à la première vérification réussie. La [TVA financée](PARCOURS-1.7.md) suit le même cycle avec une clôture signée obligatoire. L’import, le calcul local, les relectures et la vérification publique restent gratuits.

Pour les deux contrôles, le rapport enregistre séparément le calcul cryptographique, la provenance (déclarée ou signature et approbation datée), et la concordance avec le contexte attendu (y compris « non évaluée » en vérification libre).

## Données présentes et prévues pour les lots suivants

| Entité                                              | Identité et liens à préserver                                                                             |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Organisation, appartenance et entreprise partenaire | Organisation propriétaire, utilisateur et permissions, entreprise partenaire indépendante de ses contacts |
| Demande et révision                                 | Identifiant opaque, révision, contexte figé, empreinte et état                                            |
| Invitation                                          | Demande, compte destinataire, empreinte du secret, échéance, statut et révocation                         |
| Réservation                                         | Demande financée, organisation et période d’imputation d’origine, état unique                             |
| Remise, vérification et décision                    | Révision du lot, enveloppe publique, deux reçus distincts, verdicts observés et historique                |

## Compatibilité et sauvegarde

La version 1.7 utilise la base issue de la migration 6 du pilote sans nouvelle migration. Le corpus comprend les formats génériques `clair-proof/1` et `/2` (valeurs publiques), `/3` (attestations publiques), `/4` (attestations privées), ainsi que la famille TVA. Rejouer les tests des enveloppes et attestations sous `tests/shared/` et les vérifications TVA, y compris les exemples générés par `scripts/vat-demo-fixtures.mjs`.

Avant une migration sur une installation, créer une copie cohérente de sa base avec l’API de sauvegarde SQLite, y compris les transactions validées dans le journal WAL. Ouvrir la copie en lecture seule et vérifier que `PRAGMA integrity_check` renvoie `ok`. Conserver cette copie hors Git, avec les protections de la base d’origine. Répéter cette opération sur l’instance concernée avant le futur changement de schéma.
