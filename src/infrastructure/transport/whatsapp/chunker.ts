export function splitIntoWhatsappChunks(text: string, max: number): string[] {
  if (!text) return [];

  const chunks: string[] = [];
  let i = 0;

  while (i < text.length) {
    const endLimit = Math.min(i + max, text.length);
    if (endLimit === text.length) {
      chunks.push(text.slice(i));
      break;
    }

    const window = text.slice(i, endLimit);
    const cut =
      window.lastIndexOf('\n\n') ||
      window.lastIndexOf('\n') ||
      window.lastIndexOf(' ');

    if (cut > 0) {
      const part = window.slice(0, cut).replace(/[\s\u00A0]+$/g, '');
      if (part.length === 0) {
        chunks.push(window);
        i = endLimit;
      } else {
        chunks.push(part);
        i += cut;
        while (i < text.length && /[\s\u00A0]/.test(text[i])) i++;
      }
    } else {
      chunks.push(text.slice(i, endLimit));
      i = endLimit;
    }
  }

  return chunks;
}
