/**
 * Conta: entrar com e-mail e senha (código por e-mail só no primeiro acesso
 * ou para trocar a senha esquecida), teste grátis / assinatura e
 * gravação do histórico. Endereço e chave abaixo são públicos (chave
 * "publishable"); quem protege os dados são as regras do banco (RLS).
 */
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { problemaSenha } from '../core/senha';
import { situacao, temAcesso, textoSituacao, type Conta, type NovaImpressao, type Situacao } from '../core/historico';
import { cobranca, PLANOS, precoPorMes } from '../core/planos';

const SUPABASE_URL = 'https://udqlqtclpyonsxrzpbna.supabase.co';
const SUPABASE_CHAVE = 'sb_publishable_yTr6CVTkd893n71VqNA6EQ_UZ9h1Rdv';

let sb: SupabaseClient | null = null;
let usuario: User | null = null;
let conta: Conta | null = null;
/** Fase de desenvolvimento (tabela config no banco): todo mundo usa de graça. */
let faseGratis = false;

async function lerFase() {
  const { data } = await cliente().from('config').select('fase_gratis').maybeSingle();
  faseGratis = !!data?.fase_gratis;
  $('entrar-oferta').innerHTML = faseGratis
    ? 'Durante a <b>fase de desenvolvimento</b> o EasyTag é grátis.'
    : 'E-mail novo ganha <b>7 dias grátis</b>.';
  $('planos-fase').hidden = !faseGratis;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cliente = () => (sb ??= createClient(SUPABASE_URL, SUPABASE_CHAVE, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } }));

export const emailDaConta = () => usuario?.email ?? '';
export const supabase = () => cliente();

type Estado = 'carregando' | 'entrar' | 'senha' | 'bloqueada' | 'liberada';
const mudarEstado = (e: Estado) => (document.body.dataset.estado = e);

// ---------------------------------------------------------------- entrar
/** Entrou por código (primeiro acesso ou esqueceu a senha): cria senha nova. */
let entrouPorCodigo = false;
const emailValido = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function telaEntrar() {
  mudarEstado('entrar');
  const formSenha = $<HTMLFormElement>('form-senha');
  const formEmail = $<HTMLFormElement>('form-email');
  const formCodigo = $<HTMLFormElement>('form-codigo');
  const email = $<HTMLInputElement>('entrar-email');
  const senha = $<HTMLInputElement>('entrar-senha');
  const emailCodigo = $<HTMLInputElement>('codigo-email');
  const codigo = $<HTMLInputElement>('entrar-codigo');
  const msg = $('entrar-msg');
  const mostrar = (f: HTMLFormElement) => {
    for (const x of [formSenha, formEmail, formCodigo]) x.hidden = x !== f;
    msg.textContent = '';
  };
  mostrar(formSenha);

  formSenha.onsubmit = async (ev) => {
    ev.preventDefault();
    const endereco = email.value.trim().toLowerCase();
    if (!emailValido(endereco) || !senha.value) {
      msg.textContent = 'Preencha o e-mail e a senha.';
      return;
    }
    const botao = formSenha.querySelector<HTMLButtonElement>('button[type=submit]')!;
    botao.disabled = true;
    msg.textContent = 'Entrando…';
    const { error } = await cliente().auth.signInWithPassword({ email: endereco, password: senha.value });
    botao.disabled = false;
    if (error) {
      msg.textContent = /rate|limit|many/i.test(error.message)
        ? 'Muitas tentativas seguidas. Espere alguns minutos.'
        : 'E-mail ou senha errados. Primeiro acesso ou esqueceu a senha? Use “Receber código por e-mail”.';
      return;
    }
    senha.value = '';
    msg.textContent = '';
  };

  $('entrar-pedir-codigo').onclick = () => {
    emailCodigo.value = email.value.trim();
    mostrar(formEmail);
    emailCodigo.focus();
  };
  $('entrar-voltar-senha').onclick = () => {
    mostrar(formSenha);
    email.focus();
  };

  formEmail.onsubmit = async (ev) => {
    ev.preventDefault();
    const endereco = emailCodigo.value.trim().toLowerCase();
    if (!emailValido(endereco)) {
      msg.textContent = 'Confira o e-mail.';
      return;
    }
    const botao = formEmail.querySelector<HTMLButtonElement>('button[type=submit]')!;
    botao.disabled = true;
    msg.textContent = 'Enviando…';
    const { error } = await cliente().auth.signInWithOtp({
      email: endereco,
      options: { emailRedirectTo: `${location.origin}${location.pathname}` },
    });
    botao.disabled = false;
    if (error) {
      msg.textContent = /rate|limit|seconds/i.test(error.message)
        ? 'Muitos pedidos seguidos. Espere um minuto e tente de novo.'
        : `Não consegui enviar o e-mail: ${error.message}`;
      return;
    }
    mostrar(formCodigo);
    $('entrar-enviado').textContent = endereco;
    codigo.value = '';
    codigo.focus();
  };

  formCodigo.onsubmit = async (ev) => {
    ev.preventDefault();
    const token = codigo.value.replace(/\D/g, '');
    if (token.length < 6) {
      msg.textContent = 'O código tem 6 números.';
      return;
    }
    msg.textContent = 'Conferindo…';
    entrouPorCodigo = true;
    const { error } = await cliente().auth.verifyOtp({ email: emailCodigo.value.trim().toLowerCase(), token, type: 'email' });
    if (error) {
      entrouPorCodigo = false;
      msg.textContent = 'Código errado ou vencido. Peça outro.';
    } else msg.textContent = '';
  };
  $('entrar-outro').onclick = () => {
    mostrar(formEmail);
    emailCodigo.focus();
  };
}

