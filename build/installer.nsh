!macro customInit
  ${IfNot} ${Silent}
    CreateDirectory "$TEMP\FloraLeafSetupUI"
    SetOutPath "$TEMP\FloraLeafSetupUI"
    SetOverwrite try
    File "/oname=$TEMP\FloraLeafSetupUI\FloraLeafSetupUI.exe" "${BUILD_RESOURCES_DIR}\FloraLeafSetupUI.exe"
    SetOverwrite on
    SetOutPath $INSTDIR
    Exec '"$TEMP\FloraLeafSetupUI\FloraLeafSetupUI.exe" --installer "$EXEPATH" --default-dir "$INSTDIR" --mode "$installMode"'
    Quit
  ${Else}
    InitPluginsDir
    CreateDirectory "$TEMP\FloraLeafSetupUI"
    FileOpen $9 "$TEMP\FloraLeafSetupUI\worker-pluginsdir.txt" w
    FileWrite $9 "$PLUGINSDIR"
    FileClose $9
  ${EndIf}
!macroend

!macro customInstall
  SetOutPath $INSTDIR
  SetOverwrite try
  File "/oname=$INSTDIR\FloraLeafSetupUI.exe" "${BUILD_RESOURCES_DIR}\FloraLeafSetupUI.exe"
  SetOverwrite on

  # Windows' installed apps list shows only the name, with no version number beside it.
  DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"

  # When launched by FloraLeafSetupUI, remove any Public Desktop shortcut so FloraLeafSetupUI
  # can manage a single shortcut in the interactive user's Desktop folder without duplicates.
  ${StdUtils.TestParameter} $R8 "from-setup-ui"
  ${If} $R8 == "true"
  ${AndIf} $installMode == "all"
    ${If} $newDesktopLink != ""
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
    DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
    DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
  ${EndIf}

  ${If} ${isNoDesktopShortcut}
    ${If} $newDesktopLink != ""
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
  ${ElseIf} $R8 != "true"
  ${OrIf} $installMode != "all"
    ${If} $newDesktopLink != ""
    ${AndIfNot} ${FileExists} "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  ${EndIf}

  ${StdUtils.TestParameter} $R9 "no-start-menu-shortcut"
  ${If} $R9 == "true"
    ${If} $newStartMenuLink != ""
      WinShell::UninstShortcut "$newStartMenuLink"
      Delete "$newStartMenuLink"
    ${EndIf}
  ${Else}
    ${If} $newStartMenuLink != ""
    ${AndIfNot} ${FileExists} "$newStartMenuLink"
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ${EndIf}
  ${EndIf}

  FileOpen $9 "$TEMP\FloraLeafSetupUI\worker-pluginsdir.txt" w
  FileWrite $9 "DONE"
  FileClose $9
!macroend

!macro customUnInstall
  # Ensure shortcuts and registry entries in both user and all-users scopes are cleaned up
  SetShellVarContext all
  ${If} ${FileExists} "$DESKTOP\FloraLeaf.lnk"
    WinShell::UninstShortcut "$DESKTOP\FloraLeaf.lnk"
    Delete "$DESKTOP\FloraLeaf.lnk"
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\FloraLeaf.lnk"
    WinShell::UninstShortcut "$SMPROGRAMS\FloraLeaf.lnk"
    Delete "$SMPROGRAMS\FloraLeaf.lnk"
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKLM "${INSTALL_REGISTRY_KEY}"

  SetShellVarContext current
  ${If} ${FileExists} "$DESKTOP\FloraLeaf.lnk"
    WinShell::UninstShortcut "$DESKTOP\FloraLeaf.lnk"
    Delete "$DESKTOP\FloraLeaf.lnk"
  ${EndIf}
  ${If} ${FileExists} "$SMPROGRAMS\FloraLeaf.lnk"
    WinShell::UninstShortcut "$SMPROGRAMS\FloraLeaf.lnk"
    Delete "$SMPROGRAMS\FloraLeaf.lnk"
  ${EndIf}
  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"

  ${If} $installMode == "all"
    SetShellVarContext all
  ${Else}
    SetShellVarContext current
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    CreateDirectory "$TEMP\FloraLeafSetupUI"
    CopyFiles /SILENT "$INSTDIR\FloraLeafSetupUI.exe" "$TEMP\FloraLeafSetupUI\FloraLeafSetupUI.exe"
    CopyFiles /SILENT "$EXEPATH" "$TEMP\FloraLeafSetupUI\uninstaller-worker.exe"
    SetOutPath $TEMP
    Exec '"$TEMP\FloraLeafSetupUI\FloraLeafSetupUI.exe" --uninstall --installer "$TEMP\FloraLeafSetupUI\uninstaller-worker.exe" --default-dir "$INSTDIR" --mode "$installMode"'
    Quit
  ${EndIf}
!macroend
