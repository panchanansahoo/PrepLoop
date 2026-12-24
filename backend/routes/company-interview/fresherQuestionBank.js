/**
 * Static & Fresher Interview Question Bank
 *
 * Extracted from helpers.js so question content and topic templates live
 * separately from Groq gateway, persona, and prompt-engineering helpers.
 * Re-exported from helpers.js for full backwards compatibility.
 */

export const FRESHER_INTERVIEW_TOTAL_QUESTIONS = 13;
export const HR_CLOSING_MESSAGE =
  'Thank you for your time today. It was a pleasure getting to know you and your background. We will review everything and our recruitment team will be in touch with you shortly. Have a great day!';

export const STATIC_INTERVIEW_QUESTIONS = {
  HR: [
    "Hey, welcome! Thanks for taking the time to chat with us today. So this is going to be a pretty relaxed conversation — I just want to learn a bit about you, your interests, and what gets you excited. Let's start simple — tell me a bit about yourself and your journey so far.",
    'What attracted you to this role and to our company in particular?',
    'Can you tell me about a project or achievement that you’re most proud of, and why?',
    'Describe a time when you faced a difficult problem or challenge. How did you handle it?',
    'Tell me about a time you had to work closely with someone whose working style was very different from yours.',
    'How do you usually handle stress or pressure, for example during exams, deadlines, or multiple tasks?',
    'What are your key strengths, and how will they help you succeed in this role?',
    'What is one area you’re actively trying to improve, and what are you doing about it?',
    'Imagine you are assigned to a technology or location you did not expect. How would you approach that situation?',
    'Do you have any questions for me about the role, team, or company?',
  ],
  Technical: [
    'Can you explain the difference between an abstract class and an interface? When would you pick one over the other?',
    'How does garbage collection work in your preferred language? What are the different algorithms?',
    'What is the difference between concurrency and parallelism? Can you give a real-world example?',
    'Explain how a hash map works internally. What happens during a collision?',
    'What are SOLID principles? Can you walk me through each one with a quick example?',
    'How would you debug a production issue where the application is running slow but CPU usage is normal?',
    'What is the CAP theorem? How does it apply to database selection?',
    'Explain the event loop in Node.js. How does it handle asynchronous operations?',
  ],
};

export const STATIC_INTERVIEW_CLOSINGS = {
  HR: HR_CLOSING_MESSAGE,
  Technical:
    'Thank you for your time today. We will review your technical discussion and get back to you with next steps soon.',
};

export const FRESHER_HR_FIXED = {
  Q1: "Hey, welcome! Thanks for joining me today. So this will be a pretty relaxed conversation — I want to get to know you, your interests, and what motivates you. Let's kick things off — tell me a bit about yourself and your journey so far.",
  Q12: 'Do you have any questions for me about the role, the team, or our company?',
};

export const FRESHER_HR_TOPICS = {
  2: { topic: 'Role Interest & Motivation', prompt: 'Ask the candidate what attracted them to this role and to your company in particular. Focus on their genuine interest and alignment with company values.' },
  3: { topic: 'Project & Achievement', prompt: "Ask the candidate to describe a project or achievement they're most proud of, and why. Push them to explain their specific contribution and impact." },
  4: { topic: 'Problem-Solving & Challenges', prompt: 'Ask the candidate to describe a time when they faced a difficult problem or challenge and how they handled it. Focus on their approach, learning, and outcome.' },
  5: { topic: 'Teamwork & Collaboration', prompt: 'Ask the candidate to tell you about a time they had to work closely with someone whose working style was very different from theirs. Explore how they adapted and the result.' },
  6: { topic: 'Stress Management', prompt: 'Ask the candidate how they usually handle stress or pressure, for example during exams, deadlines, or multiple simultaneous tasks. Listen for their coping strategies and resilience.' },
  7: { topic: 'Strengths & Fit', prompt: 'Ask the candidate to share their key strengths and explain how they will help them succeed in this specific role. Encourage them to give concrete examples.' },
  8: { topic: 'Growth & Development', prompt: "Ask the candidate what is one area they're actively trying to improve and what concrete steps they're taking to develop in that area. Look for self-awareness and commitment." },
  9: { topic: 'Adaptability & Flexibility', prompt: 'Ask the candidate to imagine they are assigned to a technology or location they did not expect. How would they approach that situation? Explore their flexibility and positive attitude.' },
  10: { topic: 'Culture & Fit', prompt: 'Ask the candidate how they define a positive work environment and what aspects of our company culture (mission, values, team dynamics) appeal to them most. Probe their values alignment.' },
  11: { topic: 'Career Goals & Aspirations', prompt: 'Ask the candidate where they see themselves in 3-5 years and how this role fits into their career vision. Look for realistic ambition and alignment with company growth paths.' },
};

