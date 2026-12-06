import http.client
import json
import threading
import unittest
from unittest.mock import patch
from vmms_victron import FIELDS, ORIGIN, PATH, NoRedirect, VrmSource, make_server, pack_stats, VictronError

PAIR = 'x'*32
NOW = 1796554900


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.hits = 0

        def summary():
            self.hits += 1
            return {'version': 1, 'fetchedAt': NOW, 'intervalMinutes': 15, 'metrics': {}}
        self.server = make_server(summary, PAIR, 0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def request(self, method, path=PATH, origin=ORIGIN, headers=None):
        client = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=3)
        client.request(method, path, headers={**({'Origin': origin} if origin else {}), **(headers or {})})
        r = client.getresponse()
        pair = r.status, dict(r.getheaders()), r.read()
        client.close()
        return pair

    def test_allowed_browser_preflight_and_correct_pair(self):
        status, headers, body = self.request('OPTIONS', headers={
            'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-vmms-pair',
            'Access-Control-Request-Private-Network': 'true'})
        self.assertEqual(status, 204)
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)
        self.assertEqual(headers['Access-Control-Allow-Private-Network'], 'true')
        status, headers, body = self.request('GET', headers={'X-VMMS-Pair': PAIR})
        self.assertEqual(status, 200)
        self.assertEqual(headers['Cache-Control'], 'no-store')
        self.assertEqual(json.loads(body)['version'], 1)
        self.assertEqual(self.hits, 1)

    def test_no_access_from_other_sites_or_without_pair(self):
        for origin, expected in [(None, 403), ('https://unrelated.example', 403), (ORIGIN, 401)]:
            s, headers, _ = self.request('GET', origin=origin)
            self.assertEqual(s, expected)
            if origin != ORIGIN:
                self.assertNotIn('Access-Control-Allow-Origin', headers)
        self.assertEqual(self.hits, 0)

    def test_other_path_method_host_and_query_rejected(self):
        self.assertEqual(self.request('GET', PATH+'?url=https://example.com', headers={'X-VMMS-Pair': PAIR})[0],404)
        self.assertEqual(self.request('GET', headers={'X-VMMS-Pair': PAIR, 'Host':'not-local.example'})[0],403)
        self.assertEqual(self.request('POST', headers={'X-VMMS-Pair': PAIR})[0],405)
        self.assertEqual(self.request('OPTIONS', headers={'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-vmms-pair'})[0],403)
        self.assertEqual(self.hits, 0)


class MetricTest(unittest.TestCase):
    def test_latest_valid_stats_and_no_incorrect_zero(self):
        pack = pack_stats({'success':True, 'records':{
            'bs': [[(NOW-900)*1000, 60], [(NOW-45)*1000, 61], [(NOW+3000)*1000, 20]],
            'bv': [[(NOW-600)*1000, None], [(NOW-15)*1000, float('nan')], [1000, 12.5]],
            'PVP': [[(NOW-700)*1000, 0]],
            'notWhitelisted': [[(NOW-30)*1000, 200]],
        }}, NOW)
        self.assertEqual(pack['metrics']['soc'], {'value':61,'sampledAt':NOW-45})
        self.assertEqual(pack['metrics']['solar']['value'],0)
        self.assertNotIn('voltage',pack['metrics'])
        self.assertNotIn('notWhitelisted',pack['metrics'])

    def test_no_redirections_and_no_outgoing_writes(self):
        self.assertIsNone(NoRedirect().redirect_request(None,None,301,None,None,'https://unrelated.example'))
        src = VrmSource('1234','a'*32,clock=lambda: NOW)
        class Stub:
            def __enter__(self): return self
            def __exit__(self,*_): pass
            def read(self, _): return b'{"success":true,"records":{}}'
        with patch.object(src.opener,'open',return_value=Stub()) as open_fn:
            src()
            src()
            self.assertEqual(open_fn.call_count,1)
            req=open_fn.call_args.args[0]
            self.assertEqual(req.method,'GET')
            self.assertTrue(req.full_url.startswith('https://vrmapi.victronenergy.com/v2/installations/1234/stats?'))
            self.assertNotIn('aaaaaaaa',req.full_url)
            self.assertEqual(req.get_header('X-authorization'),'Token '+'a'*32)

    def test_invalid_stats_has_actionable_error(self):
        with self.assertRaises(VictronError):
            pack_stats({'success': False},NOW)

if __name__ == '__main__':
    unittest.main()
