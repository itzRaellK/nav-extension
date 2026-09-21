import {
  calculateOrderTotals,
  OrderLine,
} from "./orderTotals";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export interface OrderReceipt {
  title: string;
  itemLabel: string;
  totalLabel: string;
}

export function formatOrderReceipt(
  lines: OrderLine[],
  discountCents = 0,
): OrderReceipt {
  const totals = calculateOrderTotals(lines, discountCents);
  const itemLabel = totals.itemCount === 1
    ? "1 item"
    : `${totals.itemCount} itens`;

  return {
    title: "Resumo do pedido",
    itemLabel,
    totalLabel: currency.format(totals.totalCents / 100),
  };
}
