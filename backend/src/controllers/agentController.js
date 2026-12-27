const Agent = require('../models/Agent');
const logger = require('../utils/logger');

const WhatsappAccount = require('../models/WhatsappAccount');
const AppError = require('../utils/AppError');
const AIService = require('../services/aiService');
const catchAsync = require('../utils/catchAsync');
const fs = require('fs').promises;
const path = require('path');

exports.createAgent = async (req, res, next) => {
  try {
    const { whatsappAccountIds, ...agentData } = req.body;


    // Make sure whatsappAccountIds is an array
    const waIds = Array.isArray(whatsappAccountIds) ? whatsappAccountIds : (whatsappAccountIds ? [whatsappAccountIds] : []);

    if (agentData.agentType !== 'presenter') {
      // Verify WA accounts belong to this organization or user for social agents
      if (waIds.length > 0) {
        const validWaAccounts = await WhatsappAccount.find({
          _id: { $in: waIds },
          $or: [
            { organization: req.organization._id },
            { user: req.user._id },
          ],
          status: { $ne: 'disconnected' },
          isActive: { $ne: false },
        });
        if (validWaAccounts.length !== waIds.length) {
          return next(new AppError('One or more selected WhatsApp accounts are invalid or not connected.', 400));
        }
      }
    }

    // Check agent limit (scoped to organization)
    const agentCount = await Agent.countDocuments({ organization: req.organization._id, isActive: true });
    const limits = await req.user.getPlanLimits();
    if (agentCount >= limits.agents) {
      return next(new AppError(`Your plan allows only ${limits.agents} agent(s). Please upgrade.`, 403));
    }

    const agent = await Agent.create({
      ...agentData,
      user: req.user._id,
      organization: req.organization._id,
      whatsappAccounts: waIds,
    });

    res.status(201).json({ status: 'success', data: { agent } });
  } catch (err) {
    next(err);
  }
};

exports.getAgents = async (req, res, next) => {
  try {
    const agents = await Agent.find({ organization: req.organization._id })
      .populate('whatsappAccount', 'displayPhoneNumber verifiedName status')
      .populate('whatsappAccounts', 'displayPhoneNumber verifiedName status')
      .populate('telegramAccount', 'botUsername botName status')
      .populate('instagramAccount', 'igUsername igAccountId status')
      .populate('facebookAccount', 'pageName pageId status')
      .lean();
    res.status(200).json({ status: 'success', results: agents.length, data: { agents } });
  } catch (err) {
    next(err);
  }
};

exports.getAgent = async (req, res, next) => {
  try {
    const agent = await Agent.findOne({ _id: req.params.id, organization: req.organization._id })
      .populate('whatsappAccount', 'displayPhoneNumber verifiedName status')
      .populate('whatsappAccounts', 'displayPhoneNumber verifiedName status')
      .populate('telegramAccount', 'botUsername botName status')
      .populate('instagramAccount', 'igUsername igAccountId status')
      .populate('facebookAccount', 'pageName pageId status');
    if (!agent) return next(new AppError('Agent not found.', 404));
    res.status(200).json({ status: 'success', data: { agent } });
  } catch (err) {
    next(err);
  }
};

const ALLOWED_AGENT_UPDATE_FIELDS = [
  'name',
  'description',
  'avatar',
  'aiProvider',
  'model',
  'systemPrompt',
  'temperature',
  'maxTokens',
  'responseLanguage',
  'fallbackMessage',
  'humanHandoffKeywords',
  'humanHandoffMessage',
  'greetingMessage',
  'outOfHoursMessage',
  'businessHours',
  'contextWindow',
  'isActive',
  'isDefault',
  'platforms',
  'platform',
  'agentType',
  'elevenLabsVoiceId',
  'knowledgeBase',
  'whatsappAccount',
  'whatsappAccounts',
  'telegramAccount',
  'instagramAccount',
  'facebookAccount',
  'youtubeAccount',
  'linkedinAccount',
];

