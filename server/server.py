#!/usr/bin/env python3
"""Small standard-library API for the achates single-container deployment."""
import base64
import hashlib
import hmac
import json
import os
import posixpath
import re
import secrets
import shutil
import sqlite3
import struct
import sys
import tempfile
import zipfile
import threading
import time
import urllib.error
import urllib.request
import yaml
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from datetime import datetime, timedelta, timezone
from functools import wraps
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

VAULT = Path(os.environ.get('ACHATES_VAULT_DIR', './vault')).resolve()
DB_PATH = Path(os.environ.get('ACHATES_INDEX_DB', './database/achates.sqlite3')).resolve()
SESSION_SECRET = os.environ.get('ACHATES_SESSION_SECRET', '')
COOKIE_SECURE = os.environ.get('ACHATES_COOKIE_SECURE', 'true').lower() == 'true'
PBKDF2_ROUNDS = 310_000
SESSION_IDLE_SECONDS = 60 * 60
TRUSTED_DEVICE_DAYS = int(os.environ.get('ACHATES_TRUSTED_DEVICE_DAYS', '30'))  # 0 deaktiviert „Gerät merken“ bei 2FA
TRUSTED_DEVICE_SECONDS = TRUSTED_DEVICE_DAYS * 60 * 60 * 24
LOGIN_MAX_FAILURES = 5  # Fehlversuche pro bekanntem Benutzernamen, danach Sperre
LOGIN_LOCK_SECONDS = 15 * 60
LOGIN_FAILURES = {}
LOGIN_FAILURES_GUARD = threading.Lock()
IDLE_EXEMPT_PATHS = {'/api/note-version', '/api/logout', '/api/session', '/api/login'}  # Hintergrund-Polling, Sitzungsprüfung bzw. Abmeldung verlängern die Sitzung nicht; Login setzt das Cookie selbst
IMAGE_TYPES = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp'}
# Videos, Audios und PDFs liegen im selben Ordner .images wie die Bilder (Multimedia-Archiv).
MEDIA_TYPES = {'.mp4':'video/mp4', '.m4v':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime', '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.ogg':'audio/ogg', '.oga':'audio/ogg', '.wav':'audio/wav', '.flac':'audio/flac', '.pdf':'application/pdf'}
ASSET_TYPES = {**IMAGE_TYPES, **MEDIA_TYPES}
# Anwendungshilfe: liegt bewusst nicht im öffentlich ausgelieferten UI-Build, sondern wird nur über /api/help* an angemeldete Nutzer geliefert.
HELP_DIR = Path(__file__).resolve().parent / 'help-content'
IMAGE_UPLOAD_LIMIT = 12 * 1024 * 1024
MEDIA_UPLOAD_LIMIT = 200 * 1024 * 1024
USER_REQUEST_LOCKS = {}
USER_REQUEST_LOCKS_GUARD = threading.Lock()

def indentation_columns(value):
    columns=0
    for character in value:
        if character=='\t': columns+=4-columns%4
        elif character==' ': columns+=1
    return columns

def normalize_ordered_list_numbers(content, editor_markers=False):
    """Store sequential Markdown markers, or reset them to 1. for the editor."""
    result=[]
    fence_char=None
    fence_size=0
    open_lists=[]  # [key, indentation columns, next number] per open ordered list
    for line in content.splitlines(keepends=True):
        body=line.rstrip('\r\n')
        ending=line[len(body):]
        fence=re.match(r'^[ \t]{0,3}(`{3,}|~{3,})',body)
        if fence:
            marker=fence.group(1)
            if fence_char is None:
                fence_char=marker[0]
                fence_size=len(marker)
            elif marker[0]==fence_char and len(marker)>=fence_size:
                fence_char=None
                fence_size=0
            result.append(line)
            open_lists=[]
            continue
        if fence_char is not None:
            result.append(line)
            continue
        match=re.match(r'^((?:[ \t]{0,3}>[ \t]*)*)([ \t]*)(\d+)([.)])([ \t]+)(.*)$',body)
        if not match:
            if body.strip():
                leading=indentation_columns(re.match(r'[ \t]*',body).group(0))
                open_lists=[entry for entry in open_lists if entry[1]<leading]
            result.append(line)
            continue
        quote_prefix,indent,number,delimiter,spacing,text=match.groups()
        indent_columns=indentation_columns(indent)
        key=(quote_prefix,delimiter)
        open_lists=[entry for entry in open_lists if entry[1]<indent_columns or (entry[1]==indent_columns and entry[0]==key)]
        entry=next((item for item in open_lists if item[1]==indent_columns and item[0]==key),None)
        if entry is None:
            entry=[key,indent_columns,1]
            open_lists.append(entry)
        value=1 if editor_markers else entry[2]
        result.append(f'{quote_prefix}{indent}{value}{delimiter}{spacing}{text}{ending}')
        entry[2]=value+1
    return ''.join(result)

def serialize_user_requests(handler):
    @wraps(handler)
    def serialized(self, *args, **kwargs):
        user = self.current_user()
        if not user:
            return handler(self, *args, **kwargs)
        method = handler.__name__.removeprefix('do_')
        path = urlparse(self.path).path
        coordinated = {
            'GET': {'/api/tree', '/api/reconcile', '/api/images', '/api/image-uses', '/api/search', '/api/note', '/api/note-version', '/api/image', '/api/trash'},
            'POST': {'/api/note', '/api/metadata', '/api/folder', '/api/move', '/api/copy', '/api/image', '/api/download', '/api/trash/restore'},
            'DELETE': {'/api/item', '/api/trash'},
        }
        if path not in coordinated.get(method, set()):
            return handler(self, *args, **kwargs)
        with USER_REQUEST_LOCKS_GUARD:
            lock = USER_REQUEST_LOCKS.setdefault(user, threading.RLock())
        with lock:
            return handler(self, *args, **kwargs)
    return serialized

USERS_FILE = Path(os.environ.get('ACHATES_USERS_FILE', './config/users.yml')).resolve()
USER_NAME = re.compile(r'[A-Za-z0-9_.-]{1,64}')
# editor: Hauptuser, dürfen bearbeiten und alle Archive lesen. reader: liest nur die freigegebenen Archive.
USER_GROUPS = ('editor', 'reader')

def user_entry(name, salt, digest, enabled, totp_secret, role):
    if not USER_NAME.fullmatch(name) or name in ('.','..'):
        raise ValueError(f'Ungültiger Benutzername: {name}')
    return {'salt': salt, 'digest': digest, 'totp': enabled, 'secret': totp_secret, 'role': role}

def users_from_file(path):
    data = yaml.safe_load(path.read_text(encoding='utf-8'))
    if not isinstance(data, dict): raise ValueError('die Gruppen editor und reader fehlen')
    users = {}
    seen = set()
    for role in USER_GROUPS:
        group = data.get(role) or {}
        if not isinstance(group, dict): raise ValueError(f'Gruppe {role} muss Benutzer als Schlüssel enthalten')
        for name, fields in group.items():
            name = str(name)
            if name in seen: raise ValueError(f'Benutzer {name} ist mehrfach eingetragen')
            seen.add(name)
            if not isinstance(fields, dict): raise ValueError(f'Benutzer {name} ist unvollständig')
            enabled = fields.get('totp', False)
            if not isinstance(enabled, bool): raise ValueError(f'totp von {name} muss true oder false sein')
            active = fields.get('active', True)
            if not isinstance(active, bool): raise ValueError(f'active von {name} muss true oder false sein')
            # deaktivierte Benutzer werden nicht geladen: kein Login, und vorhandene Sitzungen werden abgelehnt
            if active:
                users[name] = user_entry(name, str(fields.get('salt', '')), str(fields.get('digest', '')), enabled, str(fields.get('totp_secret') or ''), role)
    return users

def user_from_backdoor_env():
    """ACHATES_USER: Notzugang im alten Format name:salt:digest:totp:secret, immer als Hauptuser."""
    record = os.environ.get('ACHATES_USER', '').strip()
    if not record: return {}
    parts = record.split(':')
    if len(parts) != 5: raise ValueError('ACHATES_USER muss das Format name:salt:digest:totp:secret haben')
    name, salt, digest, enabled, totp_secret = parts
    return {name: user_entry(name, salt, digest, enabled.lower() == 'true', totp_secret, 'editor')}

def load_users():
    """users.yml ist die Konfiguration. ACHATES_USER greift nur, wenn users.yml fehlt, leer oder defekt ist."""
    try:
        if USERS_FILE.is_file():
            users = users_from_file(USERS_FILE)
            if users: return users
            print(f'{USERS_FILE} enthält keine Benutzer, ACHATES_USER wird verwendet', file=sys.stderr)
        else:
            print(f'{USERS_FILE} fehlt, ACHATES_USER wird verwendet', file=sys.stderr)
    except (OSError, ValueError, yaml.YAMLError) as exc:
        print(f'{USERS_FILE} ist defekt ({exc}), ACHATES_USER wird verwendet', file=sys.stderr)
    users = user_from_backdoor_env()
    if not users: raise RuntimeError('Keine Benutzer: users.yml fehlt oder ist defekt, und ACHATES_USER ist nicht gesetzt.')
    return users

USERS = load_users()
EDITORS = {name for name, user in USERS.items() if user['role'] == 'editor'}
READERS = {name for name, user in USERS.items() if user['role'] == 'reader'}
if len(SESSION_SECRET) < 32:
    raise RuntimeError('Set a random ACHATES_SESSION_SECRET (at least 32 characters).')

VAULT.mkdir(parents=True, exist_ok=True)
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

def db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('''CREATE TABLE IF NOT EXISTS note_index (
        username TEXT NOT NULL, path TEXT NOT NULL, title TEXT NOT NULL,
        body TEXT NOT NULL, modified REAL NOT NULL,
        PRIMARY KEY(username, path))''')
    conn.execute('''CREATE TABLE IF NOT EXISTS note_metadata (
        username TEXT NOT NULL, path TEXT NOT NULL, created REAL NOT NULL,
        modified REAL NOT NULL, status TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]', PRIMARY KEY(username,path))''')
    conn.execute('''CREATE TABLE IF NOT EXISTS user_settings (
        username TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
        PRIMARY KEY(username, key))''')
    conn.execute('''CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        username UNINDEXED, path UNINDEXED, title, body)''')
    conn.execute('''CREATE TABLE IF NOT EXISTS image_assets (
        username TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL,
        mime TEXT NOT NULL, size INTEGER NOT NULL, original_name TEXT NOT NULL,
        duplicate_of TEXT, needed INTEGER NOT NULL DEFAULT 0, manual_added INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL,
        PRIMARY KEY(username,path))''')
    image_asset_columns = {row['name'] for row in conn.execute('PRAGMA table_info(image_assets)').fetchall()}
    if 'manual_added' not in image_asset_columns:
        conn.execute('ALTER TABLE image_assets ADD COLUMN manual_added INTEGER NOT NULL DEFAULT 0')
    if 'file_mtime' not in image_asset_columns:
        # -1 never matches a real mtime, so existing rows are hashed once after the migration.
        conn.execute('ALTER TABLE image_assets ADD COLUMN file_mtime REAL NOT NULL DEFAULT -1')
    conn.execute('CREATE INDEX IF NOT EXISTS image_assets_hash ON image_assets(username,sha256)')
    conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS image_assets_canonical_hash ON image_assets(username,sha256) WHERE duplicate_of IS NULL')
    conn.execute('''CREATE TABLE IF NOT EXISTS image_sources (
        username TEXT NOT NULL, sha256 TEXT NOT NULL, source_name TEXT NOT NULL,
        asset_path TEXT NOT NULL, uploaded REAL NOT NULL,
        PRIMARY KEY(username,sha256,source_name))''')
    conn.execute('''CREATE TABLE IF NOT EXISTS image_uses (
        username TEXT NOT NULL, note_path TEXT NOT NULL, image_path TEXT NOT NULL,
        occurrences INTEGER NOT NULL, PRIMARY KEY(username,note_path,image_path))''')
    # The primary key starts with note_path, so lookups by image_path (the "needed" checks) need this index.
    conn.execute('CREATE INDEX IF NOT EXISTS image_uses_image ON image_uses(username,image_path)')
    # KI: Zugangsdaten je Anbieter (nie über /api/settings ausgeben), genau ein aktiver Anbieter je Benutzer.
    conn.execute('''CREATE TABLE IF NOT EXISTS ai_providers (
        username TEXT NOT NULL, provider TEXT NOT NULL, api_key TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(username,provider))''')
    ai_provider_columns = {row['name'] for row in conn.execute('PRAGMA table_info(ai_providers)').fetchall()}
    if 'models' not in ai_provider_columns:
        conn.execute("ALTER TABLE ai_providers ADD COLUMN models TEXT NOT NULL DEFAULT '[]'")
    if 'checked' not in ai_provider_columns:
        conn.execute('ALTER TABLE ai_providers ADD COLUMN checked REAL NOT NULL DEFAULT 0')
    # Zugriff der KI auf Dateien (Volltext-Auszüge) und Datenbank (Verzeichnis); gilt für alle Modelle. Ohne Zeile: beides an.
    conn.execute('''CREATE TABLE IF NOT EXISTS ai_settings (
        username TEXT PRIMARY KEY, files_access INTEGER NOT NULL DEFAULT 1, database_access INTEGER NOT NULL DEFAULT 1)''')
    # Schreiben und Löschen durch die KI; ohne Eintrag bleiben beide aus.
    ai_setting_columns = {row['name'] for row in conn.execute('PRAGMA table_info(ai_settings)').fetchall()}
    for column in ('write_access', 'delete_access'):
        if column not in ai_setting_columns:
            conn.execute(f'ALTER TABLE ai_settings ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0')
    ai_migrate_plaintext_keys(conn)
    # KI-Chat: bleibt gespeichert, bis der Verlauf ausdrücklich gelöscht wird.
    conn.execute('''CREATE TABLE IF NOT EXISTS ai_chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, role TEXT NOT NULL,
        content TEXT NOT NULL, provider TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
        created REAL NOT NULL)''')
    conn.execute('CREATE INDEX IF NOT EXISTS ai_chat_user ON ai_chat_messages(username,id)')
    # Stabile IDs für Notizen und Ordner: der Pfad ändert sich beim Verschieben, die ID nicht.
    conn.execute('''CREATE TABLE IF NOT EXISTS item_ids (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, path TEXT NOT NULL, kind TEXT NOT NULL,
        UNIQUE(username,path))''')
    # Änderungsprotokoll für Aufrufe, die nicht von der Oberfläche kommen (KI, Plugins).
    conn.execute('''CREATE TABLE IF NOT EXISTS api_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, caller TEXT NOT NULL,
        action TEXT NOT NULL, item_id TEXT, path TEXT NOT NULL, created REAL NOT NULL)''')
    return conn

TEMPLATES_DIR = 'Vorlagen'
TEMPLATE_PLACEHOLDER = re.compile(r'\{%([^\n]*?)%\}')
TEMPLATE_INNER = re.compile(r'\{([a-z][a-z-]*)(?:\s+([^{}\n]*))?\}')
TEMPLATE_DATE_TOKEN = re.compile(r'\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|dd|DD|D|HH|H|hh|h|mm|m|ss|s|A|a')
TEMPLATE_VALUE_NAMES = ('now', 'filedate', 'tags', 'title', 'status', 'summary')
TEMPLATE_DIRECTIVES = ('set-filename', 'set-title', 'set-status', 'set-icon', 'set-path-icons')
GERMAN_MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
GERMAN_WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
WORKFLOW_STATUSES = ('Entwurf', 'Überarbeitung', 'Freigegeben', 'Veraltet')

def format_template_date(fmt, when):
    weekday = GERMAN_WEEKDAYS[when.weekday()]
    hour12 = when.hour % 12 or 12
    tokens = {
        'YYYY': f'{when.year:04d}', 'YY': f'{when.year % 100:02d}',
        'MMMM': GERMAN_MONTHS[when.month - 1], 'MMM': GERMAN_MONTHS[when.month - 1][:3],
        'MM': f'{when.month:02d}', 'M': str(when.month),
        'dddd': weekday, 'ddd': weekday[:3], 'dd': weekday[:2],
        'DD': f'{when.day:02d}', 'D': str(when.day),
        'HH': f'{when.hour:02d}', 'H': str(when.hour),
        'hh': f'{hour12:02d}', 'h': str(hour12),
        'mm': f'{when.minute:02d}', 'm': str(when.minute),
        'ss': f'{when.second:02d}', 's': str(when.second),
        'A': 'AM' if when.hour < 12 else 'PM', 'a': 'am' if when.hour < 12 else 'pm',
    }
    return TEMPLATE_DATE_TOKEN.sub(lambda match: match.group(0)[1:-1] if match.group(0).startswith('[') else tokens[match.group(0)], fmt)

class MessageError(ValueError):
    # Fehler mit übersetzbarer Meldung: message enthält {name}-Platzhalter, params liefern die Werte
    def __init__(self, message, **params):
        self.message = message
        self.params = params
        text = message
        for key, value in params.items(): text = text.replace('{' + key + '}', str(value))
        super().__init__(text)

def error_body(exc):
    if isinstance(exc, MessageError): return {'error': exc.message, 'errorParams': exc.params}
    return {'error': str(exc)}

def template_quoted(line, name, arg):
    if len(arg) < 2 or not (arg.startswith('"') and arg.endswith('"')):
        raise MessageError('Zeile {line}: {% {name} %} erwartet einen Text in Anführungszeichen', line=line, name=name)
    return arg[1:-1]

def template_text(arg):
    arg = arg.strip()
    return arg[1:-1] if len(arg) >= 2 and arg[0] == '"' and arg[-1] == '"' else arg

def parse_template_placeholder(line, body):
    match = re.fullmatch(r'\s*([a-z][a-z-]*)(?:\s+(.*?))?\s*', body)
    if not match: raise MessageError('Zeile {line}: Ungültiger Platzhalter: {%{body}%}', line=line, body=body)
    return match.group(1), (match.group(2) or '').strip()

def parse_template_cursor(line, arg):
    if not arg: return None
    match = re.fullmatch(r'(\d+)\s*,\s*(\d+)', arg)
    if not match: raise MessageError('Zeile {line}: {% set-cursor %} erwartet „x, y“ oder keine Angabe', line=line)
    return max(1, int(match.group(2))), max(1, int(match.group(1)))

def template_value(line, name, arg, values):
    if name in ('now', 'filedate'):
        return format_template_date(template_quoted(line, name, arg) if arg else 'YYYY-MM-DD', values[name])
    if name == 'title':
        if values['title'] is None: raise MessageError('Zeile {line}: {% title %} kann nicht innerhalb eines set-Platzhalters verwendet werden', line=line)
        return values['title']
    if name == 'tags': return ', '.join(values['tags'])
    if name == 'status': return values['status']
    if name == 'summary': return values['summary']
    raise MessageError('Zeile {line}: Unbekannter Platzhalter: {% {name} %}', line=line, name=name)

def expand_template_inner(line, text, values):
    def replace(match):
        name, arg = match.group(1), (match.group(2) or '').strip()
        if name.startswith('set-'): raise MessageError('Zeile {line}: set-Platzhalter dürfen keine set-Platzhalter enthalten', line=line)
        if name not in TEMPLATE_VALUE_NAMES: return match.group(0)
        return template_value(line, name, arg, values)
    return TEMPLATE_INNER.sub(replace, text)

def template_filename(line, value):
    # "/" trennt Ordner: "2027/11/Sitzung 02" ergibt 2027/11/Sitzung 02.md
    parts = [part.strip() for part in value.strip().replace('\\', '/').split('/')]
    if any(not part or part in ('.', '..') for part in parts): raise MessageError('Zeile {line}: Ungültiger Dateiname in set-filename', line=line)
    name = '/'.join(parts)
    return name if name.lower().endswith('.md') else f'{name}.md'

def template_icons(directives):
    # set-path-icons "a/b/c": c ist das Icon der Datei, b das des Ordners der Datei, a das des Ordners darüber.
    # Leere Namen ändern nichts. Ordner-Icons stehen danach nach Ebenen geordnet: [Ordner der Datei, darüber, …]
    file_icon = ''
    if 'set-icon' in directives:
        arg, line = directives['set-icon']
        file_icon = template_quoted(line, 'set-icon', arg).strip()
    folder_icons = []
    if 'set-path-icons' in directives:
        arg, line = directives['set-path-icons']
        names = [part.strip() for part in template_quoted(line, 'set-path-icons', arg).split('/')]
        names.reverse()
        file_icon = names[0] or file_icon
        folder_icons = names[1:]
    return {'file': file_icon, 'folders': folder_icons}

def render_note_template(text, values, file_name):
    """Ersetzt die Platzhalter einer Vorlage. Liefert Inhalt, Metadaten, Cursorposition (Zeile, Spalte), Symbole und die Zeilen der Direktiven."""
    segments = []
    position = 0
    for match in TEMPLATE_PLACEHOLDER.finditer(text):
        segments.append(('text', text[position:match.start()]))
        line = text.count('\n', 0, match.start()) + 1
        segments.append(('placeholder', *parse_template_placeholder(line, match.group(1)), line))
        position = match.end()
    segments.append(('text', text[position:]))
    # Ein „{%“ außerhalb eines vollständigen Bausteins ist ein nicht geschlossener Baustein, z. B. „{% smile"
    # Vollständige Bausteine werden durch Nullbytes gleicher Länge ersetzt, damit die Positionen im Text stimmen
    unclosed = TEMPLATE_PLACEHOLDER.sub(lambda match: '\0' * len(match.group(0)), text).find('{%')
    if unclosed >= 0:
        line_end = text.find('\n', unclosed)
        snippet = text[unclosed:line_end if line_end >= 0 else len(text)].strip()
        if len(snippet) > 60: snippet = snippet[:59] + '…'
        raise MessageError('Zeile {line}: Baustein nicht geschlossen: „%}“ fehlt bei „{snippet}“', line=text.count('\n', 0, unclosed) + 1, snippet=snippet)
    directives = {segment[1]: (segment[2], segment[3]) for segment in segments if segment[0] == 'placeholder' and segment[1] in TEMPLATE_DIRECTIVES}
    set_values = {**values, 'title': None}
    filename = None
    if 'set-filename' in directives:
        arg, line = directives['set-filename']
        filename = template_filename(line, expand_template_inner(line, template_quoted(line, 'set-filename', arg), set_values))
    title = None
    if 'set-title' in directives:
        arg, line = directives['set-title']
        title = expand_template_inner(line, template_quoted(line, 'set-title', arg), set_values).strip() or None
    status = values['status']
    if 'set-status' in directives:
        arg, line = directives['set-status']
        status = expand_template_inner(line, template_text(arg), set_values).strip()
        if status not in WORKFLOW_STATUSES: status = ''
    icons = template_icons(directives)
    body_values = {**values, 'title': title or Path(filename or file_name).stem, 'status': status}
    content = ''
    cursor = None
    for number, line in enumerate(text.splitlines(keepends=True), 1):
        # Eine Zeile mit Bausteinen, die nach dem Ersetzen nur noch aus Leerraum besteht, entfällt komplett
        rendered = ''
        has_block = False
        pending = None
        position = 0
        for match in TEMPLATE_PLACEHOLDER.finditer(line):
            rendered += line[position:match.start()]
            position = match.end()
            has_block = True
            name, arg = parse_template_placeholder(number, match.group(1))
            if name in TEMPLATE_DIRECTIVES: continue
            if name == 'set-cursor':
                if cursor is None and pending is None:
                    explicit = parse_template_cursor(number, arg)
                    pending = explicit if explicit else len(rendered)
                continue
            if name.startswith('set-'): raise MessageError('Zeile {line}: Unbekannter Platzhalter: {% {name} %}', line=number, name=name)
            rendered += template_value(number, name, arg, body_values)
        rendered += line[position:]
        dropped = has_block and not rendered.strip()
        if pending is not None and cursor is None:
            if isinstance(pending, tuple): cursor = pending
            else: cursor = len(content) if dropped else len(content) + pending
        if not dropped: content += rendered
    if isinstance(cursor, int):
        cursor = (content.count('\n', 0, cursor) + 1, cursor - (content.rfind('\n', 0, cursor) + 1) + 1)
    lines = {name: line for name, (_, line) in directives.items()}
    return content, {'title': title or '', 'status': status, 'filename': filename, 'cursor': cursor, 'icons': icons, 'lines': lines}

def unused_note_path(path):
    """Hängt bei vorhandenem Namen „-n“ vor der Endung an (Name-2.md, Name-3.md, …), bis ein Name frei ist."""
    if not path.exists(): return path
    number = 2
    while True:
        candidate = path.with_name(f'{path.stem}-{number}{path.suffix}')
        if not candidate.exists(): return candidate
        number += 1

def apply_note_template(username, root, source, destination, zone=None):
    """Füllt eine aus einer Vorlage kopierte Notiz mit den ersetzten Platzhaltern und übernimmt Metadaten."""
    conn = db()
    try:
        source_meta = ensure_note_metadata(conn, username, source.relative_to(root).as_posix(), source)
        stat = destination.stat()
        values = {
            'now': datetime.now(zone),
            'filedate': datetime.fromtimestamp(getattr(stat, 'st_birthtime', stat.st_ctime), zone),
            'tags': json.loads(source_meta['tags'] or '[]'),
            'status': source_meta['status'],
            'summary': source_meta['description'],
        }
        content, result = render_note_template(destination.read_text(encoding='utf-8'), values, destination.name)
        # Ordner-Icons gelten nur für die Ordner, die set-filename anlegt, von innen nach außen; bestehende Ordner darüber bleiben unberührt
        planned = destination.parent.relative_to(root) / (result['filename'] or destination.name)
        folder_depth = result['filename'].count('/') if result['filename'] else 0
        folder_paths = [folder.as_posix() for folder in planned.parents if folder.as_posix() != '.'][:folder_depth]
        warnings = []
        if any(result['icons']['folders'][len(folder_paths):]):
            warnings.append({'error': 'Zeile {line}: {% set-path-icons %} nennt mehr Ordner als {% set-filename %} anlegt; überzählige Icons wurden nicht gesetzt', 'errorParams': {'line': result['lines']['set-path-icons']}})
        destination.write_text(content, encoding='utf-8')
        final = destination
        if result['filename'] and result['filename'] != destination.name:
            target = destination.parent / result['filename']
            if not target.resolve().is_relative_to(root.resolve()): raise MessageError('Zeile {line}: Ungültiger Dateiname in set-filename', line=result['lines']['set-filename'])
            target.parent.mkdir(parents=True, exist_ok=True)
            final = unused_note_path(target)
            destination.rename(final)
        rel = final.relative_to(root).as_posix()
        ensure_note_metadata(conn, username, rel, final)
        conn.execute('UPDATE note_metadata SET title=?,description=?,status=?,tags=?,modified=? WHERE username=? AND path=?',
            (result['title'] or source_meta['title'], values['summary'] or '', result['status'], json.dumps(values['tags'], ensure_ascii=False), time.time(), username, rel))
        row = conn.execute('SELECT * FROM note_metadata WHERE username=? AND path=?', (username, rel)).fetchone()
        conn.commit()
        cursor = result['cursor']
        icons = [{'path': rel, 'icon': result['icons']['file'], 'itemType': 'note'}] if result['icons']['file'] else []
        icons += [{'path': folder, 'icon': name, 'itemType': 'folder'} for name, folder in zip(result['icons']['folders'], folder_paths) if name]
        return {'path': rel, 'cursor': {'line': cursor[0], 'column': cursor[1]} if cursor else None,
            'filenameSet': bool(result['filename']), 'metadata': note_metadata_payload(row), 'icons': icons, 'warnings': warnings}
    finally:
        conn.close()

def safe_user_dir(username):
    return VAULT / username

def safe_note_path(username, relative):
    clean = Path(unquote(relative))
    if clean.is_absolute() or any(part in ('..', '') for part in clean.parts) or clean.suffix.lower() != '.md':
        raise ValueError('Ungültiger Notizpfad')
    target = (safe_user_dir(username) / clean).resolve()
    if not target.is_relative_to(safe_user_dir(username).resolve()):
        raise ValueError('Ungültiger Notizpfad')
    return target

# ---------- Archive über alle Hauptuser hinweg ----------
# Jeder Hauptuser hat seinen Vault; Archive sind die Ordner auf oberster Ebene. Archivnamen sind über alle Vaults eindeutig,
# dadurch gehört jeder Archivpfad eindeutig zu einem Besitzer. Leser greifen über die Freigaben (archiveReaders) zu.
RESERVED_ARCHIVE_NAMES = ('edit', 'help')  # Routen der Oberfläche: „/edit“ öffnet den Bearbeitungsmodus, „/help“ die Anwendungshilfe (Name wird in check_archive_name geprüft)
ARCHIVE_SETTING_KEYS = ('folderTitles', 'folderDescriptions', 'fileIconChoices', 'archiveImages', 'archiveDocuments', 'archiveCopyrights')  # Schlüssel: Archiv oder Pfad darin

def archive_of(rel):
    return str(rel).split('/', 1)[0]

def archive_owners():
    """Archivname → Hauptuser, dem der Ordner im Vault gehört."""
    owners = {}
    for editor in sorted(EDITORS):
        root = safe_user_dir(editor)
        if not root.is_dir(): continue
        for child in root.iterdir():
            if child.is_dir() and not child.is_symlink() and not child.name.startswith('.') and child.name != TEMPLATES_DIR:
                owners.setdefault(child.name, editor)
    return owners

def settings_of(username):
    conn = db()
    try:
        rows = conn.execute('SELECT key,value FROM user_settings WHERE username=?', (username,)).fetchall()
    finally: conn.close()
    return {row['key']: json.loads(row['value']) for row in rows}

def readable_archives(login):
    """Archivname → Hauptuser für alle Archive, die der Benutzer lesen darf. Hauptuser lesen alle Archive."""
    owners = archive_owners()
    if login in EDITORS: return owners
    if login not in READERS: return {}
    grants = {owner: settings_of(owner).get('archiveReaders') for owner in set(owners.values())}
    return {archive: owner for archive, owner in owners.items()
            if isinstance(grants[owner], dict) and isinstance(grants[owner].get(archive), list) and login in grants[owner][archive]}

def owner_for_path(login, rel):
    """Hauptuser des Pfads, wenn der Benutzer das Archiv lesen darf; sonst None."""
    return readable_archives(login).get(archive_of(rel))

def require_own_archive(login, rel):
    owner = archive_owners().get(archive_of(rel))
    if owner and owner != login: raise ValueError('Dieses Archiv gehört einem anderen Hauptuser')

def check_archive_name(name, original=''):
    """Archivname auf Installationsebene: nicht „edit“, nicht „Vorlagen“, eindeutig über alle Vaults."""
    value = str(name).strip()
    if not value or '/' in value or '\\' in value or value.startswith('.'): raise ValueError('Ungültiger Archivname')
    lower = value.casefold()
    if lower == 'edit': raise ValueError('Der Name „edit“ ist für den Bearbeitungsmodus reserviert')
    if lower == 'help': raise ValueError('Der Name „help“ ist für die Anwendungshilfe reserviert')
    if lower == TEMPLATES_DIR.casefold(): raise ValueError('„Vorlagen“ ist für den Systemordner reserviert')
    for existing in archive_owners():
        if existing != original and existing.casefold() == lower:
            raise ValueError('Ein Archiv mit diesem Namen gibt es bereits')
    return value

def clean_archive_readers(value):
    if not isinstance(value, dict): return {}
    return {str(archive): [reader for reader in names if reader in READERS] for archive, names in value.items() if isinstance(names, list)}

def readable_tree(login):
    """Dateibaum der lesbaren Archive, zusammengesetzt aus den Vaults der Besitzer."""
    readable = readable_archives(login)
    items = []
    for owner in dict.fromkeys(readable.values()):
        allowed = {archive for archive, who in readable.items() if who == owner}
        items.extend(item for item in scan_vault(owner) if item['type'] == 'folder' and item['name'] in allowed)
    return sorted(items, key=lambda item: item['name'].casefold())

def archive_settings_overlay(login, settings):
    """Titel, Symbole, Bild und Datei eines Archivs kommen vom Besitzer; Leser sehen nur ihre Archive und keine Freigaben."""
    readable = readable_archives(login)
    result = {key: value for key, value in settings.items() if key not in ARCHIVE_SETTING_KEYS and key != 'archiveReaders'}
    merged = {key: {} for key in ARCHIVE_SETTING_KEYS}
    for owner in dict.fromkeys(readable.values()):
        owner_settings = settings if owner == login else settings_of(owner)
        for key in ARCHIVE_SETTING_KEYS:
            values = owner_settings.get(key)
            if not isinstance(values, dict): continue
            for item_key, value in values.items():
                if readable.get(archive_of(item_key)) == owner: merged[key][item_key] = value
    result.update(merged)
    if login in EDITORS: result['archiveReaders'] = settings.get('archiveReaders', {})
    return result

def index_note(conn, username, rel, body, modified=None):
    title = next((line.lstrip('# ').strip() for line in body.splitlines() if line.strip()), Path(rel).stem)
    title = title[:240]
    modified = modified or time.time()
    conn.execute('INSERT INTO note_index(username,path,title,body,modified) VALUES(?,?,?,?,?) ON CONFLICT(username,path) DO UPDATE SET title=excluded.title, body=excluded.body, modified=excluded.modified', (username, rel, title, body, modified))
    conn.execute('DELETE FROM notes_fts WHERE username=? AND path=?', (username, rel))
    conn.execute('INSERT INTO notes_fts(username,path,title,body) VALUES(?,?,?,?)', (username, rel, title, body))

def ensure_note_metadata(conn, username, rel, file):
    stat = file.stat()
    created = getattr(stat, 'st_birthtime', stat.st_ctime)
    modified = stat.st_mtime
    conn.execute('''INSERT INTO note_metadata(username,path,created,modified)
        VALUES(?,?,?,?) ON CONFLICT(username,path) DO UPDATE SET
        modified=MAX(note_metadata.modified,excluded.modified)''', (username, rel, created, modified))
    return conn.execute('SELECT * FROM note_metadata WHERE username=? AND path=?', (username, rel)).fetchone()

def scan_vault(username):
    root = safe_user_dir(username)
    root.mkdir(parents=True, exist_ok=True)
    (root / TEMPLATES_DIR).mkdir(exist_ok=True)
    conn = db()
    def build(path):
        items = []
        top_level = path == root
        try: children = sorted(path.iterdir(), key=lambda p: (not (top_level and p.name == TEMPLATES_DIR), p.is_file(), p.name.casefold()))
        except OSError: return items
        for child in children:
            if child.name.startswith('.'):
                continue
            if top_level and not child.is_dir():
                continue
            if child.is_dir():
                stat = child.stat()
                items.append({'type':'folder','name':child.name,'path':child.relative_to(root).as_posix(),
                    'created':getattr(stat, 'st_birthtime', stat.st_ctime),'modified':stat.st_mtime,'children':build(child)})
            elif child.is_file() and child.suffix.lower()=='.md':
                rel = child.relative_to(root).as_posix()
                meta = ensure_note_metadata(conn, username, rel, child)
                indexed = conn.execute('SELECT substr(body,1,1500) AS head FROM note_index WHERE username=? AND path=?', (username, rel)).fetchone()
                items.append({'type':'note','name':meta['title'].strip() or child.stem,'path':rel,
                    'created':meta['created'],'modified':meta['modified'],'status':meta['status'],
                    'description':meta['description'],'title':meta['title'],'head':indexed['head'] if indexed else '',
                    'tags':json.loads(meta['tags'] or '[]')})
        return items
    try:
        result = build(root)
        conn.commit()
        return result
    finally:
        conn.close()

def content_query_to_fts(query):
    if len(query) > 1200:
        raise ValueError('Die Inhaltssuche ist zu lang')
    tokens=[]
    for match in re.finditer(r'"((?:\\.|[^"\\])*)"|([()])|([^\s()]+)', query):
        quoted, group, bare = match.groups()
        if quoted is not None:
            value=re.sub(r'\\(.)',r'\1',quoted).strip()
            prefix=value.endswith('*')
            value=value[:-1].rstrip() if prefix else value
            if not value: raise ValueError('Leerer Suchbegriff')
            tokens.append(('ATOM','"'+value.replace('"','""')+'"'+('*' if prefix else '')))
        elif group:
            tokens.append((group,group))
        else:
            word=bare
            operator=word.casefold()
            if operator in ('und','and'): tokens.append(('AND','AND'))
            elif operator in ('oder','or'): tokens.append(('OR','OR'))
            elif operator in ('nicht','not'): tokens.append(('NOT','NOT'))
            else:
                prefix=word.endswith('*')
                value=word[:-1] if prefix else word
                value=value.strip()
                if value: tokens.append(('ATOM','"'+value.replace('"','""')+'"'+('*' if prefix else '')))
    if not tokens: return ''
    pos=0
    def primary():
        nonlocal pos
        if pos>=len(tokens): raise ValueError('Inhaltssuche unvollständig')
        kind,value=tokens[pos]
        if kind=='ATOM': pos+=1; return ('atom',value)
        if kind=='(':
            pos+=1; result=parse_or()
            if pos>=len(tokens) or tokens[pos][0]!=')': raise ValueError('Schließende Klammer in der Inhaltssuche fehlt')
            pos+=1; return result
        raise ValueError('Suchbegriff oder öffnende Klammer erwartet')
    def unary():
        nonlocal pos
        if pos<len(tokens) and tokens[pos][0]=='NOT':
            pos+=1; return ('not',unary())
        return primary()
    def starts_primary():
        return pos<len(tokens) and tokens[pos][0] in ('ATOM','(','NOT')
    def parse_and():
        nonlocal pos
        left=unary()
        while pos<len(tokens):
            if tokens[pos][0]=='AND': pos+=1; right=unary(); left=('and',left,right)
            elif starts_primary(): left=('and',left,unary())
            else: break
        return left
    def parse_or():
        nonlocal pos
        left=parse_and()
        while pos<len(tokens) and tokens[pos][0]=='OR':
            pos+=1; left=('or',left,parse_and())
        return left
    tree=parse_or()
    if pos!=len(tokens): raise ValueError('Unerwarteter Operator oder Klammer in der Inhaltssuche')
    def emit(node):
        kind=node[0]
        if kind=='atom': return node[1]
        if kind=='and':
            left,right=node[1],node[2]
            if right[0]=='not': return '('+emit(left)+') NOT ('+emit(right[1])+')'
            if left[0]=='not': return '('+emit(right)+') NOT ('+emit(left[1])+')'
            return '('+emit(left)+') AND ('+emit(right)+')'
        if kind=='or':
            if contains_not(node): raise ValueError('„Nicht“ muss mit „und“ verbunden sein')
            return '('+emit(node[1])+') OR ('+emit(node[2])+')'
        raise ValueError('„Nicht“ muss mit einem Suchbegriff über „und“ verbunden sein')
    def contains_not(node):
        return node[0]=='not' or any(contains_not(child) for child in node[1:] if isinstance(child,tuple))
    return emit(tree)

def note_metadata_payload(row):
    return {'created':row['created'],'modified':row['modified'],'status':row['status'],
        'description':row['description'],'title':row['title'],'tags':json.loads(row['tags'] or '[]')}

def index_vault(username):
    """Refresh the per-user full-text index from the current vault contents."""
    root = safe_user_dir(username)
    root.mkdir(parents=True, exist_ok=True)
    conn = db()
    found = set()
    try:
        conn.execute('BEGIN IMMEDIATE')
        for file in sorted((candidate for candidate in root.rglob('*') if candidate.suffix.lower()=='.md' and len(candidate.relative_to(root).parts)>1 and TRASH_DIR not in candidate.relative_to(root).parts), key=lambda p: str(p).casefold()):
            if not file.is_file() or file.is_symlink():
                continue
            rel = file.relative_to(root).as_posix()
            found.add(rel)
            body = file.read_text(encoding='utf-8')
            current = conn.execute('SELECT body,modified FROM note_index WHERE username=? AND path=?', (username, rel)).fetchone()
            modified = file.stat().st_mtime
            if not current or current['body'] != body or current['modified'] != modified:
                index_note(conn, username, rel, body, modified)
                replace_note_image_uses(conn, username, rel, body)
        conn.execute('DELETE FROM note_index WHERE username=? AND path NOT IN (%s)' % (','.join('?' for _ in found) or "''"), [username, *found])
        conn.execute('DELETE FROM notes_fts WHERE username=? AND path NOT IN (%s)' % (','.join('?' for _ in found) or "''"), [username, *found])
        conn.execute('DELETE FROM note_metadata WHERE username=? AND path NOT IN (%s)' % (','.join('?' for _ in found) or "''"), [username, *found])
        conn.execute('DELETE FROM image_uses WHERE username=? AND note_path NOT IN (%s)' % (','.join('?' for _ in found) or "''"), [username, *found])
        conn.execute('UPDATE image_assets SET needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=image_assets.username AND u.image_path=image_assets.path) THEN 1 ELSE 0 END WHERE username=?', (username,))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def image_paths_in_note(note_path, content):
    found = {}
    for match in re.finditer(r'!\[[^\]]*\]\(([^)\n]+)\)', content):
        raw = match.group(1).strip()
        if raw.startswith('<') and '>' in raw:
            raw = raw[1:raw.index('>')]
        elif ' ' in raw:
            raw = raw.split(None, 1)[0]
        raw = re.sub(r'\|(?:left|center|right)$', '', raw, flags=re.I)
        if not raw or re.match(r'^(https?:|data:|javascript:)', raw, re.I):
            continue
        raw = unquote(raw)
        if raw.startswith('/api/image?path='):
            raw = parse_qs(urlparse(raw).query).get('path', [''])[0]
        if raw.startswith('/'):
            raw = raw.lstrip('/')
            candidate = posixpath.normpath(raw)
        else:
            candidate = posixpath.normpath(posixpath.join(posixpath.dirname(note_path), raw))
        if candidate.startswith('.images/') and '..' not in Path(candidate).parts:
            found[candidate] = found.get(candidate, 0) + 1
    return found

def note_image_files(root, note_path, note_target):
    """Return referenced archive images that are safe to include beside a note."""
    try:
        content = note_target.read_text(encoding='utf-8')
    except (OSError, UnicodeError):
        return []
    image_dir = root / '.images'
    if image_dir.is_symlink() or not image_dir.is_dir():
        return []
    image_root = image_dir.resolve()
    files = []
    for image_path in image_paths_in_note(note_path, content):
        relative = Path(image_path)
        if relative.is_absolute() or len(relative.parts) != 2 or relative.parts[0] != '.images':
            continue
        candidate = image_dir / relative.parts[1]
        if candidate.is_symlink():
            continue
        target = candidate.resolve()
        if target.is_relative_to(image_root) and target.is_file() and target.suffix.lower() in ASSET_TYPES:
            files.append((image_path, target))
    return files

def rewrite_note_image_links(note_path, content, archived_images):
    """Point a note's packaged image links at the visible images/ directory."""
    def replace(match):
        destination = match.group(2).strip()
        if destination.startswith('<') and '>' in destination:
            close = destination.index('>')
            image_ref, suffix = destination[1:close], destination[close + 1:]
        else:
            parts = destination.split(None, 1)
            image_ref = parts[0] if parts else ''
            suffix = (' ' + parts[1]) if len(parts) > 1 else ''
            alignment = re.search(r'\|(?:left|center|right)$', image_ref, re.I)
            if alignment:
                suffix = alignment.group(0) + suffix
                image_ref = image_ref[:alignment.start()]
        resolved = image_paths_in_note(note_path, match.group(0))
        image_path = next((path for path in resolved if path in archived_images), None)
        if not image_path:
            return match.group(0)
        packaged_path = posixpath.relpath(archived_images[image_path], posixpath.dirname(note_path) or '.')
        return f'{match.group(1)}{packaged_path}{suffix}{match.group(3)}'
    return re.sub(r'(!\[[^\]]*\]\()([^\)\n]+)(\))', replace, content)

MARKDOWN_LINK_DESTINATION = re.compile(r'(\]\()(<[^>\n]+>|[^\n]*?)((?:\s+"[^"\n]*")?\))')
# Satzzeichen, die ein Backslash maskiert (wie escapedPositions in ui/src/markdownBlocks.ts).
ESCAPABLE = re.compile(r'[!-/:-@\[-`{-~]')

def literal_positions(text):
    """Positions the editor shows literally: escaped characters with their backslash, and code spans with their backticks. A link starting there is no link."""
    literal = set()
    i = 0
    while i < len(text):
        if text[i] == '`':
            end = text.find('`', i + 1)
            if end > i + 1:
                literal.update(range(i, end + 1))
                i = end + 1
                continue
        if text[i] == '\\' and i + 1 < len(text) and ESCAPABLE.fullmatch(text[i + 1]):
            literal.update((i, i + 1))
            i += 2
            continue
        i += 1
    return literal

def is_literal_markdown_link(text, literal, close):
    """True when the ']' at close, or the '[' opening its label, is escaped or inside code."""
    opener = text.rfind('[', 0, close)
    if opener >= 0 and (']' in text[opener + 1:close] or '\n' in text[opener:close]): opener = -1
    return close in literal or (opener >= 0 and opener in literal)

def rewrite_links_after_move(root, old_prefix, new_prefix):
    """Repoint relative Markdown links in the vault after old_prefix was moved to new_prefix."""
    def moved_to(path):
        if path == old_prefix or path.startswith(old_prefix + '/'): return new_prefix + path[len(old_prefix):]
        return path
    def moved_from(path):
        if path == new_prefix or path.startswith(new_prefix + '/'): return old_prefix + path[len(new_prefix):]
        return path
    updated = []
    for file in sorted(root.rglob('*.md')):
        if file.is_symlink() or not file.is_file(): continue
        rel = file.relative_to(root).as_posix()
        old_rel = moved_from(rel)
        try: content = file.read_text(encoding='utf-8')
        except UnicodeDecodeError: continue
        def replace(match):
            if is_literal_markdown_link(content, literal, match.start(1)): return match.group(0)
            destination = match.group(2)
            wrapped = destination.startswith('<') and destination.endswith('>')
            raw = destination[1:-1] if wrapped else destination
            if not raw or re.match(r'^([a-z][a-z0-9+.-]*:|#|\?)', raw, re.I) or '?' in raw or '#' in raw: return match.group(0)
            href = unquote(raw)
            if href.startswith('/'):
                current = posixpath.normpath(href.lstrip('/'))
                desired = moved_to(current)
                if current == desired: return match.group(0)
                new_href = '/' + desired
            else:
                old_target = posixpath.normpath(posixpath.join(posixpath.dirname(old_rel), href))
                desired = moved_to(old_target)
                current = posixpath.normpath(posixpath.join(posixpath.dirname(rel), href))
                if current == desired: return match.group(0)
                new_href = posixpath.relpath(desired, posixpath.dirname(rel) or '.')
            if '%' in raw: new_href = quote(new_href, safe='/')
            return match.group(1) + (f'<{new_href}>' if wrapped else new_href) + match.group(3)
        literal = literal_positions(content)
        new_content = MARKDOWN_LINK_DESTINATION.sub(replace, content)
        if new_content != content:
            file.write_text(new_content, encoding='utf-8')
            updated.append(rel)
    return updated

def rewrite_wiki_links_after_move(root, old_prefix, new_prefix):
    """Repoint [[wiki links]] after a note or folder moved. A renamed note's name link follows only when no other note still has the old name."""
    def base(path): return path[:-3] if path.lower().endswith('.md') else path
    old_base, new_base = base(old_prefix), base(new_prefix)
    notes = [file.relative_to(root).as_posix() for file in root.rglob('*.md') if file.is_file() and not file.is_symlink() and TRASH_DIR not in file.relative_to(root).parts]
    stem = lambda path: posixpath.basename(base(path)).casefold()
    old_stem, new_stem = stem(old_prefix), posixpath.basename(new_base)
    name_target = None
    if old_prefix.lower().endswith('.md') and old_stem != new_stem.casefold():
        if not any(stem(path) == old_stem for path in notes):
            others = [path for path in notes if path != new_prefix]
            name_target = new_stem if not any(stem(path) == new_stem.casefold() for path in others) else new_base
    updated = []
    for file in sorted(root.rglob('*.md')):
        if file.is_symlink() or not file.is_file() or TRASH_DIR in file.relative_to(root).parts: continue
        rel = file.relative_to(root).as_posix()
        try: content = file.read_text(encoding='utf-8')
        except UnicodeDecodeError: continue
        def replace(match):
            if match.start() in literal: return match.group(0)
            target = match.group(2).strip()
            target_base = target[:-3] if target.lower().endswith('.md') else target
            suffix = '.md' if target.lower().endswith('.md') else ''
            folded = target_base.casefold()
            if folded == old_base.casefold() or folded.startswith(old_base.casefold() + '/'):
                return match.group(1) + new_base + target_base[len(old_base):] + suffix + match.group(3)
            if name_target and folded == old_stem and '/' not in target_base:
                return match.group(1) + name_target + match.group(3)
            return match.group(0)
        literal = literal_positions(content)
        new_content = WIKI_LINK_TARGET.sub(replace, content)
        if new_content != content:
            file.write_text(new_content, encoding='utf-8')
            updated.append(rel)
    return updated

def replace_note_image_uses(conn, username, note_path, content):
    conn.execute('DELETE FROM image_uses WHERE username=? AND note_path=?', (username, note_path))
    conn.executemany('INSERT INTO image_uses(username,note_path,image_path,occurrences) VALUES(?,?,?,?)',
                     [(username, note_path, path, count) for path, count in image_paths_in_note(note_path, content).items()])
    conn.execute('UPDATE image_assets SET needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=image_assets.username AND u.image_path=image_assets.path) THEN 1 ELSE 0 END WHERE username=?', (username,))

def sync_all_image_uses(username):
    root = safe_user_dir(username)
    root.mkdir(parents=True, exist_ok=True)
    conn = db()
    note_paths = set()
    for file in root.rglob('*.md'):
        if not file.is_file():
            continue
        rel = file.relative_to(root).as_posix()
        note_paths.add(rel)
        replace_note_image_uses(conn, username, rel, file.read_text(encoding='utf-8'))
    if note_paths:
        conn.execute('DELETE FROM image_uses WHERE username=? AND note_path NOT IN (%s)' % ','.join('?' for _ in note_paths), [username, *note_paths])
    else:
        conn.execute('DELETE FROM image_uses WHERE username=?', (username,))
    conn.execute('UPDATE image_assets SET needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=image_assets.username AND u.image_path=image_assets.path) THEN 1 ELSE 0 END WHERE username=?', (username,))
    conn.commit()
    conn.close()

def index_user_images(username):
    root = safe_user_dir(username).resolve()
    image_dir = root / '.images'
    if image_dir.is_symlink():
        return
    conn = db()
    conn.execute('BEGIN IMMEDIATE')
    found = set()
    try:
        if image_dir.is_dir():
            for file in sorted(image_dir.iterdir(), key=lambda item: item.name.casefold()):
                if file.is_symlink() or not file.is_file() or file.suffix.lower() not in ASSET_TYPES:
                    continue
                file_stat = file.stat()
                rel = file.relative_to(root).as_posix()
                found.add(rel)
                existing = conn.execute('SELECT path,size,file_mtime FROM image_assets WHERE username=? AND path=?', (username, rel)).fetchone()
                # Unchanged file (same size and mtime as last indexed): skip reading and hashing it.
                if existing and existing['size'] == file_stat.st_size and existing['file_mtime'] == file_stat.st_mtime:
                    continue
                raw = file.read_bytes()
                digest = hashlib.sha256(raw).hexdigest()
                mime = ASSET_TYPES[file.suffix.lower()]
                if existing:
                    canonical = conn.execute('SELECT path,duplicate_of FROM image_assets WHERE username=? AND sha256=? AND path<>? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created LIMIT 1', (username,digest,rel)).fetchone()
                    duplicate_of = (canonical['duplicate_of'] or canonical['path']) if canonical else None
                    conn.execute('UPDATE image_assets SET sha256=?,mime=?,size=?,duplicate_of=?,file_mtime=? WHERE username=? AND path=?', (digest,mime,len(raw),duplicate_of,file_stat.st_mtime,username,rel))
                    conn.execute('INSERT OR IGNORE INTO image_sources(username,sha256,source_name,asset_path,uploaded) VALUES(?,?,?,?,?)',
                                 (username,digest,file.name,duplicate_of or rel,file_stat.st_mtime))
                    continue
                canonical = conn.execute('SELECT path,duplicate_of FROM image_assets WHERE username=? AND sha256=? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created LIMIT 1', (username,digest)).fetchone()
                duplicate_of = (canonical['duplicate_of'] or canonical['path']) if canonical else None
                conn.execute('INSERT INTO image_assets(username,path,sha256,mime,size,original_name,duplicate_of,needed,created,file_mtime) VALUES(?,?,?,?,?,?,?,?,?,?)',
                             (username,rel,digest,mime,len(raw),file.name,duplicate_of,0,file_stat.st_mtime,file_stat.st_mtime))
                conn.execute('INSERT OR IGNORE INTO image_sources(username,sha256,source_name,asset_path,uploaded) VALUES(?,?,?,?,?)',
                             (username,digest,file.name,duplicate_of or rel,file.stat().st_mtime))
        stale = conn.execute('SELECT path,sha256 FROM image_assets WHERE username=?', (username,)).fetchall()
        stale = [row for row in stale if row['path'] not in found]
        for row in stale:
            replacement = conn.execute('SELECT path FROM image_assets WHERE username=? AND sha256=? AND path<>? AND path IN (%s) ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created LIMIT 1' % (','.join('?' for _ in found) or "''"), [username,row['sha256'],row['path'],*found]).fetchone()
            if replacement:
                conn.execute('UPDATE image_sources SET asset_path=? WHERE username=? AND asset_path=?', (replacement['path'],username,row['path']))
            else:
                conn.execute('DELETE FROM image_sources WHERE username=? AND asset_path=?', (username,row['path']))
            conn.execute('DELETE FROM image_assets WHERE username=? AND path=?', (username,row['path']))
        conn.execute('DELETE FROM image_sources WHERE username=? AND NOT EXISTS (SELECT 1 FROM image_assets a WHERE a.username=image_sources.username AND a.sha256=image_sources.sha256)', (username,))
        for row in conn.execute('SELECT DISTINCT sha256 FROM image_assets WHERE username=?', (username,)).fetchall():
            assets=conn.execute('SELECT path,duplicate_of FROM image_assets WHERE username=? AND sha256=? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created,path', (username,row['sha256'])).fetchall()
            if not assets: continue
            canonical=assets[0]['path']
            conn.execute('UPDATE image_assets SET duplicate_of=NULL WHERE username=? AND path=?', (username,canonical))
            conn.execute('UPDATE image_assets SET duplicate_of=? WHERE username=? AND sha256=? AND path<>?', (canonical,username,row['sha256'],canonical))
            conn.execute('UPDATE image_sources SET asset_path=? WHERE username=? AND sha256=?', (canonical,username,row['sha256']))
        conn.execute('UPDATE image_assets SET needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=image_assets.username AND u.image_path=image_assets.path) THEN 1 ELSE 0 END WHERE username=?', (username,))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def reconcile_vault(username):
    """Synchronize all SQLite indexes and image references with one user's current files."""
    scan_vault(username)
    index_vault(username)
    index_user_images(username)
    sync_all_image_uses(username)

TRASH_DIR = '.trash'
TRASH_ID = re.compile(r'[0-9a-f]{24}')
WIKI_LINK = re.compile(r'\[\[([^\]\n|#]+)[^\]\n]*\]\]')
WIKI_LINK_TARGET = re.compile(r'(\[\[)([^\]\n|#]+)([^\]\n]*\]\])')

def trash_root(username):
    return safe_user_dir(username) / TRASH_DIR

def trash_folder(username, entry_id):
    if not TRASH_ID.fullmatch(entry_id): raise ValueError('Ungültiger Papierkorb-Eintrag')
    folder = trash_root(username) / entry_id
    if not folder.is_dir() or folder.is_symlink(): raise ValueError('Papierkorb-Eintrag nicht gefunden')
    return folder

def trash_entries(username):
    root = trash_root(username)
    if not root.is_dir() or root.is_symlink(): return []
    entries = []
    for folder in root.iterdir():
        meta_file = folder / 'meta.json'
        if not TRASH_ID.fullmatch(folder.name) or not folder.is_dir() or folder.is_symlink() or not meta_file.is_file(): continue
        try: meta = json.loads(meta_file.read_text(encoding='utf-8'))
        except (OSError, json.JSONDecodeError): continue
        entries.append({'id': folder.name, 'path': meta['path'], 'name': meta['name'], 'type': meta['type'], 'deleted': meta['deleted']})
    return sorted(entries, key=lambda entry: entry['deleted'], reverse=True)

def move_to_trash(conn, username, rel, target):
    """Move a note or folder into the trash and keep its index metadata so a restore brings back title, tags and status."""
    prefix = rel + '/'
    rows = conn.execute('SELECT path,created,modified,status,description,title,tags FROM note_metadata WHERE username=? AND (path=? OR substr(path,1,?)=?)', (username, rel, len(prefix), prefix)).fetchall()
    kind = 'folder' if target.is_dir() else 'note'
    folder = trash_root(username) / secrets.token_hex(12)
    folder.mkdir(parents=True)
    shutil.move(str(target), str(folder / 'item'))
    ids = [dict(row) for row in conn.execute('SELECT id,path,kind FROM item_ids WHERE username=? AND (path=? OR substr(path,1,?)=?)', (username, rel, len(prefix), prefix)).fetchall()]
    conn.execute('DELETE FROM item_ids WHERE username=? AND (path=? OR substr(path,1,?)=?)', (username, rel, len(prefix), prefix))
    meta = {'path': rel, 'name': target.name, 'type': kind, 'deleted': time.time(), 'metadata': [dict(row) for row in rows], 'ids': ids}
    (folder / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False), encoding='utf-8')

