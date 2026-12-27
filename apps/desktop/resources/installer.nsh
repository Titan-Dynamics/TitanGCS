# What the Windows installer has besides electron-builder's own script, which includes this file by its name.
#
# An update is started with /S, by the app or by an older one, and a silent installer has no window: for the 20 or 30 seconds
# it takes, nothing was there. So an update shows one that looks as src/main/splash.ts does, where that one was, until the new
# app has a window of its own. docs/adr/0006-packages-and-updates.md
!ifndef BUILD_UNINSTALLER
!include LogicLib.nsh
!include WinMessages.nsh

# "1" while an update shows its window
Var updateShown
Var updateLight

# In .onInit, the one place where silent can be taken back
!macro customInit
  StrCpy $updateShown "0"
  ${if} ${isUpdated}
  ${andIf} ${Silent}
    # an app that is there for all users needs the rights first: it is the installer that has them that shows the window
    ${if} $hasPerMachineInstallation != "1"
    ${orIf} ${UAC_IsAdmin}
      StrCpy $updateShown "1"
      ${GetParameters} $R0
      ClearErrors
      ${GetOptions} $R0 "--light" $R1
      ${ifNot} ${Errors}
        StrCpy $updateLight "1"
      ${endIf}
      SetSilent normal
      # or the system would enlarge it, blurred
      System::Call 'user32::SetProcessDPIAware()'
    ${endIf}
  ${endIf}
!macroend

# The page that asks for whom it is: an update stays where the app is
!macro customInstallMode
  ${if} $updateShown == "1"
    ${if} $hasPerMachineInstallation == "1"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  ${endIf}
!macroend

!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW showUpdate
!macroend

# Everything of the wizard's in the window PARENT goes, but for the window BUT
!macro hideAll PARENT BUT
  StrCpy $R1 0
  ${do}
    FindWindow $R1 "" "" ${PARENT} $R1
    ${if} $R1 == 0
      ${exitDo}
    ${endIf}
    ${if} $R1 != ${BUT}
      ShowWindow $R1 ${SW_HIDE}
    ${endIf}
  ${loop}
!macroend
# splash.ts's measures, as large as this screen has them. $R0: its dots per inch
!macro scaled VAR SIZE
  IntOp ${VAR} ${SIZE} * $R0
  IntOp ${VAR} ${VAR} / 96
!macroend
# $4: the page. Left in $5
!macro control CLASS TEXT STYLE X Y W H
  !insertmacro scaled $R2 ${X}
  !insertmacro scaled $R3 ${Y}
  !insertmacro scaled $R4 ${W}
  !insertmacro scaled $R5 ${H}
  System::Call 'user32::CreateWindowEx(i 0, t "${CLASS}", t "${TEXT}", i ${STYLE}|0x50000000, i R2, i R3, i R4, i R5, p r4, p 0, p 0, p 0) p.r5'
!macroend