exports.updateAgent = async (req, res, next) => {
  try {
    const body = req.body || {};
    const updates = {};
    for (const field of ALLOWED_AGENT_UPDATE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
        updates[field] = body[field];
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'whatsappAccountIds') && body.whatsappAccountIds !== undefined) {
      updates.whatsappAccounts = Array.isArray(body.whatsappAccountIds)
        ? body.whatsappAccountIds
        : [body.whatsappAccountIds];
    }

    if (Object.keys(updates).length === 0) {
      return next(new AppError('No valid agent fields provided to update.', 400));
    }

    const existing = await Agent.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!existing) return next(new AppError('Agent not found.', 404));

    // Prevent bypassing plan agentLimit by creating inactive agents and activating them later
    if (updates.isActive === true && !existing.isActive) {
      const activeCount = await Agent.countDocuments({ organization: req.organization._id, isActive: true });
      const limits = await req.user.getPlanLimits();
      if (activeCount >= limits.agents) {
        return next(new AppError(`Your plan allows only ${limits.agents} active agent(s). Please upgrade.`, 403));
      }
    }

    const agent = await Agent.findOneAndUpdate(
      { _id: req.params.id, organization: req.organization._id },
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!agent) return next(new AppError('Agent not found.', 404));
    res.status(200).json({ status: 'success', data: { agent } });
  } catch (err) {
    next(err);
  }
};

exports.deleteAgent = async (req, res, next) => {
  try {
    const agent = await Agent.findOneAndDelete(
      { _id: req.params.id, organization: req.organization._id }
    );
    if (!agent) return next(new AppError('Agent not found.', 404));
    res.status(200).json({ status: 'success', message: 'Agent deleted.' });
  } catch (err) {
    next(err);
  }
};

exports.toggleAgent = async (req, res, next) => {
  try {
    const agent = await Agent.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!agent) return next(new AppError('Agent not found.', 404));

    const nextActive = !agent.isActive;
    if (nextActive) {
      const activeCount = await Agent.countDocuments({ organization: req.organization._id, isActive: true });
      const limits = await req.user.getPlanLimits();
      if (activeCount >= limits.agents) {
        return next(new AppError(`Your plan allows only ${limits.agents} active agent(s). Please upgrade.`, 403));
      }
    }

    agent.isActive = nextActive;
    await agent.save();
    res.status(200).json({ status: 'success', data: { agent } });
  } catch (err) {
    next(err);
  }
};

