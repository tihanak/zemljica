/** Prikaz prijevoda s <b>…</b> bez innerHTML-a (imena korisnika ostaju obični tekst). */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/<b>(.*?)<\/b>/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</>;
}
