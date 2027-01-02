; The setup program. Built by build.sh, which passes VERSION, GAME (the folder to install) and OUT.
Unicode true
!include "MUI2.nsh"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OfflineWaifuLifeNative"
Name "Offline Waifu Life Native"
OutFile "${OUT}"
; What Windows shows under Properties, Details.
VIProductVersion "${VERSION}.0.0"
VIAddVersionKey "CompanyName" "theStyleWithin"
VIAddVersionKey "ProductName" "Offline Waifu Life Native"
VIAddVersionKey "FileDescription" "Offline Waifu Life Native setup"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "REE Open Source License 2.0"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\OfflineWaifuLifeNative"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
SetCompressor zlib ; a plainer installer, which scanners can look inside
!define MUI_ICON "owl.ico"
!define MUI_UNICON "owl.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\offline-waifu-life.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section
  SetOutPath "$INSTDIR"
  File "${GAME}\offline-waifu-life.exe"
  SetOutPath "$INSTDIR\assets"
  File "${GAME}\assets\*"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Offline Waifu Life Native.lnk" "$INSTDIR\offline-waifu-life.exe"
  CreateShortcut "$DESKTOP\Offline Waifu Life Native.lnk" "$INSTDIR\offline-waifu-life.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Offline Waifu Life Native"
  WriteRegStr HKCU "${KEY}" "Publisher" "theStyleWithin"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\offline-waifu-life.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
SectionEnd

; Only what the setup put there is removed. Saves are kept, and so is anything else in the folder.
Section "Uninstall"
  Delete "$INSTDIR\offline-waifu-life.exe"
  !include "${REMOVE}"
  RMDir "$INSTDIR\assets"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Offline Waifu Life Native.lnk"
  Delete "$DESKTOP\Offline Waifu Life Native.lnk"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
