# Espaces organisation · 1.2.0

## Accès et configuration pilote

Une personne connectée peut créer un espace d’organisation. Elle en devient administrateur, peut inviter comme membre uniquement un compte Clair existant et choisit entre le rôle administrateur et le rôle gestionnaire. Un espace conserve toujours au moins un administrateur. Les gestionnaires préparent des demandes et voient les contrôles de leur espace. Ils ne peuvent ni modifier les rôles d’accès, ni activer un devis, ni administrer les sources.

L’opérateur de Clair provisionne un devis à partir d’une organisation créée. La capacité, les entreprises partenaires distinctes, les modules, le numéro de devis et les dates restent enregistrés dans le même déploiement. L’administrateur de l’organisation confirme l’activation. Les devis identiques peuvent être rejoués sans duplication. Un devis différent ne peut pas réutiliser la même référence. Les périodes d’une organisation ne peuvent pas se chevaucher.

Les identifiants d’entreprise partenaire sont des références propres à chaque organisation. Le même identifiant externe peut ainsi désigner une contrepartie différente dans un autre espace. Les lectures serveur repartent toujours de l’identifiant d’organisation et refusent les dossiers sans appartenance. Les administrateurs peuvent déclarer qu’une source de confiance existante est approuvée par leur organisation. Une rotation de sa clé retire l’approbation locale de l’ancienne clé jusqu’à nouvelle approbation.

## Données de pilote

Le schéma ajoute les organisations, leurs membres, devis, sources, références partenaires, brouillons de contrôle et événements d’état. Les abonnements et quotas personnels continuent d’utiliser les tables existantes. Un brouillon ne réserve aucune unité. L’envoi et l’activation de la réservation métier arrivent avec l’invitation 1.3. Lors de l’envoi, la réservation pointe vers le devis d’origine. La remise attend la première vérification réussie avant de consommer l’unité. L’import, le calcul local et les vérifications répétées n’affectent jamais les générations personnelles.

Les événements de membership et d’approbation d’une source sont tracés avec l’acteur, la cible, le rôle autorisé et l’état. Le journal n’enregistre aucune donnée de dossier ni adresse de courriel.

## Migration et sauvegardes

La migration 4 crée seulement des tables et index supplémentaires après les migrations individuelles 1 à 3. Elle est idempotente et ne modifie pas les lignes des comptes, sessions, circuits, preuves ou réservations personnelles. Les clés étrangères imposent le rattachement des membres et partenaires à leur espace et empêchent la suppression de données encore référencées. Les brouillons et devis pilotes peuvent être supprimés avec l’instance de démonstration. La base réelle exige une sauvegarde cohérente hors dépôt avant chaque migration et une restauration vérifiée.

## Validation de la version

Les tests vérifient la reprise des comptes historiques, l’absence d’interférences entre deux organisations, les comptes personnels inchangés, le dernier contrôle concurrent, les limites des rôles, la révocation de clé, l’idempotence, le rollback sur erreur et le parcours de création d’un brouillon. Une URL directe vers une organisation étrangère répond comme un espace introuvable.
