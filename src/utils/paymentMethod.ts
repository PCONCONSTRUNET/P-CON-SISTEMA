const LABELS: Record<string, string> = {
  PIX: 'PIX',
  CREDIT_CARD: 'Cartão de crédito',
  DEBIT_CARD: 'Cartão de débito',
  BOLETO: 'Boleto',
  CASH: 'Dinheiro',
  MANUAL: 'Manual',
};

/** Nome amigável da forma de pagamento salva no banco (ex.: CREDIT_CARD). */
export const formatPaymentMethod = (method?: string | null, fallback = '-'): string =>
  method ? LABELS[method.trim().toUpperCase()] ?? method : fallback;
