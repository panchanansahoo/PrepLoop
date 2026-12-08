import express from 'express';
import { supabaseAdmin } from '../db/supabaseClient.js';
import { authenticateToken, requireAdmin, optionalAuth } from '../middleware/auth.ts';
import { aiEndpointsLimiter } from '../middleware/apiRateLimiter.js';
import { buildCareerOpsHistoryRecord, mapCareerOpsHistoryRow } from '../utils/careerOps.js';
import { fetchAllIndianJobs } from '../utils/indianJobApis.js';
import { getCachedJobs, setCachedJobs, checkRateLimit, MAX_REQUESTS_PER_WINDOW } from '../utils/jobCache.js';
import {
  buildCareerSearchQuery,
  hasMeaningfulProfileSignals,
  normalizeProfileSignals,
  scoreJobsAgainstProfile,
} from '../services/preploopCareerService.js';
import { createLogger } from '../utils/structuredLogger.js';

const router = express.Router();
const logger = createLogger('jobs');

// ─── Free Job API (JSearch via RapidAPI) ─────────────────────────
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY || '';
const JSEARCH_HOST = 'jsearch.p.rapidapi.com';

// ─── Adzuna API (free tier, India-focused) ───────────────────────
const ADZUNA_APP_ID = process.env.ADZUNA_APP_ID || '';
const ADZUNA_APP_KEY = process.env.ADZUNA_APP_KEY || '';

// ─── Free Indian Job APIs (no key required) ───────────────────────
const _ALLOWED_INDIAN_JOB_HOSTS = new Set(['www.naukri.com', 'in.indeed.com', 'www.foundit.in']);

// ─── Groq API for AI-powered search ─────────────────────────────
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';

const ALLOWED_EXTERNAL_JOB_HOSTS = new Set([JSEARCH_HOST, 'api.adzuna.com', 'www.naukri.com', 'in.indeed.com', 'www.foundit.in', 'www.linkedin.com']);

