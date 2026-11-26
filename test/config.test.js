import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import { DEFAULT_MODELS } from '../src/services/assistant.js';

describe('loadConfig', () => {
  it('uses safe defaults', () => {
    const config = loadConfig({});
    assert.equal(config.port, 8080);
    assert.equal(config.geminiApiKey, '');
    assert.deepEqual(config.geminiModels, [...DEFAULT_MODELS]);
  });

  it('parses a comma-separated model list and trims the key', () => {
    const config = loadConfig({ PORT: '3000', GEMINI_API_KEY: ' abc ', GEMINI_MODEL: ' m1, ,m2 ' });
    assert.equal(config.port, 3000);
    assert.equal(config.geminiApiKey, 'abc');
    assert.deepEqual(config.geminiModels, ['m1', 'm2']);
  });

  it('ignores an invalid port', () => {
    assert.equal(loadConfig({ PORT: 'abc' }).port, 8080);
  });
});
