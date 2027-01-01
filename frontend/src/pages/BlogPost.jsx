import { useMemo, useState, useEffect } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {User, ArrowLeft, Share2, Bookmark} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import DOMPurify from 'dompurify';
import { articleBookmarkKey, isArticleBookmarked } from '../utils/articleBookmarks';
import NotionViewer from '../components/editor/NotionViewer';
import { API_URL } from '../config/api.js';


export default function BlogPost() {
    const { slug } = useParams();
    const [searchParams] = useSearchParams();
    const editorial = searchParams.get('source') === 'editorial';
    const [blog, setBlog] = useState(null);
    const [saved, setSaved] = useState(false);
    const [actionMessage, setActionMessage] = useState('');
    const bookmarkSource = editorial || blog?.source === 'editorial' ? 'editorial' : undefined;
    const bookmarkKey = articleBookmarkKey(slug, bookmarkSource);
    const [loading, setLoading] = useState(true);
    const { theme } = useTheme();
    const isLight = theme === 'light';
    const articleContent = useMemo(() => {
        const content = blog?.content;
        if (Array.isArray(content)) return JSON.stringify(content);
        if (typeof content !== 'string') return '';
        if (content.startsWith('"')) {
            try {
                const decoded = JSON.parse(content);
                if (typeof decoded === 'string') return decoded;
            } catch {
                // Plain text can start with a quotation mark.
            }
        }
        return content;
    }, [blog?.content]);
    const sanitizedHtml = useMemo(() => {
        const clean = DOMPurify.sanitize(articleContent, {
            USE_PROFILES: { html: true },
            ADD_ATTR: ['target', 'rel'],
        });
        if (typeof DOMParser === 'undefined') return clean;
        const doc = new DOMParser().parseFromString(clean, 'text/html');
        doc.querySelectorAll('a[target="_blank"]').forEach((anchor) => {
            const relTokens = new Set((anchor.getAttribute('rel') || '').split(/\s+/).filter(Boolean));
            relTokens.add('noopener');
            relTokens.add('noreferrer');
            anchor.setAttribute('rel', Array.from(relTokens).join(' '));
        });
        return doc.body.innerHTML;
    }, [articleContent]);

    useEffect(() => {
        const controller = new AbortController();

        const fetchBlog = async () => {
            setLoading(true);
            try {
                const response = await fetch(`${API_URL}/api/blog/${encodeURIComponent(slug)}${editorial ? '?source=editorial' : ''}`, {
                    signal: controller.signal
                });
                if (response.ok) {
                    const data = await response.json();
                    if (!controller.signal.aborted) setBlog(data);
                } else {
                    if (!controller.signal.aborted) setBlog(null);
                }
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Error fetching blog:', error);
                    if (!controller.signal.aborted) setBlog(null);
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        fetchBlog();

        return () => {
            controller.abort();
        };
    }, [slug, editorial]);

    useEffect(() => {
        setSaved(isArticleBookmarked(slug, bookmarkSource));
        setActionMessage('');
    }, [slug, bookmarkSource]);

    const shareArticle = async () => {
        try {
            if (navigator.share) {
                await navigator.share({ title: blog.title, url: window.location.href });
                setActionMessage('Article shared.');
                return;
            }
        } catch (error) {
            if (error?.name === 'AbortError') return;
        }
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(window.location.href);
                setActionMessage('Article link copied.');
                return;
            }
            setActionMessage('Could not share this article.');
        } catch {
            setActionMessage('Could not share this article.');
        }
    };

    const toggleSaved = () => {
        try {
            if (saved) localStorage.removeItem(bookmarkKey);
            else localStorage.setItem(bookmarkKey, '1');
            setSaved(!saved);
            setActionMessage(saved ? 'Article removed from saved articles.' : 'Article saved on this browser.');
        } catch {
            setActionMessage('Could not update saved articles.');
        }
    };

    if (loading) return <div style={{ minHeight: '100vh', background: isLight ? '#f8f9fa' : '#030303', color: isLight ? '#1a1a2e' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Loading...</div>;
    if (!blog) return <div style={{ minHeight: '100vh', background: isLight ? '#f8f9fa' : '#030303', color: isLight ? '#1a1a2e' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Blog not found.</div>;

    return (
        <div style={{ minHeight: '100vh', background: isLight ? '#f8f9fa' : '#030303', color: isLight ? '#1a1a2e' : 'white', position: 'relative' }}>


            {/* Navbar Placeholder/Spacer since we have a fixed navbar */}
            <div style={{ height: '80px' }}></div>

            <article className="container" style={{ maxWidth: '800px', padding: '60px 20px 100px', position: 'relative', zIndex: 10 }}>
                <Link to="/blog" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--zinc-400)', marginBottom: '40px', textDecoration: 'none' }}>
                    <ArrowLeft size={16} /> Back to Blog
                </Link>

                <div style={{ marginBottom: '20px', color: 'var(--accent)', fontWeight: 600 }}>{blog.category || 'General'}</div>

                <h1 style={{ fontSize: 'clamp(32px, 4vw, 56px)', lineHeight: 1.1, marginBottom: '32px', fontWeight: 700 }}>
                    {blog.title}
                </h1>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--zinc-800)', paddingBottom: '32px', marginBottom: '40px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        {/* Author Avatar */}
                        {blog.author?.avatar_url ? (
                            <img src={blog.author.avatar_url} alt="" style={{ width: 40, height: 40, borderRadius: '50%' }} />
                        ) : (
                            <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--zinc-800)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <User size={20} />
                            </div>
                        )}
                        <div>
                            <div style={{ fontWeight: 500, color: isLight ? '#1a1a2e' : 'white' }}>{blog.author?.full_name || 'Anonymous'}</div>
                            <div style={{ fontSize: '13px', color: 'var(--zinc-500)', display: 'flex', gap: '12px' }}>
                                {(blog.published_at || blog.created_at) && <span>{new Date(blog.published_at || blog.created_at).toLocaleDateString()}</span>}
                                <span>•</span>
                                <span>{blog.read_time || 5} min read</span>
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '12px' }}>
                        <button type="button" className="icon-btn" aria-label="Share article" title="Share" onClick={shareArticle}><Share2 size={20} /></button>
                        <button type="button" className="icon-btn" aria-label="Save article" aria-pressed={saved} title={saved ? "Remove saved article" : "Save"} onClick={toggleSaved}><Bookmark size={20} fill={saved ? "currentColor" : "none"} /></button>
                    </div>
                </div>

                {actionMessage && <p role="status">{actionMessage}</p>}

                {blog.cover_image && (
                    <img
                        src={blog.cover_image}
                        alt={blog.title}
                        style={{ width: '100%', borderRadius: '16px', marginBottom: '60px', border: '1px solid var(--zinc-800)' }}
                    />
                )}

                {/* Content Area - Render JSON Blocks or Legacy HTML */}
                {articleContent.trim().startsWith('[') ? (
                    <div className="notion-renderer">
                        <NotionViewer content={articleContent} />
                    </div>
                ) : (
                    <div
                        className="blog-content"
                        style={{ fontSize: '18px', lineHeight: 1.8, color: isLight ? '#444' : 'var(--zinc-300)' }}
                        dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
                    >
                    </div>
                )}

                <style>{`
                    .blog-content h1 { font-size: 2.25em; font-weight: 800; margin-top: 1.5em; margin-bottom: 0.5em; color: ${isLight ? '#1a1a2e' : 'white'}; line-height: 1.2; }
                    .blog-content h2 { font-size: 1.75em; font-weight: 700; margin-top: 1.5em; margin-bottom: 0.5em; color: ${isLight ? '#1a1a2e' : 'white'}; line-height: 1.3; }
                    .blog-content h3 { font-size: 1.5em; font-weight: 600; margin-top: 1.5em; margin-bottom: 0.5em; color: ${isLight ? '#1a1a2e' : 'white'}; line-height: 1.4; }
                    
                    .blog-content p { margin-bottom: 1.5em; }
                    
                    .blog-content ul, .blog-content ol { padding-left: 1.5em; margin-bottom: 1.5em; }
                    .blog-content ul { list-style-type: disc; }
                    .blog-content ol { list-style-type: decimal; }
                    .blog-content li { margin-bottom: 0.5em; }
                    
                    .blog-content blockquote {
                        border-left: 4px solid #6366f1;
                        padding-left: 1rem;
                        font-style: italic;
                        color: ${isLight ? '#666' : '#a1a1aa'};
                        margin: 2em 0;
                        background: ${isLight ? 'rgba(99, 102, 241, 0.06)' : 'rgba(99, 102, 241, 0.1)'};
                        padding: 1rem;
                        border-radius: 0 8px 8px 0;
                    }
                    
                    .blog-content pre {
                        background: ${isLight ? '#f0f0f5' : '#18181b'};
                        padding: 1.5em;
                        border-radius: 8px;
                        overflow-x: auto;
                        color: ${isLight ? '#333' : '#e4e4e7'};
                        font-family: 'Fira Code', monospace;
                        margin: 2em 0;
                        border: 1px solid ${isLight ? '#ddd' : '#27272a'};
                    }
                    
                    .blog-content code {
                        background: ${isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.1)'};
                        padding: 0.2em 0.4em;
                        border-radius: 4px;
                        font-size: 0.9em;
                        color: ${isLight ? '#333' : '#e4e4e7'};
                        font-family: monospace;
                    }

                    .blog-content pre code {
                        background: transparent;
                        padding: 0;
                        color: inherit;
                        font-size: 0.9em;
                    }
                    
                    .blog-content img {
                        max-width: 100%;
                        border-radius: 12px;
                        margin: 2em 0;
                        border: 1px solid ${isLight ? '#ddd' : '#27272a'};
                    }

                    .blog-content hr {
                        border: 0;
                        border-top: 1px solid ${isLight ? '#ddd' : '#3f3f46'};
                        margin: 3em 0;
                    }
                    
                    .blog-content a {
                        color: #818cf8;
                        text-decoration: underline;
                        text-underline-offset: 4px;
                    }

                    .blog-content figure {
                        margin: 2em 0;
                    }

                    .blog-content figcaption {
                        font-size: 0.9em;
                        color: ${isLight ? '#666' : '#a1a1aa'};
                        text-align: center;
                        margin-top: -1em;
                    }

                    .blog-content table {
                        width: 100%;
                        border-collapse: collapse;
                        margin: 2em 0;
                        font-size: 0.95em;
                    }

                    .blog-content th, .blog-content td {
                        border: 1px solid ${isLight ? '#ddd' : '#27272a'};
                        padding: 0.65em 0.9em;
                        text-align: left;
                    }

                    .blog-content th {
                        background: ${isLight ? '#f4f4f5' : '#18181b'};
                        font-weight: 600;
                    }
                `}</style>
            </article>
        </div>
    );
}
