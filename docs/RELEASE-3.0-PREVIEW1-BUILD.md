# Chatik 3.0.0 Preview 1 — сборка кандидата и приёмка

**Статус этого документа:** инструкция по сборке и проверке, не отчёт о готовом установщике. Исходная версия: 2.9.0 Preview 2, контрольный исходный commit из предыдущего отчёта `b7476651c999f22c37da8503a1df1e91cf287a5a`. Исходная папка имеет сломанные ссылки на Git worktree и node_modules, поэтому восстановление сделано из фактической копии исходников, а не переинициализацией старого каталога. Не объявлять новый commit совпадающим с историческим commit без проверки.

## Версия и идентичность

- Пакет `3.0.0-preview.1`, Windows file version `3.0.0.1`; `config.displayVersion` совпадает.
- Новый каталог `release-300-preview1`, артефакт `Chatik-Preview-3.0.0-1.exe`.
- App ID `com.nestdesk.desktop.preview25`, productName `Чатик Preview 2.5`, AppData lineage `preview25` оставлены намеренно: иначе новая сборка потеряет привязку к текущим профилям. Отображаемая версия — 3.0.0-preview.1; не переименовывать постоянную идентичность без отдельного миграционного проекта.
- DEV-исключение по GeoIP относится только к точному preview и прежней проверенной схеме, без отключения проверки авторизации, маршрута, изоляции и независимого подтверждения внешнего IP.
- Старый установщик сохранён. Никаких изменений серверов, лицензий, рабочих профилей, bridge/прошивок, автопубликации или запуска установленного приложения.

## Предварительная проверка Windows (2 января)

Зависимости проверены в `$HOME\Documents\ChatGPT\NestDesk\chatik-2.6-preview1-maya-build\node_modules`: совпадают все 371 присутствующие версии package-lock и все 29 прямых devDependencies; отсутствуют только 49 optional/platform entries из 420. Node, npm, Electron 31.7.7, esbuild, electron-builder, 7za и локальный .NET Framework64 csc.exe обнаружены. Electron/NSIS кеши существуют. Свободно около 3.58 ГБ на момент проверки. Не повторять установку npm без необходимости; не чистить другие проекты.

Проверенный helper `build/ChatikDeviceStageNative.exe`: 53 760 байт, `76498c5c28370e288ae27099a8e1eb88e41423799ed1c8f2669dd32a9996077e`. Его менять нельзя. `resource-tree.exe` генерирует resource-build.cjs; `renderer/app.js` и `renderer/app.css` генерируются UI-сборкой, а не берутся из предыдущего ASAR.

## Изолированная сборка

Перенести итоговый исходный архив в **новую отдельную** папку версии 3.0, исключая `.git`, node_modules, действующие рабочие данные и старые релизы. Убедиться, что ни эта папка, ни output не существуют до копирования. Проверить SHA256 переноса, не трогать исходный проект 2.9. После распаковки в новую папку (например `chatik-3.0-preview1`) в PowerShell:

```powershell
$root = Join-Path $HOME 'Documents\ChatGPT\NestDesk'
$src = Join-Path $root 'chatik-3.0-preview1'
$deps = Join-Path $root 'chatik-2.6-preview1-maya-build\node_modules'
if (!(Test-Path -LiteralPath "$src\package.json")) { throw 'No isolated source' }
if (Test-Path -LiteralPath "$src\node_modules") { throw 'Dependency path already exists; inspect before proceeding' }
if (Test-Path -LiteralPath "$src\release-300-preview1") { throw 'Output already exists; preserve it' }
New-Item -ItemType Junction -Path "$src\node_modules" -Target $deps | Out-Null
Set-Location -LiteralPath $src
node --test tests/release-upgrade-26.test.cjs tests/qa-26-package.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Preflight tests failed' }
# Use verified existing dependency tree read-only; npmRebuild=false.
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'
npm.cmd run dist:win -- --publish never -c.electronDist="$deps\electron\dist"
if ($LASTEXITCODE -ne 0) { throw 'Packaging failed' }
node tests/verify-release-30.cjs
if ($LASTEXITCODE -ne 0) { throw 'Artifact verification failed' }
Get-Item -LiteralPath "$src\release-300-preview1\Chatik-Preview-3.0.0-1.exe" | Select-Object Name,Length
Get-FileHash -LiteralPath "$src\release-300-preview1\Chatik-Preview-3.0.0-1.exe" -Algorithm SHA256
Get-AuthenticodeSignature -LiteralPath "$src\release-300-preview1\Chatik-Preview-3.0.0-1.exe" | Select-Object Status
Get-Item -LiteralPath "$src\release-300-preview1\win-unpacked\Чатик Preview 2.5.exe" | Select-Object -ExpandProperty VersionInfo | Select-Object FileVersion,ProductVersion
```

