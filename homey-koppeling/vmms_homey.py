"""Local read-only VMMS bridge for Homey Pro; Python standard library only."""
import argparse
import getpass
import hmac
import http.client
import ipaddress
import json
import math
import re
import secrets
import socket
import ssl
import sys
import threading
import time
import unicodedata
import warnings
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ORIGIN = "https://variatie.github.io"
HOST = "127.0.0.1"
PORT = 8768
PATH = "/api/homey/snapshot"
UPSTREAM_PATH = "/api/manager/devices/device/"
UPSTREAM_TIMEOUT = 7
MAX_RESPONSE = 4 * 1024 * 1024
MAX_SELECTION = 40
LAN = tuple(map(ipaddress.IPv4Network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
KEY = re.compile(r"[A-Za-z0-9._~+/:=-]{12,512}", re.ASCII)
PAIR = re.compile(r"[0-9a-f]{64}", re.ASCII)
DEVICE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}", re.ASCII)
TIMESTAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})", re.ASCII)


class HomeyError(Exception):
    """Sanitized errors for local UI; payload, key and IP are never reported."""


def homey_address(value):
    try:
        addr = ipaddress.IPv4Address(value)
    except (ValueError, TypeError):
        raise ValueError("Vul alleen het lokale IPv4-adres van de Homey Pro in.") from None
    if not any(addr in subnet for subnet in LAN):
        raise ValueError("Gebruik een privé-adres van Homey Pro op hetzelfde lokale netwerk.")
    ip = str(addr)
    return ip, ip.replace(".", "-") + ".homey.homeylocal.com"


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    """Connect to the configured IP only; verify TLS for Homey's documented host."""
    def __init__(self, address, hostname, context):
        super().__init__(hostname, 443, timeout=UPSTREAM_TIMEOUT, context=context)
        self.address = address
        self.tls_context = context

    def connect(self):
        raw = socket.create_connection((self.address, 443), timeout=UPSTREAM_TIMEOUT)
        try:
            self.sock = self.tls_context.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


class HomeyClient:
    def __init__(self, address, token):
        if not isinstance(token, str) or not KEY.fullmatch(token):
            raise ValueError("Plak alleen de Homey API-sleutel, zonder 'Bearer'.")
        self.address, self.hostname = homey_address(address)
        self._token = token
        self._context = ssl.create_default_context()
        self._context.minimum_version = ssl.TLSVersion.TLSv1_2

    def devices(self):
        connection = PinnedHTTPSConnection(self.address, self.hostname, self._context)
        try:
            connection.request("GET", UPSTREAM_PATH, headers={
                "Authorization": "Bearer " + self._token,
                "Accept": "application/json",
                "Accept-Encoding": "identity",
                "Connection": "close",
            })
            response = connection.getresponse()
            if response.status in (401, 403):
                raise HomeyError("Homey weigert deze sleutel. Controleer de alleen-lezen apparaattoegang.")
            if response.status != 200:
                raise HomeyError("Homey geeft geen apparaten terug. Controleer model, firmware en de lokale HTTPS-verbinding.")
            content_type = response.getheader("Content-Type", "").partition(";")[0].strip().lower()
            if content_type != "application/json":
                raise HomeyError("Homey heeft geen leesbare apparaatgegevens teruggestuurd.")
            raw = response.read(MAX_RESPONSE + 1)
            if len(raw) > MAX_RESPONSE:
                raise HomeyError("De apparaatlijst is groter dan de koppeling kan verwerken.")
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise HomeyError("Homey heeft geen leesbare apparaatgegevens teruggestuurd.")
            return data
        except ssl.SSLError:
            raise HomeyError("De beveiligde Homey-verbinding kon niet worden gecontroleerd. Gebruik het echte lokale Homey-adres en controleer de klok en firmware.") from None
        except (OSError, ValueError, http.client.HTTPException, RecursionError):
            raise HomeyError("Homey is niet leesbaar op dit lokale netwerk. Controleer het adres en of Homey Pro aan staat.") from None
        finally:
            connection.close()


def clean_name(value):
    if not isinstance(value, str):
        return "Homey-apparaat"
    printable = "".join(char for char in value[:160] if unicodedata.category(char)[0] != "C").strip()
    return printable[:80] or "Homey-apparaat"


def iso_timestamp(value):
    if not isinstance(value, str) or not TIMESTAMP.fullmatch(value):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    except (ValueError, OverflowError):
        return None


