"""Tests für die Anwendungshilfe: nur angemeldete Nutzer bekommen Seiten und Bilder, keine Anmeldung nur 401.

Ausführen aus server/: python -m unittest test_help
"""
import http.client
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

_TMP = tempfile.mkdtemp(prefix='achates-help-')
os.environ['ACHATES_VAULT_DIR'] = str(Path(_TMP) / 'vault')
os.environ['ACHATES_INDEX_DB'] = str(Path(_TMP) / 'db.sqlite3')
os.environ.setdefault('ACHATES_SESSION_SECRET', 'x' * 40)
os.environ.setdefault('ACHATES_USER', 'tester:c2FsdA:aGFzaA:false:')
os.environ['ACHATES_USERS_FILE'] = str(Path(_TMP) / 'users.yml')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server as s  # noqa: E402

USERS = {
    'ed1': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'editor'},
    'rd1': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'reader'},
}


class HelpAccessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.saved = (s.USERS, s.EDITORS, s.READERS, s.Handler.current_user)
        s.USERS = USERS
        s.EDITORS = {'ed1'}
        s.READERS = set()
        cls.logged_in = None
        s.Handler.current_user = lambda self: cls.logged_in
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), s.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        s.USERS, s.EDITORS, s.READERS, s.Handler.current_user = cls.saved

    def get(self, target):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        conn.request('GET', target)
        response = conn.getresponse()
        body = response.read()
        conn.close()
        return response.status, response.getheader('Content-Type', ''), body

    def test_anonymous_gets_no_help(self):
        type(self).logged_in = None
        self.assertEqual(self.get('/api/help')[0], 401)
        self.assertEqual(self.get('/api/help-image?path=achates.png')[0], 401)

    def test_logged_in_reader_and_editor_get_help(self):
        for user in ('rd1', 'ed1'):
            type(self).logged_in = user
            status, content_type, body = self.get('/api/help')
            self.assertEqual(status, 200, user)
            self.assertIn('application/json', content_type)
            self.assertIn(b'"pages"', body)
            self.assertIn(b'"index.md"', body)

    def test_image_served_only_to_logged_in_users(self):
        type(self).logged_in = 'rd1'
        status, content_type, _ = self.get('/api/help-image?path=achates.png')
        self.assertEqual(status, 200)
        self.assertEqual(content_type, 'image/png')

    def test_image_path_traversal_rejected(self):
        type(self).logged_in = 'ed1'
        for bad in ('../users.yml', '..%2Fusers.yml', '/etc/passwd', 'sub/achates.png', 'missing.png', 'index.md'):
            status, _, _ = self.get(f'/api/help-image?path={quote(bad)}')
            self.assertIn(status, (400, 404, 500), bad)
            self.assertNotEqual(status, 200, bad)


if __name__ == '__main__':
    unittest.main()