def restore_from_trash(conn, username, entry_id):
    folder = trash_folder(username, entry_id)
    meta = json.loads((folder / 'meta.json').read_text(encoding='utf-8'))
    root = safe_user_dir(username).resolve()
    destination = (root / meta['path']).resolve()
    if destination == root or not destination.is_relative_to(root): raise ValueError('Ungültiger Pfad im Papierkorb')
    if destination.exists() or destination.is_symlink(): raise ValueError('Am ursprünglichen Ort gibt es bereits einen Eintrag mit diesem Namen')
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(folder / 'item'), str(destination))
    for row in meta['metadata']:
        conn.execute('INSERT OR REPLACE INTO note_metadata(username,path,created,modified,status,description,title,tags) VALUES(?,?,?,?,?,?,?,?)', (username, row['path'], row['created'], row['modified'], row['status'], row['description'], row['title'], row['tags']))
    for row in meta.get('ids', []):
        conn.execute('INSERT OR REPLACE INTO item_ids(username,id,path,kind) VALUES(?,?,?,?)', (username, row['id'], row['path'], row['kind']))
    shutil.rmtree(folder)
    return meta['path']

def purge_trash_entries(username, entry_id=None):
    """Permanently delete one trash entry, or everything in the trash when entry_id is None."""
    if entry_id is not None:
        shutil.rmtree(trash_folder(username, entry_id))
        return
    root = trash_root(username)
    if not root.is_dir() or root.is_symlink(): return
    for folder in root.iterdir():
        if TRASH_ID.fullmatch(folder.name) and folder.is_dir() and not folder.is_symlink(): shutil.rmtree(folder)

