## Point Vidéo (French AV)

Pilote Point Vidéo depuis Companion : GO, pause, noir, cues, défilement dans le cue, volume, mode live, et affiche le cue à l'antenne, le cue suivant et le temps restant.

**Dans Point Vidéo** : Paramètres > Télécommande > cocher « Serveur HTTP » (port 7333 par défaut). Le mode avancé doit être actif.

**Dans ce module** : indiquer l'adresse IP du PC qui fait tourner Point Vidéo (127.0.0.1 si c'est le même ordinateur) et le port.

### Mirabox N4 Pro
1. Quitter le logiciel Mirabox (il bloque l'accès au boîtier).
2. Companion > Surfaces : activer la prise en charge « Mirabox Stream Dock ».
3. Sur chacun des 4 boutons de la barre tactile, glisser un préréglage de la catégorie « N4 Pro / molettes » (l'option « Rotary actions » est déjà cochée) :
   - **Cues** : tourner = cue précédent/suivant (le nom du cue suivant s'affiche), appuyer = GO
   - **Défilement** : tourner = reculer/avancer de 2 s (temps restant + barre), appuyer = pause
   - **Aller à** : tourner = choisir un endroit du cue (repère blanc sur la barre, il revient sur la lecture après 5 s sans toucher), appuyer = y aller
   - **Volume** : tourner = ±2 %, appuyer = 100 %
4. Les 10 touches écran : préréglages « Transport » et « Cues » (le nom du cue s'affiche, rouge quand il est à l'antenne).

Avancer dans un cue est refusé par Point Vidéo quand le mode live est verrouillé (même règle que la barre de progression).

### Variables
`program_name`, `program_num`, `remaining`, `elapsed`, `duration`, `progress`, `progress_bar`, `next_name`, `next_num`, `selected_name`, `volume`, `live`, `target_time`, `target_bar`, `cue_1_name` … `cue_32_name`.
