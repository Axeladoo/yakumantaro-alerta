import { anonymizeCitizenReport } from '../shared/domain.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const result = anonymizeCitizenReport(body, 'vercel-serverless');
    return Response.json(result, { status: 200, headers: CORS_HEADERS });
  } catch (err) {
    console.error('[api/anonymize-report] Error:', err);
    return Response.json(
      { error: err?.message || 'Error al anonimizar y estructurar el reporte ciudadano.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
