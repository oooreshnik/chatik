# Windows baseline for the 2.8 Preview 1 upgrade

## Verified input

Tested the existing Windows x64 2.7.0-preview.3 build locally with Node 22.22.2 and Electron 31.7.7. The checks used temporary synthetic data. No installation over a live client, account sign-in, paid request or server change was performed.

| Item | Observed value |
| --- | --- |
| NSIS | `release-270-preview3/Chatik-Preview-2.7.0-3.exe`, version `2.7.0.3`, 84,342,010 bytes |
| EXE SHA-256 | `5770bb1126b25352fdf3f01db4d2d37f0114da6dcc7530a64d91a93a1de4c47c` |
| app.asar SHA-256 | `d8acc5bc108407a9ef01bc14ce0db152db39137ddc96f461a281b82793c1990a` |

`node tests/verify-preview-24.cjs` passed the NSIS archive test, all six binary comparisons and all 166 source comparisons. This verifies package contents. It does not exercise system installation or uninstall.

## Results on 2.7

`node --test --test-concurrency=3 "tests/*.test.cjs" "tests/*.test.mjs" "qa/security/*.test.cjs"` ran 388 tests including five security cases. The first run passed 382, skipped four and failed two. Both failures passed individually on the unchanged 2.7 tree.

* The controller in `runtime-capabilities-27.test.cjs` returned unknown when Windows supplied an 8.3 alias for TEMP. Setting TEMP and TMP to the native canonical directory for this process passed the case. The 2.8 fixture resolves that directory before creating its synthetic auth file. The application's path checks remain intact.
* The concurrent writers scenario in `worktree-service.test.cjs` reported a failed Git rev-parse. Running only `--test-name-pattern="two writers from one base"` passed in 37.9 seconds. This does not establish a cause or eliminate the risk of a repeat under load.
* The skips covered two opt-in real CLI checks, POSIX detached process cleanup and a Windows symlink that requires privileges. The hardlink and corruption tests ran.
* The five previously reported Linux failures passed on Windows. These cover untrusted CLI discovery, a hardlinked managed executable, the provider inventory, the Windows profile command broker and the local MCP pipe. The separate real Windows DPAPI test decrypted a synthetic payload across Node processes.

The original packaged profile test passed with two concurrent Electron workers. The old script prints an obsolete “2.6” label. Its actual receipt starts at 2.7.0-preview.2. The registry, two settings files, two workspace histories and two auth fixtures retained their hashes. Stopping the secondary left the primary running. The CLI discovery check refused to execute a damaged file.

The local native Windsurf harness ran against the verified Preview 3 ASAR on separate copies of the existing synthetic primary and secondary profiles. Both restored their projects, opened and closed the panel, retried rejected and hung requests and survived rapid reopening after a late rejection or timeout. Both preserved the route binding and reported zero provider launches. The external harness gates its rapid reopening cases on the exact Preview 3 version. Keep those cases enabled explicitly when reusing it for 2.8.

An additional offline optional GitHub renderer harness timed out after loading on both fresh profiles. A repeat reached the synthetic license check and was stopped when local disk space fell below 200 MB. This run does not establish a pass for importing a repository. The Windsurf checks above ran independently on copied fixtures.

## 2.8 upgrade checks

Preserve the application ID `com.nestdesk.desktop.preview25`, data directory `Чатик Preview 2.5` and receipt lineage `preview25`. Only the exact new preview joins the existing region advisory list. Stable 2.8, unapproved previews and malformed suffixes remain excluded. Server policy and both exit checks remain required.

The targeted 2.8 source tests passed 40 of 41 with just the symlink privilege skip.

```powershell
node --test tests/runtime-capabilities-27.test.cjs tests/release-upgrade-26.test.cjs tests/qa-26-package.test.cjs tests/profile-region-24.test.cjs tests/proxy-check-scope.test.cjs tests/qa-26-cross-release.test.cjs
```

For the packaged upgrade, run from the 2.8 checkout after verifying both installers. The previous ASAR must match the pinned SHA-256 above. The test creates a fresh synthetic registry with the old modules and copies it into an isolated temporary directory for the two new workers. With QA_PREVIOUS_ASAR omitted, the fallback tests a synthetic previous receipt only.

```powershell
$env:QA_PREVIOUS_ASAR = (Resolve-Path '..\chatik-2.7-preview1-maya-build\release-270-preview3\win-unpacked\resources\app.asar').Path
$env:QA26_ASAR = (Resolve-Path '.\release-280-preview1\win-unpacked\resources\app.asar').Path
node tests/verify-preview-24.cjs
if ($LASTEXITCODE) { throw 'Package verification failed' }
& .\node_modules\.bin\electron.cmd tests/qa-26-packed-profile-locks.cjs
if ($LASTEXITCODE) { throw 'Profile migration failed' }
```

Require the output to identify the verified previous ASAR. Check that the copied receipt advances from 2.7.0-preview.3 to 2.8.0-preview.1 while the original receipt stays at 2.7.0-preview.3. Treat the packaged 2.8 result separately from this 2.7 baseline.
