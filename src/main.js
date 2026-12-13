import './styles.css';
import {
  evaluateEcaWater,
  anonymizeCitizenReport,
  buildSiniaExport,
} from '../shared/domain.js';
import { t, BILINGUAL_PHRASEBOOK } from './i18n.js';
import {
  SECTOR_INITIAL_WATER,
  HISTORICAL_SOIL_ZONES,
  BASIN_REFERENCE_NOTE,
  INITIAL_FEED_ITEMS,
  GATE_SCHEDULES,
  INITIAL_QR_SAMPLES,
  SUSTAINABILITY_METRICS,
} from './data.js';
import {
  enqueueOfflineItem,
  getSyncQueue,
  removeQueueItem,
  saveLocalSnapshot,
  loadLocalSnapshot,
} from './db.js';
import { compressPhotoToWebP, formatKbLabel } from './imageCompressor.js';
import { speakAlert, stopSpeaking, isSpeechSupported } from './speech.js';
import { renderQrSvg } from './qrModule.js';
import {
  initMainGisMap,
  updateDynamicMapMarkers,
  initCoordinatePicker,
  invalidateMainMap,
} from './mapModule.js';

// ===== ESTADO GLOBAL DE LA PWA =====
const state = {
  lang: 'es',
  smsLang: 'es',
  activeRole: 'farmer',
  activeSubtabs: {
    farmer: 'farmer-alert',
    tech: 'tech-validate',
  },
  activeSector: 'El Mantaro',
  simulatedOffline: false,
  isSpeaking: false,
  totalWebpSavedKb: 0,
  compressedPhoto: null,
  sectorWater: JSON.parse(JSON.stringify(SECTOR_INITIAL_WATER)),
  lastEvaluation: null,
  feedItems: JSON.parse(JSON.stringify(INITIAL_FEED_ITEMS)),
  qrSamples: JSON.parse(JSON.stringify(INITIAL_QR_SAMPLES)),
  syncQueue: [],
};

const ICON_CHECK = '<svg class="ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
const ICON_FILE = '<svg class="ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>';
const ICON_QR = '<svg class="ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/></svg>';
const ICON_VOL = '<svg class="ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function isEffectivelyOffline() {
  return state.simulatedOffline || !navigator.onLine;
}

function showToast(message, tone = 'green') {
  const region = $('#toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = `toast ${tone === 'amber' ? 'toast-amber' : tone === 'red' ? 'toast-red' : ''}`;
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

// ===== LLAMADAS SERVERLESS CON FALLBACK OFFLINE TOTAL =====
async function callApiOrOffline(endpoint, payload, offlineFn) {
  if (isEffectivelyOffline()) {
    return offlineFn(payload, 'offline-fallback');
  }
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch {
    return offlineFn(payload, 'offline-fallback');
  }
}

// ===== CONECTIVIDAD Y COLA INDEXEDDB =====
function updateConnectivityUI() {
  const offline = isEffectivelyOffline();
  const badge = $('#conn-badge');
  const label = $('#conn-label');
  const countEl = $('#queue-count');
  const syncBtn = $('#btn-sync-now');

  badge.classList.toggle('conn-offline', offline);
  badge.classList.toggle('conn-online', !offline);
  label.textContent = offline ? t('statusOffline', state.lang) : t('statusOnline', state.lang);

  const qLen = state.syncQueue.length;
  countEl.textContent = String(qLen);
  syncBtn.classList.toggle('hidden', offline || qLen === 0);
}

async function refreshSyncQueue() {
  state.syncQueue = await getSyncQueue();
  updateConnectivityUI();
}

async function syncPendingQueue() {
  if (isEffectivelyOffline()) return;
  await refreshSyncQueue();
  if (state.syncQueue.length === 0) return;

  let synced = 0;
  for (const item of state.syncQueue) {
    try {
      const res = await fetch(item.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.payload),
      });
      if (res.ok) {
        await removeQueueItem(item.id);
        synced += 1;
      }
    } catch {
      break;
    }
  }
  await refreshSyncQueue();
  if (synced > 0) {
    showToast(`Sincronización automática completada: ${synced} registro(s) enviados al servidor Vercel.`, 'green');
  }
}

// ===== TRADUCCIÓN CASTELLANO / QUECHUA WANKA =====
function applyLanguage(lang) {
  state.lang = lang;
  state.smsLang = lang;
  document.documentElement.lang = lang === 'qu' ? 'qu' : 'es-PE';

  $('#btn-lang-es').classList.toggle('active', lang === 'es');
  $('#btn-lang-es').setAttribute('aria-pressed', String(lang === 'es'));
  $('#btn-lang-qu').classList.toggle('active', lang === 'qu');
  $('#btn-lang-qu').setAttribute('aria-pressed', String(lang === 'qu'));

  $$('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key, lang);
  });

  updateConnectivityUI();
  if (state.lastEvaluation) {
    renderHeroSemaphore(state.lastEvaluation);
    renderFarmerSimpleView(state.lastEvaluation);
    renderSmsPhone(state.lastEvaluation);
    renderTechSmsPreview(state.lastEvaluation);
  }
}

// ===== EVALUACIÓN ECA Y RENDER DEL SEMÁFORO HERO, AGRICULTOR Y TÉCNICO =====
async function evaluateSectorAndRender(sectorName, customValues = null) {
  const base = state.sectorWater[sectorName] || state.sectorWater['El Mantaro'];
  const payload = customValues
    ? { ...base, ...customValues, sector: sectorName }
    : {
        sector: sectorName,
        pb: base.pb,
        as: base.as,
        cd: base.cd,
        ph: base.ph,
        hasPendingCitizenReport: base.hasPendingCitizenReport,
      };

  // Actualizar estado guardado del sector
  state.sectorWater[sectorName] = {
    ...base,
    pb: Number(payload.pb),
    as: Number(payload.as),
    cd: Number(payload.cd),
    ph: Number(payload.ph),
    hasPendingCitizenReport: Boolean(payload.hasPendingCitizenReport),
  };

  const result = await callApiOrOffline('/api/evaluate-eca', payload, evaluateEcaWater);
  state.lastEvaluation = result;
  renderHeroSemaphore(result);
  renderFarmerSimpleView(result);
  renderEcaDetails(result);
  renderSmsPhone(result);
  renderTechSmsPreview(result);
  syncEcaFormInputs(sectorName);
  return result;
}

