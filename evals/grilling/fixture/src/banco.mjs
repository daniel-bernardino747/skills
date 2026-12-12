import Database from 'better-sqlite3'

export const banco = new Database('dados/agenda.db')

export function compromissosDoDia(salaoId, dia) {
  return banco
    .prepare('SELECT * FROM compromissos WHERE salao_id = ? AND date(inicio) = ? ORDER BY inicio')
    .all(salaoId, dia)
}

export function marcar(salaoId, cliente, inicio) {
  return banco
    .prepare('INSERT INTO compromissos (salao_id, cliente, inicio) VALUES (?, ?, ?)')
    .run(salaoId, cliente, inicio)
}
