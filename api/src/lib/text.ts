/** Mala slova bez dijakritika, samo slova, brojevi i "/": isto za uvoz adresa i za upit. */
export const foldText = (s: string) =>
  s
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .trim();
