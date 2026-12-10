/* =====================================================
   Revive Assessoria | Controle Financeiro
   Regras, cadastro, armazenamento, filtros, notificações,
   relatórios, calendário, lixeira, histórico e exportação.
   ===================================================== */
'use strict';

(function () {

  /* ---------- 1. CONFIGURAÇÕES (fáceis de editar) ---------- */
  const CHAVES = {
    clientes: 'revive_clientes',
    categorias: 'revive_categorias',
    alertas: 'revive_alertas',
    ultimoBackup: 'revive_ultimo_backup',
    lixeira: 'revive_lixeira',
    tema: 'revive_tema'
  };

  const CATEGORIAS_INICIAIS = [
    'BPC/LOAS',
    'Auxílio-acidente',
    'Auxílio-doença',
    'Auxílio-maternidade',
    'Aposentadoria por invalidez',
    'Pensão por morte',
    'Outros'
  ];

  const SITUACOES = ['Pendente', 'Recebido', 'Cancelado'];
  const INTERVALO_VERIFICACAO_MS = 60 * 1000;
  const DIAS_PROXIMOS = 7;
  const DIAS_ALERTA_BACKUP = 7;

  /* ---------- 2. ESTADO ---------- */
  const estado = {
    clientes: [],
    lixeira: [],
    categorias: [],
    alertas: {},
    selecionados: new Set(),
    ordemAsc: true,
    ordenarPor: 'data',
    editandoId: null,
    diaAtual: '',
    mesRelatorio: '',
    revisaoRemota: 0,
    atualizadoEm: '',
    usuarioRole: ''
  };

  const propriedadesRemotas = {
    [CHAVES.clientes]: 'clientes',
    [CHAVES.lixeira]: 'lixeira',
    [CHAVES.categorias]: 'categorias',
    [CHAVES.alertas]: 'alertas'
  };
  let dadosRemotos = { clientes: [], lixeira: [], categorias: [], alertas: {} };
  let filaGravacao = Promise.resolve();
  let sincronizacaoConfigurada = false;

  /* ---------- 3. UTILITÁRIOS ---------- */
  const $ = (id) => document.getElementById(id);

  function esc(valor) {
  return String(valor == null ? '' : valor)
    .replace(/&/g, '\u0026amp;')
    .replace(/</g, '\u0026lt;')
    .replace(/>/g, '\u0026gt;')
    .replace(/"/g, '\u0026quot;')
    .replace(/'/g, '\u0026#39;');
}
  const pad = (n) => String(n).padStart(2, '0');

  function novoId() {
    if (window.crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const formatarMoeda = (v) => moeda.format(Number(v) || 0);

  function normalizarTexto(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  const somenteDigitos = (t) => String(t || '').replace(/\D/g, '');

  function agoraFormatado() {
    const d = new Date();
    return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  /* ---------- 4. DATAS ---------- */
  function hojeISO() {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function mesAtualISO() {
    return hojeISO().slice(0, 7);
  }

  function mesValido(ym) {
    return /^\d{4}-\d{2}$/.test(ym || '');
  }

  function dataValida(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
    const [a, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1, d));
    return dt.getUTCFullYear() === a && (dt.getUTCMonth() + 1) === m && dt.getUTCDate() === d;
  }

  function adicionarDiasISO(iso, dias) {
    const [a, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1, d + dias));
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }

  function diasEntre(isoA, isoB) {
    const [a1, a2, a3] = isoA.split('-').map(Number);
    const [b1, b2, b3] = isoB.split('-').map(Number);
    return Math.round((Date.UTC(b1, b2 - 1, b3) - Date.UTC(a1, a2 - 1, a3)) / 86400000);
  }

  const diasAte = (iso) => diasEntre(hojeISO(), iso);

  function formatarData(iso) {
    if (!dataValida(iso)) return '—';
    const [a, m, d] = iso.split('-');
    return d + '/' + m + '/' + a;
  }

  /* ---------- 5. CPF E WHATSAPP ---------- */
  function cpfValido(cpf) {
    const d = somenteDigitos(cpf);
    if (!d) return true;
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;

    let soma = 0;
    for (let i = 0; i < 9; i++) soma += Number(d[i]) * (10 - i);
    let resto = (soma * 10) % 11;
    if (resto === 10) resto = 0;
    if (resto !== Number(d[9])) return false;

    soma = 0;
    for (let i = 0; i < 10; i++) soma += Number(d[i]) * (11 - i);
    resto = (soma * 10) % 11;
    if (resto === 10) resto = 0;
    return resto === Number(d[10]);
  }

  function linkWhatsApp(cliente) {
    let tel = somenteDigitos(cliente.telefone);
    if (!tel) return null;
    if (tel.length <= 11 && !tel.startsWith('55')) tel = '55' + tel;
    const msg =
      'Olá ' + cliente.nome + ', tudo bem? Aqui é da Revive Assessoria. ' +
      'Passando para lembrar da previsão referente ao processo "' + cliente.processo +
      '" na data ' + formatarData(cliente.data) + ' no valor de ' + formatarMoeda(cliente.valor) + '.';
    return 'https://wa.me/' + tel + '?text=' + encodeURIComponent(msg);
  }

  /* ---------- 6. ARMAZENAMENTO ---------- */
  function lerStorage(chave, padrao) {
    const propriedade = propriedadesRemotas[chave];
    if (propriedade) return dadosRemotos[propriedade] || padrao;
    try {
      const bruto = localStorage.getItem(chave);
      return bruto ? JSON.parse(bruto) : padrao;
    } catch (e) {
      console.error('Erro ao ler ' + chave, e);
      return padrao;
    }
  }

  function lerStorageLegado(chave, padrao) {
    try {
      const bruto = localStorage.getItem(chave);
      return bruto ? JSON.parse(bruto) : padrao;
    } catch (e) {
      console.warn('Não foi possível ler o dado local legado:', e);
      return padrao;
    }
  }

  function gravarStorage(chave, valor) {
    const propriedade = propriedadesRemotas[chave];
    if (propriedade) {
      dadosRemotos[propriedade] = valor;
      filaGravacao = filaGravacao.then(() => enviarEstadoRemoto()).catch((erro) => {
        console.error('Erro ao sincronizar dados:', erro);
        aviso(erro.message || 'Falha ao sincronizar. Verifique a conexão e entre novamente.');
      });
      return true;
    }
    try {
      localStorage.setItem(chave, JSON.stringify(valor));
      return true;
    } catch (e) {
      console.error('Erro ao gravar ' + chave, e);
      aviso('Não foi possível salvar no navegador. Verifique o espaço e as permissões.');
      return false;
    }
  }

  const salvarClientes = () => gravarStorage(CHAVES.clientes, estado.clientes);
  const salvarCategorias = () => gravarStorage(CHAVES.categorias, estado.categorias);
  const salvarAlertas = () => gravarStorage(CHAVES.alertas, estado.alertas);
  const salvarLixeira = () => gravarStorage(CHAVES.lixeira, estado.lixeira);

  function normalizarCliente(c) {
    const valor = parseFloat(c && c.valor);
    return {
      id: (c && c.id) ? String(c.id) : novoId(),
      nome: String((c && c.nome) || '').trim(),
      cpf: String((c && c.cpf) || ''),
      telefone: String((c && c.telefone) || ''),
      processo: String((c && c.processo) || 'Outros'),
      data: dataValida(c && c.data) ? c.data : '',
      valor: isNaN(valor) ? 0 : valor,
      responsavel: String((c && c.responsavel) || ''),
      situacao: SITUACOES.includes(c && c.situacao) ? c.situacao : 'Pendente',
      observacoes: String((c && c.observacoes) || ''),
      historico: Array.isArray(c && c.historico) ? c.historico.slice(-60) : []
    };
  }

  function registrarHistorico(cliente, acaoTexto, autor) {
    if (!Array.isArray(cliente.historico)) cliente.historico = [];
    cliente.historico.unshift({
      dataHora: agoraFormatado(),
      autor: (autor || cliente.responsavel || 'Sistema').trim() || 'Sistema',
      descricao: acaoTexto
    });
    cliente.historico = cliente.historico.slice(0, 60);
  }

  async function requisicaoApi(url, opcoes) {
    const resposta = await fetch(url, Object.assign({ credentials: 'same-origin' }, opcoes || {}));
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const erro = new Error(dados.error || 'Não foi possível comunicar com o servidor.');
      erro.status = resposta.status;
      erro.dados = dados;
      throw erro;
    }
    return dados;
  }

  function estadoParaApi() {
    return {
      clientes: dadosRemotos.clientes,
      lixeira: dadosRemotos.lixeira,
      categorias: dadosRemotos.categorias,
      alertas: dadosRemotos.alertas
    };
  }

  function aplicarEstadoRemoto(dados, revisao, atualizadoEm) {
    dadosRemotos = {
      clientes: Array.isArray(dados.clientes) ? dados.clientes : [],
      lixeira: Array.isArray(dados.lixeira) ? dados.lixeira : [],
      categorias: Array.isArray(dados.categorias) && dados.categorias.length ? dados.categorias : CATEGORIAS_INICIAIS.slice(),
      alertas: dados.alertas && typeof dados.alertas === 'object' && !Array.isArray(dados.alertas) ? dados.alertas : {}
    };
    estado.revisaoRemota = revisao;
    estado.atualizadoEm = atualizadoEm || '';
    estado.clientes = dadosRemotos.clientes.map(normalizarCliente);
    estado.lixeira = dadosRemotos.lixeira.map(normalizarCliente);
    estado.categorias = dadosRemotos.categorias.map(String);
    estado.alertas = dadosRemotos.alertas;
    estado.clientes.forEach((c) => garantirCategoria(c.processo));
    renderizarStatusSincronizacao();
  }

  async function enviarEstadoRemoto() {
    const payload = estadoParaApi();
    try {
      const resultado = await requisicaoApi('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: estado.revisaoRemota, state: payload })
      });
      estado.revisaoRemota = resultado.revision;
      estado.atualizadoEm = resultado.updatedAt || estado.atualizadoEm;
      renderizarStatusSincronizacao();
    } catch (erro) {
      if (erro.status === 409 && erro.dados && erro.dados.current) {
        aplicarEstadoRemoto(erro.dados.current.state, erro.dados.current.revision, erro.dados.current.updatedAt);
        preencherCategorias();
        atualizarTudo();
        aviso('Outra pessoa salvou alterações. Os dados foram atualizados; confira antes de tentar novamente.');
      }
      throw erro;
    }
  }

  async function carregarDados() {
    const remoto = await requisicaoApi('/api/state');
    if (remoto.revision === 0) {
      const locais = {
        clientes: lerStorageLegado(CHAVES.clientes, []),
        lixeira: lerStorageLegado(CHAVES.lixeira, []),
        categorias: lerStorageLegado(CHAVES.categorias, CATEGORIAS_INICIAIS.slice()),
        alertas: lerStorageLegado(CHAVES.alertas, {})
      };
      if (Array.isArray(locais.clientes) && locais.clientes.length) {
        const migrado = await requisicaoApi('/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: remoto.revision, state: locais })
        });
        aplicarEstadoRemoto(migrado.state, migrado.revision, migrado.updatedAt);
        aviso('Os cadastros locais deste navegador foram enviados ao banco compartilhado.');
        return;
      }
    }
    aplicarEstadoRemoto(remoto.state, remoto.revision, remoto.updatedAt);
  }

  async function sincronizarSeAtualizado() {
    try {
      const remoto = await requisicaoApi('/api/state');
      if (remoto.revision <= estado.revisaoRemota) return;
      if (document.querySelector('dialog[open]')) return;
      aplicarEstadoRemoto(remoto.state, remoto.revision, remoto.updatedAt);
      preencherCategorias();
      atualizarTudo();
      aviso('Dados atualizados com alterações feitas em outro aparelho.');
    } catch (erro) {
      if (erro.status === 401) window.location.reload();
      else console.warn('Sincronização periódica indisponível:', erro);
    }
  }

  function garantirCategoria(nome) {
    if (!nome) return;
    const existe = estado.categorias.some((c) => normalizarTexto(c) === normalizarTexto(nome));
    if (!existe) estado.categorias.push(nome);
  }

  /* ---------- 7. TEMA ESCURO ---------- */
  function aplicarTema(tema) {
    const escuro = tema === 'escuro';
    document.documentElement.setAttribute('data-tema', escuro ? 'escuro' : 'claro');
    if ($('btnTema')) $('btnTema').textContent = escuro ? 'Modo claro' : 'Modo escuro';
    gravarStorage(CHAVES.tema, escuro ? 'escuro' : 'claro');
  }

  /* ---------- 8. LEMBRETES D-2 E D-0 ---------- */
  const chaveAlerta = (c, tipo) => c.id + '|' + c.data + '|' + tipo;

  function lembreteDeHoje(c) {
    if (c.situacao !== 'Pendente' || !dataValida(c.data)) return null;
    const d = diasAte(c.data);
    if (d === 2) return 'D-2';
    if (d === 0) return 'D-0';
    return null;
  }

  function textoLembrete(c, tipo) {
    const quando = tipo === 'D-2' ? 'em 2 dias (' + formatarData(c.data) + ')' : 'hoje (' + formatarData(c.data) + ')';
    return 'Pagamento de ' + c.nome + ' previsto ' + quando + ' — ' + formatarMoeda(c.valor) + ' — ' + c.processo;
  }

  function verificarLembretes() {
    let mudou = false;
    estado.clientes.forEach((c) => {
      const tipo = lembreteDeHoje(c);
      if (!tipo) return;
      const chave = chaveAlerta(c, tipo);
      if (estado.alertas[chave]) return;
      estado.alertas[chave] = new Date().toISOString();
      mudou = true;
      notificarNavegador('Lembrete ' + tipo + ' — Revive Assessoria', textoLembrete(c, tipo), chave);
      aviso('Lembrete ' + tipo + ': ' + c.nome);
    });
    if (mudou) salvarAlertas();
    renderizarAvisos();
    renderizarLista();
  }

  function notificarNavegador(titulo, corpo, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      new Notification(titulo, { body: corpo, tag: tag });
    } catch (e) {
      console.warn('Notificação do navegador indisponível', e);
    }
  }

  function atualizarBotaoNotificacoes() {
    const btn = $('btnNotificacoes');
    if (!btn) return;
    if (!('Notification' in window)) { btn.hidden = true; return; }
    btn.hidden = Notification.permission === 'granted';
    btn.textContent = Notification.permission === 'denied'
      ? 'Notificações bloqueadas no navegador'
      : 'Ativar notificações';
    btn.disabled = Notification.permission === 'denied';
  }

  function pedirPermissao() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    Notification.requestPermission().then(() => {
      atualizarBotaoNotificacoes();
      verificarLembretes();
    }).catch(() => {});
  }

  function renderizarAvisos() {
    const painel = $('painelAvisos');
    if (!painel || !$('listaAvisos')) return;
    const itens = [];
    estado.clientes.forEach((c) => {
      const tipo = lembreteDeHoje(c);
      if (tipo) itens.push({ tipo, c });
    });
    painel.hidden = itens.length === 0;
    $('listaAvisos').innerHTML = itens
      .map((i) => '<li><strong>' + i.tipo + '</strong> — ' + esc(textoLembrete(i.c, i.tipo)) + '</li>')
      .join('');
  }

  function htmlLembretes(c) {
    if (c.situacao !== 'Pendente' || !dataValida(c.data)) return '<span class="agendado">—</span>';
    const d = diasAte(c.data);
    const linha = (tipo, diasAlvo) => {
      if (estado.alertas[chaveAlerta(c, tipo)]) return '<span class="ok">' + tipo + ': emitido</span>';
      if (d > diasAlvo) return '<span class="agendado">' + tipo + ': agendado</span>';
      return '<span class="agendado">' + tipo + ': não emitido</span>';
    };
    return '<div class="lembretes">' + linha('D-2', 2) + linha('D-0', 0) + '</div>';
  }

  /* ---------- 9. INDICADORES, RELATÓRIO MENSAL, CALENDÁRIO E GRÁFICO ---------- */
  function renderizarIndicadores() {
    let hoje = 0, proximos = 0, atrasados = 0, total = 0;
    estado.clientes.forEach((c) => {
      if (c.situacao !== 'Pendente' || !dataValida(c.data)) return;
      const d = diasAte(c.data);
      total += c.valor;
      if (d === 0) hoje++;
      else if (d > 0 && d <= DIAS_PROXIMOS) proximos++;
      else if (d < 0) atrasados++;
    });
    if ($('kpiHoje')) $('kpiHoje').textContent = hoje;
    if ($('kpiProximos')) $('kpiProximos').textContent = proximos;
    if ($('kpiAtrasados')) $('kpiAtrasados').textContent = atrasados;
    if ($('kpiTotal')) $('kpiTotal').textContent = formatarMoeda(total);
  }

  function renderizarRelatorioCalendarioEGrafico() {
    const mes = mesValido(estado.mesRelatorio) ? estado.mesRelatorio : mesAtualISO();
    estado.mesRelatorio = mes;
    if ($('fMesRelatorio')) $('fMesRelatorio').value = mes;
    if ($('mesRelatorioTitulo')) $('mesRelatorioTitulo').textContent = '— ' + mes.slice(5, 7) + '/' + mes.slice(0, 4);

    let previsto = 0, recebido = 0, atrasado = 0, cancelado = 0;
    const porDia = {};

    estado.clientes.forEach((c) => {
      if (!dataValida(c.data) || !c.data.startsWith(mes)) return;
      if (!porDia[c.data]) porDia[c.data] = [];
      porDia[c.data].push(c);

      if (c.situacao === 'Recebido') {
        recebido += c.valor;
      } else if (c.situacao === 'Pendente') {
        previsto += c.valor;
        if (diasAte(c.data) < 0) atrasado += c.valor;
      } else if (c.situacao === 'Cancelado') {
        cancelado += c.valor;
      }
    });

    if ($('relPrevisto')) $('relPrevisto').textContent = formatarMoeda(previsto);
    if ($('relRecebido')) $('relRecebido').textContent = formatarMoeda(recebido);
    if ($('relAtrasado')) $('relAtrasado').textContent = formatarMoeda(atrasado);
    if ($('relCancelado')) $('relCancelado').textContent = formatarMoeda(cancelado);

    const [ano, m] = mes.split('-').map(Number);
    if ($('calTituloMes')) $('calTituloMes').textContent = pad(m) + '/' + ano;

    if ($('calendarioGrid')) {
      const primeiroDiaSemana = new Date(Date.UTC(ano, m - 1, 1)).getUTCDay();
      const totalDias = new Date(Date.UTC(ano, m, 0)).getUTCDate();
      const diasSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
      let htmlCal = diasSemana.map((d) => '<div class="cal-dia-semana">' + d + '</div>').join('');
      for (let i = 0; i < primeiroDiaSemana; i++) {
        htmlCal += '<div class="cal-dia vazio"></div>';
      }
      for (let dia = 1; dia <= totalDias; dia++) {
        const iso = ano + '-' + pad(m) + '-' + pad(dia);
        const itensDia = porDia[iso] || [];
        const somaDia = itensDia.reduce((acc, item) => acc + (item.situacao !== 'Cancelado' ? item.valor : 0), 0);
        htmlCal += '<button type="button" class="cal-dia' + (itensDia.length ? ' tem-item' : '') + '" data-data="' + iso + '" aria-label="Filtrar cadastros de ' + formatarData(iso) + '">' +
          '<span class="cal-num">' + dia + '</span>' +
          (itensDia.length
            ? '<span class="cal-badge" title="' + esc(itensDia.map((x) => x.nome).join(', ')) + '">' +
                itensDia.length + ' · ' + esc(formatarMoeda(somaDia)) +
              '</span>'
            : '') +
          '</button>';
      }
      $('calendarioGrid').innerHTML = htmlCal;
    }

    if ($('graficoResumo')) {
      const maior = Math.max(previsto, recebido, atrasado, 1);
      const barras = [
        { rotulo: 'Previsto (pendente)', valor: previsto, classe: 'barra-previsto' },
        { rotulo: 'Recebido', valor: recebido, classe: 'barra-recebido' },
        { rotulo: 'Atrasado', valor: atrasado, classe: 'barra-atrasado' }
      ];
      $('graficoResumo').innerHTML = barras.map((b) => {
        const pct = Math.min(100, Math.round((b.valor / maior) * 100));
        return '<div class="barra-item">' +
          '<div class="barra-topo"><span>' + esc(b.rotulo) + '</span><strong>' + formatarMoeda(b.valor) + '</strong></div>' +
          '<div class="barra-trilha"><div class="barra-preenchida ' + b.classe + '" style="width:' + pct + '%"></div></div>' +
          '</div>';
      }).join('');
    }
  }

  function exportarCsv() {
    const lista = clientesFiltrados();
    const colunas = ['Nome', 'CPF', 'Telefone', 'Processo', 'Data Prevista', 'Valor', 'Situação', 'Responsável', 'Observações'];
    const protegerFormula = (valor) => {
      const texto = String(valor == null ? '' : valor);
      return /^[\u0000-\u0020]*[=+@-]/.test(texto) ? "'" + texto : texto;
    };
    const escaparCsv = (valor) => '"' + protegerFormula(valor).replace(/"/g, '""') + '"';
    const linhas = [colunas.map(escaparCsv).join(';')];
    lista.forEach((c) => {
      const vals = [
        c.nome,
        c.cpf,
        c.telefone,
        c.processo,
        formatarData(c.data),
        String(Number(c.valor || 0).toFixed(2)).replace('.', ','),
        c.situacao,
        c.responsavel,
        c.observacoes
      ];
      linhas.push(vals.map(escaparCsv).join(';'));
    });
    const blob = new Blob(['\uFEFF' + linhas.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'revive-financeiro-' + hojeISO() + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    aviso('CSV exportado.');
  }

  function imprimirRelatorioMensal() {
    document.body.classList.add('imprimir-relatorio-mensal');
    window.print();
  }

  /* ---------- 10. LISTAGEM, SELEÇÃO EM LOTE E FILTROS ---------- */
  function clientesFiltrados() {
    const busca = normalizarTexto(($('fBusca') && $('fBusca').value || '').trim());
    const buscaDigitos = somenteDigitos($('fBusca') && $('fBusca').value || '');
    const processo = $('fProcesso') ? $('fProcesso').value : '';
    const situacao = $('fSituacao') ? $('fSituacao').value : '';
    const responsavel = $('fResponsavel') ? $('fResponsavel').value : '';
    const periodo = $('fPeriodo') ? $('fPeriodo').value : '';
    const dataInicial = $('fDataInicial') ? $('fDataInicial').value : '';
    const dataFinal = $('fDataFinal') ? $('fDataFinal').value : '';

    return estado.clientes.filter((c) => {
      if (busca) {
        const texto = normalizarTexto(c.nome + ' ' + c.responsavel + ' ' + c.cpf + ' ' + c.telefone + ' ' + c.processo + ' ' + c.observacoes);
        const porTexto = texto.includes(busca);
        const porNumero = buscaDigitos.length > 0 &&
          (somenteDigitos(c.cpf).includes(buscaDigitos) || somenteDigitos(c.telefone).includes(buscaDigitos));
        if (!porTexto && !porNumero) return false;
      }
      if (processo && c.processo !== processo) return false;
      if (situacao && c.situacao !== situacao) return false;
      if (responsavel && c.responsavel !== responsavel) return false;
      if (dataInicial || dataFinal) {
        if (!dataValida(c.data)) return false;
        if (dataInicial && c.data < dataInicial) return false;
        if (dataFinal && c.data > dataFinal) return false;
      }
      if (periodo) {
        if (c.situacao !== 'Pendente' || !dataValida(c.data)) return false;
        const d = diasAte(c.data);
        if (periodo === 'hoje' && d !== 0) return false;
        if (periodo === 'proximos' && !(d > 0 && d <= DIAS_PROXIMOS)) return false;
        if (periodo === 'atrasados' && !(d < 0)) return false;
      }
      return true;
    });
  }

  function atualizarBarraLote() {
    const qtd = estado.selecionados.size;
    if ($('barraLote')) $('barraLote').hidden = qtd === 0;
    if ($('textoSelecionados')) $('textoSelecionados').innerHTML = '<strong>' + qtd + '</strong> selecionado(s)';
  }

  function renderizarLista() {
    if (!$('corpoTabela')) return;
    if ($('fResponsavel')) {
      const responsavelAtual = $('fResponsavel').value;
      const responsaveis = [...new Set(estado.clientes.map((cliente) => cliente.responsavel.trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
      $('fResponsavel').innerHTML = '<option value="">Todos</option>' + responsaveis
        .map((nome) => '<option value="' + esc(nome) + '">' + esc(nome) + '</option>').join('');
      if (responsaveis.includes(responsavelAtual)) $('fResponsavel').value = responsavelAtual;
    }
    const lista = clientesFiltrados().sort((a, b) => {
      let resultado;
      if (estado.ordenarPor === 'nome') resultado = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
      else if (estado.ordenarPor === 'valor') resultado = (Number(a.valor) || 0) - (Number(b.valor) || 0);
      else resultado = (a.data || '9999').localeCompare(b.data || '9999');
      if (resultado === 0) resultado = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
      return estado.ordemAsc ? resultado : -resultado;
    });
    const idsVisiveis = new Set(lista.map((cliente) => cliente.id));
    estado.selecionados.forEach((id) => {
      if (!idsVisiveis.has(id)) estado.selecionados.delete(id);
    });
    if ($('chkTodos')) {
      $('chkTodos').checked = lista.length > 0 && lista.every((cliente) => estado.selecionados.has(cliente.id));
    }

    if ($('contagem')) {
      $('contagem').textContent = '(' + lista.length + (lista.length === 1 ? ' cadastro)' : ' cadastros)');
    }
    if ($('subtotalFiltrado')) {
      const subtotalPendente = lista.reduce((total, cliente) =>
        cliente.situacao === 'Pendente' ? total + (Number(cliente.valor) || 0) : total, 0);
      $('subtotalFiltrado').textContent = 'Pendentes nesta seleção: ' + formatarMoeda(subtotalPendente);
    }

    $('corpoTabela').innerHTML = lista.map((c) => {
      const d = dataValida(c.data) ? diasAte(c.data) : null;
      const pendente = c.situacao === 'Pendente';
      const atrasado = pendente && d !== null && d < 0;
      const ehHoje = pendente && d === 0;
      const classeLinha = atrasado ? 'atrasado' : (ehHoje ? 'hoje' : '');
      const tagSituacao = '<span class="tag tag-' + normalizarTexto(c.situacao) + '">' + esc(c.situacao) + '</span>' +
        (atrasado ? ' <span class="tag tag-atrasado">Atrasado</span>' : '');
      const contato = [c.telefone, c.cpf].filter(Boolean).map(esc).join(' · ');
      const detalhes = [c.responsavel ? 'Resp.: ' + esc(c.responsavel) : '', c.observacoes ? esc(c.observacoes) : '']
        .filter(Boolean).join(' — ');
      const waUrl = linkWhatsApp(c);
      const checked = estado.selecionados.has(c.id) ? ' checked' : '';

      return '<tr class="' + classeLinha + '">' +
        '<td><input type="checkbox" class="chk-linha" data-id="' + esc(c.id) + '"' + checked + ' aria-label="Selecionar ' + esc(c.nome) + '"></td>' +
        '<td data-label="Cliente"><strong>' + esc(c.nome) + '</strong>' +
          (contato ? '<span class="sub">' + contato + '</span>' : '') +
          (c.telefone ? '<button type="button" class="btn btn-claro btn-pequeno" data-copiar="telefone" data-id="' + esc(c.id) + '">Copiar telefone</button>' : '') +
          (c.cpf ? '<button type="button" class="btn btn-claro btn-pequeno" data-copiar="cpf" data-id="' + esc(c.id) + '">Copiar CPF</button>' : '') +
          (detalhes ? '<span class="sub">' + detalhes + '</span>' : '') + '</td>' +
        '<td data-label="Processo">' + esc(c.processo) + '</td>' +
        '<td data-label="Data prevista">' + formatarData(c.data) + '</td>' +
        '<td data-label="Valor" class="num">' + formatarMoeda(c.valor) + '</td>' +
        '<td data-label="Situação">' + tagSituacao + '</td>' +
        '<td data-label="Lembretes">' + htmlLembretes(c) + '</td>' +
        '<td data-label="Ações"><div class="acoes">' +
          (pendente ? '<button type="button" class="btn btn-claro btn-pequeno" data-acao="receber" data-id="' + esc(c.id) + '">Recebido</button>' : '') +
          (pendente ? '<button type="button" class="btn btn-perigo btn-pequeno" data-acao="cancelar" data-id="' + esc(c.id) + '">Cancelar</button>' : '') +
          '<button type="button" class="btn btn-claro btn-pequeno" data-acao="editar" data-id="' + esc(c.id) + '">Editar / Hist.</button>' +
          '<button type="button" class="btn btn-claro btn-pequeno" data-acao="duplicar" data-id="' + esc(c.id) + '">Duplicar</button>' +
          (waUrl ? '<a class="btn btn-whatsapp btn-pequeno" href="' + esc(waUrl) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
          '<button type="button" class="btn btn-perigo btn-pequeno" data-acao="excluir" data-id="' + esc(c.id) + '">Lixeira</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    const vazio = $('vazio');
    if (vazio) {
      if (lista.length === 0) {
        vazio.hidden = false;
        vazio.textContent = estado.clientes.length === 0
          ? 'Nenhum cliente cadastrado ainda. Use "Cadastrar cliente" para começar.'
          : 'Nenhum cadastro encontrado com esses filtros.';
      } else {
        vazio.hidden = true;
      }
    }
    if ($('tabela')) $('tabela').hidden = lista.length === 0;
    atualizarBarraLote();
  }

  function renderizarLixeira() {
    if ($('contagemLixeira')) $('contagemLixeira').textContent = '(' + estado.lixeira.length + ')';
    if (!$('listaLixeira')) return;
    if (!estado.lixeira.length) {
      $('listaLixeira').innerHTML = '<p class="vazio">Lixeira vazia.</p>';
      return;
    }
    $('listaLixeira').innerHTML = '<ul class="lista-mini">' + estado.lixeira.map((item) =>
      '<li><strong>' + esc(item.nome) + '</strong> — ' + esc(item.processo) + ' (' + formatarData(item.data) + ' · ' + formatarMoeda(item.valor) + ') ' +
      '<button type="button" class="btn btn-claro btn-pequeno" data-lixeira="restaurar" data-id="' + esc(item.id) + '">Restaurar</button> ' +
      '<button type="button" class="btn btn-perigo btn-pequeno" data-lixeira="apagar" data-id="' + esc(item.id) + '">Apagar</button></li>'
    ).join('') + '</ul>';
  }

  function atualizarTudo() {
    renderizarIndicadores();
    renderizarRelatorioCalendarioEGrafico();
    renderizarAvisos();
    renderizarLista();
    renderizarLixeira();
  }

  /* ---------- 11. CATEGORIAS ---------- */
  function preencherCategorias() {
    const valorFiltro = $('fProcesso') ? $('fProcesso').value : '';
    const valorForm = $('cProcesso') ? $('cProcesso').value : '';
    const opcoes = estado.categorias.map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
    if ($('fProcesso')) $('fProcesso').innerHTML = '<option value="">Todos</option>' + opcoes;
    if ($('cProcesso')) $('cProcesso').innerHTML = opcoes;
    if ($('fProcesso') && estado.categorias.includes(valorFiltro)) $('fProcesso').value = valorFiltro;
    if ($('cProcesso') && estado.categorias.includes(valorForm)) $('cProcesso').value = valorForm;
  }

  function adicionarCategoria(evento) {
    evento.preventDefault();
    const nome = ($('catNome') && $('catNome').value || '').trim().replace(/\s+/g, ' ');
    const erro = $('erroCategoria');
    if (!nome) { if (erro) { erro.textContent = 'Informe o nome da categoria.'; erro.hidden = false; } return; }
    if (estado.categorias.some((c) => normalizarTexto(c) === normalizarTexto(nome))) {
      if (erro) { erro.textContent = 'Essa categoria já existe.'; erro.hidden = false; }
      return;
    }
    estado.categorias.push(nome);
    salvarCategorias();
    preencherCategorias();
    if ($('cProcesso')) $('cProcesso').value = nome;
    if ($('dlgCategoria') && typeof $('dlgCategoria').close === 'function') $('dlgCategoria').close();
    aviso('Categoria adicionada: ' + nome);
  }

  /* ---------- 12. CADASTRO, PARCELAS, DUPLICAR, EDIÇÃO E LIXEIRA ---------- */
  function abrirFormulario(id) {
    estado.editandoId = id || null;
    if ($('formCliente')) $('formCliente').reset();
    if ($('erroCliente')) $('erroCliente').hidden = true;
    if ($('msgCpf')) $('msgCpf').textContent = '';
    if ($('cQtdParcelas')) $('cQtdParcelas').value = '1';
    if ($('cIntervaloDias')) $('cIntervaloDias').value = '30';
    if ($('cDividirValor')) $('cDividirValor').value = 'nao';
    preencherCategorias();

    if (id) {
      const c = estado.clientes.find((x) => x.id === id);
      if (!c) return;
      if ($('tituloCliente')) $('tituloCliente').textContent = 'Editar cadastro e histórico';
      if ($('cNome')) $('cNome').value = c.nome;
      if ($('cCpf')) $('cCpf').value = c.cpf;
      if ($('cTelefone')) $('cTelefone').value = c.telefone;
      if ($('cProcesso')) $('cProcesso').value = c.processo;
      if ($('cData')) $('cData').value = c.data;
      if ($('cValor')) $('cValor').value = c.valor ? c.valor : '';
      if ($('cResponsavel')) $('cResponsavel').value = c.responsavel;
      if ($('cSituacao')) $('cSituacao').value = c.situacao;
      if ($('cObs')) $('cObs').value = c.observacoes;
      if ($('blocoParcelas')) $('blocoParcelas').hidden = true;
      if ($('blocoHistorico')) $('blocoHistorico').hidden = false;
      if ($('listaHistoricoCadastro')) {
        $('listaHistoricoCadastro').innerHTML = (c.historico && c.historico.length)
          ? c.historico.map((h) => '<li><strong>' + esc(h.dataHora) + '</strong> (' + esc(h.autor) + '): ' + esc(h.descricao) + '</li>').join('')
          : '<li>Sem registros anteriores.</li>';
      }
    } else {
      if ($('tituloCliente')) $('tituloCliente').textContent = 'Cadastrar cliente';
      if ($('cSituacao')) $('cSituacao').value = 'Pendente';
      if ($('blocoParcelas')) $('blocoParcelas').hidden = false;
      if ($('blocoHistorico')) $('blocoHistorico').hidden = true;
    }

    const dlg = $('dlgCliente');
    if (dlg && typeof dlg.showModal === 'function') {
      dlg.showModal();
    }
    if ($('cNome')) $('cNome').focus();
  }

  function salvarCliente(evento) {
    evento.preventDefault();
    const erro = $('erroCliente');
    const nome = ($('cNome') && $('cNome').value || '').trim();
    const cpf = ($('cCpf') && $('cCpf').value || '').trim();
    const processo = $('cProcesso') ? $('cProcesso').value : 'Outros';
    const data = $('cData') ? $('cData').value : '';
    const valorTexto = ($('cValor') && $('cValor').value || '').trim();
    const valor = valorTexto === '' ? 0 : parseFloat(valorTexto);
    const motivoContato = ($('cMotivoContato') && $('cMotivoContato').value || '').trim();

    let mensagem = '';
    if (!nome) mensagem = 'Informe o nome do cliente.';
    else if (!cpfValido(cpf)) mensagem = 'CPF inválido. Verifique os dígitos informados.';
    else if (!processo) mensagem = 'Escolha o tipo de processo.';
    else if (!dataValida(data)) mensagem = 'Informe a data prevista do pagamento.';
    else if (isNaN(valor) || valor < 0) mensagem = 'O valor previsto deve ser zero ou maior.';
    if (mensagem) {
      if (erro) { erro.textContent = mensagem; erro.hidden = false; }
      return;
    }

    const baseDados = {
      nome: nome,
      cpf: cpf,
      telefone: ($('cTelefone') && $('cTelefone').value || '').trim(),
      processo: processo,
      data: data,
      valor: valor,
      responsavel: ($('cResponsavel') && $('cResponsavel').value || '').trim(),
      situacao: $('cSituacao') ? $('cSituacao').value : 'Pendente',
      observacoes: ($('cObs') && $('cObs').value || '').trim()
    };

    if (estado.editandoId) {
      const i = estado.clientes.findIndex((x) => x.id === estado.editandoId);
      if (i >= 0) {
        const anterior = estado.clientes[i];
        const atualizado = normalizarCliente(Object.assign({}, anterior, baseDados));

        if (anterior.data !== atualizado.data) {
          limparAlertasDoCliente(estado.editandoId);
          registrarHistorico(
            atualizado,
            'Reagendado de ' + formatarData(anterior.data) + ' para ' + formatarData(atualizado.data) +
              (motivoContato ? ' — Motivo: ' + motivoContato : ''),
            atualizado.responsavel
          );
        } else if (motivoContato) {
          registrarHistorico(atualizado, 'Contato: ' + motivoContato, atualizado.responsavel);
        } else if (anterior.situacao !== atualizado.situacao) {
          registrarHistorico(atualizado, 'Situação alterada para ' + atualizado.situacao, atualizado.responsavel);
        } else {
          registrarHistorico(atualizado, 'Cadastro atualizado', atualizado.responsavel);
        }

        estado.clientes[i] = atualizado;
      }
      aviso('Cadastro atualizado.');
    } else {
      const qtdParcelas = Math.max(1, Math.min(60, parseInt($('cQtdParcelas') && $('cQtdParcelas').value, 10) || 1));
      const intervalo = Math.max(1, Math.min(365, parseInt($('cIntervaloDias') && $('cIntervaloDias').value, 10) || 30));
      const dividir = $('cDividirValor') && $('cDividirValor').value === 'sim';
      const centavosPorParcela = dividir ? Math.floor(Math.round(valor * 100) / qtdParcelas) : 0;
      const parcelasComCentavoExtra = dividir ? Math.round(valor * 100) % qtdParcelas : 0;

      for (let p = 0; p < qtdParcelas; p++) {
        const dataParcela = adicionarDiasISO(data, p * intervalo);
        const valorParcela = dividir
          ? (centavosPorParcela + (p < parcelasComCentavoExtra ? 1 : 0)) / 100
          : valor;
        const sufixo = qtdParcelas > 1 ? ' (Parcela ' + (p + 1) + '/' + qtdParcelas + ')' : '';
        const novo = normalizarCliente(Object.assign({}, baseDados, {
          nome: nome + sufixo,
          data: dataParcela,
          valor: valorParcela
        }));
        registrarHistorico(
          novo,
          'Cadastro criado' + (motivoContato ? ' — ' + motivoContato : ''),
          novo.responsavel
        );
        estado.clientes.push(novo);
      }
      aviso(qtdParcelas > 1 ? qtdParcelas + ' parcelas cadastradas.' : 'Cliente cadastrado.');
    }

    salvarClientes();
    if ($('dlgCliente') && typeof $('dlgCliente').close === 'function') $('dlgCliente').close();
    atualizarTudo();
    verificarLembretes();
  }

  function duplicarCliente(id) {
    const origem = estado.clientes.find((x) => x.id === id);
    if (!origem) return;
    const copia = normalizarCliente(Object.assign({}, origem, {
      id: novoId(),
      nome: origem.nome + ' (Cópia)',
      situacao: 'Pendente',
      historico: []
    }));
    registrarHistorico(copia, 'Duplicado a partir de ' + origem.nome, copia.responsavel);
    estado.clientes.push(copia);
    salvarClientes();
    atualizarTudo();
    aviso('Cadastro duplicado.');
  }

  function limparAlertasDoCliente(id) {
    Object.keys(estado.alertas).forEach((k) => {
      if (k.indexOf(id + '|') === 0) delete estado.alertas[k];
    });
    salvarAlertas();
  }

  function marcarRecebido(id) {
    const c = estado.clientes.find((x) => x.id === id);
    if (!c) return;
    c.situacao = 'Recebido';
    registrarHistorico(c, 'Marcado como recebido', c.responsavel);
    estado.selecionados.delete(id);
    salvarClientes();
    atualizarTudo();
    aviso('Pagamento de ' + c.nome + ' marcado como recebido.');
  }

  function cancelarCadastro(id) {
    const cliente = estado.clientes.find((item) => item.id === id);
    if (!cliente || cliente.situacao !== 'Pendente') return;
    if (!confirm('Cancelar o cadastro de ' + cliente.nome + '?')) return;
    cliente.situacao = 'Cancelado';
    registrarHistorico(cliente, 'Cadastro cancelado', cliente.responsavel);
    estado.selecionados.delete(id);
    salvarClientes();
    atualizarTudo();
    aviso('Cadastro de ' + cliente.nome + ' cancelado.');
  }

  function marcarSelecionadosRecebidos() {
    if (!estado.selecionados.size) return;
    let alterados = 0;
    estado.clientes.forEach((c) => {
      if (estado.selecionados.has(c.id) && c.situacao !== 'Recebido') {
        c.situacao = 'Recebido';
        registrarHistorico(c, 'Marcado como recebido em lote', c.responsavel);
        alterados++;
      }
    });
    estado.selecionados.clear();
    if ($('chkTodos')) $('chkTodos').checked = false;
    salvarClientes();
    atualizarTudo();
    aviso(alterados + ' cadastro(s) marcado(s) como recebido.');
  }

  function excluirCliente(id) {
    const c = estado.clientes.find((x) => x.id === id);
    if (!c) return;
    registrarHistorico(c, 'Enviado para a lixeira', c.responsavel);
    estado.clientes = estado.clientes.filter((x) => x.id !== id);
    estado.lixeira.unshift(c);
    estado.selecionados.delete(id);
    limparAlertasDoCliente(id);
    salvarClientes();
    salvarLixeira();
    atualizarTudo();
    aviso('Cadastro enviado para a lixeira.');
  }

  function restaurarDaLixeira(id) {
    const item = estado.lixeira.find((x) => x.id === id);
    if (!item) return;
    estado.lixeira = estado.lixeira.filter((x) => x.id !== id);
    registrarHistorico(item, 'Restaurado da lixeira', item.responsavel);
    estado.clientes.push(normalizarCliente(item));
    salvarLixeira();
    salvarClientes();
    atualizarTudo();
    aviso('Cadastro restaurado.');
  }

  function apagarDefinitivoLixeira(id) {
    const item = estado.lixeira.find((cliente) => cliente.id === id);
    if (!item || !confirm('Apagar permanentemente o cadastro de ' + item.nome + '?')) return;
    estado.lixeira = estado.lixeira.filter((x) => x.id !== id);
    salvarLixeira();
    renderizarLixeira();
    aviso('Item removido permanentemente.');
  }

  function esvaziarLixeira() {
    if (!estado.lixeira.length) return;
    if (!confirm('Apagar permanentemente todos os ' + estado.lixeira.length + ' item(ns) da lixeira?')) return;
    estado.lixeira = [];
    salvarLixeira();
    renderizarLixeira();
    aviso('Lixeira esvaziada.');
  }

  /* ---------- 13. BACKUP (EXPORTAR / IMPORTAR JSON) ---------- */
  function exportarBackup() {
    const backup = {
      sistema: 'Revive Assessoria | Controle Financeiro',
      versao: 2,
      exportadoEm: new Date().toISOString(),
      clientes: estado.clientes,
      lixeira: estado.lixeira,
      categorias: estado.categorias,
      alertas: estado.alertas
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'revive-backup-' + hojeISO() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    gravarStorage(CHAVES.ultimoBackup, new Date().toISOString());
    renderizarInfoBackup();
    aviso('Backup exportado.');
  }

  function importarBackup(arquivo) {
    if (!arquivo) return;
    const leitor = new FileReader();
    leitor.onload = () => {
      let dados;
      try {
        dados = JSON.parse(leitor.result);
      } catch (e) {
        aviso('Arquivo inválido: não é um JSON legível.');
        return;
      }
      if (!dados || !Array.isArray(dados.clientes)) {
        aviso('Arquivo inválido: não parece um backup deste sistema.');
        return;
      }
      const clientesOriginais = dados.clientes;
      const novos = clientesOriginais.map(normalizarCliente).filter((cliente) => cliente.nome && dataValida(cliente.data));
      const lixeiraOriginal = Array.isArray(dados.lixeira) ? dados.lixeira : [];
      const novaLixeira = lixeiraOriginal.map(normalizarCliente).filter((cliente) => cliente.nome && dataValida(cliente.data));
      const rejeitados = (clientesOriginais.length - novos.length) + (lixeiraOriginal.length - novaLixeira.length);
      if (clientesOriginais.length > 0 && novos.length === 0) {
        aviso('Importação interrompida: nenhum cadastro válido foi encontrado; os dados atuais foram mantidos.');
        return;
      }
      const ok = confirm(
        'Importar este backup vai SUBSTITUIR os dados atuais.\n\n' +
        'Atuais: ' + estado.clientes.length + ' cadastro(s)\n' +
        'Válidos no arquivo: ' + novos.length + ' cadastro(s) e ' + novaLixeira.length + ' item(ns) na lixeira\n' +
        'Inválidos que serão ignorados: ' + rejeitados + '\n\n' +
        'Recomendamos exportar um backup antes. Deseja continuar?'
      );
      if (!ok) { aviso('Importação cancelada. Nada foi alterado.'); return; }

      estado.clientes = novos;
      estado.lixeira = novaLixeira;
      estado.categorias = (Array.isArray(dados.categorias) && dados.categorias.length)
        ? dados.categorias.map(String) : CATEGORIAS_INICIAIS.slice();
      estado.clientes.forEach((c) => garantirCategoria(c.processo));
      estado.alertas = (dados.alertas && typeof dados.alertas === 'object' && !Array.isArray(dados.alertas)) ? dados.alertas : {};

      salvarClientes();
      salvarLixeira();
      salvarCategorias();
      salvarAlertas();
      preencherCategorias();
      atualizarTudo();
      verificarLembretes();
      aviso('Backup importado com sucesso.');
    };
    leitor.onerror = () => aviso('Não foi possível ler o arquivo.');
    leitor.readAsText(arquivo);
  }

  function renderizarInfoBackup() {
    const el = $('infoBackup');
    if (!el) return;
    const ultimo = lerStorage(CHAVES.ultimoBackup, null);
    if (!ultimo) {
      el.textContent = 'Nenhum backup exportado ainda.';
      el.className = 'info-backup alerta';
      return;
    }
    const d = new Date(ultimo);
    const dias = Math.floor((Date.now() - d.getTime()) / 86400000);
    el.textContent = 'Último backup: ' + d.toLocaleDateString('pt-BR') + ' às ' +
      d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    el.className = 'info-backup' + (dias >= DIAS_ALERTA_BACKUP ? ' alerta' : '');
    if (dias >= DIAS_ALERTA_BACKUP) el.textContent += ' — faça um novo backup.';
  }

  function renderizarStatusSincronizacao() {
    const elemento = $('statusSincronizacao');
    if (!elemento) return;
    const data = new Date(estado.atualizadoEm);
    elemento.textContent = Number.isNaN(data.getTime())
      ? 'Horário da última atualização indisponível.'
      : 'Última atualização dos dados: ' + data.toLocaleString('pt-BR');
  }

  /* ---------- 14. MENSAGENS RÁPIDAS E CPF ---------- */
  function aviso(texto) {
    const container = $('toasts');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = texto;
    container.appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }

  async function copiarContato(id, tipo) {
    const cliente = estado.clientes.find((item) => item.id === id);
    const valor = cliente && cliente[tipo];
    if (!valor) return;
    try {
      await navigator.clipboard.writeText(valor);
      aviso((tipo === 'cpf' ? 'CPF' : 'Telefone') + ' copiado.');
    } catch (erro) {
      console.warn('Não foi possível acessar a área de transferência:', erro);
      aviso('Não foi possível copiar. Verifique a permissão do navegador.');
    }
  }

  function formatarEValidarCpf() {
    const campo = $('cCpf');
    const msg = $('msgCpf');
    if (!campo) return;
    const d = somenteDigitos(campo.value);
    if (d.length === 11) {
      campo.value = d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9);
    }
    if (!msg) return;
    if (!d) {
      msg.textContent = '';
    } else if (cpfValido(d)) {
      msg.textContent = 'CPF válido';
      msg.style.color = 'var(--verde)';
    } else {
      msg.textContent = 'CPF inválido';
      msg.style.color = 'var(--vermelho)';
    }
  }

  /* ---------- 15. EVENTOS E INICIALIZAÇÃO ---------- */
  function ligarEventos() {
    if ($('formLogin')) {
      $('formLogin').addEventListener('submit', async (evento) => {
        evento.preventDefault();
        const erro = $('erroLogin');
        const botao = $('btnEntrar');
        if (erro) erro.hidden = true;
        if (botao) botao.disabled = true;
        try {
          const resultado = await requisicaoApi('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: $('loginEmail').value, password: $('loginSenha').value })
          });
          document.body.classList.add('autenticado');
          if ($('usuarioAtual')) $('usuarioAtual').textContent = resultado.user.email;
          definirPerfilUsuario(resultado.user.role);
          $('loginSenha').value = '';
          await iniciarAplicacao();
        } catch (e) {
          if (erro) { erro.textContent = e.message; erro.hidden = false; }
        } finally {
          if (botao) botao.disabled = false;
        }
      });
    }

    if ($('btnSair')) {
      $('btnSair').addEventListener('click', async () => {
        try { await requisicaoApi('/api/auth/logout', { method: 'POST' }); }
        catch (e) { console.warn('Não foi possível encerrar a sessão no servidor:', e); }
        window.location.reload();
      });
    }

    if ($('btnGerenciarUsuarios')) {
      $('btnGerenciarUsuarios').addEventListener('click', async () => {
        if (estado.usuarioRole !== 'admin') return;
        if ($('erroUsuarios')) $('erroUsuarios').hidden = true;
        if ($('dlgUsuarios') && typeof $('dlgUsuarios').showModal === 'function') $('dlgUsuarios').showModal();
        await carregarUsuarios();
      });
    }
    if ($('btnFecharUsuarios')) {
      $('btnFecharUsuarios').addEventListener('click', () => {
        if ($('dlgUsuarios')) $('dlgUsuarios').close();
      });
    }
    if ($('formCriarUsuario')) $('formCriarUsuario').addEventListener('submit', criarUsuario);

    if ($('btnTema')) {
      $('btnTema').addEventListener('click', () => {
        const atual = document.documentElement.getAttribute('data-tema');
        aplicarTema(atual === 'escuro' ? 'claro' : 'escuro');
      });
    }

    if ($('btnNovoCliente')) $('btnNovoCliente').addEventListener('click', () => abrirFormulario(null));
    if ($('btnCancelarCliente')) {
      $('btnCancelarCliente').addEventListener('click', () => {
        if ($('dlgCliente') && typeof $('dlgCliente').close === 'function') $('dlgCliente').close();
      });
    }
    if ($('formCliente')) $('formCliente').addEventListener('submit', salvarCliente);
    if ($('cCpf')) $('cCpf').addEventListener('blur', formatarEValidarCpf);

    if ($('btnNovaCategoria')) {
      $('btnNovaCategoria').addEventListener('click', () => {
        if ($('formCategoria')) $('formCategoria').reset();
        if ($('erroCategoria')) $('erroCategoria').hidden = true;
        if ($('dlgCategoria') && typeof $('dlgCategoria').showModal === 'function') $('dlgCategoria').showModal();
        if ($('catNome')) $('catNome').focus();
      });
    }
    if ($('btnCancelarCategoria')) {
      $('btnCancelarCategoria').addEventListener('click', () => {
        if ($('dlgCategoria') && typeof $('dlgCategoria').close === 'function') $('dlgCategoria').close();
      });
    }
    if ($('formCategoria')) $('formCategoria').addEventListener('submit', adicionarCategoria);

    if ($('fMesRelatorio')) {
      $('fMesRelatorio').addEventListener('change', (e) => {
        estado.mesRelatorio = e.target.value || mesAtualISO();
        renderizarRelatorioCalendarioEGrafico();
      });
    }
    if ($('calendarioGrid')) {
      $('calendarioGrid').addEventListener('click', (evento) => {
        const botaoDia = evento.target.closest('button.cal-dia[data-data]');
        if (!botaoDia) return;
        if ($('fDataInicial')) $('fDataInicial').value = botaoDia.dataset.data;
        if ($('fDataFinal')) $('fDataFinal').value = botaoDia.dataset.data;
        if ($('fPeriodo')) $('fPeriodo').value = '';
        renderizarLista();
        if ($('lista')) $('lista').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    if ($('btnExportarCsv')) $('btnExportarCsv').addEventListener('click', exportarCsv);
    if ($('btnImprimirRelatorio')) $('btnImprimirRelatorio').addEventListener('click', imprimirRelatorioMensal);
    window.addEventListener('afterprint', () => document.body.classList.remove('imprimir-relatorio-mensal'));

    ['fBusca', 'fProcesso', 'fSituacao', 'fResponsavel', 'fPeriodo', 'fDataInicial', 'fDataFinal'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', renderizarLista);
      el.addEventListener('change', renderizarLista);
    });

    if ($('btnLimparFiltros')) {
      $('btnLimparFiltros').addEventListener('click', () => {
        ['fBusca', 'fProcesso', 'fSituacao', 'fResponsavel', 'fPeriodo', 'fDataInicial', 'fDataFinal'].forEach((id) => {
          if ($(id)) $(id).value = '';
        });
        renderizarLista();
      });
    }

    if ($('fOrdenacao')) {
      $('fOrdenacao').addEventListener('change', (evento) => {
        estado.ordenarPor = ['data', 'nome', 'valor'].includes(evento.target.value) ? evento.target.value : 'data';
        renderizarLista();
      });
    }

    if ($('btnOrdem')) {
      $('btnOrdem').addEventListener('click', () => {
        estado.ordemAsc = !estado.ordemAsc;
        $('btnOrdem').textContent = 'Ordem ' + (estado.ordemAsc ? 'crescente' : 'decrescente');
        renderizarLista();
      });
    }

    if ($('chkTodos')) {
      $('chkTodos').addEventListener('change', (e) => {
        const checked = e.target.checked;
        document.querySelectorAll('.chk-linha').forEach((chk) => {
          chk.checked = checked;
          const id = chk.getAttribute('data-id');
          if (!id) return;
          if (checked) estado.selecionados.add(id);
          else estado.selecionados.delete(id);
        });
        atualizarBarraLote();
      });
    }

    if ($('corpoTabela')) {
      $('corpoTabela').addEventListener('change', (e) => {
        const chk = e.target.closest('.chk-linha');
        if (!chk) return;
        const id = chk.getAttribute('data-id');
        if (!id) return;
        if (chk.checked) estado.selecionados.add(id);
        else estado.selecionados.delete(id);
        atualizarBarraLote();
      });

      $('corpoTabela').addEventListener('click', (e) => {
        const botaoCopiar = e.target.closest('button[data-copiar]');
        if (botaoCopiar) {
          copiarContato(botaoCopiar.getAttribute('data-id'), botaoCopiar.getAttribute('data-copiar'));
          return;
        }
        const btn = e.target.closest('button[data-acao]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const acao = btn.getAttribute('data-acao');
        if (acao === 'editar') abrirFormulario(id);
        else if (acao === 'receber') marcarRecebido(id);
        else if (acao === 'cancelar') cancelarCadastro(id);
        else if (acao === 'duplicar') duplicarCliente(id);
        else if (acao === 'excluir') excluirCliente(id);
      });
    }

    if ($('btnReceberSelecionados')) {
      $('btnReceberSelecionados').addEventListener('click', marcarSelecionadosRecebidos);
    }
    if ($('btnLimparSelecao')) {
      $('btnLimparSelecao').addEventListener('click', () => {
        estado.selecionados.clear();
        if ($('chkTodos')) $('chkTodos').checked = false;
        renderizarLista();
      });
    }

    if ($('listaLixeira')) {
      $('listaLixeira').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-lixeira]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const acao = btn.getAttribute('data-lixeira');
        if (acao === 'restaurar') restaurarDaLixeira(id);
        else if (acao === 'apagar') apagarDefinitivoLixeira(id);
      });
    }
    if ($('btnLimparLixeira')) $('btnLimparLixeira').addEventListener('click', esvaziarLixeira);

    if ($('btnExportar')) $('btnExportar').addEventListener('click', exportarBackup);
    if ($('btnImportar') && $('arquivoImportar')) {
      $('btnImportar').addEventListener('click', () => $('arquivoImportar').click());
      $('arquivoImportar').addEventListener('change', (e) => {
        importarBackup(e.target.files[0]);
        e.target.value = '';
      });
    }

    if ($('btnNotificacoes')) $('btnNotificacoes').addEventListener('click', pedirPermissao);
    document.addEventListener('click', pedirPermissao, { once: true });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        estado.diaAtual = hojeISO();
        atualizarTudo();
        verificarLembretes();
      }
    });
  }

  async function iniciarAplicacao() {
    try {
      await carregarDados();
      aplicarTema(lerStorage(CHAVES.tema, 'claro'));
      estado.mesRelatorio = mesAtualISO();
      preencherCategorias();
      atualizarBotaoNotificacoes();
      renderizarInfoBackup();
      estado.diaAtual = hojeISO();
      atualizarTudo();
      verificarLembretes();
      if (!sincronizacaoConfigurada) {
        sincronizacaoConfigurada = true;
        setInterval(() => {
          if (estado.diaAtual !== hojeISO()) {
            estado.diaAtual = hojeISO();
            atualizarTudo();
          }
          verificarLembretes();
          sincronizarSeAtualizado();
        }, INTERVALO_VERIFICACAO_MS);
      }
    } catch (e) {
      console.error('Erro ao carregar dados compartilhados:', e);
      document.body.classList.remove('autenticado');
      const erro = $('erroLogin');
      if (erro) { erro.textContent = e.message; erro.hidden = false; }
    }
  }

  async function iniciar() {
    ligarEventos();
    try {
      const sessao = await requisicaoApi('/api/auth/me');
      document.body.classList.add('autenticado');
      if ($('usuarioAtual')) $('usuarioAtual').textContent = sessao.user.email;
      definirPerfilUsuario(sessao.user.role);
      await iniciarAplicacao();
    } catch (e) {
      if (e.status !== 401) {
        console.error('Erro ao verificar a sessão:', e);
        const erro = $('erroLogin');
        if (erro) { erro.textContent = e.message; erro.hidden = false; }
      }
    }
  }

  function definirPerfilUsuario(perfil) {
    estado.usuarioRole = perfil === 'admin' ? 'admin' : 'user';
    if ($('btnGerenciarUsuarios')) $('btnGerenciarUsuarios').hidden = estado.usuarioRole !== 'admin';
  }

  async function carregarUsuarios() {
    try {
      const usuarios = await requisicaoApi('/api/users');
      if (!$('listaUsuarios')) return;
      $('listaUsuarios').innerHTML = usuarios.map((usuario) =>
        '<li><strong>' + esc(usuario.email) + '</strong> — ' +
        (usuario.role === 'admin' ? 'Administrador' : 'Usuário') +
        ' — criado em ' + esc(new Date(usuario.createdAt).toLocaleDateString('pt-BR')) + '</li>'
      ).join('') || '<li>Nenhuma conta encontrada.</li>';
    } catch (erro) {
      if ($('erroUsuarios')) {
        $('erroUsuarios').textContent = erro.message;
        $('erroUsuarios').hidden = false;
      }
    }
  }

  async function criarUsuario(evento) {
    evento.preventDefault();
    if (estado.usuarioRole !== 'admin') return;
    const botao = $('btnCriarUsuario');
    const erro = $('erroUsuarios');
    if (erro) erro.hidden = true;
    if (botao) botao.disabled = true;
    try {
      await requisicaoApi('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: $('novoUsuarioEmail').value,
          password: $('novoUsuarioSenha').value,
          role: $('novoUsuarioPerfil').value
        })
      });
      $('formCriarUsuario').reset();
      await carregarUsuarios();
      aviso('Conta criada com sucesso.');
    } catch (e) {
      if (erro) { erro.textContent = e.message; erro.hidden = false; }
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();