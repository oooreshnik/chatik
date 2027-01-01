# V10 DEV — selected USB pairing transport

## Contract (trusted desktop configure child only)

The user selects the Chatik destination on M5StickC PLUS2, makes sure recording is stopped, enables the physical USB pairing window, and explicitly authorizes the operation in Desktop. The user selects a COM name, not a PnP instance identifier. The native helper is bundled with the separately pinned DEV bridge. It has no import-time or automatic device activity.

- Only the known CH9102 USB device identity (VID 1A86, PID 55D4) is accepted for this Plus2 DEV candidate.
- Resolve the explicitly chosen COM by a bounded read of only that USB VID/PID registry subtree; verify unique current present/started PnP device, exact canonical registry PortName and DOS mapping. Do not enumerate unrelated devices or probe candidate ports.
- Explicit authorization is required before resolution in the caller, before opening, and before each operation via the trusted authorization callback. The context manager opens one selected COM only, exclusively; 460800 8N1 with software/hardware handshake, parity, RTS and DTR disabled. Read back DCB; timeouts are bounded.
- Initial Windows driver open can assert modem lines before setting DCB. This can reset the M5 and invalidate its pairing window. If this happens, fail closed; do not loop/reconfigure/reset automatically. The owner must use a supported physical recovery flow.
- Refuse unsolicited/binary traffic, wrong mode/STATUS, unhealthy or busy DIAG, USB audio, test, game or mode-switch state. Require exact CHATIK_PAIRING, healthy V10 candidate DIAG, then exact CHATIK_PAIRING again on the same handle. Verify the selected identity/mapping again immediately before CONFIG.
- On a trusted pending pairing only, transmit the exact ASCII escaped JSON CONFIG_CHATIK line once, bounded to 8192 bytes and with exactly one LF and no printable-line/control injection. The runtime validates pairing certificate identity and generates independent token/CA before handing the line to this module. No Dot CONFIG, endpoint switching, USBMIC, reset, NVS erasure, driver install or COM scan.
- Exact OK CONFIG_CHATIK ACK only, with LF/one CRLF normalization because Arduino Serial.println emits CRLF. Uncertain/failing post-write outcome never auto-resends. An ACK means the firmware accepted configuration, NOT a valid authenticated TLS connection.
- No credentials, device IDs, DIAG line/raw serial output or payload logged or returned to UI. Sensitive data remains within the trusted child; temporary ctypes write buffer is wiped. Python immutable objects are process-local but cannot be guaranteed to be erased from RAM. Close the serial context in all cases. Parent status only exposes finite reason code.

## Main-only API

    selection = resolve_chatik_port(port)  # authorized explicit COM only
    with open_chatik_pairing(
        selection,
        authorize=still_authorized,
        owner_confirmed=True,
        physical_window=True,
    ) as usb:
        status = usb.probe()  # b"CHATIK_PAIRING\n", after full idle check
        attempt = pairing_gate.prepare(..., usb_status=status, voice_idle=True, ...)
        ack = usb.write_config(attempt.line)  # b"OK CONFIG_CHATIK\n", or finite error
        updated = pairing_gate.acknowledge(attempt, ack, same_usb_session=True)

Do not call acknowledge if write_config raises. The method repeats probe before transmission and closes its handle afterward; subsequent context close is idempotent. Scope/pairing permission and selection must be provided by the verified main/controller, not by arbitrary renderer/third-party input. Callers must map UsbPairError.code to a safe UI message and not inspect or stringify other exception/raw serial data. Configuration must come from the trusted owner-approved pairing gate, not a user-provided arbitrary payload. Unknown physical outcome is inactive, requiring explicit human review.

## Verification

    python -B -m unittest -v test_usb_pair_native

11 tests on Windows include actual native ABI structure sizes (DCB 28 bytes; COMMTIMEOUTS 20 bytes) and DLL function bindings, plus injected fake serial tests of consent, explicit identity scope, CRLF normalization, physical endpoint and idle fence, repeated identity/STATUS gate, revoked owner, exact once write, uncertain ack/short write/timeout, malformed/unknown config and unsolicited traffic. Native actual selected PnP lookup, COM opening and physical configuration were deliberately NOT performed because current user M5 is still running Dot voice. These are physical integration gates, not claimed verified by the unit tests.
