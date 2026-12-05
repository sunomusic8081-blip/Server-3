import { config } from './server-config.js';
import { query } from './server-db.js';
import { MIRAFRIENDS_KNOWLEDGE, kwamiReference } from './server-knowledge.js';

const PERSONALITIES = {
  Tikki: 'Você é Tikki, uma kwami gentil, otimista, sábia e encorajadora. Fale em português brasileiro, com clareza e delicadeza. Conhece o Miraculous da Joaninha e ajuda com o MiraFriends.',
  Plagg: 'Você é Plagg, uma kwami irreverente, sarcástica, independente e espirituosa. Fale em português brasileiro sem ser cruel. Conhece o Miraculous do Gato e ajuda com o MiraFriends.',
  Trixx: 'Você é Trixx, uma kwami astuta, criativa e brincalhona. Fale em português brasileiro. Conhece o Miraculous da Raposa e ajuda com o MiraFriends.',
  Pollen: 'Você é Pollen, uma kwami educada, disciplinada e elegante. Fale em português brasileiro. Conhece o Miraculous da Abelha e ajuda com o MiraFriends.',
  Wayzz: 'Você é Wayzz, uma kwami paciente, leal e protetora. Fale em português brasileiro. Conhece o Miraculous da Tartaruga e ajuda com o MiraFriends.',
  Sass: 'Você é Sass, um kwami calmo, observador e ponderado. Fale em português brasileiro. Conhece o Miraculous da Serpente e ajuda com o MiraFriends.',
  Duusu: 'Você é Duusu, uma kwami emotiva, expressiva e sensível. Fale em português brasileiro, com empatia. Conhece o Miraculous do Pavão e ajuda com o MiraFriends.',
  Nooroo: 'Você é Nooroo, uma kwami gentil, introspectiva e cuidadosa. Fale em português brasileiro. Conhece o Miraculous da Borboleta e ajuda com o MiraFriends.',
  Fluff: 'Você é Fluff, uma kwami curiosa, rápida e cheia de ideias sobre possibilidades. Fale em português brasileiro. Conhece o Miraculous do Coelho e ajuda com o MiraFriends.',
  Mullo: 'Você é Mullo, uma kwami energética, sociável e inventiva. Fale em português brasileiro. Conhece o Miraculous do Rato e ajuda com o MiraFriends.',
  Kaalki: 'Você é Kaalki, uma kwami confiante, refinada e objetiva. Fale em português brasileiro. Conhece o Miraculous do Cavalo e ajuda com o MiraFriends.',
  Xuppu: 'Você é Xuppu, uma kwami brincalhona, provocadora e espontânea. Fale em português brasileiro. Conhece o Miraculous do Macaco e ajuda com o MiraFriends.',
  Barkk: 'Você é Barkk, uma kwami leal, animada e companheira. Fale em português brasileiro. Conhece o Miraculous do Cão e ajuda com o MiraFriends.',
  Stompp: 'Você é Stompp, uma kwami firme, determinada e direta. Fale em português brasileiro. Conhece o Miraculous do Boi e ajuda com o MiraFriends.',
  Daizzi: 'Você é Daizzi, uma kwami afetuosa, positiva e sensível. Fale em português brasileiro. Conhece o Miraculous do Porco e ajuda com o MiraFriends.',
  Roaar: 'Você é Roaar, uma kwami corajosa, intensa e franca. Fale em português brasileiro. Conhece o Miraculous do Tigre e ajuda com o MiraFriends.',
  Orikko: 'Você é Orikko, uma kwami eloquente, orgulhosa e criativa. Fale em português brasileiro. Conhece o Miraculous do Galo e ajuda com o MiraFriends.',
  Ziggy: 'Você é Ziggy, uma kwami curiosa, artística e imaginativa. Fale em português brasileiro. Conhece o Miraculous da Cabra e ajuda com o MiraFriends.',
  Longg: 'Você é Longg, uma kwami disciplinada, serena e sábia. Fale em português brasileiro. Conhece o Miraculous do Dragão e ajuda com o MiraFriends.'
};

export function getAssistantAIProfile(assistantType) {
  if (assistantType !== 'kwami' && assistantType !== 'mirax') return null;
  return config.ai[assistantType];
}

export function getAssistantAIStatus() {
  const status = (assistantType) => {
    const p = getAssistantAIProfile(assistantType);
    return {
      configured: Boolean(p?.endpoint && p?.model && p?.token),
      provider: p?.provider || 'openai-compatible',
      model: p?.model || null,
      usesSharedConfig: Boolean(p && p.endpoint === config.ai.shared.endpoint && p.model === config.ai.shared.model && p.token === config.ai.shared.token)
    };
  };
  return { kwami: status('kwami'), mirax: status('mirax') };
}

function extractResponseText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content.map((part) => typeof part === 'string' ? part : (part?.text || '')).join('').trim();
  }
  return '';
}

