import express from 'express';
import { createRequire } from 'module';
import { supabaseAdmin } from '../db/supabaseClient.js';
import multer from 'multer';
import sanitizeHtml from 'sanitize-html';
import { authenticateToken, requireAdmin } from '../middleware/auth.ts';
import { requireValidFileSignature, uploadEndpointsLimiter } from '../middleware/uploadProtection.js';
import { sanitizeHTML, sanitizeString } from '../middleware/sanitization.js';

const require = createRequire(import.meta.url);
const pdf = require('pdf-parse');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'message/rfc822'];
    const isAllowedExt = /\.(jpg|jpeg|png|webp|gif|pdf|eml)$/i.test(file.originalname || '');
    if (allowedMimes.includes(file.mimetype) || isAllowedExt) {
      cb(null, true);
    } else {
      cb(new Error('Invalid blog asset. Only images, PDF, and EML files are allowed.'));
    }
  },
});
const router = express.Router();

const isBlogPostsTableMissing = (error) => {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return ['42P01', 'PGRST205'].includes(code) || (message.includes('relation') && message.includes('blog_posts'));
};

const parsePositiveInt = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const isValidHttpUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const isLowerAlphaNumeric = (char) => {
  const code = char.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 122);
};

const isValidSlug = (slug) => {
  if (typeof slug !== 'string' || slug.length === 0) return false;
  if (slug.startsWith('-') || slug.endsWith('-')) return false;

  let prevHyphen = false;
  for (const ch of slug) {
    if (ch === '-') {
      if (prevHyphen) return false;
      prevHyphen = true;
      continue;
    }

    if (!isLowerAlphaNumeric(ch)) return false;
    prevHyphen = false;
  }

  return true;
};

// ─── ADMIN BLOG POST MANAGEMENT ────────────────────────────────────
// These must be registered BEFORE the wildcard /:slug route

router.get('/admin/posts', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { status } = req.query;
    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, 10), 100);
    const offset = (page - 1) * limit;

    let query = supabaseAdmin.from('blog_posts').select('*', { count: 'exact' });
    if (status) query = query.eq('status', status);

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    res.json({
      posts: data || [],
      pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) },
    });
  } catch (error) {
    if (isBlogPostsTableMissing(error)) {
      return res.json({
        posts: [],
        pagination: { page: parsePositiveInt(req.query.page, 1), limit: parsePositiveInt(req.query.limit, 10), total: 0, totalPages: 0 },
        warning: 'blog_posts table is not available yet. Run migration_blog_posts.sql.',
      });
    }
    console.error('Failed to fetch blog posts:', error);
    res.status(500).json({ error: 'Failed to fetch blog posts' });
  }
});

router.get('/admin/posts/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin.from('blog_posts').select('*').eq('id', id).maybeSingle();
    if (error || !data) return res.status(404).json({ error: 'Blog post not found' });
    res.json(data);
  } catch (error) {
    console.error('Failed to fetch blog post:', error);
    res.status(500).json({ error: 'Failed to fetch blog post' });
  }
});

router.post('/admin/posts', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { title, slug, content, excerpt, featured_image_url, status = 'draft' } = req.body;
    const admin_id = req.user.id;

    if (!title || !slug || !content) {
      return res.status(400).json({ error: 'Missing required fields: title, slug, content' });
    }
    const slugStr = String(slug);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugStr)) {
      return res.status(400).json({ error: 'Invalid slug format. Use lowercase letters, numbers, and hyphens only.' });
    }

    const { data: existing } = await supabaseAdmin.from('blog_posts').select('id').eq('slug', slugStr).maybeSingle();
    if (existing) return res.status(409).json({ error: 'Slug already exists' });

    let safeFeaturedImageUrl = null;
    if (featured_image_url !== undefined && featured_image_url !== null && String(featured_image_url).trim() !== '') {
      const candidateUrl = String(featured_image_url).trim().slice(0, 2000);
      if (!isValidHttpUrl(candidateUrl)) {
        return res.status(400).json({ error: 'featured_image_url must be a valid http or https URL' });
      }
      safeFeaturedImageUrl = candidateUrl;
    }

    const safeTitle = sanitizeString(title);
    const safeContent = sanitizeHTML(content);
    const safeExcerpt = excerpt ? sanitizeString(excerpt) : null;
    const published_at = status === 'published' ? new Date().toISOString() : null;
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .insert({ admin_id, title: safeTitle, slug: slugStr, content: safeContent, excerpt: safeExcerpt, featured_image_url: safeFeaturedImageUrl, status, published_at })
      .select().single();

    if (error) throw error;
    res.status(201).json({ message: 'Blog post created successfully', post: data });
  } catch (error) {
    console.error('Failed to create blog post:', error);
    res.status(500).json({ error: 'Failed to create blog post' });
  }
});

