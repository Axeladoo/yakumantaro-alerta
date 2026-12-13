import { evaluateEcaWater } from '../shared/domain.js';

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
    const result = evaluateEcaWater(body, 'vercel-serverless');
    return Response.json(result, { status: 200, headers: CORS_HEADERS });
  } catch (err) {
    console.error('[api/evaluate-eca] Error:', err);
    return Response.json(
      { error: err?.message || 'Error al evaluar parámetros ECA Agua Cat. 3 D1.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
