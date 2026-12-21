// Next.js calls register() once when the server starts. A half-set config stops the app here,
// with a clear message, instead of failing in the middle of a demo.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('@/lib/check-config');
}
