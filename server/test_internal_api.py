"""Tests der internen API (stabile IDs, Berechtigungen, Ereignisse, Papierkorb).

Ausführen aus server/: python -m unittest test_internal_api
"""
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

_TMP = tempfile.mkdtemp(prefix='achates-test-')
os.environ['ACHATES_VAULT_DIR'] = str(Path(_TMP) / 'vault')
os.environ['ACHATES_INDEX_DB'] = str(Path(_TMP) / 'db.sqlite3')
os.environ.setdefault('ACHATES_SESSION_SECRET', 'x' * 40)
os.environ['ACHATES_USERS_FILE'] = str(Path(_TMP) / 'users.yml')  # nicht vorhanden: ACHATES_USER greift
os.environ.setdefault('ACHATES_USER', 'tester:c2FsdA:aGFzaA:false:')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server as s  # noqa: E402

WRITER = s.register_plugin('Test-Plugin', ('read', 'write', 'delete'))


class InternalApiTest(unittest.TestCase):
    def setUp(self):
        self.user = self.id().split('.')[-1]
        (s.VAULT / self.user / 'Archiv').mkdir(parents=True, exist_ok=True)
        self.root = s.VAULT / self.user

    def tearDown(self):
        s.EVENTS.off('Test-Cancel')
        s.EVENTS.off('Test-Failing')
        s.EVENTS.off(WRITER.name)

    def folder_id(self, path):
        return next(i['id'] for i in s.api_list(self.user, WRITER) if i['path'] == path and i['kind'] == 'folder')

    def test_create_read_and_stable_id(self):
        created = s.api_create_note(self.user, 'Archiv/Notiz', '# Titel\nText', WRITER)
        self.assertIsInstance(created['id'], int)
        note = s.api_get_note(self.user, created['id'], WRITER)
        self.assertEqual(note['path'], 'Archiv/Notiz.md')
        self.assertIn('Text', note['content'])

    def test_read_only_caller_cannot_write(self):
        with self.assertRaises(s.ApiError) as ctx:
            s.api_create_note(self.user, 'Archiv/Nein', 'x', s.AI_CALLER)
        self.assertEqual(ctx.exception.code, 'forbidden')
        self.assertFalse((self.root / 'Archiv' / 'Nein.md').exists())

    def test_create_existing_note_conflicts(self):
        s.api_create_note(self.user, 'Archiv/Doppelt', 'eins', WRITER)
        with self.assertRaises(s.ApiError) as ctx:
            s.api_create_note(self.user, 'Archiv/Doppelt', 'zwei', WRITER)
        self.assertEqual(ctx.exception.code, 'conflict')

    def test_update_checks_version(self):
        created = s.api_create_note(self.user, 'Archiv/Version', 'alt', WRITER)
        first = s.api_get_note(self.user, created['id'], WRITER)['version']
        updated = s.api_update_note(self.user, created['id'], 'neu', first, WRITER)
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['content'], 'neu')
        with self.assertRaises(s.ApiError) as ctx:
            s.api_update_note(self.user, created['id'], 'veraltet', first, WRITER)
        self.assertEqual(ctx.exception.code, 'conflict')
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['content'], 'neu')
        self.assertEqual(updated['version'], s.api_get_note(self.user, created['id'], WRITER)['version'])

    def test_move_note_keeps_id(self):
        (self.root / 'Ziel').mkdir()
        created = s.api_create_note(self.user, 'Archiv/Wandern', 'x', WRITER)
        moved = s.api_move_item(self.user, created['id'], self.folder_id('Ziel'), WRITER)
        self.assertEqual(moved['path'], 'Ziel/Wandern.md')
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['path'], 'Ziel/Wandern.md')

    def test_move_folder_keeps_child_ids(self):
        (self.root / 'Quelle' / 'Tief').mkdir(parents=True)
        (self.root / 'Ziel').mkdir()
        child = s.api_create_note(self.user, 'Quelle/Tief/Kind', 'x', WRITER)
        s.api_move_item(self.user, self.folder_id('Quelle'), self.folder_id('Ziel'), WRITER)
        self.assertEqual(s.api_get_note(self.user, child['id'], WRITER)['path'], 'Ziel/Quelle/Tief/Kind.md')

    def test_trash_and_restore_keeps_id(self):
        created = s.api_create_note(self.user, 'Archiv/Papier', 'x', WRITER)
        s.api_trash_item(self.user, created['id'], WRITER)
        with self.assertRaises(s.ApiError) as ctx:
            s.api_get_note(self.user, created['id'], WRITER)
        self.assertEqual(ctx.exception.code, 'not_found')
        entry = next(e for e in s.api_list_trash(self.user, WRITER) if e['path'] == 'Archiv/Papier.md')
        conn = s.db()
        try:
            s.restore_from_trash(conn, self.user, entry['id'])
            conn.commit()
        finally:
            conn.close()
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['path'], 'Archiv/Papier.md')

    def test_purge_requires_confirmation(self):
        created = s.api_create_note(self.user, 'Archiv/Weg', 'x', WRITER)
        s.api_trash_item(self.user, created['id'], WRITER)
        entry = s.api_list_trash(self.user, WRITER)[0]
        with self.assertRaises(s.ApiError) as ctx:
            s.api_purge_trash(self.user, entry['id'], False, WRITER)
        self.assertEqual(ctx.exception.code, 'confirmation_required')
        self.assertTrue(any(e['id'] == entry['id'] for e in s.api_list_trash(self.user, WRITER)))
        s.api_purge_trash(self.user, entry['id'], True, WRITER)
        self.assertEqual(s.api_list_trash(self.user, WRITER), [])

    def test_purge_without_entry_id_is_refused(self):
        with self.assertRaises(s.ApiError):
            s.api_purge_trash(self.user, '', True, WRITER)
        created = s.api_create_note(self.user, 'Archiv/Bleibt', 'x', WRITER)
        self.assertTrue(s.safe_note_path(self.user, 'Archiv/Bleibt.md').exists())
        self.assertTrue(created['id'])

    def test_cancelled_create_writes_nothing(self):
        s.EVENTS.on('note.save', lambda payload: False, 'Test-Cancel')
        with self.assertRaises(s.ApiError) as ctx:
            s.api_create_note(self.user, 'Archiv/Abgebrochen', 'x', WRITER)
        self.assertEqual(ctx.exception.code, 'cancelled')
        self.assertFalse((self.root / 'Archiv' / 'Abgebrochen.md').exists())

    def test_cancelled_move_keeps_path_and_id(self):
        (self.root / 'Ziel').mkdir()
        created = s.api_create_note(self.user, 'Archiv/Bleibt-Hier', 'x', WRITER)
        s.EVENTS.on('item.move', lambda payload: False, 'Test-Cancel')
        with self.assertRaises(s.ApiError):
            s.api_move_item(self.user, created['id'], self.folder_id('Ziel'), WRITER)
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['path'], 'Archiv/Bleibt-Hier.md')

    def test_cancelled_trash_keeps_note(self):
        created = s.api_create_note(self.user, 'Archiv/Behalten', 'x', WRITER)
        s.EVENTS.on('item.trash', lambda payload: False, 'Test-Cancel')
        with self.assertRaises(s.ApiError):
            s.api_trash_item(self.user, created['id'], WRITER)
        self.assertEqual(s.api_get_note(self.user, created['id'], WRITER)['path'], 'Archiv/Behalten.md')

    def test_failing_before_handler_aborts_the_write(self):
        def broken(payload):
            raise RuntimeError('kaputt')
        s.EVENTS.on('note.save', broken, 'Test-Failing')
        with self.assertRaises(s.ApiError) as ctx:
            s.api_create_note(self.user, 'Archiv/Abbruch', 'x', WRITER)
        self.assertEqual(ctx.exception.code, 'cancelled')
        self.assertFalse((self.root / 'Archiv' / 'Abbruch.md').exists())

    def test_failing_after_handler_does_not_fail_the_write(self):
        def broken_after(payload):
            if payload['phase'] == 'after': raise RuntimeError('kaputt')
        s.EVENTS.on('note.save', broken_after, 'Test-Failing')
        created = s.api_create_note(self.user, 'Archiv/Trotzdem', 'x', WRITER)
        self.assertTrue((self.root / 'Archiv' / 'Trotzdem.md').exists())
        self.assertTrue(created['id'])

    def test_events_receive_payload(self):
        seen = []
        s.EVENTS.on('note.save', lambda payload: seen.append(dict(payload)), 'Test-Cancel')
        s.api_create_note(self.user, 'Archiv/Ereignis', 'x', WRITER)
        self.assertEqual(seen[0]['path'], 'Archiv/Ereignis.md')
        self.assertEqual(seen[0]['caller'], 'Test-Plugin')
        self.assertTrue(seen[0]['created'])

    def test_api_changes_are_logged_for_non_ui_callers(self):
        s.api_create_note(self.user, 'Archiv/Protokoll', 'x', WRITER)
        s.api_create_note(self.user, 'Archiv/Oberflaeche', 'x', s.UI_CALLER)
        conn = s.db()
        try:
            rows = conn.execute('SELECT caller,action,path FROM api_changes WHERE username=?', (self.user,)).fetchall()
        finally:
            conn.close()
        self.assertEqual([tuple(r) for r in rows], [('Test-Plugin', 'create', 'Archiv/Protokoll.md')])

    def test_ids_are_unique_per_user(self):
        a = s.api_create_note(self.user, 'Archiv/Eins', 'x', WRITER)
        b = s.api_create_note(self.user, 'Archiv/Zwei', 'x', WRITER)
        self.assertNotEqual(a['id'], b['id'])
        conn = s.db()
        try:
            count = conn.execute('SELECT COUNT(*) FROM item_ids WHERE username=?', (self.user,)).fetchone()[0]
        finally:
            conn.close()
        self.assertGreaterEqual(count, 2)


