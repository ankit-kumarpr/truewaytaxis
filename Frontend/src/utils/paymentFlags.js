/**
 * Skip Razorpay checkout on confirm/create flows (gateway open is slow).
 * Set VITE_SKIP_RAZORPAY=false in .env (and Vercel) to turn gateway back on.
 */
export const SKIP_RAZORPAY =
  String(import.meta.env.VITE_SKIP_RAZORPAY ?? 'true').toLowerCase() !== 'false'
