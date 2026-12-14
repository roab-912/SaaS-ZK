# Espaces organisation · 1.8.0

L’administrateur dispose du volet **Forfait annuel et factures**. Le [guide de facturation des organisations](ABONNEMENTS-ORGANISATIONS.md) précise comment configurer les tarifs Stripe de test et vérifier la transition. Le gestionnaire conserve l’accès aux soldes et aux contrôles. Les invités gardent leur compte gratuit.

## Accès et configuration pilote

Une personne connectée peut créer un espace d’organisation. Elle en devient administrateur, peut inviter comme membre uniquement un compte Clair existant et choisit entre le rôle administrateur et le rôle gestionnaire. Un espace conserve toujours au moins un administrateur. Les gestionnaires préparent des demandes et voient les contrôles de leur espace. Ils ne peuvent ni modifier les rôles d’accès, ni activer un devis, ni administrer les sources.

L’opérateur de Clair provisionne un devis à partir d’une organisation créée. La capacité, les entreprises partenaires distinctes, les modules, le numéro de devis et les dates restent enregistrés dans le même déploiement. L’administrateur de l’organisation confirme l’activation. Les devis identiques peuvent être rejoués sans duplication. Un devis différent ne peut pas réutiliser la même référence. Les périodes d’une organisation ne peuvent pas se chevaucher.

Les identifiants d’entreprise partenaire sont des références propres à chaque organisation. Le même identifiant externe peut ainsi désigner une contrepartie différente dans un autre espace. Les lectures serveur repartent toujours de l’identifiant d’organisation et refusent les dossiers sans appartenance. Les administrateurs peuvent déclarer qu’une source de confiance existante est approuvée par leur organisation. Une rotation de sa clé retire l’approbation locale de l’ancienne clé jusqu’à nouvelle approbation.

Les [deux parcours financés](PARCOURS-1.7.md) partagent leurs reçus et leur réservation. L’adresse du gestionnaire qui a envoyé la demande sert de contact d’aide dans le dossier accepté. Elle reste hors de la preuve publique.

## Données de pilote

Le schéma ajoute les organisations, leurs membres, devis, sources, références partenaires, brouillons et événements d’état. Les abonnements et quotas personnels continuent d’utiliser les tables existantes. Un brouillon reste modifiable et ne réserve aucune unité. À l’envoi, Clair affiche le financeur, le destinataire, la période, l’échéance et les champs publics du contrôle ; une transaction fige la révision, réserve la capacité du devis et crée le lien d’invitation. Une demande envoyée avant la fin du pilote reste honorée jusqu’à sa propre échéance, même si la période du devis se termine entre-temps. Elle garde sa réservation sur le devis d’origine ; aucun nouvel envoi n’est accepté après la fin des droits. La réponse attend la première vérification réussie avant de consommer l’unité. L’import, le calcul local et les vérifications répétées n’affectent jamais les générations personnelles.

Le lien contient un identifiant public opaque et un secret aléatoire dans le fragment de l’URL. Le serveur ne stocke que son empreinte. Il expire à la date limite. Le compte authentifié doit correspondre à l’adresse invitée ; lorsqu’un compte existe déjà, il est associé au dossier à l’envoi. Un compte gratuit créé depuis l’invitation est associé au dossier à son acceptation. Si le destinataire représente plusieurs organisations, il choisit celle qui répond. Le gestionnaire peut renouveler manuellement le lien ; l’ancien est alors révoqué. La livraison par courriel automatique est différée : le gestionnaire copie le lien et le transmet à l’adresse indiquée.

Les événements de membership, d’approbation de source et de cycle de vie d’une demande sont tracés avec l’acteur et la cible. Le journal n’enregistre aucun secret d’invitation, paramètre de dossier ni adresse de courriel.

## Migration et sauvegardes

La migration 7 ajoute les comptes de facturation, les cycles annuels et le registre des accords financiers. Un changement de palier conserve l’identité de la période. Un renouvellement ouvre une nouvelle période. Après le premier passage au forfait annuel, le pilote sert uniquement à honorer les demandes déjà envoyées.

Les migrations 4 à 6 sont additives et idempotentes. La migration 6 ajoute une date limite de vérification, un lien vers la demande précédente et les tables de remise et de suivi humain du [pilote redevances](PILOTE-REDEVANCES.md). La migration 5 ajoute le contexte de demande, les révisions figées et les invitations, sans modifier les lignes des comptes, sessions, circuits, preuves ou réservations personnelles. Les clés étrangères imposent le rattachement des membres, partenaires et destinataires aux bons espaces. La base réelle exige une sauvegarde cohérente hors dépôt avant chaque migration et une restauration vérifiée.

## Validation de la version

Les tests vérifient la reprise des comptes historiques, l’absence d’interférences entre organisations, les comptes personnels inchangés, le dernier contrôle concurrent, les rôles, la révocation de clé, le rollback, la modification des brouillons, l’envoi simultané, le secret haché, l’adresse invitée, la révocation et l’expiration d’un lien, la reprise après reconnexion et le parcours navigateur pour un compte gratuit. Une URL directe vers un espace étranger ou un lien non valide ne révèle pas de dossier.
