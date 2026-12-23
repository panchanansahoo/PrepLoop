import { describe, it, expect } from 'vitest';
import {
  extractResponseSignals,
  buildScoreCue,
  detectClarificationRequest,
  buildProgressiveHint,
  generateTurnSummary,
  extractPrimaryTopic,
  analyzeInterviewResponse,
  generateTrendNarrative,
  generateDynamicFollowUps,
  generateDynamicRecommendations,
  generatePerformanceAnalysis,
} from '../../services/ai/interviewEvaluation.js';

describe('interviewEvaluation pure helpers', () => {
  it('extractResponseSignals detects technical cues and adjusts stuck threshold by interview type', () => {
    const richDsa = extractResponseSignals(
      'First I would use a hash map because the time complexity is O(n). For example, on an empty input or duplicate edge case, the memory trade-off is worth it.',
      'dsa'
    );
    expect(richDsa).toMatchObject({
      hasComplexity: true,
      hasEdgeCases: true,
      hasTradeoffs: true,
      hasStructure: true,
      hasExample: true,
      candidateStuck: false,
    });

    // 10 words is stuck for DSA (<14) but not stuck for HR (>=8)
    const tenWords = 'I really enjoy collaborating with engineers to ship reliable software.';
    expect(extractResponseSignals(tenWords, 'dsa').candidateStuck).toBe(true);
    expect(extractResponseSignals(tenWords, 'hr').candidateStuck).toBe(false);
    expect(extractResponseSignals('I am blanking out', 'hr').candidateStuck).toBe(true);
  });

  it('buildScoreCue returns tier- and type-appropriate coaching badges', () => {
    expect(buildScoreCue(null, 'dsa')).toBeNull();
    expect(buildScoreCue({ overall: 8.5 }, 'dsa')).toMatchObject({ level: 'strong', color: 'green' });
    expect(buildScoreCue({ overall: 6.5 }, 'dsa').text).toMatch(/complexity/i);
    expect(buildScoreCue({ overall: 6.5 }, 'system_design').text).toMatch(/trade-offs/i);
    expect(buildScoreCue({ overall: 6.5 }, 'behavioral').text).toMatch(/quantify/i);
    expect(buildScoreCue({ overall: 6.5 }, 'hr').text).toMatch(/example/i);
    expect(buildScoreCue({ overall: 4.5 }, 'dsa')).toMatchObject({ level: 'fair', color: 'orange' });
    expect(buildScoreCue({ overall: 2.5 }, 'dsa')).toMatchObject({ level: 'weak', color: 'red' });
  });

  it('detectClarificationRequest distinguishes clarify, repeat, and normal long answers', () => {
    expect(detectClarificationRequest('Can you clarify what you mean?')).toEqual({
      isClarification: true,
      type: 'clarify',
    });
    expect(detectClarificationRequest('Sorry?')).toEqual({
      isClarification: true,
      type: 'repeat',
    });
    expect(
      detectClarificationRequest(
        'Can you repeat nothing because I am giving a very detailed technical answer covering latency, caching, sharding, and consistency across regions.'
      )
    ).toEqual({ isClarification: false });
  });

  it('buildProgressiveHint clamps tiers to 1..3 and supports all interview types', () => {
    expect(buildProgressiveHint('dsa', 0).hintTier).toBe(1);
    expect(buildProgressiveHint('dsa', 2).isHint).toBe(true);
    expect(buildProgressiveHint('system_design', 9).hintTier).toBe(3);
    expect(buildProgressiveHint('behavioral', 2).hintMessage).toMatch(/STAR/i);
    expect(buildProgressiveHint('hr', 1).hintMessage).toMatch(/No pressure/i);
    expect(buildProgressiveHint('unknown', 1).hintTier).toBe(1);
  });

  it('generateTurnSummary and extractPrimaryTopic summarize responses and detect probing topics', () => {
    expect(generateTurnSummary('Too short', 'dsa')).toBe('Candidate gave a very brief response.');
    expect(
      generateTurnSummary(
        'We were facing an outage so I led the rollback and reduced latency by half.',
        'behavioral'
      )
    ).toMatch(/described a situation.*explained personal actions.*shared measurable outcome/);
    expect(
      generateTurnSummary(
        'I designed a microservice with a cache layer for scale.',
        'system_design',
        { hasTradeoffs: true }
      )
    ).toMatch(/discussed trade-offs.*addressed scalability.*proposed architecture components/);
    expect(
      generateTurnSummary(
        'I solved the problem carefully using a clean approach.',
        'dsa',
        { hasComplexity: true, hasEdgeCases: true, hasTradeoffs: true }
      )
    ).toMatch(/analyzed complexity.*covered edge cases.*compared approaches/);

    expect(extractPrimaryTopic('hi', 'dsa')).toBeNull();
    expect(extractPrimaryTopic('What is the time complexity of this algorithm?', 'dsa')).toBe('complexity analysis');
    expect(extractPrimaryTopic('How would you handle a production incident?', 'behavioral')).toBe('failure handling');
    expect(extractPrimaryTopic('Tell me about a time you collaborated with a team.', 'hr')).toBe('teamwork/conflict');
  });

  it('analyzeInterviewResponse scores DSA, system design, behavioral, and HR responses', () => {
    const dsa = analyzeInterviewResponse(
      'First I check empty edge cases, then use a hash map with O(n) time complexity. The trade-off is extra space.',
      'Two Sum',
      'dsa',
      { turns: 2 }
    );
    expect(dsa.score).toBeGreaterThan(60);
    expect(dsa.contextTurn).toBe(2);
    expect(dsa.strengths).toContain('Included complexity reasoning');

    const sys = analyzeInterviewResponse(
      'We can start with a monolith and split into microservices behind an API gateway.',
      'Design Feed',
      'system_design'
    );
    expect(sys.nextFocus).toContain('scalability discussion');
    expect(sys.nextFocus).toContain('trade-off discussion');

    const beh = analyzeInterviewResponse('I worked on a feature with my team.', 'Conflict', 'behavioral');
    expect(beh.nextFocus).toContain('STAR structure');
    expect(beh.nextFocus).toContain('quantified impact');

    const hr = analyzeInterviewResponse('I like building things.', 'Why us', 'hr');
    expect(hr.nextFocus).toContain('career motivation');
  });

  it('generateTrendNarrative covers improving, declining, volatile, stable, and fallback cases', () => {
    expect(generateTrendNarrative({ trend: 'improving', volatility: 'low' }, 72)).toMatch(/improved steadily/i);
    expect(generateTrendNarrative({ trend: 'declining', volatility: 'low' }, 60)).toMatch(/weakened/i);
    expect(generateTrendNarrative({ trend: 'stable', volatility: 'high' }, 65)).toMatch(/inconsistent/i);
    expect(generateTrendNarrative({ trend: 'stable', volatility: 'low', mean: 80 }, 80)).toMatch(/ready for harder/i);
    expect(generateTrendNarrative({ trend: 'stable', volatility: 'low', mean: 55 }, 55, ['Edge cases'])).toMatch(/edge cases/i);
    expect(generateTrendNarrative(null, 50)).toMatch(/more data/i);
  });

  it('generateDynamicFollowUps and generateDynamicRecommendations cap results and handle strong runs', () => {
    const dsaUps = generateDynamicFollowUps('dsa', ['complexity', 'edge cases', 'trade-offs']);
    expect(dsaUps).toHaveLength(3);
    expect(generateDynamicFollowUps('behavioral', ['quantified impact', 'situation'], ['STAR']).length).toBeGreaterThanOrEqual(2);
    expect(generateDynamicFollowUps('system_design', ['scalability', 'CAP trade-off', 'architecture'])).toHaveLength(3);
    expect(generateDynamicFollowUps('hr', ['motivation', 'self-awareness'])).toHaveLength(2);
    expect(generateDynamicFollowUps('dsa', [])).toHaveLength(1);

    expect(generateDynamicRecommendations('dsa', ['complexity', 'edge cases'])).toMatch(/complexity and edge cases/i);
    expect(generateDynamicRecommendations('behavioral', [])).toMatch(/cross-functional conflict/i);
    expect(generateDynamicRecommendations('hr', [])).toMatch(/why this company/i);
    expect(generateDynamicRecommendations('system_design', [])).toMatch(/capacity estimation/i);
  });

  it('generatePerformanceAnalysis builds full feedback across all four interview tracks', () => {
    const dsaReport = generatePerformanceAnalysis({
      interview_type: 'dsa',
      transcript: [
        { role: 'interviewer', text: 'Solve Two Sum.' },
        { role: 'candidate', text: 'I use a hash map with O(n) time complexity, handle empty edge cases, and compare the brute-force trade-off.' },
      ],
    });
    expect(dsaReport.metrics.efficiency).toBeGreaterThan(60);
    expect(dsaReport.followUpProblems.length).toBeGreaterThan(0);

    const behReport = generatePerformanceAnalysis({
      interview_type: 'behavioral',
      transcript: [
        { role: 'candidate', text: 'In that situation I led the migration and reduced latency by 40%.' },
      ],
    });
    expect(behReport.strengths.join(' ')).toMatch(/STAR|numbers|ownership/i);

    const hrReport = generatePerformanceAnalysis({
      interview_type: 'hr',
      transcript: [{ role: 'candidate', text: 'I am excited to collaborate with a team and learn from feedback.' }],
    });
    expect(hrReport.strengths.length).toBeGreaterThanOrEqual(2);

    const sysReport = generatePerformanceAnalysis({
      interview_type: 'system_design',
      transcript: [{ role: 'candidate', text: 'Use a load balancer, shard the database, and weigh CAP theorem trade-offs.' }],
    });
    expect(sysReport.strengths).toHaveLength(3);
  });
});
