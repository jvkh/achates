#!/usr/bin/env python3
"""Benutzer in config/users.yml verwalten: hinzufügen, bearbeiten, deaktivieren, löschen.

Start: python3 manage_users.py [--file PFAD]

Änderungen wirken erst nach einem Neustart der API: docker compose restart api
Vor jedem Schreiben wird die bisherige Datei nach config/users.yml.bak kopiert.
Notizen (vault/<name>/) und Datenbankeinträge werden nie automatisch entfernt.
"""
import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
from pathlib import Path

from create_secrets import b64url

PBKDF2_ROUNDS = 310_000  # muss mit PBKDF2_ROUNDS in server/server.py übereinstimmen
GROUPS = ('editor', 'reader')
FIELDS = ('salt', 'digest', 'totp', 'totp_secret', 'active')
NAME = re.compile(r'[A-Za-z0-9_.-]{1,64}')
ROOT = Path(__file__).resolve().parent
DEFAULT_FILE = ROOT / 'config' / 'users.yml'
VAULT = ROOT / 'vault'

HEADER = """# Benutzerkonfiguration für achates. Verwaltung: python3 manage_users.py
# Änderungen wirken nach einem Neustart: docker compose restart api
#
# editor: Hauptuser. Dürfen bearbeiten und alle Archive lesen.
# reader: Leser. Lesen nur die Archive, die ein Hauptuser in den Archiveinstellungen freigibt.
#
# Je Benutzer: salt, digest (PBKDF2-SHA256, base64url), totp (true/false),
# totp_secret (Base32, nur bei totp: true), active (false = deaktiviert, Standard true).
"""


class ConfigError(Exception):
    pass


# ---------- Lesen und Schreiben der Datei ----------

def strip_comment(line):
    quote = None
    for i, ch in enumerate(line):
        if quote:
            if ch == quote:
                quote = None
        elif ch in '"\'':
            quote = ch
        elif ch == '#' and (i == 0 or line[i - 1] in ' \t'):
            return line[:i]
    return line


def unquote(text, number):
    if text.startswith('"'):
        try:
            return json.loads(text)
        except ValueError:
            raise ConfigError(f'Zeile {number}: ungültige Zeichenkette {text}')
    if text.startswith("'") and text.endswith("'") and len(text) >= 2:
        return text[1:-1].replace("''", "'")
    if text in ('true', 'false'):
        return text == 'true'
    return text


def load_users(path):
    """Liest users.yml. Die Datei hat ein festes, einfaches Format; alles andere wird abgelehnt."""
    users = {}
    if not path.exists():
        return users
    group = None
    member = None
    for number, raw in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
        line = strip_comment(raw).rstrip()
        if not line.strip():
            continue
        if '\t' in line[:len(line) - len(line.lstrip())]:
            raise ConfigError(f'Zeile {number}: Tabs sind nicht erlaubt')
        indent = len(line) - len(line.lstrip(' '))
        key_text, sep, value_text = line.strip().partition(':')
        if not sep:
            raise ConfigError(f'Zeile {number}: „:“ fehlt')
        key = unquote(key_text.strip(), number)
        value = value_text.strip()
        if indent == 0:
            if key not in GROUPS or value not in ('', '{}'):
                raise ConfigError(f'Zeile {number}: erwartet editor oder reader')
            group, member = key, None
        elif indent == 2:
            if group is None or value:
                raise ConfigError(f'Zeile {number}: Benutzer muss unter einer Gruppe stehen und ohne Wert sein')
            if not isinstance(key, str) or key in users:
                raise ConfigError(f'Zeile {number}: Benutzer {key} ist mehrfach eingetragen oder ungültig')
            users[key] = {'role': group, 'fields': {}}
            member = key
        elif indent == 4:
            if member is None:
                raise ConfigError(f'Zeile {number}: Feld ohne Benutzer')
            if key not in FIELDS:
                raise ConfigError(f'Zeile {number}: unbekanntes Feld {key}')
            users[member]['fields'][key] = unquote(value, number)
        else:
            raise ConfigError(f'Zeile {number}: falsche Einrückung')
    for name, user in users.items():
        for key in ('totp', 'active'):
            if key in user['fields'] and not isinstance(user['fields'][key], bool):
                raise ConfigError(f'{key} von {name} muss true oder false sein')
    return users


