# Vérificateur portable hors ligne

## Distribution 2.0

Au premier lancement sous Windows, extraire le ZIP téléchargé dans un dossier neuf et lancer `demarrer.cmd`. Le lanceur décompresse le moteur avec la méthode .NET à deux arguments disponible sous Windows PowerShell et renomme le dossier temporaire après extraction complète. Il utilise le `node.exe` livré dans l’archive. Si l’extraction échoue, reprendre dans un nouveau dossier. Le test compare l’empreinte du moteur extrait à celle du moteur utilisé lors de la construction.

La [recette consolidée](recette-2.0/README.md) fournit deux exemples fictifs, les références correspondantes, des reçus et le registre de démonstration daté. Un logiciel téléchargé depuis une autre instance peut légitimement déclarer la source inconnue. Ne pas approuver une clé de démonstration sur une instance cliente. Le test Windows travaille dans un registre isolé et génère de nouvelles preuves à chaque exécution.

## Partager une preuve de TVA ou de redevances

1. Dans le dossier vérifié, ouvrez **Aperçu avant partage**. Vérifiez le partenaire, la période, le montant et les limites de la source. Une personne qui connaît le taux peut estimer les ventes à partir des redevances. La preuve expose aussi les identifiants de demande et d’organisation, le contrat et le produit pour les redevances et les sous-totaux pour la TVA.
2. Cliquez sur **Télécharger la preuve publique**. Transmettez ce fichier au destinataire, en gardant les pièces privées, les clés de signature et les lots de travail. Le fichier ne donne aucun accès au dossier.
3. Pour permettre la comparaison avec la demande d’origine, téléchargez **la référence de la demande** et faites-la parvenir par un canal de confiance distinct. Vous pouvez aussi la conserver dès l’envoi de la demande. Ce petit fichier `clair-expected/1` contient uniquement le format et l’empreinte de la demande figée avec sa révision. Si les deux fichiers viennent d’un même expéditeur inconnu, leur concordance ne suffit pas à identifier le demandeur.
4. Le destinataire ouvre **Vérifier une preuve** ou le logiciel Windows, sélectionne la preuve puis, s’il l’a reçue, la référence. Chaque vérification de fichier est gratuite, même pour le gestionnaire connecté. Seule la première vérification réussie dans le dossier consomme un contrôle.

### Lire les trois conclusions

- **Calcul** — Le moteur reconstruit la règle de calcul pour le lot lié à la preuve. Une redevance positive est due au donneur de licence. Une valeur négative indique une régularisation en faveur du licencié. La TVA facturée correspond aux ventes diminuées des avoirs.
- **Provenance** — Deux résultats de 300 € peuvent avoir des garanties différentes. Une déclaration du répondant ne certifie pas l’origine. Une signature lie le lot à la clé approuvée de la source indiquée à la date du registre. Le responsable renseigné dans la demande peut être le partenaire lui-même. Une signature ne garantit ni l’indépendance de cette source ni l’absence d’omissions avant la clôture. Le dossier conserve l’approbation observée à la remise et affiche séparément l’état actuel de la clé. Un fichier public isolé ne permet pas de reconstituer cet historique.
- **Concordance** — Sans référence indépendante, le rapport indique « Concordance non évaluée ». Une autre demande ou une autre révision donne une discordance, même si le calcul est valide. Une preuve invalide ne permet pas de confirmer une concordance.

Un rapport imprimé sert à lire le résultat. Pour refaire la vérification, conservez la preuve et la référence. En ligne, la compilation utilise le circuit public et les sources sont consultées auprès de l’instance. Les fichiers de référence et les pièces privées restent locaux.

### Renouvellement du registre

La politique de la version 1.9 limite la validité du registre à **sept jours** après son export. Une date d’export de plus de cinq minutes dans le futur bloque également la confiance. Retéléchargez le paquet depuis votre instance avant un contrôle sensible ou si la clé est inconnue. Vérifiez l’horloge du poste. Les révocations postérieures au téléchargement restent invisibles jusqu’au renouvellement. En cas de registre périmé, une signature ne peut plus donner un verdict favorable. Le calcul et les données déclarées restent vérifiables.

