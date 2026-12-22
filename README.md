# Point Vidéo 3.2.1

Video playback for conferences and concerts, on Windows and Mac.

## Installation (Windows)

1. Run **Installer Point Video 3.2.1.exe**. If Windows shows “Windows protected your PC” (the software is not digitally signed), click “More info” then “Run anyway”.
2. Installation does not need administrator rights. It creates a shortcut on the Desktop and in the Start menu, and associates `.pvshow` show files.
3. The installer first asks for its language (French or English).
4. To uninstall: Windows Settings > Apps, or “Uninstall Point Vidéo” in the Start menu.

## On Mac

- Two versions: **Apple Silicon** (M1, M2, M3, M4… Macs) and **Intel**. To know which one: Apple menu > About This Mac (“Chip” line = Apple Silicon, “Processor … Intel” = Intel).
- Unzip, then drag **Point Vidéo** into the Applications folder. Since version 3.0.0 the app is called “Point Video.app” on disk (Finder and Dock show “Point Vidéo”): move the old “Point Vidéo” to the Trash, settings are kept.
- First launch: the software is not signed by Apple, so macOS blocks it once. Open System Settings > Privacy & Security, then “Open Anyway” at the bottom of the page (on older macOS: right-click the app > Open). After that it opens normally.
- **Master monitor**: macOS asks for “Screen Recording” permission to show the outputs' video in the main window. Allow it, then restart Point Vidéo.
- **Local network**: accept the local network access request (ATEM, OSC, HTTP, backup PC).
- The **⌘** key replaces Ctrl in shortcuts. Full-screen outputs do not create a separate Space and hide the menu bar.
- No screen resolution setting inside Point Vidéo: use System Settings > Displays. For a multichannel sound card, set the number of channels in Audio MIDI Setup.
- NDI: install NDI Tools for Mac.

## Language

At launch, Point Vidéo asks for the language: **English** or **Français 🥐**. Tick “Don't ask again” to keep that choice. You can also change the language in Settings > Appearance: Point Vidéo restarts and picks the current show up exactly where it was. Stream Deck icons come in English and French.

## Simple or advanced

At the top left, **Simple / Advanced**. Simple mode keeps the essentials: a single output, the list or pads, fade, loop, end action and volume. Advanced mode opens everything else (several outputs, Master, advanced audio, framing, ATEM, stage display, remote controls). Switching to simple deletes nothing: everything comes back in advanced mode.

## The essentials

- Drag videos, images or sounds into the list. The selected cue (green light) is the **next** one, preloaded. **GO** (Space) plays it; the cue on air has a red light.
- **List or Pads** (at the top): the Pads view shows cues as large buttons. A click plays the pad straight away; keys 1 to 0 play pads 1 to 10. The pencil on a pad selects it for editing.
- **Padlock (live mode)**: locks all editing. You can still play, pause, go to black, select, change the volume and use Master. The test pattern and Background button are hidden (the test pattern turns off when going live). Ctrl+L toggles it; unlocking asks for confirmation. A red line at the top reminds you that live mode is on.
- **Background image**: **Background** button at the top (the first time, it asks for the image), or **Show ▾ > Background image…**. With several outputs, one image per output in Settings > Outputs.

| Key | Action |
|---|---|
| Space | GO |
| Esc, Shift+Esc | Fade to black, cut to black |
| P | Pause and resume |
| ↑ ↓ | Previous or next cue |
| 1 … 0 | Pads 1 to 10 (Pads view) |
| M | Master monitor |
| Ctrl+L | Live mode |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+S, Ctrl+O, Ctrl+N | Save, open, new show |

## Organising the show

- **Add media ▾**: also adds a **countdown** (a duration, or until a set time, with text above it, shown over the background image) or a **section divider** to split a long show.
- Each cue can have a **colour** and an **operator note**. The next cue's note shows in orange above the GO button.
- **Show ▾** menu: new, open, save, and **Check the show** (missing files, heavy formats, ATEM not connected, missing background image, total duration…). Do it before every show.
- **Undo / redo**: Ctrl+Z and Ctrl+Y (or the Show menu), up to 100 changes. Disabled in live mode.
- **Automatic backup** 3 seconds after each change and every minute. If the PC or the software crashes, Point Vidéo offers to recover the show at the next launch. Saving is safe: the file is never half written, and the previous version is kept next to it (.pvshow.bak).

