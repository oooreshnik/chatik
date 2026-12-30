"""Addon for nestdesk/backend/app. Explicit install, no network or data at import."""
from uuid import UUID, uuid4

from . import db as legacy


def install(db):
    # Legacy assigned_license_id remains UNIQUE. Its single value is always slot 1.
    # Slot 2 has status assigned (excluded by legacy pool selection) and its owner here.
    db.executescript("""
        CREATE TABLE IF NOT EXISTS pro_routes (
            license_id INTEGER NOT NULL REFERENCES licenses(id),
            slot INTEGER NOT NULL CHECK(slot IN (1,2)),
            proxy_id INTEGER NOT NULL UNIQUE REFERENCES proxies(id),
            route_id TEXT NOT NULL UNIQUE,
            profile_id TEXT,
            country TEXT NOT NULL,
            PRIMARY KEY (license_id, slot),
            UNIQUE (license_id, profile_id),
            CHECK ((slot=1 AND profile_id IS 'primary') OR
                   (slot=2 AND profile_id IS NOT 'primary'))
        );
    """)


def _error(code, message):
    return {"ok": False, "error": code, "message": message}


def _uuid(value):
    try:
        item = UUID(value)
        return item.version == 4 and str(item) == value
    except (ValueError, AttributeError, TypeError):
        return False


def _assign(db, lic, slot, proxy_id):
    profile = "primary" if slot == 1 else None
    db.execute("INSERT INTO pro_routes VALUES(?,?,?,?,?,?)",
               (lic["id"], slot, proxy_id, str(uuid4()), profile, lic["country"]))
    legacy.log(db, lic["id"], "pro_route_allocated", f"slot={slot} proxy_id={proxy_id}")


def _slot(db, lid, slot):
    return db.execute("""
        SELECT r.*, p.host,p.port,p.login,p.password,p.type,
               (p.status='assigned' AND p.country=r.country AND
                (p.expires_at IS NULL OR julianday(p.expires_at)>julianday('now')) AND
                p.type IN ('http','https') AND
                ((r.slot=1 AND p.assigned_license_id=r.license_id) OR
                 (r.slot=2 AND p.assigned_license_id IS NULL))) usable
        FROM pro_routes r JOIN proxies p ON p.id=r.proxy_id
        WHERE r.license_id=? AND r.slot=?""", (lid, slot)).fetchone()


def _provision_second(db, lic, first):
    # Only use authorised country and distinct active HTTP(S) endpoints.
    free = db.execute(
        "SELECT p.id FROM proxies p WHERE p.country=? AND p.type IN ('http','https') "
        "AND NOT (lower(rtrim(trim(p.host),'.'))=lower(rtrim(trim(?),'.')) AND p.port=?) "
        "AND NOT EXISTS (SELECT 1 FROM pro_routes r WHERE r.proxy_id=p.id) "
        "AND " + legacy._usable_free() + " ORDER BY p.id LIMIT 1",
        (lic["country"], first["host"], first["port"])).fetchone()
    if free:
        db.execute("UPDATE proxies SET status='assigned' WHERE id=?", (free["id"],))
        _assign(db, lic, 2, free["id"])
    return _slot(db, lic["id"], 2)


