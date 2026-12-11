import { describe, expect, it } from 'vitest';
import { problemaSenha } from '../src/core/senha';

describe('senha da conta', () => {
  it('aceita senha boa repetida igual', () => {
    expect(problemaSenha('Etiqueta#2027', 'Etiqueta#2027', 'fulano@exemplo.test')).toBeNull();
  });
  it('recusa curta, diferente, óbvia ou com o e-mail', () => {
    expect(problemaSenha('abc123', 'abc123')).toMatch(/8 caracteres/);
    expect(problemaSenha('Etiqueta#2027', 'Etiqueta#2028')).toMatch(/não são iguais/);
    expect(problemaSenha('12345678', '12345678')).toMatch(/fácil/);
    expect(problemaSenha('aaaaaaaaa', 'aaaaaaaaa')).toMatch(/fácil/);
    expect(problemaSenha('fulano2027', 'fulano2027', 'fulano@exemplo.test')).toMatch(/e-mail/);
    expect(problemaSenha('x'.repeat(73), 'x'.repeat(73) + '')).toMatch(/72/);
  });
});
