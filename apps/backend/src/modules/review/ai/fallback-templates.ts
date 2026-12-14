/**
 * Localized Template Fallback Generator
 * Supports all 11 backend languages natively (and all 9 frontend selectable
 * languages) without ever silently substituting English for another language.
 */

export interface FallbackTemplateInput {
  businessName: string;
  rating: number;
  language: string;
  variation?: number;
  tags?: string[];
  customerNotes?: string;
  businessCategory?: string;
}

type RatingBucket = 'high' | 'mid' | 'low';

interface LocalizedCopySet {
  withNotes: Record<RatingBucket, (name: string, notes: string, tagSuffix: string) => string>;
  withTagsHigh: Array<(name: string, tagsList: string) => string>;
  genericHigh: Array<(name: string) => string>;
  mid: Array<(name: string, tagsList: string) => string>;
  low: Array<(name: string, tagsList: string) => string>;
}

const LOCALIZED_TEMPLATES: Record<string, LocalizedCopySet> = {
  hi: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}। ${name} में मेरा अनुभव बहुत ही संतोषजनक रहा। सेवा और स्टाफ दोनों बहुत अच्छे हैं।${tags ? ` (${tags})` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}। ${name} में अनुभव सामान्य रहा। सेवा ठीक थी लेकिन सुधार की गुंजाइश है।${tags ? ` (${tags})` : ''}`,
      low: (name, notes, tags) =>
        `${notes}। दुर्भाग्यवश ${name} में मेरा अनुभव उम्मीद के अनुसार नहीं रहा। सेवा में सुधार की आवश्यकता है।${tags ? ` (${tags})` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `${name} में बहुत अच्छा अनुभव रहा। विशेषकर ${tags} काफी प्रभावशाली रहा और स्टाफ का व्यवहार विनम्र था।`,
      (name, tags) => `${name} की सेवा सराहनीय रही। ${tags} पर ध्यान और टीम का सहयोग विशेष रूप से अच्छा लगा।`,
      (name, tags) => `${name} जाकर अच्छा लगा। ${tags} की गुणवत्ता और साफ-सुथरा वातावरण प्रशंसनीय था।`,
    ],
    genericHigh: [
      (name) => `${name} में मेरा अनुभव बहुत अच्छा रहा। स्टाफ विनम्र था और पूरी सेवा समय पर तथा सुचारू रूप से मिली।`,
      (name) => `${name} का वातावरण स्वच्छ और व्यवस्थित है। टीम का व्यवहार सहयोगी रहा और अनुभव संतोषजनक रहा।`,
      (name) => `${name} में सेवा की गुणवत्ता और पेशेवर व्यवहार काफी प्रभावशाली रहा।`,
    ],
    mid: [
      (name, tags) =>
        `${name} का अनुभव सामान्य रहा।${tags ? ` ${tags} से जुड़े कुछ पहलू ठीक थे,` : ' सेवा ठीक थी,'} लेकिन कुछ चीजों में सुधार किया जा सकता है।`,
      (name, tags) =>
        `${name} में मिला-जुला अनुभव रहा।${tags ? ` ${tags} सामान्य रहा,` : ''} सेवा की गति और प्रबंधन बेहतर हो सकते हैं।`,
    ],
    low: [
      (name, tags) =>
        `दुर्भाग्यवश ${name} में मेरा अनुभव उम्मीद के अनुसार नहीं रहा।${tags ? ` विशेषकर ${tags} से जुड़ी सेवा में` : ' सेवा में'} सुधार की आवश्यकता है।`,
      (name, tags) =>
        `${name} की सेवा निराशाजनक रही।${tags ? ` ${tags} के मामले में अनुभव अपेक्षा से कम रहा।` : ' ग्राहक सहयोग और समयबद्धता बेहतर होनी चाहिए।'}`,
    ],
  },

  hinglish: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. ${name} me visit kaafi badhiya raha. Staff attentive hai aur overall experience kaafi accha laga.${tags ? ` Highlights: ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. ${name} par experience average raha. Service theek thi but thoda improvement chahiye.${tags ? ` Highlights: ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Unfortunately ${name} par mera experience disappointing raha.${tags ? ` Concerns: ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `${name} visit karke accha laga. Especially ${tags} kaafi badhiya laga aur team bhi supportive thi.`,
      (name, tags) => `${name} par experience kaafi smooth raha. ${tags} sabse zyada pasand aaya aur staff polite tha.`,
      (name, tags) => `${name} ka setup aur service dono impressive the, khaaskar ${tags} kaafi accha maintain kiya gaya hai.`,
    ],
    genericHigh: [
      (name) => `${name} me visit kaafi pleasant raha. Staff helpful aur professional tha aur service timely mili.`,
      (name) => `${name} ka atmosphere clean aur comfortable laga. Overall experience kaafi accha raha.`,
      (name) => `${name} par team ka behaviour polite tha aur kaam bilkul smooth tarike se hua.`,
    ],
    mid: [
      (name, tags) =>
        `${name} par experience average raha.${tags ? ` ${tags} theek tha,` : ' Service theek thi,'} par kuch areas me thoda improvement ho sakta hai.`,
      (name, tags) =>
        `${name} ka visit decent tha, lekin${tags ? ` ${tags} aur` : ''} response time thoda aur better ho sakta hai.`,
    ],
    low: [
      (name, tags) =>
        `Unfortunately ${name} par mera experience thoda disappointing raha.${tags ? ` ${tags} aur service quality improve honi chahiye.` : ' Service aur customer care improve hone chahiye.'}`,
      (name, tags) =>
        `${name} me service expectations ke hisab se nahi rahi.${tags ? ` ${tags} par dhyan dene ki zaroorat hai.` : ' Customer care aur management me improvement zaroori hai.'}`,
    ],
  },

  es: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. Tuve una experiencia muy positiva en ${name}. El personal fue atento y cordial.${tags ? ` Aspectos destacados: ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. Mi visita a ${name} fue aceptable en general, aunque hay margen de mejora.${tags ? ` Puntos: ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Lamentablemente, mi experiencia en ${name} no cumplió con mis expectativas.${tags ? ` Puntos: ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `Muy buena visita a ${name}. Destacaron especialmente ${tags} y el trato amable del equipo.`,
      (name, tags) => `Agradable experiencia en ${name}; ${tags} cumplieron muy bien y el ambiente fue acogedor.`,
      (name, tags) => `En ${name} ofrecieron un servicio cuidado, sobresaliendo por ${tags} y su buena atención.`,
    ],
    genericHigh: [
      (name) => `Visita agradable a ${name}. El equipo fue profesional, amable y atendió todo de manera fluida.`,
      (name) => `Buena atención en ${name}. El entorno estuvo limpio, ordenado y el servicio fue puntual.`,
      (name) => `Experiencia satisfactoria en ${name}, con trato cordial y atención cuidadosa en todo momento.`,
    ],
    mid: [
      (name, tags) =>
        `Mi visita a ${name} fue correcta en líneas generales.${tags ? ` En cuanto a ${tags}, fue aceptable,` : ''} aunque hay aspectos que podrían mejorar.`,
      (name, tags) =>
        `Experiencia regular en ${name}.${tags ? ` Sobre ${tags}, hubo detalles mejorables` : ' La atención fue adecuada'} pero el servicio general puede optimizarse.`,
    ],
    low: [
      (name, tags) =>
        `Lamentablemente, mi experiencia en ${name} no estuvo a la altura.${tags ? ` Se necesita mejorar en ${tags}.` : ' El servicio y la atención requieren mejoras claras.'}`,
      (name, tags) =>
        `La visita a ${name} resultó decepcionante.${tags ? ` Faltó calidad en ${tags}.` : ' La atención al cliente necesita mayor cuidado.'}`,
    ],
  },

  fr: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. Mon passage chez ${name} a été très positif, avec une équipe attentive et accueillante.${tags ? ` Points forts : ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. Mon expérience chez ${name} a été correcte dans l'ensemble, malgré quelques points perfectibles.${tags ? ` Points : ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Malheureusement, mon expérience chez ${name} n'a pas répondu à mes attentes.${tags ? ` Points : ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `Très bonne visite chez ${name}. J'ai particulièrement apprécié ${tags} ainsi que l'accueil du personnel.`,
      (name, tags) => `Expérience agréable chez ${name}, notamment grâce à ${tags} et à une équipe serviable.`,
      (name, tags) => `Passage réussi chez ${name} : ${tags} étaient au rendez-vous et le service est resté attentif.`,
    ],
    genericHigh: [
      (name) => `Accueil chaleureux chez ${name}. L'équipe s'est montrée professionnelle et le service a été fluide.`,
      (name) => `Bonne expérience chez ${name}, dans un cadre propre, organisé et avec un personnel courtois.`,
      (name) => `Service sérieux et attentionné chez ${name}, qui a rendu la visite très agréable.`,
    ],
    mid: [
      (name, tags) =>
        `Expérience mitigée mais correcte chez ${name}.${tags ? ` Concernant ${tags}, c'était convenable,` : ''} certains détails pourraient être améliorés.`,
      (name, tags) =>
        `Visite correcte chez ${name}.${tags ? ` Pour ${tags},` : ''} le service était acceptable mais peut gagner en régularité.`,
    ],
    low: [
      (name, tags) =>
        `Malheureusement, mon expérience chez ${name} a été décevante.${tags ? ` Des améliorations sont nécessaires concernant ${tags}.` : ' La qualité du service doit être améliorée.'}`,
      (name, tags) =>
        `Passage insatisfaisant chez ${name}.${tags ? ` La qualité concernant ${tags} n'était pas au niveau.` : ' L’accueil et le suivi client laissent à désirer.'}`,
    ],
  },

  de: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. Mein Besuch bei ${name} war rundum positiv, mit aufmerksamem und freundlichem Personal.${tags ? ` Hervorzuheben: ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. Mein Besuch bei ${name} war insgesamt in Ordnung, auch wenn es noch Verbesserungspotenzial gibt.${tags ? ` Punkte: ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Leider hat mein Besuch bei ${name} meine Erwartungen nicht erfüllt.${tags ? ` Punkte: ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `Angenehmer Besuch bei ${name}. Besonders ${tags} und der freundliche Umgang des Teams haben überzeugt.`,
      (name, tags) => `Sehr positive Erfahrung bei ${name} – vor allem ${tags} waren sehr gut organisiert.`,
      (name, tags) => `Guter Eindruck bei ${name}: ${tags} haben gestimmt und das Personal war hilfsbereit.`,
    ],
    genericHigh: [
      (name) => `Freundlicher Empfang und professioneller Service bei ${name}. Alles lief reibungslos ab.`,
      (name) => `Saubere Umgebung und aufmerksame Betreuung bei ${name}. Ein sehr angenehmer Besuch.`,
      (name) => `Kompetentes Team und zuverlässige Abwicklung bei ${name}, ich war sehr zufrieden.`,
    ],
    mid: [
      (name, tags) =>
        `Mein Besuch bei ${name} war insgesamt durchschnittlich.${tags ? ` Im Bereich ${tags} war es ordentlich,` : ''} dennoch gibt es Luft nach oben.`,
      (name, tags) =>
        `Gemischter Eindruck bei ${name}.${tags ? ` Bei ${tags} lief vieles gut,` : ''} Service und Ablauf könnten aber noch zügiger sein.`,
    ],
    low: [
      (name, tags) =>
        `Leider war mein Besuch bei ${name} enttäuschend.${tags ? ` Besonders bei ${tags} besteht deutlicher Verbesserungsbedarf.` : ' Service und Kundenbetreuung müssen verbessert werden.'}`,
      (name, tags) =>
        `Bei ${name} wurden meine Erwartungen diesmal nicht erfüllt.${tags ? ` ${tags} waren leider unzureichend.` : ' Ablauf und Aufmerksamkeit waren mangelhaft.'}`,
    ],
  },

  pt: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. Minha visita ao ${name} foi muito positiva, com atendimento atencioso e cordial.${tags ? ` Destaques: ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. Minha experiência no ${name} foi razoável no geral, com alguns pontos que podem melhorar.${tags ? ` Pontos: ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Infelizmente, minha experiência no ${name} não atendeu às expectativas.${tags ? ` Pontos: ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `Ótima visita ao ${name}. Destaque para ${tags} e para a cordialidade da equipe.`,
      (name, tags) => `Experiência agradável no ${name}; ${tags} superaram bem e o atendimento foi atencioso.`,
      (name, tags) => `Gostei bastante do ${name}, principalmente pela atenção com ${tags} e pelo ambiente organizado.`,
    ],
    genericHigh: [
      (name) => `Atendimento educado e ágil no ${name}. O ambiente estava limpo e tudo ocorreu sem contratempos.`,
      (name) => `Boa experiência no ${name}, com equipe prestativa e cuidado evidente em cada detalhe.`,
      (name) => `Visita muito satisfatória ao ${name}, com serviço pontual e equipe profissional.`,
    ],
    mid: [
      (name, tags) =>
        `Minha visita ao ${name} foi mediana.${tags ? ` Em relação a ${tags}, foi aceitável,` : ''} mas há espaço para melhorias.`,
      (name, tags) =>
        `Experiência regular no ${name}.${tags ? ` Quanto a ${tags},` : ''} o atendimento foi correto, porém pode ser mais eficiente.`,
    ],
    low: [
      (name, tags) =>
        `Infelizmente, minha experiência no ${name} foi decepcionante.${tags ? ` É necessário melhorar em ${tags}.` : ' O serviço e o tempo de resposta precisam de atenção.'}`,
      (name, tags) =>
        `O atendimento no ${name} ficou abaixo do esperado.${tags ? ` Faltou cuidado em ${tags}.` : ' A qualidade do serviço precisa evoluir.'}`,
    ],
  },

  it: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. La mia visita da ${name} è stata molto positiva, con personale cortese e disponibile.${tags ? ` Punti forti: ${tags}.` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. L'esperienza da ${name} è stata discreta nel complesso, con alcuni aspetti migliorabili.${tags ? ` Aspetti: ${tags}.` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. Purtroppo la mia esperienza da ${name} non ha soddisfatto le aspettative.${tags ? ` Aspetti: ${tags}.` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `Ottima visita da ${name}. Ho apprezzato in particolare ${tags} e la gentilezza dello staff.`,
      (name, tags) => `Esperienza piacevole da ${name}, soprattutto per ${tags} e per l'attenzione verso il cliente.`,
      (name, tags) => `Servizio curato da ${name}: ${tags} hanno fatto un'ottima impressione.`,
    ],
    genericHigh: [
      (name) => `Personale professionale e ambiente curato da ${name}. Tutto si è svolto in modo fluido e puntuale.`,
      (name) => `Esperienza positiva da ${name}, con accoglienza cordiale e buona organizzazione.`,
      (name) => `Servizio attento e ordinato da ${name}, visita davvero piacevole.`,
    ],
    mid: [
      (name, tags) =>
        `Visita nella media da ${name}.${tags ? ` Riguardo a ${tags} è stato discreto,` : ''} ma ci sono margini di miglioramento.`,
      (name, tags) =>
        `Esperienza complessivamente accettabile da ${name}.${tags ? ` Su ${tags}` : ''} si può migliorare la rapidità del servizio.`,
    ],
    low: [
      (name, tags) =>
        `Purtroppo l'esperienza da ${name} è stata deludente.${tags ? ` Serve maggiore attenzione su ${tags}.` : ' Il servizio e l’assistenza clienti devono migliorare.'}`,
      (name, tags) =>
        `La visita da ${name} non è stata all'altezza.${tags ? ` ${tags} non hanno convinto.` : ' Servizio e gestione richiedono miglioramenti.'}`,
    ],
  },

  ja: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}。${name}での体験はとても満足できるものでした。スタッフの対応も丁寧でした。${tags ? `（${tags}）` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}。${name}での体験は全体的におおむね良好でしたが、改善の余地もあります。${tags ? `（${tags}）` : ''}`,
      low: (name, notes, tags) =>
        `${notes}。残念ながら、${name}での体験は期待に沿うものではありませんでした。${tags ? `（${tags}）` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `${name}はとても良い印象でした。特に${tags}が優れており、スタッフの対応も丁寧でした。`,
      (name, tags) => `${name}を利用して満足しています。${tags}に配慮が行き届いており、安心して過ごせました。`,
      (name, tags) => `${name}は全体的に快適でした。${tags}の質が高く、落ち着いた雰囲気でした。`,
    ],
    genericHigh: [
      (name) => `${name}のスタッフはとても親切で、全体的なサービスもスムーズでした。`,
      (name) => `${name}は清潔感があり、丁寧な対応で気持ちよく利用できました。`,
      (name) => `${name}での対応は礼儀正しく迅速で、満足のいく時間になりました。`,
    ],
    mid: [
      (name, tags) =>
        `${name}での体験は全体的にはまずまずでした。${tags ? `${tags}は普通でしたが、` : ''}細かな点で改善の余地があります。`,
      (name, tags) =>
        `${name}の対応は標準的でした。${tags ? `${tags}を含め、` : ''}もう少しスムーズな案内があるとさらに良くなると思います。`,
    ],
    low: [
      (name, tags) =>
        `残念ながら${name}での体験は期待を下回りました。${tags ? `特に${tags}の点で` : 'サービスの質と対応に'}改善が必要です。`,
      (name, tags) =>
        `${name}の対応には少し不満が残りました。${tags ? `${tags}の見直しと` : ''}顧客対応の改善を望みます。`,
    ],
  },

  ko: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}. ${name}에서의 경험이 매우 만족스러웠습니다. 직원분들도 친절하고 세심했습니다.${tags ? ` (${tags})` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}. ${name} 방문은 전반적으로 무난했지만 개선할 부분도 보였습니다.${tags ? ` (${tags})` : ''}`,
      low: (name, notes, tags) =>
        `${notes}. 아쉽게도 ${name}에서의 경험은 기대에 미치지 못했습니다.${tags ? ` (${tags})` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `${name} 방문이 만족스러웠습니다. 특히 ${tags} 부분이 인상적이었고 응대도 친절했습니다.`,
      (name, tags) => `${name}에서 좋은 인상을 받았습니다. ${tags} 관리가 잘 되어 있어 편안했습니다.`,
    ],
    genericHigh: [
      (name) => `${name}의 직원분들이 친절하고 안내가 매끄러워 기분 좋게 이용했습니다.`,
      (name) => `${name}은 깔끔하게 정돈되어 있고 서비스가 신속해 만족스러웠습니다.`,
    ],
    mid: [
      (name, tags) => `${name} 이용 경험은 보통이었습니다.${tags ? ` ${tags} 측면은 무난했으나` : ''} 조금 더 개선되면 좋겠습니다.`,
    ],
    low: [
      (name, tags) => `아쉽게도 ${name}의 서비스가 기대에 못 미쳤습니다.${tags ? ` ${tags} 부분의` : ''} 개선이 필요합니다.`,
    ],
  },

  zh: {
    withNotes: {
      high: (name, notes, tags) =>
        `${notes}。在${name}的体验非常令人满意，工作人员热情且细心。${tags ? `（亮点：${tags}）` : ''}`,
      mid: (name, notes, tags) =>
        `${notes}。在${name}的整体体验尚可，但仍有可以提升的地方。${tags ? `（${tags}）` : ''}`,
      low: (name, notes, tags) =>
        `${notes}。遗憾的是，这次在${name}的体验未达到预期，希望服务能有所改善。${tags ? `（${tags}）` : ''}`,
    },
    withTagsHigh: [
      (name, tags) => `在${name}的体验很好，尤其${tags}令人印象深刻，团队态度也很友好。`,
      (name, tags) => `很满意${name}的整体服务，${tags}表现突出，环境整洁舒适。`,
    ],
    genericHigh: [
      (name) => `${name}的工作人员专业礼貌，服务流程顺畅，让人感到很舒心。`,
      (name) => `${name}环境整洁有序，响应及时，整体体验很不错。`,
    ],
    mid: [
      (name, tags) => `${name}的整体体验较为一般。${tags ? `在${tags}方面尚可，` : ''}但细节和效率还可以改进。`,
    ],
    low: [
      (name, tags) => `很遗憾，这次在${name}的体验不够理想。${tags ? `尤其是${tags}方面` : '服务质量与响应速度'}需要改进。`,
    ],
  },
};