Function showUpdate
  ${if} $updateShown != "1"
    Return
  ${endIf}
  System::Call 'user32::GetDC(p 0) p.r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i.R0'
  System::Call 'user32::ReleaseDC(p 0, p r0)'

  FindWindow $4 "#32770" "" $HWNDPARENT
  !insertmacro hideAll $HWNDPARENT $4
  !insertmacro hideAll $4 0

  # no frame, but a place in the taskbar; in the middle of what the taskbar leaves, where the app's own was
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i 0x820A0000)'
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -20, i 0x00050000)'
  SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:${PRODUCT_NAME}"
  !insertmacro scaled $2 320
  !insertmacro scaled $3 270
  System::Call '*(i, i, i, i) p.r0'
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r0, i 0)'
  System::Call '*$0(i.R2, i.R3, i.R4, i.R5)'
  System::Free $0
  IntOp $R6 $R2 + $R4
  IntOp $R6 $R6 - $2
  IntOp $R6 $R6 / 2
  IntOp $R7 $R3 + $R5
  IntOp $R7 $R7 - $3
  IntOp $R7 $R7 / 2
  # round corners, where the system has them
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  System::Call 'user32::SetWindowPos(p r4, p 0, i 0, i 0, i r2, i r3, i 0x14)'

  !insertmacro control STATIC "" 0x3 118 26 84 84
  StrCpy $6 $5
  InitPluginsDir
  File "/oname=$PLUGINSDIR\update.ico" "${BUILD_RESOURCES_DIR}\icon.ico"
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\update.ico", i 1, i R4, i R5, i 0x10) p.r0'
  SendMessage $6 0x170 $0 0 # STM_SETICON
  System::Call 'user32::SetWindowPos(p r6, p 0, i 0, i 0, i R4, i R5, i 0x16)'

  !insertmacro control STATIC "Installing $%TGCS_FULL_VERSION%" 0x1 16 126 288 20
  StrCpy $7 $5
  !insertmacro scaled $1 -14
  System::Call 'gdi32::CreateFont(i r1, i 0, i 0, i 0, i 600, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, t "Segoe UI") p.r0'
  SendMessage $7 ${WM_SETFONT} $0 1

  !insertmacro control msctls_progress32 "" 0x8 32 158 256 4
  StrCpy $8 $5
  # in the system's own style it takes no colors
  System::Call 'uxtheme::SetWindowTheme(p r8, w " ", w " ")'

  # windows.ts's colors without a theme's, which an older app can't tell: a dark ground and a light one
  ${if} $updateLight == "1"
    SetCtlColors $HWNDPARENT 0B0E12 D9DDE1
    SetCtlColors $4 0B0E12 D9DDE1
    SetCtlColors $6 0B0E12 D9DDE1
    SetCtlColors $7 0B0E12 D9DDE1
    SendMessage $8 0x409 0 0x120E0B # PBM_SETBARCOLOR, blue first
    SendMessage $8 0x2001 0 0xBCB8B4 # PBM_SETBKCOLOR
  ${else}
    SetCtlColors $HWNDPARENT FFFFFF 101112
    SetCtlColors $4 FFFFFF 101112
    SetCtlColors $6 FFFFFF 101112
    SetCtlColors $7 FFFFFF 101112
    SendMessage $8 0x409 0 0xFFFFFF
    SendMessage $8 0x2001 0 0x3D3C3B
  ${endIf}
  SendMessage $8 0x40A 1 20 # PBM_SETMARQUEE

  # before all other windows, and then as any other: Windows opens it behind them when the person has clicked elsewhere meanwhile
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p -1, i R6, i R7, i r2, i r3, i 0x60)'
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p -2, i 0, i 0, i 0, i 0, i 0x13)'
  System::Call 'user32::SetForegroundWindow(p $HWNDPARENT)'
  System::Call 'user32::UpdateWindow(p $HWNDPARENT)'
  # the app that started this waits for it, and closes its own: updater.ts
  ClearErrors
  FileOpen $0 "$EXEDIR\installer-shown" w
  ${ifNot} ${Errors}
    FileClose $0
  ${endIf}
  ClearErrors
FunctionEnd

# The new app has a window that can be seen, or half a minute is over: its first start is slow, as it is looked through for viruses
Function waitForApp
  StrCpy $R9 0
  ${do}
    StrCpy $0 0
    ${do}
      FindWindow $0 "Chrome_WidgetWin_1" "" "" $0
      ${if} $0 == 0
        ${exitDo}
      ${endIf}
      System::Call 'user32::IsWindowVisible(p r0) i.r1'
      ${if} $1 != 0
        # Chrome's windows are of the same kind
        System::Call 'user32::GetWindowThreadProcessId(p r0, *i .r2)'
        System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r2) p.r3'
        StrCpy $4 ""
        System::Call 'kernel32::QueryFullProcessImageName(p r3, i 0, t .r4, *i ${NSIS_MAX_STRLEN})'
        System::Call 'kernel32::CloseHandle(p r3)'
        ${if} $4 == "$INSTDIR\${PRODUCT_FILENAME}.exe"
          Return
        ${endIf}
      ${endIf}
    ${loop}
    Sleep 100
    IntOp $R9 $R9 + 1
  ${loopUntil} $R9 >= 300
FunctionEnd

# The last of the installing. What follows is for a silent one, and the wizard's page with Finish
!macro customInstall
  ${if} $updateShown == "1"
    ${if} ${isForceRun}
      # the new app may come to the front, as this one could
      System::Call 'user32::AllowSetForegroundWindow(i -1)'
      Call StartApp
      Call waitForApp
    ${endIf}
    !insertmacro quitSuccess
  ${endIf}
!macroend
!endif
