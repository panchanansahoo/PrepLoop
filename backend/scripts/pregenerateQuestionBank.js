/**
 * Pregenerate Natural Interview Questions with Local Kokoro-82M TTS
 *
 * Synthesizes the curated 100-question role bank (+ warmups & closings) locally
 * using `kokoro-js` (ONNX CPU, Grade-A warm human voices, $0 cost, zero API limits).
 * Outputs compact 48kbps mono MP3s (via ffmpeg when available, WAV fallback otherwise)
 * plus a `manifest.json` ready for instant CDN/static playback.
 *
 * Examples:
 *   node scripts/pregenerateQuestionBank.js --limit=5
 *   node scripts/pregenerateQuestionBank.js --role=backend --gender=female
 *   node scripts/pregenerateQuestionBank.js --gender=both --speed=0.97
 *   node scripts/pregenerateQuestionBank.js --force
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { KokoroTTS } from 'kokoro-js';
import { trimWavSilence } from '../services/voiceService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DATA_PATH = path.resolve(__dirname, '../data/pregeneratedInterviewQuestions.json');
const DEFAULT_OUT_DIR = path.resolve(__dirname, '../../frontend/public/audio/questions');

const DEFAULT_VOICES = {
  female: 'af_heart',   // Grade-A warm, natural American female
  male: 'am_michael',   // Clear, measured American male
};

function parseArgs(argv) {
  const opts = {
    data: DEFAULT_DATA_PATH,
    out: DEFAULT_OUT_DIR,
    gender: 'female', // 'female' | 'male' | 'both'
    voice: null,      // optional override (single gender)
    role: null,       // optional role filter (e.g. 'backend', 'ai-engineer')
    type: null,       // optional type filter ('question' | 'warmup' | 'closing')
    limit: null,      // optional max items to generate
    speed: 0.97,      // natural slightly relaxed interviewer pace
    bitrate: '48k',   // compact speech MP3 bitrate
    force: false,
  };

  for (const arg of argv) {
    if (arg === '--force') opts.force = true;
    else if (arg.startsWith('--data=')) opts.data = path.resolve(arg.slice(7));
    else if (arg.startsWith('--out=')) opts.out = path.resolve(arg.slice(6));
    else if (arg.startsWith('--gender=')) opts.gender = arg.slice(9).toLowerCase();
    else if (arg.startsWith('--voice=')) opts.voice = arg.slice(8).trim();
    else if (arg.startsWith('--role=')) opts.role = arg.slice(7).toLowerCase().trim();
    else if (arg.startsWith('--type=')) opts.type = arg.slice(7).toLowerCase().trim();
    else if (arg.startsWith('--limit=')) opts.limit = Math.max(1, parseInt(arg.slice(8), 10) || 1);
    else if (arg.startsWith('--speed=')) opts.speed = Math.max(0.7, Math.min(1.3, parseFloat(arg.slice(8)) || 0.97));
    else if (arg.startsWith('--bitrate=')) opts.bitrate = arg.slice(10).trim();
  }
  return opts;
}

function hasFfmpeg() {
  const check = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  return check.status === 0;
}

function encodeWavToMp3(wavBuffer, outMp3Path, bitrate = '48k') {
  const tmpWav = path.join(os.tmpdir(), `kokoro-q-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);
  try {
    fs.writeFileSync(tmpWav, wavBuffer);
    const res = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-i', tmpWav,
        '-ac', '1',
        '-ar', '24000',
        '-codec:a', 'libmp3lame',
        '-b:a', bitrate,
        '-q:a', '5',
        outMp3Path,
      ],
      { stdio: 'pipe' }
    );
    if (res.status !== 0) {
      throw new Error(`ffmpeg failed: ${res.stderr?.toString()?.slice(-200) || res.status}`);
    }
    return fs.statSync(outMp3Path).size;
  } finally {
    try {
      if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
    } catch { /* ignore cleanup error */ }
  }
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const useMp3 = hasFfmpeg();
  const ext = useMp3 ? 'mp3' : 'wav';
  const genders = opts.gender === 'both' ? ['female', 'male'] : [opts.gender === 'male' ? 'male' : 'female'];

  let items = JSON.parse(fs.readFileSync(opts.data, 'utf8'));
  if (opts.role) items = items.filter((q) => q.role === opts.role || q.role === 'all');
  if (opts.type) items = items.filter((q) => q.type === opts.type);
  if (opts.limit) items = items.slice(0, opts.limit);

  console.log('========================================================================');
  console.log('LOCAL KOKORO-82M INTERVIEW QUESTION PRE-GENERATOR');
  console.log('========================================================================');
  console.log(`Source bank : ${opts.data}`);
  console.log(`Output dir  : ${opts.out}`);
  console.log(`Items       : ${items.length}`);
  console.log(`Genders     : ${genders.join(', ')}`);
  console.log(`Format      : ${useMp3 ? `MP3 (${opts.bitrate} mono 24kHz via ffmpeg)` : 'WAV (ffmpeg not found)'}`);
  console.log(`Speed       : ${opts.speed}`);
  console.log('Loading local Kokoro-82M ONNX model (first run downloads ~86MB once)...');

  const tLoad = Date.now();
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8',
    device: 'cpu',
  });
  console.log(`Model ready in ${((Date.now() - tLoad) / 1000).toFixed(1)}s\n`);

  fs.mkdirSync(opts.out, { recursive: true });
  const manifestPath = path.join(opts.out, 'manifest.json');
  let existingManifest = {
    version: 1,
    engine: 'kokoro-82m-local',
    model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    dtype: 'q8',
    speed: opts.speed,
    format: ext,
    voices: {},
    items: {},
  };
  if (fs.existsSync(manifestPath)) {
    try {
      existingManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch { /* rebuild manifest */ }
  }

  let generatedCount = 0;
  let skippedCount = 0;
  let totalBytes = 0;
  const startedAt = Date.now();

  for (const gender of genders) {
    const voice = (genders.length === 1 && opts.voice) ? opts.voice : DEFAULT_VOICES[gender];
    existingManifest.voices[gender] = voice;

    const genderDir = path.join(opts.out, gender);
    fs.mkdirSync(genderDir, { recursive: true });

    console.log(`\n--- Voice: ${gender} (${voice}) ---`);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const outFile = path.join(genderDir, `${item.id}.${ext}`);
      const audioUrl = `/audio/questions/${gender}/${item.id}.${ext}`;

      if (!opts.force && fs.existsSync(outFile) && fs.statSync(outFile).size > 500) {
        const bytes = fs.statSync(outFile).size;
        totalBytes += bytes;
        skippedCount++;
        existingManifest.items[item.id] = {
          ...(existingManifest.items[item.id] || {}),
          id: item.id,
          role: item.role,
          stage: item.stage,
          difficulty: item.difficulty,
          type: item.type,
          text: item.text,
          tags: item.tags || [],
          audio: {
            ...(existingManifest.items[item.id]?.audio || {}),
            [gender]: { url: audioUrl, voice, bytes },
          },
        };
        continue;
      }

      const spokenText = item.ttsText || item.text;
      const t0 = Date.now();
      const audio = await tts.generate(spokenText, { voice, speed: opts.speed });
      const rawWav = Buffer.from(audio.toWav());
      const trimmedWav = trimWavSilence(rawWav, 300, 20);
      const durationSec = Number((audio.audio.length / audio.sampling_rate).toFixed(2));

      let bytes;
      if (useMp3) {
        bytes = encodeWavToMp3(trimmedWav, outFile, opts.bitrate);
      } else {
        fs.writeFileSync(outFile, trimmedWav);
        bytes = trimmedWav.length;
      }

      totalBytes += bytes;
      generatedCount++;
      const elapsedMs = Date.now() - t0;
      console.log(
        `[${String(i + 1).padStart(3, '0')}/${items.length}] ${item.id.padEnd(14)} (${item.role.padEnd(14)}) ${durationSec}s audio | ${(bytes / 1024).toFixed(1)} KB | ${elapsedMs}ms`
      );

      existingManifest.items[item.id] = {
        ...(existingManifest.items[item.id] || {}),
        id: item.id,
        role: item.role,
        stage: item.stage,
        difficulty: item.difficulty,
        type: item.type,
        text: item.text,
        tags: item.tags || [],
        durationSec,
        audio: {
          ...(existingManifest.items[item.id]?.audio || {}),
          [gender]: { url: audioUrl, voice, bytes },
        },
      };

      // Flush manifest every 10 clips so interrupted runs resume cleanly
      if (generatedCount % 10 === 0) {
        existingManifest.generatedAt = new Date().toISOString();
        fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2));
      }
    }
  }

  existingManifest.generatedAt = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2));

  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('\n========================================================================');
  console.log(`Done in ${totalSec}s | Generated: ${generatedCount} | Skipped: ${skippedCount}`);
  console.log(`Total audio size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
  console.log(`Manifest written: ${manifestPath}`);
  console.log('========================================================================');
}

run().catch((err) => {
  console.error('Fatal error during Kokoro question pre-generation:', err);
  process.exit(1);
});
