/**
 * Fresher Hybrid & Scripted Interview Follow-Up Handlers
 *
 * Extracted from interaction.js:
 *  - handleFresherHRFollowUp
 *  - handleFresherTechnicalFollowUp
 *  - handleScriptedFollowUp
 *  - handleFresherScriptedFollowUp
 *  - getFresherTopic
 */
import { evaluateFresherAnswer } from '../../services/interviewAnswerEvaluator.js';
import {
  deterministicPick,
  FRESHER_INTERVIEW_TOTAL_QUESTIONS,
  HR_CLOSING_MESSAGE,
  FRESHER_HR_FIXED,
  FRESHER_HR_CLOSINGS,
  FRESHER_TECHNICAL_FIXED,
  getStaticInterviewQuestion,
  getStaticInterviewClosing,
  getFresherTechnicalAIPrompt,
  getFresherHRClosing,
  buildHrResponseSnippet,
  isFinalNoAnswer,
  generateFresherHRQuestion,
  generateFresherTechnicalQuestion,
  generateFresherScriptedQuestion,
} from './helpers.js';

export function getFresherTopic(qNum) {
  switch (qNum) {
    case 2: return 'Resume & Experience: Ask them to elaborate on a project listed in their resume (or a general past project if no resume).';
    case 3: return 'Technical Skills: Ask them about a specific language or framework they are confident in, and how they used it practically.';
    case 4: return 'Object-Oriented Programming (OOP) Core: Ask them to explain a foundational OOP concept (like the 4 pillars) with a real-world example.';
    case 5: return 'OOP Applied: Ask them to compare two OOP concepts (like Interface vs Abstract Class) and when to use each.';
    case 6: return 'SQL / Databases: Ask them about foundational SQL concepts (like JOINs or Normalization).';
    case 7: return 'Database Design: Ask them about Primary/Foreign Keys, Indexes, or typical database performance optimization.';
    case 8: return 'Programming Language / Core: Ask them to explain a core programming language concept (e.g., pass-by-value vs pass-by-reference).';
    case 9: return 'OS Fundamentals: Ask an operating system fundamental (like Process vs Thread or Memory Management).';
    case 10: return 'Networking / Web: Ask about REST APIs, HTTP methods, or the client-server request cycle.';
    case 11: return 'Data Structures: Ask about a fundamental data structure (arrays, linked lists, stacks, queues, trees) and when to use it.';
    case 12: return 'Wrap Up: Ask if they have any questions for you about the company, team, or the role.';
    case 13: return "Conclusion: Warmly answer the candidate's questions and strictly conclude the interview.";
    default: return 'Technical Deep Dive';
  }
}

export async function handleFresherHRFollowUp({
  qNum,
  userAnswer,
  code,
  resumeContext,
  withRuntime,
}) {
  const isQ12 = qNum === 12;
  const isQ13 = qNum === 13;
  const isQ2To11 = qNum >= 2 && qNum <= 11;
  const isQ1 = qNum === 1;
  const isLastQuestion = qNum > 13;

  const feedbackOptions = [
    "That's great to hear! Thank you for sharing that.",
    'I appreciate your openness and clear example there.',
    'That shows real self-awareness and growth mindset.',
    'Wonderful! You gave a thoughtful and genuine answer.',
    "Excellent! You've demonstrated great interpersonal awareness.",
    "That's really thoughtful. I like how you framed that.",
  ];
  const feedbackMessage = deterministicPick(feedbackOptions, qNum);

  let followUpQuestion = '';
  let closingRemark = undefined;
  let isComplete = false;

  if (isLastQuestion) {
    isComplete = true;
    closingRemark = FRESHER_HR_CLOSINGS.NO;
  } else if (isQ13) {
    const hasQuestions = Boolean(userAnswer && userAnswer.toLowerCase().includes('yes'));
    closingRemark = getFresherHRClosing(hasQuestions);
    isComplete = true;
  } else if (isQ12) {
    followUpQuestion = FRESHER_HR_FIXED.Q12 || 'Do you have any questions for me about the role, the team, or our company?';
  } else if (isQ1) {
    const aiQuestion = await generateFresherHRQuestion(1, resumeContext);
    followUpQuestion = aiQuestion || "Let's start with a behavioral question.";
  } else if (isQ2To11) {
    const aiQuestion = await generateFresherHRQuestion(qNum, resumeContext);
    followUpQuestion = aiQuestion || "Let's continue to the next question.";
  } else {
    followUpQuestion = 'Do you have any questions for me?';
  }

  const nextQNumForMeta = isComplete ? null : qNum;
  const isNextQuestionAIGenerated = nextQNumForMeta !== null && nextQNumForMeta >= 2 && nextQNumForMeta <= 11;
  const evaluated = evaluateFresherAnswer(userAnswer, 'HR', code);

  return withRuntime({
    feedback: feedbackMessage,
    followUpQuestion: isComplete ? '' : followUpQuestion,
    closingRemark: isComplete ? closingRemark : undefined,
    complete: isComplete,
    score: evaluated.score,
    strengths: evaluated.strengths,
    improvements: evaluated.improvements,
    interviewerReaction: isComplete ? 'encouraging' : 'probing',
    thinkTime: 20,
    hint: 'Answer naturally and relate your response to your experience and values.',
    difficultyLevel: 'medium',
    adaptiveNote: `Fresher-HR Q${Math.min(qNum, 13)} of 13 (AI-generated behavioral sequence).`,
    questionSource: 'fresher-hr-dynamic',
    questionMeta: {
      id: nextQNumForMeta === null ? null : `fresher-hr-q-${nextQNumForMeta}`,
      track: 'fresher-hr',
      sequence: nextQNumForMeta,
      isAIGenerated: isNextQuestionAIGenerated,
    },
  });
}