## Cue settings

- **Trigger key**: click the box then press a letter (except P and M), a key from F1 to F12 or Shift + digit. That key plays the cue directly, even in live mode. Backspace clears it.
- Fade in, loop (none, infinite or number of plays), end action (hold, fade to black, play the next one).
- Audio: volume, audio fade in and fade out, and **Advanced audio…**: 4-band parametric equalizer (low and high shelves, two bell bands with Q width) with its curve (drag the points with the mouse: frequency horizontally, gain vertically, mouse wheel for Q width), and compressor (adjustable threshold, 8:1 ratio, gain reduction meter). Settings apply live during playback.
- Start and end points, framing (crop in % and fit to screen). In advanced mode, **Crop with the mouse** under the preview: move the frame and drag its handles directly in the picture.
- ATEM commands when the cue starts and ends (see below).

## ProRes and pro formats

ProRes, DNxHD/HR, HEVC, MXF… play directly, alpha included. The orange badge shows direct playback (heavier); clicking it offers a lighter H.264 copy.

## Settings

- **Playout**: Mirror (all outputs identical) or Split (each cue chooses its output(s), several media at the same time). Up to 4 outputs.
- **Background image** per output: shown when nothing plays (logo, holding slide). It is saved with the show. The **Background** button at the top shows or hides it live.
- **Remote control**: global shortcuts (they work even when Point Vidéo is not in front) for Previous cue, Next cue, Play, Pause, Stop. On a **Stream Deck**: “Hotkey” action with keys F13 to F24, then the same key in Point Vidéo. Ready-made icons are in the “Stream Deck icons (EN)” folder. HTTP option for Bitfocus Companion or the Stream Deck “Website” action: `/go`, `/pause`, `/stop`, `/next`, `/prev`, `/cut`, `/cue/3`.
- **Video switcher**: Blackmagic **ATEM** (IP address and M/E bus) or **OSEE GoStream** (Duet, Duet 8 ISO, Deck: IP address, connects on port 19010 like Companion). Then, in each cue, “Switcher commands…”: on start and/or at the end, choose the input, the transition (cut, auto transition, preview only), the audio (turn the input audio on or AFV) and a delay. The end command is sent when the cue ends or when you go to Black while it plays.
- **Sound**: output sound card. In advanced mode: **stereo or mono**, and **which outputs of the card** (e.g. outputs 3 and 4, or output 5 in mono), for cards with many outputs. If the card only reports 2 channels, set its format to 4, 6 or 8 channels in the Windows sound settings.
- **Appearance**: dark or light theme, language.
- **Advanced**: resolution and refresh rate of the output screens (reverts automatically without confirmation), Master monitor frames per second.

## Stage display (advanced mode)

Settings > Stage display: a window for a confidence monitor or a TV at the lectern, on the screen of your choice (never one used by a video output: those screens are greyed out; without a dedicated screen it opens as a window on the control screen), with very large time remaining, the clock and the cue name. The “Stage display” panel in the main window sends a message to the speakers (“5 minutes left”), which can flash.

## OSC and MIDI (advanced mode)

- **OSC** (lighting desk, QLab, TouchOSC…): `/pv/go`, `/pv/pause`, `/pv/stop`, `/pv/next`, `/pv/prev`, `/pv/cut`, `/pv/cue 3`, on the chosen UDP port (8000 by default).
- **MIDI**: choose the device, then “learn” a key or button for each action. Option: a Program Change plays the matching cue.

## Keystone, NDI and backup PC (advanced mode)

