import http.client
import json
import ssl
import threading
import unittest
from unittest.mock import MagicMock, patch

import vmms_homey as h


class HomeyDataTests(unittest.TestCase):
    def test_validate_only_literal_private_ipv4(self):
        for addr in ('192.168.10.11', '10.123.45.67', '172.31.9.9'):
            self.assertEqual(h.homey_address(addr), (addr, addr.replace('.', '-') + '.homey.homeylocal.com'))
        for addr in ('8.8.8.8', '127.0.0.1', '169.254.1.1', '172.32.0.1', '100.64.1.1', '192.168.10.011',
                     '192.168.1.2:443', 'https://192.168.1.2', 'localhost', '1.2.3.4.homey.homeylocal.com', '::1'):
            with self.subTest(addr=addr), self.assertRaises(ValueError):
                h.homey_address(addr)

    def test_pack_only_selected_typed_readings(self):
        info = {
            'a': {'name':'Voor\x1bdek', 'class':'light', 'available':True, 'capabilitiesObj':{
                'onoff':{'value':False, 'lastUpdated':'2026-12-06T13:03:00+01:00'}, 'dim':{'value':0.8}}},
            'b': {'name':'Kachel', 'class':'socket', 'capabilitiesObj':{'onoff':{'value':True}}},
            'c': {'name':'Kajuit', 'class':'sensor', 'capabilitiesObj':{
                'measure_temperature':{'value':0, 'units':'°C', 'lastUpdated':'2026-12-06T12:03:00.500Z'}}},
            'd': {'name':'Buiten', 'class':'sensor', 'available':False,
                  'capabilitiesObj':{'measure_temperature':{'value':9, 'lastUpdated':'2026-12-06T12:03:00Z'}}},
            'e': {'name':'Geheime plek', 'class':'light', 'capabilitiesObj':{'onoff':{'value':True}}},
            'f': {'name':'Nooit zichtbaar', 'class':'lock', 'capabilitiesObj':{'locked':{'value':True}}},
            'g': {'name':'Onbekend', 'class':'sensor', 'capabilitiesObj':{'measure_temperature':{'value':80, 'units':'°F'}}},
            'h': {'name':'Instelwaarde', 'class':'thermostat', 'capabilitiesObj':{'target_temperature':{'value':20}}},
        }
        report = h.pack_devices(info, ('a','b','c','d','f','g','h'), 0)
        self.assertEqual(report['fetchedAt'], '1970-01-01T00:00:00Z')
        self.assertEqual([x['name'] for x in report['devices']], ['Voordek','Kajuit','Buiten','Onbekend'])
        lamp, room, outside, wrong_unit = report['devices']
        self.assertEqual(lamp['id'], 'device-1')
        self.assertIs(lamp['lightOn'], False)
        self.assertEqual(lamp['lightUpdatedAt'], '2026-12-06T12:03:00Z')
        self.assertEqual(room['temperatureC'], 0)
        self.assertIsNone(room['lightOn'])
        self.assertEqual(room['temperatureUpdatedAt'], '2026-12-06T12:03:00Z')
        self.assertIsNone(outside['temperatureC'])
        self.assertIsNone(wrong_unit['temperatureC'])
        for val in (True, '0', float('nan'), float('inf'), -101, 151):
            with self.subTest(val=val):
                self.assertEqual(h.reading({'capabilitiesObj':{'measure_temperature':{'value':val}}}, 'measure_temperature', True), (None,None))

    def test_selection_rejects_bad_indexes_and_uses_only_chosen_devices(self):
        data = {'c':{'name':'Zonder meting', 'capabilities':['measure_temperature']},
                'a':{'name':'Aan dek', 'class':'light', 'capabilities':['onoff']},
                'b':{'name':'Niet beschikbaar', 'class':'socket', 'capabilities':['onoff']}}
        choices=h.available_devices(data)
        self.assertEqual([d[0] for d in choices],['a','c'])
        self.assertEqual(h.select_devices('2, 1, 2',choices),['c','a'])
        for invalid in ('','0','1,0','1,abc','3','1,,2','1.2','1,' * 40 + '1'):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                h.select_devices(invalid,choices)

    def test_pinned_tls_requires_stock_cert_verification(self):
        client=h.HomeyClient('192.168.1.2','key-segment:1234')
        self.assertTrue(client._context.check_hostname)
        self.assertEqual(client._context.verify_mode, ssl.CERT_REQUIRED)
        self.assertEqual(client._context.minimum_version, ssl.TLSVersion.TLSv1_2)
        mock_context=MagicMock()
        connection=h.PinnedHTTPSConnection('192.168.1.2','192-168-1-2.homey.homeylocal.com',mock_context)
        with patch.object(h.socket,'create_connection',return_value=MagicMock()) as create:
            connection.connect()
        create.assert_called_once_with(('192.168.1.2',443),timeout=h.UPSTREAM_TIMEOUT)
        self.assertEqual(mock_context.wrap_socket.call_args.kwargs['server_hostname'],'192-168-1-2.homey.homeylocal.com')

    def test_upstream_only_exact_get_and_never_redirects_or_leaks_key(self):
        client=h.HomeyClient('192.168.1.2','key-segment:1234')
        with patch.object(h,'PinnedHTTPSConnection') as conn:
            response=conn.return_value.getresponse.return_value
            response.status=200
            response.getheader.return_value='application/json; charset=utf-8'
            response.read.return_value=b'{"device":{}}'
            self.assertEqual(client.devices(), {'device':{}})
            conn.return_value.request.assert_called_once()
            self.assertEqual(conn.return_value.request.call_args.args, ('GET',h.UPSTREAM_PATH))
            self.assertEqual(conn.return_value.request.call_args.kwargs['headers']['Authorization'],'Bearer key-segment:1234')
            for status in (301,302,307,401,403,404,429):
                response.status=status
                conn.return_value.request.reset_mock()
                with self.assertRaises(h.HomeyError) as err:
                    client.devices()
                conn.return_value.request.assert_called_once()
                self.assertNotIn('key-segment',str(err.exception))
        with patch.object(h,'PinnedHTTPSConnection') as conn:
            conn.return_value.request.side_effect=ssl.SSLCertVerificationError('sensitive diagnostic')
            with self.assertRaises(h.HomeyError) as err:
                client.devices()
            self.assertNotIn('sensitive diagnostic',str(err.exception))

    def test_cache_error_is_not_old_success(self):
        client=MagicMock()
        clock=MagicMock(return_value=100)
        tick=MagicMock(return_value=0)
        src=h.SelectionSource(client,(),{},clock=clock,tick=tick)
        self.assertEqual(src()['devices'],[])
        client.devices.assert_not_called()
        tick.return_value=21
        client.devices.side_effect=h.HomeyError('Geen gegevens.')
        with self.assertRaises(h.HomeyError):
            src()
        with self.assertRaises(h.HomeyError):
            src()
        self.assertEqual(client.devices.call_count,1)


