# Contrôles financés et recette du pilote · 1.7.0

## Côté demandeur

1. Sur l’accueil, choisissez **Demander un contrôle** ou ouvrez directement **TVA facturée** ou **Redevances sur ventes**. Vérifiez le nom de l’organisation active et le solde de son devis.
2. Choisissez le partenaire, son adresse, la période et la date de remise. Pour la TVA, sélectionnez la source qui certifie la clôture. Pour les redevances, indiquez le contrat, sa version, le produit et le taux. Précisez si une déclaration suffit ou si une signature est nécessaire.
3. Enregistrez le brouillon. Relisez le récapitulatif et confirmez l’envoi. Copiez le lien et transmettez-le à la personne invitée. Le partage du lien reste manuel.
4. Dans **Mes demandes**, filtrez sur **À vérifier**. Choisissez **Vérifier le résultat · 1 contrôle**. Le rapport indique le calcul et la provenance. Quand l’entreprise du lot porte un identifiant différent du nom du partenaire, confirmez leur correspondance avant d’accepter le montant.
5. Pour une précision, ouvrez le fil du dossier. Une correction après remise passe par une nouvelle demande liée avec confirmation d’une nouvelle réservation.

L’envoi réserve une unité sur le devis d’origine. La remise ouvre une fenêtre de vérification de 30 jours. Seule la première vérification réussie consomme cette unité. La relecture, la clarification, la décision humaine et la vérification publique restent gratuites. L’annulation et l’expiration avant débit libèrent la réservation.

## Côté invité

Ouvrez le lien, connectez-vous avec l’adresse invitée ou créez un compte gratuit. Si plusieurs entreprises sont proposées, choisissez celle que vous représentez. L’acceptation ouvre le dossier précis, y compris depuis un compte qui possède aussi un abonnement personnel. **Répondre à une demande** permet de le retrouver plus tard.

| Étape | TVA facturée | Redevances sur ventes |
| --- | --- | --- |
| Préparer mes pièces | Importer la clôture signée .clair contenant les XML UBL. La personne habilitée peut aussi importer les XML et signer pour la source demandée. | Importer les factures et avoirs UBL ou reprendre un lot .clair. Déclarer le lot complet ou le faire signer selon la demande. |
| Calculer ma réponse | Vérifier les dates, les ventes, les avoirs et la signature. | Vérifier le contrat, la référence vendeur, le taux et le lot. |
| Relire et transmettre | Relire le nombre de pièces, la TVA des ventes, celle des avoirs et le montant net. | Relire le produit, le taux, les volumes, la provenance et le montant. Un taux positif et le montant permettent d’estimer les ventes nettes du produit, à l’arrondi près. |

**Transmettre ma réponse** envoie uniquement la preuve publique et la référence du dossier. Le contexte public contient notamment les identifiants de demande et d’organisation, le partenaire, la révision, la période, l’échéance et les paramètres métier. En mode signé, la clôture jointe contient l’identifiant d’entreprise, la source et les dates de validité. Factures, lignes, masques et clés privées restent sur l’appareil. L’adresse du gestionnaire apparaît dans le dossier accepté en cas de difficulté.

Un calcul vérifié confirme que la règle s’applique au lot engagé dans la preuve. L’origine d’un lot déclaré reste déclarative. Une signature atteste que la source approuvée a signé la clôture. L’exhaustivité initiale repose sur cette source. La TVA financée exige toujours une signature.

## Compatibilité et tests automatisés

Le module TVA financé est en version 2. Son programme Noir 3 utilise le format public `clair-proof/vat-2` et un manifeste UBL signé `clair-vat-manifest/2`. Le descripteur contient le contexte figé et son empreinte. Noir impose la valeur publique dérivée de l’empreinte du circuit et les deux dates exactes. Le vérificateur recalcule les empreintes, contrôle les valeurs publiques, la signature et la clé requise. Le serveur compare le contexte au dossier conservé à l’envoi. Un tiers peut saisir l’empreinte de demande indépendante dans les options avancées.

Les anciens programmes TVA 1 et 2 conservent leur format `clair-proof/vat-1`. Une preuve personnelle reste vérifiable mais ne peut solder une demande financée. Un brouillon ancien peut être mis à jour en le réenregistrant. Pour les anciennes invitations sans circuit de demande, annuler puis réinviter préserve l’historique. La version 1.7 conserve le schéma SQLite 6.

- `npm test -- tests/funded-vat.test.mjs tests/funded-pilot.test.mjs` produit de vraies preuves, contrôle les quotas et refuse la réutilisation dans un autre dossier, même après remplacement des paramètres publics.
- `npm run build` puis `npm run test:e2e:built -- tests/organizations.spec.mjs` exerce le même invité gratuit sur les deux dossiers avec un affichage de 390 pixels, un fichier erroné, la correction, la navigation au clavier et la vérification anonyme.

## Recette avec des personnes non techniques

**Statut** — protocole prêt, aucune session humaine réalisée. Les résultats automatisés ne comptent pas dans les taux ci-dessous.

Prévoir cinq gestionnaires et cinq répondants. Utiliser uniquement des données fictives. Chaque personne réalise les deux tâches. Alterner l’ordre des modules entre participants, sans leur montrer le chemin à suivre.

- Gestionnaire. Demander la TVA de septembre puis les redevances sur une référence à 3 %, envoyer les invitations et vérifier les résultats.
- Répondant. Accepter chaque invitation, importer, corriger une pièce ou un lot inadéquat, calculer, montrer le contenu partagé puis transmettre.
- Avant chaque confirmation, demander qui paie, quand, quelles informations le partenaire verra et ce qui restera privé. Demander ce que prouve la signature par rapport au calcul.

| Rôle et tâche | Réussites sans aide | Payeur et champs compris | Temps actif / calcul | Abandons, erreurs et aides |
| --- | --- | --- | --- | --- |
| Gestionnaire · TVA | À mesurer | À mesurer | À mesurer | À relever |
| Gestionnaire · Redevances | À mesurer | À mesurer | À mesurer | À relever |
| Répondant · TVA | À mesurer | À mesurer | À mesurer | À relever |
| Répondant · Redevances | À mesurer | À mesurer | À mesurer | À relever |

Viser au moins quatre réussites sans aide sur cinq dans chaque ligne et cinq personnes sur cinq capables d’identifier le payeur et les données publiques. Pour chaque blocage, consigner le rôle, l’étape, le message observé, la correction et le résultat du nouvel essai. Valider les libellés et la compréhension des informations publiques avant la validation du pilote.
