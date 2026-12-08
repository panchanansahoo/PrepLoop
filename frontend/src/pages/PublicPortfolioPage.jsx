import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Briefcase, Github, Globe, Loader2, Mail, MapPin, Star, ExternalLink, Code, Sparkles, GitFork, Calendar, GraduationCap, Award, Phone, Twitter, Linkedin } from 'lucide-react';
import { authFetch } from '../utils/authFetch';
import { buildApiUrl } from '../utils/safeApiUrl';
import { API_URL } from '../config/api.js';
import './PublicPortfolioPage.css';

function normalizePortfolioData(data) {
  const profile = data?.portfolio || data || {};
  const basics = profile.basics || {};
  const socials = profile.socials || {};
  const skills = profile.skills || {};
  const experience = Array.isArray(profile.experience) ? profile.experience : [];
  const education = Array.isArray(profile.education) ? profile.education : [];

  return {
    basics: {
      name: basics.name || 'Public Profile',
      title: basics.title || '',
      photo: basics.photo || '',
      location: basics.location || '',
      email: basics.email || '',
      website: basics.website || '',
      summary: basics.summary || '',
    },
    socials: {
      github: socials.github || '',
      linkedin: socials.linkedin || '',
      twitter: socials.twitter || '',
      portfolio: socials.portfolio || '',
    },
    skills: {
      languages: Array.isArray(skills.languages) ? skills.languages : [],
      frameworks: Array.isArray(skills.frameworks) ? skills.frameworks : [],
      tools: Array.isArray(skills.tools) ? skills.tools : [],
      domains: Array.isArray(skills.domains) ? skills.domains : [],
    },
    experience,
    education,
    projects: Array.isArray(profile.projects) ? profile.projects : [],
    achievements: Array.isArray(profile.achievements) ? profile.achievements : [],
    portfolioMeta: profile.portfolioMeta || {},
  };
}

function SkillChip({ label, category }) {
  return <span className={`pp-chip pp-chip-${category}`}>{label}</span>;
}

