import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AtualizacaoSilenciosa } from './components/AtualizacaoSilenciosa';
import { BarraStatus } from './components/BarraStatus';
import { Onboarding } from './components/Onboarding';
import { DialogoConfirmar } from './components/Confirmar';
import { LimiteErro, TelaAviso, recarregarLimpo } from './components/ErroTela';
import { pedirPersistencia } from './lib/armazenamento';
import { iniciarGatilhos } from './sync/motor';
import { Configuracoes } from './pages/Configuracoes';
import { Inicio } from './pages/Inicio';
import { Propriedade } from './pages/Propriedade';
import { Animal } from './pages/Animal';
import { Visita } from './pages/visita/Visita';
import { AnimalVisita } from './pages/visita/AnimalVisita';
import { Laboratorio } from './pages/visita/Laboratorio';
import { Resumo } from './pages/visita/Resumo';
import { garantirCatalogo } from './modules/mastite/dados';
import { Entrar } from './pages/Entrar';
import { Conflitos } from './pages/Conflitos';
import { Painel } from './pages/Painel';
import { Creditos } from './pages/Creditos';
import { Avisos } from './pages/Avisos';
import { Perfil } from './pages/Perfil';
import { PrimeiraSenha } from './pages/PrimeiraSenha';
import { garantirRegras } from './modules/mastite/regras';
import { MODO_SERVIDOR, TEM_SERVIDOR, atualizarPerfil } from './sync/sessao';
import { transporteHttp } from './sync/http';
import { transporteSupabase } from './sync/supabase';
import { configurarTransporte } from './sync/transporte';
import { sincronizar } from './sync/motor';
import { useSessao } from './sync/useSessao';
import { enviarErros, registrarErro } from './lib/relatoErros';

export function App() {
  const sessao = useSessao();
  useEffect(() => {
    void pedirPersistencia();
    void garantirCatalogo();
    void garantirRegras();
    return iniciarGatilhos();
  }, []);
  useEffect(() => {
    // Com servidor configurado, sincroniza só com sessão; sem servidor, o app funciona só no aparelho.
    configurarTransporte(sessao ? (MODO_SERVIDOR === 'api' ? transporteHttp : MODO_SERVIDOR === 'supabase' ? transporteSupabase : null) : null);
    if (TEM_SERVIDOR && sessao) void sincronizar();
    if (MODO_SERVIDOR !== 'supabase' || !sessao) return;
    void enviarErros();
    const aoVoltarSinal = () => void enviarErros();
    window.addEventListener('online', aoVoltarSinal);
    return () => window.removeEventListener('online', aoVoltarSinal);
  }, [sessao]);

  // Perfil atualizado do servidor (professor, troca de senha pendente) ao abrir e quando volta o sinal.
  const usuarioId = sessao?.usuario.id;
  useEffect(() => {
    if (MODO_SERVIDOR !== 'supabase' || !usuarioId) return;
    const atualizar = () => void atualizarPerfil().catch(() => undefined);
    atualizar();
    window.addEventListener('online', atualizar);
    return () => window.removeEventListener('online', atualizar);
  }, [usuarioId]);

  if (TEM_SERVIDOR && sessao === undefined) return <Carregando />;

  return (
    <BrowserRouter>
      <Onboarding>
        {TEM_SERVIDOR && !sessao ? (
          <Entrar />
        ) : MODO_SERVIDOR === 'supabase' && sessao?.usuario.trocar_senha ? (
          <PrimeiraSenha />
        ) : (
          <>
        <BarraStatus />
        <AtualizacaoSilenciosa />
        <LimiteErroDaRota>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/configuracoes" element={<Configuracoes />} />
          <Route path="/propriedades/:id" element={<Propriedade />} />
          <Route path="/propriedades/:id/painel" element={<Painel />} />
          <Route path="/animais/:id" element={<Animal />} />
          <Route path="/visitas/:id" element={<Visita />} />
          <Route path="/visitas/:id/animal/:va" element={<AnimalVisita />} />
          <Route path="/visitas/:id/laboratorio" element={<Laboratorio />} />
          <Route path="/visitas/:id/resumo" element={<Resumo />} />
          <Route path="/avisos" element={<Avisos />} />
          <Route path="/creditos" element={<Creditos />} />
          <Route path="/perfil" element={<Perfil />} />
          <Route path="/conflitos" element={<Conflitos />} />
          <Route path="*" element={<Inicio />} />
        </Routes>
        </LimiteErroDaRota>
          </>
        )}
      </Onboarding>
      <DialogoConfirmar />
    </BrowserRouter>
  );
}

/** Enquanto lê a sessão do aparelho: logo do app, nunca tela branca. Se demorar, oferece tentar de novo. */
function Carregando() {
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setDemorou(true);
      registrarErro(new Error('Sessão não carregou em 8 s (banco do aparelho não respondeu)'));
    }, 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    <TelaAviso carregando>
      <p className="suave" style={{ margin: 0 }}>Abrindo…</p>
      {demorou && (
        <button type="button" className="botao botao-primario" style={{ width: '100%' }} onClick={() => void recarregarLimpo()}>
          Tentar de novo
        </button>
      )}
    </TelaAviso>
  );
}

/** Erro numa tela não derruba o app: mostra a tela de erro e volta ao normal ao trocar de tela. */
function LimiteErroDaRota({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <LimiteErro key={pathname}>{children}</LimiteErro>;
}
