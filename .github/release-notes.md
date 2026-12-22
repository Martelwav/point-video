## Point Vidéo __VERSION__

Lecteur vidéo de régie pour conférences et concerts, en français et en anglais. / Playback software for conferences and concerts, in French and English.

### Téléchargements / Downloads

| Fichier / File | Pour / For |
|---|---|
| `Point-Video-__VERSION__-Windows.zip` | Windows 10 / 11, 64 bits — installateur / installer |
| `Point-Video-__VERSION__-Mac-Apple-Silicon.zip` | Mac M1, M2, M3, M4… — macOS 12+ |
| `Point-Video-__VERSION__-Mac-Intel.zip` | Mac Intel — macOS 12+ |
| `frenchav-pointvideo-1.1.0.tgz` | Module Companion (Mirabox N4 Pro, Stream Deck…) — aussi dans le dossier « Companion » des zips |

Chaque zip contient aussi le mode d'emploi (FR et EN), les icônes Stream Deck et le module Companion. / Each zip also includes the guide (FR and EN), Stream Deck icons and the Companion module.

### Installation

**Windows** : dézipper, lancer « Installer Point Video __VERSION__.exe ». Le logiciel n'étant pas signé, Windows peut afficher « Windows a protégé votre ordinateur » : « Informations complémentaires », puis « Exécuter quand même ».
*Unzip and run the installer. If Windows shows “Windows protected your PC”, click “More info”, then “Run anyway”.*

