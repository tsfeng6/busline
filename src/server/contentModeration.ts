const DEFAULT_BANNED_WORDS = [
  '傻逼', '煞笔', '沙比', '操你妈', '草泥马', '你妈死了', '狗娘养', '贱货', '婊子',
  'fuck', 'shit', 'bitch',
  '代开发票', '办证', '加微信', '加qq', '博彩', '赌博', '色情', '约炮', '毒品', '枪支', '炸药',
];

const normalize = (value: string) => value
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[\s\-_.*·、，,。；;：:!！?？"'“”‘’()（）\[\]【】]/g, '');

export function createContentModerator(env: NodeJS.ProcessEnv) {
  const configured = String(env.CONTENT_BANNED_WORDS ?? '')
    .split(/[,\n，]/)
    .map(word => word.trim())
    .filter(Boolean);
  const words = [...new Set([...DEFAULT_BANNED_WORDS, ...configured])]
    .map(normalize)
    .filter(Boolean);
  return (value: string | null | undefined) => {
    const text = normalize(String(value ?? ''));
    return words.find(word => text.includes(word));
  };
}

export { DEFAULT_BANNED_WORDS };
