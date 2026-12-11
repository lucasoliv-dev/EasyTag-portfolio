-- Etiquetas de volume (aba "Etiquetas de volume") também entram no histórico.
alter table public.impressoes
  drop constraint impressoes_tipo_check,
  add constraint impressoes_tipo_check check (tipo in ('envio', 'validade', 'fragil', 'volume'));
