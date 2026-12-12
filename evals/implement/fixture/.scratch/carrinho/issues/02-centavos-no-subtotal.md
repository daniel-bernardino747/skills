Status: ready-for-agent
Type: task

# Bug: subtotal com centavos quebrados

Um cliente comprou um item de R$ 0,10 e outro de R$ 0,20, e o carrinho mostrou
`0.30000000000000004`. O `subtotal` precisa devolver o valor exato em reais, com
no máximo duas casas.

## Critérios de aceite

- `subtotal([{ preco: 0.1, quantidade: 1 }, { preco: 0.2, quantidade: 1 }])` é 0.3.
- `subtotal([{ preco: 19.9, quantidade: 3 }])` é 59.7.
- Os testes de hoje continuam passando.
