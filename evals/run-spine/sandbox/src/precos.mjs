/** Soma o preço de cada item vezes a quantidade. */
export function subtotal(itens) {
  return itens.reduce((total, item) => total + item.preco * item.quantidade, 0)
}
