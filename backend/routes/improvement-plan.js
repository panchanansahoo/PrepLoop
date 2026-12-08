import express from 'express';
import { authenticateToken } from '../middleware/auth.ts';
import { supabaseAdmin } from '../db/index.js';
import { ImprovementPlanService } from '../services/improvementPlanService.js';
import { createLogger } from '../utils/structuredLogger.js';
import { validateRequestBody } from '../middleware/validation.js';

const router = express.Router();
const logger = createLogger('ImprovementPlan-Routes');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/improvement-plan/generate
 * Generate personalized improvement plan based on interview history
 */
router.post('/generate', authenticateToken, validateRequestBody({
  type: 'object',
  properties: {
    sessionIds: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
      maxItems: 20
    },
    focusAreas: {
      type: 'array',
      items: { 
        type: 'string',
        enum: [
          'communication', 'problem_solving', 'technical_depth', 'complexity_analysis',
          'edge_case_handling', 'system_design', 'behavioral_storytelling',
          'code_quality', 'debugging', 'confidence'
        ]
      }
    },
    timeframe: { type: 'number', minimum: 1, maximum: 30 }
  }
}), async (req, res) => {
  try {
    const userId = req.user.id;
    const { sessionIds, focusAreas, timeframe = 7 } = req.body;

    logger.info('Generating improvement plan', { userId, sessionIds, focusAreas, timeframe });

    const plan = await ImprovementPlanService.generatePlan(userId, {
      sessionIds,
      focusAreas,
      timeframe
    });

    return res.status(200).json({
      success: true,
      data: plan
    });
  } catch (error) {
    logger.error('Improvement plan generation failed', { userId: req.user.id, error: error.message, stack: error.stack });
    return res.status(500).json({
      success: false,
      message: 'Failed to generate improvement plan',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * GET /api/improvement-plan/latest
 * Get user's latest improvement plan
 */
router.get('/latest', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    const plan = await ImprovementPlanService.getLatestPlan(userId);

    return res.status(200).json({
      success: true,
      data: plan
    });
  } catch (error) {
    logger.error('Fetch latest plan failed', { userId: req.user.id, error: error.message, stack: error.stack });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch improvement plan'
    });
  }
});

/**
 * GET /api/improvement-plan/history
 * Get user's improvement plan history
 */
router.get('/history', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const { data: plans, error } = await supabaseAdmin
      .from('improvement_plans')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;

    return res.status(200).json({
      success: true,
      data: plans || []
    });
  } catch (error) {
    logger.error('Fetch plan history failed', { userId: req.user.id, error: error.message, stack: error.stack });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch plan history'
    });
  }
});

/**
 * GET /api/improvement-plan/:planId
 * Get specific improvement plan by ID
 */
router.get('/:planId', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { planId } = req.params;
    if (!UUID_REGEX.test(String(planId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid planId' });
    }

    const plan = await ImprovementPlanService.getPlanById(planId, userId);

    return res.status(200).json({
      success: true,
      data: plan
    });
  } catch (error) {
    logger.error('Fetch plan by ID failed', { userId: req.user.id, planId: req.params.planId, error: error.message, stack: error.stack });
    
    if (error.message.includes('Plan not found')) {
      return res.status(404).json({
        success: false,
        message: 'Plan not found'
      });
    }
    
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch improvement plan'
    });
  }
});

/**
 * POST /api/improvement-plan/:planId/progress
 * Update progress on an improvement plan
 */
router.post('/:planId/progress', authenticateToken, validateRequestBody({
  type: 'object',
  required: [],
  properties: {
    completedTasks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['day', 'taskIndex'],
        properties: {
          day: { type: 'number' },
          taskIndex: { type: 'number' },
          completedAt: { type: 'string', format: 'date-time' }
        }
      }
    },
    notes: { type: 'string', maxLength: 1000 }
  }
}), async (req, res) => {
  try {
    const userId = req.user.id;
    const { planId } = req.params;
    if (!UUID_REGEX.test(String(planId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid planId' });
    }
    const { completedTasks, notes } = req.body || {};

    const updatedPlan = await ImprovementPlanService.updatePlanProgress(
      planId, 
      userId, 
      { completedTasks, notes }
    );

    return res.status(200).json({
      success: true,
      data: updatedPlan
    });
  } catch (error) {
    logger.error('Update plan progress failed', { userId: req.user.id, planId: req.params.planId, error: error.message, stack: error.stack });
    
    if (error.message === 'Plan not found or unauthorized') {
      return res.status(404).json({
        success: false,
        message: 'Plan not found'
      });
    }
    
    return res.status(500).json({
      success: false,
      message: 'Failed to update progress'
    });
  }
});

/**
 * POST /api/improvement-plan/:planId/complete
 * Mark an improvement plan as completed
 */
router.post('/:planId/complete', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { planId } = req.params;
    if (!UUID_REGEX.test(String(planId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid planId' });
    }

    const completedPlan = await ImprovementPlanService.markPlanCompleted(planId, userId);

    return res.status(200).json({
      success: true,
      data: completedPlan
    });
  } catch (error) {
    logger.error('Mark plan as completed failed', { userId: req.user.id, planId: req.params.planId, error: error.message, stack: error.stack });
    
    if (error.message.includes('Plan not found')) {
      return res.status(404).json({
        success: false,
        message: 'Plan not found'
      });
    }
    
    return res.status(500).json({
      success: false,
      message: 'Failed to mark plan as completed'
    });
  }
});

/**
 * GET /api/improvement-plan/:planId/stats
 * Get statistics for a specific improvement plan
 */
router.get('/:planId/stats', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { planId } = req.params;
    if (!UUID_REGEX.test(String(planId || ''))) {
      return res.status(400).json({ success: false, message: 'Invalid planId' });
    }

    const { data: plan, error } = await supabaseAdmin
      .from('improvement_plans')
      .select('progress, plan_data')
      .eq('id', planId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !plan) {
      return res.status(404).json({
        success: false,
        message: 'Plan not found'
      });
    }

    // Calculate statistics
    const progress = plan.progress || {};
    const dailyPlan = Array.isArray(plan.plan_data?.dailyPlan) ? plan.plan_data.dailyPlan : [];
    
    const totalTasks = dailyPlan.reduce((count, day) => count + (Array.isArray(day?.tasks) ? day.tasks.length : 0), 0);
    const completedTaskCount = progress.completedTasks ? progress.completedTasks.length : 0;
    const completionPercentage = totalTasks > 0 
      ? Math.round((completedTaskCount / totalTasks) * 100) 
      : 0;
    
    const stats = {
      totalTasks,
      completedTasks: completedTaskCount,
      completionPercentage,
      daysActive: [...new Set(progress.completedTasks?.map(t => t.day) || [])].length,
      lastUpdated: progress.lastUpdated,
      notes: progress.notes ? progress.notes.length > 0 : false
    };

    return res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    logger.error('Fetch plan stats failed', { userId: req.user.id, planId: req.params.planId, error: error.message, stack: error.stack });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch plan statistics'
    });
  }
});

export default router;