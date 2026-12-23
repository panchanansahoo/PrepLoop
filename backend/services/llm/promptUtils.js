// Technical keywords and computing concepts protected from accidental name redaction
export const TECHNICAL_WHITELIST = new Set([
  'redis', 'raft', 'paxos', 'kafka', 'zookeeper', 'kraft', 'docker', 'kubernetes', 'k8s',
  'postgres', 'postgresql', 'mysql', 'sqlite', 'mongodb', 'cassandra', 'dynamodb', 'couchdb',
  'react', 'angular', 'vue', 'svelte', 'next', 'nuxt', 'vite', 'webpack', 'babel',
  'node', 'nodejs', 'deno', 'bun', 'express', 'fastify', 'nestjs', 'spring', 'springboot',
  'django', 'flask', 'fastapi', 'rails', 'laravel', 'gin', 'echo', 'actix',
  'python', 'java', 'golang', 'rust', 'c++', 'c#', 'ruby', 'php', 'typescript', 'javascript',
  'aws', 'gcp', 'azure', 'lambda', 'ec2', 's3', 'ecs', 'eks', 'cloudrun', 'bigquery',
  'graphql', 'grpc', 'rest', 'soap', 'websocket', 'webrtc', 'tcp', 'udp', 'http', 'https',
  'oauth', 'jwt', 'saml', 'oidc', 'cors', 'csrf', 'tls', 'ssl',
  'b-tree', 'btree', 'lsm', 'acid', 'base', 'cap', 'mvcc', 'bloom', 'star',
  'linux', 'unix', 'ubuntu', 'debian', 'centos', 'alpine', 'windows', 'macos',
  'git', 'github', 'gitlab', 'bitbucket', 'ci/cd', 'jenkins', 'argo', 'terraform', 'ansible',
]);

/**
 * PII Sanitizer for Public Free-Tier LLMs (Google AI Studio, OpenRouter free):
 * Strips candidate emails, phone numbers, and full names before sending to external free endpoints.
 * Whitelists technical computing terms so architecture words (e.g. Redis, Raft) are never mangled.
 */
export function sanitizePromptForFreeTier(text = '') {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[candidate_email_redacted]')
    .replace(/(?:\+?\d{1,4}[-.\s]?)?(?:\(?\d{2,5}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,6}\b/g, '[phone_redacted]')
    .replace(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/gi, '[linkedin_url_redacted]')
    .replace(/\b(?:candidate name|applicant name|applicant)\s*[:=-]\s*([A-Za-z\s]+)/gi, 'Candidate Name: [candidate_name_redacted]')
    .replace(/\b(?:my name is|call me)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/gi, (match, name) => {
      const words = name.toLowerCase().split(/\s+/);
      const isTech = words.some((w) => TECHNICAL_WHITELIST.has(w));
      if (isTech) return match;
      return 'my name is [candidate_name_redacted]';
    })
    .replace(/\bCandidate\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/gi, (match, name) => {
      const words = name.toLowerCase().split(/\s+/);
      const isTech = words.some((w) => TECHNICAL_WHITELIST.has(w));
      if (isTech) return match;
      return 'Candidate';
    })
    .trim();
}

/**
 * Token-Saving History Compressor:
 * Sends only the last 2 turns (4 messages: user + assistant) plus a 1-sentence running summary.
 */
export function buildTokenSavingHistory(history = [], runningSummary = '') {
  if (!Array.isArray(history) || history.length === 0) {
    return runningSummary ? `Context Summary: ${runningSummary}` : '';
  }

  const recent = history.slice(-4);
  const formattedRecent = recent
    .map((msg) => `${msg.role === 'candidate' || msg.role === 'user' ? 'Candidate' : 'Interviewer'}: ${String(msg.content || '').substring(0, 300)}`)
    .join('\n');

  if (runningSummary && history.length > 4) {
    return `Context Summary: ${runningSummary}\n\nRecent Turns:\n${formattedRecent}`;
  }

  return formattedRecent;
}
