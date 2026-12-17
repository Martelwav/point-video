# Point Vidéo 3.2.0

Lecteur vidéo de régie pour conférences et concerts, sous Windows et Mac.

## Installation (Windows)

1. Lancer **Installer Point Video 3.2.0.exe**. Si Windows affiche « Windows a protégé votre ordinateur » (le logiciel n'est pas signé numériquement), cliquer sur « Informations complémentaires » puis « Exécuter quand même ».
2. L'installation ne demande pas de droits administrateur. Elle crée un raccourci sur le Bureau et dans le menu Démarrer, et associe les fichiers de show `.pvshow`.
3. L'installateur demande d'abord sa langue (français ou anglais).
4. Pour désinstaller : Paramètres Windows > Applications, ou « Désinstaller Point Vidéo » dans le menu Démarrer.

## Sur Mac

- Deux versions : **Apple Silicon** (Mac M1, M2, M3, M4…) et **Intel**. Pour savoir laquelle prendre : menu Pomme > À propos de ce Mac (ligne « Puce » = Apple Silicon, « Processeur Intel » = Intel).
- Dézipper, puis glisser **Point Vidéo** dans le dossier Applications. Depuis la version 3.0.0, l'appli s'appelle « Point Video.app » sur le disque (le Finder et le Dock affichent « Point Vidéo ») : mettre l'ancienne « Point Vidéo » à la corbeille, les réglages sont conservés.
- Premier lancement : le logiciel n'est pas signé par Apple, macOS le bloque une première fois. Ouvrir Réglages Système > Confidentialité et sécurité, puis « Ouvrir quand même » en bas de la page (sur les anciens macOS : clic droit sur l'app > Ouvrir). Ensuite il s'ouvre normalement.
- **Retour Master** : macOS demande l'autorisation « Enregistrement de l'écran » pour afficher la vidéo des sorties dans la fenêtre principale. L'accepter puis relancer Point Vidéo.
- **Réseau local** : accepter la demande d'accès au réseau local (ATEM, OSC, HTTP, PC de secours).
- La touche **⌘** remplace Ctrl dans les raccourcis. Les sorties en plein écran ne créent pas d'espace séparé et masquent la barre des menus.
- Pas de réglage de résolution des écrans dans Point Vidéo : le faire dans Réglages Système > Écrans. Pour une carte son multicanal, régler le nombre de canaux dans Configuration audio et MIDI.
- NDI : installer NDI Tools pour Mac.

## Langue

À l'ouverture, Point Vidéo demande la langue : **English** ou **Français 🥐**. Cocher « Ne plus demander » pour garder ce choix. La langue se change aussi dans Paramètres > Apparence : Point Vidéo redémarre et reprend le show en cours tel quel. Les icônes Stream Deck existent en français et en anglais.

## Simple ou avancé

En haut à gauche, **Simple / Avancé**. Le mode simple garde l'essentiel : une seule sortie, la liste ou les pads, le fondu, la boucle, la fin et le volume. Le mode avancé ouvre tout le reste (plusieurs sorties, Master, audio avancé, cadrage, ATEM, retour plateau, télécommandes). Passer en simple ne supprime rien : tout revient en repassant en avancé.

## L'essentiel

