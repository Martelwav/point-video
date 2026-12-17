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
   - **Volume master** : tourner = ±2 %, appuyer = muet (rouge « MUET » ; une variante « appui = 100 % » existe)
   - **Timeline du cue ±0,5 s** : tourner = déplacer la position dans le cue sélectionné (aperçu de la régie), appuyer = **Début ici** ; barre en bas : début en vert, fin en rouge, position en blanc
   - **Timeline du cue ±1 image** : réglage fin, appuyer = **Fin ici**
   - **Image par image** : pendant la lecture, ±0,04 s, appuyer = pause
   - **Parties** : tourner = partie précédente/suivante de la liste, appuyer = GO
   - **Volume du cue** : volume du cue sélectionné, appuyer = 100 %
   - **Fondu au noir** : durée du fondu au noir ±0,1 s, appuyer = Noir
4. Les 10 touches écran : préréglages « Transport » (avec **Muet**), « Cues » (le nom du cue s'affiche, rouge quand il est à l'antenne) et « Entrée / sortie du cue » (Début ici, Fin ici, Effacer, aller au début ou à la fin réglés).

Avancer dans un cue, régler le début et la fin, le volume du cue et le fondu au noir sont refusés par Point Vidéo quand le mode live est verrouillé (même règle que la régie). Le muet master reste possible en live.

### Variables
`program_name`, `program_num`, `remaining`, `elapsed`, `duration`, `progress`, `progress_bar`, `next_name`, `next_num`, `selected_name`, `volume`, `volume_txt`, `mute`, `sel_in`, `sel_out`, `sel_vol`, `pv_time`, `blackfade`, `live`, `target_time`, `target_bar`, `cue_1_name` … `cue_32_name`.
