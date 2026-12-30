# Download Center 1.9.2

The catalog does not run detected files or install anything on mode entry. Known paths are checked locally; portable/custom-path installs may not be detected. Codex installed through the existing verified local managed path is recognized. Installed means file detected, not a successful launch/license/account check. Only primary authorized Pro local mode can initiate a plan or official-site handoff. No external URL/argv accepted from renderer. All changes require native explicit confirmation; cancel stops current command best effort and skips queued commands, not a rollback.

Supported package plans (Windows x64):
- Codex CLI 0.180.0, existing protected registry route and SHA-512 pin in main/codex.js, exact archive 173135347 bytes; reserve 2 GiB conservative.
- Godot Engine 4.5.1 x64 portable, Microsoft App Installer registered package, fixed ID GodotEngine.GodotEngine, exact version, source winget, user scope, official upstream installer URL and pinned SHA-256 manifest. WinGet show metadata must match both pins, no --accept-*, --force, --ignore-security-hash, custom manifest or elevation. Separate direct vendor download requires explicit native confirmation. WinGet's normal manifest integrity checks retained. Failure/agreements/manual work are not bypassed. Reserve 1 GiB conservative, not exact installer size. 
- Blender manual because Microsoft manifest for 4.5.3 specifies machine scope, uninstallPrevious and elevatesSelf. Unity and Unreal need separate Hub/Launcher editor/licensing/disk choice. Ego Windows beta may offer browser-data import and CLI configuration, so manual only. Git/Node/Python/FFmpeg and Game Studio source repositories are reference/manual only.

Official verification references:
- https://learn.microsoft.com/windows/package-manager/winget/install
- https://learn.microsoft.com/windows/package-manager/winget/show
- https://raw.githubusercontent.com/microsoft/winget-pkgs/master/manifests/g/GodotEngine/GodotEngine/4.5.1/GodotEngine.GodotEngine.installer.yaml
- https://raw.githubusercontent.com/microsoft/winget-pkgs/master/manifests/b/BlenderFoundation/Blender/4.5.3/BlenderFoundation.Blender.installer.yaml
- https://github.com/openai/codex ; https://lite.ego.app/download ; https://godotengine.org/download/windows/ ; https://www.blender.org/download/ ; https://docs.unity.com/en-us/hub ; https://www.unrealengine.com/download

QA: tests/download-center.cjs mock fixed plan, consent, no extra inputs, disk, cancel, source pin, no unsafe flags, no fake installed state. Actual read-only common-path inventory and registered Microsoft App Installer query performed, no actual install or package lookup/download in test. Separate ordinary network operation is distinct from Chatik's protected provider route. Provider routing/profile policy is never changed.
