import { useContext } from 'react';
import { Internals } from 'remotion';

/**
 * Reads the current Remotion frame relative to any enclosing `<Sequence>`,
 * falling back to `fallbackFrame` (default `1`) when rendered outside a
 * Remotion timeline context (e.g. unit tests or standalone React renders).
 */
export function useOptionalRemotionFrame(fallbackFrame = 1): number {
  const canUseRemotion = useContext(Internals.CanUseRemotionHooks);
  const seqCtx = useContext(Internals.SequenceContext);
  let timelinePos: number;
  try {
    timelinePos = Internals.Timeline.useTimelinePosition();
  } catch {
    return fallbackFrame;
  }
  if (!canUseRemotion) {
    return fallbackFrame;
  }
  return timelinePos - (seqCtx ? seqCtx.cumulatedFrom + seqCtx.relativeFrom : 0);
}