function renderHeroSemaphore(ev) {
  const card = $('#hero-semaphore-card');
  const statusLower = ev.status.toLowerCase();
  card.classList.remove('status-verde', 'status-ambar', 'status-rojo');
  card.classList.add(`status-${statusLower}`);

  $('#light-green').classList.toggle('active', ev.status === 'VERDE');
  $('#light-amber').classList.toggle('active', ev.status === 'AMBAR');
  $('#light-red').classList.toggle('active', ev.status === 'ROJO');

  const sectorInfo = state.sectorWater[ev.sector];
  $('#hero-canal-name').textContent = sectorInfo ? sectorInfo.canal : `Canal CIMIRM — Sector ${ev.sector}`;

  const titleKey =
    ev.status === 'VERDE' ? 'statusVerde' : ev.status === 'ROJO' ? 'statusRojo' : 'statusAmbar';
  $('#hero-status-title').textContent = t(titleKey, state.lang);
  $('#hero-recommendation').textContent =
    state.lang === 'qu' ? ev.recommendation.qu : ev.recommendation.es;

  const p = ev.parameters;
  const barTone = (pct) => (pct > 100 ? 'fill-red' : pct >= 75 ? 'fill-amber' : 'fill-green');
  const phFillTone = p.ph.alert ? 'fill-red' : 'fill-green';
  const phWidth = Math.min(100, Math.max(8, (p.ph.value / 14) * 100));

  $('#hero-param-bars').innerHTML = `
    <div class="param-item">
      <div class="param-head"><strong>Plomo (Pb)</strong><span>${p.pb.value.toFixed(3)} mg/L</span></div>
      <div class="param-track"><div class="param-fill ${barTone(p.pb.percentEca)}" style="width:${Math.min(100, p.pb.percentEca)}%"></div></div>
      <span class="param-sub">${p.pb.percentEca}% del ECA (0.05 mg/L)</span>
    </div>
    <div class="param-item">
      <div class="param-head"><strong>Arsénico (As)</strong><span>${p.as.value.toFixed(3)} mg/L</span></div>
      <div class="param-track"><div class="param-fill ${barTone(p.as.percentEca)}" style="width:${Math.min(100, p.as.percentEca)}%"></div></div>
      <span class="param-sub">${p.as.percentEca}% del ECA (0.10 mg/L)</span>
    </div>
    <div class="param-item">
      <div class="param-head"><strong>Cadmio (Cd)</strong><span>${p.cd.value.toFixed(4)} mg/L</span></div>
      <div class="param-track"><div class="param-fill ${barTone(p.cd.percentEca)}" style="width:${Math.min(100, p.cd.percentEca)}%"></div></div>
      <span class="param-sub">${p.cd.percentEca}% del ECA (0.01 mg/L)</span>
    </div>
    <div class="param-item">
      <div class="param-head"><strong>pH (Biodisponibilidad)</strong><span>${p.ph.value.toFixed(1)} u.</span></div>
      <div class="param-track"><div class="param-fill ${phFillTone}" style="width:${phWidth}%"></div></div>
      <span class="param-sub">${p.ph.alert ? 'Fuera de rango (6.5–8.5)' : 'Óptimo (6.5–8.5)'}</span>
    </div>
  `;

  $('#hero-eval-source').textContent =
    ev.source === 'offline-fallback'
      ? 'Respaldo Offline local'
      : 'API Vercel /api/evaluate-eca';
}

function renderFarmerSimpleView(ev) {
  const card = $('#farmer-water-card');
  if (!card) return;

  const statusLower = ev.status.toLowerCase();
  card.classList.remove('status-verde', 'status-ambar', 'status-rojo');
  card.classList.add(`status-${statusLower}`);

  $('#farmer-light-green').classList.toggle('active', ev.status === 'VERDE');
  $('#farmer-light-amber').classList.toggle('active', ev.status === 'AMBAR');
  $('#farmer-light-red').classList.toggle('active', ev.status === 'ROJO');

  const sectorInfo = state.sectorWater[ev.sector];
  $('#farmer-sector-label').textContent = sectorInfo ? sectorInfo.canal : `Sector ${ev.sector} · Canal CIMIRM`;

  const isQu = state.lang === 'qu';
  const copy = {
    VERDE: {
      titleEs: 'VERDE · Puedes regar con normalidad',
      titleQu: 'QUMIR · Chakra hichay allinmi',
      textEs: 'El agua del canal está en nivel seguro para tus cultivos. Abre la compuerta en tu turno habitual.',
      textQu: 'CIMIRM yakuqa allinmi kachkan. Turnuykipi punkuta kichay hinaspa chakraykita hichay.',
      tipsEs: [
        'Abre tu compuerta en el horario asignado por la Junta.',
        'Si notas espuma o color extraño luego, envía un reporte anónimo.',
      ],
      tipsQu: [
        'Junta nisqan horapi punkuykita kichay.',
        'Qanra yakuta rikuspqa, pakasqa willakuyta apachiy.',
      ],
    },
    AMBAR: {
      titleEs: 'ÁMBAR · Precaución antes de abrir compuertas',
      titleQu: 'QILLU · Rikchay, manaraq punku kichaspa',
      textEs: 'Hay una alerta preventiva o un reporte ciudadano en revisión. Revisa el agua antes de regar.',
      textQu: 'Yakuqa qawanapaqmi kachkan. Punkuta ama utqaylla kichaychu, Junta/UNCP willakuyta suyay.',
      tipsEs: [
        'Observa el color y olor del canal antes de abrir tu toma.',
        'Evita regar hortalizas de hoja hasta la confirmación de la Junta CIMIRM.',
      ],
      tipsQu: [
        'Yaku llimpinta qaway manaraq chakraman yaykuchispa.',
        'Hortalizas chakrakunata ama hichaychu Junta chiqapchanankama.',
      ],
    },
    ROJO: {
      titleEs: 'ROJO · NO abrir la compuerta',
      titleQu: 'PUKA · CIMIRM punkuta WICHQAY',
      textEs: 'Se detectó agua con riesgo alto para los cultivos. Retén la compuerta y espera el aviso de la Junta.',
      textQu: 'Yakupi qanra metal llumpaymi kachkan. Punkuta wichqay, ama hichaychu chakraykita.',
      tipsEs: [
        'Mantén cerrada la compuerta del canal CIMIRM hasta nuevo aviso.',
        'No riegues lechuga, papa ni hortalizas con esta agua.',
        'Espera el SMS de confirmación cuando el agua vuelva a Verde.',
      ],
      tipsQu: [
        'CIMIRM punkuta wichqasqalla hapichiy musuq willakuy chayamunankama.',
        'Ama hichaychu papa nitaq hortalizas chakrakunata.',
        'Qumir SMS willakuyta suyay.',
      ],
    },
  }[ev.status] || {};

  $('#farmer-status-title').textContent = isQu ? copy.titleQu : copy.titleEs;
  $('#farmer-action-text').textContent = isQu ? copy.textQu : copy.textEs;
  const tips = isQu ? copy.tipsQu : copy.tipsEs;
  $('#farmer-action-tips').innerHTML = (tips || []).map((line) => `<li>${line}</li>`).join('');
}

