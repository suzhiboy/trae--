// 「新增中转站」的最小模板：不含任何密钥，字段与 .env.example、README 保持一致。
// 测试会用现有注册表解析这份模板，确认它能读回、且公开信息里没有密钥。

export const RELAY_TEMPLATE = [
  {
    id: 'campus-relay',
    label: '校园中转站',
    protocol: 'openai',
    baseUrl: 'https://relay.example.edu/ai/v1',
    textModels: ['relay-text-model'],
    visionModels: ['relay-vision-model'],
  },
];

export const RELAY_TEMPLATE_JSON = JSON.stringify(RELAY_TEMPLATE);

/** 必填字段与含义；文本/图片模型如何选择也在这里说明。 */
export const RELAY_TEMPLATE_FIELDS = [
  { field: 'id', required: true, note: '公开标识，只能用小写字母、数字、- 或 _；浏览器提交它，服务端据此查配置。' },
  { field: 'label', required: true, note: '页面显示名称。' },
  { field: 'protocol', required: true, note: 'openai（Chat Completions）或 anthropic（原生 Messages）。' },
  { field: 'baseUrl', required: true, note: '必须是 HTTPS；保留 /v1、/api/v3 或自定义前缀。' },
  { field: 'textModels', required: true, note: '文本模型范围；第一个是站点模式默认值。' },
  { field: 'visionModels', required: false, note: '图片模型范围；留空时站点模式回退到文本模型。' },
  { field: 'apiKey', required: false, note: '站点默认 Key，只写在服务端环境变量里；留空表示只能由用户自带 Key。' },
];

/** 模板对应的最终文本请求路径（由 urls.mjs 的同一套规则生成）。 */
export function relayTemplateChatPath() {
  const base = RELAY_TEMPLATE[0].baseUrl.replace(/\/+$/, '');
  return `${new URL(base).pathname}/chat/completions`;
}
