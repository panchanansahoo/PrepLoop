/**
 * Re-exported from @preploop/contracts so backend & frontend share a single
 * technical pronunciation / STT correction dictionary with zero drift.
 */
export {
  STOPWORDS,
  GENERIC_FOLLOW_UP_VARIANTS,
  correctSttTechnicalTerms,
  stripFillersForLlm,
  extractContentWords,
  verifyEvidenceQuote,
  getGenericFollowUp,
  stripAttributionPhrase,
  respellForTts,
} from '@preploop/contracts/technical-pronunciation';
