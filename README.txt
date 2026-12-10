REVIVE ASSESSORIA | CONTROLE FINANCEIRO
Sistema compartilhado de acompanhamento financeiro para a equipe

=====================================================
1. ESTRUTURA DO PROJETO
=====================================================
index.html, styles.css e app.js: interface web.
revive-logo-color.png: identidade visual.
server/server.js: API HTTP, login e regras de acesso.
server/database.js: banco SQLite, contas e persistência.
server/create-user.js: criação de contas da equipe.
server/data/revive.sqlite: banco persistente (criado na primeira execução).
server/.env.example: modelo da configuração privada do servidor.

2. PRIMEIRA EXECUÇÃO
=====================================================
É necessário instalar Node.js 20 ou superior no computador/servidor que
vai hospedar o sistema. Não abra index.html diretamente: inicie o servidor
e acesse o endereço HTTP que ele fornecer.

1. Abra um terminal na pasta server.
2. Copie .env.example para .env.
3. No .env, configure ADMIN_EMAIL, ADMIN_PASSWORD e SESSION_SECRET.
   A senha deve ter pelo menos 12 caracteres; use uma senha forte e única.
   SESSION_SECRET deve ser uma chave aleatória com pelo menos 32 caracteres.
4. Execute npm install e depois npm start.
5. No próprio computador, acesse http://localhost:3000 e entre com a conta
   administradora definida no .env.
  Por segurança, o servidor local só aceita conexões deste computador.

O arquivo .env e o banco contêm informações privadas. Não os envie ao Git,
não compartilhe a senha administrativa e não apague server/data/revive.sqlite.

3. ACESSO DA EQUIPE E OUTROS APARELHOS
=====================================================
Cada pessoa pode ter uma conta individual. Com o servidor em execução,
abra outro terminal na pasta server e execute:
  npm run create-user -- pessoa@empresa.com
O comando solicitará a senha. Para criar outro administrador, acrescente
admin ao final. As senhas têm mínimo de 12 caracteres.

Todos os usuários acessam os mesmos cadastros compartilhados. Para usar
notebooks em outros locais, o servidor precisa estar publicado em um serviço
de hospedagem ou VPN acessível pela equipe. Configure domínio e HTTPS e acesse
o mesmo endereço em todos os aparelhos. Não exponha a porta diretamente à
Internet sem HTTPS, firewall e configuração segura do servidor. Em hospedagem,
configure HOST=0.0.0.0 atrás do proxy HTTPS do provedor.

O projeto usa SQLite (WASM), adequado para uma única instância de servidor e
uma equipe pequena. A pasta server/data deve estar em armazenamento persistente
da hospedagem. Não execute várias instâncias independentes: elas não terão
o mesmo arquivo de banco. Para escalar ou ter alta disponibilidade, migre
para PostgreSQL gerenciado.

4. DADOS EXISTENTES E SINCRONIZAÇÃO
=====================================================
- Os dados novos ficam no banco do servidor e são compartilhados entre as
  pessoas que entram no mesmo endereço.
- Se o servidor estiver vazio, o sistema tenta importar os cadastros antigos
  do localStorage do mesmo navegador. Os dados originais não são apagados.
- Se o sistema antigo era aberto como arquivo local ou em outro endereço,
  exporte um backup JSON na versão antiga e importe-o após entrar na versão
  hospedada. A importação substitui os dados compartilhados; faça backup
  antes e combine a migração com a equipe.
- Alterações são verificadas em intervalos de até um minuto. O sistema
  detecta gravações concorrentes e avisa para evitar sobrescrita silenciosa.
- CSV e backup JSON continuam disponíveis. O backup deve ser guardado fora
  do servidor, em local protegido, e testado periodicamente.

5. COMO USAR
=====================================================
1. Acesse o endereço hospedado e entre com sua conta.
2. Clique em "Cadastrar cliente" e preencha os dados.
   Obrigatórios: nome, tipo de processo e data prevista do pagamento.
3. Clique em "Ativar notificações" e permita no navegador.

=====================================================
6. COMO FUNCIONAM OS LEMBRETES
=====================================================
- D-2: emitido quando faltam exatamente 2 dias corridos para a data prevista.
- D-0: emitido no próprio dia previsto.
- Não são emitidos para cadastros Recebido ou Cancelado.
- Cada lembrete é emitido uma única vez por cliente e data
  (o histórico fica salvo no navegador).
- Se a data prevista for editada, os lembretes da nova data
  podem ser emitidos normalmente.
- A verificação ocorre ao abrir o sistema, a cada 1 minuto
  e ao voltar para a aba.
- Além da notificação do navegador, aparece um painel amarelo
  "Lembretes de hoje" dentro do sistema.
