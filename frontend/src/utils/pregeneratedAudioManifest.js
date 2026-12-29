/**
 * pregeneratedAudioManifest.js
 *
 * Lightweight client-side index for pre-generated local Kokoro-82M interview
 * audio served directly as immutable static files from `/audio/questions/...`.
 * Falls back silently to null on missing entries or fetch errors so live TTS
 * continues seamlessly for dynamic follow-ups.
 */
import { respellForTts } from "./technicalPronunciation";

const MANIFEST_URL = "/audio/questions/manifest.json";

let manifestPromise = null;
let manifestIndex = null;

export function normalizeAudioLookupKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildManifestIndex(manifest) {
  const index = new Map();
  const items = manifest?.items;
  if (!items || typeof items !== "object") return index;

  for (const item of Object.values(items)) {
    if (!item?.text || !item?.audio) continue;
    const rawKey = normalizeAudioLookupKey(item.text);
    if (rawKey) index.set(rawKey, item.audio);

    const respelled = typeof respellForTts === "function" ? respellForTts(item.text) : "";
    const respelledKey = normalizeAudioLookupKey(respelled);
    if (respelledKey && respelledKey !== rawKey) {
      index.set(respelledKey, item.audio);
    }
  }
  return index;
}

export function loadPregeneratedAudioManifest({ fetchFn = fetch, force = false } = {}) {
  if (!force && manifestPromise) return manifestPromise;
  if (typeof fetchFn !== "function") return Promise.resolve(new Map());

  manifestPromise = fetchFn(MANIFEST_URL, { cache: "force-cache" })
    .then(async (res) => {
      if (!res || !res.ok) return new Map();
      const data = await res.json();
      const idx = buildManifestIndex(data);
      manifestIndex = idx;
      return idx;
    })
    .catch(() => new Map());

  return manifestPromise;
}

export function getPregeneratedAudioUrl(text, gender = "female", customIndex = null) {
  const idx = customIndex || manifestIndex;
  if (!idx || idx.size === 0 || !text) return null;

  const normalizedKey = normalizeAudioLookupKey(text);
  if (!normalizedKey) return null;

  const audioMap = idx.get(normalizedKey);
  if (!audioMap) return null;

  const normalizedGender = String(gender || "female").toLowerCase() === "male" ? "male" : "female";
  const exact = audioMap[normalizedGender];
  if (exact?.url) return exact.url;

  return null;
}

export function getPregeneratedVideoUrl(text, gender = "female", customIndex = null) {
  const idx = customIndex || manifestIndex;
  if (!idx || idx.size === 0 || !text) return null;

  const normalizedKey = normalizeAudioLookupKey(text);
  if (!normalizedKey) return null;

  const audioMap = idx.get(normalizedKey);
  if (!audioMap) return null;

  const normalizedGender = String(gender || "female").toLowerCase() === "male" ? "male" : "female";
  const exact = audioMap[normalizedGender];
  if (exact?.videoUrl) return exact.videoUrl;

  return null;
}

export function resetPregeneratedAudioManifestForTests() {
  manifestPromise = null;
  manifestIndex = null;
}
