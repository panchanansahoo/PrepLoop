/**
 * pregeneratedQuestionPicker.js
 *
 * Selects unseen, role- and difficulty-matched anchor questions from the curated
 * 100-question bank (`backend/data/pregeneratedInterviewQuestions.json`) whose
 * local Kokoro-82M MP3s (female `af_heart` + male `am_michael`) are served
 * straight from `/audio/questions/...` with zero live TTS synthesis latency.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BANK_PATH = path.resolve(__dirname, '../data/pregeneratedInterviewQuestions.json');

let questionBank = [];
try {
  if (fs.existsSync(BANK_PATH)) {
    const raw = JSON.parse(fs.readFileSync(BANK_PATH, 'utf8'));
    questionBank = Array.isArray(raw) ? raw.filter((item) => item?.type === 'question' && item?.text) : [];
  }
} catch {
  questionBank = [];
}

function normalizeText(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mapRoleToBankKey(role = '', stage = '') {
  const r = String(role || '').toLowerCase();
  const s = String(stage || '').toLowerCase();

  if (/\b(hr|behavioral|behavioural|culture)\b/.test(s)) return 'behavioral-hr';
  if (/\b(system\s*design|dsa|coding|algorithm)\b/.test(s)) return 'system-design';

  if (/\b(ai|ml|machine\s+learning|llm|genai|gen\s*ai|deep\s+learning|nlp)\b/.test(r)) return 'ai-engineer';
  if (/\b(data\s+analy\w*|analytics|\bbi\b|business\s+intelligence)\b/.test(r)) return 'data-analytics';
  if (/\b(data\s+scien\w*|statistician)\b/.test(r)) return 'data-science';
  if (/\b(front[\s-]?end|react|vue|angular|ui\s+engineer|web\s+developer)\b/.test(r)) return 'frontend';
  if (/\b(devops|sre|cloud|infra|platform|site\s+reliability|kubernetes)\b/.test(r)) return 'devops-cloud';
  if (/\b(back[\s-]?end|api|server|node|java|python|go|golang|software\s+engineer|sde|full[\s-]?stack)\b/.test(r)) return 'backend';

  return 'backend';
}

export function getBankQuestions() {
  return questionBank;
}

export function pickPregeneratedAnchorQuestion({
  role = '',
  stage = 'Technical',
  difficulty = 'medium',
  askedQuestions = [],
  seed = 0,
} = {}) {
  if (questionBank.length === 0) return null;

  const bankKey = mapRoleToBankKey(role, stage);
  const normAsked = new Set((Array.isArray(askedQuestions) ? askedQuestions : []).map((q) => normalizeText(q)).filter(Boolean));
  const targetDiff = String(difficulty || 'medium').toLowerCase().trim();

  const rolePool = questionBank.filter((q) => q.role === bankKey);
  const fallbackPool = rolePool.length > 0 ? rolePool : questionBank;

  const unseenInRole = fallbackPool.filter((q) => !normAsked.has(normalizeText(q.text)));
  if (unseenInRole.length === 0) return null;

  const unseenMatchingDiff = unseenInRole.filter((q) => String(q.difficulty || '').toLowerCase() === targetDiff);
  const pool = unseenMatchingDiff.length > 0 ? unseenMatchingDiff : unseenInRole;

  return pool[Math.abs(Number(seed) || 0) % pool.length];
}
