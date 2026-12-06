"""Read-only, same-computer VRM helper for VMMS. Python standard library only."""
import argparse
import getpass
import hmac
import json
import math
import re
import secrets
import sys
import threading
import time
import warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

ORIGIN = 'https://variatie.github.io'
HOST = '127.0.0.1'
PORT = 8767
PATH = '/vmms/victron/v1/summary'
FIELDS = {'bs': ('soc', 0, 100), 'bv': ('voltage', 0, 250), 'PVP': ('solar', 0, 100000000)}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class VictronError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def pack_stats(payload, now):
    if not isinstance(payload, dict) or payload.get('success') is not True:
        raise VictronError(502, 'VRM heeft geen leesbare gegevens teruggegeven.')
    records = payload.get('records')
    if not isinstance(records, dict):
        raise VictronError(502, 'VRM heeft geen leesbare meetreeks teruggegeven.')
    metrics = {}
    for key, (name, minimum, maximum) in FIELDS.items():
        best = None
        for row in records.get(key, []) or []:
            if not isinstance(row, list) or len(row) < 2:
                continue
            stamp, value = row[:2]
            if type(stamp) not in (int, float) or type(value) not in (int, float):
                continue
            if not (math.isfinite(stamp) and math.isfinite(value) and minimum <= value <= maximum):
                continue
            seconds = stamp / 1000
            if seconds < now - 10800 or seconds > now + 60:
                continue
            if best is None or seconds > best['sampledAt']:
                best = {'value': value, 'sampledAt': int(seconds)}
        if best is not None:
            metrics[name] = best
    return {'version': 1, 'fetchedAt': now, 'intervalMinutes': 15, 'metrics': metrics}


class VrmSource:
    def __init__(self, site, token, clock=time.time):
        if not re.fullmatch(r'[1-9][0-9]{0,11}', site):
            raise ValueError('Gebruik alleen het cijfernummer van de installatie.')
        if not re.fullmatch(r'[A-Za-z0-9._~+\-/=]{12,2048}', token):
            raise ValueError('Plak alleen de waarde van je VRM access token, zonder het woord Token.')
        self.site = site
        self.token = token
        self.clock = clock
        self.cache = None
        self.failure = None
        self.last = -1000
        self.lock = threading.Lock()
        self.opener = build_opener(NoRedirect())

    def __call__(self):
        with self.lock:
            tick = time.monotonic()
            if tick - self.last < 45:
                if self.failure:
                    raise self.failure
                if self.cache is not None:
                    return self.cache
            self.last = tick
            try:
                now = int(self.clock())
                query = urlencode([('type', 'custom'), ('interval', '15mins'), ('start', now - 7200),
                                   ('end', now), *[('attributeCodes[]', key) for key in FIELDS]])
                url = f'https://vrmapi.victronenergy.com/v2/installations/{self.site}/stats?' + query
                req = Request(url, method='GET', headers={'X-Authorization': 'Token ' + self.token,
                                                           'Accept': 'application/json'})
                with self.opener.open(req, timeout=7) as response:
                    data = json.loads(response.read(1048577))
                self.cache = pack_stats(data, now)
                self.failure = None
                return self.cache
            except HTTPError as exc:
                labels = {
                    401: 'Victron heeft je VRM-token geweigerd. Start de koppeling opnieuw met het juiste access token.',
                    403: 'Dit VRM-account heeft geen toegang tot deze installatie of metingen.',
                    404: 'Victron vindt dit installatie-ID niet.',
                    429: 'Victron vraagt om even te wachten voordat je opnieuw laadt.',
                }
                self.failure = VictronError(502, labels.get(exc.code, 'VRM geeft op dit moment geen meetgegevens terug.'))
            except VictronError as exc:
                self.failure = exc
            except (URLError, OSError, ValueError):
                self.failure = VictronError(502, 'De lokale koppeling kan VRM niet bereiken of lezen. Controleer internet.')
            raise self.failure


