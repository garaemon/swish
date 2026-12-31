/**
 * Resolves once Date.now() has advanced. Some backends store creation time in
 * milliseconds, so waiting between two inserts gives them distinct
 * timestamps and a defined order.
 */
export async function waitForNextMillisecond(): Promise<void> {
  const start = Date.now();
  while (Date.now() <= start) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}
