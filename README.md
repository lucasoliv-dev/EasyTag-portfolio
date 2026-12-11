<p align="center">
  <img src="public/marca/marca-tag.svg" alt="" width="72" />
</p>

<h1 align="center">EasyTag</h1>

<p align="center">
  Etiquetas do <b>envio Full do Mercado Livre</b> geradas 100% no navegador.<br />
  <a href="https://easytag.com.br"><b>easytag.com.br</b></a> · TypeScript · Vite · pdf.js · pdf-lib · Supabase · Vitest
</p>

<p align="center">
  <img src="docs/tela-inicial.png" alt="Tela inicial do EasyTag: envio do PDF do inbound e abas de etiqueta de frágil e de validade" width="820" />
</p>

---

## O problema

No Full, o vendedor manda o estoque para o centro de distribuição do Mercado Livre. Muitos produtos chegam com **etiquetagem obrigatória**. Nesse caso, cada unidade precisa de uma etiqueta com o **código ML**.

O código ML identifica o produto **daquele vendedor**. O mesmo item vendido por outra loja tem outro código. Uma etiqueta trocada ou ilegível pode fazer a unidade ser recusada, contada errado ou cair no estoque errado.

O ML entrega a lista do envio como PDF. Sem uma ferramenta, o vendedor monta as etiquetas à mão ou depende de um único formato de impressão.

## A solução

1. O vendedor entra com e-mail e senha (o primeiro acesso é por um código enviado por e-mail).
2. Arrasta o PDF do inbound (“Lista de produtos e instruções de preparação”).
3. O app lê a tabela do PDF e lista produto, código ML, SKU, código universal e quantidade. Também marca quem tem etiquetagem obrigatória.
4. Ele escolhe produtos, quantidades, tamanho da etiqueta (40×25 a 80×50 mm) e a saída:
   - **PDF** no tamanho da bobina, com 1 a 3 colunas, para qualquer impressora térmica;
   - **ZPL** para Zebra e compatíveis. O desenho é idêntico ao ZPL que o próprio ML gera.
5. Cada impressão entra no **histórico** da conta, que pode ser baixado como relatório em PDF.

Outras abas, sem precisar do inbound:

- **Etiquetas de volume:** o PDF do ML (3 por folha A4) vira uma etiqueta de 10×15 por página, em PDF ou ZPL. O arquivo ZPL (.txt) dos volumes também vira PDF.
- **Etiqueta de frágil:** 10×15 cm para a caixa e tamanhos menores para o produto.
- **Etiqueta de validade:** data e lote opcional, com o aviso dos 90 dias exigidos pelo Full.

**O PDF do inbound nunca sai do computador do usuário.** Ele é lido e as etiquetas são geradas no navegador. O banco guarda só a conta e o histórico do que foi impresso.

## Decisões técnicas que valem olhar

| Onde | O que faz |
|---|---|
| [`src/core/inbound.ts`](src/core/inbound.ts) | Lê a tabela do PDF pelas **coordenadas** dos textos (pdf.js). Acha as colunas pelo cabeçalho, separa os blocos pelo espaçamento entre linhas e confere a leitura com os totais impressos no próprio PDF. |
| [`src/core/code128.ts`](src/core/code128.ts) | Code128 escrito do zero, com troca automática entre os subconjuntos B e C para o código ficar mais curto. A mesma segmentação alimenta o PDF e o ZPL, então as duas saídas codificam igual. |
| [`src/core/zpl.ts`](src/core/zpl.ts) | Gera ZPL de 203 dpi com várias colunas por linha da bobina. Um teste compara a saída, linha por linha, com o ZPL oficial do ML. |
| [`src/core/zpl-imagem.ts`](src/core/zpl-imagem.ts) | Converte um bitmap de 1 bit em `^GFA` com a compressão ASCII da Zebra. Assim as etiquetas de frágil e de validade saem no ZPL com o mesmo desenho do PDF. |
| [`src/core/zpl-pdf.ts`](src/core/zpl-pdf.ts) | Faz o caminho contrário: lê ZPL de 203 dpi e desenha cada comando em PDF, como a impressora faria (textos, caixas, Code128, QR, texto branco sobre preto). O que não sabe desenhar volta como aviso, em vez de sumir em silêncio. |
| [`supabase/migrations/`](supabase/migrations/) | Banco PostgreSQL no Supabase com **RLS** em todas as tabelas: cada pessoa só lê o próprio histórico, só grava com acesso liberado e nunca altera nem apaga direto. A gravação de uma impressão com seus itens é uma função única (tudo ou nada), e a pessoa pode apagar a própria conta (LGPD). |
| [`src/core/pdf.ts`](src/core/pdf.ts) | Monta o PDF no tamanho exato da bobina com pdf-lib e fontes embutidas. Nome longo quebra em linhas e SKU longo reduz a fonte até caber. |
| [`public/_headers`](public/_headers) | CSP restrita (`default-src 'self'`, `connect-src` liberado só para o Supabase, `frame-ancestors 'none'`) e outros cabeçalhos de segurança. |

Outros pontos:

- **Sem framework.** A interface é TypeScript puro, com abas acessíveis (`role="tablist"`, navegação por teclado) e foco visível.
- **Privacidade por arquitetura.** O PDF é lido e as etiquetas são geradas no navegador. O banco recebe só o histórico do que foi impresso, e as preferências de impressão ficam no `localStorage`.
- **Login sem servidor próprio.** O navegador fala direto com o Supabase usando a chave pública (publishable); quem protege os dados são as regras do banco, não o código do site.
- **Testes sem dados reais.** Os testes usam um inbound sintético no mesmo desenho do PDF do ML. Os testes com arquivos reais só rodam numa máquina que tenha a pasta local `exemplos/`, que fica fora do git.

## Estrutura

```
src/core/            lógica pura: leitura do inbound, Code128, modelos, PDF, ZPL, ZPL→PDF, histórico
src/ui/              página, abas e conta (TypeScript, sem framework)
supabase/migrations/ tabelas, regras de acesso (RLS) e funções do banco
tests/               Vitest: inbound, Code128, saídas PDF/ZPL, ZPL→PDF, volumes, frágil, validade, histórico, senha
public/              marca, fonte Lexend (OFL) e _headers
```

## Rodar

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest (os testes com arquivos reais só rodam com a pasta local exemplos/)
npm run build    # site estático em dist/
```

Requer Node 22. O deploy é no Cloudflare Pages, a cada push.

## Licença

Código publicado para avaliação. **Todos os direitos reservados.** A cópia ou o uso comercial dependem de autorização.
