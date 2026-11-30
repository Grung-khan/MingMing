!macro customInit
  ${if} $INSTDIR != ""
    DetailPrint "Cleaning old installation directory..."
    RMDir /r "$INSTDIR"
    ${if} ${errors}
      DetailPrint "Warning: Could not fully clean installation directory. Extraction will retry if needed."
      ClearErrors
    ${endIf}
  ${endIf}
!macroend

!macro customUnInstallCheck
  DetailPrint "Old uninstaller failed. Forcing cleanup and continuing..."
  ${if} $INSTDIR != ""
    RMDir /r "$INSTDIR"
    ClearErrors
  ${endIf}
!macroend