/** Criar ou trocar a senha (depois de entrar por código, ou em "Minha conta"). */
function telaSenha(): Promise<void> {
  mudarEstado('senha');
  const form = $<HTMLFormElement>('form-nova-senha');
  const s1 = $<HTMLInputElement>('nova-senha');
  const s2 = $<HTMLInputElement>('nova-senha-2');
  const msg = $('senha-msg');
  $<HTMLInputElement>('nova-senha-email').value = usuario?.email ?? '';
  s1.value = s2.value = '';
  msg.textContent = '';
  s1.focus();
  return new Promise((ok) => {
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const problema = problemaSenha(s1.value, s2.value, usuario?.email ?? '');
      if (problema) {
        msg.textContent = problema;
        return;
      }
      const botao = form.querySelector('button')!;
      botao.disabled = true;
      msg.textContent = 'Salvando…';
      const { data, error } = await cliente().auth.updateUser({ password: s1.value, data: { tem_senha: true } });
      botao.disabled = false;
      if (error) {
        msg.textContent = /weak|short|characters/i.test(error.message)
          ? 'Senha fraca demais. Use mais caracteres, misturando letras e números.'
          : /same|different/i.test(error.message)
            ? 'Essa já é a sua senha. Escolha outra.'
            : `Não consegui salvar: ${error.message}`;
        return;
      }
      if (data.user) usuario = data.user;
      s1.value = s2.value = '';
      entrouPorCodigo = false;
      ok();
    };
  });
}

// ---------------------------------------------------------------- conta
async function carregarConta(): Promise<Situacao | null> {
  const { data, error } = await cliente()
    .from('contas')
    .select('email, teste_ate, ativo_ate, plano, assinatura_status')
    .eq('user_id', usuario!.id)
    .maybeSingle();
  if (error || !data) {
    console.error(error);
    return null;
  }
  conta = data as Conta;
  return situacao(conta, new Date(), faseGratis);
}

function barraConta(s: Situacao) {
  $('conta').hidden = false;
  $('conta-email').textContent = usuario?.email ?? '';
  const st = $('conta-situacao');
  st.textContent = textoSituacao(s);
  st.dataset.tipo = s.tipo;
}

function telaPlanos(s: Situacao | null) {
  $('planos-titulo').textContent =
    s?.tipo === 'bloqueada'
      ? s.tinhaAssinatura
        ? 'Sua assinatura terminou'
        : 'Seu teste grátis acabou'
      : 'Planos do EasyTag';
  $('planos-lista').innerHTML = PLANOS.map(
    (p) => `<div class="plano"><b>${p.nome}</b><strong>${precoPorMes(p)}</strong><small>${cobranca(p)}</small></div>`,
  ).join('');
}