def make_server(provider, pair, port=PORT):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(8)

        def log_message(self, *_):
            pass

        def respond(self, status, body=None, allow=False, preflight=False):
            blob = b'' if body is None else json.dumps(body, separators=(',', ':'), allow_nan=False).encode()
            self.send_response(status)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Vary', 'Origin')
            self.send_header('X-Content-Type-Options', 'nosniff')
            if allow:
                self.send_header('Access-Control-Allow-Origin', ORIGIN)
            if preflight:
                self.send_header('Access-Control-Allow-Methods', 'GET')
                self.send_header('Access-Control-Allow-Headers', 'X-VMMS-Pair')
                if self.headers.get('Access-Control-Request-Private-Network') == 'true':
                    self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(blob)))
            self.end_headers()
            if blob:
                self.wfile.write(blob)

        def authorized_origin(self):
            return self.headers.get('Host') == f'{HOST}:{self.server.server_port}' and self.headers.get('Origin') == ORIGIN

        def do_OPTIONS(self):
            if not self.authorized_origin():
                self.respond(403, {'error': 'Niet toegestaan.'})
                return
            if self.path != PATH:
                self.respond(404, {'error': 'Onbekend pad.'}, allow=True)
                return
            headers = {h.strip().lower() for h in self.headers.get('Access-Control-Request-Headers', '').split(',') if h.strip()}
            if self.headers.get('Access-Control-Request-Method') != 'GET' or headers != {'x-vmms-pair'}:
                self.respond(403, {'error': 'Niet toegestaan.'}, allow=True)
                return
            self.respond(204, allow=True, preflight=True)

        def do_GET(self):
            if not self.authorized_origin():
                self.respond(403, {'error': 'Niet toegestaan.'})
                return
            if self.path != PATH:
                self.respond(404, {'error': 'Onbekend pad.'}, allow=True)
                return
            actual = self.headers.get('X-VMMS-Pair', '')
            if not actual.isascii() or not hmac.compare_digest(actual, pair):
                self.respond(401, {'error': 'Koppelcode klopt niet of de koppeling is opnieuw gestart.'}, allow=True)
                return
            try:
                data = provider()
            except VictronError as exc:
                self.respond(exc.status, {'error': str(exc)}, allow=True)
            else:
                self.respond(200, data, allow=True)

        def do_POST(self):
            self.respond(405, {'error': 'Deze koppeling leest alleen.'}, allow=self.authorized_origin())

    return ThreadingHTTPServer((HOST, port), Handler)


def main():
    parser = argparse.ArgumentParser(description='VMMS Victron-koppeling (alleen lezen)')
    parser.parse_args()
    if not sys.stdin.isatty():
        parser.exit(2, 'Open de starter in een normaal terminalvenster. Deel je token niet via een bestand of commando.\n')
    print('VMMS leest alleen. Het VRM-token blijft in dit geopende programma en wordt niet op schijf opgeslagen.')
    try:
        site = input('VRM installatie-ID (cijfers): ').strip()
        with warnings.catch_warnings():
            warnings.simplefilter('error', getpass.GetPassWarning)
            token = getpass.getpass('VRM access token (invoer blijft onzichtbaar): ').strip()
        source = VrmSource(site, token)
        del token
        pair = secrets.token_urlsafe(24)
        with make_server(source, pair) as server:
            print('\nPlak ALLEEN deze tijdelijke koppelcode in VMMS > Victron:')
            print(pair, flush=True)
            print('\nLaat dit venster open. Stoppen: Ctrl+C. Bij opnieuw starten krijg je een nieuwe koppelcode.', flush=True)
            server.serve_forever()
    except getpass.GetPassWarning:
        parser.exit(2, 'Dit venster kan invoer niet veilig verbergen. Open het programma in Windows Terminal of een normale terminal.\n')
    except (ValueError, EOFError) as exc:
        parser.exit(2, (str(exc) or 'Geen geldige invoer.') + '\n')
    except OSError:
        parser.exit(2, 'De lokale poort 8767 is niet beschikbaar. Sluit een eventueel vorig venster en probeer opnieuw.\n')
    except KeyboardInterrupt:
        print('\nLokale koppeling gestopt.')


if __name__ == '__main__':
    main()
