/** Regras da senha da conta. Devolve o problema em português, ou null. */
export function problemaSenha(senha: string, repetida: string, email = ''): string | null {
  if (senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (senha.length > 72) return 'A senha pode ter no máximo 72 caracteres.';
  if (senha !== repetida) return 'As duas senhas não são iguais.';
  if (/^(.)\1+$/.test(senha) || /^(?:12345678|123456789|1234567890|abcdefgh|password|senha123|senhasenha)$/i.test(senha))
    return 'Essa senha é fácil demais de adivinhar.';
  const usuario = email.split('@')[0]?.toLowerCase();
  if (usuario && usuario.length >= 4 && senha.toLowerCase().includes(usuario)) return 'Não use o seu e-mail na senha.';
  return null;
}
