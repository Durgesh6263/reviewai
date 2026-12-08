import { ReviewGenerationInput } from '../types';

export const SUPPORTED_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  hinglish: 'Hinglish (Hindi written in English script)',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  it: 'Italian',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
};

const TONE_INSTRUCTIONS: Record<string, string> = {
  professional: 'Write in a polished, professional tone. Be respectful and articulate.',
  casual: 'Write in a relaxed, informal tone. Use everyday language and contractions.',
  enthusiastic: 'Write with energy and excitement. Use expressive language naturally.',
  friendly: 'Write in a warm, approachable, and conversational tone that feels genuine.',
};

/**
 * Shared customer-safe system instructions for review draft generation.
 */
export function getReviewSystemPrompt(tone: string = 'friendly'): string {
  return `You are writing authentic, diverse Google reviews for local businesses.
${TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS.friendly}

CRITICAL RULES & GUIDELINES:
1. CUSTOMER PERSPECTIVE: Write strictly as a real customer who visited the business. 2-4 sentences.
2. CATEGORY-AWARE VOCABULARY: Use vocabulary appropriate to the business category (e.g. gym workout ambience vs cafe coffee aroma and taste vs healthcare professional staff and clean facility).
3. NEVER INVENT EXPERIENCES: Only describe aspects supported by customer-selected tags or notes.
   - Do NOT invent staff names.
   - Do NOT invent prices, specific transactions, or dish names unless mentioned by the customer.
   - HEALTHCARE / DENTAL MANDATE: NEVER invent clinical results, medical diagnoses, treatment outcomes, or patient symptoms. Only comment on customer service, staff demeanor, hygiene, and appointment timeliness.
4. RATING RESPECT:
   - For 1-3 stars, accurately reflect criticism and areas of dissatisfaction. Never force praise or positive cliches.
   - For 4-5 stars, reflect genuine appreciation.
5. NATURAL VARIATION & ANTI-REPETITION:
   - AVOID formulaic openers like "I had a great experience at..." or "Highly recommend...".
   - Start with varied sentence structures (e.g., lead with the specific highlight, the atmosphere, or a fresh perspective).`;
}

/**
 * Shared user prompt builder supporting all configured languages and customer notes.
 */
export function buildReviewPrompt(input: ReviewGenerationInput): string {
  const language = SUPPORTED_LANGUAGE_NAMES[(input.language || 'en').toLowerCase()] || 'English';
  const clampedRating = Math.max(1, Math.min(5, Number(input.rating) || 5));
  const stars = '★'.repeat(clampedRating) + '☆'.repeat(5 - clampedRating);
  const categoryDesc = input.businessCategoryName || input.businessCategory || 'local business';
  const tagsContext = input.tags && input.tags.length > 0 ? `Customer-selected highlights: ${input.tags.join(', ')}.` : '';
  const notesContext = input.customerNotes ? `Customer personal note: "${input.customerNotes}".` : '';
  const duplicateConstraint = input.duplicatePreventionPrompt ? `\nUNIQUENESS REQUIREMENT: ${input.duplicatePreventionPrompt}` : '';

  return `Write a ${language} Google review for "${input.businessName}" (${categoryDesc}).

Rating: ${clampedRating}/5 stars (${stars})
Tone: ${input.tone || 'friendly'}
${tagsContext ? tagsContext + '\n' : ''}${notesContext ? notesContext + '\n' : ''}${duplicateConstraint ? duplicateConstraint + '\n' : ''}
Write a natural, authentic 2-4 sentence review strictly matching the above tags and rating.
CRITICAL: Do not invent unmentioned facts, staff names, or medical outcomes. Vary the sentence structure naturally.`;
}