Le paquet épingle TVA version 2 (programme 3, `clair-proof/vat-2`) et redevances version 2 (programme 1, `clair-proof/royalty-1`), tous deux sous Noir / UltraHonk. Les enveloppes antérieures conservent leurs moteurs d’origine. Un format inconnu requiert une mise à jour du logiciel.

## Démontrer le contrôle TVA de janvier sur deux postes

**Pour les participants**, ouvrir **Sources de confiance → Guide et fichiers de la démonstration TVA hors ligne**, ou directement `/?view=demo-tva`. Cette page fournit le lot fictif de janvier, la génération sur le poste de l’entreprise, les deux preuves de référence, les originaux de février et le ZIP Windows associé au registre de la démo. Seul le contrôle sur pièces nécessite la remise des originaux à l’agent.

La commande de préparation ci-dessous publie aussi les fichiers de l’exercice sous `public/demo-tva`. Pour rendre accessible un kit déjà préparé, exécuter `node scripts/publish-vat-demo.mjs session-XXXXXX` avec le nom du dossier de cette session. En mode développement la page est disponible immédiatement. Pour servir une version construite, lancer ensuite `npm run build` et distribuer le répertoire `dist` avec les fichiers de la démo. Le registre de l’application conserve ses propres sources.

**Sur le poste de préparation** (Windows x64, avec la version Node du fichier `.node-version`, les dépendances du projet et Internet), exécuter `npm run demo:tva:offline` depuis la racine du dépôt. La commande construit le logiciel portable, génère une clé de démonstration en mémoire, valide deux jeux de 100 XML fictifs, signe les relevés, produit deux preuves TVA v2 et compare leurs sous-totaux avec ceux des XML. Chaque exécution crée un nouveau dossier sous `data/demo-tva-hors-ligne`. Le chemin exact est affiché à la fin. Pour préparer la version à 500 pièces, utiliser `npm run demo:tva:offline -- 500`.

1. **Préparer le poste de l’agent.** Copier uniquement le dossier `administration` sur le second poste. Il contient le lanceur, le logiciel, le registre public de démonstration, une fiche de demande et les deux preuves publiques. Garder le dossier `entreprise` sur le premier poste. Couper le Wi-Fi et débrancher Ethernet sur le second poste, puis double-cliquer sur `administration/demarrer.cmd`. L’interface s’ouvre sur l’adresse de boucle locale.
2. **Fixer la demande.** Choisir **Répondre à une demande mensuelle de TVA**. Saisir **FR00000000000** (entreprise A), le mois de janvier de l’année indiquée dans `demande.txt`, puis choisir **Plateforme de démonstration** dans le registre embarqué. La fiche fournit aussi les empreintes de clé et de circuit pour comparaison. Dans un pilote, l’agent obtient ces références par son propre canal de confiance. Le kit utilise le dernier couple janvier/février entièrement clôturé et les relevés sont valables 90 jours à compter de la préparation.
3. **Essayer février pour la demande de janvier.** Ouvrir `fevrier.preuve.clair` et cliquer sur **Vérifier la preuve**. Verdict attendu : « Preuve valide, période différente du mois demandé. » Les deux lots ont la même taille, le même signataire et les mêmes totaux.
4. **Vérifier janvier.** Garder les mêmes critères et ouvrir `janvier.preuve.clair`. Le vérificateur contrôle la preuve et la signature, le programme TVA v2, l’entreprise, les deux bornes exactes du mois et la clé attendue. Il affiche **Demande de TVA satisfaite**, **100 pièces** et **2 783,40 €** de TVA facturée nette des avoirs. Aucun XML n’a été remis à l’agent à ce stade. Conserver le fichier de preuve accepté avec le dossier.
5. **Faire un contrôle sur pièces distinct.** L’entreprise remet cette fois `entreprise/janvier.originaux.clair`. Si l’application a été fermée, rouvrir la preuve de janvier conservée dans le dossier et la vérifier pour la même demande. Dans **Contrôle distinct des originaux**, choisir le lot privé. Le navigateur recalcule l’empreinte de chaque XML, puis celle de l’ensemble ordonné avec le masque privé. Il les rapproche du relevé de la preuve déjà acceptée. Après concordance, sélectionner une pièce pour consulter sa fiche et ses montants. Pour lire la source, ouvrir **Afficher le XML original**, puis **Fermer les originaux**. Ouvrir le lot de février à cet endroit permet aussi de montrer le refus d’un autre lot signé.