- Glisser des vidéos, images ou sons dans la liste. Le cue sélectionné (voyant vert) est le **suivant**, préchargé. **GO** (Espace) le lance ; le cue à l'antenne a un voyant rouge.
- **Liste ou Pads** (en haut) : la vue Pads affiche les cues en grosses touches. Un clic lance le pad tout de suite ; les touches 1 à 0 lancent les pads 1 à 10. Le crayon d'un pad le sélectionne pour le régler.
- **Cadenas (mode live)** : verrouille toute l'édition. Il reste lancer, pause, noir, sélection, volume et Master. La mire et le bouton Fond sont masqués (la mire s'éteint en passant en live).
- **Image de fond** : bouton **Fond** en haut (la première fois, il demande l'image), ou menu **Show ▾ > Image de fond…**. Avec plusieurs sorties, une image par sortie dans Paramètres > Sorties. Ctrl+L pour basculer ; le déverrouillage demande une confirmation. Un liseré rouge en haut rappelle que le mode live est actif.

| Touche | Action |
|---|---|
| Espace | GO |
| Échap, Maj+Échap | Fondu au noir, coupe au noir |
| P | Pause et reprise |
| ↑ ↓ | Cue précédent ou suivant |
| 1 … 0 | Pads 1 à 10 (vue Pads) |
| M | Retour Master |
| Ctrl+L | Mode live |
| Ctrl+S, Ctrl+O, Ctrl+N | Enregistrer, ouvrir, nouveau show |

## Organiser le show

- **Ajouter des médias ▾** : ajoute aussi un **compte à rebours** (une durée, ou jusqu'à une heure précise, avec un texte au-dessus, posé sur l'image de fond) ou un **séparateur de partie** pour découper un long show.
- Chaque cue peut avoir une **couleur** et une **note de régie**. La note du cue suivant s'affiche en orange au-dessus du bouton GO.
- Menu **Show ▾** : nouveau, ouvrir, enregistrer, et **Vérifier le show** (fichiers introuvables, formats lourds, ATEM non connecté, image de fond manquante, durée totale…). À faire avant chaque show.
- **Annuler / rétablir** : Ctrl+Z et Ctrl+Y (ou menu Show), jusqu'à 100 modifications. Désactivé en mode live.
- **Sauvegarde automatique** 3 secondes après chaque modification et toutes les minutes. Si le PC ou le logiciel plante, Point Vidéo propose de récupérer le show au redémarrage. L'enregistrement est sûr : le fichier n'est jamais à moitié écrit, et la version précédente est gardée à côté (.pvshow.bak).

## Réglages d'un cue

- **Touche de lancement** : cliquer dans la case puis appuyer sur une lettre (sauf P et M), une touche F1 à F12 ou Maj + chiffre. Cette touche lance le cue directement, même en mode live. Retour arrière pour l'effacer.
- Fondu d'entrée, boucle (aucune, infinie ou nombre de lectures), action de fin (figer, fondu au noir, enchaîner).
- Audio : volume, fondus audio d'entrée et de sortie, et **Audio avancé…** : égaliseur paramétrique 4 bandes (grave et aigu en plateau, deux bandes en cloche avec largeur Q) avec sa courbe (les points se déplacent à la souris : fréquence à l'horizontale, gain à la verticale, molette pour la largeur Q), et compresseur (seuil réglable, ratio 8:1, vumètre de réduction de gain). Les réglages s'appliquent en direct pendant la lecture.
- Points de début et de fin, cadrage (rognage en % et ajustement à l'écran). En mode avancé, **Cadrer à la souris** sous la preview : on déplace le cadre et on tire ses poignées directement dans l'image.
- Commandes ATEM au lancement et à la fin du cue (voir plus bas).

## ProRes et formats pro

ProRes, DNxHD/HR, HEVC, MXF… sont lus en direct, alpha compris. Le badge orange indique une lecture directe (plus gourmande) ; un clic dessus propose une copie H.264 plus légère.

## Paramètres

- **Diffusion** : Miroir (toutes les sorties identiques) ou Éclaté (chaque cue choisit sa ou ses sorties, plusieurs médias en même temps). Jusqu'à 4 sorties.
- **Image de fond** par sortie : affichée quand rien ne joue (logo, visuel d'attente). Elle est enregistrée avec le show. Le bouton **Fond** en haut l'affiche ou la masque en direct.
- **Télécommande** : raccourcis globaux (marchent même quand Point Vidéo n'est pas au premier plan) pour Cue précédent, Cue suivant, Lecture, Pause, Stop. Sur un **Stream Deck** : action « Raccourci clavier » avec les touches F13 à F24, puis la même touche dans Point Vidéo. Des icônes prêtes sont fournies dans le dossier « Icones Stream Deck (FR) ». Option HTTP pour Bitfocus Companion ou l'action « Site web » du Stream Deck : `/go`, `/pause`, `/stop`, `/next`, `/prev`, `/cut`, `/cue/3`.
- **Mélangeur vidéo** : Blackmagic **ATEM** (adresse IP et bus M/E) ou **OSEE GoStream** (Duet, Duet 8 ISO, Deck : adresse IP, connexion sur le port 19010 comme Companion). Ensuite, dans chaque cue, « Commandes du mélangeur… » : au lancement et/ou à la fin, choisir l'entrée, la transition (coupe, transition auto, preview seulement), l'audio (activer l'audio de l'entrée ou AFV) et un délai. La fin est envoyée quand le cue se termine ou quand on fait Noir pendant qu'il joue.
- **Son** : carte son de sortie. En mode avancé : **stéréo ou mono**, et **sur quelles sorties de la carte** (ex. sorties 3 et 4, ou sortie 5 en mono), pour les cartes à nombreuses sorties. Si la carte n'annonce que 2 canaux, régler son format sur 4, 6 ou 8 canaux dans les paramètres son de Windows.
- **Apparence** : thème sombre ou clair.
- **Avancé** : résolution et fréquence des écrans de sortie (avec retour automatique sans confirmation), images par seconde du retour Master.

## Retour plateau (mode avancé)

Paramètres > Retour plateau : une fenêtre pour un écran retour ou une TV au pupitre, sur l'écran choisi (jamais celui d'une sortie vidéo : ces écrans sont grisés ; sans écran dédié, il s'ouvre en fenêtre sur l'écran de la régie), avec le temps restant en très gros, l'heure et le nom du cue. Le panneau « Retour plateau » de la fenêtre principale envoie un message aux intervenants (« Plus que 5 minutes »), qui peut clignoter.

## OSC et MIDI (mode avancé)

- **OSC** (console lumière, QLab, TouchOSC…) : `/pv/go`, `/pv/pause`, `/pv/stop`, `/pv/next`, `/pv/prev`, `/pv/cut`, `/pv/cue 3`, sur le port UDP choisi (8000 par défaut).
- **MIDI** : choisir l'appareil, puis « apprendre » une touche ou un bouton pour chaque action. Option : un Program Change lance le cue correspondant.

## Trapèze, NDI et PC de secours (mode avancé)

- **Trapèze** (Paramètres → Sorties) : pour un vidéoprojecteur posé de biais. La mire s'affiche sur la sortie ; on fait glisser les 4 coins (ou réglage fin aux flèches) jusqu'aux coins de l'écran.
- **NDI** (Paramètres → Sorties) : la sortie est aussi diffusée sur le réseau, sans le son, à 30 images/s, sous le nom « Point Vidéo - nom de la sortie ». Il faut installer **NDI Tools** (gratuit, ndi.video) sur le PC.
- **PC de secours** : deux PC avec le même show (copier le fichier .pvshow et les médias). Sur l'un choisir « PC principal », sur l'autre « PC de secours », et indiquer l'adresse IP de l'autre PC (port UDP 7400, à autoriser dans le pare-feu Windows). Le secours joue la même chose en même temps et se recale tout seul. Voyant en bas : vert = relié, orange = shows différents, rouge = perdu. Si le principal tombe, le secours continue ; « Prendre la main » le rend autonome.

## Mapping vidéo (mode avancé, bêta)

1. **Paramètres → Diffusion → Mapping (bêta)**, puis **Ouvrir les réglages du mapping** (ou le bouton **Mapping** en haut).
2. **Assistant** : nombre de projecteurs (1 à 4), disposition (en ligne, en colonne, 2 × 2, indépendants), résolution des projecteurs et recouvrement en pixels → **Appliquer**. La composition, les zones, les fondus et les écrans sont calculés.
3. Pour chaque projecteur : l'**écran** (sortie de la carte graphique), la **zone** de la composition, la **rotation** et les **miroirs**, les **fondus** (gauche, droite, haut, bas), la **courbe**, le **gamma** et le **niveau du noir**.
4. **Déformation** : glisser les points de la grille (2 × 2 = trapèze, jusqu'à 9 × 9 pour une surface bombée ou irrégulière). Flèches pour le réglage fin.
5. **Masques** : dessiner des zones à éteindre (clics, puis Entrée).
6. **Mire** et **Repères** pour caler les projecteurs. Tout est appliqué en direct et enregistré sur ce PC (le mapping dépend de la salle, pas du show).

L'écran où se trouve la fenêtre de régie ne peut pas servir de projecteur (la fenêtre du mapping le recouvrirait). En cas de souci, **Ctrl+Maj+F12** (Cmd+Maj+F12 sur Mac) masque ou réaffiche toutes les sorties.

La vidéo n'est décodée **qu'une seule fois** et une seule fenêtre couvre tous les projecteurs : ils restent parfaitement synchronisés, même dans les zones de recouvrement.

**Écrans** : les projecteurs doivent être à la même fréquence et à la même échelle d'affichage (100 %) dans Windows ; sur Mac, « Les écrans disposent d'espaces distincts » doit être désactivé (Réglages Système > Bureau et Dock). Point Vidéo le vérifie et l'affiche en haut des réglages du mapping, avec un bouton pour corriger (fréquence : changée directement, retour automatique au bout de 12 s si l'image disparaît ; échelle : ouvre les paramètres d'affichage de Windows ; Mac : change l'option après confirmation, à prendre en compte en fermant la session). Un boîtier comme le Datapath Fx4 ou NVIDIA Mosaic / AMD Eyefinity fonctionne aussi : Point Vidéo voit alors un seul grand écran.

## Télécommande sur téléphone ou tablette

Un téléphone ou une tablette sur le même Wi-Fi pilote Point Vidéo depuis son navigateur, sans application à installer.

1. Bouton **TÉLÉCOMMANDE** en bas de la fenêtre, puis **Activer la télécommande (téléphone / tablette)**.
2. Sur le téléphone, scanner le **QR code** avec l'appareil photo, ou ouvrir l'adresse affichée (port 8080 par défaut).
3. Astuce : « Ajouter à l'écran d'accueil » en fait une vraie appli plein écran.

Trois pages : **Lecteur** (GO, pause, noir, coupe, cue à l'antenne avec temps restant et barre pour aller à un endroit du cue, cue suivant, notes en gros), **Cues** (liste par parties ou pads : toucher un cue le prépare pour le prochain GO, ▶ le lance tout de suite) et **Réglages** (volume général, mode live, mire, fond). Le bouton devient vert quand la télécommande est active et indique le nombre d'appareils connectés.

> **Sécurité :** la télécommande n'est accessible que depuis le réseau local. Sur un réseau partagé (public, festival), mettre un **code PIN**. En mode live, elle respecte le verrou ; quitter le mode live depuis le téléphone demande une confirmation.

## Mise à jour

**Paramètres → Mise à jour → Rechercher une mise à jour** interroge le site French AV. Si une version plus récente existe, Point Vidéo affiche ses nouveautés et propose **Télécharger la mise à jour**, puis :
- **Windows** : Point Vidéo se ferme et l'installateur de la nouvelle version s'ouvre (même dossier, réglages et shows conservés).
- **Mac** : Point Vidéo se ferme, remplace l'appli au même endroit et se rouvre.

La mise à jour est refusée en mode live et pendant une lecture ; un show non enregistré est proposé à l'enregistrement d'abord. Par défaut, Point Vidéo vérifie aussi discrètement au démarrage (option à décocher). Sur Mac, le menu Point Vidéo contient aussi « Rechercher une mise à jour… ».

## Mirabox N4 Pro / Companion

Le dossier **Companion** du zip contient le module « Point Vidéo » pour [Companion](https://bitfocus.io/companion) (3.4 ou plus récent).

1. Dans Point Vidéo : **Paramètres → Télécommande → Serveur HTTP** (mode avancé).
2. Dans Companion : **Modules → Importer un module** → `frenchav-pointvideo-1.1.0.tgz`, puis ajouter une connexion « Point Vidéo » (adresse IP du PC Point Vidéo, port 7333).
3. N4 Pro : quitter le logiciel Mirabox, activer « Mirabox Stream Dock » dans **Surfaces**, puis glisser les préréglages :
   - **N4 Pro / molettes** sur les 4 boutons de la barre tactile : choisir le cue (nom du cue suivant, appui = GO), défiler ±2 s (temps restant + barre, appui = pause), choisir un endroit du cue (repère sur la barre, appui = y aller), volume master (appui = muet), **timeline du cue sélectionné** pour régler début et fin (±0,5 s appui = Début ici, ±1 image appui = Fin ici), lecture image par image, parties de la liste, volume du cue, durée du fondu au noir ;
   - **Transport** et **Cues** sur les 10 touches : GO, pause, noir, cues avec leur nom (rouge à l'antenne, vert = prochain GO).

Avancer dans un cue, régler début/fin, volume du cue et fondu au noir sont refusés en mode live ; le muet master reste possible. Le muet se coupe aussi en cliquant sur la valeur du volume en haut de la régie. Détails : `Companion/LISEZMOI.txt`.

## Protections

- L'écran où se trouve la régie n'est jamais recouvert par une sortie en plein écran ni par le mapping. **Ctrl+Maj+F12** (Cmd+Maj+F12 sur Mac) masque ou réaffiche toutes les sorties.

- Une seule fenêtre Point Vidéo à la fois : le relancer ramène la fenêtre ouverte.
- Si une sortie plante, elle se relance seule et reprend la vidéo là où elle en était ; si la fenêtre de régie plante, elle se recharge sans couper les sorties.
- Un fichier lâché par erreur sur une sortie ne remplace pas l'image ; le clavier revient toujours à la régie (Espace = GO marche même après un clic sur une sortie).
- Carte son débranchée : alerte, le son passe par la carte par défaut, puis revient tout seul au rebranchement.
- Un même cue relancé deux fois en moins de 0,3 s (double appui, contrôleur qui rebondit) n'est lancé qu'une fois.

## Écran déconnecté

Si un écran se déconnecte, une alerte rouge s'affiche en haut à droite avec les sorties concernées. Elles sont replacées sur un autre écran ou en fenêtre, et reviennent toutes seules à la reconnexion (alerte verte).

## En bas de l'écran

En mode édition, **la barre de progression du programme est cliquable** : un clic ou un glisser avance ou recule dans le cue en cours de lecture (dans la passe en cours pour une boucle). Désactivé en mode live.

Programme en cours, temps restant (orange sous 10 s, rouge sous 5 s), transport, charge du processeur (vert, orange au-delà de 60 %, rouge au-delà de 85 %), vumètres gauche et droite, voyants ATEM et PC de secours.

## Fluidité

La vidéo à l'antenne est prioritaire : les sorties et le décodage en cours passent avant la fenêtre de régie, l'aperçu, les analyses et les conversions.

- Pendant qu'une vidéo joue, le cue suivant n'est pas préchargé (ouvrir un nouveau décodeur peut faire saccader l'image à l'antenne) : il se précharge dès que la sortie est libre (fin, noir, pause). S'il n'a pas pu l'être, il démarre environ 0,2 s après le GO. Option dans Paramètres > Avancé pour précharger quand même.
- L'aperçu montre une image fixe (vignette, puis image nette quand la sélection est posée) avec une barre pour se déplacer. Le bouton « Lire l'aperçu » charge la vraie vidéo à la demande.
- Les vignettes et analyses des médias ajoutés se font deux à la fois, en priorité basse.
- La fenêtre de régie se redessine le moins possible : les barres et vumètres bougent sans recalcul de la page, seules les valeurs qui changent sont réécrites, et chaque zone se redessine seule. Changer de cue ne fait que déplacer la surbrillance ; les réglages et l'aperçu suivent quand la sélection se pose.
- En glissant dans l'aperçu, une image légère s'affiche au plus 4 fois par seconde ; l'image nette arrive au relâchement.
- Les fenêtres de sortie ne sont jamais considérées comme « masquées » par Windows, et ne sont pas dans la barre des tâches et sont exclues de l'aperçu Windows (survol de l'icône) : l'image à l'antenne ne passe plus au noir.

## Ressources

| Usage | Charge |
|---|---|
| H.264 / VP9 | très faible (carte graphique) |
| ProRes 1080p en direct | ½ à 1 cœur par flux |
| ProRes 4K en direct | 2 à 4 cœurs : préférer la copie H.264 |
| Égaliseur, compresseur | négligeable |
| Retour Master | faible |
| Miroir sur N sorties | chaque sortie décode : charge × N |
