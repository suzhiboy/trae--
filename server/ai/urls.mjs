// 请求地址拼接的唯一实现：协议适配层用它发请求，供应商注册表用它生成公开的路径预览。
// 预览与真实请求因此必然一致，不存在两套规则。

function trimBase(baseUrl) {
  return String(baseUrl || '').replace(/\/+$/, '');
}

/** Base URL 保留管理员配置的路径前缀，只追加 /chat/completions。 */
export function buildOpenAiChatUrl(baseUrl) {
  const base = trimBase(baseUrl);
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
}

/** Base URL 已带 /v1 时不重复追加；自定义前缀原样保留。 */
export function buildAnthropicUrl(baseUrl, suffix) {
  const base = trimBase(baseUrl);
  if (base.endsWith(`/${suffix}`)) return base;
  return base.endsWith('/v1') ? `${base}/${suffix}` : `${base}/v1/${suffix}`;
}

export function buildOpenAiModelsUrl(baseUrl) {
  return `${trimBase(baseUrl)}/models`;
}

export function buildAnthropicModelsUrl(baseUrl) {
  return buildAnthropicUrl(baseUrl, 'models');
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/** 文本与图片请求共用的最终调用路径（不含域名，避免公开完整 Base URL）。 */
export function chatPathFor(provider) {
  const url = provider.protocol === 'anthropic'
    ? buildAnthropicUrl(provider.baseUrl, 'messages')
    : buildOpenAiChatUrl(provider.baseUrl);
  return pathOf(url);
}

/** 「读取模型列表」使用的路径。 */
export function modelsPathFor(provider) {
  const url = provider.protocol === 'anthropic'
    ? buildAnthropicModelsUrl(provider.baseUrl)
    : buildOpenAiModelsUrl(provider.baseUrl);
  return pathOf(url);
}