def note_link_keys(source, body):
    """Keys for the notes a Markdown body links to: 'p:<vault path>' for Markdown links, 'w:<name>' for [[wiki links]]."""
    keys = set()
    literal = literal_positions(body)
    for match in MARKDOWN_LINK_DESTINATION.finditer(body):
        if is_literal_markdown_link(body, literal, match.start(1)): continue
        destination = match.group(2)
        raw = destination[1:-1] if destination.startswith('<') and destination.endswith('>') else destination
        if not raw or re.match(r'^([a-z][a-z0-9+.-]*:|#|\?)', raw, re.I): continue
        href = unquote(raw.split('#', 1)[0].split('?', 1)[0])
        if not href.lower().endswith('.md'): continue
        resolved = href.lstrip('/') if href.startswith('/') else posixpath.join(posixpath.dirname(source), href)
        keys.add('p:' + posixpath.normpath(resolved))
    for match in WIKI_LINK.finditer(body):
        if match.start() in literal: continue
        keys.add('w:' + match.group(1).strip().casefold())
    return keys

def note_identity_keys(rel):
    name = posixpath.basename(rel)
    return {'p:' + rel, 'w:' + name.casefold(), 'w:' + name[:-3].casefold(), 'w:' + rel.casefold(), 'w:' + rel[:-3].casefold()}

def verify_password(password, salt_b64, digest_b64):
    try:
        salt = base64.urlsafe_b64decode(salt_b64 + '=' * (-len(salt_b64) % 4))
        expected = base64.urlsafe_b64decode(digest_b64 + '=' * (-len(digest_b64) % 4))
    except Exception:
        return False
    actual = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, PBKDF2_ROUNDS)
    return hmac.compare_digest(actual, expected)