async function aplicarSessao() {
  const { data } = await cliente().auth.getSession();
  usuario = data.session?.user ?? null;
  if (!usuario) {
    $('conta').hidden = true;
    telaEntrar();
    // link do e-mail usado de novo, vencido ou aberto em outro aparelho
    const erro = new URLSearchParams(location.search).get('error_code') ?? new URLSearchParams(location.hash.slice(1)).get('error_code');
    if (erro || new URLSearchParams(location.search).has('code')) {
      $('entrar-msg').textContent =
        'Esse link de acesso já foi usado, venceu ou foi aberto em outro aparelho. Peça um novo aqui e use o código de 6 números do e-mail.';
      history.replaceState(null, '', location.pathname);
    }
    return;
  }
  // tira o ?code= do link mágico do endereço (entrou pelo link = como código)
  if (new URLSearchParams(location.search).has('code')) {
    entrouPorCodigo = true;
    history.replaceState(null, '', location.pathname + location.hash);
  }
  // primeiro acesso (ainda sem senha) ou esqueceu a senha: cria uma agora
  if (entrouPorCodigo || !usuario.user_metadata?.tem_senha) await telaSenha();
  const s = await carregarConta();
  if (!s) {
    mudarEstado('entrar');
    $('entrar-msg').textContent = 'Não consegui abrir sua conta. Recarregue a página.';
    return;
  }
  barraConta(s);
  telaPlanos(s);
  mudarEstado(temAcesso(s) ? 'liberada' : 'bloqueada');
}

/** Liga tudo; o resto do site só aparece com estado "liberada". */
export async function iniciarConta() {
  mudarEstado('carregando');
  await lerFase();
  $('conta-sair').addEventListener('click', async () => {
    await cliente().auth.signOut();
    location.reload();
  });
  const abrirPlanos = () => {
    telaPlanos(conta ? situacao(conta, new Date(), faseGratis) : null);
    $<HTMLDialogElement>('dlg-planos').showModal();
  };
  $('conta-planos').addEventListener('click', abrirPlanos);
  $('bloq-planos').addEventListener('click', abrirPlanos);
  $('dlg-planos-fechar').addEventListener('click', () => $<HTMLDialogElement>('dlg-planos').close());
  $('conta-trocar-senha').addEventListener('click', async () => {
    $<HTMLDialogElement>('dlg-planos').close();
    const voltar = document.body.dataset.estado as Estado;
    await telaSenha();
    mudarEstado(voltar);
  });
  $('conta-apagar').addEventListener('click', async () => {
    const ok = confirm(
      'Apagar sua conta e todo o seu histórico de impressões? Isso não tem volta.\n\nDica: antes, baixe o relatório em PDF na aba Histórico.',
    );
    if (!ok) return;
    const { error } = await cliente().rpc('apagar_minha_conta');
    if (error) {
      alert(`Não consegui apagar: ${error.message}`);
      return;
    }
    await cliente().auth.signOut();
    location.reload();
  });
  cliente().auth.onAuthStateChange((evento) => {
    if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') setTimeout(aplicarSessao, 0);
  });
  await aplicarSessao();
}

// ---------------------------------------------------------------- histórico
/** Grava uma impressão. Falha não impede a etiqueta: só avisa. */
export async function registrar(dados: NovaImpressao | null, ondeAvisar: HTMLElement) {
  if (!dados || !usuario) return;
  const { error } = await cliente().rpc('registrar_impressao', { dados });
  if (error) {
    console.error(error);
    const d = document.createElement('div');
    d.className = 'aviso';
    d.textContent = 'As etiquetas foram geradas, mas não consegui salvar no histórico. Confira sua internet.';
    ondeAvisar.append(d);
  }
}

/**
 * Janelinha antes de gerar (abas Validade, Frágil e Volume): envio e observação,
 * os dois opcionais (o envio pode vir preenchido). Devolve null se a pessoa voltar.
 */
export function pedirObservacao(o: { titulo: string; exemplo: string; envio?: string }): Promise<{ envio: string; observacao: string } | null> {
  const dlg = $<HTMLDialogElement>('dlg-obs');
  const envio = $<HTMLInputElement>('obs-envio');
  const obs = $<HTMLTextAreaElement>('obs-texto');
  $('dlg-obs-titulo').textContent = o.titulo;
  obs.placeholder = o.exemplo;
  envio.value = o.envio ?? '';
  obs.value = '';
  return new Promise((ok) => {
    dlg.onclose = () => ok(dlg.returnValue === 'gerar' ? { envio: envio.value, observacao: obs.value } : null);
    dlg.returnValue = '';
    dlg.showModal();
    obs.focus();
  });
}
