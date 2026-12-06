import {normalizeVessel} from './route-engine.mjs';

const KEYS = ['length', 'beam', 'draught', 'airDraught'];
const DIMENSION = String.raw`(\d+(?:[.,]\d+)?)`;
const DIMENSIONS = new RegExp(
  `^${DIMENSION}\\s*[×x]\\s*${DIMENSION}\\s*[×x]\\s*${DIMENSION}(?:\\s*m)?$`, 'i'
);

function readValid(values, keys) {
  const valid = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return valid;
  for (const key of keys) {
    if (!Object.hasOwn(values, key)) continue;
    const value = values[key];
    if (typeof value !== 'number' && typeof value !== 'string') continue;
    try {
      Object.assign(valid, normalizeVessel({[key]:value}));
    } catch {
      // An invalid measurement must not discard other explicitly provided ones.
    }
  }
  return valid;
}

// Reference registry values are separate from saved/confirmed navigation values.
export function readNavigationProfile(ship) {
  const saved = readValid(ship?.navigationDimensions, KEYS);
  const fields = typeof ship?.dimensions === 'string' ? DIMENSIONS.exec(ship.dimensions.trim()) : null;
  const reference = fields ? readValid({length:fields[1], beam:fields[2], draught:fields[3]}, KEYS.slice(0, 3)) : {};
  return {saved, reference};
}
