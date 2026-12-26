// Supabase Edge Function: estimate-meal-portions
// Zero-storage Gemini 2.5 Flash Vision proxy authenticating via existing x-mitrack-token header.
// Deploy:
//   supabase secrets set GEMINI_API_KEY="your-gemini-api-key"
//   supabase functions deploy estimate-meal-portions --no-verify-jwt

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mitrack-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
  });
}

function roundHalf(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(8, Math.round(num * 2) / 2);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const sentToken = req.headers.get('x-mitrack-token') || '';
  const apiKey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';

  if (!sentToken || !supabaseUrl || !apiKey) {
    return jsonResponse({ error: 'Missing MiTrack authentication headers.' }, 401);
  }

  // Verify x-mitrack-token directly against existing PostgreSQL mitrack_ping RPC (no duplicate secret!)
  try {
    const authCheck = await fetch(`${supabaseUrl}/rest/v1/rpc/mitrack_ping`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'x-mitrack-token': sentToken,
        'Content-Type': 'application/json'
      },
      body: '{}'
    });
    if (!authCheck.ok) {
      return jsonResponse({ error: 'Invalid MiTrack access token.' }, 401);
    }
  } catch {
    return jsonResponse({ error: 'Unable to verify MiTrack access token.' }, 502);
  }

  const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';
  if (!geminiKey) {
    return jsonResponse({
      error: 'GEMINI_API_KEY secret is not configured yet. Run: supabase secrets set GEMINI_API_KEY="..."'
    }, 503);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const imageBase64 = String(body?.imageBase64 || '').replace(/^data:image\/[^;]+;base64,/, '');
  const mimeType = /^image\/(jpeg|jpg|png|webp)$/i.test(String(body?.mimeType || ''))
    ? String(body.mimeType).toLowerCase().replace('jpg', 'jpeg')
    : 'image/jpeg';
  const hint = String(body?.hint || '').slice(0, 240);
  const mealName = String(body?.mealName || 'Meal').slice(0, 80);

  if (!imageBase64 || imageBase64.length < 100) {
    return jsonResponse({ error: 'Image payload is empty.' }, 400);
  }
  if (imageBase64.length > 1_600_000) {
    return jsonResponse({ error: 'Image exceeds maximum allowed size (~1.2 MB). Please compress further.' }, 413);
  }

  const promptText = [
    `You are a sports nutritionist evaluating a COOKED & PLATED meal photo for "${mealName}".`,
    'Estimate portions strictly in Precision Nutrition / ISSN adult hand-portion units rounded to the nearest 0.5:',
    '- protein: palms of lean or medium-fat protein (1 palm ~ 20-25g protein)',
    '- carb: cupped handfuls of cooked carbs (rice, noodles, sweet potato, bread, oats)',
    '- veggie: fists of cooked or raw non-starchy vegetables',
    '- fat: thumbs of visible oils, butter, avocado, nuts, sauces, creamy dressings',
    '- fruit: handfuls of fruit',
    '- dairy: servings/scoops/pouches of yogurt, milk, or whey',
    'Recognize both Vietnamese dishes (cơm tấm, phở, bún, thịt kho, cá kho, gà luộc/áp chảo, rau luộc/xào, trứng chiên, nước mắm/dầu mỡ) and international meals.',
    'Set mediumFatProteinDetected=true if the protein includes salmon, fatty beef, pork belly/shoulder, chicken thigh with skin, duck, or whole eggs (>=2).',
    'Provide 1-2 short, practical English coachingNote sentences.',
    hint ? `User note/hint about hidden oils or ingredients: "${hint}".` : ''
  ].filter(Boolean).join('\n');

  const schema = {
    type: 'OBJECT',
    properties: {
      foods: { type: 'ARRAY', items: { type: 'STRING' } },
      confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
      protein: { type: 'NUMBER' },
      carb: { type: 'NUMBER' },
      veggie: { type: 'NUMBER' },
      fat: { type: 'NUMBER' },
      fruit: { type: 'NUMBER' },
      dairy: { type: 'NUMBER' },
      mediumFatProteinDetected: { type: 'BOOLEAN' },
      coachingNote: { type: 'STRING' }
    },
    required: ['foods', 'confidence', 'protein', 'carb', 'veggie', 'fat', 'fruit', 'dairy', 'mediumFatProteinDetected', 'coachingNote']
  };

  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: promptText },
                { inline_data: { mime_type: mimeType, data: imageBase64 } }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: schema
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text().catch(() => '');
      return jsonResponse({ error: `Gemini Vision error (${geminiRes.status}): ${errText.slice(0, 180)}` }, 502);
    }

    const data = await geminiRes.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawJson);

    // Raw image is discarded immediately and never stored or logged.
    return jsonResponse({
      foods: Array.isArray(parsed.foods) ? parsed.foods.slice(0, 12).map(String) : [],
      confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'medium',
      portions: {
        protein: roundHalf(parsed.protein),
        carb: roundHalf(parsed.carb),
        veggie: roundHalf(parsed.veggie),
        fat: roundHalf(parsed.fat),
        fruit: roundHalf(parsed.fruit),
        dairy: roundHalf(parsed.dairy)
      },
      mediumFatProteinDetected: !!parsed.mediumFatProteinDetected,
      coachingNote: String(parsed.coachingNote || '').slice(0, 320),
      source: 'gemini-2.5-flash'
    }, 200);
  } catch (err) {
    return jsonResponse({ error: err?.message || 'Failed to parse AI meal estimate.' }, 502);
  }
});