def check_totp(secret, code):
    if not re.fullmatch(r'\d{6}', code or ''):
        return False
    try:
        key = base64.b32decode(secret.upper() + '=' * (-len(secret) % 8))
    except Exception:
        return False
    now = int(time.time() // 30)
    for step in (now-1, now, now+1):
        digest = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
        offset = digest[-1] & 15
        value = (struct.unpack('>I', digest[offset:offset+4])[0] & 0x7fffffff) % 1_000_000
        if hmac.compare_digest(f'{value:06d}', code):
            return True
    return False

def session_value(username):
    payload = f'{username}:{int(time.time())}:{secrets.token_urlsafe(12)}'
    token = base64.urlsafe_b64encode(payload.encode()).decode().rstrip('=')
    sig = hmac.new(SESSION_SECRET.encode(), token.encode(), hashlib.sha256).hexdigest()
    return token + '.' + sig

def session_user(token):
    try:
        payload, signature = token.split('.', 1)
        expected = hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected): return None
        raw = base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)).decode()
        username, timestamp, _nonce = raw.split(':', 2)
        if username not in USERS or time.time() - int(timestamp) > SESSION_IDLE_SECONDS: return None
        return username
    except Exception:
        return None

def device_value(username):
    payload = f'{username}:{int(time.time()) + TRUSTED_DEVICE_SECONDS}'
    token = base64.urlsafe_b64encode(payload.encode()).decode().rstrip('=')
    sig = hmac.new(SESSION_SECRET.encode(), ('device:' + token).encode(), hashlib.sha256).hexdigest()
    return token + '.' + sig

def trusted_device_user(token):
    try:
        payload, signature = token.split('.', 1)
        expected = hmac.new(SESSION_SECRET.encode(), ('device:' + payload).encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected): return None
        raw = base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)).decode()
        username, expires = raw.split(':', 1)
        if username not in USERS or time.time() > int(expires): return None
        return username
    except Exception:
        return None

def login_locked(username):
    with LOGIN_FAILURES_GUARD:
        _count, locked_until = LOGIN_FAILURES.get(username, (0, 0))
        return locked_until > time.time()

def record_login(username, ok):
    with LOGIN_FAILURES_GUARD:
        if ok:
            LOGIN_FAILURES.pop(username, None)
            return
        count, _locked_until = LOGIN_FAILURES.get(username, (0, 0))
        count += 1
        if count >= LOGIN_MAX_FAILURES:
            LOGIN_FAILURES[username] = (0, time.time() + LOGIN_LOCK_SECONDS)
        else:
            LOGIN_FAILURES[username] = (count, 0)

def session_cookie(value, max_age, name='achates_session'):
    flags = '; HttpOnly; SameSite=Strict; Path=/; Max-Age=%d' % max_age
    if COOKIE_SECURE: flags += '; Secure'
    return name + '=' + value + flags

# ---------- KI-Anbieter und KI-Chat ----------
# Genau ein Anbieter ist aktiv. Schlüssel und Modell liegen je Benutzer in ai_providers.
# Der Chat sieht alle Notizen (Titel, Status, Tags, Beschreibung) und die Volltextauszüge der zur Frage passenden Notizen.
AI_MAX_TOKENS = 3000
AI_MESSAGE_CHARS = 4000
AI_HISTORY_LIMIT = 40        # Nachrichten aus dem Verlauf, die bei jeder Anfrage mitgeschickt werden
AI_CATALOG_LIMIT = 300       # Notizen im Verzeichnis-Kontext (die ersten nach Pfad)
AI_EXCERPT_NOTES = 6         # Notizen mit Volltext je Frage (FTS-Treffer)
AI_EXCERPT_CHARS = 6000      # Zeichen je Notiz
AI_CONTEXT_CHARS = 40000     # Gesamtbudget für Volltextauszüge
# Beschreibung der erweiterten Markdown-Syntax für die KI (nur Text, die Parser bleiben in der App).
AI_MARKDOWN_REFERENCE = (Path(__file__).resolve().parent / 'ai-markdown.md').read_text(encoding='utf-8')
AI_TEMPLATE_REFERENCE = (Path(__file__).resolve().parent / 'ai-templates.md').read_text(encoding='utf-8')
# Die Referenzen sind lang und werden nur angehängt, wenn die Frage (oder eine der letzten Fragen) danach klingt.
AI_MARKDOWN_TRIGGER = re.compile(r'markdown|formatier|callout|tabelle|fußnote|fussnote|farbe|ausricht|blocksatz|zentrier|mermaid|diagramm|formel|mathe|latex|inhaltsverzeichnis|aufgabenliste|checkliste|wiki|überschrift|schreib|erstell|entwirf|verfass|formulier|überarbeit|umschreib|\[!', re.IGNORECASE)
AI_TEMPLATE_TRIGGER = re.compile(r'vorlage|template|platzhalter|baustein|set-|dateiname|icon|symbol|anleg|\{%|%\}', re.IGNORECASE)
AI_REFERENCE_RECENT = 3  # letzte Nutzerfragen, die ebenfalls geprüft werden (Folgefragen wie „mach das als Tabelle“)

class AiError(ValueError):
    # Fehler eines KI-Aufrufs (Netz, Schlüssel, Abschneiden); wird wie ValueError mit Meldung beantwortet.
    pass

AI_PROVIDERS = {
    'claude': {
        'label': 'Claude (Anthropic)', 'short': 'Claude',
        'models': ['claude-fable-5-1', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
        'default': 'claude-sonnet-5-5',
    },
    'openai': {
        'label': 'ChatGPT (OpenAI)', 'short': 'ChatGPT',
        'models': ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6.1-sol', 'gpt-6.1-terra'],
        'default': 'gpt-5.6-terra',
    },
    'gemini': {
        'label': 'Gemini (Google)', 'short': 'Gemini',
        'models': ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'],
        'default': 'gemini-3.6-flash',
    },
    'mistral': {
        'label': 'Mistral AI', 'short': 'Mistral',
        'models': ['mistral-large-latest', 'mistral-small-latest'],
        'default': 'mistral-large-latest',
    },
}
AI_MODEL_PATTERN = re.compile(r'[A-Za-z0-9._:/-]{1,100}')

# API-Schlüssel liegen AES-256-GCM-verschlüsselt in der Datenbank. Der Schlüssel liegt als Datei neben der Datenbank
# (Rechte 0600) und wird beim ersten Bedarf erzeugt. Eine Kopie nur der Datenbank enthält die Schlüssel nicht im Klartext.
AI_KEY_FILE = Path(os.environ.get('ACHATES_SECRET_KEY_FILE', DB_PATH.parent / 'secret.key')).resolve()
AI_KEY_AAD = b'achates-ai-key'
_ai_key = None

def ai_secret_key():
    global _ai_key
    if _ai_key is None:
        if not AI_KEY_FILE.exists():
            AI_KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(AI_KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'wb') as handle:
                handle.write(base64.urlsafe_b64encode(secrets.token_bytes(32)))
        raw = base64.urlsafe_b64decode(AI_KEY_FILE.read_bytes().strip())
        if len(raw) != 32: raise RuntimeError('Schlüsseldatei für KI-Schlüssel ist beschädigt')
        _ai_key = raw
    return _ai_key

def ai_encrypt(text):
    nonce = secrets.token_bytes(12)
    sealed = AESGCM(ai_secret_key()).encrypt(nonce, text.encode('utf-8'), AI_KEY_AAD)
    return 'v1:' + base64.urlsafe_b64encode(nonce + sealed).decode('ascii')

def ai_decrypt(stored):
    if not stored: return ''
    # Altbestand ohne Präfix liegt noch im Klartext; db() verschlüsselt ihn beim nächsten Verbindungsaufbau.
    if not stored.startswith('v1:'): return stored
    raw = base64.urlsafe_b64decode(stored[3:])
    try:
        return AESGCM(ai_secret_key()).decrypt(raw[:12], raw[12:], AI_KEY_AAD).decode('utf-8')
    except Exception:
        raise AiError('KI-Schlüssel kann nicht entschlüsselt werden (Schlüsseldatei prüfen oder Schlüssel neu eingeben)')

def ai_migrate_plaintext_keys(conn):
    rows = conn.execute("SELECT username,provider,api_key FROM ai_providers WHERE api_key<>'' AND api_key NOT LIKE 'v1:%'").fetchall()
    for row in rows:
        conn.execute('UPDATE ai_providers SET api_key=? WHERE username=? AND provider=?', (ai_encrypt(row['api_key']), row['username'], row['provider']))
    if rows: conn.commit()

def ai_http_json(url, headers, body, label, timeout=180):
    # body None: GET (Modellliste), sonst POST mit JSON.
    payload = None if body is None else json.dumps(body).encode('utf-8')
    request = urllib.request.Request(url, data=payload, method='GET' if payload is None else 'POST',
        headers={'content-type': 'application/json', **headers})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode('utf-8', 'replace')[:300]
        raise AiError(f'{label}-Fehler {exc.code}: {detail}')
    except (urllib.error.URLError, OSError) as exc:
        raise AiError(f'{label} nicht erreichbar: {exc}')
    except ValueError:
        raise AiError(f'{label} hat keine lesbare Antwort geliefert')

# Anwendungshilfe: Die Beschreibung der Bedienung liegt in app-guide.md und wird nur auf Anfrage geliefert
# (Werkzeugaufruf). Abschnitte sind die Überschriften der Ebene 2.
AI_APP_GUIDE = (Path(__file__).resolve().parent / 'app-guide.md').read_text(encoding='utf-8')
AI_APP_TOOL_NAME = 'anwendungshilfe'
AI_APP_TOOL_DESCRIPTION = ('Liefert Hilfe zur Bedienung der Anwendung achates (Anmeldung, Dateien, Suche, Papierkorb, Lesemodus, '
    'Vorlagen, Tastenkürzel, KI-Einstellung). Ohne Abschnitt: Liste der Abschnitte. Mit Abschnitt: dessen Text. '
    'Nur für Fragen zur Bedienung aufrufen, nicht für Notizinhalte.')
AI_APP_TOOL_PARAMETERS = {'type': 'object', 'properties': {'abschnitt': {'type': 'string',
    'description': 'Titel des Abschnitts, z. B. „Lesemodus“. Leer lassen, um die Liste zu erhalten.'}}}
AI_TOOL_ROUNDS = 3  # Werkzeugrunden je Frage; danach antwortet das Modell ohne Werkzeuge

def ai_app_sections():
    sections, current = {}, None
    for line in AI_APP_GUIDE.splitlines():
        if line.startswith('## '):
            current = line[3:].strip()
            sections[current] = []
        elif current is not None:
            sections[current].append(line)
    return {title: '\n'.join(lines).strip() for title, lines in sections.items()}

def ai_app_tool_result(arguments):
    sections = ai_app_sections()
    requested = str((arguments or {}).get('abschnitt') or '').strip()
    topic = requested.lower()
    if not topic:
        return 'Verfügbare Abschnitte: ' + '; '.join(sections)
    match = next((title for title in sections if title.lower() == topic), None) \
        or next((title for title in sections if topic in title.lower()), None)
    if match is None:
        return f'Kein Abschnitt „{requested}“. Verfügbare Abschnitte: ' + '; '.join(sections)
    return f'## {match}\n\n{sections[match]}'

# Notiz-Werkzeuge der KI. scope: Berechtigung der internen API; access: Zugriff aus den Einstellungen (None = keiner nötig).
AI_DATA_TOOLS = [
    {'name': 'notizen_auflisten', 'scope': 'read', 'access': 'database',
     'description': 'Listet alle Ordner und Notizen mit ID, Art und Pfad auf. Die IDs brauchst du für die übrigen Notiz-Werkzeuge.',
     'parameters': {'type': 'object', 'properties': {}}},
    {'name': 'notizen_suchen', 'scope': 'read', 'access': 'files',
     'description': 'Volltextsuche in den Notizen. Liefert ID, Pfad und Titel der Treffer.',
     'parameters': {'type': 'object', 'properties': {'anfrage': {'type': 'string', 'description': 'Suchbegriffe'}}, 'required': ['anfrage']}},
    {'name': 'notiz_lesen', 'scope': 'read', 'access': 'files',
     'description': 'Liefert den vollständigen Text einer Notiz und ihre Version. Die Version braucht notiz_aendern.',
     'parameters': {'type': 'object', 'properties': {'id': {'type': 'string', 'description': 'ID der Notiz'}}, 'required': ['id']}},
    {'name': 'notiz_erstellen', 'scope': 'write', 'access': None,
     'description': 'Legt eine neue Notiz an. Der Pfad beginnt mit dem Archiv, z. B. „Archiv/Ordner/Titel“. Existiert der Pfad schon, schlägt das fehl.',
     'parameters': {'type': 'object', 'properties': {'pfad': {'type': 'string', 'description': 'Pfad der Notiz, beginnend mit dem Archiv'},
        'inhalt': {'type': 'string', 'description': 'Markdown-Text der Notiz'}}, 'required': ['pfad', 'inhalt']}},
    {'name': 'notiz_aendern', 'scope': 'write', 'access': None,
     'description': 'Ersetzt den Text einer Notiz. Die Version aus notiz_lesen ist Pflicht; hat sich die Notiz inzwischen geändert, schlägt die Änderung fehl.',
     'parameters': {'type': 'object', 'properties': {'id': {'type': 'string', 'description': 'ID der Notiz'},
        'inhalt': {'type': 'string', 'description': 'neuer Markdown-Text der Notiz'},
        'version': {'type': 'string', 'description': 'Version aus notiz_lesen'}}, 'required': ['id', 'inhalt', 'version']}},
    {'name': 'notiz_verschieben', 'scope': 'write', 'access': None,
     'description': 'Verschiebt eine Notiz in einen Ordner. Beide Angaben sind IDs aus notizen_auflisten.',
     'parameters': {'type': 'object', 'properties': {'id': {'type': 'string', 'description': 'ID der Notiz'},
        'ziel_id': {'type': 'string', 'description': 'ID des Zielordners'}}, 'required': ['id', 'ziel_id']}},
    {'name': 'in_papierkorb_verschieben', 'scope': 'delete', 'access': None,
     'description': 'Verschiebt eine Notiz oder einen Ordner in den Papierkorb. Die Wiederherstellung ist möglich.',
     'parameters': {'type': 'object', 'properties': {'id': {'type': 'string', 'description': 'ID der Notiz oder des Ordners'}}, 'required': ['id']}},
]

def ai_caller(write, delete, read):
    """Berechtigungen einer KI-Anfrage aus den Einstellungen."""
    return Caller('KI', 'ai', [scope for scope, on in (('read', read), ('write', write), ('delete', delete)) if on])

def ai_tool_specs(caller, files, database):
    """Werkzeuge, die in dieser Anfrage angeboten werden: Berechtigung und Zugriff müssen passen."""
    flags = {'files': files, 'database': database}
    specs = [{'name': AI_APP_TOOL_NAME, 'description': AI_APP_TOOL_DESCRIPTION, 'parameters': AI_APP_TOOL_PARAMETERS}]
    for tool in AI_DATA_TOOLS:
        if tool['scope'] not in caller.scopes: continue
        if tool['access'] and not flags[tool['access']]: continue
        specs.append({'name': tool['name'], 'description': tool['description'], 'parameters': tool['parameters']})
    return specs

def ai_arg(arguments, key):
    value = str(arguments.get(key) if arguments.get(key) is not None else '').strip()
    if not value: raise ApiError('invalid', f'Angabe „{key}“ fehlt')
    return value

def ai_tool_list(user, caller, arguments):
    items = api_list(user, caller)
    lines = [f"{item['id']} | {'Ordner' if item['kind'] == 'folder' else 'Notiz'} | {item['path']}" for item in items[:AI_CATALOG_LIMIT]]
    if len(items) > AI_CATALOG_LIMIT: lines.append(f'… {len(items) - AI_CATALOG_LIMIT} weitere Einträge nicht angezeigt')
    return '\n'.join(lines) or 'Keine Ordner oder Notizen.'

def ai_tool_search(user, caller, arguments):
    results = api_search(user, ai_arg(arguments, 'anfrage'), caller=caller)
    if not results: return 'Keine Treffer.'
    return '\n'.join(f"{row['id']} | {row['path']} | {row['title']}" for row in results)

def ai_tool_read(user, caller, arguments):
    note = api_get_note(user, ai_arg(arguments, 'id'), caller)
    content = note['content']
    if len(content) > AI_CONTEXT_CHARS: content = content[:AI_CONTEXT_CHARS] + '\n… (gekürzt)'
    return f"ID: {note['id']}\nPfad: {note['path']}\nVersion: {note['version']}\n\n{content}"

def ai_tool_create(user, caller, arguments):
    result = api_create_note(user, ai_arg(arguments, 'pfad'), str(arguments.get('inhalt') or ''), caller)
    return f"Notiz angelegt: ID {result['id']}, Pfad {result['path']}, Version {result['version']}"

def ai_tool_update(user, caller, arguments):
    result = api_update_note(user, ai_arg(arguments, 'id'), str(arguments.get('inhalt') or ''), ai_arg(arguments, 'version'), caller)
    return f"Notiz geändert: ID {result['id']}, Pfad {result['path']}, neue Version {result['version']}"

def ai_tool_move(user, caller, arguments):
    result = api_move_item(user, ai_arg(arguments, 'id'), ai_arg(arguments, 'ziel_id'), caller)
    return f"Verschoben: ID {result['id']}, neuer Pfad {result['path']}"

def ai_tool_trash(user, caller, arguments):
    api_trash_item(user, ai_arg(arguments, 'id'), caller)
    return 'In den Papierkorb verschoben.'

AI_DATA_TOOL_HANDLERS = {'notizen_auflisten': ai_tool_list, 'notizen_suchen': ai_tool_search, 'notiz_lesen': ai_tool_read,
    'notiz_erstellen': ai_tool_create, 'notiz_aendern': ai_tool_update, 'notiz_verschieben': ai_tool_move,
    'in_papierkorb_verschieben': ai_tool_trash}

def ai_run_tool(name, arguments, user=None, caller=None, files=False, database=False):
    arguments = ai_tool_args(arguments)
    if name == AI_APP_TOOL_NAME: return ai_app_tool_result(arguments)
    if user is None or caller is None or name not in AI_DATA_TOOL_HANDLERS: return f'Unbekanntes Werkzeug „{name}“.'
    if name not in {spec['name'] for spec in ai_tool_specs(caller, files, database)}:
        return f'Das Werkzeug „{name}“ ist nicht freigegeben.'
    try:
        return AI_DATA_TOOL_HANDLERS[name](user, caller, arguments)
    except (ValueError, OSError, sqlite3.Error) as exc:
        return f'Fehler: {exc}'

def ai_tool_args(raw):
    # Argumente kommen je nach Anbieter als Objekt oder als JSON-Text.
    if isinstance(raw, dict): return raw
    try:
        value = json.loads(raw or '{}')
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}

# Jeder Adapter liefert (Antworttext, abgeschnitten?). run_tool(name, args) liefert das Werkzeugergebnis als Text.
# Ohne Werkzeuge in der letzten Runde endet jede Schleife mit einer Textantwort.
def ai_call_claude(key, model, system, messages, run_tool, tools):
    convo = list(messages)
    for round_no in range(AI_TOOL_ROUNDS + 1):
        body = {'model': model, 'max_tokens': AI_MAX_TOKENS, 'system': system, 'messages': convo}
        if round_no < AI_TOOL_ROUNDS:
            body['tools'] = [{'name': t['name'], 'description': t['description'], 'input_schema': t['parameters']} for t in tools]
        data = ai_http_json('https://api.anthropic.com/v1/messages',
            {'x-api-key': key, 'anthropic-version': '2023-06-01'}, body, 'Claude')
        content = data.get('content', [])
        uses = [block for block in content if block.get('type') == 'tool_use']
        if uses and data.get('stop_reason') == 'tool_use':
            convo.append({'role': 'assistant', 'content': content})
            convo.append({'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': use['id'],
                'content': run_tool(use.get('name'), use.get('input') or {})} for use in uses]})
            continue
        text = ''.join(block.get('text', '') for block in content if block.get('type') == 'text')
        return text, data.get('stop_reason') == 'max_tokens'
    raise AiError('Claude hat keine Antwort geliefert')

