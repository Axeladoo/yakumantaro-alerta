// src/mapModule.js
// Carga diferida de Leaflet.js para mantener el bundle inicial ligero (Green IT).
// Muestra ZONAS AGREGADAS POR TRAMO (nunca parcelas individuales públicas).

import { HISTORICAL_SOIL_ZONES } from './data.js';

let L = null;
let mainMap = null;
let dynamicLayerGroup = null;
let pickerMap = null;
let pickerMarker = null;

async function ensureLeaflet() {
  if (!L) {
    const [leafletMod] = await Promise.all([
      import('leaflet'),
      import('leaflet/dist/leaflet.css'),
    ]);
    L = leafletMod.default || leafletMod;
  }
  return L;
}

// Trazo referencial simplificado del corredor Río Mantaro / Canal CIMIRM (Jauja -> Huancayo)
const MANTARO_CORRIDOR_LINE = [
  [-11.775, -75.495], // Jauja
  [-11.805, -75.405], // Muqui
  [-11.823, -75.388], // El Mantaro
  [-11.832, -75.415], // Muquiyauyo
  [-11.915, -75.340], // Concepción / Matahuasi
  [-12.065, -75.210], // Huancayo
];

export async function initMainGisMap(containerId, samples = [], reports = []) {
  const leaflet = await ensureLeaflet();
  const container = document.getElementById(containerId);
  if (!container) return null;

  if (mainMap) {
    mainMap.invalidateSize();
    updateDynamicMapMarkers(samples, reports);
    return mainMap;
  }

  mainMap = leaflet.map(container, {
    center: [-11.95, -75.32],
    zoom: 11,
    scrollWheelZoom: false,
  });

  // OpenStreetMap tiles (si está offline, los polígonos vectoriales y popups siguen 100% operativos)
  leaflet
    .tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 16,
      attribution: '&copy; OpenStreetMap | Capas agregadas UNCP–FIS',
    })
    .addTo(mainMap);

  // Trazo referencial del eje Río Mantaro / Canal CIMIRM
  leaflet
    .polyline(MANTARO_CORRIDOR_LINE, {
      color: '#14532D',
      weight: 4,
      opacity: 0.85,
      dashArray: '8 6',
    })
    .addTo(mainMap)
    .bindPopup(
      '<strong>Eje Río Mantaro – Canal CIMIRM</strong><br/>Corredor hidroagrícola Jauja–Huancayo (vista referencial por tramo).'
    );

  // Polígonos AGREGADOS POR TRAMO (datos reales publicados, nunca parcelas individuales)
  HISTORICAL_SOIL_ZONES.forEach((zone) => {
    const poly = leaflet
      .polygon(zone.polygon, {
        color: zone.color,
        fillColor: zone.color,
        fillOpacity: 0.24,
        weight: 2.5,
      })
      .addTo(mainMap);

    poly.bindPopup(`
      <div class="map-popup">
        <span class="popup-tag popup-tag-hist">${zone.classification}</span>
        <h4>${zone.name}</h4>
        <p><strong>Nivel agregado:</strong> ${zone.riskLevel}</p>
        <p><strong>Fuente:</strong> ${zone.citation}</p>
        <p><strong>Muestra:</strong> ${zone.sampleInfo}</p>
        <ul>
          <li><strong>Pb:</strong> ${zone.metrics.pb}</li>
          <li><strong>As:</strong> ${zone.metrics.as}</li>
          <li><strong>Cd:</strong> ${zone.metrics.cd}</li>
        </ul>
        <p class="popup-eca">Ref. ECA Suelo Agrícola (D.S. N.° 011-2017-MINAM): Pb 70 | As 50 | Cd 1.4 mg/kg</p>
        <p class="popup-ethic"><em>Zona agregada por tramo. No identifica parcelas individuales.</em></p>
      </div>
    `);

    leaflet
      .circleMarker(zone.centroid, {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: zone.color,
        fillOpacity: 0.95,
      })
      .addTo(mainMap)
      .bindTooltip(`${zone.sector} (${zone.citation})`, { direction: 'top' });
  });

  dynamicLayerGroup = leaflet.layerGroup().addTo(mainMap);
  updateDynamicMapMarkers(samples, reports);

  setTimeout(() => {
    if (mainMap) mainMap.invalidateSize();
  }, 150);

  return mainMap;
}

