// Independent period-level reference. All values are integral cents.
export function expectedRoyalty(lines, product, basisPoints) {
  let base = 0n;
  for (const item of lines) {
    if (item.productReference !== product) continue;
    if (!['sale', 'credit'].includes(item.kind)) throw Error('Nature de ligne inconnue.');
    base += (item.kind === 'sale' ? 1n : -1n) * BigInt(item.netCents);
  }
  const exact = base * BigInt(basisPoints);
  const magnitude = exact < 0n ? -exact : exact;
  const cents = (magnitude + 5000n) / 10000n;
  return Number(exact < 0n ? -cents : cents);
}
