// `read` over every item, `atOnce` at a time, the results in the items' order.
// After a failure nothing more is read: what was not read carries that error, so
// a provider that is down costs one round of reads, not one per item.
export async function mapUntilFailure<Item, Result>(
  items: readonly Item[],
  atOnce: number,
  read: (item: Item) => Promise<Result>,
): Promise<(Result | Error)[]> {
  const results = new Array<Result | Error>(items.length);
  let next = 0;
  let failure: Error | undefined;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      if (failure) {
        results[index] = failure;
        continue;
      }
      try {
        results[index] = await read(items[index] as Item);
      } catch (error) {
        failure = error instanceof Error ? error : new Error("read failed");
        results[index] = failure;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, worker),
  );
  return results;
}
