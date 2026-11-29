#!/usr/bin/env python3
"""Generate credentials for an Achates .env file."""
import base64
import getpass
import hashlib
import re
import secrets
import sys


def b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def main() -> int:
    username = input("Benutzername: ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", username) or username in {".", ".."}:
        print("Ungültiger Benutzername. Erlaubt sind 1–64 Buchstaben, Ziffern, Punkt, _ und -.", file=sys.stderr)
        return 2

    password = getpass.getpass("Passwort: ")
    if not password:
        print("Das Passwort darf nicht leer sein.", file=sys.stderr)
        return 2

    salt = secrets.token_bytes(16)
    password_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)
    totp_secret = base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")

    role = input("Gruppe (editor = Hauptuser, reader = Leser) [editor]: ").strip() or "editor"
    if role not in ("editor", "reader"):
        print("Ungültige Gruppe. Erlaubt sind editor und reader.", file=sys.stderr)
        return 2
    totp_enabled = role == "editor" and input("Zwei-Faktor-Authentifizierung aktivieren? (j/N): ").strip().lower() in ("j", "ja", "y", "yes")
    totp_secret = base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=") if totp_enabled else ""

    print(f"\nIn config/users.yml unter „{role}“ eintragen:\n")
    print(f"{role}:")
    print(f"  {username}:")
    print(f"    salt: {b64url(salt)}")
    print(f"    digest: {b64url(password_hash)}")
    print(f"    totp: {'true' if totp_enabled else 'false'}")
    print(f'    totp_secret: "{totp_secret}"')
    print(f"\nNur falls in .env noch kein Sitzungsschlüssel steht: ACHATES_SESSION_SECRET={secrets.token_hex(32)}")
    if totp_enabled:
        print("\nTOTP-Geheimnis für die Authenticator-App (sechsstellige zeitbasierte Codes):")
        print(totp_secret)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