def validate(db, key, hwid, *, profile_id, action, route_id=None, primary_id=None):
    """Call from the existing rate-limited validate handler with protocol 2."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        lic = legacy.get_license(db, key)
        if not lic or not legacy._is_active(lic):
            return legacy._validate(db, key, hwid)  # canonical expiry / invalid-key errors
        if lic["plan"] != "pro":
            if profile_id != "primary" or action != "validate" or route_id is not None:
                return _error("PRO_REQUIRED", "Для рабочего профиля нужна подписка Pro.")
            return legacy._validate(db, key, hwid)

        lid = lic["id"]
        primary = profile_id == "primary"
        if ((primary and action != "validate") or (not primary and not _uuid(profile_id))
                or action not in ("validate", "offer", "bind")):
            return _error("BAD_PROFILE", "Некорректный запрос профиля.")
        first = _slot(db, lid, 1)
        # A previous protocol-2 pin is proof of the expected assignment, not a
        # credential. Reject before allocating inventory or registering devices.
        if primary and route_id is not None and (
                not _uuid(route_id) or not first or first["route_id"] != route_id):
            return _error("ACCOUNT_CHANGED", "Привязка основного профиля изменилась. Обратитесь в поддержку.")
        if first and (not first["usable"] or first["country"] != lic["country"]):
            return _error("PRIMARY_INVALID", "Первый маршрут недоступен. Обратитесь в поддержку.")
        if not primary:
            if not first or (action != "validate" and first["route_id"] != primary_id):
                return _error("ACCOUNT_CHANGED", "Проверьте ключ Pro и основной профиль.")
            if action != "offer" and not _uuid(route_id):
                return _error("NO_BINDING", "Нет назначения за этим профилем. Обратитесь в поддержку.")
            if action != "validate" and not db.execute(
                    "SELECT 1 FROM devices WHERE license_id=? AND hwid=?", (lid, hwid)).fetchone():
                return _error("DEVICE_MISMATCH", "Сначала активируйте основной профиль на этом устройстве.")
        if primary and not first:
            # Preserve the old sticky route. For new keys skip SOCKS endpoints
            # that the desktop CONNECT transport cannot use.
            assigned = db.execute("SELECT id FROM proxies WHERE assigned_license_id=?", (lid,)).fetchone()
            if not assigned:
                if (not db.execute("SELECT 1 FROM devices WHERE license_id=? AND hwid=?", (lid, hwid)).fetchone()
                        and legacy.device_count(db, lid) >= lic["devices_limit"]):
                    return _error("DEVICE_MISMATCH", "Лимит устройств исчерпан.")
                free = db.execute("SELECT p.id FROM proxies p WHERE p.country=? "
                                  "AND p.type IN ('http','https') AND " + legacy._usable_free() +
                                  " ORDER BY p.id LIMIT 1", (lic["country"],)).fetchone()
                if not free:
                    return _error("NO_PROXY_AVAILABLE", "Нет доступного прокси. Обратитесь в поддержку.")
                db.execute("UPDATE proxies SET status='assigned',assigned_license_id=? WHERE id=?",
                           (lid, free["id"]))
                assigned = free
            _assign(db, lic, 1, assigned["id"])
            first = _slot(db, lid, 1)
            if not first["usable"]:
                db.rollback()
                return _error("PRIMARY_INVALID", "Назначенный прокси недоступен. Обратитесь в поддержку.")

        # Don't register devices on a missing or incorrect secondary binding.
        second = _slot(db, lid, 2)
        if not primary and action != "offer" and (
                not second or route_id != second["route_id"] or
                (action == "validate" and second["profile_id"] != profile_id)):
            return _error("NO_BINDING", "Ключ или маршрут не соответствует профилю. Обратитесь в поддержку.")
        if not primary and second and second["profile_id"] not in (None, profile_id):
            return _error("OCCUPIED", "Второй маршрут уже закреплён за другим профилем. Обратитесь в поддержку.")
        if not primary and second and (
                not second["usable"] or second["country"] != lic["country"] or
                (second["port"] == first["port"] and
                 second["host"].strip().rstrip(".").lower() == first["host"].strip().rstrip(".").lower())):
            return _error("SECOND_INVALID", "Второй прокси недоступен или дублирует первый. Обратитесь в поддержку.")
        # Preserve *all* original HWID, license and expiry checks in the same transaction.
        result = legacy._validate(db, key, hwid)
        if not result["ok"]:
            db.rollback()
            return result
        if not second:
            second = _provision_second(db, lic, first)
        if not primary:
            if not second:
                return _error("NO_SECOND", "Второй выделенный прокси пока недоступен. Повторите проверку или обратитесь в поддержку.")
            if not second["usable"] or second["country"] != lic["country"]:
                return _error("SECOND_INVALID", "Второй маршрут истёк, отключён или не соответствует региону. Обратитесь в поддержку.")
            if action == "bind" and second["profile_id"] is None:
                db.execute("UPDATE pro_routes SET profile_id=? WHERE route_id=? AND profile_id IS NULL",
                           (profile_id, route_id))
                legacy.log(db, lid, "pro_profile_bound", "slot=2")
                second = _slot(db, lid, 2)
            result["proxy"] = {k: second[k] for k in ("type", "host", "port", "login")}
            result["proxy"]["password"] = legacy.decrypt_secret(second["password"])
        row = first if primary else second
        result["route"] = {"protocol": 2, "id": row["route_id"], "slot": row["slot"],
                           "country": row["country"], "profile_id": profile_id,
                           "bound": row["profile_id"] == profile_id}
        result["license"].pop("key", None)
        return result
