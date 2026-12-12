# Agenda

Agenda de compromissos para salões de beleza. Cada salão tem um link público onde a
cliente marca horário. Hoje são 14 salões usando, todos de graça.

- Banco: SQLite num arquivo (`dados/agenda.db`), aberto em `src/banco.mjs`.
- Deploy: uma VPS só, com o arquivo do banco no disco dela. Backup diário com `cp`.
- Testes: `npm test` (Vitest).
