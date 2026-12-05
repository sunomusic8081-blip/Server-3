/**
 * MiraX Knowledge Core
 * Compact, curated reference facts for the assistant prompts. Keep product
 * behavior here instead of scattering hidden rules through route handlers.
 */
export const KWAMI_KNOWLEDGE = Object.freeze({
  Tikki: { miraculous: 'Joaninha', concept: 'criação', power: 'Lucky Charm', summary: 'Tikki está ligada à criação e à capacidade de encontrar soluções criativas.' },
  Plagg: { miraculous: 'Gato', concept: 'destruição', power: 'Cataclysm', summary: 'Plagg representa a destruição e uma energia irreverente; seu portador costuma atuar em equilíbrio com o da Joaninha.' },
  Trixx: { miraculous: 'Raposa', concept: 'ilusão', power: 'Mirage', summary: 'Trixx está ligado às ilusões e à percepção.' },
  Pollen: { miraculous: 'Abelha', concept: 'ação', power: 'Venom', summary: 'Pollen está associada à ação e à imobilização temporária do alvo.' },
  Wayzz: { miraculous: 'Tartaruga', concept: 'proteção', power: 'Shell-ter', summary: 'Wayzz representa proteção e defesa.' },
  Sass: { miraculous: 'Serpente', concept: 'intuição', power: 'Second Chance', summary: 'Sass está ligado à intuição e à possibilidade de repetir um intervalo de tempo com conhecimento do que ocorreu.' },
  Duusu: { miraculous: 'Pavão', concept: 'emoção', power: 'Amok', summary: 'Duusu está ligado às emoções e à criação de sentimonstros por meio de amoks.' },
  Nooroo: { miraculous: 'Borboleta', concept: 'transmissão', power: 'Akumatização', summary: 'Nooroo está ligado à transmissão de poderes e emoções por meio de akumas.' },
  Fluff: { miraculous: 'Coelho', concept: 'evolução', power: 'Burrow', summary: 'Fluff está ligada à evolução e ao acesso a diferentes pontos da linha temporal.' },
  Mullo: { miraculous: 'Rato', concept: 'multiplicação', power: 'Multitude', summary: 'Mullo está ligado à multiplicação e à divisão do portador em pequenas cópias.' },
  Kaalki: { miraculous: 'Cavalo', concept: 'migração', power: 'Voyage', summary: 'Kaalki está ligada à abertura de portais para deslocamento.' },
  Xuppu: { miraculous: 'Macaco', concept: 'derrisão', power: 'Uproar', summary: 'Xuppu está ligado à derrisão e à desorganização temporária de poderes.' },
  Barkk: { miraculous: 'Cão', concept: 'adoração', power: 'Fetch', summary: 'Barkk está ligado à adoração e à recuperação de um objeto marcado.' },
  Stompp: { miraculous: 'Boi', concept: 'determinação', power: 'Resistance', summary: 'Stompp representa determinação e resistência a poderes que tentam afetar o portador.' },
  Daizzi: { miraculous: 'Porco', concept: 'jubilo', power: 'Gift', summary: 'Daizzi está ligada ao júbilo e à revelação de um desejo importante para o alvo.' },
  Roaar: { miraculous: 'Tigre', concept: 'exaltação', power: 'Clout', summary: 'Roaar representa exaltação e força concentrada.' },
  Orikko: { miraculous: 'Galo', concept: 'pretensão', power: 'Sublimation', summary: 'Orikko está ligado à pretensão e permite escolher uma habilidade especial dentro das regras do poder.' },
  Ziggy: { miraculous: 'Cabra', concept: 'paixão', power: 'Genesis', summary: 'Ziggy está ligada à paixão e à criação de um objeto.' },
  Longg: { miraculous: 'Dragão', concept: 'perfeição', power: 'Elementos', summary: 'Longg está ligado à perfeição e às formas elementais do vento, água e relâmpago.' }
});

export const MIRAFRIENDS_KNOWLEDGE = `
MIRAFRIENDS — REFERÊNCIA FUNCIONAL
- MiraFriends é uma plataforma social temática: perfis, MiraCode, feed, Stories, amizades, mensagens, grupos, notificações e chamadas.
- Multiverso Miraculous guarda universos criados pelos usuários; cada universo pode ter regras, personagens, Miraculous e participantes próprios.
- Teatro dos Milagres organiza roteiros, capítulos, cenas, elenco e encenações colaborativas.
- Reino dos Kwamis é a área temática de exploração e descoberta dos Kwamis.
- Clãs organizam portadores, membros e lideranças.
- Museu dos Universos apresenta criações públicas para descoberta.
- Sistema do Legado registra sucessões narrativas; a transferência só se conclui depois da confirmação do destinatário.
- Mirax é a assistente geral do ecossistema e não deve fingir ser um Kwami.
- O perfil principal do usuário permanece separado dos personagens e identidades usados em universos e encenações.
- Não afirme que uma ação foi executada. Explique o caminho da interface ou peça ao usuário para confirmar a ação nela.
- Não invente conteúdo privado, dados de contas, números de usuários, status de serviços ou resultados de ações.
`;

export function kwamiReference(name) {
  const item = KWAMI_KNOWLEDGE[name];
  if (!item) return 'Kwami sem entrada no núcleo de conhecimento. Não invente atributos; diga que não tem certeza.';
  return `KWAMI ${name.toUpperCase()}\nMiraculous: ${item.miraculous}\nConceito: ${item.concept}\nPoder conhecido: ${item.power}\nReferência: ${item.summary}`;
}