router.put('/admin/posts/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, slug, content, excerpt, featured_image_url, status } = req.body;

    const { data: currentPost, error: fetchError } = await supabaseAdmin.from('blog_posts').select('*').eq('id', id).maybeSingle();
    if (fetchError || !currentPost) return res.status(404).json({ error: 'Blog post not found' });

    const updateData = { updated_at: new Date().toISOString() };
    if (title) updateData.title = sanitizeString(title);
    if (content) updateData.content = sanitizeHTML(content);
    if (excerpt !== undefined) updateData.excerpt = excerpt ? sanitizeString(excerpt) : null;
    if (featured_image_url !== undefined) {
      if (featured_image_url === null || String(featured_image_url).trim() === '') {
        updateData.featured_image_url = null;
      } else {
        const candidateUrl = String(featured_image_url).trim().slice(0, 2000);
        if (!isValidHttpUrl(candidateUrl)) {
          return res.status(400).json({ error: 'featured_image_url must be a valid http or https URL' });
        }
        updateData.featured_image_url = candidateUrl;
      }
    }
    if (status) updateData.status = status;
    if (status === 'published' && currentPost.status !== 'published') {
      updateData.published_at = new Date().toISOString();
    }

    if (slug && slug !== currentPost.slug) {
      if (!isValidSlug(slug)) {
        return res.status(400).json({ error: 'Invalid slug format.' });
      }
      const { data: existing } = await supabaseAdmin.from('blog_posts').select('id').eq('slug', slug).neq('id', id).maybeSingle();
      if (existing) return res.status(409).json({ error: 'Slug already exists' });
      updateData.slug = slug;
    }

    const { data, error } = await supabaseAdmin.from('blog_posts').update(updateData).eq('id', id).select().single();
    if (error) throw error;
    res.json({ message: 'Blog post updated successfully', post: data });
  } catch (error) {
    console.error('Failed to update blog post:', error);
    res.status(500).json({ error: 'Failed to update blog post' });
  }
});

router.delete('/admin/posts/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: post, error: fetchError } = await supabaseAdmin.from('blog_posts').select('id').eq('id', id).maybeSingle();
    if (fetchError || !post) return res.status(404).json({ error: 'Blog post not found' });

    const { error } = await supabaseAdmin.from('blog_posts').delete().eq('id', id);
    if (error) throw error;
    res.json({ message: 'Blog post deleted successfully' });
  } catch (error) {
    console.error('Failed to delete blog post:', error);
    res.status(500).json({ error: 'Failed to delete blog post' });
  }
});

router.patch('/admin/posts/:id/publish', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .update({ status: 'published', published_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Blog post not found' });
    res.json({ message: 'Blog post published successfully', post: data });
  } catch (error) {
    console.error('Failed to publish blog post:', error);
    res.status(500).json({ error: 'Failed to publish blog post' });
  }
});

router.patch('/admin/posts/:id/archive', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .update({ status: 'archived', updated_at: new Date().toISOString() })
      .eq('id', id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Blog post not found' });
    res.json({ message: 'Blog post archived successfully', post: data });
  } catch (error) {
    console.error('Failed to archive blog post:', error);
    res.status(500).json({ error: 'Failed to archive blog post' });
  }
});

// ─── PUBLIC BLOG POSTS ──────────────────────────────────────────────