function ExperienceItem({ item, index }) {
  const isObj = typeof item === 'object' && item !== null;
  const role = isObj ? (item.role || item.title || `Role ${index + 1}`) : String(item);
  const company = isObj ? (item.company || '') : '';
  const start = isObj ? (item.startDate || item.start || '') : '';
  const end = isObj ? (item.endDate || item.end || 'Present') : '';
  const achievements = isObj && Array.isArray(item.achievements) ? item.achievements : [];

  return (
    <div className="pp-exp-item">
      <div className="pp-exp-dot" />
      <div className="pp-exp-body">
        <div className="pp-exp-header">
          <strong className="pp-exp-role">{role}</strong>
          {company && <span className="pp-exp-company"><Briefcase size={13} /> {company}</span>}
        </div>
        {(start || end) && (
          <span className="pp-exp-dates"><Calendar size={12} /> {start}{start && end ? ' – ' : ''}{end}</span>
        )}
        {achievements.length > 0 && (
          <ul className="pp-exp-bullets">
            {achievements.slice(0, 3).map((a, i) => <li key={`ach-${i}-${String(a).slice(0, 24).replace(/\s+/g, '_')}`}>{a}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function EducationItem({ item }) {
  const isObj = typeof item === 'object' && item !== null;
  const institute = isObj ? (item.institute || item.school || '') : String(item);
  const degree = isObj ? (item.degree || '') : '';
  const year = isObj ? (item.year || '') : '';

  return (
    <div className="pp-edu-item">
      <GraduationCap size={16} className="pp-edu-icon" />
      <div>
        <strong>{institute}</strong>
        {degree && <div className="pp-edu-degree">{degree}</div>}
        {year && <div className="pp-edu-year">{year}</div>}
      </div>
    </div>
  );
}

function sanitizeUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return null;
}

function formatSocialUrl(value, basePrefix) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  const cleanHandle = trimmed.replace(/^[@/]+/, '');
  return `${basePrefix}${cleanHandle}`;
}

function ProjectCard({ project, index }) {
  const isObj = typeof project === 'object' && project !== null;
  const name = isObj ? (project.name || `Project ${index + 1}`) : `Project ${index + 1}`;
  const description = isObj ? (project.description || '') : String(project);
  const stack = isObj && Array.isArray(project.stack) ? project.stack : [];
  const repoUrl = isObj ? sanitizeUrl(project.repoUrl) : null;
  const liveUrl = isObj ? sanitizeUrl(project.liveUrl) : null;
  const stars = isObj ? (project.metrics?.stars || 0) : 0;
  const forks = isObj ? (project.metrics?.forks || 0) : 0;
  const language = isObj ? (project.stack?.[0] || '') : '';

  return (
    <article className="pp-project-card">
      <div className="pp-project-header">
        <h3 className="pp-project-name">{name}</h3>
        {language && <span className="pp-project-lang">{language}</span>}
      </div>
      {description && <p className="pp-project-desc">{description}</p>}
      {stack.length > 0 && (
        <div className="pp-project-stack">
          {stack.slice(0, 5).map((s) => <span key={s} className="pp-project-tag">{s}</span>)}
        </div>
      )}
      <div className="pp-project-footer">
        <div className="pp-project-stats">
          {stars > 0 && <span><Star size={13} /> {stars}</span>}
          {forks > 0 && <span><GitFork size={13} /> {forks}</span>}
        </div>
        <div className="pp-project-links">
          {repoUrl && (
            <a href={repoUrl} target="_blank" rel="noreferrer" className="pp-project-link">
              <Github size={14} /> Code
            </a>
          )}
          {liveUrl && (
            <a href={liveUrl} target="_blank" rel="noreferrer" className="pp-project-link pp-project-link-live">
              <ExternalLink size={14} /> Live
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

export default function PublicPortfolioPage() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const generatedSite = searchParams.get('site') === '1';
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchPortfolio() {
      if (!slug) return;
      setLoading(true);
      setError(null);
      try {
        const token = localStorage.getItem('token') || sessionStorage.getItem('token');
        const headers = token ? { Authorization: `Bearer ${token}` } : {};

        const path = encodeURIComponent(slug);
        const request = (endpoint) => authFetch(
          buildApiUrl(endpoint, { rawBaseUrl: API_URL, apiPrefix: '/api' }),
          { headers }
        );
        let res = generatedSite
          ? await request(`/portfolio/public/${path}?site=1`)
          : await request(`/user/portfolio/public/${path}`);
        if (!generatedSite && res.status === 404) {
          res = await request(`/portfolio/public/${path}`);
        }
        if (res.status === 404) { if (!cancelled) setError('not-found'); return; }
        if (res.status === 403) { if (!cancelled) setError('private'); return; }
        if (!res.ok) throw new Error('Failed to load');
        const data = await res.json();
        if (!cancelled) setPortfolio(normalizePortfolioData(data));
      } catch (err) {
        console.error('Public portfolio fetch error:', err);
        if (!cancelled) setError('error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchPortfolio();
    return () => { cancelled = true; };
  }, [slug, generatedSite]);

  const visibility = portfolio?.portfolioMeta?.visibility;
  useEffect(() => {
    if (visibility !== 'unlisted' && visibility !== 'private') return;
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.append(robots);
    return () => robots.remove();
  }, [visibility]);

  const pageTitle = useMemo(() => {
    if (!portfolio?.basics?.name) return 'PrepLoop';
    return `${portfolio.basics.name} — Portfolio`;
  }, [portfolio]);

  useEffect(() => {
    document.title = pageTitle;
    return () => { document.title = 'PrepLoop'; };
  }, [pageTitle]);

  if (loading) {
    return (
      <div className="pp-page pp-page-loading">
        <div className="pp-shell pp-loading-card">
          <Loader2 className="pp-spin" size={24} />
          <p>Loading portfolio…</p>
        </div>
      </div>
    );
  }

  if (error === 'not-found') {
    return (
      <div className="pp-page">
        <div className="pp-shell pp-state-card">
          <BadgeCheck size={28} className="pp-state-icon" />
          <h1>Portfolio not found</h1>
          <p>This portfolio link is missing or has not been published yet.</p>
          <Link to="/" className="pp-back-link"><ArrowLeft size={16} /> Back to home</Link>
        </div>
      </div>
    );
  }

  if (error === 'private') {
    return (
      <div className="pp-page">
        <div className="pp-shell pp-state-card">
          <BadgeCheck size={28} className="pp-state-icon" />
          <h1>This portfolio is private</h1>
          <p>The owner has not made this portfolio public yet.</p>
          <Link to="/" className="pp-back-link"><ArrowLeft size={16} /> Back to home</Link>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pp-page">
        <div className="pp-shell pp-state-card">
          <Sparkles size={28} className="pp-state-icon" />
          <h1>Could not load portfolio</h1>
          <p>Please try again in a moment.</p>
          <Link to="/" className="pp-back-link"><ArrowLeft size={16} /> Back to home</Link>
        </div>
      </div>
    );
  }

  if (!portfolio) return null;

  const { basics, socials, skills, experience, education, projects, achievements } = portfolio;
  const profileTheme = ['aurora', 'midnight', 'sunrise'].includes(portfolio?.portfolioMeta?.theme)
    ? portfolio.portfolioMeta.theme
    : 'aurora';
  const initials = (basics.name || 'U').slice(0, 2).toUpperCase();
  const githubUrl = formatSocialUrl(socials.github, 'https://github.com/');
  const linkedinUrl = formatSocialUrl(socials.linkedin, 'https://linkedin.com/in/');
  const twitterUrl = formatSocialUrl(socials.twitter, 'https://twitter.com/');
  const allSkills = [
    ...skills.languages.map((s) => ({ label: s, cat: 'lang' })),
    ...skills.frameworks.map((s) => ({ label: s, cat: 'fw' })),
    ...skills.tools.map((s) => ({ label: s, cat: 'tool' })),
    ...skills.domains.map((s) => ({ label: s, cat: 'domain' })),
  ];
  const featuredProjects = projects.filter((p) => p?.featured).length > 0
    ? projects.filter((p) => p?.featured)
    : projects.slice(0, 6);

  const { template, branding } = portfolio.portfolioMeta;
  const layout = ['minimal', 'dark', 'creative', 'fresher'].includes(template) ? template : '';
  const hexColor = (value) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : undefined;
  const allowedFonts = new Set([
    "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    "'Poppins', sans-serif",
    "'Merriweather', serif",
    "'Fira Sans', sans-serif",
  ]);
  const customStyle = layout ? {
    '--pp-brand-primary': hexColor(branding?.primaryColor),
    '--pp-brand-accent': hexColor(branding?.accentColor),
    fontFamily: allowedFonts.has(branding?.fontFamily) ? branding.fontFamily : undefined,
  } : undefined;

  return (
    <div className={`pp-page pp-theme-${profileTheme}`} data-template={layout || undefined} style={customStyle}>
      <div className="pp-aurora" />
      <div className="pp-aurora pp-aurora-2" />

      <div className="pp-shell">
        <nav className="pp-nav">
          <Link to="/" className="pp-back-link">
            <ArrowLeft size={16} /> PrepLoop
          </Link>
          <span className="pp-nav-badge"><Sparkles size={12} /> Portfolio</span>
        </nav>

        {portfolio?.portfolioMeta?.isOwner && portfolio?.portfolioMeta?.visibility === 'private' && (
          <div className="pp-owner-preview-banner" style={{
            background: 'rgba(234, 179, 8, 0.12)',
            border: '1px solid rgba(234, 179, 8, 0.3)',
            borderRadius: 12,
            padding: '12px 16px',
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            color: '#fef08a'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 18 }}>👁️</span>
              <span style={{ fontSize: 13 }}>
                <strong>Private preview</strong> · Only you can see this portfolio.
              </span>
            </div>
            <Link to="/profile" style={{
              background: '#eab308',
              color: '#000',
              fontWeight: 600,
              fontSize: 12,
              padding: '6px 12px',
              borderRadius: 6,
              textDecoration: 'none',
              whiteSpace: 'nowrap'
            }}>
              Make Public
            </Link>
          </div>
        )}

        {/* ── Hero ── */}
        <header className="pp-hero">
          <div className="pp-hero-grid">
            <div className="pp-avatar-wrap">
              <div className="pp-avatar">
                {basics.photo
                  ? <img src={basics.photo} alt={basics.name} />
                  : initials}
              </div>
              {githubUrl && (
                <a
                  href={githubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pp-avatar-github"
                  aria-label="GitHub"
                >
                  <Github size={16} />
                </a>
              )}
            </div>

            <div className="pp-hero-copy">
              <div className="pp-badges">
                {basics.title && <span className="pp-badge"><Briefcase size={13} /> {basics.title}</span>}
                <span className="pp-badge pp-badge-verified"><BadgeCheck size={13} /> Verified Profile</span>
              </div>

              <h1 className="pp-hero-name">{basics.name}</h1>

              {basics.summary && <p className="pp-summary">{basics.summary}</p>}

              <div className="pp-meta-row">
                {basics.location && <span><MapPin size={13} /> {basics.location}</span>}
                {basics.email && (
                  <a href={`mailto:${basics.email}`}><Mail size={13} /> {basics.email}</a>
                )}
                {basics.website && (
                  <a
                    href={basics.website.startsWith('http') ? basics.website : `https://${basics.website}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Globe size={13} /> Website <ExternalLink size={11} />
                  </a>
                )}
              </div>

              <div className="pp-actions">
                {githubUrl && (
                  <a href={githubUrl} target="_blank" rel="noreferrer" className="pp-action-btn">
                    <Github size={15} /> GitHub
                  </a>
                )}
                {linkedinUrl && (
                  <a
                    href={linkedinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="pp-action-btn pp-action-btn-linkedin"
                  >
                    <Linkedin size={15} /> LinkedIn
                  </a>
                )}
                {twitterUrl && (
                  <a href={twitterUrl} target="_blank" rel="noreferrer" className="pp-action-btn pp-action-btn-ghost">
                    <Twitter size={15} /> Twitter
                  </a>
                )}
                {basics.email && (
                  <a href={`mailto:${basics.email}`} className="pp-action-btn pp-action-btn-ghost">
                    <Mail size={15} /> Contact
                  </a>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* ── Body Grid ── */}
        <div className="pp-body">

          {/* Skills */}
          {allSkills.length > 0 && (
            <section className="pp-card pp-card-wide">
              <h2 className="pp-section-title"><Code size={18} /> Skills &amp; Technologies</h2>
              <div className="pp-chip-wrap">
                {allSkills.map(({ label, cat }, idx) => (
                  <SkillChip key={`${cat}-${label}-${idx}`} label={label} category={cat} />
                ))}
              </div>
            </section>
          )}

          {/* Experience */}
          {experience.length > 0 && (
            <section className="pp-card pp-experience-card">
              <h2 className="pp-section-title"><Briefcase size={18} /> Experience</h2>
              <div className="pp-exp-timeline">
                {experience.slice(0, 6).map((item, i) => (
                  <ExperienceItem key={item?.id || `exp-${i}-${(item?.company || '').replace(/\s+/g, '_')}`} item={item} index={i} />
                ))}
              </div>
            </section>
          )}

          {/* Education */}
          {education.length > 0 && (
            <section className="pp-card">
              <h2 className="pp-section-title"><GraduationCap size={18} /> Education</h2>
              <div className="pp-edu-list">
                {education.map((item, i) => (
                  <EducationItem key={item?.id || `edu-${i}-${(item?.institute || item?.school || '').replace(/\s+/g, '_')}`} item={item} />
                ))}
              </div>
            </section>
          )}

          {/* Projects */}
          {featuredProjects.length > 0 && (
            <section className="pp-card pp-card-wide pp-projects-card">
              <h2 className="pp-section-title"><Star size={18} /> Featured Projects</h2>
              <div className="pp-project-grid">
                {featuredProjects.map((project, i) => (
                  <ProjectCard key={project?.id || i} project={project} index={i} />
                ))}
              </div>
            </section>
          )}

          {/* Achievements */}
          {achievements.length > 0 && (
            <section className="pp-card pp-card-wide">
              <h2 className="pp-section-title"><Award size={18} /> Achievements</h2>
              <ul className="pp-achievements-list">
                {achievements.map((item, i) => (
                  <li key={`ach-item-${i}-${typeof item === 'string' ? item.slice(0, 20).replace(/\s+/g, '_') : (item?.id || item?.title || i)}`} className="pp-achievement-item">
                    <Award size={14} className="pp-achievement-icon" />
                    <span>{typeof item === 'string' ? item : item?.title || JSON.stringify(item)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* ── Footer ── */}
        <footer className="pp-footer">
          <p>Built with <Sparkles size={13} className="pp-footer-spark" /> <a href="https://preploop.me" target="_blank" rel="noreferrer">PrepLoop</a></p>
        </footer>
      </div>
    </div>
  );
}