export async function handleFresherTechnicalFollowUp({
  qNum,
  userAnswer,
  code,
  resumeContext,
  withRuntime,
}) {
  const isQ12 = qNum === 12;
  const isQ13 = qNum === 13;
  const isQ2To11 = qNum >= 2 && qNum <= 11;
  const isLastQuestion = qNum > FRESHER_INTERVIEW_TOTAL_QUESTIONS;

  const feedbackOptions = [
    "That's a solid approach! I like how you explained that.",
    'Good thinking! I can see you have hands-on experience.',
    "I appreciate the detail there. Let's explore a bit more.",
    'Nice! You covered the key points clearly.',
    'Excellent! You have a practical understanding.',
  ];
  const fillerOptions = ['Hmm. ', 'Right. ', 'Okay, ', 'Got it. ', 'Make sense. '];
  const feedbackMessage = deterministicPick(fillerOptions, qNum * 3) + deterministicPick(feedbackOptions, qNum);

  let followUpQuestion = '';
  let closingRemark = undefined;
  let isComplete = false;

  if (isLastQuestion) {
    isComplete = true;
    closingRemark = FRESHER_TECHNICAL_FIXED.Q13_NO;
  } else if (isQ13) {
    const hasQuestions = Boolean(userAnswer && userAnswer.toLowerCase().includes('yes'));
    closingRemark = hasQuestions ? FRESHER_TECHNICAL_FIXED.Q13_YES : FRESHER_TECHNICAL_FIXED.Q13_NO;
    isComplete = true;
  } else if (isQ12) {
    followUpQuestion = FRESHER_TECHNICAL_FIXED.Q12;
  } else if (isQ2To11) {
    followUpQuestion = await generateFresherTechnicalQuestion(qNum, resumeContext);
    if (!followUpQuestion) {
      const topicData = getFresherTechnicalAIPrompt(qNum);
      followUpQuestion = `Let's move on to the next topic: ${topicData?.topic}. Can you tell me more about this?`;
    }
  } else {
    followUpQuestion = FRESHER_TECHNICAL_FIXED.Q12;
  }

  const nextQNumForMeta = isComplete ? null : qNum;
  const evaluated = evaluateFresherAnswer(userAnswer, 'Technical', code);

  return withRuntime({
    feedback: feedbackMessage,
    followUpQuestion: isComplete ? '' : followUpQuestion,
    closingRemark: isComplete ? closingRemark : undefined,
    complete: isComplete,
    score: evaluated.score,
    strengths: evaluated.strengths,
    improvements: evaluated.improvements,
    interviewerReaction: isComplete ? 'encouraging' : 'probing',
    thinkTime: 20,
    hint: 'Explain your reasoning step by step, then mention trade-offs or real-world use cases.',
    difficultyLevel: 'medium',
    adaptiveNote: `Fresher-Technical Q${qNum} of ${FRESHER_INTERVIEW_TOTAL_QUESTIONS} (Hybrid: ${isQ2To11 ? 'AI-generated' : isQ12 ? 'wrap-up' : isQ13 ? 'conclusion' : 'fixed'}).`,
    questionSource: 'fresher-technical-hybrid',
    questionMeta: {
      id: nextQNumForMeta === null ? null : `fresher-technical-q-${nextQNumForMeta}`,
      track: 'fresher-technical',
      sequence: nextQNumForMeta,
      isAIGenerated: nextQNumForMeta !== null && nextQNumForMeta >= 2 && nextQNumForMeta <= 11,
    },
  });
}