def device_types(device):
    if not isinstance(device, dict):
        return False, False
    capabilities = device.get("capabilities")
    objects = device.get("capabilitiesObj")
    # Use names only to identify supported readings; never infer a measurement.
    names = set()
    if isinstance(capabilities, list):
        names.update(cap for cap in capabilities if isinstance(cap, str))
    if isinstance(objects, dict):
        names.update(objects)
    return "measure_temperature" in names, device.get("class") == "light" and "onoff" in names


def available_devices(data):
    devices = []
    for key, device in data.items():
        if not DEVICE_ID.fullmatch(key):
            continue
        temperature, light = device_types(device)
        if temperature or light:
            devices.append((key, clean_name(device.get("name")), temperature, light))
    return sorted(devices, key=lambda row: (row[1].casefold(), row[0]))


def reading(device, capability, allowed):
    if not allowed or device.get("available") is False:
        return None, None
    obj = device.get("capabilitiesObj")
    item = obj.get(capability) if isinstance(obj, dict) else None
    if not isinstance(item, dict) or item.get("getable") is False:
        return None, None
    v = item.get("value")
    if capability == "onoff":
        if type(v) is not bool:
            return None, None
    else:
        units = item.get("units")
        if units not in (None, "", "°C", "℃", "C"):
            return None, None
        if type(v) not in (int, float) or not -100 <= v <= 150 or not math.isfinite(v):
            return None, None
    return v, iso_timestamp(item.get("lastUpdated"))


