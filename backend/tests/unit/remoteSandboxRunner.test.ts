import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeCode, executeViaRemoteSandbox } from '../../utils/executeCode.ts';

describe('Remote Docker/gVisor sandbox runner integration', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('sends Bearer token and executes code via SANDBOX_RUNNER_URL', async () => {
    process.env.SANDBOX_RUNNER_URL = 'https://sandbox.example.internal/';
    process.env.SANDBOX_RUNNER_TOKEN = 'secret-runner-token';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          output: 'hello world',
          executionTime: 42,
          compileTime: 0,
          runTime: 42,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await executeCode('print("hello world")', 'python');
    expect(result.success).toBe(true);
    expect(result.output).toBe('hello world');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://sandbox.example.internal/execute');
    expect(init?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer secret-runner-token',
    });
  });

  it('fails closed in production for non-JS languages when SANDBOX_RUNNER_URL is unset', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SANDBOX_RUNNER_URL;
    delete process.env.ALLOW_UNSAFE_LOCAL_EXECUTION;

    const result = await executeCode('print("hi")', 'python');
    expect(result.success).toBe(false);
    expect(result.error).toContain('SANDBOX_RUNNER_URL');
  });

  it('handles HTTP errors from remote runner gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Sandbox runner is busy.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await executeViaRemoteSandbox('https://sandbox.example.internal', {
      code: 'print(1)',
      language: 'python',
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe('Sandbox runner is busy.');
  });
});
