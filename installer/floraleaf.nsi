; FloraLeaf installer. Built by scripts/build-installer.ps1:
;   makensis /DSRC=<release\win-unpacked> /DSETUPUI=<FloraLeafSetupUI.exe> /DICON=<icon.ico> /DOUT=<setup.exe> floraleaf.nsi
;
; Launched normally, it hands over to FloraLeafSetupUI.exe (the custom installer window),
; which runs this same file again silently as its worker:
;   /S [/allusers | /currentuser] [--from-setup-ui] [--no-desktop-shortcut] [--no-start-menu-shortcut] /D=<dir>
; The uninstaller works the same way ("Uninstall FloraLeaf.exe"):
;   /S [/allusers | /currentuser] [--delete-app-data] _?=<dir>

Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user
ShowInstDetails nevershow
ShowUninstDetails nevershow
AutoCloseWindow true

!include LogicLib.nsh
!include FileFunc.nsh

!define APP_NAME "FloraLeaf"
!define APP_GUID "cac2904a-01b9-592a-9315-47c09a4cc853"
!define INSTALL_KEY "Software\${APP_GUID}"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_GUID}"
; Same ProgID the Electron-era installer used, so upgrades replace it in place.
!define PROG_ID "FloraLeaf Project"
!define UNINSTALLER "Uninstall FloraLeaf.exe"
!define STATUS_DIR "$TEMP\FloraLeafSetupUI"
!define STATUS_FILE "$TEMP\FloraLeafSetupUI\worker-pluginsdir.txt"
!ifndef VERSION
  !define VERSION "1.1.0"
!endif

Name "${APP_NAME}"
OutFile "${OUT}"
Icon "${ICON}"
UninstallIcon "${ICON}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
BrandingText "${APP_NAME}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} Setup"
VIAddVersionKey "CompanyName" "${APP_NAME}"
VIAddVersionKey "LegalCopyright" "${APP_NAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

Var installMode ; "all" or "CurrentUser"
Var params

!macro ReadMode
  ${GetParameters} $params
  ClearErrors
  ${GetOptions} $params "/allusers" $R1
  ${IfNot} ${Errors}
    StrCpy $installMode "all"
    SetShellVarContext all
  ${Else}
    StrCpy $installMode "CurrentUser"
    SetShellVarContext current
  ${EndIf}
!macroend

!macro HasOption NAME OUTVAR
  ClearErrors
  ${GetOptions} $params "${NAME}" $R1
  ${If} ${Errors}
    StrCpy ${OUTVAR} "0"
  ${Else}
    StrCpy ${OUTVAR} "1"
  ${EndIf}
!macroend

!macro RemoveShortcuts
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
!macroend

; ---- Install --------------------------------------------------------------------

