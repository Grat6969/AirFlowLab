; AirflowLab installer. Wraps the app-plus-Python folder the zip ships, with a
; Start Menu shortcut and an uninstaller. Installed per-user (no admin) into a
; writable folder, so the in-app updater keeps working.
; Build:  ISCC /DMyAppVersion=0.1.0 installer\airflowlab.iss  ->  dist\AirflowLabSetup.exe

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif

[Setup]
SourceDir=..
AppId={{6A1E2F3C-8B7D-4C55-9E21-AF10A7B3C9D4}
AppName=AirflowLab
AppVersion={#MyAppVersion}
AppVerName=AirflowLab {#MyAppVersion}
AppPublisher=AirflowLab
AppPublisherURL=https://github.com/Grat6969/AirFlowLab
DefaultDirName={localappdata}\Programs\AirflowLab
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=AirflowLabSetup
SetupIconFile=installer\airflowlab.ico
UninstallDisplayName=AirflowLab
UninstallDisplayIcon={app}\airflowlab.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "dist\AirflowLab\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Icons]
Name: "{autoprograms}\AirflowLab"; Filename: "{app}\python\pythonw.exe"; Parameters: "-m airflow_lab"; WorkingDir: "{app}"; IconFilename: "{app}\airflowlab.ico"
Name: "{autodesktop}\AirflowLab"; Filename: "{app}\python\pythonw.exe"; Parameters: "-m airflow_lab"; WorkingDir: "{app}"; IconFilename: "{app}\airflowlab.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: "-m airflow_lab"; WorkingDir: "{app}"; Description: "Start AirflowLab now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
