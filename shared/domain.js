// shared/domain.js
// Pure ES module shared between Vercel Serverless Functions (/api/*.js)
// and the PWA offline-first client fallback.

export const ECA_WATER_D1 = {
  normative: 'D.S. N.° 004-2017-MINAM (ECA Agua Cat. 3, Subcat. D1: Riego de vegetales)',
  pb: { max: 0.05, unit: 'mg/L', label: 'Plomo (Pb)' },
  as: { max: 0.10, unit: 'mg/L', label: 'Arsénico (As)' },
  cd: { max: 0.01, unit: 'mg/L', label: 'Cadmio (Cd)' },
  ph: { min: 6.5, max: 8.5, unit: 'u. pH', label: 'pH' },
};

export const ECA_SOIL_AGRI = {
  normative: 'D.S. N.° 011-2017-MINAM (ECA Suelo Agrícola)',
  pb: { max: 70, unit: 'mg/kg', label: 'Plomo (Pb)' },
  as: { max: 50, unit: 'mg/kg', label: 'Arsénico (As)' },
  cd: { max: 1.4, unit: 'mg/kg', label: 'Cadmio (Cd)' },
};

function clampNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

function clampSms(text, limit = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1).trimEnd()}.`;
}

export function evaluateEcaWater(input = {}, executionMode = 'vercel-serverless') {
  const pb = clampNumber(input.pb, 0);
  const as = clampNumber(input.as, 0);
  const cd = clampNumber(input.cd, 0);
  const phRaw = Number(input.ph);
  const ph = Number.isFinite(phRaw) ? Math.min(14, Math.max(0, phRaw)) : 7.2;
  const sector = String(input.sector || 'El Mantaro').trim().slice(0, 28) || 'El Mantaro';
  const hasPendingCitizenReport = Boolean(input.hasPendingCitizenReport);

  const pct = {
    pb: Number(((pb / ECA_WATER_D1.pb.max) * 100).toFixed(1)),
    as: Number(((as / ECA_WATER_D1.as.max) * 100).toFixed(1)),
    cd: Number(((cd / ECA_WATER_D1.cd.max) * 100).toFixed(1)),
  };

  const exceeded = [];
  const warning = [];

  if (pb > ECA_WATER_D1.pb.max) exceeded.push(`Pb (${pb.toFixed(3)} > 0.05)`);
  else if (pct.pb >= 75) warning.push(`Pb (${pct.pb}% ECA)`);

  if (as > ECA_WATER_D1.as.max) exceeded.push(`As (${as.toFixed(3)} > 0.10)`);
  else if (pct.as >= 75) warning.push(`As (${pct.as}% ECA)`);

  if (cd > ECA_WATER_D1.cd.max) exceeded.push(`Cd (${cd.toFixed(4)} > 0.01)`);
  else if (pct.cd >= 75) warning.push(`Cd (${pct.cd}% ECA)`);

  let phAlert = false;
  let phCondition = 'normal';
  let phMessageEs = 'pH dentro del rango óptimo (6.5–8.5) para riego de vegetales.';
  let phMessageQu = 'pH allinmi kachkan (6.5–8.5) chakra hichanapaq.';

  if (ph < ECA_WATER_D1.ph.min) {
    phAlert = true;
    phCondition = 'acidificacion';
    phMessageEs = `Alerta de acidificación (pH ${ph.toFixed(1)} < 6.5): aumenta la solubilidad y biodisponibilidad de Pb y Cd hacia suelos y raíces.`;
    phMessageQu = `Yaku puchqu (pH ${ph.toFixed(1)} < 6.5): Pb, Cd allpaman aswan utqay yaykunman.`;
  } else if (ph > ECA_WATER_D1.ph.max) {
    phAlert = true;
    phCondition = 'alcalinidad';
    phMessageEs = `Alerta de alcalinidad (pH ${ph.toFixed(1)} > 8.5): posible descarga alcalina o desbalance químico en el canal CIMIRM.`;
    phMessageQu = `Yaku qullpa (pH ${ph.toFixed(1)} > 8.5): CIMIRM yakupi mana allin chaqru kanman.`;
  }

  let status = 'VERDE';
  const reasons = [];

  if (exceeded.length > 0) {
    status = 'ROJO';
    reasons.push(`Supera ECA Agua Cat. 3 D1 en: ${exceeded.join(', ')}.`);
    if (phAlert) reasons.push(phMessageEs);
  } else if (warning.length > 0 || hasPendingCitizenReport || phAlert) {
    status = 'AMBAR';
    if (warning.length > 0) reasons.push(`Nivel preventivo (75%–100% del ECA) en: ${warning.join(', ')}.`);
    if (hasPendingCitizenReport) reasons.push('Existe reporte ciudadano preliminar en verificación en este sector.');
    if (phAlert) reasons.push(phMessageEs);
  } else {
    reasons.push('Todos los metales pesados evaluados están por debajo del 75% del ECA Agua Cat. 3 (D1) y el pH es estable.');
  }

  const recommendations = {
    VERDE: {
      es: 'Compuerta habilitada según turno regular del canal CIMIRM. Mantener registro periódico y limpieza de bocatoma.',
      qu: 'CIMIRM punku kichasqa kanman turnuykipi. Yaku allinmi chakra hichanapaq; qawapaylla kachun.',
    },
    AMBAR: {
      es: 'Precaución pre-compuerta: inspeccionar visualmente el canal CIMIRM, coordinar muestreo de verificación con Junta/UNCP y priorizar riego en cultivos no rastreros si persiste la anomalía.',
      qu: 'Rikchay punku manaraq kichaspa: CIMIRM yakuta qaway, Junta/UNCP-wan tupuyta mañay, ama utqaylla hichaychu.',
    },
    ROJO: {
      es: 'RETENER COMPUERTA DEL CANAL CIMIRM. Suspender riego inmediato en hortalizas y cultivos de tallo corto; activar notificación a Junta de Usuarios, ANA y OEFA con toma de muestra en cadena de custodia QR.',
      qu: 'CIMIRM PUNKUTA WICHQAY. Ama hichaychu hortalizas nisqa chakrakunata. Utqaylla willay Junta, ANA, OEFA-man QR tupuywan.',
    },
  };

  const shortSector = sector.slice(0, 14);
  const pbStr = pb.toFixed(3);
  const asStr = as.toFixed(3);
  const cdStr = cd.toFixed(3);
  const phStr = ph.toFixed(1);

  const smsTemplates = {
    VERDE: {
      es: `YAKUMANTARO VERDE [${shortSector}]: Agua CIMIRM bajo ECA D1 (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). Riego habilitado segun turno. Junta/UNCP.`,
      qu: `YAKUMANTARO QUMIR [${shortSector}]: CIMIRM yaku allinmi (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). Turnuykipi chakrata hichay. Junta/UNCP.`,
    },
    AMBAR: {
      es: `YAKUMANTARO AMBAR [${shortSector}]: Alerta preventiva (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). Verificar CIMIRM antes de abrir compuerta. Junta/UNCP.`,
      qu: `YAKUMANTARO QILLU [${shortSector}]: Rikchay! Yaku qawanapaq (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). Punku ama kichaychu qawanakama. Junta/UNCP.`,
    },
    ROJO: {
      es: `YAKUMANTARO ROJO [${shortSector}]: SUPERA ECA D1 (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). RETENER compuerta CIMIRM, no regar hortalizas. Junta/ANA.`,
      qu: `YAKUMANTARO PUKA [${shortSector}]: Yaku qanra (Pb ${pbStr} As ${asStr} Cd ${cdStr} pH ${phStr}). CIMIRM punkuta WICHQAY, ama hichaychu. Junta/ANA willay.`,
    },
  };

  const smsEs = clampSms(smsTemplates[status].es, 160);
  const smsQu = clampSms(smsTemplates[status].qu, 160);

  return {
    status,
    sector,
    normative: ECA_WATER_D1.normative,
    parameters: {
      pb: { value: pb, limit: ECA_WATER_D1.pb.max, unit: 'mg/L', percentEca: pct.pb, exceeds: pb > ECA_WATER_D1.pb.max },
      as: { value: as, limit: ECA_WATER_D1.as.max, unit: 'mg/L', percentEca: pct.as, exceeds: as > ECA_WATER_D1.as.max },
      cd: { value: cd, limit: ECA_WATER_D1.cd.max, unit: 'mg/L', percentEca: pct.cd, exceeds: cd > ECA_WATER_D1.cd.max },
      ph: { value: ph, min: ECA_WATER_D1.ph.min, max: ECA_WATER_D1.ph.max, alert: phAlert, condition: phCondition, messageEs: phMessageEs, messageQu: phMessageQu },
    },
    hasPendingCitizenReport,
    reasons,
    recommendation: recommendations[status],
    sms: {
      es: smsEs,
      qu: smsQu,
      lengths: { es: smsEs.length, qu: smsQu.length },
      maxLength: 160,
    },
    evaluatedAt: new Date().toISOString(),
    source: executionMode,
  };
}

function randomHex4() {
  const chars = '0123456789ABCDEF';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const ANOMALY_CATALOG = {
  desague_domestico: {
    label: 'Desagüe doméstico / municipal',
    entities: ['Municipalidad Distrital', 'ANA (ALA Mantaro)', 'Junta de Usuarios CIMIRM'],
    priority: 'Alta',
  },
  descarga_productiva: {
    label: 'Descarga productiva / industrial / minera',
    entities: ['OEFA (OD Junín)', 'ANA (ALA Mantaro)', 'Junta de Usuarios CIMIRM'],
    priority: 'Crítica',
  },
  coloracion_anomala: {
    label: 'Coloración anómala del agua (ocre/gris/turbia)',
    entities: ['ANA (ALA Mantaro)', 'OEFA (OD Junín)', 'UNCP–FIS Laboratorio'],
    priority: 'Alta',
  },
  espuma_sedimentos: {
    label: 'Espuma persistente / sedimentos metálicos',
    entities: ['OEFA (OD Junín)', 'ANA (ALA Mantaro)', 'Junta de Usuarios CIMIRM'],
    priority: 'Media-Alta',
  },
};

export function anonymizeCitizenReport(input = {}, executionMode = 'vercel-serverless') {
  const anomalyKey = ANOMALY_CATALOG[input.anomalyType] ? input.anomalyType : 'coloracion_anomala';
  const catalog = ANOMALY_CATALOG[anomalyKey];
  const sector = String(input.sector || 'El Mantaro').trim().slice(0, 60) || 'El Mantaro';
  const description = String(input.description || '').trim().slice(0, 600);

  if (description.length < 8) {
    throw new Error('La descripción breve debe tener al menos 8 caracteres para generar la ficha técnica.');
  }

  const lat = Number.isFinite(Number(input.lat)) ? Number(Number(input.lat).toFixed(4)) : -11.8235;
  const lng = Number.isFinite(Number(input.lng)) ? Number(Number(input.lng).toFixed(4)) : -75.3881;

  // Ley N.° 29733: any PII optionally submitted is explicitly discarded and never returned
  const strippedPiiFields = [];
  for (const field of ['reporterName', 'dni', 'phone', 'email', 'address']) {
    if (input[field]) strippedPiiFields.push(field);
  }

  const anonymousToken = `DEN-${randomHex4()}`;
  const createdAt = new Date().toISOString();

  const photoSummary = input.photoMeta
    ? {
        included: true,
        format: 'image/webp',
        originalKb: Number(input.photoMeta.originalKb || 0),
        compressedKb: Number(input.photoMeta.compressedKb || 0),
        savingsPercent: Number(input.photoMeta.savingsPercent || 0),
        exifStripped: true,
      }
    : { included: false, exifStripped: true };

  return {
    token: anonymousToken,
    classification: 'Reporte preliminar',
    status: 'En verificación',
    privacyCompliance: {
      law: 'Ley N.° 29733 (Ley de Protección de Datos Personales del Perú)',
      mechanism: 'Seudonimización en origen con token aleatorio DEN-XXXX; sin almacenamiento de nombre, DNI, teléfono ni metadatos EXIF.',
      strippedPiiFields,
    },
    fichaTecnica: {
      codigoAnonimo: anonymousToken,
      fechaRegistroIso: createdAt,
      sector,
      tramoReferencial: `Canal CIMIRM / Río Mantaro — Sector ${sector}`,
      coordenadasReferenciales: { lat, lng, precision: 'tramo_operativo' },
      tipoAnomalia: catalog.label,
      tipoAnomaliaKey: anomalyKey,
      prioridadSugerida: catalog.priority,
      descripcionHecho: description,
      evidenciaFotografica: photoSummary,
      entidadesDerivacion: catalog.entities,
      accionPreCompuerta: 'Activar semáforo ÁMBAR preventivo en el sector hasta verificación de Junta CIMIRM / laboratorio UNCP.',
      notaEtica: 'Reporte preliminar ciudadano sujeto a validación técnica. No se publica identidad del denunciante ni titularidad de parcelas.',
    },
    source: executionMode,
  };
}

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildSiniaExport(input = {}, executionMode = 'vercel-serverless') {
  const records = Array.isArray(input.records) ? input.records : [];
  const format = String(input.format || 'csv').toLowerCase() === 'geojson' ? 'geojson' : 'csv';
  const generatedAt = new Date().toISOString();

  const normalized = records.map((r, idx) => {
    // Round coordinates to 3 decimals (~110m aggregated reach centroid, never parcel-level)
    const lat = Number.isFinite(Number(r.lat)) ? Number(Number(r.lat).toFixed(3)) : -11.95;
    const lng = Number.isFinite(Number(r.lng)) ? Number(Number(r.lng).toFixed(3)) : -75.32;
    return {
      codigo_muestra: String(r.code || `YM-2026-${String(idx + 1).padStart(3, '0')}`),
      matriz: String(r.matrix || 'Agua'),
      cultivo: String(r.crop || 'N/A'),
      sector: String(r.sector || 'El Mantaro'),
      tramo_agregado: String(r.reach || `Tramo CIMIRM ${r.sector || 'El Mantaro'}`),
      lat_centroide: lat,
      lng_centroide: lng,
      estado_custodia: String(r.custodyState || 'Validada'),
      etiqueta_validacion: String(r.validationLabel || 'Validado en laboratorio'),
      pb: r.pb ?? '',
      as: r.as ?? '',
      cd: r.cd ?? '',
      ph: r.ph ?? '',
      unidad: String(r.matrix || '').toLowerCase().includes('agua') ? 'mg/L' : 'mg/kg',
      fecha_iso: String(r.date || generatedAt),
      entidad_origen: String(r.origin || 'YakuMantaro Alerta / UNCP–FIS'),
      nivel_acceso: 'Nivel 1 - Agregado por tramo (SINIA interoperable)',
    };
  });

  if (format === 'geojson') {
    const featureCollection = {
      type: 'FeatureCollection',
      name: 'YakuMantaro_SINIA_Export',
      metadata: {
        standard: 'SINIA – MINAM Perú (Interoperabilidad GeoJSON RFC 7946)',
        generatedAt,
        privacyNotice: 'Coordenadas agregadas por centroide de tramo; sin identificación de parcelas individuales.',
        recordCount: normalized.length,
      },
      features: normalized.map((row) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [row.lng_centroide, row.lat_centroide],
        },
        properties: row,
      })),
    };
    return {
      format: 'geojson',
      mimeType: 'application/geo+json; charset=utf-8',
      filename: `yakumantaro-sinia-${generatedAt.slice(0, 10)}.geojson`,
      recordCount: normalized.length,
      content: JSON.stringify(featureCollection, null, 2),
      source: executionMode,
    };
  }

  const headers = [
    'codigo_muestra',
    'matriz',
    'cultivo',
    'sector',
    'tramo_agregado',
    'lat_centroide',
    'lng_centroide',
    'estado_custodia',
    'etiqueta_validacion',
    'pb',
    'as',
    'cd',
    'ph',
    'unidad',
    'fecha_iso',
    'entidad_origen',
    'nivel_acceso',
  ];

  const lines = [
    headers.join(','),
    ...normalized.map((row) => headers.map((h) => csvEscape(row[h])).join(',')),
  ];

  return {
    format: 'csv',
    mimeType: 'text/csv; charset=utf-8',
    filename: `yakumantaro-sinia-${generatedAt.slice(0, 10)}.csv`,
    recordCount: normalized.length,
    content: lines.join('\n'),
    source: executionMode,
  };
}
