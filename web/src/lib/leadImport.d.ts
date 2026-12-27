export type Place = string | { n: string; parent?: string; county?: string };
export interface ParsedLead<P = Place> {
  title: string;
  place: P | null;
  area: number | null;
  price: number | null;
  url: string;
  pricePerM2: number | null;
  priceUncertain: boolean;
}
export function parse<P extends Place = string>(text: string, places?: P[]): ParsedLead<P>;
export function fold(s: string): string;
export function parseNumber(s: string): number;
export function cleanUrl(raw: string): string;
export function slugText(url: string): string;