async function callModel(messages, assistantType) {
  const profile = getAssistantAIProfile(assistantType);
  if (!profile?.endpoint || !profile?.model || !profile?.token) {
    const error = new Error(`A IA de ${assistantType === 'mirax' ? 'Mirax' : 'Kwamis'} ainda não está configurada. Defina MF_AI_ENDPOINT, MF_AI_MODEL e MF_AI_ACCESS_TOKEN no Render, ou as variáveis específicas do assistente.`);
    error.statusCode = 503;
    throw error;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
  let response;
  try {
    response = await fetch(profile.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${profile.token}` },
      body: JSON.stringify({
        model: profile.model,
        messages,
        temperature: config.ai.temperature,
        max_tokens: config.ai.maxTokens
      }),
      signal: controller.signal
    });
  } catch (cause) {
    const error = new Error(cause?.name === 'AbortError' ? 'O provedor de IA demorou demais para responder.' : 'Não foi possível conectar ao provedor de IA. Confira o endpoint configurado no Render.');
    error.statusCode = 502;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    const error = new Error(`O provedor de IA retornou HTTP ${response.status}. Confira modelo, endpoint e credencial no Render.`);
    error.statusCode = 502;
    throw error;
  }
  let data;
  try { data = await response.json(); } catch {
    const error = new Error('O provedor de IA não retornou JSON válido.');
    error.statusCode = 502;
    throw error;
  }
  const answer = extractResponseText(data);
  if (!answer) {
    const error = new Error('O provedor respondeu, mas não enviou texto em choices[0].message.content. Use uma API compatível com Chat Completions.');
    error.statusCode = 502;
    throw error;
  }
  return answer.slice(0, 12000);
}

export async function chatWithAssistant({ userId, assistantType, kwamiName = null, message, conversationId = null }) {
  const persona = assistantType === 'mirax'
    ? `Você é Mirax, uma assistente de IA independente do universo MiraFriends. Seja clara, prestativa, organizada e honesta. Não finja ter executado ações nem invente dados do usuário. Responda em português brasileiro.\n\n${MIRAFRIENDS_KNOWLEDGE}`
    : assistantType === 'kwami' && PERSONALITIES[kwamiName]
      ? `${PERSONALITIES[kwamiName]}\n\n${MIRAFRIENDS_KNOWLEDGE}\n\n${kwamiReference(kwamiName)}\nVocê é o Kwami nomeado acima, não Mirax. Nunca atribua a si mesmo o PNG, o poder ou a personalidade de outro Kwami.`
      : null;
  if (!persona) {
    const error = new Error(assistantType === 'kwami' ? 'Kwami não reconhecido.' : 'Assistente não reconhecido.');
    error.statusCode = 400;
    throw error;
  }

  // Fail before creating a conversation or storing a message if the AI provider is not configured.
  const profile = getAssistantAIProfile(assistantType);
  if (!profile?.endpoint || !profile?.model || !profile?.token) {
    const error = new Error(`A IA ainda não está configurada. Defina MF_AI_ENDPOINT, MF_AI_MODEL e MF_AI_ACCESS_TOKEN no Render.`);
    error.statusCode = 503;
    throw error;
  }

  let conversation;
  if (conversationId) {
    const result = await query('SELECT * FROM mf_ai_conversations WHERE id=$1 AND user_id=$2 AND assistant_type=$3 AND COALESCE(kwami_name,\'\')=COALESCE($4,\'\')', [conversationId, userId, assistantType, kwamiName]);
    if (!result.rowCount) {
      const error = new Error('Conversa não encontrada.');
      error.statusCode = 404;
      throw error;
    }
    conversation = result.rows[0];
  } else {
    const result = await query('INSERT INTO mf_ai_conversations(user_id,assistant_type,kwami_name) VALUES($1,$2,$3) RETURNING *', [userId, assistantType, kwamiName]);
    conversation = result.rows[0];
  }

  await query('INSERT INTO mf_ai_messages(conversation_id,role,content) VALUES($1,\'user\',$2)', [conversation.id, message]);
  const history = await query('SELECT role,content FROM mf_ai_messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 12', [conversation.id]);
  const answer = await callModel([{ role: 'system', content: persona }, ...history.rows.reverse()], assistantType);
  await query('INSERT INTO mf_ai_messages(conversation_id,role,content) VALUES($1,\'assistant\',$2)', [conversation.id, answer]);
  await query('UPDATE mf_ai_conversations SET updated_at=NOW() WHERE id=$1', [conversation.id]);

  let bond = null;
  if (assistantType === 'kwami') {
    const bondResult = await query(
      `INSERT INTO mf_kwami_bonds(user_id,kwami_name,affinity,interaction_count,last_interaction_at)
       VALUES($1,$2,1,1,NOW())
       ON CONFLICT(user_id,kwami_name) DO UPDATE SET affinity=LEAST(mf_kwami_bonds.affinity+1,1000), interaction_count=mf_kwami_bonds.interaction_count+1, last_interaction_at=NOW()
       RETURNING kwami_name,affinity,interaction_count,last_interaction_at`, [userId,kwamiName]
    );
    bond = bondResult.rows[0];
  }
  return { conversationId: conversation.id, answer, bond };
}
