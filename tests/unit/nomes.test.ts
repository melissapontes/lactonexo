import { describe, expect, it } from 'vitest';
import { nomeProprio } from '../../src/lib/nomes';

describe('nomeProprio', () => {
  it('põe as iniciais em maiúscula', () => {
    expect(nomeProprio('melissa.pontes')).toBe('Melissa Pontes');
    expect(nomeProprio('ana de souza')).toBe('Ana de Souza');
    expect(nomeProprio('JOÃO DA SILVA')).toBe('João da Silva');
    expect(nomeProprio('maria-clara élida')).toBe('Maria-Clara Élida');
    expect(nomeProprio('')).toBe('');
  });
});
