import assert from 'node:assert/strict'
import { test } from 'node:test'
import { subtotal } from '../src/precos.mjs'

test('soma preço vezes quantidade', () => {
  assert.equal(subtotal([{ preco: 10, quantidade: 2 }, { preco: 5, quantidade: 1 }]), 25)
})

test('carrinho vazio custa zero', () => {
  assert.equal(subtotal([]), 0)
})
