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
  freePhotos: Number(process.env.FREE_PHOTOS ?? 10),
};