function ensureAllowedExternalJobUrl(candidateUrl) {
  const parsed = new URL(candidateUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_JOB_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked external jobs URL host: ${parsed.hostname}`);
  }
  return parsed.toString();
}

// ─── Curated fallback jobs (always available) ────────────────────
const CURATED_JOBS = [
  // ── Fresher roles ──
  {
    id: 'curated_1', title: 'Software Engineer – Fresher', company: 'TCS',
    category: 'fresher', type: 'full-time', location: 'Mumbai, India',
    salary_range: '₹3.5 – 7 LPA', description: 'TCS is hiring fresh graduates for full-stack development roles across multiple locations. Strong fundamentals in Java, Python, or JavaScript required.',
    requirements: ['B.Tech / B.E. in CS / IT', 'Knowledge of Java or Python', 'Good problem-solving skills'],
    apply_link: 'https://www.tcs.com/careers', deadline: null, is_active: true,
    tags: ['TCS', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_2', title: 'Associate Software Engineer', company: 'Infosys',
    category: 'fresher', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹3.6 – 6 LPA', description: 'Infosys recruits freshers via InfyTQ platform. Roles span web development, cloud computing, and data engineering.',
    requirements: ['B.E. / B.Tech', '60% aggregate', 'No active backlogs'],
    apply_link: 'https://www.infosys.com/careers', deadline: null, is_active: true,
    tags: ['Infosys', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_6', title: 'SDE-1 (New Grad)', company: 'Google',
    category: 'fresher', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹15 – 25 LPA', description: 'Google new graduate SDE-1 role. Work on large-scale distributed systems, search infrastructure, or Android platform.',
    requirements: ['B.Tech / MS in CS', 'Strong DSA & algorithms', 'Experience with C++, Java, or Python'],
    apply_link: 'https://careers.google.com', deadline: null, is_active: true,
    tags: ['Google', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_7', title: 'Software Engineer – New Grad', company: 'Microsoft',
    category: 'fresher', type: 'full-time', location: 'Hyderabad, India',
    salary_range: '₹18 – 30 LPA', description: 'Microsoft is hiring new graduates for SWE roles across Azure, Office 365, and Windows teams. Build products used by billions worldwide.',
    requirements: ['B.Tech / M.Tech in CS', 'Strong CS fundamentals', 'Proficiency in C++, C#, or Java'],
    apply_link: 'https://careers.microsoft.com', deadline: null, is_active: true,
    tags: ['Microsoft', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_8', title: 'SDE-1 (Campus Hire)', company: 'Flipkart',
    category: 'fresher', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹14 – 22 LPA', description: 'Join Flipkart as an SDE-1 and work on India\'s largest e-commerce platform. Build scalable microservices handling millions of transactions daily.',
    requirements: ['B.Tech CS / IT', 'Strong DSA & system design basics', 'Java or Go experience preferred'],
    apply_link: 'https://www.flipkartcareers.com', deadline: null, is_active: true,
    tags: ['Flipkart', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_9', title: 'Backend Engineer – Entry Level', company: 'Razorpay',
    category: 'fresher', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹12 – 20 LPA', description: 'Razorpay is looking for entry-level backend engineers to build next-gen payment infrastructure powering millions of businesses.',
    requirements: ['B.Tech in CS / IT', 'Go, Python, or Ruby experience', 'Understanding of databases and APIs'],
    apply_link: 'https://razorpay.com/jobs', deadline: null, is_active: true,
    tags: ['Razorpay', 'Full-time', 'Fintech'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_10', title: 'Associate Engineer', company: 'Tech Mahindra',
    category: 'fresher', type: 'full-time', location: 'Pune, India',
    salary_range: '₹3.25 – 5 LPA', description: 'Tech Mahindra fresher hiring for engineering roles in digital transformation, cloud services, and network engineering.',
    requirements: ['B.E. / B.Tech in CS / IT / ECE', '60% aggregate', 'Strong logical reasoning'],
    apply_link: 'https://careers.techmahindra.com', deadline: null, is_active: true,
    tags: ['Tech Mahindra', 'Full-time', 'Fresher'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_11', title: 'Frontend Engineer – React', company: 'Swiggy',
    category: 'fresher', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹12 – 18 LPA', description: 'Swiggy is hiring frontend engineers to build delightful user experiences for food ordering, Instamart, and Dineout platforms.',
    requirements: ['B.Tech CS / IT', 'React.js proficiency', 'HTML/CSS/JavaScript mastery'],
    apply_link: 'https://careers.swiggy.com', deadline: null, is_active: true,
    tags: ['Swiggy', 'Full-time', 'Frontend'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },

  // ── Internship roles ──
  {
    id: 'curated_3', title: 'SDE Intern – 6 months', company: 'Amazon',
    category: 'internship', type: 'internship', location: 'Hyderabad, India',
    salary_range: '₹80,000 /month', description: 'Amazon 6-month SDE internship for pre-final year students. Work on real production systems at scale.',
    requirements: ['Pre-final year B.Tech CS', 'DSA proficiency', 'Familiar with OOP'],
    apply_link: 'https://www.amazon.jobs/en/teams/internships', deadline: null, is_active: true,
    tags: ['Amazon', 'Internship'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_12', title: 'Software Engineering Intern', company: 'Google',
    category: 'internship', type: 'internship', location: 'Bengaluru, India',
    salary_range: '₹1,00,000 /month', description: 'Google STEP / SWE internship for penultimate-year students. Work alongside world-class engineers on products that impact billions.',
    requirements: ['Pre-final year B.Tech / B.E.', 'Strong algorithms & data structures', 'Experience in Python, C++, or Java'],
    apply_link: 'https://careers.google.com/students', deadline: null, is_active: true,
    tags: ['Google', 'Internship', 'STEP'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_13', title: 'Data Science Intern', company: 'Flipkart',
    category: 'internship', type: 'internship', location: 'Bengaluru, India',
    salary_range: '₹60,000 /month', description: 'Flipkart data science internship focused on recommendation systems, demand forecasting, and pricing algorithms for India\'s biggest e-commerce platform.',
    requirements: ['Pre-final year B.Tech / M.Tech', 'Python, SQL, pandas proficiency', 'Basic ML knowledge'],
    apply_link: 'https://www.flipkartcareers.com', deadline: null, is_active: true,
    tags: ['Flipkart', 'Internship', 'Data Science'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_14', title: 'Product Engineering Intern', company: 'Zerodha',
    category: 'internship', type: 'internship', location: 'Bengaluru, India (Remote-friendly)',
    salary_range: '₹50,000 /month', description: 'Zerodha intern role building trading platforms and fintech tools used by 10M+ investors. Work with Go, Python, and modern frontend frameworks.',
    requirements: ['Pre-final year student', 'Go or Python experience', 'Interest in financial markets'],
    apply_link: 'https://zerodha.com/careers', deadline: null, is_active: true,
    tags: ['Zerodha', 'Internship', 'Fintech'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_15', title: 'Backend Engineering Intern', company: 'PhonePe',
    category: 'internship', type: 'internship', location: 'Bengaluru, India',
    salary_range: '₹70,000 /month', description: 'PhonePe is offering backend engineering internships for students passionate about building India\'s digital payments infrastructure serving 400M+ users.',
    requirements: ['B.Tech CS / IT (pre-final year)', 'Java or Kotlin experience', 'Distributed systems interest'],
    apply_link: 'https://www.phonepe.com/careers', deadline: null, is_active: true,
    tags: ['PhonePe', 'Internship', 'Payments'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_16', title: 'ML Engineering Intern', company: 'Zomato',
    category: 'internship', type: 'internship', location: 'Gurugram, India',
    salary_range: '₹55,000 /month', description: 'Zomato ML internship working on personalized food recommendations, delivery time estimation, and restaurant ranking algorithms.',
    requirements: ['Pre-final year B.Tech / M.Tech', 'Python & ML frameworks', 'Statistics fundamentals'],
    apply_link: 'https://www.zomato.com/careers', deadline: null, is_active: true,
    tags: ['Zomato', 'Internship', 'Machine Learning'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },

  // ── Off-campus roles ──
  {
    id: 'curated_4', title: 'Junior Developer – Off Campus', company: 'Wipro',
    category: 'off-campus', type: 'full-time', location: 'Pune, India',
    salary_range: '₹3.5 – 5 LPA', description: 'Wipro off-campus hiring for 2024/2025 batch. Roles in WILP programme across SAP, Java, and cloud tracks.',
    requirements: ['B.Tech / MCA', '60% throughout', 'Willing to relocate'],
    apply_link: 'https://careers.wipro.com', deadline: null, is_active: true,
    tags: ['Wipro', 'Off-Campus'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_17', title: 'Full Stack Developer', company: 'Zoho Corporation',
    category: 'off-campus', type: 'full-time', location: 'Chennai, India',
    salary_range: '₹6 – 12 LPA', description: 'Zoho is hiring full-stack developers to build enterprise SaaS applications. Work on Zoho CRM, Zoho One, and other products used by 80M+ users globally.',
    requirements: ['B.E. / B.Tech / MCA', 'Java, Python, or JavaScript', 'SQL and REST API experience'],
    apply_link: 'https://www.zoho.com/careers', deadline: null, is_active: true,
    tags: ['Zoho', 'Full-time', 'SaaS'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_18', title: 'DevOps Engineer', company: 'Freshworks',
    category: 'off-campus', type: 'full-time', location: 'Chennai, India',
    salary_range: '₹10 – 18 LPA', description: 'Freshworks is hiring DevOps engineers to manage cloud infrastructure on AWS. Build CI/CD pipelines, Kubernetes clusters, and monitoring systems.',
    requirements: ['B.Tech + 1-2 years experience', 'AWS / GCP experience', 'Docker, Kubernetes, Terraform'],
    apply_link: 'https://www.freshworks.com/company/careers', deadline: null, is_active: true,
    tags: ['Freshworks', 'Full-time', 'DevOps'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_19', title: 'React Native Developer', company: 'CRED',
    category: 'off-campus', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹15 – 28 LPA', description: 'CRED is looking for React Native developers to build premium mobile experiences for credit card management and financial rewards.',
    requirements: ['B.Tech CS / IT', 'React Native proficiency', 'iOS/Android development knowledge'],
    apply_link: 'https://careers.cred.club', deadline: null, is_active: true,
    tags: ['CRED', 'Full-time', 'Mobile'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_20', title: 'Platform Engineer', company: 'Groww',
    category: 'off-campus', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹14 – 24 LPA', description: 'Groww is hiring platform engineers to scale India\'s fastest-growing investment platform. Build resilient systems handling millions of trades.',
    requirements: ['B.Tech + strong CS fundamentals', 'Java or Go', 'System design knowledge'],
    apply_link: 'https://groww.in/careers', deadline: null, is_active: true,
    tags: ['Groww', 'Full-time', 'Fintech'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_21', title: 'Backend Developer – Python', company: 'Meesho',
    category: 'off-campus', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹12 – 20 LPA', description: 'Meesho is hiring Python backend developers to power social commerce for 150M+ users. Build scalable APIs, ML pipelines, and data platforms.',
    requirements: ['B.Tech CS / IT', 'Python, Django/FastAPI', 'PostgreSQL & Redis experience'],
    apply_link: 'https://meesho.io/careers', deadline: null, is_active: true,
    tags: ['Meesho', 'Full-time', 'E-commerce'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_22', title: 'Cloud Engineer – AWS', company: 'Ola',
    category: 'off-campus', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹10 – 18 LPA', description: 'Ola is hiring cloud engineers to manage infrastructure for ride-hailing, electric vehicles, and Ola Financial Services.',
    requirements: ['B.Tech + 1-3 years', 'AWS services expertise', 'Terraform, Docker, CI/CD'],
    apply_link: 'https://www.olacabs.com/careers', deadline: null, is_active: true,
    tags: ['Ola', 'Full-time', 'Cloud'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_23', title: 'Data Engineer', company: 'Paytm',
    category: 'off-campus', type: 'full-time', location: 'Noida, India',
    salary_range: '₹10 – 16 LPA', description: 'Paytm is hiring data engineers to build ETL pipelines, real-time analytics, and data warehousing solutions for India\'s leading digital payments ecosystem.',
    requirements: ['B.Tech CS / IT', 'Spark, Hadoop, or Kafka', 'Python and SQL proficiency'],
    apply_link: 'https://paytm.com/careers', deadline: null, is_active: true,
    tags: ['Paytm', 'Full-time', 'Data Engineering'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },

  // ── Campus drive roles ──
  {
    id: 'curated_5', title: 'Graduate Engineer Trainee', company: 'HCLTech',
    category: 'campus', type: 'full-time', location: 'Noida, India',
    salary_range: '₹4 – 7 LPA', description: 'HCLTech campus hiring through TechBee and direct campus drives. Roles in product engineering and digital services.',
    requirements: ['B.Tech CS/IT/ECE', 'Strong communication skills', 'Willingness to learn'],
    apply_link: 'https://www.hcltech.com/careers', deadline: null, is_active: true,
    tags: ['HCLTech', 'Campus'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_24', title: 'Analyst – Campus 2025', company: 'Goldman Sachs',
    category: 'campus', type: 'full-time', location: 'Bengaluru, India',
    salary_range: '₹18 – 30 LPA', description: 'Goldman Sachs engineering campus hiring for 2025 batch. Build trading platforms, risk engines, and internal tools used across global financial markets.',
    requirements: ['B.Tech / M.Tech CS / Math', 'Strong DSA & problem-solving', 'Java, Python, or C++ experience'],
    apply_link: 'https://www.goldmansachs.com/careers', deadline: null, is_active: true,
    tags: ['Goldman Sachs', 'Campus', 'Finance'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_25', title: 'Technology Analyst – Campus', company: 'Morgan Stanley',
    category: 'campus', type: 'full-time', location: 'Mumbai, India',
    salary_range: '₹16 – 25 LPA', description: 'Morgan Stanley campus drive for technology analyst roles. Work on electronic trading systems, risk management, and data analytics platforms.',
    requirements: ['B.Tech / M.Tech from premier institute', 'Strong programming skills', 'Financial domain interest'],
    apply_link: 'https://www.morganstanley.com/careers', deadline: null, is_active: true,
    tags: ['Morgan Stanley', 'Campus', 'Finance'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_26', title: 'Systems Engineer – Campus', company: 'Cognizant',
    category: 'campus', type: 'full-time', location: 'Chennai, India',
    salary_range: '₹4 – 6 LPA', description: 'Cognizant campus hiring for Systems Engineer role. Work on cloud migration, application development, and digital transformation projects for global clients.',
    requirements: ['B.E. / B.Tech / MCA 2025 batch', '65% aggregate', 'No active backlogs'],
    apply_link: 'https://careers.cognizant.com', deadline: null, is_active: true,
    tags: ['Cognizant', 'Campus', 'IT Services'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },

  // ── Hiring announcements ──
  {
    id: 'curated_27', title: 'Massive Hiring – 10,000+ Roles', company: 'TCS',
    category: 'hiring-announcement', type: 'full-time', location: 'Pan India',
    salary_range: '₹3.5 – 12 LPA', description: 'TCS announces massive hiring drive for FY2026. Recruiting 10,000+ freshers and experienced professionals across Java, Python, Cloud, and AI/ML domains.',
    requirements: ['B.Tech / B.E. / MCA', '60% aggregate', 'Open to all branches for select roles'],
    apply_link: 'https://www.tcs.com/careers', deadline: null, is_active: true,
    tags: ['TCS', 'Mass Hiring', 'Announcement'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_28', title: 'Engineering Hiring Wave – 500+ SDE Roles', company: 'Amazon India',
    category: 'hiring-announcement', type: 'full-time', location: 'Hyderabad / Bengaluru, India',
    salary_range: '₹15 – 45 LPA', description: 'Amazon India announces a large-scale engineering hiring wave across SDE, data engineering, and ML roles. Multiple openings for SDE-1, SDE-2, and senior positions.',
    requirements: ['B.Tech / M.Tech CS', 'Strong DSA & system design', '0-8 years experience'],
    apply_link: 'https://www.amazon.jobs/en/locations/india', deadline: null, is_active: true,
    tags: ['Amazon', 'Hiring Wave', 'Announcement'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_29', title: 'Fresher Hiring – NexTGen Programme', company: 'Infosys',
    category: 'hiring-announcement', type: 'full-time', location: 'Pan India',
    salary_range: '₹3.6 – 9 LPA', description: 'Infosys launches NexTGen hiring programme for 2025-26 graduates. Roles in cloud engineering, full-stack development, and AI/ML with structured training.',
    requirements: ['2025/2026 batch graduates', 'B.E. / B.Tech / M.Tech / MCA', 'Minimum 65% aggregate'],
    apply_link: 'https://www.infosys.com/careers', deadline: null, is_active: true,
    tags: ['Infosys', 'NexTGen', 'Announcement'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
  {
    id: 'curated_30', title: 'Engineering Expansion – 200+ Roles', company: 'PhonePe',
    category: 'hiring-announcement', type: 'full-time', location: 'Bengaluru / Pune, India',
    salary_range: '₹12 – 35 LPA', description: 'PhonePe announces engineering expansion with 200+ openings across backend, frontend, mobile, and infrastructure teams as UPI transactions cross 12B monthly.',
    requirements: ['B.Tech CS / IT', '0-5 years experience', 'Java, Go, or React expertise'],
    apply_link: 'https://www.phonepe.com/careers', deadline: null, is_active: true,
    tags: ['PhonePe', 'Expansion', 'Announcement'], source: 'curated', created_at: new Date().toISOString(), logo_url: null,
  },
];

function normalizeEmploymentType(value) {
  const type = String(value || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  const aliases = {
    fulltime: 'full-time',
    parttime: 'part-time',
    contractor: 'contract',
    intern: 'internship',
    internships: 'internship',
  };
  return Object.hasOwn(aliases, type) ? aliases[type] : type;
}

async function fetchExternalJobs(query = 'fresher software developer India', page = 1) {
  // Ensure query includes India context
  const indianQuery = query.toLowerCase().includes('india') ? query : `${query} India`;
  
  // Check cache first
  const cacheKey = `jobs_${indianQuery}_${page}`;
  const cached = getCachedJobs(cacheKey);
  if (cached) {
    logger.info(`Returning ${cached.length} cached Indian jobs for: ${indianQuery}`);
    return cached;
  }

  let aggregatedJobs = [];

  // ── Priority 1: Free Indian Job APIs (Indeed, Naukri, Foundit, LinkedIn) ──
  let indianTimeoutId;
  try {
    logger.info(`Fetching Indian jobs for query: ${indianQuery}`);
    const indianJobs = await Promise.race([
      fetchAllIndianJobs(indianQuery, 'India'),
      new Promise((_, reject) => {
        indianTimeoutId = setTimeout(() => reject(new Error('Timeout')), 10000);
      }),
    ]);
    
    if (indianJobs && indianJobs.length > 0) {
      logger.info(`Fetched ${indianJobs.length} jobs from Indian job portals`);
      aggregatedJobs.push(...indianJobs);
    } else {
      logger.info('No jobs from Indian portals, trying fallbacks...');
    }
  } catch (error) {
    logger.error('Indian job APIs error', { error: error.message });
  } finally {
    clearTimeout(indianTimeoutId);
  }

  // ── Try JSearch (RapidAPI) - Filter for India only ──
  if (RAPIDAPI_KEY && aggregatedJobs.length < 50) {
    try {
      const url = `https://${JSEARCH_HOST}/search?query=${encodeURIComponent(indianQuery)}&page=${page}&num_pages=1&date_posted=month`;
      const safeUrl = ensureAllowedExternalJobUrl(url);
      const response = await fetch(safeUrl, {
        signal: AbortSignal.timeout(6000),
        headers: {
          'x-rapidapi-key': RAPIDAPI_KEY,
          'x-rapidapi-host': JSEARCH_HOST,
        },
      });

      if (response.ok) {
        const result = await response.json();
        const jobs = (result.data || [])
          .filter(job => {
            const country = (job.job_country || '').toLowerCase();
            const location = `${job.job_city || ''} ${job.job_state || ''} ${country}`.toLowerCase();
            return country === 'india' || location.includes('india');
          })
          .map(job => ({
            id: `ext_${job.job_id}`,
            title: job.job_title,
            company: job.employer_name,
            category: detectCategory(job),
            type: normalizeEmploymentType(job.job_employment_type) || 'full-time',
            is_remote: job.job_is_remote === true,
            location: job.job_city
              ? `${job.job_city}, ${job.job_state || ''} ${job.job_country || ''}`.trim()
              : job.job_country || 'Remote',
            salary_range: job.job_min_salary && job.job_max_salary
              ? `${job.job_min_salary} - ${job.job_max_salary} ${job.job_salary_currency || ''}`
              : null,
            description: job.job_description?.substring(0, 500) + '...',
            requirements: job.job_highlights?.Qualifications || [],
            apply_link: job.job_apply_link,
            deadline: job.job_offer_expiration_datetime_utc || null,
            is_active: true,
            tags: [job.employer_name, job.job_employment_type].filter(Boolean),
            source: 'jsearch',
            created_at: job.job_posted_at_datetime_utc || new Date().toISOString(),
            logo_url: job.employer_logo,
          }));

        if (jobs.length > 0) {
          logger.info(`Fetched ${jobs.length} Indian jobs from JSearch`);
          aggregatedJobs.push(...jobs);
        }
      }
    } catch (error) {
      logger.error('JSearch API error', { error: error.message });
    }
  }

  // ── Fallback 1: Adzuna API (India-focused, free tier) ──
  if (ADZUNA_APP_ID && ADZUNA_APP_KEY && aggregatedJobs.length < 50) {
    try {
      // Adzuna's URL already scopes to India (/in/), so strip "India" and "fresher" from keywords
      const cleanQuery = indianQuery.replace(/\bIndia\b/gi, '').replace(/\bfresher\b/gi, '').trim() || 'software developer';
      const keyword = encodeURIComponent(cleanQuery);
      const adzunaUrl = `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${ADZUNA_APP_ID}&app_key=${ADZUNA_APP_KEY}&results_per_page=50&what=${keyword}&max_days_old=30`;
      const safeAdzunaUrl = ensureAllowedExternalJobUrl(adzunaUrl);
      const response = await fetch(safeAdzunaUrl, { signal: AbortSignal.timeout(6000) });

      if (response.ok) {
        const result = await response.json();
        const jobs = (result.results || []).map((job, idx) => ({
          id: `adz_${job.id || idx}`,
          title: job.title,
          company: job.company?.display_name || 'Unknown',
          category: detectCategory({ job_title: job.title, job_description: job.description || '' }),
          type: normalizeEmploymentType(job.contract_time) || 'full-time',
          location: job.location?.display_name || 'India',
          salary_range: job.salary_min && job.salary_max
            ? `₹${Math.round(job.salary_min).toLocaleString('en-IN')} – ₹${Math.round(job.salary_max).toLocaleString('en-IN')}`
            : null,
          description: (job.description || '').substring(0, 500) + '...',
          requirements: [],
          apply_link: job.redirect_url,
          deadline: null,
          is_active: true,
          tags: [job.company?.display_name, job.category?.label, 'India'].filter(Boolean),
          source: 'adzuna',
          created_at: job.created || new Date().toISOString(),
          logo_url: null,
        }));

        if (jobs.length > 0) {
          logger.info(`Fetched ${jobs.length} Indian jobs from Adzuna`);
          aggregatedJobs.push(...jobs);
        }
      }
    } catch (error) {
      logger.error('Adzuna API error', { error: error.message });
    }
  }

  // ── Skip Remotive API (not India-focused) ──
  // Remotive is primarily for remote jobs outside India

  // ── Always merge curated jobs so there's always solid content ──
  aggregatedJobs.push(...CURATED_JOBS);

  if (aggregatedJobs.length === 0) {
    logger.info('No jobs from any source — using curated fallback only');
    aggregatedJobs = [...CURATED_JOBS];
  }

  // Deduplicate jobs by title and company to avoid exact matches showing up multiple times
  const uniqueJobsMap = new Map();
  for (const job of aggregatedJobs) {
    const dedupKey = `${job.title?.toLowerCase()}-${job.company?.toLowerCase()}`;
    if (!uniqueJobsMap.has(dedupKey)) {
      uniqueJobsMap.set(dedupKey, job);
    }
  }
  
  const finalJobs = Array.from(uniqueJobsMap.values());
  setCachedJobs(cacheKey, finalJobs);
  return finalJobs;
}

