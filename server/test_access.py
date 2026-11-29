"""Tests für users.yml, den Notzugang ACHATES_USER, Archivnamen und Leserechte.

Ausführen aus server/: python -m unittest test_access
"""
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

_TMP = tempfile.mkdtemp(prefix='achates-access-')
os.environ['ACHATES_VAULT_DIR'] = str(Path(_TMP) / 'vault')
os.environ['ACHATES_INDEX_DB'] = str(Path(_TMP) / 'db.sqlite3')
os.environ.setdefault('ACHATES_SESSION_SECRET', 'x' * 40)
os.environ.setdefault('ACHATES_USER', 'tester:c2FsdA:aGFzaA:false:')
os.environ['ACHATES_USERS_FILE'] = str(Path(_TMP) / 'users.yml')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server as s  # noqa: E402

USERS = {
    'ed1': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'editor'},
    'ed2': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'editor'},
    'rd1': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'reader'},
    'rd2': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'reader'},
}


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')


class UsersFileTest(unittest.TestCase):
    def test_groups_give_roles(self):
        path = Path(_TMP) / 'groups.yml'
        write(path, 'editor:\n  joerg:\n    salt: abc\n    digest: def\n    totp: true\n    totp_secret: JBSWY3DPEHPK3PXP\n'
                    'reader:\n  anna:\n    salt: abc\n    digest: def\n    totp: false\n')
        original = s.USERS_FILE
        s.USERS_FILE = path
        try:
            users = s.load_users()
        finally:
            s.USERS_FILE = original
        self.assertEqual(users['joerg']['role'], 'editor')
        self.assertTrue(users['joerg']['totp'])
        self.assertEqual(users['joerg']['secret'], 'JBSWY3DPEHPK3PXP')
        self.assertEqual(users['anna']['role'], 'reader')

    def test_inactive_user_is_not_loaded(self):
        path = Path(_TMP) / 'inactive.yml'
        write(path, 'editor:\n  joerg:\n    salt: abc\n    digest: def\n    totp: false\n    active: true\n'
                    '  alt:\n    salt: abc\n    digest: def\n    totp: false\n    active: false\n'
                    'reader:\n  anna:\n    salt: abc\n    digest: def\n    totp: false\n    active: false\n')
        original = s.USERS_FILE
        s.USERS_FILE = path
        try:
            users = s.users_from_file(path)
        finally:
            s.USERS_FILE = original
        self.assertEqual(set(users), {'joerg'})

    def test_broken_file_uses_backdoor(self):
        path = Path(_TMP) / 'broken.yml'
        write(path, 'editor: [unvollständig\n')
        original = s.USERS_FILE
        s.USERS_FILE = path
        try:
            users = s.load_users()
        finally:
            s.USERS_FILE = original
        self.assertEqual(users, {'tester': {'salt': 'c2FsdA', 'digest': 'aGFzaA', 'totp': False, 'secret': '', 'role': 'editor'}})

    def test_missing_file_without_backdoor_refuses_to_start(self):
        original_file, original_env = s.USERS_FILE, os.environ.pop('ACHATES_USER')
        s.USERS_FILE = Path(_TMP) / 'fehlt.yml'
        try:
            with self.assertRaises(RuntimeError):
                s.load_users()
        finally:
            s.USERS_FILE = original_file
            os.environ['ACHATES_USER'] = original_env


class ArchiveAccessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.saved = (s.USERS, s.EDITORS, s.READERS)
        s.USERS = USERS
        s.EDITORS = {'ed1', 'ed2'}
        s.READERS = {'rd1', 'rd2'}
        vault = s.VAULT
        write(vault / 'ed1' / 'Public' / 'Seite.md', '# Seite\n')
        write(vault / 'ed1' / 'Privat' / 'Geheim.md', '# Geheim\n')
        write(vault / 'ed1' / 'Vorlagen' / 'Vorlage.md', '# Vorlage\n')
        write(vault / 'ed2' / 'Anderes' / 'Notiz.md', '# Notiz\n')
        conn = s.db()
        conn.execute("INSERT OR REPLACE INTO user_settings(username,key,value) VALUES('ed1','archiveReaders',?)",
                     (json.dumps({'Public': ['rd1']}),))
        conn.execute("INSERT OR REPLACE INTO user_settings(username,key,value) VALUES('ed1','folderTitles',?)",
                     (json.dumps({'Public': 'Öffentlich', 'Privat': 'Geheim'}),))
        conn.commit()
        conn.close()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), s.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        s.USERS, s.EDITORS, s.READERS = cls.saved

    def request(self, method, path, login=None, body=None):
        headers = {}
        if login:
            headers['Cookie'] = 'achates_session=' + s.session_value(login)
        data = None
        if body is not None:
            data = json.dumps(body)
            headers['Content-Type'] = 'application/json'
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        connection.request(method, path, body=data, headers=headers)
        response = connection.getresponse()
        payload = json.loads(response.read() or b'{}')
        connection.close()
        return response.status, payload

    def test_readable_archives(self):
        self.assertEqual(s.readable_archives('rd1'), {'Public': 'ed1'})
        self.assertEqual(s.readable_archives('rd2'), {})
        self.assertEqual(set(s.readable_archives('ed2')), {'Public', 'Privat', 'Anderes'})

    def test_reader_tree_and_paths(self):
        self.assertEqual([item['name'] for item in s.readable_tree('rd1')], ['Public'])
        self.assertEqual(s.owner_for_path('rd1', 'Public/Seite.md'), 'ed1')
        self.assertIsNone(s.owner_for_path('rd1', 'Privat/Geheim.md'))

    def test_archive_names_are_unique_and_not_edit(self):
        with self.assertRaises(ValueError):
            s.check_archive_name('edit')
        with self.assertRaises(ValueError):
            s.check_archive_name('Anderes')  # gehört ed2
        with self.assertRaises(ValueError):
            s.check_archive_name('public')  # Groß-/Kleinschreibung zählt nicht
        self.assertEqual(s.check_archive_name('Public', original='Public'), 'Public')
        self.assertEqual(s.check_archive_name('Neu'), 'Neu')

    def test_writes_stay_in_own_vault(self):
        with self.assertRaises(ValueError):
            s.require_own_archive('ed1', 'Anderes/Notiz.md')
        s.require_own_archive('ed2', 'Anderes/Notiz.md')

    def test_settings_overlay_hides_foreign_and_grants(self):
        own = s.settings_of('ed1')
        reader_view = s.archive_settings_overlay('rd1', s.settings_of('rd1'))
        self.assertEqual(reader_view.get('folderTitles'), {'Public': 'Öffentlich'})
        self.assertNotIn('archiveReaders', reader_view)
        editor_view = s.archive_settings_overlay('ed1', own)
        self.assertEqual(editor_view['archiveReaders'], {'Public': ['rd1']})

    def test_search_covers_owner_vault(self):
        filters = {'status': '', 'description': '', 'tags': ''}
        paths = {item['path'] for item in s.search_notes('ed1', '', '', filters, '')}
        self.assertIn('Public/Seite.md', paths)
        self.assertIn('Privat/Geheim.md', paths)

    def test_session_reports_role_and_readers(self):
        status, payload = self.request('GET', '/api/session', login='ed1')
        self.assertEqual(payload['role'], 'editor')
        self.assertEqual(payload['readers'], ['rd1', 'rd2'])
        status, payload = self.request('GET', '/api/session', login='rd1')
        self.assertEqual((payload['role'], payload['readers']), ('reader', []))

    def test_reader_gets_only_granted_archive(self):
        status, payload = self.request('GET', '/api/tree?scope=read', login='rd1')
        self.assertEqual(status, 200)
        self.assertEqual([item['name'] for item in payload['tree']], ['Public'])
        status, payload = self.request('GET', '/api/note?path=Public/Seite.md', login='rd1')
        self.assertEqual(status, 200)
        self.assertIn('Seite', payload['content'])
        status, _ = self.request('GET', '/api/note?path=Privat/Geheim.md', login='rd1')
        self.assertEqual(status, 404)

    def test_reader_cannot_write_or_use_editor_routes(self):
        status, _ = self.request('POST', '/api/note', login='rd1', body={'path': 'Public/Neu.md', 'content': 'x'})
        self.assertEqual(status, 403)
        status, _ = self.request('DELETE', '/api/item?path=Public', login='rd1')
        self.assertEqual(status, 403)
        status, _ = self.request('GET', '/api/ai', login='rd1')
        self.assertEqual(status, 403)
        status, _ = self.request('GET', '/api/trash', login='rd1')
        self.assertEqual(status, 403)
        self.assertFalse((s.VAULT / 'ed1' / 'Public' / 'Neu.md').exists())

    def test_editor_edit_tree_is_own_vault_only(self):
        status, payload = self.request('GET', '/api/tree', login='ed2')
        self.assertEqual([item['name'] for item in payload['tree'] if item['type'] == 'folder' and item['name'] != 'Vorlagen'], ['Anderes'])

    def test_reader_cannot_open_edit_tree(self):
        status, _ = self.request('GET', '/api/tree', login='rd1')
        self.assertEqual(status, 403)

    def test_settings_post_keeps_only_known_readers(self):
        status, _ = self.request('POST', '/api/settings', login='ed1',
                                 body={'settings': {'archiveReaders': {'Public': ['rd1', 'niemand']}}})
        self.assertEqual(status, 200)
        self.assertEqual(s.settings_of('ed1')['archiveReaders'], {'Public': ['rd1']})


if __name__ == '__main__':
    unittest.main()
