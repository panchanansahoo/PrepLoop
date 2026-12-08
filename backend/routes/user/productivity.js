import express from 'express';
import { authenticateToken } from '../../middleware/auth.ts';
import { ProductivityService } from '../../services/productivityService.ts';

const router = express.Router();
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoOrDateString(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (DATE_REGEX.test(value.trim())) {
    const parsed = new Date(`${value.trim()}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value.trim());
  }
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime());
}

router.get("/todos", authenticateToken, async (req, res) => {
  try {
    const todos = await ProductivityService.getTodos(req.user.id);
    res.json({ todos });
  } catch (error) {
    console.error("Error fetching todos:", error);
    res.status(500).json({ error: "Failed to fetch todos" });
  }
});

router.post("/todos", authenticateToken, async (req, res) => {
  try {
    const { text, priority, category, dueDate, subtasks } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: "Todo text is required" });
    }

    if (text.trim().length > 500) {
      return res.status(400).json({ error: "Todo text must not exceed 500 characters" });
    }

    if (priority !== undefined && (typeof priority !== 'string' || !VALID_PRIORITIES.has(priority.toLowerCase()))) {
      return res.status(400).json({ error: "Priority must be low, medium, or high" });
    }

    if (category !== undefined && (typeof category !== 'string' || category.trim().length > 50)) {
      return res.status(400).json({ error: "Category must be a string up to 50 characters" });
    }

    if (dueDate !== undefined && dueDate !== null && !isValidIsoOrDateString(dueDate)) {
      return res.status(400).json({ error: "Invalid dueDate format" });
    }

    if (subtasks !== undefined && (!Array.isArray(subtasks) || subtasks.length > 50)) {
      return res.status(400).json({ error: "subtasks must be an array of at most 50 items" });
    }

    const todo = await ProductivityService.createTodo(req.user.id, {
      text: text.trim().slice(0, 500),
      priority: priority ? priority.toLowerCase() : undefined,
      category: category?.trim(),
      dueDate,
      subtasks,
    });
    res.json({ todo });
  } catch (error) {
    console.error("Error creating todo:", error);
    res.status(500).json({ error: "Failed to create todo" });
  }
});

router.put("/todos/:id", authenticateToken, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.text !== undefined) {
      if (typeof body.text !== 'string' || !body.text.trim()) {
        return res.status(400).json({ error: "Todo text cannot be empty" });
      }
      if (body.text.trim().length > 500) {
        return res.status(400).json({ error: "Todo text must not exceed 500 characters" });
      }
    }

    if (body.priority !== undefined && (typeof body.priority !== 'string' || !VALID_PRIORITIES.has(body.priority.toLowerCase()))) {
      return res.status(400).json({ error: "Priority must be low, medium, or high" });
    }

    if (body.category !== undefined && (typeof body.category !== 'string' || !body.category.trim() || body.category.trim().length > 50)) {
      return res.status(400).json({ error: "Category must be a non-empty string up to 50 characters" });
    }

    if (body.completed !== undefined && typeof body.completed !== 'boolean') {
      return res.status(400).json({ error: "completed must be a boolean" });
    }

    if (body.dueDate !== undefined && body.dueDate !== null && !isValidIsoOrDateString(body.dueDate)) {
      return res.status(400).json({ error: "Invalid dueDate format" });
    }

    if (body.subtasks !== undefined && (!Array.isArray(body.subtasks) || body.subtasks.length > 50)) {
      return res.status(400).json({ error: "subtasks must be an array of at most 50 items" });
    }

    const todo = await ProductivityService.updateTodo(req.user.id, req.params.id, {
      ...body,
      priority: body.priority ? body.priority.toLowerCase() : undefined,
      category: body.category?.trim(),
    });
    res.json({ todo });
  } catch (error) {
    console.error("Error updating todo:", error);
    res.status(error.status || 500).json({ error: error.message || "Failed to update todo" });
  }
});

router.delete("/todos/:id", authenticateToken, async (req, res) => {
  try {
    const deleted = await ProductivityService.deleteTodo(req.user.id, req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Todo not found" });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("Error deleting todo:", error);
    res.status(500).json({ error: "Failed to delete todo" });
  }
});

router.delete("/todos", authenticateToken, async (req, res) => {
  try {
    await ProductivityService.clearCompletedTodos(req.user.id);
    res.json({ success: true });
  } catch (error) {
    console.error("Error clearing completed todos:", error);
    res.status(500).json({ error: "Failed to clear completed todos" });
  }
});

router.get("/calendar-events", authenticateToken, async (req, res) => {
  try {
    const events = await ProductivityService.getCalendarEvents(req.user.id);
    res.json({ events });
  } catch (error) {
    console.error("Error fetching calendar events:", error);
    res.status(500).json({ error: "Failed to fetch calendar events" });
  }
});

router.post("/calendar-events", authenticateToken, async (req, res) => {
  try {
    const { title, date, time, tag } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ error: "Event title is required (max 200 characters)" });
    }
    if (!date || typeof date !== 'string' || !DATE_REGEX.test(date.trim()) || !isValidIsoOrDateString(date)) {
      return res.status(400).json({ error: "Event date is required in YYYY-MM-DD format" });
    }
    if (time !== undefined && time !== null && (typeof time !== 'string' || time.trim().length > 20)) {
      return res.status(400).json({ error: "Invalid event time" });
    }
    if (tag !== undefined && tag !== null && (typeof tag !== 'string' || tag.trim().length > 50)) {
      return res.status(400).json({ error: "Invalid event tag" });
    }

    const event = await ProductivityService.createCalendarEvent(req.user.id, {
      title: title.trim(),
      date: date.trim(),
      time: typeof time === 'string' ? time.trim() : undefined,
      tag: typeof tag === 'string' && tag.trim() ? tag.trim() : undefined,
    });
    res.json({ event });
  } catch (error) {
    console.error("Error creating calendar event:", error);
    res.status(500).json({ error: "Failed to create calendar event" });
  }
});

router.put("/calendar-events/:id", authenticateToken, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 200)) {
      return res.status(400).json({ error: "Event title must be a non-empty string up to 200 characters" });
    }
    if (body.date !== undefined && (typeof body.date !== 'string' || !DATE_REGEX.test(body.date.trim()) || !isValidIsoOrDateString(body.date))) {
      return res.status(400).json({ error: "Event date must be in YYYY-MM-DD format" });
    }
    if (body.time !== undefined && body.time !== null && (typeof body.time !== 'string' || body.time.trim().length > 20)) {
      return res.status(400).json({ error: "Invalid event time" });
    }
    if (body.tag !== undefined && body.tag !== null && (typeof body.tag !== 'string' || body.tag.trim().length > 50)) {
      return res.status(400).json({ error: "Invalid event tag" });
    }

    const event = await ProductivityService.updateCalendarEvent(req.user.id, req.params.id, body);
    res.json({ event });
  } catch (error) {
    console.error("Error updating calendar event:", error);
    res.status(error.status || 500).json({ error: error.message || "Failed to update calendar event" });
  }
});

router.delete("/calendar-events/:id", authenticateToken, async (req, res) => {
  try {
    const deleted = await ProductivityService.deleteCalendarEvent(req.user.id, req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Calendar event not found" });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("Error deleting calendar event:", error);
    res.status(500).json({ error: "Failed to delete calendar event" });
  }
});

export default router;