function renderTechSmsPreview(ev) {
  const esEl = $('#tech-sms-es-text');
  if (!esEl) return;
  const esText = ev.sms.es;
  const quText = ev.sms.qu;
  esEl.textContent = esText;
  $('#tech-sms-es-len').textContent = String(esText.length);
  $('#tech-sms-qu-text').textContent = quText;
  $('#tech-sms-qu-len').textContent = String(quText.length);
  const ok = esText.length <= 160 && quText.length <= 160;
  $('#tech-sms-len-pill').textContent = ok ? '1 SMS 2G OK (≤160)' : 'Revisar largo';
}

function renderEcaDetails(ev) {
  const el = $('#eca-evaluation-details');
  const badgeClass =
    ev.status === 'VERDE' ? 'badge-green' : ev.status === 'ROJO' ? 'badge-red' : 'badge-amber';
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.45rem;">
      <span class="badge ${badgeClass}">Semáforo: ${ev.status}</span>
      <span class="badge badge-info">${ev.source === 'offline-fallback' ? 'Ejecución Offline local' : 'Respuesta API /api/evaluate-eca'}</span>
    </div>
    <p style="margin:0.25rem 0;"><strong>Diagnóstico:</strong> ${ev.reasons.join(' ')}</p>
    <p style="margin:0.25rem 0;"><strong>Acción pre-compuerta:</strong> ${ev.recommendation.es}</p>
    <p style="margin:0.25rem 0;color:var(--muted);"><strong>Norma:</strong> ${ev.normative}</p>
  `;
}

function renderSmsPhone(ev) {
  const isQu = state.smsLang === 'qu';
  const text = isQu ? ev.sms.qu : ev.sms.es;
  const len = text.length;

  $('#sms-btn-es').classList.toggle('active', !isQu);
  $('#sms-btn-qu').classList.toggle('active', isQu);

  const now = new Date();
  $('#sms-time').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  $('#sms-text-display').textContent = text;
  $('#sms-char-count').textContent = `${len} / 160 caracteres`;
  $('#sms-segment-ok').textContent = len <= 160 ? '1 SMS 2G OK' : 'Excede 160';
}

function syncEcaFormInputs(sectorName) {
  const d = state.sectorWater[sectorName];
  if (!d) return;
  $('#eca-sector').value = sectorName;
  $('#eca-pb').value = d.pb;
  $('#eca-pb-range').value = Math.min(0.12, d.pb);
  $('#eca-as').value = d.as;
  $('#eca-as-range').value = Math.min(0.25, d.as);
  $('#eca-cd').value = d.cd;
  $('#eca-cd-range').value = Math.min(0.03, d.cd);
  $('#eca-ph').value = d.ph;
  $('#eca-ph-range').value = d.ph;
  $('#eca-citizen-flag').checked = Boolean(d.hasPendingCitizenReport);
}

// ===== NAVEGACIÓN POR 3 ROLES Y SUB-PESTAÑAS =====
function switchRole(roleId, subtabId = null) {
  state.activeRole = roleId;

  $$('.role-card-btn').forEach((btn) => {
    const active = btn.dataset.role === roleId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  $$('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.roleJump === roleId);
  });

  $$('.role-panel-section').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `role-panel-${roleId}`);
  });

  if (subtabId && (roleId === 'farmer' || roleId === 'tech')) {
    switchSubtab(roleId, subtabId);
    return;
  }

  if (roleId === 'farmer' && state.activeSubtabs.farmer === 'farmer-map') {
    initMainGisMap('gis-map', state.qrSamples, getCitizenReports()).then(() => {
      invalidateMainMap();
    });
  } else if (roleId === 'tech') {
    renderJuntaPanel();
  }
}

function switchSubtab(roleGroup, subtabId) {
  state.activeSubtabs[roleGroup] = subtabId;

  $$(`.subtab-btn[data-role-group="${roleGroup}"]`).forEach((btn) => {
    const active = btn.dataset.subtab === subtabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  $$(`.subtab-panel[data-role-group="${roleGroup}"]`).forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `subpanel-${subtabId}`);
  });

  if (subtabId === 'farmer-map') {
    initMainGisMap('gis-map', state.qrSamples, getCitizenReports()).then(() => {
      invalidateMainMap();
    });
  } else if (subtabId === 'tech-validate') {
    renderJuntaPanel();
  }
}

function getCitizenReports() {
  return state.feedItems.filter((item) => Boolean(item.token));
}

// ===== DESCARGA DE ARCHIVOS =====
function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ===== VALIDACIÓN JUNTA / UNCP =====
function renderJuntaPanel() {
  const list = $('#junta-reports-list');
  if (!list) return;
  const reports = getCitizenReports();
  const validatedCount = reports.filter((r) => r.status === 'Validado y derivado a ANA/OEFA').length;
  const pendingCount = reports.length - validatedCount;

  const pendingBadge = $('#junta-pending-count');
  const validatedBadge = $('#junta-validated-count');
  if (pendingBadge) pendingBadge.textContent = `${pendingCount} pendiente${pendingCount === 1 ? '' : 's'}`;
  if (validatedBadge) validatedBadge.textContent = `${validatedCount} validado${validatedCount === 1 ? '' : 's'}`;

  if (reports.length === 0) {
    list.innerHTML = '<p class="helper-text">No hay reportes ciudadanos preliminares registrados.</p>';
    return;
  }

  list.innerHTML = reports
    .map((r) => {
      const validated = r.status === 'Validado y derivado a ANA/OEFA';
      return `
        <div class="junta-item">
          <div class="junta-item-head">
            <strong>${r.token} · ${r.sector}</strong>
            <span class="badge ${validated ? 'badge-red' : 'badge-amber'}">${r.status}</span>
          </div>
          <p class="helper-text" style="margin:0.3rem 0;">${r.summary}</p>
          <div class="junta-item-actions">
            ${
              validated
                ? '<span class="badge badge-green">Derivado a ANA/OEFA y semáforo actualizado</span>'
                : `<button type="button" class="btn btn-sm btn-secondary" data-validate-token="${r.token}">${ICON_CHECK} <span>Validar y derivar a ANA/OEFA</span></button>`
            }
            <button type="button" class="btn btn-sm btn-outline" data-download-ficha="${r.token}">${ICON_FILE} <span>Descargar ficha técnica</span></button>
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-validate-token]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const token = btn.getAttribute('data-validate-token');
      const report = state.feedItems.find((x) => x.token === token);
      if (!report) return;

      report.status = 'Validado y derivado a ANA/OEFA';
      report.classification = 'Validado en laboratorio';
      report.badgeType = 'validated';
      if (report.fichaTecnica) {
        report.fichaTecnica.estadoValidacion = 'Validado y derivado a ANA/OEFA';
        report.fichaTecnica.fechaValidacionIso = new Date().toISOString();
      }

      // Actualizar automáticamente el semáforo del sector a ROJO si el reporte fue confirmado
      const targetSector = state.sectorWater[report.sector] ? report.sector : 'El Mantaro';
      state.activeSector = targetSector;
      $$('.sector-btn').forEach((b) => b.classList.toggle('active', b.dataset.sector === targetSector));

      const current = state.sectorWater[targetSector];
      await evaluateSectorAndRender(targetSector, {
        pb: Math.max(current.pb, 0.064),
        as: Math.max(current.as, 0.112),
        cd: Math.max(current.cd, 0.013),
        ph: Math.min(current.ph, 6.1),
        hasPendingCitizenReport: false,
      });

      renderJuntaPanel();
      renderFeed();
      updateDynamicMapMarkers(state.qrSamples, getCitizenReports());
      await saveLocalSnapshot('feedItems', state.feedItems);
      showToast(`Reporte ${token} validado y derivado a ANA/OEFA. Semáforo de ${targetSector} actualizado a ROJO.`, 'red');
    });
  });

  list.querySelectorAll('[data-download-ficha]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const token = btn.getAttribute('data-download-ficha');
      const report = state.feedItems.find((x) => x.token === token);
      if (!report) return;
      const ficha = report.fichaTecnica || {
        codigoAnonimo: report.token,
        sector: report.sector,
        descripcion: report.summary,
        estado: report.status,
      };
      downloadTextFile(
        `ficha-tecnica-${token}.json`,
        JSON.stringify(ficha, null, 2),
        'application/json;charset=utf-8'
      );
      showToast(`Ficha técnica ${token} descargada (sin datos personales — Ley N.° 29733).`);
    });
  });
}

