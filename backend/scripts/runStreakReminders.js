#!/usr/bin/env node
import '../config/env.js';
import nodemailer from 'nodemailer';
import { supabaseAdmin } from '../db/supabaseClient.js';
import { runStreakReminderJob } from '../jobs/streakReminder.js';

function createTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

async function main() {
  const transporter = createTransporter();
  const result = await runStreakReminderJob({
    supabase: supabaseAdmin,
    transporter,
    now: new Date(),
  });
  console.log('[streak-reminders] Job completed:', JSON.stringify(result));
  if (result?.errors > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[streak-reminders] Fatal error:', err.message);
  process.exit(1);
});
