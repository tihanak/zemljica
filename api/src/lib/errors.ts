export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}
export const notFound = (what = 'Nije pronađeno') => new HttpError(404, what);
export const forbidden = (what = 'Nemaš pristup') => new HttpError(403, what);
export const badRequest = (what: string) => new HttpError(400, what);