def render(users):
    lines = [HEADER]
    for group in GROUPS:
        members = [(name, user) for name, user in users.items() if user['role'] == group]
        if not members:
            lines.append(f'{group}: {{}}\n')
            continue
        lines.append(f'{group}:\n')
        for name, user in members:
            lines.append(f'  {json.dumps(name)}:\n')
            fields = user['fields']
            for key in FIELDS:
                if key not in fields:
                    continue
                value = fields[key]
                text = ('true' if value else 'false') if isinstance(value, bool) else json.dumps(value)
                lines.append(f'    {key}: {text}\n')
        lines.append('\n')
    return ''.join(lines).rstrip('\n') + '\n'


def save_users(path, users):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        shutil.copy2(path, path.with_name(path.name + '.bak'))
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(render(users), encoding='utf-8')
    os.replace(tmp, path)


# ---------- Hilfsfunktionen ----------

def field(user, key, default=''):
    return user['fields'].get(key, default)


def is_active(user):
    return field(user, 'active', True) is True


def active_editors(users, exclude=None):
    return [n for n, u in users.items() if u['role'] == 'editor' and is_active(u) and n != exclude]


def must_keep_editor(users, name):
    """Verhindert, dass der letzte aktive Hauptuser deaktiviert, herabgestuft oder gelöscht wird."""
    user = users[name]
    if user['role'] == 'editor' and is_active(user) and not active_editors(users, exclude=name):
        print(f'„{name}“ ist der letzte aktive Hauptuser (editor). Ohne ihn ließe sich achates nicht mehr anmelden.')
        print('Lege zuerst einen zweiten aktiven Hauptuser an.')
        return False
    return True


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, PBKDF2_ROUNDS)
    return b64url(salt), b64url(digest)


def new_totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode('ascii').rstrip('=')


def ask(prompt, default=''):
    suffix = f' [{default}]' if default else ''
    return input(f'{prompt}{suffix}: ').strip() or default


def ask_yes(prompt, default=False):
    hint = 'J/n' if default else 'j/N'
    answer = input(f'{prompt} ({hint}): ').strip().lower()
    if not answer:
        return default
    return answer in ('j', 'ja', 'y', 'yes')


def ask_password():
    while True:
        first = getpass.getpass('Passwort (mindestens 8 Zeichen): ')
        if len(first) < 8:
            print('Das Passwort ist zu kurz.')
            continue
        if first != getpass.getpass('Passwort wiederholen: '):
            print('Die Passwörter stimmen nicht überein.')
            continue
        return first


def set_password(user):
    salt, digest = hash_password(ask_password())
    user['fields']['salt'] = salt
    user['fields']['digest'] = digest


def enable_totp(user):
    secret = new_totp_secret()
    user['fields']['totp'] = True
    user['fields']['totp_secret'] = secret
    print('\nTOTP-Geheimnis für die Authenticator-App eintragen:')
    print(f'  {secret}\n')


def disable_totp(user):
    user['fields']['totp'] = False
    user['fields']['totp_secret'] = ''


def show(path, users):
    print(f'\nBenutzer in {path}:')
    if not users:
        print('  (keine)')
    else:
        print(f'  {"Nr":>3}  {"Benutzername":<20} {"Gruppe":<8} {"2FA":<5} Status')
        for number, (name, user) in enumerate(users.items(), 1):
            totp = 'ja' if field(user, 'totp', False) is True else 'nein'
            status = 'aktiv' if is_active(user) else 'DEAKTIVIERT'
            print(f'  {number:>3}  {name:<20} {user["role"]:<8} {totp:<5} {status}')
    print()


def pick(users):
    if not users:
        print('Keine Benutzer vorhanden.')
        return None
    choice = ask('Benutzer (Nummer oder Name)')
    if choice.isdigit() and 1 <= int(choice) <= len(users):
        return list(users)[int(choice) - 1]
    if choice in users:
        return choice
    print(f'Unbekannter Benutzer: {choice or "(leer)"}')
    return None


def restart_hint():
    print('Gespeichert. Wirksam nach: docker compose restart api')


# ---------- Aktionen ----------

