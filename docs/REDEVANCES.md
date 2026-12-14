# Préparer un lot de redevances

Depuis une demande acceptée, le répondant importe ses pièces ou reprend un lot préparé, puis choisit « Calculer ma réponse ». Clair génère et vérifie la preuve localement. Le répondant relit les informations publiques et choisit « Transmettre ma réponse ». Le montant et le taux publics permettent d’estimer la base nette du produit à l’arrondi près pour tout taux positif. Le fichier privé reste sur son appareil. Le [pilote financé](PILOTE-REDEVANCES.md) décrit les reçus, la vérification et les corrections.

## Parcours

1. La personne invitée accepte une demande de redevances dans **Demandes reçues** et ouvre **Répondre à la demande**.
2. Elle exporte depuis son logiciel de facturation les factures UBL 2.1 de type 380 et les avoirs UBL 2.1 de type 381 de la période demandée.
3. Clair vérifie les fichiers sur l’appareil, lit les lignes et leur référence vendeur, puis rapproche leur montant avec la base taxable du document.
4. Le résumé affiche uniquement les totaux du produit demandé. Les autres produits restent inclus dans l’engagement du lot complet.
5. Si la demande accepte une déclaration, la personne confirme l’exhaustivité et prépare un lot déclaré. Si une source est exigée, la source convenue signe le manifeste sur l’appareil avec sa clé P-256.

La compilation utilise les paramètres publics de la demande, dont la référence du produit à contrôler. Les données détaillées et les clés privées restent sur le poste du répondant. L’archive privée sert à reprendre le calcul. Le fichier « preuve à transmettre au demandeur » sert à la vérification. Une signature atteste l’engagement de la source sur ce lot complet ; elle ne garantit pas à elle seule la véracité des données.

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

## Preuve publique 1.5

Le circuit Noir additionne les ventes du produit demandé et déduit ses avoirs aux dates inclusives du contrat. Il applique le taux sur la période entière et arrondit une seule fois au centime, un demi-centime à l’écart de zéro. Un montant négatif représente une régularisation en faveur du licencié.

La preuve UltraHonk au format `clair-proof/royalty-1` contient le contexte de demande, la référence et le taux du contrat, le montant, la provenance, les compteurs, l’engagement masqué et l’empreinte de l’entreprise. En mode signé, le manifeste révèle aussi l’identifiant d’entreprise et la source. Une personne peut vérifier le fichier depuis Clair et le comparer à l’empreinte fournie dans l’espace du financeur. Le vérificateur consulte le registre courant pour une signature. La correspondance entre le nom du partenaire et l’identifiant de facturation doit être confirmée par le demandeur quand ils diffèrent.

Le pilote sélectionne un circuit de 10, 25 ou 50 lignes. Chaque ligne accepte jusqu’à 10¹² centimes et le montant final jusqu’à 4 294 967 295 centimes en valeur absolue. La réponse se calcule gratuitement sur le poste du répondant. L’exhaustivité des données sources repose sur la déclaration du répondant ou sur la source signataire.

Sur le poste Windows de recette avec Node 24, le test de 50 ventes a pris 19,8 s pour compiler, générer et vérifier localement la preuve. Le processus de test a atteint 621 Mio de mémoire résidente au cours de la suite. Cette mesure inclut les autres cas exécutés dans le même processus et ne prédit pas la durée dans un navigateur.
