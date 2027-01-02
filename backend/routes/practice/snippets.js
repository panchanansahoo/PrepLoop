import { supabaseAdmin } from '../../db/supabaseClient.js';
import { authenticateToken } from '../../middleware/auth.ts';

export function registerPracticeSnippetRoutes(router) {
  router.get('/snippets', authenticateToken, async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from('code_snippets')
        .select('*')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) throw error;
      res.json({ snippets: data || [] });
    } catch (error) {
      console.error('Error fetching snippets:', error);
      res.status(500).json({ error: 'Failed to fetch snippets' });
    }
  });

  router.post('/snippets', authenticateToken, async (req, res) => {
    try {
      const name = String(req.body?.name || '')
        .trim()
        .slice(0, 200);
      const code = String(req.body?.code || '')
        .trim()
        .slice(0, 50000);
      const language = String(req.body?.language || '')
        .trim()
        .slice(0, 50);
      if (!name) return res.status(400).json({ error: 'Snippet name is required' });
      if (!code) return res.status(400).json({ error: 'Snippet code is required' });
      if (!language) return res.status(400).json({ error: 'Language is required' });
      const { data, error } = await supabaseAdmin
        .from('code_snippets')
        .insert({ user_id: req.user.id, name, code, language })
        .select()
        .single();

      if (error) throw error;
      res.json({ snippet: data });
    } catch (error) {
      console.error('Error saving snippet:', error);
      res.status(500).json({ error: 'Failed to save snippet' });
    }
  });
}