router.get('/public/posts', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, 10), 100);
    const offset = (page - 1) * limit;

    const { data, error, count } = await supabaseAdmin
      .from('blog_posts')
      .select('*', { count: 'exact' })
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    res.json({
      posts: data || [],
      pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) },
    });
  } catch (error) {
    if (isBlogPostsTableMissing(error)) {
      return res.json({
        posts: [],
        pagination: { page: parsePositiveInt(req.query.page, 1), limit: parsePositiveInt(req.query.limit, 10), total: 0, totalPages: 0 },
        warning: 'blog_posts table is not available yet. Run migration_blog_posts.sql.',
      });
    }
    console.error('Failed to fetch published blog posts:', error);
    res.status(500).json({ error: 'Failed to fetch blog posts' });
  }
});

router.get('/public/posts/:slug', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { slug } = req.params;
    const { data, error } = await supabaseAdmin
      .from('blog_posts').select('*').eq('slug', slug).eq('status', 'published').maybeSingle();

    if (error || !data) return res.status(404).json({ error: 'Blog post not found' });

    // Fix: use atomic RPC increment instead of read-then-write race condition
    try {
      const { error: rpcError } = await supabaseAdmin.rpc('increment_blog_post_view', {
        post_id: data.id,
      });
      if (rpcError) {
        console.warn('increment_blog_post_view RPC unavailable; skipping non-atomic view counter update');
      }
    } catch {
      // If RPC is unavailable, skip increment rather than perform a stale read-modify-write.
      console.warn('increment_blog_post_view RPC unavailable; skipping non-atomic view counter update');
    }

    res.json(data);
  } catch (error) {
    if (isBlogPostsTableMissing(error)) return res.status(404).json({ error: 'Blog post not found' });
    console.error('Failed to fetch blog post:', error);
    res.status(500).json({ error: 'Failed to fetch blog post' });
  }
});

// ─── PARSE ENDPOINTS ────────────────────────────────────────────────

router.post('/parse-pdf', authenticateToken, requireAdmin, uploadEndpointsLimiter, upload.single('pdf'), requireValidFileSignature(['pdf']), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });
    const data = await pdf(req.file.buffer);
    res.json({ text: data.text });
  } catch (error) {
    console.error('PDF Parse Error:', error);
    res.status(500).json({ error: 'Failed to parse PDF' });
  }
});

router.post('/parse-eml', authenticateToken, requireAdmin, uploadEndpointsLimiter, upload.single('eml'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No EML file uploaded' });
    let title = '';
    let content = '';

    try {
      const { simpleParser } = await import('mailparser');
      const parsed = await simpleParser(req.file.buffer);
      title = parsed.subject || '';
      content = parsed.html || parsed.textAsHtml || parsed.text || '';
    } catch (_importErr) {
      // Graceful fallback parser when mailparser is not installed
      const raw = req.file.buffer.toString('utf8');
      const subjectMatch = raw.match(/^Subject:\s*(.+)$/im);
      title = subjectMatch ? subjectMatch[1].trim() : 'Imported Email';
      const parts = raw.split(/\r?\n\r?\n/);
      content = parts.slice(1).join('\n\n').trim();
    }

    res.json({ title, content });
  } catch (error) {
    console.error('EML Parse Error:', error);
    res.status(500).json({ error: 'Failed to parse EML' });
  }
});

// ─── LEGACY BLOG ROUTES (blogs table) ──────────────────────────────

const stripHtmlForExcerpt = (rawContent, maxLen = 190) => {
  if (!rawContent) return '';
  let text = typeof rawContent === 'string' ? rawContent : JSON.stringify(rawContent);
  // Strip outer JSON quotes if stored double-encoded
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      text = JSON.parse(text);
    } catch {
      // ignore
    }
  }
  // If BlockNote JSON blocks, extract text nodes
  if (typeof text === 'string' && text.trim().startsWith('[')) {
    try {
      const blocks = JSON.parse(text);
      if (Array.isArray(blocks)) {
        const flattenInline = (items) => items.map((c) => {
          if (typeof c === 'string') return c;
          if (c?.type === 'link' && Array.isArray(c.content)) return flattenInline(c.content);
          return c?.text || '';
        }).join('');
        text = blocks
          .map((b) => (Array.isArray(b.content) ? flattenInline(b.content) : (typeof b.content === 'string' ? b.content : '')))
          .join(' ');
      }
    } catch {
      // fall back to regex strip
    }
  }
  const plain = String(text)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return plain.slice(0, maxLen).replace(/\s+\S*$/, '') + '...';
};

