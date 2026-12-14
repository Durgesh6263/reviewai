/**
 * Client-side Localized Review Fallback Builder
 * Supports all 9 selectable frontend QR languages without ever silently
 * substituting English when a non-English language is selected.
 */

export interface ClientFallbackInput {
  businessName: string;
  rating: number;
  language: string;
  tags?: string[];
  customerNotes?: string;
}

type RatingBand = 'high' | 'mid' | 'low';

interface ClientLangCopy {
  high: (name: string, notesPrefix: string, tags: string) => string;
  mid: (name: string, notesPrefix: string, tags: string) => string;
  low: (name: string, notesPrefix: string, tags: string) => string;
  tagLabel: string;
}

const CLIENT_TEMPLATES: Record<string, ClientLangCopy> = {
  en: {
    tagLabel: 'Highlights noted',
    high: (name, notes, tags) =>
      `${notes}I had a positive experience at ${name}. The staff was attentive and courteous.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}My experience at ${name} was mixed overall. Some aspects were fine, though there are areas that could be improved.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Unfortunately, my experience at ${name} did not meet expectations and could be improved.${tags}`,
  },
  hi: {
    tagLabel: 'मुख्य बिंदु',
    high: (name, notes, tags) =>
      `${notes}${name} में मेरा अनुभव बहुत अच्छा रहा। स्टाफ विनम्र था और सेवा संतोषजनक रही।${tags}`,
    mid: (name, notes, tags) =>
      `${notes}${name} में मेरा अनुभव सामान्य रहा। कुछ पहलू ठीक थे, लेकिन सुधार की गुंजाइश है।${tags}`,
    low: (name, notes, tags) =>
      `${notes}दुर्भाग्यवश ${name} में मेरा अनुभव उम्मीद के अनुसार नहीं रहा। सेवा में सुधार की आवश्यकता है।${tags}`,
  },
  hinglish: {
    tagLabel: 'Highlights',
    high: (name, notes, tags) =>
      `${notes}${name} me mera experience kaafi accha raha. Staff supportive tha aur service smooth thi.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}${name} me mera experience average raha. Kuch cheezein theek thi, par improvement ki zaroorat hai.${tags}`,
    low: (name, notes, tags) =>
      `${notes}${name} me mera experience expectations ke mutabik nahi raha. Service aur response improve hona chahiye.${tags}`,
  },
  es: {
    tagLabel: 'Aspectos destacados',
    high: (name, notes, tags) =>
      `${notes}Tuve una muy buena experiencia en ${name}. El personal fue amable y atento.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}Mi visita a ${name} fue aceptable en general, aunque hay aspectos que podrían mejorar.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Lamentablemente, mi experiencia en ${name} no cumplió con mis expectativas y debe mejorar.${tags}`,
  },
  fr: {
    tagLabel: 'Points notables',
    high: (name, notes, tags) =>
      `${notes}J'ai passé un très bon moment chez ${name}. L'équipe a été attentive et accueillante.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}Mon expérience chez ${name} a été correcte dans l'ensemble, malgré quelques points à améliorer.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Malheureusement, mon passage chez ${name} n'a pas répondu à mes attentes.${tags}`,
  },
  de: {
    tagLabel: 'Hervorgehoben',
    high: (name, notes, tags) =>
      `${notes}Ich hatte eine sehr angenehme Erfahrung bei ${name}. Das Team war freundlich und aufmerksam.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}Mein Besuch bei ${name} war insgesamt in Ordnung, auch wenn es noch Verbesserungspotenzial gibt.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Leider hat mein Besuch bei ${name} meine Erwartungen nicht erfüllt.${tags}`,
  },
  pt: {
    tagLabel: 'Destaques',
    high: (name, notes, tags) =>
      `${notes}Tive uma experiência muito positiva no ${name}. A equipe foi atenciosa e cordial.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}Minha visita ao ${name} foi razoável no geral, com alguns pontos que podem melhorar.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Infelizmente, minha experiência no ${name} não atendeu às expectativas e precisa melhorar.${tags}`,
  },
  it: {
    tagLabel: 'Aspetti rilevati',
    high: (name, notes, tags) =>
      `${notes}Ho avuto un'esperienza molto positiva da ${name}. Il personale è stato cortese e disponibile.${tags}`,
    mid: (name, notes, tags) =>
      `${notes}La mia visita da ${name} è stata discreta nel complesso, con alcuni aspetti migliorabili.${tags}`,
    low: (name, notes, tags) =>
      `${notes}Purtroppo la mia esperienza da ${name} non ha soddisfatto le aspettative.${tags}`,
  },
  ja: {
    tagLabel: '注目ポイント',
    high: (name, notes, tags) =>
      `${notes}${name}での体験はとても満足できるものでした。スタッフの対応も丁寧でした。${tags}`,
    mid: (name, notes, tags) =>
      `${notes}${name}での体験は全体的にはまずまずでしたが、改善できる点もありました。${tags}`,
    low: (name, notes, tags) =>
      `${notes}残念ながら、${name}での体験は期待に沿うものではありませんでした。${tags}`,
  },
};

export function buildClientFallbackReview(input: ClientFallbackInput): string {
  const lang = (input.language || 'en').toLowerCase().trim();
  const tpl = CLIENT_TEMPLATES[lang] || CLIENT_TEMPLATES.en;
  const bizName = input.businessName || 'this business';
  const cleanNotes = (input.customerNotes || '').trim();
  const isCjkOrDeva = lang === 'hi' || lang === 'ja';
  const notesPrefix = cleanNotes ? (isCjkOrDeva ? `${cleanNotes}。` : `${cleanNotes}. `) : '';
  const cleanTags = (input.tags || []).filter(Boolean).slice(0, 3);
  const tagText =
    cleanTags.length > 0
      ? isCjkOrDeva
        ? `（${tpl.tagLabel}: ${cleanTags.join(', ')}）`
        : ` ${tpl.tagLabel}: ${cleanTags.join(', ')}.`
      : '';

  const band: RatingBand = input.rating >= 4 ? 'high' : input.rating === 3 ? 'mid' : 'low';
  return tpl[band](bizName, notesPrefix, tagText);
}
