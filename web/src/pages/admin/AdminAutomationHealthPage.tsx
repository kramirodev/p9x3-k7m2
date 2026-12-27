import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { ErrorNotice, SkeletonList } from "../../components/Feedback";
import { DataFreshness } from "../../components/ui/DataFreshness";
import { AlertIcon, CheckIcon, RefreshIcon } from "../../components/ui/Icons";
import { PageHeader, SectionHeading } from "../../components/ui/PageHeader";
import { adminErrorMessage, isForbidden } from "../../lib/admin";
import { api } from "../../lib/api";
import {
  automationPollInterval,
  cycleLead,
  cycleMoment,
  formatIntervalSeconds,
  overallSummaryText,
  routineBadge,
  routineCode,
  routineNeedsAttention,
  routineMoment,
  routineNote,
  splitRoutines,
} from "../../lib/automation";
import { formatDate, requestIdOf } from "../../lib/format";
import { queryKeys } from "../../lib/query";
import { useDocumentTitle } from "../../lib/useDocumentTitle";
import type { AutomationRoutineHealth } from "../../types";
import { AdminForbiddenState } from "./AdminShared";

function RoutineRow({ item }: { item: AutomationRoutineHealth }) {
  const badge = routineBadge(item);
  const note = routineNote(item);
  const code = routineCode(item);
  const moment = routineMoment(item);

  return (
    <li className="admin-automation__row">
      <div className="admin-automation__identity">
        <strong>{item.title}</strong>
        {note ? (
          <small className="admin-automation__note">{note}</small>
        ) : code ? (
          <small className="admin-automation__note">
            Código: <code>{code}</code>
          </small>
        ) : null}
      </div>

      <div className="admin-automation__when">
        {moment.iso ? (
          <time dateTime={moment.iso}>{moment.primary}</time>
        ) : (
          <span className="muted">{moment.primary}</span>
        )}
        {moment.secondary ? <small>{moment.secondary}</small> : null}
      </div>

      <span className={`badge badge--${badge.tone}`}>
        {badge.tone === "success" ? (
          <CheckIcon size={13} />
        ) : badge.tone === "danger" ? (
          <AlertIcon size={13} />
        ) : null}
        {badge.label}
      </span>
    </li>
  );
}

/**
 * Saúde dos processos automáticos do ciclo do jogo (Q-159).
 *
 * Lê apenas `GET /admin/automation/health` (servidor exige `platform_admin`).
 * Não executa rotina sob demanda: o worker roda a cada `interval_seconds` em
 * processo separado da API. O estado geral exibido é sempre o do servidor.
 */
