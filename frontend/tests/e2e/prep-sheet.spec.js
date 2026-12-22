import { test, expect } from '@playwright/test';

for (const width of [390, 1280]) {
  test('Practice and reopen a sheet at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    let analyses = 0;
    const sheet = {
      analysisId: '1',
      createdAt: '2026-01-01T00:00:00Z',
      jobTitle: 'Data analyst',
      saved: true,
      matchScore: 0,
      matchedSkills: [],
      missingSkills: ['SQL'],
      talkingPoints: ['Discuss a project'],
      practiceQuestions: [
        {
          question: 'How would you group data?',
          hint: 'Use aggregation.',
          sample_answer: 'Use GROUP BY.',
        },
      ],
    };
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/gap-analysis')) {
        analyses++;
        return route.fulfill({ json: sheet });
      }
      if (path.endsWith('/prep-sheets'))
        return route.fulfill({
          json: {
            items: [
              {
                analysis_id: '1',
                created_at: sheet.createdAt,
                score: 0,
                job_title: sheet.jobTitle,
              },
            ],
            hasMore: false,
          },
        });
      if (path.endsWith('/prep-sheets/1')) return route.fulfill({ json: sheet });
      if (path.endsWith('/prep-sheets/pdf'))
        return route.fulfill({ body: '%PDF-1.7', contentType: 'application/pdf' });
      return route.fulfill({ json: {} });
    });
    await page.goto('/copilot');
    await page.getByRole('button', { name: 'Analyze My Resume Fit' }).click();
    const modal = page.getByRole('dialog', { name: 'Resume and job description' });
    await modal
      .getByLabel('Job Description')
      .fill('Prepare weekly reports using SQL for the business.');
    await modal.getByLabel('Your Resume Text').fill('I use Python to prepare reports for my team.');
    await modal.getByRole('button', { name: 'Analyze My Resume Fit' }).click();
    await expect(modal.getByText('0%', { exact: true })).toBeVisible();
    await modal.getByText('Hint', { exact: true }).click();
    await expect(modal.getByText('Use aggregation.')).toBeVisible();
    await modal.getByRole('button', { name: 'Saved sheets' }).click();
    await modal.getByText('Data analyst').click();
    await modal.getByText('Sample answer').click();
    await expect(modal.getByText('Use GROUP BY.')).toBeVisible();
    const file = page.waitForEvent('download');
    await modal.getByText('Download PDF').click();
    expect((await file).suggestedFilename()).toMatch(/\.pdf$/);
    expect(analyses).toBe(1);
  });
}