Для `npm run dist:win` pre-hook `predist:win` обязательно выполняет UI, resource-build, brand. `--publish never` запрещает автоматическую публикацию. Проверка ASAR сравнивает байты каждого allowlist-файла с финальным исходником (кроме переписанного electron-builder package.json), хэш native helper и наличие обязательных ресурсов. Артефакт остаётся DEV unsigned до отдельного согласованного подписания/публикации.

## Проверка миграции из реального предыдущего пакета

Старый EXE `chatik-2.9-orchestrator\release-290-preview2\Chatik-Preview-2.9.0-2.exe` — SHA `38729E2917C288FEA4F3DEB36B68B347FF1FC4A265507D750EE9E5E751F2915C`. Старый unpacked output удалён, но архив можно извлечь **без исполнения установщика**. Только `resources\app.asar` в новую папку `qa-previous-2.9.0.2`:

```powershell
$old = Join-Path $root 'chatik-2.9-orchestrator\release-290-preview2\Chatik-Preview-2.9.0-2.exe'
$previous = Join-Path $src 'qa-previous-2.9.0.2'
if ((Get-FileHash -LiteralPath $old -Algorithm SHA256).Hash -ne '38729E2917C288FEA4F3DEB36B68B347FF1FC4A265507D750EE9E5E751F2915C') { throw 'Previous installer SHA mismatch' }
if (Test-Path -LiteralPath $previous) { throw 'Fresh QA folder required' }
New-Item -ItemType Directory -Path $previous | Out-Null
& "$deps\7zip-bin\win\x64\7za.exe" x $old 'resources\app.asar' "-o$previous" -y
$env:QA_PREVIOUS_ASAR = Join-Path $previous 'resources\app.asar'
if ((Get-FileHash -LiteralPath $env:QA_PREVIOUS_ASAR -Algorithm SHA256).Hash -ne 'CC51BC9C7FE7A8F4F6175266490F2CB64F5D378EB550F0F508C7A33B164453A0') { throw 'Previous ASAR SHA mismatch' }
$env:QA26_ASAR = Join-Path $src 'release-300-preview1\win-unpacked\resources\app.asar'
& "$deps\electron\dist\electron.exe" (Join-Path $src 'tests\qa-26-packed-profile-locks.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Packed migration fixture failed' }
```

Эта проверка использует реальные пакованные модули только с синтетическими временными профилями, блокирует сетевые запросы и проверяет отдельные id, auth/pins/history, независимый stop, native locks и receipt. Не запускать настоящий новый EXE для миграционных тестов в рабочем AppData.

## Уже проверено в облаке

`node --test tests/release-upgrade-26.test.cjs tests/qa-26-package.test.cjs`: **8/8 PASS**, 287 local require edges на этапе смены версии; это не финальный прогон после интеграции UI. Отдельно нужны финальные регрессии командного центра, реальные UI/Electron проверки, сборка на Windows, проверка SHA/PE, миграция пакованных synthetic профилей. Физические устройства, авторизация на другом ПК и реальные доступы не проверены и не должны называться проверенными. Установка реального обновления, замена 2.9 и публикация не выполняются автоматически.
