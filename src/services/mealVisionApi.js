/**
 * Client-side image compression + AI Plate Portion Estimator API bridge.
 * Never persists raw photos on the server — compresses to <=1024px JPEG (<150 KB typical)
 * and sends to the `estimate-meal-portions` Supabase Edge Function authenticated by `x-mitrack-token`.
 */
import * as idbStore from '../storage/idbStore.js';
import { isConfigured, normalizeSupabaseConfig, buildHeaders } from './supabaseClient.js';

export function roundHalfPortion(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(8, Math.round(n * 2) / 2);
}

export async function compressImageToBase64(file, { maxDim = 1024, quality = 0.78 } = {}) {
  if (!file) throw new Error('No image selected.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const srcW = img.naturalWidth || img.width || 800;
        const srcH = img.naturalHeight || img.height || 800;
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const width = Math.max(1, Math.round(srcW * scale));
        const height = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1] || '';
        const sizeKb = Math.round((base64.length * 0.75) / 1024);
        resolve({
          base64,
          mimeType: 'image/jpeg',
          previewDataUrl: dataUrl,
          width,
          height,
          sizeKb
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function estimateMealPortions({ imageBase64, mimeType = 'image/jpeg', meal, hint = '' }) {
  const rawCfg = idbStore.getSupabaseConfig();
  if (!isConfigured(rawCfg)) {
    return {
      ok: false,
      reason: 'unconfigured',
      message: 'Connect Supabase in Sync & Settings first (or tap Try Demo Preview to test now).'
    };
  }
  const cfg = normalizeSupabaseConfig(rawCfg);

  try {
    const res = await fetch(`${cfg.url}/functions/v1/estimate-meal-portions`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: JSON.stringify({
        imageBase64,
        mimeType,
        mealName: meal?.name || 'Meal',
        hint: String(hint || '').trim()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        reason: res.status === 404 ? 'not_deployed' : (res.status === 503 ? 'missing_key' : 'error'),
        message: data?.error || (res.status === 404
          ? 'Edge Function not deployed yet. Follow Step 4 in supabase/SETUP.md or use Try Demo Preview.'
          : `AI estimation failed (${res.status}).`)
      };
    }

    const p = data.portions || {};
    return {
      ok: true,
      estimate: {
        foods: Array.isArray(data.foods) ? data.foods : [],
        confidence: ['high', 'medium', 'low'].includes(data.confidence) ? data.confidence : 'medium',
        portions: {
          protein: roundHalfPortion(p.protein),
          carb: roundHalfPortion(p.carb),
          veggie: roundHalfPortion(p.veggie),
          fat: roundHalfPortion(p.fat),
          fruit: roundHalfPortion(p.fruit),
          dairy: roundHalfPortion(p.dairy)
        },
        mediumFatProteinDetected: !!data.mediumFatProteinDetected,
        coachingNote: String(data.coachingNote || ''),
        source: data.source || 'gemini-2.5-flash',
        isDemo: false
      }
    };
  } catch (err) {
    return {
      ok: false,
      reason: 'network',
      message: err?.message || 'Network error calling AI estimator.'
    };
  }
}

export function buildDemoPlateEstimate(meal, hint = '') {
  const target = meal?.portions || {};
  const lowerHint = String(hint || '').toLowerCase();
  const mediumFat = /(salmon|beef|thigh|pork|egg|belly|duck|cá hồi|thịt bò|đùi gà|trứng|ba chỉ)/i.test(lowerHint)
    || (!lowerHint && /dinner|lunch/i.test(String(meal?.id || meal?.name || '')));
  const extraOil = /(oil|fried|stir|sauce|dressing|xào|chiên|sốt)/i.test(lowerHint);

  const estProtein = roundHalfPortion(target.protein || 1);
  const estCarb = roundHalfPortion(target.carb || 1);
  const estVeggie = roundHalfPortion(Math.max(0.5, (target.veggie || 1) - 0.5));
  const estFat = roundHalfPortion((target.fat || 0.5) + (extraOil ? 0.5 : 0));

  const foods = mediumFat
    ? ['Pan-seared salmon / beef', 'Steamed jasmine rice', 'Stir-fried bok choy', extraOil ? 'Cooking oil sheen' : 'Light sesame dressing']
    : ['Grilled chicken breast', 'Jasmine rice', 'Steamed broccoli', 'Olive oil drizzle'];

  return {
    foods,
    confidence: extraOil ? 'medium' : 'high',
    portions: {
      protein: estProtein,
      carb: estCarb,
      veggie: estVeggie,
      fat: estFat,
      fruit: roundHalfPortion(target.fruit || 0),
      dairy: roundHalfPortion(target.dairy || 0)
    },
    mediumFatProteinDetected: mediumFat,
    coachingNote: mediumFat
      ? 'Medium-fat protein detected on this plate — reduce added cooking oil or fat by 0.5 thumb and add 0.5 fist of greens.'
      : 'Solid protein & carb alignment. Add ~0.5 fist more veggies to match your daily plate target.',
    source: 'demo-preview',
    isDemo: true
  };
}
