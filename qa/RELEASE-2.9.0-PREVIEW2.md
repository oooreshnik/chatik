# Chatik 2.9.0 Preview 2 DEV acceptance

- Source: b7476651c999f22c37da8503a1df1e91cf287a5a; package 2.9.0-preview.2, Windows file version 2.9.0.2.
- Fix: actual Devices tab entry now requests native status; authorized owner sees controls, cached refresh preserves focused/dirty pairing fields and manual operations.
- Independent 28-suite run: 233 passed, 1 Windows symlink skip, zero failures. Packed 2.8.2 to 2.9.0.2 migration passed with two isolated synthetic profiles; distinct auth/pins/history preserved, native locks and independent stop.
- Exact NSIS EXE: 84,498,870 bytes; SHA256 38729E2917C288FEA4F3DEB36B68B347FF1FC4A265507D750EE9E5E751F2915C. Exact ASAR SHA256 CC51BC9C7FE7A8F4F6175266490F2CB64F5D378EB550F0F508C7A33B164453A0; all 197 allowlist entries present, native helper pin verified.
- Companion bridge ZIP SHA256 B7C1D371592B57C186620666E6481D1707BAFDFC381B5040CD5BF2CF55442F6E; prior bridge untouched.
- Physical: user confirmed installed UI 2.9.0.2 now displays device controls and pairing fields. Real USB/TLS pairing, voice, task delivery, both profile quota windows and reset timestamps remain pending. No claim of end-to-end pass or release merge authorization until actual validation succeeds.
