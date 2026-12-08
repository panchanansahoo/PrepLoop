import express from 'express';
import _Groq from 'groq-sdk';
import _multer from 'multer';
import fs from 'fs';
import path from 'path';
import _os from 'os';
import _crypto from 'crypto';
import { optionalAuth, _authenticateToken } from '../../middleware/auth.ts';
import { _supabaseAdmin } from '../../db/supabaseClient.js';
import { _aiCallWithRetry } from '../../utils/aiClient.js';
import { _getRandomQuestionSet, _getFilteredQuestions, _getQuestionCount } from '../../services/companyQuestionService.ts';
import { _buildInitialVoiceTelemetry, _buildVoiceTelemetrySnapshot } from '../../utils/voiceTelemetry.js';
import { _buildAnswerFeedbackPrompt, _normalizeInterviewFeedback } from '../../utils/interviewFeedback.js';
import { _evaluateFresherAnswer } from '../../services/interviewAnswerEvaluator.js';
import voiceService from '../../services/voiceService.js';
import { groq, safeDeleteUploadFile, _MAX_HISTORY_TURNS, _truncateConversationHistory, _deterministicScore, _deterministicPick, _safeJsonParse, UPLOAD_DIR, upload, _COMPANY_CATEGORIES, _getCompanyCategory, _PERSONA_PROFILES, _DEFAULT_ADVANCED_OPTIONS, _INTERVIEW_RUNTIME_MODES, _normalizeInterviewRuntimeMode, _buildInterviewRuntime, _STAGE_ALIASES, _resolveInterviewStage, _resolveResumeInterviewModeForExperience, _normalizeAdvancedOptions, _formatResumeContext, _FRESHER_INTERVIEW_TOTAL_QUESTIONS, _HR_CLOSING_MESSAGE, _STATIC_INTERVIEW_QUESTIONS, _STATIC_INTERVIEW_CLOSINGS, _FRESHER_HR_FIXED, _FRESHER_HR_TOPICS, _FRESHER_HR_CLOSINGS, _FRESHER_TECHNICAL_FIXED, _FRESHER_TECHNICAL_TOPICS, _getStaticInterviewQuestions, _getStaticInterviewQuestion, _getStaticInterviewClosing, _getFresherTechnicalQuestion, _getFresherTechnicalAIPrompt, _getFresherHRQuestion, _getFresherHRAIPrompt, _getFresherHRClosing, _INTERVIEWER_NAMES, _pickFallbackInterviewerName, _getResumeProjectPrompt, _getTopSkillPrompt, _buildHrResponseSnippet, _getFresherScriptedQuestion, _getFresherQuestionTopic, _getFresherFallbackQuestion, _isFinalNoAnswer, _getInterviewerPersona, _getCompanyChallengeProfile, _getAdaptiveDifficultyPrompt, _buildInterviewMemoryPrompt, _buildFocusSignal } from './helpers.js';

const router = express.Router();

// ─── Analyze speech for pace, fillers, clarity ───
router.post('/speech-feedback', optionalAuth, (req, res) => {
  const { transcript, duration } = req.body;

  try {
    if (!transcript || typeof transcript !== 'string') {
      return res.status(400).json({ error: 'Transcript is required' });
    }
    const words = transcript.split(/\s+/).filter(Boolean);
    const wordCount = words.length;
    const hasValidDuration = Number.isFinite(Number(duration)) && Number(duration) > 0;
    const wpm = hasValidDuration ? Math.round((wordCount / Number(duration)) * 60) : null;

    const fillerWords = ['um', 'uh', 'like', 'you know', 'basically', 'actually', 'literally', 'so', 'right', 'i mean', 'kind of', 'sort of'];
    const fillerCount = {};
    let totalFillers = 0;
    const lowerTranscript = transcript.toLowerCase();
    fillerWords.forEach(fw => {
      const regex = new RegExp(`\\b${fw}\\b`, 'gi');
      const matches = lowerTranscript.match(regex);
      if (matches && matches.length > 0) {
        fillerCount[fw] = matches.length;
        totalFillers += matches.length;
      }
    });

    const fillerRate = wordCount > 0 ? (totalFillers / wordCount * 100).toFixed(1) : 0;

    let paceAssessment = hasValidDuration ? 'Good' : 'Duration unavailable';
    if (wpm !== null) {
      if (wpm < 100) paceAssessment = 'Too slow — try to speak more confidently';
      else if (wpm > 180) paceAssessment = 'Too fast — slow down for clarity';
      else if (wpm >= 130 && wpm <= 160) paceAssessment = 'Excellent pace!';
    }

    let clarityScore = 85;
    if (totalFillers > 5) clarityScore -= totalFillers * 2;
    if (wpm !== null && (wpm < 90 || wpm > 190)) clarityScore -= 10;
    clarityScore = Math.max(0, Math.min(100, clarityScore));

    const avgWordLength = words.length > 0 ? words.reduce((a, w) => a + w.length, 0) / words.length : 0;
    let confidenceScore = 70;
    if (wpm !== null && wpm >= 120 && wpm <= 170) confidenceScore += 10;
    if (totalFillers <= 2) confidenceScore += 10;
    if (avgWordLength > 4.5) confidenceScore += 5;
    if (wordCount > 50) confidenceScore += 5;
    confidenceScore = Math.min(100, confidenceScore);

    res.json({
      wordCount, wpm: wpm ?? 0, paceAssessment, fillerCount, totalFillers,
      fillerRate: `${fillerRate}%`, clarityScore, confidenceScore,
      tips: [
        totalFillers > 3 ? `Reduce filler words (found ${totalFillers}: ${Object.keys(fillerCount).join(', ')})` : 'Great job minimizing filler words!',
        wpm === null ? 'Duration not provided — pace measurement skipped' : (wpm < 120 ? 'Speak a bit faster to maintain engagement' : wpm > 170 ? 'Slow down slightly' : 'Your pace is great!'),
        'Pause briefly between key points for emphasis',
        confidenceScore < 70 ? 'Try to sound more assertive' : 'Good confidence level!'
      ]
    });
  } catch (error) {
    console.error('Speech feedback error:', error.message);
    res.status(500).json({ error: 'Failed to analyze speech' });
  }
});


