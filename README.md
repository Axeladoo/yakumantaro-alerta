# YakuMantaro Alerta

**PWA Offline-First y Green IT para vigilancia temprana de metales pesados (Pb, As, Cd) en aguas de riego y suelos agrícolas del valle del Mantaro (sector Jauja–Huancayo, Junín, Perú).**

Prototipo web académico desarrollado para la sustentación de Ingeniería de Sistemas (**FIS–UNCP, Huancayo**), orientado al canal **CIMIRM** y el río Mantaro en las localidades piloto de **Muqui**, **Muquiyauyo** y el distrito **El Mantaro**.

---

## Arquitectura (100% Vercel Hobby + Offline-First + Green IT)

- **Frontend ultraligero**: Vite + HTML5/CSS3/JavaScript ES modular sin frameworks pesados (bundle inicial `< 200 KB`), con carga diferida (*lazy loading*) de Leaflet.js y generador QR.
- **PWA real**: `public/manifest.json` + `public/service-worker.js` con estrategia **Cache-First** para recursos estáticos.
- **Respaldo Offline total**: motor de dominio compartido (`shared/domain.js`) + cola de sincronización en **IndexedDB** (`src/db.js`) con interruptor *"Simular sin señal (Offline)"* y resincronización automática.
- **Backend Serverless en Vercel (`/api/`, Node.js puro sin dependencias pesadas)**:
  - `POST /api/evaluate-eca`: aplica **D.S. N.° 004-2017-MINAM** (ECA Agua Cat. 3, Subcat. D1: `Pb ≤ 0.05 mg/L`, `As ≤ 0.10 mg/L`, `Cd ≤ 0.01 mg/L`, pH `6.5–8.5`), determina semáforo (`VERDE / ÁMBAR / ROJO`), recomendación pre-compuerta y texto **SMS 2G ≤ 160 caracteres** en **Castellano** y **Quechua Wanka**.
  - `POST /api/anonymize-report`: valida denuncias ciudadanas bajo **Ley N.° 29733**, descarta PII y genera token anónimo `DEN-XXXX` + ficha estructurada para derivación a **ANA / OEFA / Municipalidad**.
  - `POST /api/export-sinia`: exporta registros en formato **CSV** o **GeoJSON (RFC 7946)** interoperable con el **SINIA**, con coordenadas agregadas por centroide de tramo.

## Módulos funcionales

1. **Módulo 1 — Reporte georreferenciado de descargas**: captura GPS o selección en mapa, compresión real en navegador a **WebP ≤ 150 KB** eliminando metadatos EXIF, código anónimo `DEN-XXXX`, modo sin señal y **Vista Junta / UNCP (Validar)** con actualización automática del semáforo.
2. **Módulo 2 — Semáforo ECA Agua Cat. 3 (D1) y Simulador SMS 2G**: evaluación en vivo contra ECA y simulador visual de celular básico 2G (Castellano / Quechua Wanka ≤ 160 caracteres + Web Speech API).
3. **Módulo 3 — Mapa SIG agregado por tramo y Cadena de Custodia QR**: mapa Leaflet centrado en Jauja–Huancayo (`-11.95, -75.32`) con zonas agregadas (nunca parcelas individuales), datos reales de referencia publicados (**Chira Fernández, 2021a/b**; **Maquerhua Ponce & Valverde Apfata, 2012**; **INGEMMET Boletín Serie B N.° 76 / ProActivo, 2022**), aviso científico obligatorio, generador de códigos QR escaneables y exportación SINIA.
4. **Módulo 4 — Inclusión, Quechua Wanka y Panel de Sostenibilidad / SCI**: diccionario bilingüe, alto contraste, texto grande, lectura por voz, comparación **SCI ISO/IEC 21031:2024** (`18.92` vs `0.63 g CO2e/op`, `-96.7%`), matriz multicriterio (`3.85` vs `1.80` / `1.75`), **ODS** (6 principal; 2, 10, 12 y 17 secundarios) y **PNA 2030** (OP3, OP6 y OP9).

## Desarrollo local

```bash
npm install
npm run dev
npm run build
```

## Aviso metodológico

Los registros etiquetados como **"Dato histórico de referencia"** provienen de literatura científica publicada; los registros etiquetados como **"Reporte preliminar"** o pruebas interactivas corresponden a demostraciones académicas del prototipo. Los datos de suelo no prueban contaminación en cultivos comestibles ni exposición clínica directa.
