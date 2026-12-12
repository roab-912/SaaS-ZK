# Préparer un lot de redevances

La version 1.4 ajoute la préparation locale de lots déclarés ou signés par référence de produit. Elle pose le format de données destiné au circuit de preuve de la version 1.5 ; elle ne calcule pas encore le montant de redevance dans un circuit Noir.

## Parcours

1. La personne invitée accepte une demande de redevances dans **Demandes reçues** et ouvre **Préparer mon lot de redevances**.
2. Elle exporte depuis son logiciel de facturation les factures UBL 2.1 de type 380 et les avoirs UBL 2.1 de type 381 de la période demandée.
3. Clair vérifie les fichiers sur l’appareil, lit les lignes et leur référence vendeur, puis rapproche leur montant avec la base taxable du document.
4. Le résumé affiche uniquement les totaux du produit demandé. Les autres produits restent inclus dans l’engagement du lot complet.
5. Si la demande accepte une déclaration, la personne confirme l’exhaustivité et télécharge un lot déclaré. Si une source est exigée, la source convenue signe le manifeste sur l’appareil avec sa clé P-256.

L’import et le calcul ne transmettent ni facture, ni ligne, ni référence de produit, ni clé privée au serveur. Le fichier `.clair` téléchargé contient le lot normalisé et doit être conservé comme donnée privée. Une signature atteste l’engagement de la source sur ce lot complet ; elle ne garantit pas à elle seule la véracité des données.

## Format canonique

`clair-royalty-lot/1` contient une entreprise, une période inclusive, la devise EUR et des lignes avec les champs suivants :

- identifiant opaque de la pièce et numéro de ligne ;
- type économique `sale` ou `credit` ;
- date de facture ;
- référence vendeur exacte du produit ;
- montant net HT en centimes positifs ;
- pour un avoir, identifiant opaque de la facture rattachée.

Une vente ne porte pas de référence d’avoir. Un avoir sans référence est refusé. Si la vente référencée figure dans le même lot, son type et sa référence produit doivent correspondre. Une vente antérieure à la période peut être référencée par l’avoir.

Le format est strictement versionné. Les montants ne sont jamais corrigés automatiquement. Les remises et frais au niveau du document doivent être ventilés par ligne dans l’export avant l’import ; une devise autre que EUR ou une référence vendeur absente est signalée comme anomalie à corriger dans le logiciel source.

## Mode signé

Le manifeste signé engage l’identifiant d’entreprise, la période, EUR, la portée temporelle, la révision, le nombre de pièces, le nombre de lignes et un engagement Poseidon2 masqué de toutes les lignes. Les références et montants privés ne figurent pas dans le manifeste. Le lot transporte les données privées et le masque nécessaire à une vérification locale ultérieure.

Le format prévoit le chaînage d’une correction vers le manifeste précédent. Une clôture sans pièce est admise uniquement avec une signature explicite ; une déclaration vide est refusée. Les clés privées restent sur l’appareil de la source et ne sont ni stockées dans Clair ni incluses dans le lot.

## Limites d’import

- 500 documents au maximum ;
- 25 000 lignes au maximum ;
- limites UBL conservées : 2 Mo par document et 25 Mo pour la sélection ;
- facture et avoir d’un même fournisseur, en EUR, avec références vendeur et montants de ligne cohérents.

Les erreurs désignent le fichier et la condition à corriger. Aucune valeur fiscale ou référence produit n’est envoyée dans un diagnostic serveur.