const resolveLegacyBlogAuthor = (row) => {
  if (row?.author) return row.author;
  const contentStr = typeof row?.content === 'string' ? row.content : '';
  if ((row?.author_id === null || row?.author_id === undefined) && contentStr.includes('addyosmani.com/blog/')) {
    return { id: null, full_name: 'Addy Osmani', avatar_url: null };
  }
  return null;
};

const normalizeEditorialPost = (row) => ({
  ...row,
  source: 'editorial',
  category: row.category || 'General',
  cover_image: row.featured_image_url,
  views: row.view_count,
  author: row.author || { full_name: 'PrepLoop Team', avatar_url: null },
});

const escapeBlogText = (text) => String(text ?? '').replace(/[&<>"']/g,
  (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function renderMobileArticle(content) {
  let html = typeof content === 'string' ? content : '';
  if (html.startsWith('"')) {
    try {
      const decoded = JSON.parse(html);
      if (typeof decoded === 'string') html = decoded;
    } catch {
      // Plain text can start with a quotation mark.
    }
  }
  if (html.trim().startsWith('[') || Array.isArray(content)) {
    try {
      const blocks = Array.isArray(content) ? content : JSON.parse(html);
      const renderBlocks = (items) => items.map((block) => {
        if (block.type === 'divider') {
          return '<hr>';
        }
        const inline = Array.isArray(block.content) ? block.content.map((part) => {
          if (typeof part === 'string') return escapeBlogText(part);
          if (part?.type === 'link' && Array.isArray(part.content)) {
            return `<a href="${escapeBlogText(part.href)}">${part.content.map(child => escapeBlogText(typeof child === 'string' ? child : child?.text)).join('')}</a>`;
          }
          let text = escapeBlogText(part?.text);
          for (const [style, tag] of [['bold', 'strong'], ['italic', 'em'], ['underline', 'u'], ['strike', 's'], ['code', 'code']]) {
            if (part?.styles?.[style]) text = `<${tag}>${text}</${tag}>`;
          }
          return text;
        }).join('') : escapeBlogText(block.content);
        const tags = { heading: 'h2', codeBlock: 'pre', bulletListItem: 'p', numberedListItem: 'p', checkListItem: 'p', quote: 'blockquote' };
        const tag = tags[block.type] || 'p';
        const prefix = block.type === 'bulletListItem'
          ? '• '
          : block.type === 'numberedListItem'
            ? '1. '
            : block.type === 'checkListItem'
              ? `${block.props?.checked ? '[x]' : '[ ]'} `
              : '';
        const formatted = block.type === 'image'
          ? (block.props?.url ? `<img src="${escapeBlogText(block.props.url)}" alt="${escapeBlogText(block.props?.caption)}">` : '')
          : `<${tag}>${prefix}${inline}</${tag}>`;
        return formatted + (Array.isArray(block.children) ? renderBlocks(block.children) : '');
      }).join('');
      if (Array.isArray(blocks)) html = renderBlocks(blocks);
    } catch {
      html = escapeBlogText(html);
    }
  }
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img'],
    allowedAttributes: { a: ['href'], img: ['src', 'alt'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
  });
}

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { category, include_content } = req.query;
    const normalizedCategory = typeof category === 'string' ? category.trim() : '';
    const requestedLimit = parsePositiveInt(req.query.limit, 500);
    const cappedLimit = Math.min(requestedLimit, 1000);

    let query = supabaseAdmin
      .from('blogs')
      .select('*, author:author_id(id, full_name, avatar_url)')
      .eq('is_published', true);

    if (normalizedCategory && normalizedCategory.toLowerCase() !== 'all') {
      query = query.eq('category', normalizedCategory);
    }

    const [legacy, editorial] = await Promise.all([
      query.order('created_at', { ascending: false }).limit(cappedLimit),
      !normalizedCategory || ['all', 'general'].includes(normalizedCategory.toLowerCase())
        ? supabaseAdmin.from('blog_posts')
            .select('*')
            .eq('status', 'published')
            .order('published_at', { ascending: false })
            .limit(cappedLimit)
        : { data: [] },
    ]);
    if (legacy.error) throw legacy.error;
    if (editorial.error && !isBlogPostsTableMissing(editorial.error)) throw editorial.error;

    const includeContent = include_content === 'true';
    const rows = [...(legacy.data || []), ...(editorial.data || []).map(normalizeEditorialPost)];
    rows.sort((a, b) => (Date.parse(b.published_at || b.created_at) || 0) - (Date.parse(a.published_at || a.created_at) || 0));
    const posts = rows.slice(0, cappedLimit).map((row) => {
      const excerpt = row.excerpt || stripHtmlForExcerpt(row.content);
      const author = resolveLegacyBlogAuthor(row);
      if (includeContent) {
        return { ...row, author, excerpt };
      }
      const { content: _omitted, ...rest } = row;
      return { ...rest, author, excerpt };
    });

    res.json(posts);
  } catch (error) {
    console.error('Failed to fetch blogs:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { title, content, category, cover_image } = req.body || {};

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Title is required' });
    }
    if (title.trim().length > 200) {
      return res.status(400).json({ error: 'Title is too long (maximum 200 characters)' });
    }
    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Content is required' });
    }
    if (content.length > 500000) {
      return res.status(400).json({ error: 'Content is too long (maximum 500,000 characters)' });
    }

    const safeTitle = sanitizeString(title.trim().slice(0, 200));
    const safeContent = sanitizeHTML(content.slice(0, 500000));
    const safeCategory = typeof category === 'string' ? sanitizeString(category.trim().slice(0, 50)) : 'General';
    let safeCoverImage = null;
    if (cover_image !== undefined && cover_image !== null && String(cover_image).trim() !== '') {
      const candidateUrl = String(cover_image).trim().slice(0, 2000);
      if (!isValidHttpUrl(candidateUrl)) {
        return res.status(400).json({ error: 'cover_image must be a valid http or https URL' });
      }
      safeCoverImage = candidateUrl;
    }

    const slug = safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) + '-' + Date.now();

    const { data, error } = await supabaseAdmin
      .from('blogs')
      .insert({
        title: safeTitle,
        slug,
        content: safeContent,
        author_id: req.user.id,
        category: safeCategory,
        cover_image: safeCoverImage,
        is_published: true
      })
      .select().single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error) {
    console.error('Failed to create blog:', error);
    res.status(400).json({ error: 'Failed to create blog post' });
  }
});

