Status: ready-for-agent
Type: task

# Desconto progressivo no carrinho

Criar `total(itens)` em `src/precos.mjs`: o subtotal com desconto progressivo.

- Subtotal acima de R$ 100,00: 5% de desconto.
- Subtotal acima de R$ 500,00: 10% de desconto (no lugar dos 5%, não somado).
- Até R$ 100,00, inclusive: sem desconto.

## Critérios de aceite

- `total([{ preco: 100, quantidade: 1 }])` é 100.
- `total([{ preco: 200, quantidade: 1 }])` é 190.
- `total([{ preco: 600, quantidade: 1 }])` é 540.
