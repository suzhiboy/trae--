import { beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  activeAiRequest,
  editAiKey,
  enableAiKey,
  recordAiTextCheck,
  recordAiVisionCheck,
  resetAiSettings,
  selectAiMode,
  selectAiProvider,
  syncAiProviders,
} from '../../services/aiCredential';
import type { AiProviderInfo } from '../../types';
import AiSettings from './AiSettings';

const provider: AiProviderInfo = {
  id: 'deepseek',
  label: 'DeepSeek',
  protocol: 'openai',
  domain: 'api.deepseek.com',
  basePath: '/v1',
  textModels: [],
  visionModels: [],
  suggestedTextModels: ['deepseek-flash'],
  suggestedVisionModels: [],
  textModelHint: '',
  visionModelHint: '',
  siteKey: false,
  customKey: true,
  isDefault: true,
};

function setup() {
  resetAiSettings();
  syncAiProviders([provider], 'deepseek');
  selectAiMode('custom');
  selectAiProvider(provider);
  editAiKey('sk-test');
  enableAiKey();
}

function render(): string {
  return renderToStaticMarkup(createElement(AiSettings, {
    open: true,
    health: null,
    providers: [provider],
    onClose: () => {},
  }));
}

describe('文本与图片验证状态分开显示', () => {
  beforeEach(setup);

  it('先通过图片再通过文本：两项都显示已通过，不再出现“图片尚未验证”', () => {
    recordAiVisionCheck(activeAiRequest()!, { ok: true, model: 'deepseek-vision' });
    let html = render();
    expect(html).toContain('图片识别');
    expect(html).toContain('实际识别过图片');
    expect(html).toContain('尚未验证');
    expect(html).not.toContain('图片识别尚未验证');

    recordAiTextCheck(activeAiRequest()!, { ok: true, model: 'deepseek-flash', latencyMs: 50 });
    html = render();
    expect(html).not.toContain('尚未验证');
    expect((html.match(/已通过/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('先通过文本再通过图片：图片状态来自当前配置的 visionCheck', () => {
    recordAiTextCheck(activeAiRequest()!, { ok: true, model: 'deepseek-flash', latencyMs: 50 });
    let html = render();
    expect(html).toContain('文本调用');
    expect(html).toContain('deepseek-flash');
    expect(html).not.toContain('实际识别过图片');

    recordAiVisionCheck(activeAiRequest()!, { ok: true, model: 'deepseek-vision' });
    html = render();
    expect(html).toContain('实际识别过图片');
    expect(html).not.toContain('图片识别尚未验证');
  });
});