function buildEnglishCategoryFallback(
  name: string,
  rating: number,
  variation: number,
  cleanTags: string[],
  notes: string | undefined,
  catSlug: string
): string {
  if (notes) {
    const tagSuffix = cleanTags.length > 0 ? ` Highlights: ${cleanTags.join(', ')}.` : '';
    if (rating >= 4) {
      return `${notes}. Visiting ${name} was genuinely a positive experience. The staff was attentive and courteous.${tagSuffix}`;
    }
    if (rating === 3) {
      return `${notes}. My visit to ${name} was decent overall. Helpful staff though there are minor areas for improvement.`;
    }
    return `${notes}. Unfortunately, my experience at ${name} did not meet expectations.`;
  }

  if (cleanTags.length > 0 && rating >= 4) {
    const tagsString = cleanTags.join(' and ').toLowerCase();
    const openings = [
      `Appreciated the visit to ${name}.`,
      `Enjoyed my time at ${name}.`,
      `Solid experience visiting ${name}.`,
      `Very pleased with the visit to ${name}.`,
      `A thoroughly positive experience at ${name}.`,
      `Glad I chose to visit ${name}.`,
      `Found ${name} to be consistently well-managed.`,
      `Had a seamless interaction at ${name}.`,
      `Impressive standard of service at ${name}.`,
      `Visiting ${name} was genuinely worthwhile.`,
    ];
    const middles = [
      `The ${tagsString} stood out positively`,
      `Particularly pleased with the ${tagsString}`,
      `The ${tagsString} made a strong impression`,
      `Noticed great attention given to ${tagsString}`,
      `Special appreciation for the ${tagsString}`,
      `The quality of ${tagsString} was evident throughout`,
      `Everything regarding ${tagsString} was handled smoothly`,
      `The focus on ${tagsString} was clearly visible`,
      `The standard of ${tagsString} exceeded expectations`,
      `Appreciated how well ${tagsString} was maintained`,
    ];
    const closings = [
      `and the staff maintained a welcoming standard throughout.`,
      `backed by courteous and prompt attention from the team.`,
      `and the overall service was attentive and consistent.`,
      `leaving a dependable and favorable impression.`,
      `with polite communication at every interaction.`,
      `and the overall atmosphere was professional and comfortable.`,
      `with the staff always ready to assist patiently.`,
      `making the entire visit smooth and satisfactory.`,
      `and the environment was kept clean and orderly.`,
      `reflecting great professionalism and care.`,
    ];
    const oIdx = variation % openings.length;
    const mIdx = (variation * 3 + 1) % middles.length;
    const cIdx = (variation * 7 + 3) % closings.length;
    return `${openings[oIdx]} ${middles[mIdx]}, ${closings[cIdx]}`;
  }

  if (rating >= 4) {
    if (catSlug.includes('gym') || catSlug.includes('fitness')) {
      const opts = [
        `The workout floor at ${name} is well-maintained and the training atmosphere keeps you focused. Staff is supportive and equipment is kept in good order.`,
        `Very clean setup and motivating environment at ${name}. Good availability of machines and helpful trainers on the floor.`,
        `Training at ${name} has been productive. The workout environment is hygienic and staff members are consistently polite.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('cafe') || catSlug.includes('coffee')) {
      const opts = [
        `Loved the cozy ambience and aromatic brews at ${name}. A calm spot to unwind with great beverage quality and friendly service.`,
        `Pleasant seating arrangements and prompt service at ${name}. Coffee tasted fresh and the atmosphere was comfortable.`,
        `Relaxing setting with good music and tasty options at ${name}. The staff was courteous and kept everything clean.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('restaurant')) {
      const opts = [
        `The meal was freshly prepared and full of flavor at ${name}. Table service was prompt and the dining area was well kept.`,
        `Appreciated the courteous hospitality and flavorful dishes at ${name}. Timely service made the meal thoroughly enjoyable.`,
        `Pleasantly surprised by the food quality and pleasant dining vibe at ${name}. Staff accommodated our table attentively.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('hospital') || catSlug.includes('healthcare')) {
      const opts = [
        `The premises at ${name} are clean and orderly. Front desk and nursing staff were respectful and guided us smoothly.`,
        `Found the reception and support staff at ${name} very cooperative and polite. Waiting areas were hygienic and well managed.`,
        `Smooth coordination and courteous assistance at ${name}. Staff handled inquiries patiently and kept the premises tidy.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('dental')) {
      const opts = [
        `Clean and well-organized clinic at ${name}. The dental staff was polite, reassuring, and explained each step clearly.`,
        `Appreciated the calm environment and hygienic standards at ${name}. The team handled the visit with care and courtesy.`,
        `Gentle approach and organized appointments at ${name}. Staff members are friendly and prioritize patient comfort.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('salon') || catSlug.includes('beauty')) {
      const opts = [
        `Clean stations and professional styling at ${name}. The staff listened attentively to preferences and delivered great results.`,
        `Very hygienic tools and relaxing ambiance at ${name}. The team was courteous and took time to ensure thorough service.`,
        `Pleasant visit to ${name}. Welcoming stylists, attentive consultation, and a neat, comfortable setup.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('hotel') || catSlug.includes('hospitality')) {
      const opts = [
        `The rooms were clean and comfortable at ${name}. Reception staff ensured a smooth check-in and attentive hospitality throughout.`,
        `Quiet and well-maintained property at ${name}. Friendly front desk team and prompt housekeeping support.`,
        `Comfortable stay with polite assistance across departments at ${name}. Premises were kept fresh and orderly.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('auto')) {
      const opts = [
        `Prompt vehicle inspection and clear updates from the team at ${name}. The work was finished on schedule with polite service.`,
        `Appreciated the professional handling and transparent communication at ${name}. Courteous staff and orderly workshop.`,
        `Smooth servicing experience at ${name}. The mechanics were knowledgeable and the car was returned clean and on time.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('education') || catSlug.includes('coaching')) {
      const opts = [
        `Encouraging learning environment and knowledgeable faculty at ${name}. Concepts are addressed clearly and staff is supportive.`,
        `Structured sessions and attentive instructors at ${name}. The study atmosphere is disciplined and motivating.`,
        `Good academic guidance and approachable staff at ${name}. Very organized administration and helpful mentors.`,
      ];
      return opts[variation % opts.length];
    }
    if (catSlug.includes('retail')) {
      const opts = [
        `Well-arranged aisles and diverse selection at ${name}. Cashier and floor staff were quick to help find items.`,
        `Clean store layout and smooth checkout at ${name}. Courteous staff on the floor when assistance was needed.`,
        `Organized shelves and pleasant shopping atmosphere at ${name}. Prompt service at the billing counter.`,
      ];
      return opts[variation % opts.length];
    }

    const genericOptions = [
      `Pleasant visit to ${name}. The staff was professional and welcoming, ensuring everything was handled seamlessly.`,
      `Attentive team and tidy environment at ${name}. Service was delivered promptly without any complications.`,
      `Smooth interaction with the team at ${name}. Polite communication and quality attention to detail throughout.`,
    ];
    return genericOptions[variation % genericOptions.length];
  }

  if (rating === 3) {
    const tagClause = cleanTags.length > 0 ? ` Aspects noted included ${cleanTags.join(', ')}.` : '';
    return `My visit to ${name} was decent overall. The staff was polite and the atmosphere was fine, though there are a few minor areas for improvement.${tagClause}`;
  }

  const tagClause = cleanTags.length > 0 ? ` Areas needing attention: ${cleanTags.join(', ')}.` : '';
  return `Unfortunately, my experience at ${name} did not meet expectations. Service quality and overall customer care could be improved.${tagClause}`;
}

export function buildLocalizedFallbackReview(input: FallbackTemplateInput): string {
  const lang = (input.language || 'en').toLowerCase().trim();
  const name = input.businessName || 'this place';
  const notes = input.customerNotes?.trim();
  const cleanTags = (input.tags || []).filter(Boolean);
  const tagsList = cleanTags.join(', ');
  const catSlug = (input.businessCategory || 'other').toLowerCase();
  const variation = Math.max(0, Number(input.variation) || 0);
  const rating = Number(input.rating) || 5;

  const localized = LOCALIZED_TEMPLATES[lang];
  if (localized) {
    const bucket: RatingBucket = rating >= 4 ? 'high' : rating === 3 ? 'mid' : 'low';
    if (notes) {
      return localized.withNotes[bucket](name, notes, tagsList);
    }
    if (bucket === 'high') {
      if (cleanTags.length > 0) {
        return localized.withTagsHigh[variation % localized.withTagsHigh.length](name, tagsList);
      }
      return localized.genericHigh[variation % localized.genericHigh.length](name);
    }
    if (bucket === 'mid') {
      return localized.mid[variation % localized.mid.length](name, tagsList);
    }
    return localized.low[variation % localized.low.length](name, tagsList);
  }

  return buildEnglishCategoryFallback(name, rating, variation, cleanTags, notes, catSlug);
}