class AiToolTest(unittest.TestCase):
    def setUp(self):
        self.user = self.id().split('.')[-1]
        (s.VAULT / self.user / 'Archiv').mkdir(parents=True, exist_ok=True)
        self.root = s.VAULT / self.user

    def tools(self, caller, files=True, database=True):
        return {spec['name'] for spec in s.ai_tool_specs(caller, files, database)}

    def test_default_ai_is_read_only(self):
        conn = s.db()
        try:
            write, delete = s.ai_write_flags(conn.execute('SELECT write_access,delete_access FROM ai_settings WHERE username=?', (self.user,)).fetchone())
        finally:
            conn.close()
        self.assertEqual((write, delete), (False, False))
        caller = s.ai_caller(write, delete, True)
        names = self.tools(caller)
        self.assertIn('notiz_lesen', names)
        self.assertNotIn('notiz_erstellen', names)
        self.assertNotIn('in_papierkorb_verschieben', names)

    def test_specs_follow_permissions_and_access(self):
        caller = s.ai_caller(True, False, True)
        names = self.tools(caller, files=False, database=True)
        self.assertIn('notizen_auflisten', names)
        self.assertIn('notiz_erstellen', names)
        self.assertNotIn('notiz_lesen', names)
        self.assertNotIn('notizen_suchen', names)
        self.assertNotIn('in_papierkorb_verschieben', names)

    def test_create_and_update_through_tools(self):
        caller = s.ai_caller(True, True, True)
        run = lambda name, args: s.ai_run_tool(name, args, self.user, caller, True, True)
        created = run('notiz_erstellen', {'pfad': 'Archiv/KI-Notiz', 'inhalt': '# Hallo\nText'})
        self.assertIn('Notiz angelegt', created)
        self.assertTrue((self.root / 'Archiv' / 'KI-Notiz.md').exists())
        listing = run('notizen_auflisten', {})
        note_id = next(line.split(' | ')[0] for line in listing.splitlines() if line.endswith('Archiv/KI-Notiz.md'))
        read = run('notiz_lesen', {'id': note_id})
        version = next(line.split(': ', 1)[1] for line in read.splitlines() if line.startswith('Version: '))
        self.assertIn('Text', read)
        self.assertIn('geändert', run('notiz_aendern', {'id': note_id, 'inhalt': 'neu', 'version': version}))
        self.assertIn('Fehler', run('notiz_aendern', {'id': note_id, 'inhalt': 'veraltet', 'version': version}))
        self.assertEqual((self.root / 'Archiv' / 'KI-Notiz.md').read_text(encoding='utf-8'), 'neu')
        self.assertIn('In den Papierkorb', run('in_papierkorb_verschieben', {'id': note_id}))
        self.assertFalse((self.root / 'Archiv' / 'KI-Notiz.md').exists())

    def test_unavailable_tool_is_refused(self):
        caller = s.ai_caller(False, False, True)
        result = s.ai_run_tool('notiz_erstellen', {'pfad': 'Archiv/Nein', 'inhalt': 'x'}, self.user, caller, True, True)
        self.assertIn('nicht freigegeben', result)
        self.assertFalse((self.root / 'Archiv' / 'Nein.md').exists())

    def test_search_tool_finds_note(self):
        s.api_create_note(self.user, 'Archiv/Suchbar', 'Eindeutigeswort xyzzy', s.register_plugin('Setup', ('write',)))
        caller = s.ai_caller(False, False, True)
        result = s.ai_run_tool('notizen_suchen', {'anfrage': 'xyzzy'}, self.user, caller, True, True)
        self.assertIn('Archiv/Suchbar.md', result)

    def test_adapters_send_the_given_tools(self):
        class Captured(Exception):
            pass
        tools = s.ai_tool_specs(s.ai_caller(True, False, True), True, True)
        original = s.ai_http_json
        bodies = []
        def capture(url, headers, body, label, timeout=180):
            bodies.append(body)
            raise Captured()
        s.ai_http_json = capture
        try:
            for adapter in (s.ai_call_claude, s.ai_call_openai, s.ai_call_gemini, s.ai_call_mistral):
                with self.assertRaises(Captured):
                    adapter('key', 'model', 'system', [{'role': 'user', 'content': 'hi'}], lambda n, a: '', tools)
        finally:
            s.ai_http_json = original
        claude, openai, gemini, mistral = bodies
        self.assertIn('notiz_erstellen', [t['name'] for t in claude['tools']])
        self.assertIn('notiz_erstellen', [t['name'] for t in openai['tools']])
        declarations = gemini['tools'][0]['functionDeclarations']
        create = next(d for d in declarations if d['name'] == 'notiz_erstellen')
        self.assertEqual(create['parameters']['type'], 'OBJECT')
        self.assertEqual(create['parameters']['properties']['inhalt']['type'], 'STRING')
        self.assertIn('notiz_erstellen', [t['function']['name'] for t in mistral['tools']])
        self.assertNotIn('in_papierkorb_verschieben', [d['name'] for d in declarations])


if __name__ == '__main__':
    unittest.main()
