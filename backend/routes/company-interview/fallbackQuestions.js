/**
 * Fallback Interview Question Banks & Pickers
 *
 * Extracted from interaction.js to keep route handlers concise and readable.
 */

export const FALLBACK_REACTIONS = [
  'Makes sense, I like how you broke that down.',
  "That's interesting. I see where you're going with that.",
  "Got it, that's a very practical way to look at it.",
  "Right, that aligns with how we'd think about it here.",
  'Nice, I appreciate the detail you went into there.',
  "Good insight. Let's explore a slightly different angle on that.",
  "Ah, I see. That's a clever way to handle it.",
];

export const STAGE_FALLBACK_QUESTIONS = {
  Technical: [
    'So tell me — when you think about abstract classes versus interfaces, how do you usually decide which one to use?',
    "I'm curious how garbage collection works in the language you use most. Can you walk me through it?",
    'Concurrency and parallelism often get mixed up. How would you explain the difference using a real-world example?',
    'If you had to explain how a hash map works internally, including handling collisions, how would you describe it?',
    "Have you come across the SOLID principles? If so, could you pick one and give me a quick example of how you'd apply it?",
    'Imagine a scenario where your app is running really slow in production, but CPU usage looks completely normal. How would you start debugging that?',
    "I'd love to hear your thoughts on the CAP theorem. How does it actually influence the way you pick a database?",
    'Can you walk me through the event loop in Node.js? I\'m curious how you think about its async behavior.',
  ],
  'DSA / Coding': [
    "Alright, let's talk about linked lists. If you needed to detect a cycle in one, how would you approach it?",
    'If you had an unsorted array and needed to find the kth largest element, what data structure would you lean towards?',
    'How would you go about serializing and deserializing a binary tree? What traversal makes the most sense to you?',
    "Suppose you have a string of parentheses. How would you check if they're balanced, especially if there are multiple types?",
    'If you had to merge two sorted arrays entirely in-place, without extra space, how would you do that?',
    "I'm curious how you'd implement an LRU cache from scratch. What data structures would you bring together for that?",
    'How would you tackle finding the longest increasing subsequence in an array? Just walk me through your initial thoughts.',
    'Given a matrix of 0s and 1s, what would be your strategy to count the number of islands?',
  ],
  'System Design': [
    'So, if you had to design a real-time chat app like WhatsApp from scratch, what would your architecture look like, especially for message delivery guarantees?',
    "Walk me through how you'd design a news feed system similar to Instagram. I'm particularly interested in how you'd handle the ranking.",
    'If we needed an API rate limiter, how would you design that? What specific algorithms come to mind?',
    'Imagine designing a notification system that scales to millions of users. How would you ensure messages actually get delivered?',
    "How would you approach designing a key-value store similar to Redis? I'm curious about your thoughts on replication.",
    'If you were tasked with building a search autocomplete system, what would your strategy be to keep the latency as low as possible?',
    "Let's say we're building a video streaming platform. How would you handle CDN and adaptive bitrate streaming?",
    'Walk me through designing a system for a parking lot. How would you set up the initial object model before we talk about scaling?',
  ],
  Behavioral: [
    'Tell me about a time you worked on a challenging group project. How did you navigate any disagreements within the team?',
    "I'd love to hear about a hackathon or competition you joined. What was your specific role and what did you build?",
    'Can you share a time when you had to pick up a completely new skill or technology under a really tight deadline?',
    "We've all had projects that didn't go quite as planned. Can you tell me about one of yours and what your main takeaway was?",
    'Tell me about a period where you had to juggle multiple deadlines. How did you figure out what to prioritize?',
    "I'm curious — can you share an experience where you helped a classmate or a junior team member understand something tricky?",
    'Tell me about a time you just decided to take the initiative on something, maybe a club, a side hustle, or a new project.',
    "Describe a situation where you honestly weren't sure how to approach a problem. How did you get yourself unblocked?",
  ],
  HR: [
    'So, what actually motivates you to pursue a career in tech? What gets you excited to sit down and build things?',
    "I know it's a bit of a cliché, but where do you honestly see yourself in a few years, and how does this role fit into that?",
    'What really made you choose your specific branch of study? Has it turned out to be what you expected?',
    'What kind of day-to-day work environment do you feel you do your best work in? Are you more of a solo worker or highly collaborative?',
    'Can you tell me about a specific value or principle that really guides the way you approach your work?',
    "Looking back at your college experience so far, what's something you're genuinely really proud of?",
    "If I were to ask your close friends or classmates to describe you in a few words, what do you think they'd say?",
    "So, before we wrap up — what questions do you have for me about what it's actually like working here?",
  ],
  Managerial: [
    'Have you ever had to step up and coordinate a team, maybe for a college event or a major project? How did that go?',
    'Tell me about a time you really had to convince your team to go with your approach. How did you handle the pushback?',
    'When things get really stressful, like during finals or a tight project deadline, how do you keep yourself and everyone else motivated?',
    'If you were suddenly put in charge of organizing a technical workshop, what would your first few steps look like?',
    "How have you handled a situation where someone on your team just wasn't pulling their weight on a project?",
    "When everything feels like a priority and you have multiple deadlines, what's your actual system for managing your time?",
    'Do you enjoy the mentorship side of things? Tell me about a time you actively helped someone learn a new concept.',
    'Tell me about a genuinely tough decision you had to make recently, whether it was about a project, a job, or your studies.',
  ],
  OA: [
    'Alright, so given an array of integers, how would you find the contiguous subarray that gives the maximum sum? Just talk me through your thought process.',
    'If you needed to check if a string is a valid palindrome, ignoring all non-alphanumeric characters, how would you approach it?',
    "Walk me through the algorithm you'd use to find all permutations of a string. How does the time complexity look?",
    'If you have two sorted arrays and need to find the overall median in O(log n) time, how would you tackle that?',
    "I'm curious how you'd implement a stack that can return the minimum element in O(1) time. What's the trick there?",
    'Given a 2D grid, what algorithm would you reach for first to find the shortest path from the top-left to the bottom-right?',
    'How would you design an algorithm to rotate a matrix 90 degrees clockwise directly in-place?',
    'If you have an array of n+1 integers, where each integer is between 1 and n, how would you reliably detect a duplicate?',
  ],
};