export function AdminAutomationHealthPage() {
  useDocumentTitle("Processos automáticos");
  const [manualRefresh, setManualRefresh] = useState(false);

  const healthQuery = useQuery({
    queryKey: queryKeys.adminAutomationHealth,
    queryFn: () => api.getAutomationHealth(),
    refetchInterval: automationPollInterval,
    refetchIntervalInBackground: false,
  });

  const data = healthQuery.data ?? null;
  const forbiddenWithoutData = Boolean(
    healthQuery.error && isForbidden(healthQuery.error) && !data,
  );
  const isRefreshing = healthQuery.isFetching;
  const { cycle, dedicated } = splitRoutines(data?.routines ?? []);
  const attentionInCycle = cycle.filter(routineNeedsAttention).length;
  const lead = data ? cycleLead(data) : null;
  const lastCycle = data ? cycleMoment(data.cycle) : null;

  async function refreshNow() {
    setManualRefresh(true);
    try {
      await healthQuery.refetch();
    } finally {
      setManualRefresh(false);
    }
  }

  const errorNotice = healthQuery.error ? (
    forbiddenWithoutData ? (
      <AdminForbiddenState />
    ) : (
      <ErrorNotice
        message={adminErrorMessage(healthQuery.error)}
        requestId={requestIdOf(healthQuery.error)}
        onRetry={() => void healthQuery.refetch()}
      />
    )
  ) : null;

  return (
    <div className="admin-automation">
      <PageHeader
        eyebrow="JOGA y ADMINISTRAÇÃO"
        title="Processos automáticos"
        description="Rotinas que mantêm o ciclo do jogo andando. A revisão é periódica, sem promessa de tempo real."
        actions={
          <>
            <DataFreshness updatedAt={healthQuery.dataUpdatedAt} fetching={manualRefresh} />
            {forbiddenWithoutData ? null : (
              <button
                type="button"
                className="button button--small"
                onClick={() => void refreshNow()}
                disabled={isRefreshing}
                aria-busy={isRefreshing || undefined}
              >
                <RefreshIcon size={16} />
                Atualizar
              </button>
            )}
          </>
        }
      />

      {healthQuery.isPending ? (
        <section className="card">
          <SkeletonList rows={5} label="Carregando saúde das rotinas..." />
        </section>
      ) : data && lead && lastCycle ? (
        <>
          <section className="card admin-automation__summary">
            <div
              className={`admin-automation__lead admin-automation__lead--${lead.tone}`}
              role="status"
            >
              <span
                className={`admin-automation__lead-mark admin-automation__lead-mark--${lead.tone}`}
                aria-hidden="true"
              >
                {lead.tone === "success" ? <CheckIcon size={20} /> : <AlertIcon size={20} />}
              </span>
              <div className="admin-automation__lead-copy">
                <h2>{lead.title}</h2>
                <p>{lead.detail}</p>
              </div>
            </div>
            <p className="admin-automation__summary-text">{overallSummaryText(data)}</p>

            <dl className="admin-automation__facts">
              <div>
                <dt>Último ciclo</dt>
                <dd>
                  {lastCycle.iso ? (
                    <time dateTime={lastCycle.iso}>{formatDate(lastCycle.iso)}</time>
                  ) : (
                    lastCycle.primary
                  )}
                </dd>
                {lastCycle.secondary ? <small>{lastCycle.secondary}</small> : null}
              </div>
              <div>
                <dt>Intervalo de revisão</dt>
                <dd>A cada {formatIntervalSeconds(data.interval_seconds)}</dd>
              </div>
              <div>
                <dt>Tempo limite por rotina</dt>
                <dd>{formatIntervalSeconds(data.routine_timeout_seconds)}</dd>
              </div>
              <div>
                <dt>Atraso após</dt>
                <dd>{formatIntervalSeconds(data.stale_after_seconds)} sem concluir</dd>
              </div>
            </dl>
          </section>

          {healthQuery.error ? (
            <div className="admin-automation__stale-error">
              {errorNotice}
              <p className="hint">Os dados abaixo são da última leitura concluída com sucesso.</p>
            </div>
          ) : null}

          <section className="card admin-automation__section">
            <SectionHeading
              title="Rotinas do ciclo"
              description={
                attentionInCycle > 0
                  ? "O que precisa de atenção aparece primeiro; as demais seguem a ordem de execução."
                  : "Na ordem em que rodam em cada ciclo."
              }
              actions={
                <Link
                  className="button button--small button--ghost"
                  to="/admin/observability/events?category=job"
                >
                  Ver registros
                </Link>
              }
            />
            <ul className="admin-automation__list">
              {cycle.map((item) => (
                <RoutineRow key={item.name} item={item} />
              ))}
            </ul>
          </section>

          {dedicated.length > 0 ? (
            <section className="card admin-automation__section">
              <SectionHeading
                title="Processos dedicados"
                description="Roda em processo separado do ciclo e não altera o resumo acima."
              />
              <ul className="admin-automation__list">
                {dedicated.map((item) => (
                  <RoutineRow key={item.name} item={item} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <section className="card">{errorNotice}</section>
      )}
    </div>
  );
}