def ai_call_openai(key, model, system, messages, run_tool, tools):
    # Responses API; store=false, damit OpenAI nichts speichert. Dann müssen Reasoning-Elemente
    # mit verschlüsseltem Inhalt zurückgegeben werden, damit Werkzeugrunden fortgesetzt werden können.
    items = list(messages)
    for round_no in range(AI_TOOL_ROUNDS + 1):
        body = {'model': model, 'instructions': system, 'input': items,
            'max_output_tokens': AI_MAX_TOKENS + 8000, 'store': False, 'include': ['reasoning.encrypted_content']}  # Reasoning-Modelle zählen Nachdenken in die Ausgabe
        if round_no < AI_TOOL_ROUNDS:
            body['tools'] = [{'type': 'function', 'name': t['name'], 'description': t['description'],
                'parameters': t['parameters'], 'strict': False} for t in tools]
        data = ai_http_json('https://api.openai.com/v1/responses', {'authorization': f'Bearer {key}'}, body, 'ChatGPT')
        output = data.get('output', [])
        calls = [item for item in output if item.get('type') == 'function_call']
        if calls:
            items.extend(item for item in output if item.get('type') == 'reasoning')
            items.extend({'type': 'function_call', 'call_id': call['call_id'], 'name': call.get('name'),
                'arguments': call.get('arguments') or '{}'} for call in calls)
            items.extend({'type': 'function_call_output', 'call_id': call['call_id'],
                'output': run_tool(call.get('name'), ai_tool_args(call.get('arguments')))} for call in calls)
            continue
        text = ''.join(part.get('text', '')
            for item in output if item.get('type') == 'message'
            for part in item.get('content', []) if part.get('type') == 'output_text')
        return text, data.get('status') == 'incomplete'
    raise AiError('ChatGPT hat keine Antwort geliefert')

def gemini_schema(schema):
    # Gemini erwartet die Typen in Großbuchstaben (OBJECT, STRING).
    if isinstance(schema, dict):
        return {key: (value.upper() if key == 'type' and isinstance(value, str) else gemini_schema(value)) for key, value in schema.items()}
    if isinstance(schema, list): return [gemini_schema(value) for value in schema]
    return schema

def ai_call_gemini(key, model, system, messages, run_tool, tools):
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{quote(model, safe="")}:generateContent'
    contents = [{'role': 'model' if m['role'] == 'assistant' else 'user', 'parts': [{'text': m['content']}]} for m in messages]
    for round_no in range(AI_TOOL_ROUNDS + 1):
        body = {'systemInstruction': {'parts': [{'text': system}]}, 'contents': contents,
            'generationConfig': {'maxOutputTokens': AI_MAX_TOKENS}}
        if round_no < AI_TOOL_ROUNDS:
            body['tools'] = [{'functionDeclarations': [{'name': t['name'], 'description': t['description'], 'parameters': gemini_schema(t['parameters'])} for t in tools]}]
        data = ai_http_json(url, {'x-goog-api-key': key}, body, 'Gemini')
        candidate = (data.get('candidates') or [{}])[0]
        content = candidate.get('content') or {}
        parts = content.get('parts', [])
        calls = [part['functionCall'] for part in parts if 'functionCall' in part]
        if calls:
            contents.append({'role': 'model', 'parts': parts})  # unverändert zurück, inkl. Signaturen
            contents.append({'role': 'user', 'parts': [{'functionResponse': {'name': call.get('name'),
                'response': {'result': run_tool(call.get('name'), call.get('args') or {})}}} for call in calls]})
            continue
        text = ''.join(part.get('text', '') for part in parts)
        return text, candidate.get('finishReason') == 'MAX_TOKENS'
    raise AiError('Gemini hat keine Antwort geliefert')

def ai_call_mistral(key, model, system, messages, run_tool, tools):
    convo = [{'role': 'system', 'content': system}, *messages]
    for round_no in range(AI_TOOL_ROUNDS + 1):
        body = {'model': model, 'messages': convo, 'max_tokens': AI_MAX_TOKENS}
        if round_no < AI_TOOL_ROUNDS:
            body['tools'] = [{'type': 'function', 'function': {'name': t['name'],
                'description': t['description'], 'parameters': t['parameters']}} for t in tools]
        data = ai_http_json('https://api.mistral.ai/v1/chat/completions', {'authorization': f'Bearer {key}'}, body, 'Mistral')
        choice = (data.get('choices') or [{}])[0]
        message = choice.get('message') or {}
        calls = message.get('tool_calls') or []
        if calls:
            convo.append({'role': 'assistant', 'content': message.get('content') or '', 'tool_calls': calls})
            for call in calls:
                fn = call.get('function') or {}
                convo.append({'role': 'tool', 'tool_call_id': call.get('id'), 'name': fn.get('name'),
                    'content': run_tool(fn.get('name'), ai_tool_args(fn.get('arguments')))})
            continue
        return message.get('content') or '', choice.get('finish_reason') == 'length'
    raise AiError('Mistral hat keine Antwort geliefert')

AI_SYSTEM_PROMPT = (
    'Du bist der KI-Assistent der Anwendung achates, einer Markdown-Notizverwaltung. '
    'Du hilfst dem Nutzer bei seinen Notizen: finden, zusammenfassen, verknüpfen, Fragen beantworten und Texte überarbeiten. '
    'Stütze dich bei Notizen nur auf die unten aufgeführten Notizen, auf Werkzeugergebnisse und auf Angaben im Gespräch. Fehlt etwas, sag das, statt es zu erfinden. '
    'Notizen liest, durchsucht und ändert du über die Notiz-Werkzeuge, soweit sie dir angeboten werden. Ändere oder verschiebe Notizen nur, wenn der Nutzer das verlangt, und nenne danach, was du geändert hast. '
    'Nenne bei Aussagen den Pfad der Notiz. '
    f'Fragen zur Bedienung der Anwendung (Menüs, Tastenkürzel, Funktionen, Einstellungen) beantwortest du mit dem Werkzeug „{AI_APP_TOOL_NAME}“; '
    'rufe es nur auf, wenn die Frage das verlangt, und antworte aus dem gelieferten Text. Erfinde keine Menüs, Schaltflächen oder Tastenkürzel, die dort nicht stehen. '
    'Antworte auf Deutsch, sachlich und knapp, in Klartext.'
)

AI_CALLS = {'claude': ai_call_claude, 'openai': ai_call_openai, 'gemini': ai_call_gemini, 'mistral': ai_call_mistral}

def ai_list_claude(key):
    models, after = [], None
    for _ in range(20):
        url = 'https://api.anthropic.com/v1/models?limit=1000' + (f'&after_id={quote(after, safe="")}' if after else '')
        data = ai_http_json(url, {'x-api-key': key, 'anthropic-version': '2023-06-01'}, None, 'Claude', 30)
        models += [item['id'] for item in data.get('data', []) if item.get('id')]
        after = data.get('last_id')
        if not data.get('has_more') or not after: break
    return sorted(set(models))

AI_NON_CHAT_WORDS = ('embedding', 'whisper', 'tts', 'transcribe', 'dall-e', 'image', 'audio', 'realtime', 'moderation', 'search', 'computer-use')
def ai_list_openai(key):
    data = ai_http_json('https://api.openai.com/v1/models', {'authorization': f'Bearer {key}'}, None, 'ChatGPT', 30)
    ids = [item.get('id', '') for item in data.get('data', [])]
    return sorted({i for i in ids if i.startswith('gpt-') and not any(word in i for word in AI_NON_CHAT_WORDS)})

def ai_list_gemini(key):
    models, token = [], None
    for _ in range(20):
        url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000' + (f'&pageToken={quote(token, safe="")}' if token else '')
        data = ai_http_json(url, {'x-goog-api-key': key}, None, 'Gemini', 30)
        models += [item['name'].removeprefix('models/') for item in data.get('models', [])
                   if 'generateContent' in (item.get('supportedGenerationMethods') or [])]
        token = data.get('nextPageToken')
        if not token: break
    return sorted(set(models))

def ai_list_mistral(key):
    data = ai_http_json('https://api.mistral.ai/v1/models', {'authorization': f'Bearer {key}'}, None, 'Mistral', 30)
    return sorted({item['id'] for item in data.get('data', [])
                   if item.get('id') and (item.get('capabilities') or {}).get('completion_chat')})

AI_LIST_CALLS = {'claude': ai_list_claude, 'openai': ai_list_openai, 'gemini': ai_list_gemini, 'mistral': ai_list_mistral}

def ai_provider_or_error(provider):
    if provider not in AI_PROVIDERS: raise ValueError('Unbekannter KI-Anbieter')
    return provider

def ai_access_flags(row):
    # Ohne Eintrag gilt der Standard: Dateien und Datenbank sind erlaubt.
    return (bool(row['files_access']), bool(row['database_access'])) if row else (True, True)

def ai_write_flags(row):
    # Schreiben und Löschen sind ohne Eintrag ausgeschaltet.
    return (bool(row['write_access']), bool(row['delete_access'])) if row else (False, False)

def ai_state(user):
    conn = db()
    try:
        rows = {r['provider']: r for r in conn.execute('SELECT provider,api_key,model,active,models,checked FROM ai_providers WHERE username=?', (user,)).fetchall()}
        access = conn.execute('SELECT files_access,database_access,write_access,delete_access FROM ai_settings WHERE username=?', (user,)).fetchone()
    finally: conn.close()
    active = next((name for name, r in rows.items() if r['active']), None)
    providers = []
    for key, info in AI_PROVIDERS.items():
        row = rows.get(key)
        fetched = json.loads(row['models'] or '[]') if row else []
        providers.append({'key': key, 'label': info['label'], 'short': info['short'],
            'models': fetched or info['models'], 'checked': row['checked'] if row else 0,
            'model': (row['model'] if row and row['model'] else info['default']),
            'configured': bool(row and row['api_key']), 'active': key == active})
    files, database = ai_access_flags(access)
    write, delete = ai_write_flags(access)
    return {'active': active, 'providers': providers, 'access': {'files': files, 'database': database, 'write': write, 'delete': delete}}

def ai_save_provider(user, provider, data):
    ai_provider_or_error(provider)
    conn = db()
    try:
        row = conn.execute('SELECT api_key,model FROM ai_providers WHERE username=? AND provider=?', (user, provider)).fetchone()
        api_key = row['api_key'] if row else ''
        model = row['model'] if row else ''
        if data.get('clear_key'):
            api_key = ''
        elif str(data.get('api_key') or '').strip():
            value = str(data['api_key']).strip()
            if len(value) > 500: raise ValueError('Schlüssel ist zu lang')
            api_key = ai_encrypt(value)
        if str(data.get('model') or '').strip():
            value = str(data['model']).strip()
            if not AI_MODEL_PATTERN.fullmatch(value): raise ValueError('Ungültige Modellbezeichnung')
            model = value
        conn.execute('INSERT INTO ai_providers(username,provider,api_key,model,active) VALUES(?,?,?,?,0) ON CONFLICT(username,provider) DO UPDATE SET api_key=excluded.api_key, model=excluded.model',
            (user, provider, api_key, model))
        conn.commit()
    finally: conn.close()
    return ai_state(user)

def ai_set_active(user, provider):
    ai_provider_or_error(provider)
    conn = db()
    try:
        conn.execute('BEGIN IMMEDIATE')
        conn.execute('UPDATE ai_providers SET active=0 WHERE username=?', (user,))
        conn.execute('INSERT INTO ai_providers(username,provider,active) VALUES(?,?,1) ON CONFLICT(username,provider) DO UPDATE SET active=1', (user, provider))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally: conn.close()
    return ai_state(user)

def ai_refresh_models(user):
    conn = db()
    try:
        keys = {r['provider']: r['api_key'] for r in conn.execute('SELECT provider,api_key FROM ai_providers WHERE username=?', (user,)).fetchall()}
    finally: conn.close()
    report = {'updated': [], 'failed': {}, 'skipped': []}
    for provider in AI_PROVIDERS:
        if not keys.get(provider):
            report['skipped'].append(provider)  # ohne Schlüssel kann der Anbieter keine Modelle nennen
            continue
        try:
            models = AI_LIST_CALLS[provider](ai_decrypt(keys[provider]))
        except AiError as exc:
            report['failed'][provider] = str(exc)
            continue
        if not models:
            report['failed'][provider] = 'Der Anbieter hat keine Chat-Modelle geliefert'
            continue
        conn = db()
        try:
            conn.execute('UPDATE ai_providers SET models=?, checked=? WHERE username=? AND provider=?',
                (json.dumps(models), time.time(), user, provider))
            conn.commit()
        finally: conn.close()
        report['updated'].append(provider)
    return {**ai_state(user), 'report': report}

def ai_save_access(user, data):
    keys = ('files', 'database', 'write', 'delete')
    for key in keys:
        if key in data and not isinstance(data[key], bool): raise ValueError('Ungültiger Zugriffswert')
    conn = db()
    try:
        row = conn.execute('SELECT files_access,database_access,write_access,delete_access FROM ai_settings WHERE username=?', (user,)).fetchone()
        files, database = ai_access_flags(row)
        write, delete = ai_write_flags(row)
        if 'files' in data: files = data['files']
        if 'database' in data: database = data['database']
        if 'write' in data: write = data['write']
        if 'delete' in data: delete = data['delete']
        conn.execute('''INSERT INTO ai_settings(username,files_access,database_access,write_access,delete_access) VALUES(?,?,?,?,?)
            ON CONFLICT(username) DO UPDATE SET files_access=excluded.files_access, database_access=excluded.database_access,
            write_access=excluded.write_access, delete_access=excluded.delete_access''',
            (user, int(files), int(database), int(write), int(delete)))
        conn.commit()
    finally: conn.close()
    return ai_state(user)

def ai_chat_messages(user):
    conn = db()
    try:
        rows = conn.execute('SELECT id,role,content,provider,model,created FROM ai_chat_messages WHERE username=? ORDER BY id', (user,)).fetchall()
    finally: conn.close()
    return [dict(row) for row in rows]

def ai_context(user, question, files, database):
    # Pauschal je Benutzer: „Dateien“ = Volltext-Auszüge der zur Frage passenden Notizen,
    # „Datenbank“ = Verzeichnis aller Notizen (Pfad, Titel, Status, Tags, Beschreibung).
    if not files and not database:
        return 'Der Zugriff auf Notizen ist in der KI-Einstellung ausgeschaltet. Du kennst deshalb keine Notizen; sag das, wenn nach Notizen gefragt wird.'
    index_vault(user)
    conn = db()
    try:
        total, rows, excerpts = 0, [], []
        if database:
            total = conn.execute('SELECT COUNT(*) AS n FROM note_index WHERE username=?', (user,)).fetchone()['n']
            rows = conn.execute('''SELECT i.path, COALESCE(NULLIF(m.title,''), i.title) AS title, COALESCE(m.status,'') AS status,
                    COALESCE(m.description,'') AS description, COALESCE(m.tags,'[]') AS tags
                FROM note_index i LEFT JOIN note_metadata m ON m.username=i.username AND m.path=i.path
                WHERE i.username=? ORDER BY i.path LIMIT ?''', (user, AI_CATALOG_LIMIT)).fetchall()
        if files:
            hits = []
            try:
                expression = content_query_to_fts(question)
                if expression:
                    hits = [r['path'] for r in conn.execute('SELECT path FROM notes_fts WHERE username=? AND notes_fts MATCH ? ORDER BY rank LIMIT ?',
                        (user, expression, AI_EXCERPT_NOTES)).fetchall()]
            except (ValueError, sqlite3.Error):
                hits = []  # Frage ergibt keinen gültigen Suchausdruck: keine Auszüge
            budget = AI_CONTEXT_CHARS
            for path in hits:
                body = conn.execute('SELECT body FROM note_index WHERE username=? AND path=?', (user, path)).fetchone()
                if not body or budget <= 0: continue
                text = body['body'][:min(AI_EXCERPT_CHARS, budget)]
                budget -= len(text)
                excerpts.append(f'### {path}\n{text}')
    finally: conn.close()
    lines = []
    if database:
        lines.append(f'Notizen (Verzeichnis, {total} insgesamt{"; die ersten " + str(len(rows)) if total > len(rows) else ""}):')
        for r in rows:
            tags = ', '.join(json.loads(r['tags'] or '[]'))
            parts = [f'- {r["path"]}', f'Titel: {r["title"] or "–"}', f'Status: {r["status"] or "–"}', f'Tags: {tags or "–"}']
            if r['description']: parts.append(f'Beschreibung: {clip(r["description"], 300)}')
            lines.append('; '.join(parts))
        if not rows: lines.append('keine Notizen vorhanden.')
        lines.append('')
    if files:
        if excerpts:
            lines.append('Volltext der zur Frage passenden Notizen:')
            lines.extend(excerpts)
        else:
            lines.append('Zur Frage wurden keine passenden Notizen im Volltext gefunden.')
    return '\n'.join(lines)

def clip(text, limit):
    value = ' '.join(str(text or '').split())
    return value if len(value) <= limit else value[:limit] + ' …'

def ai_references(question_text):
    # Liefert die Referenzen (Markdown, Vorlagen) nur, wenn der Text danach verlangt.
    parts = []
    if AI_MARKDOWN_TRIGGER.search(question_text): parts.append(AI_MARKDOWN_REFERENCE)
    if AI_TEMPLATE_TRIGGER.search(question_text): parts.append(AI_TEMPLATE_REFERENCE)
    return ''.join('\n\n' + part for part in parts)

def ai_send(user, raw_text):
    text = str(raw_text or '').strip()
    if not text: raise ValueError('Nachricht ist leer')
    if len(text) > AI_MESSAGE_CHARS: raise ValueError(f'Nachricht ist zu lang (höchstens {AI_MESSAGE_CHARS} Zeichen)')
    conn = db()
    try:
        active = conn.execute('SELECT provider,api_key,model FROM ai_providers WHERE username=? AND active=1', (user,)).fetchone()
        history = conn.execute('SELECT role,content FROM ai_chat_messages WHERE username=? ORDER BY id DESC LIMIT ?', (user, AI_HISTORY_LIMIT)).fetchall()
        access = conn.execute('SELECT files_access,database_access,write_access,delete_access FROM ai_settings WHERE username=?', (user,)).fetchone()
    finally: conn.close()
    if not active: raise AiError('Keine aktive KI gewählt (KI-Einstellung)')
    provider = active['provider']
    label = AI_PROVIDERS[provider]['short']
    if not active['api_key']: raise AiError(f'Für {label} ist kein Schlüssel hinterlegt (KI-Einstellung)')
    model = active['model'] or AI_PROVIDERS[provider]['default']
    files, database = ai_access_flags(access)
    write, delete = ai_write_flags(access)
    recent = [row['content'] for row in history if row['role'] == 'user'][:AI_REFERENCE_RECENT]
    system = AI_SYSTEM_PROMPT + ai_references('\n'.join([text, *recent])) + '\n\n' + ai_context(user, text, files, database)
    messages = [{'role': row['role'], 'content': row['content']} for row in reversed(history)]
    while messages and messages[0]['role'] != 'user': messages.pop(0)  # Verlauf beginnt mit einer Nutzer-Nachricht
    messages.append({'role': 'user', 'content': text})
    caller = ai_caller(write, delete, files or database)
    tools = ai_tool_specs(caller, files, database)
    def run_tool(name, arguments):
        return ai_run_tool(name, arguments, user, caller, files, database)
    answer, truncated = AI_CALLS[provider](ai_decrypt(active['api_key']), model, system, messages, run_tool, tools)
    if truncated: raise AiError(f'{label}-Antwort wurde abgeschnitten')
    answer = answer.strip() or '(leere Antwort)'
    conn = db()
    try:
        conn.execute('BEGIN IMMEDIATE')
        now = time.time()
        conn.execute('INSERT INTO ai_chat_messages(username,role,content,created) VALUES(?,?,?,?)', (user, 'user', text, now))
        conn.execute('INSERT INTO ai_chat_messages(username,role,content,provider,model,created) VALUES(?,?,?,?,?,?)',
            (user, 'assistant', answer, provider, model, now))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally: conn.close()
    return ai_chat_messages(user)

def ai_clear_chat(user):
    conn = db()
    try:
        conn.execute('DELETE FROM ai_chat_messages WHERE username=?', (user,))
        conn.commit()
    finally: conn.close()
    return []

# --- Stabile IDs, Berechtigungen, Ereignisse und interne API (für Plugins und KI) ---

class ApiError(ValueError):
    """Fehler der internen API. code: not_found, conflict, forbidden, invalid, confirmation_required, cancelled."""
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code

class Caller:
    """Aufrufer der internen API mit seinen Berechtigungen (read, write, delete)."""
    SCOPES = ('read', 'write', 'delete')

    def __init__(self, name, kind, scopes):
        unknown = set(scopes) - set(self.SCOPES)
        if unknown: raise ValueError(f'Unbekannte Berechtigung: {", ".join(sorted(unknown))}')
        self.name = name
        self.kind = kind
        self.scopes = frozenset(scopes)

    def require(self, scope):
        if scope not in self.scopes: raise ApiError('forbidden', f'„{self.name}“ hat keine Berechtigung „{scope}“')

UI_CALLER = Caller('Oberfläche', 'ui', Caller.SCOPES)
AI_CALLER = Caller('KI', 'ai', ('read',))

def register_plugin(name, scopes=('read',)):
    return Caller(name, 'plugin', scopes)