export function handleScriptedFollowUp({
  stage,
  staticQuestions,
  safeQuestionNumber,
  withRuntime,
}) {
  const nextQuestion = getStaticInterviewQuestion(stage, safeQuestionNumber);
  const isLastQuestion = safeQuestionNumber > staticQuestions.length;
  const safeQuestionIdx = Math.min(Math.max(safeQuestionNumber - 1, 0), staticQuestions.length - 1);
  const resolvedNextQuestion = isLastQuestion
    ? ''
    : (nextQuestion || staticQuestions[safeQuestionIdx] || '');

  return withRuntime({
    feedback: stage === 'HR'
      ? 'That was a thoughtful response. Let us continue the discussion with the next HR question.'
      : 'Good response. Let us continue with the next technical question.',
    followUpQuestion: resolvedNextQuestion,
    closingRemark: isLastQuestion ? getStaticInterviewClosing(stage) : undefined,
    complete: isLastQuestion,
    nextAction: isLastQuestion ? 'complete' : 'next_question',
    topicFollowUpCount: 0,
    score: stage === 'HR' ? 78 : 80,
    strengths: stage === 'HR'
      ? ['Clear communication', 'Relevant examples']
      : ['Structured thinking', 'Technical clarity'],
    improvements: stage === 'HR'
      ? ['Add one concrete example', 'Keep answers concise and outcome-focused']
      : ['Mention complexity clearly', 'Call out edge cases earlier'],
    interviewerReaction: isLastQuestion ? 'encouraging' : 'probing',
    thinkTime: 20,
    hint: stage === 'HR'
      ? 'Answer naturally and relate your response to your experience.'
      : 'Explain your reasoning step by step, then mention trade-offs.',
    difficultyLevel: 'medium',
    adaptiveNote: `Scripted ${String(stage).toLowerCase()} sequence question ${Math.min(safeQuestionNumber, staticQuestions.length)} of ${staticQuestions.length}.`,
    questionSource: 'scripted',
    questionMeta: {
      id: `${String(stage).toLowerCase()}-q-${Math.min(safeQuestionNumber, staticQuestions.length)}`,
      track: String(stage).toLowerCase(),
      sequence: Math.min(safeQuestionNumber, staticQuestions.length),
    },
  });
}

export async function handleFresherScriptedFollowUp({
  userAnswer,
  stage,
  code,
  company,
  resumeContext,
  safeQuestionNumber,
  effectiveTotalQuestions,
  isLastQuestion,
  withRuntime,
}) {
  const evaluated = evaluateFresherAnswer(userAnswer, stage, code);

  if (isLastQuestion) {
    const shouldClose = isFinalNoAnswer(userAnswer);

    if (!shouldClose) {
      const loopQuestion = `${buildHrResponseSnippet(userAnswer, company)} Do you have any other questions before we close today?`;

      return withRuntime({
        feedback: 'Good question. You are thinking in the right direction, and I appreciate your curiosity.',
        followUpQuestion: loopQuestion,
        closingRemark: '',
        complete: false,
        score: evaluated.score,
        strengths: evaluated.strengths,
        improvements: evaluated.improvements,
        interviewerReaction: 'encouraging',
        thinkTime: 20,
        hint: 'A concise, role-focused question is usually strongest at this stage.',
        difficultyLevel: 'medium',
        adaptiveNote: 'Scripted fresher flow waiting for explicit final "No" before closing.',
        questionSource: 'ai-scripted',
        questionMeta: { id: 'fresher-q-12-loop', track: 'fresher-hr-tech', sequence: 12 },
      });
    }

    return withRuntime({
      feedback: 'Thank you for sharing your responses. You communicated clearly and handled the discussion with good composure.',
      followUpQuestion: '',
      closingRemark: HR_CLOSING_MESSAGE,
      complete: true,
      score: evaluated.score,
      strengths: evaluated.strengths,
      improvements: evaluated.improvements,
      interviewerReaction: 'encouraging',
      thinkTime: 0,
      hint: '',
      difficultyLevel: 'medium',
      adaptiveNote: 'Scripted fresher HR + fundamentals sequence complete.',
      questionSource: 'ai-scripted',
      questionMeta: { id: `fresher-q-${effectiveTotalQuestions + 1}`, track: 'fresher-hr-tech', sequence: effectiveTotalQuestions + 1 },
    });
  }

  const nextQuestion = await generateFresherScriptedQuestion(safeQuestionNumber, company, resumeContext, userAnswer);

  return withRuntime({
    feedback: 'Good response. Your points were clear; adding one concrete result would make it stronger.',
    followUpQuestion: nextQuestion,
    complete: false,
    score: evaluated.score,
    strengths: evaluated.strengths,
    improvements: evaluated.improvements,
    interviewerReaction: safeQuestionNumber >= 11 ? 'encouraging' : 'probing',
    thinkTime: safeQuestionNumber >= 11 ? 20 : 35,
    hint: safeQuestionNumber >= 11 ? 'Ask about team structure, growth path, or first-90-day expectations.' : 'Use a simple structure: context, action, result.',
    difficultyLevel: 'medium',
    adaptiveNote: `Scripted fresher sequence question ${safeQuestionNumber} of ${effectiveTotalQuestions}.`,
    questionSource: 'ai-scripted',
    questionMeta: { id: `fresher-q-${safeQuestionNumber}`, track: 'fresher-hr-tech', sequence: safeQuestionNumber },
  });
}
