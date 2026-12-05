import { COST_STATE_KEY, validateSheet } from './cost-sheet-core.js?v=20261205-fx1';

export async function readCostSheet(client) {
  const { data, error } = await client.from('admin_state').select('key,value,updated_at')
    .eq('key', COST_STATE_KEY).maybeSingle().abortSignal(AbortSignal.timeout(15000));
  if (error) throw error;
  if (data) validateSheet(data.value);
  return data;
}

// A separate key and timestamp lease keep costing edits away from wholesale data
// and prevent one admin from silently replacing another admin's saved changes.
export async function saveCostSheet(client, sheet, previousUpdatedAt, userId) {
  validateSheet(sheet);
  const nextTime = Math.max(Date.now(), (Date.parse(previousUpdatedAt) || 0) + 1);
  const payload = { value: sheet, updated_by: userId, updated_at: new Date(nextTime).toISOString() };
  let query;
  if (previousUpdatedAt) query = client.from('admin_state').update(payload)
    .eq('key', COST_STATE_KEY).eq('updated_at', previousUpdatedAt);
  else query = client.from('admin_state').insert({ key: COST_STATE_KEY, ...payload });
  const { data, error } = await query.select('key,value,updated_at').maybeSingle().abortSignal(AbortSignal.timeout(15000));
  if (error?.code === '23505' || (!error && !data)) throw new Error('Another admin saved this Cost Sheet. Export your draft, then reload the saved sheet.');
  if (error) throw error;
  if (JSON.stringify(data.value) !== JSON.stringify(sheet)) {
    // JSONB may reorder keys. Compare normalized structures instead.
    const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
    if (JSON.stringify(stable(data.value)) !== JSON.stringify(stable(sheet))) throw new Error('Saved sheet verification failed. Reload to verify.');
  }
  return data;
}
