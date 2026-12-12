# Contrat des demandes de contrôle · 1.1.0

Le catalogue de [contrôles](../shared/control-catalog.mjs) identifie chaque règle par le couple identifiant/version. La TVA autonome continue à utiliser son programme Noir existant. Les définitions TVA et Redevances financées décrivent les futures demandes. Leur champ `requestCircuit` reste nul jusqu’à la livraison d’un circuit approuvé capable de contraindre le contexte. Une interface d’envoi devra vérifier cette disponibilité ainsi que l’activation du module pour l’organisation.

## Contexte partagé

Valider strictement la demande avec le schéma commun et les paramètres propres à la version du module. Calculer SHA-256 sur les octets UTF-8 du JSON canonique du tableau `["clair-control-context/1", contexte]`. Le sérialiseur partagé trie récursivement les clés des objets, conserve l’ordre des tableaux et produit du JSON compact. Les dates civiles utilisent YYYY-MM-DD. Le résultat est une chaîne hexadécimale minuscule de 64 caractères. Le [vecteur fixé](../tests/shared/control-catalog.test.mjs) sert de référence aux implémentations indépendantes. Cette empreinte a un domaine distinct de l’empreinte historique du circuit et de l’engagement sur le lot privé.

L’identifiant public de demande, sa révision, les deux entreprises, la période, l’échéance, le module et sa version, la politique de source et les paramètres métier sont tous engagés. Pour les redevances, inclure contrat, version du contrat, référence vendeur, taux en points de base et devise. Le calcul du pilote porte sur les ventes nettes HT moins avoirs éligibles, avec arrondi unique sur la période. Le traitement des soldes négatifs et la correspondance article/contrat restent à confirmer avec le premier client.

En mode déclaré, le résultat désigne les données comme déclarées par le partenaire. En mode signé, la demande fige émetteur, empreinte de clé, propriétaire et exigence éventuelle d’indépendance. La vérification devra contrôler ces attentes contre une source de confiance configurée par les parties. Le rapprochement du contexte doit utiliser les attentes conservées par le commanditaire ou fournies séparément au tiers. Un hash calculé à partir du seul fichier reçu ne démontre ni sa concordance au dossier ni la véracité des données.

## Cycle du dossier

| Événement autorisé | Nouvel état | Unité du forfait |
| --- | --- | --- |
| Création du brouillon | Brouillon | Disponible |
| Envoi par le gestionnaire | Invité | Réservée |
| Acceptation par le destinataire | En cours | Réservée |
| Remise recevable par l’invité | À vérifier | Réservée |
| Première vérification réussie à la demande du gestionnaire | Vérifié | Consommée |
| Déclin de l’invitation, annulation ou expiration avant vérification | Fermé avec motif | Libérée |

Le [modèle de transitions](../shared/control-lifecycle.mjs) exprime l’état cible d’une unité. Les futurs services appliqueront les autorisations et écriront la transition, le reçu et la réservation dans une transaction. Une reprise doit retrouver le reçu existant. Une vérification refusée laisse le dossier en attente. L’import, le calcul local, les relectures et la vérification publique restent gratuits. Une demande de clarification ou l’acceptation humaine est une décision historisée distincte.

Le rapport présentera séparément le calcul cryptographique, la provenance (déclarée ou signature et approbation datée), et la concordance avec le contexte attendu (y compris « non évaluée » en vérification libre).

## Données prévues pour les lots suivants

| Entité | Identité et liens à préserver |
| --- | --- |
| Organisation, appartenance et entreprise partenaire | Organisation propriétaire, utilisateur et permissions, entreprise partenaire indépendante de ses contacts |
| Demande et révision | Identifiant public opaque, révision, contexte figé, empreinte et état |
| Invitation | Demande, destinataire, empreinte du secret, échéance et révocation |
| Réservation | Demande financée, organisation et période d’imputation d’origine, état unique |
| Remise, vérification et décision | Révision du lot, enveloppe publique, deux reçus distincts, verdicts observés et historique |

## Compatibilité et sauvegarde

Le schéma SQLite et les enveloppes restent ceux du dépôt de départ. Le corpus comprend les formats génériques `clair-proof/1` et `/2` (valeurs publiques), `/3` (attestations publiques), `/4` (attestations privées), ainsi que la famille TVA. Rejouer les tests des enveloppes et attestations sous `tests/shared/` et les vérifications TVA, y compris les exemples générés par `scripts/vat-demo-fixtures.mjs`.

Avant une migration sur une installation, créer une copie cohérente de sa base avec l’API de sauvegarde SQLite, y compris les transactions validées dans le journal WAL. Ouvrir la copie en lecture seule et vérifier que `PRAGMA integrity_check` renvoie `ok`. Conserver cette copie hors Git, avec les protections de la base d’origine. Répéter cette opération sur l’instance concernée avant le futur changement de schéma.
