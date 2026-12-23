import {
  Award,
  BookOpen,
  Briefcase,
  ChevronRight,
  FileText,
  Layers,
  Layout,
  Loader2,
  Minus,
  Plus,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';

export default function ResumeBuilderForm({
  createFormData,
  setCreateFormData,
  formLabels,
  templates,
  selectedTemplate,
  setSelectedTemplate,
  error,
  generating,
  generateResume,
  onBackToTemplates,
  addEducation,
  removeEducation,
  updateEducation,
  addExperience,
  removeExperience,
  updateExperience,
  addProject,
  removeProject,
  updateProject,
  addAward,
  removeAward,
  updateAward,
}) {
  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <button onClick={onBackToTemplates} style={{
        marginBottom: 20, padding: '8px 14px', borderRadius: 10,
        background: 'var(--bg-tertiary)', border: '1px solid var(--border)',
        color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
        cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
        width: 'fit-content',
      }}>
        <ChevronRight size={13} style={{ transform: 'rotate(180deg)' }} /> Back to Templates
      </button>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 24 }}>
        <div>
          <div style={{
            background: 'var(--bg-card)', borderRadius: 20, padding: 32,
            border: '1px solid var(--border)', marginBottom: 24,
          }}>
            <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <FileText size={22} color="#d8b4fe" />
              Create Your Resume
            </h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 28 }}>
              Fill in your information and we'll generate a professional resume
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>Full Name *</label>
                <input
                  type="text"
                  value={createFormData.fullName}
                  onChange={(e) => setCreateFormData({ ...createFormData, fullName: e.target.value })}
                  placeholder="John Doe"
                  style={{
                    width: '100%', padding: '12px 16px', borderRadius: 12,
                    background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                    color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
                    transition: 'all 0.2s',
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>Email *</label>
                  <input
                    type="email"
                    value={createFormData.email}
                    onChange={(e) => setCreateFormData({ ...createFormData, email: e.target.value })}
                    placeholder="john@example.com"
                    style={{
                      width: '100%', padding: '12px 16px', borderRadius: 12,
                      background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                      color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
                      transition: 'all 0.2s',
                    }}
                    onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
                    onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>Phone</label>
                  <input
                    type="tel"
                    value={createFormData.phone}
                    onChange={(e) => setCreateFormData({ ...createFormData, phone: e.target.value })}
                    placeholder="(123) 456-7890"
                    style={{
                      width: '100%', padding: '12px 16px', borderRadius: 12,
                      background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                      color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
                      transition: 'all 0.2s',
                    }}
                    onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
                    onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>Location</label>
                  <input type="text" value={createFormData.location} onChange={(e) => setCreateFormData({ ...createFormData, location: e.target.value })}
                    placeholder="Chicago, IL" style={{ width: '100%', padding: '12px 16px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none', transition: 'all 0.2s' }}
                    onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'} onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>{formLabels.linkedInUrl}</label>
                  <input type="text" value={createFormData.linkedin} onChange={(e) => setCreateFormData({ ...createFormData, linkedin: e.target.value })}
                    placeholder="linkedin.com/in/yourname" style={{ width: '100%', padding: '12px 16px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none', transition: 'all 0.2s' }}
                    onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'} onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                  />
                </div>
              </div>

              {/* EDUCATION */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <BookOpen size={14} color="#a78bfa" /> Education
                  </label>
                  <button onClick={addEducation} type="button" style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(168,85,247,0.15)', border: '1px solid rgba(168,85,247,0.3)', color: '#c4b5fd', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={12} /> Add Education
                  </button>
                </div>
                {createFormData.education.map((edu, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-secondary)', borderRadius: 14, padding: 16, marginBottom: 10, border: '1px solid var(--border)', position: 'relative' }}>
                    {createFormData.education.length > 1 && (
                      <button onClick={() => removeEducation(idx)} type="button" style={{ position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 6, background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.2)', color: 'var(--error-main, #f87171)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                        <Minus size={12} />
                      </button>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <input placeholder="University / Institution Name *" value={edu.institution} onChange={(e) => updateEducation(idx, 'institution', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                      <input placeholder="Dates (e.g. Jan 2022 – May 2023)" value={edu.dates} onChange={(e) => updateEducation(idx, 'dates', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <input placeholder="Degree (e.g. Master of Science in Business Analytics)" value={edu.degree} onChange={(e) => updateEducation(idx, 'degree', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <input placeholder="Location (e.g. Chicago, IL)" value={edu.location} onChange={(e) => updateEducation(idx, 'location', e.target.value)}
                          style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                        />
                        <input placeholder="GPA (e.g. 3.91/4.0)" value={edu.gpa} onChange={(e) => updateEducation(idx, 'gpa', e.target.value)}
                          style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                        />
                      </div>
                    </div>
                    <input placeholder="Coursework (comma-separated, e.g. Data Mining, Statistics, Machine Learning)" value={edu.coursework} onChange={(e) => updateEducation(idx, 'coursework', e.target.value)}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                    />
                  </div>
                ))}
              </div>

              {/* SKILLS */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Layers size={14} color="#a78bfa" /> Skills
                </label>
                <textarea
                  value={createFormData.skills}
                  onChange={(e) => setCreateFormData({ ...createFormData, skills: e.target.value })}
                  placeholder="List all your skills separated by commas. They'll be auto-categorized.&#10;e.g. Python, R, SQL, Power BI, Tableau, React, MongoDB, AWS, Docker"
                  rows={3}
                  style={{ width: '100%', padding: '12px 16px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none', transition: 'all 0.2s', resize: 'vertical' }}
                  onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                />
              </div>

              {/* EXPERIENCE */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Briefcase size={14} color="#a78bfa" /> Work Experience
                  </label>
                  <button onClick={addExperience} type="button" style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(168,85,247,0.15)', border: '1px solid rgba(168,85,247,0.3)', color: '#c4b5fd', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={12} /> Add Experience
                  </button>
                </div>
                {createFormData.experience.map((exp, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-secondary)', borderRadius: 14, padding: 16, marginBottom: 10, border: '1px solid var(--border)', position: 'relative' }}>
                    {createFormData.experience.length > 1 && (
                      <button onClick={() => removeExperience(idx)} type="button" style={{ position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 6, background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.2)', color: 'var(--error-main, #f87171)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                        <Minus size={12} />
                      </button>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <input placeholder="Company Name *" value={exp.company} onChange={(e) => updateExperience(idx, 'company', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                      <input placeholder="Dates (e.g. Aug 2023 – Present)" value={exp.dates} onChange={(e) => updateExperience(idx, 'dates', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <input placeholder="Job Title (e.g. Business Analyst II)" value={exp.title} onChange={(e) => updateExperience(idx, 'title', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                      <input placeholder="Location (e.g. Chicago, IL)" value={exp.location} onChange={(e) => updateExperience(idx, 'location', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                    </div>
                    <textarea placeholder="Key achievements / responsibilities (one per line)&#10;• Performed data analysis on group insurance accounts&#10;• Developed KPI metrics dashboard using Power BI" value={exp.bullets} onChange={(e) => updateExperience(idx, 'bullets', e.target.value)}
                      rows={3} style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none', resize: 'vertical' }}
                    />
                  </div>
                ))}
              </div>

              {/* PROJECTS */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Layout size={14} color="#a78bfa" /> Projects
                  </label>
                  <button onClick={addProject} type="button" style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(168,85,247,0.15)', border: '1px solid rgba(168,85,247,0.3)', color: '#c4b5fd', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={12} /> Add Project
                  </button>
                </div>
                {createFormData.projects.map((proj, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-secondary)', borderRadius: 14, padding: 16, marginBottom: 10, border: '1px solid var(--border)', position: 'relative' }}>
                    {createFormData.projects.length > 1 && (
                      <button onClick={() => removeProject(idx)} type="button" style={{ position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 6, background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.2)', color: 'var(--error-main, #f87171)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                        <Minus size={12} />
                      </button>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <input placeholder="Project Name *" value={proj.name} onChange={(e) => updateProject(idx, 'name', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                      <input placeholder="Dates (e.g. Aug 2022 – Dec 2022)" value={proj.dates} onChange={(e) => updateProject(idx, 'dates', e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                      />
                    </div>
                    <input placeholder="Technologies (e.g. Python, SQL, Tableau, Spark)" value={proj.tech} onChange={(e) => updateProject(idx, 'tech', e.target.value)}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none', marginBottom: 10 }}
                    />
                    <textarea placeholder="Key achievements (one per line)&#10;• Analyzed financial data for 100,000 borrowers&#10;• Achieved 96% accuracy using Random Forest" value={proj.bullets} onChange={(e) => updateProject(idx, 'bullets', e.target.value)}
                      rows={2} style={{ width: '100%', padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none', resize: 'vertical' }}
                    />
                  </div>
                ))}
              </div>

              {/* LEADERSHIP & AWARDS */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Award size={14} color="#a78bfa" /> Leadership & Awards
                  </label>
                  <button onClick={addAward} type="button" style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(168,85,247,0.15)', border: '1px solid rgba(168,85,247,0.3)', color: '#c4b5fd', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={12} /> Add Award
                  </button>
                </div>
                {createFormData.awards.map((award, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <input placeholder="e.g. Nominated for Chancellor's award at UIC for excellence in academics" value={award} onChange={(e) => updateAward(idx, e.target.value)}
                      style={{ flex: 1, padding: '10px 14px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                    />
                    {createFormData.awards.length > 1 && (
                      <button onClick={() => removeAward(idx)} type="button" style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.2)', color: 'var(--error-main, #f87171)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0, alignSelf: 'center' }}>
                        <Minus size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* PROFESSIONAL SUMMARY */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Star size={14} color="#a78bfa" /> Professional Summary <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--text-muted)' }}>(optional — AI will generate if empty)</span>
                </label>
                <textarea
                  value={createFormData.summary}
                  onChange={(e) => setCreateFormData({ ...createFormData, summary: e.target.value })}
                  placeholder="Brief overview of your professional background and career goals..."
                  rows={3}
                  style={{ width: '100%', padding: '12px 16px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none', transition: 'all 0.2s', resize: 'vertical' }}
                  onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
                />
              </div>

              {error && (
                <div style={{
                  padding: '10px 14px', borderRadius: 10,
                  background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.15)',
                  color: 'var(--error-main, #f87171)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  <XCircle size={16} /> {error}
                </div>
              )}

              <button
                onClick={generateResume}
                disabled={generating || !createFormData.fullName || !createFormData.email}
                style={{
                  width: '100%', marginTop: 20, padding: '14px 24px',
                  borderRadius: 14, border: 'none', cursor: generating ? 'wait' : 'pointer',
                  background: 'linear-gradient(135deg, #a855f7, #d946ef)',
                  color: 'var(--text-primary)', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  transition: 'all 0.3s',
                  boxShadow: '0 4px 24px rgba(168,85,247,0.25)',
                  opacity: generating || !createFormData.fullName || !createFormData.email ? 0.5 : 1,
                }}>
                {generating ? (
                  <><Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} /> Generating with AI...</>
                ) : (
                  <><Sparkles size={18} /> Generate Resume</>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Template Selection Sidebar */}
        <div>
          <div style={{
            background: 'var(--bg-card)', borderRadius: 20, padding: 20,
            border: '1px solid var(--border)', position: 'sticky', top: 20,
          }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 14, color: 'var(--text-primary)' }}>
              Resume Template
            </h3>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Choose your preferred template format
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {templates.map((template) => (
                <button
                  key={template.id}
                  onClick={() => setSelectedTemplate(template.id)}
                  style={{
                    padding: '12px 14px', borderRadius: 12,
                    background: selectedTemplate === template.id ? `${template.color}20` : 'var(--bg-secondary)',
                    border: `1px solid ${selectedTemplate === template.id ? template.color : 'var(--border-light)'}`,
                    color: selectedTemplate === template.id ? template.color : 'var(--text-primary)',
                    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                    textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (selectedTemplate !== template.id) {
                      e.currentTarget.style.background = `${template.color}08`;
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (selectedTemplate !== template.id) {
                      e.currentTarget.style.background = 'var(--bg-secondary)';
                    }
                  }}
                >
                  <span>{template.name}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.6 }}>{template.atsScore}%</span>
                </button>
              ))}
            </div>

            {selectedTemplate && (
              <div style={{
                marginTop: 16, padding: 12, borderRadius: 12,
                background: `${templates.find(t => t.id === selectedTemplate)?.color}12`,
                border: `1px solid ${templates.find(t => t.id === selectedTemplate)?.color}20`,
              }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: templates.find(t => t.id === selectedTemplate)?.color, marginBottom: 4 }}>
                  ✓ Selected Template
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {templates.find(t => t.id === selectedTemplate)?.desc}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