export function updateDynamicMapMarkers(samples = [], reports = []) {
  if (!L || !dynamicLayerGroup) return;
  dynamicLayerGroup.clearLayers();

  samples.forEach((s) => {
    if (!Number.isFinite(Number(s.lat)) || !Number.isFinite(Number(s.lng))) return;
    const isValid = s.custodyState === 'Validada';
    L.circleMarker([Number(s.lat), Number(s.lng)], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: isValid ? '#15803D' : '#1B7A43',
      fillOpacity: 0.95,
    })
      .addTo(dynamicLayerGroup)
      .bindPopup(`
        <div class="map-popup">
          <span class="popup-tag ${isValid ? 'popup-tag-val' : 'popup-tag-pre'}">${s.validationLabel}</span>
          <h4>Muestra QR: ${s.code}</h4>
          <p><strong>Matriz:</strong> ${s.matrix} ${s.crop && s.crop !== 'N/A (Canal CIMIRM)' ? `(${s.crop})` : ''}</p>
          <p><strong>Sector:</strong> ${s.sector}</p>
          <p><strong>Cadena de custodia:</strong> ${s.custodyState}</p>
          <p class="popup-ethic"><em>Coordenada agregada a centroide de tramo (3 decimales).</em></p>
        </div>
      `);
  });

  reports.forEach((r) => {
    if (!Number.isFinite(Number(r.lat)) || !Number.isFinite(Number(r.lng))) return;
    L.circleMarker([Number(r.lat), Number(r.lng)], {
      radius: 7,
      color: '#ffffff',
      weight: 2,
      fillColor: r.status === 'Validado y derivado a ANA/OEFA' ? '#DC2626' : '#D97706',
      fillOpacity: 0.95,
    })
      .addTo(dynamicLayerGroup)
      .bindPopup(`
        <div class="map-popup">
          <span class="popup-tag popup-tag-pre">${r.classification}</span>
          <h4>${r.token || 'Reporte'} · ${r.sector}</h4>
          <p>${r.anomalyLabel || r.title}</p>
          <p><strong>Estado:</strong> ${r.status}</p>
        </div>
      `);
  });
}

export async function initCoordinatePicker(containerId, initialCoords, onSelect) {
  const leaflet = await ensureLeaflet();
  const container = document.getElementById(containerId);
  if (!container) return null;

  const lat = Number(initialCoords?.lat) || -11.8235;
  const lng = Number(initialCoords?.lng) || -75.3881;

  if (pickerMap) {
    pickerMap.invalidateSize();
    pickerMap.setView([lat, lng], 12);
    if (pickerMarker) pickerMarker.setLatLng([lat, lng]);
    return pickerMap;
  }

  pickerMap = leaflet.map(container, {
    center: [lat, lng],
    zoom: 12,
  });

  leaflet
    .tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 16,
      attribution: '&copy; OpenStreetMap',
    })
    .addTo(pickerMap);

  pickerMarker = leaflet
    .circleMarker([lat, lng], {
      radius: 9,
      color: '#ffffff',
      weight: 2,
      fillColor: '#DC2626',
      fillOpacity: 0.95,
    })
    .addTo(pickerMap);

  pickerMap.on('click', (e) => {
    const pickedLat = Number(e.latlng.lat.toFixed(4));
    const pickedLng = Number(e.latlng.lng.toFixed(4));
    pickerMarker.setLatLng([pickedLat, pickedLng]);
    onSelect({ lat: pickedLat, lng: pickedLng });
  });

  setTimeout(() => {
    if (pickerMap) pickerMap.invalidateSize();
  }, 150);

  return pickerMap;
}

export function invalidateMainMap() {
  if (mainMap) {
    setTimeout(() => mainMap.invalidateSize(), 100);
  }
}