class EventBus:
    def __init__(self):
        self.handlers = {}  # Ereignis -> [(Eigentümer, Funktion)]
        self.guard = threading.Lock()

    def on(self, event, handler, owner):
        with self.guard: self.handlers.setdefault(event, []).append((owner, handler))

    def off(self, owner):
        with self.guard:
            for event in self.handlers:
                self.handlers[event] = [(o, h) for o, h in self.handlers[event] if o != owner]

    def _listeners(self, event):
        with self.guard: return list(self.handlers.get(event, []))

    def emit_before(self, event, payload):
        """Vor der Änderung. Gibt ein Handler False zurück oder wirft er einen Fehler, wird der Vorgang abgebrochen."""
        for owner, handler in self._listeners(event):
            try:
                result = handler(dict(payload, phase='before'))
            except Exception as exc:
                raise ApiError('cancelled', f'Der Vorgang wurde von „{owner}“ mit einem Fehler abgebrochen: {exc}')
            if result is False:
                raise ApiError('cancelled', f'Der Vorgang wurde von „{owner}“ abgebrochen')

    def emit_after(self, event, payload):
        """Nach der Änderung. Nur Benachrichtigung; Fehler eines Handlers werden protokolliert."""
        for owner, handler in self._listeners(event):
            try: handler(dict(payload, phase='after'))
            except Exception as exc: print(f'Ereignis {event} ({owner}): {exc}', file=sys.stderr, flush=True)

EVENTS = EventBus()

def user_request_lock(username):
    with USER_REQUEST_LOCKS_GUARD:
        return USER_REQUEST_LOCKS.setdefault(username, threading.RLock())

def note_version(target):
    stat = target.stat()
    return f'{stat.st_mtime_ns}:{stat.st_ctime_ns}:{stat.st_size}'

def note_rel(path):
    rel = str(path)
    if not rel.lower().endswith('.md'): rel += '.md'
    if len(Path(rel).parts) < 2: raise ApiError('invalid', 'Notizen müssen in einem Archiv liegen')
    return rel

def item_id_for(conn, username, rel, kind):
    row = conn.execute('SELECT id FROM item_ids WHERE username=? AND path=?', (username, rel)).fetchone()
    if row: return row['id']
    return conn.execute('INSERT INTO item_ids(username,path,kind) VALUES(?,?,?)', (username, rel, kind)).lastrowid

def parse_item_id(value):
    text_value = str(value).strip()
    if isinstance(value, bool) or not text_value.isdigit(): raise ApiError('invalid', 'Ungültige ID')
    return int(text_value)

def item_path_for(conn, username, item_id):
    item_id = parse_item_id(item_id)
    row = conn.execute('SELECT path FROM item_ids WHERE username=? AND id=?', (username, item_id)).fetchone()
    if row is None: raise ApiError('not_found', 'Eintrag mit dieser ID nicht gefunden')
    return row['path']

def rebind_item_ids(conn, username, old, new):
    """Nach dem Verschieben: der Eintrag und alles darunter behalten ihre IDs und bekommen den neuen Pfad."""
    conn.execute('DELETE FROM item_ids WHERE username=? AND (path=? OR substr(path,1,?)=?)', (username, new, len(new) + 1, new + '/'))
    conn.execute('UPDATE item_ids SET path=? || substr(path,?) WHERE username=? AND path=?', (new, len(old) + 1, username, old))
    conn.execute('UPDATE item_ids SET path=? || substr(path,?) WHERE username=? AND substr(path,1,?)=?', (new, len(old) + 1, username, len(old) + 1, old + '/'))

def log_api_change(username, caller, action, item_id, path):
    if caller.kind == 'ui': return
    conn = db()
    try:
        conn.execute('INSERT INTO api_changes(username,caller,action,item_id,path,created) VALUES(?,?,?,?,?,?)',
                     (username, caller.name, action, item_id, path, time.time()))
        conn.commit()
    finally: conn.close()

def save_note(username, rel, content, caller=UI_CALLER):
    """Speichert eine Notiz für Oberfläche und API: Datei, Index, Bildverwendung, stabile ID."""
    rel = note_rel(rel)
    require_own_archive(username, rel)
    target = safe_note_path(username, rel)
    payload = {'path': rel, 'created': not target.exists(), 'caller': caller.name}
    EVENTS.emit_before('note.save', payload)
    target.parent.mkdir(parents=True, exist_ok=True)
    content = normalize_ordered_list_numbers(content)
    target.write_text(content, encoding='utf-8')
    conn = db()
    try:
        conn.execute('BEGIN IMMEDIATE')
        metadata = note_metadata_payload(ensure_note_metadata(conn, username, rel, target))
        index_note(conn, username, rel, content, target.stat().st_mtime)
        replace_note_image_uses(conn, username, rel, content)
        item_id = item_id_for(conn, username, rel, 'note')
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
    EVENTS.emit_after('note.save', payload)
    return {'id': item_id, 'path': rel, 'saved': True, 'content': normalize_ordered_list_numbers(content, editor_markers=True), 'metadata': metadata}

def purge_trash(username, entry_id=None, caller=UI_CALLER):
    payload = {'trash_id': entry_id, 'caller': caller.name}
    EVENTS.emit_before('item.purge', payload)
    purge_trash_entries(username, entry_id)
    EVENTS.emit_after('item.purge', payload)

# Öffentliche Funktionen der internen API. Jede prüft die Berechtigung des Aufrufers.

def api_list(username, caller=AI_CALLER):
    caller.require('read')
    root = safe_user_dir(username).resolve()
    conn = db()
    try:
        items = []
        for path in sorted(root.rglob('*')):
            rel_path = path.relative_to(root)
            if any(part.startswith('.') for part in rel_path.parts): continue
            if path.is_dir() and not path.is_symlink(): kind = 'folder'
            elif path.is_file() and path.suffix.lower() == '.md': kind = 'note'
            else: continue
            rel = rel_path.as_posix()
            items.append({'id': item_id_for(conn, username, rel, kind), 'path': rel, 'kind': kind})
        conn.commit()
    finally: conn.close()
    return items

def api_get_note(username, item_id, caller=AI_CALLER):
    caller.require('read')
    conn = db()
    try: rel = item_path_for(conn, username, item_id)
    finally: conn.close()
    target = safe_note_path(username, rel)
    if not target.is_file(): raise ApiError('not_found', 'Notiz nicht gefunden')
    return {'id': item_id, 'path': rel, 'content': target.read_text(encoding='utf-8'), 'version': note_version(target)}

def search_notes(owner, q, expression, filters, title_filter):
    """Treffer eines Vaults als Liste; Sortierung und Seitenbegrenzung macht der Aufrufer."""
    scan_vault(owner)
    if expression:
        # Catch up files created or changed since the background indexer's last pass.
        index_vault(owner)
    conn=db()
    try:
        matching_paths=None
        if expression:
            matching_paths={row['path'] for row in conn.execute('SELECT path FROM notes_fts WHERE username=? AND notes_fts MATCH ?',(owner,expression)).fetchall()}
        clauses=['m.username=?']; values=[owner]
        for field in ('status','description'):
            if filters[field]:
                clauses.append('lower(m.'+field+') LIKE lower(?)'); values.append('%'+filters[field]+'%')
        if filters['tags']:
            clauses.append('lower(m.tags) LIKE lower(?)'); values.append('%'+filters['tags']+'%')
        rows=conn.execute("SELECT m.path, NULLIF(m.title, '') AS metadata_title, m.status, m.description, m.tags, m.created, m.modified FROM note_metadata m WHERE " + ' AND '.join(clauses), values).fetchall()
        results=[]
        for row in rows:
            if matching_paths is not None and row['path'] not in matching_paths: continue
            display_title=row['metadata_title'] or Path(row['path']).stem
            if title_filter and title_filter.casefold() not in display_title.casefold(): continue
            tags=json.loads(row['tags'] or '[]')
            results.append({'path':row['path'],'title':display_title,'status':row['status'],'description':row['description'],'tags':tags,'created':row['created'],'modified':row['modified']})
        return results
    finally: conn.close()

def api_search(username, query, limit=20, caller=AI_CALLER):
    caller.require('read')
    expression = content_query_to_fts(str(query or '').strip())
    if not expression: return []
    scan_vault(username)
    index_vault(username)
    conn = db()
    try:
        rows = conn.execute('SELECT DISTINCT path,title FROM notes_fts WHERE username=? AND notes_fts MATCH ? LIMIT ?', (username, expression, limit)).fetchall()
        results = [{'id': item_id_for(conn, username, row['path'], 'note'), 'path': row['path'], 'title': row['title']} for row in rows]
        conn.commit()
    finally: conn.close()
    return results

def api_list_trash(username, caller=AI_CALLER):
    caller.require('read')
    return trash_entries(username)

def api_create_note(username, path, content, caller=AI_CALLER):
    caller.require('write')
    rel = note_rel(path)
    with user_request_lock(username):
        if safe_note_path(username, rel).exists(): raise ApiError('conflict', 'Eine Notiz mit diesem Pfad existiert bereits')
        result = save_note(username, rel, content, caller)
    log_api_change(username, caller, 'create', result['id'], rel)
    return {'id': result['id'], 'path': rel, 'version': note_version(safe_note_path(username, rel))}

def api_update_note(username, item_id, content, expected_version, caller=AI_CALLER):
    caller.require('write')
    with user_request_lock(username):
        conn = db()
        try: rel = item_path_for(conn, username, item_id)
        finally: conn.close()
        target = safe_note_path(username, rel)
        if not target.is_file(): raise ApiError('not_found', 'Notiz nicht gefunden')
        if expected_version != note_version(target):
            raise ApiError('conflict', 'Die Notiz wurde seit dem Lesen geändert')
        save_note(username, rel, content, caller)
    log_api_change(username, caller, 'update', item_id, rel)
    return {'id': item_id, 'path': rel, 'version': note_version(target)}

def api_move_item(username, item_id, target_folder_id, caller=AI_CALLER):
    caller.require('write')
    with user_request_lock(username):
        conn = db()
        try:
            rel = item_path_for(conn, username, item_id)
            folder = item_path_for(conn, username, target_folder_id)
        finally: conn.close()
        result = move_item(username, {'source': rel, 'target': folder, 'placement': 'inside'}, caller)
    log_api_change(username, caller, 'move', item_id, result['path'])
    return {'id': item_id, 'path': result['path']}

def api_trash_item(username, item_id, caller=AI_CALLER):
    caller.require('delete')
    with user_request_lock(username):
        conn = db()
        try: rel = item_path_for(conn, username, item_id)
        finally: conn.close()
        if rel == TEMPLATES_DIR: raise ApiError('forbidden', 'Der Ordner „Vorlagen“ kann nicht gelöscht werden')
        target = safe_user_dir(username).resolve() / rel
        if not target.exists() or target.is_symlink(): raise ApiError('not_found', 'Eintrag nicht gefunden')
        trash_item(username, rel, target.resolve(), caller)
    log_api_change(username, caller, 'trash', item_id, rel)
    return {'trashed': True}

def api_purge_trash(username, trash_id, confirm=False, caller=AI_CALLER):
    caller.require('delete')
    if confirm is not True:
        raise ApiError('confirmation_required', 'Endgültiges Löschen braucht die ausdrückliche Bestätigung des Nutzers')
    if not isinstance(trash_id, str) or not trash_id:
        raise ApiError('invalid', 'Papierkorb-Eintrag fehlt')
    with user_request_lock(username):
        purge_trash(username, trash_id, caller)
    log_api_change(username, caller, 'purge', None, trash_id)
    return {'deleted': True}


def move_item(user, data, caller=UI_CALLER):
    root=safe_user_dir(user).resolve()
    source_rel=Path(str(data.get('source','')))
    target_rel=Path(str(data.get('target','')))
    placement=str(data.get('placement',''))
    if placement not in ('before','after','inside','end'): raise ValueError('Ungültige Einfügeposition')
    parent_rel=Path(str(data.get('parent','')))
    if not source_rel.parts or source_rel.is_absolute() or target_rel.is_absolute() or parent_rel.is_absolute() or any(p in ('..','') for p in (*source_rel.parts,*target_rel.parts,*parent_rel.parts)):
        raise ValueError('Ungültiger Pfad')
    if source_rel.as_posix()==TEMPLATES_DIR: raise ValueError('Der Ordner „Vorlagen“ kann nicht verschoben oder umbenannt werden')
    if placement=='before' and target_rel.as_posix()==TEMPLATES_DIR: raise ValueError('Oberhalb des Ordners „Vorlagen“ kann nichts eingefügt werden')
    require_own_archive(user, source_rel.as_posix())
    if target_rel.parts: require_own_archive(user, target_rel.as_posix())
    source=(root/source_rel).resolve()
    target=(root/target_rel).resolve() if target_rel.parts else root
    if not source.is_relative_to(root) or not target.is_relative_to(root): raise ValueError('Ungültiger Pfad')
    if not source.exists() or not (source.is_dir() or (source.is_file() and source.suffix.lower()=='.md')):
        raise ValueError('Quelle ist keine Markdown-Datei oder kein Ordner')
    if placement=='end':
        destination_parent=(root/parent_rel).resolve()
        if not destination_parent.is_relative_to(root) or not destination_parent.is_dir(): raise ValueError('Zielordner nicht gefunden')
    elif not target.exists(): raise ValueError('Ziel nicht gefunden')
    elif placement=='inside':
        if not target.is_dir(): raise ValueError('Dateien können nur in einen Ordner verschoben werden')
        destination_parent=target
    elif placement in ('before','after'):
        destination_parent=target.parent
    requested_name=data.get('name')
    if requested_name is None:
        destination_name=source.name
    else:
        destination_name=str(requested_name).strip()
        if not destination_name or destination_name in ('.','..') or '/' in destination_name or '\\' in destination_name:
            raise ValueError('Ungültiger Name')
        if source.is_file() and not destination_name.lower().endswith('.md'):
            destination_name += '.md'
    destination=(destination_parent/destination_name).resolve()
    if not destination.is_relative_to(root): raise ValueError('Ungültiges Ziel')
    if source.is_file() and destination.parent==root: raise ValueError('Notizen müssen in einem Archiv liegen')
    if source.is_dir() and destination.parent==root: check_archive_name(destination.name, original=source.name)
    if source.is_dir() and (destination==source or source in destination.parents): raise ValueError('Ein Ordner kann nicht in sich selbst verschoben werden')
    if destination==source: return {'moved':False,'path':source.relative_to(root).as_posix()}
    if destination.exists(): raise ValueError('Am Ziel existiert bereits ein Eintrag mit diesem Namen')
    destination_parent.mkdir(parents=True,exist_ok=True)
    old_prefix=source_rel.as_posix()
    new_prefix=destination.relative_to(root).as_posix()
    payload = {'path': old_prefix, 'to': new_prefix, 'caller': caller.name}
    EVENTS.emit_before('item.move', payload)
    source.rename(destination)
    updated_links=sorted(set(rewrite_links_after_move(root,old_prefix,new_prefix))|set(rewrite_wiki_links_after_move(root,old_prefix,new_prefix)))
    conn=db()
    try:
        rows=conn.execute('SELECT path FROM note_metadata WHERE username=? AND (path=? OR substr(path,1,?)=?)',
            (user,old_prefix,len(old_prefix)+1,old_prefix+'/')).fetchall()
        moving_paths={row['path'] for row in rows}
        staged=[]
        for index,row in enumerate(rows):
            old_path=row['path']
            suffix=old_path[len(old_prefix):]
            new_path=destination.relative_to(root).as_posix()+suffix
            if new_path not in moving_paths:
                conn.execute('DELETE FROM note_metadata WHERE username=? AND path=?',(user,new_path))
            temporary=f'.achates-move-{secrets.token_hex(8)}-{index}'
            conn.execute('UPDATE note_metadata SET path=? WHERE username=? AND path=?',(temporary,user,old_path))
            staged.append((temporary,new_path))
        for temporary,new_path in staged:
            conn.execute('UPDATE note_metadata SET path=? WHERE username=? AND path=?',(new_path,user,temporary))
        rebind_item_ids(conn,user,old_prefix,new_prefix)
        conn.commit()
    finally: conn.close()
    reconcile_vault(user)
    EVENTS.emit_after('item.move', payload)
    return {'moved':True,'path':new_prefix,'updated':updated_links}

def trash_item(user, rel, target, caller=UI_CALLER):
    kind = 'folder' if target.is_dir() else 'note'
    payload = {'path': rel, 'kind': kind, 'caller': caller.name}
    EVENTS.emit_before('item.trash', payload)
    if target.is_dir():
        conn=db()
        move_to_trash(conn,user,rel,target)
        conn.execute('DELETE FROM note_metadata WHERE username=? AND (path=? OR substr(path,1,?)=?)',(user,rel,len(rel)+1,rel+'/'))
        conn.commit(); conn.close()
    elif target.is_file() and target.suffix.lower() == '.md':
        conn = db()
        move_to_trash(conn, user, rel, target)
        conn.execute('DELETE FROM note_metadata WHERE username=? AND path=?', (user, rel))
        conn.execute('DELETE FROM image_uses WHERE username=? AND note_path=?', (user, rel))
        conn.execute('UPDATE image_assets SET needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=image_assets.username AND u.image_path=image_assets.path) THEN 1 ELSE 0 END WHERE username=?', (user,))
        conn.commit(); conn.close()
    else:
        raise ValueError('Nur Markdown-Dateien und Ordner können gelöscht werden')
    reconcile_vault(user)
    EVENTS.emit_after('item.trash', payload)

# Leser dürfen nur diese GET-Pfade aufrufen; alles andere ist dem Bearbeitungsmodus der Hauptuser vorbehalten.
READER_GET_PATHS = {'/api/session', '/api/tree', '/api/reconcile', '/api/note', '/api/note-version', '/api/search', '/api/backlinks', '/api/image', '/api/settings', '/api/help', '/api/help-image'}

def upload_extension(media_type, name):
    """Dateiendung eines Uploads. Video und Audio richten sich nach dem Dateinamen, weil mehrere Endungen denselben Medientyp teilen (mp4 und m4a); Bilder nach dem Medientyp."""
    suffix = Path(name).suffix.lower()
    if suffix in MEDIA_TYPES: return suffix
    return {value: key for key, value in IMAGE_TYPES.items()}.get(media_type)

def has_valid_signature(extension, raw):
    """Prüft den Dateianfang, damit nur Dateien mit dem angegebenen Format gespeichert werden."""
    if extension == '.png': return raw.startswith(b'\x89PNG\r\n\x1a\n')
    if extension in ('.jpg', '.jpeg'): return raw.startswith(b'\xff\xd8\xff')
    if extension == '.gif': return raw[:6] in (b'GIF87a', b'GIF89a')
    if extension == '.webp': return len(raw) >= 12 and raw[:4] == b'RIFF' and raw[8:12] == b'WEBP'
    if extension in ('.mp4', '.m4v', '.mov', '.m4a'): return len(raw) >= 12 and raw[4:8] == b'ftyp'
    if extension == '.webm': return raw.startswith(b'\x1a\x45\xdf\xa3')
    if extension == '.mp3': return raw.startswith(b'ID3') or (len(raw) >= 2 and raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0)
    if extension in ('.ogg', '.oga'): return raw.startswith(b'OggS')
    if extension == '.wav': return len(raw) >= 12 and raw[:4] == b'RIFF' and raw[8:12] == b'WAVE'
    if extension == '.flac': return raw.startswith(b'fLaC')
    if extension == '.pdf': return raw.startswith(b'%PDF-')
    return False

