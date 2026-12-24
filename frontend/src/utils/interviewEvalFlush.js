/**
 * interviewEvalFlush.js
 *
 * Flushes pending asynchronous turn evaluations within a bounded timeout so
 * final interview reports always open cleanly, marking timed-out turns as
 * `not_scored` (or `skipped`) instead of stalling or inventing fake scores.
 */
export async function flushPendingEvaluations({
  items = [],
  timeoutMs = 5000,
  getConversation,
  cancelledTurnIds = new Set(),
  upsertFeedback,
  onTimeout = () => {},
} = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { flushedCount: 0, timedOut: false, markedCount: 0 };
  }

  const itemsToFlush = [...items];
  const promises = itemsToFlush.map((item) => item?.promise || item);
  let timeoutHandle = null;
  const timeoutPromise = new Promise((resolve) => {
    timeoutHandle = setTimeout(() => resolve("timeout"), Math.max(0, Number(timeoutMs) || 0));
  });

  const raceResult = await Promise.race([
    Promise.allSettled(promises).then(() => "settled"),
    timeoutPromise,
  ]);
  if (timeoutHandle) clearTimeout(timeoutHandle);

  const timedOut = raceResult === "timeout";
  if (timedOut) {
    onTimeout(itemsToFlush);
    for (const item of itemsToFlush) {
      try {
        item?.controller?.abort?.();
      } catch {
        /* no-op */
      }
    }
  }

  const latestConv = typeof getConversation === "function" ? getConversation() || [] : [];
  const scoredTurns = new Set(
    latestConv
      .filter(
        (m) =>
          m.role === "feedback" &&
          (m.isSkipped || m.isUnscored || (typeof m.score === "number" && Number.isFinite(m.score))),
      )
      .map((m) => m.turnId),
  );
  const skippedTurns = new Set(
    latestConv
      .filter((m) => m.role === "candidate" && m.isSkipped)
      .map((m) => m.turnId),
  );

  let markedCount = 0;
  for (const item of itemsToFlush) {
    if (item?.id && !scoredTurns.has(item.id) && !cancelledTurnIds.has(item.id)) {
      const isSkipped = skippedTurns.has(item.id);
      upsertFeedback?.({
        role: "feedback",
        turnId: item.id,
        score: null,
        isSkipped,
        isUnscored: !isSkipped,
        status: isSkipped ? "skipped" : "not_scored",
        content: isSkipped
          ? "Question skipped — excluded from confirmed score."
          : "Turn evaluation timed out (not scored).",
        strengths: [],
        improvements: [],
        timestamp: Date.now(),
      });
      markedCount += 1;
    }
  }

  return { flushedCount: itemsToFlush.length, timedOut, markedCount };
}