export const FRESHER_HR_CLOSINGS = {
  YES: "Thank you for your thoughtful questions! We really appreciate your interest. We'll review our discussion and get back to you soon with next steps.",
  NO: "Thank you so much for your time today! You've given some really thoughtful answers. We'll review our discussion and be in touch soon. Best of luck!",
};

export const FRESHER_TECHNICAL_FIXED = {
  Q1: "Hey, welcome! So today we're going to have a technical chat — we'll cover things like databases, OOP, web concepts, that kind of stuff. But first, I'd love to hear a bit about you. Tell me about yourself and what technologies you've been most interested in lately.",
  Q12: 'Do you have any questions for me about the role, the team, or our company?',
  Q13_YES: "Thank you for your thoughtful questions! We really appreciate your interest. We'll review our discussion and get back to you soon with next steps.",
  Q13_NO: "Thank you so much for your time today! You've given some really thoughtful technical answers. We'll review our discussion and be in touch soon. Best of luck!",
};

export const FRESHER_TECHNICAL_TOPICS = {
  2: { topic: 'Resume & Projects', prompt: 'Ask the candidate to elaborate on a specific project from their resume. Focus on their role, the tech stack used, and what they learned. Keep it conversational and encouraging.' },
  3: { topic: 'Top Skill', prompt: 'Ask the candidate about the programming language or framework they are most confident in, and ask them to explain a concept they recently learned or used practically.' },
  4: { topic: 'OOP Fundamentals', prompt: 'Ask the candidate to explain one or two foundational OOP concepts (e.g., encapsulation, inheritance, polymorphism, or abstraction) with a real-world example they can think of.' },
  5: { topic: 'Interface vs Abstract Class', prompt: 'Ask the candidate to compare interfaces and abstract classes: What is the difference? When would they use one over the other? Keep the question clear and focused.' },
  6: { topic: 'Primary Key vs Foreign Key', prompt: 'Ask the candidate to explain the difference between primary keys and foreign keys in a database. Ask them to give a simple table example to illustrate.' },
  7: { topic: 'Database Normalization', prompt: "Ask the candidate what database normalization is and why it matters. Ask them to describe one or two normal forms (1NF, 2NF, 3NF) they've heard of." },
  8: { topic: 'Language Strengths', prompt: 'Ask the candidate to explain a core concept or strength of their preferred programming language (e.g., memory management, type system, async model). Keep it practical.' },
  9: { topic: 'GET vs POST', prompt: 'Ask the candidate to explain the difference between HTTP GET and POST requests. Push them to mention when to use each and any security implications.' },
  10: { topic: 'Process vs Thread', prompt: 'Ask the candidate to compare processes and threads: What are the key differences? When would you use one over the other? Ask for a clear, straightforward answer.' },
  11: { topic: 'Data Structures', prompt: 'Ask the candidate to explain one fundamental data structure they are comfortable with (e.g., arrays, linked lists, stacks, queues, trees) and when they would use it in practice.' },
};

export function getStaticInterviewQuestions(stage = '') {
  return STATIC_INTERVIEW_QUESTIONS[String(stage || '').trim()] || [];
}

export function getStaticInterviewQuestion(stage = '', questionNumber = 1) {
  const questions = getStaticInterviewQuestions(stage);
  const index = Number(questionNumber) - 1;
  if (!Number.isFinite(index) || index < 0 || index >= questions.length) return '';
  return questions[index];
}

export function getStaticInterviewClosing(stage = '') {
  return (
    STATIC_INTERVIEW_CLOSINGS[String(stage || '').trim()] ||
    'Thank you for your time today. We will review everything and follow up soon.'
  );
}

export function getFresherTechnicalQuestion(qNum) {
  if (qNum === 1) return FRESHER_TECHNICAL_FIXED.Q1;
  if (qNum === 12) return FRESHER_TECHNICAL_FIXED.Q12;
  return null;
}

export function getFresherTechnicalAIPrompt(qNum) {
  return FRESHER_TECHNICAL_TOPICS[qNum];
}

export function getFresherHRQuestion(qNum) {
  if (qNum === 1) return FRESHER_HR_FIXED.Q1;
  if (qNum === 12) return FRESHER_HR_FIXED.Q12;
  return null;
}

export function getFresherHRAIPrompt(qNum) {
  return FRESHER_HR_TOPICS[qNum];
}

export function getFresherHRClosing(hasQuestions) {
  return hasQuestions ? FRESHER_HR_CLOSINGS.YES : FRESHER_HR_CLOSINGS.NO;
}
