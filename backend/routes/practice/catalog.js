import { optionalAuth } from '../../middleware/auth.ts';
import {
  all425Problems,
  getAllPatterns,
  getAllCompanies,
  getStatistics,
} from '../../data/allProblems.js';
import { SQL_PROBLEMS, getSQLProblemById } from '@preploop/contracts/sql-problems';
import { getSchemaById } from '../../data/sqlSchemas.js';

export function registerPracticeCatalogRoutes(router) {
  router.get('/sql/problems', optionalAuth, (_req, res) => {
    const problems = SQL_PROBLEMS.map(({ id, title, difficulty, companies, category }) => ({
      id,
      title,
      difficulty,
      companies,
      category,
    }));
    res.json({ problems });
  });

  router.get('/sql/problems/:id', optionalAuth, (req, res) => {
    const problem = getSQLProblemById(req.params.id);
    if (!problem) return res.status(404).json({ error: 'SQL problem not found' });
    const { id, title, description, difficulty, category, topics, hints, examples, schemaId } = problem;
    const tables = getSchemaById(schemaId)?.tables || [];
    const schema = tables.map((table) => ({
      tableName: table.name,
      columns: table.columns.map(({ name, type, primaryKey }) => ({
        name,
        type,
        isPrimaryKey: primaryKey,
      })),
    }));
    return res.json({
      problem: {
        id,
        title,
        description,
        difficulty,
        category,
        topics: topics || [],
        hints: hints || [],
        examples: examples || [],
        schemaId,
        schema,
      },
    });
  });

  // Get all 425 problems with optional filters
  router.get('/all-problems', optionalAuth, (req, res) => {
    try {
      const { pattern, difficulty, company, search } = req.query;

      let filteredProblems = [...all425Problems];

      if (pattern && pattern !== 'all') {
        filteredProblems = filteredProblems.filter((p) => p.pattern === pattern);
      }

      if (difficulty && difficulty !== 'all') {
        filteredProblems = filteredProblems.filter((p) => p.difficulty === difficulty);
      }

      if (company && company !== 'all') {
        filteredProblems = filteredProblems.filter((p) => p.companies?.includes(company));
      }

      if (typeof search === 'string' && search.trim()) {
        const searchLower = search.trim().toLowerCase();
        filteredProblems = filteredProblems.filter((p) =>
          p.title.toLowerCase().includes(searchLower)
        );
      }

      res.json({
        problems: filteredProblems,
        total: all425Problems.length,
        filtered: filteredProblems.length,
      });
    } catch (error) {
      console.error('Error fetching all problems:', error);
      res.status(500).json({ error: 'Failed to fetch problems' });
    }
  });

  router.get('/statistics', optionalAuth, (_req, res) => {
    try {
      const stats = getStatistics();
      res.json(stats);
    } catch (error) {
      console.error('Error fetching statistics:', error);
      res.status(500).json({ error: 'Failed to fetch statistics' });
    }
  });

  router.get('/patterns-list', optionalAuth, (_req, res) => {
    try {
      const patterns = getAllPatterns();
      res.json({ patterns });
    } catch (error) {
      console.error('Error fetching patterns:', error);
      res.status(500).json({ error: 'Failed to fetch patterns' });
    }
  });

  router.get('/companies-list', optionalAuth, (_req, res) => {
    try {
      const companies = getAllCompanies();
      res.json({ companies });
    } catch (error) {
      console.error('Error fetching companies:', error);
      res.status(500).json({ error: 'Failed to fetch companies' });
    }
  });
}
