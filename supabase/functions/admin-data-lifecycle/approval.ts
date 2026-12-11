// Auth is external to the business transaction. Never claim it was rolled back.
// This coordinator is pure apart from injected ports and is tested without network.
type Outcome = {
  ok: boolean; request_id: string; state: string; approved: boolean;
  email_confirmed?: boolean; user?: {id: string}; client?: {id: string};
  [key: string]: unknown;
};
type Ports = {
  rpc: (name: string, args: Record<string, string>) => Promise<{data: unknown; error: unknown}>;
  confirmEmail: (userId: string) => Promise<void>;
};
type Result = {status: number; body: Record<string, unknown>};
export async function runClientAccessApproval(
  ports: Ports, requestId: string, userId: string, clientId: string,
): Promise<Result> {
  const valid = (value: unknown): value is Outcome => {
    const v = value as Outcome | null;
    return !!v && v.ok === true && v.request_id === requestId &&
      v.user?.id === userId && v.client?.id === clientId && typeof v.state === 'string';
  };
  const reply = (v: Outcome, error = 'approval_pending'): Result => {
    if (v.state === 'approved' && v.approved === true) return {status: 200, body: v};
    const retryable = ['awaiting_email_confirmation', 'email_confirmed_access_pending'].includes(v.state);
    return {status: retryable ? 503 : 409, body: {...v, ok: false, approved: false,
      error, retryable}};
  };
  const rejected = (error: unknown): Result | null => {
    const e = error as {code?: string; message?: string} | null;
    if (!e || !['42501', '22023'].includes(e.code || '')) return null;
    const state = e.code === '42501' ? 'forbidden' : e.message === 'approval_expired' ? 'expired' : 'review_required';
    return {status: e.code === '42501' ? 403 : 409, body: {ok:false, approved:false,
      request_id:requestId, state, error:'approval_rejected', retryable:false}};
  };
  const reconcile = async (error: string): Promise<Result> => {
    try {
      const {data, error: readError} = await ports.rpc('get_client_access_approval', {p_request_id: requestId});
      if (!readError && valid(data)) return reply(data, error);
      if (rejected(readError)) return rejected(readError)!;
    } catch { /* An unknown outcome is not a failed/rolled-back transaction. */ }
    return {status: 503, body: {ok: false, approved: false, request_id: requestId,
      state: 'outcome_unknown', error: 'approval_outcome_unknown', retryable: true}};
  };
  let prepared: Outcome;
  try {
    const {data, error} = await ports.rpc('prepare_client_access_approval', {
      p_request_id: requestId, p_user_id: userId, p_client_id: clientId,
    });
    if (error || !valid(data)) return rejected(error) || await reconcile('approval_prepare_failed');
    prepared = data;
  } catch { return await reconcile('approval_prepare_failed'); }
  if (!['awaiting_email_confirmation', 'email_confirmed_access_pending'].includes(prepared.state)) {
    return reply(prepared, 'approval_requires_review');
  }
  if (prepared.state === 'awaiting_email_confirmation') {
    try { await ports.confirmEmail(userId); }
    catch { return await reconcile('email_confirmation_not_completed'); }
  }
  try {
    const {data, error} = await ports.rpc('complete_client_access_approval', {p_request_id: requestId});
    if (error || !valid(data)) return rejected(error) || await reconcile('approval_completion_not_confirmed');
    return reply(data);
  } catch { return await reconcile('approval_completion_not_confirmed'); }
}
