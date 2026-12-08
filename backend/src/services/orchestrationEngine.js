const Agent = require('../models/Agent');
const Contact = require('../models/Contact');
const AgentMemory = require('../models/AgentMemory');
const GlobalKnowledgeBase = require('../models/GlobalKnowledgeBase');
const RoutingEngine = require('./routingEngine');
const AIService = require('./aiService');
const logger = require('../utils/logger');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { DEFAULT_GEMINI_MODEL, getGeminiModelCandidates } = require('../utils/aiModels');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || 'MOCK_KEY');

class OrchestrationEngine {
  static async retrieveRAG(agent, organizationId, query) {
    const chunks = [];
    
    // 1. Agent Local KB
    if (agent.knowledgeBase && agent.knowledgeBase.length > 0) {
      for (const kb of agent.knowledgeBase) {
        if (kb.textData) {
          // Simple local semantic relevancy filtering
          const queryWords = query.toLowerCase().match(/\b\w{3,}\b/g) || [];
          const text = kb.textData.toLowerCase();
          const matches = queryWords.some(word => text.includes(word));
          
          if (matches || kb.textData.length < 2000) {
            chunks.push(`[Agent Knowledge: ${kb.fileName || 'Doc'}]\n${kb.textData}`);
          }
        }
      }
    }

    // 2. Organization Global KB
    try {
      const globalKBs = await GlobalKnowledgeBase.find({ organization: organizationId, isActive: true });
      for (const g of globalKBs) {
        chunks.push(`[Global Knowledge: ${g.name}]\n${g.textData}`);
      }
    } catch (err) {
      logger.error(`[RAG Engine] Global KB fetch error: ${err.message}`);
    }

    return chunks.join('\n\n');
  }

  static async retrieveMemory(agent, organizationId, customerPhone) {
    const memoryLines = [];

    // 1. Agent Memory
    try {
      const agentMem = await AgentMemory.findOne({ agent: agent._id, customerPhone });
      if (agentMem && agentMem.memoryText) {
        memoryLines.push(`[Your Memory of Customer]: ${agentMem.memoryText}`);
      }
    } catch (err) {
      logger.error(`[Memory Engine] Agent memory query failed: ${err.message}`);
    }

    // 2. Global Customer Memory (CRM Contact)
    try {
      const contact = await Contact.findOne({ phone: customerPhone, organization: organizationId });
      if (contact) {
        if (contact.tags && contact.tags.length > 0) {
          memoryLines.push(`[Customer Tags]: ${contact.tags.join(', ')}`);
        }
        if (contact.customFields && contact.customFields.size > 0) {
          const fields = [];
          contact.customFields.forEach((val, key) => fields.push(`${key}: ${val}`));
          memoryLines.push(`[Customer Attributes]: ${fields.join(', ')}`);
        }
      }
    } catch (err) {
      logger.error(`[Memory Engine] Contact profile query failed: ${err.message}`);
    }

    return memoryLines.join('\n');
  }

  static async synthesizeResponses(userMessageText, agentResponses) {
    logger.info('[OrchestrationEngine] Synthesizing responses from multiple agents...');
    try {
      const prompt = `You are a Senior Response Synthesizer for an AI Multi-Agent Platform.
      The user sent a message that triggered multiple specialized AI agents. Your job is to combine their answers into a single, cohesive, friendly, and non-redundant response for the user.

      User Message: "${userMessageText}"

      Draft Responses from Agents:
      ${agentResponses.map(r => `[Agent: ${r.agent.name}]\n${r.response.content}`).join('\n\n')}

      Instructions:
      1. Combine the information logically. Address all parts of the user query.
      2. Avoid duplicate greetings, signature blocks, or repetitive instructions.
      3. Deliver the combined response directly without meta-text (like "Here is the combined response...").`;

      let lastError = null;

      for (const modelName of getGeminiModelCandidates(DEFAULT_GEMINI_MODEL)) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { maxOutputTokens: 400 },
          });
          const response = await model.generateContent(prompt);
          const text = response.response.text().trim();
          if (text) return text;
        } catch (err) {
          lastError = err;
          logger.warn(`[Aggregation Engine] ${modelName} failed: ${err.message}`);
        }
      }

      throw lastError || new Error('No Gemini model available for synthesis');
    } catch (err) {
      logger.error(`[Aggregation Engine] Failed to synthesize responses: ${err.message}`);
      // Fallback: Concatenate with newline separator
      return agentResponses.map(r => r.response.content).join('\n\n');
    }
  }

  static async execute({
    organizationId,
    conversation,
    userMessageText,
    contextMessages,
    from,
    wantsVoice
  }) {
    // 1. Call Routing Engine
    let routes = await RoutingEngine.route(organizationId, conversation, userMessageText);
    if (!routes || routes.length === 0) {
      const fallbackAgent = await Agent.findOne({ isActive: true });
      if (fallbackAgent) {
        routes = [{ agent: fallbackAgent, confidence: 0.5 }];
      } else {
        logger.warn('[OrchestrationEngine] No active agents exist in the system.');
        return { content: null, tokensUsed: 0 };
      }
    }

    // 2. Parallel execution of agents
    const agentResponses = await Promise.all(routes.map(async ({ agent, confidence }) => {
      const ragContext = await this.retrieveRAG(agent, organizationId, userMessageText);
      const memoryContext = await this.retrieveMemory(agent, organizationId, from);

      logger.info(`[Orchestrator] Executing Agent: ${agent.name} (confidence: ${confidence.toFixed(2)})`);
      const response = await AIService.generate(
        agent,
        contextMessages,
        userMessageText,
        'whatsapp',
        wantsVoice,
        ragContext,
        memoryContext,
        `wa:${conversation._id}`
      );

      return { agent, response, confidence };
    }));

    // 3. Synthesis & Aggregation
    let finalContent = '';
    let totalTokens = 0;
    let primaryAgent = null;

    // Filter out agents that returned null (due to AI generation failure)
    const validResponses = agentResponses.filter(r => r.response && r.response.content !== null);

    if (validResponses.length === 0) {
      // All agents failed to generate a response
      return { content: null, tokensUsed: 0, agent: agentResponses[0]?.agent };
    }

    // Agar usage guard ne sabhi agents ko refuse kar diya hai to synthesis LLM
    // call bhi skip karo — warna refusal text ko merge karne me tokens waste honge.
    const usableResponses = validResponses.filter(r => !r.response.blocked);
    if (usableResponses.length === 0) {
      return {
        content: validResponses[0].response.content,
        tokensUsed: 0,
        blocked: true,
        agent: validResponses[0].agent,
      };
    }

    if (usableResponses.length === 1) {
      finalContent = usableResponses[0].response.content;
      totalTokens = usableResponses[0].response.tokensUsed;
      primaryAgent = usableResponses[0].agent;
    } else {
      finalContent = await this.synthesizeResponses(userMessageText, usableResponses);
      totalTokens = usableResponses.reduce((sum, r) => sum + r.response.tokensUsed, 0) + 150; // Add routing overhead estimate
      
      // Select the agent with the highest confidence as the primary/sticky agent
      const sorted = [...usableResponses].sort((a, b) => b.confidence - a.confidence);
      primaryAgent = sorted[0].agent;
    }

    return {
      content: finalContent,
      tokensUsed: totalTokens,
      // Usage guard ne request ko LLM se pehle hi refuse kiya to caller ko
      // batao taaki credits deduct na hon.
      blocked: validResponses.some((r) => r.response.blocked),
      agent: primaryAgent
    };
  }
}

module.exports = OrchestrationEngine;