class HomeyLoopbackTests(unittest.TestCase):
    def setUp(self):
        self.pair='a'*64
        self.provider=MagicMock(return_value={'ok':True,'fetchedAt':'2026-12-06T12:00:00Z','devices':[]})
        self.server=h.make_server(self.provider,self.pair,port=0)
        self.assertEqual(self.server.server_address[0],'127.0.0.1')
        self.worker=threading.Thread(target=self.server.serve_forever,args=(0.02,),daemon=True)
        self.worker.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.worker.join(timeout=1)

    def request(self, method='GET',path=h.PATH,headers=None):
        connection=http.client.HTTPConnection('127.0.0.1',self.server.server_port,timeout=2)
        try:
            connection.request(method,path,headers=headers or {})
            response=connection.getresponse()
            raw=response.read()
            return response.status,dict(response.headers),json.loads(raw) if raw else None
        finally:
            connection.close()

    def test_origin_pair_and_path_are_required_before_fetch(self):
        for headers in ({},{'Origin':'https://whatever.invalid','X-VMMS-Pair':self.pair},
                        {'Origin':h.ORIGIN,'Host':'evil.invalid','X-VMMS-Pair':self.pair}):
            status, received, _=self.request(headers=headers)
            self.assertEqual(status,403)
            self.assertNotIn('Access-Control-Allow-Origin',received)
        for actual in (None,'b'*64,'A'*64,'<html>',self.pair+'b'):
            headers={'Origin':h.ORIGIN}
            if actual is not None:
                headers['X-VMMS-Pair']=actual
            self.assertEqual(self.request(headers=headers)[0],401)
        good={'Origin':h.ORIGIN,'X-VMMS-Pair':self.pair}
        for path in ('/api/manager/devices/device/','/health',h.PATH+'?ask=1'):
            self.assertEqual(self.request(path=path,headers=good)[0],404)
        self.provider.assert_not_called()
        status, headers, json_body=self.request(headers=good)
        self.assertEqual(status,200)
        self.assertEqual(headers['Access-Control-Allow-Origin'],h.ORIGIN)
        self.assertEqual(headers['Cache-Control'],'no-store')
        self.assertEqual(json_body,self.provider.return_value)
        self.provider.assert_called_once()

    def test_private_preflight_and_read_only_methods(self):
        headers={'Origin':h.ORIGIN,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'x-vmms-pair',
                 'Access-Control-Request-Private-Network':'true'}
        status, received, body=self.request('OPTIONS',headers=headers)
        self.assertEqual(status,204)
        self.assertIsNone(body)
        self.assertEqual(received['Access-Control-Allow-Headers'],'X-VMMS-Pair')
        self.assertEqual(received['Access-Control-Allow-Private-Network'],'true')
        self.assertEqual(self.request('OPTIONS',headers={**headers,'Access-Control-Request-Method':'POST'})[0],403)
        self.assertEqual(self.request('OPTIONS',headers={**headers,'Access-Control-Request-Headers':'x-vmms-pair, authorization'})[0],403)
        for method in ('PUT','POST','PATCH','DELETE','HEAD','CONNECT','TRACE'):
            self.assertEqual(self.request(method,headers={'Origin':h.ORIGIN,'X-VMMS-Pair':self.pair})[0],405)
        self.provider.assert_not_called()


if __name__ == '__main__':
    unittest.main()
