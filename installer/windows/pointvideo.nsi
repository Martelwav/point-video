Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APPNAME "Point Vidéo"
!define APPDIR "Point Video"
!define EXE "Point Video.exe"
!ifndef VERSION
  !define VERSION "3.2.1"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PointVideo"

Name "${APPNAME}"
OutFile "Installer Point Video ${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APPDIR}"
InstallDirRegKey HKCU "Software\PointVideo" "InstallDir"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "app\resources\app\assets\icon.ico"
!define MUI_UNICON "app\resources\app\assets\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "$(TXT_WELCOME_TITLE)"
!define MUI_WELCOMEPAGE_TEXT "$(TXT_WELCOME)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "$(TXT_RUN)"
; Choix de la langue de l'installateur (mémorisé pour la désinstallation)
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "Software\PointVideo"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"
!define MUI_LANGDLL_ALLLANGUAGES

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString TXT_WELCOME_TITLE ${LANG_FRENCH} "Installation de ${APPNAME}"
LangString TXT_WELCOME_TITLE ${LANG_ENGLISH} "${APPNAME} Setup"
LangString TXT_WELCOME ${LANG_FRENCH} "Point Vidéo est un lecteur vidéo de régie pour conférences et concerts.$\r$\n$\r$\nL'installation ne demande pas de droits administrateur. Ferme Point Vidéo s'il est ouvert, puis clique sur Suivant."
LangString TXT_WELCOME ${LANG_ENGLISH} "Point Vidéo is a playback app for conferences and concerts.$\r$\n$\r$\nInstallation does not need administrator rights. Close Point Vidéo if it is open, then click Next."
LangString TXT_RUN ${LANG_FRENCH} "Lancer Point Vidéo"
LangString TXT_RUN ${LANG_ENGLISH} "Launch Point Vidéo"
LangString TXT_UNINST ${LANG_FRENCH} "Désinstaller ${APPNAME}"
LangString TXT_UNINST ${LANG_ENGLISH} "Uninstall ${APPNAME}"
LangString TXT_SHOWTYPE ${LANG_FRENCH} "Show Point Vidéo"
LangString TXT_SHOWTYPE ${LANG_ENGLISH} "Point Vidéo show"

Function .onInit
  !insertmacro MUI_LANGDLL_DISPLAY
FunctionEnd
Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
FunctionEnd

Section "Point Vidéo" SecMain
  SectionIn RO
  ; Ferme une version ouverte pour pouvoir remplacer les fichiers
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 500
  RMDir /r "$INSTDIR\resources\app"
  SetOutPath "$INSTDIR"
  File /r "app\*.*"
  WriteUninstaller "$INSTDIR\Désinstaller Point Vidéo.exe"

  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  Delete "$SMPROGRAMS\${APPNAME}\Désinstaller ${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\$(TXT_UNINST).lnk" "$INSTDIR\Désinstaller Point Vidéo.exe"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  ; Fichiers .pvshow : double-clic pour ouvrir le show
  WriteRegStr HKCU "Software\Classes\.pvshow" "" "PointVideo.Show"
  WriteRegStr HKCU "Software\Classes\PointVideo.Show" "" "$(TXT_SHOWTYPE)"
  WriteRegStr HKCU "Software\Classes\PointVideo.Show\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\PointVideo.Show\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'

  WriteRegStr HKCU "Software\PointVideo" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Désinstaller Point Vidéo.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" "$0"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 500
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Classes\PointVideo.Show"
  ReadRegStr $0 HKCU "Software\Classes\.pvshow" ""
  StrCmp $0 "PointVideo.Show" 0 +2
  DeleteRegKey HKCU "Software\Classes\.pvshow"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\PointVideo"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd
