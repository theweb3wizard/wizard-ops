import { describe, expect, it } from 'vitest';
import { loadConfig } from '../packages/config/src/config.js';

describe('config fail-closed', () => {
  it('defaults to mock mode without live credentials', () => {
    const cfg = loadConfig({ MOCK_AI: 'true', APP_ENV: 'development' });
    expect(cfg.MOCK_AI).toBe(true);
  });

  it('rejects live mode without OPENAI_API_KEY/DATABASE_URL', () => {
    expect(() => loadConfig({ MOCK_AI: 'false', APP_ENV: 'development' })).toThrow();
  });

  it('accepts live mode when required keys are present', () => {
    const cfg = loadConfig({
      MOCK_AI: 'false',
      APP_ENV: 'development',
      OPENAI_API_KEY: 'test-key',
      DATABASE_URL: 'postgres://localhost:5432/db',
    });
    expect(cfg.MOCK_AI).toBe(false);
  });

  it('requires webhook secret + DB in staging/production', () => {
    expect(() => loadConfig({ APP_ENV: 'staging', MOCK_AI: 'true' })).toThrow();
    expect(() => loadConfig({ APP_ENV: 'production', MOCK_AI: 'true' })).toThrow();
  });

  it('rejects out-of-range caps', () => {
    expect(() => loadConfig({ MAX_MODEL_CALLS_PER_TASK: '99' })).toThrow();
    expect(() => loadConfig({ MAX_OUTPUT_TOKENS: '99999' })).toThrow();
  });

  it('router mode needs a provider key instead of an OpenAI key', () => {
    expect(() =>
      loadConfig({
        MOCK_AI: 'false',
        APP_ENV: 'development',
        MODEL_ROUTER: 'multi',
        DATABASE_URL: 'postgres://localhost/db',
      })
    ).toThrow(/provider key/);
    const cfg = loadConfig({
      MOCK_AI: 'false',
      APP_ENV: 'development',
      MODEL_ROUTER: 'multi',
      GROQ_API_KEY: 'g',
      DATABASE_URL: 'postgres://localhost/db',
    });
    expect(cfg.MODEL_ROUTER).toBe('multi');
  });
});
