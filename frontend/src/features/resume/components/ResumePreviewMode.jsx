import { Award, ChevronRight, Download } from 'lucide-react';

const SECTION_TITLE_STYLE = {
  fontSize: '10.5pt',
  fontWeight: 700,
  textTransform: 'uppercase',
  borderBottom: '1.5px solid #000',
  paddingBottom: 2,
  margin: '12px 0 6px',
  letterSpacing: 0.5,
};

export default function ResumePreviewMode({
  generatedResume,
  updateResumeField,
  exportDocx,
  printResume,
  onBackToForm,
  onStartOver,
}) {
  if (!generatedResume) return null;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      {/* Action Bar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: 20, flexWrap: 'wrap', gap: 12,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={onBackToForm} style={{
            padding: '9px 16px', borderRadius: 10,
            background: 'var(--bg-tertiary)', border: '1px solid var(--border-light)',
            color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
            cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5,
          }}>
            <ChevronRight size={13} style={{ transform: 'rotate(180deg)' }} /> Back to Form
          </button>
          <div style={{ padding: '7px 14px', borderRadius: 8, background: 'rgba(168,85,247,0.1)', border: '1px solid rgba(168,85,247,0.2)' }}>
            <span style={{ fontSize: 11, color: '#c4b5fd' }}>✏️ Click any text to edit</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {generatedResume.atsScore && (
            <div style={{
              padding: '7px 14px', borderRadius: 10,
              background: generatedResume.atsScore >= 80 ? 'rgba(110,231,183,0.1)' : 'rgba(251,191,36,0.1)',
              border: `1px solid ${generatedResume.atsScore >= 80 ? 'rgba(110,231,183,0.2)' : 'rgba(251,191,36,0.2)'}`,
              display: 'flex', alignItems: 'center', gap: 6,
            }}>
              <Award size={14} color={generatedResume.atsScore >= 80 ? '#6ee7b7' : '#fbbf24'} />
              <span style={{ fontSize: 12, fontWeight: 700, color: generatedResume.atsScore >= 80 ? '#6ee7b7' : '#fbbf24' }}>
                ATS: {generatedResume.atsScore}%
              </span>
            </div>
          )}
          <button onClick={exportDocx} style={{
            padding: '9px 18px', borderRadius: 10,
            background: 'var(--bg-tertiary)', border: '1px solid var(--border-light)',
            color: 'var(--text-primary)', fontSize: 12, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <Download size={14} /> Download DOCX
          </button>

          <button onClick={printResume} style={{
            padding: '9px 20px', borderRadius: 10,
            background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
            border: 'none', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
            boxShadow: '0 4px 16px rgba(139,92,246,0.25)',
          }}>
            <Download size={14} /> Download PDF
          </button>
        </div>
      </div>

      {/* ── Resume Document (Traditional Format) ── */}
      <div style={{
        background: '#ffffff', borderRadius: 4, padding: '40px 52px',
        color: '#000', boxShadow: '0 2px 20px rgba(0,0,0,0.35)',
        lineHeight: 1.35, fontFamily: "'Times New Roman', Times, Georgia, serif",
        fontSize: '11pt', minHeight: 800,
      }}>
        <div id="resume-print-area">
          <div className="resume-name" contentEditable suppressContentEditableWarning
            style={{
              fontSize: '22pt', fontWeight: 700, textAlign: 'center', textTransform: 'uppercase',
              letterSpacing: 2, marginBottom: 4, fontVariant: 'small-caps', outline: 'none',
              cursor: 'text',
            }}
            onBlur={(e) => updateResumeField('fullName', e.target.innerText)}
          >
            {generatedResume.fullName}
          </div>

          <div className="resume-contact" style={{ textAlign: 'center', fontSize: '9.5pt', color: '#333', marginBottom: 8 }}>
            {[
              generatedResume.email && `✉ ${generatedResume.email}`,
              generatedResume.phone && generatedResume.phone,
              generatedResume.location && `📍 ${generatedResume.location}`,
              generatedResume.linkedin && `in ${generatedResume.linkedin}`,
              generatedResume.portfolio && generatedResume.portfolio,
            ].filter(Boolean).map((item, i, arr) => (
              <span key={i} contentEditable suppressContentEditableWarning style={{ outline: 'none' }}
                onBlur={(e) => {
                  const fields = ['email', 'phone', 'location', 'linkedin', 'portfolio'];
                  const fieldIdx = [generatedResume.email, generatedResume.phone, generatedResume.location, generatedResume.linkedin, generatedResume.portfolio]
                    .filter(Boolean).indexOf(item.replace('✉ ', '').replace('📍 ', '').replace(/^in\s/, ''));
                  if (fieldIdx >= 0 && fields[fieldIdx]) updateResumeField(fields[fieldIdx], e.target.innerText);
                }}
              >
                {item}{i < arr.length - 1 ? '  |  ' : ''}
              </span>
            ))}
          </div>

          {generatedResume.education?.length > 0 && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>EDUCATION</div>
              {generatedResume.education.map((edu, i) => (
                <div key={i} style={{ marginBottom: 8 }}>
                  <div className="entry-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span className="entry-institution" contentEditable suppressContentEditableWarning
                      style={{ fontWeight: 700, fontSize: '11pt', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`education.${i}.institution`, e.target.innerText)}
                    >{edu.institution || 'University Name'}</span>
                    <span className="entry-date" contentEditable suppressContentEditableWarning
                      style={{ fontWeight: 700, fontSize: '10pt', whiteSpace: 'nowrap', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`education.${i}.graduationDate`, e.target.innerText)}
                    >{edu.graduationDate}</span>
                  </div>
                  <div className="entry-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span className="entry-subtitle" contentEditable suppressContentEditableWarning
                      style={{ fontStyle: 'italic', fontSize: '10pt', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`education.${i}.degree`, e.target.innerText)}
                    >{edu.degree}{edu.gpa ? `, GPA: ${edu.gpa}` : ''}</span>
                    <span className="entry-location" contentEditable suppressContentEditableWarning
                      style={{ fontStyle: 'italic', fontSize: '10pt', whiteSpace: 'nowrap', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`education.${i}.location`, e.target.innerText)}
                    >{edu.location}</span>
                  </div>
                  {edu.highlights?.length > 0 && (
                    <div className="entry-detail" contentEditable suppressContentEditableWarning
                      style={{ fontSize: '9.5pt', margin: '2px 0', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`education.${i}.highlights`, e.target.innerText.split(/[•,]/).map(s => s.trim()).filter(Boolean))}
                    >
                      Coursework: {edu.highlights.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {generatedResume.skills && Object.values(generatedResume.skills).some(v => v?.length > 0) && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>SKILLS</div>
              <div>
                {Object.entries(generatedResume.skills).filter(([_, v]) => v?.length > 0).map(([cat, items]) => (
                  <div key={cat} className="skill-line" style={{ fontSize: '10pt', margin: '2px 0' }}>
                    <span className="skill-label" style={{ fontWeight: 700, textTransform: 'capitalize' }}>
                      {cat === 'languages' ? 'Programming Languages' : cat === 'frameworks' ? 'Frameworks & Libraries' : cat === 'tools' ? 'Tools & Platforms' : cat === 'databases' ? 'Database Management Systems' : cat}:
                    </span>{' '}
                    <span contentEditable suppressContentEditableWarning style={{ outline: 'none' }}
                      onBlur={(e) => updateResumeField(`skills.${cat}`, e.target.innerText.split(',').map(s => s.trim()).filter(Boolean))}
                    >{items.join(', ')}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {generatedResume.experience?.length > 0 && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>EXPERIENCE</div>
              {generatedResume.experience.map((job, i) => (
                <div key={i} style={{ marginBottom: 10 }}>
                  <div className="entry-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span className="entry-institution" contentEditable suppressContentEditableWarning
                      style={{ fontWeight: 700, fontSize: '11pt', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`experience.${i}.company`, e.target.innerText)}
                    >{job.company}</span>
                    <span className="entry-date" contentEditable suppressContentEditableWarning
                      style={{ fontWeight: 700, fontSize: '10pt', whiteSpace: 'nowrap', outline: 'none' }}
                      onBlur={(e) => {
                        const parts = e.target.innerText.split('–').map(s => s.trim());
                        updateResumeField(`experience.${i}.startDate`, parts[0] || '');
                        updateResumeField(`experience.${i}.endDate`, parts[1] || '');
                      }}
                    >{[job.startDate, job.endDate].filter(Boolean).join(' – ')}</span>
                  </div>
                  <div className="entry-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span className="entry-subtitle" contentEditable suppressContentEditableWarning
                      style={{ fontStyle: 'italic', fontSize: '10pt', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`experience.${i}.title`, e.target.innerText)}
                    >{job.title}</span>
                    <span className="entry-location" contentEditable suppressContentEditableWarning
                      style={{ fontStyle: 'italic', fontSize: '10pt', whiteSpace: 'nowrap', outline: 'none' }}
                      onBlur={(e) => updateResumeField(`experience.${i}.location`, e.target.innerText)}
                    >{job.location}</span>
                  </div>
                  <ul style={{ paddingLeft: 16, margin: '3px 0 0' }}>
                    {job.bullets?.map((b, j) => (
                      <li key={j} contentEditable suppressContentEditableWarning
                        style={{ fontSize: '10pt', margin: '2px 0', lineHeight: 1.4, outline: 'none' }}
                        onBlur={(e) => {
                          const next = [...job.bullets]; next[j] = e.target.innerText;
                          updateResumeField(`experience.${i}.bullets`, next);
                        }}
                      >{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}

          {generatedResume.projects?.length > 0 && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>PROJECTS</div>
              {generatedResume.projects.map((proj, i) => (
                <div key={i} style={{ marginBottom: 8 }}>
                  <div className="entry-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <div>
                      <span contentEditable suppressContentEditableWarning
                        style={{ fontWeight: 700, fontSize: '11pt', outline: 'none' }}
                        onBlur={(e) => updateResumeField(`projects.${i}.name`, e.target.innerText)}
                      >{proj.name}</span>
                      {proj.tech && (
                        <>
                          {' | '}
                          <span contentEditable suppressContentEditableWarning
                            style={{ fontStyle: 'italic', fontSize: '10pt', outline: 'none' }}
                            onBlur={(e) => updateResumeField(`projects.${i}.tech`, e.target.innerText)}
                          >{proj.tech}</span>
                        </>
                      )}
                    </div>
                    {proj.dates && (
                      <span className="entry-date" contentEditable suppressContentEditableWarning
                        style={{ fontWeight: 700, fontSize: '10pt', whiteSpace: 'nowrap', outline: 'none' }}
                        onBlur={(e) => updateResumeField(`projects.${i}.dates`, e.target.innerText)}
                      >{proj.dates}</span>
                    )}
                  </div>
                  <ul style={{ paddingLeft: 16, margin: '3px 0 0' }}>
                    {proj.bullets?.map((b, j) => (
                      <li key={j} contentEditable suppressContentEditableWarning
                        style={{ fontSize: '10pt', margin: '2px 0', lineHeight: 1.4, outline: 'none' }}
                        onBlur={(e) => {
                          const next = [...proj.bullets]; next[j] = e.target.innerText;
                          updateResumeField(`projects.${i}.bullets`, next);
                        }}
                      >{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}

          {generatedResume.summary && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>PROFESSIONAL SUMMARY</div>
              <p contentEditable suppressContentEditableWarning
                style={{ fontSize: '10pt', lineHeight: 1.45, margin: '2px 0', outline: 'none' }}
                onBlur={(e) => updateResumeField('summary', e.target.innerText)}
              >{generatedResume.summary}</p>
            </>
          )}

          {generatedResume.certifications?.length > 0 && (
            <>
              <div className="section-title" style={SECTION_TITLE_STYLE}>LEADERSHIP & AWARDS</div>
              <ul style={{ paddingLeft: 16, margin: '3px 0' }}>
                {generatedResume.certifications.map((c, i) => (
                  <li key={i} contentEditable suppressContentEditableWarning
                    style={{ fontSize: '10pt', margin: '2px 0', lineHeight: 1.4, outline: 'none' }}
                    onBlur={(e) => {
                      const next = [...generatedResume.certifications]; next[i] = e.target.innerText;
                      updateResumeField('certifications', next);
                    }}
                  >{c}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {/* Bottom Actions */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14,
        marginTop: 24,
      }}>
        <button onClick={onStartOver} style={{
          padding: '10px 22px', borderRadius: 10,
          background: 'var(--bg-tertiary)', border: '1px solid var(--border-light)',
          color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
          cursor: 'pointer', fontFamily: 'inherit',
        }}>
          Start Over
        </button>
        <button onClick={printResume} style={{
          padding: '10px 24px', borderRadius: 10,
          background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
          border: 'none', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700,
          cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 7,
          boxShadow: '0 4px 20px rgba(139,92,246,0.25)',
        }}>
          <Download size={15} /> Save as PDF
        </button>
      </div>
    </div>
  );
}
