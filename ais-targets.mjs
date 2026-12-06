import {signalKEndpoint} from './ais-source.mjs';

export const AIS_TARGET_MAX_AGE_MS = 120_000;
const LIMIT = 150;
const SHIP_MMSI = /^(?:urn:mrn:imo:mmsi:)?([2-7][0-9]{8})$/i;
const UUID = /^(?:urn:mrn:signalk:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/i;
const objectRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const mmsiOf = value => typeof value === 'string' ? SHIP_MMSI.exec(value)?.[1] : undefined;

function identity(value) {
  if (typeof value !== 'string') return '';
  const key = value.replace(/^vessels\./, '').toLowerCase();
  const mmsi = mmsiOf(key);
  if (mmsi) return 'urn:mrn:imo:mmsi:' + mmsi;
  if (UUID.test(key)) return key.startsWith('urn:') ? key : 'urn:mrn:signalk:uuid:' + key;
  return '';
}

function ownIdentity(vessels, fallback) {
  const local = vessels.self;
  return identity(fallback) || identity(local) || identity(local?.uuid) || identity(local?.mmsi);
}

// Preferred Signal K position or source-specific values from the same position node.
function getPosition(position, now, maxAgeMs) {
  let best;
  const values = objectRecord(position?.values) ? Object.values(position.values) : [];
  for (const entry of [position, ...values]) {
    const {latitude, longitude} = entry?.value || {};
    const timestamp = typeof entry?.timestamp === 'string' && RFC3339.test(entry.timestamp)
      ? Date.parse(entry.timestamp) : NaN;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(timestamp) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || timestamp > now ||
      now - timestamp >= maxAgeMs || (best && timestamp <= best.timestamp)) continue;
    best = {latitude, longitude, timestamp};
  }
  return best;
}

function readName(value, mmsi) {
  const text = typeof value === 'string' ? value : value?.value;
  const name = typeof text === 'string' ? text.replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/\s+/g,' ').replace(/[@ ]+$/g,'').trim().slice(0, 60) : '';
  return name || 'AIS ' + mmsi;
}

// ROT/SOG/COG, dimensions and destination are deliberately not returned.
// `name` is untrusted plain text: use textContent (never use it as markup).
export function parseAisTargets(vessels, {now=Date.now(), maxAgeMs=AIS_TARGET_MAX_AGE_MS, self}={}) {
  if (!objectRecord(vessels)) throw new Error('AIS-doelen: ongeldige Signal K-scheepslijst.');
  if (!Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0) return [];
  maxAgeMs = Math.min(maxAgeMs, AIS_TARGET_MAX_AGE_MS);
  const own = ownIdentity(vessels, self);
  if (!own) throw new Error('AIS-doelen: Signal K geeft geen eigen schip door.');
  const ownMmsi = mmsiOf(own) || mmsiOf(vessels.self?.mmsi) ||
    mmsiOf(vessels[own]?.mmsi);
  const latest = new Map();
  for (const [id, vessel] of Object.entries(vessels)) {
    if (id === 'self' || identity(id) === own || !objectRecord(vessel)) continue;
    const mmsi = mmsiOf(id);
    if (!mmsi || mmsi === ownMmsi || (ownMmsi && mmsiOf(vessel.mmsi) === ownMmsi)) continue;
    const position = getPosition(vessel.navigation?.position, now, maxAgeMs);
    if (!position || (latest.has(mmsi) && position.timestamp <= latest.get(mmsi).timestamp)) continue;
    latest.set(mmsi, {id:mmsi, name:readName(vessel.name, mmsi), ...position});
  }
  return Array.from(latest.values()).sort((a,b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id)).slice(0, LIMIT);
}

export async function fetchAisTargets(source, {fetchImpl=globalThis.fetch, now, maxAgeMs, signal}={}) {
  const ownPositionUrl = signalKEndpoint(source);
  if (!ownPositionUrl) throw new Error('AIS-doelen: stel eerst een lokaal Signal K-adres in.');
  const origin = new URL(ownPositionUrl).origin;
  const options = {method:'GET', credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', signal};
  async function get(path) {
    const response = await fetchImpl(origin + path, options);
    if (!response.ok) throw new Error('AIS-doelen: Signal K antwoordt niet met gegevens.');
    return response.json();
  }
  const vessels = await get('/signalk/v1/api/vessels');
  if (!objectRecord(vessels)) throw new Error('AIS-doelen: ongeldige Signal K-scheepslijst.');
  // The documented REST path /api/vessels returns just the subtree.
  // Request the root self pointer only if the server doesn't provide an alias.
  const self = ownIdentity(vessels) || await get('/signalk/v1/api/self');
  return parseAisTargets(vessels, {now:now ?? Date.now(), maxAgeMs, self});
}
