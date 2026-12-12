# PR Entregas 1 — entregas por loja

Separado dos PRs de pagamento.

## O que muda
- Cada loja configura em **Painel > Entregas** (só dono/admin, com registro de quem salvou):
  - CEP de origem, fuso horário, dias de preparo e pacote padrão.
  - **Retirada**: endereço, horário, instruções e preparo extra. Opções separadas “Exigir CPF de quem retira” e “Exigir placa do veículo”, desligadas por padrão. O nome de quem retira é sempre pedido.
  - **Entrega própria (motoboy)**: zonas por faixa de CEP com preço, prazo (hoje, amanhã ou N dias), pedido mínimo, frete grátis, dias de entrega e horário de corte.
  - “Testar cotação” com um CEP de exemplo, a lista do que falta configurar e quantos produtos estão sem peso/medidas.
- Zonas ativas da mesma loja não se sobrepõem. O banco recusa (trigger) e o editor avisa.
- O prazo usa o fuso da loja: depois do corte, ou em dia sem entrega, vai para o próximo dia de entrega. O checkout mostra a data estimada.
- Pedido mínimo e frete grátis contam sobre o subtotal já com desconto (pontos), antes do frete.
- Loja sem método ativo não oferece entrega, e o painel mostra o que falta.
- Cotação:
  - Retirada aparece mesmo sem CEP; carrinho com produtos de lojas diferentes é recusado.
  - Limite de 30 cotações por minuto por loja e IP.
  - Cotação de transportadora igual é reaproveitada por 10 minutos.
  - Transportadora fora do ar ou lenta (tempo limite de 15 s) não derruba as outras opções.
- Fechamento do pedido:
  - Retirada e entrega própria: o servidor recalcula e o preço precisa bater exato.
  - Transportadora: token assinado amarrado à loja, opção, serviço, CEP, carrinho, preço e validade de 15 minutos.
  - Token vencido, carrinho ou CEP alterado, método desativado ou preço mudado: o pedido não fecha, o checkout cota de novo e mostra o preço novo.
  - Retirada não exige endereço. Entrega exige endereço completo e telefone.
- O pedido guarda uma cópia congelada (`orders.shipping_snapshot`) com:
  - método, zona, CEP de origem e de destino;
  - preço antes do frete grátis e preço final;
  - prazo e data estimada;
  - se exigia CPF e placa.
- Retirada no banco: o nome continua obrigatório; CPF e placa só são validados quando vêm. Pedidos antigos continuam válidos.

## Bewê
- Semente idempotente no primeiro acesso, a partir da configuração atual:
  - origem e dados da retirada;
  - CPF exigido; placa não (migration 20270101120000_bewe_retirada_sem_placa).
- **TRANSIÇÃO — removida no PR Entregas 2.** A conta global do Melhor Envio cota transportadoras **só para a Bewê**, identificada pelo ID no banco (`BEWE_STORE_ID`), nunca por nome ou configuração.
- Qualquer outra loja recebe “não configurado”, sem reserva. Há um teste que garante que uma segunda loja não cota pela conta global.
- Só a tela da Bewê mostra um aviso discreto de transição. As outras lojas não têm card de transportadora neste PR.

## Depois do merge
1. Rodar a migration `20261231120000_entregas_por_loja.sql`.
2. Na Bewê, abrir Painel > Entregas e conferir/completar o endereço da retirada e o pacote padrão.

## Testes
- Duas lojas não se misturam: zona de outra loja, cotação de outra loja.
- CEP dentro e fora da zona; loja só com retirada.
- Transportadora fora do ar e com timeout.
- Preço adulterado recusado; frete grátis acima do valor; pedido mínimo.
- Cópia do pedido não muda quando a configuração muda.
- Segunda loja não usa a conta global.
- Zonas sobrepostas recusadas.
- Corte de horário no fuso da loja.
- Token vencido pede nova cotação; método desativado depois de cotar não fecha o pedido.
- Retirada sem CPF/placa numa loja comum, e com exigência na Bewê.
- Semente da Bewê idempotente.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

---

# Registro para o PR Entregas 2 (Melhor Envio por loja)
- **Serviços:**
  - Ao conectar, rodar uma cotação de teste e listar os serviços encontrados (Correios PAC, SEDEX, Loggi, Jadlog, Jamef e outros) para o lojista marcar quais ficam ativos.
  - Serviço que aparecer depois, numa rota nova, nasce desligado.
  - Interruptor de serviço conhecido continua visível mesmo quando uma rota não cota aquele serviço.
- **OAuth:**
  - O retorno amarra a conexão à loja e ao usuário que iniciou, com state assinado e de uso único, para recusar retorno forjado ou trocado entre lojas.
  - O token é renovado antes de expirar.
  - Se a autorização for revogada, a tela mostra "reconecte" e a loja para de cotar transportadora, sem cair na conta de outra loja.
- **Conta global:**
  - Antes de remover, confirmar de quem ela é.
  - Se for da Bewê, transferir a conexão para a loja Bewê.
  - Se for da plataforma, a Bewê conecta a dela, testa a cotação, e só então a global sai.
  - A Bewê nunca fica sem cotar Correios na troca.
- **Desconectar:** bloqueia cotações novas e não apaga histórico nem rastreio de pedidos já enviados.
