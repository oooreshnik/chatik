# Chatik 2.9.0 Preview 1 — DEV acceptance record (2027-01-01)

Frozen runtime source: `9141e19dac7facf110fb7fe1e8616de939fdff02`. This is a DEV candidate; it is not a signed production distribution. It preserves the Preview 2.5 data lineage and the previous 2.8.2 installer. The optional module is separate from the desktop installer and the existing Dot Bridge.

## Build and verification

- Windows NSIS x64 target, PE NSIS bootstrap verified, product version 2.9.0-preview.1, file version 2.9.0.1.
- Installer `Chatik-Preview-2.9.0-1.exe`, 84,498,348 bytes, SHA-256 `866009f3cf5172fd9cb72dd70d0b9ab0d716a2aa33ede974ef8cbc65442aa458`.
- app.asar 13,380,892 bytes, SHA-256 `a89ed337276464df5e91f36d3156b144e176614d589ada606fbdb31e17cbf48c`. 507 entries; all 197 explicit build allowlist entries present, 196 byte-identical and generated package.json transformed as expected. 287 runtime require edges closed. No auth, workspace, profile secret, Dot Bridge or optional bridge EXE embedded.
- Independent combined targeted desktop tests 224/224, exit 0. Real Windows packed migration test from exact previous 2.8.2 ASAR (SHA `e4eb875dffccd3fb5df13e850864e717766fef57e2f2fcdfcd43a795af86642e`) passed with two isolated synthetic profiles: profile IDs, history, distinct authorization fixtures and route pins unchanged; two native processes, independent start/stop, upgrade receipt. No real user profile touched.
- Explicit owner-local Planner execution, fresh same-pipe account/route/quota verification and native journaled approval; peer quota sharing and M5 task/voice, real parent scope/receipt checks. PTT control-to-voice handoff and bounded local task tick covered by integration tests.

## Separate M5 DEV module

- Source freeze `6136d8a04bc274a4c0f59a0675ce0c6f569b6c40`, all 22 exact source hashes checked. Source 76/76 and packed EXE 76/76, native protected storage/TLS pairing fixture passed. The fixture did not use physical device or real account data.
- `chatik-bridge-0.2.0-candidate-win32-x64.zip` 9,783,104 bytes SHA-256 `b7c1d371592b57c186620666e6481d1707bafdfc381b5040cd5bf2cf55442f6e`.
- manifest 457 bytes SHA-256 `d40240d45cf12c5728df3a5f599a6d9a7d79f7c343ed34c87934d40291407828`.
- Bridge EXE 9,782,415 bytes SHA-256 `295e0bf119afee23950f898709184eea495f10707aca23e49e705dc05b51bc1c`. Exact archive parser validated.
- Native `ChatikDeviceStageNative.exe` 53,760 bytes SHA-256 `76498c5c28370e288ae27099a8e1eb88e41423799ed1c8f2669dd32a9996077e`, 22 native tests and 10 isolated cross-process tests. Packaged extraResource exact SHA confirmed. Local Git OpenSSL dependency pinned for this computer; lack of the exact approved provider fails closed.
- Rebuild procedure: use exact reviewed package source and the pinned candidate hashes in `device-stage-native-build-dev.py`, pin the resulting helper only after isolated self-tests, place helper at `build/ChatikDeviceStageNative.exe`, match `main/device-release-catalog-29.js`, package to separate release output with existing local Electron distribution. `resource-build.cjs` refuses missing or altered pinned helper. Do not copy credentials or export real user data into the repository.

## Physical gate

M5 PLUS2 V10 app-only flashed and verified; old Dot Bridge continued to work including real owner voice. Owner confirmed V10 works. **New Chatik mode has not yet been physically paired on this device.** Await explicit physical USB pairing and real authenticated voice/control tests, then verify allowed quota/task data and notifications. No automatic firmware changes, Dot settings changes, subscription/route bypass or production signing claim. No network bridge installation or actual user account run was part of automated fixtures. The installer and separate ZIP have been delivered locally for user testing.
