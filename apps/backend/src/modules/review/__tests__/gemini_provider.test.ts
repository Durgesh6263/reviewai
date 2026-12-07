import { GeminiProvider } from '../ai/gemini';
import { AIProviderFactory } from '../ai/factory';

describe('GeminiProvider resilience & request formatting', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('sends trimmed x-goog-api-key header without URL key param and strips models/ prefix', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Great service!' }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      }),
    } as unknown as Response);
    global.fetch = fetchMock;

    const provider = new GeminiProvider({
      apiKey: '  test-gemini-placeholder-key  ',
      model: 'models/gemini-3.5-flash-lite',
    });

    const result = await provider.generateReview({
      businessName: 'Cafe Aroma',
      businessCategory: 'restaurant',
      rating: 5,
      language: 'en',
    });

    expect(result.text).toBe('Great service!');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(url).not.toContain('key=');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-gemini-placeholder-key');
  });

  it('retries transient HTTP 503 with bounded backoff and succeeds on third attempt', async () => {
    const unavailableResponse = {
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      headers: new Headers({ 'Retry-After': '0' }),
      json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'Model overloaded' } }),
    } as unknown as Response;

    const okResponse = {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Recovered review draft.' }] } }],
      }),
    } as unknown as Response;

    const fetchMock = jest.fn()
      .mockResolvedValueOnce(unavailableResponse)
      .mockResolvedValueOnce(unavailableResponse)
      .mockResolvedValueOnce(okResponse);
    global.fetch = fetchMock;

    const provider = new GeminiProvider({ apiKey: 'test-gemini-placeholder-key', model: 'gemini-3.5-flash-lite' });
    const result = await provider.generateReview({
      businessName: 'Cafe Aroma',
      businessCategory: 'restaurant',
      rating: 5,
      language: 'en',
    });

    expect(result.text).toBe('Recovered review draft.');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('fails fast on HTTP 404 without retrying and redacts API key from errors', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Headers(),
      json: async () => ({
        error: {
          code: 404,
          status: 'NOT_FOUND',
          message: 'Model unavailable for test-gemini-placeholder-key',
        },
      }),
    } as unknown as Response);
    global.fetch = fetchMock;

    const provider = new GeminiProvider({ apiKey: 'test-gemini-placeholder-key', model: 'gemini-2.5-flash-lite' });

    await expect(
      provider.generateReview({
        businessName: 'Cafe Aroma',
        businessCategory: 'restaurant',
        rating: 5,
        language: 'en',
      })
    ).rejects.toThrow('Gemini API error: 404 NOT_FOUND - Model unavailable for [REDACTED]');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('selects preferred default provider in AIProviderFactory when configured', () => {
    const factory = new AIProviderFactory(
      {
        openai: { apiKey: 'test-openai-placeholder' },
        gemini: { apiKey: 'test-gemini-placeholder', model: 'gemini-3.5-flash-lite' },
      },
      'gemini'
    );

    expect(factory.getDefaultProvider()).toBe('gemini');
    expect(factory.hasProvider('gemini')).toBe(true);
  });
});
