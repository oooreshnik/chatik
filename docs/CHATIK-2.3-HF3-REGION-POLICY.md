# Preview 2.3 Hotfix 2/3: GeoIP advisory and reserved-route protocol

## Release contract
- Hotfix 2: 2.3.0-preview.2.2. Adds safe route diagnostics and distinguishes provider error 407, unknown region, and mismatch.
- Hotfix 3: 2.3.0-preview.2.3 (Windows PE 2.3.0.5). Separates verified public connectivity from geographic consensus for a newly created secondary profile. The feature is enabled only with the explicit server capability and user confirmation. Existing primary and strict profiles keep their original policy/pins.
- The user sees the assigned/catalog country and observed status separately. Disagreeing countries are an informational warning when separate verified connectivity is confirmed and the service does not require a fixed country. No fake geographic identity or modification of OS/browser locale to portray an unverified location. Provider authorization and restrictions remain independent.
- Both fixed HTTPS sources must return the same global public egress IP; the second route must demonstrably differ from the primary. Authentication, TLS, DNS errors, different addresses, stale proof, no route, or provider refusal remain blocking. No direct fallback, raw egress address, key, or credentials in logs or verification output.

## Server client API
- Existing route protocol 2 remains strict by default. Server opt-in capability: flexible_secondary_available.
- Request for new secondary: region_policy strict|flexible and accept_region_warning true only on explicit bind confirmation. Response: route.region_policy, route.connection_verified, route.geo_status, route.observed_country (null for uncertainty), catalog route.country, exact route ID/profile ID. Never parse uncertainty as a confirmed country.
- Server uses an additive connectivity proof and separate geography status. New flexible offer is tied to exact route + prospective profile + unchanged endpoint revision; offer expires within five minutes and is consumed at bind. A different endpoint needs a new offer and confirmation. Existing bound routes are not silently reallocated.
- Compatibility: old clients keep strict semantics and cannot adopt flexible bound routes. Explicit opt-in; no automatic country rewrite. Server-side code and configuration are maintained separately by owner/admin. New client only changes the documented contract, no server access from desktop app.

## QA
Network 13/13 offline; storage 21/21; server allocation 8/8; integrated server 7/7; admin Electron DOM 11/11; client tests 7/7. Live read-only diagnostic demonstrated two distinct stable public exits; the second route's two GeoIP sources disagreed only on country. Server release health and existing bindings were verified; no real user OAuth login or secondary binding was automated.
Installer HF3: 84,277,137 bytes; SHA256 F5DB91FA3387E3CAB67FD4B79763C25C920C6B0BD1E6B24E258BE2242148DEC0. ASAR version/source comparison: all inspected client runtime and renderer files match.
Known follow-up: post-login diagnostics can present an informational geo warning in the existing diagnostics surface more clearly; separate supplemental patch has been prepared/tested, not included in this installer. Do not mix future patch with installed version or claim the release contains it.
