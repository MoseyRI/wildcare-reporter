// Server calls for "Choose your beach". These need a connection: choosing is
// rare, and doing it online means the volunteer sees the real walker counts.
import { parseWalkerCounts } from './beachChoice';
import { refreshAdoptions } from './refData';
import { supabase } from './supabase';

function friendly(message: string): string {
  if (/fetch|network/i.test(message)) return 'No connection. Try again when you have signal.';
  return message;
}

export async function fetchWalkerCounts(): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('beach_walker_counts');
  if (error) throw new Error(friendly(error.message));
  return parseWalkerCounts(data);
}

export async function adoptBeach(beachId: string): Promise<void> {
  const { error } = await supabase.rpc('adopt_beach', { p_beach_id: beachId });
  if (error) throw new Error(friendly(error.message));
  await refreshAdoptions();
}

export async function leaveBeach(beachId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_beach', { p_beach_id: beachId });
  if (error) throw new Error(friendly(error.message));
  await refreshAdoptions();
}