class Handler(BaseHTTPRequestHandler):
    server_version = 'achates/0.1'
    active_session_user = None
    def log_message(self, fmt, *args):
        print('%s - %s' % (self.address_string(), fmt % args))
    def end_headers(self):
        # Jede Antwort auf eine angemeldete Anfrage setzt die Sitzung neu auf eine volle Stunde Untätigkeit
        if self.active_session_user and urlparse(self.path).path not in IDLE_EXEMPT_PATHS:
            self.send_header('Set-Cookie', session_cookie(session_value(self.active_session_user), SESSION_IDLE_SECONDS))
        super().end_headers()
    def send_json(self, status, data, headers=None):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        if headers:
            for k,v in headers.items():
                for item in (v if isinstance(v, list) else [v]): self.send_header(k,item)
        self.end_headers(); self.wfile.write(raw)
    def body_json(self):
        length = int(self.headers.get('Content-Length','0'))
        if length > 1_500_000: raise ValueError('Anfrage ist zu groß')
        return json.loads(self.rfile.read(length) or b'{}')
    def current_user(self):
        jar = cookies.SimpleCookie(self.headers.get('Cookie',''))
        item = jar.get('achates_session')
        self.active_session_user = session_user(item.value) if item else None
        return self.active_session_user
    @serialize_user_requests
    def send_asset(self, target):
        """Liefert ein Bild oder Medium. Mit Range-Anfrage gibt es nur den angeforderten Teil, damit Videos und Audios gezielt vor- und zurückspringen können."""
        size = target.stat().st_size
        start, end, status = 0, size - 1, 200
        header = self.headers.get('Range', '')
        match = re.fullmatch(r'bytes=(\d*)-(\d*)', header.strip()) if header else None
        if match and size > 0 and (match.group(1) or match.group(2)):
            first, last = match.groups()
            if first == '':
                start = max(0, size - int(last))
            else:
                start = int(first)
                end = min(int(last), size - 1) if last else size - 1
            if start >= size or start > end:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header('Content-Type', ASSET_TYPES[target.suffix.lower()])
        self.send_header('Content-Length', str(length))
        self.send_header('Accept-Ranges', 'bytes')
        if status == 206: self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.send_header('Cache-Control', 'private, max-age=3600')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        with target.open('rb') as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(65536, remaining))
                if not chunk: break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def do_GET(self):
        path = urlparse(self.path).path
        user = self.current_user()
        if path == '/api/session':
            role = USERS[user]['role'] if user else ''
            return self.send_json(200, {'authenticated':bool(user),'username':user,'role':role,'readers':sorted(READERS) if role=='editor' else []})
        if not user:
            return self.send_json(401, {'error':'Anmeldung erforderlich'})
        if USERS[user]['role']=='reader' and path not in READER_GET_PATHS:
            return self.send_json(403, {'error':'Keine Berechtigung für diese Anfrage'})
        query = parse_qs(urlparse(self.path).query)
        read_scope = query.get('scope',[''])[0]=='read'
        try:
            if path == '/api/tree':
                # Ohne scope=read sieht ein Hauptuser nur seinen eigenen Vault (Bearbeitungsmodus).
                if USERS[user]['role']=='reader' and not read_scope:
                    return self.send_json(403, {'error':'Der Bearbeitungsmodus ist Hauptusern vorbehalten'})
                if USERS[user]['role']=='editor' and not read_scope:
                    return self.send_json(200, {'tree':scan_vault(user)})
                return self.send_json(200, {'tree':readable_tree(user)})
            if path == '/api/reconcile':
                owners = set(readable_archives(user).values()) | ({user} if user in EDITORS else set())
                for owner in sorted(owners):
                    with user_request_lock(owner): reconcile_vault(owner)
                return self.send_json(200, {'reconciled':True})
            if path == '/api/images':
                # Image uses are kept current by note saves and by /api/reconcile on workspace load,
                # so only the image inventory is refreshed here (unchanged files are not re-hashed).
                index_user_images(user)
                conn = db()
                rows = conn.execute('''SELECT a.path,a.original_name,a.mime,a.size,a.manual_added,CASE WHEN EXISTS (SELECT 1 FROM image_assets p JOIN image_uses u ON u.username=p.username AND u.image_path=p.path WHERE p.username=a.username AND p.sha256=a.sha256) THEN 1 ELSE 0 END AS needed,a.created,
                    (SELECT COUNT(*) FROM image_assets d WHERE d.username=a.username AND d.duplicate_of=a.path) AS duplicates,
                    (SELECT COUNT(*) FROM image_sources s WHERE s.username=a.username AND s.asset_path=a.path) AS sources
                    FROM image_assets a WHERE a.username=? AND a.duplicate_of IS NULL ORDER BY a.created DESC,a.original_name COLLATE NOCASE''', (user,)).fetchall()
                # Archive, in denen ein Medium verwendet wird (Duplikate zählen mit): der Archivfilter des Dialogs.
                usage = conn.execute('''SELECT p.path AS asset, u.note_path AS note FROM image_uses u
                    JOIN image_assets s ON s.username=u.username AND s.path=u.image_path
                    JOIN image_assets p ON p.username=u.username AND p.sha256=s.sha256
                    WHERE u.username=?''', (user,)).fetchall()
                conn.close()
                archives_by_asset = {}
                for row in usage:
                    archives_by_asset.setdefault(row['asset'], set()).add(archive_of(row['note']))
                return self.send_json(200, {'images':[{**dict(row), 'archives': sorted(archives_by_asset.get(row['path'], ()), key=str.casefold)} for row in rows]})
            if path == '/api/image':
                rel = parse_qs(urlparse(self.path).query).get('path',[''])[0]
                relative = Path(rel)
                if not rel or relative.is_absolute() or any(part in ('..','') for part in relative.parts) or len(relative.parts) != 2 or relative.parts[0] != '.images':
                    raise ValueError('Ungültiger Medien-Objekt-Pfad')
                target = None
                for owner in dict.fromkeys(([user] if user in EDITORS else []) + list(readable_archives(user).values())):
                    image_dir = safe_user_dir(owner).resolve() / '.images'
                    candidate = image_dir / relative.parts[1]
                    if image_dir.is_symlink() or candidate.is_symlink():
                        raise ValueError('Ungültiger Medien-Objekt-Pfad')
                    found = candidate.resolve()
                    if found.is_relative_to(image_dir.resolve()) and found.is_file() and found.suffix.lower() in ASSET_TYPES:
                        target = found
                        break
                if target is None:
                    return self.send_json(404, {'error':'Medien-Objekt nicht gefunden'})
                self.send_asset(target)
                return
            if path == '/api/help':
                # Alle Hilfeseiten in einer Antwort; ohne Anmeldung gibt es nichts (siehe oben: 401).
                manifest = json.loads((HELP_DIR / 'help.json').read_text(encoding='utf-8'))
                names = ['index.md'] + [page['file'] for page in manifest.get('pages', [])]
                pages = {}
                for name in dict.fromkeys(names):
                    if Path(name).name != name or Path(name).suffix.lower() != '.md': raise ValueError('Ungültige Hilfeseite')
                    if (HELP_DIR / name).is_file(): pages[name] = (HELP_DIR / name).read_text(encoding='utf-8')
                return self.send_json(200, {'manifest':manifest,'pages':pages})
            if path == '/api/help-image':
                rel = query.get('path',[''])[0]
                relative = Path(rel)
                if not rel or relative.is_absolute() or len(relative.parts) != 1 or relative.suffix.lower() not in IMAGE_TYPES:
                    raise ValueError('Ungültiger Hilfe-Bildpfad')
                target = (HELP_DIR / relative.name).resolve()
                if target.parent != HELP_DIR.resolve() or not target.is_file():
                    return self.send_json(404, {'error':'Bild nicht gefunden'})
                self.send_asset(target)
                return
            if path == '/api/note':
                rel = query.get('path',[''])[0]
                owner = owner_for_path(user, rel)
                if not owner: return self.send_json(404, {'error':'Notiz nicht gefunden'})
                target = safe_note_path(owner, rel)
                if not target.exists(): return self.send_json(404, {'error':'Notiz nicht gefunden'})
                stat = target.stat()
                version = f'{stat.st_mtime_ns}:{stat.st_ctime_ns}:{stat.st_size}'
                conn = db()
                try:
                    metadata = note_metadata_payload(ensure_note_metadata(conn, owner, rel, target))
                    conn.commit()
                finally: conn.close()
                content=normalize_ordered_list_numbers(target.read_text(encoding='utf-8'),editor_markers=True)
                return self.send_json(200, {'path':rel,'content':content,'metadata':metadata,'version':version})
            if path == '/api/note-version':
                rel = query.get('path',[''])[0]
                owner = owner_for_path(user, rel)
                if not owner: return self.send_json(404, {'error':'Notiz nicht gefunden'})
                target = safe_note_path(owner, rel)
                if not target.exists(): return self.send_json(404, {'error':'Notiz nicht gefunden'})
                return self.send_json(200, {'version':note_version(target)})
            if path == '/api/search':
                params=query
                q=params.get('q',[''])[0].strip()
                filters={key:params.get(key,[''])[0].strip() for key in ('title','status','description','tags')}
                title_filter=filters.pop('title')
                if not q and not title_filter and not any(filters.values()): return self.send_json(200, {'results':[]})
                expression=content_query_to_fts(q) if q else ''
                # Eigener Vault (Bearbeitungsmodus) oder die lesbaren Archive aller Hauptuser
                own_mode = USERS[user]['role']=='editor' and not read_scope
                readable = readable_archives(user)
                owners = [user] if own_mode else list(dict.fromkeys(readable.values()))
                results=[]
                for owner in owners:
                    for item in search_notes(owner, q, expression, filters, title_filter):
                        if not own_mode and readable.get(archive_of(item['path']))!=owner: continue
                        item['_owner']=owner
                        results.append(item)
                results.sort(key=lambda item:(str(Path(item['path']).parent).casefold(), item['title'].casefold(), item['path'].casefold()))
                page=results[:100]
                conn=db()
                try:
                    # Anfang jeder Trefferseite für die gerenderte Kachelvorschau; nur für die angezeigten Treffer.
                    for item in page:
                        indexed=conn.execute('SELECT substr(body,1,1500) AS head FROM note_index WHERE username=? AND path=?',(item.pop('_owner'),item['path'])).fetchone()
                        item['head']=indexed['head'] if indexed else ''
                finally: conn.close()
                for item in results[100:]: item.pop('_owner',None)
                return self.send_json(200, {'results':page, 'hasMore':len(results)>100})
            if path == '/api/trash':
                return self.send_json(200, {'items':trash_entries(user)})
            if path == '/api/backlinks':
                source_rel = query.get('path',[''])[0]
                owner = owner_for_path(user, source_rel)
                if not owner: return self.send_json(404, {'error':'Notiz nicht gefunden'})
                target = safe_note_path(owner, source_rel)
                rel = target.relative_to(safe_user_dir(owner).resolve()).as_posix()
                wanted = note_identity_keys(rel)
                readable = readable_archives(user)
                conn = db()
                try:
                    rows = conn.execute('SELECT i.path, COALESCE(NULLIF(m.title,\'\'), i.title) AS title, i.body FROM note_index i LEFT JOIN note_metadata m ON m.username=i.username AND m.path=i.path WHERE i.username=?', (owner,)).fetchall()
                finally: conn.close()
                results = [{'path':row['path'],'title':row['title'] or Path(row['path']).stem} for row in rows if row['path'] != rel and readable.get(archive_of(row['path']))==owner and wanted & note_link_keys(row['path'], row['body'])]
                results.sort(key=lambda item:item['title'].casefold())
                return self.send_json(200, {'results':results})
            if path == '/api/image-uses':
                rel = parse_qs(urlparse(self.path).query).get('path',[''])[0]
                relative = Path(rel)
                if not rel or relative.is_absolute() or any(part in ('..','') for part in relative.parts) or len(relative.parts) != 2 or relative.parts[0] != '.images':
                    raise ValueError('Ungültiger Medien-Objekt-Pfad')
                conn = db()
                try:
                    asset = conn.execute('SELECT sha256 FROM image_assets WHERE username=? AND path=?', (user, rel)).fetchone()
                    if not asset:
                        return self.send_json(404, {'error':'Medien-Objekt nicht gefunden'})
                    # Duplikate zählen mit: eine Notiz, die dieselbe Datei unter einem anderen Pfad nutzt, verwendet das Bild ebenfalls.
                    rows = conn.execute('''SELECT DISTINCT u.note_path AS path
                        FROM image_uses u
                        JOIN image_assets a ON a.username=u.username AND a.path=u.image_path
                        WHERE u.username=? AND a.sha256=?
                        ORDER BY u.note_path COLLATE NOCASE''', (user, asset['sha256'])).fetchall()
                finally: conn.close()
                return self.send_json(200, {'results':[{'path':row['path']} for row in rows]})
            if path == '/api/ai':
                # Schlüssel werden nie ausgegeben, nur ob einer hinterlegt ist.
                return self.send_json(200, ai_state(user))
            if path == '/api/ai/chat':
                return self.send_json(200, {'messages': ai_chat_messages(user)})
            if path == '/api/settings':
                return self.send_json(200, {'settings':archive_settings_overlay(user, settings_of(user))})
            return self.send_json(404, {'error':'Nicht gefunden'})
        except (ValueError, OSError, sqlite3.Error) as exc:
            return self.send_json(400, error_body(exc))
    def reader_forbidden(self, path):
        user = self.current_user()
        return bool(user and USERS[user]['role']=='reader' and path not in {'/api/login','/api/logout','/api/settings'})

    @serialize_user_requests
    def do_POST(self):
        path = urlparse(self.path).path
        if self.reader_forbidden(path): return self.send_json(403, {'error':'Keine Berechtigung für diese Anfrage'})
        if path == '/api/image/replace':
            user = self.current_user()
            if not user:
                return self.send_json(401, {'error':'Anmeldung erforderlich'})
            try:
                length = int(self.headers.get('Content-Length','0'))
                if length < 1 or length > 12 * 1024 * 1024:
                    return self.send_json(413, {'error':'Medien-Objekt muss kleiner als 12 MB sein'})
                media_type = self.headers.get('Content-Type','').split(';',1)[0].strip().lower()
                extension = {value:key for key,value in IMAGE_TYPES.items()}.get(media_type)
                if not extension:
                    return self.send_json(415, {'error':'Unterstützt werden PNG, JPEG, GIF und WebP'})
                raw = self.rfile.read(length)
                valid = (
                    extension == '.png' and raw.startswith(b'\x89PNG\r\n\x1a\n') or
                    extension in ('.jpg','.jpeg') and raw.startswith(b'\xff\xd8\xff') or
                    extension == '.gif' and raw[:6] in (b'GIF87a',b'GIF89a') or
                    extension == '.webp' and len(raw) >= 12 and raw[:4] == b'RIFF' and raw[8:12] == b'WEBP'
                )
                if len(raw) != length or not valid:
                    return self.send_json(415, {'error':'Die Datei ist kein gültiges Medien-Objekt des angegebenen Formats'})
                rel = parse_qs(urlparse(self.path).query).get('path',[''])[0]
                relative = Path(rel)
                root = safe_user_dir(user).resolve()
                image_dir = root / '.images'
                target = image_dir / relative.name
                if relative.is_absolute() or len(relative.parts) != 2 or relative.parts[0] != '.images' or relative.name in ('','.') or image_dir.is_symlink() or target.is_symlink():
                    raise ValueError('Ungültiger Medien-Objekt-Pfad')
                target = target.resolve()
                if not target.is_relative_to(image_dir.resolve()) or not target.is_file():
                    raise ValueError('Medien-Objekt nicht gefunden')
                index_user_images(user)
                sync_all_image_uses(user)
                conn = db()
                old = conn.execute('SELECT sha256,duplicate_of FROM image_assets WHERE username=? AND path=?',(user,rel)).fetchone()
                if not old:
                    conn.close()
                    return self.send_json(404, {'error':'Medien-Objekt nicht gefunden'})
                if old['duplicate_of']:
                    conn.close()
                    return self.send_json(409, {'error':'Bitte wähle das Original-Medien-Objekt aus dem Archiv aus'})
                original_name = Path(parse_qs(urlparse(self.path).query).get('name',['Bild'+extension])[0]).name or 'Bild'+extension
                digest = hashlib.sha256(raw).hexdigest()
                existing = conn.execute('SELECT path FROM image_assets WHERE username=? AND sha256=? AND path<>? AND duplicate_of IS NULL ORDER BY created,path LIMIT 1',(user,digest,rel)).fetchone()
                canonical = existing['path'] if existing else rel
                try:
                    target.write_bytes(raw)
                    conn.execute('BEGIN IMMEDIATE')
                    conn.execute('UPDATE image_assets SET sha256=?,mime=?,size=?,original_name=?,duplicate_of=?,manual_added=1,needed=CASE WHEN EXISTS (SELECT 1 FROM image_uses u WHERE u.username=? AND u.image_path=?) THEN 1 ELSE 0 END WHERE username=? AND path=?',
                                 (digest,media_type,len(raw),original_name,existing['path'] if existing else None,user,rel,user,rel))
                    old_remaining = conn.execute('SELECT path FROM image_assets WHERE username=? AND sha256=? AND path<>? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created,path LIMIT 1',(user,old['sha256'],rel)).fetchone()
                    if old_remaining:
                        conn.execute('UPDATE image_sources SET asset_path=? WHERE username=? AND sha256=?',(old_remaining['path'],user,old['sha256']))
                    else:
                        conn.execute('DELETE FROM image_sources WHERE username=? AND sha256=?',(user,old['sha256']))
                    conn.execute('UPDATE image_assets SET duplicate_of=? WHERE username=? AND sha256=? AND path<>?',(canonical,user,digest,canonical))
                    conn.execute('UPDATE image_assets SET duplicate_of=NULL WHERE username=? AND path=?',(user,canonical))
                    conn.execute('UPDATE image_sources SET asset_path=? WHERE username=? AND sha256=?',(canonical,user,digest))
                    conn.execute('INSERT OR IGNORE INTO image_sources(username,sha256,source_name,asset_path,uploaded) VALUES(?,?,?,?,?)',(user,digest,original_name,canonical,time.time()))
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
                finally:
                    conn.close()
                return self.send_json(200, {'path':rel,'name':original_name,'reused':bool(existing)})
            except (ValueError, OSError, sqlite3.Error) as exc:
                return self.send_json(400, error_body(exc))
        if path == '/api/image':
            user = self.current_user()
            if not user:
                return self.send_json(401, {'error':'Anmeldung erforderlich'})
            try:
                upload_query = parse_qs(urlparse(self.path).query)
                requested_name = upload_query.get('name',['Bild'])[0]
                media_type = self.headers.get('Content-Type','').split(';',1)[0].strip().lower()
                extension = upload_extension(media_type, requested_name)
                if not extension:
                    return self.send_json(415, {'error':'Unterstützt werden PNG, JPEG, GIF und WebP sowie MP4, WebM, MOV, MP3, M4A, OGG, WAV, FLAC und PDF'})
                is_media = extension in MEDIA_TYPES
                limit = MEDIA_UPLOAD_LIMIT if is_media else IMAGE_UPLOAD_LIMIT
                length = int(self.headers.get('Content-Length','0'))
                if length < 1 or length > limit:
                    return self.send_json(413, {'error':'Datei muss kleiner als 200 MB sein' if is_media else 'Medien-Objekt muss kleiner als 12 MB sein'})
                raw = self.rfile.read(length)
                if len(raw) != length:
                    return self.send_json(400, {'error':'Upload unvollständig'})
                if not has_valid_signature(extension, raw):
                    return self.send_json(415, {'error':'Die Datei ist kein gültiges Medium des angegebenen Formats' if is_media else 'Die Datei ist kein gültiges Medien-Objekt des angegebenen Formats'})
                root = safe_user_dir(user).resolve()
                image_dir = root / '.images'
                if image_dir.is_symlink():
                    raise ValueError('Der Medien-Objekt-Ordner ist ungültig')
                image_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
                index_user_images(user)
                manual_added = 1 if upload_query.get('manual',['0'])[0] == '1' else 0
                original_name = Path(requested_name).name or 'Bild'
                digest = hashlib.sha256(raw).hexdigest()
                conn = db()
                conn.execute('BEGIN IMMEDIATE')
                existing = conn.execute('SELECT path,duplicate_of,original_name FROM image_assets WHERE username=? AND sha256=? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created LIMIT 1', (user,digest)).fetchone()
                if existing:
                    asset_path = existing['duplicate_of'] or existing['path']
                    asset = conn.execute('SELECT path,original_name FROM image_assets WHERE username=? AND path=?', (user,asset_path)).fetchone()
                    asset_path = asset['path'] if asset else existing['path']
                    display_name = asset['original_name'] if asset else existing['original_name']
                    conn.execute('INSERT OR IGNORE INTO image_sources(username,sha256,source_name,asset_path,uploaded) VALUES(?,?,?,?,?)', (user,digest,original_name,asset_path,time.time()))
                    if manual_added:
                        conn.execute('UPDATE image_assets SET manual_added=1 WHERE username=? AND path=?',(user,asset_path))
                    conn.commit(); conn.close()
                    return self.send_json(200, {'path':asset_path,'name':display_name,'reused':True})
                stem = re.sub(r'[^A-Za-z0-9._-]+','-',Path(original_name).name.rsplit('.',1)[0]).strip('.-_')[:60] or 'Bild'
                filename = f'{stem}-{secrets.token_hex(6)}{extension}'
                target = image_dir / filename
                target.write_bytes(raw)
                asset_path = f'.images/{filename}'
                conn.execute('INSERT INTO image_assets(username,path,sha256,mime,size,original_name,duplicate_of,needed,manual_added,created) VALUES(?,?,?,?,?,?,NULL,0,?,?)', (user,asset_path,digest,ASSET_TYPES[extension],len(raw),original_name,manual_added,time.time()))
                conn.execute('INSERT OR IGNORE INTO image_sources(username,sha256,source_name,asset_path,uploaded) VALUES(?,?,?,?,?)', (user,digest,original_name,asset_path,time.time()))
                conn.commit(); conn.close()
                return self.send_json(201, {'path':asset_path,'name':original_name,'reused':False})
            except (ValueError, OSError) as exc:
                return self.send_json(400, error_body(exc))
        try: data=self.body_json()
        except Exception as exc: return self.send_json(400, error_body(exc))
        if path == '/api/login':
            username=str(data.get('username',''))
            password=str(data.get('password',''))
            user=USERS.get(username)
            # Gesperrte Konten werden nicht geprüft; die Antwort bleibt dieselbe, damit die Sperre nicht verrät, dass der Benutzername existiert
            locked=bool(user and login_locked(username))
            ok=bool(user and not locked and verify_password(password,user['salt'],user['digest']))
            # Der 2FA-Dialog erscheint nur nach richtigem Passwort, daher meldet der Fehler jeweils genau einen Schritt
            error='Benutzername oder Passwort ungültig'
            headers=[session_cookie(session_value(username), SESSION_IDLE_SECONDS)]
            if ok and user['totp']:
                jar = cookies.SimpleCookie(self.headers.get('Cookie',''))
                item = jar.get('achates_device')
                trusted=bool(item and trusted_device_user(item.value)==username)
                if not trusted:
                    code=str(data.get('code',''))
                    # Passwort stimmt, aber noch kein Code: der Client öffnet den 2FA-Dialog. Kein Cookie, kein Fehlversuch.
                    if not code: return self.send_json(200, {'totpRequired':True})
                    if not check_totp(user['secret'],code): ok=False; error='2FA-Code ungültig'
                    elif TRUSTED_DEVICE_SECONDS: headers.append(session_cookie(device_value(username), TRUSTED_DEVICE_SECONDS, 'achates_device'))
            if user and not locked: record_login(username, ok)
            if not ok: return self.send_json(401, {'error':error})
            role=USERS[username]['role']
            return self.send_json(200, {'authenticated':True,'username':username,'role':role,'readers':sorted(READERS) if role=='editor' else []}, {'Set-Cookie':headers})
        user=self.current_user()
        if not user: return self.send_json(401, {'error':'Anmeldung erforderlich'})
        try:
            if path == '/api/download':
                root=safe_user_dir(user).resolve()
                requested=data.get('paths')
                if not isinstance(requested,list) or not requested or len(requested)>500:
                    raise ValueError('Bitte wähle mindestens einen und höchstens 500 Einträge aus')
                selected=[]
                for value in requested:
                    rel=Path(str(value))
                    if not rel.parts or rel.is_absolute() or any(part in ('..','') or part.startswith('.') for part in rel.parts):
                        raise ValueError('Ungültiger Pfad')
                    current=root
                    for part in rel.parts:
                        current=current/part
                        if current.is_symlink():
                            raise ValueError('Symbolische Links können nicht heruntergeladen werden')
                    target=current.resolve()
                    if not target.is_relative_to(root) or not target.exists():
                        raise ValueError('Ein ausgewählter Eintrag wurde nicht gefunden')
                    if not target.is_dir() and (not target.is_file() or target.suffix.lower()!='.md'):
                        raise ValueError('Nur Markdown-Dateien und Ordner können heruntergeladen werden')
                    normalized=rel.as_posix()
                    if not any(normalized==old or normalized.startswith(old+'/') for old,_ in selected):
                        selected=[(old_path,old_target) for old_path,old_target in selected if not old_path.startswith(normalized+'/')]
                        selected.append((normalized,target))
                # contents: Notizen mit ungespeichertem oder vereinfachtem Text (Schlüssel = Pfad), ersetzen den Dateiinhalt im Download.
                overrides=data.get('contents') or {}
                if not isinstance(overrides,dict) or len(overrides)>500 or not all(isinstance(key,str) and isinstance(value,str) and len(value)<=2_000_000 for key,value in overrides.items()):
                    raise ValueError('Ungültiger Inhalt für den Download')
                single_note_images=[]
                if len(selected)==1 and selected[0][1].is_file():
                    rel,target=selected[0]
                    single_note_images=note_image_files(root,rel,target)
                    if not single_note_images:
                        filename=target.name
                        payload=overrides[rel].encode('utf-8') if rel in overrides else None
                        self.send_response(200)
                        self.send_header('Content-Type','text/markdown; charset=utf-8')
                        self.send_header('Content-Length',str(len(payload) if payload is not None else target.stat().st_size))
                        self.send_header('Content-Disposition',f"attachment; filename*=UTF-8''{quote(filename)}")
                        self.send_header('Cache-Control','no-store')
                        self.send_header('X-Content-Type-Options','nosniff')
                        self.end_headers()
                        if payload is not None:
                            self.wfile.write(payload)
                        else:
                            with target.open('rb') as stream:
                                shutil.copyfileobj(stream,self.wfile,1024*1024)
                        return
                with tempfile.SpooledTemporaryFile(max_size=16*1024*1024,mode='w+b') as archive_buffer:
                    used_root_names={Path(rel).parts[0].casefold() for rel,_ in selected}
                    image_folder='images'
                    folder_suffix=2
                    while image_folder.casefold() in used_root_names:
                        image_folder=f'images-{folder_suffix}'
                        folder_suffix+=1
                    with zipfile.ZipFile(archive_buffer,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
                        written_images=set()
                        def add_note_images(note_path,note_target,known_images=None):
                            image_files=known_images if known_images is not None else note_image_files(root,note_path,note_target)
                            archived_images={}
                            for image_path,image_target in image_files:
                                if image_path not in written_images:
                                    packaged_path=f'{image_folder}/{Path(image_path).name}'
                                    archive.write(image_target,packaged_path)
                                    written_images.add(image_path)
                                archived_images[image_path]=f'{image_folder}/{Path(image_path).name}'
                            return archived_images
                        def add_note(note_path,note_target,known_images=None):
                            archived_images=add_note_images(note_path,note_target,known_images)
                            if archived_images or note_path in overrides:
                                content=overrides[note_path] if note_path in overrides else note_target.read_text(encoding='utf-8')
                                archive.writestr(note_path,rewrite_note_image_links(note_path,content,archived_images) if archived_images else content)
                            else:
                                archive.write(note_target,note_path)
                        for rel,target in selected:
                            if target.is_file():
                                add_note(rel,target,single_note_images if len(selected)==1 else None)
                                continue
                            archive.writestr(rel.rstrip('/')+'/',b'')
                            for current,dirs,files in os.walk(target,followlinks=False):
                                current_path=Path(current)
                                dirs[:]=sorted(name for name in dirs if not name.startswith('.') and not (current_path/name).is_symlink())
                                relative_dir=current_path.relative_to(target)
                                for dirname in dirs:
                                    archive.writestr((Path(rel)/relative_dir/dirname).as_posix().rstrip('/')+'/',b'')
                                for filename in sorted(files):
                                    if filename.startswith('.'): continue
                                    file_path=current_path/filename
                                    if file_path.is_symlink() or not file_path.is_file(): continue
                                    archive_path=(Path(rel)/relative_dir/filename).as_posix()
                                    if file_path.suffix.lower()=='.md':
                                        add_note(archive_path,file_path)
                                    else:
                                        archive.write(file_path,archive_path)
                    archive_buffer.seek(0,os.SEEK_END)
                    archive_size=archive_buffer.tell()
                    archive_buffer.seek(0)
                    if len(selected)==1:
                        archive_name=Path(selected[0][0]).name or 'Archiv'
                        filename=f'{archive_name}.zip'
                    else:
                        filename='Achates-Auswahl.zip'
                    self.send_response(200)
                    self.send_header('Content-Type','application/zip')
                    self.send_header('Content-Length',str(archive_size))
                    self.send_header('Content-Disposition',f"attachment; filename*=UTF-8''{quote(filename)}")
                    self.send_header('Cache-Control','no-store')
                    self.send_header('X-Content-Type-Options','nosniff')
                    self.end_headers()
                    shutil.copyfileobj(archive_buffer,self.wfile,1024*1024)
                    return
            if path == '/api/note':
                return self.send_json(200, save_note(user, str(data.get('path','')), str(data.get('content',''))))
            if path == '/api/metadata':
                rel=str(data.get('path',''))
                require_own_archive(user,rel)
                target=safe_note_path(user,rel)
                if not target.is_file(): raise ValueError('Notiz nicht gefunden')
                title=str(data.get('title','')).strip()[:240]
                description=str(data.get('description','')).strip()[:2000]
                status=str(data.get('status','')).strip()[:80]
                raw_tags=data.get('tags',[])
                if not isinstance(raw_tags,list): raise ValueError('Tags müssen als Liste übergeben werden')
                tags=[]
                for value in raw_tags[:100]:
                    tag=str(value).strip()[:80]
                    if tag and tag not in tags: tags.append(tag)
                conn=db()
                try:
                    ensure_note_metadata(conn,user,rel,target)
                    conn.execute('UPDATE note_metadata SET title=?,description=?,status=?,tags=?,modified=? WHERE username=? AND path=?',
                        (title,description,status,json.dumps(tags,ensure_ascii=False),time.time(),user,rel))
                    row=conn.execute('SELECT * FROM note_metadata WHERE username=? AND path=?',(user,rel)).fetchone()
                    conn.commit()
                finally: conn.close()
                return self.send_json(200, {'metadata':note_metadata_payload(row)})
            if path == '/api/folder':
                rel=Path(str(data.get('path','')))
                if rel.is_absolute() or any(p in ('..','') for p in rel.parts): raise ValueError('Ungültiger Ordnerpfad')
                target=(safe_user_dir(user)/rel).resolve()
                if not target.is_relative_to(safe_user_dir(user).resolve()): raise ValueError('Ungültiger Ordnerpfad')
                if len(rel.parts)==1 and not target.exists(): check_archive_name(rel.parts[0])
                require_own_archive(user, rel.as_posix())
                target.mkdir(parents=True,exist_ok=True)
                return self.send_json(201, {'created':True})
            if path == '/api/copy':
                root=safe_user_dir(user).resolve()
                source_rel=Path(str(data.get('source','')))
                target_rel=Path(str(data.get('target','')))
                if not source_rel.parts or source_rel.is_absolute() or target_rel.is_absolute() or any(part in ('..','') for part in (*source_rel.parts,*target_rel.parts)):
                    raise ValueError('Ungültiger Pfad')
                require_own_archive(user, source_rel.as_posix())
                if target_rel.parts: require_own_archive(user, target_rel.as_posix())
                source_unresolved=root/source_rel
                target_unresolved=root/target_rel if target_rel.parts else root
                def path_has_symlink(relative):
                    current=root
                    for part in relative.parts:
                        current=current/part
                        if current.is_symlink(): return True
                    return False
                if path_has_symlink(source_rel) or path_has_symlink(target_rel):
                    raise ValueError('Symbolische Links können nicht kopiert werden')
                source=source_unresolved.resolve()
                destination_parent=target_unresolved.resolve()
                if not source.is_relative_to(root) or not destination_parent.is_relative_to(root): raise ValueError('Ungültiger Pfad')
                if not source.exists() or not (source.is_dir() or (source.is_file() and source.suffix.lower()=='.md')):
                    raise ValueError('Quelle ist keine Markdown-Datei oder kein Ordner')
                if not destination_parent.is_dir(): raise ValueError('Einfügen ist nur innerhalb eines Ordners möglich')
                if source.is_file() and destination_parent==root: raise ValueError('Notizen müssen in einem Archiv liegen')
                if source.is_dir() and (destination_parent==source or source in destination_parent.parents):
                    raise ValueError('Ein Ordner kann nicht in sich selbst oder einen Unterordner kopiert werden')
                if source.is_dir():
                    for current,dirs,files in os.walk(source,followlinks=False):
                        current_path=Path(current)
                        if current_path.is_symlink() or any((current_path/name).is_symlink() for name in (*dirs,*files)):
                            raise ValueError('Ordner mit symbolischen Links können nicht kopiert werden')
                original_name=source.name
                candidate=original_name
                if (destination_parent/candidate).exists():
                    base=source.stem if source.is_file() else source.name
                    suffix=source.suffix if source.is_file() else ''
                    candidate=f'{base} Kopie{suffix}'
                    number=2
                    while (destination_parent/candidate).exists():
                        candidate=f'{base} Kopie {number}{suffix}'
                        number+=1
                destination=destination_parent/candidate
                template=None
                utc_offset=data.get('utcOffset')
                zone=timezone(timedelta(minutes=-utc_offset)) if isinstance(utc_offset,int) and not isinstance(utc_offset,bool) and -1440<=utc_offset<=1440 else None
                try:
                    if source.is_dir(): shutil.copytree(source,destination,symlinks=False)
                    else: shutil.copy2(source,destination)
                    in_templates=destination.relative_to(root).parts[:1]==(TEMPLATES_DIR,)
                    if data.get('template') is True and source.is_file() and not in_templates:
                        template=apply_note_template(user,root,source,destination,zone)
                        destination=root/template['path']
                    reconcile_vault(user)
                except Exception:
                    if destination.is_dir(): shutil.rmtree(destination,ignore_errors=True)
                    else: destination.unlink(missing_ok=True)
                    raise
                if template: return self.send_json(201, {'copied':True,'path':template['path'],'cursor':template['cursor'],'filenameSet':template['filenameSet'],'metadata':template['metadata'],'icons':template['icons'],'warnings':template['warnings']})
                return self.send_json(201, {'copied':True,'path':destination.relative_to(root).as_posix()})
            if path == '/api/trash/restore':
                conn=db()
                try:
                    conn.execute('BEGIN IMMEDIATE')
                    restored=restore_from_trash(conn,user,str(data.get('id','')))
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
                finally:
                    conn.close()
                reconcile_vault(user)
                return self.send_json(200, {'restored':restored})
            if path == '/api/move':
                return self.send_json(200, move_item(user, data))
            if path == '/api/settings':
                settings=data.get('settings',{})
                if isinstance(settings,dict) and 'archiveReaders' in settings and user in EDITORS:
                    settings['archiveReaders']=clean_archive_readers(settings['archiveReaders'])
                conn=db()
                for key,value in settings.items():
                    conn.execute('INSERT INTO user_settings(username,key,value) VALUES(?,?,?) ON CONFLICT(username,key) DO UPDATE SET value=excluded.value',(user,str(key),json.dumps(value)))
                conn.commit(); conn.close()
                return self.send_json(200, {'saved':True})
            if path == '/api/ai/provider':
                return self.send_json(200, ai_save_provider(user, str(data.get('provider','')), data))
            if path == '/api/ai/models/refresh':
                return self.send_json(200, ai_refresh_models(user))
            if path == '/api/ai/access':
                return self.send_json(200, ai_save_access(user, data))
            if path == '/api/ai/active':
                return self.send_json(200, ai_set_active(user, str(data.get('provider',''))))
            if path == '/api/ai/chat':
                return self.send_json(200, {'messages': ai_send(user, data.get('message'))})
            if path == '/api/ai/chat/clear':
                return self.send_json(200, {'messages': ai_clear_chat(user)})
            if path == '/api/logout':
                # Manuelle Abmeldung entfernt auch das 2FA-Gerätecookie, damit der nächste Login wieder nach dem Code fragt
                return self.send_json(200, {'authenticated':False}, {'Set-Cookie':[session_cookie('', 0), session_cookie('', 0, 'achates_device')]})
            return self.send_json(404, {'error':'Nicht gefunden'})
        except (ValueError, OSError, sqlite3.Error) as exc:
            return self.send_json(400, error_body(exc))

    @serialize_user_requests
    def do_DELETE(self):
        path = urlparse(self.path).path
        if self.reader_forbidden(path): return self.send_json(403, {'error':'Keine Berechtigung für diese Anfrage'})
        user = self.current_user()
        if path == '/api/image':
            if not user:
                return self.send_json(401, {'error':'Anmeldung erforderlich'})
            try:
                rel = parse_qs(urlparse(self.path).query).get('path',[''])[0]
                relative = Path(rel)
                root = safe_user_dir(user).resolve()
                image_dir = root / '.images'
                if not rel or relative.is_absolute() or len(relative.parts) != 2 or relative.parts[0] != '.images' or '..' in relative.parts or image_dir.is_symlink():
                    raise ValueError('Ungültiger Medien-Objekt-Pfad')
                target = image_dir / relative.name
                if target.is_symlink():
                    raise ValueError('Symbolische Links können nicht gelöscht werden')
                target = target.resolve()
                if not target.is_relative_to(image_dir.resolve()) or not target.is_file():
                    return self.send_json(404, {'error':'Medien-Objekt nicht gefunden'})
                index_user_images(user)
                sync_all_image_uses(user)
                conn = db()
                row = conn.execute('SELECT sha256 FROM image_assets WHERE username=? AND path=?',(user,rel)).fetchone()
                if not row:
                    conn.close()
                    return self.send_json(404, {'error':'Medien-Objekt nicht gefunden'})
                used = conn.execute('SELECT 1 FROM image_uses u JOIN image_assets a ON a.username=u.username AND a.path=u.image_path WHERE u.username=? AND a.sha256=? LIMIT 1',(user,row['sha256'])).fetchone()
                if used:
                    conn.close()
                    return self.send_json(409, {'error':'Dieses Medien-Objekt wird noch in mindestens einer Notiz verwendet'})
                target.unlink()
                conn.execute('BEGIN IMMEDIATE')
                conn.execute('DELETE FROM image_assets WHERE username=? AND path=?',(user,rel))
                remaining = conn.execute('SELECT path FROM image_assets WHERE username=? AND sha256=? ORDER BY CASE WHEN duplicate_of IS NULL THEN 0 ELSE 1 END,created,path',(user,row['sha256'])).fetchall()
                if remaining:
                    canonical = remaining[0]['path']
                    conn.execute('UPDATE image_assets SET duplicate_of=NULL WHERE username=? AND path=?',(user,canonical))
                    conn.execute('UPDATE image_assets SET duplicate_of=? WHERE username=? AND sha256=? AND path<>?',(canonical,user,row['sha256'],canonical))
                    conn.execute('UPDATE image_sources SET asset_path=? WHERE username=? AND sha256=?',(canonical,user,row['sha256']))
                else:
                    conn.execute('DELETE FROM image_sources WHERE username=? AND sha256=?',(user,row['sha256']))
                conn.commit(); conn.close()
                return self.send_json(200, {'deleted':True})
            except (ValueError, OSError, sqlite3.Error) as exc:
                return self.send_json(400, error_body(exc))
        if not user:
            return self.send_json(401, {'error':'Anmeldung erforderlich'})
        if path == '/api/trash':
            try:
                query = parse_qs(urlparse(self.path).query)
                if query.get('all',['0'])[0] == '1': purge_trash(user)
                else: purge_trash(user, query.get('id',[''])[0])
                return self.send_json(200, {'deleted':True})
            except (ValueError, OSError) as exc:
                return self.send_json(400, error_body(exc))
        if path != '/api/item':
            return self.send_json(404, {'error':'Nicht gefunden'})
        try:
            rel = parse_qs(urlparse(self.path).query).get('path',[''])[0]
            relative = Path(rel)
            root = safe_user_dir(user).resolve()
            candidate = root / relative
            if not rel or relative.is_absolute() or any(part in ('..','') for part in relative.parts):
                raise ValueError('Ungültiger Pfad')
            if relative.as_posix() == TEMPLATES_DIR:
                raise ValueError('Der Ordner „Vorlagen“ kann nicht gelöscht werden')
            require_own_archive(user, relative.as_posix())
            if candidate.is_symlink():
                raise ValueError('Symbolische Links können nicht gelöscht werden')
            target = candidate.resolve()
            if target == root or not target.is_relative_to(root):
                raise ValueError('Ungültiger Pfad')
            if not target.exists():
                return self.send_json(404, {'error':'Eintrag nicht gefunden'})
            trash_item(user, rel, target)
            return self.send_json(200, {'deleted':True})
        except (ValueError, OSError, sqlite3.Error) as exc:
            return self.send_json(400, error_body(exc))

if __name__ == '__main__':
    conn=db()
    conn.execute("UPDATE note_metadata SET status='Überarbeitung' WHERE status IN ('In Arbeit','Wartet')")
    conn.execute("UPDATE note_metadata SET status='Freigegeben' WHERE status='Fertig'")
    conn.commit(); conn.close()
    ThreadingHTTPServer(('0.0.0.0',8000),Handler).serve_forever()
