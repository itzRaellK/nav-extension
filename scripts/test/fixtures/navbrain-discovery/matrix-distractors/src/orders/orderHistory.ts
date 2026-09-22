export interface OrderHistoryEntry {
  orderId: string;
  createdAt: string;
  status: "created" | "paid" | "cancelled";
}

export function newestOrder(entries: OrderHistoryEntry[]): OrderHistoryEntry | undefined {
  return [...entries].sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt)
  )[0];
}