// Test agent with a sample message
exports.testAgent = async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message || !String(message).trim()) return next(new AppError('Test message is required.', 400));
    if (String(message).length > 2000) {
      return next(new AppError('Test message is too long. Maximum 2000 characters allowed.', 400));
    }

    const agent = await Agent.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!agent) return next(new AppError('Agent not found.', 404));

    // The sandbox is a test tool, not a free chatbot. Charge the same credit as
    // a live AI reply so it cannot be used to burn provider tokens.
    const Plan = require('../models/Plan');
    const creditHelper = require('../utils/creditHelper');
    const plan = await Plan.findOne({ code: req.user.subscription?.plan || 'free' });
    const creditCost = plan ? Math.max(1, Math.min(plan.agentMsgCreditCost || 1, 5)) : 1;
    const currentCredits = req.user.subscription?.credits ?? 0;

    if (currentCredits < creditCost) {
      return next(new AppError('Insufficient credits. Please recharge to keep testing the agent.', 402));
    }

    const startedAt = Date.now();
    const result = await AIService.generate(agent, [], String(message).trim(), 'sandbox', false, '', '', `sandbox:${req.user._id}:${agent._id}`);

    let creditCharged = 0;
    let remainingCredits = currentCredits;
    if (result.content && !result.blocked) {
      creditCharged = creditCost;
      remainingCredits = await creditHelper.deductCredits(req.user._id, creditCost, 'agent');
      creditHelper.logTransaction({
        userId: req.user._id,
        type: 'deduction',
        amount: creditCost,
        description: `AI Agent sandbox test: ${agent.name}`,
        metadata: { agentId: agent._id, platform: 'sandbox' },
      }).catch(() => {});
    }

    res.status(200).json({
      status: 'success',
      data: {
        response: result.content,
        tokensUsed: result.tokensUsed,
        responseTime: result.responseTime || (Date.now() - startedAt),
        model: result.model,
        blocked: !!result.blocked,
        guardCategory: result.guardCategory || null,
        creditsCharged: creditCharged,
        remainingCredits,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getAvailableModels = (req, res) => {
  res.status(200).json({ status: 'success', data: AIService.getAvailableModels() });
};

exports.uploadKnowledgeBase = async (req, res, next) => {
  try {
    const { textPrompt } = req.body;

    if (!req.file && !textPrompt) {
      return next(new AppError('No file or text prompt provided', 400));
    }

    const agent = await Agent.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!agent) {
      return next(new AppError('Agent not found', 404));
    }

    let newKbEntry = {};

    if (req.file) {
      let fileType = 'document';
      let extractedText = '';

      if (req.file.mimetype.includes('pdf')) {
        fileType = 'pdf';
        try {
          // Read the file and extract text using pdf-parse
          let fileBuffer;
          if (req.file.path) {
            // Disk storage: read from path
            fileBuffer = await fs.readFile(req.file.path);
          } else if (req.file.buffer) {
            // Memory storage: use buffer directly
            fileBuffer = req.file.buffer;
          }

          if (fileBuffer) {
            const pdfParse = require('pdf-parse');
            const pdfData = await pdfParse(fileBuffer);
            extractedText = pdfData.text || '';
            logger.info(`[PDF Parse] Extracted ${extractedText.length} characters from PDF: ${req.file.originalname}`);
          }
        } catch (pdfErr) {
          logger.error('[PDF Parse] Failed to extract text from PDF:', pdfErr.message);
          // Continue without text — file URL is still stored
        }
      } else if (req.file.mimetype.includes('video')) {
        fileType = 'video';
      } else if (req.file.mimetype.includes('image')) {
        fileType = 'image';
      }

      newKbEntry = {
        fileUrl: req.file.path || req.file.filename || req.file.originalname,
        fileName: req.file.originalname,
        fileType,
        textData: extractedText // Store extracted text for AI use
      };
    } else if (textPrompt) {
      newKbEntry = {
        fileUrl: 'text-prompt',
        fileName: 'Text Prompt',
        textData: textPrompt,
        fileType: 'text'
      };
    }

    if (!agent.knowledgeBase) agent.knowledgeBase = [];
    agent.knowledgeBase.push(newKbEntry);
    await agent.save();

    res.status(200).json({
      status: 'success',
      message: 'Knowledge base updated successfully',
      data: { knowledgeBase: agent.knowledgeBase }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Delete a specific knowledge base entry from an agent
 */
exports.deleteKnowledgeBaseEntry = async (req, res, next) => {
  try {
    const agent = await Agent.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!agent) return next(new AppError('Agent not found', 404));

    const entryIndex = parseInt(req.params.entryIndex);
    if (isNaN(entryIndex) || entryIndex < 0 || entryIndex >= (agent.knowledgeBase || []).length) {
      return next(new AppError('Invalid knowledge base entry index', 400));
    }

    agent.knowledgeBase.splice(entryIndex, 1);
    await agent.save();

    res.status(200).json({
      status: 'success',
      message: 'Knowledge base entry deleted',
      data: { knowledgeBase: agent.knowledgeBase }
    });
  } catch (err) {
    next(err);
  }
};

// WA-008: AI Response Streaming SSE
exports.streamAgentTest = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  const { message } = req.body;
  
  const agent = await Agent.findOne({ _id: id, organization: req.organization._id });
  if (!agent) return next(new AppError('Agent not found', 404));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const { DEFAULT_GEMINI_MODEL } = require('../utils/aiModels');
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || 'MOCK');
    const model = genAI.getGenerativeModel({ model: DEFAULT_GEMINI_MODEL, systemInstruction: agent.systemPrompt });
    
    const result = await model.generateContentStream(message);
    
    for await (const chunk of result.stream) {
      const chunkText = chunk.text();
      res.write(`data: ${JSON.stringify({ text: chunkText })}\n\n`);
    }
    
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
    res.end();
  }
});
