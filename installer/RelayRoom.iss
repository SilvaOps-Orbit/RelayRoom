#ifndef AppVersion
  #error AppVersion must be provided
#endif
#ifndef BuildDir
  #error BuildDir must be provided
#endif

[Setup]
AppId={{BBA42A29-AC35-44EB-B7E1-2F46E134DE1C}
AppName=Relay Room
AppVersion={#AppVersion}
AppPublisher=EchoOps
AppPublisherURL=https://github.com/SilvaOps-Orbit/RelayRoom
DefaultDirName={localappdata}\Programs\RelayRoom
DefaultGroupName=Relay Room
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallFilesDir={localappdata}\RelayRoomInstaller
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
OutputBaseFilename=RelayRoom-{#AppVersion}-Setup-x64

[Files]
Source: "{#BuildDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Relay Room"; Filename: "{app}\RelayRoom.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Relay Room"; Filename: "{app}\RelayRoom.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\RelayRoom.exe"; Description: "Launch Relay Room"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
