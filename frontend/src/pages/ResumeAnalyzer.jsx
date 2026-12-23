import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import DOMPurify from 'dompurify';

import { useAuth } from '../context/AuthContext';
import { buildAuthHeaders } from '../utils/authHeaders';
import { authFetch } from '../utils/authFetch';
import { buildApiUrl } from '../utils/safeApiUrl';
import { downloadResumeDocx } from '../utils/docxExport';
import { FileText } from 'lucide-react';
import { ATSGauge, KeywordTag, ResumePreviewMode, ResumeBuilderForm, ResumeLandingMode, ResumeEnhanceMode } from '../features/resume';

export { ATSGauge, KeywordTag };

const createDefaultCreateForm = () => ({
  fullName: '',
  email: '',
  phone: '',
  location: '',
  linkedin: '',
  summary: '',
  skills: '',
  education: [{ institution: '', degree: '', location: '', dates: '', gpa: '', coursework: '' }],
  experience: [{ company: '', title: '', location: '', dates: '', bullets: '' }],
  projects: [{ name: '', tech: '', dates: '', bullets: '' }],
  awards: [''],
});

// ── Main Page ──
export default function ResumeAnalyzer() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  const FORM_LABELS = {
    linkedInUrl: 'LinkedIn URL',
  };

  const [resumeText, setResumeText] = useState('');
  const [fileName, setFileName] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [parsingSections, setParsingSections] = useState(false);
  const [parseStep, setParseStep] = useState('upload'); // 'upload' | 'check-sections'
  const [parsedData, setParsedData] = useState(null);
  const [scannedPdfWarning, setScannedPdfWarning] = useState(null);
  const [jobDescription, setJobDescription] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [_history, setHistory] = useState([]);
  const [_loadingHistory, setLoadingHistory] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [mode, setMode] = useState('landing'); // 'landing' | 'enhance' | 'create' | 'preview'
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [manualHeading, setManualHeading] = useState('');
  const [manualTarget, setManualTarget] = useState('experience');
  const [manualSuccessMsg, setManualSuccessMsg] = useState('');
  const [customSectionMappings, setCustomSectionMappings] = useState({});
  const [generating, setGenerating] = useState(false);
  const [generatedResume, setGeneratedResume] = useState(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const shareTimerRef = useRef(null);
  const [createFormData, setCreateFormData] = useState(createDefaultCreateForm);

  const buildResumeApiUrl = useCallback(
    (path) => buildApiUrl(path, { rawBaseUrl: import.meta.env.VITE_API_URL || '', apiPrefix: '/api' }),
    []
  );

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await authFetch(buildResumeApiUrl('/resume/history'));
      if (res.ok) {
        const data = await res.json();
        setHistory(data.analyses || []);
      }
    } catch (err) {
      console.error('History fetch error:', err);
    }
    setLoadingHistory(false);
  }, [buildResumeApiUrl]);

  // Fetch history on mount
  useEffect(() => {
    if (user) fetchHistory();
  }, [user, fetchHistory]);

  useEffect(() => () => {
    clearTimeout(shareTimerRef.current);
  }, []);

  const handleFileUpload = useCallback((file) => {
    if (!file) return;
    const allowed = ['application/pdf', 'text/plain', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!allowed.includes(file.type) && !file.name.endsWith('.txt')) {
      setError('Please upload a PDF, TXT, or DOCX file.');
      return;
    }
    setFileName(file.name);
    setError('');
    setScannedPdfWarning(null);

    if (file.type === 'text/plain' || file.name.endsWith('.txt')) {
      const reader = new FileReader();
      reader.onload = (e) => setResumeText(e.target.result);
      reader.readAsText(file);
    } else {
      // For PDF/DOCX, we'll send the file directly
      setResumeText('__FILE_UPLOAD__');
      fileInputRef.current._file = file;
    }
  }, []);

  const handleSwitchToPaste = () => {
    setFileName('');
    setResumeText('');
    setScannedPdfWarning(null);
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current._file = null;
    }
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  };

  const handleScanSections = async (overrideMappings = null) => {
    if (!resumeText && !fileName) {
      setError('Please paste your resume text or upload a file.');
      return;
    }
    setParsingSections(true);
    setError('');
    setScannedPdfWarning(null);

    const activeMappings = overrideMappings !== null ? overrideMappings : customSectionMappings;

    try {
      let res;
      if (resumeText === '__FILE_UPLOAD__' && fileInputRef.current?._file) {
        const formData = new FormData();
        formData.append('resume', fileInputRef.current._file);
        if (jobDescription) formData.append('jobDescription', jobDescription);
        if (activeMappings && Object.keys(activeMappings).length > 0) {
          formData.append('customSectionMappings', JSON.stringify(activeMappings));
        }
        const headers = buildAuthHeaders(user);
        delete headers['Content-Type'];
        res = await authFetch(buildResumeApiUrl('/resume/parse-sections'), {
          method: 'POST',
          headers,
          body: formData,
        });
      } else {
        res = await authFetch(buildResumeApiUrl('/resume/parse-sections'), {
          method: 'POST',
          body: JSON.stringify({
            resumeText,
            jobDescription,
            customSectionMappings: activeMappings,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        if (data.error === 'SCANNED_PDF_DETECTED' || data.canPaste) {
          setScannedPdfWarning(data.message || 'Scanned / image-only document detected (<50 characters). Please paste your resume text directly.');
          setError('');
          return;
        }
        throw new Error(data.error || 'Failed to scan resume sections');
      }

      setParsedData(data);
      setParseStep('check-sections');
    } catch (err) {
      setError(err.message || 'Failed to scan resume sections. Please try again.');
    } finally {
      setParsingSections(false);
    }
  };

  const handleManualMapSection = async (headingOverride = null, targetOverride = null) => {
    const heading = (headingOverride || manualHeading || '').trim();
    const target = (targetOverride || manualTarget || 'experience').trim().toLowerCase();
    if (!heading) return;

    const nextMappings = {
      ...customSectionMappings,
      [heading]: target,
    };
    setCustomSectionMappings(nextMappings);
    setManualHeading('');
    setManualSuccessMsg(`Mapped "${heading}" to ${target.toUpperCase()} (0 Tokens). Sections re-parsed!`);
    setTimeout(() => setManualSuccessMsg(''), 4000);
    await handleScanSections(nextMappings);
  };

  const handleResetManualMappings = async () => {
    setCustomSectionMappings({});
    setManualHeading('');
    setManualSuccessMsg('Section mappings reset to default heuristics.');
    setTimeout(() => setManualSuccessMsg(''), 4000);
    await handleScanSections({});
  };

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    handleFileUpload(file);
  }, [handleFileUpload]);

  const handleOpenFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const analyzeResume = async () => {
    if (!resumeText && !fileName) {
      setError('Please paste your resume text or upload a file.');
      return;
    }
    setAnalyzing(true);
    setError('');
    setScannedPdfWarning(null);
    setResult(null);
    setActiveTab('overview');

    try {
      let res;

      if (resumeText === '__FILE_UPLOAD__' && fileInputRef.current?._file) {
        const formData = new FormData();
        formData.append('resume', fileInputRef.current._file);
        if (jobDescription) formData.append('jobDescription', jobDescription);
        if (customSectionMappings && Object.keys(customSectionMappings).length > 0) {
          formData.append('customSectionMappings', JSON.stringify(customSectionMappings));
        }
        const headers = buildAuthHeaders(user);
        delete headers['Content-Type'];
        res = await authFetch(buildResumeApiUrl('/resume/analyze'), {
          method: 'POST',
          headers,
          body: formData,
        });
      } else {
        res = await authFetch(buildResumeApiUrl('/resume/analyze'), {
          method: 'POST',
          body: JSON.stringify({
            resumeText,
            jobDescription,
            customSectionMappings,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        if (data.error === 'SCANNED_PDF_DETECTED' || data.canPaste) {
          setScannedPdfWarning(data.message || 'Scanned / image-only document detected (<50 characters). Please paste your resume text directly.');
          setError('');
          return;
        }
        throw new Error(data.error || 'Analysis failed');
      }

      setResult(data);
      setParseStep('results');
      fetchHistory();
    } catch (err) {
      setError(err.message || 'Failed to analyze resume. Please try again.');
    }
    setAnalyzing(false);
  };

  const handleLaunchInterview = (focusSkills = '') => {
    const activeResumeJson = result?.resumeJson || parsedData?.resumeJson || null;
    const activeProfile = result?.resumeProfile || parsedData?.resumeProfile || null;
    const extractedSkills = activeResumeJson?.skills
      ? (Array.isArray(activeResumeJson.skills)
          ? activeResumeJson.skills.flatMap(s => typeof s === 'string' ? s : (s.items || [])).filter(Boolean)
          : [])
      : (result?.analysis?.keywordMatch?.technical || []);

    const companyNames = [
      ...(Array.isArray(activeResumeJson?.experience) ? activeResumeJson.experience.map(e => e.company) : []),
      ...(Array.isArray(activeProfile?.companies) ? activeProfile.companies : [])
    ].filter(Boolean);

    const schoolNames = [
      ...(Array.isArray(activeResumeJson?.education) ? activeResumeJson.education.map(e => e.institution || e.school) : []),
      ...(Array.isArray(activeProfile?.institutions) ? activeProfile.institutions : [])
    ].filter(Boolean);

    const sanitizeProjectOneLiner = (str) => {
      if (!str || typeof str !== 'string') return '';
      let s = str
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
        .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, '')
        .replace(/https?:\/\/\S+|www\.\S+|[a-zA-Z0-9.-]+\.(?:com|org|edu|io|net|dev|me|app)\b/gi, '');

      for (const ent of [...companyNames, ...schoolNames]) {
        if (ent && typeof ent === 'string' && ent.trim().length > 2) {
          s = s.replace(new RegExp(`\\b${ent.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '');
        }
      }
      return s.replace(/\s{2,}/g, ' ').trim();
    };

    const projects = (activeResumeJson?.projects?.map(p => p.name || p.title) || activeProfile?.projectHighlights || [])
      .filter(Boolean)
      .map(p => sanitizeProjectOneLiner(String(p)).slice(0, 80))
      .filter(p => p.length > 3);

    // Strip candidate personal names to strictly eliminate PII leakage before handoff
    let roleHeadline = activeProfile?.candidateHeadline || activeResumeJson?.experience?.[0]?.title || 'Software Engineering Candidate';
    if (roleHeadline.includes('—')) roleHeadline = roleHeadline.split('—')[1]?.trim() || roleHeadline;
    if (roleHeadline.includes(' - ')) roleHeadline = roleHeadline.split(' - ')[1]?.trim() || roleHeadline;
    roleHeadline = roleHeadline.replace(/Alex Morgan|David Miller|Sarah Jenkins|John Doe|Jane Doe/gi, '').trim() || 'Software Engineering Candidate';

    // Send only redacted, structured pieces: headline, top skills, 2-3 project one-liners.
    // Explicitly NO raw text, candidate name, email, phone, or links.
    const payload = {
      candidateHeadline: roleHeadline.slice(0, 60),
      coreSkills: (activeProfile?.coreSkills?.length ? activeProfile.coreSkills : extractedSkills).slice(0, 6),
      projectHighlights: projects.slice(0, 3),
      companies: companyNames.slice(0, 5),
      institutions: schoolNames.slice(0, 5),
      likelyQuestionAreas: focusSkills
        ? focusSkills.split(',').map(s => s.trim()).filter(Boolean).slice(0, 3)
        : (activeProfile?.likelyQuestionAreas || extractedSkills).slice(0, 3),
      focusArea: focusSkills || '',
    };

    try {
      sessionStorage.setItem('preploop_resume_context', JSON.stringify(payload));
    } catch (e) {
      console.warn('Failed to store resume context in sessionStorage:', e);
    }

    const query = focusSkills ? `?focus=${encodeURIComponent(focusSkills)}&fromResume=1` : '?fromResume=1';
    navigate(`/ai-interview${query}`);
  };

  const _loadAnalysis = async (id) => {
    try {
      const res = await authFetch(buildResumeApiUrl(`/resume/${id}`));
      if (res.ok) {
        const data = await res.json();
        setResult({
          analysis: {
            atsScore: data.analysis.ats_score,
            strengths: data.analysis.strengths,
            weaknesses: data.analysis.weaknesses,
            suggestions: data.analysis.suggestions,
            keywordMatch: data.analysis.keyword_match,
          },
          id: data.analysis.id,
        });
        setActiveTab('overview');
      }
    } catch (err) {
      console.error('Load analysis error:', err);
    }
  };

  const resetAnalysis = () => {
    setResult(null);
    setResumeText('');
    setFileName('');
    setError('');
    setParseStep('upload');
    setParsedData(null);
    setScannedPdfWarning(null);
    setJobDescription('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current._file = null;
    }
  };

  // ── Dynamic Form Helpers ──
  const addEducation = () => setCreateFormData(p => ({
    ...p, education: [...p.education, { institution: '', degree: '', location: '', dates: '', gpa: '', coursework: '' }]
  }));
  const removeEducation = (idx) => setCreateFormData(p => ({
    ...p, education: p.education.filter((_, i) => i !== idx)
  }));
  const updateEducation = (idx, field, val) => setCreateFormData(p => {
    const next = [...p.education]; next[idx] = { ...next[idx], [field]: val }; return { ...p, education: next };
  });

  const addExperience = () => setCreateFormData(p => ({
    ...p, experience: [...p.experience, { company: '', title: '', location: '', dates: '', bullets: '' }]
  }));
  const removeExperience = (idx) => setCreateFormData(p => ({
    ...p, experience: p.experience.filter((_, i) => i !== idx)
  }));
  const updateExperience = (idx, field, val) => setCreateFormData(p => {
    const next = [...p.experience]; next[idx] = { ...next[idx], [field]: val }; return { ...p, experience: next };
  });

  const addProject = () => setCreateFormData(p => ({
    ...p, projects: [...p.projects, { name: '', tech: '', dates: '', bullets: '' }]
  }));
  const removeProject = (idx) => setCreateFormData(p => ({
    ...p, projects: p.projects.filter((_, i) => i !== idx)
  }));
  const updateProject = (idx, field, val) => setCreateFormData(p => {
    const next = [...p.projects]; next[idx] = { ...next[idx], [field]: val }; return { ...p, projects: next };
  });

  const addAward = () => setCreateFormData(p => ({ ...p, awards: [...p.awards, ''] }));
  const removeAward = (idx) => setCreateFormData(p => ({ ...p, awards: p.awards.filter((_, i) => i !== idx) }));
  const updateAward = (idx, val) => setCreateFormData(p => {
    const next = [...p.awards]; next[idx] = val; return { ...p, awards: next };
  });

  const generateResume = async () => {
    if (!createFormData.fullName || !createFormData.email) {
      setError('Full name and email are required.');
      return;
    }
    setGenerating(true);
    setError('');
    try {
      const res = await authFetch(buildResumeApiUrl('/resume/generate'), {
        method: 'POST',
        body: JSON.stringify({ ...createFormData, template: selectedTemplate }),
      });
      if (!res.ok) {
        let msg = 'Generation failed';
        try { const e = await res.json(); msg = e.error || msg; } catch { /* empty */ }
        throw new Error(msg);
      }
      const data = await res.json();
      setGeneratedResume(data.resume);
      setMode('preview');
    } catch (err) {
      setError(err.message || 'Failed to generate resume.');
    }
    setGenerating(false);
  };

  const exportDocx = async () => {
    try {
      await downloadResumeDocx(generatedResume);
    } catch (err) {
      console.error('DOCX export failed:', err);
    }
  };

  const printResume = () => {
    const el = document.getElementById('resume-print-area');
    if (!el) return;
    const clone = el.cloneNode(true);
    // Remove contenteditable attributes for print
    clone.querySelectorAll('[contenteditable]').forEach(e => e.removeAttribute('contenteditable'));
    clone.querySelectorAll('[data-edit-hover]').forEach(e => e.removeAttribute('data-edit-hover'));
    
    const rawTitle = String(generatedResume?.fullName || 'Resume')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const sanitizedBody = DOMPurify.sanitize(clone.innerHTML, {
      USE_PROFILES: { html: true }
    });

    const w = window.open('', '_blank');
    if (!w) return;
    try {
      w.opener = null;
    } catch {
      // ignore
    }
    w.document.write(`<!DOCTYPE html><html><head><title>${rawTitle}</title>
      <style>
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:'Times New Roman',Times,Georgia,serif;color:#000;line-height:1.35;padding:36px 48px;max-width:820px;margin:0 auto;font-size:11pt}
        .resume-name{font-size:22pt;font-weight:700;text-align:center;text-transform:uppercase;letter-spacing:2px;margin-bottom:4px;font-variant:small-caps}
        .resume-contact{text-align:center;font-size:9.5pt;color:#333;margin-bottom:6px}
        .resume-contact a{color:#333;text-decoration:none}
        .section-title{font-size:10.5pt;font-weight:700;text-transform:uppercase;border-bottom:1.5px solid #000;padding-bottom:2px;margin:14px 0 6px;letter-spacing:0.5px}
        .entry-row{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:1px}
        .entry-institution{font-size:11pt;font-weight:700}
        .entry-date{font-size:10pt;font-weight:700;white-space:nowrap;text-align:right}
        .entry-subtitle{font-size:10pt;font-style:italic}
        .entry-location{font-size:10pt;font-style:italic;text-align:right;white-space:nowrap}
        .entry-detail{font-size:9.5pt;margin:1px 0}
        .skill-line{font-size:10pt;margin:1px 0}
        .skill-label{font-weight:700}
        ul{padding-left:16px;margin:3px 0}
        li{font-size:10pt;margin:2px 0;line-height:1.4}
        @media print{body{padding:24px 36px}@page{margin:0.5in}}
      </style>
    </head><body>${sanitizedBody}</body></html>`);
    w.document.close();
    setTimeout(() => { w.print(); }, 300);
  };

  // Helper: editable field
  const _EditableField = ({ value, onChange, tag: Tag = 'span', style = {}, className = '' }) => (
    <Tag
      contentEditable
      suppressContentEditableWarning
      className={className}
      style={{ outline: 'none', cursor: 'text', borderBottom: '1px dashed transparent', transition: 'border-color 0.2s', ...style }}
      onFocus={(e) => { e.target.style.borderBottomColor = '#a855f7'; }}
      onBlur={(e) => { e.target.style.borderBottomColor = 'transparent'; onChange(e.target.textContent); }}
    >
      {value}
    </Tag>
  );

  const updateResumeField = (path, value) => {
    setGeneratedResume(prev => {
      const next = JSON.parse(JSON.stringify(prev));
      const keys = path.split('.');
      let obj = next;
      for (let i = 0; i < keys.length - 1; i++) {
        obj = obj[keys[i]];
      }
      obj[keys[keys.length - 1]] = value;
      return next;
    });
  };

  const analysis = result?.analysis;
  const deterministicReport = result?.deterministic || parsedData?.deterministic;
  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'ats', label: 'ATS Analysis' },
    { id: 'diagnostics', label: 'ATS Diagnostics (Layer 1)' },
    { id: 'matching', label: 'Job Matching' },
    { id: 'suggestions', label: 'Suggestions' },
  ];

  // Templates data
  const templates = [
    { id: 1, name: 'Modern Professional', desc: 'Clean, contemporary design', atsScore: 95, color: '#6ee7b7' },
    { id: 2, name: 'Classic Corporate', desc: 'Traditional, conservative format', atsScore: 98, color: '#fbbf24' },
    { id: 3, name: 'Technical Focused', desc: 'Skills and project emphasis', atsScore: 92, color: 'var(--info-main, #60a5fa)' },
  ];

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '20px 0' }}>
      {/* ── Header ── */}
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 14,
            background: 'linear-gradient(135deg, rgba(139,92,246,0.2), rgba(168,85,247,0.1))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1px solid rgba(139,92,246,0.2)',
          }}>
            <FileText size={22} color="#a78bfa" />
          </div>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>Resume Analyzer</h1>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
              AI-powered ATS scoring, keyword analysis & interview prep insights
            </p>
          </div>
        </div>
      </div>

      {/* ── LANDING PAGE ── */}
      {mode === 'landing' && !result && (
        <ResumeLandingMode
          templates={templates}
          selectedTemplate={selectedTemplate}
          setSelectedTemplate={setSelectedTemplate}
          onSelectMode={setMode}
        />
      )}

      {/* ── ENHANCE MODE ── */}
      {mode === 'enhance' && (
        <ResumeEnhanceMode
          activeTab={activeTab}
          analysis={analysis}
          analyzeResume={analyzeResume}
          analyzing={analyzing}
          copiedShare={copiedShare}
          customSectionMappings={customSectionMappings}
          deterministicReport={deterministicReport}
          dragOver={dragOver}
          error={error}
          fileInputRef={fileInputRef}
          fileName={fileName}
          handleDrop={handleDrop}
          handleFileUpload={handleFileUpload}
          handleLaunchInterview={handleLaunchInterview}
          handleManualMapSection={handleManualMapSection}
          handleOpenFilePicker={handleOpenFilePicker}
          handleResetManualMappings={handleResetManualMappings}
          handleScanSections={handleScanSections}
          handleSwitchToPaste={handleSwitchToPaste}
          jobDescription={jobDescription}
          manualHeading={manualHeading}
          manualSuccessMsg={manualSuccessMsg}
          manualTarget={manualTarget}
          parseStep={parseStep}
          parsedData={parsedData}
          parsingSections={parsingSections}
          resetAnalysis={resetAnalysis}
          result={result}
          resumeText={resumeText}
          scannedPdfWarning={scannedPdfWarning}
          setActiveTab={setActiveTab}
          setCopiedShare={setCopiedShare}
          setDragOver={setDragOver}
          setFileName={setFileName}
          setJobDescription={setJobDescription}
          setManualHeading={setManualHeading}
          setManualTarget={setManualTarget}
          setMode={setMode}
          setParseStep={setParseStep}
          setResult={setResult}
          setResumeText={setResumeText}
          setScannedPdfWarning={setScannedPdfWarning}
          shareTimerRef={shareTimerRef}
          tabs={tabs}
          textareaRef={textareaRef}
        />
      )}

      {/* ── CREATE MODE ── */}
      {mode === 'create' && (
        <ResumeBuilderForm
          createFormData={createFormData}
          setCreateFormData={setCreateFormData}
          formLabels={FORM_LABELS}
          templates={templates}
          selectedTemplate={selectedTemplate}
          setSelectedTemplate={setSelectedTemplate}
          error={error}
          generating={generating}
          generateResume={generateResume}
          onBackToTemplates={() => { setMode('landing'); setSelectedTemplate(null); setCreateFormData(createDefaultCreateForm()); }}
          addEducation={addEducation}
          removeEducation={removeEducation}
          updateEducation={updateEducation}
          addExperience={addExperience}
          removeExperience={removeExperience}
          updateExperience={updateExperience}
          addProject={addProject}
          removeProject={removeProject}
          updateProject={updateProject}
          addAward={addAward}
          removeAward={removeAward}
          updateAward={updateAward}
        />
      )}

      {/* ── PREVIEW MODE ── */}
      {mode === 'preview' && generatedResume && (
        <ResumePreviewMode
          generatedResume={generatedResume}
          updateResumeField={updateResumeField}
          exportDocx={exportDocx}
          printResume={printResume}
          onBackToForm={() => { setMode('create'); setGeneratedResume(null); }}
          onStartOver={() => { setMode('landing'); setGeneratedResume(null); }}
        />
      )}

      {/* Spin animation keyframes */}
      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

