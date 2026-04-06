import * as FileSystem from 'expo-file-system/legacy';
import { initLlama } from 'llama.rn';

const MODEL_URL  = 'https://huggingface.co/Qwen/Qwen1.5-0.5B-Chat-GGUF/resolve/main/qwen1_5-0_5b-chat-q4_k_m.gguf';
const LOCAL_PATH = FileSystem.documentDirectory + 'qwen-0.5b.gguf';

/**
 * Download the model if needed, run inference on a raw SMS body,
 * and return { merchant, amount }.
 *
 * @param {string} rawText
 * @returns {Promise<{ merchant: string, amount: string }>}
 */
export async function extractWithLocalModel(rawText) {
  // ── 1. Ensure model is on-device ──────────────────────────────────────────
  const info = await FileSystem.getInfoAsync(LOCAL_PATH);

  if (!info.exists) {
    console.log('[AI] Model not found locally. Starting download (~400 MB) — this may take a minute…');
    await FileSystem.downloadAsync(MODEL_URL, LOCAL_PATH);
    console.log('[AI] Model download complete.');
  } else {
    console.log('[AI] Model already cached at:', LOCAL_PATH);
  }

  // ── 2. Load model into llama.rn context ───────────────────────────────────
  console.log('[AI] Initialising Llama context…');
  const context = await initLlama({ model: LOCAL_PATH, n_ctx: 2048 });

  // ── 3. Build prompt ───────────────────────────────────────────────────────
  const chatMLPrompt = `<|im_start|>system
You are a financial data extraction bot. Your ONLY job is to extract the merchant name and the transaction amount from SMS messages. You must reply with ONLY a raw, valid JSON object and absolutely no other text.
Format: {"merchant": "Name", "amount": "1234.50"}
<|im_end|>
<|im_start|>user
Extract data from this SMS: ${rawText}
<|im_end|>
<|im_start|>assistant
`;

  // ── 4. Run inference ──────────────────────────────────────────────────────
  console.log('[AI] Running completion…');
  const result = await context.completion({
    prompt: chatMLPrompt,
    n_predict: 128,
    stop: ['<|im_end|>', '\n\n'],
    temperature: 0.1,
  });
  // llama.rn returns the generated text in result.text
  const responseText = result?.text ?? result?.content ?? '';
  console.log('[AI] Raw model output:', JSON.stringify(responseText));

  // ── 5. Parse JSON response ────────────────────────────────────────────────
  let merchant      = 'Unknown';
  let amount        = '0';
  let spendCategory = 'unknown';
  let scarcityNudge = null;

  try {
    // Strip any markdown fences the model might add (```json … ```)
    const jsonString = responseText.replace(/```(?:json)?/gi, '').trim();
    const parsed = JSON.parse(jsonString);
    merchant      = String(parsed.merchant      ?? 'Unknown').trim();
    amount        = String(parsed.amount        ?? '0').trim();
    spendCategory = String(parsed.spendCategory ?? 'unknown').trim();
    scarcityNudge = parsed.scarcityNudge ? String(parsed.scarcityNudge).trim() : null;
  } catch {
    console.warn('[AI] JSON parse failed — using fallback values. Raw output:', responseText);
  }

  // ── 6. Release context to free RAM ────────────────────────────────────────
  await context.release();
  console.log('[AI] Context released.');

  return { merchant, amount, spendCategory, scarcityNudge };
}