Function .onInit
  !insertmacro ReadMode
  ${If} $installMode == "all"
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\Programs\${APP_NAME}"
    StrCpy $INSTDIR "$PROGRAMFILES64\${APP_NAME}"
  ${EndIf}

  ${IfNot} ${Silent}
    ; The custom installer window does the talking; this file becomes its worker.
    CreateDirectory "${STATUS_DIR}"
    SetOutPath "${STATUS_DIR}"
    SetOverwrite try
    File "/oname=${STATUS_DIR}\FloraLeafSetupUI.exe" "${SETUPUI}"
    SetOverwrite on
    Exec '"${STATUS_DIR}\FloraLeafSetupUI.exe" --installer "$EXEPATH" --default-dir "$INSTDIR" --mode "$installMode"'
    Quit
  ${EndIf}

  ; Tells the installer window that the worker has started.
  InitPluginsDir
  CreateDirectory "${STATUS_DIR}"
  FileOpen $9 "${STATUS_FILE}" w
  FileWrite $9 "$PLUGINSDIR"
  FileClose $9
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"

  ; An older, Electron-based FloraLeaf in this folder: clear its runtime out first.
  ${If} ${FileExists} "$INSTDIR\resources\app.asar"
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
    Delete "$INSTDIR\*.pak"
    Delete "$INSTDIR\*.dat"
    Delete "$INSTDIR\*.bin"
    Delete "$INSTDIR\*.dll"
    Delete "$INSTDIR\vk_swiftshader_icd.json"
    Delete "$INSTDIR\LICENSE.electron.txt"
    Delete "$INSTDIR\LICENSES.chromium.html"
  ${EndIf}
  ; The previous version of the editor itself. Since 1.1 (Tauri) the editor lives inside
  ; FloraLeaf.exe, so the C# build's app\ folder and WebView2 SDK DLLs are no longer used.
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\WebView2-LICENSE.txt"

  File /r "${SRC}\*"
  SetOverwrite try
  File "/oname=$INSTDIR\FloraLeafSetupUI.exe" "${SETUPUI}"
  SetOverwrite on
  WriteUninstaller "$INSTDIR\${UNINSTALLER}"

  ${If} $installMode == "all"
    StrCpy $R2 "/allusers"
  ${Else}
    StrCpy $R2 "/currentuser"
  ${EndIf}
  WriteRegStr SHCTX "${INSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "Publisher" "${APP_NAME}"
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\FloraLeaf.exe,0"
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALLER}" $R2'
  WriteRegStr SHCTX "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\${UNINSTALLER}" $R2 /S'
  WriteRegDWORD SHCTX "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD SHCTX "${UNINSTALL_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${UNINSTALL_KEY}" "EstimatedSize" "$0"

  ; .flproj files open in FloraLeaf.
  WriteRegStr SHCTX "Software\Classes\.flproj" "" "${PROG_ID}"
  WriteRegStr SHCTX "Software\Classes\${PROG_ID}" "" "FloraLeaf Project"
  WriteRegStr SHCTX "Software\Classes\${PROG_ID}\DefaultIcon" "" "$INSTDIR\FloraLeaf.exe,0"
  WriteRegStr SHCTX "Software\Classes\${PROG_ID}\shell\open\command" "" '"$INSTDIR\FloraLeaf.exe" "%1"'
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  ; The installer window manages shortcuts itself; a plain silent install makes them here.
  !insertmacro HasOption "--from-setup-ui" $R3
  ${If} $R3 == "0"
    !insertmacro HasOption "--no-desktop-shortcut" $R4
    ${If} $R4 == "0"
      Delete "$DESKTOP\${APP_NAME}.lnk" ; recreate from scratch, never reuse an old shortcut
      CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\FloraLeaf.exe" "" "$INSTDIR\FloraLeaf.exe" 0
    ${EndIf}
    !insertmacro HasOption "--no-start-menu-shortcut" $R4
    ${If} $R4 == "0"
      Delete "$SMPROGRAMS\${APP_NAME}.lnk" ; recreate from scratch, never reuse an old shortcut
      CreateShortCut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\FloraLeaf.exe" "" "$INSTDIR\FloraLeaf.exe" 0
    ${EndIf}
  ${EndIf}

  FileOpen $9 "${STATUS_FILE}" w
  FileWrite $9 "DONE"
  FileClose $9
SectionEnd

; ---- Uninstall ------------------------------------------------------------------

Function un.onInit
  !insertmacro ReadMode
  ${IfNot} ${Silent}
    ReadRegStr $R5 HKLM "${INSTALL_KEY}" "InstallLocation"
    ${If} $R5 == $INSTDIR
      StrCpy $installMode "all"
    ${EndIf}
    CreateDirectory "${STATUS_DIR}"
    CopyFiles /SILENT "$INSTDIR\FloraLeafSetupUI.exe" "${STATUS_DIR}\FloraLeafSetupUI.exe"
    CopyFiles /SILENT "$EXEPATH" "${STATUS_DIR}\uninstaller-worker.exe"
    SetOutPath "$TEMP"
    ; --cleanup: NSIS runs this uninstaller from its own temp copy (~nsu*.tmp); the window removes it when it closes.
    Exec '"${STATUS_DIR}\FloraLeafSetupUI.exe" --uninstall --installer "${STATUS_DIR}\uninstaller-worker.exe" --default-dir "$INSTDIR" --mode "$installMode" --cleanup "$EXEDIR"'
    Quit
  ${EndIf}
FunctionEnd

Section "Uninstall"
  ; Only FloraLeaf's own files, so a folder the user chose is never wiped wholesale.
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\FloraLeaf.exe"
  Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\WebView2-LICENSE.txt"
  Delete "$INSTDIR\FloraLeafSetupUI.exe"
  Delete "$INSTDIR\${UNINSTALLER}"
  RMDir "$INSTDIR"

  ; Shortcuts and registry entries in both scopes.
  SetShellVarContext all
  !insertmacro RemoveShortcuts
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  DeleteRegKey HKLM "${INSTALL_KEY}"
  DeleteRegKey HKLM "Software\Classes\${PROG_ID}"
  ReadRegStr $R6 HKLM "Software\Classes\.flproj" ""
  ${If} $R6 == "${PROG_ID}"
    DeleteRegKey HKLM "Software\Classes\.flproj"
  ${EndIf}
  SetShellVarContext current
  !insertmacro RemoveShortcuts
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "${INSTALL_KEY}"
  DeleteRegKey HKCU "Software\Classes\${PROG_ID}"
  ReadRegStr $R6 HKCU "Software\Classes\.flproj" ""
  ${If} $R6 == "${PROG_ID}"
    DeleteRegKey HKCU "Software\Classes\.flproj"
  ${EndIf}

  ; Projects, fonts and settings stay unless the user asked to remove them.
  !insertmacro HasOption "--delete-app-data" $R7
  ${If} $R7 == "1"
    RMDir /r "$APPDATA\${APP_NAME}"
    RMDir /r "$LOCALAPPDATA\${APP_NAME}"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  ; Run straight from "Uninstall FloraLeaf.exe /S", NSIS executes a temp copy (%TEMP%\~nsu*.tmp\Un_*.exe).
  ; Remove that copy, and the install folder if it is empty, once this process has exited (retries for up to 30 s).
  ; Run by the installer window instead, the worker lives in the window's folder, which the window removes itself.
  ${If} $EXEDIR != $INSTDIR
  ${AndIf} ${FileExists} "$EXEDIR\Un_*.exe"
    SetOutPath "$TEMP"
    ExecShell "" "$SYSDIR\cmd.exe" '/d /c for /l %i in (1,1,30) do @(ping 127.0.0.1 -n 2 >nul & rmdir /s /q "$EXEDIR" 2>nul & rmdir "$INSTDIR" 2>nul & if not exist "$EXEDIR" exit)' SW_HIDE
  ${EndIf}
SectionEnd