// Fix: /:slug wildcard is last to avoid shadowing /admin/*, /public/*, /parse-*
router.get('/:slug', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { slug } = req.params;
    let data;
    if (req.query.source !== 'editorial') {
      const primary = await supabaseAdmin
        .from('blogs')
        .select('*, author:author_id(id, full_name, avatar_url)')
        .eq('slug', slug).eq('is_published', true).maybeSingle();
      data = primary.data;

      if (primary.error) {
        const fallback = await supabaseAdmin
          .from('blogs')
          .select('*')
          .eq('slug', slug).eq('is_published', true).maybeSingle();
        if (fallback.error) throw fallback.error;
        data = fallback.data;
      }
    }

    if (!data && req.query.source !== 'legacy') {
      const editorial = await supabaseAdmin.from('blog_posts')
        .select('*').eq('slug', slug).eq('status', 'published').maybeSingle();
      if (editorial.error && !isBlogPostsTableMissing(editorial.error)) throw editorial.error;
      if (editorial.data) data = normalizeEditorialPost(editorial.data);
    }

    if (!data || data.is_published === false || (data.status && data.status !== 'published')) {
      return res.status(404).json({ error: 'Blog not found' });
    }

    data = { ...data, author: resolveLegacyBlogAuthor(data) };

    // Atomic view increment via RPC; ignore errors
    try {
      if (data.source === 'editorial') {
        await supabaseAdmin.rpc('increment_blog_post_view', { post_id: data.id });
      } else {
        await supabaseAdmin.rpc('increment_blog_view', { blog_id: data.id });
      }
    } catch {
      // View tracking must not prevent a published post from rendering.
    }
    if (req.query.format === 'mobile') {
      data.rendered_content = renderMobileArticle(data.content);
    }
    res.json(data);
  } catch (_error) {
    console.error('Failed to fetch blog post:', _error);
    res.status(404).json({ error: 'Blog not found' });
  }
});

export default router;
