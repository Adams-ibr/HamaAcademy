import { supabase } from './runtime.ts'

// PostgREST caps the rows in one response (1,000 by default), so totals must be
// read in pages. Keyed on id, so rows added meanwhile cannot shift a page. Stops
// at an empty page because the cap may be lower than the size asked for.
export async function selectAll<T extends { id: string }>(table: string, columns: string):
  Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = []
  while (true) {
    let query = supabase.from(table).select(columns).order('id').limit(1000)
    if (rows.length) query = query.gt('id', rows[rows.length - 1].id)
    const { data, error } = await query.overrideTypes<T[], { merge: false }>()
    if (error) return { data: [], error }
    if (!data.length) return { data: rows, error: null }
    for (const row of data as T[]) rows.push(row)
  }
}
