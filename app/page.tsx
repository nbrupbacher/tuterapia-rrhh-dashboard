'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabase } from '@/lib/supabase';
import { cumpleModalidad, normalizarTexto, type Ubicacion } from '@/lib/ubicaciones';
import { Header } from '@/components/Header';
import { KpiSections } from '@/components/KpiSection';
import { KpiDeltas } from '@/components/KpiDeltas';
import { TableTabs } from '@/components/TableTabs';
import { TableFilters, type FilterState } from '@/components/TableFilters';
import { DashboardTable } from '@/components/DashboardTable';
import { TherapistModal } from '@/components/TherapistModal';
import { ProgressView } from '@/components/ProgressView';
import { GrowthView } from '@/components/GrowthView';
import { IntervenidosView } from '@/components/IntervenidosView';
import { NovedadesTicker } from '@/components/NovedadesTicker';
import { EnVivoView } from '@/components/EnVivoView';
// La solapa vieja (components/ReclutamientoView.tsx) queda en el repo como
// vuelta atrás: para volver, se cambia este import y el render de 'reclu'.
import { Tablero as ReclutamientoTablero } from '@/components/reclutamiento/Tablero';
import { segmento } from '@/lib/helpers';
import { fetchActiveInterventions } from '@/lib/interventions';
import type { AccionId, SituacionId } from '@/lib/constants-matrix';
import type {
  View, PaisFilter, TabKey, TherapistView,
  TherapistRow, TherapistStateRow, MonthlyMetricsRow, Intervention,
} from '@/lib/types';

interface PrevStats {
  scoreAvg: number | null;
  ganTotal: number | null;
  spAvgMes: number | null;
  pacAvg: number | null;
}

type PrevStatsByPais = Record<PaisFilter, PrevStats>;
const EMPTY_PREV_STATS: PrevStats = { scoreAvg: null, ganTotal: null, spAvgMes: null, pacAvg: null };

