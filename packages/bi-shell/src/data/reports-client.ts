import type {
  ReportDeliveryChannelDescriptor,
  ReportDeliveryChannelsResponse,
  ReportRoutineDeleteResponse,
  ReportRoutineMutateResponse,
  ReportRoutineRecord,
  ReportRoutineRunResponse,
  ReportRoutineSchedule,
  ReportRoutinesListResponse,
  ReportRunDetailResponse,
  ReportRunRecord,
  ReportRunsListResponse,
} from '@local-bi/contracts';

export interface ReportsApiClientOptions {
  readonly fetchImpl?: typeof fetch;
  readonly apiBaseUrl?: string;
}

export interface CreateReportRoutinePayload {
  readonly id?: string;
  readonly name: string;
  readonly instruction: string;
  readonly schedule: ReportRoutineSchedule;
  readonly sources: readonly string[];
  readonly destination: string;
  readonly model: string;
  readonly enabled?: boolean;
}

export interface UpdateReportRoutinePayload {
  readonly name?: string;
  readonly instruction?: string;
  readonly schedule?: ReportRoutineSchedule;
  readonly sources?: readonly string[];
  readonly destination?: string;
  readonly model?: string;
  readonly enabled?: boolean;
}

function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  const base = apiBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  return base ? `${base}${path}` : path;
}

async function parseJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const msg =
      parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).message === 'string'
        ? ((parsed as Record<string, unknown>).message as string)
        : `${fallbackMessage} (HTTP ${response.status})`;
    throw new Error(msg);
  }
  return parsed as T;
}

export function createReportsApiClient(options: ReportsApiClientOptions = {}) {
  const fetcher: typeof fetch =
    options.fetchImpl ??
    ((input, init) =>
      globalThis.fetch(input, {
        credentials: 'include',
        ...init,
      }));
  const base = options.apiBaseUrl;

  return {
    async listRoutines(): Promise<readonly ReportRoutineRecord[]> {
      const res = await fetcher(resolveApiUrl('/api/reports/routines', base), {
        method: 'GET',
      });
      const payload = await parseJsonOrThrow<ReportRoutinesListResponse>(
        res,
        'Failed to load report routines',
      );
      return payload.routines ?? [];
    },

    async listRoutinesWithChannels(): Promise<{
      readonly routines: readonly ReportRoutineRecord[];
      readonly deliveryChannels?: readonly ReportDeliveryChannelDescriptor[];
    }> {
      const res = await fetcher(resolveApiUrl('/api/reports/routines', base), {
        method: 'GET',
      });
      const payload = await parseJsonOrThrow<ReportRoutinesListResponse>(
        res,
        'Failed to load report routines',
      );
      return {
        routines: payload.routines ?? [],
        ...(Array.isArray(payload.deliveryChannels)
          ? { deliveryChannels: payload.deliveryChannels }
          : {}),
      };
    },

    async listDeliveryChannels(): Promise<readonly ReportDeliveryChannelDescriptor[]> {
      const res = await fetcher(resolveApiUrl('/api/reports/channels', base), {
        method: 'GET',
      });
      const payload = await parseJsonOrThrow<ReportDeliveryChannelsResponse>(
        res,
        'Failed to load report delivery channels',
      );
      return payload.channels ?? [];
    },

    async createRoutine(input: CreateReportRoutinePayload): Promise<ReportRoutineRecord> {
      const res = await fetcher(resolveApiUrl('/api/reports/routines', base), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const payload = await parseJsonOrThrow<ReportRoutineMutateResponse>(
        res,
        'Failed to create report routine',
      );
      return payload.routine;
    },

    async updateRoutine(
      id: string,
      patch: UpdateReportRoutinePayload,
    ): Promise<ReportRoutineRecord> {
      const res = await fetcher(
        resolveApiUrl(`/api/reports/routines/${encodeURIComponent(id)}`, base),
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(patch),
        },
      );
      const payload = await parseJsonOrThrow<ReportRoutineMutateResponse>(
        res,
        'Failed to update report routine',
      );
      return payload.routine;
    },

    async deleteRoutine(id: string): Promise<string> {
      const res = await fetcher(
        resolveApiUrl(`/api/reports/routines/${encodeURIComponent(id)}`, base),
        {
          method: 'DELETE',
        },
      );
      const payload = await parseJsonOrThrow<ReportRoutineDeleteResponse>(
        res,
        'Failed to delete report routine',
      );
      return payload.id;
    },

    async runRoutineNow(id: string): Promise<ReportRoutineRunResponse> {
      const res = await fetcher(
        resolveApiUrl(`/api/reports/routines/${encodeURIComponent(id)}/run`, base),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        },
      );
      return parseJsonOrThrow<ReportRoutineRunResponse>(res, 'Failed to execute report routine');
    },

    async listRuns(params?: {
      readonly routineId?: string;
      readonly limit?: number;
    }): Promise<readonly ReportRunRecord[]> {
      const qs = new URLSearchParams();
      if (params?.routineId) qs.set('routineId', params.routineId);
      if (params?.limit !== undefined) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetcher(resolveApiUrl(`/api/reports/runs${suffix}`, base), {
        method: 'GET',
      });
      const payload = await parseJsonOrThrow<ReportRunsListResponse>(
        res,
        'Failed to load report runs',
      );
      return payload.runs ?? [];
    },

    async getRunDetail(runId: string): Promise<ReportRunRecord> {
      const res = await fetcher(
        resolveApiUrl(`/api/reports/runs/${encodeURIComponent(runId)}`, base),
        {
          method: 'GET',
        },
      );
      const payload = await parseJsonOrThrow<ReportRunDetailResponse>(
        res,
        'Failed to load report run detail',
      );
      return payload.run;
    },
  };
}
