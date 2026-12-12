const DEFAULT_BANNED_WORDS = [
  '傻逼', '煞笔', '沙比', '操你妈', '草泥马', '你妈死了', '狗娘养', '贱货', '婊子',
  'fuck', 'shit', 'bitch',
  '代开发票', '办证', '加微信', '加qq', '博彩', '赌博', '色情', '约炮', '毒品', '枪支', '炸药',
];

const DEFAULT_POLITICAL_WORDS = [
  '颠覆国家政权', '煽动颠覆', '分裂国家', '煽动分裂', '推翻政府', '暴力革命',
  '恐怖主义', '恐怖袭击', '极端主义', '邪教', '反政府', '反华', '辱华',
];

const DEFAULT_MILITARY_WORDS = [
  '泄露军事秘密', '军事机密', '军事基地坐标', '部队番号', '武器交易',
  '非法枪支', '弹药交易', '炸药配方', '军营坐标', '军港坐标',
];

const normalize = (value: string) => value
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[\s\-_.*·、，,。；;：:!！?？"'“”‘’()（）\[\]【】]/g, '');

function configuredWords(env: NodeJS.ProcessEnv, key: string) {
  return String(env[key] ?? '')
    .split(/[,\n，]/)
    .map(word => word.trim())
    .filter(Boolean);
}

function normalizedList(defaults: string[], configured: string[]) {
  return [...new Set([...defaults, ...configured])].map(normalize).filter(Boolean);
}

export function createContentModerator(env: NodeJS.ProcessEnv) {
  const general = normalizedList(DEFAULT_BANNED_WORDS, configuredWords(env, 'CONTENT_BANNED_WORDS'));
  const comments = [
    ...general,
    ...normalizedList(DEFAULT_POLITICAL_WORDS, configuredWords(env, 'CONTENT_POLITICAL_WORDS')),
    ...normalizedList(DEFAULT_MILITARY_WORDS, configuredWords(env, 'CONTENT_MILITARY_WORDS')),
  ];
  return (value: string | null | undefined, scope: 'general' | 'comments' = 'general') => {
    const text = normalize(String(value ?? ''));
    return (scope === 'comments' ? comments : general).find(word => text.includes(word));
  };
}

export { DEFAULT_BANNED_WORDS, DEFAULT_POLITICAL_WORDS, DEFAULT_MILITARY_WORDS };
