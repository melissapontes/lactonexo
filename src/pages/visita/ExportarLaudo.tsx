import { useEffect, useRef, useState } from 'react';
import { APP } from '../../config/app';
import { formatarData } from '../../lib/datas';
import { baixar, linkEmail, linkWhatsApp, podeCompartilharArquivo } from '../../lib/compartilhar';
import { gerarCsv, gerarXlsx, nomeArquivo, TIPO_CSV, TIPO_XLSX } from '../../lib/planilha';
import { abasDaVisita, linhasLaudo } from '../../modules/mastite/exportar';
import type { Laudo } from '../../modules/mastite/laudo';
import { salvar } from '../../sync/mutacoes';
import { textoErro } from '../../lib/mensagens';

type Canal = 'whatsapp' | 'email';
type Estado = '' | 'gerando' | 'baixado' | 'enviado' | 'anexar' | 'tocar';

/** Ações do laudo: enviar o PDF por WhatsApp ou e-mail, baixar o PDF e as planilhas. Tudo gerado no aparelho, sem internet. */
export function ExportarLaudo({ laudo }: { laudo: Laudo }) {
  const [estado, setEstado] = useState<Estado>('');
  const [canal, setCanal] = useState<Canal>('whatsapp');
  const [erro, setErro] = useState('');
  const p = laudo.propriedade;
  const base = ['Laudo', p?.nome ?? '', laudo.visita.data];
  const nomePdf = nomeArquivo(base, 'pdf');
  const assunto = `Laudo ${p?.nome ?? ''} ${formatarData(laudo.visita.data)}`.trim();
  const mensagem = `Olá${p?.proprietario_nome ? `, ${p.proprietario_nome}` : ''}. Segue o laudo da visita de ${formatarData(laudo.visita.data)} (${p?.nome ?? ''}), enviado pelo ${APP.nome}.`;

  // O PDF é preparado assim que o Resumo abre: no iPhone a folha de compartilhamento
  // só abre logo após o toque, então o arquivo precisa estar pronto.
  const pdfPronto = useRef<{ laudo: Laudo; pdf: Promise<Blob> } | null>(null);
  function pdf(): Promise<Blob> {
    if (pdfPronto.current?.laudo !== laudo) {
      const gerar = (async () => {
        // Carrega o gerador só quando precisa (deixa a abertura do app mais leve).
        const { gerarPdfLaudo, logoComoPng } = await import('../../modules/mastite/pdf');
        return gerarPdfLaudo(laudo, { logoPng: await logoComoPng() });
      })();
      gerar.catch(() => {
        if (pdfPronto.current?.pdf === gerar) pdfPronto.current = null;
      });
      pdfPronto.current = { laudo, pdf: gerar };
    }
    return pdfPronto.current.pdf;
  }
  useEffect(() => {
    const t = setTimeout(() => void pdf().catch(() => undefined), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laudo]);

  async function marcarEnviado() {
    if (laudo.visita.status !== 'laudo_enviado') await salvar('visita', { id: laudo.visita.id, status: 'laudo_enviado' });
  }

  function abrirCanal(c: Canal) {
    if (c === 'whatsapp') window.open(linkWhatsApp(mensagem, p?.proprietario_telefone), '_blank', 'noopener');
    else window.location.href = linkEmail(assunto, mensagem, p?.proprietario_email);
  }

  /** Abre a folha de compartilhamento com o PDF anexado. Retorna false se precisar de outro toque. */
  async function compartilhar(arquivo: File, c: Canal): Promise<boolean> {
    try {
      await navigator.share({ files: [arquivo], title: c === 'email' ? assunto : nomePdf, text: mensagem });
      await marcarEnviado();
      setEstado('enviado');
    } catch (e) {
      const nome = (e as DOMException).name;
      if (nome === 'NotAllowedError') return false;
      setEstado('');
      if (nome !== 'AbortError') setErro('Não foi possível abrir o envio. Tente de novo.');
    }
    return true;
  }

  async function enviar(c: Canal) {
    setErro('');
    setCanal(c);
    setEstado('gerando');
    try {
      const blob = await pdf();
      const arquivo = new File([blob], nomePdf, { type: blob.type || 'application/pdf' });
      if (podeCompartilharArquivo(arquivo)) {
        // Se o aparelho pedir, um segundo toque abre o envio.
        if (!(await compartilhar(arquivo, c))) setEstado('tocar');
        return;
      }
      // Sem folha de compartilhamento (ex.: computador): salva o PDF e abre o WhatsApp ou o e-mail.
      baixar(blob, nomePdf);
      abrirCanal(c);
      setEstado('anexar');
    } catch (e) {
      setErro(textoErro(e, 'Não foi possível gerar o PDF. Tente de novo.'));
      setEstado('');
    }
  }

  const gerando = estado === 'gerando';

  return (
    <section className="cartao" aria-labelledby="t-exportar">
      <h2 id="t-exportar">Laudo em PDF e planilhas</h2>
      <p className="suave" style={{ margin: '4px 0 0' }}>Enviar o laudo em PDF por:</p>
      <div className="form-linha" style={{ marginTop: 8 }}>
        <button type="button" className="botao botao-primario" disabled={gerando} aria-label="Enviar por WhatsApp" onClick={() => void enviar('whatsapp')}>
          {gerando && canal === 'whatsapp' ? 'Gerando…' : 'WhatsApp'}
        </button>
        <button type="button" className="botao botao-primario" disabled={gerando} aria-label="Enviar por e-mail" onClick={() => void enviar('email')}>
          {gerando && canal === 'email' ? 'Gerando…' : 'E-mail'}
        </button>
      </div>
      <div className="form-linha" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="botao"
          disabled={gerando}
          onClick={async () => {
            setErro('');
            try {
              baixar(await pdf(), nomePdf);
              setEstado('baixado');
            } catch (e) {
              setErro(textoErro(e, 'Não foi possível gerar o PDF. Tente de novo.'));
              setEstado('');
            }
          }}
        >
          Baixar PDF
        </button>
        <button type="button" className="botao" onClick={() => baixar(new Blob([gerarXlsx(abasDaVisita(laudo))], { type: TIPO_XLSX }), nomeArquivo(base, 'xlsx'))}>
          Excel
        </button>
        <button type="button" className="botao" onClick={() => baixar(new Blob([gerarCsv(linhasLaudo(laudo))], { type: TIPO_CSV }), nomeArquivo(base, 'csv'))}>
          CSV
        </button>
      </div>

      {estado === 'tocar' && (
        <div className="form-linha" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="botao botao-primario"
            onClick={async () => {
              const blob = await pdf();
              await compartilhar(new File([blob], nomePdf, { type: blob.type || 'application/pdf' }), canal);
            }}
          >
            PDF pronto, tocar para enviar
          </button>
        </div>
      )}
      {estado === 'enviado' && (
        <p className="suave" role="status" style={{ marginBottom: 0 }}>Laudo enviado. A visita foi marcada como "Laudo enviado".</p>
      )}
      {(estado === 'baixado' || estado === 'anexar') && (
        <div role="status" data-testid="aviso-baixado" style={{ marginTop: 10 }}>
          <p className="suave" style={{ margin: 0 }}>
            {estado === 'anexar'
              ? `PDF salvo no aparelho. Anexe o arquivo na ${canal === 'whatsapp' ? 'conversa do WhatsApp' : 'mensagem de e-mail'}.`
              : 'PDF salvo no aparelho.'}
          </p>
          {laudo.visita.status !== 'laudo_enviado' && (
            <div className="form-linha" style={{ marginTop: 8 }}>
              <button type="button" className="botao" onClick={() => void marcarEnviado().then(() => setEstado('enviado'))}>
                Marcar como enviado
              </button>
            </div>
          )}
        </div>
      )}
      {erro && <p className="mensagem-erro" role="alert">{erro}</p>}
      <p className="suave" style={{ fontSize: 'var(--fs-detalhe)', marginBottom: 0 }}>
        Excel traz o laudo, as Tabelas 1 a 3 e os antibiogramas em abas. CSV traz a tabela por animal e teto.
      </p>
    </section>
  );
}