**Mac** : dézipper, glisser Point Vidéo dans Applications (l'appli s'appelle maintenant « Point Video.app » : mettre l'ancienne « Point Vidéo » à la corbeille, les réglages sont conservés). Au premier lancement : Réglages Système > Confidentialité et sécurité > « Ouvrir quand même ».
*Unzip and drag Point Vidéo into Applications. On first launch: System Settings > Privacy & Security > “Open Anyway”.*

### Nouveautés / What's new

**3.2.1** — **Révision complète, stabilité et corrections.** Moteur vidéo et audio : plus de cue « fantôme » qui restait à l'antenne après plusieurs GO très rapprochés, pause prise en compte pendant un chargement, volume de cue jusqu'à 200 %, mémoire libérée après chaque cue lu en direct (elle montait au fil du show), début et fin modifiables à l'antenne sur les ProRes et autres fichiers lus en direct, image qui continue si la carte son disparaît, bonne définition après un passage en plein écran, proportions justes des vidéos verticales de téléphone et des fichiers HDV, couleurs justes des fichiers Animation. Régie : la fenêtre retrouve show, volume et mode live si elle plante, annuler s'applique au cue à l'antenne, touches de cue conformes au clavier AZERTY (à vérifier si vous en aviez déjà réglé sur A, Q, Z, W ou M), Ctrl+S enregistre aussi la valeur en cours de saisie, les sorties ne clignotent plus quand on change un réglage. Télécommandes : un double appui ne lance plus deux cues. PC de secours : enchaînements sans double départ. Mapping : bandes noires respectées. / *Full review, stability and fixes: no more “ghost” cue after rapid GOs, pause honoured while loading, memory leak fixed on directly played files, cue volume up to 200 %, live in/out changes on ProRes, correct shape of vertical phone clips and HDV, correct Animation colours, control window recovers its show after a crash, AZERTY cue keys (check them if you had set A, Q, Z, W or M), outputs no longer flash when a setting changes, no double GO from remotes, backup PC and mapping fixes.*

**3.2.0** — **Rechercher une mise à jour** : Paramètres > Mise à jour vérifie sur le site French AV si une version plus récente existe, affiche ses nouveautés, la télécharge et l'installe (Windows : ouvre l'installateur ; Mac : remplace l'appli et la relance). Vérification discrète au démarrage, désactivable. Refusé en mode live et pendant une lecture. / *Check for updates: Settings > Update checks the French AV website, downloads and installs the new version (Windows: opens the installer; Mac: replaces the app and relaunches). Optional quiet check at startup.*

**Mélangeur OSEE GoStream** (Duet, Duet 8 ISO, Deck) : Paramètres > Mélangeur vidéo, choisir « OSEE GoStream » et son adresse IP. Les mêmes commandes de cue que l'ATEM : au lancement et à la fin du cue, choisir l'entrée (ou lecteur média, couleur, mire), coupe, transition auto ou preview, audio activé ou AFV, avec délai. / *OSEE GoStream switcher control (Duet, Duet 8 ISO, Deck): same per-cue commands as the ATEM.*

**Molettes N4 Pro / Companion (module 1.1.0)** : muet master (appui sur la molette volume, ou clic sur la valeur du volume), timeline du cue sélectionné pour poser le début et la fin (±0,5 s et ±1 image, appui = Début ici / Fin ici), lecture image par image, sauts de partie en partie dans la liste, volume du cue, durée du fondu au noir. Nouvelles commandes HTTP/OSC : `/mute`, `/pvseek`, `/in`, `/out`, `/inout/clear`, `/cuevol`, `/blackfade`, `/section/next`. / *N4 Pro knobs: master mute, cue timeline to set in/out, frame jog, sections, cue volume, fade-to-black time.*

**3.1.0** — **Télécommande sur téléphone ou tablette**, comme dans BAL : bouton **TÉLÉCOMMANDE** en bas de la fenêtre, QR code à scanner, aucune application à installer. GO, pause, noir, coupe, cue à l'antenne avec temps restant et barre pour aller à un endroit du cue, cue suivant et notes en gros, liste des cues ou pads, volume, mode live, mire et fond. Code PIN possible, réseau local uniquement, verrou du mode live respecté. / *Phone or tablet remote (like BAL): REMOTE button, QR code, no app to install; GO, cues, pads, time left, notes, volume; optional PIN.*

**3.0.1** — Mapping : fermeture des masques corrigée. Pour fermer un masque : cliquer sur le premier point (entouré de blanc), double-cliquer, appuyer sur Entrée ou sur le bouton « Fermer le masque ». Retour arrière enlève le dernier point, Échap annule. Entrée ne peut plus lancer un cue pendant le dessin d'un masque. / *Mapping: closing a mask fixed (click the first point, double-click, Enter or “Close the mask”).*

**3.0.0**

- **Mapping vidéo** (mode avancé, encore marqué « bêta ») : jusqu'à 4 projecteurs, assistant (en ligne, en colonne, 2 × 2), zones, fondus de recouvrement avec courbe, gamma et niveau du noir, déformation par grille (trapèze jusqu'à 9 × 9), masques, mire et repères. Une seule fenêtre couvre tous les projecteurs : image parfaitement synchronisée. Vérification des écrans (même fréquence, échelle 100 %, espaces distincts sur Mac) avec correction proposée.
- **Mirabox N4 Pro / Companion** : module Companion « Point Vidéo » (molettes : choisir le cue avec le nom du suivant, défiler dans le cue avec temps restant et barre, aller à un endroit du cue, volume ; touches GO, pause, noir, cues avec leur nom et leur état).
- Nouvelles commandes HTTP / OSC : `/select/N`, `/seek/±s`, `/seek/pct/N`, `/volume/N|up|down`, `/live|test|bg/on|off|toggle`, `/state`.
- Protections : l'écran de la régie n'est jamais recouvert par une sortie en plein écran ou par le mapping ; raccourci de secours **Ctrl+Maj+F12** (Cmd+Maj+F12) pour masquer / réafficher les sorties ; passage en live qui ferme les fenêtres de réglage ; raccourcis bloqués derrière une fenêtre de réglage ; valeurs de télécommande invalides ignorées ; reprise automatique si le pilote graphique se réinitialise.
- Aperçu de la régie : son coupé en permanence, plus de bouton de volume.
- Mac : l'appli s'appelle « Point Video.app » (le Finder et le Dock affichent « Point Vidéo ») ; chaque version Mac est démarrée automatiquement avant publication.
- *Video mapping (up to 4 projectors, edge blending, grid warp, masks), Companion module for the Mirabox N4 Pro, new remote commands, control-screen protection, muted preview.*

made by French AV 🇫🇷
