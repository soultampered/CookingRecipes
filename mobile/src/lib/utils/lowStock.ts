// STO-173: one definition of "low" and of how much to buy back.
type Stock = { quantity: number; lowStockThreshold?: number | null };

// "Alert below N": low under N. An alert at 0 still flags an empty item.
export function isLowStock(item: Stock): boolean {
	const t = item.lowStockThreshold;
	if (t == null) return false;
	return item.quantity < t || (t === 0 && item.quantity <= 0);
}

// Amount that brings the item back up to its alert level; 1 when there's no gap.
export function restockQuantity(item: Stock): number {
	const gap = (item.lowStockThreshold ?? 0) - item.quantity;
	return gap > 0 ? Math.round(gap * 1000) / 1000 : 1;
}