export const TECHNICAL_FALLBACK_QUESTIONS_FRESHER = [
  'Can you connect that to a class project, internship, or side project you worked on?',
  'Can you give one concrete example from something you built or studied?',
  'Can you walk me through a specific project or coursework example that shows that in practice?',
  'What was the most challenging technical roadblock you encountered when implementing that, and how did you resolve it?',
  'If you had to test and validate this implementation thoroughly, what edge cases would you prioritize?',
  'How would you explain that concept in simple terms to a non-technical stakeholder or new team member?',
  'What performance or memory considerations would you keep in mind as this code scales up?',
  'Looking back, is there anything in your approach or design you would do differently now?',
  'How does this approach compare to an alternative method you considered or learned about?',
  'Can you walk me through the error handling or failure recovery strategy for this scenario?',
  'What tools, libraries, or debugging strategies did you find most useful during this process?',
  'Do you have any questions for me about the technical challenges our team tackles daily?',
];

export const TECHNICAL_FALLBACK_QUESTIONS_EXPERIENCED = [
  'Can you walk me through your approach step by step, including trade-offs?',
  'What alternative would you consider, and why?',
  'How would you apply that in a real system or team setting?',
  'What happens when concurrent access increases by an order of magnitude in this architecture?',
  'How would you instrument observability, telemetry, and metrics for this component in production?',
  'What failure modes or data consistency issues would you anticipate and mitigate?',
  'Can you break down the space and time complexity trade-offs you chose here?',
  'How would you structure unit and integration tests to prevent regressions in this logic?',
  'What security vulnerabilities or input sanitization concerns must be guarded against here?',
  'If this had to integrate with an asynchronous event-driven pipeline, what changes would you make?',
  'How would you manage schema migrations or backward compatibility for this design over time?',
  'Do you have any technical or architectural questions about our engineering stack?',
];

export const HR_FALLBACK_QUESTIONS = [
  'That makes sense. Can you tell me a bit more about your career goals and what you hope to achieve in the next few years?',
  'Can you tell me about a time you had to adapt quickly when project requirements suddenly changed?',
  'Describe a situation where you worked with a teammate who had a contrasting perspective or work style.',
  'What is an achievement or milestone you are particularly proud of, and what made it significant to you?',
  'How do you manage competing priorities when multiple deadlines land at the exact same time?',
  'Can you share an example of feedback you received in the past and how you put it into practice?',
  'What kind of work environment or team dynamic brings out your best performance?',
  'Do you have any questions for me about our culture, team, or expectations?',
];

export function pickStageFallbackQuestion(stage, questionNumber = 1) {
  const questions = STAGE_FALLBACK_QUESTIONS[stage] || STAGE_FALLBACK_QUESTIONS.Technical;
  const qIdx = Math.abs((questionNumber || 1) - 1) % questions.length;
  return questions[qIdx];
}

export function pickCatchFallbackFollowUp(stage, experienceLevel = 'fresher', questionNumber = 1) {
  const seed = Math.abs((questionNumber || 1) - 1);
  const techList = experienceLevel === 'fresher'
    ? TECHNICAL_FALLBACK_QUESTIONS_FRESHER
    : TECHNICAL_FALLBACK_QUESTIONS_EXPERIENCED;
  const pickTech = techList[seed % techList.length];
  const pickHr = HR_FALLBACK_QUESTIONS[seed % HR_FALLBACK_QUESTIONS.length];

  const byStage = {
    HR: pickHr,
    Behavioral: 'Got it. Can you give me another example where you really had to take the initiative — maybe on a college project or in a club?',
    'DSA / Coding': "I see your approach. How might you optimize that solution further? I'm curious about the time and space complexity there.",
    'System Design': "Good thinking. If we suddenly got 10x the traffic, how would your design handle it? What's the first thing you'd scale?",
    Technical: pickTech,
    OA: "Right. Here's a quick follow-up: what if the input size was 10 million? How would you change your approach?",
    Managerial: "That's a good example. How did you handle it if someone on the team disagreed with the approach you took?",
  };

  return byStage[stage] || pickTech;
}
