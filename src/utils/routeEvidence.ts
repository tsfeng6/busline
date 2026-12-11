export const parseDataSourceImages = (val: string | null | undefined): string[] => {
  if (!val) return [];
  const trimmed = val.trim();
  if (trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return [val];
    }
  }
  return [val];
};