- **Keystone** (Settings → Outputs): for a projector set at an angle. The test pattern shows on the output; drag the 4 corners (or fine-tune with the arrows) onto the corners of the screen.
- **NDI** (Settings → Outputs): the output is also sent over the network, without sound, at 30 frames/s, under the name “Point Vidéo - output name”. **NDI Tools** (free, ndi.video) must be installed on the PC.
- **Backup PC**: two PCs with the same show (copy the .pvshow file and the media). On one choose “The main PC”, on the other “The backup PC”, and enter the other PC's IP address (UDP port 7400, to allow in the Windows firewall). The backup plays the same thing at the same time and re-syncs by itself. Light at the bottom: green = linked, orange = different shows, red = lost. If the main PC fails, the backup keeps going; “Take over” makes it independent.

## Video mapping (advanced mode, beta)

1. **Settings → Output mode → Mapping (beta)**, then **Open mapping settings** (or the **Mapping** button at the top).
2. **Wizard**: number of projectors (1 to 4), layout (row, column, 2 × 2, independent), projector resolution and overlap in pixels → **Apply**. Composition, zones, blends and screens are worked out for you.
3. For each projector: **screen** (graphics card output), **zone** of the composition, **rotation** and **mirrors**, **blends** (left, right, top, bottom), **curve**, **gamma** and **black level**.
4. **Warp**: drag the grid points (2 × 2 = keystone, up to 9 × 9 for curved or irregular surfaces). Arrow keys for fine adjustment.
5. **Masks**: draw areas to black out (clicks, then Enter).
6. **Test pattern** and **IDs** to line up the projectors. Everything applies live and is saved on this computer (mapping depends on the venue, not the show).

The screen showing the control window can't be used as a projector (the mapping window would cover it). If something goes wrong, **Ctrl+Shift+F12** (Cmd+Shift+F12 on Mac) hides or shows all outputs.

The video is decoded **only once** and a single window covers all projectors: they stay perfectly in sync, even in the overlaps.

**Screens**: projectors must use the same refresh rate and the same display scale (100%) in Windows; on Mac, “Displays have separate Spaces” must be off (System Settings > Desktop & Dock). Point Vidéo checks this and shows it at the top of the mapping settings, with a button to fix it.

## Phone or tablet remote

A phone or tablet on the same Wi-Fi controls Point Vidéo from its browser, with no app to install.

1. **REMOTE** button at the bottom of the window, then **Enable the remote (phone / tablet)**.
2. On the phone, scan the **QR code** with the camera, or open the address shown (port 8080 by default).
3. Tip: “Add to Home Screen” turns it into a full-screen app.

Three pages: **Player** (GO, pause, black, cut, cue on air with time left and a bar to jump within the cue, next cue, notes in large type), **Cues** (list by parts or pads: tap a cue to make it the next GO, ▶ plays it right away) and **Settings** (master volume, live mode, test pattern, background). The button turns green when the remote is on and shows how many devices are connected.

> **Security:** the remote is only reachable from the local network. On a shared network (public, festival), set a **PIN code**. In live mode it respects the lock; leaving live mode from the phone asks for confirmation.

## Updates

**Settings → Update → Check for updates** asks the French AV website. If a newer version exists, Point Vidéo shows what's new and offers **Download the update**, then:
- **Windows**: Point Vidéo closes and the new version's installer opens (same folder, settings and shows kept).
- **Mac**: Point Vidéo closes, replaces the app in the same place and reopens.

Updating is refused in live mode and during playback; an unsaved show is offered for saving first. By default Point Vidéo also checks quietly at startup (can be turned off). On Mac, the Point Vidéo menu also has “Check for Updates…”.

The app reads `https://martelwav.github.io/french-av/updates/point-video.json` (falls back to the latest GitHub release). After each release, update that file on the site (version, the three zip URLs, optional `sha256`).

## Mirabox N4 Pro / Companion

