"""Tests für Videos und Audios im Multimedia-Archiv: Upload, Dateiprüfung und Auslieferung mit Range-Anfragen.

Ausführen aus server/: python -m unittest test_media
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

_TMP = tempfile.mkdtemp(prefix='achates-media-')
os.environ['ACHATES_VAULT_DIR'] = str(Path(_TMP) / 'vault')
os.environ['ACHATES_INDEX_DB'] = str(Path(_TMP) / 'db.sqlite3')
os.environ.setdefault('ACHATES_SESSION_SECRET', 'x' * 40)
os.environ.setdefault('ACHATES_USER', 'tester:c2FsdA:aGFzaA:false:')
os.environ['ACHATES_USERS_FILE'] = str(Path(_TMP) / 'users.yml')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server as s  # noqa: E402

USERS = {'ed1': {'salt': '', 'digest': '', 'totp': False, 'secret': '', 'role': 'editor'}}
MP4 = b'\x00\x00\x00\x18ftypmp42' + bytes(range(256)) * 4
MP3 = b'ID3\x03\x00\x00\x00\x00\x00\x00' + b'\x11' * 300
WAV = b'RIFF\x24\x00\x00\x00WAVEfmt ' + b'\x00' * 40


class MediaUploadTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.saved = (s.USERS, s.EDITORS, s.READERS)
        s.USERS = USERS
        s.EDITORS = {'ed1'}
        s.READERS = set()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), s.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        s.USERS, s.EDITORS, s.READERS = cls.saved

    def request(self, method, path, body=b'', headers=None):
        all_headers = {'Cookie': 'achates_session=' + s.session_value('ed1')}
        all_headers.update(headers or {})
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        connection.request(method, path, body=body if body else None, headers=all_headers)
        response = connection.getresponse()
        data = response.read()
        result = (response.status, dict(response.getheaders()), data)
        connection.close()
        return result

    def upload(self, name, content_type, raw):
        return self.request('POST', f'/api/image?name={quote(name)}', body=raw,
                            headers={'Content-Type': content_type, 'Content-Length': str(len(raw))})

    def test_video_and_audio_are_stored_with_their_mime_type(self):
        status, _, body = self.upload('Film.mp4', 'video/mp4', MP4)
        self.assertEqual(status, 201)
        import json
        path = json.loads(body)['path']
        self.assertTrue(path.startswith('.images/Film-') and path.endswith('.mp4'), path)
        status, headers, _ = self.request('GET', f'/api/image?path={quote(path)}')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'video/mp4')
        self.assertEqual(headers['Accept-Ranges'], 'bytes')

        status, _, body = self.upload('Lied.mp3', 'audio/mpeg', MP3)
        self.assertEqual(status, 201)
        self.assertTrue(json.loads(body)['path'].endswith('.mp3'))

    def test_m4a_is_chosen_by_name_not_by_browser_type(self):
        # Browser melden für m4a je nach Version unterschiedliche Typen; die Endung entscheidet.
        status, _, body = self.upload('Notiz.m4a', 'audio/x-m4a', b'\x00\x00\x00\x18ftypM4A ' + b'\x01' * 64)
        self.assertEqual(status, 201)
        import json
        path = json.loads(body)['path']
        status, headers, _ = self.request('GET', f'/api/image?path={quote(path)}')
        self.assertEqual(headers['Content-Type'], 'audio/mp4')

    def test_wrong_signature_is_rejected(self):
        status, _, body = self.upload('Fake.mp4', 'video/mp4', b'das ist kein Video' * 10)
        self.assertEqual(status, 415)
        self.assertIn(b'Medium', body)

    def test_unknown_extension_is_rejected(self):
        status, _, _ = self.upload('Skript.exe', 'application/octet-stream', b'MZ' + b'\x00' * 40)
        self.assertEqual(status, 415)

    def test_images_still_upload_and_are_identified_by_type(self):
        png = b'\x89PNG\r\n\x1a\n' + b'\x00' * 40
        status, _, _ = self.upload('Bild.png', 'image/png', png)
        self.assertEqual(status, 201)
        status, _, _ = self.upload('Bild.png', 'image/png', b'GIF89a' + b'\x00' * 40)
        self.assertEqual(status, 415)


class RangeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.saved = (s.USERS, s.EDITORS, s.READERS)
        s.USERS = USERS
        s.EDITORS = {'ed1'}
        s.READERS = set()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), s.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.path = '.images/range-test.wav'
        target = s.safe_user_dir('ed1') / '.images' / 'range-test.wav'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(WAV)
        conn = s.db()
        conn.execute('DELETE FROM image_assets WHERE username=? AND path=?', ('ed1', cls.path))
        conn.commit()
        conn.close()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        s.USERS, s.EDITORS, s.READERS = cls.saved

    def get(self, range_header=None):
        headers = {'Cookie': 'achates_session=' + s.session_value('ed1')}
        if range_header:
            headers['Range'] = range_header
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        connection.request('GET', f'/api/image?path={quote(self.path)}', headers=headers)
        response = connection.getresponse()
        data = response.read()
        result = (response.status, dict(response.getheaders()), data)
        connection.close()
        return result

    def test_full_response_without_range(self):
        status, headers, data = self.get()
        self.assertEqual(status, 200)
        self.assertEqual(data, WAV)
        self.assertEqual(headers['Content-Length'], str(len(WAV)))

    def test_partial_range(self):
        status, headers, data = self.get('bytes=4-7')
        self.assertEqual(status, 206)
        self.assertEqual(data, WAV[4:8])
        self.assertEqual(headers['Content-Range'], f'bytes 4-7/{len(WAV)}')
        self.assertEqual(headers['Content-Length'], '4')

    def test_open_ended_and_suffix_ranges(self):
        status, _, data = self.get(f'bytes={len(WAV) - 10}-')
        self.assertEqual((status, data), (206, WAV[-10:]))
        status, _, data = self.get('bytes=-5')
        self.assertEqual((status, data), (206, WAV[-5:]))

    def test_unsatisfiable_range(self):
        status, headers, _ = self.get(f'bytes={len(WAV) + 100}-')
        self.assertEqual(status, 416)
        self.assertEqual(headers['Content-Range'], f'bytes */{len(WAV)}')


if __name__ == '__main__':
    unittest.main()