def add_user(path, users):
    name = ask('Neuer Benutzername (Buchstaben, Ziffern, . _ -)')
    if not NAME.fullmatch(name) or name in ('.', '..'):
        print('Ungültiger Benutzername.')
        return
    if name in users:
        print(f'{name} existiert bereits.')
        return
    role = ask('Gruppe (editor = Hauptuser, reader = Leser)', 'editor')
    if role not in GROUPS:
        print('Ungültige Gruppe.')
        return
    user = {'role': role, 'fields': {'totp': False, 'totp_secret': '', 'active': True}}
    set_password(user)
    if role == 'editor' and ask_yes('Zwei-Faktor-Authentifizierung aktivieren?'):
        enable_totp(user)
    users[name] = user
    save_users(path, users)
    print(f'{name} angelegt.')
    restart_hint()


def edit_user(path, users, name):
    user = users[name]
    while True:
        print(f'\nBearbeiten: {name} ({user["role"]}, {"aktiv" if is_active(user) else "DEAKTIVIERT"})')
        print('  [1] Passwort ändern')
        print('  [2] Gruppe ändern (editor/reader)')
        print('  [3] 2FA ein- oder ausschalten')
        print('  [0] zurück')
        choice = ask('Auswahl', '0').lower()
        if choice in ('0', 'q'):
            return
        if choice == '1':
            set_password(user)
        elif choice == '2':
            new_role = 'reader' if user['role'] == 'editor' else 'editor'
            if new_role == 'reader' and not must_keep_editor(users, name):
                continue
            if not ask_yes(f'{name} von {user["role"]} auf {new_role} ändern?'):
                continue
            user['role'] = new_role
            if new_role == 'reader':
                disable_totp(user)
        elif choice == '3':
            if user['role'] != 'editor':
                print('2FA gibt es nur für Hauptuser (editor).')
                continue
            if field(user, 'totp', False) is True:
                if not ask_yes('2FA ausschalten?'):
                    continue
                disable_totp(user)
            else:
                enable_totp(user)
        else:
            print('Unbekannte Auswahl.')
            continue
        save_users(path, users)
        restart_hint()


def toggle_active(path, users, name):
    user = users[name]
    if is_active(user):
        if not must_keep_editor(users, name):
            return
        if not ask_yes(f'{name} deaktivieren? Anmeldung und Sitzungen werden gesperrt, Daten bleiben erhalten'):
            return
        user['fields']['active'] = False
        print(f'{name} deaktiviert.')
    else:
        if not ask_yes(f'{name} wieder aktivieren?', default=True):
            return
        user['fields']['active'] = True
        print(f'{name} aktiviert.')
    save_users(path, users)
    restart_hint()


def delete_user(path, users, name):
    if not must_keep_editor(users, name):
        return
    print(f'{name} wird aus der Konfiguration entfernt. Notizen unter vault/{name}/ und die')
    print('Datenbankeinträge bleiben erhalten; sie lassen sich nach einer Sicherung von Hand löschen.')
    if ask(f'Zur Bestätigung den Benutzernamen „{name}“ eingeben') != name:
        print('Abgebrochen.')
        return
    del users[name]
    save_users(path, users)
    print(f'{name} gelöscht.')
    restart_hint()


def run(path):
    try:
        users = load_users(path)
    except (OSError, ConfigError) as exc:
        print(f'{path} kann nicht gelesen werden: {exc}', file=sys.stderr)
        print('Die Datei wurde nicht verändert. Bitte korrigieren oder entfernen.', file=sys.stderr)
        return 1

    menu = (
        '[1] hinzufügen   [2] bearbeiten   [3] deaktivieren/aktivieren   [4] löschen   [5] Liste   [q] beenden'
    )
    while True:
        show(path, users)
        print(menu)
        choice = ask('Aktion', 'q').lower()
        if choice in ('q', '0'):
            return 0
        if choice == '1':
            add_user(path, users)
            continue
        if choice == '5':
            continue
        if choice not in ('2', '3', '4'):
            print('Unbekannte Aktion.')
            continue
        name = pick(users)
        if name is None:
            continue
        if choice == '2':
            edit_user(path, users, name)
        elif choice == '3':
            toggle_active(path, users, name)
        else:
            delete_user(path, users, name)


def main():
    parser = argparse.ArgumentParser(description='Achates-Benutzer verwalten (config/users.yml).')
    parser.add_argument('--file', type=Path, default=DEFAULT_FILE, help='Pfad zur users.yml')
    args = parser.parse_args()
    try:
        return run(args.file.resolve())
    except (KeyboardInterrupt, EOFError):
        print('\nAbgebrochen. Es wurde nichts Unvollständiges geschrieben.')
        return 130


if __name__ == '__main__':
    raise SystemExit(main())