The **Companion** folder of the zip contains the “Point Vidéo” module for [Companion](https://bitfocus.io/companion) (3.4 or later).

1. In Point Vidéo: **Settings → Remote → HTTP server** (advanced mode).
2. In Companion: **Modules → Import module** → `frenchav-pointvideo-1.1.0.tgz`, then add a “Point Vidéo” connection (IP address of the Point Vidéo computer, port 7333).
3. N4 Pro: quit the Mirabox software, enable “Mirabox Stream Dock” in **Surfaces**, then drag the presets:
   - **N4 Pro / molettes** onto the 4 touch-strip buttons: pick the cue (next cue name, press = GO), scrub ±2 s (time left + bar, press = pause), pick a spot in the cue (marker on the bar, press = go there), master volume (press = mute), **selected cue timeline** to set in and out points (±0.5 s press = In here, ±1 frame press = Out here), frame-by-frame playback, list sections, cue volume, fade-to-black time;
   - **Transport** and **Cues** onto the 10 keys: GO, pause, black, cues with their name (red on air, green = next GO).

Moving within a cue is refused in live mode, like the progress bar. Details: `Companion/LISEZMOI.txt`.

## Safeguards

- The screen showing the control window is never covered by a full-screen output or by the mapping. **Ctrl+Shift+F12** (Cmd+Shift+F12 on Mac) hides or shows all outputs.

- Only one Point Vidéo window at a time: launching it again brings the open window to the front.
- If an output crashes, it restarts by itself and resumes the video where it was; if the control window crashes, it reloads without cutting the outputs.
- A file dropped by mistake on an output does not replace the picture; the keyboard always comes back to the control window (Space = GO works even after clicking an output).
- Sound card unplugged: alert, sound goes to the default device, then comes back by itself when plugged in again.
- The same cue triggered twice within 0.3 s (double press, bouncing controller) only plays once.

## Screen disconnected

If a screen is disconnected, a red alert shows at the top right with the affected outputs. They move to another screen or a window, and come back by themselves on reconnection (green alert).

## At the bottom of the screen

In edit mode, **the program progress bar is clickable**: click or drag to move forwards or backwards in the cue on air (within the current pass for a loop). Disabled in live mode.

Current program, time remaining (orange under 10 s, red under 5 s), transport, processor load (green, orange above 60 %, red above 85 %), left and right meters, ATEM and backup PC lights.

## Smooth playback

The video on air comes first: the outputs and active decoding take priority over the control window, preview, analysis and conversions.

- While a video plays, the next cue is not preloaded (opening a new decoder can make the on-air picture stutter): it preloads as soon as the output is free (end, black, pause). If it could not be preloaded, it starts about 0.2 s after GO. An option in Settings > Advanced preloads anyway.
- The preview shows a still frame (thumbnail, then a sharp frame once the selection settles) with a bar to move through it. The “Play preview” button loads the real video on demand.
- Thumbnails and analysis of added media run two at a time, at low priority.
- The control window redraws as little as possible.
- Output windows are never treated as “hidden” by Windows, are not in the taskbar and are excluded from the Windows preview (hovering the icon): the on-air picture no longer goes black.

## Resources

| Use | Load |
|---|---|
| H.264 / VP9 | very low (graphics card) |
| Direct 1080p ProRes | ½ to 1 core per stream |
| Direct 4K ProRes | 2 to 4 cores: prefer the H.264 copy |
| Equalizer, compressor | negligible |
| Master monitor | low |
| Mirror on N outputs | each output decodes: load × N |

## Publier une version / Releasing

Les installeurs sont construits et publiés automatiquement par GitHub Actions (`.github/workflows/release.yml`) : mettre le numéro de version dans `package.json` (et les nouveautés dans `.github/release-notes.md`), puis pousser sur `main` : si la release `vX.Y.Z` n'existe pas encore, elle est créée avec son tag. La release contient `Point-Video-X.Y.Z-Windows.zip`, `Point-Video-X.Y.Z-Mac-Apple-Silicon.zip` et `Point-Video-X.Y.Z-Mac-Intel.zip`.

## Licence

Point Vidéo est un logiciel libre, distribué sous **GNU GPL v3** (voir `LICENSE`).
Point Vidéo is free software, released under the **GNU GPL v3** (see `LICENSE`).

- Polices Barlow : SIL Open Font License (`assets/fonts/OFL-Barlow.txt`).
- NDI® est une marque déposée de Vizrt NDI AB. La sortie NDI utilise NDI Tools, installé séparément par l'utilisateur ; le kit NDI n'est pas inclus dans ce dépôt.
- Téléchargements et remarques (bugs, idées) : https://martelwav.github.io/french-av/

made by French AV 🇫🇷 x Claude
