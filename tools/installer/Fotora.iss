[Setup]
AppId={{CC70753C-E293-40E6-8F3F-F5C7C1BA6941}
AppName=Fotora
AppVersion=2.0.0-alpha.1
AppVerName=Fotora 2.0.0 Alpha 1
VersionInfoVersion=2.0.0.1
VersionInfoDescription=Fotora 安装程序
SetupArchitecture=x64
ArchitecturesAllowed=x64compatible
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Fotora Base
DisableProgramGroupPage=yes
DisableDirPage=no
WizardStyle=modern dynamic
SetupIconFile=..\..\web\fotora.ico
UninstallDisplayIcon={app}\web\fotora.ico
OutputDir=..\..\dist
OutputBaseFilename=Fotora-Setup-x64
Compression=lzma2/fast
LZMANumBlockThreads=4
SolidCompression=yes
DiskSpanning=no
SetupLogging=no
CloseApplications=no
RestartApplications=no
ChangesAssociations=no

[Languages]
Name: "zhCN"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
Type: files; Name: "{app}\assets\fotora.ico"; Check: IsPreviousSharpInstall
Type: dirifempty; Name: "{app}\assets"; Check: IsPreviousSharpInstall
Type: files; Name: "{app}\fotora-desktop.exe"; Check: IsPreviousSharpInstall

[Files]
Source: "..\..\dist\Fotora\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Fotora"; Filename: "{app}\Fotora.exe"; WorkingDir: "{app}"; IconFilename: "{app}\web\fotora.ico"
Name: "{userdesktop}\Fotora"; Filename: "{app}\Fotora.exe"; WorkingDir: "{app}"; IconFilename: "{app}\web\fotora.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Fotora.exe"; WorkingDir: "{app}"; Description: "启动 Fotora"; Flags: nowait postinstall skipifsilent

[Code]
function IsPreviousSharpInstall: Boolean;
var
  PreviousDir: String;
begin
  Result := False;
  if not RegQueryStringValue(HKCU,
    'Software\Microsoft\Windows\CurrentVersion\Uninstall\{CC70753C-E293-40E6-8F3F-F5C7C1BA6941}_is1',
    'InstallLocation', PreviousDir) then Exit;
  PreviousDir := RemoveBackslashUnlessRoot(PreviousDir);
  if not DirExists(PreviousDir) then Exit;
  Result := CompareText(GetShortName(PreviousDir), GetShortName(ExpandConstant('{app}'))) = 0;
end;