def pack_devices(data, selection, now):
    rows = []
    for index, key in enumerate(selection, 1):
        device = data.get(key)
        if not isinstance(device, dict):
            continue
        temperature, light = device_types(device)
        if not temperature and not light:
            continue
        celsius, temperature_at = reading(device, "measure_temperature", temperature)
        light_on, light_at = reading(device, "onoff", light)
        rows.append({
            # No real Homey UUID leaves this process.
            "id": f"device-{index}",
            "name": clean_name(device.get("name")),
            "temperatureC": celsius,
            "lightOn": light_on,
            "temperatureUpdatedAt": temperature_at,
            "lightUpdatedAt": light_at,
        })
    return {
        "ok": True,
        "devices": rows,
        "fetchedAt": datetime.fromtimestamp(now, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
    }


class SelectionSource:
    def __init__(self, client, selection, initial_devices, clock=time.time, tick=time.monotonic):
        self.client = client
        self.selection = tuple(selection)
        self.clock = clock
        self.tick = tick
        self.cache = pack_devices(initial_devices, self.selection, self.clock())
        self.cached_at = self.tick()
        self.error = None
        self.lock = threading.Lock()

    def __call__(self):
        with self.lock:
            if self.tick() - self.cached_at < 20:
                if self.error is not None:
                    raise self.error
                return self.cache
            self.cached_at = self.tick()
            try:
                self.cache = pack_devices(self.client.devices(), self.selection, self.clock())
                self.error = None
            except HomeyError as exc:
                self.cache = None
                self.error = exc
                raise
            return self.cache


def make_server(provider, pair, port=PORT):
    if not isinstance(pair, str) or not PAIR.fullmatch(pair):
        raise ValueError("Koppelcode moet 64 kleine hexadecimale tekens bevatten.")

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(10)

        def log_message(self, *_):
            pass

        def single(self, key):
            values = self.headers.get_all(key) or []
            return values[0] if len(values) == 1 else None

        def origin_allowed(self):
            return self.single("Host") == f"{HOST}:{self.server.server_port}" and self.single("Origin") == ORIGIN

        def respond(self, status, message=None, allow=False, preflight=False):
            body = b"" if message is None else json.dumps(message, ensure_ascii=True, separators=(",", ":"), allow_nan=False).encode("ascii")
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            if allow:
                self.send_header("Access-Control-Allow-Origin", ORIGIN)
            if preflight:
                self.send_header("Access-Control-Allow-Methods", "GET")
                self.send_header("Access-Control-Allow-Headers", "X-VMMS-Pair")
                if self.single("Access-Control-Request-Private-Network") == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            self.end_headers()
            if body and self.command != "HEAD":
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass

        def error(self, status, message, allow=False):
            self.respond(status, {"ok": False, "error": message}, allow=allow)

        def trusted_route(self):
            if not self.origin_allowed():
                self.error(403, "Niet toegestaan.")
                return False
            if self.path != PATH:
                self.error(404, "Onbekend pad.", allow=True)
                return False
            return True

        def do_OPTIONS(self):
            if not self.trusted_route():
                return
            headers = self.single("Access-Control-Request-Headers")
            if self.single("Access-Control-Request-Method") != "GET" or (headers or "").strip().lower() != "x-vmms-pair":
                self.error(403, "Niet toegestaan.", allow=True)
                return
            self.respond(204, allow=True, preflight=True)

        def do_GET(self):
            if not self.trusted_route():
                return
            actual = self.single("X-VMMS-Pair")
            if not actual or not PAIR.fullmatch(actual) or not hmac.compare_digest(actual, pair):
                self.error(401, "Koppelcode klopt niet of de koppeling is opnieuw gestart.", allow=True)
                return
            try:
                snapshot = provider()
            except HomeyError as exc:
                self.error(502, str(exc), allow=True)
            else:
                self.respond(200, snapshot, allow=True)

        def write_disabled(self):
            self.error(405, "De Homey-koppeling leest alleen.", allow=self.origin_allowed())

        do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_CONNECT = do_TRACE = write_disabled

    return ThreadingHTTPServer((HOST, port), Handler)


def select_devices(raw, choices):
    if not isinstance(raw, str) or not re.fullmatch(r"[0-9, ]{1,240}", raw, re.ASCII):
        raise ValueError("Kies één of meer nummers, bijvoorbeeld 1,3.")
    values = [part.strip() for part in raw.split(",")]
    if not values or len(values) > MAX_SELECTION or any(not part or len(part) > 5 for part in values):
        raise ValueError(f"Kies maximaal {MAX_SELECTION} apparaten.")
    numbers = list(dict.fromkeys(int(part) for part in values))
    if any(n < 1 or n > len(choices) for n in numbers):
        raise ValueError("Kies alleen nummers uit de lijst.")
    return [choices[n - 1][0] for n in numbers]


def main():
    parser = argparse.ArgumentParser(description="VMMS Homey Pro-koppeling (alleen lezen)")
    parser.parse_args()
    if not sys.stdin.isatty():
        parser.exit(2, "Open deze starter in een terminal. Deel de API-sleutel niet via een bestand of commando.\n")
    print("Alleen-lezen. De Homey API-sleutel wordt niet opgeslagen en gaat nooit naar VMMS.")
    try:
        address = input("Lokaal IPv4-adres van Homey Pro (bijv. 192.168.1.40): ").strip()
        homey_address(address)
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            token = getpass.getpass("Homey API-sleutel (onzichtbaar): ").strip()
        client = HomeyClient(address, token)
        del token
        initial = client.devices()
        choices = available_devices(initial)
        if not choices:
            raise HomeyError("Geen lampen of temperatuursensoren met ondersteunde gegevens gevonden.")
        print("\nKies welke apparaten VMMS mag tonen (alleen uit deze lijst):")
        for i, (_, name, temperature, light) in enumerate(choices, 1):
            flags = "temperatuur en licht" if temperature and light else "temperatuur" if temperature else "licht"
            print(f"{i:>3}. {name} ({flags})")
        while True:
            try:
                selection = select_devices(input("Nummers, gescheiden door komma's: "), choices)
                break
            except ValueError as exc:
                print(exc)
        source = SelectionSource(client, selection, initial)
        del initial, choices
        pair = secrets.token_hex(32)
        with make_server(source, pair) as server:
            print("\nPlak ALLEEN deze tijdelijke koppelcode in VMMS > Homey:")
            print(pair, flush=True)
            print("\nLaat dit venster open. Stoppen: Ctrl+C. Bij opnieuw starten krijg je een nieuwe koppelcode.", flush=True)
            server.serve_forever()
    except getpass.GetPassWarning:
        parser.exit(2, "Dit venster kan invoer niet veilig verbergen. Open Windows Terminal of een normale terminal.\n")
    except (ValueError, HomeyError, EOFError) as exc:
        parser.exit(2, (str(exc) or "Geen geldige invoer.") + "\n")
    except OSError:
        parser.exit(2, f"De lokale poort {PORT} is niet beschikbaar. Sluit een eerder venster en probeer opnieuw.\n")
    except KeyboardInterrupt:
        print("\nHomey-koppeling gestopt.")


if __name__ == "__main__":
    main()
