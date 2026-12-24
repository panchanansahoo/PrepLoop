/**
 * Admin Custom Question Set Follow-Up Handler
 *
 * Extracted from interaction.js to keep the main follow-up route readable and modular.
 */
import { supabaseAdmin } from '../../db/supabaseClient.js';
import { evaluateFresherAnswer } from '../../services/interviewAnswerEvaluator.js';
import nvidiaVoiceService from '../../services/nvidiaVoiceService.js';
import { matchExpectedTopics } from '../../utils/privateInterviewAccess.js';
import { deterministicPick } from './helpers.js';

export async function handleAdminCustomFollowUp({
  req,
  res,
  questionSetCode,
  attemptId,
  userAnswer,
  code,
  stage,
  safeQuestionNumber: _initialQuestionNumber,
  providedQuestions: _providedQuestions,
  withRuntime,
  supabase = supabaseAdmin,
}) {
  if (!questionSetCode) {
    res.status(400).json({ error: 'Custom interview code is required' });
    return true;
  }

  let customAttemptProbingQuestion = null;

  const { data: attempt, error: attemptError } = await supabase
    .from('admin_interview_attempts')
    .select('id, question_set_id, user_id, stage, current_question_index, current_question_started_at, responses, expires_at, completed_at, question_snapshot')
    .eq('id', attemptId || '')
    .single();
  if (attemptError || !attempt) {
    res.status(404).json({ error: 'Interview attempt not found' });
    return true;
  }
  const customAttempt = attempt;
  if (new Date(attempt.expires_at).getTime() <= Date.now()) {
    res.status(410).json({ error: 'This interview attempt has expired' });
    return true;
  }
  if (attempt.completed_at) {
    res.status(409).json({ error: 'This interview attempt is already complete' });
    return true;
  }
  if (attempt.user_id && attempt.user_id !== req.user?.id) {
    res.status(403).json({ error: 'Interview attempt belongs to another user' });
    return true;
  }

  const { data: questionSet, error: questionSetError } = await supabase
    .from('admin_question_sets')
    .select('questions, is_active, requires_login, share_code, settings')
    .eq('id', attempt.question_set_id)
    .single();
  if (questionSetError || !questionSet || !questionSet.is_active || questionSet.share_code !== questionSetCode) {
    res.status(410).json({ error: 'This interview is no longer available' });
    return true;
  }
  if (questionSet.requires_login && !req.user) {
    res.status(401).json({ error: 'Login required for this interview' });
    return true;
  }

  // The attempt snapshot keeps the admin's published sequence stable even
  // if the question set is edited while this candidate is interviewing.
  const allQuestions = Array.isArray(attempt.question_snapshot) && attempt.question_snapshot.length > 0
    ? attempt.question_snapshot
    : (Array.isArray(questionSet.questions) ? questionSet.questions : []);
  if (allQuestions.length === 0) {
    res.status(400).json({ error: 'Question set has no questions configured' });
    return true;
  }

  const currentQuestionItem = allQuestions[attempt.current_question_index];
  const currentQuestionText = typeof currentQuestionItem === 'string'
    ? currentQuestionItem
    : (currentQuestionItem?.question || '');
  const customCurrentQuestionText = currentQuestionText;
  const configuredTimeLimit = Number(currentQuestionItem?.timeLimit);
  const elapsedForQuestion = Math.max(
    0,
    Math.round((Date.now() - new Date(attempt.current_question_started_at).getTime()) / 1000),
  );
  const storedResponses = Array.isArray(attempt.responses) ? attempt.responses : [];
  const answerText = String(userAnswer || '').trim();
  if (answerText.length > 20000) {
    res.status(400).json({ error: 'Interview response is too large' });
    return true;
  }

  const expectedTopics = typeof currentQuestionItem === 'object' && Array.isArray(currentQuestionItem?.expectedTopics)
    ? currentQuestionItem.expectedTopics
    : (Array.isArray(currentQuestionItem?.topics) ? currentQuestionItem.topics : []);
  const probingMode = Boolean(questionSet.settings?.probingMode);
  const hasProbedCurrent = storedResponses.some(
    (r) => r && r.questionIndex === attempt.current_question_index && r.isProbe
  );
  const topicEval = matchExpectedTopics(answerText, expectedTopics);
  const shouldProbe = probingMode &&
    !hasProbedCurrent &&
    answerText.length > 15 &&
    (topicEval.missedTopics.length > 0 || answerText.split(/\s+/).length < 25);

  let nextQuestionIndex = attempt.current_question_index;
  let attemptComplete = false;

  if (shouldProbe) {
    const targetTopic = topicEval.missedTopics[0] || 'the practical trade-offs';
    customAttemptProbingQuestion = `You touched on key aspects. Could you elaborate specifically on ${targetTopic} in your approach?`;
  } else {
    nextQuestionIndex = attempt.current_question_index + 1;
    attemptComplete = nextQuestionIndex >= allQuestions.length;
  }

  const nextResponses = answerText
    ? [...storedResponses, {
      role: 'candidate',
      status: 'answered',
      question: currentQuestionText,
      content: answerText,
      questionIndex: attempt.current_question_index,
      elapsedSeconds: elapsedForQuestion,
      isProbe: shouldProbe,
      overTime: Number.isFinite(configuredTimeLimit) && elapsedForQuestion > configuredTimeLimit + 10,
      code: typeof code === 'string' ? code.slice(0, 50000) : undefined,
      timestamp: new Date().toISOString(),
    }]
    : [...storedResponses, {
      role: 'candidate',
      status: 'skipped',
      question: currentQuestionText,
      content: '',
      questionIndex: attempt.current_question_index,
      elapsedSeconds: elapsedForQuestion,
      isProbe: false,
      timestamp: new Date().toISOString(),
    }];

  const updatePayload = attemptComplete
    ? { completed_at: new Date().toISOString(), completion_reason: 'completed', responses: nextResponses }
    : {
      current_question_index: nextQuestionIndex,
      current_question_started_at: new Date().toISOString(),
      responses: nextResponses,
    };

  const { data: updatedAttempt, error: updateError } = await supabase
    .from('admin_interview_attempts')
    .update(updatePayload)
    .eq('id', attempt.id)
    .eq('current_question_index', attempt.current_question_index)
    .is('completed_at', null)
    .select('id')
    .maybeSingle();
  if (updateError || !updatedAttempt) {
    res.status(409).json({ error: 'Interview attempt has already advanced' });
    return true;
  }

  const safeQuestionNumber = nextQuestionIndex + 1;
  const qIndex = safeQuestionNumber - 1;
  const isComplete = qIndex >= allQuestions.length;
  const evaluated = evaluateFresherAnswer(userAnswer, customAttempt?.stage || stage, code);

  if (customAttemptProbingQuestion) {
    res.json(withRuntime({
      feedback: 'Understood. A quick follow-up to explore deeper before we move forward:',
      followUpQuestion: customAttemptProbingQuestion,
      complete: false,
      score: evaluated.score,
      strengths: evaluated.strengths,
      improvements: evaluated.improvements,
      interviewerReaction: 'thoughtful',
      thinkTime: 0,
      questionSource: 'admin-custom',
      questionMeta: {
        id: null,
        track: 'admin-custom',
        sequence: (customAttempt?.current_question_index ?? 0) + 1,
        isProbe: true,
      },
    }));
    return true;
  }

  const feedbackOptions = [
    'Good answer, thank you for sharing that.',
    'That is clear and well-explained.',
    'Thank you for your response. Let us proceed.',
    'Great points! I appreciate the detail you provided.',
    'Understood, thank you for walking me through your thoughts.',
  ];
  let feedbackMessage = deterministicPick(feedbackOptions, safeQuestionNumber);

  const nextQItem = !isComplete ? allQuestions[qIndex] : null;
  const nextQText = !isComplete
    ? (typeof nextQItem === 'string' ? nextQItem : (nextQItem?.question || 'Next question'))
    : '';

  if (nvidiaVoiceService.isConfigured() && typeof userAnswer === 'string' && userAnswer.trim().length > 5) {
    try {
      const naturalTransition = await nvidiaVoiceService.generateInterviewerTransition({
        currentQuestion: customCurrentQuestionText,
        candidateAnswer: userAnswer,
        nextQuestion: isComplete ? '' : nextQText,
        interviewerName: req.body?.interviewerName || 'Interviewer',
      });
      if (naturalTransition) {
        feedbackMessage = naturalTransition;
      }
    } catch {
      // Keep deterministic feedback on failure
    }
  }

  if (isComplete) {
    res.json(withRuntime({
      feedback: feedbackMessage || 'Thank you! You have answered all the questions for this interview.',
      followUpQuestion: '',
      closingRemark: 'That concludes our interview session today. Thank you for your time!',
      complete: true,
      score: evaluated.score,
      strengths: evaluated.strengths,
      improvements: evaluated.improvements,
      interviewerReaction: 'encouraging',
      thinkTime: 0,
      questionSource: 'admin-custom',
      questionMeta: {
        id: null,
        track: 'admin-custom',
        sequence: null,
      },
    }));
    return true;
  }

  const nextQContext = typeof nextQItem === 'object' ? nextQItem?.context : null;
  const nextQTopics = typeof nextQItem === 'object' && Array.isArray(nextQItem?.expectedTopics) ? nextQItem.expectedTopics : [];
  const nextQTimeLimit = typeof nextQItem === 'object' ? nextQItem?.timeLimit : null;

  res.json(withRuntime({
    feedback: feedbackMessage,
    followUpQuestion: nextQText,
    complete: false,
    score: evaluated.score,
    strengths: evaluated.strengths,
    improvements: evaluated.improvements,
    interviewerReaction: 'probing',
    thinkTime: nextQTimeLimit || 30,
    tips: nextQTopics.length > 0 ? [`Focus on: ${nextQTopics.join(', ')}`] : ['Keep your response structured and clear.'],
    questionSource: 'admin-custom',
    questionMeta: {
      id: `admin-q-${safeQuestionNumber}`,
      track: 'admin-custom',
      sequence: safeQuestionNumber,
      context: nextQContext,
      expectedTopics: nextQTopics,
    },
  }));
  return true;
}

export default handleAdminCustomFollowUp;