export default function DashboardPage() {
  const router = useRouter();
  const supabase = getSupabase();

  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);
  const [therapists, setTherapists] = useState<TherapistView[]>([]);
  const [currentMonth, setCurrentMonth] = useState<string>('—');
  const [prevStatsByPais, setPrevStatsByPais] = useState<PrevStatsByPais>({
    T: EMPTY_PREV_STATS, AR: EMPTY_PREV_STATS, UY: EMPTY_PREV_STATS,
  });
  const [selectedTherapist, setSelectedTherapist] = useState<TherapistView | null>(null);

  const [view, setView] = useState<View>('pred');
  // La solapa Reclutamiento guarda su lugar en la dirección (#reclu/...): al
  // recargar se vuelve ahí, no a Predicción.
  const estuvoEnReclu = useRef(false);
  useEffect(() => {
    if (window.location.hash.startsWith('#reclu')) setView('reclu');
  }, []);
  useEffect(() => {
    // Solo al salir de Reclutamiento: en la primera vuelta view todavía es
    // 'pred' y borraría el lugar antes de leerlo.
    if (view === 'reclu') estuvoEnReclu.current = true;
    else if (estuvoEnReclu.current && window.location.hash.startsWith('#reclu')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, [view]);
  const [pais, setPais] = useState<PaisFilter>('T');
  const [tab, setTab] = useState<TabKey>('T');
  // FilterState NUEVO: accion + situacion (no más accionable/senal)
  const [filters, setFilters] = useState<FilterState>({
    search: '', accion: '', situacion: '', segmento: '', tendencia: '', cuadrante: '', ubicacion: '', modalidad: '',
  });
  // Ubicación y modalidad de la plataforma (app/api/talent/ubicaciones). Si
  // falla, la Matrix anda igual sin esos filtros.
  const [ubicaciones, setUbicaciones] = useState<Record<string, Ubicacion>>({});

  useEffect(() => {
    let mounted = true;
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!mounted) return;
      if (!session) { router.replace('/login'); return; }
      setUserEmail(session.user.email);
      fetch('/api/talent/ubicaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jwt: session.access_token }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (mounted && j?.porId) setUbicaciones(j.porId); })
        .catch(() => {});

      const { data: months } = await supabase
        .from('therapist_state')
        .select('month')
        .order('month', { ascending: false });
      const uniqueMonths = Array.from(new Set((months || []).map((m: any) => m.month))) as string[];
      if (!uniqueMonths.length) { setLoading(false); return; }

      const latestMonth = uniqueMonths[0];
      const prevMonth = uniqueMonths[1] || null;
      setCurrentMonth(latestMonth);

      const { data: thRows } = await supabase.from('therapists').select('*').eq('activo', true).limit(2000);

      // State mes actual
      const { data: stateRows } = await supabase.from('therapist_state').select('*').eq('month', latestMonth).limit(2000);
      // State mes anterior (para deltas)
      let prevStateRows: { therapist_id: string; score: number | null; gan_mes: number | null; ses_paciente_3m: number | null }[] = [];
      if (prevMonth) {
        const { data } = await supabase
          .from('therapist_state')
          .select('therapist_id, score, gan_mes, ses_paciente_3m')
          .eq('month', prevMonth)
          .limit(2000);
        prevStateRows = (data || []) as typeof prevStateRows;
      }
      const monthsToFetch = prevMonth ? [latestMonth, prevMonth] : [latestMonth];
      const { data: metricsRows } = await supabase.from('monthly_metrics').select('*').in('month', monthsToFetch).limit(5000);

      if (!mounted) return;

      // PrevStats por país (sin cambios respecto al PR2)
      if (prevStateRows.length > 0 && thRows) {
        const paisMap = new Map<string, 'AR' | 'UY'>(
          (thRows as TherapistRow[]).map(t => [t.id, t.pais])
        );
        const prevMetricsList = (metricsRows || []).filter((m: MonthlyMetricsRow) => m.month === prevMonth);

        function computeFor(filter: PaisFilter): PrevStats {
          const ps = prevStateRows.filter((r: any) =>
            filter === 'T' || paisMap.get(r.therapist_id) === filter
          );
          const pm = prevMetricsList.filter((m: MonthlyMetricsRow) =>
            filter === 'T' || paisMap.get(m.therapist_id) === filter
          );
          if (!ps.length) return EMPTY_PREV_STATS;
          const scoreAvg = ps.reduce((s, r: any) => s + (Number(r.score) || 0), 0) / ps.length;
          const ganTotal = ps.reduce((s, r: any) => s + (Number(r.gan_mes) || 0), 0);
          const totSes = pm.reduce((s, m) => s + (Number(m.sesiones_totales) || 0), 0);
          const totPac = pm.reduce((s, m) => s + (Number(m.pacientes_unicos) || 0), 0);
          const spAvgMes = totPac > 0 ? totSes / totPac : null;
          const pacAvg = ps.length > 0 ? totPac / ps.length : null;
          return { scoreAvg, ganTotal, spAvgMes, pacAvg };
        }

        setPrevStatsByPais({
          T: computeFor('T'),
          AR: computeFor('AR'),
          UY: computeFor('UY'),
        });
      }

      // Último día del mes analizado, en UTC para alinear con las fechas del
      // CSV (que se parsean como YYYY-MM-DD, medianoche UTC).
      const [lmY, lmM] = latestMonth.split('-').map(Number);
      const cierreMesMs = Date.UTC(lmY, lmM, 0);

      const stateMap = new Map<string, TherapistStateRow>(
        (stateRows || []).map((s: TherapistStateRow) => [s.therapist_id, s])
      );
      const metricsCurrent = new Map<string, MonthlyMetricsRow>();
      const metricsPrev = new Map<string, MonthlyMetricsRow>();
      (metricsRows || []).forEach((m: MonthlyMetricsRow) => {
        if (m.month === latestMonth) metricsCurrent.set(m.therapist_id, m);
        else if (m.month === prevMonth) metricsPrev.set(m.therapist_id, m);
      });

      // Fetch active interventions
      const activeInterventions = await fetchActiveInterventions(latestMonth);
      // Fetch therapist IDs that have at least one nota
      const { data: notasRows } = await supabase
        .from('therapist_actions')
        .select('therapist_id')
        .eq('tipo', 'nota');
      const notasSet = new Set<string>((notasRows || []).map((n: any) => n.therapist_id as string));
      const interventionMap = new Map<string, Intervention>(
        activeInterventions.map(iv => [iv.therapist_id, iv])
      );

      const merged: TherapistView[] = (thRows || []).map((t: TherapistRow) => {
        const st = stateMap.get(t.id);
        const mt = metricsCurrent.get(t.id);
        const mp = metricsPrev.get(t.id);
        // Antigüedad al cierre del mes analizado, no a hoy. Con Date.now() el
        // badge de segmento seguía corriendo mientras el resto de la fila
        // quedaba congelado en el mes, y se veían filas contradictorias como
        // "Ventana 45-55" junto a "Junior".
        const inicioDate = t.inicio ? new Date(t.inicio) : null;
        const dias = inicioDate
          ? Math.floor((cierreMesMs - inicioDate.getTime()) / (1000 * 60 * 60 * 24))
          : 0;

        const iv = interventionMap.get(t.id) || null;
        const scoreNow = st?.score || 0;
        let evolucion: 'mejoro' | 'igual' | 'empeoro' | null = null;
        if (iv && iv.score_at_intervention != null && iv.marked_in_month !== latestMonth) {
          const diff = scoreNow - iv.score_at_intervention;
          if (diff >= 5) evolucion = 'mejoro';
          else if (diff <= -5) evolucion = 'empeoro';
          else evolucion = 'igual';
        }

        const rawAccion = (st?.accion as AccionId) || 'continua';
        const accion: TherapistView['accion'] = iv && (rawAccion === 'meet' || rawAccion === 'whatsapp')
          ? (iv.type === 'meet' ? 'meet_hecha' : 'whatsapp_hecha')
          : rawAccion;

        return {
          id: t.id, nombre: t.nombre, pais: t.pais, email: t.email,
          telefono: t.telefono,
          corriente: t.corriente, inicio: t.inicio, dias, activo: t.activo,
          regTotalHist: t.registros_totales_hist || 0,
          sesionesHist: t.sesiones_totales_hist || 0,
          pacientesHist: t.pacientes_unicos_hist || 0,
          pctCaida1ra: t.pct_caida_1ra_sesion != null ? Number(t.pct_caida_1ra_sesion) : null,
          pacientes1raSesion: t.pacientes_1ra_sesion ?? null,
          pacientesSin2da: t.pacientes_sin_2da ?? null,
          primeraSesionMonth: t.primera_sesion_month ?? null,
          score: scoreNow,
          zona: st?.zona || 'Rojo',
          cuadrante: st?.cuadrante || 'D',
          tendencia: st?.tendencia || 'sin actividad',
          // NUEVOS campos Matrix
          situaciones: (st?.situaciones as SituacionId[]) || [],
          accion,
          accionesPendientes: (st?.acciones_pendientes as any) || [],
          mesesEnSituacion: (st?.meses_en_situacion as Record<string, number>) || {},
          // Métricas
          sesPaciente3m: Number(st?.ses_paciente_3m || 0),
          ganMes: Number(st?.gan_mes || 0),
          // Nunca negativo: una última sesión posterior al cierre del mes
          // significa que está activo (0 días), no "-1 día".
          diasSinSesion: st?.dias_sin_sesion != null ? Math.max(0, st.dias_sin_sesion) : null,
          videollamada: st?.videollamada || false,
          tasaCancelMes: st?.tasa_cancel != null ? Number(st.tasa_cancel) : null,
          reg3m: st?.reg_3m != null ? Number(st.reg_3m) : null,
          sesMes: mt?.sesiones_totales ?? null,
          pacMes: mt?.pacientes_unicos ?? null,
          regMes: mt?.registros_mes ?? null,
          hs: mt?.hs_disponibles || 0,
          ultimaSesion: mt?.ultima_sesion || null,
          pacAnt: mp?.pacientes_unicos ?? null,
          sesAnt: mp?.sesiones_totales ?? null,
          regAnt: mp?.registros_mes ?? null,
          intervencion: iv,
          evolucion,
          hasNotas: notasSet.has(t.id),
        };
      });
      setTherapists(merged);
      setLoading(false);
    }
    init();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e: any, session: any) => {
      if (!session) router.replace('/login');
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [router, supabase, reloadKey]);

  const handleLogout = useCallback(async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  }, [router, supabase]);

  function clearAllFilters() {
    setFilters({
      search: filters.search,
      accion: '', situacion: '', segmento: '', tendencia: '', cuadrante: '', ubicacion: '', modalidad: '',
    });
    setTab('T');
  }

  const filtered = useMemo(() => {
    return therapists
      .filter((r) => pais === 'T' || r.pais === pais)
      .filter((r) => {
        // Tabs (mutuamente exclusivos)
        const sits = r.situaciones || [];

        if (tab === 'CRIT') {
          // Excluir intervenidos del tab Críticas
          if (r.intervencion) return false;
          // Críticas: rojas (en_abandono, sin_actividad_sostenida) + naranjas (los 3 naranja)
          const criticas = ['en_abandono','sin_actividad_sostenida','pierde_pacientes_netos','recibe_no_convierte','alerta_arranque'];
          if (!sits.some(s => criticas.includes(s))) return false;
        }
        if (tab === 'V45') {
          const v45 = ['ventana_45_55_viene_bien','ventana_45_55_poca_actividad','ventana_45_55_sin_actividad'];
          if (!sits.some(s => v45.includes(s))) return false;
        }
        if (tab === 'DEST' && r.accion !== 'destacado') return false;
        if (tab === 'NUE' && segmento(r.dias) !== 'Nuevo') return false;

        // Filtros del select
        if (filters.search && !r.nombre.toLowerCase().includes(filters.search.toLowerCase())) return false;
        if (filters.accion && r.accion !== filters.accion) return false;
        if (filters.situacion && !sits.includes(filters.situacion as SituacionId)) return false;
        if (filters.segmento && segmento(r.dias) !== filters.segmento) return false;
        if (filters.tendencia && r.tendencia !== filters.tendencia) return false;
        if (filters.cuadrante && r.cuadrante !== filters.cuadrante) return false;
        if (filters.ubicacion || filters.modalidad) {
          const u = ubicaciones[r.id];
          if (filters.ubicacion && !normalizarTexto(u?.zonas.join(' ')).includes(normalizarTexto(filters.ubicacion))) return false;
          if (!cumpleModalidad(u?.modalidad, filters.modalidad)) return false;
        }
        return true;
      });
  }, [therapists, pais, tab, filters, ubicaciones]);

  function handleKpiClick(filter: { accion?: AccionId; tab?: string }) {
    setFilters({
      search: filters.search,
      accion: filter.accion || '',
      situacion: '', segmento: '', tendencia: '', cuadrante: '', ubicacion: '', modalidad: '',
    });
    setTab(filter.tab ? (filter.tab as TabKey) : 'T');
  }

  const hayFiltrosActivos = useMemo(() => {
    return (
      tab !== 'T' ||
      filters.accion !== '' ||
      filters.situacion !== '' ||
      filters.segmento !== '' ||
      filters.tendencia !== '' ||
      filters.cuadrante !== '' ||
      filters.ubicacion !== '' ||
      filters.modalidad !== ''
    );
  }, [tab, filters]);

  if (loading) return <div className="loading-wrap">Cargando…</div>;

  return (
    <>
      <Header
        view={view} setView={setView}
        pais={pais} setPais={setPais}
        mesActual={currentMonth}
        userEmail={userEmail}
        onLogout={handleLogout}
      />
      <div className="main">
        {/* En vivo va antes del aviso de "sin datos": no depende del CSV mensual. */}
        {view === 'vivo' ? (
          <EnVivoView pais={pais} therapists={therapists} onRowClick={setSelectedTherapist} />
        ) : view === 'reclu' ? (
          <ReclutamientoTablero pais={pais} userEmail={userEmail} />
        ) : therapists.length === 0 ? (
          <div className="empty-wrap"><h3>No hay datos cargados todavía</h3></div>
        ) : view === 'prog' ? (
          <ProgressView pais={pais} />
        ) : view === 'growth' ? (
          <GrowthView
            pais={pais}
            userEmail={userEmail}
            onTherapistClick={(id) => {
              const t = therapists.find(x => x.id === id);
              if (t) setSelectedTherapist(t);
            }}
          />
        ) : view === 'interv' ? (
          <IntervenidosView data={therapists.filter(t => t.intervencion != null)} pais={pais} onRowClick={setSelectedTherapist} />
        ) : (
          <>
            <KpiDeltas
              data={therapists.filter(t => pais === 'T' || t.pais === pais)}
              prevStats={prevStatsByPais[pais]}
            />
            <KpiSections data={therapists} pais={pais} onKpiClick={handleKpiClick} />
            <TableTabs tab={tab} setTab={setTab} />
            {hayFiltrosActivos && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
                <button className="btn" onClick={clearAllFilters} style={{ fontSize: 10 }}>
                  ✕ Limpiar filtros
                </button>
              </div>
            )}
            <TableFilters filters={filters} setFilters={setFilters} count={filtered.length} />
            <DashboardTable data={filtered} view={view} onRowClick={setSelectedTherapist} ubicaciones={ubicaciones} />
          </>
        )}
      </div>
      <TherapistModal
        therapist={selectedTherapist}
        userEmail={userEmail}
        currentMonth={currentMonth}
        onClose={() => setSelectedTherapist(null)}
        onInterventionChange={() => setReloadKey(k => k + 1)}
      />
      <NovedadesTicker />
    </>
  );
}
