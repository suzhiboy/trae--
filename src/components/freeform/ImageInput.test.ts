import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activeAiRequest,
  editAiKey,
  enableAiKey,
  getAiSettings,
  recordAiVisionCheck,
  resetAiSettings,
  selectAiMode,
  selectAiProvider,
  syncAiProviders,
} from '../../services/aiCredential';
import type { AiProviderInfo } from '../../types';
import { applyImageFailure } from './ImageInput';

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

beforeEach(() => {
  resetAiSettings();
  syncAiProviders([provider], 'deepseek');
  selectAiMode('custom');
  selectAiProvider(provider);
  editAiKey('sk-test');
  enableAiKey();
});

describe('图片错误只更新对应的能力记录', () => {
  it('本地文件损坏不覆盖已经通过的 OCR 验证', () => {
    const credential = activeAiRequest()!;
    recordAiVisionCheck(credential, { ok: true, model: 'deepseek-vision' });
    expect(getAiSettings().visionCheck.status).toBe('passed');

    const localError = vi.fn();
    const upstreamError = vi.fn();
    const exitRecognizing = vi.fn();
    applyImageFailure(
      { ok: false, code: 'invalid-image', message: '图片读取失败，请换一张图片。', local: true },
      credential,
      'deepseek-vision',
      localError,
      upstreamError,
      exitRecognizing,
    );

    expect(localError).toHaveBeenCalledWith('图片读取失败，请换一张图片。');
    expect(exitRecognizing).toHaveBeenCalledTimes(1);
    expect(upstreamError).not.toHaveBeenCalled();
    expect(getAiSettings().visionCheck.status).toBe('passed');
  });

  it('真正发往模型后失败才把 OCR 标记为未通过', () => {
    const credential = activeAiRequest()!;
    recordAiVisionCheck(credential, { ok: true, model: 'deepseek-vision' });

    const localError = vi.fn();
    const upstreamError = vi.fn();
    const exitRecognizing = vi.fn();
    applyImageFailure(
      { ok: false, code: 'vision-model-required', message: '当前模型不支持图片输入。' },
      credential,
      'deepseek-vision',
      localError,
      upstreamError,
      exitRecognizing,
    );

    expect(localError).not.toHaveBeenCalled();
    expect(exitRecognizing).not.toHaveBeenCalled();
    expect(upstreamError).toHaveBeenCalledWith(expect.objectContaining({ code: 'vision-model-required' }));
    expect(getAiSettings().visionCheck).toMatchObject({
      status: 'failed',
      message: '当前模型不支持图片输入。',
    });
  });
});
