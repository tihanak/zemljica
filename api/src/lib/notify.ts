/**
 * Obavijesti (e-mail vlasniku kad stigne upit, kupcu kad stigne odgovor).
 * MVP samo zapisuje u log; pravi slanje (npr. Postmark/SES) dolazi kasnije.
 */
export function notify(userId: string, subject: string) {
  console.log(`[obavijest] korisnik ${userId}: ${subject}`);
}
