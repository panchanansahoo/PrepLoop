import { PrepSheetSchema, type PrepSheet } from '@preploop/contracts/jobs';
import { supabaseAdmin } from '../db/supabaseClient.js';

export async function saveSheet(owner: string, sheet: PrepSheet) {
  const { error } = await supabaseAdmin.from('prep_sheets').upsert(
    {
      user_id: owner,
      analysis_id: sheet.analysisId,
      sheet,
    },
    { onConflict: 'user_id,analysis_id', ignoreDuplicates: true }
  );
  if (error) throw new Error('Unable to save preparation sheet');
}

export async function listSheets(owner: string, page: number) {
  const start = page * 10;
  const { data, error } = await supabaseAdmin
    .from('prep_sheets')
    .select('analysis_id,created_at,job_title:sheet->>jobTitle,score:sheet->matchScore')
    .eq('user_id', owner)
    .order('created_at', { ascending: false })
    .order('analysis_id', { ascending: false })
    .range(start, start + 10);
  if (error) throw new Error('Unable to list preparation sheets');
  return { items: data.slice(0, 10), hasMore: data.length > 10 };
}

export async function getSheet(owner: string, id: string) {
  const { data, error } = await supabaseAdmin
    .from('prep_sheets')
    .select('sheet')
    .eq('user_id', owner)
    .eq('analysis_id', id)
    .maybeSingle();
  if (error) throw new Error('Unable to read preparation sheet');
  return data ? PrepSheetSchema.parse(data.sheet) : null;
}

export async function removeSheet(owner: string, id: string) {
  const { error } = await supabaseAdmin
    .from('prep_sheets')
    .delete()
    .eq('user_id', owner)
    .eq('analysis_id', id);
  if (error) throw new Error('Unable to delete preparation sheet');
}