Le contrôle sur pièces lit le lot privé dans le navigateur du poste de l’agent. Il n’envoie pas les XML au serveur local. Fermer les originaux retire le contenu de l’interface ; la copie du fichier remise lors du contrôle reste sur son support. Le verdict porte sur les octets des XML certifiés. L’examen du contenu fiscal appartient à l’agent.

Le scénario suppose une seule clôture signée par entreprise et par mois. Hors ligne, le registre de clés reflète sa date d’export. Le programme rattache la TVA à la date des factures et avoirs, selon le périmètre documenté dans [TVA.md](TVA.md).

## Utiliser le logiciel

Dans **Sources de confiance**, cliquer sur **Télécharger le vérificateur hors ligne** au-dessus du registre. Une seule archive contient les clés publiques de toutes les autorités approuvées de l’instance à la date du téléchargement. Le même logiciel peut ainsi vérifier les preuves de plusieurs autorités hors ligne.

La distribution actuelle cible **Windows 64 bits**. L’archive ZIP fait environ **280 Mio**, car elle contient Node.js, les trois moteurs, leurs compilateurs et les paramètres publics nécessaires. Aucun compte, abonnement, téléchargement complémentaire ou installation de Node n’est demandé à l’utilisateur.

1. Télécharger le logiciel depuis votre instance Clair de confiance.
2. Extraire toute l’archive ZIP, puis lancer **demarrer.cmd**. Le premier lancement extrait automatiquement `logiciel.zip` dans un dossier `logiciel`.
3. Le navigateur ouvre une interface locale. Choisir un fichier de preuve **.clair**, éventuellement renseigner l’empreinte du circuit attendue, puis vérifier.
4. Examiner le circuit, le résultat **Vrai/Faux**, les valeurs publiques et les sources vérifiées selon le registre téléchargé.
5. Fermer la console avec **Ctrl+C** pour arrêter le logiciel.

Le lancement peut aussi s’effectuer sans ouverture automatique du navigateur, depuis le dossier `logiciel` :

```powershell
.\node.exe --import ./offline/network.mjs ./offline/server.mjs --trust ../sources.clair --no-browser
```

L’adresse locale est affichée dans la console. Le logiciel n’écoute que sur `127.0.0.1` et choisit un port disponible. Les vérifications s’exécutent dans des processus séparés ; aucune preuve n’est envoyée au SaaS. La page ne charge aucun service distant et les téléchargements réseau des moteurs sont bloqués.

## Confiance et validité

`sources.clair` contient un instantané `clair-trust/2` du registre avec origine de l’instance, date d’export, identifiants, noms, clés publiques P-256 et empreintes SHA-256. Le registre complet comporte les versions des programmes et des empreintes de révocation, sans publier les clés retirées. Un export filtré ne contient que la clé demandée et une source absente est alors inconnue. Les instantanés historiques `clair-trust/1` restent lisibles sans liste de révocations. Les clés d’approbation proviennent du registre choisi par le vérificateur. La distribution doit être obtenue depuis une instance que vous reconnaissez comme autorité pour ce registre ; l’instantané n’est pas signé par une autorité racine indépendante.

Le logiciel vérifie la preuve ZK, reconstruit le circuit et sa clé de vérification avec ses compilateurs, puis contrôle les signatures, les clés approuvées de l’instantané et les dates. Il prend en charge Noir / UltraHonk, Circom / PLONK, Circom / FFLONK et les entrées signées privées Noir. Il n’accepte pas une clé de vérification arbitraire embarquée dans une preuve.