// ===== MÓDULO 3: ESTUDIOS DE REFERENCIA Y CADENA DE CUSTODIA QR =====
function renderReferenceStudies() {
  const container = $('#ref-studies-grid');
  const cardsHtml = HISTORICAL_SOIL_ZONES.map(
    (z) => `
      <article class="ref-study-card">
        <span class="badge badge-historical">${z.classification}</span>
        <h4>${z.name}</h4>
        <p><strong>Fuente:</strong> ${z.citation}</p>
        <p>${z.findings}</p>
      </article>
    `
  ).join('');

  const basinHtml = `
    <article class="ref-study-card">
      <span class="badge badge-historical">Dato histórico de referencia</span>
      <h4>${BASIN_REFERENCE_NOTE.citation}</h4>
      <p><strong>Máximos de cuenca:</strong> Pb ${BASIN_REFERENCE_NOTE.pbMax} · As ${BASIN_REFERENCE_NOTE.asMax} · Cd ${BASIN_REFERENCE_NOTE.cdMax}</p>
      <p><em>${BASIN_REFERENCE_NOTE.clarification}</em></p>
    </article>
  `;

  container.innerHTML = cardsHtml + basinHtml;
}

const CUSTODY_FLOW = ['Tomada en campo', 'En laboratorio UNCP', 'Validada'];