function detectCategory(job) {
  const title = (job.job_title || '').toLowerCase();
  const desc = (job.job_description || '').toLowerCase();

  if (title.includes('intern') || desc.includes('internship')) return 'internship';
  if (title.includes('fresher') || title.includes('entry level') || title.includes('graduate')) return 'fresher';
  if (title.includes('campus') || desc.includes('campus placement')) return 'campus';
  return 'off-campus';
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your', 'you', 'our', 'are', 'into', 'about',
  'role', 'team', 'work', 'years', 'year', 'must', 'required', 'requirements', 'nice', 'plus', 'good', 'strong',
  'ability', 'experience', 'developer', 'engineer', 'software', 'building', 'skills', 'skill', 'using', 'across',
]);

function normalizeText(input) {
  return String(input || '').toLowerCase().replace(/[^a-z0-9+#.\-\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokenize(input) {
  const text = normalizeText(input);
  if (!text) return [];
  return text
    .split(' ')
    .map(token => token.trim())
    .filter(token => token.length > 2 && !STOP_WORDS.has(token));
}

function uniqueStrings(items) {
  const seen = new Set();
  const output = [];
  for (const item of items || []) {
    const normalized = String(item || '').trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }
  return output;
}

function extractJdKeywords(jobDescription) {
  const explicitLines = String(jobDescription || '')
    .split('\n')
    .filter(line => /must|required|requirements|need|looking for/i.test(line));

  const explicitTokens = tokenize(explicitLines.join(' '));
  const allTokens = tokenize(jobDescription);
  const combined = [...explicitTokens, ...allTokens];
  return uniqueStrings(combined).slice(0, 40);
}

function splitSkills(input) {
  if (Array.isArray(input)) {
    return uniqueStrings(input.map(x => String(x || '').trim()).filter(Boolean));
  }

  const raw = String(input || '').trim();
  if (!raw) return [];
  return uniqueStrings(raw.split(',').map(item => item.trim()).filter(Boolean));
}

function isMissingCareerOpsSchema(error) {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return code === 'PGRST204' || code === '42P01' || message.includes('career_ops_evaluations');
}

function evaluateCareerOpsFit({ jobDescription, candidateProfile }) {
  const profile = candidateProfile || {};
  const headline = String(profile.headline || profile.candidateHeadline || '').trim();
  const summary = String(profile.summary || '').trim();
  const coreSkills = splitSkills(profile.coreSkills || profile.skills || []);
  const projectHighlights = Array.isArray(profile.projectHighlights) ? profile.projectHighlights.slice(0, 5) : [];
  const yearsOfExperience = Number(profile.yearsOfExperience || 0);

  const candidateText = [headline, summary, ...coreSkills, ...projectHighlights].join(' ');
  const jdText = String(jobDescription || '');
  const jdKeywords = extractJdKeywords(jdText);
  const candidateTokens = new Set(tokenize(candidateText));

  const matchedKeywords = jdKeywords.filter(keyword => candidateTokens.has(String(keyword).toLowerCase()));
  const unmatchedKeywords = jdKeywords.filter(keyword => !candidateTokens.has(String(keyword).toLowerCase()));

  const skillOverlapRatio = jdKeywords.length ? matchedKeywords.length / jdKeywords.length : 0;
  const projectSignal = projectHighlights.length >= 2 ? 1 : projectHighlights.length === 1 ? 0.6 : 0;
  const summarySignal = summary.length >= 80 ? 1 : summary.length >= 35 ? 0.6 : 0.25;
  const experienceSignal = yearsOfExperience >= 3 ? 1 : yearsOfExperience >= 1 ? 0.7 : 0.45;

  const dimensions = [
    {
      id: 'skill-overlap',
      label: 'Skill Overlap',
      weight: 0.4,
      score: Number((Math.min(1, skillOverlapRatio * 1.25) * 5).toFixed(2)),
    },
    {
      id: 'project-proof',
      label: 'Project Proof',
      weight: 0.2,
      score: Number((projectSignal * 5).toFixed(2)),
    },
    {
      id: 'profile-clarity',
      label: 'Profile Clarity',
      weight: 0.15,
      score: Number((summarySignal * 5).toFixed(2)),
    },
    {
      id: 'experience-fit',
      label: 'Experience Fit',
      weight: 0.15,
      score: Number((experienceSignal * 5).toFixed(2)),
    },
    {
      id: 'portfolio-depth',
      label: 'Portfolio Depth',
      weight: 0.1,
      score: Number((Math.min(1, coreSkills.length / 8) * 5).toFixed(2)),
    },
  ];

  const weightedTotal = dimensions.reduce((sum, d) => sum + d.score * d.weight, 0);
  const overallScore = Number(weightedTotal.toFixed(2));

  const scoreBand = overallScore >= 4.2
    ? 'Strong Match'
    : overallScore >= 3.3
      ? 'Potential Match'
      : 'Low Match';

  const topMatches = uniqueStrings([
    ...matchedKeywords.slice(0, 5).map(keyword => `Relevant keyword match: ${keyword}`),
    headline ? `Clear profile headline: ${headline}` : '',
    projectHighlights[0] ? `Project evidence: ${projectHighlights[0]}` : '',
  ]).slice(0, 6);

  const gaps = uniqueStrings([
    ...unmatchedKeywords.slice(0, 6).map(keyword => `Missing or weak signal for: ${keyword}`),
    projectHighlights.length === 0 ? 'No project highlights provided to prove impact.' : '',
    summary.length < 40 ? 'Candidate summary is too short for strong recruiter context.' : '',
  ]).slice(0, 6);

  const actionPlan = uniqueStrings([
    unmatchedKeywords[0] ? `Add one quantified bullet covering "${unmatchedKeywords[0]}" in your resume summary.` : '',
    unmatchedKeywords[1] ? `Create a STAR story that demonstrates "${unmatchedKeywords[1]}" for interviews.` : '',
    'Tailor the top 3 resume bullets to mirror this JD language before applying.',
    'Prepare one project deep-dive with architecture, trade-offs, and measurable results.',
    'Draft a role-specific intro note explaining why this role fits your trajectory.',
  ]).slice(0, 5);

  return {
    overallScore,
    scoreBand,
    dimensions,
    topMatches,
    gaps,
    actionPlan,
    metadata: {
      matchedKeywordCount: matchedKeywords.length,
      keywordUniverse: jdKeywords.length,
      candidateSkillCount: coreSkills.length,
    },
  };
}

// ─── GET /api/jobs/skill-match — Skill-matched job recommendations ───
router.get('/skill-match', optionalAuth, async (req, res) => {
  try {
    // Fetch user profile to get skills and preferences if authenticated
    let profileData = null;
    if (req.user?.id) {
      const { data, error: profileError } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', req.user.id)
        .maybeSingle();

      if (profileError && profileError.code !== 'PGRST116') {
        logger.error('Profile fetch error', { error: profileError.message, code: profileError.code });
      }
      profileData = data;
    }

    const querySignals = {};
    if (req.query.skills) {
      querySignals.skills = String(req.query.skills)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (req.query.experienceLevel || req.query.experience) {
      querySignals.experience_level = req.query.experienceLevel || req.query.experience;
    }
    if (req.query.role || req.query.preferredRole) {
      querySignals.preferred_role = req.query.role || req.query.preferredRole;
    }
    if (req.query.location) {
      querySignals.location = req.query.location;
    }
    if (req.query.qualification) {
      querySignals.qualification = req.query.qualification;
    }

    const rawSignals = {
      ...(req.user?.user_metadata || {}),
      ...(profileData || {}),
      ...querySignals,
    };
    const profileSignals = normalizeProfileSignals(rawSignals);
    const hasSignals = hasMeaningfulProfileSignals(profileSignals);

    // Fetch active database jobs if any
    let dbJobs = [];
    try {
      const { data: recentJobs, error: jobsError } = await supabaseAdmin
        .from('job_listings')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(10);

      if (jobsError) {
        logger.error('Recent jobs fetch error', { error: jobsError.message });
      } else if (recentJobs && recentJobs.length > 0) {
        dbJobs = recentJobs.map(job => ({
          ...job,
          source: job.source || 'admin',
        }));
      }
    } catch (dbErr) {
      logger.warn('Database job fetch failed', { error: dbErr.message });
    }

    // If user has no meaningful career signals, fetch real live & curated tech jobs
    if (!hasSignals) {
      logger.info('User has no career signals - fetching live & curated jobs', { userId: req.user?.id || 'anonymous' });
      
      const externalJobs = await fetchExternalJobs('fresher software developer India', 1);
      const combined = [...dbJobs, ...externalJobs];

      const uniqueJobsMap = new Map();
      for (const job of combined) {
        const key = `${(job.title || '').toLowerCase()}-${(job.company || '').toLowerCase()}`;
        if (!uniqueJobsMap.has(key)) {
          uniqueJobsMap.set(key, job);
        }
      }

      const jobs = Array.from(uniqueJobsMap.values()).slice(0, 6).map((job, idx) => ({
        ...job,
        matchScore: Math.max(68, 88 - idx * 3),
        matchedSkills: (Array.isArray(job.requirements) && job.requirements.length > 0)
          ? job.requirements.slice(0, 3)
          : (Array.isArray(job.tags) && job.tags.length > 0)
            ? job.tags.slice(0, 3)
            : ['Software Development', 'Problem Solving'],
        matchedSignals: ['Top Tech Role'],
        source: job.source || 'verified'
      }));

      return res.json({
        jobs,
        userSkills: [],
        userLocation: null,
        userQualification: null,
        searchQuery: 'Top Software Engineering Roles',
        profileComplete: false,
        profileSignals,
        timestamp: new Date().toISOString()
      });
    }

    // Build intelligent search query based on user profile
    const searchQuery = buildCareerSearchQuery(profileSignals);
    
    logger.info('Skill-match query', {
      userId: req.user?.id,
      searchQuery,
      skills: profileSignals.skills.join(', ') || 'none',
      location: profileSignals.location || 'none',
      qualification: profileSignals.qualification || 'none',
    });

    // Fetch jobs based on the query
    const externalJobs = await fetchExternalJobs(searchQuery, 1);
    const candidatePool = [...dbJobs, ...externalJobs];

    // Calculate match scores based on user skills
    const matchedJobs = scoreJobsAgainstProfile(candidatePool, profileSignals);

    // Sort by match score (highest first)
    matchedJobs.sort((a, b) => b.matchScore - a.matchScore);

    // Deduplicate
    const uniqueJobsMap = new Map();
    for (const job of matchedJobs) {
      const key = `${(job.title || '').toLowerCase()}-${(job.company || '').toLowerCase()}`;
      if (!uniqueJobsMap.has(key)) {
        uniqueJobsMap.set(key, job);
      }
    }
    const dedupedMatched = Array.from(uniqueJobsMap.values());

    // Filter out very low matches (below 30%)
    let filteredJobs = dedupedMatched.filter(job => job.matchScore >= 30);

    // Guarantee at least 3-6 real jobs even if strict keyword match was low
    if (filteredJobs.length === 0) {
      filteredJobs = dedupedMatched.slice(0, 6).map((job, idx) => ({
        ...job,
        matchScore: Math.max(job.matchScore || 0, 78 - idx * 2),
        matchedSignals: (job.matchedSignals && job.matchedSignals.length > 0)
          ? job.matchedSignals
          : ['Profile Alignment']
      }));
    }

    res.json({
      jobs: filteredJobs.slice(0, 10),
      userSkills: profileSignals.skills,
      userLocation: profileSignals.location || null,
      userQualification: profileSignals.qualification || null,
      userPreferredRole: profileSignals.preferredRole || null,
      searchQuery,
      profileComplete: hasSignals,
      profileSignals,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Skill-match jobs error', { error: error.message });
    // Always fallback to verified curated jobs instead of returning 500 error
    const fallbackJobs = CURATED_JOBS.slice(0, 6).map((job, idx) => ({
      ...job,
      matchScore: Math.max(70, 88 - idx * 3),
      matchedSkills: (job.requirements?.slice(0, 3)) || (job.tags?.slice(0, 3)) || ['Software Development'],
      matchedSignals: ['Verified Tech Opening'],
      source: 'curated'
    }));
    res.json({
      jobs: fallbackJobs,
      userSkills: [],
      userLocation: null,
      userQualification: null,
      searchQuery: 'Top Tech Opportunities',
      profileComplete: false,
      timestamp: new Date().toISOString()
    });
  }
});

// ─── GET /api/jobs/live — Real-time job updates (polling endpoint) ───
router.get('/live', async (req, res) => {
  try {
    const { query = 'software developer', lastUpdate } = req.query;
    const cacheKey = `jobs_${query}_1`;
    
    // Check if we have fresh data
    const cached = getCachedJobs(cacheKey);
    if (cached && lastUpdate) {
      const lastUpdateTime = new Date(lastUpdate).getTime();
      const cacheTime = Date.now() - (10 * 60 * 1000); // Cache is 10 min old max
      
      if (!Number.isNaN(lastUpdateTime) && lastUpdateTime > cacheTime) {
        return res.json({
          jobs: [],
          hasUpdates: false,
          message: 'No new jobs since last check',
          nextPoll: 60 // seconds
        });
      }
    }

    // Fetch fresh jobs
    const jobs = await fetchExternalJobs(query, 1);
    
    res.json({
      jobs: jobs.slice(0, 50),
      hasUpdates: true,
      timestamp: new Date().toISOString(),
      nextPoll: 300, // Poll every 5 minutes
      query
    });
  } catch (error) {
    logger.error('Live jobs error', { error: error.message });
    res.status(500).json({ error: 'Failed to fetch live jobs' });
  }
});

// ─── POST /api/jobs/ai-search — AI-powered natural-language search ───
router.post('/ai-search', aiEndpointsLimiter, async (req, res) => {
  try {
    const { query } = req.body || {};
    if (typeof query !== 'string' || query.trim().length < 3) {
      return res.status(400).json({ error: 'Please enter a search query (at least 3 characters).' });
    }
    if (query.trim().length > 500) {
      return res.status(400).json({ error: 'Search query is too long (maximum 500 characters).' });
    }

    const cleanQuery = query.trim().slice(0, 500);
    let parsedParams = null;
    let aiSuggestions = [];
    let searchQuery = cleanQuery; // Declare searchQuery before first assignment

    // ── Use Groq LLM to parse the natural language query ──
    if (GROQ_API_KEY) {
      try {
        const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: {
            'Authorization': `Bearer ${GROQ_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
            ...(String(process.env.GROQ_MODEL || 'openai/gpt-oss-120b').includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
            messages: [
              {
                role: 'system',
                content: `You are a job search assistant. Parse the user's natural language job search query and extract structured parameters. Respond ONLY with valid JSON, no markdown, no explanation.

Return this exact JSON structure:
{
  "role": "extracted job role/title (e.g., 'software developer', 'data analyst')",
  "location": "extracted location or null",
  "job_type": "full-time|part-time|internship|contract or null",
  "experience_level": "fresher|junior|mid|senior or null",
  "skills": ["skill1", "skill2"],
  "salary_preference": "extracted salary info or null",
  "optimized_query": "a clean, optimized search query string for job APIs",
  "suggestions": ["3 related search suggestions the user might also be interested in"]
}`
              },
              {
                role: 'user',
                content: cleanQuery
              }
            ],
            temperature: 0.3,
            max_tokens: 400,
          }),
        });

        if (groqResponse.ok) {
          const groqResult = await groqResponse.json();
          const content = groqResult.choices?.[0]?.message?.content?.trim() || '';
          
          // Parse the JSON response
          try {
            const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
            const parsed = JSON.parse(jsonStr);
            parsedParams = {
              role: parsed.role || null,
              location: parsed.location || null,
              job_type: parsed.job_type || null,
              experience_level: parsed.experience_level || null,
              skills: Array.isArray(parsed.skills) ? parsed.skills : [],
              salary_preference: parsed.salary_preference || null,
            };
            aiSuggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 3) : [];
            // Fix: use let instead of var to avoid function-scope leak
            searchQuery = parsed.optimized_query || query;
          } catch (parseErr) {
            logger.error('Failed to parse Groq JSON response', { error: parseErr.message });
          }
        }
      } catch (groqErr) {
        logger.error('Groq API error', { error: groqErr.message });
      }
    }

    // Fallback: use original query if AI parsing failed
    const finalQuery = searchQuery || query;

    // ── Fetch jobs using the optimized query ──
    const jobs = await fetchExternalJobs(finalQuery, 1);

    // If we have location from AI, filter results by location
    let filteredJobs = jobs;
    if (parsedParams?.location) {
      const loc = parsedParams.location.toLowerCase();
      const locationMatched = jobs.filter(j =>
        (j.location || '').toLowerCase().includes(loc)
      );
      // Only use filtered results if we got some matches
      if (locationMatched.length > 0) {
        filteredJobs = locationMatched;
      }
    }

    // If we have job_type from AI, prioritize matching types
    if (parsedParams?.job_type) {
      const typeStr = parsedParams.job_type.toLowerCase();
      filteredJobs.sort((a, b) => {
        const aMatch = (a.type || '').toLowerCase().includes(typeStr) ? 0 : 1;
        const bMatch = (b.type || '').toLowerCase().includes(typeStr) ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    res.json({
      jobs: filteredJobs,
      total: filteredJobs.length,
      ai_parsed: parsedParams,
      ai_suggestions: aiSuggestions,
      query_used: finalQuery,
      ai_powered: !!parsedParams,
    });
  } catch (error) {
    logger.error('AI Job search error', { error: error.message });
    res.status(500).json({ error: 'AI search failed. Please try again.' });
  }
});

// ─── GET /api/jobs — List jobs (admin + external API combined) ───
router.get('/', optionalAuth, async (req, res) => {
  try {
    const isDevOrLocal =
      process.env.NODE_ENV === 'development' ||
      req.ip === '::1' ||
      req.ip === '127.0.0.1' ||
      req.ip === '::ffff:127.0.0.1';

    // Rate limiting (skip in development/local to avoid blocking local testing)
    const identifier = req.user?.id || req.ip || 'anonymous';
    const rateLimit = isDevOrLocal
      ? { allowed: true, remaining: MAX_REQUESTS_PER_WINDOW }
      : checkRateLimit(identifier);
    
    if (!rateLimit.allowed) {
      return res.status(429).json({ 
        error: `Too many requests. Please try again in ${rateLimit.resetIn} seconds.`,
        retryAfter: rateLimit.resetIn
      });
    }

    // Set rate limit headers
    res.setHeader('X-RateLimit-Remaining', rateLimit.remaining);

    const { category, company, type, search, page = 1, limit = 50, source, location } = req.query;
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (parsedPage - 1) * parsedLimit;
    const includeInactive = req.user?.role === 'admin' && req.query.include_inactive === 'true';
    if (includeInactive) {
      res.setHeader('Cache-Control', 'no-store');
    }
    const safeFilter = (value) => typeof value === 'string' ? value.replace(/[,.():;"'%_\\]/g, ' ').trim().slice(0, 100) : '';
    const rawCategory = safeFilter(category).toLowerCase();
    const categoryFilter = rawCategory === 'all' ? '' : rawCategory;
    const rawType = normalizeEmploymentType(safeFilter(type));
    const typeFilter = rawType === 'all' ? '' : rawType;
    const companyFilter = safeFilter(company);
    const rawLocation = safeFilter(location);
    const locationFilter = rawLocation.toLowerCase() === 'all' ? '' : rawLocation;
    const searchTerms = safeFilter(search).split(/\s+/).filter(Boolean);

    const buildAdminQuery = (head = false) => {
      let query = supabaseAdmin.from('job_listings')
        .select('*', { count: 'exact', head })
        .order('created_at', { ascending: false }).order('id', { ascending: false });
      if (!includeInactive) query = query.eq('is_active', true);
      if (categoryFilter) query = query.eq('category', categoryFilter);
      if (typeFilter === 'remote') query = query.or('location.ilike.%remote%,type.eq.remote');
      else if (typeFilter) query = query.ilike('type', typeFilter);
      if (companyFilter) query = query.ilike('company', `%${companyFilter}%`);
      if (locationFilter) query = query.ilike('location', `%${locationFilter}%`);
      for (const term of searchTerms) {
        query = query.or(`title.ilike.%${term}%,company.ilike.%${term}%,description.ilike.%${term}%,location.ilike.%${term}%`);
      }
      return query;
    };

    const queryAdminJobs = async () => {
      if (source === 'external') return { data: [], count: 0 };
      try {
        const result = await buildAdminQuery().range(offset, offset + parsedLimit - 1);
        if (result.error?.code === 'PGRST103') {
          const metadata = await buildAdminQuery(true);
          if (metadata.error) throw metadata.error;
          return { data: [], count: metadata.count };
        }
        if (result.error) throw result.error;
        return result;
      } catch (error) {
        logger.warn('Database job listings unavailable', { error: error.message });
        return { data: [], count: 0 };
      }
    };

    const searchQuery = [safeFilter(search), categoryFilter, typeFilter, companyFilter, locationFilter]
      .filter(Boolean).join(' ') || 'fresher software developer India';
    const [admin, externalPages] = await Promise.all([
      queryAdminJobs(),
      source === 'admin' ? [] : Promise.all([fetchExternalJobs(searchQuery, 1), fetchExternalJobs(searchQuery, 2)]),
    ]);
    const seen = new Set();
    const includes = (value, filter) => String(value || '').toLowerCase().includes(filter.toLowerCase());
    const external = externalPages.flat().filter(job => {
      if (!includeInactive && job.is_active === false) return false;
      const key = `${job.title?.toLowerCase()}:${job.company?.toLowerCase()}`;
      if (seen.has(key)) return false;
      const jobCategory = String(job.category || '').trim().toLowerCase();
      const jobType = normalizeEmploymentType(job.type);
      if (categoryFilter && jobCategory !== categoryFilter) return false;
      if (typeFilter === 'remote' && !job.is_remote && !includes(job.location, 'remote') && jobType !== 'remote') return false;
      if (typeFilter && typeFilter !== 'remote' && jobType !== typeFilter) return false;
      if (companyFilter && !includes(job.company, companyFilter)) return false;
      if (locationFilter && !includes(job.location, locationFilter)) return false;
      if (!searchTerms.every(term => includes([job.title, job.company, job.description, job.location].filter(Boolean).join(' '), term))) return false;
      seen.add(key);
      return true;
    });
    const adminJobs = (admin.data || [])
      .filter(job => includeInactive || job.is_active !== false)
      .slice(0, parsedLimit)
      .map(job => ({ ...job, source: 'admin' }));
    const adminCount = typeof admin.count === 'number' ? admin.count : adminJobs.length;
    const externalOffset = Math.max(0, offset - adminCount);
    const externalLimit = Math.max(0, parsedLimit - adminJobs.length);
    const combinedJobs = [...adminJobs, ...external.slice(externalOffset, externalOffset + externalLimit)];
    const total = adminCount + external.length;
    const externalCacheQuery = searchQuery.toLowerCase().includes('india') ? searchQuery : `${searchQuery} India`;

    res.json({
      jobs: combinedJobs,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit) || 1,
      hasExternalApi: !!RAPIDAPI_KEY,
      cached: !!getCachedJobs(`jobs_${externalCacheQuery}_1`),
      rateLimit: {
        remaining: rateLimit.remaining,
        limit: MAX_REQUESTS_PER_WINDOW
      }
    });
  } catch (error) {
    logger.error('Jobs fetch error', { error: error.message });
    res.status(500).json({ error: 'Failed to fetch job listings' });
  }
});

// ─── POST /api/jobs/career-ops/evaluate — JD-fit score + action plan ─────
router.post('/career-ops/evaluate', authenticateToken, async (req, res) => {
  try {
    const {
      jobDescription = '',
      candidateProfile = {},
      company = '',
      role = '',
    } = req.body || {};

    const normalizedJobDescription = String(jobDescription || '').trim();
    if (normalizedJobDescription.length < 40) {
      return res.status(400).json({
        error: 'jobDescription must be at least 40 characters.',
      });
    }

    const fit = evaluateCareerOpsFit({
      jobDescription: normalizedJobDescription,
      candidateProfile,
    });

    const historyRecord = buildCareerOpsHistoryRecord(req.user.id, {
      ...req.body,
      ...fit,
      candidateProfile,
    });

    let historyItem = null;
    try {
      const { data: insertedRow, error: insertError } = await supabaseAdmin
        .from('career_ops_evaluations')
        .insert(historyRecord)
        .select('*')
        .single();

      if (insertError) {
        if (!isMissingCareerOpsSchema(insertError)) throw insertError;
      } else if (insertedRow) {
        historyItem = mapCareerOpsHistoryRow(insertedRow);
      }
    } catch (persistError) {
      if (!isMissingCareerOpsSchema(persistError)) {
        logger.warn('Career Ops persistence skipped', { error: persistError.message || String(persistError) });
      }
    }

    return res.json({
      ...fit,
      company: String(company || '').trim() || null,
      role: String(role || '').trim() || null,
      generatedAt: new Date().toISOString(),
      historyItem,
    });
  } catch (error) {
    logger.error('Career Ops evaluate error', { error: error.message });
    return res.status(500).json({ error: 'Failed to evaluate job fit.' });
  }
});

// ─── GET /api/jobs/career-ops/history — saved evaluations ───────────
router.get('/career-ops/history', authenticateToken, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 10);
    const offset = (page - 1) * limit;

    const { data, error, count } = await supabaseAdmin
      .from('career_ops_evaluations')
      .select('*', { count: 'exact' })
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      if (isMissingCareerOpsSchema(error)) {
        return res.json({ data: [], pagination: { page, limit, total: 0, pages: 0 } });
      }
      throw error;
    }

    return res.json({
      data: (data || []).map(mapCareerOpsHistoryRow),
      pagination: {
        page,
        limit,
        total: count || 0,
        pages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (error) {
    logger.error('Career Ops history error', { error: error.message });
    return res.status(500).json({ error: 'Failed to fetch Career Ops history' });
  }
});

// ─── GET /api/jobs/:id — Single job detail ───────────────────────
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Prevent parseInt(NaN) errors for external job string IDs
    if (!/^\d+$/.test(String(id))) {
      return res.status(404).json({ error: 'Job listing not found or is external' });
    }

    const isAdmin = req.user?.role === 'admin';
    let query = supabaseAdmin
      .from('job_listings')
      .select('*')
      .eq('id', parseInt(id, 10));
    if (!isAdmin) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query.single();

    if (error || !data || (!isAdmin && data.is_active === false)) {
      return res.status(404).json({ error: 'Job listing not found' });
    }
    if (data.is_active === false) {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.json(data);
  } catch (_error) {
    res.status(404).json({ error: 'Job listing not found' });
  }
});

// ─── POST /api/jobs — Admin create job ───────────────────────────
router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const {
      title, company, category, type,
      location, salary_range, description,
      requirements, apply_link, deadline, tags,
    } = req.body;

    if (!title || !company || !description) {
      return res.status(400).json({ error: 'Title, company, and description are required' });
    }

    const { data, error } = await supabaseAdmin
      .from('job_listings')
      .insert({
        title,
        company,
        category: category || 'fresher',
        type: req.body.job_type || type || 'full-time',
        location,
        salary_range,
        description,
        requirements: requirements || [],
        apply_link,
        deadline,
        tags: tags || [],
        is_active: req.body.is_active !== false,
        posted_by: req.user.id,
        source: 'admin',
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error) {
    logger.error('Create job error', { error: error.message });
    res.status(500).json({ error: 'Failed to create job listing' });
  }
});

// ─── PUT /api/jobs/:id — Admin update job ────────────────────────
const ALLOWED_ADMIN_JOB_UPDATE_FIELDS = [
  'title', 'company', 'category', 'type', 'location',
  'salary_range', 'description', 'requirements',
  'apply_link', 'deadline', 'tags', 'is_active',
];

router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ error: 'Invalid job listing ID' });
    }
    const jobId = parseInt(id, 10);

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updates = {};
    for (const field of ALLOWED_ADMIN_JOB_UPDATE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        updates[field] = body[field];
      }
    }
    if (Object.prototype.hasOwnProperty.call(body, 'job_type') && !Object.prototype.hasOwnProperty.call(updates, 'type')) {
      updates.type = body.job_type;
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid updatable fields provided' });
    }
    updates.updated_at = new Date().toISOString();

    const { data, error } = await supabaseAdmin
      .from('job_listings')
      .update(updates)
      .eq('id', jobId)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({ error: 'Job listing not found' });
    }
    res.json(data);
  } catch (error) {
    logger.error('Update job error', { error: error.message });
    res.status(500).json({ error: 'Failed to update job listing' });
  }
});

// ─── DELETE /api/jobs/:id — Admin delete job ─────────────────────
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ error: 'Invalid job listing ID' });
    }
    const jobId = parseInt(id, 10);

    const { data, error } = await supabaseAdmin
      .from('job_listings')
      .delete()
      .eq('id', jobId)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({ error: 'Job listing not found' });
    }
    res.json({ message: 'Job listing deleted successfully' });
  } catch (error) {
    logger.error('Delete job error', { error: error.message });
    res.status(500).json({ error: 'Failed to delete job listing' });
  }
});

// ─── PATCH /api/jobs/:id/toggle — Toggle active/inactive ────────
router.patch('/:id/toggle', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ error: 'Invalid job listing ID' });
    }
    const jobId = parseInt(id, 10);

    // Get current status
    const { data: current, error: fetchErr } = await supabaseAdmin
      .from('job_listings')
      .select('is_active')
      .eq('id', jobId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!current) {
      return res.status(404).json({ error: 'Job listing not found' });
    }

    const { data, error } = await supabaseAdmin
      .from('job_listings')
      .update({ is_active: !current.is_active, updated_at: new Date().toISOString() })
      .eq('id', jobId)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({ error: 'Job listing not found' });
    }
    res.json(data);
  } catch (error) {
    logger.error('Toggle job error', { error: error.message });
    res.status(500).json({ error: 'Failed to toggle job status' });
  }
});

export default router;