- Se o sistema for aberto só em D-1, o lembrete D-2 não é emitido
  (a regra é exatamente 2 dias antes). O D-0 continua valendo.

7. PAINEL, FILTROS E AÇÕES
=====================================================
Indicadores: previstos para hoje, próximos 7 dias (de amanhã até
7 dias à frente), atrasados e soma dos valores pendentes.
O relatório mensal também separa os valores cancelados.
Na listagem, o subtotal pendente acompanha os resultados visíveis após os filtros.
Somente cadastros com situação Pendente entram nos indicadores e
nos filtros de período (Hoje, Próximos 7 dias, Atrasados).

Pesquisa: nome, CPF, telefone, responsável, tipo de processo ou observações.
Filtros: tipo de processo, situação, responsável, período e intervalo inclusivo de
datas previstas (data inicial, data final ou ambas). O CSV respeita os filtros.
Ordenação: por data prevista (botão alterna a ordem).
No calendário mensal, clique em um dia para filtrar a listagem por essa data.
Ações: cadastrar, editar, marcar como recebido, cancelar pendente (com confirmação), excluir (com
confirmação), adicionar categoria, exportar e importar backup.

8. SEGURANÇA, PRIVACIDADE E LIMITAÇÕES
=====================================================
- O sistema armazena dados pessoais e informações financeiras. Restrinja
  as contas a pessoas autorizadas, use HTTPS e senhas exclusivas.
- Todos os usuários atuais compartilham os mesmos cadastros. Ainda não há
  permissões por cadastro ou por pessoa. Administradores podem listar e criar
  contas pela interface; a exclusão de contas ainda não está disponível.
- O servidor grava um registro simples de auditoria das gravações, mas não
  mantém histórico completo de cada alteração por usuário.
- Faça backup do banco SQLite de forma consistente. Para cópia manual,
  pare o servidor antes de copiar o arquivo; mantenha cópias criptografadas.
- Limpar os dados do navegador não apaga o banco do servidor. Apagar o banco
  ou perder o armazenamento persistente da hospedagem pode perder os dados.
- As notificações dependem da permissão do navegador e da página
  continuar aberta. Com o navegador totalmente fechado, NÃO há alertas.
- Os dados trafegam entre os aparelhos e o servidor hospedado. Use HTTPS.
- O servidor valida os campos e limites dos dados antes de gravá-los, exige
  origem do mesmo site nas operações que alteram dados e limita tentativas de
  login e criação de contas. Configure HTTPS, NODE_ENV=production e um
  SESSION_SECRET aleatório com pelo menos 32 caracteres na hospedagem.
- Valores iniciados por caracteres de fórmula são neutralizados na exportação
  CSV para reduzir riscos ao abrir o arquivo em aplicativos de planilha.
- WhatsApp continua abrindo uma mensagem para revisão; não há envio automático.

9. BACKUP E RESTAURAÇÃO
=====================================================
Exportar: gera o arquivo revive-backup-AAAA-MM-DD.json com clientes,
categorias e histórico de alertas.
Importar: o sistema mostra quantos cadastros existem hoje e quantos
estão no arquivo, e só substitui os dados após sua confirmação.
Para levar os dados a outro computador: exporte no primeiro e
importe no segundo.

10. COMO EDITAR O SISTEMA
=====================================================
index.html  Estrutura da página, campos e janelas.
styles.css  Cores (variáveis no início do arquivo, em :root),
            layout e responsividade.
app.js      Regras do sistema. No início do arquivo ficam as
            configurações fáceis de alterar:
            - CATEGORIAS_INICIAIS: lista inicial de processos
              (só vale quando ainda não há categorias salvas;
              depois use o botão "Adicionar categoria").
            - INTERVALO_VERIFICACAO_MS: frequência da verificação.
            - DIAS_PROXIMOS: janela de "próximos dias" (padrão 7).
            - DIAS_ALERTA_BACKUP: aviso de backup antigo (padrão 7).
            O código está dividido em seções numeradas e comentadas.

Ao atualizar os arquivos, os dados salvos no navegador são
preservados, pois ficam fora dos arquivos do sistema.

=====================================================
11. PRÓXIMAS MELHORIAS RECOMENDADAS
=====================================================
1. Níveis de acesso (administrador, financeiro e consulta) e gestão de contas
  na interface.
2. Histórico detalhado por registro: quem criou, alterou ou excluiu e quando.
3. Backups automáticos criptografados e procedimento testado de restauração.
4. PostgreSQL gerenciado se houver mais usuários, várias instâncias ou maior
  exigência de disponibilidade.
5. Notificações no servidor por e-mail/WhatsApp, com consentimento e serviço
  oficial, para funcionarem quando o navegador estiver fechado.
6. Revisão de privacidade/LGPD: retenção, acesso, correção, exportação e
  eliminação de dados pessoais conforme a política da organização.
