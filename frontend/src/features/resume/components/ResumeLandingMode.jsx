import { ArrowRight, CheckCircle2, Sparkles, Upload } from 'lucide-react';

export default function ResumeLandingMode({
  templates,
  selectedTemplate,
  setSelectedTemplate,
  onSelectMode,
}) {
  return (
    <div>
      {/* Choose Your Path */}
      <div style={{ marginBottom: 48 }}>
        <h2 style={{ fontSize: 32, fontWeight: 800, textAlign: 'center', color: 'var(--text-primary)', marginBottom: 12 }}>
          Choose Your Path
        </h2>
        <p style={{ fontSize: 15, textAlign: 'center', color: 'var(--text-secondary)', marginBottom: 32 }}>
          Select your preferred option
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 24 }}>
          {/* Enhance Existing Resume */}
          <div style={{
            background: 'var(--bg-card)', borderRadius: 20, padding: 32,
            border: '1px solid var(--border)', position: 'relative', overflow: 'hidden',
            transition: 'all 0.3s',
            cursor: 'pointer',
          }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'rgba(139,92,246,0.5)';
              e.currentTarget.style.background = 'rgba(139,92,246,0.04)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.background = 'var(--bg-card)';
            }}
            onClick={() => onSelectMode('enhance')}
          >
            <div style={{ position: 'absolute', top: -40, right: -40, width: 200, height: 200, borderRadius: '50%', background: 'rgba(139,92,246,0.04)', pointerEvents: 'none' }} />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, position: 'relative', zIndex: 1 }}>
              <div style={{
                width: 56, height: 56, borderRadius: 16,
                background: 'linear-gradient(135deg, rgba(139,92,246,0.2), rgba(168,85,247,0.1))',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '1px solid rgba(139,92,246,0.2)',
              }}>
                <Upload size={28} color="#a78bfa" />
              </div>
              <span style={{
                padding: '6px 14px', borderRadius: 20,
                background: 'rgba(110,231,183,0.15)', color: '#6ee7b7',
                fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5,
              }}>
                Popular
              </span>
            </div>

            <h3 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8, position: 'relative', zIndex: 1 }}>
              Enhance Existing Resume
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20, position: 'relative', zIndex: 1 }}>
              Upload your current resume and get detailed analysis with AI-powered improvements
            </p>

            <div style={{ marginBottom: 24, position: 'relative', zIndex: 1 }}>
              <h4 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                How it works:
              </h4>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#6ee7b7" /> Upload your PDF or DOCX resume
                </li>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#6ee7b7" /> Get comprehensive ATS analysis
                </li>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#6ee7b7" /> Receive optimization suggestions
                </li>
              </ul>
            </div>

            <button style={{
              width: '100%', padding: '14px 24px', borderRadius: 12,
              background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
              color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, border: 'none',
              cursor: 'pointer', fontFamily: 'inherit', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: 8,
              boxShadow: '0 4px 24px rgba(139,92,246,0.25)',
              transition: 'all 0.3s',
              position: 'relative', zIndex: 1,
            }}>
              Upload Resume <ArrowRight size={16} />
            </button>
          </div>

          {/* Create Resume from Scratch */}
          <div style={{
            background: 'var(--bg-card)', borderRadius: 20, padding: 32,
            border: '1px solid var(--border)', position: 'relative', overflow: 'hidden',
            transition: 'all 0.3s',
            cursor: 'pointer',
          }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'rgba(168,85,247,0.5)';
              e.currentTarget.style.background = 'rgba(168,85,247,0.04)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.background = 'var(--bg-card)';
            }}
            onClick={() => onSelectMode('create')}
          >
            <div style={{ position: 'absolute', top: -40, right: -40, width: 200, height: 200, borderRadius: '50%', background: 'rgba(168,85,247,0.04)', pointerEvents: 'none' }} />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, position: 'relative', zIndex: 1 }}>
              <div style={{
                width: 56, height: 56, borderRadius: 16,
                background: 'linear-gradient(135deg, rgba(168,85,247,0.2), rgba(186,85,211,0.1))',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '1px solid rgba(168,85,247,0.2)',
              }}>
                <Sparkles size={28} color="#d8b4fe" />
              </div>
              <span style={{
                padding: '6px 14px', borderRadius: 20,
                background: 'rgba(99,102,241,0.15)', color: '#818cf8',
                fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5,
              }}>
                New
              </span>
            </div>

            <h3 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8, position: 'relative', zIndex: 1 }}>
              Create Resume from Scratch
            </h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20, position: 'relative', zIndex: 1 }}>
              Tell us about yourself in natural language and we'll create a professional resume
            </p>

            <div style={{ marginBottom: 24, position: 'relative', zIndex: 1 }}>
              <h4 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                How it works:
              </h4>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#a78bfa" /> Fill out natural language form
                </li>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#a78bfa" /> Choose your preferred template
                </li>
                <li style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={14} color="#a78bfa" /> AI creates structured resume
                </li>
              </ul>
            </div>

            <button style={{
              width: '100%', padding: '14px 24px', borderRadius: 12,
              background: 'linear-gradient(135deg, #a855f7, #d946ef)',
              color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, border: 'none',
              cursor: 'pointer', fontFamily: 'inherit', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: 8,
              boxShadow: '0 4px 24px rgba(168,85,247,0.25)',
              transition: 'all 0.3s',
              position: 'relative', zIndex: 1,
            }}>
              Start Creating <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Professional Templates */}
      <div>
        <h2 style={{ fontSize: 24, fontWeight: 800, textAlign: 'center', color: 'var(--text-primary)', marginBottom: 8 }}>
          Professional Templates
        </h2>
        <p style={{ fontSize: 13, textAlign: 'center', color: 'var(--text-secondary)', marginBottom: 28 }}>
          Choose from 3 ATS-optimized templates designed by professionals
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 20 }}>
          {templates.map((template) => (
            <div key={template.id} style={{
              background: 'var(--bg-card)', borderRadius: 20, padding: 24,
              border: '1px solid var(--border)', overflow: 'hidden',
              transition: 'all 0.3s', cursor: 'pointer',
            }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = `${template.color}`;
                e.currentTarget.style.background = `${template.color}08`;
                e.currentTarget.style.transform = 'translateY(-4px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border)';
                e.currentTarget.style.background = 'var(--bg-card)';
                e.currentTarget.style.transform = 'translateY(0)';
              }}
              onClick={() => setSelectedTemplate(template.id)}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
                <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                  {template.name}
                </h3>
                <span style={{
                  padding: '6px 12px', borderRadius: 12,
                  background: `${template.color}15`, color: template.color,
                  fontSize: 13, fontWeight: 800,
                }}>
                  {template.atsScore}% ATS
                </span>
              </div>

              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16 }}>
                {template.desc}
              </p>

              <div style={{
                padding: 16, borderRadius: 12,
                background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                marginBottom: 16, height: 180, overflow: 'hidden',
              }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.6, fontFamily: 'monospace' }}>
                  <div style={{ fontWeight: 700, color: template.color, marginBottom: 4 }}>John Doe</div>
                  <div style={{ fontSize: 10, marginBottom: 8 }}>john@example.com • (123) 456-7890</div>
                  <div style={{ fontSize: 10 }}>
                    • Led development of web applications<br />
                    • Managed cross-functional teams<br />
                    • Improved system performance by 40%
                  </div>
                </div>
              </div>

              <button style={{
                width: '100%', padding: '10px 16px', borderRadius: 10,
                background: selectedTemplate === template.id ? `${template.color}20` : 'var(--bg-tertiary)',
                color: selectedTemplate === template.id ? template.color : 'var(--text-primary)',
                fontSize: 12, fontWeight: 700, border: `1px solid ${selectedTemplate === template.id ? template.color : 'var(--border-light)'}`,
                cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.2s',
              }}>
                {selectedTemplate === template.id ? '✓ Selected' : 'Select Template'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
