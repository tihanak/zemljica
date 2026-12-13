/**
 * Pretplata za oglas. Za MVP je uključen samo "stub" pružatelj (testni način,
 * ništa se ne naplaćuje). Stripe Billing + fiskalizacija dolaze prije pilota:
 * dovoljno je dodati novu implementaciju BillingProvider i odabrati je u .env.
 */
import { config } from '../config.js';

export interface CheckoutResult {
  provider: string;
  providerRef: string;
  /** Kraj plaćenog razdoblja */
  periodEnd: Date;
  /** Za prave pružatelje: URL na koji treba preusmjeriti korisnika (Stripe Checkout) */
  redirectUrl?: string;
}

export interface BillingProvider {
  name: string;
  startSubscription(listingId: string, amountEur: number): Promise<CheckoutResult>;
}

const stub: BillingProvider = {
  name: 'stub',
  async startSubscription(listingId) {
    const end = new Date();
    end.setMonth(end.getMonth() + 1);
    return { provider: 'stub', providerRef: `stub_${listingId.slice(0, 8)}_${Date.now()}`, periodEnd: end };
  },
};

export function billing(): BillingProvider {
  if (config.billingProvider === 'stub') return stub;
  throw new Error(`Pružatelj plaćanja "${config.billingProvider}" još nije implementiran`);
}
