// Official overview overlays (EPSG:3857). Never used as routing input.
function wms(url, label, layers, minZoom, source, sourceUrl, zIndex) {
  return Object.freeze({url, label, sourceUrl, options: Object.freeze({
    layers, minZoom, zIndex, version: '1.3.0', format: 'image/png',
    transparent: true, crossOrigin: 'anonymous',
    attribution: `<a href="${sourceUrl}">${source}</a>`
  })});
}

export const KAART_OBJECTEN = Object.freeze({
  boeien: wms(
    'https://service.pdok.nl/rws/vaarwegmarkeringen-nederland/wms/v1_0',
    'Boeien', 'markdrijvendrd', 11, 'Rijkswaterstaat / PDOK',
    'https://www.pdok.nl/ogc-webservices/-/article/vaarwegmarkeringen-nederland', 450
  ),
  // FIS WMS advertises maximum scale denominator 25,000. At working
  // Leaflet tile scales (256px, EPSG:3857), show from zoom level 15.
  bruggen: wms(
    'https://geo.rijkswaterstaat.nl/services/ogc/gdr/fis_vnds/ows',
    'Bruggen (vanaf zoomniveau 15)', 'brug', 15, 'Rijkswaterstaat / FIS',
    'https://www.rijkswaterstaat.nl/zakelijk/open-data/nautische-data', 451
  )
});

export const KAART_OBJECTEN_NOTE =
  'Boeien en bruggen uit Rijkswaterstaat. De lagen zijn niet volledig en tonen geen actuele verplaatsingen, brugbediening, stremmingen of doorvaarthoogten. Gebruik actuele vaarkaarten en Vaarweginformatie.';
