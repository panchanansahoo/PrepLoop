import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  AgentResultSchema,
  PrepSheetSchema,
  type PrepSheet,
  type ResumeGapAnalysisRequest,
} from '@preploop/contracts/jobs';

function secret() {
  const key = process.env.PREP_AGENT_TOKEN;
  if (!key || key.length < 32) throw new Error('Prep agent is not configured');
  return key;
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function isAgent(header: string) {
  return equal(header, 'Bearer ' + secret());
}

// Service-only tickets name the owner. Browser retry tickets also sign the validated snapshot.
function sign(payload: object) {
  const data = Buffer.from(
    JSON.stringify({ ...payload, expires: Date.now() + 15 * 60_000 })
  ).toString('base64url');
  return (
    data +
    '.' +
    createHmac('sha256', secret())
      .update('prep.v1.' + data)
      .digest('base64url')
  );
}

function verify(ticket: string, kind: string) {
  const [data, mac, extra] = ticket.split('.');
  if (
    !data ||
    !mac ||
    extra !== undefined ||
    !equal(
      mac,
      createHmac('sha256', secret())
        .update('prep.v1.' + data)
        .digest('base64url')
    )
  ) {
    throw new Error('Invalid prep ticket');
  }
  const claims = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  if (claims.kind !== kind || !(claims.expires > Date.now()))
    throw new Error('Expired prep ticket');
  return claims;
}

export function storageOwner(ticket: string, analysisId: string): string {
  const claims = verify(ticket, 'save');
  if (claims.analysisId !== analysisId) throw new Error('Wrong analysis');
  return claims.owner;
}

export function recoverSheet(owner: string, ticket: string): PrepSheet {
  const claims = verify(ticket, 'retry');
  if (claims.owner !== owner) throw new Error('Wrong user');
  return PrepSheetSchema.parse(claims.sheet);
}

async function post(path: string, body: unknown, timeout: number) {
  const url = process.env.PREP_AGENT_URL;
  if (!url) throw new Error('Prep agent URL is missing');
  const response = await fetch(new URL(path, url), {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + secret(), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeout),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Prep agent request failed');
  return response;
}

export async function analyzeResumeJobGap(input: ResumeGapAnalysisRequest, owner: string) {
  const analysisId = randomUUID();
  const response = await post(
    '/v1/analyze',
    {
      analysisId,
      resumeText: input.resumeText,
      jobDescription: input.jobDescription,
      jobTitle: input.jobTitle || '',
      saveTicket: sign({ kind: 'save', owner, analysisId }),
    },
    330_000
  );
  const { sheet, saved } = AgentResultSchema.parse(await response.json());
  if (sheet.analysisId !== analysisId) throw new Error('Unexpected analysis ID');
  return {
    ...sheet,
    saved,
    retryTicket: saved ? undefined : sign({ kind: 'retry', owner, sheet }),
  };
}

export async function downloadPrepPdf(sheet: PrepSheet) {
  const response = await post('/v1/pdf', sheet, 20_000);
  const pdf = Buffer.from(await response.arrayBuffer());
  if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid PDF');
  return pdf;
}
