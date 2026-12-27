import { config } from '../config.js';
import { HttpError, badRequest } from './errors.js';

/** Pružatelj SMS-a. Pravi pružatelj još nije odabran: dodaje se ovdje i bira sa SMS_PROVIDER. */
interface SmsProvider { send(to: string, text: string): Promise<void> }

const providers: Record<string, SmsProvider> = {
  // probni način: ništa se ne šalje, kod se ispisuje u zapis i vraća u odgovoru (vidi routes/phone.ts)
  test: { async send(to, text) { console.log(`[sms, probno] ${to}: ${text}`); } },
};

export async function sendSms(to: string, text: string) {
  const p = Object.hasOwn(providers, config.smsProvider) ? providers[config.smsProvider] : undefined;
  if (!p) throw new HttpError(503, 'Slanje SMS-a još nije uključeno. Pokušaj kasnije.');
  await p.send(to, text);
}

/** "091 234 5678", "00385 91..." ili "+49 ..." u +385912345678. Samo zemlje iz SMS_COUNTRIES (skupe poruke u daleke zemlje su česta prijevara). */
export function normalizePhone(input: string): string {
  let n = input.replace(/[\s()/.-]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  else if (/^0\d/.test(n)) n = '+385' + n.slice(1);
  n = n.replace(/^\+3850/, '+385');
  if (!/^\+\d{9,15}$/.test(n)) throw badRequest('Upiši ispravan broj mobitela, npr. 091 234 5678');
  if (n.startsWith('+385') && !/^\+3859\d{7,8}$/.test(n)) throw badRequest('Upiši broj mobitela, ne fiksni. Na njega stiže SMS s kodom.');
  if (!config.smsCountries.some((c) => n.startsWith('+' + c))) throw badRequest('Na brojeve iz te zemlje zasad ne šaljemo SMS');
  return n;
}