// ─── Text-to-Speech (Unified voiceService with LRU cache, silence trimming & Edge/Kokoro fallbacks) ───
router.post('/tts', optionalAuth, async (req, res) => {
  const { text, persona, provider, language, gender } = req.body;

  if (!text || String(text).trim().length === 0) {
    return res.status(400).json({ error: 'Text is required' });
  }

  // Sanitize text early — strip HTML tags to prevent XSS via reflected content
  const sanitizedText = String(text).replace(/<[^>]*>/g, '').substring(0, 1500);

  if (sanitizedText.length === 0) {
    return res.status(400).json({ error: 'Text is required after sanitization' });
  }

  try {
    const result = await voiceService.textToSpeech(
      sanitizedText,
      persona || 'friendly',
      provider || null,
      language || 'en',
      gender || 'female'
    );

    if (result.fallback || !result.audio) {
      return res.status(200).json({ fallback: true });
    }

    const audioBuffer = Buffer.isBuffer(result.audio) ? result.audio : Buffer.from(result.audio);

    if (!audioBuffer || audioBuffer.length === 0) {
      return res.status(200).json({ fallback: true });
    }

    res.set({
      'Content-Type': result.contentType || 'audio/mpeg',
      'Content-Length': audioBuffer.length,
      'X-TTS-Provider': result.provider,
      'X-TTS-Voice': result.voice || '',
      'Cache-Control': 'no-cache',
    });
    return res.send(audioBuffer);
  } catch (error) {
    console.error('[company-interview/voice/tts] Error:', error.message?.substring(0, 200));
    return res.status(200).json({ fallback: true });
  }
});


// ─── Speech-to-Text (Whisper) ───
router.post('/stt', optionalAuth, upload.single('audio'), async (req, res) => {
  const filePath = req.file?.path;

  // Validate that the resolved path stays within the expected temp directory
  if (filePath) {
    const resolvedPath = path.resolve(filePath);
    const resolvedUploadDir = path.resolve(UPLOAD_DIR);
    if (!resolvedPath.startsWith(resolvedUploadDir + path.sep) && resolvedPath !== resolvedUploadDir) {
      safeDeleteUploadFile(filePath);
      return res.status(400).json({ error: 'Invalid file path' });
    }
  }

  try {
    if (!groq) {
      safeDeleteUploadFile(filePath);
      return res.status(503).json({ error: 'AI service unavailable' });
    }

    if (!filePath) {
      return res.status(400).json({ error: 'Audio file is required' });
    }

    const transcription = await groq.audio.transcriptions.create({
      model: 'whisper-large-v3-turbo',
      file: fs.createReadStream(filePath),
      response_format: 'json',
    });

    // Clean up temp file
    safeDeleteUploadFile(filePath);

    res.json({
      text: transcription.text || '',
      language: transcription.language || 'en',
    });
  } catch (error) {
    console.error('STT error:', error.message);
    safeDeleteUploadFile(filePath);
    res.status(500).json({ error: 'STT failed' });
  }
});


export default router;