function renderCustodyList() {
  const list = $('#custody-list');
  list.innerHTML = state.qrSamples
    .map((s) => {
      const idx = CUSTODY_FLOW.indexOf(s.custodyState);
      const nextState = idx >= 0 && idx < CUSTODY_FLOW.length - 1 ? CUSTODY_FLOW[idx + 1] : null;
      const badgeCls = s.validationLabel === 'Validado en laboratorio' ? 'badge-green' : 'badge-amber';

      return `
        <div class="custody-item">
          <div class="junta-item-head">
            <strong>${s.code} · ${s.matrix}</strong>
            <span class="badge ${badgeCls}">${s.validationLabel}</span>
          </div>
          <p class="helper-text" style="margin:0.2rem 0;">Cultivo/detalle: <strong>${s.crop}</strong> · Sector: ${s.sector} (${s.lat}, ${s.lng})</p>
          <div class="custody-steps">
            ${CUSTODY_FLOW.map((step, i) => {
              const cls = i < idx ? 'done' : i === idx ? 'current' : '';
              return `<span class="step-chip ${cls}">${i + 1}. ${step}</span>`;
            }).join('')}
          </div>
          <div class="junta-item-actions">
            ${
              nextState
                ? `<button type="button" class="btn btn-sm btn-primary" data-advance-qr="${s.code}">Avanzar a: ${nextState}</button>`
                : '<span class="badge badge-green">Cadena completada · Lista para SINIA</span>'
            }
            <button type="button" class="btn btn-sm btn-outline" data-show-qr="${s.code}">${ICON_QR} <span>Ver QR</span></button>
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('[data-advance-qr]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.getAttribute('data-advance-qr');
      const sample = state.qrSamples.find((x) => x.code === code);
      if (!sample) return;
      const idx = CUSTODY_FLOW.indexOf(sample.custodyState);
      if (idx < CUSTODY_FLOW.length - 1) {
        sample.custodyState = CUSTODY_FLOW[idx + 1];
        if (sample.custodyState === 'Validada') {
          sample.validationLabel = 'Validado en laboratorio';
          if (sample.pb === '') {
            sample.pb = sample.matrix === 'Agua' ? 0.022 : 42.5;
            sample.as = sample.matrix === 'Agua' ? 0.041 : 29.0;
            sample.cd = sample.matrix === 'Agua' ? 0.004 : 0.95;
            sample.ph = 7.1;
          }
          state.feedItems.unshift({
            id: `lab-${Date.now()}`,
            classification: 'Validado en laboratorio',
            badgeType: 'validated',
            sector: sample.sector,
            title: `Muestra QR ${sample.code} (${sample.matrix} — ${sample.crop}) validada en laboratorio UNCP`,
            summary: `Cadena de custodia cerrada. Pb ${sample.pb}, As ${sample.as}, Cd ${sample.cd}. Lista para exportación SINIA.`,
            date: new Date().toLocaleString('es-PE', { hour12: false }).slice(0, 16),
            status: 'Validado',
          });
          renderFeed();
        }
        renderCustodyList();
        updateDynamicMapMarkers(state.qrSamples, getCitizenReports());
        await saveLocalSnapshot('qrSamples', state.qrSamples);
        showToast(`Muestra ${code} avanzada a "${sample.custodyState}".`);
      }
    });
  });

  list.querySelectorAll('[data-show-qr]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.getAttribute('data-show-qr');
      const sample = state.qrSamples.find((x) => x.code === code);
      if (sample) await showQrCardForSample(sample);
    });
  });
}

async function showQrCardForSample(sample) {
  const payload = `YAKUMANTARO|${sample.code}|${sample.matrix}|${sample.crop}|${sample.sector}|${sample.custodyState}|${sample.lat},${sample.lng}`;
  const svg = await renderQrSvg(payload);
  $('#qr-svg-container').innerHTML = svg;
  $('#qr-code-badge').textContent = sample.code;
  $('#qr-summary-title').textContent = `${sample.matrix} — ${sample.crop} (${sample.sector})`;
  $('#qr-payload-text').textContent = payload;
  $('#qr-generated-box').classList.remove('hidden');
}

async function handleSiniaExport(format) {
  const result = await callApiOrOffline(
    '/api/export-sinia',
    { records: state.qrSamples, format },
    buildSiniaExport
  );
  downloadTextFile(result.filename, result.content, result.mimeType);
  showToast(
    `Exportación SINIA (${result.format.toUpperCase()}, ${result.recordCount} registros) generada vía ${
      result.source === 'offline-fallback' ? 'respaldo local offline' : '/api/export-sinia'
    }.`
  );
}

// ===== MÓDULO 4: GLOSARIO BILINGÜE =====
function renderPhrasebook() {
  $('#phrasebook-grid').innerHTML = BILINGUAL_PHRASEBOOK.map(
    (item, idx) => `
      <article class="phrase-card">
        <div>
          <span class="badge ${item.badgeClass}">${item.code}</span>
          <div class="phrase-lang-block" style="margin-top:0.55rem;">
            <strong>Castellano sencillo — ${item.esTitle}</strong>
            <p>${item.esText}</p>
          </div>
          <div class="phrase-lang-block" style="margin-top:0.5rem;">
            <strong>Quechua Wanka — ${item.quTitle}</strong>
            <p>${item.quText}</p>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-sm btn-outline" data-say-es="${idx}">${ICON_VOL} <span>Escuchar Castellano</span></button>
          <button type="button" class="btn btn-sm btn-outline" data-say-qu="${idx}">${ICON_VOL} <span>Uyariy Quechua</span></button>
        </div>
      </article>
    `
  ).join('');

  $$('[data-say-es]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = BILINGUAL_PHRASEBOOK[Number(btn.dataset.sayEs)];
      speakAlert(`${item.esTitle}. ${item.esText}`, 'es');
    });
  });
  $$('[data-say-qu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = BILINGUAL_PHRASEBOOK[Number(btn.dataset.sayQu)];
      speakAlert(`${item.quTitle}. ${item.quText}`, 'qu');
    });
  });
}

// ===== MÓDULO 5: SOSTENIBILIDAD, SCI, MULTICRITERIO, ODS Y PNA 2030 =====
function renderSustainabilityPanel() {
  const sci = SUSTAINABILITY_METRICS.sci;
  const maxSci = sci.baselineLocal.value;

  const sciRows = [
    {
      label: sci.baselineLocal.label,
      value: `${sci.baselineLocal.value.toFixed(2)} ${sci.baselineLocal.unit}`,
      pct: 100,
      color: '#94A39A',
      note: 'Operación continua 24/7 con consumo basal constante y sobrecarga térmica.',
    },
    {
      label: `${sci.pwaSameSein.label} (${sci.pwaSameSein.reduction})`,
      value: `${sci.pwaSameSein.value.toFixed(2)} ${sci.pwaSameSein.unit}`,
      pct: Math.max(5, (sci.pwaSameSein.value / maxSci) * 100),
      color: '#1B7A43',
      note: 'Escala a cero (serverless) bajo el mismo factor de emisión SEIN Perú (151.1 g CO₂e/kWh).',
    },
    {
      label: `${sci.pwaCloudOpt.label} (${sci.pwaCloudOpt.reduction})`,
      value: `${sci.pwaCloudOpt.value.toFixed(2)} ${sci.pwaCloudOpt.unit}`,
      pct: Math.max(4, (sci.pwaCloudOpt.value / maxSci) * 100),
      color: '#14532D',
      note: 'Bundle < 200 KB, caché Cache-First, fotos WebP <= 150 KB y serverless en infraestructura eficiente.',
    },
  ];

  $('#sci-chart').innerHTML = sciRows
    .map(
      (r) => `
      <div>
        <div class="bar-row-head"><span>${r.label}</span><span class="bar-row-score num">${r.value}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${r.pct.toFixed(1)}%;background:${r.color};"></div></div>
        <div class="bar-note">${r.note}</div>
      </div>
    `
    )
    .join('');

  $('#alt-chart').innerHTML = SUSTAINABILITY_METRICS.alternatives
    .map(
      (a) => `
      <div>
        <div class="bar-row-head"><span>${a.name}</span><span class="bar-row-score num">${a.score.toFixed(2)} / ${a.max.toFixed(2)}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${(a.score / a.max) * 100}%;background:${a.highlight ? '#14532D' : '#94A39A'};"></div></div>
        <div class="bar-note">${a.note}</div>
      </div>
    `
    )
    .join('');

  $('#ods-list').innerHTML = SUSTAINABILITY_METRICS.ods
    .map(
      (o) => `
      <div class="policy-item">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;">
          <strong>${o.code} · ${o.title}</strong>
          <span class="badge ${o.role === 'Principal' ? 'badge-green' : 'badge-info'}">${o.role}</span>
        </div>
        <p>${o.detail}</p>
      </div>
    `
    )
    .join('');

  $('#pna-list').innerHTML = SUSTAINABILITY_METRICS.pna2030
    .map(
      (p) => `
      <div class="policy-item">
        <strong>PNA 2030 · ${p.code}: ${p.title}</strong>
        <p>${p.detail}</p>
      </div>
    `
    )
    .join('');
}

// ===== BLOQUE INFERIOR: FEED + TURNOS DE COMPUERTA =====
function renderFeed() {
  const badgeMap = {
    preliminary: 'badge-amber',
    historical: 'badge-historical',
    validated: 'badge-green',
  };
  $('#latest-feed-list').innerHTML = state.feedItems
    .slice(0, 7)
    .map(
      (item) => `
      <article class="feed-card">
        <div class="feed-card-top">
          <span class="badge ${badgeMap[item.badgeType] || 'badge-info'}">${item.classification}</span>
          <span class="helper-text" style="margin:0;">${item.sector} · ${item.date}</span>
        </div>
        <h4>${item.title}</h4>
        <p>${item.summary}</p>
      </article>
    `
    )
    .join('');
}

function renderGateSchedules() {
  $('#gate-schedule-list').innerHTML = GATE_SCHEDULES.map(
    (g) => `
      <article class="schedule-card tone-${g.tone}">
        <div class="feed-card-top">
          <strong>${g.sector}</strong>
          <span class="badge ${g.tone === 'red' ? 'badge-red' : g.tone === 'amber' ? 'badge-amber' : 'badge-green'}">${g.window}</span>
        </div>
        <h4>${g.gate}</h4>
        <p><strong>Muestreo:</strong> ${g.sampling}</p>
        <p><strong>Directriz:</strong> ${g.recommendedAction}</p>
      </article>
    `
  ).join('');
}

// ===== TELEMETRÍA GREEN IT & SERVICE WORKER =====
function updateGreenItTelemetry() {
  // Mide los bytes reales transferidos en la carga inicial mediante Performance API
  let totalBytes = 0;
  if (typeof performance !== 'undefined' && performance.getEntriesByType) {
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav && nav.transferSize) totalBytes += nav.transferSize;
    const resources = performance.getEntriesByType('resource');
    resources.forEach((r) => {
      if (r.name.startsWith(window.location.origin) && r.transferSize) {
        totalBytes += r.transferSize;
      }
    });
  }
  const kb = totalBytes > 0 ? Math.max(1, Math.round(totalBytes / 1024)) : 48;
  $('#green-bundle-weight').textContent = `${kb} KB transferidos`;
  $('#green-webp-saved').textContent = `${Math.round(state.totalWebpSavedKb)} KB`;
}

async function registerPwaServiceWorker() {
  const swEl = $('#green-sw-status');
  if (!('serviceWorker' in navigator)) {
    swEl.textContent = 'No soportado en este navegador';
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('/service-worker.js');
    swEl.textContent = reg.active ? 'Cache-First activa (Offline listo)' : 'Instalando caché offline…';
    reg.addEventListener('updatefound', () => {
      swEl.textContent = 'Caché offline actualizada';
    });
    navigator.serviceWorker.ready.then(() => {
      swEl.textContent = 'Cache-First activa (Offline listo)';
    });
  } catch {
    swEl.textContent = 'Modo local sin SW';
  }
}

// ===== INICIALIZACIÓN DE EVENTOS =====
function bindEvents() {
  // Idioma
  $('#btn-lang-es').addEventListener('click', () => applyLanguage('es'));
  $('#btn-lang-qu').addEventListener('click', () => applyLanguage('qu'));
  $('#mod4-switch-qu').addEventListener('click', () => applyLanguage('qu'));
  $('#mod4-switch-es').addEventListener('click', () => applyLanguage('es'));

  // Voz (barra superior y botón grande del Agricultor)
  const toggleSpeakCurrentAlert = () => {
    if (state.isSpeaking) {
      stopSpeaking();
      state.isSpeaking = false;
      $('#btn-voice').setAttribute('aria-pressed', 'false');
      return;
    }
    if (!isSpeechSupported()) {
      showToast('Tu navegador no soporta síntesis de voz Web Speech API.', 'amber');
      return;
    }
    const ev = state.lastEvaluation;
    const textToSpeak = ev
      ? state.lang === 'qu'
        ? ev.sms.qu
        : `Alerta YakuMantaro en sector ${ev.sector}. Estado ${ev.status}. ${ev.recommendation.es}`
      : 'YakuMantaro Alerta activo.';
    state.isSpeaking = true;
    $('#btn-voice').setAttribute('aria-pressed', 'true');
    speakAlert(textToSpeak, state.lang, () => {
      state.isSpeaking = false;
      $('#btn-voice').setAttribute('aria-pressed', 'false');
    });
  };
  $('#btn-voice').addEventListener('click', toggleSpeakCurrentAlert);
  $('#btn-farmer-listen').addEventListener('click', toggleSpeakCurrentAlert);

  // Accesibilidad (barra superior + controles del Panel de Sustentación)
  const toggleContrast = () => {
    const on = document.documentElement.getAttribute('data-contrast') === 'high';
    document.documentElement.setAttribute('data-contrast', on ? '' : 'high');
    $('#btn-contrast').classList.toggle('active', !on);
    $('#btn-contrast').setAttribute('aria-pressed', String(!on));
    const panelBtn = $('#panel-btn-contrast');
    if (panelBtn) panelBtn.classList.toggle('btn-primary', !on);
  };
  const toggleLargeText = () => {
    const on = document.documentElement.getAttribute('data-text') === 'large';
    document.documentElement.setAttribute('data-text', on ? '' : 'large');
    $('#btn-large-text').classList.toggle('active', !on);
    $('#btn-large-text').setAttribute('aria-pressed', String(!on));
    const panelBtn = $('#panel-btn-large-text');
    if (panelBtn) panelBtn.classList.toggle('btn-primary', !on);
  };
  $('#btn-contrast').addEventListener('click', toggleContrast);
  $('#btn-large-text').addEventListener('click', toggleLargeText);
  $('#panel-btn-contrast')?.addEventListener('click', toggleContrast);
  $('#panel-btn-large-text')?.addEventListener('click', toggleLargeText);

  // Simular Offline
  $('#toggle-sim-offline').addEventListener('change', async (e) => {
    state.simulatedOffline = e.target.checked;
    updateConnectivityUI();
    if (state.simulatedOffline) {
      showToast('Modo sin señal (Offline) activado: cálculos locales y cola IndexedDB activos.', 'amber');
    } else {
      showToast('Señal restaurada. Verificando cola de sincronización pendiente…', 'green');
      await syncPendingQueue();
    }
  });

  $('#btn-sync-now').addEventListener('click', syncPendingQueue);
  window.addEventListener('online', async () => {
    updateConnectivityUI();
    await syncPendingQueue();
  });
  window.addEventListener('offline', updateConnectivityUI);

  // Navegación por Roles y Sub-pestañas
  $$('.role-card-btn').forEach((btn) =>
    btn.addEventListener('click', () => switchRole(btn.dataset.role))
  );
  $$('.subtab-btn').forEach((btn) =>
    btn.addEventListener('click', () => switchSubtab(btn.dataset.roleGroup, btn.dataset.subtab))
  );
  $$('.nav-link').forEach((btn) =>
    btn.addEventListener('click', () => {
      switchRole(btn.dataset.roleJump);
      $('#main-content').scrollIntoView({ behavior: 'smooth' });
    })
  );
  $('#header-cta-report').addEventListener('click', () => {
    switchRole('farmer', 'farmer-report');
    $('#role-panel-farmer').scrollIntoView({ behavior: 'smooth' });
  });
  $('#hero-btn-report').addEventListener('click', () => {
    switchRole('farmer', 'farmer-report');
    $('#role-panel-farmer').scrollIntoView({ behavior: 'smooth' });
  });
  $('#hero-btn-alert').addEventListener('click', () => {
    switchRole('farmer', 'farmer-alert');
    $('#role-panel-farmer').scrollIntoView({ behavior: 'smooth' });
  });
  $('#farmer-shortcut-report').addEventListener('click', () => {
    switchRole('farmer', 'farmer-report');
  });

  // Selector de sector (sincronizado entre Hero y Vista Agricultor)
  $$('.sector-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sec = btn.dataset.sector;
      state.activeSector = sec;
      $$('.sector-btn').forEach((b) => b.classList.toggle('active', b.dataset.sector === sec));
      await evaluateSectorAndRender(sec);
    });
  });

  // Módulo 1: GPS y Mapa Picker
  $('#btn-get-gps').addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('GPS no disponible; usando coordenadas del sector seleccionado.', 'amber');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        $('#rep-lat').value = pos.coords.latitude.toFixed(4);
        $('#rep-lng').value = pos.coords.longitude.toFixed(4);
        showToast('Coordenadas GPS capturadas correctamente.');
      },
      () => {
        const sec = $('#rep-sector').value;
        const fallback = state.sectorWater[sec]?.coords || { lat: -11.8235, lng: -75.3881 };
        $('#rep-lat').value = fallback.lat;
        $('#rep-lng').value = fallback.lng;
        showToast('Permiso GPS no concedido; se aplicó el centroide referencial del sector.', 'amber');
      },
      { timeout: 6000 }
    );
  });

  $('#btn-pick-map').addEventListener('click', async () => {
    const wrap = $('#picker-map-wrap');
    const willShow = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willShow);
    if (willShow) {
      await initCoordinatePicker(
        'picker-map',
        { lat: Number($('#rep-lat').value), lng: Number($('#rep-lng').value) },
        ({ lat, lng }) => {
          $('#rep-lat').value = lat;
          $('#rep-lng').value = lng;
          showToast(`Punto seleccionado en mapa: ${lat}, ${lng}`);
        }
      );
    }
  });

  // Módulo 1: Compresión Real WebP en Canvas
  $('#rep-photo').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      state.compressedPhoto = null;
      $('#photo-compression-result').classList.add('hidden');
      return;
    }
    try {
      const res = await compressPhotoToWebP(file, 150 * 1024);
      state.compressedPhoto = res;
      state.totalWebpSavedKb += res.savedKb;
      updateGreenItTelemetry();

      $('#photo-preview').src = res.dataUrl;
      $('#photo-savings-title').textContent = `${formatKbLabel(res.originalKb)} → ${formatKbLabel(res.compressedKb)} (-${res.savingsPercent}% Green IT)`;
      $('#photo-savings-detail').textContent = `Re-codificada en navegador (${res.width}×${res.height} px, ${res.mimeType}). Metadatos EXIF/GPS eliminados para proteger privacidad.`;
      $('#photo-compression-result').classList.remove('hidden');
      showToast(`Foto optimizada a ${Math.round(res.compressedKb)} KB WebP (-${res.savingsPercent}%).`);
    } catch (err) {
      showToast(err.message || 'No se pudo comprimir la foto.', 'red');
    }
  });

  $('#btn-demo-fill-report').addEventListener('click', () => {
    $('#rep-anomaly').value = 'descarga_productiva';
    $('#rep-sector').value = 'Muqui';
    $('#rep-lat').value = '-11.8054';
    $('#rep-lng').value = '-75.4052';
    $('#rep-desc').value =
      'Descarga grisácea con sedimentos finos ingresando al canal lateral antes de la compuerta de Muqui; olor metálico notable.';
    showToast('Caso de demostración cargado. Pulsa "Generar reporte anónimo".');
  });

  // Módulo 1: Enviar reporte anónimo
  $('#report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      anomalyType: $('#rep-anomaly').value,
      sector: $('#rep-sector').value,
      description: $('#rep-desc').value.trim(),
      lat: Number($('#rep-lat').value),
      lng: Number($('#rep-lng').value),
      photoMeta: state.compressedPhoto
        ? {
            originalKb: state.compressedPhoto.originalKb,
            compressedKb: state.compressedPhoto.compressedKb,
            savingsPercent: state.compressedPhoto.savingsPercent,
          }
        : null,
    };

    if (payload.description.length < 8) {
      showToast('Escribe una descripción breve (mínimo 8 caracteres).', 'amber');
      return;
    }

    const res = await callApiOrOffline('/api/anonymize-report', payload, anonymizeCitizenReport);
    const queuedOffline = res.source === 'offline-fallback';

    if (queuedOffline) {
      await enqueueOfflineItem({
        type: 'citizen-report',
        token: res.token,
        endpoint: '/api/anonymize-report',
        payload,
      });
      await refreshSyncQueue();
    }

    const newItem = {
      id: `rep-${Date.now()}`,
      classification: 'Reporte preliminar',
      badgeType: 'preliminary',
      token: res.token,
      sector: payload.sector,
      anomalyType: payload.anomalyType,
      anomalyLabel: res.fichaTecnica.tipoAnomalia,
      title: `${res.token} · ${res.fichaTecnica.tipoAnomalia} (${payload.sector})`,
      summary: payload.description,
      lat: payload.lat,
      lng: payload.lng,
      date: new Date().toLocaleString('es-PE', { hour12: false }).slice(0, 16),
      status: queuedOffline ? 'En cola offline (IndexedDB)' : 'En verificación',
      fichaTecnica: res.fichaTecnica,
    };

    state.feedItems.unshift(newItem);
    await saveLocalSnapshot('feedItems', state.feedItems);
    renderFeed();
    renderJuntaPanel();
    updateDynamicMapMarkers(state.qrSamples, getCitizenReports());

    // Activar verificación preventiva en el sector si coincide
    if (state.sectorWater[payload.sector]) {
      state.sectorWater[payload.sector].hasPendingCitizenReport = true;
      if (state.activeSector === payload.sector) {
        await evaluateSectorAndRender(payload.sector);
      }
    }

    const receiptBody = $('#report-receipt-body');
    receiptBody.classList.remove('hidden');
    receiptBody.innerHTML = `
      <span class="badge badge-amber">${res.classification}</span>
      <span class="badge badge-info">${queuedOffline ? 'Guardado en IndexedDB (cola offline)' : 'Procesado en /api/anonymize-report'}</span>
      <div><span class="receipt-code">${res.token}</span></div>
      <p class="helper-text"><strong>Privacidad:</strong> ${res.privacyCompliance.law}. ${res.privacyCompliance.mechanism}</p>
      <p class="helper-text"><strong>Entidades sugeridas:</strong> ${res.fichaTecnica.entidadesDerivacion.join(' · ')}</p>
      <p class="helper-text"><strong>Acción pre-compuerta:</strong> ${res.fichaTecnica.accionPreCompuerta}</p>
      <button type="button" id="btn-dl-last-ficha" class="btn btn-sm btn-outline">${ICON_FILE} <span>Descargar ficha ${res.token}</span></button>
    `;

    $('#btn-dl-last-ficha').addEventListener('click', () => {
      downloadTextFile(
        `ficha-anonima-${res.token}.json`,
        JSON.stringify(res.fichaTecnica, null, 2),
        'application/json;charset=utf-8'
      );
    });

    $('#rep-desc').value = '';
    $('#rep-photo').value = '';
    state.compressedPhoto = null;
    $('#photo-compression-result').classList.add('hidden');

    showToast(
      queuedOffline
        ? `Reporte ${res.token} guardado sin señal en IndexedDB. Se sincronizará al volver en línea.`
        : `Reporte anónimo ${res.token} generado y estructurado para ANA/OEFA.`,
      queuedOffline ? 'amber' : 'green'
    );
  });

  // Módulo 2: Sliders sincronizados con inputs numéricos + presets
  const pairs = [
    ['#eca-pb-range', '#eca-pb'],
    ['#eca-as-range', '#eca-as'],
    ['#eca-cd-range', '#eca-cd'],
    ['#eca-ph-range', '#eca-ph'],
  ];
  pairs.forEach(([rangeSel, numSel]) => {
    const r = $(rangeSel);
    const n = $(numSel);
    r.addEventListener('input', () => {
      n.value = r.value;
      triggerLiveEcaEval();
    });
    n.addEventListener('input', () => {
      r.value = n.value;
      triggerLiveEcaEval();
    });
  });

  $('#eca-sector').addEventListener('change', async (e) => {
    state.activeSector = e.target.value;
    $$('.sector-btn').forEach((b) => b.classList.toggle('active', b.dataset.sector === state.activeSector));
    await evaluateSectorAndRender(state.activeSector);
  });
  $('#eca-citizen-flag').addEventListener('change', triggerLiveEcaEval);

  $$('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      if (p === 'verde') {
        $('#eca-pb').value = 0.018;
        $('#eca-as').value = 0.032;
        $('#eca-cd').value = 0.003;
        $('#eca-ph').value = 7.3;
        $('#eca-citizen-flag').checked = false;
      } else if (p === 'ambar') {
        $('#eca-pb').value = 0.044;
        $('#eca-as').value = 0.082;
        $('#eca-cd').value = 0.0085;
        $('#eca-ph').value = 6.4;
        $('#eca-citizen-flag').checked = true;
      } else {
        $('#eca-pb').value = 0.072;
        $('#eca-as').value = 0.135;
        $('#eca-cd').value = 0.016;
        $('#eca-ph').value = 5.9;
        $('#eca-citizen-flag').checked = false;
      }
      pairs.forEach(([rangeSel, numSel]) => {
        $(rangeSel).value = $(numSel).value;
      });
      triggerLiveEcaEval();
    });
  });

  $('#eca-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await triggerLiveEcaEval();
    showToast('Evaluación ECA Agua Cat. 3 D1 actualizada en vivo.');
  });

  // Módulo 2: SMS 2G controles
  $('#sms-btn-es').addEventListener('click', () => {
    state.smsLang = 'es';
    if (state.lastEvaluation) renderSmsPhone(state.lastEvaluation);
  });
  $('#sms-btn-qu').addEventListener('click', () => {
    state.smsLang = 'qu';
    if (state.lastEvaluation) renderSmsPhone(state.lastEvaluation);
  });
  $('#btn-speak-sms').addEventListener('click', () => {
    if (!state.lastEvaluation) return;
    const txt = state.smsLang === 'qu' ? state.lastEvaluation.sms.qu : state.lastEvaluation.sms.es;
    if (!speakAlert(txt, state.smsLang)) {
      showToast('Web Speech API no disponible en este navegador.', 'amber');
    }
  });
  $('#btn-copy-sms').addEventListener('click', async () => {
    if (!state.lastEvaluation) return;
    const txt = state.smsLang === 'qu' ? state.lastEvaluation.sms.qu : state.lastEvaluation.sms.es;
    try {
      await navigator.clipboard.writeText(txt);
      showToast('Texto SMS copiado al portapapeles.');
    } catch {
      showToast('No se pudo copiar automáticamente.', 'amber');
    }
  });

  // Vista Técnica: botones rápidos de vista previa SMS 2G
  $('#btn-tech-speak-sms')?.addEventListener('click', () => {
    if (!state.lastEvaluation) return;
    const txt = state.lang === 'qu' ? state.lastEvaluation.sms.qu : state.lastEvaluation.sms.es;
    if (!speakAlert(txt, state.lang)) {
      showToast('Web Speech API no disponible en este navegador.', 'amber');
    }
  });
  $('#btn-tech-copy-sms')?.addEventListener('click', async () => {
    if (!state.lastEvaluation) return;
    const txt = state.lang === 'qu' ? state.lastEvaluation.sms.qu : state.lastEvaluation.sms.es;
    try {
      await navigator.clipboard.writeText(txt);
      showToast('SMS 2G copiado al portapapeles.');
    } catch {
      showToast('No se pudo copiar automáticamente.', 'amber');
    }
  });

  // Módulo 3: Registrar muestra QR y exportar SINIA
  $('#qr-sample-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const matrix = $('#qr-matrix').value;
    const crop = $('#qr-crop').value.trim() || 'No especificado';
    const sector = $('#qr-sector').value;
    const coords = state.sectorWater[sector]?.coords || { lat: -11.823, lng: -75.388 };

    const nextNum = String(state.qrSamples.length + 1).padStart(3, '0');
    const newSample = {
      code: `YM-2026-${nextNum}`,
      matrix,
      crop,
      sector,
      reach: `Tramo CIMIRM ${sector}`,
      lat: Number(coords.lat.toFixed(3)),
      lng: Number(coords.lng.toFixed(3)),
      custodyState: 'Tomada en campo',
      validationLabel: 'Reporte preliminar',
      pb: '',
      as: '',
      cd: '',
      ph: '',
      date: new Date().toISOString(),
      origin: 'Registro en campo — Prototipo UNCP',
    };

    state.qrSamples.unshift(newSample);
    await saveLocalSnapshot('qrSamples', state.qrSamples);
    renderCustodyList();
    updateDynamicMapMarkers(state.qrSamples, getCitizenReports());
    await showQrCardForSample(newSample);
    showToast(`Muestra ${newSample.code} registrada con código QR real.`);
  });

  $('#btn-export-csv').addEventListener('click', () => handleSiniaExport('csv'));
  $('#btn-export-geojson').addEventListener('click', () => handleSiniaExport('geojson'));
}

let evalTimer = null;
function triggerLiveEcaEval() {
  clearTimeout(evalTimer);
  evalTimer = setTimeout(async () => {
    const sector = $('#eca-sector').value;
    state.activeSector = sector;
    $$('.sector-btn').forEach((b) => b.classList.toggle('active', b.dataset.sector === sector));
    await evaluateSectorAndRender(sector, {
      pb: Number($('#eca-pb').value),
      as: Number($('#eca-as').value),
      cd: Number($('#eca-cd').value),
      ph: Number($('#eca-ph').value),
      hasPendingCitizenReport: $('#eca-citizen-flag').checked,
    });
  }, 120);
}

// ===== BOOTSTRAP =====
async function init() {
  const savedFeed = await loadLocalSnapshot('feedItems');
  if (Array.isArray(savedFeed) && savedFeed.length > 0) {
    state.feedItems = savedFeed;
  }
  const savedQr = await loadLocalSnapshot('qrSamples');
  if (Array.isArray(savedQr) && savedQr.length > 0) {
    state.qrSamples = savedQr;
  }

  bindEvents();
  await refreshSyncQueue();
  renderReferenceStudies();
  renderCustodyList();
  renderPhrasebook();
  renderSustainabilityPanel();
  renderFeed();
  renderGateSchedules();
  renderJuntaPanel();
  applyLanguage('es');

  await evaluateSectorAndRender(state.activeSector);
  await registerPwaServiceWorker();
  setTimeout(updateGreenItTelemetry, 350);
}

init();