**Sans connexion, une révocation ou un remplacement de clé postérieur à l’export reste inconnu.** Retélécharger le logiciel permet de mettre à jour les sources. La validité temporelle des attestations dépend de l’horloge locale. Une preuve valide peut annoncer un résultat faux ; il faut vérifier que la condition demandée est satisfaite et que le circuit est celui attendu.

La valeur, la signature et l’identifiant d’une attestation privée ne figurent pas dans la preuve. Sa source et ses dates restent publiques. Les preuves déclarées restent vérifiables sans source de confiance ; elles ne certifient pas l’origine des données.

Les fichiers de données conservent l’extension **.clair**. Le logiciel est distribué en **ZIP** pour permettre une extraction native sous Windows.

## Préparer et tester la distribution

La recette automatisée utilise Windows 11 Pro x64 (10.0.26300), Node 24.22.2, PowerShell pour l’extraction et Chromium Playwright (révision 1243). Le test télécharge l’archive depuis le serveur de test, la décompresse et lance le vérificateur sur la boucle locale. Il bloque les requêtes externes du navigateur et les téléchargements du moteur. Il couvre les deux origines de redevances, la TVA financée, les formats historiques, les attestations et un lot de 500 pièces. Un essai manuel sur un second poste physiquement déconnecté reste à faire. Les distributions macOS et Linux ne sont pas couvertes.

Depuis le dépôt sous Windows x64

```powershell
npm ci
npm run build:offline
npm run test:offline
```

La construction exige Internet pour obtenir les paramètres publics et la licence Node.js. Elle conserve un cache de paramètres dans `data/offline-cache/`. Les paramètres PSE Circom sont contrôlés avec l’empreinte BLAKE2b-512 épinglée du projet. Le serveur contrôle la version, les programmes, la taille et le SHA-256 de l’archive avant distribution. Au démarrage, le logiciel vérifie les tailles et SHA-256 des paramètres, de Node, de la configuration et des fichiers applicatifs. Ces contrôles détectent une altération par rapport au manifeste fourni. Ils ne remplacent pas une distribution depuis une instance authentifiée. Le CRS Noir embarque les points BN254 jusqu’à `2^21 + 1` ; un calcul dépassant les ressources incluses échoue explicitement, sans téléchargement.

Les sorties `data/offline/logiciel.zip` et `release.json` doivent être déployées ensemble sur le serveur. Elles ne contiennent aucun compte, session, fichier utilisateur ni `.env`. Le serveur ajoute uniquement un instantané public courant des sources à chaque téléchargement. La distribution embarque les sources JavaScript et les licences livrées avec ses dépendances, ainsi que la licence de Node.js.

L’archive doit être reconstruite après une modification de `offline/`, `shared/`, `zk/`, des versions de dépendances ou de Node. Si elle n’est pas construite, l’interface n’affiche pas de lien mort : elle indique que le logiciel est en préparation. Un serveur SaaS sous un autre système peut distribuer l’artefact Windows préconstruit.

`npm run test:offline` reconstruit le logiciel, télécharge sa véritable archive via HTTP, l’extrait dans un dossier temporaire hors du dépôt avec l’outil Windows utilisé par le lanceur, puis exécute le Node embarqué. Le test vérifie les trois moteurs, une signature privée Noir et une falsification, avec le réseau des moteurs bloqué. Le navigateur du test refuse aussi toute requête sortant du serveur local.

## Runtime après l’audit

Construire avec la version LTS corrigée de .node-version. Les versions non maintenues et celles antérieures aux minima de server/runtime-policy.mjs sont refusées. Le serveur ne propose plus une archive dont le champ nodeVersion correspond à une version refusée : reconstruire le logiciel après mise à jour de Node et des dépendances. Les utilisateurs ayant déjà téléchargé une ancienne archive doivent la remplacer ; le mode hors ligne ne peut pas recevoir automatiquement cette mise à jour.
