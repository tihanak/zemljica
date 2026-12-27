import 'dotenv/config';

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://zemljica:zemljica@localhost:5432/zemljica',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-promijeni-me',
  port: Number(process.env.PORT ?? 8787),
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',
  billingProvider: process.env.BILLING_PROVIDER ?? 'stub',
  subscriptionPriceEur: Number(process.env.SUBSCRIPTION_PRICE_EUR ?? 15),
  /** Za početak su oglasi besplatni: pretplata se traži tek kad se ovo uključi (true). */
  subscriptionsEnabled: (process.env.SUBSCRIPTIONS_ENABLED ?? 'false') === 'true',
  /** Minimalni zoom na kojem se iscrtavaju čestice (vektorske pločice). */
  parcelMinZoom: 14,
  /** Fotografija u besplatnom osnovnom oglasu (više njih može biti plaćeni dodatak). */
  /**
   * 9. Sloj građevinskog područja: WMS predložak (GetMap s {bbox-epsg-3857}). Prazno = isključeno
   * dok se ne potvrdi izvor i uvjeti za svaku županiju (vidi dokument o funkcionalnostima).
   */
  buildingZoneWms: process.env.BUILDING_ZONE_WMS ?? '',
  /** Iza koliko je vlastitih posrednika (nginx, Cloudflare) poslužitelj. Bez ovoga svi korisnici imaju istu IP adresu, a time i zajedničko ograničenje SMS-a. */
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  /** Slanje SMS koda: "test" ništa ne šalje, a kod vraća aplikaciji. U produkciji bez postavke slanje je isključeno. */
  smsProvider: process.env.SMS_PROVIDER ?? (process.env.NODE_ENV === 'production' ? 'off' : 'test'),
  /** Pozivni brojevi na koje šaljemo: Hrvatska, susjedi i zemlje u kojima živi najviše iseljenih vlasnika. */
  smsCountries: (process.env.SMS_COUNTRIES ?? '385,386,387,381,382,43,49,41,39').split(',').map((x) => x.trim()).filter(Boolean),
  smsPerIpHour: Number(process.env.SMS_PER_IP_HOUR ?? 10),
  /** Gornja granica troška: najviše poruka u 24 sata. */
  smsPerDay: Number(process.env.SMS_PER_DAY ?? 300),
  freePhotos: Number(process.env.FREE_PHOTOS ?? 10),
};

if (process.env.NODE_ENV === 'production' && config.smsProvider === 'test') throw new Error('SMS_PROVIDER=test vraća kod svakome i ne smije se koristiti u produkciji');
