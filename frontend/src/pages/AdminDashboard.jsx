import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import './AdminDashboard.css';
import { buildApiUrl } from '../utils/safeApiUrl';
import { QUESTION_SET_TEMPLATES } from '../data/questionSetTemplates.js';
import CandidateReviewDossier from '../components/interview/CandidateReviewDossier.jsx';
import {
  adminApi,
  AdminStatsTab,
  AdminUsersTab,
  AdminContentTab,
  AdminJobsTab,
  AdminJobModal,
  AdminQuestionSetsTab,
  JobDescriptionAiModal,
  QuestionSetPreviewModal,
  PrintableReportModal,
  QuestionSetFormModal,
  SubmissionsModal,
  PersonalizedInvitesModal,
} from '../features/admin';
import {
  Users, BarChart3, ShieldCheck, AlertTriangle,
  UserCheck, MessageSquare, Loader2, Briefcase, ListChecks,
} from 'lucide-react';

export default function AdminDashboard() {
  const timersRef = useRef({});
  const scheduleTimer = useCallback((key, fn, delay) => {
    clearTimeout(timersRef.current[key]);
    timersRef.current[key] = setTimeout(fn, delay);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);
  const API_BASE_URL = import.meta.env.VITE_API_URL || '';
  const buildAdminApiUrl = useCallback(
    (path) => buildApiUrl(path, { rawBaseUrl: API_BASE_URL, apiPrefix: '/api' }),
    [API_BASE_URL]
  );
  const FORM_LABELS = {
    requirements: 'Requirements (comma-separated)',
  };

  const [activeTab, setActiveTab] = useState('stats');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [content, setContent] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // User filters
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);

  // Content filters
  const [contentType, setContentType] = useState('posts');
  const [contentPage, setContentPage] = useState(1);
  const [contentTotal, setContentTotal] = useState(0);

  // Job management
  const [jobs, setJobs] = useState([]);
  const [jobPage, setJobPage] = useState(1);
  const [jobTotal, setJobTotal] = useState(0);
  const [jobSearch, setJobSearch] = useState('');
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJob, setEditingJob] = useState(null);
  const [jobForm, setJobForm] = useState({
    title: '', company: '', category: 'fresher', job_type: 'full-time',
    location: '', salary_range: '', description: '', requirements: '',
    apply_link: '', deadline: '', tags: '', is_active: true
  });

  // Question Sets management
  const [questionSets, setQuestionSets] = useState([]);
  const [questionSetPage, setQuestionSetPage] = useState(1);
  const [questionSetTotal, setQuestionSetTotal] = useState(0);
  const [questionSetSearch, setQuestionSetSearch] = useState('');
  const [showSetModal, setShowSetModal] = useState(false);
  const [editingSet, setEditingSet] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);
  const [showSetPreview, setShowSetPreview] = useState(false);
  const [previewModalSet, setPreviewModalSet] = useState(null);

  // Submissions & Live Roster modal state
  const [showSubmissionsModal, setShowSubmissionsModal] = useState(false);
  const [submissionsModalTab, setSubmissionsModalTab] = useState('submissions');
  const [activeSetForSubmissions, setActiveSetForSubmissions] = useState(null);
  const [submissionsList, setSubmissionsList] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [attemptsList, setAttemptsList] = useState([]);
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [expandedSubmissionId, setExpandedSubmissionId] = useState(null);
  const [printingSubmission, setPrintingSubmission] = useState(null);
  const [viewingDossier, setViewingDossier] = useState(null);
  const [submissionDecisionFilter, setSubmissionDecisionFilter] = useState('all');
  const [editingReviewNotes, setEditingReviewNotes] = useState({});
  const [savingReviewId, setSavingReviewId] = useState(null);

  // Personalized candidate invites modal
  const [showPersonalizedInvitesModal, setShowPersonalizedInvitesModal] = useState(false);
  const [activeSetForInvites, setActiveSetForInvites] = useState(null);
  const [copiedIndividualLink, setCopiedIndividualLink] = useState(null);
  const [dispatchingInvites, setDispatchingInvites] = useState(false);
  const [dispatchResults, setDispatchResults] = useState(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [testWebhookResult, setTestWebhookResult] = useState(null);
  const [quickInviteInput, setQuickInviteInput] = useState('');
  const [addingInvites, setAddingInvites] = useState(false);

  // Question Set Form
  const initialSetForm = {
    title: '',
    description: '',
    interviewType: 'technical',
    difficulty: 'medium',
    requiresLogin: false,
    passcode: '',
    clearPasscode: false,
    hasPasscode: false,
    expiresAt: '',
    scheduledAt: '',
    scheduledDurationMinutes: 45,
    passingScore: 70,
    maxAttempts: '',
    allowedEmails: '',
    companyName: '',
    roleName: '',
    customInstructions: '',
    webhookUrl: '',
    webhookSecret: '',
    probingMode: false,
    autoDispatchInvites: true,
    customInviteMessage: '',
    questions: [
      { question: '', context: '', expectedTopics: '', timeLimit: 60 }
    ],
  };
  const [setForm, setSetForm] = useState(initialSetForm);
  const candidateEmailsCount = useMemo(() => {
    return setForm.allowedEmails
      ? setForm.allowedEmails.split(/[\n,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean).length
      : 0;
  }, [setForm.allowedEmails]);
  const [bulkCsvText, setBulkCsvText] = useState('');
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [bulkError, setBulkError] = useState('');

  // AI JD Generation Modal state
  const [showAiGenModal, setShowAiGenModal] = useState(false);
  const [aiJdText, setAiJdText] = useState('');
  const [aiRoleTitle, setAiRoleTitle] = useState('');
  const [aiInterviewType, setAiInterviewType] = useState('technical');
  const [aiDifficulty, setAiDifficulty] = useState('medium');
  const [aiQuestionCount, setAiQuestionCount] = useState(5);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiGenError, setAiGenError] = useState('');

  const LIMIT = 15;

  const clearMessages = () => { setError(''); setSuccess(''); };

  // ─── Fetch Stats ───
  const fetchStats = useCallback(async () => {
    setLoading(true);
    clearMessages();
    try {
      const res = await adminApi.get(buildAdminApiUrl('/admin/stats'));
      setStats(res.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load stats');
    } finally {
      setLoading(false);
    }
  }, [buildAdminApiUrl]);

  // ─── Fetch Users ───
  const fetchUsers = useCallback(async () => {
    setLoading(true);
    clearMessages();
    try {
      const res = await adminApi.get(buildAdminApiUrl('/admin/users'), {
        params: {
          page: userPage,
          limit: LIMIT,
          search: userSearch || undefined,
          role: userRoleFilter || undefined
        }
      });
      setUsers(res.data.users || []);
      setUserTotal(res.data.total || 0);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [buildAdminApiUrl, userPage, userSearch, userRoleFilter]);

  // ─── Fetch Content ───
  const fetchContent = useCallback(async () => {
    setLoading(true);
    clearMessages();
    try {
      const res = await adminApi.get(buildAdminApiUrl('/admin/content'), {
        params: { type: contentType, page: contentPage, limit: LIMIT }
      });
      setContent(res.data.items || []);
      setContentTotal(res.data.total || 0);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load content');
    } finally {
      setLoading(false);
    }
  }, [buildAdminApiUrl, contentType, contentPage]);

  // ─── Fetch Jobs ───
  const fetchJobs = useCallback(async () => {
    setLoading(true);
    clearMessages();
    try {
      const res = await adminApi.get(buildAdminApiUrl('/jobs'), {
        params: { page: jobPage, limit: LIMIT, search: jobSearch || undefined, include_inactive: true, source: 'admin' }
      });
      setJobs(res.data.jobs || []);
      setJobTotal(res.data.total || 0);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load jobs');
    } finally {
      setLoading(false);
    }
  }, [buildAdminApiUrl, jobPage, jobSearch]);

  // ─── Fetch Question Sets ───
  const fetchQuestionSets = useCallback(async (preserveMessages = false) => {
    setLoading(true);
    if (!preserveMessages) clearMessages();
    try {
      const res = await adminApi.get(buildAdminApiUrl('/admin/question-sets'), {
        params: {
          page: questionSetPage,
          limit: LIMIT,
          search: questionSetSearch || undefined,
        }
      });
      setQuestionSets(res.data.questionSets || []);
      setQuestionSetTotal(res.data.total || 0);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load question sets');
    } finally {
      setLoading(false);
    }
  }, [buildAdminApiUrl, questionSetPage, questionSetSearch]);

  useEffect(() => {
    if (activeTab === 'stats') fetchStats();
    if (activeTab === 'users') fetchUsers();
    if (activeTab === 'content') fetchContent();
    if (activeTab === 'jobs') fetchJobs();
    if (activeTab === 'question-sets') fetchQuestionSets();
  }, [activeTab, fetchStats, fetchUsers, fetchContent, fetchJobs, fetchQuestionSets]);

  // ─── Actions ───
  const handleRoleChange = async (userId, newRole) => {
    clearMessages();
    try {
      await adminApi.put(buildAdminApiUrl(`/admin/users/${userId}/role`), { role: newRole });
      setSuccess(`Role updated to ${newRole}`);
      fetchUsers();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update role');
    }
  };

  const handleDeleteUser = async (userId, email) => {
    if (!window.confirm(`Delete user ${email}? This cannot be undone.`)) return;
    clearMessages();
    try {
      await adminApi.delete(buildAdminApiUrl(`/admin/users/${userId}`));
      setSuccess('User deleted');
      fetchUsers();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete user');
    }
  };

  const handleDeleteContent = async (type, id) => {
    if (!window.confirm(`Delete this ${type.slice(0, -1)}?`)) return;
    clearMessages();
    try {
      await adminApi.delete(buildAdminApiUrl(`/admin/content/${type}/${id}`));
      setSuccess('Content deleted');
      fetchContent();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete content');
    }
  };

  // ─── Job Actions ───
  const resetJobForm = () => {
    setJobForm({
      title: '', company: '', category: 'fresher', job_type: 'full-time',
      location: '', salary_range: '', description: '', requirements: '',
      apply_link: '', deadline: '', tags: '', is_active: true
    });
    setEditingJob(null);
  };

  const openCreateJob = () => { resetJobForm(); setShowJobModal(true); };

  const openEditJob = (job) => {
    setEditingJob(job);
    setJobForm({
      title: job.title || '', company: job.company || '', category: job.category || 'fresher',
      job_type: job.type || job.job_type || 'full-time', location: job.location || '',
      salary_range: job.salary_range || '', description: job.description || '',
      requirements: Array.isArray(job.requirements) ? job.requirements.join(', ') : (job.requirements || ''),
      apply_link: job.apply_link || '',
      deadline: job.deadline ? job.deadline.split('T')[0] : '',
      tags: Array.isArray(job.tags) ? job.tags.join(', ') : (job.tags || ''),
      is_active: job.is_active !== false
    });
    setShowJobModal(true);
  };

  const handleJobSubmit = async (e) => {
    e.preventDefault();
    clearMessages();
    const payload = {
      ...jobForm,
      requirements: jobForm.requirements ? jobForm.requirements.split(',').map(r => r.trim()).filter(Boolean) : [],
      tags: jobForm.tags ? jobForm.tags.split(',').map(t => t.trim()).filter(Boolean) : [],
      deadline: jobForm.deadline || null
    };
    try {
      if (editingJob) {
        await adminApi.put(buildAdminApiUrl(`/jobs/${editingJob.id}`), payload);
        setSuccess('Job updated successfully');
      } else {
        await adminApi.post(buildAdminApiUrl('/jobs'), payload);
        setSuccess('Job created successfully');
      }
      setShowJobModal(false);
      resetJobForm();
      fetchJobs();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save job');
    }
  };

  const handleToggleJob = async (jobId) => {
    clearMessages();
    try {
      await adminApi.patch(buildAdminApiUrl(`/jobs/${jobId}/toggle`));
      setSuccess('Job status toggled');
      fetchJobs();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to toggle job');
    }
  };

  const handleDeleteJob = async (jobId, title) => {
    if (!window.confirm(`Delete job "${title}"? This cannot be undone.`)) return;
    clearMessages();
    try {
      await adminApi.delete(buildAdminApiUrl(`/jobs/${jobId}`));
      setSuccess('Job deleted');
      fetchJobs();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete job');
    }
  };

  // ─── Question Set CRUD Handlers ───
  const openCreateSet = () => {
    setEditingSet(null);
    setSetForm(initialSetForm);
    setShowBulkUpload(false);
    setBulkCsvText('');
    setBulkError('');
    setShowSetPreview(false);
    setShowSetModal(true);
  };

  const openEditSet = (qs) => {
    setEditingSet(qs);
    const questionsArr = Array.isArray(qs.questions) ? qs.questions.map(q => ({
      question: typeof q === 'string' ? q : (q.question || ''),
      context: q.context || '',
      expectedTopics: Array.isArray(q.expectedTopics) ? q.expectedTopics.join(', ') : (q.expectedTopics || ''),
      timeLimit: q.timeLimit || 60,
    })) : [{ question: '', context: '', expectedTopics: '', timeLimit: 60 }];

    const allowlistStr = Array.isArray(qs.allowed_emails)
      ? qs.allowed_emails.join(', ')
      : (Array.isArray(qs.settings?.allowedEmails) ? qs.settings.allowedEmails.join(', ') : '');

    setSetForm({
      title: qs.title || '',
      description: qs.description || '',
      interviewType: qs.interview_type || 'technical',
      difficulty: qs.difficulty || 'medium',
      requiresLogin: qs.requires_login !== false,
      passcode: '',
      clearPasscode: false,
      hasPasscode: Boolean(qs.has_passcode),
      expiresAt: qs.expires_at ? new Date(qs.expires_at).toISOString().slice(0, 16) : '',
      scheduledAt: (qs.scheduled_at || qs.settings?.scheduledAt) ? new Date(qs.scheduled_at || qs.settings?.scheduledAt).toISOString().slice(0, 16) : '',
      scheduledDurationMinutes: qs.scheduled_duration_minutes || qs.settings?.scheduledDurationMinutes || 45,
      maxAttempts: qs.max_attempts ?? '',
      allowedEmails: allowlistStr,
      companyName: qs.settings?.companyName || '',
      roleName: qs.settings?.roleName || qs.roleName || '',
      customInstructions: qs.settings?.customInstructions || '',
      passingScore: qs.settings?.passingScore ?? 70,
      webhookUrl: qs.settings?.webhookUrl || '',
      webhookSecret: qs.settings?.webhookSecret || '',
      probingMode: Boolean(qs.settings?.probingMode),
      autoDispatchInvites: Boolean(qs.settings?.autoDispatchInvites ?? true),
      customInviteMessage: qs.settings?.customInviteMessage || '',
      questions: questionsArr.length > 0 ? questionsArr : [{ question: '', context: '', expectedTopics: '', timeLimit: 60 }],
    });
    setShowBulkUpload(false);
    setBulkCsvText('');
    setBulkError('');
    setShowSetPreview(false);
    setShowSetModal(true);
  };

  const handleQuestionChange = (index, field, value) => {
    setSetForm(prev => {
      const updated = [...prev.questions];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, questions: updated };
    });
  };

  const handleAddQuestion = () => {
    setSetForm(prev => ({
      ...prev,
      questions: [...prev.questions, { question: '', context: '', expectedTopics: '', timeLimit: 60 }]
    }));
  };

  const handleRemoveQuestion = (index) => {
    setSetForm(prev => {
      if (prev.questions.length <= 1) return prev;
      return {
        ...prev,
        questions: prev.questions.filter((_, i) => i !== index)
      };
    });
  };

  const handleDuplicateSet = (qs) => {
    setEditingSet(null);
    const questionsArr = Array.isArray(qs.questions) ? qs.questions.map(q => ({
      question: q.question || '',
      context: q.context || '',
      expectedTopics: Array.isArray(q.expectedTopics) ? q.expectedTopics.join(', ') : (q.expectedTopics || ''),
      timeLimit: q.timeLimit || 60,
    })) : [{ question: '', context: '', expectedTopics: '', timeLimit: 60 }];

    const allowlist = Array.isArray(qs.allowed_emails) ? qs.allowed_emails : (qs.settings?.allowedEmails || []);
    const allowlistStr = allowlist.join('\n');

    setSetForm({
      title: `${qs.title} (Copy)`,
      description: qs.description || '',
      interviewType: qs.interview_type || 'technical',
      difficulty: qs.difficulty || 'medium',
      requiresLogin: qs.requires_login !== false,
      passcode: '',
      clearPasscode: false,
      hasPasscode: false,
      expiresAt: qs.expires_at ? new Date(qs.expires_at).toISOString().slice(0, 16) : '',
      scheduledAt: (qs.scheduled_at || qs.settings?.scheduledAt) ? new Date(qs.scheduled_at || qs.settings?.scheduledAt).toISOString().slice(0, 16) : '',
      scheduledDurationMinutes: qs.scheduled_duration_minutes || qs.settings?.scheduledDurationMinutes || 45,
      maxAttempts: qs.max_attempts ?? '',
      allowedEmails: allowlistStr,
      companyName: qs.settings?.companyName || '',
      roleName: qs.settings?.roleName || qs.roleName || '',
      customInstructions: qs.settings?.customInstructions || '',
      passingScore: qs.settings?.passingScore ?? 70,
      webhookUrl: qs.settings?.webhookUrl || '',
      webhookSecret: qs.settings?.webhookSecret || '',
      probingMode: Boolean(qs.settings?.probingMode),
      autoDispatchInvites: Boolean(qs.settings?.autoDispatchInvites ?? true),
      customInviteMessage: qs.settings?.customInviteMessage || '',
      questions: questionsArr.length > 0 ? questionsArr : [{ question: '', context: '', expectedTopics: '', timeLimit: 60 }],
    });
    setShowBulkUpload(false);
    setBulkCsvText('');
    setBulkError('');
    setShowSetPreview(false);
    setShowSetModal(true);
    setSuccess(`Cloned "${qs.title}" into a new draft. Review and click Save.`);
  };

  const handleDownloadAdminIcs = (qs) => {
    if (!qs) return;
    const scheduledAt = qs.scheduled_at || qs.settings?.scheduledAt;
    if (!scheduledAt) return;
    const durationMinutes = Number(qs.scheduled_duration_minutes || qs.settings?.scheduledDurationMinutes) || 45;
    const shareCode = qs.share_code || qs.id;
    const joinUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://preploop.com'}/ai-interview?token=${shareCode}`;
    const startDate = new Date(scheduledAt);
    const endDate = new Date(startDate.getTime() + durationMinutes * 60 * 1000);
    const formatUtc = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const cleanTitle = String(qs.title || 'Technical Interview').replace(/[\r\n]+/g, ' ');
    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//PrepLoop Inc.//Interview Platform//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:interview-${shareCode}@preploop.me`,
      `DTSTAMP:${formatUtc(new Date())}`,
      `DTSTART:${formatUtc(startDate)}`,
      `DTEND:${formatUtc(endDate)}`,
      `SUMMARY:${cleanTitle} - PrepLoop Assessment`,
      `DESCRIPTION:Scheduled candidate assessment.\\n\\nJoin URL: ${joinUrl}`,
      `URL:${joinUrl}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-invite.ics`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const moveQuestion = (index, offset) => {
    setSetForm(prev => {
      const destination = index + offset;
      if (destination < 0 || destination >= prev.questions.length) return prev;
      const questions = [...prev.questions];
      [questions[index], questions[destination]] = [questions[destination], questions[index]];
      return { ...prev, questions };
    });
  };

  // ─── 1-Click Load Template Handler ───
  const handleLoadTemplate = (templateId) => {
    if (!templateId) return;
    const template = QUESTION_SET_TEMPLATES.find(t => t.id === templateId);
    if (!template) return;

    const hasQuestions = setForm.questions.some(q => q.question && q.question.trim());
    if (hasQuestions) {
      const confirmReplace = window.confirm(
        `Load preset "${template.title}"? This will populate the form with ${template.questions.length} curated questions.`
      );
      if (!confirmReplace) return;
    }

    setSetForm(prev => ({
      ...prev,
      title: prev.title.trim() ? prev.title : template.title,
      description: prev.description.trim() ? prev.description : template.description,
      interviewType: template.interviewType || prev.interviewType,
      difficulty: template.difficulty || prev.difficulty,
      roleName: template.roleName || prev.roleName,
      customInstructions: template.customInstructions || prev.customInstructions,
      probingMode: template.probingMode ?? prev.probingMode,
      passingScore: template.passingScore ?? prev.passingScore,
      questions: template.questions.map(q => ({
        question: q.question,
        context: q.context || '',
        expectedTopics: Array.isArray(q.expectedTopics) ? q.expectedTopics.join(', ') : (q.expectedTopics || ''),
        timeLimit: q.timeLimit || 90,
      })),
    }));

    setSuccess(`Loaded "${template.title}" preset (${template.questions.length} questions).`);
  };

  // ─── AI Question Generation from Job Description ───
  const openAiGenModal = () => {
    setAiJdText('');
    setAiRoleTitle(setForm.roleName || '');
    setAiInterviewType(setForm.interviewType || 'technical');
    setAiDifficulty(setForm.difficulty || 'medium');
    setAiQuestionCount(5);
    setAiGenError('');
    setShowAiGenModal(true);
  };

  const handleGenerateFromJd = async (e) => {
    e?.preventDefault();
    if (!aiJdText.trim()) {
      setAiGenError('Please paste a job description');
      return;
    }

    setAiGenerating(true);
    setAiGenError('');

    try {
      const res = await adminApi.post(buildAdminApiUrl('/admin/question-sets/generate-from-jd'), {
        jobDescription: aiJdText.trim(),
        roleName: aiRoleTitle.trim() || undefined,
        interviewType: aiInterviewType,
        difficulty: aiDifficulty,
        questionCount: Number(aiQuestionCount) || 5,
      });

      const data = res.data;
      if (!data || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error('No questions could be generated from the provided job description');
      }

      const formattedQuestions = data.questions.map(q => ({
        question: q.question || '',
        context: q.context || '',
        expectedTopics: Array.isArray(q.expectedTopics) ? q.expectedTopics.join(', ') : (q.expectedTopics || ''),
        timeLimit: Number(q.timeLimit) || 120,
      }));

      setEditingSet(null);
      setSetForm({
        ...initialSetForm,
        title: data.suggestedTitle || (aiRoleTitle ? `${aiRoleTitle} Assessment` : 'Role Assessment'),
        description: `Tailored interview assessment generated from job description for ${data.roleName || aiRoleTitle || 'Candidate'}.`,
        interviewType: data.interviewType || aiInterviewType,
        difficulty: data.difficulty || aiDifficulty,
        roleName: data.roleName || aiRoleTitle || '',
        probingMode: true,
        questions: formattedQuestions,
      });

      setShowAiGenModal(false);
      setShowSetModal(true);
      setSuccess(`Generated ${formattedQuestions.length} tailored questions from Job Description! Review and customize below.`);
    } catch (err) {
      console.error('AI question generation error:', err);
      setAiGenError(err.response?.data?.error || err.message || 'Failed to generate questions from JD');
    } finally {
      setAiGenerating(false);
    }
  };

  // ─── CSV / JSON Bulk Upload Validation & Parsing ───
  const validateAndParseCsvQuestions = useCallback((rawText) => {
    if (!rawText || !rawText.trim()) {
      return { rows: [], stats: { total: 0, valid: 0, warningsCount: 0, totalSeconds: 0, estimatedDuration: '0s' } };
    }

    let rawItems = [];
    const text = rawText.trim();

    // Try parsing as JSON array
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text);
        const arr = Array.isArray(parsed) ? parsed : (parsed.questions || []);
        rawItems = arr.map(item => ({
          question: typeof item === 'string' ? item : (item.question || item.text || ''),
          context: item.context || '',
          expectedTopics: Array.isArray(item.expectedTopics) ? item.expectedTopics.join(', ') : (item.expectedTopics || item.topics || ''),
          timeLimit: Number(item.timeLimit || item.time_limit || 60),
        }));
      } catch {
        // Fallback to CSV parsing below
      }
    }

    // Parse CSV lines
    if (rawItems.length === 0) {
      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length > 0) {
        const firstLine = lines[0].toLowerCase();
        const hasHeader = firstLine.includes('question') || firstLine.includes('topic');
        const dataLines = hasHeader ? lines.slice(1) : lines;

        rawItems = dataLines.map(line => {
          const cols = [];
          let cur = '';
          let inQuotes = false;
          for (let i = 0; i < line.length; i++) {
            const char = line[i];
            if (char === '"' && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else if (char === '"') {
              inQuotes = !inQuotes;
            } else if (char === ',' && !inQuotes) {
              cols.push(cur.trim());
              cur = '';
            } else {
              cur += char;
            }
          }
          cols.push(cur.trim());

          return {
            question: cols[0] || '',
            context: cols[1] || '',
            expectedTopics: cols[2] || '',
            timeLimit: Number(cols[3]) || 60,
          };
        });
      }
    }

    let warningsCount = 0;
    let totalSeconds = 0;

    const rows = rawItems.map((item, idx) => {
      const warnings = [];
      const qText = (item.question || '').trim();
      const isValid = Boolean(qText);

      if (!qText) {
        warnings.push('Question text missing');
      } else if (qText.length < 15) {
        warnings.push('Brief question (<15 chars)');
      }

      const topics = (item.expectedTopics || '').trim();
      if (!topics) {
        warnings.push('Missing expected topics');
      }

      const tLimit = Number(item.timeLimit) || 60;
      if (tLimit < 30) {
        warnings.push('Time limit <30s');
      } else if (tLimit > 300) {
        warnings.push('Time limit >5 min');
      }

      if (isValid) {
        warningsCount += warnings.length;
        totalSeconds += tLimit;
      }

      return {
        index: idx + 1,
        question: qText,
        context: (item.context || '').trim(),
        expectedTopics: topics,
        timeLimit: tLimit,
        warnings,
        isValid,
      };
    });

    const validRows = rows.filter(r => r.isValid);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const estimatedDuration = minutes > 0
      ? (seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes} min`)
      : `${seconds}s`;

    return {
      rows,
      stats: {
        total: rows.length,
        valid: validRows.length,
        warningsCount,
        totalSeconds,
        estimatedDuration,
      }
    };
  }, []);

  const csvPreview = useMemo(() => {
    return validateAndParseCsvQuestions(bulkCsvText);
  }, [bulkCsvText, validateAndParseCsvQuestions]);

  const handleApplyBulkAppend = () => {
    setBulkError('');
    const validRows = csvPreview.rows.filter(r => r.isValid);
    if (validRows.length === 0) {
      setBulkError('No valid questions found to append');
      return;
    }

    const newQuestions = validRows.map(r => ({
      question: r.question,
      context: r.context,
      expectedTopics: r.expectedTopics,
      timeLimit: r.timeLimit,
    }));

    setSetForm(prev => ({
      ...prev,
      questions: [
        ...prev.questions.filter(q => q.question && q.question.trim()),
        ...newQuestions
      ]
    }));

    setSuccess(`Appended ${validRows.length} questions from upload.`);
    setShowBulkUpload(false);
    setBulkCsvText('');
  };

  const handleApplyBulkReplace = () => {
    setBulkError('');
    const validRows = csvPreview.rows.filter(r => r.isValid);
    if (validRows.length === 0) {
      setBulkError('No valid questions found to import');
      return;
    }

    const newQuestions = validRows.map(r => ({
      question: r.question,
      context: r.context,
      expectedTopics: r.expectedTopics,
      timeLimit: r.timeLimit,
    }));

    setSetForm(prev => ({
      ...prev,
      questions: newQuestions
    }));

    setSuccess(`Replaced question list with ${validRows.length} imported questions.`);
    setShowBulkUpload(false);
    setBulkCsvText('');
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target.result;
      setBulkCsvText(text || '');
    };
    reader.readAsText(file);
  };

  const handleSaveQuestionSet = async (e) => {
    e.preventDefault();
    clearMessages();

    if (!setForm.title.trim()) {
      setError('Please provide a title for the question set');
      return;
    }

    const cleanedQuestions = setForm.questions
      .filter(q => q.question && q.question.trim())
      .map(q => ({
        question: q.question.trim(),
        context: q.context?.trim() || '',
        expectedTopics: typeof q.expectedTopics === 'string'
          ? q.expectedTopics.split(',').map(t => t.trim()).filter(Boolean)
          : (q.expectedTopics || []),
        timeLimit: Number(q.timeLimit) || 60,
      }));

    if (cleanedQuestions.length === 0) {
      setError('Please add at least one question');
      return;
    }

    const emailsList = setForm.allowedEmails
      ? setForm.allowedEmails.split(/[\n,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
      : [];

    const payload = {
      title: setForm.title.trim(),
      description: setForm.description?.trim() || '',
      interviewType: setForm.interviewType,
      difficulty: setForm.difficulty,
      requiresLogin: setForm.requiresLogin,
      passcode: setForm.passcode,
      clearPasscode: setForm.clearPasscode,
      expiresAt: setForm.expiresAt ? new Date(setForm.expiresAt).toISOString() : null,
      scheduledAt: setForm.scheduledAt ? new Date(setForm.scheduledAt).toISOString() : null,
      scheduledDurationMinutes: Number(setForm.scheduledDurationMinutes) || 45,
      maxAttempts: setForm.maxAttempts,
      allowedEmails: emailsList,
      role: setForm.roleName?.trim() || '',
      roleName: setForm.roleName?.trim() || '',
      questions: cleanedQuestions,
      autoDispatchInvites: Boolean(setForm.autoDispatchInvites),
      customInviteMessage: setForm.customInviteMessage?.trim() || '',
      baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
      settings: {
        companyName: setForm.companyName?.trim() || '',
        roleName: setForm.roleName?.trim() || '',
        customInstructions: setForm.customInstructions?.trim() || '',
        allowedEmails: emailsList,
        scheduledAt: setForm.scheduledAt ? new Date(setForm.scheduledAt).toISOString() : null,
        scheduledDurationMinutes: Number(setForm.scheduledDurationMinutes) || 45,
        passingScore: Number(setForm.passingScore) || 70,
        webhookUrl: setForm.webhookUrl?.trim() || '',
        webhookSecret: setForm.webhookSecret?.trim() || '',
        probingMode: Boolean(setForm.probingMode),
        autoDispatchInvites: Boolean(setForm.autoDispatchInvites),
        customInviteMessage: setForm.customInviteMessage?.trim() || '',
      }
    };

    setLoading(true);
    try {
      if (editingSet) {
        const res = await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${editingSet.id}`), payload);
        const dispatchResults = res?.data?.dispatchResults;
        if (dispatchResults?.sent > 0) {
          setSuccess(`Question set created and invitation emails sent to ${dispatchResults.sent} candidate(s)!`);
        } else if (dispatchResults?.isSimulated) {
          setSuccess(`Question set created! Single-use invite tokens generated for ${dispatchResults.total} candidate(s) (email simulation mode).`);
        } else {
          setSuccess('Question set updated successfully');
        }
      } else {
        const res = await adminApi.post(buildAdminApiUrl('/admin/question-sets'), payload);
        const token = res?.data?.token || res?.data?.questionSet?.share_code;
        const dispatchResults = res?.data?.dispatchResults;
        if (dispatchResults?.sent > 0) {
          setSuccess(`Question set created and invitation emails sent to ${dispatchResults.sent} candidate(s)!`);
        } else if (dispatchResults?.isSimulated) {
          setSuccess(`Question set created! Single-use invite tokens generated for ${dispatchResults.total} candidate(s) (email simulation mode).`);
        } else {
          setSuccess(`Question set created! Candidate join link: ${window.location.origin}/ai-interview?token=${token}`);
        }
      }
      setShowSetModal(false);
      fetchQuestionSets(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save question set');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSetActive = async (qs) => {
    try {
      await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${qs.id}`), { isActive: !qs.is_active });
      setQuestionSets(prev => prev.map(s => s.id === qs.id ? { ...s, is_active: !s.is_active } : s));
      setSuccess(`Question set ${qs.is_active ? 'deactivated' : 'activated'}`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update status');
    }
  };

  const handleToggleRequiresLogin = async (qs) => {
    try {
      await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${qs.id}`), { requiresLogin: !qs.requires_login });
      setQuestionSets(prev => prev.map(s => s.id === qs.id ? { ...s, requires_login: !s.requires_login } : s));
      setSuccess(`Updated "${qs.title}": ${qs.requires_login ? 'Now accessible via direct link without login' : 'Now requires candidate login'}`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update access requirement');
    }
  };

  const handleDeleteQuestionSet = async (id) => {
    if (!window.confirm('Are you sure you want to delete this question set? This will also remove associated submissions.')) return;
    try {
      await adminApi.delete(buildAdminApiUrl(`/admin/question-sets/${id}`));
      setSuccess('Question set deleted successfully');
      fetchQuestionSets(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete question set');
    }
  };

  const handleDispatchEmailInvites = async () => {
    if (!activeSetForInvites) return;
    setDispatchingInvites(true);
    setDispatchResults(null);
    clearMessages();
    try {
      const res = await adminApi.post(buildAdminApiUrl(`/admin/question-sets/${activeSetForInvites.id}/dispatch-invites`), {
        emails: activeSetForInvites.allowed_emails,
        customMessage: `Please join your scheduled technical interview for "${activeSetForInvites.title}".`,
      });
      setDispatchResults(res.data);
      if (res.data.candidateInvites) {
        const updatedSettings = {
          ...(activeSetForInvites.settings || {}),
          candidateInvites: res.data.candidateInvites,
        };
        const updatedSet = {
          ...activeSetForInvites,
          settings: updatedSettings,
        };
        setActiveSetForInvites(updatedSet);
        setQuestionSets(prev => prev.map(qs => qs.id === updatedSet.id ? { ...qs, ...updatedSet } : qs));
      }
      if (res.data.isSimulated) {
        setSuccess(`Generated invitation previews for ${res.data.total} candidates (email service running in simulation mode).`);
      } else {
        setSuccess(`Successfully sent ${res.data.sent} candidate invitation emails!`);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to dispatch candidate invitations');
    } finally {
      setDispatchingInvites(false);
    }
  };

  const handleCsvInvitesUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeSetForInvites) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result;
        if (typeof text !== 'string') return;
        const matchedEmails = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
        const cleanEmails = [...new Set(matchedEmails.map(m => m.trim().toLowerCase()))];
        if (cleanEmails.length === 0) {
          setError('No valid email addresses found in uploaded file');
          return;
        }

        const currentList = Array.isArray(activeSetForInvites.allowed_emails)
          ? activeSetForInvites.allowed_emails
          : [];
        const combined = [...new Set([...currentList, ...cleanEmails])];

        setAddingInvites(true);
        await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${activeSetForInvites.id}`), {
          allowedEmails: combined,
        });

        const updatedSet = {
          ...activeSetForInvites,
          allowed_emails: combined,
          has_allowlist: combined.length > 0,
        };
        setActiveSetForInvites(updatedSet);
        setQuestionSets(prev => prev.map(qs => qs.id === updatedSet.id ? { ...qs, ...updatedSet } : qs));
        setSuccess(`Successfully imported ${cleanEmails.length} candidate email(s) from CSV`);
      } catch (err) {
        setError(err.response?.data?.error || err.message || 'Failed to import CSV candidates');
      } finally {
        setAddingInvites(false);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleGenerateSingleUseLinks = async () => {
    if (!activeSetForInvites || !Array.isArray(activeSetForInvites.allowed_emails) || activeSetForInvites.allowed_emails.length === 0) {
      setError('Please add candidate emails to the allowlist first');
      return;
    }
    setAddingInvites(true);
    try {
      const existingInvites = { ...(activeSetForInvites.settings?.candidateInvites || {}) };
      const updatedInvites = { ...existingInvites };

      for (const email of activeSetForInvites.allowed_emails) {
        const lowerEmail = email.toLowerCase();
        const hasExisting = Object.keys(updatedInvites).find(t => updatedInvites[t]?.email?.toLowerCase() === lowerEmail);
        if (!hasExisting) {
          const randomPart = Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10);
          const token = `inv_${randomPart}`;
          updatedInvites[token] = {
            email: lowerEmail,
            status: 'pending',
            createdAt: new Date().toISOString(),
          };
        }
      }

      const updatedSettings = {
        ...(activeSetForInvites.settings || {}),
        candidateInvites: updatedInvites,
      };

      await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${activeSetForInvites.id}`), {
        settings: updatedSettings,
      });

      const updatedSet = {
        ...activeSetForInvites,
        settings: updatedSettings,
      };
      setActiveSetForInvites(updatedSet);
      setQuestionSets(prev => prev.map(qs => qs.id === updatedSet.id ? { ...qs, ...updatedSet } : qs));
      setSuccess(`Generated unique single-use magic links for ${activeSetForInvites.allowed_emails.length} candidate(s)!`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to generate single-use links');
    } finally {
      setAddingInvites(false);
    }
  };

  const handleQuickAddInvites = async () => {
    if (!activeSetForInvites || !quickInviteInput.trim()) return;
    const newEmails = quickInviteInput
      .split(/[\n,; ]+/)
      .map(e => e.trim().toLowerCase())
      .filter(e => e && e.includes('@'));

    if (newEmails.length === 0) {
      setError('Please enter at least one valid candidate email address');
      return;
    }

    const currentList = Array.isArray(activeSetForInvites.allowed_emails)
      ? activeSetForInvites.allowed_emails
      : [];
    const combined = [...new Set([...currentList, ...newEmails])];

    setAddingInvites(true);
    try {
      await adminApi.put(buildAdminApiUrl(`/admin/question-sets/${activeSetForInvites.id}`), {
        allowedEmails: combined,
      });

      const updatedSet = {
        ...activeSetForInvites,
        allowed_emails: combined,
        has_allowlist: combined.length > 0,
      };
      setActiveSetForInvites(updatedSet);
      setQuestionSets(prev => prev.map(qs => qs.id === updatedSet.id ? { ...qs, ...updatedSet } : qs));
      setQuickInviteInput('');
      setSuccess(`Added ${newEmails.length} candidate email(s) successfully`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update candidate invite list');
    } finally {
      setAddingInvites(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!setForm.webhookUrl) {
      setError('Please provide a Webhook URL to test');
      return;
    }
    setTestingWebhook(true);
    setTestWebhookResult(null);
    clearMessages();
    try {
      const endpoint = editingSet
        ? `/admin/question-sets/${editingSet.id}/test-webhook`
        : `/admin/question-sets/test-webhook`;
      const res = await adminApi.post(buildAdminApiUrl(endpoint), {
        webhookUrl: setForm.webhookUrl.trim(),
        webhookSecret: setForm.webhookSecret?.trim() || '',
      });
      setTestWebhookResult(res.data);
      if (res.data.success) {
        setSuccess(`Webhook test succeeded! (HTTP ${res.data.status}, ${res.data.latencyMs}ms)`);
      } else {
        setError(`Webhook ping failed: ${res.data.error || 'Endpoint responded with error'}`);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to test webhook');
    } finally {
      setTestingWebhook(false);
    }
  };

  const [copiedInviteCode, setCopiedInviteCode] = useState(null);

  const handleCopyShareLink = (code) => {
    const link = `${window.location.origin}/ai-interview?token=${code}`;
    navigator.clipboard.writeText(link).then(() => {
      setCopiedCode(code);
      scheduleTimer('copiedCode', () => setCopiedCode(null), 2500);
    });
  };

  const handleCopyFullInvite = (qs) => {
    const link = `${window.location.origin}/ai-interview?token=${qs.share_code}`;
    const scheduleStr = (qs.scheduled_at || qs.settings?.scheduledAt)
      ? `${new Date(qs.scheduled_at || qs.settings?.scheduledAt).toLocaleString()} (${qs.scheduled_duration_minutes || qs.settings?.scheduledDurationMinutes || 45} minutes)`
      : 'Flexible / On-demand';
    const roleStr = qs.settings?.roleName || qs.roleName || 'Candidate Assessment';
    const companyStr = qs.settings?.companyName || 'PrepLoop';
    const qCount = Array.isArray(qs.questions) ? qs.questions.length : 0;

    const inviteText = [
      `You're invited to an interview with ${companyStr}!`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `Session: ${qs.title}`,
      `Role: ${roleStr}`,
      `Format: ${qs.interview_type || 'Technical'} (${qCount} fixed questions)`,
      `Schedule: ${scheduleStr}`,
      `Direct Join Link: ${link}`,
      qs.has_passcode ? `(A passcode is required to enter this session)` : '',
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `Please ensure you join from a quiet location with a working microphone and camera.`,
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(inviteText).then(() => {
      setCopiedInviteCode(qs.share_code);
      setSuccess('Candidate invitation template copied to clipboard!');
      scheduleTimer('copiedInviteCode', () => setCopiedInviteCode(null), 3000);
    });
  };

  const handleExportSubmissionsCsv = () => {
    if (!submissionsList || submissionsList.length === 0) return;
    const headers = ['Candidate Name', 'Email', 'Overall Score', 'Duration (Seconds)', 'Completed At', 'Question Count', 'Integrity Rating', 'Tab Switches'];
    const rows = submissionsList.map(sub => [
      `"${(sub.user_name || 'Guest Candidate').replace(/"/g, '""')}"`,
      `"${(sub.user_email || '').replace(/"/g, '""')}"`,
      sub.overall_score ?? 0,
      sub.duration ?? 0,
      `"${sub.completed_at || sub.created_at || ''}"`,
      Array.isArray(sub.responses) ? sub.responses.length : 0,
      `"${sub.scores?.integrity?.integrityRating || 'clean'}"`,
      sub.scores?.integrity?.tabSwitchCount ?? 0,
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${(activeSetForSubmissions?.title || 'interview').replace(/[^a-z0-9]/gi, '_')}_submissions.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintReport = (sub) => {
    setPrintingSubmission(sub);
    scheduleTimer('printReport', () => {
      window.print();
    }, 200);
  };

  const handleViewSubmissions = async (qs) => {
    setActiveSetForSubmissions(qs);
    setShowSubmissionsModal(true);
    setSubmissionsModalTab('submissions');
    setSubmissionsLoading(true);
    setExpandedSubmissionId(null);
    try {
      const [subsRes, attsRes] = await Promise.all([
        adminApi.get(buildAdminApiUrl(`/admin/question-sets/${qs.id}/submissions`)),
        adminApi.get(buildAdminApiUrl(`/admin/question-sets/${qs.id}/attempts`)).catch(() => ({ data: { attempts: [] } })),
      ]);
      setSubmissionsList(subsRes.data.submissions || []);
      setAttemptsList(attsRes.data?.attempts || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load submissions');
    } finally {
      setSubmissionsLoading(false);
    }
  };

  const handleRefreshAttempts = async (qsId) => {
    setAttemptsLoading(true);
    try {
      const res = await adminApi.get(buildAdminApiUrl(`/admin/question-sets/${qsId}/attempts`));
      setAttemptsList(res.data?.attempts || []);
    } catch (err) {
      console.error('Failed to refresh attempts:', err);
    } finally {
      setAttemptsLoading(false);
    }
  };

  const handleSaveSubmissionReview = async (subId, notes, decision) => {
    setSavingReviewId(subId);
    try {
      const res = await adminApi.patch(buildAdminApiUrl(`/admin/submissions/${subId}/review`), {
        reviewerNotes: notes,
        reviewerDecision: decision,
      });
      setSubmissionsList(prev => prev.map(s => {
        if (s.id === subId) {
          return {
            ...s,
            scores: res.data.submission?.scores || s.scores,
          };
        }
        return s;
      }));
      setSuccess('Candidate review updated successfully!');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update candidate review');
    } finally {
      setSavingReviewId(null);
    }
  };

  const totalUserPages = Math.ceil(userTotal / LIMIT);
  const totalContentPages = Math.ceil(contentTotal / LIMIT);
  const totalJobPages = Math.ceil(jobTotal / LIMIT);
  const totalQuestionSetPages = Math.ceil(questionSetTotal / LIMIT);

  return (
    <div className="admin-dashboard">
      <div className="admin-header">
        <div className="admin-header-left">
          <ShieldCheck size={28} />
          <div>
            <h1>Admin Dashboard</h1>
            <p>Manage users, content, and platform analytics</p>
          </div>
        </div>
      </div>

      {/* Feedback Messages */}
      {error && (
        <div className="admin-alert admin-alert-error">
          <AlertTriangle size={16} /> {error}
          <button onClick={() => setError('')} className="admin-alert-close">&times;</button>
        </div>
      )}
      {success && (
        <div className="admin-alert admin-alert-success">
          <UserCheck size={16} /> {success}
          <button onClick={() => setSuccess('')} className="admin-alert-close">&times;</button>
        </div>
      )}

      {/* Tabs */}
      <div className="admin-tabs">
        {[
          { key: 'stats', label: 'Overview', icon: BarChart3 },
          { key: 'users', label: 'Users', icon: Users },
          { key: 'content', label: 'Content', icon: MessageSquare },
          { key: 'jobs', label: 'Jobs', icon: Briefcase },
          { key: 'question-sets', label: 'Question Sets', icon: ListChecks }
        ].map(tab => (
          <button
            key={tab.key}
            className={`admin-tab ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => { setActiveTab(tab.key); clearMessages(); }}
          >
            <tab.icon size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Loading */}
      {loading && (
        <div className="admin-loading">
          <Loader2 size={28} className="spin" />
          <span>Loading...</span>
        </div>
      )}

      {/* ═══ STATS TAB ═══ */}
      {activeTab === 'stats' && stats && !loading && (
        <AdminStatsTab stats={stats} />
      )}

      {/* ═══ USERS TAB ═══ */}
      {activeTab === 'users' && !loading && (
        <AdminUsersTab
          users={users}
          userSearch={userSearch}
          setUserSearch={setUserSearch}
          userRoleFilter={userRoleFilter}
          setUserRoleFilter={setUserRoleFilter}
          userPage={userPage}
          setUserPage={setUserPage}
          totalUserPages={totalUserPages}
          fetchUsers={fetchUsers}
          handleRoleChange={handleRoleChange}
          handleDeleteUser={handleDeleteUser}
        />
      )}

      {/* ═══ CONTENT TAB ═══ */}
      {activeTab === 'content' && !loading && (
        <AdminContentTab
          content={content}
          contentType={contentType}
          setContentType={setContentType}
          contentPage={contentPage}
          setContentPage={setContentPage}
          totalContentPages={totalContentPages}
          fetchContent={fetchContent}
          handleDeleteContent={handleDeleteContent}
        />
      )}

      {/* ═══ JOBS TAB ═══ */}
      {activeTab === 'jobs' && !loading && (
        <AdminJobsTab
          jobs={jobs}
          jobSearch={jobSearch}
          setJobSearch={setJobSearch}
          jobPage={jobPage}
          setJobPage={setJobPage}
          totalJobPages={totalJobPages}
          openCreateJob={openCreateJob}
          openEditJob={openEditJob}
          fetchJobs={fetchJobs}
          handleToggleJob={handleToggleJob}
          handleDeleteJob={handleDeleteJob}
        />
      )}

      {/* ═══ JOB MODAL ═══ */}
      {showJobModal && (
        <AdminJobModal
          editingJob={editingJob}
          jobForm={jobForm}
          setJobForm={setJobForm}
          formLabels={FORM_LABELS}
          handleJobSubmit={handleJobSubmit}
          onClose={() => setShowJobModal(false)}
        />
      )}

      {/* ═══ QUESTION SETS TAB ═══ */}
      {activeTab === 'question-sets' && !loading && (
        <AdminQuestionSetsTab
          questionSets={questionSets}
          questionSetSearch={questionSetSearch}
          setQuestionSetSearch={setQuestionSetSearch}
          questionSetPage={questionSetPage}
          setQuestionSetPage={setQuestionSetPage}
          totalQuestionSetPages={totalQuestionSetPages}
          copiedCode={copiedCode}
          copiedInviteCode={copiedInviteCode}
          openAiGenModal={openAiGenModal}
          openCreateSet={openCreateSet}
          fetchQuestionSets={fetchQuestionSets}
          handleToggleRequiresLogin={handleToggleRequiresLogin}
          handleToggleSetActive={handleToggleSetActive}
          handleCopyShareLink={handleCopyShareLink}
          handleCopyFullInvite={handleCopyFullInvite}
          setPreviewModalSet={setPreviewModalSet}
          handleViewSubmissions={handleViewSubmissions}
          setActiveSetForInvites={setActiveSetForInvites}
          setShowPersonalizedInvitesModal={setShowPersonalizedInvitesModal}
          handleDownloadAdminIcs={handleDownloadAdminIcs}
          handleDuplicateSet={handleDuplicateSet}
          openEditSet={openEditSet}
          handleDeleteQuestionSet={handleDeleteQuestionSet}
        />
      )}

      {/* ═══ CREATE / EDIT QUESTION SET MODAL ═══ */}
      {showSetModal && (
        <QuestionSetFormModal
          editingSet={editingSet}
          setForm={setForm}
          setSetForm={setSetForm}
          loading={loading}
          candidateEmailsCount={candidateEmailsCount}
          testingWebhook={testingWebhook}
          showBulkUpload={showBulkUpload}
          setShowBulkUpload={setShowBulkUpload}
          bulkCsvText={bulkCsvText}
          setBulkCsvText={setBulkCsvText}
          bulkError={bulkError}
          setBulkError={setBulkError}
          csvPreview={csvPreview}
          showSetPreview={showSetPreview}
          setShowSetPreview={setShowSetPreview}
          handleSaveQuestionSet={handleSaveQuestionSet}
          handleLoadTemplate={handleLoadTemplate}
          handleTestWebhook={handleTestWebhook}
          openAiGenModal={openAiGenModal}
          handleAddQuestion={handleAddQuestion}
          handleFileUpload={handleFileUpload}
          handleApplyBulkAppend={handleApplyBulkAppend}
          handleApplyBulkReplace={handleApplyBulkReplace}
          moveQuestion={moveQuestion}
          handleRemoveQuestion={handleRemoveQuestion}
          handleQuestionChange={handleQuestionChange}
          onClose={() => setShowSetModal(false)}
        />
      )}

      {/* ═══ GENERATE FROM JOB DESCRIPTION (AI) MODAL ═══ */}
      {showAiGenModal && (
        <JobDescriptionAiModal
          aiGenerating={aiGenerating}
          aiGenError={aiGenError}
          aiJdText={aiJdText}
          setAiJdText={setAiJdText}
          aiRoleTitle={aiRoleTitle}
          setAiRoleTitle={setAiRoleTitle}
          aiInterviewType={aiInterviewType}
          setAiInterviewType={setAiInterviewType}
          aiDifficulty={aiDifficulty}
          setAiDifficulty={setAiDifficulty}
          aiQuestionCount={aiQuestionCount}
          setAiQuestionCount={setAiQuestionCount}
          handleGenerateFromJd={handleGenerateFromJd}
          onClose={() => setShowAiGenModal(false)}
        />
      )}

      {/* ═══ QUESTION SET PREVIEW MODAL ═══ */}
      {previewModalSet && (
        <QuestionSetPreviewModal
          previewModalSet={previewModalSet}
          handleCopyShareLink={handleCopyShareLink}
          onClose={() => setPreviewModalSet(null)}
        />
      )}

      {/* ═══ SUBMISSIONS / RESULTS MODAL ═══ */}
      {showSubmissionsModal && (
        <SubmissionsModal
          submissionsModalTab={submissionsModalTab}
          setSubmissionsModalTab={setSubmissionsModalTab}
          activeSetForSubmissions={activeSetForSubmissions}
          setActiveSetForSubmissions={setActiveSetForSubmissions}
          submissionsList={submissionsList}
          submissionsLoading={submissionsLoading}
          attemptsList={attemptsList}
          attemptsLoading={attemptsLoading}
          expandedSubmissionId={expandedSubmissionId}
          setExpandedSubmissionId={setExpandedSubmissionId}
          submissionDecisionFilter={submissionDecisionFilter}
          setSubmissionDecisionFilter={setSubmissionDecisionFilter}
          editingReviewNotes={editingReviewNotes}
          setEditingReviewNotes={setEditingReviewNotes}
          savingReviewId={savingReviewId}
          handleToggleSetActive={handleToggleSetActive}
          handleToggleRequiresLogin={handleToggleRequiresLogin}
          handleExportSubmissionsCsv={handleExportSubmissionsCsv}
          handleRefreshAttempts={handleRefreshAttempts}
          handlePrintReport={handlePrintReport}
          handleSaveSubmissionReview={handleSaveSubmissionReview}
          setViewingDossier={setViewingDossier}
          onClose={() => setShowSubmissionsModal(false)}
        />
      )}

      {/* Printable Evaluation Report Dialog */}
      {printingSubmission && (
        <PrintableReportModal
          printingSubmission={printingSubmission}
          activeSetForSubmissions={activeSetForSubmissions}
          onClose={() => setPrintingSubmission(null)}
        />
      )}

      {/* Standalone Candidate Review Dossier Dialog */}
      {viewingDossier && (
        <CandidateReviewDossier
          submission={viewingDossier}
          questionSet={activeSetForSubmissions}
          onClose={() => setViewingDossier(null)}
        />
      )}

      {/* Personalized Candidate Invites Modal */}
      {showPersonalizedInvitesModal && activeSetForInvites && (
        <PersonalizedInvitesModal
          activeSetForInvites={activeSetForInvites}
          copiedIndividualLink={copiedIndividualLink}
          setCopiedIndividualLink={setCopiedIndividualLink}
          dispatchingInvites={dispatchingInvites}
          dispatchResults={dispatchResults}
          setDispatchResults={setDispatchResults}
          quickInviteInput={quickInviteInput}
          setQuickInviteInput={setQuickInviteInput}
          addingInvites={addingInvites}
          handleCsvInvitesUpload={handleCsvInvitesUpload}
          handleQuickAddInvites={handleQuickAddInvites}
          handleGenerateSingleUseLinks={handleGenerateSingleUseLinks}
          handleDownloadAdminIcs={handleDownloadAdminIcs}
          handleDispatchEmailInvites={handleDispatchEmailInvites}
          scheduleTimer={scheduleTimer}
          setSuccess={setSuccess}
          onClose={() => setShowPersonalizedInvitesModal(false)}
        />
      )}
    </div>
  );
}
