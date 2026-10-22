function dollars(cents) {
  return (cents / 100).toFixed(2);
}

export function renderInvoice(invoice) {
  return [
    ...invoice.lines.map((line) => `${line.sku} x${line.quantity}  ${dollars(line.cents)}`),
    `Subtotal  ${dollars(invoice.subtotal)}`,
    `Tax  ${dollars(invoice.tax)}`,
    ...(invoice.fee ? [`Service fee  ${dollars(invoice.fee)}`] : []),
    `Total  ${dollars(invoice.total)}`,
  ].join("\n");
}
